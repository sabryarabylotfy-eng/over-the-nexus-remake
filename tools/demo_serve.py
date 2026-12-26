"""Serve the board for demo mode, with no engine and nothing to install.

    python3 tools/demo_serve.py            # http://127.0.0.1:8790/index.html?demo=1
    python3 tools/demo_serve.py --port 9000

It serves app/public as the site root and app/assets under /assets, which is the
same split the engine's own server uses, so the board looks exactly as it does in
the game - only the duel behind it is the built-in demo state instead of a real
engine. Standard library only; it runs anywhere Python does.
"""
import argparse
import functools
import http.server
import os
import socketserver
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PUBLIC = os.path.join(ROOT, 'app', 'public')
ASSETS = os.path.join(ROOT, 'app', 'assets')


class Handler(http.server.SimpleHTTPRequestHandler):
    def translate_path(self, path):
        clean = path.split('?', 1)[0].split('#', 1)[0]
        if clean.startswith('/assets/'):
            base, rel = ASSETS, clean[len('/assets/'):]
        else:
            base, rel = PUBLIC, clean.lstrip('/')
        parts = [p for p in rel.split('/') if p not in ('', '.', '..')]
        return os.path.join(base, *parts)

    def end_headers(self):
        # the board is a demo: never let a browser hold a stale copy of it
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

    def log_message(self, fmt, *args):
        sys.stderr.write('%s - %s\n' % (self.address_string(), fmt % args))


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--port', type=int, default=8790)
    ap.add_argument('--host', default='127.0.0.1')
    args = ap.parse_args()
    socketserver.TCPServer.allow_reuse_address = True
    with socketserver.TCPServer((args.host, args.port), Handler) as httpd:
        print('demo board: http://%s:%d/index.html?demo=1' % (args.host, args.port))
        print('nothing here is a real duel; there is no engine behind it')
        httpd.serve_forever()


if __name__ == '__main__':
    main()
