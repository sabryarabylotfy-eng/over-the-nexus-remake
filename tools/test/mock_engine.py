"""Stand in for the engine's four routes so a packaged build can be tested here.

The point is not to play a duel. It is to prove that the packaged files, not just the
dev tree, drive the whole command path - card table in, state over the event stream,
an answer out - so a packaging mistake shows up before it reaches his machine.

    python3 tools/test/mock_engine.py <root> [port]

<root> is the unpacked build's app folder (the one holding public/ and assets/). The
page asks for /assets/... while the html lives in public/, so that tree is mapped
explicitly rather than by moving the server root.
"""
import json, os, sys, threading, time
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.abspath(sys.argv[1]) + '/public'
ASSETS = os.path.abspath(sys.argv[1]) + '/assets'
CARDS = {
    '89631139': {'n': 'Blue-Eyes White Dragon', 'a': 3000, 'f': 2500},
    '46986414': {'n': 'Dark Magician', 'a': 2500, 'f': 2100},
    '55144522': {'n': 'Pot of Greed', 'a': 0, 'f': 0},
}
ANSWERED = []

# A prompt to stand in for the engine's, chosen on the command line, so a prompt the
# page has to answer can be tested without the engine: sortChain and sortCard are
# "put these in an order", counter is "choose how many".
PENDING_KIND = os.environ.get('MOCK_PENDING', 'idle')
HAND = [{'code': 89631139, 'index': 0, 'position': 1, 'name': 'Blue-Eyes White Dragon'},
        {'code': 46986414, 'index': 1, 'position': 1, 'name': 'Dark Magician'}]


def pending():
    if PENDING_KIND in ('sortCard', 'sortChain'):
        return {'kind': PENDING_KIND, 'player': 0, 'msg': 'Put these in order.',
                'cards': [dict(c) for c in HAND]}
    if PENDING_KIND == 'counter':
        return {'kind': 'counter', 'player': 0, 'msg': 'Place a counter.', 'count': 1,
                'candidates': [dict(HAND[0])]}
    return {'kind': 'idle', 'player': 0, 'toBattle': True, 'toEnd': True,
            'summonable': [], 'spSummon': [], 'mset': [], 'sset': [],
            'activatable': [], 'reposition': [], 'msg': 'Main Phase 1'}


def state():
    return {
        'state': {'turn': 1, 'turnPlayer': 0, 'phase': 0, 'ended': False,
                  'pending': pending()},
        'snapshot': [
            {'lp': 8000, 'deckCount': 35, 'extra': [], 'grave': [], 'banished': [],
             'hand': [{'code': 89631139, 'position': 1}, {'code': 46986414, 'position': 1}],
             'mzone': [], 'szone': []},
            {'lp': 8000, 'deckCount': 35, 'extra': [], 'grave': [], 'banished': [],
             'hand': [{'code': 0}, {'code': 0}], 'mzone': [], 'szone': []},
        ],
        'log': ['duel started'],
        'version': 1,
    }

class H(SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=ROOT, **k)

    def log_message(self, *a):
        pass

    def translate_path(self, path):
        # the page asks for /assets/... while the html lives in public/, so map the
        # asset tree explicitly instead of moving the server root
        if path.startswith('/assets/'):
            rel = path[len('/assets/'):].split('?')[0]
            return os.path.join(ASSETS, rel)
        return super().translate_path(path)

    def _json(self, obj):
        body = json.dumps(obj).encode()
        self.send_response(200)
        self.send_header('content-type', 'application/json')
        self.send_header('content-length', str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if self.path == '/api/cards':
            return self._json(CARDS)
        if self.path == '/api/events':
            self.send_response(200)
            self.send_header('content-type', 'text/event-stream')
            self.send_header('cache-control', 'no-cache')
            self.end_headers()
            try:
                for i in range(600):
                    self.wfile.write(b'data: ' + json.dumps(state()).encode() + b'\n\n')
                    self.wfile.flush()
                    time.sleep(1)
            except Exception:
                return
            return
        if self.path == '/api/answered':
            return self._json(ANSWERED)
        return super().do_GET()

    def do_POST(self):
        n = int(self.headers.get('content-length') or 0)
        body = self.rfile.read(n) if n else b''
        if self.path == '/api/respond':
            try:
                ANSWERED.append(json.loads(body or b'{}'))
            except Exception:
                ANSWERED.append({'raw': body.decode('latin1')})
            return self._json({'ok': True})
        if self.path == '/api/restart':
            ANSWERED.append({'restart': True})
            return self._json({'ok': True})
        self.send_response(404); self.end_headers()

if __name__ == '__main__':
    port = int(sys.argv[2]) if len(sys.argv) > 2 else 8794
    ThreadingHTTPServer(('127.0.0.1', port), H).serve_forever()
