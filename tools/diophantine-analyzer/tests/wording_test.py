# Alon (2026-12-07): the reader should meet "the Analyzer", never "this page", "the page" or "proven here".
# Static scan of everything that produces user-facing text; exit 1 on any hit outside the short list of
# code comments and instructions that must name the page itself.
import os, re, sys
here = os.path.dirname(os.path.abspath(__file__)); root = os.path.join(here, '..')
FILES = ['src/app.js', 'src/engine.js', 'src/app.html', 'replay/replay_card.py', 'tests/bench_dash.py']
ALLOW = ['(never "the page")', 'the Claude version of the page', 'link to the page', 'formula on the page is set',
         'whatever the page allows', "the page's own pipeline", 'the page sets window.amTipContent',
         'reload the page',
         'Libraries loaded by this page keep their own licenses', 'Libraries the page loads keep their own licenses']  # the Build stamp's tooltip: an instruction about the browser, where "the Analyzer" would be wrong;
# the last two are the site-wide license notice written by tools/license/stamp.py
BAD = re.compile(r'(?i)\bthis page\b|\bthe page\b|proven here|verified here')
bad = 0
for f in FILES:
    for i, line in enumerate(open(os.path.join(root, f), encoding='utf-8'), 1):
        clean = line
        for a in ALLOW: clean = clean.replace(a, '')
        for m in BAD.finditer(clean):
            bad += 1; print(f'FAIL {f}:{i}: …{clean[max(0, m.start() - 60):m.end() + 40].strip()}…')
print('FAILED' if bad else 'ok   no "this page" / "the page" / "proven here" in user-facing text'); sys.exit(1 if bad else 0)
