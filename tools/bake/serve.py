"""Serves C:/_wallpaperz/wallpapers on 127.0.0.1:8768 and saves POST /save/<name> into tools/_out/bake/<name>.
Used by the ?export=1 mode of 3D wallpapers to hand their static scene to Blender (see bake_odyssey.py)."""
import http.server, os, pathlib, re

ROOT = pathlib.Path(__file__).resolve().parents[2]
OUT = ROOT / 'tools' / '_out' / 'bake'

class H(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *a, **k):
        super().__init__(*a, directory=str(ROOT / 'wallpapers'), **k)

    def do_POST(self):
        m = re.fullmatch(r'/save/([\w.-]+)', self.path)
        if not m:
            self.send_error(404); return
        data = self.rfile.read(int(self.headers['Content-Length']))
        OUT.mkdir(parents=True, exist_ok=True)
        (OUT / m.group(1)).write_bytes(data)
        self.send_response(200); self.end_headers(); self.wfile.write(b'ok')

    def end_headers(self):
        self.send_header('Cache-Control', 'no-store')
        super().end_headers()

http.server.ThreadingHTTPServer(('127.0.0.1', 8768), H).serve_forever()
