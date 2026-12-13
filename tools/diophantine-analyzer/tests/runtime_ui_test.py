# The runtime solver: PARI/GP run by the page without a click, for Thue equations and for Mordell's equation outside
# the table. From the repo root: python3 -m http.server 8765 &, build both pages (src/build.py and src/build.py --site),
# then python3 tools/diophantine-analyzer/tests/runtime_ui_test.py
import asyncio, os, time
from playwright.async_api import async_playwright
SITE, ART = 'http://localhost:8765/diophantine-analyzer.html', 'http://localhost:8765/tools/diophantine-analyzer/build/index.html'
KATEX = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..', 'quora', 'katex')
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
async def solve(pg, eq, d='Z', cons=(), limit=60):
    await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [[eq], d, list(cons)]); t0 = time.time(); await pg.wait_for_timeout(600)
    while time.time() - t0 < limit:
        s = await pg.evaluate('window.__dio.state()')
        if not s['busy'] and not (s['t'] or '').startswith(('Searching', 'Solving', 'Analyzing')): break
        await pg.wait_for_timeout(300)
    s['label'] = await pg.evaluate("(() => { const b = document.querySelector('#rests li.main'); return b ? b.dataset.label : '' })()")
    s['checks'] = await pg.inner_text('#checks') + '\n' + await pg.inner_text('#next'); return s
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); errs = []
        def serve(f, ct):
            async def h(route): await route.fulfill(path=os.path.join(KATEX, f), content_type=ct)
            return h
        for ext, ct in (('js', 'text/javascript'), ('css', 'text/css')): await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.' + ext, serve('katex.min.' + ext, ct))
        await ctx.route('https://fonts.googleapis.com/**', lambda r: r.abort()); await ctx.route('https://fonts.gstatic.com/**', lambda r: r.abort())
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(SITE); await pg.wait_for_timeout(1500)
        s = await solve(pg, 'x^3 + x^2*y - 2x*y^2 - y^3 = 1')
        ok(s['b'] == 'complete' and s['n'] == 9 and s['label'] == 'proven by the Analyzer (PARI thue, unconditional)' and s['rt'] == 'done', 'Thue, 9 solutions, proven here: ' + s['label'])
        s = await solve(pg, 'x^3 + x^2*y - 2x*y^2 - y^3 = 1', cons=['positive'])
        ok(s['b'] == 'complete' and s['n'] == 1 and s['sols'] == [['5', '4']], 'the same with Positive: (5, 4) only')
        s = await solve(pg, 'x^4 + x^3*y - 2x*y^3 - 5y^4 = 1', cons=['positive'])
        ok(s['b'] == 'none' and s['rt'] == 'done', 'a Thue equation whose solutions all fail the constraint: none (' + (s['t'] or '') + ')')
        s = await solve(pg, 'x^3 - 2y^3 = 1')
        ok(s['b'] == 'complete' and s['n'] == 2 and 'PARI thue' in s['label'], 'x^3 - 2y^3 = 1: the cited verdict (Bennett) is replaced by a proof here')
        s = await solve(pg, 'x^3 - x^2*y - 2x*y^2 = 5')
        ok(s['rt'] is None, 'a reducible form is left to the other methods: ' + str(s['b']) + ' ' + (s['t'] or '')[:60])
        s = await solve(pg, 'x^3 - 2y^3 = 1', d='Q')
        ok(s['rt'] is None, 'over Q the runtime solver does not run')
        s = await solve(pg, 'y^2 = x^3 + 1000004')
        ok(s['b'] == 'complete' and s['n'] == 6 and ['5141', '368615'] in s['sols'] and 'PARI thue' in s['label'], 'Mordell k = 1000004: 6 solutions, proven here')
        ok('Runtime solver: cubic forms and Thue equations' in s['checks'] and 'factoring' in s['checks'] and 'PARI thue' in s['checks'], 'the card lists the forms')
        s = await solve(pg, 'y^2 = x^3 + 1000001', cons=['positive'])
        ok(s['b'] == 'complete' and s['sols'] == [['225000200', '3375004500001']], 'k = 1000001 with Positive: one solution')
        s = await solve(pg, 'x^3 + y^2 = 1000001')
        ok(s['b'] == 'complete' and s['n'] == 6 and ['100', '1'] in s['sols'], 'y^2 = (-x)^3 + k: the sign of x is carried back')
        s = await solve(pg, 'y^2 = x^3 - 9257')
        ok(s['b'] == 'complete' and s['n'] == 2 and s['rt'] == 'done', 'k = -9257 (in the range of the table, not settled there): (21, +-2)')
        s = await solve(pg, 'y^2 = x^3 - 9950')  # not -9985: since 2026-12-11 the classical descent proves that one first (9985 is squarefree)
        ok(s['b'] == 'none' and s['label'] == 'proven by the Analyzer', 'k = -9950: no solutions, every form is reducible, so PARI is not named')
        s = await solve(pg, 'y^2 = x^3 + 17')
        ok(s['rt'] is None and s['n'] == 16, 'a curve of the table is answered from the table')
        s = await solve(pg, 'y^2 = x^3 + 1000000000001')
        # too large for the Thue route; since 2026-12-12 the curve's rank, generators and integral points (PARI at run time) settle it
        ok(s['rt'] == 'toobig' and s['b'] == 'complete' and s['n'] == 8 and 'integral points' in s['label'], 'k = 10^12 + 1: too large for Thue equations, settled by integral points: 8 solutions')
        s = await solve(pg, 'y^2 = x^3 + 1000000000000001')
        ok(s['rt'] == 'toobig' and s['b'] == 'partial' and 'keep going' in s['checks'].lower(), 'k = 10^15 + 1: too large, nothing claimed, Keep going offered')
        # the deadline: a budget of 1.5 s on an equation that needs minutes
        await pg.evaluate('window.__dio.rtBudget(1500)')
        s = await solve(pg, 'x^3 - 1000003x^2*y + 7x*y^2 - 11y^3 = 1')
        ok(s['rt'] == 'timeout' and s['b'] not in ('complete', 'none') and 'too hard in' in s['checks'].lower() and await pg.query_selector('#rtMore') is not None, 'out of time: nothing claimed, Keep going offered: ' + str(s['b']))
        await pg.evaluate('window.__dio.rtBudget(0)')
        s = await solve(pg, 'x^3 - 3x*y^2 - y^3 = 1')
        ok(s['b'] == 'complete' and s['n'] == 6, 'PARI starts again after a run that was stopped')
        ok(not errs, 'no page errors on the site build: ' + str(errs[:3]))
        # the Claude artifact: no PARI
        if os.path.exists(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'build', 'index.html')):
            pg = await ctx.new_page(); errs2 = []; pg.on('pageerror', lambda e: errs2.append(str(e)))
            await pg.goto(ART, wait_until='domcontentloaded'); await pg.wait_for_timeout(4000)
            s = await solve(pg, 'x^3 + x^2*y - 2x*y^2 - y^3 = 1')
            ok(s['rt'] == 'nopari' and s['b'] not in ('complete', 'none') and 'needs PARI/GP' in s['checks'] and 'affinemess.com' in await pg.inner_html('#checks'), 'artifact, Thue: says it needs PARI and links to the site')
            s = await solve(pg, 'y^2 = x^3 + 1000004')
            ok(s['rt'] == 'nopari' and s['b'] not in ('complete', 'none'), 'artifact, Mordell beyond the table: the same')
            s = await solve(pg, 'y^2 = x^3 - 9950')  # not -9985: since 2026-12-11 the classical descent proves that one first (9985 is squarefree)
            ok(s['b'] == 'none' and s['rt'] == 'done', 'artifact, k = -9950: solved without PARI (every form is reducible)')
            ok(not errs2, 'no page errors in the artifact build: ' + str(errs2[:3]))
        else: print('skip the artifact build (run src/build.py)')
        await b.close()
    print('FAILED %d' % fails if fails else 'runtime_ui_test: all passed'); raise SystemExit(1 if fails else 0)
asyncio.run(main())
