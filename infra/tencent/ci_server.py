"""Root-owned, forced-command source receiver. No shell or arbitrary path interface."""
from __future__ import annotations

import hashlib
import gzip
import json
import os
from pathlib import Path, PurePosixPath
import re
import shutil
import signal
import subprocess
import sys
import tarfile
import tempfile
import threading
import time
import uuid

ROOT = Path("/srv/metaontoos")
INSTALLED = Path("/usr/local/lib/metaontoos-ci/ci_server.py")
FULL_SHA = re.compile(r"[0-9a-f]{40}\Z")
DIGEST = re.compile(r"[0-9a-f]{64}\Z")
COMPRESSED_LIMIT = 256 * 1024 * 1024
EXPANDED_LIMIT = 2 * 1024 * 1024 * 1024
MEMBER_LIMIT = 100_000
WORKER_TIMEOUT = 40 * 60


def parse_command(command):
    if re.fullmatch(r"release [0-9a-f]{40} [0-9a-f]{64}", command):
        return tuple(command.split(" "))
    if re.fullmatch(r"status [0-9a-f]{40}", command):
        return tuple(command.split(" "))
    if command == "rollback":
        return ("rollback",)
    raise ValueError("Only release SHA SHA256, status SHA, and rollback are allowed")


def safe_member(member):
    name = member.name
    path = PurePosixPath(name)
    parts = path.parts
    if (not name or "\\" in name or ":" in name or name.startswith("/")
            or any(part in ("..", ".") for part in name.split("/"))
            or not parts or any(ord(char) < 32 for char in name)
            or not (member.isdir() or member.isreg())
            or any(part.lower() in ("private", ".git", ".ssh") for part in parts)
            or any(part == ".env" or (part.startswith(".env.")
                                     and not part.endswith((".example", ".sample", ".template")))
                   for part in parts)):
        raise ValueError("Unsafe source archive entry")
    return path


def stage_source(stream, root, revision, digest, *, compressed_limit=COMPRESSED_LIMIT,
                 expanded_limit=EXPANDED_LIMIT, member_limit=MEMBER_LIMIT):
    if not FULL_SHA.fullmatch(revision) or not DIGEST.fullmatch(digest):
        raise ValueError("Invalid release identity")
    releases = root / "releases"
    releases.mkdir(mode=0o755, parents=True, exist_ok=True)
    state = root / "state" / "bundles"
    state.mkdir(mode=0o700, parents=True, exist_ok=True)
    # Digest verification happens before extraction; the upload is never a pathname from SSH.
    with tempfile.TemporaryFile(dir=state) as upload:
        checksum, count = hashlib.sha256(), 0
        while True:
            block = stream.read(1024 * 1024)
            if not block:
                break
            count += len(block)
            if count > compressed_limit:
                raise ValueError("Compressed source limit exceeded")
            checksum.update(block)
            upload.write(block)
        if checksum.hexdigest() != digest:
            raise ValueError("Source checksum mismatch")
        target = releases / revision
        identity = state / (revision + ".sha256")
        if target.exists():
            if target.is_symlink() or not target.is_dir() or not identity.is_file() or identity.read_text().strip() != digest:
                raise ValueError("An immutable release already exists with a different bundle")
            return target
        upload.seek(0)
        staging = Path(tempfile.mkdtemp(prefix=".incoming-", dir=releases))
        try:
            # Bound decompression before tarfile parses PAX headers (which may themselves be huge).
            with tempfile.TemporaryFile(dir=state) as expanded_archive:
                expanded_bytes = 0
                with gzip.GzipFile(fileobj=upload, mode="rb") as compressed:
                    while True:
                        block = compressed.read(1024 * 1024)
                        if not block:
                            break
                        expanded_bytes += len(block)
                        if expanded_bytes > expanded_limit:
                            raise ValueError("Expanded source limit exceeded")
                        expanded_archive.write(block)
                expanded_archive.seek(0)
                extract_archive(expanded_archive, staging, revision, expanded_limit, member_limit)
            staging.chmod(0o755)
            staging.rename(target)
            identity.write_text(digest + "\n", encoding="ascii")
            identity.chmod(0o600)
        finally:
            if staging.exists():
                shutil.rmtree(staging)
    return target


def extract_archive(source, staging, revision, expanded_limit, member_limit):
    with tarfile.open(fileobj=source, mode="r:") as archive:
        if archive.pax_headers.get("comment") != revision:
            raise ValueError("Archive Git revision does not match requested release")
        members, seen, expanded = [], set(), 0
        for member in archive:
            name = safe_member(member)
            normalized = str(name)
            if normalized in seen:
                raise ValueError("Duplicate source archive entry")
            seen.add(normalized)
            expanded += member.size
            if len(seen) > member_limit or expanded > expanded_limit or member.size < 0:
                raise ValueError("Expanded source limit exceeded")
            members.append((member, name))
        if not members:
            raise ValueError("Empty source archive")
        for member, name in members:
            destination = staging.joinpath(*name.parts)
            if member.isdir():
                destination.mkdir(mode=0o755, parents=True, exist_ok=True)
                destination.chmod(0o755)
            else:
                destination.parent.mkdir(mode=0o755, parents=True, exist_ok=True)
                # Parents created under a strict root umask must still be runtime-readable.
                for parent in destination.parents:
                    if parent == staging.parent:
                        break
                    parent.chmod(0o755)
                source = archive.extractfile(member)
                if source is None:
                    raise ValueError("Missing archive file data")
                with source, destination.open("xb") as output:
                    shutil.copyfileobj(source, output)
                destination.chmod(0o755 if member.mode & 0o111 else 0o644)


