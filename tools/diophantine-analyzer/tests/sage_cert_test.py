# Regression for Dot's report (2026-12-07): a Sage certificate of completeness for a restricted problem was reused
# for a different one. 1/x+1/y+1/z=1 with Positive has exactly 10 solutions (permutations of (2,3,6), (2,4,4),
# (3,3,3)); without Positive, (1, t, -t) is a solution for every nonzero t, so 10 must never be "complete" there.
# A completeness certificate is bound to the equation, domain, constraints, denominator exclusions and the generated
# Sage code (the code prints a PROBLEM line); a pasted list without the matching line only gets its solutions checked.
# Also: the Analyzer's own unit-fraction count ignored Distinct (it said 10 with Positive + Distinct; the answer is 6).
# The SageMathCell service is mocked: the mock answers with the correct list and echoes the PROBLEM line of the code
# it was sent, as Sage would.
#   python3 src/build.py && python3 tests/sage_cert_test.py
import asyncio, json, os, re, sys
from urllib.parse import parse_qs
from playwright.async_api import async_playwright
here = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('BENCH_URL', 'file://' + os.path.join(here, '..', 'build', 'index.html'))
KATEX = os.path.join(here, '..', '..', '..', 'quora', 'katex')
EQ = '1/x+1/y+1/z=1'
TEN = '[(2, 3, 6), (2, 6, 3), (3, 2, 6), (3, 6, 2), (6, 2, 3), (6, 3, 2), (2, 4, 4), (4, 2, 4), (4, 4, 2), (3, 3, 3)]'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)

async def sage(route):
    code = parse_qs(route.request.post_data or '').get('code', [''])[0]
    m = re.search(r'print\("(PROBLEM [a-z0-9]+)"\)', code)
    out = f'SOLUTIONS {TEN}\n' + (m.group(1) + '\n' if m else '')
    await route.fulfill(status=200, content_type='application/json', body=json.dumps({'success': True, 'stdout': out}))

async def settle(pg):
    st = None
    for _ in range(40):
        await pg.wait_for_timeout(400); st = await pg.evaluate('window.__dio.state()')
        if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…'): break
    await pg.wait_for_timeout(300); return await pg.evaluate('window.__dio.state()')

async def load(pg, cons):
    await pg.evaluate('([l, d, c]) => window.__dio.load([l], d, c)', [EQ, 'Z', cons]); return await settle(pg)

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900})).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.route('**/ajax/libs/KaTeX/0.16.11/**', lambda r: r.fulfill(path=os.path.join(KATEX, r.request.url.split('/KaTeX/0.16.11/')[1])))
        await pg.route('https://sagecell.sagemath.org/service', sage)
        await pg.goto(URL); await pg.wait_for_timeout(1200)

        # 1. Positive: the generated code proves the list, Run in Sage certifies it
        st = await load(pg, ['positive'])
        code_pos = await pg.evaluate("document.querySelector('#codeSage').textContent")
        ok('PROBLEM' in code_pos, 'the Sage code under Positive prints a PROBLEM line')
        ok(await pg.evaluate("!!document.querySelector('#runSage')"), 'Run in Sage is offered under Positive')
        await pg.click('#runSage'); st = await settle(pg)
        ok(st['b'] == 'complete' and st['n'] == 10 and 'Complete' in st['t'], f"Positive, certified: complete, 10 solutions -> [{st['b']}] {st['n']} {st['t'][:80]}")
        ok(await pg.evaluate('window.__dio.cert()'), 'Positive: the certificate applies')
        pos_line = re.search(r'print\("(PROBLEM [a-z0-9]+)"\)', code_pos).group(1)

        # 2. Positive off: the certificate must not carry over (Dot's report)
        st = await load(pg, [])
        ok(not await pg.evaluate('window.__dio.cert()'), 'no Positive: the Positive certificate does not apply')
        ok(not (st['b'] == 'complete' and st['n'] == 10), f"no Positive: the Positive certificate is not reused -> [{st['b']}] {st['n']} {st['t'][:80]}")
        ok('Complete: 10' not in (st['t'] or ''), 'no Positive: no "Complete: 10 solutions"')

        # 3. Positive off, pasting the Positive output by hand: solutions checked, completeness refused
        if await pg.evaluate("!!document.querySelector('#sageOut')"):
            await pg.evaluate("document.querySelector('details.pastecheck').open = true"); await pg.fill('#sageOut', f'SOLUTIONS {TEN}\n{pos_line}'); await pg.click('#certify'); st = await settle(pg)
            ok(st['b'] != 'complete' or st['n'] != 10, f"no Positive, Positive output pasted: not complete -> [{st['b']}] {st['n']}")
        else: ok(True, 'no Positive: no certify box (the code does not claim a complete list)')

        # 4. Positive again, pasting a list with no PROBLEM line: solutions verified, not complete
        st = await load(pg, ['positive', 'distinct'])  # a fresh problem key, so the session certificate does not apply
        ok(st['b'] == 'complete' and st['n'] == 6, f"Positive + distinct: the 6 orders of (2, 3, 6), not 10 -> [{st['b']}] {st['n']} {st['t'][:80]}")
        if await pg.evaluate("!!document.querySelector('#sageOut')"):
            await pg.evaluate("document.querySelector('details.pastecheck').open = true"); await pg.fill('#sageOut', 'SOLUTIONS [(2, 3, 6), (2, 6, 3), (3, 2, 6), (3, 6, 2), (6, 2, 3), (6, 3, 2)]'); await pg.click('#certify'); await pg.wait_for_timeout(500)
            msg = await pg.evaluate("document.querySelector('#certMsg').textContent")
            st = await settle(pg)
            cited = await pg.evaluate("JSON.stringify(window.__dio.state())")
            ok('does not show the list is complete' in msg and 'certified by Sage' not in cited, f'a list with no PROBLEM line is only verified -> {msg[:90]}')
        else: ok(True, 'Positive + distinct: no certify box')
        ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
        await b.close()
    print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
asyncio.run(main())
