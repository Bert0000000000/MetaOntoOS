"""Cloud upgrade behavior with real private files and injected external services."""
import copy
import importlib.util
import json
import os
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

KIT = Path(__file__).parents[1]


def load(name):
    spec = importlib.util.spec_from_file_location(name, KIT / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


class CloudOntologyTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        self.addCleanup(self.directory.cleanup)
        self.root = Path(self.directory.name)
        load('cloud_config').configure(self.root, 'https://platform.example.com', 'admin@MetaOntoOS.com')
        self.before = {p.name: p.read_bytes() for p in self.root.iterdir()}

    def module(self):
        self.assertTrue((KIT / 'ontology_cloud.py').is_file(), 'Explicit cloud ontology upgrader is missing')
        return load('ontology_cloud')

    def resources(self, module):
        state = json.loads((self.root / 'ontology-state.json').read_text())
        labels = {'com.metaontoos.storage': 'cloud-platform-ontology-v1', 'com.docker.compose.project': 'metaontoos'}
        return dict(volumes={name: {'Name': name, 'Labels': labels, 'Driver': 'local', 'Scope': 'local', 'Options': {}, 'CreatedAt': '2026-10-27T01:00:00Z'} for name in ('metaontoos_ontology_data', 'metaontoos_ontology_logs')}, container={
            'Id': 'c' * 64, 'Name': '/metaontoos-ontology-1', 'Image': 'sha256:fixture-image',
            'Config': {'Image': module.IMAGE, 'Labels': {**labels, 'com.docker.compose.service': 'ontology'}, 'Env': [
                'NEO4J_AUTH=neo4j/' + state['password'], 'NEO4J_server_memory_heap_initial__size=256m',
                'NEO4J_server_memory_heap_max__size=384m', 'NEO4J_server_memory_pagecache_size=128m']},
            'HostConfig': {'NanoCpus': 1500000000, 'Memory': 1610612736, 'Privileged': False, 'CapAdd': None, 'Binds': None, 'NetworkMode': 'metaontoos_default',
                           'RestartPolicy': {'Name': 'unless-stopped', 'MaximumRetryCount': 0},
                           'PortBindings': {'7474/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '56643'}]}},
            'Mounts': [{'Type': 'volume', 'Name': name, 'Destination': dest, 'RW': True} for name, dest in
                       [('metaontoos_ontology_data', '/data'), ('metaontoos_ontology_logs', '/logs')]],
            'NetworkSettings': {'Ports': {'7474/tcp': [{'HostIp': '127.0.0.1', 'HostPort': '56643'}], '7687/tcp': None}},
            'State': {'Running': True}}, image={'Id': 'sha256:fixture-image', 'Config': {'Env': []}, 'RepoDigests': ['neo4j@sha256:388c0e5c6d4543e3d0e6cee3d1e751c05ad9314aa73342cc63cd0ea0946e38bb']})

    def test_prepare_preserves_old_configuration_and_resumes_private_partial(self):
        module = self.module()
        module.prepare(self.root, {})
        state = (self.root / 'ontology-state.json').read_bytes()
        env = (self.root / 'ontology.env').read_bytes()
        (self.root / 'ontology.env').unlink()
        module.prepare(self.root, {})
        self.assertEqual((self.root / 'ontology-state.json').read_bytes(), state)
        self.assertEqual((self.root / 'ontology.env').read_bytes(), env)
        for name, value in self.before.items():
            self.assertEqual((self.root / name).read_bytes(), value)
        load('cloud_config').configure(self.root, 'https://platform.example.com', 'admin@MetaOntoOS.com')

    def test_foreign_identity_config_and_orphan_env_are_preserved(self):
        module = self.module()
        config = json.loads((self.root / 'backend-config.json').read_text())
        for change in ({'workspaceId': 'local-ontology'}, {'ontologyKernel': {'provider': 'other'}}, {'ontologyKernel': None}):
            altered = {**config, **change}
            (self.root / 'backend-config.json').write_text(json.dumps(altered))
            with self.assertRaises(ValueError):
                module.prepare(self.root, {})
            self.assertFalse((self.root / 'ontology-state.json').exists())
        (self.root / 'backend-config.json').write_bytes(self.before['backend-config.json'])
        (self.root / 'ontology.env').write_text('NEO4J_AUTH=foreign')
        with self.assertRaises(ValueError):
            module.prepare(self.root, {})
        self.assertEqual((self.root / 'ontology.env').read_text(), 'NEO4J_AUTH=foreign')

    def test_foreign_volume_or_container_cannot_be_adopted(self):
        module = self.module()
        for resources in ({'volumes': {'metaontoos_ontology_data': {'Labels': {}}}}, {'container': {'Name': '/foreign'}}):
            with self.assertRaises(ValueError):
                module.prepare(self.root, resources)
            self.assertFalse((self.root / 'ontology-state.json').exists())

    def test_activation_waits_for_authenticated_graph_then_backs_up_and_only_adds_kernel(self):
        module = self.module()
        module.prepare(self.root, {})
        calls = []
        def query(state):
            calls.append(state['password'])
            if len(calls) == 1:
                raise OSError('cold start')
            return {'data': {'fields': ['ready'], 'values': [[1]]}}
        module.activate(self.root, self.resources(module), query=query, sleep=lambda _: None)
        actual = json.loads((self.root / 'backend-config.json').read_text())
        kernel = actual.pop('ontologyKernel')
        self.assertEqual(actual, json.loads(self.before['backend-config.json']))
        self.assertEqual(kernel, {'provider': 'neo4j', 'origin': 'http://127.0.0.1:56643', 'username': 'neo4j',
                                  'password': calls[0], 'namespace': 'metaontoos_cloud'})
        backups = list((self.root / 'ontology-backups').glob('*.json'))
        self.assertEqual(len(backups), 1)
        self.assertEqual(backups[0].read_bytes(), self.before['backend-config.json'])
        self.assertNotIn(calls[0], (self.root / 'ontology-receipt.json').read_text())
        first = (self.root / 'backend-config.json').read_bytes()
        module.activate(self.root, self.resources(module), query=query, sleep=lambda _: None)
        self.assertEqual(first, (self.root / 'backend-config.json').read_bytes())

    def test_graph_error_or_resource_drift_cannot_enable_kernel(self):
        module = self.module()
        module.prepare(self.root, {})
        for body in ({'errors': [{'code': 'Unauthorized'}]}, {}, {'data': {'values': [[0]]}}):
            with self.assertRaises(ValueError):
                module.activate(self.root, self.resources(module), query=lambda _: body, attempts=2, sleep=lambda _: None)
            self.assertEqual((self.root / 'backend-config.json').read_bytes(), self.before['backend-config.json'])
            self.assertFalse((self.root / 'ontology-receipt.json').exists())
        for mutate in (lambda r: r['container']['HostConfig'].update(Memory=0),
                       lambda r: r['container']['HostConfig']['PortBindings']['7474/tcp'][0].update(HostIp='0.0.0.0'),
                       lambda r: r['image'].update(RepoDigests=['neo4j@sha256:foreign']),
                       lambda r: r['volumes']['metaontoos_ontology_data'].update(Labels={})):
            resources = self.resources(module)
            mutate(resources)
            with self.assertRaises(ValueError):
                module.activate(self.root, resources, query=lambda _: {'data': {'values': [[1]]}})
            self.assertEqual((self.root / 'backend-config.json').read_bytes(), self.before['backend-config.json'])

    @unittest.skipUnless(os.name == 'posix', 'POSIX private modes')
    def test_private_state_env_backup_config_and_receipt_modes(self):
        module = self.module()
        module.prepare(self.root, {})
        module.activate(self.root, self.resources(module), query=lambda _: {'data': {'values': [[1]]}})
        for name in ('ontology-state.json', 'ontology.env', 'ontology-receipt.json', 'backend-config.json'):
            self.assertEqual((self.root / name).stat().st_mode & 0o777, 0o600)
        self.assertEqual((self.root / 'ontology-backups').stat().st_mode & 0o777, 0o700)
        for backup in (self.root / 'ontology-backups').iterdir():
            self.assertEqual(backup.stat().st_mode & 0o777, 0o600)

    def test_concurrent_configuration_edit_is_not_overwritten(self):
        module = self.module()
        module.prepare(self.root, {})
        path = self.root / 'backend-config.json'
        config = json.loads(path.read_text())
        config['apiToken'] = 'concurrent-' + config['apiToken']
        path.write_text(json.dumps(config))
        changed = path.read_bytes()
        with self.assertRaises(ValueError):
            module.activate(self.root, self.resources(module), query=lambda _: {'data': {'values': [[1]]}})
        self.assertEqual(path.read_bytes(), changed)

    def test_activated_storage_cannot_silently_recreate_missing_or_replaced_resources(self):
        module = self.module()
        module.prepare(self.root, {})
        resources = self.resources(module)
        module.activate(self.root, resources, query=lambda _: {'data': {'values': [[1]]}})
        for changed in ({}, {**resources, 'container': None},
                        {**resources, 'volumes': {name: {**v, 'CreatedAt': 'replaced'} for name, v in resources['volumes'].items()}}):
            with self.assertRaises(ValueError):
                module.prepare(self.root, changed)

    def test_bind_backed_volume_or_disabled_graph_auth_is_rejected_before_config_write(self):
        module = self.module()
        module.prepare(self.root, {})
        for mutate in (lambda r: r['volumes']['metaontoos_ontology_data'].update(Options={'type': 'none', 'o': 'bind', 'device': '/foreign'}),
                       lambda r: r['container']['Config']['Env'].append('NEO4J_dbms_security_auth__enabled=false')):
            resources = self.resources(module)
            mutate(resources)
            with self.assertRaises(ValueError):
                module.activate(self.root, resources, query=lambda _: {'data': {'values': [[1]]}})
            self.assertEqual((self.root / 'backend-config.json').read_bytes(), self.before['backend-config.json'])

    def test_receipt_write_failure_cannot_enable_config_without_resource_identity(self):
        module = self.module()
        module.prepare(self.root, {})
        original_write = module.write
        def fail_receipt(path, *args, **kwargs):
            if path.name == 'ontology-receipt.json':
                raise OSError('injected full disk')
            return original_write(path, *args, **kwargs)
        with patch.object(module, 'write', side_effect=fail_receipt), self.assertRaises(OSError):
            module.activate(self.root, self.resources(module), query=lambda _: {'data': {'values': [[1]]}})
        self.assertEqual((self.root / 'backend-config.json').read_bytes(), self.before['backend-config.json'])


if __name__ == '__main__':
    unittest.main()
