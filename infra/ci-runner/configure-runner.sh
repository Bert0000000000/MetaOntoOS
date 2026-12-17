#!/usr/bin/env bash
set -Eeuo pipefail
umask 077

: "${REPO_URL:?REPO_URL is required}"
RUNNER_NAME="${RUNNER_NAME:-metaontoos-tencent-1}"
RUNNER_LABELS="${RUNNER_LABELS:-metaontoos-ci,metaontoos-isolated,tencent-cloud}"
DATA_ROOT="${DATA_ROOT:-/data}"
RUNNER_DIR="$DATA_ROOT/runner"

IFS= read -r RUNNER_TOKEN
# Bash strips the line feed, but a token piped from Windows may still carry
# a trailing carriage return which config.sh rejects in an HTTP header.
RUNNER_TOKEN="${RUNNER_TOKEN%$'\r'}"
if [[ -z "$RUNNER_TOKEN" ]]; then
  echo "A one-time runner registration token must be supplied on stdin." >&2
  exit 1
fi

cd "$RUNNER_DIR"
if [[ -f .runner ]]; then
  echo "Runner is already configured; refusing to overwrite its registration."
  exit 0
fi

./config.sh --unattended \
  --url "$REPO_URL" \
  --token "$RUNNER_TOKEN" \
  --name "$RUNNER_NAME" \
  --labels "$RUNNER_LABELS" \
  --work "$DATA_ROOT/work" \
  --replace
unset RUNNER_TOKEN
