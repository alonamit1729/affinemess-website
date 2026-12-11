# Fermat's equation with a denominator (Dot, 2026-12-11): the solutions lie on lines t*u through the origin, and a
# denominator is not unchanged by scaling. A line is dropped only when a denominator vanishes on all of it; otherwise only
# the roots of the denominator on the line are excluded. (The shortcut used to test t = +-2 alone.)
#   python3 tests/fermat_den_test.py     (serve the repo root on 8770, or set SITE_URL)
import asyncio, os, sys
from playwright.async_api import async_playwright
F3 = 'x^3+y^3-z^3'; D8 = 'x^2+y^2+z^2-8'
L3 = {('1', '0', '1'), ('-1', '0', '-1'), ('0', '1', '1'), ('0', '-1', '-1'), ('1', '-1', '0'), ('-1', '1', '0')}
CASES = [  # equation, domain, constraints, verdict must contain, listed solutions, general solution must contain (TeX source, from __dio.general()), must not contain
    (f'({F3})/({D8})=0', 'Z', [], 'Infinitely many', L3, ['t \\notin \\{-2, 2\\}'], []),
    (f'({F3})/({D8})=0', 'Q', [], 'Infinitely many', L3, ['t \\notin \\{-2, 2\\}', '\\mathbb{Q}'], []),
    (f'({F3})/({D8})=0', 'Z', ['primitive'], 'Exactly 6 solutions', L3, [], []),
    (f'({F3})/({D8})=0', 'Z', ['nonneg'], 'Infinitely many', {('1', '0', '1'), ('3', '0', '3'), ('0', '1', '1'), ('0', '3', '3')}, ['t \\ne 2'], ['-2']),
    (f'({F3})/({D8})=0', 'Z', ['positive'], 'No solutions', set(), [], []),
    (f'({F3})/({D8})=0', 'Z', ['distinct'], 'Infinitely many', {('1', '-1', '0'), ('-1', '1', '0')}, ['t \\ne 0', 't \\notin \\{-2, 2\\}'], []),
    (f'({F3})/(x-z)=0', 'Z', [], 'Infinitely many', {('0', '1', '1'), ('0', '-1', '-1'), ('1', '-1', '0'), ('-1', '1', '0')}, ['(0, t, t)', 't \\ne 0'], ['(t, 0, t)', 'notin']),  # one line dropped; (0,0,0) excluded
    (f'({F3})/((x-z)*(y-z)*(x+y))=0', 'Z', [], 'No solutions', set(), [], []),                # every line dropped
    (f'({F3})/(2*x^2+2*y^2+2*z^2-1)=0', 'Q', [], 'Infinitely many', L3, ['t \\notin \\{-1/2, 1/2\\}'], []),
    (f'({F3})/(2*x^2+2*y^2+2*z^2-1)=0', 'Z', [], 'Infinitely many', L3, ['t \\in \\mathbb{Z}'], ['notin', 't \\ne']),  # no integer root
    (f'({F3})/((x-1)*(x-2)*(x-3)*(x+5))=0', 'Z', ['nonneg'], 'Infinitely many', {('4', '0', '4'), ('5', '0', '5'), ('0', '1', '1'), ('0', '2', '2')}, ['t \\notin \\{1, 2, 3\\}'], ['-5']),
    (f'({F3})/(x*y*z-1)=0', 'Z', [], 'Infinitely many', L3, ['t \\in \\mathbb{Z}'], ['notin', 't \\ne']),
    (f'{F3}=0', 'Z', [], 'Infinitely many', L3, ['t \\in \\mathbb{Z}'], ['notin', 't \\ne']),
    ('(x^4+y^4-z^4)/(x^2+y^2+z^2-8)=0', 'Z', [], 'Infinitely many', None, ['t \\notin \\{-2, 2\\}'], []),
    ('(x^4+y^4+z^4)/(x-1)=0', 'Z', [], 'Exactly 1 solution', {('0', '0', '0')}, [], []),
]
async def main():
    bad = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(os.environ.get('SITE_URL', 'http://localhost:8770/diophantine-analyzer.html')); await pg.wait_for_timeout(2500)
        for eq, d, cons, text, sols, has, hasnt in CASES:
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [[eq], d, cons]); await pg.wait_for_timeout(1000)
            for _ in range(60):
                s = await pg.evaluate('window.__dio.state()')
                if not s['busy']: break
                await pg.wait_for_timeout(500)
            await pg.wait_for_timeout(1500); s = await pg.evaluate('window.__dio.state()')
            gen = ' || '.join(await pg.evaluate('window.__dio.general()'))
            got = {tuple(v) for v in s['sols']}
            ok = text in (s['t'] or '') and (sols is None or got == sols) and all(h in gen for h in has) and not any(h in gen for h in hasnt)
            if any('notin' in h or 't \\ne 2' in h for h in has): ok = ok and 'except where a denominator vanishes' in s['t']
            print('ok  ' if ok else 'FAIL', eq, d, cons, '=>', s['t'], sorted(got), '' if ok else gen)
            bad += not ok
        if errs: bad += 1; print('page errors', errs[:3])
        await b.close()
    print('fermat_den_test:', 'ALL OK' if not bad else f'{bad} FAILED'); sys.exit(1 if bad else 0)
asyncio.run(main())
