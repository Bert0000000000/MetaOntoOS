"""Execute the cloud data preparation sequence with external processes injected."""
import os
from pathlib import Path
import subprocess
import unittest

SOURCE = Path(__file__).parents[1] / 'release.sh'
BASH = os.environ.get('METAONTOOS_TEST_BASH', 'bash')


@unittest.skipUnless(os.name == 'posix' or os.environ.get('METAONTOOS_TEST_BASH'), 'Bash runtime required')
class DataReleaseTests(unittest.TestCase):
    def run_preparation(self, failure='', repeat=False, embedding_file=False):
        text = SOURCE.read_text()
        self.assertIn('prepare_data() {', text, 'Cloud data preparation sequence is missing')
        function = text[text.index('prepare_data() {'):text.index('\nactivate() {')]
        # Keep actual shell redirection/test -s behavior using a private Bash temp directory.
        script = '''set -e
root=$(mktemp -d); trap 'rm -r -- "$root"' EXIT
trace="$root/trace"
mkdir "$root/backups"; revision=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa
python3() { case "$*" in
  *--ensure-storage*) echo storage-config >> "$trace";;
  *--embedding-env*) echo embedding-file >> "$trace";;
  *--ensure-embedding*) echo embedding-config >> "$trace";;
  *" prepare"*) echo prepare >> "$trace";;
  *" activate"*) echo activate >> "$trace"; [[ FAILURE != activate ]] || return 42;; esac; }
docker() {
 case " $* " in
  *" pg_dumpall "*) echo backup >> "$trace"; echo 'fixture database backup';;
  *" --wait db auth "*) echo infrastructure >> "$trace";;
  *" --wait ontology "*) echo graph >> "$trace"; [[ FAILURE != graph ]] || return 43;;
  *) echo 'Unexpected Docker command' >&2; return 99;;
 esac
}
node() { case "$*" in *storage_bucket.mjs*) echo storage >> "$trace";; *migrate.mjs*) echo migrate >> "$trace"; [[ FAILURE != migrate ]] || return 44;; *ensure-knowledge-ann.ts*) echo ann >> "$trace";; *) echo 'Unexpected Node command' >&2; return 98;; esac; }
'''.replace('FAILURE', failure or 'none')
        if embedding_file:
            setup = 'mkdir -p "$root/shared"; printf "METAONTOOS_EMBEDDING_MODEL=fixture\\n" > "$root/shared/embedding.env"\n'
            script = script.replace('mkdir "$root/backups";', setup + 'mkdir "$root/backups";', 1)
        script += function + '\nif prepare_data /fixture; then echo ready >> "$trace"; else echo "failed:$?" >> "$trace"; fi\ncat "$trace"\n'
        if repeat:
            script += 'prepare_data /fixture\necho AGAIN\ncat "$trace"\n'
        result = subprocess.run([BASH, '-c', script], text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr)
        return result.stdout.strip().splitlines(), result.stderr.strip().splitlines()

    def test_backup_precedes_mapping_migration_and_graph_activation(self):
        output, external = self.run_preparation()
        self.assertEqual(output, ['storage-config', 'embedding-config', 'prepare', 'infrastructure', 'storage', 'backup', 'migrate', 'ann', 'graph', 'activate', 'ready'])
        self.assertEqual(external, [])

    def test_private_embedding_file_is_used_when_present(self):
        output, external = self.run_preparation(embedding_file=True)
        self.assertIn('embedding-file', output)
        self.assertNotIn('embedding-config', output)
        self.assertEqual(external, [])

    def test_retry_preserves_first_completed_postgres_backup(self):
        output, _ = self.run_preparation(repeat=True)
        again = output[output.index('AGAIN') + 1:]
        self.assertEqual(again.count('backup'), 1)

    def test_mapping_or_graph_failure_prevents_ready_and_config_activation(self):
        for stage, code in [('migrate', 44), ('graph', 43), ('activate', 42)]:
            output, external = self.run_preparation(stage)
            self.assertNotIn('ready', output)
            self.assertEqual(output[-1], 'failed:' + str(code))
            if stage != 'activate':
                self.assertNotIn('activate', output)
            if stage == 'migrate':
                self.assertNotIn('graph', output)


if __name__ == '__main__':
    unittest.main()
