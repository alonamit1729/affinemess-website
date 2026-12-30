# Free variables in the page: a variable that cancels when the equation is simplified, or occurs only in a denominator.
# The equation is solved in the other variables and the answer is lifted to the full tuple (NOTES.md "Free variables").
# Cases: the table of the 2026-12-30 review (ChatGPT's report and the brief that came with it), where the live page said
# "no solutions, proven" or "complete list" with the cancelled variable forgotten, and a first patch said "finitely many
# solutions, proven"; the same equations with the variable in a denominator; the solution checker; the "Earlier result" banner.
# From the repo root: python3 -m http.server 8765 &, python3 tools/diophantine-analyzer/src/build.py --site, then
# python3 tools/diophantine-analyzer/tests/free_var_test.py
import asyncio, os, sys
from fractions import Fraction
from playwright.async_api import async_playwright
SITE = os.environ.get('SITE_URL', 'http://localhost:8765/diophantine-analyzer.html')
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)

S = lambda st: {tuple(v) for v in st['sols']}
inf = lambda st: st['b'] == 'complete' and st['t'].startswith('Infinitely many')
settled_inf = lambda st: inf(st) and st['g'] == 'general'      # Settled: every solution described
never_finite = lambda st: st['g'] not in ('list', 'fin0', 'finsome', 'none')
# (equation, domain, constraints, check, description)
CASES = [
    # the brief's table
    ('x+y=y+2', 'Z', ['primitive'], lambda st: settled_inf(st) and 'x = 2' in st['t'] and 'coprime to 2' in st['t'] and ('2', '1') in S(st) and all(int(v[1]) % 2 for v in st['sols']), 'x = 2, y coprime to 2 (was: no solutions, proven)'),
    ('x+y=y+2', 'Z', [], lambda st: settled_inf(st) and 'y can be any integer' in st['t'] and ('2', '1') in S(st), 'x = 2, any y'),
    ('x+y=y', 'Z', ['primitive'], lambda st: st['b'] == 'complete' and st['g'] == 'list' and S(st) == {('0', '1'), ('0', '-1')} and st['n'] == 2, 'exactly (0, 1) and (0, -1) (was: no solutions, proven)'),
    ('x*y=y*x', 'Z', ['primitive'], lambda st: settled_inf(st) and ('1', '1') in S(st) and ('2', '2') not in S(st), 'every coprime pair (was: no solutions, proven)'),
    ('x=x', 'Z', [], lambda st: settled_inf(st) and st['n'] > 0, 'x = x: every integer (was: unknown, search to height 0)'),
    ('x=x', 'Z', ['primitive'], lambda st: st['b'] == 'complete' and S(st) == {('1',), ('-1',)}, 'x = x with gcd 1: 1 and -1'),
    ('x/x=1', 'Z', [], lambda st: settled_inf(st) and ('0',) not in S(st), 'x/x = 1: every nonzero integer'),
    ('(x-1)/(x-1)=1', 'Z', ['primitive'], lambda st: st['b'] == 'complete' and S(st) == {('-1',)}, '(x-1)/(x-1) = 1 with gcd 1: only -1'),
    ('(x-1)/(x-1)=1', 'Q', [], lambda st: settled_inf(st) and ('1',) not in S(st), '(x-1)/(x-1) = 1 over Q: every rational except 1'),
    ('x^3+y^3+z=z+9', 'Z', [], lambda st: settled_inf(st) and '(1, 2) or (2, 1)' in st['t'] and 'z can be any integer' in st['t'] and ('1', '2', '1') in S(st), '(1, 2), (2, 1) with any z (was: complete list of 2, z missing)'),
    ('y^2+z=x^3-2+z', 'Z', [], lambda st: settled_inf(st) and '(3, 5) or (3, -5)' in st['t'] and ('3', '5', '1') in S(st) and ('3', '-5', '1') in S(st), '(3, ±5, z) for every z (first patch: finitely many, proven)'),
    ('x^4+y^4+z=z+17', 'Z', [], lambda st: settled_inf(st) and st['t'].count(' or ') == 7 and ('1', '2', '1') in S(st), '(±1, ±2, z), (±2, ±1, z) for every z'),
    ('x^2+z=2*y^2+1+z', 'Z', [], lambda st: settled_inf(st) and 'z can be any integer' in st['t'] and ('3', '2', '1') in S(st) and 'not known' not in st['t'], 'the Pell family with any z'),
    ('x+y+z=y+z+2', 'Z', ['primitive'], lambda st: settled_inf(st) and 'gcd(2, y, z) = 1' in st['t'] and ('2', '1', '1') in S(st) and ('2', '2', '2') not in S(st), 'x = 2, gcd(2, y, z) = 1'),
    ('y^2+z=x^5+1+z', 'Z', [], lambda st: inf(st) and never_finite(st), 'y^2 = x^5 + 1 with a free z: infinitely many'),
    ('x^3+2*y^3+z=3+z', 'Z', [], lambda st: inf(st) and never_finite(st) and ('1', '1', '1') in S(st), 'x^3 + 2y^3 = 3 with a free z: infinitely many'),
    ('x^2+x+z=y^3+z', 'Z', [], lambda st: inf(st) and never_finite(st) and ('0', '0', '1') in S(st), 'x^2 + x = y^3 with a free z: infinitely many'),
    # the same with the free variable in a denominator (the live page said "finitely many solutions, proven" for these)
    ('(y^2-x^3+2)/z=0', 'Z', [], lambda st: settled_inf(st) and 'z can be any integer with z ≠ 0' in st['t'] and ('3', '5', '0') not in S(st), 'Mordell curve over z: (3, ±5), any nonzero z'),
    ('(x^4+y^4-17)/z=0', 'Z', [], lambda st: settled_inf(st) and never_finite(st), 'x^4 + y^4 = 17 over z: infinitely many'),
    ('(y^2-x^5-1)/z=0', 'Z', [], lambda st: inf(st) and never_finite(st), 'y^2 = x^5 + 1 over z: infinitely many'),
    ('(x-2)/y=0', 'Z', ['primitive'], lambda st: settled_inf(st) and all(int(v[1]) % 2 for v in st['sols']), '(x - 2)/y = 0 with gcd 1: y odd'),
    # no solutions stays no solutions; nothing extends
    ('x^2+z=2+z', 'Z', [], lambda st: st['b'] == 'none' and st['n'] == 0, 'x^2 = 2 with a free z: none'),
    ('x+1+y=x+y', 'Z', [], lambda st: st['b'] == 'none', '1 = 0: none'),
    ('(x-2)/(z*(x-2))=0', 'Z', [], lambda st: st['b'] == 'none' and st['n'] == 0, 'the only x makes the denominator vanish for every z: none'),
    ('(x^2-4)/(z*(x-2))=0', 'Z', [], lambda st: settled_inf(st) and 'x = -2' in st['t'] and all(v[0] == '-2' and v[1] != '0' for v in st['sols']), 'x = 2 is excluded, x = -2 extends'),
    # constraints on the whole tuple
    ('x^2+y^2+z=z+8', 'Z', ['primitive'], lambda st: settled_inf(st) and 'coprime to 2' in st['t'] and all(int(v[2]) % 2 for v in st['sols']), '(±2, ±2) with gcd 1: z odd'),
    ('x^2+z=x+z', 'Z', ['primitive'], lambda st: settled_inf(st) and {('0', '1'), ('0', '-1'), ('1', '2')} <= S(st) and ('0', '2') not in S(st), 'x = 1 with any z, and x = 0 with z = ±1'),
    ('x^3+y^3+z=z+9', 'Z', ['distinct'], lambda st: settled_inf(st) and all(len(set(v)) == 3 for v in st['sols']), 'distinct applies to z too'),
    ('x^3+y^3+z=z+9', 'Z', ['positive'], lambda st: settled_inf(st) and 'any positive integer' in st['t'] and all(int(v[2]) > 0 for v in st['sols']), 'positive applies to z too'),
    ('y^2+x=z^3-2+x', 'Z', [], lambda st: settled_inf(st) and st['vars'] == ['x', 'y', 'z'] and ('1', '5', '3') in S(st), 'the free variable has a letter the standard form would use: no renaming'),
    (['x+w=x+w', 'y^2=x^3-2'], 'Z', [], lambda st: settled_inf(st) and ('1', '3', '5') in S(st), 'an identity next to an equation: its variable is free'),
    # unsettled in the other variables: never "finitely many" for the whole
    ('x^3+y^3+z^3+w=33+w', 'Z', [], lambda st: inf(st) and st['g'] == 'inf', 'three cubes = 33 with a free w: infinitely many, not all described'),
    ('x^3+y^3+z^3+w=114+w', 'Z', [], lambda st: st['b'] == 'open' and st['n'] == 0, 'three cubes = 114 with a free w: still an open problem'),
]

