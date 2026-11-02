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
from urllib.parse import urlsplit

FILES = ('backend-config.json','infrastructure.env','bootstrap.json','database-admin.json','deployment.json','init-roles.sql')
STORAGE_ENDPOINT='http://127.0.0.1:59000'
STORAGE_BUCKET='originals'
# Keys mirror backend/src/config.ts. Only these may enter the private runtime config.
EMBEDDING_ENV = {
    'METAONTOOS_EMBEDDING_ORIGIN': 'origin',
    'METAONTOOS_EMBEDDING_API_KEY': 'apiKey',
    'METAONTOOS_EMBEDDING_MODEL': 'model',
    'METAONTOOS_EMBEDDING_DIMENSION': 'dimension',
    'METAONTOOS_EMBEDDING_METRIC': 'metric',
    'METAONTOOS_EMBEDDING_PROVIDER': 'provider',
    'METAONTOOS_EMBEDDING_PATH': 'path',
}
EMBEDDING_REQUIRED = ('origin','apiKey','model','dimension','metric')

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

def read_embedding_env(path):
    """Strict KEY=VALUE parser: no shell evaluation, no unknown names, no duplicates."""
    path=Path(path)
    if path.is_symlink() or not path.is_file():
        raise ValueError('Embedding environment file must be a regular file')
    if os.name=='posix' and path.stat().st_mode & 0o077:
        raise ValueError('Embedding environment file permissions must be 0600')
    values={}
    for number,line in enumerate(path.read_text(encoding='utf8').splitlines(),1):
        if not line or line.startswith('#'):
            continue
        name,separator,value=line.partition('=')
        if (not separator or name not in EMBEDDING_ENV or name in values
                or any(ord(character)<32 or ord(character)==127 for character in value)):
            raise ValueError('Invalid embedding environment entry on line '+str(number))
        values[name]=value
    return {EMBEDDING_ENV[name]: value for name,value in values.items()}

def embedding_env(environ, path=None):
    """Process environment first, then the private file, which is the durable source of truth."""
    values={EMBEDDING_ENV[name]: environ[name] for name in EMBEDDING_ENV if name in environ}
    if path is not None:
        values.update(read_embedding_env(path))
    return values

def embedding_config(values):
    """Validate and normalise one embedding block; None when nothing was supplied."""
    if not values:
        return None
    missing=[name for name,key in EMBEDDING_ENV.items() if key in EMBEDDING_REQUIRED and not values.get(key)]
    if missing:
        raise ValueError('Missing embedding settings: '+', '.join(missing))
    if set(values)-set(EMBEDDING_ENV.values()):
        raise ValueError('Unknown embedding settings supplied')
    origin=values['origin']
    try:
        parts=urlsplit(origin)
    except ValueError:
        raise ValueError('Embedding origin is invalid') from None
    if (parts.scheme not in ('http','https') or not parts.netloc or parts.username or parts.password
            or parts.query or parts.fragment or origin!=parts.scheme+'://'+parts.netloc):
        raise ValueError('Embedding origin is invalid')
    api_key=values['apiKey']; model=values['model']
    if not isinstance(api_key,str) or not api_key or len(api_key)>4096:
        raise ValueError('Embedding API key is invalid')
    if (not isinstance(model,str) or not model or len(model)>200
            or any(ord(character)<32 or ord(character)==127 for character in model)):
        raise ValueError('Embedding model is invalid')
    dimension=str(values['dimension'])
    if not re.fullmatch(r'[1-9][0-9]{0,3}',dimension) or not 1<=int(dimension)<=8192:
        raise ValueError('Embedding dimension is invalid')
    metric=values.get('metric','cosine')
    if metric not in ('cosine','l2','inner_product'):
        raise ValueError('Embedding metric is invalid')
    provider=values.get('provider') or None
    if provider is not None and provider not in ('openai','dashscope'):
        raise ValueError('Embedding provider is invalid')
    path=values.get('path') or None
    if path is not None and (not path.startswith('/') or len(path)>200 or '..' in path):
        raise ValueError('Embedding path is invalid')
    config={'origin':origin,'apiKey':api_key,'model':model,'dimension':int(dimension),'metric':metric}
    if provider is not None:
        config['provider']=provider
    if path is not None:
        config['path']=path
    return config

def ensure_embedding(root, values):
    """Write or refresh only the embedding block. Absence of input preserves existing settings."""
    root=Path(root)
    config_path=root/'backend-config.json'
    if config_path.is_symlink() or not config_path.is_file():
        raise ValueError('Cloud configuration is missing; configure first')
    desired=embedding_config(values)
    if desired is None:
        print('Embedding configuration not provided; existing configuration preserved.')
        return
    config=json.loads(config_path.read_text())
    if config.get('embedding')==desired:
        print('Embedding configuration already current; credentials withheld.')
        return
    backups=root/'embedding-backups'
    if backups.is_symlink():
        raise ValueError('Private backup directory is a link')
    backups.mkdir(mode=0o700,exist_ok=True)
    if os.name=='posix' and backups.stat().st_mode & 0o077:
        raise ValueError('Private backup directory must be 0700')
    original=config_path.read_bytes()
    backup=backups/('backend-config-'+hashlib.sha256(original).hexdigest()+'.json')
    if backup.is_symlink():
        raise ValueError('Private configuration backup is a link')
    if backup.exists():
        if backup.read_bytes()!=original:
            raise ValueError('Private configuration backup mismatch')
    else:
        write_private(backup,original.decode('utf8'))
    config['embedding']=desired
    replace_private(config_path,json.dumps(config,indent=2)+'\n')
    print('Embedding configured; credentials withheld.')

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
    parser.add_argument('--ensure-embedding',action='store_true',help='Add or refresh embedding settings from METAONTOOS_EMBEDDING_* variables or a private env file')
    parser.add_argument('--embedding-env',type=Path,help='Private 0600 KEY=VALUE file with METAONTOOS_EMBEDDING_* settings')
    args=parser.parse_args()
    if args.ensure_storage and args.ensure_embedding:
        parser.error('Select one ensure operation')
    if args.embedding_env is not None and not args.ensure_embedding:
        parser.error('--embedding-env requires --ensure-embedding')
    if args.ensure_storage:
        ensure_storage(args.shared)
    elif args.ensure_embedding:
        ensure_embedding(args.shared,embedding_env(os.environ,args.embedding_env))
    else:
        if not args.origin:
            parser.error('--origin is required unless --ensure-storage is used')
        configure(args.shared,args.origin,args.email)
        print('Cloud configuration ready. Private material withheld; user initializes administrator password.')
