import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
import subprocess
import history
from activity import latest_changes


class ActivityTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        patcher = patch.object(history, 'ROOT', self.root)
        patcher.start(); self.addCleanup(patcher.stop)
        self.git('init', '-q'); self.git('config', 'user.name', 'Fixture'); self.git('config', 'user.email', 'fixture@example.invalid')

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), *args], check=True, capture_output=True, text=True)

    def commit(self):
        self.git('add', '.'); self.git('commit', '-qm', 'Fixture change')

    def test_root_commit_lists_all_file_types(self):
        self.assertEqual(latest_changes()['files'], [])
        (self.root / 'rule.yaml').write_text('id: BR-001\n')
        (self.root / 'app.js').write_text('const value = 1;\n')
        self.commit()
        activity = latest_changes()
        self.assertEqual({entry['path'] for entry in activity['files']}, {'rule.yaml', 'app.js'})
        self.assertEqual(activity['commit']['author'], 'Fixture')

    def test_rename_and_deletion_are_preserved(self):
        (self.root / 'rule.yaml').write_text('id: BR-001\n')
        (self.root / 'old.txt').write_text('old\n')
        self.commit()
        (self.root / 'rule.yaml').rename(self.root / 'renamed.yaml')
        (self.root / 'old.txt').unlink()
        self.commit()
        files = {entry['path']: entry for entry in latest_changes()['files']}
        self.assertEqual(files['renamed.yaml']['status'], 'R')
        self.assertEqual(files['renamed.yaml']['previous_path'], 'rule.yaml')
        self.assertEqual(files['old.txt']['status'], 'D')
