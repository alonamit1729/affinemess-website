# Archimedes' cattle problem (2026-12-05): the two Pell forms and the original system are recognized, the 103,273-digit
# fundamental solution and the 206,545-digit herd are computed exactly but shown abbreviated (no digit strings over 200 in
# the page), and the page stays responsive.
# From the repo root: python3 -m http.server 8765 &, python3 tools/diophantine-analyzer/src/build.py --site, then
# python3 tools/diophantine-analyzer/tests/cattle_test.py
import asyncio, re, sys, time
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
SYS = ['W = 5/6 B + Y', 'B = 9/20 D + Y', 'D = 13/42 W + Y', 'w = 7/12 (B + b)', 'b = 9/20 (D + d)', 'd = 11/30 (Y + y)', 'y = 13/42 (W + w)', 'W + B = m^2', 'D + Y = n(n+1)/2']
# the same system with other names and another order of the equations
SYS2 = ['A + C = s^2', 'D + Y = r(r+1)/2', 'A = 5/6 C + Y', 'C = 9/20 D + Y', 'D = 13/42 A + Y', 'a = 7/12 (C + c)', 'c = 9/20 (D + e)', 'e = 11/30 (Y + f)', 'f = 13/42 (A + a)']
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
CASES = [  # equations, constraints, verdict badge, texts the page must show
    (['x^2 - 4729494y^2 = 1'], [], 'complete', ["Archimedes' cattle problem (the Pell equation)", '109931986732829734979866232821433543901088049', '9314']),
    (['x^2 - 410286423278424z^2 = 1'], [], 'complete', ['103,273 digits', '37653445023472058840', '84777023371728320049', '2329', 'regulator', '237794.587']),
    (SYS, ['positive'], 'complete', ["Archimedes' cattle problem", 'The reduction.', '410286423278424', '206,545 digits', '7.760271', 'The Analyzer checked all nine equations exactly.', '15965108046711445314']),
    (SYS2, [], 'complete', ["Archimedes' cattle problem", '206,545 digits', 'The Analyzer checked all nine equations exactly.']),
]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        for eqs, cons, badge, texts in CASES:
            t0 = time.time(); await pg.evaluate('([l, c]) => window.__dio.load(l, "Z", c)', [eqs, cons])
            st = None
            for _ in range(60):
                await pg.wait_for_timeout(500); st = await pg.evaluate('window.__dio.state()')
                if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…'): break
            dt = time.time() - t0
            txt = await pg.evaluate('document.body.innerText')
            ok(st['b'] == badge, f"{eqs[0]}…: [{st['b']}] {st['t'][:120]} ({dt:.1f} s)")
            ok(dt < 20, f'{eqs[0]}…: settled in {dt:.1f} s')
            missing = [t for t in texts if t not in txt]; ok(not missing, f'{eqs[0]}…: shows the expected text {missing}')
            longest = max((len(m) for m in re.findall(r'\d+', txt)), default=0); ok(longest <= 200, f"{eqs[0]}…: no digit string longer than 200 ({longest})")
        ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
        await b.close()
    print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
asyncio.run(main())
