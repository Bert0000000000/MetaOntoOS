"""Generated service definition uses the release-bound TSX CLI wrapper."""
import importlib.util
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location('runtime', Path(__file__).parents[1] / 'install_runtime.py')
runtime = importlib.util.module_from_spec(spec)
spec.loader.exec_module(runtime)


class RuntimeUnitTests(unittest.TestCase):
    def test_service_runs_wrapper_without_node_import_and_binds_real_tsconfig(self):
        self.assertTrue(hasattr(runtime, 'service_unit'), 'Testable cloud service renderer required')
        release = Path('/srv/metaontoos/releases/' + 'a' * 40)
        for kind in ('api', 'web'):
            unit = runtime.service_unit(kind, release)
            lines = unit.splitlines()
            self.assertIn('ExecStart=/opt/metaontoos-node/bin/node /srv/metaontoos/current/infra/tencent/start.mjs ' + kind, lines)
            self.assertIn('Environment=TSX_TSCONFIG_PATH=' + release.as_posix() + '/backend/tsconfig.json', lines)
            self.assertIn('KillMode=control-group', lines)
            self.assertIn('Environment=PATH=/opt/metaontoos-node/bin:/usr/local/bin:/usr/bin:/bin:/usr/sbin:/sbin', lines)
