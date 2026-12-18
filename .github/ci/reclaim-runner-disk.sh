#!/usr/bin/env bash
# The self-hosted runner is shared across sequential jobs on one small root disk.
# Keep dependency installs, but discard rebuildable package caches and Docker
# build layers outside the workspace so a clean checkout is not starved by them.
set -euo pipefail

echo "Runner disk before ephemeral cache cleanup"
df -h "$GITHUB_WORKSPACE" "$HOME"

for path in "$HOME/.npm/_cacache" "$HOME/.cache/pip" "$HOME/.cache/ms-playwright"; do
  if [ -e "$path" ]; then
    du -sh "$path" 2>/dev/null || true
  fi
done

# npm ci restores exact lockfile packages; npm's content cache and pip's wheel
# cache are not runtime inputs. Keep the Playwright browser installation.
rm -rf -- "$HOME/.npm/_cacache" "$HOME/.cache/pip"

# Docker here is the runner's private inner daemon, never the host daemon that
# serves production. Each job gets fresh PostgreSQL/Neo4j services whose
# anonymous volumes otherwise accumulate across sequential jobs (observed:
# 81 volumes / ~6.4 GiB before one platform job ran out of space). Removing
# stopped containers first also releases images they still referenced, so the
# following pruning can reclaim previous jobs' resources. Docker never prunes
# a running service container, its active volumes, images or networks.
if command -v docker >/dev/null 2>&1; then
  echo "Reclaim unused inner Docker containers, volumes, networks, images and build cache"
  docker container prune --force || true
  docker volume prune --force || true
  docker network prune --force || true
  docker image prune --force || true
  docker builder prune --all --force || true
fi

# The Chromium install uses apt; downloaded .deb archives are not needed later.
if command -v sudo >/dev/null 2>&1; then
  sudo -n apt-get clean || true
fi

echo "Runner disk after ephemeral cache cleanup"
df -h "$GITHUB_WORKSPACE" "$HOME"

# The runner's /data is a sparse ext4 loop image on the shared host. Deleting
# files inside that filesystem alone does not return blocks to the host sparse
# file; discard them so the host keeps free space for production and the next
# job. Failure is non-fatal on filesystems that do not support FITRIM.
if command -v fstrim >/dev/null 2>&1 && [[ -d "${DATA_ROOT:-/data}" ]]; then
  sync
  fstrim -v "${DATA_ROOT:-/data}" || true
fi
