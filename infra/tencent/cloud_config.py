"""One-time cloud configuration. Existing credentials are never regenerated."""
import argparse
import base64
import hashlib
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import tempfile
import time

FILES = ('backend-config.json','infrastructure.env','bootstrap.json','database-admin.json','deployment.json','init-roles.sql')
STORAGE_ENDPOINT='http://127.0.0.1:59000'
STORAGE_BUCKET='originals'

def write_private(path, data):
    with path.open('x',encoding='utf8',newline='\n') as stream:
        path.chmod(0o600)
        stream.write(data if isinstance(data,str) else json.dumps(data,indent=2)+'\n')

def replace_private(path, data):
    """Atomic 0600 rewrite that keeps the existing owner (the API runs as ubuntu)."""
    path=Path(path)
    previous=path.stat() if path.exists() else None
    fd,temp=tempfile.mkstemp(prefix=path.name+'.',dir=path.parent)
    try:
        with os.fdopen(fd,'w',encoding='utf8',newline='\n') as stream:
            stream.write(data if isinstance(data,str) else json.dumps(data,indent=2)+'\n')
        os.chmod(temp,0o600)
        if previous and os.name=='posix': os.chown(temp,previous.st_uid,previous.st_gid)
        os.replace(temp,path)
    finally:
        if os.path.exists(temp): os.unlink(temp)

def storage_config(access,secret):
    return {'provider':'s3','endpoint':STORAGE_ENDPOINT,'region':'us-east-1','bucket':STORAGE_BUCKET,
            'accessKeyId':access,'secretAccessKey':secret,'forcePathStyle':True}

def ensure_storage(root):
    """Add object storage to an existing installation without touching other credentials."""
    root=Path(root)
    config_path=root/'backend-config.json'
    env_path=root/'infrastructure.env'
    if not config_path.is_file() or not env_path.is_file():
        raise ValueError('Cloud configuration is missing; configure first')
    config=json.loads(config_path.read_text())
    lines=env_path.read_text().splitlines()
    values=dict(line.split('=',1) for line in lines if '=' in line and not line.startswith('#'))
    access=values.get('STORAGE_ACCESS_KEY') or 'mo'+secrets.token_hex(16)
    secret=values.get('STORAGE_SECRET_KEY') or secrets.token_urlsafe(32)
    if 'STORAGE_ACCESS_KEY' not in values or 'STORAGE_SECRET_KEY' not in values:
        lines=[line for line in lines if not line.startswith(('STORAGE_ACCESS_KEY=','STORAGE_SECRET_KEY='))]
        lines.extend([f'STORAGE_ACCESS_KEY={access}',f'STORAGE_SECRET_KEY={secret}'])
        replace_private(env_path,'\n'.join(lines)+'\n')
    stored=config.get('objectStorage')
    if not stored or stored.get('accessKeyId')!=access or stored.get('secretAccessKey')!=secret:
        config['objectStorage']=storage_config(access,secret)
        replace_private(config_path,json.dumps(config,indent=2)+'\n')
    print('Object storage configured; credentials withheld.')

def jwt(role, secret):
    enc=lambda value: base64.urlsafe_b64encode(json.dumps(value,separators=(',',':')).encode()).rstrip(b'=')
    content=enc({'alg':'HS256','typ':'JWT'})+b'.'+enc({'iss':'supabase','role':role,'iat':int(time.time()),'exp':int(time.time())+5*365*86400})
    return (content+b'.'+base64.urlsafe_b64encode(hmac.new(secret.encode(),content,hashlib.sha256).digest()).rstrip(b'=')).decode()

def configure(root,origin,email):
    if not re.fullmatch(r'https://[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?(?::[0-9]{1,5})?',origin) or not re.fullmatch(r'[^\s@]+@[^\s@]+\.[^\s@]+',email):
        raise ValueError('Canonical HTTPS origin and administrator email required')
    present=[(root/name).exists() for name in FILES]
    if any(present):
        if not all(present): raise ValueError('Partial configuration preserved; inspect before recovery')
        saved=json.loads((root/'deployment.json').read_text())
        if saved!={'origin':origin,'administrator':email.lower()}: raise ValueError('Existing cloud identity differs; configuration preserved')
        (root/'init-roles.sql').chmod(0o644)
        return
    root.mkdir(mode=0o700,parents=True,exist_ok=True)
    db_password=secrets.token_hex(32)
    app_password=secrets.token_hex(32)
    jwt_secret=secrets.token_hex(32)
    token=secrets.token_urlsafe(32)
    storage_access='mo'+secrets.token_hex(16)
    storage_secret=secrets.token_urlsafe(32)
    write_private(root/'bootstrap.json',{'email':email.lower(),'token':token})
    write_private(root/'database-admin.json',{'databaseUrl':f'postgres://postgres:{db_password}@127.0.0.1:56422/postgres'})
    write_private(root/'backend-config.json',{'databaseUrl':f'postgres://metaontoos_ontology_app:{app_password}@127.0.0.1:56422/postgres','apiToken':secrets.token_hex(32),'vaultKey':secrets.token_urlsafe(32),'port':3104,'workspaceId':'cloud-platform','operatorId':'cloud-administrator','webOrigin':origin,'objectStorage':storage_config(storage_access,storage_secret),'auth':{'url':'http://127.0.0.1:56421','anonKey':jwt('anon',jwt_secret),'serviceRoleKey':jwt('service_role',jwt_secret),'bootstrapEmail':email.lower(),'bootstrapTokenHash':hashlib.sha256(token.encode()).hexdigest()}})
    write_private(root/'infrastructure.env',f'POSTGRES_PASSWORD={db_password}\nJWT_SECRET={jwt_secret}\nPUBLIC_ORIGIN={origin}\nSTORAGE_ACCESS_KEY={storage_access}\nSTORAGE_SECRET_KEY={storage_secret}\n')
    write_private(root/'init-roles.sql',f"ALTER USER postgres WITH PASSWORD '{db_password}';\nALTER USER supabase_auth_admin WITH PASSWORD '{db_password}';\n")
    # The mounted initializer is read by the container's postgres UID. The host
    # shared directory remains 0700; the DB already receives this password via env.
    (root/'init-roles.sql').chmod(0o644)
    write_private(root/'deployment.json',{'origin':origin,'administrator':email.lower()})

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--shared',type=Path,default=Path('/srv/metaontoos/shared'))
    parser.add_argument('--origin')
    parser.add_argument('--email',default='admin@MetaOntoOS.com')
    parser.add_argument('--ensure-storage',action='store_true',help='Add object storage to an existing installation')
    args=parser.parse_args()
    if args.ensure_storage:
        ensure_storage(args.shared)
    else:
        if not args.origin:
            parser.error('--origin is required unless --ensure-storage is used')
        configure(args.shared,args.origin,args.email)
        print('Cloud configuration ready. Private material withheld; user initializes administrator password.')
