# lib/: code shared by several applets

One copy of each shared engine, served from affinemess.com like everything else, so applets never carry their
own versions of it.

| File | What | Used by |
|---|---|---|
| `algebraic.js` | Exact real algebraic numbers: BigInt rationals and integer polynomials, resultants, Sturm sequences, factoring over Q (Zassenhaus), and the type `AlgebraicReal` (minimal polynomial + isolating interval) with `+ − × ÷`, integer and rational powers, real roots, `cosPi`/`sinPi`, comparison, and `integerPowers` (which powers x^n are integers). | `fractional-powers.html`, `orbit-explorer.html` (checks: `node tools/orbit-explorer/tests/run.mjs`) |

## Using `algebraic.js`

In a page in the repo root:

```html
<script src="lib/algebraic.js?v=2026-12-12a"></script>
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

## Not here (yet)

The Diophantine Analyzer (`tools/diophantine-analyzer/src/engine.js`) still has its own rational and polynomial code,
which `algebraic.js` grew from. The Orbit Explorer uses `algebraic.js` for cycles of polynomials over Q (least-period
polynomials, factoring, Sturm isolation: `zFromQ`, `zSquarefree`, `zGcd`, `zDivExact`, `zSignAt`, `sturmSeq`,
`sturmCount`, `factor`, `withLimits`, `LimitError`), but keeps its own rationals and rational-coefficient polynomials
for evaluating maps and for its continuity proofs. Until those are merged, fix a bug in shared logic in every copy.
