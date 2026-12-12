"""Screenshot helper with built-in static server.
usage: python3 shot.py DIR PATH OUT.png [WIDTH HEIGHT] [--full] [--eval "js"]
"""
import os, sys, json, threading, functools, http.server, socketserver
from playwright.sync_api import sync_playwright

dirpath = sys.argv[1]
path = sys.argv[2]
out = sys.argv[3]
w = int(sys.argv[4]) if len(sys.argv) > 4 else 390
h = int(sys.argv[5]) if len(sys.argv) > 5 else 844
full = '--full' in sys.argv
js = ''
if '--eval' in sys.argv:
    js = sys.argv[sys.argv.index('--eval') + 1]

Handler = functools.partial(http.server.SimpleHTTPRequestHandler, directory=dirpath)
httpd = socketserver.TCPServer(('127.0.0.1', 0), Handler)
httpd.allow_reuse_address = True
port = httpd.server_address[1]
threading.Thread(target=httpd.serve_forever, daemon=True).start()
url = f'http://127.0.0.1:{port}/{path}'

with sync_playwright() as p:
    exe = '/workspace/.cache/ms-playwright/chromium_headless_shell-1148/chrome-linux/headless_shell'
    b = p.chromium.launch(executable_path=exe, args=['--no-sandbox'], env={**os.environ, 'LD_LIBRARY_PATH': '/workspace/tmp-apt/root/usr/lib/x86_64-linux-gnu'})
    ctx = b.new_context(viewport={'width': w, 'height': h}, device_scale_factor=1,
                        is_mobile=(w < 500), has_touch=(w < 500))
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.type + ': ' + m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append('pageerror: ' + str(e)))
    pg.goto(url, wait_until='load')
    pg.wait_for_timeout(900)
    if js:
        pg.evaluate(js)
        pg.wait_for_timeout(700)
    pg.screenshot(path=out, full_page=full)
    info = pg.evaluate("() => ({sw: document.documentElement.scrollWidth, cw: document.documentElement.clientWidth, sh: document.body.scrollHeight})")
    print(json.dumps({'url': url, 'out': out, 'errors': errs, 'scroll': info}, ensure_ascii=False))
    b.close()
httpd.shutdown()
