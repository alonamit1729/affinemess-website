# UI regressions found by Dot (2026-12-06). Run on the built artifact page:
#   python3 src/build.py && python3 tests/ui_regress.py   [BENCH_URL=file://.../build/index.html]
# 1. (x^3-y^3+x*y-y)/z = 0, Primitive: the general solution lists the family (1,1,z) and the exceptions (0,0,+-1).
# 2. (x^3-y^3+x*y-2*x)/z = 0, Primitive: the family (2,2,z) needs z odd; no "all but finitely many" claim.
# 3. A proof card describes the analyzed problem: analyze x^2+y^2+z^2=0 with Positive, edit the equation and turn
#    Positive off without reanalyzing; the card must still say Positive and "none".
# 4. The help popovers: a verdict tag, the proof card, the domain and constraints each have one; it opens on click
#    (tap on a phone), closes on Escape, an outside click and a second click; its "More" opens the About glossary.
import asyncio, os, sys
from playwright.async_api import async_playwright
here = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('BENCH_URL', 'file://' + os.path.join(here, '..', 'build', 'index.html'))
fails = []
def check(ok, what):
    print(('ok  ' if ok else 'FAIL'), what)
    if not ok: fails.append(what)
async def settle(pg):
    for _ in range(80):
        await pg.wait_for_timeout(300); s = await pg.evaluate('window.__dio.state()')
        if not s['busy'] and not (s['t'] or '').startswith(('Searching', 'Solving', 'Analyzing')): return s
    return s
