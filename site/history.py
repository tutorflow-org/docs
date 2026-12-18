"""Читает версии одного YAML из Git, не изменяя репозиторий."""

import subprocess
from pathlib import Path

import yaml

from build import ROOT, DocumentLoader


def git(*args):
    try:
        return subprocess.run(['git', '-C', str(ROOT), '-c', 'core.quotepath=false', *args], capture_output=True,
                              text=True, timeout=8, check=False)
    except subprocess.TimeoutExpired as error:
        raise ValueError('Git не ответил вовремя. Повторите открытие истории.') from error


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
        revisions.append({'hash': commit, 'date': date, 'author': author, 'subject': subject, 'data': data})
    return revisions
