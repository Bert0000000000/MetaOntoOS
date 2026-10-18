import re
from pathlib import Path
import unittest

ROOT = Path(__file__).parents[3]


class CloudMigrationTests(unittest.TestCase):
    def test_cloud_runner_lists_every_repository_migration_once(self):
        source = (ROOT / 'infra/tencent/migrate.mjs').read_text(encoding='utf8')
        listed = re.findall(r"'([0-9]{4}_[a-z_]+\.sql)'", source)
        repository = sorted(path.name for path in (ROOT / 'backend/migrations').glob('*.sql'))
        self.assertEqual(len(listed), len(set(listed)), 'Cloud migration list contains a duplicate')
        self.assertEqual(sorted(listed), repository, 'Cloud migration list drifted from backend/migrations')


if __name__ == '__main__':
    unittest.main()
