"""Release must validate the engine before changing the active version."""
import os
from pathlib import Path
import subprocess
import unittest

SOURCE = Path(__file__).parents[1] / 'release.sh'
BASH = os.environ.get('METAONTOOS_TEST_BASH', 'bash')

@unittest.skipUnless(os.name == 'posix' or os.environ.get('METAONTOOS_TEST_BASH'), 'Bash runtime required')
class EngineReleaseTests(unittest.TestCase):
    def activate(self, ready, graph_ready=True):
        text = SOURCE.read_text()
        function = text[text.index('activate() {'):text.index('\nrecover() {')]
        # Only external services are stubbed; execute the real release control flow.
        script = '''root=/unused; state=/unused
calls=''
runuser() { calls="$calls check"; return READINESS; }
ln() { calls="$calls switch"; }
mv() { :; }
python3() { if [[ $2 == verify ]]; then calls="$calls graph"; return GRAPH_READINESS; fi; }
systemctl() { calls="$calls restart"; }
curl() { :; }
node() { :; }
chmod() { :; }
printf() { :; }
'''.replace('GRAPH_READINESS', '0' if graph_ready else '48').replace('READINESS', '0' if ready else '47')
        # Redirect receipt writes to /dev/null; file presence is the new-version fixture.
        function = function.replace('[[ -f "$selected/backend/scripts/check-reverse-engine.ts" ]]', '[[ 1 == 1 ]]')
        function = function.replace('[[ -f "$selected/infra/tencent/ontology_cloud.py" ]]', '[[ 1 == 1 ]]')
        function = function.replace('> "$state/release.env"', '> /dev/null')
        function = function.replace('> "$state/verification-$selected_revision.json"', '> /dev/null')
        function = function.replace('> "$state/current-release.json"', '> /dev/null')
        script += function + '\nif activate /unused/releases/test; then result=0; else result=$?; fi\necho "$result:$calls"\n'
        return subprocess.run([BASH, '-c', script], text=True, capture_output=True)

    def test_engine_failure_stops_before_switch_and_restart(self):
        result = self.activate(False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), '47: check')

    def test_ready_engine_allows_activation(self):
        result = self.activate(True)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), '0: check graph switch restart restart')

    def test_graph_failure_stops_before_switch_and_restart(self):
        result = self.activate(True, graph_ready=False)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertEqual(result.stdout.strip(), '48: check graph')
