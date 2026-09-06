"""Add pure Control seam canonical compatibility helpers.

Revision ID: 0003a_control_seam_canonical_v1
Revises: 0003_runtime_employee_artifact_core_v1
Owner: Runtime/Artifact DRI; bounded Task3B.3b compatibility prerequisite.
"""

from __future__ import annotations

from alembic import op

revision = "0003a_control_seam_canonical_v1"
down_revision = "0003_runtime_employee_artifact_core_v1"
branch_labels = None
depends_on = None

FUNCTIONS = (
    ("runtime_control_receipt_digest_v1", "jsonb"),
    ("runtime_control_binding_from_parameters_v1", "jsonb"),
    ("runtime_control_binding_parameters_v1", "jsonb"),
    ("runtime_control_validate_binding_v1", "jsonb"),
    ("runtime_control_require_shape_v1", "jsonb, jsonb"),
    ("runtime_control_seam_digest_v1", "text, text, jsonb"),
    ("runtime_control_seam_json_v1", "jsonb"),
)


def upgrade() -> None:
    op.execute(
        """
        CREATE FUNCTION public.runtime_control_seam_json_v1(input_value jsonb)
        RETURNS text AS $$
        DECLARE result text;
        DECLARE entry record;
        DECLARE item jsonb;
        DECLARE parts text[] := ARRAY[]::text[];
        BEGIN
            CASE jsonb_typeof(input_value)
            WHEN 'object' THEN
                FOR entry IN SELECT key,value FROM jsonb_each(input_value) ORDER BY key COLLATE "C"
                LOOP
                    IF entry.key !~ '^[A-Za-z_][A-Za-z_0-9]*$' THEN
                        RAISE EXCEPTION 'seam profile requires ASCII identifier keys';
                    END IF;
                    parts := array_append(parts, to_json(entry.key)::text || chr(58)
                        || public.runtime_control_seam_json_v1(entry.value));
                END LOOP;
                RETURN '{' || array_to_string(parts, ',') || '}';
            WHEN 'array' THEN
                FOR item IN SELECT value FROM jsonb_array_elements(input_value)
                LOOP
                    parts := array_append(parts, public.runtime_control_seam_json_v1(item));
                END LOOP;
                RETURN '[' || array_to_string(parts, ',') || ']';
            WHEN 'number' THEN
                result := input_value::text;
                IF result !~ '^(0|[1-9][0-9]*)$'
                   OR result::numeric > 9007199254740991 THEN
                    RAISE EXCEPTION 'number is outside control-seam-json-1';
                END IF;
                RETURN result;
            ELSE
                RETURN input_value::text;
            END CASE;
        END;
        $$ LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog, public;

        CREATE FUNCTION public.runtime_control_seam_digest_v1(
            object_type text, schema_version text, payload jsonb
        ) RETURNS text AS $$
        BEGIN
            IF object_type !~ '^[a-z][a-z0-9-]*$' OR schema_version !~ '^[0-9]+[.][0-9]+$' THEN
                RAISE EXCEPTION 'invalid seam digest domain';
            END IF;
            RETURN encode(public.digest(
                convert_to('metaplatform:control-seam-json-1:' || object_type || ':' || schema_version, 'UTF8')
                || decode('00','hex')
                || convert_to(public.runtime_control_seam_json_v1(payload),'UTF8'), 'sha256'), 'hex');
        END;
        $$ LANGUAGE plpgsql IMMUTABLE STRICT SET search_path = pg_catalog, public;

        CREATE FUNCTION public.runtime_control_require_shape_v1(payload jsonb, shape jsonb)
        RETURNS void AS $$
        DECLARE entry record;
        DECLARE item jsonb;
        DECLARE raw text;
        DECLARE kind text;
        DECLARE valid boolean;
        BEGIN
            IF jsonb_typeof(payload) IS DISTINCT FROM 'object'
               OR (SELECT count(*) FROM jsonb_object_keys(payload))
                  <> (SELECT count(*) FROM jsonb_object_keys(shape))
               OR EXISTS (SELECT 1 FROM jsonb_object_keys(shape) k WHERE NOT payload ? k) THEN
                RAISE EXCEPTION 'missing or unknown required wire field';
            END IF;
            PERFORM public.runtime_control_seam_json_v1(payload);
            FOR entry IN SELECT key,value FROM jsonb_each_text(shape)
            LOOP
                item := payload -> entry.key;
                kind := entry.value;
                IF item = 'null'::jsonb AND right(kind,1) = '?' THEN CONTINUE; END IF;
                kind := rtrim(kind,'?');
                raw := payload ->> entry.key;
                valid := false;
                IF kind = 'integer' THEN
                    valid := jsonb_typeof(item) = 'number' AND item::text ~ '^(0|[1-9][0-9]*)$'
                        AND item::text::numeric <= 9007199254740991;
                ELSIF jsonb_typeof(item) = 'string' AND length(raw) > 0 THEN
                    CASE kind
                    WHEN 'uuid' THEN valid := raw::uuid::text = raw;
                    WHEN 'digest' THEN valid := raw ~ '^[a-f0-9]{64}$';
                    WHEN 'timestamp' THEN
                        valid := raw ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}([.][0-9]{6})?Z$'
                            AND public.runtime_canonical_timestamp(raw::timestamptz) = raw;
                    WHEN 'text' THEN valid := true;
                    ELSE valid := false;
                    END CASE;
                END IF;
                IF valid IS DISTINCT FROM true THEN
                    RAISE EXCEPTION 'invalid required wire field: %',entry.key;
                END IF;
            END LOOP;
        END;
        $$ LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public;

        CREATE FUNCTION public.runtime_control_validate_binding_v1(payload jsonb)
        RETURNS jsonb AS $$
        BEGIN
            PERFORM public.runtime_control_require_shape_v1(payload, '{"schema_version":"text","digest":"digest","kind":"text","tenant_id":"uuid","initiating_human_id":"uuid","employee_subject_id":"uuid","consumer_login":"text","operation":"text","resource_type":"text","resource_id":"uuid","predecessor_id":"uuid?","predecessor_version":"integer?","predecessor_digest":"digest?","candidate_payload_digest":"digest","natural_values_digest":"digest","command_digest":"digest","impact_digest":"digest?","run_id":"uuid","lease_id":"uuid","lease_epoch":"integer","host_session_id":"uuid","assignment_digest":"digest","runtime_policy_digest":"digest","action_version_digest":"digest","source_digest":"digest","policy_publication_id":"uuid","policy_publication_digest":"digest","policy_watermark":"integer","relationship_watermark":"integer","revocation_watermark":"integer","created_at":"timestamp","expires_at":"timestamp"}'::jsonb);
            IF payload->>'schema_version' <> '1.0' OR payload->>'kind' <> 'CONTROL_OPERATION'
                OR payload->>'operation' NOT IN ('create_draft','revise','publish','retire','revoke','archive')
                OR payload->>'resource_type' NOT IN ('user_profiles','user_preferences','preference_candidates','user_consents','projection_revocations','saved_views','my_work_view_state','identity_links','organization_units','positions_groups','dynamic_roles','permission_definitions','permission_packages','relationship_tuples','policy_versions','role_assignments','sod_rules','delegation_grants','service_principals','access_review_campaigns','tenant_domains','config_schemas','tenant_configs','config_releases','feature_flags','quotas','dictionaries','notification_channels','notification_templates','themes_locales','retention_policies') THEN
                RAISE EXCEPTION 'wrong binding contract/operation/resource';
            END IF;
            IF payload->>'operation' = 'create_draft' THEN
                IF payload->'predecessor_id' <> 'null'::jsonb
                   OR payload->'predecessor_version' <> 'null'::jsonb
                   OR payload->'predecessor_digest' <> 'null'::jsonb THEN
                    RAISE EXCEPTION 'create_draft must have null predecessor';
                END IF;
            ELSIF payload->'predecessor_id' = 'null'::jsonb
                  OR payload->'predecessor_version' = 'null'::jsonb
                  OR payload->'predecessor_digest' = 'null'::jsonb
                  OR (payload->>'predecessor_version')::numeric = 0 THEN
                RAISE EXCEPTION 'existing operation requires predecessor';
            END IF;
            IF (payload->>'expires_at')::timestamptz <= (payload->>'created_at')::timestamptz THEN
                RAISE EXCEPTION 'binding must expire after creation';
            END IF;
            IF payload->>'digest' <> public.runtime_control_seam_digest_v1(
                'control-operation-binding','1.0',payload - 'schema_version' - 'digest'
            ) THEN RAISE EXCEPTION 'binding digest mismatch'; END IF;
            RETURN payload;
        END;
        $$ LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public;

        CREATE FUNCTION public.runtime_control_binding_parameters_v1(payload jsonb)
        RETURNS jsonb AS $$
            SELECT jsonb_build_object(
                'operation','control-plane-governed', 'canonical_profile','control-seam-json-1',
                'binding_json', public.runtime_control_seam_json_v1(
                    public.runtime_control_validate_binding_v1(payload)));
        $$ LANGUAGE sql IMMUTABLE SET search_path = pg_catalog, public;

        CREATE FUNCTION public.runtime_control_binding_from_parameters_v1(parameters jsonb)
        RETURNS jsonb AS $$
        DECLARE binding jsonb;
        BEGIN
            PERFORM public.runtime_control_require_shape_v1(parameters,
                '{"operation":"text","canonical_profile":"text","binding_json":"text"}'::jsonb);
            IF parameters->>'operation' <> 'control-plane-governed'
               OR parameters->>'canonical_profile' <> 'control-seam-json-1' THEN
                RAISE EXCEPTION 'wrong binding transport profile';
            END IF;
            binding := public.runtime_control_validate_binding_v1((parameters->>'binding_json')::jsonb);
            IF public.runtime_control_seam_json_v1(binding) <> parameters->>'binding_json' THEN
                RAISE EXCEPTION 'binding transport must contain canonical JSON';
            END IF;
            RETURN binding;
        END;
        $$ LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public;

        CREATE FUNCTION public.runtime_control_receipt_digest_v1(payload jsonb)
        RETURNS text AS $$
        BEGIN
            PERFORM public.runtime_control_require_shape_v1(payload, '{"schema_version":"text","digest":"digest","kind":"text","tenant_id":"uuid","receipt_id":"uuid","action_plan_digest":"digest","approval_digest":"digest?","idempotency_key":"text","status":"text","effect_reference":"text","occurred_at":"timestamp"}'::jsonb);
            IF payload->>'schema_version' <> '1.0' OR payload->>'kind' <> 'EXECUTION_RECEIPT'
               OR payload->>'status' NOT IN ('SUCCEEDED','FAILED','INDETERMINATE','COMPENSATED') THEN
                RAISE EXCEPTION 'wrong Receipt contract';
            END IF;
            payload := payload - 'schema_version' - 'digest';
            IF payload->'approval_digest' = 'null'::jsonb THEN
                payload := payload - 'approval_digest';
            END IF;
            RETURN public.runtime_content_digest('execution-receipt','1.0',payload);
        END;
        $$ LANGUAGE plpgsql IMMUTABLE SET search_path = pg_catalog, public;

        """
    )
    for function_name, signature in FUNCTIONS:
        op.execute(
            f"REVOKE ALL ON FUNCTION public.{function_name}({signature}) FROM PUBLIC;"
        )


def downgrade() -> None:
    for function_name, signature in FUNCTIONS:
        op.execute(f"DROP FUNCTION public.{function_name}({signature});")
