"""Локальная документация с автоматическим чтением изменённых YAML."""

import argparse
import hashlib
import json
import yaml
from urllib.parse import parse_qs, urlsplit
from history import document_history, document_attribution
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from build import load_documents, render_page


class DocumentationHandler(BaseHTTPRequestHandler):
    def do_GET(self):
        route = urlsplit(self.path).path
        if route == '/__history':
            try:
                relative = parse_qs(urlsplit(self.path).query).get('doc', [''])[0]
                payload = load_documents()
                if relative not in {doc['key'] for doc in payload['documents']}:
                    self.send_body(404, 'application/json', json.dumps({'error': 'Документ не найден'}, ensure_ascii=False))
                    return
                self.send_body(200, 'application/json', json.dumps({'revisions': document_history(relative), 'attribution': document_attribution(relative)}, ensure_ascii=False))
            except (ValueError, OSError, yaml.YAMLError) as error:
                self.send_body(422, 'application/json', json.dumps({'error': str(error)}, ensure_ascii=False))
            return
        if route not in {'/', '/index.html', '/__documents'}:
            self.send_body(404, 'application/json', json.dumps({'error': 'Страница не найдена'}, ensure_ascii=False))
            return
        try:
            payload = load_documents()
            payload['live'] = True
        except (ValueError, OSError, yaml.YAMLError) as error:
            self.send_body(422, 'application/json', json.dumps({'error': str(error)}, ensure_ascii=False))
            return
        if route == '/__documents':
            content = json.dumps(payload, ensure_ascii=False)
            etag = '"' + hashlib.sha256(content.encode()).hexdigest() + '"'
            if self.headers.get('If-None-Match') == etag:
                self.send_response(304)
                self.send_header('ETag', etag)
                self.end_headers()
                return
            self.send_body(200, 'application/json', content, etag)
        else:
            self.send_body(200, 'text/html', render_page(payload))

    do_HEAD = do_GET

    def send_body(self, status, content_type, content, etag=None):
        encoded = content.encode('utf-8')
        self.send_response(status)
        self.send_header('Content-Type', content_type + '; charset=utf-8')
        self.send_header('Content-Length', str(len(encoded)))
        self.send_header('Cache-Control', 'no-cache')
        if etag:
            self.send_header('ETag', etag)
        self.end_headers()
        if self.command != 'HEAD':
            self.wfile.write(encoded)

    def log_message(self, message, *args):
        if args and str(args[1]) not in {'200', '304'}:
            super().log_message(message, *args)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--port', type=int, default=8765)
    args = parser.parse_args()
    load_documents()
    server = ThreadingHTTPServer(('127.0.0.1', args.port), DocumentationHandler)
    print(f'Документы — http://127.0.0.1:{args.port}', flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == '__main__':
    main()
