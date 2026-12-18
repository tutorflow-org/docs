"""Файлы последнего коммита, включая исходники сайта."""

from history import git


def latest_changes():
    info = git('log', '-1', '--format=%H%x1f%P%x1f%aI%x1f%an%x1f%s')
    if info.returncode:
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
        entry = {'path': path, 'status': status[0]}
        if previous is not None:
            entry['previous_path'] = previous
        files.append(entry)
    return {'commit': {'hash': commit, 'date': date, 'author': author, 'subject': subject}, 'files': files}
