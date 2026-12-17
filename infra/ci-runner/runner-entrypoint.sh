#!/usr/bin/env bash
set -Eeuo pipefail

DATA_ROOT="${DATA_ROOT:-/data}"
RUNNER_DIR="$DATA_ROOT/runner"

mkdir -p "$DATA_ROOT/docker" "$DATA_ROOT/logs" "$DATA_ROOT/work" "$DATA_ROOT/home" "$RUNNER_DIR"
chmod 0700 "$DATA_ROOT/home" "$DATA_ROOT/logs"

# GitHub's HTTP/2 endpoint often stalls from mainland China; HTTP/1.1
# negotiates the smart-HTTP fetch reliably. Do NOT impose a low-speed cutoff:
# partial-clone blob downloads can be slow, and aborting them leaves
# actions/checkout with an invalid work tree. Persistent object caches live
# under DATA_ROOT/work. Clear timeout settings written by older images.
git config --global http.version HTTP/1.1
git config --global --unset-all http.lowSpeedLimit >/dev/null 2>&1 || true
git config --global --unset-all http.lowSpeedTime >/dev/null 2>&1 || true

# For this private repository, fetch actions/checkout over SSH on port 443 with
# a dedicated read-only deploy key. HTTPS smart-HTTP to github.com can stall
# indefinitely from this network; the SSH transport has been stable. The key is
# provisioned once on the persistent volume, never baked into the image.
GITHUB_SSH_KEY="$DATA_ROOT/home/.ssh/github_ci_ed25519"
if [[ -f "$GITHUB_SSH_KEY" ]]; then
  chmod 0600 "$GITHUB_SSH_KEY" "$DATA_ROOT/home/.ssh/known_hosts"
  git config --global --replace-all url."ssh://git@ssh.github.com:443/".insteadOf "https://github.com/"
  git config --global core.sshCommand "ssh -o BatchMode=yes -o IdentitiesOnly=yes -o IdentityFile=$GITHUB_SSH_KEY -o UserKnownHostsFile=$DATA_ROOT/home/.ssh/known_hosts"
fi

# The runner otherwise empties _work/_actions and re-downloads action archives
# from codeload.github.com on every job. Archives here are keyed by the pinned
# full commit SHA; a miss still falls back to a normal download.
export ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE="$DATA_ROOT/action-archive-cache"
mkdir -p "$ACTIONS_RUNNER_ACTION_ARCHIVE_CACHE"

# The runner distribution is baked into the image, but its registration and
# self-updated binaries live on the bounded persistent volume.
if [[ ! -x "$RUNNER_DIR/run.sh" ]]; then
  echo "[runner-entrypoint] seeding runner distribution into $RUNNER_DIR"
  cp -a /opt/actions-runner/. "$RUNNER_DIR/"
fi

echo "[runner-entrypoint] starting isolated Docker daemon"
rm -f /var/run/docker.pid /var/run/docker.sock
dockerd \
  --host=unix:///var/run/docker.sock \
  --data-root="$DATA_ROOT/docker" \
  --exec-root=/run/docker \
  --pidfile=/var/run/docker.pid \
  --storage-driver=overlay2 \
  --log-driver=local \
  --log-opt max-size=10m \
  --log-opt max-file=3 \
  --registry-mirror=https://mirror.ccs.tencentyun.com \
  --registry-mirror=https://docker.1ms.run \
  --registry-mirror=https://docker.1panel.live \
  >>"$DATA_ROOT/logs/dockerd.log" 2>&1 &
DOCKERD_PID=$!

cleanup() {
  local rc=$?
  # Signal the actual listener first so it can tell GitHub it is going away;
  # otherwise the service account keeps the old session and a recreated
  # container fails with "A session for this runner already exists".
  local listener_pids
  listener_pids="$(pgrep -f '^/data/runner/bin/Runner.Listener' || true)"
  if [[ -n "$listener_pids" ]]; then
    # shellcheck disable=SC2086
    kill -TERM $listener_pids 2>/dev/null || true
  fi
  if [[ -n "${RUNNER_PID:-}" ]] && kill -0 "$RUNNER_PID" 2>/dev/null; then
    kill -TERM "$RUNNER_PID" 2>/dev/null || true
    wait "$RUNNER_PID" 2>/dev/null || true
  fi
  if kill -0 "$DOCKERD_PID" 2>/dev/null; then
    kill -TERM "$DOCKERD_PID" 2>/dev/null || true
    wait "$DOCKERD_PID" 2>/dev/null || true
  fi
  exit "$rc"
}
trap cleanup EXIT INT TERM

DOCKER_READY=0
for _ in $(seq 1 150); do
  if docker info >/dev/null 2>&1; then
    DOCKER_READY=1
    break
  fi
  if ! kill -0 "$DOCKERD_PID" 2>/dev/null; then
    echo "[runner-entrypoint] dockerd exited during startup" >&2
    tail -n 80 "$DATA_ROOT/logs/dockerd.log" >&2 || true
    exit 1
  fi
  sleep 1
done
if [[ "$DOCKER_READY" != 1 ]]; then
  echo "[runner-entrypoint] dockerd did not become ready" >&2
  tail -n 80 "$DATA_ROOT/logs/dockerd.log" >&2 || true
  exit 1
fi
docker version --format 'inner dockerd {{.Server.Version}} / client {{.Client.Version}}'

cd "$RUNNER_DIR"
until [[ -f "$RUNNER_DIR/.runner" && -f "$RUNNER_DIR/.credentials" ]]; do
  echo "[runner-entrypoint] waiting for one-time registration (configure-runner)"
  sleep 3
done

echo "[runner-entrypoint] starting GitHub Actions runner $RUNNER_NAME"
./run.sh &
RUNNER_PID=$!
wait "$RUNNER_PID"
