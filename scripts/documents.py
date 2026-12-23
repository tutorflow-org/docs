"""Единое чтение и структурная проверка спецификаций для CLI и сайта."""

import json
import re
from pathlib import Path

import yaml
from jsonschema import Draft202012Validator

ROOT = Path(__file__).resolve().parents[1]
REFERENCE = re.compile(r'(?<![\w-])(?:(?:BR|UC)-(?:EXAMPLE-)?[0-9]+|PRODUCT)(?![\w-])')
STEP = re.compile(r'steps\.(\d+)\.(action|response)')


class DocumentLoader(yaml.SafeLoader):
    """Повторяющиеся ключи не должны молча заменять согласованные положения."""

    def construct_mapping(self, node, deep=False):
        self.flatten_mapping(node)
        mapping = {}
        for key_node, value_node in node.value:
            key = self.construct_object(key_node, deep=deep)
            if not isinstance(key, str) or key in mapping:
                message = f'Повторяющееся поле {key}' if isinstance(key, str) else 'Название поля должно быть строкой'
                raise yaml.constructor.ConstructorError(None, None, message, key_node.start_mark)
            mapping[key] = self.construct_object(value_node, deep=deep)
        return mapping


class DocumentError(ValueError):
    def __init__(self, errors):
        self.errors = errors
        super().__init__('\n'.join(errors))


def yaml_files(folder):
    return sorted(path for path in folder.rglob('*') if path.is_file() and path.suffix in {'.yaml', '.yml'})


def scalar_values(value, path=()):
    if isinstance(value, dict):
        for name, item in value.items():
            yield from scalar_values(item, (*path, name))
    elif isinstance(value, list):
        for index, item in enumerate(value):
            yield from scalar_values(item, (*path, index))
    else:
        yield path, value


def source_lines(text):
    result = {}

    def walk(node, path=()):
        result[path] = node.start_mark.line + 1
        if isinstance(node, yaml.MappingNode):
            for key, value in node.value:
                walk(value, (*path, key.value))
        elif isinstance(node, yaml.SequenceNode):
            for index, value in enumerate(node.value):
                walk(value, (*path, index))

    node = yaml.compose(text, Loader=DocumentLoader)
    if node:
        walk(node)
    return result


def validate_step_references(data, relative='use-case'):
    steps = data.get('steps') or []
    for field in ('alternatives', 'failures'):
        for index, branch in enumerate(data.get(field) or []):
            at = branch.get('at')
            if at is None:
                continue
            match = STEP.fullmatch(str(at))
            # Черновики могут временно содержать словесное место ответвления.
            if not match:
                if data.get('status') == 'согласовано' or str(at).startswith('steps.'):
                    raise ValueError(f'{relative}: {field}.{index}.at: требуется steps.N.action или steps.N.response')
            elif int(match[1]) >= len(steps):
                raise ValueError(f'{relative}: {field}.{index}.at: отсутствующий шаг {at}')


def read_collection(root=ROOT, collection='docs'):
    """Продуктовые документы и примеры проверяются как независимые коллекции."""
    root = Path(root)
    schema = json.loads((root / 'schemas/documents.json').read_text(encoding='utf-8'))
    documents, errors, locations, sources = [], [], {}, {}
    for path in yaml_files(root / collection):
        relative = path.relative_to(root).as_posix()
        try:
            text = path.read_text(encoding='utf-8')
            data = yaml.load(text, Loader=DocumentLoader)
            lines = source_lines(text)
        except (yaml.YAMLError, OSError) as error:
            errors.append(f'{relative}: {error}')
            continue

        def report(field, message):
            line = lines.get(tuple(field), 1)
            label = '.'.join(map(str, field)) or '<документ>'
            errors.append(f'{relative}:{line}: {label}: {message}')

        identifier = data.get('id', '') if isinstance(data, dict) else ''
        kind = 'product' if identifier == 'PRODUCT' else 'br' if isinstance(identifier, str) and identifier.startswith('BR-') else 'uc'
        failures = list(Draft202012Validator(schema['$defs'][kind]).iter_errors(data))
        for error in sorted(failures, key=lambda item: str(item.path)):
            report(error.path, error.message)
        if failures:
            continue
        example = '-EXAMPLE-' in identifier
        if example != (collection == 'examples'):
            report(('id',), 'EXAMPLE-ID допустим только в examples/; продуктовый ID — только в docs/')
        if data.get('status') == 'согласовано':
            for field in schema['$defs'][kind]['properties']:
                if field not in data:
                    report((field,), 'в согласованном документе отсутствует поле')
            for field, value in scalar_values(data):
                if value is None or isinstance(value, str) and not value.strip():
                    report(field, 'согласованное поле не заполнено')
            main = {'br': 'requirements', 'uc': 'steps'}.get(kind)
            if main and not data.get(main):
                report((main,), 'нужен хотя бы один пункт')
        if kind == 'uc':
            try:
                validate_step_references(data, relative)
            except ValueError as error:
                errors.append(str(error))
        if identifier in locations:
            report(('id',), f'повторяющийся ID; уже объявлен в {locations[identifier]}')
        locations[identifier] = relative
        sources[relative] = lines
        documents.append({'key': relative, 'kind': kind, 'collection': 'documents', 'data': data})

    ids = set(locations)
    for doc in documents:
        lines = sources[doc['key']]
        for field, value in scalar_values(doc['data']):
            if field == ('id',) or not isinstance(value, str):
                continue
            for identifier in sorted(set(REFERENCE.findall(value))):
                if identifier not in ids:
                    name = '.'.join(map(str, field))
                    errors.append(f'{doc["key"]}:{lines.get(field, 1)}: {name}: не найден документ {identifier}')
    if errors:
        raise DocumentError(errors)
    return schema, documents
