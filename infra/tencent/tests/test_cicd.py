"""Release trust boundaries, archive safety, and truthful controller receipts."""
from __future__ import annotations

import hashlib
import gzip
import importlib.util
import io
import json
import os
from pathlib import Path
import shlex
import subprocess
import sys
import tarfile
import tempfile
import textwrap
import time
import unittest
from unittest.mock import patch

KIT = Path(__file__).resolve().parents[1]
SHA = "a" * 40
OTHER = "b" * 40
REPO = "Bert0000000000/MetaOntoOS"


def load(name):
    path = KIT / (name + ".py")
    if not path.is_file():
        raise AssertionError("Missing deployment implementation: " + path.name)
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


def run_fixture(**changes):
    result = dict(id=25, run_number=4, run_attempt=1, name="CI", head_sha=SHA,
                  head_branch="main", event="push", head_repository={"full_name": REPO},
                  status="completed", conclusion="success")
    result.update(changes)
    return result


def archive_bytes(name="infra/tencent/release.sh", kind=None, revision=SHA, duplicate=False, content=None):
    output = io.BytesIO()
    with tarfile.open(fileobj=output, mode="w", format=tarfile.PAX_FORMAT,
                      pax_headers={"comment": revision}) as archive:
        item = tarfile.TarInfo(name)
        data = content if content is not None else b"#!/bin/bash\nexit 0\n"
        item.mode = 0o755
        if kind is not None:
            item.type = kind
            item.linkname = "/etc/passwd"
        else:
            item.size = len(data)
        archive.addfile(item, None if kind else io.BytesIO(data))
        if duplicate:
            archive.addfile(item, io.BytesIO(data))
    return gzip.compress(output.getvalue(), mtime=0)


class ReleaseCheckoutTests(unittest.TestCase):
    def test_automatic_release_discards_sparse_ci_clone_before_full_checkout(self):
        workflows = KIT.parent.parent / ".github" / "workflows"
        text = (workflows / "tencent-deploy.yml").read_text(encoding="utf-8")
        reset = text.find('rm -rf "$GITHUB_WORKSPACE/.git"')
        checkout = text.find("uses: actions/checkout@")
        self.assertGreaterEqual(reset, 0, "release must discard the partial clone")
        self.assertGreater(checkout, reset, "partial clone must be discarded before checkout")

    def test_emergency_release_normalizes_exact_api_archive_without_full_git_clone(self):
        workflow = KIT.parent.parent / ".github" / "workflows" / "tencent-manual-deploy.yml"
        text = workflow.read_text(encoding="utf-8")
        self.assertIn("runs-on: [self-hosted, linux, x64, metaontoos-ci]", text)
        self.assertNotIn("uses: actions/checkout@", text, "full Git checkout stalls on the runner")
        for required in ("/tarball/$RELEASE_SHA", "GH_TOKEN: ${{ github.token }}",
                         "--speed-limit 10000", 'pax_headers={"comment": revision}'):
            self.assertIn(required, text)

    def test_normalized_api_archive_matches_controller_contract(self):
        workflow = KIT.parent.parent / ".github" / "workflows" / "tencent-manual-deploy.yml"
        lines = workflow.read_text(encoding="utf-8").splitlines()
        start = next(i for i, line in enumerate(lines) if 'python3 - "$src"' in line) + 1
        end = next(i for i in range(start, len(lines)) if lines[i].strip() == "PY")
        normalizer = textwrap.dedent("\n".join(lines[start:end]))
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            source, target = root / "api.tar.gz", root / "normalized.tar.gz"
            with tarfile.open(source, "w:gz", format=tarfile.PAX_FORMAT) as archive:
                prefix = "Bert0000000000-MetaOntoOS-" + SHA[:7]
                directory_entry = tarfile.TarInfo(prefix + "/")
                directory_entry.type = tarfile.DIRTYPE
                archive.addfile(directory_entry)
                script = tarfile.TarInfo(prefix + "/infra/tencent/release.sh")
                payload = b"#!/bin/bash\nexit 0\n"
                script.mode, script.size = 0o755, len(payload)
                archive.addfile(script, io.BytesIO(payload))
                document = tarfile.TarInfo(prefix + "/README.md")
                body = b"exact revision\n"
                document.mode, document.size = 0o644, len(body)
                archive.addfile(document, io.BytesIO(body))
            completed = subprocess.run([sys.executable, "-c", normalizer, str(source), str(target), SHA],
                                       text=True, capture_output=True)
            self.assertEqual(completed.returncode, 0, completed.stderr)
            with tarfile.open(target, "r:gz") as archive:
                self.assertEqual(archive.pax_headers.get("comment"), SHA)
                members = {member.name: member for member in archive.getmembers()}
                self.assertEqual(set(members), {"infra/tencent/release.sh", "README.md"})
                self.assertGreater(members["infra/tencent/release.sh"].mode & 0o111, 0)
                self.assertEqual(archive.extractfile("README.md").read(), body)
            bundle = target.read_bytes()
            with tempfile.TemporaryDirectory() as staged:
                result = load("ci_server").stage_source(
                    io.BytesIO(bundle), Path(staged), SHA, hashlib.sha256(bundle).hexdigest())
                self.assertEqual((result / "infra/tencent/release.sh").read_bytes(), payload)