def write_json(path, data):
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    temporary = path.with_name(path.name + ".tmp-" + uuid.uuid4().hex)
    temporary.write_text(json.dumps(data, sort_keys=True) + "\n", encoding="utf-8")
    temporary.chmod(0o600)
    os.replace(temporary, path)


def read_json(path):
    with path.open(encoding="utf-8") as source:
        value = json.load(source)
    if not isinstance(value, dict):
        raise ValueError("Invalid controller state")
    return value


def write_once_json(path, data):
    """A release identity and its terminal evidence can never be replaced by rollback jobs."""
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as output:
        os.chmod(path, 0o600)
        output.write(json.dumps(data, sort_keys=True) + "\n")
        output.flush()
        os.fsync(output.fileno())
    if os.name == "posix":
        descriptor = os.open(path.parent, os.O_RDONLY | os.O_DIRECTORY)
        try:
            os.fsync(descriptor)
        finally:
            os.close(descriptor)


def ledger_directory(revision):
    return ROOT / "state" / "release-ledger" / revision


def finish_job(job_path, receipt):
    if receipt.get("operation") == "release":
        terminal = ledger_directory(receipt["requested_revision"]) / "result.json"
        if not terminal.exists():
            write_once_json(terminal, receipt)
    write_json(job_path, receipt)


def truthful_receipt(receipt):
    result = dict(receipt)
    try:
        active = current_revision(ROOT)
        result["active_revision"] = active
    except (OSError, ValueError):
        active = None
    if result.get("status") == "success" and result.get("revision") != active:
        result["status"] = "failed"
        result["error"] = ("revision_already_released_not_current"
                           if result.get("operation") == "release" else "revision_no_longer_current")
        if active:
            result["revision"] = active
        else:
            result.pop("revision", None)
    return result


def finish_result(job, returncode, result_path):
    receipt = dict(job, status="failed", finished_at=time.time(), exit_code=returncode)
    try:
        result = read_json(result_path)
    except (OSError, ValueError):
        receipt["error"] = "missing_or_invalid_release_result"
        return receipt
    # Only fixed, nonsecret fields from a private deployment log cross the SSH boundary.
    for field in ("revision", "previous_revision"):
        if isinstance(result.get(field), str) and FULL_SHA.fullmatch(result[field]):
            receipt[field] = result[field]
    state = result.get("status")
    if state in ("success", "failed", "rolled_back", "rollback_failed", "failed_rolled_back", "failed_rollback_failed"):
        receipt["release_status"] = state
    expected = (job["operation"] == "release" and state == "success"
                and result.get("revision") == job["requested_revision"])
    rolled_back = (job["operation"] == "rollback" and state == "rolled_back"
                   and FULL_SHA.fullmatch(str(result.get("revision", "")))
                   and result["revision"] != job["requested_revision"])
    if returncode == 0 and (expected or rolled_back):
        receipt["status"] = "success"
    else:
        receipt["error"] = "release_failed_or_revision_mismatch"
    return receipt


def lock_file(root):
    import fcntl  # Linux server only; archive and receipt validation also run on Windows.
    path = root / "state" / "release.lock"
    path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    handle = path.open("a+")
    os.chmod(path, 0o600)
    try:
        fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
    except BlockingIOError:
        handle.close()
        return None
    return handle


def current_revision(root):
    current = (root / "current").resolve(strict=True)
    if current.parent != (root / "releases").resolve() or not FULL_SHA.fullmatch(current.name):
        raise ValueError("Current deployment is not an identified release")
    return current.name


