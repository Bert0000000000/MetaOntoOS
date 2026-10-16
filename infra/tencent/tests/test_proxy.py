import importlib.util
from pathlib import Path
import unittest
source=Path(__file__).parents[1]/'install_runtime.py'
spec=importlib.util.spec_from_file_location('install_runtime',source)
mod=importlib.util.module_from_spec(spec)
spec.loader.exec_module(mod)
class ProxyTests(unittest.TestCase):
    def test_public_proxy_removes_identity_headers_and_auth_is_loopback_only(self):
        text=mod.nginx_config('https://platform.example.com',False)
        self.assertIn('proxy_pass_request_headers off',text)
        self.assertIn('proxy_set_header Host platform.example.com',text)
        self.assertIn('listen 127.0.0.1:56421',text)
        self.assertIn('listen 127.0.0.1:3105',text)
        self.assertNotIn('listen 80;',text)
        self.assertNotIn('listen 443 ssl;',text)
    def test_https_site_uses_persisted_certificate(self):
        text=mod.nginx_config('https://platform.example.com',True)
        self.assertIn('/etc/letsencrypt/live/platform.example.com/fullchain.pem',text)
        self.assertIn('listen 443 ssl;',text)
        self.assertIn('return 308 https://platform.example.com$request_uri',text)
if __name__=='__main__': unittest.main()
