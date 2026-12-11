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
switched=0
demo_services_stopped=0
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
    if activate "$previous"; then result=failed_rolled_back; else result=failed_rollback_failed; fi
  elif [[ ${demo_services_stopped:-0} == 1 ]]; then
    # The reset stopped the old app before switching; restore it so a failed reset does not leave
    # the previous release offline.
    systemctl start metaontoos-api metaontoos-web || true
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
  # One-shot demo reset marker: backup PostgreSQL is already written by prepare_data; the reset
  # script copies the Neo4j data directory, clears business schemas and the kernel namespace, then
  # seeds one published demo type. The marker is removed from main immediately after acceptance.
  if [[ -f "$target/infra/tencent/DEMO_RESET" ]]; then
    echo 'DEMO_RESET starting'
    systemctl stop metaontoos-api metaontoos-web || true
    demo_services_stopped=1
    METAONTOOS_SHARED_ROOT="$root/shared" "$target/backend/node_modules/.bin/tsx" "$target/infra/tencent/demo-reset.ts" || return 1
    echo 'DEMO_RESET finished'
  fi
  # One-shot acceptance credential provisioning. The account email and action are logged; the
  # password never is. The marker, the script and the temporary password are removed from main in
  # the commit that follows acceptance, and the operator rotates the password afterwards.
  if [[ -f "$target/infra/tencent/RESET_ADMIN" ]]; then
    echo 'RESET_ADMIN starting'
    METAONTOOS_SHARED_ROOT="$root/shared" "$target/backend/node_modules/.bin/tsx" "$target/infra/tencent/reset-admin.ts" || return 1
    echo 'RESET_ADMIN finished'
  fi
  # One-shot workspace snapshot repair: the demo reset left `snapshot = '{}'`, which breaks every
  # legacy workspace-head read (recognition tasks) with KERNEL_NOT_READY even though all type
  # models are healthy. Bootstrap a valid empty snapshot at the current revision.
  if [[ -f "$target/infra/tencent/RESET_WORKSPACE" ]]; then
    echo 'RESET_WORKSPACE starting'
    METAONTOOS_SHARED_ROOT="$root/shared" "$target/backend/node_modules/.bin/tsx" "$target/infra/tencent/reset-workspace.ts" || return 1
    systemctl restart metaontoos-api || return 1
    echo 'RESET_WORKSPACE finished'
  fi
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
