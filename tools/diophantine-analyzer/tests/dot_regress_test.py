# Regressions for two reports by Dot (2026-12-05), and the general patterns behind them.
#  1. x^3+y^3+z^3+w^3 = 0 with Positive was "infinitely many" from Ramanujan's identity, though no member is positive.
#     A family now counts under constraints only if infinitely many of its members meet them; a sign obstruction
#     settles this case (no positive solutions).
#  2. (x^3-y^3+3xy-13)/z = 0 over Z was "no solutions, proven complete": the solver set z = 0, which the
#     denominator excludes. A variable that occurs only in a denominator is now accounted for (any value that keeps
#     the denominators nonzero), and a method that does not account for it has its completeness verdict withheld.
# From the repo root: python3 -m http.server 8765 &, python3 tools/diophantine-analyzer/src/build.py --site, then
# python3 tools/diophantine-analyzer/tests/dot_regress_test.py
import asyncio, sys
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)

# (equation, domain, constraints, check(state) -> bool, description)
def sols_set(st): return {tuple(v) for v in st['sols']}
CASES = [
    ('x^3+y^3+z^3+w^3=0', 'Z', ['positive'], lambda st: st['b'] == 'none' and st['n'] == 0, 'Dot 1: no positive solutions'),
    ('x^3+y^3+z^3+w^3=0', 'Z', [], lambda st: st['b'] == 'complete' and 'Infinitely many' in st['t'], 'without constraints the family still gives infinitely many'),
    ('x^3+y^3+z^3=w^3', 'Z', ['positive'], lambda st: st['b'] == 'complete' and 'Infinitely many' in st['t'], 'taxicab-type cubes, positive: still infinitely many'),
    ('x^3+y^3+z^3=2', 'Z', ['positive'], lambda st: 'Infinitely many' not in (st['t'] or ''), "Werebrusow's family is never all positive: no infinite claim"),
    ('x^2+y^2+3=0', 'Z', ['nonneg'], lambda st: st['b'] == 'none', 'sign obstruction, nonnegative with a constant term'),
    ('(x^3-y^3+3xy-13)/z=0', 'Z', [], lambda st: st['b'] == 'complete' and ('2', '1', '1') in sols_set(st) and ('-1', '-2', '1') in sols_set(st)
        and 'z can be any integer with z ≠ 0' in st['t'] and '(2, 1)' in st['t'] and '(-1, -2)' in st['t'], 'Dot 2: (2, 1) or (-1, -2), any nonzero z'),
    ('(x^3-y^3+3xy-13)/z=0', 'Z', ['positive'], lambda st: st['b'] == 'complete' and '(x, y) = (2, 1)' in st['t'] and 'z can be any positive integer' in st['t'] and '(-1, -2)' not in st['t'], 'Dot 2 with Positive'),
    ('(x^3-y^3+3xy-13)/(z-x)=0', 'Z', [], lambda st: st['b'] == 'complete' and ('2', '1', '2') not in sols_set(st) and ('2', '1', '1') in sols_set(st), 'a denominator mixing free and used variables'),
    ('(x^2+y^2-5)/z=0', 'Z', [], lambda st: st['b'] == 'complete' and st['t'].count(' or ') == 7, 'ellipse with a free variable: the 8 points, any nonzero z'),
    ('(x^2+y^2-3)/z=0', 'Z', [], lambda st: st['b'] == 'none', 'no solutions in (x, y): none, whatever z is'),
    ('(x^2-2y^2-1)/z=0', 'Z', [], lambda st: st['b'] != 'none' and st['n'] > 0, 'Pell with a free variable: solutions found, no false "none"'),
    # Alon 2026-12-07: x = 1 makes gcd = 1 automatic, so the complete parametrization (1, t^2, t) must survive the constraint
    (['x=1', 'y=z^2'], 'Z', ['primitive'], lambda st: st['b'] == 'complete' and 'general solution' in st['t'] and 'large enough' not in st['t']
        and {('1', '0', '0'), ('1', '1', '-1'), ('1', '4', '2')} <= sols_set(st), 'x = 1 makes gcd 1 automatic: general solution, every z'),
    # the exact set of parameter values under constraints (Alon 2026-12-07)
    (['x=1', 'y=z^2'], 'Z', ['primitive', 'positive'], lambda st: st['b'] == 'complete' and 'z \\ge 1$' in st['t'] and 'large enough' not in st['t'], 'positive: every z >= 1'),
    (['x=2', 'y=z^2'], 'Z', ['primitive'], lambda st: st['b'] == 'complete' and 'every odd integer $z$' in st['t'] and ('2', '1', '-1') in sols_set(st) and not any(int(v[2]) % 2 == 0 for v in st['sols']), 'gcd 1 with x = 2: every odd z'),
    (['x=6', 'y=z^2+z'], 'Z', ['primitive'], lambda st: st['b'] == 'complete' and '\\equiv 1, 5 \\pmod{6}' in st['t'], 'gcd 1 with x = 6: z = 1, 5 mod 6'),
    (['x=z^2-4', 'y=z+1'], 'Z', ['nonzero'], lambda st: st['b'] == 'complete' and 'except $z = -2, -1, 0, 2$' in st['t'], 'nonzero: finitely many exceptions'),
    (['x=z^2-4', 'y=z+1'], 'Z', ['positive', 'distinct'], lambda st: st['b'] == 'complete' and 'z \\ge 3$' in st['t'], 'positive and distinct: z >= 3'),
    (['x=z^2-4', 'y=z'], 'Z', ['distinct'], lambda st: st['b'] == 'none', 'y = z always: no distinct solutions'),
    (['x=5-z^2', 'y=z'], 'Z', ['positive'], lambda st: st['b'] == 'complete' and sols_set(st) == {('4', '1', '1'), ('1', '2', '2')}, 'positive: only z = 1, 2'),
]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        for eq, d, cons, check, desc in CASES:
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [eq if isinstance(eq, list) else [eq], d, cons])
            st = None
            for _ in range(40):  # wait for the analysis to settle
                await pg.wait_for_timeout(500); st = await pg.evaluate('window.__dio.state()')
                if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…'): break
            await pg.wait_for_timeout(300); st = await pg.evaluate('window.__dio.state()')
            ok(bool(check(st)), f"{desc}: {eq} {d} {cons} -> [{st['b']}] {st['t'][:150]}")
        ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
        await b.close()
    print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
asyncio.run(main())
