"""Explicit, resumable cloud graph upgrade. Never imports local data or credentials."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import secrets
import socket
import subprocess
import time
from urllib.parse import urlsplit
from urllib.request import Request, urlopen

IMAGE = 'neo4j:2026.10.0@sha256:388c0e5c6d4543e3d0e6cee3d1e751c05ad9314aa73342cc63cd0ea0946e38bb'
OWNER = 'cloud-platform-ontology-v1'
CONTAINER = 'metaontoos-ontology-1'
VOLUMES = {'metaontoos_ontology_data': '/data', 'metaontoos_ontology_logs': '/logs'}
MEMORY = {'NEO4J_server_memory_heap_initial__size': '256m', 'NEO4J_server_memory_heap_max__size': '384m',
          'NEO4J_server_memory_pagecache_size': '128m'}


def private(path):
    if path.is_symlink() or (path.exists() and (not path.is_file() or path.stat().st_nlink != 1)):
        raise ValueError('Private cloud file is not a regular owned file')
    if path.exists() and os.name == 'posix' and path.stat().st_mode & 0o077:
        raise ValueError('Private cloud file permissions must be 0600')


def write(path, data, replace=False):
    private(path)
    content = data if isinstance(data, bytes) else (data if isinstance(data, str) else json.dumps(data, indent=2) + '\n').encode()
    previous = path.stat() if path.exists() else None
    temporary = path.with_name('.' + path.name + '-' + secrets.token_hex(8)) if replace else path
    try:
        with temporary.open('xb') as stream:
            temporary.chmod(0o600)
            if previous and os.name == 'posix':
                os.chown(temporary, previous.st_uid, previous.st_gid)
            stream.write(content)
            stream.flush()
            os.fsync(stream.fileno())
        if replace:
            os.replace(temporary, path)
    finally:
        if replace and temporary.exists():
            temporary.unlink()


def fingerprint(config):
    core = {key: value for key, value in config.items() if key != 'ontologyKernel'}
    return hashlib.sha256(json.dumps(core, sort_keys=True, separators=(',', ':')).encode()).hexdigest()


def configuration(root):
    if root.is_symlink() or not root.is_dir():
        raise ValueError('Existing cloud shared directory required')
    if os.name == 'posix' and root.stat().st_mode & 0o077:
        raise ValueError('Cloud shared directory must be private')
    # Keep cloud_config.FILES unchanged: this is an explicit upgrade of old hosts.
    for name in ('backend-config.json', 'infrastructure.env', 'bootstrap.json', 'database-admin.json', 'deployment.json', 'init-roles.sql'):
        if not (root / name).is_file() or (root / name).is_symlink():
            raise ValueError('Partial original cloud configuration preserved')
    path = root / 'backend-config.json'
    private(path)
    config = json.loads(path.read_text())
    deployment = json.loads((root / 'deployment.json').read_text())
    db = urlsplit(config.get('databaseUrl', ''))
    if (config.get('workspaceId') != 'cloud-platform' or config.get('operatorId') != 'cloud-administrator'
            or config.get('port') != 3104 or config.get('webOrigin') != deployment.get('origin')
            or not re.fullmatch(r'https://[a-z0-9.-]+(?::[0-9]{1,5})?', deployment.get('origin', ''))
            or config.get('auth', {}).get('bootstrapEmail') != deployment.get('administrator')
            or db.scheme not in ('postgres', 'postgresql') or db.hostname != '127.0.0.1'
            or db.port != 56422 or db.path != '/postgres' or db.username != 'metaontoos_ontology_app'):
        raise ValueError('Foreign cloud configuration preserved')
    return config, deployment


def kernel(state):
    return dict(provider='neo4j', origin='http://127.0.0.1:56643', username='neo4j',
                password=state['password'], namespace='metaontoos_cloud')


def load_state(root, config, deployment):
    path = root / 'ontology-state.json'
    private(path)
    state = json.loads(path.read_text())
    if (set(state) != {'owner', 'origin', 'workspaceId', 'namespace', 'password', 'configFingerprint'}
            or state['owner'] != OWNER or state['origin'] != deployment['origin']
            or state['workspaceId'] != 'cloud-platform' or state['namespace'] != 'metaontoos_cloud'
            or not re.fullmatch('[a-f0-9]{64}', state['password'])
            or not re.fullmatch('[a-f0-9]{64}', state['configFingerprint'])):
        raise ValueError('Foreign ontology state preserved')
    if 'ontologyKernel' in config:
        if config['ontologyKernel'] != kernel(state):
            raise ValueError('Foreign ontology configuration preserved')
    elif state['configFingerprint'] != fingerprint(config):
        raise ValueError('Cloud configuration changed during graph upgrade; inspect before recovery')
    return state


def prove_resources(resources, state=None, running=False):
    volumes = resources.get('volumes', {})
    container = resources.get('container')
    for name, volume in volumes.items():
        labels = volume.get('Labels') or {}
        if (name not in VOLUMES or volume.get('Name') != name or volume.get('Driver') != 'local'
                or volume.get('Scope') != 'local' or volume.get('Options') or not isinstance(volume.get('CreatedAt'), str)
                or labels.get('com.metaontoos.storage') != OWNER or labels.get('com.docker.compose.project') != 'metaontoos'):
            raise ValueError('Foreign ontology volume preserved')
    if container:
        labels = container.get('Config', {}).get('Labels') or {}
        host = container.get('HostConfig', {})
        # Compose can encode named volumes in Binds; actual Mounts must still
        # independently prove exactly the two owned writable volume mounts.
        bindings = host.get('Binds')
        expected_bindings = {f'{name}:{destination}:rw' for name, destination in VOLUMES.items()}
        bindings_valid = (bindings is None or bindings == [] or isinstance(bindings, list) and len(bindings) == 2
                          and all(isinstance(binding, str) for binding in bindings) and set(bindings) == expected_bindings)
        mounts = {(m.get('Name'), m.get('Destination')) for m in container.get('Mounts', []) if m.get('Type') == 'volume' and m.get('RW')}
        env = dict(e.split('=', 1) for e in container.get('Config', {}).get('Env', []) if '=' in e)
        expected_env = dict(e.split('=', 1) for e in resources.get('image', {}).get('Config', {}).get('Env', []) if '=' in e)
        expected_env.update(MEMORY)
        if state is not None:
            expected_env['NEO4J_AUTH'] = 'neo4j/' + state['password']
        published = {key: value for key, value in container.get('NetworkSettings', {}).get('Ports', {}).items() if value}
        if (container.get('Name') != '/' + CONTAINER or labels.get('com.metaontoos.storage') != OWNER
                or labels.get('com.docker.compose.project') != 'metaontoos' or labels.get('com.docker.compose.service') != 'ontology'
                or container['Config'].get('Image') != IMAGE or host.get('NanoCpus') != 1500000000
                or host.get('Memory') != 1610612736 or host.get('Privileged') or host.get('CapAdd') or not bindings_valid
                or host.get('NetworkMode') != 'metaontoos_default' or host.get('RestartPolicy') != {'Name': 'unless-stopped', 'MaximumRetryCount': 0}
                or host.get('PortBindings') != {'7474/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '56643'}]}
                or mounts != set(VOLUMES.items()) or len(container.get('Mounts', [])) != 2
                or set(volumes) != set(VOLUMES) or any(env.get(k) != v for k, v in MEMORY.items())
                or any(expected_env.get(k) != v for k, v in env.items() if k.startswith('NEO4J_'))
                or container.get('State', {}).get('Running') and published != {'7474/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '56643'}]}
                or state is not None and env.get('NEO4J_AUTH') != 'neo4j/' + state['password']):
            raise ValueError('Ontology container resource or ownership mismatch')
    if running:
        image = resources.get('image') or {}
        digests = {'neo4j@' + IMAGE.split('@')[1], 'docker.io/library/neo4j@' + IMAGE.split('@')[1]}
        if (not container or not container.get('State', {}).get('Running') or image.get('Id') != container.get('Image')
                or not digests.intersection(image.get('RepoDigests', []))):
            raise ValueError('Running ontology image digest or resource proof failed')


def preserve_resource_identity(root, resources):
    path = root / 'ontology-receipt.json'
    private(path)
    if not path.exists():
        return
    receipt = json.loads(path.read_text())
    if (receipt.get('owner') != OWNER or receipt.get('image') != IMAGE
            or receipt.get('containerId') != (resources.get('container') or {}).get('Id')
            or receipt.get('volumeCreatedAt') != {name: value.get('CreatedAt') for name, value in resources.get('volumes', {}).items()}):
        raise ValueError('Previously activated ontology resources disappeared or were replaced; preserved')


def prepare(root, resources):
    config, deployment = configuration(root)
    state_path, env_path = root / 'ontology-state.json', root / 'ontology.env'
    if not state_path.exists():
        if env_path.exists() or 'ontologyKernel' in config or resources.get('container') or resources.get('volumes'):
            raise ValueError('Unowned partial graph upgrade preserved; credentials cannot be regenerated')
        prove_resources(resources)
        write(state_path, dict(owner=OWNER, origin=deployment['origin'], workspaceId='cloud-platform', namespace='metaontoos_cloud',
                               password=secrets.token_hex(32), configFingerprint=fingerprint(config)))
    state = load_state(root, config, deployment)
    prove_resources(resources, state)
    preserve_resource_identity(root, resources)
    expected = 'NEO4J_AUTH=neo4j/' + state['password'] + '\n'
    private(env_path)
    if env_path.exists():
        if env_path.read_text() != expected:
            raise ValueError('Private ontology environment differs; preserved')
    else:
        write(env_path, expected)
    return state


def query_graph(state, timeout=15):
    import base64
    request = Request('http://127.0.0.1:56643/db/neo4j/query/v2', method='POST',
                      data=json.dumps({'statement': 'RETURN 1 AS ready'}).encode(),
                      headers={'Content-Type': 'application/json', 'Accept': 'application/json',
                               'Authorization': 'Basic ' + base64.b64encode(('neo4j:' + state['password']).encode()).decode()})
    with urlopen(request, timeout=timeout) as response:
        if response.status not in (200, 202):
            raise ValueError('Authenticated graph request rejected')
        return json.load(response)


def readiness(state, query, attempts=None, sleep=time.sleep, monotonic=time.monotonic):
    # Cold JVMs may refuse connections immediately: count elapsed time rather
    # than assuming every request consumes its socket timeout.
    deadline = monotonic() + 240
    completed = 0
    while attempts is None or completed < attempts:
        remaining = deadline - monotonic()
        if remaining <= 0:
            break
        completed += 1
        try:
            body = query(state, timeout=min(15, remaining))
            if (isinstance(body, dict) and not body.get('errors')
                    and body.get('data', {}).get('values') == [[1]] and monotonic() <= deadline):
                return
        except (OSError, ValueError, TimeoutError):
            pass
        remaining = deadline - monotonic()
        if remaining <= 0 or attempts is not None and completed >= attempts:
            break
        sleep(min(2, remaining))
    raise ValueError('Authenticated ontology query readiness failed; cloud configuration preserved')


def verify(root, resources, query=query_graph, attempts=None, sleep=time.sleep, monotonic=time.monotonic):
    config, deployment = configuration(root)
    state = load_state(root, config, deployment)
    if config.get('ontologyKernel') != kernel(state):
        raise ValueError('Cloud ontology has not been activated')
    prove_resources(resources, state, running=True)
    preserve_resource_identity(root, resources)
    readiness(state, query, attempts, sleep, monotonic)
    return state


def activate(root, resources, query=query_graph, attempts=None, sleep=time.sleep, monotonic=time.monotonic):
    config, deployment = configuration(root)
    state = load_state(root, config, deployment)
    prove_resources(resources, state, running=True)
    preserve_resource_identity(root, resources)
    readiness(state, query, attempts, sleep, monotonic)
    # Re-read after the slow cold start so concurrent config edits cannot be lost.
    latest, current_deployment = configuration(root)
    load_state(root, latest, current_deployment)
    if latest != config:
        raise ValueError('Cloud configuration changed during readiness; preserved')
    if 'ontologyKernel' not in config:
        backups = root / 'ontology-backups'
        if backups.is_symlink():
            raise ValueError('Private backup directory is a link')
        backups.mkdir(mode=0o700, exist_ok=True)
        if os.name == 'posix' and backups.stat().st_mode & 0o077:
            raise ValueError('Private backup directory must be 0700')
        original = (root / 'backend-config.json').read_bytes()
        backup = backups / ('backend-config-' + hashlib.sha256(original).hexdigest() + '.json')
        if backup.exists():
            private(backup)
            if backup.read_bytes() != original:
                raise ValueError('Private configuration backup mismatch')
        else:
            write(backup, original)
    # Persist resource identity before the config switch. A full disk cannot leave
    # an enabled config whose missing volume would later be silently recreated.
    write(root / 'ontology-receipt.json', dict(owner=OWNER, namespace='metaontoos_cloud', workspaceId='cloud-platform',
          image=IMAGE, containerId=resources['container'].get('Id'), authenticatedRead=True,
          persistentVolumes=list(VOLUMES), volumeCreatedAt={name: value['CreatedAt'] for name, value in resources['volumes'].items()},
          memoryBytes=1610612736, nanoCpus=1500000000), replace=True)
    if 'ontologyKernel' not in config:
        write(root / 'backend-config.json', {**config, 'ontologyKernel': kernel(state)}, replace=True)


def inventory():
    def run(*args):
        return subprocess.run(['docker', *args], capture_output=True, text=True, timeout=30)
    if run('info', '--format', '{{.ServerVersion}}').returncode:
        raise ValueError('Docker daemon unavailable; no cloud changes made')
    def inspect(kind, name):
        result = run(kind, 'inspect', name)
        if result.returncode:
            if 'no such' in result.stderr.lower():
                return None
            raise ValueError('Docker inspection failed; cloud resources preserved')
        return json.loads(result.stdout)[0]
    container = inspect('container', CONTAINER)
    volumes = {name: value for name in VOLUMES if (value := inspect('volume', name)) is not None}
    image = inspect('image', container['Image']) if container else None
    if not container or not container.get('State', {}).get('Running'):
        try:
            with socket.socket() as probe:
                probe.bind(('127.0.0.1', 56643))
        except OSError:
            raise ValueError('Dedicated cloud ontology port is occupied; preserved') from None
    return dict(container=container, volumes=volumes, image=image)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('operation', choices=('prepare', 'activate', 'verify'))
    parser.add_argument('--shared', type=Path, default=Path('/srv/metaontoos/shared'))
    args = parser.parse_args()
    try:
        {'prepare': prepare, 'activate': activate, 'verify': verify}[args.operation](args.shared, inventory())
    except (ValueError, OSError, subprocess.SubprocessError):
        raise SystemExit('Cloud ontology operation failed; private credentials and existing resources retained. Inspect locally.') from None
    print('Cloud ontology ' + args.operation + ' verified; private material withheld.')


if __name__ == '__main__':
    main()
