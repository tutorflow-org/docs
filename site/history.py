"""Читает версии одного YAML из Git, не изменяя репозиторий."""

import subprocess
from functools import lru_cache
from pathlib import Path

import yaml

from build import ROOT, DocumentLoader


def git(*args):
    try:
        return subprocess.run(['git', '-C', str(ROOT), '-c', 'core.quotepath=false', *args], capture_output=True,
                              text=True, timeout=8, check=False)
    except subprocess.TimeoutExpired as error:
        raise ValueError('Git не ответил вовремя. Повторите открытие истории.') from error


@lru_cache(maxsize=256)
def commit_description(commit):
    if not commit or not commit.strip('0'):
        return ''
    result = git('show', '-s', '--format=%b', commit)
    return result.stdout.strip() if result.returncode == 0 else ''


def document_history(relative):
    path = Path(relative)
    if path.is_absolute() or '..' in path.parts or path.suffix not in {'.yaml', '.yml'}:
        raise ValueError('Некорректный путь документа')
    if not git('rev-parse', '--verify', 'HEAD').returncode == 0:
        return []
    log = git('log', '--follow', '--max-count=30', '--format=%x1e%H%x1f%aI%x1f%an%x1f%s',
              '--name-status', '--', relative)
    if log.returncode:
        raise ValueError('Не удалось прочитать Git-историю документа')
    revisions = []
    for block in log.stdout.split('\x1e'):
        lines = [line for line in block.splitlines() if line.strip()]
        if not lines:
            continue
        commit, date, author, subject = lines[0].split('\x1f', 3)
        changed_path = relative
        for line in lines[1:]:
            parts = line.split('\t')
            if len(parts) >= 2:
                changed_path = parts[-1]
                break
        snapshot = git('show', f'{commit}:{changed_path}')
        if snapshot.returncode:
            continue
        try:
            data = yaml.load(snapshot.stdout, Loader=DocumentLoader)
        except yaml.YAMLError:
            continue
        if not isinstance(data, dict):
            continue
        revisions.append({'hash': commit, 'date': date, 'author': author, 'subject': subject, 'description': commit_description(commit), 'data': data, 'attribution': document_attribution(changed_path, snapshot.stdout, commit)})
    return revisions


def document_attribution(relative, text=None, revision=None):
    """Связывает значения YAML с коммитами их строк через git blame."""
    import re
    from datetime import datetime, timezone

    path = Path(relative)
    if path.is_absolute() or '..' in path.parts or path.suffix not in {'.yaml', '.yml'}:
        raise ValueError('Некорректный путь документа')
    if text is None:
        text = (ROOT / path).read_text()
    args = ['blame', '--line-porcelain']
    if revision:
        args.append(revision)
    result = git(*args, '--', relative)
    if result.returncode:
        return {}
    lines = {}
    current = None
    for line in result.stdout.splitlines():
        match = re.fullmatch(r'([0-9a-f]{40,64}) \d+ (\d+)(?: \d+)?', line)
        if match:
            current = {'hash': match[1], 'line': int(match[2])}
        elif current is not None:
            if line.startswith('author '): current['author'] = line[7:]
            elif line.startswith('author-time '): current['time'] = int(line[12:])
            elif line.startswith('summary '): current['subject'] = line[8:]
            elif line.startswith('\t'):
                current['date'] = datetime.fromtimestamp(current.get('time', 0), timezone.utc).isoformat()
                lines[current['line']] = {key: value for key, value in current.items() if key != 'line'}
                current = None
    try:
        root = yaml.compose(text, Loader=DocumentLoader)
    except yaml.YAMLError:
        return {}
    attribution = {}
    def walk(node, key=''):
        if isinstance(node, yaml.MappingNode):
            for name, value in node.value:
                walk(value, f'{key}.{name.value}' if key else name.value)
        elif isinstance(node, yaml.SequenceNode):
            for index, value in enumerate(node.value): walk(value, f'{key}.{index}')
        elif isinstance(node, yaml.ScalarNode):
            end = node.end_mark.line + (1 if node.end_mark.column else 0)
            candidates = [lines[number] for number in range(node.start_mark.line + 1, max(node.start_mark.line + 2, end + 1)) if number in lines]
            if candidates:
                metadata = max(candidates, key=lambda value: value.get('time', 0))
                attribution[key] = {**metadata, 'description': commit_description(metadata['hash'])}
    if root: walk(root)
    return attribution
