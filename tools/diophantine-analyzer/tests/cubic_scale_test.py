# Rank-0 ternary cubic with a denominator (Dot, 2026-12-09): a denominator is not scale-invariant, so a family
# lambda*P loses only the scales where the denominator vanishes, never the whole family because P itself is excluded.
#   python3 tests/cubic_scale_test.py     (serve the repo root on 8770, or set SITE_URL)
import asyncio, os, sys
from playwright.async_api import async_playwright
F = 'x^3+y^3-3*x*y*z-4*z^3'   # rank 0; projective points (2 : 2 : 1) and (-1 : 1 : 0)
CASES = [  # equation, domain, constraints, verdict text must contain, listed solutions (as a set), must not contain
    (f'({F})/(x^2-4)=0', 'Z', ['positive'], 'Infinitely many', {('4', '4', '2')}),          # (2,2,1) itself is excluded
    (f'({F})/(x^2-4)=0', 'Q', ['positive'], 'Infinitely many', {('4', '4', '2')}),          # also (1, 1, 1/2)
    (f'({F})/(x^2-4)=0', 'Z', [], 'Infinitely many', {('-1', '1', '0'), ('1', '-1', '0'), ('4', '4', '2')}),
    (f'({F})/(x^2-4)=0', 'Z', ['primitive'], 'Complete: 2 primitive', {('-1', '1', '0'), ('1', '-1', '0')}),
    (f'{F}=0', 'Z', ['positive'], 'Infinitely many', {('2', '2', '1')}),
    (f'({F})/(x-y)=0', 'Z', ['positive'], 'No solutions', set()),                            # the denominator vanishes on the whole line
    (f'({F})/(4*x^2-1)=0', 'Q', ['positive'], 'Infinitely many', {('2', '2', '1')}),         # only lambda = 1/4 is excluded
    (f'({F})/(4*x^2-1)=0', 'Z', ['positive'], 'Infinitely many', {('2', '2', '1')}),         # no integer scale is excluded
]
async def main():
    bad = 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(os.environ.get('SITE_URL', 'http://localhost:8770/diophantine-analyzer.html')); await pg.wait_for_timeout(2500)
        for eq, d, cons, text, sols in CASES:
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [[eq], d, cons]); await pg.wait_for_timeout(1000)
            for _ in range(60):
                s = await pg.evaluate('window.__dio.state()')
                if not s['busy']: break
                await pg.wait_for_timeout(500)
            await pg.wait_for_timeout(1500); s = await pg.evaluate('window.__dio.state()')
            got = {tuple(v) for v in s['sols']}
            ok = text in (s['t'] or '') and got == sols
            if 'x^2-4' in eq and d == 'Z' and 'primitive' not in cons: ok = ok and 'except where a denominator vanishes' in s['t']
            print('ok  ' if ok else 'FAIL', eq, d, cons, '=>', s['t'], sorted(got))
            bad += not ok
        if errs: bad += 1; print('page errors', errs[:3])
        await b.close()
    print('cubic_scale_test:', 'ALL OK' if not bad else f'{bad} FAILED'); sys.exit(1 if bad else 0)
asyncio.run(main())
