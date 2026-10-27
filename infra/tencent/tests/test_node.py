"""Keep the importable migration and release-verification regressions in CI."""
from pathlib import Path
import subprocess
import unittest


class NodeContractTests(unittest.TestCase):
    def test_cloud_migration_and_verification_contracts(self):
        root = Path(__file__).parents[3]
        result = subprocess.run(['node', '--test', 'infra/tencent/tests/migrations.test.mjs',
                                 'infra/tencent/tests/verification.test.mjs', 'infra/tencent/tests/start.test.mjs'], cwd=root,
                                text=True, encoding='utf8', capture_output=True, timeout=30)
        self.assertEqual(result.returncode, 0, result.stdout + result.stderr)
