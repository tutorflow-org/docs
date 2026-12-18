"""Проверяет спецификации, примеры и соответствие шаблонов схеме без сборки сайта."""

import argparse
import json
import sys

import yaml
from jsonschema import Draft202012Validator
from jsonschema.exceptions import SchemaError, ValidationError

from documents import ROOT, DocumentError, DocumentLoader, read_collection


def check_templates():
    schema = json.loads((ROOT / 'schemas/documents.json').read_text(encoding='utf-8'))
    Draft202012Validator.check_schema(schema)
    for name, kind in [('business-rule', 'br'), ('use-case', 'uc')]:
        path = ROOT / 'templates' / f'{name}.yaml'
        data = yaml.load(path.read_text(encoding='utf-8'), Loader=DocumentLoader)
        expected = set(schema['$defs'][kind]['properties'])
        if not isinstance(data, dict) or set(data) != expected:
            raise ValueError(f'{path.relative_to(ROOT)}: набор полей не совпадает со схемой')
        data['id'] = f'{kind.upper()}-001'
        Draft202012Validator(schema['$defs'][kind]).validate(data)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--json', action='store_true', help='Машиночитаемый результат')
    args = parser.parse_args()
    errors, counts = [], {}
    try:
        check_templates()
    except (ValueError, OSError, yaml.YAMLError, SchemaError, ValidationError) as error:
        errors.append(str(error))
    for collection in ('docs', 'examples'):
        try:
            _, documents = read_collection(ROOT, collection)
            counts[collection] = len(documents)
        except DocumentError as error:
            errors.extend(error.errors)
        except (ValueError, OSError, yaml.YAMLError) as error:
            errors.append(str(error))
    result = {'ok': not errors, 'counts': counts, 'errors': errors}
    if args.json:
        print(json.dumps(result, ensure_ascii=False))
    elif errors:
        print('\n'.join(errors), file=sys.stderr)
    else:
        print(f'Проверено: {counts["docs"]} спецификаций, {counts["examples"]} примеров и 2 шаблона.')
    return 1 if errors else 0


if __name__ == '__main__':
    sys.exit(main())
