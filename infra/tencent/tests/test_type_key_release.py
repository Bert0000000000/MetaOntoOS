"""The typed-key cutover must fail closed around the live API and its rollback backup."""
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SOURCE = Path(__file__).parents[1] / 'release.sh'
BASH = os.environ.get('METAONTOOS_TEST_BASH', 'bash')


def function(name, following):
    text = SOURCE.read_text(encoding='utf-8')
    return text[text.index(name):text.index(following)]


NODE_STUB = r'''
node() {
  printf 'node' >> "$trace"
  for arg in "$@"; do printf ' %s' "$arg" >> "$trace"; done
  printf '\n' >> "$trace"
  local report='' backup='' mode=''
  for arg in "$@"; do
    case "$arg" in
      --report=*) report=${arg#--report=} ;;
      --backup=*) backup=${arg#--backup=} ;;
      --dry-run) mode=audit ;;
      --apply) mode=apply ;;
      --rollback=*) mode=rollback ;;
    esac
  done
  case "$mode" in
    audit) cp "$fixture/audit.json" "$report"; return "${AUDIT_RC:-0}" ;;
    apply)
      cp "$fixture/apply.json" "$report"
      if [[ ${MAKE_BACKUP:-1} == 1 ]]; then cp "$fixture/backup.json" "$backup"; fi
      return "${APPLY_RC:-0}"
      ;;
    rollback) cp "$fixture/rollback.json" "$report"; return "${RESTORE_RC:-0}" ;;
    *) return 91 ;;
  esac
}
'''


def reports(audit=None, apply=None):
    return {
        'audit.json': {'mode': 'audit', 'issueCount': 0, 'plannedChanges': 3,
                       'writesPerformed': 0, **(audit or {})},
        'apply.json': {'mode': 'apply', 'result': 'migrated', 'writesPerformed': 3,
                       **(apply or {})},
        'backup.json': {'version': 1},
        'rollback.json': {'mode': 'rollback', 'result': 'rolled-back', 'writesPerformed': 3},
    }


