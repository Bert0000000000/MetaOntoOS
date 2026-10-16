import importlib.util
import json
from pathlib import Path
import tempfile
import unittest

source = Path(__file__).parents[1] / 'cloud_config.py'
spec = importlib.util.spec_from_file_location('cloud_config', source)
mod = importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)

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

if __name__=='__main__': unittest.main()
