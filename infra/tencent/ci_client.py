"""Pinned-host SSH upload, detached job polling, and public revision verification."""
from __future__ import annotations

import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile
import time
import urllib.parse
import urllib.request

STATUS_TIMEOUT = 30
# The committed tree carries ~150 MB of acceptance screenshots, so the 158 MB bundle upload
# from a GitHub runner to the Tencent host can exceed 15 minutes; the controller itself has
# already staged nothing until the full stream is verified, so a longer client timeout is safe.
UPLOAD_TIMEOUT = 3600
POLL_DEADLINE = 45 * 60


def invoke(ssh, command, source=None):
    result = subprocess.run([*ssh, command], stdin=source or subprocess.DEVNULL,
                            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                            timeout=UPLOAD_TIMEOUT if command.startswith("release") else STATUS_TIMEOUT)
    if len(result.stdout) > 64 * 1024:
        raise ValueError("Oversized controller response")
    response = json.loads(result.stdout)
    if not isinstance(response, dict):
        raise ValueError("Invalid controller response")
    explicit_busy = (response.get("status") == "busy" and not response.get("job_id")
                     and re.fullmatch(r"[0-9a-f]{40}", str(response.get("requested_revision", "")))
                     and (command.startswith("release ") or command == "rollback"))
    # A busy controller closes stdin before an upload finishes. Its complete structured
    # no-job response remains authoritative even if SSH reports the resulting broken pipe.
    if result.returncode and not explicit_busy:
        raise RuntimeError("SSH controller request failed with exit " + str(result.returncode))
    return response


def public_check(origin, revision):
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Public acceptance requires a full revision")
    url = urllib.parse.urlsplit(origin)
    if (url.scheme not in ("https", "http") or not url.hostname or url.username or url.password
            or url.query or url.fragment or url.path not in ("", "/")):
        raise ValueError("TENCENT_PUBLIC_URL must be a public origin without credentials")
    origin = origin.rstrip("/")
    for suffix in ("/", "/_metaontoos/release.json"):
        request = urllib.request.Request(origin + suffix + "?revision=" + revision,
                                         headers={"Cache-Control": "no-cache", "User-Agent": "MetaOntoOS-release-acceptance"})
        with urllib.request.urlopen(request, timeout=30) as response:
            content = response.read(1024 * 1024 + 1)
            if response.status != 200 or len(content) > 1024 * 1024:
                raise ValueError("Public frontend acceptance failed")
            if suffix == "/" and b"<html" not in content.lower():
                raise ValueError("Public frontend did not return an HTML application")
            if suffix.endswith("release.json") and json.loads(content).get("revision") != revision:
                raise ValueError("Public frontend revision does not match deployed receipt")
    print("Public frontend and revision verified: " + revision)


def poll(ssh, initial, deadline=None):
    deadline = deadline or time.monotonic() + POLL_DEADLINE
    result = initial
    revision = result.get("requested_revision", "")
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Controller omitted the full status revision")
    job_id = result.get("job_id")
    while result.get("status") == "running":
        if time.monotonic() >= deadline:
            raise TimeoutError("Deployment continues remotely; query status " + revision + "; do not resubmit")
        time.sleep(10)
        result = invoke(ssh, "status " + revision)
        if job_id and result.get("job_id") != job_id:
            raise ValueError("Controller job identity changed while polling")
    return result


def regate(operation):
    # Each explicit-busy response proves no worker was started. Recheck trust before retrying.
    subprocess.run([sys.executable, str(Path(__file__).with_name("ci_gate.py")),
                    "--operation", operation], check=True, capture_output=True, text=True, timeout=120)


