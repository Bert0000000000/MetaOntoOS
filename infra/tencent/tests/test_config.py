import contextlib
import importlib.util
import io
import json
from pathlib import Path
import tempfile
import unittest

source = Path(__file__).parents[1] / 'cloud_config.py'
spec = importlib.util.spec_from_file_location('cloud_config', source)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

EMBEDDING_ENV_TEXT = '''METAONTOOS_EMBEDDING_ORIGIN=https://embedding.example.com
METAONTOOS_EMBEDDING_API_KEY=fixture-secret
METAONTOOS_EMBEDDING_MODEL=text-embedding-v3
METAONTOOS_EMBEDDING_DIMENSION=1024
METAONTOOS_EMBEDDING_METRIC=cosine
METAONTOOS_EMBEDDING_PROVIDER=dashscope
'''
EXPECTED_EMBEDDING = {'origin':'https://embedding.example.com','apiKey':'fixture-secret',
                      'model':'text-embedding-v3','dimension':1024,'metric':'cosine','provider':'dashscope'}

class ConfigurationTests(unittest.TestCase):
    def test_redeployment_preserves_all_secrets_and_rejects_origin_drift(self):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            mod.configure(root, 'https://platform.example.com', 'admin@MetaOntoOS.com')
            first = {p.name: p.read_bytes() for p in root.iterdir() if p.is_file()}
            mod.configure(root, 'https://platform.example.com', 'admin@MetaOntoOS.com')
            self.assertEqual(first, {p.name: p.read_bytes() for p in root.iterdir() if p.is_file()})
            with self.assertRaises(ValueError):
                mod.configure(root, 'https://different.example.com', 'admin@MetaOntoOS.com')
            self.assertNotIn(json.loads((root/'bootstrap.json').read_text())['token'], (root/'backend-config.json').read_text())

    def test_insecure_or_injected_origin_never_creates_private_files(self):
        for origin in ['http://public.example.com', 'https://x.com/path', 'https://a.com;id', 'https://user:password@x.com', 'https://x.com\n']:
            with tempfile.TemporaryDirectory() as folder:
                with self.assertRaises(ValueError): mod.configure(Path(folder), origin, 'admin@MetaOntoOS.com')
                self.assertEqual(list(Path(folder).iterdir()), [])

    def test_partial_private_configuration_fails_closed(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            (root/'backend-config.json').write_text('{}')
            with self.assertRaises(ValueError): mod.configure(root, 'https://platform.example.com', 'admin@MetaOntoOS.com')
            self.assertEqual(list(root.iterdir()), [root/'backend-config.json'])

class EmbeddingConfigurationTests(unittest.TestCase):
    def test_file_settings_are_written_privately_and_reused_idempotently(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            mod.configure(root, 'https://platform.example.com', 'admin@MetaOntoOS.com')
            original = (root/'backend-config.json').read_bytes()
            env_file = root/'embedding.env'
            env_file.write_text(EMBEDDING_ENV_TEXT)
            env_file.chmod(0o600)
            values = mod.embedding_env({'METAONTOOS_EMBEDDING_MODEL':'ignored-model'}, env_file)
            output = io.StringIO()
            with contextlib.redirect_stdout(output):
                mod.ensure_embedding(root, values)
            self.assertNotIn('fixture-secret', output.getvalue())
            config = json.loads((root/'backend-config.json').read_text())
            self.assertEqual(config['embedding'], EXPECTED_EMBEDDING)
            self.assertEqual(config['apiToken'], json.loads(original)['apiToken'])
            backups = list((root/'embedding-backups').iterdir())
            self.assertEqual(len(backups), 1)
            self.assertEqual(backups[0].read_bytes(), original)
            current = (root/'backend-config.json').read_bytes()
            with contextlib.redirect_stdout(io.StringIO()):
                mod.ensure_embedding(root, values)
            self.assertEqual(current, (root/'backend-config.json').read_bytes())
            self.assertEqual(len(list((root/'embedding-backups').iterdir())), 1)

    def test_absent_settings_preserve_existing_configuration(self):
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            mod.configure(root, 'https://platform.example.com', 'admin@MetaOntoOS.com')
            config = json.loads((root/'backend-config.json').read_text())
            config['embedding'] = EXPECTED_EMBEDDING
            (root/'backend-config.json').write_text(json.dumps(config))
            before = (root/'backend-config.json').read_bytes()
            with contextlib.redirect_stdout(io.StringIO()):
                mod.ensure_embedding(root, {})
            self.assertEqual(before, (root/'backend-config.json').read_bytes())
            self.assertFalse((root/'embedding-backups').exists())

    def test_incomplete_or_invalid_embedding_settings_are_rejected(self):
        valid = dict(EXPECTED_EMBEDDING)
        cases = [
            {key: value for key, value in valid.items() if key != 'dimension'},
            {**valid, 'apiKey': ''},
            {**valid, 'origin': 'http://user:password@embedding.example.com'},
            {**valid, 'origin': 'https://embedding.example.com/v1'},
            {**valid, 'origin': 'https://embedding.example.com/?query'},
            {**valid, 'dimension': '0'},
            {**valid, 'dimension': '8193'},
            {**valid, 'dimension': '384.0'},
            {**valid, 'metric': 'euclidean'},
            {**valid, 'provider': 'cohere'},
            {**valid, 'path': 'v1/embeddings'},
            {**valid, 'path': '/v1/../v2/embeddings'},
            {**valid, 'path': '/' + 'a' * 200},
            {**valid, 'model': 'bad\nmodel'},
            {**valid, 'unexpected': 'value'},
        ]
        for values in cases:
            with self.subTest(values=list(values)), self.assertRaises(ValueError):
                mod.embedding_config(values)

    def test_embedding_environment_file_rejects_unknown_names_and_duplicates(self):
        for text in ['METAONTOOS_EMBEDDING_UNKNOWN=value\n',
                     'METAONTOOS_EMBEDDING_MODEL\n',
                     'METAONTOOS_EMBEDDING_MODEL=one\nMETAONTOOS_EMBEDDING_MODEL=two\n',
                     'METAONTOOS_EMBEDDING_MODEL=bad\u0007model\n',
                     'export METAONTOOS_EMBEDDING_MODEL=one\n']:
            with tempfile.TemporaryDirectory() as folder, self.subTest(text=text):
                path = Path(folder)/'embedding.env'
                path.write_text(text)
                path.chmod(0o600)
                with self.assertRaises(ValueError):
                    mod.read_embedding_env(path)

if __name__=='__main__': unittest.main()
