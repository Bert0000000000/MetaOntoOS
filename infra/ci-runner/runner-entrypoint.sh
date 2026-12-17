#!/usr/bin/env bash
set -Eeuo pipefail

DATA_ROOT="${DATA_ROOT:-/data}"
RUNNER_DIR="$DATA_ROOT/runner"

mkdir -p "$DATA_ROOT/docker" "$DATA_ROOT/logs" "$DATA_ROOT/work" "$DATA_ROOT/home" "$RUNNER_DIR"
chmod 0700 "$DATA_ROOT/home" "$DATA_ROOT/logs"

# GitHub's main HTTPS endpoint is frequently slow from mainland China.
# HTTP/1.1 plus a low-speed cutoff prevents a half-open fetch from hanging a
# job indefinitely; the runner keeps its git object cache in DATA_ROOT/work.
git config --global http.version HTTP/1.1
git config --global http.lowSpeedLimit 1000
git config --global http.lowSpeedTime 60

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