def dispatch(command, stream):
    parts = parse_command(command)
    operation = parts[0]
    if operation == "status":
        path = ROOT / "state" / "jobs" / (parts[1] + ".json")
        if not path.is_file():
            return {"status": "unknown", "requested_revision": parts[1]}
        result = read_json(path)
        if result.get("status") == "running":
            status_lock = lock_file(ROOT)
            if status_lock is not None:
                try:
                    result = read_json(path)
                    if result.get("status") == "running":
                        terminal = ledger_directory(parts[1]) / "result.json"
                        if result.get("operation") == "release" and terminal.is_file():
                            result = read_json(terminal)
                            write_json(path, result)
                        else:
                            result = dict(result, status="failed", error="worker_interrupted", finished_at=time.time())
                            finish_job(path, result)
                finally:
                    status_lock.close()
        return truthful_receipt(result)
    requested = parts[1] if operation == "release" else current_revision(ROOT)
    path = ROOT / "state" / "jobs" / (requested + ".json")
    lock = lock_file(ROOT)
    if lock is None:
        return {"status": "busy", "requested_revision": requested}
    try:
        if operation == "release":
            ledger = ledger_directory(requested)
            started, terminal = ledger / "started.json", ledger / "result.json"
            if started.exists():
                previous = read_json(terminal if terminal.exists() else started)
                if previous.get("status") == "running":
                    previous = dict(previous, status="failed", error="worker_interrupted", finished_at=time.time())
                    if not terminal.exists():
                        write_once_json(terminal, previous)
                return truthful_receipt(previous)
        if operation == "release":
            release = stage_source(stream, ROOT, requested, parts[2])
        else:
            release = ROOT / "releases" / requested
        if not (release / "infra/tencent/release.sh").is_file():
            raise ValueError("Release entry point is missing")
        job = dict(status="running", operation=operation, requested_revision=requested,
                   job_id=uuid.uuid4().hex, started_at=time.time(),
                   log_path=str(ROOT / "state" / "logs" / (requested + ".log")))
        if operation == "release":
            write_once_json(ledger_directory(requested) / "started.json", job)
        write_json(path, job)
        # Child retains the already-acquired flock after this forced SSH session exits.
        try:
            process = subprocess.Popen(["/usr/bin/python3", str(INSTALLED), "worker", requested,
                          operation, str(lock.fileno()), job["job_id"]],
                         stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                         start_new_session=True, pass_fds=(lock.fileno(),), close_fds=True)
            # The SSH controller exits immediately; test/long-lived callers also reap their child.
            threading.Thread(target=process.wait, daemon=True).start()
        except OSError:
            job = dict(job, status="failed", error="worker_start_failed", finished_at=time.time())
            finish_job(path, job)
        return job
    finally:
        lock.close()


def worker(revision, operation, lock_fd, job_id):
    if (not FULL_SHA.fullmatch(revision) or operation not in ("release", "rollback")
            or not re.fullmatch(r"[0-9a-f]{32}", job_id)):
        raise ValueError("Invalid worker identity")
    os.fstat(lock_fd)
    job_path = ROOT / "state" / "jobs" / (revision + ".json")
    job = read_json(job_path)
    if job.get("job_id") != job_id or job.get("status") != "running":
        raise ValueError("Worker identity does not match durable job")
    result_path = ROOT / "state" / "release-result.json"
    if result_path.exists():
        # Never interpret a successful receipt left by an earlier deployment as fresh acceptance.
        result_path.unlink()
    log_path = ROOT / "state" / "logs" / (revision + ".log")
    log_path.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    command = ["/bin/bash", str(ROOT / "releases" / revision / "infra/tencent/release.sh"),
               revision if operation == "release" else "rollback"]
    environment = {"PATH": "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin",
                   "HOME": "/root", "LANG": "C.UTF-8", "METAONTOOS_CI_LOCK_HELD": "1"}
    try:
        with log_path.open("ab", buffering=0) as log:
            log_path.chmod(0o600)
            process = subprocess.Popen(command, stdin=subprocess.DEVNULL, stdout=log, stderr=log,
                                       env=environment, start_new_session=True)
            try:
                returncode = process.wait(timeout=WORKER_TIMEOUT)
            except subprocess.TimeoutExpired:
                # Keep our flock until the entire release process group has stopped.
                os.killpg(process.pid, signal.SIGTERM)
                try:
                    process.wait(timeout=30)
                except subprocess.TimeoutExpired:
                    pass
                try:
                    os.killpg(process.pid, signal.SIGKILL)
                except ProcessLookupError:
                    pass
                process.wait()
                receipt = dict(job, status="failed", error="worker_timeout", finished_at=time.time())
                finish_job(job_path, receipt)
                return
        receipt = finish_result(job, returncode, result_path)
    except Exception:
        receipt = dict(job, status="failed", error="worker_failed", finished_at=time.time())
    finish_job(job_path, receipt)


def main():
    os.umask(0o077)
    if os.geteuid() != 0:
        raise ValueError("The installed controller must run through its dedicated sudo rule")
    if len(sys.argv) == 3 and sys.argv[1] == "dispatch":
        result = dispatch(sys.argv[2], sys.stdin.buffer)
        print(json.dumps(result, sort_keys=True))
    elif len(sys.argv) == 6 and sys.argv[1] == "worker":
        worker(sys.argv[2], sys.argv[3], int(sys.argv[4]), sys.argv[5])
    else:
        raise ValueError("Invalid controller invocation")


if __name__ == "__main__":
    try:
        main()
    except Exception:
        print(json.dumps({"status": "rejected", "error": "controller_request_rejected"}))
        sys.exit(1)
