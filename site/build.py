"""Читает продуктовые YAML и создаёт автономный снимок документации."""

import json
from urllib.parse import quote
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


# Общий парсер используется и CLI, и сайтом.
import sys
sys.path.insert(0, str(ROOT / 'scripts'))
from documents import DocumentLoader, read_collection, validate_step_references


def load_documents():
    schema, documents = read_collection(ROOT, 'docs')
    from activity import latest_changes
    return {'schemas': schema['$defs'], 'documents': documents, 'live': False, 'activity': latest_changes()}


def render_page(payload):
    embedded = json.dumps(payload, ensure_ascii=False).replace('<', '\\u003c')
    page = (ROOT / 'site/page.html').read_text()
    icon = (ROOT / 'site/icon.svg').read_text()
    page = page.replace('/* ICON */', 'data:image/svg+xml,' + quote(icon))
    page = page.replace('/* LOGO */', icon.replace('<svg ', '<svg class="docs-mark" aria-hidden="true" '))
    page = page.replace('/* STYLES */', (ROOT / 'site/styles.css').read_text())
    page = page.replace('/* SCRIPT */', (ROOT / 'site/diff.js').read_text() + '\n' + (ROOT / 'site/canvas.js').read_text() + '\n' + (ROOT / 'site/features.js').read_text() + '\n' + (ROOT / 'site/home.js').read_text() + '\n' + (ROOT / 'site/app.js').read_text())
    return page.replace('/* DATA */', embedded)


def build():
    payload = load_documents()
    from history import document_history, document_attribution
    payload['attributions'] = {doc['key']: document_attribution(doc['key']) for doc in payload['documents']}
    payload['histories'] = {doc['key']: document_history(doc['key']) for doc in payload['documents']}
    (ROOT / 'site/index.html').write_text(render_page(payload))
    print(f'Собрано site/index.html. Документов: {len(payload["documents"])}.')


if __name__ == '__main__':
    build()
