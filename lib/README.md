# lib/: code shared by several applets

One copy of each shared engine, served from affinemess.com like everything else, so applets never carry their
own versions of it.

| File | What | Used by |
|---|---|---|
| `algebraic.js` | Exact real algebraic numbers: BigInt rationals and integer polynomials, resultants, Sturm sequences, factoring over Q (Zassenhaus), and the type `AlgebraicReal` (minimal polynomial + isolating interval) with `+ − × ÷`, integer and rational powers, real roots, `cosPi`/`sinPi`, comparison, and `integerPowers` (which powers x^n are integers). Also `integerRoots` and `rationalRoots` of an integer polynomial: exact, by p-adic lifting, with no factoring and no degree limit. | `fractional-powers.html`, `orbit-explorer.html` (checks: `node tools/orbit-explorer/tests/run.mjs`), the Diophantine Analyzer (built in, see below) |
| `references.js` | Shared registry (`REFS`) and automatic linking of registered phrases, once per prose block and destination; explicit links take precedence. The Fixed Distances build runs a **heuristic** name lint (`tools/fixed-distances/check_references.py`) over catalog prose and both About templates. This is not exhaustive discovery or validation of citations, targets, or every dynamic browser string. Add sources only after checking their identity and version. | `fixed-distances.html`, `construction-tool.html` |
| `record.js` | Record mode: microphone plus a time-stamped log of the applet's state changes, saved as one zip per take (audio + `log.json`, format `am-record/1`), with a Replay check. Hidden: the panel appears only in a browser that holds Alon's key (`?record=<key>` once; `?record=off` forgets it), never when framed. An applet calls `AMRecord.attach({app, getState, applyState})` and `AMRecord.changed(src)`. Lessons replay the log through the applet's `?embed` mode. | `tangent-sums.html` |

## Using `algebraic.js`

In a page in the repo root:

```html
<script src="lib/algebraic.js?v=2026-12-13a"></script>
<script>
  const x = Algebraic.parse('cbrt(2+sqrt(5)) + cbrt(2-sqrt(5))');      // or build with fromRational, add, mul, root, ...
  x.isRational();               // true: it is 1
  const y = Algebraic.parse('sqrt(2)+sqrt(8)');
  Algebraic.zStr(y.minimalPolynomial());   // "x^2 - 18"
  y.integerPowers(4);           // [1n, null, 18n, null, 324n]
</script>
```

From a page deeper in the tree use a relative path (`../../lib/algebraic.js`). In Node: `require('./lib/algebraic.js')`.
In a Web Worker: `importScripts('…/lib/algebraic.js')`. It has no dependencies and no DOM.

- **Limits.** Every operation runs under limits (degree 96, coefficient size, recombination trials, and an optional
  deadline). Past one it throws `Algebraic.LimitError`; show that as "unresolved", never as an answer. Set them
  per call: `Algebraic.withLimits({ timeMs: 2000, maxDegree: 64 }, () => …)`.
- **Exact, or an error.** Nothing is decided in floating point. `toDecimal` and `approx` are for display only.
- **Domain.** An even root of a negative number, or division by zero, throws `RangeError`.

## Changing a shared file

Every applet that loads it changes with it, on the next page load. So:

1. Keep the API backward compatible; add, don't rename. If something must change, update every user in the
   same commit (the table above lists them; `grep -rl "lib/algebraic.js" --include=*.html .` finds them).
2. Run `node lib/tests/algebraic_test.js` and the checks of every applet that uses it.
3. Bump `VERSION` in the file and the `?v=` in every page that loads it, so browsers don't keep an old copy
   (the site viewer cache-busts the applet's page, not the scripts it loads).

## The Diophantine Analyzer builds the file in

The Analyzer (`tools/diophantine-analyzer/`) does not load `algebraic.js` with a `<script src>`: its build
(`src/build.py`) pastes the file into the page, because its engine also runs inside Web Workers and its claude.ai
artifact has to be a single file. There is still one source, this folder. Since 2026-12-13 the Analyzer takes from it
its rational arithmetic, resultants, squarefree test, exact integer and rational roots, and factoring over Q
(`engine.js`, the `ALG` object).

So a change here reaches the Analyzer only at its next build, and that is on purpose: every Analyzer change has to
pass its tests and its benchmark first. If you change `algebraic.js` for another applet, you don't have to rebuild
the Analyzer; `tools/diophantine-analyzer/tests/lib_sync_test.py` reports that its copy is older, and the next
Analyzer session rebuilds after running `tests/shared_engine_test.js` and the benchmark.

## Not here (yet)

The Analyzer keeps what is not algebraic-number arithmetic: integer factoring and primality, multivariate
polynomials, quadratic-field descents, elliptic curves. The Orbit Explorer uses `algebraic.js` for cycles of polynomials over Q (least-period
polynomials, factoring, Sturm isolation: `zFromQ`, `zSquarefree`, `zGcd`, `zDivExact`, `zSignAt`, `sturmSeq`,
`sturmCount`, `factor`, `withLimits`, `LimitError`), but keeps its own rationals and rational-coefficient polynomials
for evaluating maps and for its continuity proofs. Until those are merged, fix a bug in shared logic in every copy.
