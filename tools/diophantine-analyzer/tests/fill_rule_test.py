# Alon's rule (2026-12-10, repeated 2026-12-15): white text on a black fill means a clickable action. A badge, tag or
# status label is never filled. This loads a few results and fails if anything with the ink fill is not clickable
# (a button, a link, a summary, or inside one). It also requires that the badges it is about were on the page.
# From the repo root: python3 tools/diophantine-analyzer/src/build.py --site; python3 -m http.server 8765 &; then
# python3 tools/diophantine-analyzer/tests/fill_rule_test.py
import asyncio, glob, os, sys
from playwright.async_api import async_playwright
SITE = os.environ.get('SITE', 'http://localhost:8765/diophantine-analyzer.html')
EXE = ([p for p in ['/usr/bin/google-chrome'] if os.path.exists(p)] + glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome'))[0]
CASES = ['y^2 = x^3 - 2', 'y^2 + y = x^3 - x', 'x^2 - 2y^2 = 1', 'x^3 + y^3 = 7', '3x + 5y = 1', 'x^2 + y^2 = 3']
JS = r"""() => {
  const ink = getComputedStyle(document.querySelector('.am-root') || document.body).getPropertyValue('--ink').trim();
  const probe = document.createElement('i'); probe.style.background = ink; document.body.appendChild(probe);
  const dark = getComputedStyle(probe).backgroundColor; probe.remove();
  const bad = [];
  for (const el of document.querySelectorAll('body *')) {
    const cs = getComputedStyle(el);
    if (cs.backgroundColor !== dark || !el.getClientRects().length) continue;
    if (el.closest('button, a[href], summary, input, select, label, [role=button], [onclick]')) continue;
    bad.push((el.className || el.tagName) + ': ' + el.textContent.trim().slice(0, 50));
  }
  return { dark, bad, strong: [...document.querySelectorAll('.badge.complete, .badge.ok')].map(e => e.textContent.trim()) };
}"""
async def main():
    fails, seen = 0, 0
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1440, 'height': 1000})).new_page()
        await pg.goto(SITE); await pg.wait_for_timeout(1500)
        for eq in CASES:
            await pg.fill('input.eq', eq); await pg.press('input.eq', 'Enter'); await pg.wait_for_timeout(int(os.environ.get('W', '6000')))
            for d in await pg.query_selector_all('#report details:not([open]) > summary'): await d.evaluate('e => e.parentElement.open = true')
            r = await pg.evaluate(JS); seen += len(r['strong'])
            if r['bad']: fails += 1
            print('ok  ' if not r['bad'] else 'FAIL', eq, '| badges:', r['strong'], '| filled, not clickable:', r['bad'])
        await b.close()
    if not seen: fails += 1; print('FAIL no .badge.complete / .badge.ok was shown: the cases no longer exercise the rule')
    print('fill rule:', 'all passed' if not fails else f'{fails} FAILED'); sys.exit(1 if fails else 0)
asyncio.run(main())
