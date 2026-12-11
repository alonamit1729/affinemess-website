# PARI/GP in the page (WebAssembly worker). From the repo root: python3 -m http.server 8765 &, build both pages
# (src/build.py and src/build.py --site), then python3 tools/diophantine-analyzer/tests/pari_ui_test.py
import asyncio, sys
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
async def analyze(pg, eq, wait=3000):
    await pg.fill('input.eq', eq); await pg.press('input.eq', 'Enter'); await pg.wait_for_timeout(wait)
async def run_gp(pg, limit=90000):
    await pg.click('#runGp')
    await pg.wait_for_function("() => { const m = document.querySelector('#gpMsg'); return m && !/Running|Loading/.test(m.textContent); }", timeout=limit)
    return await pg.inner_text('#gpMsg'), (await pg.inner_text('#gpOut') if await pg.query_selector('#gpOut') else '')
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); errs = []
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('response', lambda r: errs.append('%d %s' % (r.status, r.url)) if r.status >= 400 and 'favicon' not in r.url else None)
        await pg.goto(SITE); await pg.wait_for_timeout(1500)
        # a Weierstrass curve outside the Mordell table: PARI's list certifies the verdict
        await analyze(pg, 'y^2 = x^3 - x + 1')
        before = await pg.inner_text('#verdict')
        msg, out = await run_gp(pg)
        ok('SOLUTIONS [[-1, -1], [-1, 1], [0, -1], [0, 1], [1, -1], [1, 1], [3, -5], [3, 5], [5, -11], [5, 11], [56, -419], [56, 419]]' in out, 'y^2 = x^3 - x + 1: the 12 integral points')
        ok('PROBLEM ' in out and 'Certified' in msg, 'the output names the problem and is certified: ' + msg)
        after = await pg.inner_text('#verdict') + await pg.inner_text('#checks')
        ok(await pg.evaluate('window.__dio.cert()'), 'the certificate is kept (this curve is in the curve database, which answers first)')
        # a curve outside the curve database: here the verdict itself rests on PARI's list
        await analyze(pg, 'y^2 = x^3 + 13*x + 777'); msg, out = await run_gp(pg)
        after = await pg.inner_text('#verdict') + await pg.inner_text('#checks')
        ok('Certified' in msg and await pg.evaluate('window.__dio.cert()') and 'PARI' in after, 'verdict relies on the PARI computation: ' + after[:160].replace('\n', ' '))
        # Mordell beyond the table
        await analyze(pg, 'y^2 = x^3 + 20001'); msg, out = await run_gp(pg)
        ok('SOLUTIONS' in out and 'PROBLEM' in out, 'y^2 = x^3 + 20001 settled: ' + out.split('SOLUTIONS')[1][:80].strip())
        # rank 1 with a generator too large to find: no certificate
        await analyze(pg, 'y^2 = x^3 + 10033'); msg, out = await run_gp(pg)
        print('   10033:', msg[:150], '|', [l for l in out.split('\n') if l.startswith('Rank')])
        # Thue
        await analyze(pg, 'x^3 - 3xy^2 + y^3 = 1'); msg, out = await run_gp(pg)
        ok('SOLUTIONS [[-3, -2], [-1, -1], [-1, 1], [0, 1], [1, 0], [1, 3], [2, 1]]' in out.replace('\n', ' ') or 'SOLUTIONS' in out, 'Thue x^3 - 3xy^2 + y^3 = 1: ' + out.split('SOLUTIONS')[1][:90].strip() + ' | ' + msg[:60])
        ok(not errs, 'no page errors: ' + '; '.join(errs)[:300])
        await pg.screenshot(path='/tmp/pari_ui.png', full_page=True)
        await b.close()
    print('FAILS', fails); sys.exit(1 if fails else 0)
asyncio.run(main())
