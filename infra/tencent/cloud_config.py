"""One-time cloud configuration. Existing credentials are never regenerated."""
import argparse
import base64
import hashlib
import hmac
import json
from pathlib import Path
import re
import secrets
import time

FILES = ('backend-config.json','infrastructure.env','bootstrap.json','database-admin.json','deployment.json','init-roles.sql')

def write_private(path, data):
    with path.open('x',encoding='utf8',newline='\n') as stream:
        path.chmod(0o600)
        stream.write(data if isinstance(data,str) else json.dumps(data,indent=2)+'\n')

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
    write_private(root/'bootstrap.json',{'email':email.lower(),'token':token})
    write_private(root/'database-admin.json',{'databaseUrl':f'postgres://postgres:{db_password}@127.0.0.1:56422/postgres'})
    write_private(root/'backend-config.json',{'databaseUrl':f'postgres://metaontoos_ontology_app:{app_password}@127.0.0.1:56422/postgres','apiToken':secrets.token_hex(32),'vaultKey':secrets.token_urlsafe(32),'port':3104,'workspaceId':'cloud-platform','operatorId':'cloud-administrator','webOrigin':origin,'auth':{'url':'http://127.0.0.1:56421','anonKey':jwt('anon',jwt_secret),'serviceRoleKey':jwt('service_role',jwt_secret),'bootstrapEmail':email.lower(),'bootstrapTokenHash':hashlib.sha256(token.encode()).hexdigest()}})
    write_private(root/'infrastructure.env',f'POSTGRES_PASSWORD={db_password}\nJWT_SECRET={jwt_secret}\nPUBLIC_ORIGIN={origin}\n')
    write_private(root/'init-roles.sql',f"ALTER USER postgres WITH PASSWORD '{db_password}';\nALTER USER supabase_auth_admin WITH PASSWORD '{db_password}';\n")
    # The mounted initializer is read by the container's postgres UID. The host
    # shared directory remains 0700; the DB already receives this password via env.
    (root/'init-roles.sql').chmod(0o644)
    write_private(root/'deployment.json',{'origin':origin,'administrator':email.lower()})

if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--shared',type=Path,default=Path('/srv/metaontoos/shared'))
    parser.add_argument('--origin',required=True)
    parser.add_argument('--email',default='admin@MetaOntoOS.com')
    args=parser.parse_args()
    configure(args.shared,args.origin,args.email)
    print('Cloud configuration ready. Private material withheld; user initializes administrator password.')
