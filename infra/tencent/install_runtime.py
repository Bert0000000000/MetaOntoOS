"""Install only the dedicated MetaOntoOS units and proxy configuration."""
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.parse import urlsplit

def nginx_config(origin,tls):
    host=urlsplit(origin).hostname
    if not re.fullmatch(r'[a-z0-9.-]+',host or '') or origin!='https://'+host:
        raise ValueError('Deployment requires one canonical HTTPS hostname')
    # Whitelist browser headers. Caller identity and all forwarded headers are dropped.
    headers=f'''
        proxy_pass_request_headers off;
        proxy_set_header Host {host};
        proxy_set_header Origin $http_origin;
        proxy_set_header Cookie $http_cookie;
        proxy_set_header Accept $http_accept;
        proxy_set_header Accept-Language $http_accept_language;
        proxy_set_header Content-Type $http_content_type;
        proxy_set_header Authorization $http_authorization;
        proxy_set_header X-MetaOntoOS-Account-Match $http_x_metaontoos_account_match;
        proxy_set_header Sec-Fetch-Site $http_sec_fetch_site;
        proxy_set_header Sec-WebSocket-Key $http_sec_websocket_key;
        proxy_set_header Sec-WebSocket-Version $http_sec_websocket_version;
        proxy_set_header Sec-WebSocket-Protocol $http_sec_websocket_protocol;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $metaontoos_connection;
        proxy_http_version 1.1;
        proxy_buffering off;
        proxy_read_timeout 1800s;
        client_max_body_size 32m;
'''
    text='map $http_upgrade $metaontoos_connection { default upgrade; "" close; }\n'
    text+='server { listen 127.0.0.1:56421; location /auth/v1/ { proxy_pass http://127.0.0.1:56420/; } }\n'
    text+=f'''server {{ listen 127.0.0.1:3105; location = /metaontoos-platform/recognition-inference {{
        proxy_pass http://127.0.0.1:3103; {headers}
    }} location / {{ return 404; }} }}
server {{ listen 127.0.0.1:9080; server_name {host};
    location = /_metaontoos/release.json {{ alias /srv/metaontoos/state/current-release.json; default_type application/json; add_header Cache-Control no-store; }}
    location / {{ proxy_pass http://127.0.0.1:3103; {headers} }}
}}
'''
    if tls:
        text+=f'''server {{ listen 80; server_name {host};
    location /.well-known/acme-challenge/ {{ root /var/lib/metaontoos-acme; }}
    location / {{ return 308 https://{host}$request_uri; }}
}}
server {{ listen 443 ssl; server_name {host};
    if ($host != {host}) {{ return 444; }}
    ssl_certificate /etc/letsencrypt/live/{host}/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/{host}/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always;
    location = /_metaontoos/release.json {{ alias /srv/metaontoos/state/current-release.json; default_type application/json; add_header Cache-Control no-store; add_header Strict-Transport-Security "max-age=31536000; includeSubDomains" always; }}
    location / {{ proxy_pass http://127.0.0.1:3103; {headers} }}
}}
'''
    return text

def service_unit(kind,release):
    if kind not in ('api','web') or not re.fullmatch(r'/srv/metaontoos/releases/[a-f0-9]{40}',release.as_posix()):
        raise ValueError('Verified full cloud release directory required')
    return f'''[Unit]
Description=MetaOntoOS {kind}
After=network-online.target docker.service
Requires=docker.service
[Service]
Type=simple
User=ubuntu
Group=ubuntu
SupplementaryGroups=docker
WorkingDirectory=/srv/metaontoos/current
Environment=PATH=/opt/metaontoos-node/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin
Environment=TSX_TSCONFIG_PATH={release.as_posix()}/backend/tsconfig.json
EnvironmentFile=/srv/metaontoos/state/release.env
ExecStart=/opt/metaontoos-node/bin/node /srv/metaontoos/current/infra/tencent/start.mjs {kind}
Restart=on-failure
RestartSec=5
TimeoutStopSec=60
KillMode=control-group
UMask=0077
NoNewPrivileges=true
[Install]
WantedBy=multi-user.target
'''

def main():
    if os.geteuid()!=0: raise SystemExit('Run the runtime installer as root')
    shared=Path('/srv/metaontoos/shared')
    origin=json.loads((shared/'deployment.json').read_text())['origin']
    host=urlsplit(origin).hostname
    release=Path('/srv/metaontoos/current').resolve(strict=True)
    units={kind:service_unit(kind,release) for kind in ('api','web')}
    Path('/etc/nginx/conf.d/metaontoos.conf').write_text(nginx_config(origin,Path('/etc/letsencrypt/live',host,'fullchain.pem').is_file()))
    for kind,unit in units.items():
        Path('/etc/systemd/system/metaontoos-'+kind+'.service').write_text(unit)
    subprocess.run(['nginx','-t'],check=True)
    subprocess.run(['systemctl','daemon-reload'],check=True)
    subprocess.run(['systemctl','enable','metaontoos-api','metaontoos-web'],check=True)
    subprocess.run(['systemctl','reload','nginx'],check=True)

if __name__=='__main__': main()
