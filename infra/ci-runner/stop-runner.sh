#!/usr/bin/env bash
set -Eeuo pipefail
if docker container inspect metaontoos-ci-runner >/dev/null 2>&1; then
  docker stop -t 90 metaontoos-ci-runner >/dev/null || true
fi