class GateTests(unittest.TestCase):
    def event(self):
        return {"repository": {"full_name": REPO}, "workflow_run": run_fixture()}

    def evaluate(self, event=None, runs=None, main=SHA, checkout=SHA, event_name="workflow_run"):
        return load("ci_gate").validate(event or self.event(), event_name, REPO, main,
                                        checkout, runs if runs is not None else [run_fixture()])

    def test_exact_successful_main_push_can_deploy(self):
        self.assertEqual(self.evaluate(), SHA)

    def test_stale_main_or_checkout_cannot_deploy(self):
        for kwargs in ({"main": OTHER}, {"checkout": OTHER}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                self.evaluate(**kwargs)

    def test_pr_fork_branch_and_unsuccessful_trigger_are_rejected(self):
        for field, value in (("event", "pull_request"), ("head_branch", "feature"),
                             ("conclusion", "failure"), ("status", "in_progress"),
                             ("name", "Fake CI"),
                             ("head_repository", {"full_name": "attacker/fork"})):
            event = self.event()
            event["workflow_run"][field] = value
            with self.subTest(field=field), self.assertRaises(ValueError):
                self.evaluate(event=event)

    def test_latest_attempt_must_pass_and_cannot_reuse_old_success(self):
        for conclusion, status in (("failure", "completed"), ("cancelled", "completed"),
                                   (None, "in_progress"), ("skipped", "completed")):
            later = run_fixture(run_attempt=2, conclusion=conclusion, status=status)
            with self.subTest(conclusion=conclusion), self.assertRaises(ValueError):
                self.evaluate(runs=[run_fixture(), later])

    def test_missing_or_foreign_api_run_cannot_pass(self):
        for runs in ([], [run_fixture(head_sha=OTHER)],
                     [run_fixture(head_repository={"full_name": "attacker/fork"})]):
            with self.subTest(runs=runs), self.assertRaises(ValueError):
                self.evaluate(runs=runs)

    def test_dispatch_requires_main_ref_and_successful_exact_ci(self):
        event = {"repository": {"full_name": REPO}, "ref": "refs/heads/main"}
        self.assertEqual(self.evaluate(event=event, event_name="workflow_dispatch"), SHA)
        event["ref"] = "refs/heads/feature"
        with self.assertRaises(ValueError):
            self.evaluate(event=event, event_name="workflow_dispatch")


class ArchiveTests(unittest.TestCase):
    def extract(self, data, target, **kwargs):
        return load("ci_server").stage_source(io.BytesIO(data), target, SHA,
                                             hashlib.sha256(data).hexdigest(), **kwargs)

    def test_valid_archive_is_immutable_and_cannot_be_replaced(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            first = self.extract(archive_bytes(), root)
            second = self.extract(archive_bytes(), root)
            self.assertEqual(first, root / "releases" / SHA)
            self.assertEqual(first, second)
            self.assertEqual((first / "infra/tencent/release.sh").read_bytes(), b"#!/bin/bash\nexit 0\n")
            changed = archive_bytes("other")
            with self.assertRaises(ValueError):
                self.extract(changed, root)

    def test_wrong_digest_or_wrong_revision_writes_no_release(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            with self.assertRaises(ValueError):
                load("ci_server").stage_source(io.BytesIO(archive_bytes()), root, SHA, "0" * 64)
            with self.assertRaises(ValueError):
                self.extract(archive_bytes(revision=OTHER), root)
            self.assertFalse((root / "releases" / SHA).exists())

    def test_traversal_links_special_files_duplicate_and_private_inputs_are_rejected(self):
        cases = [("../escape", None), ("/absolute", None), ("a/../../escape", None),
                 ("a\\..\\escape", None), ("C:/escape", None),
                 ("private/credentials.json", None), ("backend/.env", None),
                 ("infra/tencent/private/key", None), ("x", tarfile.SYMTYPE),
                 ("x", tarfile.LNKTYPE), ("x", tarfile.CHRTYPE), ("x", tarfile.FIFOTYPE)]
        for name, kind in cases:
            with self.subTest(name=name, kind=kind), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                with self.assertRaises(ValueError):
                    self.extract(archive_bytes(name, kind), root)
                self.assertFalse((root / "releases" / SHA).exists())
        with tempfile.TemporaryDirectory() as directory, self.assertRaises(ValueError):
            self.extract(archive_bytes(duplicate=True), Path(directory))

    def test_compressed_and_expanded_limits_fail_closed(self):
        data = archive_bytes()
        for limits in ({"compressed_limit": 5}, {"expanded_limit": 5},
                       {"expanded_limit": 100}, {"member_limit": 0}):
            with self.subTest(limits=limits), tempfile.TemporaryDirectory() as directory:
                with self.assertRaises(ValueError):
                    self.extract(data, Path(directory), **limits)


class CommandTests(unittest.TestCase):
    def test_only_exact_release_status_and_rollback_commands_are_accepted(self):
        parse = load("ci_server").parse_command
        self.assertEqual(parse(f"release {SHA} {'c' * 64}"), ("release", SHA, "c" * 64))
        self.assertEqual(parse(f"status {SHA}"), ("status", SHA))
        self.assertEqual(parse("rollback"), ("rollback",))
        for command in ("", "bash", "rollback /tmp", f"status {SHA} extra",
                        f"status {SHA};id", f"release {SHA} bad", "status " + SHA[:7],
                        f"release {SHA} {'c' * 64}\n", f" status {SHA}"):
            with self.subTest(command=command), self.assertRaises(ValueError):
                parse(command)

    def test_stale_or_mismatched_success_result_cannot_report_success(self):
        server = load("ci_server")
        job = {"operation": "release", "requested_revision": SHA, "started_at": 100.0}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "result.json"
            for result in ({"status": "success", "revision": OTHER},
                           {"status": "rolled_back", "revision": OTHER}, {"status": "success"}):
                path.write_text(json.dumps(result))
                self.assertEqual(server.finish_result(job, 0, path)["status"], "failed")
            path.write_text(json.dumps({"status": "success", "revision": SHA}))
            self.assertEqual(server.finish_result(job, 0, path)["status"], "success")
            self.assertEqual(server.finish_result(job, 1, path)["status"], "failed")

    def test_failed_deployment_receipt_preserves_actual_rollback_revision(self):
        server = load("ci_server")
        job = {"operation": "release", "requested_revision": SHA, "started_at": 100.0}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "result.json"
            path.write_text(json.dumps({"status": "rolled_back", "revision": OTHER,
                                        "previous_revision": OTHER, "password": "do-not-copy"}))
            result = server.finish_result(job, 1, path)
            self.assertEqual(result["status"], "failed")
            self.assertEqual(result["release_status"], "rolled_back")
            self.assertEqual(result["revision"], OTHER)
            self.assertNotIn("do-not-copy", json.dumps(result))

    def test_missing_result_is_failure_and_rollback_requires_verified_full_revision(self):
        server = load("ci_server")
        job = {"operation": "rollback", "requested_revision": SHA, "started_at": 100.0}
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "result.json"
            self.assertEqual(server.finish_result(job, 0, path)["status"], "failed")
            path.write_text(json.dumps({"status": "rolled_back", "revision": OTHER}))
            self.assertEqual(server.finish_result(job, 0, path)["status"], "success")
            path.write_text(json.dumps({"status": "rolled_back", "revision": "unknown"}))
            self.assertEqual(server.finish_result(job, 0, path)["status"], "failed")


class BundleTests(unittest.TestCase):
    def test_bundle_uses_exact_git_object_and_ignores_local_files(self):
        bundle = load("bundle")
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            repo = root / "repo"
            repo.mkdir()
            subprocess.run(["git", "init", "-q", str(repo)], check=True)
            for key, value in (("user.name", "CI test"), ("user.email", "ci@example.invalid"),
                               ("core.autocrlf", "true"), ("core.safecrlf", "false")):
                subprocess.run(["git", "-C", str(repo), "config", key, value], check=True)
            (repo / "source.txt").write_bytes(b"committed source\n")
            subprocess.run(["git", "-C", str(repo), "add", "source.txt"], check=True)
            subprocess.run(["git", "-C", str(repo), "commit", "-qm", "fixture"], check=True)
            sha = subprocess.check_output(["git", "-C", str(repo), "rev-parse", "HEAD"], text=True).strip()
            (repo / "source.txt").write_text("local edits\n")
            (repo / "credentials.env").write_text("secret\n")
            first, second = root / "one.tar.gz", root / "two.tar.gz"
            self.assertEqual(bundle.create(repo, sha, first), bundle.create(repo, sha, second))
            self.assertEqual(first.read_bytes(), second.read_bytes())
            with tarfile.open(first) as archive:
                self.assertEqual(archive.pax_headers.get("comment"), sha)
                self.assertEqual(archive.getnames(), ["source.txt"])
                self.assertEqual(archive.extractfile("source.txt").read(), b"committed source\n")


class ClientTests(unittest.TestCase):
    def queue_helper(self, root):
        helper, counter = root / "receiver.py", root / "count"
        helper.write_text("import json,sys\nfrom pathlib import Path\n"
                          "p=Path(" + repr(str(counter)) + ")\n"
                          "n=int(p.read_text())+1 if p.exists() else 1\np.write_text(str(n))\n"
                          "sys.stdin.buffer.read()\n"
                          "print(json.dumps({'status':'busy' if n==1 else 'success',"
                          "'requested_revision':'" + SHA + "','revision':'" + SHA + "'}))\n")
        bundle = root / "source"
        bundle.write_bytes(b"synthetic source")
        return [sys.executable, str(helper)], counter, bundle

    def test_only_explicit_busy_retries_after_fresh_gate_before_second_upload(self):
        client = load("ci_client")
        with tempfile.TemporaryDirectory() as directory:
            ssh, counter, bundle = self.queue_helper(Path(directory))
            gates = []
            def gate(operation):
                self.assertEqual(counter.read_text(), "1")
                gates.append(operation)
            with patch.object(client.time, "sleep"):
                result = client.submit(ssh, "deploy", SHA, bundle, gate=gate)
            self.assertEqual(result["status"], "success")
            self.assertEqual(counter.read_text(), "2")
            self.assertEqual(gates, ["deploy"])

    def test_changed_main_after_busy_prevents_second_submission(self):
        client = load("ci_client")
        with tempfile.TemporaryDirectory() as directory:
            ssh, counter, bundle = self.queue_helper(Path(directory))
            def gate(operation):
                raise ValueError("Main advanced while queued")
            with patch.object(client.time, "sleep"), self.assertRaisesRegex(ValueError, "Main advanced"):
                client.submit(ssh, "deploy", SHA, bundle, gate=gate)
            self.assertEqual(counter.read_text(), "1")

    def test_explicit_busy_reply_survives_upload_stdin_early_close(self):
        client = load("ci_client")
        with tempfile.TemporaryDirectory() as directory:
            helper = Path(directory) / "busy.py"
            helper.write_text("import json,sys\nprint(json.dumps({'status':'busy',"
                              "'requested_revision':'" + SHA + "'}))\nsys.exit(7)\n")
            response = client.invoke([sys.executable, str(helper)], "release " + SHA + " " + "c" * 64)
            self.assertEqual(response["status"], "busy")

    def test_unknown_receipt_is_never_submitted_again(self):
        client = load("ci_client")
        with tempfile.TemporaryDirectory() as directory:
            ssh, counter, bundle = self.queue_helper(Path(directory))
            helper = Path(ssh[1])
            helper.write_text(helper.read_text().replace("'busy' if n==1", "'unknown' if n==1"))
            result = client.submit(ssh, "deploy", SHA, bundle)
            self.assertEqual(result["status"], "unknown")
            self.assertEqual(counter.read_text(), "1")

    def test_upload_and_status_have_separate_timeouts(self):
        client = load("ci_client")
        client.STATUS_TIMEOUT = 0.02
        client.UPLOAD_TIMEOUT = 2
        with tempfile.TemporaryDirectory() as directory:
            helper = Path(directory) / "helper.py"
            helper.write_text("import json,sys,time\n"
                              "data=sys.stdin.buffer.read() if sys.argv[1]=='release' else b''\n"
                              "time.sleep(.1)\nprint(json.dumps({'bytes':len(data)}))\n")
            with io.BytesIO(b"source") as source:
                # Real file stdin is needed by subprocess on Windows.
                path = Path(directory) / "source"
                path.write_bytes(source.read())
                with path.open("rb") as stream:
                    result = client.invoke([sys.executable, str(helper)], "release", stream)
                self.assertEqual(result["bytes"], 6)
            with self.assertRaises(subprocess.TimeoutExpired):
                client.invoke([sys.executable, str(helper)], "status")


class InstallerTests(unittest.TestCase):
    def test_forced_command_preserves_original_command_as_one_quoted_argument(self):
        installer = load("install_ci")
        row = installer.authorized_line("ssh-ed25519 AAAAtest synthetic@invalid")
        self.assertTrue(row.startswith('restrict,command="/usr/bin/sudo -n /usr/bin/python3 '))
        self.assertIn('dispatch \\"$SSH_ORIGINAL_COMMAND\\"', row)
        for key in ("ssh-rsa AAAA", "ssh-ed25519 AAAA\nssh-ed25519 BBBB", "ssh-ed25519 AAAA bad\"comment"):
            with self.subTest(key=key), self.assertRaises(ValueError):
                installer.authorized_line(key)


@unittest.skipUnless(os.name == "posix", "Detached flock workers run on the Linux server")
class WorkerTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.root = Path(self.temporary.name)
        self.server = load("ci_server")
        self.server.ROOT = self.root
        helper = self.root / "worker.py"
        helper.write_text(
            "import sys\nfrom pathlib import Path\n"
            "sys.path.insert(0, " + repr(str(KIT)) + ")\nimport ci_server\n"
            "ci_server.ROOT = Path(" + repr(str(self.root)) + ")\n"
            "ci_server.worker(sys.argv[2],sys.argv[3],int(sys.argv[4]),sys.argv[5])\n"
            # A durable receipt precedes process teardown and inherited-fd closure.
            "import time; time.sleep(.1)\n",
            encoding="utf-8")
        self.server.INSTALLED = helper

    def submit(self, revision=SHA, content=None):
        data = archive_bytes(revision=revision, content=content)
        return self.server.dispatch("release " + revision + " " + hashlib.sha256(data).hexdigest(), io.BytesIO(data))

    def wait(self, revision):
        deadline = time.monotonic() + 10
        while time.monotonic() < deadline:
            result = self.server.dispatch("status " + revision, io.BytesIO())
            if result["status"] != "running":
                released = self.server.lock_file(self.root)
                if released is not None:
                    released.close()
                    return result
            time.sleep(.05)
        self.fail("Detached test worker did not finish")

    def successful_script(self):
        return ("#!/bin/bash\nsleep .5\nln -sfn "
                + shlex.quote(str(self.root / "releases" / SHA)) + " "
                + shlex.quote(str(self.root / "current")) + "\nprintf '%s\\n' "
                + shlex.quote(json.dumps({"status": "success", "revision": SHA}))
                + " > " + shlex.quote(str(self.root / "state/release-result.json")) + "\n").encode()

    def test_detached_worker_keeps_lock_and_exact_receipt_and_deduplicates_retry(self):
        initial = self.submit(content=self.successful_script())
        self.assertEqual(initial["status"], "running")
        self.assertEqual(self.submit(OTHER)["status"], "busy")
        result = self.wait(SHA)
        self.assertEqual(result["status"], "success")
        self.assertEqual(result["revision"], SHA)
        self.assertEqual(self.submit(content=self.successful_script())["job_id"], initial["job_id"])
        self.assertEqual((self.root / "state/logs" / (SHA + ".log")).stat().st_mode & 0o777, 0o600)

    def test_rollback_cannot_overwrite_release_ledger_or_permit_original_release_again(self):
        initial = self.submit(content=self.successful_script())
        self.assertEqual(self.wait(SHA)["status"], "success")
        ledger = self.root / "state/release-ledger" / SHA / "result.json"
        saved = ledger.read_bytes()
        restored = self.root / "releases" / OTHER
        restored.mkdir()
        (self.root / "current").unlink()
        (self.root / "current").symlink_to(restored)
        rollback = dict(status="success", operation="rollback", requested_revision=SHA,
                        revision=OTHER, job_id="c" * 32)
        self.server.write_json(self.root / "state/jobs" / (SHA + ".json"), rollback)
        for attempt in range(2):
            result = self.submit(content=self.successful_script())
            self.assertEqual(result["status"], "failed")
            self.assertEqual(result["error"], "revision_already_released_not_current")
            self.assertEqual(result["revision"], OTHER)
            self.assertEqual(self.server.current_revision(self.root), OTHER)
            self.assertEqual(ledger.read_bytes(), saved)
        status = self.server.dispatch("status " + SHA, io.BytesIO())
        self.assertEqual(status["revision"], OTHER)
        self.assertEqual(status["operation"], "rollback")

    def test_worker_clears_stale_success_and_reports_missing_new_result_as_failure(self):
        state = self.root / "state"
        state.mkdir()
        (state / "release-result.json").write_text(json.dumps({"status": "success", "revision": SHA}))
        self.submit(content=b"#!/bin/bash\nexit 1\n")
        result = self.wait(SHA)
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "missing_or_invalid_release_result")

    def test_failed_worker_launch_records_a_terminal_failure(self):
        with patch.object(self.server.subprocess, "Popen", side_effect=OSError("synthetic launch failure")):
            result = self.submit()
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "worker_start_failed")

    def test_running_receipt_without_live_lock_is_reported_as_interrupted(self):
        path = self.root / "state/jobs" / (SHA + ".json")
        self.server.write_json(path, {"status": "running", "operation": "release", "requested_revision": SHA})
        result = self.server.dispatch("status " + SHA, io.BytesIO())
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "worker_interrupted")

    def test_worker_watchdog_stops_the_entire_release_group_before_unlocking(self):
        helper = self.server.INSTALLED
        helper.write_text(helper.read_text().replace("ci_server.worker(",
                         "ci_server.WORKER_TIMEOUT = .25\nci_server.worker("))
        child_path = self.root / "child.pid"
        child = ("import os,time; from pathlib import Path; Path(" + repr(str(child_path))
                 + ").write_text(str(os.getpid())); time.sleep(30)")
        script = ("#!/bin/bash\npython3 -c " + shlex.quote(child) + " &\nwait\n").encode()
        self.submit(content=script)
        result = self.wait(SHA)
        self.assertEqual(result["status"], "failed")
        self.assertEqual(result["error"], "worker_timeout")
        self.assertTrue(child_path.exists(), "Watchdog fixture child must actually start")
        child_stat = Path("/proc") / child_path.read_text() / "stat"
        if child_stat.exists():
            self.assertEqual(child_stat.read_text().split()[2], "Z", "A descendant is still running")
        lock = self.server.lock_file(self.root)
        self.assertIsNotNone(lock)
        lock.close()


if __name__ == "__main__":
    unittest.main()