async def tips(pg, tag):
    isPop = 'document.querySelectorAll(".am-tip-pop").length'
    keys = await pg.evaluate('[...document.querySelectorAll(".am-tip")].map(b => b.dataset.tip)')
    for k in ['basis-verified', 'proof-card', 'domain', 'constraints']:
        check(k in keys, f'{tag}: ⓘ for {k}')
    for k in ['domain', 'proof-card']:
        b = pg.locator(f'.am-tip[data-tip="{k}"]').first
        await b.scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
        await (b.tap() if tag == 'phone' else b.click()); await pg.wait_for_timeout(150)
        check(await pg.evaluate(isPop) == 1, f'{tag}: {k} opens')
        inside = await pg.evaluate('(() => { const r = document.querySelector(".am-tip-pop").getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight; })()')
        check(inside, f'{tag}: {k} popover inside the window')
        await pg.keyboard.press('Escape'); await pg.wait_for_timeout(100)
        check(await pg.evaluate(isPop) == 0, f'{tag}: Escape closes {k}')
        check(not await pg.evaluate('document.getElementById("am-about").classList.contains("open")'), f'{tag}: Escape left About shut')
        await (b.tap() if tag == 'phone' else b.click()); await pg.wait_for_timeout(100)
        await (b.tap() if tag == 'phone' else b.click()); await pg.wait_for_timeout(100)
        check(await pg.evaluate(isPop) == 0, f'{tag}: second click closes {k}')
        await (b.tap() if tag == 'phone' else b.click()); await pg.wait_for_timeout(100)
        await pg.mouse.click(5, 300) if tag != 'phone' else await pg.touchscreen.tap(5, 300)
        await pg.wait_for_timeout(100)
        check(await pg.evaluate(isPop) == 0, f'{tag}: outside click closes {k}')
    b = pg.locator('.am-tip[data-tip="constraints"]').first
    await b.scroll_into_view_if_needed(); await pg.wait_for_timeout(300)
    await (b.tap() if tag == 'phone' else b.click()); await pg.wait_for_timeout(150)
    await pg.click('.am-tip-pop .am-tip-more'); await pg.wait_for_timeout(600)
    check(await pg.evaluate('document.getElementById("am-about").classList.contains("open") && document.getElementById("g-constraints") !== null'), f'{tag}: More opens the glossary in About')
    more = await pg.evaluate('[...document.querySelectorAll("#glossary dt")].every(dt => { const k = dt.id.slice(2), dd = dt.nextElementSibling; return dd.innerText.length > 1.5 * (window.amTipContent(k).html.replace(/<[^>]+>/g, "").length); })')
    check(more, f'{tag}: every About glossary entry says more than its popover')
    await pg.keyboard.press('Escape'); await pg.wait_for_timeout(400)
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        pg = await br.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1500)
        await pg.evaluate("window.__dio.load(['(x^3-y^3+x*y-y)/z=0'], 'Z', ['primitive'])"); s = await settle(pg)
        txt = await pg.evaluate("document.querySelector('#report').innerText")
        check('(1, 1)' in s['t'] and '(0, 0, 1)' in s['t'] and '(0, 0, -1)' in s['t'], 'verdict names the family (1,1,z) and the exceptions (0,0,±1): ' + s['t'])
        check('(0, 0)' in txt and 'gcd 1 forces' in txt and 'is free' in txt, 'solutions list explains the free variable and the exceptions')
        await pg.evaluate("window.__dio.load(['(x^3-y^3+x*y-2*x)/z=0'], 'Z', ['primitive'])"); s = await settle(pg)
        txt = await pg.evaluate("document.querySelector('#checks').innerText")
        check('coprime to 2' in s['t'], '(2,2,z) branch needs z odd: ' + s['t'])
        check('all but finitely many' not in txt, 'no "all but finitely many" under Primitive')
        await pg.evaluate("window.__dio.load(['x^2+y^2+z^2=0'], 'Z', ['positive'])"); s = await settle(pg)
        check(s['b'] == 'none', 'x^2+y^2+z^2=0, positive: none')
        await pg.fill('#rows input.eq', 'x^2+y^2+z^2=1'); await pg.dispatch_event('#rows input.eq', 'input')
        await pg.click('#chips [data-c="positive"]'); await pg.wait_for_timeout(300)
        check(await pg.get_attribute('#chips [data-c="positive"]', 'aria-pressed') == 'false', 'Positive turned off without reanalyzing')
        card = await pg.evaluate('window.__dio.card()')
        check(card['problem']['constraints'] == ['positive'] and card['verdict']['kind'] == 'none' and card['problem']['input'] == ['x^2+y^2+z^2=0'], 'card keeps the analyzed snapshot: ' + str(card['problem']['constraints']) + ' ' + card['verdict']['kind'] + ' ' + str(card['problem']['input']))
        import jsonschema, json as _j
        V = jsonschema.Draft202012Validator(_j.load(open(os.path.join(here, '..', 'replay', 'proof-card.schema.json'))))
        for eqs, d, cs in [(['x^2+y^2+z^2=0'], 'Z', ['positive']), (['y^3+x*y=x^4+x+2'], 'Z', []), (['y^3+x*y-y=x^4+4'], 'Z', []), (['x^3+y^3+z^3=5'], 'Z', []), (['y^2=x^3-2'], 'Q', []), (['x^4-y^3=17'], 'Z', []), (['x^2+y^2+z^2=0'], 'Z', ['positive'])]:
            await pg.evaluate(f"window.__dio.load({_j.dumps(eqs)}, '{d}', {_j.dumps(cs)})"); await settle(pg)
            c = await pg.evaluate('window.__dio.card()'); e = list(V.iter_errors(c)) if c else ['no card']
            check(not e and c['schema_version'] == '1.9', f'card for {eqs[0]} over {d} matches the schema ' + str([getattr(x, 'message', x) for x in e[:2]]))
        import subprocess, tempfile  # congruent numbers: the card's claim validates and replays (triangle, Tunnell, Selmer rank)
        for eqs, d, want in [(['a^2+b^2=c^2', 'ab=314'], 'Q', 'verified'), (['a^2+b^2=c^2', 'ab=34'], 'Q', 'cited'), (['y^2=x^3-x'], 'Q', 'cited'), (['a^2+b^2=c^2', 'ab=200010'], 'Q', 'conditional')]:  # 100005: no triangle found at run time. It was 137 (ab=274) until 2026-12-12, when run-time ranks and Heegner points began to find that triangle.
            await pg.evaluate(f"window.__dio.load({_j.dumps(eqs)}, '{d}', [])"); s = await settle(pg)
            c = await pg.evaluate('window.__dio.card()'); e = list(V.iter_errors(c)) if c else ['no card']
            cl = [x for x in (c or {}).get('claims', []) if x['kind'] == 'congruent-number']
            check(not e and cl and c['verdict']['basis'] == want, f"congruent card for {' ; '.join(eqs)}: basis {c and c['verdict']['basis']} (want {want}), schema errors {[getattr(x, 'message', x) for x in e[:2]]}")
            if want == 'conditional': check((lambda x: 'CONDITIONAL' in x.upper() and 'Birch–Swinnerton-Dyer' in x)(await pg.evaluate("document.querySelector('#rests').innerText")), 'What this rests on says the answer is conditional on BSD')
            with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f: _j.dump(c, f)
            r = subprocess.run([sys.executable, os.path.join(here, '..', 'replay', 'replay_card.py'), f.name], capture_output=True, text=True)
            check(r.returncode in (0, 2) and 'Tunnell' in r.stdout, f"replay of the congruent card for {' ; '.join(eqs)}: " + (r.stdout + r.stderr)[-300:])
        await pg.evaluate("window.__dio.load(['x^2+y^2+z^2=0'], 'Z', ['positive'])"); await settle(pg)
        await tips(pg, 'desktop')
        check(not errs, 'no page errors ' + str(errs[:3]))
        ph = await br.new_page(viewport={'width': 390, 'height': 844}, is_mobile=True, has_touch=True)
        ph.on('pageerror', lambda e: errs.append(str(e)))
        await ph.goto(URL); await ph.wait_for_timeout(1500)
        await ph.evaluate("window.__dio.load(['x^2+y^2+z^2=0'], 'Z', ['positive'])"); await settle(ph)
        await tips(ph, 'phone')
        check(await ph.evaluate('document.documentElement.scrollWidth <= innerWidth'), 'phone: no horizontal scroll')
        check(not errs, 'no page errors on the phone ' + str(errs[:3]))
        await br.close()
asyncio.run(main())
print('FAILED' if fails else 'all passed'); sys.exit(1 if fails else 0)
