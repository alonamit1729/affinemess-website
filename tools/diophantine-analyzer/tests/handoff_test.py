# Ask Claude handoff (site -> Claude version, #q-<hex> link). Regression for a report by Dot (2026-12-05): a 13-row
# system (x=1 twelve times, then x=2) fit in the link but the receiver kept 12 rows, so an inconsistent system
# arrived as x=1. From the repo root: python3 -m http.server 8765 &, build both pages (src/build.py and
# src/build.py --site), then python3 tools/diophantine-analyzer/tests/handoff_test.py
import asyncio, json, sys
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
ART = 'http://localhost:8765/tools/diophantine-analyzer/build/index.html'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); errs = []
        pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        H = 'window.__dio.handoff'
        rows13 = ['x=1'] * 12 + ['x=2']
        snap = {'l': rows13, 'd': 'Z', 'c': []}
        rt = await pg.evaluate(f'(s) => {H}.decodeProblem("#" + {H}.encodeProblem(s))', snap)
        ok(rt == snap, '13-row contradiction survives encode/decode exactly')
        big = {'l': ['x%d + y = %d' % (i, i) for i in range(400)], 'd': 'Q', 'c': ['positive']}
        ok(await pg.evaluate(f'(s) => {H}.encodeProblem(s)', big) is None, 'a problem over the limit gets no link')
        over = await pg.evaluate(f'(s) => "#q-" + Array.from(new TextEncoder().encode(JSON.stringify(s)), b => b.toString(16).padStart(2, "0")).join("")', big)
        ok(await pg.evaluate(f'(h) => {H}.decodeProblem(h)', over) is None, 'an oversized hash is ignored, not shortened')
        for bad, why in [('#q-7b', 'truncated hex'), ('#q-zz', 'not hex'), ('#q-' + '7b7d', 'no equations')]:
            ok(await pg.evaluate(f'(h) => {H}.decodeProblem(h)', bad) is None, 'rejects ' + why)
        badc = await pg.evaluate(f'(s) => "#q-" + Array.from(new TextEncoder().encode(JSON.stringify(s)), b => b.toString(16).padStart(2, "0")).join("")', {'l': ['x=1'], 'd': 'Z', 'c': ['bogus']})
        ok(await pg.evaluate(f'(h) => {H}.decodeProblem(h)', badc) is None, 'rejects an unknown constraint')
        # the link is built from the analyzed snapshot, not from unsubmitted edits
        await pg.fill('input.eq', 'y^2 = x^3 + 17'); await pg.press('input.eq', 'Enter'); await pg.wait_for_timeout(2500)
        await pg.fill('input.eq', 'x^2 + y^2 = 3')  # typed, not analyzed
        href = await pg.get_attribute('#claude a.am-btn', 'href')
        got = await pg.evaluate(f'(h) => {H}.decodeProblem(h)', '#' + href.split('#', 1)[1])
        ok(got == {'l': ['y^2 = x^3 + 17'], 'd': 'Z', 'c': []}, 'link carries the analyzed problem, not the unsubmitted edit')
        # end to end: the 13-row link opens the full system on the Claude build
        h13 = await pg.evaluate(f'(s) => {H}.encodeProblem(s)', snap)
        pg2 = await ctx.new_page(); pg2.on('pageerror', lambda e: errs.append(str(e)))
        await pg2.goto(ART + '#' + h13); await pg2.wait_for_timeout(2500)
        vals = [await x.input_value() for x in await pg2.query_selector_all('input.eq')]
        ok(vals == rows13, 'Claude build loads all 13 rows (%d)' % len(vals))
        v = (await pg2.inner_text('#verdict')).lower()
        ok('no solutions' in v, 'and reports no solutions')
        # oversized problem on the site: Copy offered instead of a shortened link
        await pg.evaluate('(l) => window.__dio.load(l, "Z", [])', big['l'][:400]); await pg.wait_for_timeout(4000)
        ok(await pg.query_selector('#copyProblem') is not None and await pg.query_selector('#claude a[href*="#q-"]') is None, 'oversized problem: Copy offered, no link')
        # pasting several lines (what Copy gives) into one box makes one row each
        await pg.evaluate('() => window.__dio.load([""], "Z", [])'); await pg.wait_for_timeout(500)
        await pg.evaluate('''() => { const i = document.querySelector('input.eq'); const d = new DataTransfer(); d.setData('text', 'x=1' + String.fromCharCode(10) + 'x=2' + String.fromCharCode(10)); i.dispatchEvent(new ClipboardEvent('paste', { clipboardData: d, bubbles: true, cancelable: true })); }''')
        rows = [await x.input_value() for x in await pg.query_selector_all('input.eq')]; ok(rows == ['x=1', 'x=2'], 'pasting two lines makes two rows ' + str(rows))
        ok(not errs, 'no page errors ' + str(errs[:2]))
        await b.close()
asyncio.run(main())
print('ALL OK' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
