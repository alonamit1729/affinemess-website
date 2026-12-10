# Cross-references in the report ("see the congruent number card", "under Certificates & checks") must be links
# to a card or section that is on the page. For each input below: every such phrase is a link, every link's
# target exists, and clicking one scrolls the target into view and flashes it. Framed in a host page (as on
# affinemess.com), clicking every link must leave the host page and the Analyzer's own document unscrolled.
#   python3 tests/xref_test.py [file:///path/to/index.html]
import asyncio, sys, time
from playwright.async_api import async_playwright

URL = sys.argv[1] if len(sys.argv) > 1 else 'file:///tmp/b8/index.html'
CASES = [  # (lines, domain, constraints, phrase keys that must appear as links)
    (['a^2 + b^2 = c^2', 'a*b/2 = 157'], 'Q', [], ['congruent']),
    (['a^2 + b^2 = c^2', 'a*b/2 = 6'], 'Q', [], ['congruent']),
    (['x^4 + y^4 = z^2'], 'Z', [], []),
    (['a^4 + b^4 = c^4 + d^4'], 'Z', [], []),
    (['y^2 = x^3 - 2'], 'Q', [], []),
    (['x^3 + y^3 = 9*z^3'], 'Z', [], []),
    (['x^2 + y^2 = z^2'], 'Z', ['positive', 'primitive'], []),
    (['x^4 + y^4 = z^4'], 'Z', [], []),
]
CHECK = r"""() => {
  const root = document.getElementById('report'); const links = [...root.querySelectorAll('a.xref')];
  const bad = links.filter(a => !root.querySelector(`[data-x~="${a.dataset.xref}"]`)).map(a => a.textContent);
  const re = /the congruent number card|the classification card|the equal-sums card|the elliptic-curve card|the identity card|the proof card|its card below|Certificates & checks|Classification & methods|Compute elsewhere/i;
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.katex, a, button, .sec, textarea, script, style, h4, input') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const loose = []; for (let n; (n = w.nextNode());) { const m = n.data.match(re); if (m) loose.push(m[0]); }
  return { keys: links.map(a => a.dataset.xref), bad, loose };
}"""

HOST = '''<!doctype html><html><body style="margin:0;height:2400px"><div style="height:300px">host header</div>
<iframe id="f" src="%s" style="width:1100px;height:700px;border:0"></iframe><div style="height:1400px"></div></body></html>'''
async def framed(br, lines, d, cons):
    import tempfile, os
    h = tempfile.NamedTemporaryFile('w', suffix='.html', delete=False); h.write(HOST % URL); h.close()
    pg = await br.new_page(viewport={'width': 1280, 'height': 900}); await pg.goto('file://' + h.name); await pg.wait_for_timeout(1500)
    fr = pg.frame_locator('#f'); f = pg.frames[1]
    await f.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [lines, d, cons]); t0 = time.time(); await pg.wait_for_timeout(600)
    while time.time() - t0 < 30:
        s = await f.evaluate('window.__dio.state()')
        if not s['busy']: break
        await pg.wait_for_timeout(400)
    await pg.wait_for_timeout(500)
    snap = '''() => [scrollX, scrollY, document.documentElement.scrollTop, document.body.scrollTop, document.documentElement.scrollLeft]'''
    before = await pg.evaluate(snap); res = 'ok'
    k = await f.evaluate("document.querySelectorAll('#report a.xref').length")
    for i in range(k):
        await f.evaluate('i => document.querySelectorAll("#report a.xref")[i].click()', i); await pg.wait_for_timeout(1500)
        inner = await f.evaluate('''() => { const a = document.querySelector('.am-app'); return [scrollX, scrollY, document.documentElement.scrollTop, document.body.scrollTop, a ? a.scrollTop : 0, a ? a.scrollLeft : 0]; }''')
        after = await pg.evaluate(snap)
        if after != before or any(inner): res = f'link {i} moved the page: host {before} -> {after}, inside {inner}'; break
        vis = await f.evaluate('''i => { const a = document.querySelectorAll('#report a.xref')[i]; const t = document.querySelector(`#report [data-x~="${a.dataset.xref}"]`); const b = t.getBoundingClientRect(); return b.bottom > 0 && b.top < innerHeight; }''', i)
        if not vis: res = f'link {i}: target not in view'; break
    await pg.close(); os.unlink(h.name); return res

async def main():
    fails = 0
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await br.new_page(viewport={'width': 1280, 'height': 800}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1200)
        for lines, d, cons, need in CASES:
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [lines, d, cons])
            t0 = time.time(); await pg.wait_for_timeout(600)
            while time.time() - t0 < 30:
                s = await pg.evaluate('window.__dio.state()')
                if not s['busy']: break
                await pg.wait_for_timeout(400)
            await pg.wait_for_timeout(500)
            r = await pg.evaluate(CHECK)
            ok = not r['bad'] and not r['loose'] and all(k in r['keys'] for k in need)
            if ok and r['keys']:  # click the first link: its target must end up on screen and flash
                await pg.click('#report a.xref >> nth=0'); await pg.wait_for_timeout(900)
                vis = await pg.evaluate("""() => { const a = document.querySelector('#report a.xref'); const t = a && document.querySelector(`#report [data-x~="${a.dataset.xref}"]`);
                  if (!t) return 'no target'; const b = t.getBoundingClientRect(); return (b.bottom > 0 && b.top < innerHeight && t.classList.contains('xflash')) ? 'ok' : 'not shown'; }""")
                ok = ok and vis == 'ok'; r['click'] = vis
            if ok and r['keys']:  # framed in a host page, as on affinemess.com: clicking each link must move only the Analyzer's pane
                fr = await framed(br, lines, d, cons); r['framed'] = fr; ok = ok and fr == 'ok'
            fails += not ok
            print('ok  ' if ok else 'FAIL', ' ; '.join(lines), d, ','.join(cons), r)
        if errs: print('PAGE ERRORS', errs[:3]); fails += 1
        await br.close()
    print('all cross-references resolve' if not fails else f'{fails} failing'); sys.exit(1 if fails else 0)

asyncio.run(main())
