import json
import re
from pathlib import Path
import unittest

ROOT = Path(__file__).parents[3]


class ManifestTests(unittest.TestCase):
    def test_manifest_lists_every_repository_migration_once(self):
        manifest = json.loads((ROOT / 'backend/migrations/manifest.json').read_text(encoding='utf8'))
        listed = [entry['name'] for entry in manifest['files']]
        repository = sorted(path.name for path in (ROOT / 'backend/migrations').glob('*.sql'))
        self.assertEqual(len(listed), len(set(listed)), 'Migration manifest contains a duplicate')
        self.assertEqual(sorted(listed), repository, 'Migration manifest drifted from backend/migrations')

    def test_cloud_runner_takes_its_order_from_the_manifest(self):
        source = (ROOT / 'infra/tencent/migrate.mjs').read_text(encoding='utf8')
        self.assertIn('migration-manifest.mjs', source, 'Cloud runner must read the shared manifest')
        self.assertIsNone(re.search(r"'[0-9]{4}_[a-z_]+\.sql'", source), 'Cloud runner must not keep its own migration list')

    def test_every_migration_belongs_to_at_least_one_group(self):
        manifest = json.loads((ROOT / 'backend/migrations/manifest.json').read_text(encoding='utf8'))
        for entry in manifest['files']:
            self.assertTrue(entry.get('groups'), entry['name'] + ' belongs to no runner group')


if __name__ == '__main__':
    unittest.main()
