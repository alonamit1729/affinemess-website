# Flags mathematics written as plain text in what the page shows (Alon, 2026-12-06: every formula goes through
# LaTeX/KaTeX). Runs the benchmark problems and the Examples menu on the artifact build, opens About, and looks at
# every text node outside KaTeX output, code, inputs and buttons for Unicode math: super/subscripts, relation
# signs, radicals, or x^2-style powers.
#   python3 src/build.py && python3 tests/math_text_scan.py [--quick]   (exit 1 if anything is flagged)
import asyncio, json, os, re, sys
from playwright.async_api import async_playwright
here = os.path.dirname(os.path.abspath(__file__))
URL = os.environ.get('BENCH_URL', 'file://' + os.path.join(here, '..', 'build', 'index.html'))
KATEX = os.environ.get('KATEX_DIR', os.path.join(here, '..', '..', '..', 'quora', 'katex'))  # served in place of cdnjs
SCAN = r'''(() => {
  const RAW = /[²³⁴⁵⁶⁷⁸⁹⁰¹ⁿ₀₁₂₃₄₅₆₇₈₉≤≥≡≢≠√∑∏∞⌊⌋]|\b[a-zA-Z]\s?\^\s?[0-9a-z({]|\b\d+\^\d/;
  const skip = el => el.closest('.katex, .mv, code, pre, textarea, input, select, option, button, .am-btn, script, style, .bigeq, [data-raw-ok]');
  const out = new Set(), w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { const p = n.parentElement; if (!p || skip(p)) continue; const t = n.textContent; const m = RAW.exec(t); if (m) { const i = Math.max(0, m.index - 70); out.add((i ? '…' : '') + t.slice(i, m.index + 90).trim()); } }
  return [...out];
})()'''
async def settle(pg):
    for _ in range(60):
        await pg.wait_for_timeout(250); s = await pg.evaluate('window.__dio.state()')
        if not s['busy'] and not (s['t'] or '').startswith(('Searching', 'Solving', 'Analyzing')): return
async def main():
    cases = json.load(open(os.path.join(here, 'benchmark.json')))['cases']
    if '--quick' in sys.argv: cases = cases[::6]
    if '--regime' in sys.argv: cases = [c for c in cases if str(c['r']) in sys.argv[sys.argv.index('--regime') + 1].split(',')]
    hits = {}
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'), args=['--no-sandbox'])
        pg = await br.new_page()
        await pg.route('**/ajax/libs/KaTeX/0.16.11/**', lambda r: r.fulfill(path=os.path.join(KATEX, r.request.url.split('/KaTeX/0.16.11/')[1])))
        await pg.goto(URL); await pg.wait_for_timeout(1500)
        await pg.click('[data-am-about]'); await pg.wait_for_timeout(300)
        for t in await pg.evaluate(SCAN): hits.setdefault(t, 'About / page')
        await pg.keyboard.press('Escape')
        exs = await pg.evaluate('[...document.querySelectorAll("#examples option")].map(o => o.value).filter(Boolean)')
        for v in exs:
            await pg.select_option('#examples', v); await settle(pg)
            for t in await pg.evaluate(SCAN): hits.setdefault(t, 'example ' + v)
        for c in cases:
            await pg.evaluate(f"window.__dio.load({json.dumps(c['eq'])}, {json.dumps(c.get('d', 'Z'))}, {json.dumps(c.get('cons', []))})"); await settle(pg)
            for t in await pg.evaluate(SCAN): hits.setdefault(t, c['eq'][0])
        await br.close()
    for t, w in sorted(hits.items(), key=lambda x: x[1]): print(f'RAW  [{w}]  {t}')
    print(len(hits), 'text nodes with plain-text math'); sys.exit(1 if hits else 0)
asyncio.run(main())
