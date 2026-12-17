#!/usr/bin/env bash
# Host-side launcher (installed as root at /opt/metaontoos-ci-runner/start-runner.sh).
set -Eeuo pipefail

BASE=/opt/metaontoos-ci-runner
DATA_IMG="$BASE/data.img"
DATA_DIR="$BASE/data"
CONTAINER=metaontoos-ci-runner
IMAGE=metaontoos-ci-runner:2.339.1

mkdir -p "$DATA_DIR"
if ! mountpoint -q "$DATA_DIR"; then
  mount -o loop,noatime "$DATA_IMG" "$DATA_DIR"
fi

DESIRED_IMAGE_ID="$(docker image inspect --format '{{.Id}}' "$IMAGE")"
CURRENT_IMAGE_ID="$(docker container inspect --format '{{.Image}}' "$CONTAINER" 2>/dev/null || true)"
if [[ -n "$CURRENT_IMAGE_ID" && "$CURRENT_IMAGE_ID" != "$DESIRED_IMAGE_ID" ]]; then
  echo "Recreating $CONTAINER to apply the updated runner image."
  docker stop -t 90 "$CONTAINER" >/dev/null 2>&1 || true
  docker rm "$CONTAINER" >/dev/null
  CURRENT_IMAGE_ID=""
fi

if [[ -n "$CURRENT_IMAGE_ID" ]]; then
  docker start "$CONTAINER" >/dev/null
else
  docker run -d \
    --name "$CONTAINER" \
    --hostname "$CONTAINER" \
    --privileged \
    --cpus 3 \
    --cpu-shares 512 \
    --memory 10g \
    --memory-swap 10g \
    --memory-reservation 8g \
    --pids-limit 4096 \
    --ulimit nofile=1048576:1048576 \
    --blkio-weight 200 \
    --stop-timeout 90 \
    --log-driver local \
    --log-opt max-size=10m \
    --log-opt max-file=3 \
    --mount "type=bind,source=$DATA_DIR,target=/data" \
    --mount type=bind,source=/etc/localtime,target=/etc/localtime,readonly \
    --env TZ=Asia/Shanghai \
    --env RUNNER_NAME=metaontoos-tencent-1 \
    "$IMAGE" >/dev/null
fi

echo "Container $CONTAINER started."
