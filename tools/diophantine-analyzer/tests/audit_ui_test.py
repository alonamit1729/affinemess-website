# Page-level regressions from Dot's 250-case audit (2026-12-09). On the built artifact page:
#   python3 src/build.py && (python3 -m http.server 8765 &) && python3 tests/audit_ui_test.py
# 1. (x^7-1)/(x-1) = y^5-1 used to stall the browser: it must return a verdict, and the page must stay responsive.
# 2. x^3 y^2 = z^2 - 6: infinitely many, from the Pell slice x = 19.
# 3. x^2 + 3y^2 = 1 in positive rationals: infinitely many (open-condition argument on the conic).
# 4. x^y = y^x over Q: a Domain note next to the verdict (answered over Z), with the rational point (9/4, 27/8).
#    2^x + 1 = y^2 over Q: the integer answer is shown as partial, never as the settled rational answer.
# 5. 1/a^2 - 1/b^2 = 1/c^2 - 1/d^2, positive: the scaling family shown is not the diagonal one.
# 6. a^3 + b^3 + c^3 = 30: the known large representation is shown (existence, not completeness).
# 7. AoPS #35 and #91: complete lists of 3 and 45; singular cubics over Q: infinitely many.
import asyncio, os, sys, time
from playwright.async_api import async_playwright
URL = os.environ.get('BENCH_URL', 'http://localhost:8765/build/index.html')
KATEX = os.environ.get('KATEX_JS', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'quora', 'katex', 'katex.min.js'))
fails = []
def check(c, msg):
    if not c: fails.append(msg); print('FAIL', msg)
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        ctx = await br.new_context(viewport={'width': 1280, 'height': 900})
        if os.path.exists(KATEX): await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.js', lambda r: r.fulfill(path=KATEX, content_type='text/javascript'))
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1200); await pg.click('[data-sec="5"]')
        async def run(eqs, d='Z', cons=()):
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [eqs, d, list(cons)])
            t0 = time.time(); await pg.wait_for_timeout(600)
            while time.time() - t0 < 25:
                s = await asyncio.wait_for(pg.evaluate('window.__dio.state()'), 10)  # a stalled renderer fails here
                if not s['busy'] and not (s['t'] or '').startswith(('Searching', 'Solving', 'Analyzing')):
                    await pg.wait_for_timeout(800); s2 = await pg.evaluate('window.__dio.state()')
                    if (s2['t'], s2['n'], s2['busy']) == (s['t'], s['n'], s['busy']): break
                await pg.wait_for_timeout(400)
            s = await pg.evaluate('window.__dio.state()'); s['text'] = await pg.evaluate("document.querySelector('#report').innerText"); s['sec'] = time.time() - t0
            return s
        s = await run(['(x^7-1)/(x-1)=y^5-1'])
        check(s['t'] and not s['t'].startswith('Analyzing') and s['sec'] < 20, f"1: the IMO 2006 N5 input returns a verdict (got {s['t']!r} after {s['sec']:.1f} s)")
        check(s['b'] != 'complete' and s['n'] == 0, '1: no solutions shown, and no unearned completeness')
        check('divided it out' in s['text'], '1: the division by x - 1 is shown as a step')
        s = await run(['x^7-1=(y^5-1)*(x-1)'])
        check(s['t'] and s['sec'] < 20, '1: the expanded form returns too')
        check(all(v[0] == '1' for v in s['sols']) or s['b'] == 'complete', '1: expanded form: the line x = 1 is the visible family')
        s = await run(['x^3*y^2=z^2-6'])
        check(s['b'] == 'complete' and 'x = 19' in s['t'], f"2: Pell slice x = 19 (got {s['t']!r})")
        s = await run(['x^2+3*y^2=1'], 'Q', ['positive'])
        check(s['b'] == 'complete' and s['t'].startswith('Infinitely many positive rational'), f"3: conic in positive rationals (got {s['t']!r})")
        check(all(not v.startswith('-') and v != '0' for sol in s['sols'] for v in sol), '3: every listed solution is positive')
        s = await run(['x^y=y^x'], 'Q', ['positive'])
        check('Domain.' in s['text'] and '27' in s['text'], '4: Domain note with (9/4, 27/8) next to the verdict')
        s = await run(['2^x+1=y^2'], 'Q')
        # Since the Domain note (y is a rational root of a monic integer polynomial, so an integer) the integer answer is
        # the rational one, and the page says why; before that note it was shown as "Over the integers ...", partial.
        check(s['b'] == 'complete' and 'Over Q the answer is the same' in s['text'] and 'rational root theorem' in s['text'], f"4: the integer answer stands over Q only with the Domain note that justifies it (got {s['b']}, {s['t']!r})")
        s = await run(['2^x+1=y^2'], 'Z')
        check(s['b'] == 'complete' and 'Domain.' not in s['text'], '4: over Z the verdict is unchanged')
        s = await run(['1/a^2-1/b^2=1/c^2-1/d^2'], 'Z', ['positive'])
        check(s['b'] == 'complete' and s['sols'] and len(set(s['sols'][0])) >= 3, f"5: nontrivial scaling family first (got {s['sols'][:1]})")
        s = await run(['a^3+b^3+c^3=30'])
        check(any(sorted(v) == sorted(['2220422932', '-2218888517', '-283059965']) for v in s['sols']), '6: the known representation of 30 is shown')
        check(s['b'] != 'complete' or 'nfinitely' not in (s['t'] or ''), '6: no completeness or infinitude claim for 30')
        s = await run(['a+b+c=-a', 'a*b+b*c+c*a=b', 'a*b*c=-c'], 'Q')
        check(s['b'] == 'complete' and s['n'] == 3, f"7: AoPS 35 complete with 3 (got {s['b']}, {s['n']})")
        s = await run(['2*(a+b)=c*d', '2*(c+d)=a*b'], 'Z', ['positive'])
        check(s['b'] == 'complete' and s['n'] == 45, f"7: AoPS 91 complete with 45 (got {s['b']}, {s['n']})")
        s = await run(['y^2=x^3-3*x+2'], 'Q')
        check(s['b'] == 'complete' and 'singular point' in s['t'], f"7: nodal cubic over Q (got {s['t']!r})")
        s = await run(['y^2=x^3-2'], 'Q')
        check('singular' not in (s['t'] or ''), '7: a smooth cubic is not treated as singular')
        check(not errs, f'no page errors (got {errs[:3]})')
        await br.close()
    print('audit_ui_test:', 'all passed' if not fails else f'{len(fails)} failure(s)'); sys.exit(1 if fails else 0)
asyncio.run(main())
