#!/usr/bin/env bash
set -euo pipefail

: "${SPRINT12_RUNTIME_DB_PASSWORD:?SPRINT12_RUNTIME_DB_PASSWORD must be injected at runtime}"

psql \
  --username "${POSTGRES_USER}" \
  --dbname "${POSTGRES_DB}" \
  --set=runtime_api_password="${SPRINT12_RUNTIME_DB_PASSWORD}" \
  --set=ON_ERROR_STOP=1 \
  --file=/docker-entrypoint-initdb.d/10-runtime-roles.sql

if ! psql --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" --tuples-only --no-align \
  --command="SELECT 1 FROM pg_roles WHERE rolname = 'runtime_api'" | grep -q '^1$'; then
  escaped_password="${SPRINT12_RUNTIME_DB_PASSWORD//\'/\'\'}"
  psql --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" --set=ON_ERROR_STOP=1 \
    --command="CREATE ROLE runtime_api LOGIN PASSWORD '${escaped_password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOREPLICATION NOBYPASSRLS"
fi
psql --username "${POSTGRES_USER}" --dbname "${POSTGRES_DB}" --set=ON_ERROR_STOP=1 \
  --command="GRANT metaplatform_runtime_app TO runtime_api"
