"""One-time root installation of a restricted CI SSH identity; never installs an application."""
from __future__ import annotations

import argparse
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

INSTALLED = Path("/usr/local/lib/metaontoos-ci")
USER = "metaontoos-ci"


def authorized_line(public_key):
    if not re.fullmatch(r"ssh-ed25519 [A-Za-z0-9+/=]+(?: [A-Za-z0-9_.@-]+)?", public_key):
        raise ValueError("Expected exactly one ed25519 public key")
    command = ('/usr/bin/sudo -n /usr/bin/python3 /usr/local/lib/metaontoos-ci/ci_server.py '
               'dispatch \\"$SSH_ORIGINAL_COMMAND\\"')
    return 'restrict,command="' + command + '" ' + public_key


def main():
    import pwd  # This installer intentionally runs only on the Ubuntu server.
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--public-key", type=Path, required=True)
    args = parser.parse_args()
    if os.geteuid() != 0:
        parser.error("Run this one-time installer as root")
    public_key = args.public_key.read_text(encoding="utf-8").strip()
    restricted = authorized_line(public_key)
    try:
        account = pwd.getpwnam(USER)
    except KeyError:
        subprocess.run(["/usr/sbin/useradd", "--system", "--create-home", "--shell", "/bin/sh", USER], check=True)
        account = pwd.getpwnam(USER)
    INSTALLED.mkdir(mode=0o755, parents=True, exist_ok=True)
    os.chown(INSTALLED, 0, 0)
    INSTALLED.chmod(0o755)
    source = Path(__file__).with_name("ci_server.py")
    target = INSTALLED / "ci_server.py"
    shutil.copyfile(source, target)
    os.chown(target, 0, 0)
    target.chmod(0o644)
    # The only sudo entry invokes a fixed root-owned parser. No Docker, shell, env, or path grant.
    sudo_rule = (USER + " ALL=(root) NOPASSWD: /usr/bin/python3 "
                 "/usr/local/lib/metaontoos-ci/ci_server.py dispatch *\n")
    with tempfile.NamedTemporaryFile(mode="w", encoding="ascii", delete=False) as temporary:
        temporary.write(sudo_rule)
        sudo_path = Path(temporary.name)
    try:
        sudo_path.chmod(0o440)
        subprocess.run(["/usr/sbin/visudo", "-cf", str(sudo_path)], check=True,
                       stdout=subprocess.DEVNULL)
        shutil.copyfile(sudo_path, "/etc/sudoers.d/metaontoos-ci")
        os.chown("/etc/sudoers.d/metaontoos-ci", 0, 0)
        os.chmod("/etc/sudoers.d/metaontoos-ci", 0o440)
    finally:
        sudo_path.unlink()
    authorized = Path(account.pw_dir) / ".ssh" / "authorized_keys"
    authorized.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
    authorized.parent.chmod(0o700)
    os.chown(authorized.parent, account.pw_uid, account.pw_gid)
    rows = authorized.read_text(encoding="utf-8").splitlines() if authorized.is_file() else []
    key_value = public_key.split()[1]
    rows = [row for row in rows if key_value not in row.split()]
    rows.append(restricted)
    authorized.write_text("\n".join(rows) + "\n", encoding="utf-8")
    authorized.chmod(0o600)
    os.chown(authorized, account.pw_uid, account.pw_gid)
    print("Installed root-owned controller and restricted SSH identity " + USER)


if __name__ == "__main__":
    main()
