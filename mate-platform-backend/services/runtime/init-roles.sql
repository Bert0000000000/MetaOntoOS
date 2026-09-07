-- Disposable Sprint 1.2 database only.  Production role provisioning belongs
-- to the signed deployment job; this file intentionally creates no broad
-- login or superuser role.
DO $$
DECLARE
  role_name text;
  owner_roles text[] := ARRAY[
    'metaplatform_control_plane_app',
    'metaplatform_runtime_app',
    'metaplatform_runtime_executor',
    'metaplatform_runtime_maintenance',
    'metaplatform_artifact_content_owner',
    'metaplatform_artifact_content_writer',
    'metaplatform_artifact_policy_reader',
    'metaplatform_artifact_storage_worker',
    'metaplatform_control_approval_owner',
    'metaplatform_control_fence_owner',
    'metaplatform_control_plane_storage',
    'metaplatform_control_database_executor',
    'metaplatform_policy_attestor',
    'metaplatform_order_insight_app',
    'metaplatform_control_plane_projection_owner'
  ];
BEGIN
  FOREACH role_name IN ARRAY owner_roles LOOP
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = role_name) THEN
      EXECUTE format(
        'CREATE ROLE %I NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS',
        role_name
      );
    END IF;
  END LOOP;
END
$$;
