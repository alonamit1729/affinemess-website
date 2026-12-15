# Links to a problem (2026-12-15): #eq=y^2=x^3-5&over=Z on affinemess.com, #q-<hex> inside claude.ai; both pages read both.
# From the repo root: python3 -m http.server 8765 &, build both pages (src/build.py and src/build.py --site), then
# python3 tools/diophantine-analyzer/tests/link_test.py
import asyncio, sys
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
ART = 'http://localhost:8765/tools/diophantine-analyzer/build/index.html'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
async def settle(pg, ms=20000):
    await pg.wait_for_function('() => window.__dio && !!window.__dio.state().b && !window.__dio.state().busy', timeout=ms)
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}); errs = []
        await ctx.grant_permissions(['clipboard-read', 'clipboard-write'])
        L = 'window.__dio.link'
        for name, url in [('site', SITE), ('artifact', ART)]:
            pg = await ctx.new_page(); pg.on('pageerror', lambda e: errs.append(str(e)))
            # 1. a typed link loads equations, domain and constraints, and the answer appears
            await pg.goto(url + '#eq=x^2+y^2=z^2&with=positive,primitive&over=Z'); await settle(pg)
            vals = [await x.input_value() for x in await pg.query_selector_all('input.eq')]
            st = await pg.evaluate('() => ({ d: document.querySelector("#problem .dom").textContent, c: [...document.querySelectorAll("#problem .readas li")].map(x => x.textContent).join("|") })')
            ok(vals == ['x^2+y^2=z^2'], f'{name}: link fills the equation {vals}')
            ok('integer' in st['d'].lower() and 'positive' in st['c'].lower(), f'{name}: domain and constraints applied')
            ok(await pg.evaluate('() => !!window.__dio.state().b'), f'{name}: the problem was analyzed')
            # 2. the address bar holds the link after a new analysis; no history entry is added
            n0 = await pg.evaluate('() => history.length')
            await pg.fill('input.eq', 'y^2 = x^3 - 2'); await pg.press('input.eq', 'Enter'); await pg.wait_for_timeout(800); await settle(pg)
            ok(await pg.evaluate('() => location.hash') == '#eq=y^2=x^3-2&with=positive,primitive&over=Z', f'{name}: address bar follows the analysis ' + await pg.evaluate('() => location.hash'))
            ok(await pg.evaluate('() => history.length') == n0, f'{name}: no history entry added')
            # 3. Copy link: the offer shows the address and copies it; it names the analyzed problem, not an unsubmitted edit
            await pg.fill('input.eq', 'x = 1')
            shown = await pg.inner_text('#shareLink')
            ok(shown == 'https://affinemess.com/diophantine-analyzer.html#eq=y^2=x^3-2&with=positive,primitive&over=Z', f'{name}: link shown {shown}')
            await pg.click('#copyLink'); await pg.wait_for_timeout(300)
            ok(await pg.evaluate('() => navigator.clipboard.readText()') == shown, f'{name}: Copy link copies it')
            ok((await pg.inner_text('#copyLink')).lower() == 'copied', f'{name}: button says Copied')
            # 4. a link pasted into the open tab (hash change only) loads too; rationals
            await pg.evaluate('() => { location.hash = "#eq=x^4+y^4=17&over=Q"; }'); await pg.wait_for_timeout(600); await settle(pg, 60000)
            ok('rational' in (await pg.inner_text('#problem .dom')).lower(), f'{name}: hash change loads the problem over Q')
            # 5. the old #q- form still opens
            hx = await pg.evaluate('() => window.__dio.handoff.encodeProblem({ l: ["x^2 - 2y^2 = 1"], d: "Z", c: ["positive"] })')
            pg2 = await ctx.new_page(); await pg2.goto(url + '#' + hx); await settle(pg2)
            ok([await x.input_value() for x in await pg2.query_selector_all('input.eq')] == ['x^2 - 2y^2 = 1'], f'{name}: #q- link still loads')
            await pg2.close()
            if name == 'site':
                # 6. every example round-trips: same rows after parsing, same domain and constraints
                bad = await pg.evaluate(f'''() => window.__dio.examples().map(x => {{ const s = {{ l: x.e, d: x.d, c: x.c }}, h = {L}.linkHash(s), r = h && {L}.parseLink('#' + h);
                    const same = r && r.d === s.d && JSON.stringify(r.c) === JSON.stringify(s.c) && r.l.length === s.l.length && r.l.every((t, i) => {{ const A = window.__dio.link.parse(t), B = window.__dio.link.parse(s.l[i]); return A.ok === B.ok && A.latex === B.latex; }});
                    return same && /[A-Za-z0-9]$/.test(h) && !/[\\s"<>`]/.test(h) ? null : x.t + ' ' + h; }}).filter(Boolean)''')
                ok(not bad, 'all examples round-trip through the link ' + str(bad[:3]))
                for h, why in [('#eq=', 'empty equation'), ('#eq=x=1&over=R', 'unknown domain'), ('#eq=x=1&with=bogus', 'unknown constraint'), ('#eq=x=1&foo=2', 'unknown key'), ('#eq=x%ZZ=1', 'bad escape'), ('#examples', 'another hash')]:
                    ok(await pg.evaluate(f'(h) => {L}.parseLink(h)', h) is None, 'rejects ' + why)
                ok(await pg.evaluate(f'() => {L}.parseLink("#eq=2 x = 4")') == {'l': ['2 x = 4'], 'd': 'Z', 'c': []}, 'over= may be left out; a hand-typed space is kept')
                ok(await pg.evaluate(f'() => {L}.linkHash({{ l: ["2 x + 3 y = 100%"], d: "Q", c: [] }})') == 'eq=2%20x+3%20y=100%25&over=Q', 'inner spaces and % are escaped')
                big = ['x%d + y = %d' % (i, i) for i in range(400)]
                ok(await pg.evaluate(f'(l) => {L}.linkHash({{ l, d: "Z", c: [] }})', big) is None, 'a problem too long for an address gets no link')
                await pg.evaluate('(l) => window.__dio.load(l, "Z", [])', big); await pg.wait_for_timeout(4000)
                ok(await pg.query_selector('#copyLink') is None and 'too long' in await pg.inner_text('[data-x="link"]'), 'too long: no button, and the offer says why')
                # 7. framed (as on the homepage): the address of the frame is left alone
                await pg.set_content(f'<iframe src="{SITE}#eq=x^2-2y^2=1" style="width:1200px;height:800px"></iframe>'); await pg.wait_for_timeout(2500)
                fr = pg.frames[1]; n1 = await pg.evaluate('() => history.length')
                await fr.fill('input.eq', 'x^2 - 3y^2 = 1'); await fr.press('input.eq', 'Enter'); await pg.wait_for_timeout(1500)
                ok(await fr.evaluate('() => location.hash') == '#eq=x^2-2y^2=1' and await pg.evaluate('() => history.length') == n1, 'framed: hash untouched, history unchanged')
                ok('x^2-3y^2=1' in await fr.inner_text('#shareLink'), 'framed: Copy link still offers the standalone address')
            await pg.close()
        # inside claude.ai (window.claude exists) the link is to the Analyzer's page there, in the #q- form it needs
        pg = await ctx.new_page(); await pg.add_init_script('window.claude = { use: async () => ({}) }')
        await pg.goto(ART + '#eq=x^2-2y^2=1&over=Z'); await pg.wait_for_timeout(2500)
        shown = await pg.inner_text('#shareLink')
        back = await pg.evaluate('(u) => window.__dio.link.readLink("#" + u.split("#")[1])', shown)
        ok(shown.startswith('https://claude.ai/artifact/') and back == {'l': ['x^2-2y^2=1'], 'd': 'Z', 'c': []}, 'in Claude: link goes to the Claude page ' + shown[:60])
        ok('#' + shown.split('#')[1] == await pg.evaluate('() => location.hash'), 'in Claude: the frame carries the same #q- name (claude.ai puts it in its Share link)')
        await pg.close()
        # #examples and #about still open their drawers, and survive the first automatic analysis
        pg = await ctx.new_page(); await pg.goto(SITE + '#examples'); await settle(pg)
        ok(await pg.evaluate('() => location.hash') == '#examples', '#examples kept on load')
        ok(not errs, 'no page errors ' + str(errs[:2]))
        await b.close()
asyncio.run(main())
print('ALL OK' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
