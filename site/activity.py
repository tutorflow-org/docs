"""Спецификации из последнего затронувшего их коммита."""

from pathlib import PurePosixPath

from history import commit_description, git


def is_specification(path):
    parts = PurePosixPath(path)
    return len(parts.parts) > 1 and parts.parts[0] == 'docs' and parts.suffix in {'.yaml', '.yml'}


def latest_changes():
    info = git('log', '-1', '--format=%H%x1f%P%x1f%aI%x1f%an%x1f%s', '--', ':(glob)docs/**/*.yaml', ':(glob)docs/**/*.yml')
    if info.returncode or not info.stdout.strip():
        return {'commit': None, 'files': []}
    commit, parents, date, author, subject = info.stdout.strip().split('\x1f', 4)
    base = [parents.split()[0], commit] if parents else ['--root', commit]
    changed = git('diff-tree', '--no-commit-id', '--name-status', '-r', '-z', '-M', *base)
    if changed.returncode:
        raise ValueError('Не удалось прочитать файлы последнего коммита')
    parts = changed.stdout.split('\0')
    files = []
    index = 0
    while index < len(parts) and parts[index]:
        status = parts[index]
        index += 1
        previous = None
        if status[0] in {'R', 'C'}:
            previous = parts[index]
            index += 1
        path = parts[index]
        index += 1
        if not is_specification(path):
            if previous is not None and is_specification(previous):
                files.append({'path': previous, 'status': 'D'})
            continue
        entry = {'path': path, 'status': status[0]}
        if previous is not None:
            entry['previous_path'] = previous
        files.append(entry)
    return {'commit': {'hash': commit, 'date': date, 'author': author, 'subject': subject, 'description': commit_description(commit)}, 'files': files}
