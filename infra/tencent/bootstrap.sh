#!/usr/bin/env bash
# One-time host preparation; does not stop the legacy application or grant SSH access.
set -Eeuo pipefail
umask 077
[[ $(id -u) == 0 ]] || { echo 'Run bootstrap as root'; exit 1; }
origin=${1:?Canonical HTTPS origin required}
release=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")/../.." && pwd)
root=/srv/metaontoos
install -d -m 755 "$root" "$root/releases" "$root/state"
install -d -m 700 "$root/shared" "$root/backups"
python3 "$release/infra/tencent/cloud_config.py" --origin "$origin"
chown -R ubuntu:ubuntu "$root/shared"
chmod 755 "$root/state"
export DEBIAN_FRONTEND=noninteractive
apt-get update -qq
if ! command -v nginx >/dev/null; then systemctl mask nginx.service; fi
apt-get install -y --no-install-recommends ca-certificates curl xz-utils nginx certbot python3 python3-pip
systemctl unmask nginx.service
if [[ ! -x /opt/metaontoos-node/bin/node ]]; then
  staging=$(mktemp -d /tmp/metaontoos-node-XXXXXX)
  curl --fail --silent --show-error --location --retry 3 https://nodejs.org/dist/v24.22.0/node-v24.22.0-linux-x64.tar.xz --output "$staging/node.tar.xz"
  printf 'cc2f601cee82d9a5a233302fe307abc600727035fd7d2c3a3571755989e95008  %s\n' "$staging/node.tar.xz" | sha256sum --check
  install -d -m 755 /opt/metaontoos-node
  tar -xJf "$staging/node.tar.xz" -C /opt/metaontoos-node --strip-components=1
fi
[[ $(/opt/metaontoos-node/bin/node --version) == v24.22.0 ]] || { echo 'Unexpected cloud Node version'; exit 1; }
# The freshly installed nginx default listener would conflict with the old Docker site.
if [[ -L /etc/nginx/sites-enabled/default ]]; then
  mv /etc/nginx/sites-enabled/default /etc/nginx/sites-available/metaontoos-disabled-default
fi
python3 - "$release" <<'PY'
import importlib.util,json,sys
from pathlib import Path
source=Path(sys.argv[1])/'infra/tencent/install_runtime.py'
spec=importlib.util.spec_from_file_location('runtime',source); mod=importlib.util.module_from_spec(spec); spec.loader.exec_module(mod)
origin=json.loads(Path('/srv/metaontoos/shared/deployment.json').read_text())['origin']
Path('/etc/nginx/conf.d/metaontoos.conf').write_text(mod.nginx_config(origin,False))
PY
nginx -t
systemctl enable --now nginx
python3 "$release/infra/tencent/ontology_cloud.py" prepare
echo 'Independent host runtime prepared; legacy application and all data preserved.'
