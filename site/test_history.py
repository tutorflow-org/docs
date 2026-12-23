"""Проверки Git-истории на временном репозитории."""

import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import history


class HistoryTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.addCleanup(patch.stopall)
        patch.object(history, 'ROOT', self.root).start()
        self.command('init', '-q')
        self.command('config', 'user.email', 'fixture@example.invalid')
        self.command('config', 'user.name', 'Fixture')

    def command(self, *args):
        return subprocess.run(['git', '-C', str(self.root), *args], check=True,
                              capture_output=True, text=True).stdout

    def commit(self, message):
        self.command('add', '.')
        self.command('commit', '-qm', message)

    def test_uncommitted_document_has_no_history(self):
        (self.root / 'example.yaml').write_text('id: UC-001\n')
        self.assertEqual(history.document_history('example.yaml'), [])

    def test_tracks_versions_through_rename_and_ignores_working_tree(self):
        original = self.root / 'original.yaml'
        original.write_text('id: UC-001\ntitle: До\n')
        self.commit('Первая версия')
        moved = self.root / 'renamed.yaml'
        original.rename(moved)
        self.commit('Перемещение')
        moved.write_text('id: UC-001\ntitle: После\n')
        self.commit('Новое название\n\nОписание изменения.\nВторая строка.')
        moved.write_text('id: UC-001\ntitle: Рабочая копия\n')
        revisions = history.document_history('renamed.yaml')
        self.assertEqual([item['data']['title'] for item in revisions], ['После', 'До', 'До'])
        self.assertEqual(len(revisions[0]['hash']), 40)
        self.assertEqual(revisions[0]['subject'], 'Новое название')
        self.assertEqual(revisions[0]['author'], 'Fixture')
        self.assertEqual(revisions[0]['description'], 'Описание изменения.\nВторая строка.')
        self.assertEqual(revisions[0]['attribution']['title']['description'], revisions[0]['description'])
        self.assertEqual(revisions[-1]['description'], '')
        self.assertEqual(revisions[0]['attribution']['title']['hash'], revisions[0]['hash'])
        self.assertEqual(revisions[0]['attribution']['id']['hash'], revisions[-1]['hash'])
        pending = history.document_attribution('renamed.yaml')
        self.assertEqual(set(pending['title']['hash']), {'0'})

    def test_rejects_external_paths(self):
        for path in ['../secret.yaml', '/tmp/secret.yaml', 'scripts/app.js']:
            with self.assertRaises(ValueError):
                history.document_history(path)


if __name__ == '__main__':
    unittest.main()
