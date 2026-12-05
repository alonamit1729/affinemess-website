# Linear weak spots from the benchmark (2026-12-05): linear systems over Q get certified answers (Gauss-Jordan
# elimination; with one free unknown, sign constraints cut out an exact interval), and a linear equation over Z whose
# coefficients all have one sign is a finite box under nonnegative or positive unknowns (Frobenius-type 6x+9y+20z=43).
# From the repo root: python3 -m http.server 8765 &, python3 tools/diophantine-analyzer/src/build.py --site, then
# python3 tools/diophantine-analyzer/tests/linear_test.py
import asyncio, sys
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
S = lambda st: {tuple(v) for v in st['sols']}
CASES = [  # equations, domain, constraints, check(state)
    (['x + y = 5', 'x - y = 2'], 'Q', [], lambda st: st['b'] == 'complete' and S(st) == {('7/2', '3/2')}),
    (['2x + 3y = 1'], 'Q', [], lambda st: st['b'] == 'complete' and 'Infinitely many rational' in st['t']),
    (['x + y = 1', '2x + 2y = 3'], 'Q', [], lambda st: st['b'] == 'none'),
    (['x + y = 1', 'x - y = 3'], 'Q', ['positive'], lambda st: st['b'] == 'none'),
    (['x + y + z = 1', 'x - y = 3'], 'Q', ['positive'], lambda st: st['b'] == 'none'),
    (['x + y + z = 1', 'x - y = 0'], 'Q', ['positive'], lambda st: st['b'] == 'complete' and 'positive rational' in st['t'] and st['n'] > 0),
    (['x + y = 2', 'x - y = 0'], 'Q', ['positive'], lambda st: st['b'] == 'complete' and S(st) == {('1', '1')}),
    (['6x + 9y + 20z = 43'], 'Z', ['nonneg'], lambda st: st['b'] == 'none'),
    (['6x + 9y + 20z = 44'], 'Z', ['nonneg'], lambda st: st['b'] == 'complete' and S(st) == {('4', '0', '1'), ('1', '2', '1')}),
    (['x + 2y + 3z = 10'], 'Z', ['positive'], lambda st: st['b'] == 'complete' and st['n'] == 4),
    (['6x + 9y + 20z = 43'], 'Z', [], lambda st: st['b'] == 'complete' and 'Infinitely many' in st['t']),
    # several free unknowns: exact Fourier-Motzkin (2026-12-05)
    (['x + y + z + w = 1', 'x - y = 3'], 'Q', ['positive'], lambda st: st['b'] == 'none'),
    (['x + y + z + w = 4', 'x - y = 1'], 'Q', ['positive'], lambda st: st['b'] == 'complete' and 'positive rational' in st['t'] and st['n'] > 1),
    (['x + y - z = 1'], 'Q', ['nonneg'], lambda st: st['b'] == 'complete' and 'nonnegative rational' in st['t']),
    (['x + y - z = 1'], 'Z', ['nonneg'], lambda st: st['b'] == 'complete' and 'Infinitely many nonnegative integer' in st['t']),
    (['x - y + 2z = 0', 'x + y - z = 1'], 'Z', ['positive'], lambda st: st['b'] == 'none'),
    (['x + 2y + 3z + 4w = 30', 'x - w = 1'], 'Z', ['positive'], lambda st: st['b'] == 'complete' and st['n'] == 9),
    (['x + y + z = 6', 'x - 2y + z = 0'], 'Z', ['positive', 'distinct'], lambda st: st['b'] == 'complete' and S(st) == {('1', '2', '3'), ('3', '2', '1')}),
    (['x + y - z - w = 0', 'x - y = 0'], 'Z', ['positive', 'distinct'], lambda st: st['b'] == 'none'),
    (['x + y - z - w = 0'], 'Z', ['positive', 'distinct'], lambda st: st['b'] == 'complete' and 'Infinitely many' in st['t']),
]
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        for eqs, d, cons, check in CASES:
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [eqs, d, cons])
            st = None
            for _ in range(40):
                await pg.wait_for_timeout(500); st = await pg.evaluate('window.__dio.state()')
                if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…'): break
            ok(bool(check(st)), f"{'; '.join(eqs)} {d} {cons} -> [{st['b']}] {st['t'][:100]} {st['sols'][:3]}")
        ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
        await b.close()
    print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
asyncio.run(main())
