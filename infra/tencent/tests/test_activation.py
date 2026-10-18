"""Exercise the real activation function in conditional rollback context."""
import os
from pathlib import Path
import subprocess
import tempfile
import unittest

SOURCE=Path(__file__).parents[1]/'release.sh'

@unittest.skipUnless(os.name=='posix','Linux release runtime')
class ActivationTests(unittest.TestCase):
    def run_activation(self,failing):
        text=SOURCE.read_text()
        function=text[text.index('activate() {'):text.index('\nrecover() {')]
        with tempfile.TemporaryDirectory() as folder:
            root=Path(folder)
            (root/'state').mkdir()
            selected=root/'releases'/('a'*40)
            selected.mkdir(parents=True)
            script='root="$1"; state="$root/state"\n'+function+'\n'
            script+='python3() { '+('return 42;' if failing=='installer' else 'return 0;')+' }\n'
            script+='systemctl() { touch "$root/restarted"; }\ncurl() { return 0; }\n'
            script+='node() { '+('return 43;' if failing=='verification' else 'return 0;')+' }\n'
            script+='if activate "$root/releases/'+('a'*40)+'"; then exit 99; else code=$?; fi\n'
            script+='test ! -e "$state/current-release.json" || exit 98\n'
            if failing=='installer': script+='test ! -e "$root/restarted" || exit 97\n'
            script+='exit "$code"\n'
            result=subprocess.run(['bash','-c',script,'test',str(root)],capture_output=True,text=True)
            self.assertEqual(result.returncode,42 if failing=='installer' else 43,result.stderr)
    def test_failed_install_cannot_report_success_or_restart_services(self): self.run_activation('installer')
    def test_failed_verification_cannot_publish_a_successful_revision(self): self.run_activation('verification')

if __name__=='__main__': unittest.main()