def submit(ssh, operation, revision, bundle=None, *, gate=None, deadline=None):
    deadline = deadline if deadline is not None else time.monotonic() + POLL_DEADLINE
    gate = gate or regate
    digest = None
    if operation == "deploy":
        with Path(bundle).open("rb") as source:
            digest = hashlib.file_digest(source, "sha256").hexdigest()
    while True:
        if time.monotonic() >= deadline:
            raise TimeoutError("Controller queue deadline exceeded; no new submission was made")
        if operation == "deploy":
            with Path(bundle).open("rb") as source:
                result = invoke(ssh, "release " + revision + " " + digest, source)
        else:
            result = invoke(ssh, "rollback")
        if result.get("status") != "busy":
            return poll(ssh, result, deadline)
        if result.get("job_id"):
            raise ValueError("Ambiguous busy response contains a started job; refusing retry")
        time.sleep(10)
        if time.monotonic() >= deadline:
            raise TimeoutError("Controller queue deadline exceeded; no new submission was made")
        gate(operation)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--operation", choices=("deploy", "rollback"), default="deploy")
    parser.add_argument("--sha", required=True)
    parser.add_argument("--bundle", type=Path)
    parser.add_argument("--receipt", type=Path)
    parser.add_argument("--verify-public", action="store_true")
    parser.add_argument("--public-url", default="")
    args = parser.parse_args()
    if not re.fullmatch(r"[0-9a-f]{40}", args.sha):
        parser.error("A full commit SHA is required")
    if args.verify_public:
        public_check(args.public_url, args.sha)
        return
    if not args.receipt or (args.operation == "deploy" and not args.bundle):
        parser.error("A receipt path and deploy bundle are required")
    host, user = os.environ["TENCENT_SSH_HOST"], os.environ["TENCENT_SSH_USER"]
    if (not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9.-]*", host)
            or not re.fullmatch(r"[a-z_][a-z0-9_-]{0,31}", user)):
        raise ValueError("Invalid SSH host or user")
    receipt = {"status": "unknown", "requested_revision": args.sha, "operation": args.operation}
    try:
        with tempfile.TemporaryDirectory(prefix="metaontoos-ssh-") as directory:
            base = Path(directory)
            key, hosts = base / "key", base / "known_hosts"
            key.write_text(os.environ["TENCENT_SSH_KEY"].strip() + "\n", encoding="utf-8")
            hosts.write_text(os.environ["TENCENT_SSH_KNOWN_HOSTS"].strip() + "\n", encoding="utf-8")
            key.chmod(0o600)
            hosts.chmod(0o600)
            if hosts.stat().st_size < 10:
                raise ValueError("A separately verified SSH host key is required")
            ssh = ["ssh", "-F", "/dev/null", "-T", "-i", str(key),
                   "-o", "IdentitiesOnly=yes", "-o", "BatchMode=yes",
                   "-o", "StrictHostKeyChecking=yes", "-o", "UserKnownHostsFile=" + str(hosts),
                   "-o", "ConnectTimeout=20", "-o", "ServerAliveInterval=15",
                   "-o", "ServerAliveCountMax=4", user + "@" + host]
            receipt = submit(ssh, args.operation, args.sha, args.bundle)
    except (TimeoutError, subprocess.TimeoutExpired):
        receipt = dict(receipt, status="unknown", error="transport_or_poll_timeout_no_resubmission")
    except Exception:
        receipt = dict(receipt, status="unknown", error="transport_or_controller_error")
    args.receipt.parent.mkdir(parents=True, exist_ok=True)
    args.receipt.write_text(json.dumps(receipt, indent=2) + "\n", encoding="utf-8")
    print(json.dumps(receipt, sort_keys=True))
    if receipt.get("status") != "success":
        raise SystemExit(1)
    revision = receipt.get("revision", "")
    if not re.fullmatch(r"[0-9a-f]{40}", revision):
        raise ValueError("Controller success omitted deployed full revision")
    if args.operation == "deploy" and revision != args.sha:
        raise ValueError("Controller deployed the wrong revision")
    if os.environ.get("GITHUB_OUTPUT"):
        with open(os.environ["GITHUB_OUTPUT"], "a", encoding="utf-8") as output:
            output.write("revision=" + revision + "\n")


if __name__ == "__main__":
    main()
