"""Проверяет отказы валидатора и выдачу ID на изолированной копии репозитория."""

import copy
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import yaml

SOURCE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(SOURCE / 'scripts'))
from documents import DocumentError, read_collection
from new import create_document


class ToolsTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        for folder in ('schemas', 'templates'):
            shutil.copytree(SOURCE / folder, self.root / folder)
        (self.root / 'docs').mkdir()
        (self.root / 'examples').mkdir()
        self.rule = yaml.safe_load((SOURCE / 'examples/br-example-003.yaml').read_text())
        self.rule['id'] = 'BR-001'

    def write(self, data, name='docs/rule.yaml'):
        path = self.root / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(yaml.safe_dump(data, allow_unicode=True, sort_keys=False))
        return path

    def git(self, *args):
        return subprocess.run(['git', '-C', str(self.root), *args], check=True,
                              capture_output=True, text=True)

    def test_approved_missing_field_null_blank_and_empty_rule_fail(self):
        for case in ('missing', 'null', 'blank', 'empty'):
            with self.subTest(case=case):
                data = copy.deepcopy(self.rule)
                if case == 'missing':
                    del data['exceptions']
                elif case == 'null':
                    data['title'] = None
                elif case == 'blank':
                    data['requirements'][0] = '  '
                else:
                    data['requirements'] = []
                self.write(data)
                with self.assertRaises(DocumentError):
                    read_collection(self.root)

    def test_confirmed_empty_lists_are_valid(self):
        self.write(self.rule)
        _, records = read_collection(self.root)
        self.assertEqual(len(records), 1)

    def test_product_is_unique_and_does_not_affect_rule_numbering(self):
        product = yaml.safe_load((SOURCE / 'docs/product.yaml').read_text())
        self.write(product, 'docs/product.yaml')
        _, records = read_collection(self.root)
        self.assertEqual(records[0]['kind'], 'product')
        self.assertEqual(create_document(self.root, 'br', 'Правило')[0], 'BR-001')
        self.write(product, 'docs/nested/another-product.yaml')
        with self.assertRaises(DocumentError) as error:
            read_collection(self.root)
        self.assertIn('повторяющийся ID', str(error.exception))

    def test_product_approval_requires_all_fields_and_filled_values(self):
        product = {
            'id': 'PRODUCT', 'status': 'согласовано', 'title': 'Учебный продукт',
            'problem': 'Разрозненные материалы.',
            'audience': [{'segment': 'Преподаватели', 'need': 'Собирать материалы в одном месте.'}],
            'value': 'Материалы доступны группе в одном месте.',
            'scope': ['Организация учебных материалов.'], 'out_of_scope': [], 'constraints': [],
        }
        self.write(product, 'docs/product.yaml')
        self.assertEqual(len(read_collection(self.root)[1]), 1)
        for title in (None, '   '):
            with self.subTest(title=title):
                self.write({**product, 'title': title}, 'docs/product.yaml')
                with self.assertRaisesRegex(DocumentError, 'title: согласованное поле не заполнено'):
                    read_collection(self.root)
        product.pop('constraints')
        self.write(product, 'docs/product.yaml')
        with self.assertRaisesRegex(DocumentError, 'constraints: в согласованном документе отсутствует поле'):
            read_collection(self.root)

    def test_product_reference_is_resolved(self):
        self.rule['requirements'].append('Контекст продукта описан в PRODUCT.')
        self.write(self.rule)
        with self.assertRaises(DocumentError):
            read_collection(self.root)
        product = yaml.safe_load((SOURCE / 'docs/product.yaml').read_text())
        self.write(product, 'docs/product.yaml')
        self.assertEqual(len(read_collection(self.root)[1]), 2)

    def test_broken_text_and_explicit_links_report_source(self):
        for field in ('requirements', 'related_rules'):
            with self.subTest(field=field):
                data = copy.deepcopy(self.rule)
                data[field] = ['См. UC-777' if field == 'requirements' else 'BR-777']
                self.write(data)
                with self.assertRaises(DocumentError) as error:
                    read_collection(self.root)
                self.assertIn('docs/rule.yaml:', str(error.exception))
                self.assertIn(field, str(error.exception))
                self.assertIn('не найден документ', str(error.exception))

    def test_examples_are_an_independent_namespace(self):
        self.write(self.rule)
        example = copy.deepcopy(self.rule)
        example['id'] = 'BR-EXAMPLE-001'
        example['related_rules'] = ['BR-001']
        self.write(example, 'examples/example.yaml')
        with self.assertRaises(DocumentError):
            read_collection(self.root, 'examples')
        # Наличие проблемного примера не влияет на отрисовку продуктовых docs/.
        self.assertEqual(len(read_collection(self.root)[1]), 1)

    def test_duplicate_and_unknown_yaml_keys_fail(self):
        for text in ['id: BR-001\nid: BR-002\n', 'id: BR-001\nunknown: true\n', '1: value\n']:
            (self.root / 'docs/rule.yaml').write_text(text)
            with self.assertRaises(DocumentError):
                read_collection(self.root)

    def test_approved_branch_requires_machine_readable_destination(self):
        use_case = yaml.safe_load((SOURCE / 'examples/uc-example-002.yaml').read_text())
        use_case['id'] = 'UC-001'
        use_case['business_rules'] = []
        for at in ('Подтверждение', 'steps.3.response', 'steps.0.typo'):
            use_case['failures'][0]['at'] = at
            self.write(use_case)
            with self.assertRaises(DocumentError):
                read_collection(self.root)

    def test_new_preserves_comments_quotes_title_and_uses_global_sequence(self):
        self.write({'id': 'BR-009', 'status': 'черновик'}, 'docs/other/anything.yml')
        identifier, path = create_document(self.root, 'br', 'Имя: «тест» #1', 'docs/новая область')
        self.assertEqual(identifier, 'BR-010')
        text = path.read_text()
        self.assertIn('# Список отдельных проверяемых положений', text)
        self.assertEqual(yaml.safe_load(text)['title'], 'Имя: «тест» #1')
        self.assertEqual(create_document(self.root, 'uc', 'Цель')[0], 'UC-001')

    def test_deleted_id_is_not_reused(self):
        self.git('init', '-q')
        self.git('config', 'user.name', 'Fixture')
        self.git('config', 'user.email', 'fixture@example.invalid')
        path = self.root / 'docs/old.yaml'
        path.write_text("id: 'BR-042' # ID допустимо заключать в кавычки\n")
        self.git('add', '.')
        self.git('commit', '-qm', 'Original')
        path.unlink()
        self.git('add', '.')
        self.git('commit', '-qm', 'Delete')
        self.assertEqual(create_document(self.root, 'br', 'Новое')[0], 'BR-043')

    def test_parallel_creation_does_not_duplicate_ids(self):
        with ThreadPoolExecutor(max_workers=4) as executor:
            jobs = [executor.submit(create_document, self.root, 'br', f'Правило {index}',
                                    f'docs/area-{index}') for index in range(4)]
            ids = {job.result()[0] for job in jobs}
        self.assertEqual(ids, {'BR-001', 'BR-002', 'BR-003', 'BR-004'})
        self.assertEqual(len(read_collection(self.root)[1]), 4)

    def test_new_rejects_outside_paths(self):
        with self.assertRaises(ValueError):
            create_document(self.root, 'br', 'Правило', 'examples')
        self.assertEqual(list((self.root / 'examples').iterdir()), [])
        outside = self.root / 'outside'
        outside.mkdir()
        (self.root / 'docs/link').symlink_to(outside, target_is_directory=True)
        with self.assertRaises(ValueError):
            create_document(self.root, 'br', 'Правило', 'docs/link')

    def test_new_never_overwrites_an_existing_filename(self):
        occupied = self.write({'id': 'UC-001'}, 'docs/br-001.yaml')
        original = occupied.read_text()
        with self.assertRaises(FileExistsError):
            create_document(self.root, 'br', 'Правило')
        self.assertEqual(occupied.read_text(), original)

    def test_check_json_has_nonzero_exit_and_a_source_location(self):
        shutil.copytree(SOURCE / 'scripts', self.root / 'scripts', ignore=shutil.ignore_patterns('__pycache__'))
        command = [sys.executable, str(self.root / 'scripts/check.py'), '--json']
        good = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(good.returncode, 0, good.stderr)
        self.assertTrue(json.loads(good.stdout)['ok'])
        self.write({'id': 'BR-001', 'requirements': ['Неизвестный BR-999']})
        bad = subprocess.run(command, capture_output=True, text=True)
        self.assertEqual(bad.returncode, 1, bad.stderr)
        result = json.loads(bad.stdout)
        self.assertFalse(result['ok'])
        self.assertIn('docs/rule.yaml:', result['errors'][0])


if __name__ == '__main__':
    unittest.main()
