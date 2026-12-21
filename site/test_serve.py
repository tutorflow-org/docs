"""HTTP-сервер отдаёт только страницу и API, а не файлы репозитория."""

import json
import shutil
import tempfile
import threading
import unittest
from http.client import HTTPConnection
from http.server import ThreadingHTTPServer
from pathlib import Path
from unittest.mock import patch

import build
import history
from serve import DocumentationHandler


class ServerTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory()
        cls.root = Path(cls.temporary.name)
        source = Path(build.__file__).resolve().parents[1]
        for folder in ('schemas', 'site'):
            shutil.copytree(source / folder, cls.root / folder,
                            ignore=shutil.ignore_patterns('__pycache__', 'index.html'))
        (cls.root / 'docs').mkdir()
        (cls.root / 'docs/rule.yaml').write_text('id: BR-001\ntitle: До\nstatus: черновик\n')
        for name in ('README.md', '.git/config', 'scripts/private.py'):
            path = cls.root / name
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text('PRIVATE CANARY')
        cls.patches = [patch.object(module, 'ROOT', cls.root) for module in (build, history)]
        cls.patches.append(patch.object(DocumentationHandler, 'log_message'))
        for patcher in cls.patches:
            patcher.start()
        cls.server = ThreadingHTTPServer(('127.0.0.1', 0), DocumentationHandler)
        cls.thread = threading.Thread(target=cls.server.serve_forever, daemon=True)
        cls.thread.start()

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        cls.thread.join()
        for patcher in reversed(cls.patches):
            patcher.stop()
        cls.temporary.cleanup()

    def request(self, path, method='GET', headers=None):
        connection = HTTPConnection(*self.server.server_address, timeout=5)
        try:
            connection.request(method, path, headers=headers or {})
            response = connection.getresponse()
            return response.status, dict(response.getheaders()), response.read()
        finally:
            connection.close()

    def test_page_alias_and_head(self):
        for route in ('/', '/index.html'):
            status, headers, body = self.request(route)
            self.assertEqual(status, 200)
            self.assertIn('text/html', headers['Content-Type'])
            self.assertIn(b'<title>Docs</title>', body)
            status, headers, body = self.request(route, 'HEAD')
            self.assertEqual(status, 200)
            self.assertGreater(int(headers['Content-Length']), 0)
            self.assertEqual(body, b'')

    def test_private_files_directories_and_encoded_paths_are_not_served(self):
        for route in ('/README.md', '/.git/', '/.git/config', '/%2egit/config',
                      '/scripts/', '/scripts/private.py', '/site/app.js',
                      '/docs/rule.yaml', '/docs/../README.md', '/%2e%2e/README.md'):
            for method in ('GET', 'HEAD'):
                with self.subTest(route=route, method=method):
                    status, _, body = self.request(route, method)
                    self.assertEqual(status, 404)
                    self.assertNotIn(b'PRIVATE CANARY', body)

    def test_documents_api_updates_and_etag(self):
        status, headers, body = self.request('/__documents')
        self.assertEqual(status, 200)
        self.assertEqual(json.loads(body)['documents'][0]['data']['title'], 'До')
        status, _, body = self.request('/__documents', headers={'If-None-Match': headers['ETag']})
        self.assertEqual(status, 304)
        self.assertEqual(body, b'')
        path = self.root / 'docs/rule.yaml'
        original = path.read_text()
        try:
            path.write_text(original.replace('До', 'После'))
            status, _, body = self.request('/__documents', headers={'If-None-Match': headers['ETag']})
            self.assertEqual(status, 200)
            self.assertEqual(json.loads(body)['documents'][0]['data']['title'], 'После')
        finally:
            path.write_text(original)

    def test_history_api_accepts_only_registered_documents(self):
        status, _, body = self.request('/__history?doc=docs/rule.yaml')
        self.assertEqual(status, 200)
        self.assertIn('revisions', json.loads(body))
        for path in ('.git/config', 'README.md', '../README.md', 'docs/missing.yaml'):
            status, _, _ = self.request('/__history?doc=' + path)
            self.assertEqual(status, 404)
