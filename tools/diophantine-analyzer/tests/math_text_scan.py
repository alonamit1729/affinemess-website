# Flags mathematics written as plain text in what the page shows (Alon, 2026-12-06: every formula goes through
# LaTeX/KaTeX). Runs the benchmark problems and the Examples (the drawer and each example) on the artifact build, opens About, and looks at
# every text node outside KaTeX output, code, inputs and buttons for Unicode math: super/subscripts, relation
# signs, radicals, or x^2-style powers. Also flags $...$ TeX that was shown with its dollar signs instead of typeset
# (prose rendered without the $-aware renderer, e.g. a Compute elsewhere blurb), and KaTeX radicals whose SVG path
# was broken by a <br> (a raw newline in KaTeX output turned into a line break by the prose renderer).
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
  const DOLLAR = /\$(?=[A-Za-z\\{(0-9^_])|(?<=[A-Za-z0-9}^_)])\$/;
  const isK = el => el && el.nodeType === 1 && (el.classList.contains('katex') || el.classList.contains('mv') || !!el.querySelector('.katex'));
  for (let n; (n = w.nextNode());) { const p = n.parentElement; if (!p || skip(p)) continue; const t = n.textContent; const m = RAW.exec(t); if (m) { const i = Math.max(0, m.index - 70); out.add((i ? '…' : '') + t.slice(i, m.index + 90).trim()); }
    const d = DOLLAR.exec(t) || (/\$\s*$/.test(t) && isK(n.nextSibling) ? { index: t.lastIndexOf('$') } : null) || (/^\s*\$/.test(t) && isK(n.previousSibling) ? { index: t.indexOf('$') } : null);
    if (d) { const i = Math.max(0, d.index - 70); out.add('LITERAL $: ' + (i ? '…' : '') + t.slice(i, d.index + 90).trim()); } }
  document.querySelectorAll('.katex svg path').forEach(pa => { if (/</.test(pa.getAttribute('d') || '')) out.add('BROKEN SVG in KaTeX: ' + (pa.closest('.katex').textContent || '').slice(0, 80)); });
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
        await pg.click('#exBtn'); await pg.wait_for_timeout(400)  # the Examples drawer: its cards (buttons) are scanned too
        for t in await pg.evaluate(SCAN.replace("button, .am-btn, ", ".am-btn, ")): hits.setdefault(t, 'Examples drawer')
        await pg.keyboard.press('Escape')
        for i in range(await pg.evaluate('window.__dio.examples().length')):
            await pg.evaluate(f'window.__dio.example({i})'); await settle(pg)
            for t in await pg.evaluate(SCAN): hits.setdefault(t, f'example {i}')
        for c in cases:
            await pg.evaluate(f"window.__dio.load({json.dumps(c['eq'])}, {json.dumps(c.get('d', 'Z'))}, {json.dumps(c.get('cons', []))})"); await settle(pg)
            for t in await pg.evaluate(SCAN): hits.setdefault(t, c['eq'][0])
        await br.close()
    for t, w in sorted(hits.items(), key=lambda x: x[1]): print(f'RAW  [{w}]  {t}')
    print(len(hits), 'text nodes with plain-text math'); sys.exit(1 if hits else 0)
asyncio.run(main())
