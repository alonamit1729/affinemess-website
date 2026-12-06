# UI regressions found by Dot (2026-12-06). Run on the built artifact page:
#   python3 src/build.py && python3 tests/ui_regress.py   [BENCH_URL=file://.../build/index.html]
# 1. (x^3-y^3+x*y-y)/z = 0, Primitive: the general solution lists the family (1,1,z) and the exceptions (0,0,+-1).
# 2. (x^3-y^3+x*y-2*x)/z = 0, Primitive: the family (2,2,z) needs z odd; no "all but finitely many" claim.
# 3. A proof card describes the analyzed problem: analyze x^2+y^2+z^2=0 with Positive, edit the equation and turn
#    Positive off without reanalyzing; the card must still say Positive and "none".
import asyncio, os, sys
from playwright.async_api import async_playwright
here = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('BENCH_URL', 'file://' + os.path.join(here, '..', 'build', 'index.html'))
fails = []
def check(ok, what):
    print(('ok  ' if ok else 'FAIL'), what)
    if not ok: fails.append(what)
async def settle(pg):
    for _ in range(80):
        await pg.wait_for_timeout(300); s = await pg.evaluate('window.__dio.state()')
        if not s['busy'] and not (s['t'] or '').startswith(('Searching', 'Solving', 'Analyzing')): return s
    return s
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        pg = await br.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1500)
        await pg.evaluate("window.__dio.load(['(x^3-y^3+x*y-y)/z=0'], 'Z', ['primitive'])"); s = await settle(pg)
        txt = await pg.evaluate("document.querySelector('#checks').innerText")
        check('(1, 1)' in s['t'] and '(0, 0, 1)' in s['t'] and '(0, 0, -1)' in s['t'], 'verdict names the family (1,1,z) and the exceptions (0,0,±1): ' + s['t'])
        check('(0, 0, 1)' in txt and 'Every solution is of one of these forms' in txt, 'general solution lists the exceptions')
        await pg.evaluate("window.__dio.load(['(x^3-y^3+x*y-2*x)/z=0'], 'Z', ['primitive'])"); s = await settle(pg)
        txt = await pg.evaluate("document.querySelector('#checks').innerText")
        check('coprime to 2' in s['t'], '(2,2,z) branch needs z odd: ' + s['t'])
        check('all but finitely many' not in txt, 'no "all but finitely many" under Primitive')
        await pg.evaluate("window.__dio.load(['x^2+y^2+z^2=0'], 'Z', ['positive'])"); s = await settle(pg)
        check(s['b'] == 'none', 'x^2+y^2+z^2=0, positive: none')
        await pg.fill('#rows input.eq', 'x^2+y^2+z^2=1'); await pg.dispatch_event('#rows input.eq', 'input')
        await pg.click('#chips [data-c="positive"]'); await pg.wait_for_timeout(300)
        check(await pg.get_attribute('#chips [data-c="positive"]', 'aria-pressed') == 'false', 'Positive turned off without reanalyzing')
        card = await pg.evaluate('window.__dio.card()')
        check(card['problem']['constraints'] == ['positive'] and card['verdict']['kind'] == 'none' and card['problem']['input'] == ['x^2+y^2+z^2=0'], 'card keeps the analyzed snapshot: ' + str(card['problem']['constraints']) + ' ' + card['verdict']['kind'] + ' ' + str(card['problem']['input']))
        check(not errs, 'no page errors ' + str(errs[:3]))
        await br.close()
asyncio.run(main())
print('FAILED' if fails else 'all passed'); sys.exit(1 if fails else 0)
