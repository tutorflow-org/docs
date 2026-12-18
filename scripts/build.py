"""Читает продуктовые YAML и создаёт автономный снимок документации."""

import json
import re
from urllib.parse import quote
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]


class DocumentLoader(yaml.SafeLoader):
    """Отклоняет повторяющиеся поля вместо молчаливой потери значения."""

    def construct_mapping(self, node, deep=False):
        self.flatten_mapping(node)
        mapping = {}
        for key_node, value_node in node.value:
            key = self.construct_object(key_node, deep=deep)
            if not isinstance(key, str):
                raise yaml.constructor.ConstructorError(
                    None, None, 'Название поля должно быть строкой', key_node.start_mark
                )
            if key in mapping:
                raise yaml.constructor.ConstructorError(
                    None, None, f'Повторяющееся поле {key}', key_node.start_mark
                )
            mapping[key] = self.construct_object(value_node, deep=deep)
        return mapping


def load_documents():
    schema = json.loads((ROOT / 'schemas/documents.json').read_text())
    documents = []
    for path in sorted((ROOT / 'docs').rglob('*')):
        if path.suffix not in {'.yaml', '.yml'}:
            continue
        relative = path.relative_to(ROOT).as_posix()
        try:
            data = yaml.load(path.read_text(), Loader=DocumentLoader)
        except yaml.YAMLError as error:
            raise ValueError(f'{relative}\n{error}') from error
        identifier = data.get('id', '') if isinstance(data, dict) else ''
        kind = 'br' if isinstance(identifier, str) and identifier.startswith('BR-') else 'uc'
        validator = Draft202012Validator(schema['$defs'][kind])
        errors = sorted(validator.iter_errors(data), key=lambda error: str(error.path))
        if errors:
            details = '\n'.join(f'{list(error.path)}: {error.message}' for error in errors)
            raise ValueError(f'{relative}\n{details}')
        if kind == 'uc':
            validate_step_references(data, relative)
        if data.get('status') == 'согласовано' and has_unfilled_fields(data):
            raise ValueError(f'{relative}: согласованный документ содержит null или пустой текст')
        documents.append({'key': relative, 'kind': kind,
                          'collection': 'documents', 'data': data})
    ids = [doc['data']['id'] for doc in documents]
    if len(ids) != len(set(ids)):
        raise ValueError('Повторяющийся ID документа')
    from activity import latest_changes
    return {'schemas': schema['$defs'], 'documents': documents, 'live': False, 'activity': latest_changes()}


def validate_step_references(data, relative='use-case'):
    steps = data.get('steps') or []
    for field in ('alternatives', 'failures'):
        for branch in data.get(field) or []:
            match = re.fullmatch(r'steps\.(\d+)(?:\.(action|response))?', str(branch.get('at', '')))
            if match and int(match.group(1)) >= len(steps):
                raise ValueError(f'{relative}: {field}.at ссылается на отсутствующий шаг {branch["at"]}')


def has_unfilled_fields(value):
    if value is None or value == '':
        return True
    if isinstance(value, dict):
        return any(has_unfilled_fields(item) for item in value.values())
    if isinstance(value, list):
        return any(has_unfilled_fields(item) for item in value)
    return False


def render_page(payload):
    embedded = json.dumps(payload, ensure_ascii=False).replace('<', '\\u003c')
    page = (ROOT / 'scripts/page.html').read_text()
    icon = (ROOT / 'scripts/icon.svg').read_text()
    page = page.replace('/* ICON */', 'data:image/svg+xml,' + quote(icon))
    page = page.replace('/* LOGO */', icon.replace('<svg ', '<svg class="docs-mark" aria-hidden="true" '))
    page = page.replace('/* STYLES */', (ROOT / 'scripts/styles.css').read_text())
    page = page.replace('/* SCRIPT */', (ROOT / 'scripts/diff.js').read_text() + '\n' + (ROOT / 'scripts/canvas.js').read_text() + '\n' + (ROOT / 'scripts/features.js').read_text() + '\n' + (ROOT / 'scripts/home.js').read_text() + '\n' + (ROOT / 'scripts/app.js').read_text())
    return page.replace('/* DATA */', embedded)


def build():
    payload = load_documents()
    from history import document_history, document_attribution
    payload['attributions'] = {doc['key']: document_attribution(doc['key']) for doc in payload['documents']}
    payload['histories'] = {doc['key']: document_history(doc['key']) for doc in payload['documents']}
    (ROOT / 'index.html').write_text(render_page(payload))
    print(f'Собрано index.html. Документов: {len(payload["documents"])}.')


if __name__ == '__main__':
    build()
