#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
export PATH=/opt/metaontoos-node/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
root=/srv/metaontoos
state=$root/state
mkdir -p "$state" "$root/backups"
if [[ ${METAONTOOS_CI_LOCK_HELD:-0} != 1 ]]; then
  exec 9>"$state/release.lock"
  flock -n 9 || { echo 'Another release holds the lock'; exit 1; }
fi
previous=$(readlink -f "$root/current" || true)
previous_revision=${previous##*/}
[[ $previous_revision =~ ^[a-f0-9]{40}$ ]] || previous_revision=''
operation=${1:?Select revision or rollback}
if [[ $operation == rollback ]]; then
  target=$(readlink -f "$root/previous")
  revision=${target##*/}
else
  revision=$operation
  target=$root/releases/$revision
fi
[[ $revision =~ ^[a-f0-9]{40}$ && $target == "$root/releases/$revision" && -d $target ]] || { echo 'Invalid release target'; exit 1; }
if [[ $operation == rollback && ! -f $target/backend/scripts/migrate-ontology-type-keys.ts && -f $root/current/backend/scripts/migrate-ontology-type-keys.ts ]]; then
  # The backup only reverses the nodes rewritten at cutover. After a typed release has served
  # writes, newly created typed nodes cannot be represented by the legacy binary.
  echo 'Typed ontology keys are a one-way upgrade; automatic rollback to a pre-migration release is unsupported.' >&2
  exit 1
fi
switched=0
type_keys_stopped=0
type_keys_migrated=0
type_keys_worker=''
type_keys_backup=''
type_keys_config=''
write_result() {
  python3 - "$state" "$1" "$revision" "$previous_revision" <<'PY'
import json,os,sys,time
from pathlib import Path
root,status,revision,previous=sys.argv[1:]
p=Path(root)/'release-result.json'
q=p.with_suffix('.tmp')
active=(Path(root).parent/'current').resolve()
active_revision=active.name if active.parent==Path(root).parent/'releases' else None
q.write_text(json.dumps({'status':status,'revision':active_revision,'attempted_revision':revision,'previous_revision':previous or None,'finished_at':int(time.time())}))
os.replace(q,p)
PY
}
prepare_data() {
  local selected=$1
  python3 "$selected/infra/tencent/cloud_config.py" --shared "$root/shared" --ensure-storage || return
  # Embedding settings come from the host environment or a private 0600 file, never the repository.
  if [[ -e "$root/shared/embedding.env" ]]; then
    python3 "$selected/infra/tencent/cloud_config.py" --shared "$root/shared" --ensure-embedding --embedding-env "$root/shared/embedding.env" || return
  else
    python3 "$selected/infra/tencent/cloud_config.py" --shared "$root/shared" --ensure-embedding || return
  fi
  python3 "$selected/infra/tencent/ontology_cloud.py" prepare || return
  local compose=(docker compose --env-file "$root/shared/infrastructure.env" --env-file "$root/shared/ontology.env" -f "$selected/infra/tencent/compose.yml")
  # Registry timeouts while pulling storage/db/auth are transient; bounded retries reuse the layers.
  local attempt
  for attempt in 1 2 3; do
    if "${compose[@]}" up -d --wait db auth storage; then break; fi
    if [[ $attempt == 3 ]]; then return 1; fi
    echo "Infrastructure containers failed to start (attempt $attempt/3); retrying." >&2
    sleep 15
  done
  node "$selected/infra/tencent/storage_bucket.mjs" || return
  local backup="$root/backups/pre-$revision.sql"
  if [[ ! -e $backup ]]; then
    "${compose[@]}" exec -T db pg_dumpall -U supabase_admin > "$backup.partial" || return
    test -s "$backup.partial" || return
    mv -n "$backup.partial" "$backup" || return
  fi
  test -s "$backup" || return
  node "$selected/infra/tencent/migrate.mjs" || return
  # The ANN index is derived from the configured model; it is created after the embeddings table exists.
  METAONTOOS_API_CONFIG="$root/shared/backend-config.json" METAONTOOS_ADMIN_CONFIG="$root/shared/database-admin.json" node "$selected/backend/node_modules/.bin/tsx" "$selected/backend/scripts/ensure-knowledge-ann.ts" || return
  "${compose[@]}" up -d --wait ontology || return
  python3 "$selected/infra/tencent/ontology_cloud.py" activate || return
}
migrate_type_keys() {
  local selected=$1
  local script="$selected/backend/scripts/migrate-ontology-type-keys.ts"
  # Releases before the typed-key cutover have no migration and keep their old behaviour.
  [[ -f $script ]] || return 0
  local config="$root/shared/backend-config.json"
  local tsx="$selected/backend/node_modules/.bin/tsx"
  [[ -f $config && -f $tsx ]] || { echo 'Type-key migration prerequisites are missing.' >&2; return 1; }
  local stamp
  stamp=$(date -u +%Y%m%dT%H%M%SZ)
  local audit="$state/ontology-type-keys-audit-$revision-$stamp-$$.json"
  local report="$state/ontology-type-keys-apply-$revision-$stamp-$$.json"
  if ! node "$tsx" "$script" --dry-run --api-config="$config" --report="$audit"; then
    echo 'Type-key audit requires attention; no graph or service was changed.' >&2
    return 1
  fi
  local planned
  planned=$(python3 - "$audit" <<'PY'
import json,sys
try:
    report=json.load(open(sys.argv[1],encoding='utf-8'))
except Exception:
    raise SystemExit(1)
if (report.get('mode')!='audit' or report.get('writesPerformed')!=0
        or report.get('issueCount')!=0 or type(report.get('plannedChanges')) is not int
        or report['plannedChanges']<0):
    raise SystemExit(1)
print(report['plannedChanges'])
PY
  ) || { echo 'Type-key audit report is invalid.' >&2; return 1; }
  type_keys_worker=$selected
  type_keys_config=$config
  type_keys_backup="$root/backups/type-keys-$revision-$stamp-$$.json"
  # No legacy writer may run during the final audit or the atomic typed-key rewrite.
  # The new API stays stopped until activation, and recovery restarts the old one only after a
  # verified inverse migration.
  systemctl stop metaontoos-api || return 1
  type_keys_stopped=1
  if ! node "$tsx" "$script" --apply --backup="$type_keys_backup" --api-config="$config" --report="$report"; then
    echo 'Type-key migration did not complete; recovery must verify the graph before restarting.' >&2
    return 1
  fi
  local outcome
  outcome=$(python3 - "$report" <<'PY'
import json,sys
try:
    report=json.load(open(sys.argv[1],encoding='utf-8'))
except Exception:
    raise SystemExit(1)
result=report.get('result')
if report.get('mode')!='apply' or result not in ('migrated','already-current'):
    raise SystemExit(1)
if result=='migrated' and (type(report.get('writesPerformed')) is not int or report['writesPerformed']<1):
    raise SystemExit(1)
print(result)
PY
  ) || { echo 'Type-key migration receipt is invalid.' >&2; return 1; }
  if [[ $outcome == migrated ]]; then
    type_keys_migrated=1
    printf '%s\n' "$type_keys_backup" > "$state/ontology-type-keys-backup.tmp"
    mv -f "$state/ontology-type-keys-backup.tmp" "$state/ontology-type-keys-backup"
  fi
  echo "Type-key migration result: $outcome (planned $planned)."
}
restore_type_keys() {
  [[ -n $type_keys_worker && -n $type_keys_config && -n $type_keys_backup && -s $type_keys_backup ]] || return 1
  node "$type_keys_worker/backend/node_modules/.bin/tsx" \
    "$type_keys_worker/backend/scripts/migrate-ontology-type-keys.ts" \
    --rollback="$type_keys_backup" --api-config="$type_keys_config" \
    --report="$state/ontology-type-keys-rollback-$revision-$$.json"
}
activate() {
  local selected=$1
  local selected_revision=${selected##*/}
  # Older rollback releases predate the engine. New releases must pass before any switch.
  if [[ -f "$selected/backend/scripts/check-reverse-engine.ts" ]]; then
    runuser -u ubuntu -- env PATH="$PATH" npm run check:engine --prefix "$selected/backend" || return
  fi
  if [[ -f "$selected/infra/tencent/ontology_cloud.py" ]]; then
    python3 "$selected/infra/tencent/ontology_cloud.py" verify || return
  fi
  if [[ -f "$selected/infra/tencent/storage_bucket.mjs" ]]; then
    node "$selected/infra/tencent/storage_bucket.mjs" || return
  fi
  ln -s "$selected" "$root/current.next" || return
  mv -Tf "$root/current.next" "$root/current" || return
  printf 'METAONTOOS_REVISION=%s\n' "$selected_revision" > "$state/release.env" || return
  python3 "$selected/infra/tencent/install_runtime.py" || return
  systemctl restart metaontoos-api || return
  for attempt in $(seq 1 90); do curl --silent --fail http://127.0.0.1:3104/health >/dev/null && break; sleep 2; done
  curl --silent --fail http://127.0.0.1:3104/health >/dev/null || return
  systemctl restart metaontoos-web || return
  for attempt in $(seq 1 90); do curl --silent --fail http://127.0.0.1:9080/login >/dev/null && break; sleep 2; done
  node "$selected/infra/tencent/verify.mjs" > "$state/verification-$selected_revision.json" || return
  printf '{"revision":"%s"}\n' "$selected_revision" > "$state/current-release.json" || return
  chmod 644 "$state/current-release.json" || return
}
recover() {
  local code=$?
  trap - ERR
  local failing=${BASH_COMMAND:-unknown}
  # Capture the failing lines before the rollback trace appends more output to the same log.
  local diag=''
  if [[ -s "$state/logs/$revision.log" ]]; then
    diag=$(tail -n 250 "$state/logs/$revision.log" | grep -aivE 'token|password|secret|api[_-]?key|authorization|bearer' | tail -n 16 | tr '\n' ' ' | cut -c1-2400 || true)
  fi
  [[ -n $diag ]] || diag="release.sh exited $code without matching log lines"
  diag="failing_command=${failing} ${diag}"
  local result=failed
  if [[ $switched == 1 && -n $previous_revision ]]; then
    if [[ $type_keys_migrated == 1 ]]; then
      if systemctl stop metaontoos-api && restore_type_keys; then
        type_keys_migrated=0
        if activate "$previous"; then result=failed_rolled_back; else result=failed_rollback_failed; fi
      else
        result=failed_type_key_rollback_failed
      fi
    elif [[ -f $target/backend/scripts/migrate-ontology-type-keys.ts && ! -f $previous/backend/scripts/migrate-ontology-type-keys.ts ]]; then
      # Starting a pre-typed release over a typed graph would silently miss or corrupt data.
      result=failed_key_schema_rollback_unsupported
    elif activate "$previous"; then result=failed_rolled_back; else result=failed_rollback_failed; fi
  elif [[ $type_keys_stopped == 1 ]]; then
    # The migration process may have committed just before its response was lost. Whenever a
    # backup exists, verify/restore legacy keys transactionally before starting the old API.
    if [[ $type_keys_migrated == 1 || ( -n $type_keys_backup && -s $type_keys_backup ) ]]; then
      if restore_type_keys; then
        type_keys_migrated=0
        if systemctl start metaontoos-api; then result=failed; else result=failed_restore_failed; fi
      else
        result=failed_type_key_rollback_failed
      fi
    elif systemctl start metaontoos-api; then
      result=failed
    else
      result=failed_restore_failed
    fi
  fi
  # Diagnostic-only: the worker log is root-private and the controller deliberately returns no
  # log content. When a release fails, expose a short, sanitized reason through the public
  # release marker so an operator can distinguish build/config/disk failures; revision stays the
  # still-active one, and the next successful release rewrites this file. This runs after the
  # rollback activation, because a successful rollback rewrites the same public marker.
  local active
  active=$(readlink -f "$root/current" 2>/dev/null || true)
  active=${active##*/}
  [[ $active =~ ^[a-f0-9]{40}$ ]] || active=''
  python3 - "$state" "$active" "$diag" <<'PY' || true
import json,os,sys
from pathlib import Path
root,revision,message=sys.argv[1:]
p=Path(root)/'current-release.json'
tmp=p.with_suffix('.diagnostic.tmp')
tmp.write_text(json.dumps({'revision':revision or None,'diagnostic':message},ensure_ascii=False))
os.replace(tmp,p)
try:p.chmod(0o644)
except OSError:pass
PY
  write_result "$result"
  exit "$code"
}
trap recover ERR
if [[ $operation != rollback ]]; then
  chown -R ubuntu:ubuntu "$target"
  cd "$target"
  # Existing hosts also need this preparation; bootstrap alone is not enough.
  if ! python3 -m pip --version >/dev/null 2>&1; then
    apt-get update -qq
    DEBIAN_FRONTEND=noninteractive apt-get install -y --no-install-recommends python3 python3-pip
  fi
  runuser -u ubuntu -- env PATH="$PATH" npm ci --prefix backend --ignore-scripts --no-audit --no-fund
  runuser -u ubuntu -- env PATH="$PATH" npm run setup:engine --prefix backend
  runuser -u ubuntu -- env PATH="$PATH" npm run check:engine --prefix backend
  runuser -u ubuntu -- env PATH="$PATH" npm ci --prefix frontend --ignore-scripts --no-audit --no-fund
  runuser -u ubuntu -- env PATH="$PATH" npm ci --prefix integrations/dsh-workbench --ignore-scripts --no-audit --no-fund
  runuser -u ubuntu -- env PATH="$PATH" npm run build --prefix frontend
  runuser -u ubuntu -- env PATH="$PATH" npm run setup --prefix integrations/dsh-workbench
  runuser -u ubuntu -- env PATH="$PATH" npm run build:platform --prefix integrations/dsh-workbench
  node --input-type=module -e "import {buildPersonalRuntime} from './integrations/dsh-workbench/scripts/build-personal-runtime.mjs'; await buildPersonalRuntime({image:'metaontoos-personal-dsh:$revision',debianMirror:'http://mirrors.cloud.tencent.com/debian'});"
  prepare_data "$target"
  migrate_type_keys "$target"
fi
switched=1
# A failed activation otherwise leaves only the last successful check in the log. Trace the
# activation commands so the sanitized failure marker identifies the exact failing step.
export PS4='+${BASH_SOURCE##*/}:${LINENO}: '
set -x
activate "$target"
set +x
if [[ -n $previous_revision && $previous_revision != "$revision" ]]; then
  ln -sfn "$previous" "$root/previous"
fi
if [[ $operation == rollback ]]; then write_result rolled_back; else write_result success; fi
echo "MetaOntoOS release $revision verified."
