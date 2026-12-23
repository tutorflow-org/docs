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
        (self.root / 'docs').mkdir()

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), *args], check=True, capture_output=True, text=True)

    def commit(self, subject='Fixture change'):
        self.git('add', '.'); self.git('commit', '-qm', subject)

    def test_only_specifications_are_listed(self):
        self.assertEqual(latest_changes()['files'], [])
        (self.root / 'docs/rule.yaml').write_text('id: BR-001\n')
        (self.root / 'app.js').write_text('const value = 1;\n')
        self.commit()
        activity = latest_changes()
        self.assertEqual([entry['path'] for entry in activity['files']], ['docs/rule.yaml'])
        self.assertEqual(activity['commit']['author'], 'Fixture')

    def test_code_and_example_commits_do_not_replace_specification_commit(self):
        (self.root / 'docs/rule.yml').write_text('id: BR-001\n')
        self.commit('Specification change\n\nDetailed description')
        (self.root / 'examples').mkdir()
        (self.root / 'examples/rule.yaml').write_text('id: BR-EXAMPLE-001\n')
        (self.root / 'docs/README.md').write_text('Not a specification\n')
        (self.root / 'app.js').write_text('const value = 2;\n')
        self.commit('Code and examples only')
        activity = latest_changes()
        self.assertEqual(activity['commit']['subject'], 'Specification change')
        self.assertEqual(activity['commit']['description'], 'Detailed description')
        self.assertEqual([entry['path'] for entry in activity['files']], ['docs/rule.yml'])

    def test_rename_and_deletion_are_preserved(self):
        (self.root / 'docs/rule.yaml').write_text('id: BR-001\n')
        (self.root / 'docs/removed.yaml').write_text('id: BR-002\n')
        self.commit()
        (self.root / 'docs/domain').mkdir()
        (self.root / 'docs/rule.yaml').rename(self.root / 'docs/domain/renamed.yaml')
        (self.root / 'docs/removed.yaml').unlink()
        self.commit()
        files = {entry['path']: entry for entry in latest_changes()['files']}
        self.assertEqual(files['docs/domain/renamed.yaml']['status'], 'R')
        self.assertEqual(files['docs/domain/renamed.yaml']['previous_path'], 'docs/rule.yaml')
        self.assertEqual(files['docs/removed.yaml']['status'], 'D')

    def test_moving_outside_docs_is_a_removed_specification(self):
        (self.root / 'docs/rule.yaml').write_text('id: BR-001\n')
        self.commit()
        (self.root / 'examples').mkdir()
        (self.root / 'docs/rule.yaml').rename(self.root / 'examples/rule.yaml')
        self.commit()
        self.assertEqual(latest_changes()['files'], [{'path': 'docs/rule.yaml', 'status': 'D'}])
