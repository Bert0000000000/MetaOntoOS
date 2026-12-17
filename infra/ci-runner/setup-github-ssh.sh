#!/usr/bin/env bash
# Run as root on the Tencent Lighthouse host AFTER the runner container exists.
# Creates a dedicated read-only GitHub deploy key on the persistent runner
# volume and pins GitHub's SSH-over-443 host key. It never reads host SSH keys.
set -Eeuo pipefail
CONTAINER=metaontoos-ci-runner
docker exec "$CONTAINER" install -d -m 0700 /data/home/.ssh
docker exec "$CONTAINER" bash -c '
  set -Eeuo pipefail
  key=/data/home/.ssh/github_ci_ed25519
  known=/data/home/.ssh/known_hosts
  if [[ ! -f "$key" ]]; then
    ssh-keygen -q -t ed25519 -N "" -C metaontoos-tencent-runner-readonly -f "$key"
  fi
  chmod 0600 "$key"
  ssh-keyscan -p 443 -t ed25519 ssh.github.com > "$known"
  chmod 0600 "$known"
  cat "$key.pub"
'
cat <<'EOF'
Next, register the printed public key as a READ-ONLY deploy key (requires repo admin):
  gh api -X POST repos/Bert0000000000/MetaOntoOS/keys \
    -f title='metaontoos-tencent-runner-readonly' \
    -F read_only=true \
    -f key="$(sudo docker exec metaontoos-ci-runner cat /data/home/.ssh/github_ci_ed25519.pub)"
Then restart the runner so its entrypoint enables the SSH transport:
  sudo systemctl restart metaontoos-ci-runner
EOF