@unittest.skipUnless(os.name == 'posix' or os.environ.get('METAONTOOS_TEST_BASH'), 'Bash runtime required')
class TypeKeyReleaseTests(unittest.TestCase):
    def run_migration(self, *, planned=3, audit_rc=0, apply=None, apply_rc=0,
                      restore_rc=0, make_backup=1):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            revision = 'a' * 40
            selected = root / 'releases' / revision
            (selected / 'backend' / 'scripts').mkdir(parents=True)
            (selected / 'backend' / 'node_modules' / '.bin').mkdir(parents=True)
            (root / 'shared').mkdir()
            (root / 'state' / 'logs').mkdir(parents=True)
            (root / 'backups').mkdir()
            (selected / 'backend' / 'scripts' / 'migrate-ontology-type-keys.ts').write_text('// fixture\n')
            (selected / 'backend' / 'node_modules' / '.bin' / 'tsx').write_text('// fixture\n')
            (root / 'shared' / 'backend-config.json').write_text('{}\n')
            fixture = root / 'fixture'
            fixture.mkdir()
            for name, value in reports({'plannedChanges': planned}, apply).items():
                (fixture / name).write_text(json.dumps(value), encoding='utf-8')
            script = 'set -Eeuo pipefail\n' + r'''
root="$1"; state="$root/state"; revision="$2"; fixture="$3"; trace="$root/trace"
type_keys_stopped=0; type_keys_migrated=0; type_keys_worker=''; type_keys_backup=''; type_keys_config=''
''' + function('migrate_type_keys() {', '\nrestore_type_keys() {') + '\n'
            script += function('restore_type_keys() {', '\nactivate() {') + '\n'
            script += NODE_STUB + r'''
systemctl() { printf 'systemctl %s\n' "$*" >> "$trace"; }
migrate_type_keys "$root/releases/$revision" && rc=0 || rc=$?
printf 'rc=%s stopped=%s migrated=%s backup=%s\n' "$rc" "$type_keys_stopped" "$type_keys_migrated" "$type_keys_backup"
if [[ $rc == 0 ]]; then restore_type_keys && printf 'restore=0\n' || printf 'restore=%s\n' "$?"; fi
'''
            result = subprocess.run(
                [BASH, '-c', script, 'test', root.as_posix(), revision, fixture.as_posix()],
                capture_output=True, text=True,
                env={**os.environ, 'AUDIT_RC': str(audit_rc), 'APPLY_RC': str(apply_rc),
                     'RESTORE_RC': str(restore_rc), 'MAKE_BACKUP': str(make_backup)},
            )
            trace = (root / 'trace').read_text() if (root / 'trace').exists() else ''
            return result, trace

    def test_audit_failure_stops_before_quiescing_or_writing(self):
        result, trace = self.run_migration(audit_rc=2)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rc=1 stopped=0 migrated=0 backup=\n', result.stdout)
        self.assertEqual(len(trace.splitlines()), 1)
        self.assertIn('--dry-run', trace)
        self.assertNotIn('systemctl', trace)
        self.assertNotIn('--apply', trace)

    def test_migration_quiesces_old_api_and_records_a_unique_backup(self):
        result, trace = self.run_migration()
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rc=0 stopped=1 migrated=1 backup=', result.stdout)
        self.assertIn('restore=0\n', result.stdout)
        lines = trace.splitlines()
        self.assertIn('--dry-run', lines[0])
        self.assertEqual(lines[1], 'systemctl stop metaontoos-api')
        self.assertIn('--apply', lines[2])
        self.assertIn('--backup=', lines[2])
        self.assertIn('--rollback=', lines[3])
        self.assertIn('--report=', lines[3])

    def test_already_current_does_not_invent_a_backup_or_rollback(self):
        result, trace = self.run_migration(planned=0, apply={'result': 'already-current', 'writesPerformed': 0}, make_backup=0)
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rc=0 stopped=1 migrated=0 backup=', result.stdout)
        self.assertIn('restore=1', result.stdout)
        self.assertNotIn('--rollback', trace)

    def test_mismatched_migration_receipt_fails_closed(self):
        result, _ = self.run_migration(apply={'writesPerformed': 0})
        self.assertEqual(result.returncode, 0, result.stderr)
        self.assertIn('rc=1 stopped=1 migrated=0 backup=', result.stdout)
        self.assertNotIn('restore=', result.stdout)

    def run_recovery(self, *, switched, stopped, migrated, restore_rc=0, activate_rc=0,
                     target_has_script=False, backup_exists=False):
        with tempfile.TemporaryDirectory() as folder:
            root = Path(folder)
            old, new = 'b' * 40, 'a' * 40
            state = root / 'state'
            (state / 'logs').mkdir(parents=True)
            target = root / 'releases' / new
            previous = root / 'releases' / old
            target.mkdir(parents=True)
            previous.mkdir(parents=True)
            if target_has_script:
                (target / 'backend' / 'scripts').mkdir(parents=True)
                (target / 'backend' / 'scripts' / 'migrate-ontology-type-keys.ts').write_text('// fixture\n')
            backup = root / 'backups' / 'type-keys.json'
            if backup_exists:
                backup.parent.mkdir()
                backup.write_text('{}')
            script = 'set -Eeuo pipefail\n' + f'''
root="{root.as_posix()}"; state="{state.as_posix()}"; revision="{new}"; previous_revision="{old}"; target="{target.as_posix()}"; previous="{previous.as_posix()}"
switched={switched}; type_keys_stopped={stopped}; type_keys_migrated={migrated}
type_keys_worker='worker'; type_keys_config='config'; type_keys_backup='{backup.as_posix() if backup_exists else ""}'
''' + function('recover() {', '\ntrap recover ERR') + r'''
write_result() { printf '%s\n' "$1" > "$state/result"; }
activate() { printf 'activate %s\n' "$1" >> "$state/calls"; return "${ACTIVATE_RC:-0}"; }
restore_type_keys() { printf 'restore\n' >> "$state/calls"; return "${RESTORE_RC:-0}"; }
systemctl() { printf 'systemctl %s\n' "$*" >> "$state/calls"; return 0; }
python3() { cat >/dev/null; }
trap recover ERR
false
'''
            result = subprocess.run(
                [BASH, '-c', script],
                capture_output=True, text=True,
                env={**os.environ, 'RESTORE_RC': str(restore_rc), 'ACTIVATE_RC': str(activate_rc)},
            )
            calls = (state / 'calls').read_text().splitlines() if (state / 'calls').exists() else []
            status = (state / 'result').read_text().strip() if (state / 'result').exists() else ''
            return result, calls, status

    def test_recovery_reverses_keys_before_restarting_the_old_api(self):
        result, calls, status = self.run_recovery(switched=1, stopped=1, migrated=1)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(calls[0], 'systemctl stop metaontoos-api')
        self.assertEqual(calls[1], 'restore')
        self.assertTrue(calls[2].startswith('activate '))
        self.assertEqual(status, 'failed_rolled_back')

    def test_recovery_never_starts_legacy_api_when_reverse_migration_fails(self):
        result, calls, status = self.run_recovery(switched=1, stopped=1, migrated=1, restore_rc=1)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(calls, ['systemctl stop metaontoos-api', 'restore'])
        self.assertEqual(status, 'failed_type_key_rollback_failed')

    def test_recovery_refuses_to_activate_legacy_release_over_typed_graph(self):
        result, calls, status = self.run_recovery(
            switched=1, stopped=1, migrated=0, target_has_script=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(calls, [])
        self.assertEqual(status, 'failed_key_schema_rollback_unsupported')

    def test_recovery_restores_old_api_when_new_activation_never_started(self):
        result, calls, status = self.run_recovery(
            switched=0, stopped=1, migrated=0, backup_exists=True, restore_rc=1)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(calls, ['restore'])
        self.assertEqual(status, 'failed_type_key_rollback_failed')
        result, calls, status = self.run_recovery(switched=0, stopped=1, migrated=0, backup_exists=True)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(calls, ['restore', 'systemctl start metaontoos-api'])
        self.assertEqual(status, 'failed')
        result, calls, status = self.run_recovery(switched=0, stopped=1, migrated=0)
        self.assertEqual(result.returncode, 1, result.stderr)
        self.assertEqual(calls, ['systemctl start metaontoos-api'])
        self.assertEqual(status, 'failed')


if __name__ == '__main__':
    unittest.main()