async def settle(pg):
    st = None
    for _ in range(60):
        await pg.wait_for_timeout(500); st = await pg.evaluate('window.__dio.state()')
        if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…'): break
    await pg.wait_for_timeout(400); return await pg.evaluate('window.__dio.state()')

def full_ok(eqs, vars_, sol):  # exact substitution into the lines as typed (polynomial and rational cases used here)
    env = {v: Fraction(x) for v, x in zip(vars_, sol)}
    for e in eqs:
        l, r = e.replace('^', '**').split('=')
        try:
            if eval(l, {}, dict(env)) != eval(r, {}, dict(env)): return False
        except ZeroDivisionError: return False
    return True

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        for eq, d, cons, check, desc in CASES:
            eqs = eq if isinstance(eq, list) else [eq]
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [eqs, d, cons])
            st = await settle(pg)
            try: good = bool(check(st))
            except Exception as e: good = False; desc += f' ({type(e).__name__}: {e})'
            ok(good, f"{desc}: {eq} {d} {cons} -> [{st['b']}/{st['g']}] {(st['t'] or '')[:140]}")
            # every listed solution is a full tuple that satisfies the lines as typed
            bad = [v for v in st['sols'] if len(v) != len(st['vars']) or not full_ok(eqs, st['vars'], v)]
            ok(not bad, f"   every listed tuple satisfies the equation as typed ({len(st['sols'])} tuples in {st['vars']})" + (f': {bad[:3]}' if bad else ''))
        # the report says which variable is free, and the list says what the tuples are
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['y^2+z=x^3-2+z'], 'Z', []]); st = await settle(pg)
        txt = await pg.evaluate("document.querySelector('#problem').innerText")
        ok('x,y,z' in txt.replace(' ', '') and 'cancels' in txt and 'free' in txt, 'the problem box lists x, y, z and says that z cancels and is free')
        note = await pg.evaluate("(document.querySelector('#solutions .freevar') || {}).innerText || ''")
        ok('is free' in note and 'any integer' in note, 'the solution list says that z is free: ' + note[:90])
        label = await pg.evaluate("document.querySelector('#vhead .status').dataset.grade")
        ok(label == 'general', 'status label: Settled, general solution (not "complete list", not "finitely many")')
        ok('initely many' not in (await pg.evaluate("document.querySelector('#vhead .ph').innerText")).replace('Infinitely many', ''), 'the label does not say "finitely many"')
        # proof card: the problem in the other variables, with the free ones recorded
        card = await pg.evaluate('window.__dio.card()')
        ok(card['problem']['variables'] == ['x', 'y'] and card['problem']['free_variables']['names'] == ['z'] and any(c['kind'] == 'free-variables' for c in card['claims']) and card['verdict']['status'] == 'general', 'the proof card records the free variable and a free-variables claim')
        # the gcd constraint is shown as selected although the reduced problem is solved without it
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['x+y=y+2'], 'Z', ['primitive']]); st = await settle(pg)
        ok(await pg.evaluate("document.querySelector('[data-c=primitive]').getAttribute('aria-pressed')") == 'true' and 'gcd' in (await pg.evaluate("document.querySelector('#problem').innerText")), 'gcd = 1 stays selected and shown')
        card = await pg.evaluate('window.__dio.card()')
        ok(card['problem']['constraints'] == [] and card['problem']['free_variables']['constraints'] == ['primitive'], 'card: gcd 1 is on the full tuple, not on the reduced problem')
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['x^2+y^2=25'], 'Z', ['primitive']]); st = await settle(pg)
        ok(st['b'] == 'complete' and st['n'] == 8 and st['free'] == [], 'after it, a problem without free variables has gcd 1 back in force: x^2 + y^2 = 25 has 8 primitive solutions, got %s' % st['n'])
        # variables in exponents: refused with a reason
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['2^x+y=y+8'], 'Z', []]); await pg.wait_for_timeout(1500)
        txt = await pg.evaluate("document.querySelector('#problem').innerText")
        ok('y cancels' in txt, '2^x + y = y + 8 is refused, with the reason: ' + txt[:80])

        # ---- the solution checker ----
        async def submit(text):
            await pg.evaluate("(t) => { const d = document.querySelector('#contribute details'); if (d) d.open = true; document.querySelector('#cText').value = t; document.querySelector('#cSubmit').click(); }", text)
            await pg.wait_for_timeout(500); return await pg.evaluate("[document.querySelector('#cMsg').textContent, document.querySelector('#cMsg').className]")
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['x+y=5'], 'Z', []]); await settle(pg)
        for text, good, desc in [('(x,y)=(2,3)', True, "the form's own notation is accepted"), ('x=2, y=3', True, 'named values'), ('(1, 4)', True, 'a plain tuple'),
                                 ('x=2^2, y=3', False, 'an expression is not read as its first digits'), ('x=2e5, y=3', False, 'no scientific notation'),
                                 ('x=1, x=2, y=3', False, 'a duplicate variable'), ('x=2, y=3, z=50', False, 'an unexpected variable'), ('x=2, y=4', False, 'a wrong tuple')]:
            msg, cls = await submit(text)
            ok(('Verified' in msg) == good and ('bad' in cls) != good, f'checker: {desc}: {text!r} -> {msg[:70]}')
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['y^2+z=x^3-2+z'], 'Z', []]); await settle(pg)
        msg, cls = await submit('x=3, y=5, z=77'); ok('Verified: (3, 5, 77)' in msg, 'checker with a free variable: the full tuple is asked for and verified: ' + msg[:60])
        msg, cls = await submit('(3, 5)'); ok('bad' in cls, 'checker with a free variable: a tuple without z is rejected: ' + msg[:70])
        msg, cls = await submit('(3, 4, 1)'); ok('bad' in cls and 'check out' in msg, 'checker with a free variable: a wrong tuple is rejected: ' + msg[:70])
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['(y^2-x^3+2)/z=0'], 'Z', []]); await settle(pg)
        msg, cls = await submit('(3, 5, 0)'); ok('bad' in cls, 'checker: z = 0 in the denominator is rejected: ' + msg[:70])

        # ---- an earlier result is marked when the inputs change ----
        await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [['x^2+y^2=25'], 'Z', []]); await settle(pg)
        hidden = lambda: pg.evaluate("document.querySelector('#earlierReport').hidden")
        ok(await hidden(), 'no banner on a fresh result')
        await pg.click('input.eq'); await pg.keyboard.press('End'); await pg.keyboard.type('+1'); await pg.wait_for_timeout(300)
        ok(not await hidden(), 'editing the equation shows "Earlier result"')
        msg, cls = await submit('(3, 4)'); ok('bad' in cls and 'Analyze' in msg, 'a solution is not checked against the old analysis: ' + msg[:60])
        await pg.click('[data-c=positive]'); await pg.wait_for_timeout(300)
        await pg.click('input.eq'); await pg.keyboard.press('End'); await pg.keyboard.press('Backspace'); await pg.keyboard.press('Backspace'); await pg.wait_for_timeout(300)
        ok(not await hidden(), 'the equation is back, but a constraint still differs: the banner stays')
        prob = await pg.evaluate("document.querySelector('#problem').innerText")
        ok('none' in prob.split('CONSTRAINTS')[-1].split('KIND')[0].lower(), 'the earlier report keeps its own constraints (none) while Positive waits')
        await pg.click('#updateReport'); st = await settle(pg)
        ok(await hidden() and st['n'] == 2 and st['b'] == 'complete', 'Analyze changes: the banner goes and Positive applies (2 solutions), got %s' % st['n'])
        await pg.click('[data-c=positive]'); st = await settle(pg)
        ok(await hidden() and st['n'] == 12, 'with nothing edited, a constraint click re-runs at once (12 solutions), got %s' % st['n'])
        ok(not errs, 'no page errors ' + '; '.join(errs[:3]))
        await b.close()
    print('ALL OK' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
asyncio.run(main())
