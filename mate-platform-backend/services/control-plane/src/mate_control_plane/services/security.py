"""Current external identity verification; no caller claims become local authority."""

from __future__ import annotations

import base64
import hmac
import re
import time
from dataclasses import dataclass
from typing import Any

import httpx


def _certificate_thumbprint(value: object) -> bytes | None:
    """Decode the canonical unpadded base64url representation of SHA-256."""

    if not isinstance(value, str) or re.fullmatch(r"[A-Za-z0-9_-]{43}", value) is None:
        return None
    decoded = base64.urlsafe_b64decode(value + "=")
    if (
        len(decoded) != 32
        or base64.urlsafe_b64encode(decoded).decode("ascii").rstrip("=") != value
    ):
        return None
    return decoded


class ControlPlaneError(Exception):
    """Safe public error; provider responses and credentials are never included."""

    def __init__(self, status: int, code: str, availability_code: str | None = None):
        super().__init__(code)
        self.status = status
        self.code = code
        self.availability_code = availability_code


@dataclass(frozen=True)
class ExternalIdentity:
    external_subject: str
    host_instance_id: str | None
    audience: str | None
    expires_at: int | None


class IdentityAdapter:
    """Supabase human authority plus current Keycloak mTLS-bound connector proof.

    The certificate thumbprint must come from the verified TLS transport, never
    an HTTP header supplied by a caller. Supabase user metadata is deliberately
    ignored. Keycloak introspection proves connector status, not human identity.
    """

    def __init__(
        self,
        *,
        client: httpx.Client,
        supabase_url: str,
        supabase_key: str,
        introspection_url: str,
        issuer: str,
        client_id: str,
        client_secret: str,
    ) -> None:
        if not all(
            value.startswith("https://")
            for value in (supabase_url, introspection_url, issuer)
        ):
            raise ValueError("identity providers require HTTPS")
        self._client = client
        self._supabase_url = supabase_url.rstrip("/")
        self._supabase_key = supabase_key
        self._introspection_url = introspection_url
        self._issuer = issuer
        self._client_id = client_id
        self._client_secret = client_secret

    def _request(self, method: str, url: str, **kwargs: Any) -> dict[str, Any]:
        try:
            response = self._client.request(
                method, url, timeout=5, follow_redirects=False, **kwargs
            )
            if response.status_code in {401, 403}:
                raise ControlPlaneError(401, "UNAUTHENTICATED")
            if response.status_code != 200:
                raise ControlPlaneError(
                    503, "CAPABILITY_UNAVAILABLE", "IDENTITY_UNAVAILABLE"
                )
            result = response.json()
            if not isinstance(result, dict):
                raise TypeError("unexpected identity document")
            return result
        except (httpx.HTTPError, TypeError, ValueError):
            raise ControlPlaneError(
                503, "CAPABILITY_UNAVAILABLE", "IDENTITY_UNAVAILABLE"
            ) from None

    def authenticate(
        self,
        human_token: str,
        connector_token: str | None = None,
        certificate_thumbprint: str | None = None,
        audience: str | None = None,
    ) -> ExternalIdentity:
        if not human_token:
            raise ControlPlaneError(401, "UNAUTHENTICATED")
        user = self._request(
            "GET",
            self._supabase_url + "/auth/v1/user",
            headers={
                "Authorization": "Bearer " + human_token,
                "apikey": self._supabase_key,
            },
        )
        subject = user.get("id")
        if not isinstance(subject, str) or not subject:
            raise ControlPlaneError(401, "UNAUTHENTICATED")
        if audience is None:
            return ExternalIdentity(subject, None, None, None)
        if not connector_token or not certificate_thumbprint:
            raise ControlPlaneError(403, "POLICY_DENIED")
        proof = self._request(
            "POST",
            self._introspection_url,
            data={"token": connector_token, "token_type_hint": "access_token"},
            auth=(self._client_id, self._client_secret),
        )
        audiences = proof.get("aud")
        if isinstance(audiences, str):
            audiences = [audiences]
        confirmation = proof.get("cnf")
        provider_thumbprint = _certificate_thumbprint(
            confirmation.get("x5t#S256") if isinstance(confirmation, dict) else None
        )
        transport_thumbprint = _certificate_thumbprint(certificate_thumbprint)
        host = proof.get("host_instance_id")
        expiry = proof.get("exp")
        if (
            proof.get("active") is not True
            or proof.get("iss") != self._issuer
            or not isinstance(audiences, list)
            or self._client_id not in audiences
            or proof.get("human_subject") != subject
            or proof.get("host_audience") != audience
            or not isinstance(host, str)
            or not host
            or type(expiry) is not int
            or expiry <= time.time()
            or provider_thumbprint is None
            or transport_thumbprint is None
            or not hmac.compare_digest(provider_thumbprint, transport_thumbprint)
        ):
            raise ControlPlaneError(403, "POLICY_DENIED")
        return ExternalIdentity(subject, host, audience, expiry)
