"""Создаёт черновик с новым сквозным ID, сохраняя подсказки шаблона."""

import argparse
import fcntl
import hashlib
import json
import re
import subprocess
import tempfile
from pathlib import Path

import yaml

from documents import ROOT, read_collection


def historical_numbers(root, prefix):
    # Удалённые и переименованные документы не освобождают свои ID.
    result = subprocess.run(
        ['git', '-C', str(root), 'log', '--all', '--format=', '-p', '--',
         ':(glob)docs/**/*.yaml', ':(glob)docs/**/*.yml'],
        capture_output=True, text=True, check=False)
    numbers = []
    for value in re.findall(r'^[+ -]id:\s*(.+)$', result.stdout, re.MULTILINE):
        try:
            identifier = yaml.safe_load(f'id: {value}')['id']
        except (yaml.YAMLError, TypeError):
            continue
        match = re.fullmatch(rf'{prefix}-(\d+)', str(identifier))
        if match:
            numbers.append(int(match[1]))
    if result.returncode:
        repository = subprocess.run(['git', '-C', str(root), 'rev-parse', '--git-dir'],
                                    capture_output=True, check=False)
        if repository.returncode == 0:
            raise ValueError('Не удалось проверить ранее выданные ID в Git-истории')
    return numbers


def create_document(root, kind, title, directory='docs'):
    root = Path(root).resolve()
    target = (root / directory).resolve()
    if not target.is_relative_to(root / 'docs'):
        raise ValueError('Документ можно создать только внутри docs/')
    if not title.strip():
        raise ValueError('Название не может быть пустым')
    prefix = kind.upper()
    # Общая для процессов блокировка не добавляет служебных файлов в репозиторий.
    digest = hashlib.sha256(str(root).encode()).hexdigest()
    lock_path = Path(tempfile.gettempdir()) / f'docs-new-{digest}.lock'
    with lock_path.open('a') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX)
        _, documents = read_collection(root, 'docs')
        numbers = [int(doc['data']['id'].split('-')[1]) for doc in documents
                   if doc['kind'] == kind]
        numbers.extend(historical_numbers(root, prefix))
        identifier = f'{prefix}-{max(numbers, default=0) + 1:03d}'
        name = 'business-rule' if kind == 'br' else 'use-case'
        template = (root / 'templates' / f'{name}.yaml').read_text(encoding='utf-8')
        content = template.replace(f'id: {prefix}-XXX', f'id: {identifier}', 1)
        content = content.replace('title: null', f'title: {json.dumps(title.strip(), ensure_ascii=False)}', 1)
        if content == template or f'id: {identifier}' not in content:
            raise ValueError('Шаблон не содержит ожидаемого заполнителя ID')
        target.mkdir(parents=True, exist_ok=True)
        path = target / f'{identifier.lower()}.yaml'
        with path.open('x', encoding='utf-8') as output:
            output.write(content)
    return identifier, path


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('kind', choices=['br', 'uc'])
    parser.add_argument('--title', required=True)
    parser.add_argument('--dir', default='docs', help='Папка относительно корня репозитория, внутри docs/')
    args = parser.parse_args()
    try:
        identifier, path = create_document(ROOT, args.kind, args.title, args.dir)
    except (ValueError, OSError) as error:
        parser.exit(1, f'{error}\n')
    print(json.dumps({'id': identifier, 'path': path.relative_to(ROOT).as_posix()}, ensure_ascii=False))


if __name__ == '__main__':
    main()
