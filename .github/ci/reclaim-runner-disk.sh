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

# Docker is used by the image-build and personal-runtime regressions. Pruning
# builder cache and dangling (untagged) layers never removes a tagged image or
# a running container, including the deployed production and rollback images.
if command -v docker >/dev/null 2>&1; then
  echo "Reclaim Docker build cache and dangling layers"
  docker builder prune --force || true
  docker image prune --force || true
fi

# The Chromium install uses apt; downloaded .deb archives are not needed later.
if command -v sudo >/dev/null 2>&1; then
  sudo -n apt-get clean || true
fi

echo "Runner disk after ephemeral cache cleanup"
df -h "$GITHUB_WORKSPACE" "$HOME"
