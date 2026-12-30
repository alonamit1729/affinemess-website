# Orbit Explorer regression suite

About 180 cases whose behaviour is known mathematically, run against the real `orbit-explorer.html` in headless
Chromium. The list, with the mathematics behind each expectation, is in [CASES.md](CASES.md).

```
node tools/orbit-explorer/tests/run.mjs                  # all cases, ~15 s
node tools/orbit-explorer/tests/run.mjs --only Q          # a group (Examples, [a,b], R, Z, Z/n, Q, C) or an id substring
node tools/orbit-explorer/tests/run.mjs --only ex-tent --verbose   # print what the tool returned
node tools/orbit-explorer/tests/list.mjs                 # regenerate CASES.md after editing cases.mjs
```

Needs Node and Playwright with Chromium (`npm i -g playwright && npx playwright install chromium`, or any setup where
`require('playwright')` works). The page is served from the repo by the harness; the CDN is blocked, so KaTeX comes
from the local copy.

- `cases.mjs`: the cases. Each has the input (written exactly like an entry of the applet's Examples menu), `math`
  (why the answer is what it is), `basis` (`proved` or `numerical`), `diagram` (what the picture should show) and
  checks. The check vocabulary is at the top of the file.
- `run.mjs`: runs them and prints PASS, FAIL, XFAIL (a `knownBug` that still fails) or XPASS (a known bug that now
  passes: delete its `knownBug` note). `GAP` lines are things that are true but the tool is not designed to show yet.
  It also checks that every entry of the Examples menu has a case that loads exactly that entry.
- Cases in the group `Engine` call one `DynEngine` function directly (`unit: { fn, src, n }`), without the UI, for bugs
  that are clearest at the level of the exact arithmetic (such as `sqrt(0)` read as 1).
- Every case with a diagram also checks that it has no edge crossings (`crossings`, default 0). The harness counts
  them from the laid-out positions alone: arrows as segments (a dashed arrow the layout routed round the outside as its polyline), rings as circles between their points, a fixed point's
  loop as a small circle.
- `harness.mjs`: serves the repo, opens the applet, and loads a case through `window.OrbitExplorerTest`, a three-line
  hook at the end of the applet's script (`run(example)` resolves with the computed result).

Expected numbers were derived independently of the applet: exact real-root counts of $f^n(x) - x$ over $\mathbb{Q}$
by Sturm sequences (SymPy), conjugacies to model maps (tent, Chebyshev, $z^d$), Möbius inversion of $d^n$, and brute
force over $\mathbb{Z}/n$ and over the starting windows on $\mathbb{Z}$ and $\mathbb{Q}$.
