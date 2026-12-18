import unittest
from build import validate_step_references


class StepReferenceTests(unittest.TestCase):
    def test_exact_step_and_part(self):
        validate_step_references({'steps': [{'action': 'A', 'response': 'B'}],
                                  'alternatives': [{'at': 'steps.0.action'}],
                                  'failures': [{'at': 'steps.0.response'}]})

    def test_missing_step_is_rejected(self):
        with self.assertRaises(ValueError):
            validate_step_references({'steps': [], 'alternatives': [{'at': 'steps.1.response'}]})

    def test_existing_free_text_drafts_still_load(self):
        validate_step_references({'steps': None, 'alternatives': [{'at': 'Подтверждение'}]})


class DocumentScopeTests(unittest.TestCase):
    def setUp(self):
        import tempfile
        from pathlib import Path
        from unittest.mock import patch
        import build
        import history
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.root = Path(temp.name)
        source = Path(build.__file__).resolve().parents[1]
        (self.root / 'schemas').mkdir()
        (self.root / 'schemas/documents.json').write_text((source / 'schemas/documents.json').read_text())
        for name in ['docs', 'examples', 'templates', 'scripts']:
            (self.root / name).mkdir()
        for module in [build, history]:
            patcher = patch.object(module, 'ROOT', self.root)
            patcher.start(); self.addCleanup(patcher.stop)
        self.load = build.load_documents

    def test_arbitrary_structure_and_root_only_scope(self):
        (self.root / 'docs/templates').mkdir()
        (self.root / 'docs/templates/unrelated-name.yaml').write_text('id: BR-001\nstatus: черновик\n')
        (self.root / 'docs/сценарии').mkdir()
        (self.root / 'docs/сценарии/другое.yml').write_text('id: UC-001\nstatus: черновик\n')
        for folder in ['examples', 'templates', 'scripts']:
            (self.root / folder / 'invalid.yaml').write_text('id: [broken\n')
        documents = self.load()['documents']
        self.assertEqual({doc['key']: doc['kind'] for doc in documents}, {
            'docs/templates/unrelated-name.yaml': 'br', 'docs/сценарии/другое.yml': 'uc'})

    def test_duplicate_ids_across_folders_are_rejected(self):
        (self.root / 'docs/a').mkdir()
        (self.root / 'docs/b').mkdir()
        for folder in ['a', 'b']:
            (self.root / 'docs' / folder / 'rule.yaml').write_text('id: BR-001\n')
        with self.assertRaises(ValueError):
            self.load()
