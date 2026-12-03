# Diophantine Analyzer: working notes

Source of the Diophantine Analyzer, a Claude artifact (claude.ai/artifact/WzG9t4ZVeRQUVnFyGM7j9A, slug
`f2d7c124-a4e4-4107-a7a5-0f688ce78a51`). It is **not** an affinemess.com applet yet: it uses the artifact
capabilities `sample` (Ask Claude) and `db` (the learned-facts log and cached Claude reports), which exist only
inside claude.ai. Nothing here is linked from the site.

The user types a polynomial equation or system and picks ℤ or ℚ. The page classifies it, checks congruences,
runs exact solvers where a complete method exists, searches otherwise, and can ask Claude (with page tools) to go
further. Every solution shown is re-verified with exact arithmetic.

## Layout

| Path | What |
|---|---|
| `src/engine.js` | `makeEngine()`: exact BigInt rationals and polynomials, parser, classifier, solvers, search. Pure; runs in node, in the page, and in the page's Web Worker. |
| `src/app.js` | Page logic: pipeline (`run`), quick solvers, rendering, plot (2D canvas, 3D three.js), Claude panel and tools, db log. |
| `src/app.html` | Template (affine·mess am-kit look, light only). `/*__ENGINE__*/` and `/*__APP__*/` are filled by the build. |
| `src/build.py` | `python3 src/build.py [out.html]` → `build/index.html` (git-ignored). Injects the newest `data/mordell*.json`. |
| `data/mordell1000.json` | Proven integral points, rank, torsion, generators of y² = x³ + k, 0 < \|k\| ≤ 1000 (Sage). |
| `sage/` | Scripts that made the table (`mordell_table.py`) and the resumable sharded version (`mordell_shard.py`). Need passagemath (pip: passagemath-schemes, -eclib, -pari). |
| `tests/` | `engine_test.js` (node, unit tests), `famous_test.js`, `eslp_test.js`, `binquad_crosscheck.js` (random binary quadratics vs brute force), `binquad_one.js` (inspect one), `ui_smoke.py` (Playwright). |

Publishing: build, then publish `build/index.html` to the artifact slug above (Claude's artifact tools,
`publish_files` with the live base version).

## Pipeline (app.js `run`)

1. Parse and normalize (clear denominators, record them as exclusions, divide out content, standard variable names
   shown as a visible step).
2. `classify`: families such as linear, binquad (with D), Pell, Mordell, genus 1, hyperelliptic, Thue, ternary
   quadratic, sums of squares, three cubes, Markov, Fermat and generalized Fermat, Nagell–Ljunggren,
   Bremner–Macleod, ESLP (equal sums of like powers). Plus `matchFamous` (catalog up to renaming, permutation,
   sign) and `splitBranches` (an equation that factors into linear factors splits a system into cases).
3. Quick solvers (main thread): Mordell table, univariate rational roots, linear over ℤ (Hermite), Pell ±1,
   Markov tree, two squares, case splits.
4. Worker jobs, each within the **Time limit** setting (5/15/60 s): congruences; the binary quadratic solver
   (`solveBinQuad`); bounded-region enumeration; then search (or ESLP meet-in-the-middle). A timeout names the step
   and offers a retry with 60 s.
5. Claude (on request): tools `verify_solution`, `search_solutions`, `check_modulus`, `check_identity`,
   `lookup_mordell`, `analyze_equations`, optional `run_sympy` (Pyodide).

## Binary quadratic solver (`solveBinQuad`, D = b² − 4ac)

- D < 0: bounded ellipse, exact enumeration (`ellipticQuadratic`).
- a = c = 0: (bx + e)(by + d) = de − bf, divisors or two lines.
- D = 0: u² = 2gy + K with u = 2ax + by + d; families polynomial in t from residues of u (minimal period).
- D square: (v − su)(v + su) = N, divisors; N = 0 gives two lines.
- D nonsquare: v² − Du² = N with v = Dy + g, N = g² − DK. LMM (Robertson's PQa) gives the fundamental
  solutions; exact modular square roots (Tonelli–Shanks, Hensel, 2-adic, primes dividing D); families are orbits
  under the smallest automorph η, (t + w√D)/2 with t² − Dw² = 4. Which powers give integers x, y: exact
  pattern over η-powers when the period is small, else prime by prime (CRT; primes dividing only D have period
  ≤ 2), then regroup by η. The unit's order mod |2aD| is computed exactly from the group order.
- Cross-checked against brute force on ~2000 random equations (`tests/binquad_crosscheck.js`, `FL=1` forces the
  prime-by-prime path).

## Decisions and preferences (from Alon)

- Pure polynomial equations only (no variable exponents, factorials, prime-restricted variables).
- Analysis runs on Enter/Analyze only. Search time is a user choice, applied to every solver.
- Infinite families: "Infinitely many; here are the first N by …" or "a few, not necessarily the smallest", plus
  a general solution that produces all.
- ± symmetry grouping; trivial rearrangement solutions hidden for symmetric equal-sums-of-powers.
- Elliptic curves: rank, generators, then integral points (Sage), not brute force.
- Named works link inline wherever they are named; refs are https only and verified.
- Credit solutions taken from tables; "Conrad I" for the Mordell card; Brudno sextic cites Alon's paper.
- Congruences card collapses when the equation was solved another way.
- Claude must use page tools for anything checkable; never "as I recall".

## Roadmap (agreed 2026-12-02)

1. Rational points on quadrics: Legendre / Hasse–Minkowski, find a point, parametrize (conics and higher).
2. Integer points on indefinite quadric surfaces (parametrize from a solution).
3. Mordell table to |k| ≤ 10⁴ (Sage job, `sage/mordell_shard.py`); later Thue cubics and quartic genus 1.
4. Linear over ℚ; linear with ≥ 0 constraints (Frobenius, counting).
5. Grow the famous-equation catalog toward 40–50.
6. Benchmark of ~100 equations across the regimes (single variable, linear, quadratic curves/surfaces/higher,
   cubic curves, other genus 1, del Pezzo, K3, sporadic), scored before and after each change.
