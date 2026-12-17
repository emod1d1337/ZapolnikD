"""Chromium test of the real worker on an isolated production-like fixture (not React or SQL)."""
from pathlib import Path
from tempfile import TemporaryDirectory
from http.server import ThreadingHTTPServer, SimpleHTTPRequestHandler
import threading, subprocess, shutil, json, functools, re
from playwright.sync_api import sync_playwright
ROOT=Path(__file__).resolve().parents[1]
with TemporaryDirectory() as temp:
    root=Path(temp)
    shutil.copytree(ROOT/'public',root,dirs_exist_ok=True)
    (root/'index.html').write_text('''<!doctype html><html lang="ru"><head><link rel="manifest" href="/manifest.webmanifest"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="stylesheet" href="/test.css"></head><body><div class="app-shell"><header class="sidebar"><a class="logo">Жылдам</a><div class="sidebar-caption">ЕДА РЯДОМ</div><nav><a>Главная</a><a>Заведения</a><a>Меню</a><a>Корзина</a><a>Заказы</a></nav></header><div class="workspace"><main class="layout"><section><h1>Меню</h1><article class="dish"><img src="/assets/burger.png"><div class="dishbody"><h3>Чизбургер</h3><p>Говядина, чеддер</p><div class="row"><strong>1800 ₸</strong><button>+</button></div></div></article></section><aside><div class="delivery"><h2>Ваш заказ</h2></div><button>К оформлению</button></aside></main></div></div><script>navigator.serviceWorker.register('/sw.js')</script></body></html>''',encoding='utf-8')
    (root/'test.css').write_text(re.sub(r'@import url\([^)]*\);','',(ROOT/'src/style.css').read_text(),count=1),encoding='utf-8')
    subprocess.run(['node',str(ROOT/'scripts/build-worker.mjs'),str(root)],check=True)
    class Handler(SimpleHTTPRequestHandler):
        def log_message(self,*args): pass
        def do_GET(self):
            if self.path.startswith('/api/'):
                payload={'success':True,'data':[{'id':'test','name':'Public venue'}]} if self.path.startswith('/api/venues') else {'success':True,'data':{'private':'must-not-cache'}}
                body=json.dumps(payload).encode();self.send_response(200);self.send_header('Content-Type','application/json');self.send_header('Cache-Control','no-store');self.end_headers();self.wfile.write(body)
            else: super().do_GET()
    server=ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(root)))
    threading.Thread(target=server.serve_forever,daemon=True).start()
    try:
        with sync_playwright() as p:
            import os
            browser=p.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH','/usr/bin/chromium'),args=['--no-sandbox'])
            ctx=browser.new_context(viewport={'width':390,'height':844});page=ctx.new_page();page.goto(f'http://127.0.0.1:{server.server_port}/');page.wait_for_function('navigator.serviceWorker.controller !== null')
            assert page.evaluate("(async()=>{const r=await fetch('/api/venues');return (await r.json()).data[0].name})()")=='Public venue'
            assert page.evaluate("(async()=>{const r=await fetch('/api/orders/test',{headers:{Authorization:'Bearer test'}});return (await r.json()).data.private})()")=='must-not-cache'
            assert page.evaluate("(async()=>{let all=[];for(const key of await caches.keys())all.push(...(await (await caches.open(key)).keys()).map(r=>new URL(r.url).pathname));return all.includes('/api/venues')&&!all.includes('/api/orders/test')})()")
            print('PASS: service worker active; public catalog cached; private order not cached')
            for w in [320,390,768,1280]:
                page.set_viewport_size({'width':w,'height':844});page.wait_for_timeout(80)
                assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),f'Horizontal overflow at {w}'
            print('PASS: layout fixture has no horizontal overflow at 320, 390, 768, 1280 px')
            ctx.set_offline(True);page.reload(wait_until='domcontentloaded');assert page.locator('h1').inner_text()=='Меню'
            assert page.evaluate("(async()=>{const r=await fetch('/api/venues');return r.headers.get('X-Zhyldam-Offline')==='1'&&(await r.json()).data[0].name==='Public venue'})()")
            assert page.evaluate("fetch('/api/orders/test',{headers:{Authorization:'Bearer test'}}).then(()=>false,()=>true)")
            assert page.evaluate("fetch('/api/orders',{method:'POST',body:'{}'}).then(()=>false,()=>true)")
            print('PASS: offline shell reload; stale catalog marked; private read and POST not replayed')
            browser.close()
    finally: server.shutdown()
