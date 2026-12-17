#!/usr/bin/env bash
# Run as root on the Tencent Lighthouse host after uploading this directory.
set -Eeuo pipefail

SRC_DIR="${1:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
BASE=/opt/metaontoos-ci-runner
DATA_IMG="$BASE/data.img"
DATA_DIR="$BASE/data"
IMAGE=metaontoos-ci-runner:2.339.1
CONTAINER=metaontoos-ci-runner

if [[ "$(id -u)" != 0 ]]; then
  echo "install.sh must run as root" >&2
  exit 1
fi
for f in Dockerfile runner-entrypoint.sh configure-runner.sh setup-github-ssh.sh start-runner.sh stop-runner.sh metaontoos-ci-runner.service README.md; do
  test -f "$SRC_DIR/$f" || { echo "missing build input: $f" >&2; exit 1; }
done

AVAIL_KB="$(df --output=avail -k / | awk 'NR==2 {print $1}')"
if (( AVAIL_KB < 8 * 1024 * 1024 )); then
  echo "Refusing to install: less than 8 GiB free on / (${AVAIL_KB} KiB available)." >&2
  exit 1
fi

mkdir -p "$BASE/src" "$DATA_DIR"
install -m 0600 "$SRC_DIR/Dockerfile" "$BASE/src/Dockerfile"
install -m 0755 "$SRC_DIR/runner-entrypoint.sh" "$BASE/src/runner-entrypoint.sh"
install -m 0755 "$SRC_DIR/configure-runner.sh" "$BASE/src/configure-runner.sh"
install -m 0755 "$SRC_DIR/setup-github-ssh.sh" "$BASE/setup-github-ssh.sh"
install -m 0644 "$SRC_DIR/README.md" "$BASE/src/README.md"
install -m 0755 "$SRC_DIR/start-runner.sh" "$BASE/start-runner.sh"
install -m 0755 "$SRC_DIR/stop-runner.sh" "$BASE/stop-runner.sh"
install -m 0644 "$SRC_DIR/metaontoos-ci-runner.service" /etc/systemd/system/metaontoos-ci-runner.service

# Bounded ext4 volume: runner state, inner Docker data and caches cannot grow
# past this sparse image file. It is created only once and preserved on reruns.
if [[ ! -f "$DATA_IMG" ]]; then
  echo "Creating 14 GiB sparse ext4 data volume at $DATA_IMG"
  truncate -s 14G "$DATA_IMG"
  mkfs.ext4 -q -m 0 -L metaontoos-ci-data -F "$DATA_IMG"
fi

if ! mountpoint -q "$DATA_DIR"; then
  mount -o loop,noatime "$DATA_IMG" "$DATA_DIR"
fi

echo "Building $IMAGE (server-side build; may take several minutes) ..."
BUILD_ARGS=()
if [[ -n "${RUNNER_DOWNLOAD_URL:-}" ]]; then
  BUILD_ARGS+=(--build-arg "RUNNER_DOWNLOAD_URL=$RUNNER_DOWNLOAD_URL")
fi
if [[ -n "${ACTIONLINT_DOWNLOAD_URL:-}" ]]; then
  BUILD_ARGS+=(--build-arg "ACTIONLINT_DOWNLOAD_URL=$ACTIONLINT_DOWNLOAD_URL")
fi
docker build --pull=false --network=host "${BUILD_ARGS[@]}" -t "$IMAGE" "$BASE/src"

systemctl daemon-reload
systemctl enable metaontoos-ci-runner.service
if ! systemctl restart metaontoos-ci-runner.service; then
  systemctl status metaontoos-ci-runner.service --no-pager || true
  docker logs --tail 80 "$CONTAINER" || true
  exit 1
fi
systemctl is-active metaontoos-ci-runner.service
docker ps --filter "name=^/${CONTAINER}$" --format '{{.Names}} {{.Status}} {{.Image}}'
