# Diophantine Analyzer: working notes

Source of the Diophantine Analyzer. Two builds come from the same `src/`:

- **Claude artifact** (claude.ai/artifact/WzG9t4ZVeRQUVnFyGM7j9A, slug `f2d7c124-a4e4-4107-a7a5-0f688ce78a51`):
  `python3 src/build.py` → `build/index.html`, Mordell table inlined. Uses the artifact capabilities `sample`
  (Ask Claude) and `db` (the shared log and cached Claude reports), which exist only inside claude.ai.
- **affinemess.com applet** (since 2026-12-05): `python3 src/build.py --site` → `<repo>/diophantine-analyzer.html`,
  homepage card in `src/master.html` (slug `diophantine-analyzer`). With no `window.claude` the page (`IN_CLAUDE`
  false) hides the Ask Claude panel, the Log button and pane, and the `data-claude-only` parts of About; the
  "Disagree" card becomes "Know a solution it missed?" (checked exactly, kept for the visit in `S.kb`). The Mordell
  table is fetched at load time from `data/mordell10000.json.gz` (`MT_URL`, DecompressionStream) instead of being
  inlined, so the page stays ~440 KB; a Mordell equation analyzed before it arrives is re-run. KaTeX loads from
  `quora/katex/` first, then cdnjs. Rebuild the site page whenever `src/` changes, and commit it with them.

The user types a polynomial equation or system and picks ℤ or ℚ. The page classifies it, checks congruences,
runs exact solvers where a complete method exists, searches otherwise, and can ask Claude (with page tools) to go
further. Every solution shown is re-verified with exact arithmetic.

## Layout

| Path | What |
|---|---|
| `src/engine.js` | `makeEngine()`: parser, classifier, solvers, search. Pure; runs in node, in the page, and in the page's Web Worker. Its exact rationals, resultants, integer/rational roots and factoring over Q are the site's shared engine `lib/algebraic.js`, pasted in by `build.py` (see "The shared exact engine"). |
| `src/app.js` | Page logic: pipeline (`run`), quick solvers, rendering, plot (2D canvas, 3D three.js), Claude panel and tools, db log. |
| `src/app.html` | Template (affine·mess am-kit look, light only). `/*__ENGINE__*/` and `/*__APP__*/` are filled by the build. |
| `src/build.py` | `python3 src/build.py [out.html]` → `build/index.html` (git-ignored). Injects the newest `data/mordell*.json`. |
| `data/mordell10000.json.gz` | Proven integral points, rank, torsion, generators of y² = x³ + k, 0 < \|k\| ≤ 10⁴ (Sage), except the curves listed under `fails` (rank not settled in time; the page falls back to search and cites Bennett–Ghadermarzi). Checked 2026-12-02 against von Känel–Matschke: ranks and integral points agree on every curve in both; brute force to \|x\| ≤ 10⁵ finds nothing missing. |
| `data/lvalue-cert-mordell.json.gz` | L-value certificates for the 2,966 table rows whose rank rests on Gross–Zagier–Kolyvagin: `{k: [conductor, root number, terms summed, certified lower bound for \|L(E,1)\| or \|L'(E,1)\|]}`. A record, not loaded by the Analyzer. See "Mordell table audit". |
| `data/ec/` | The small curve table (Cremona's tables, conductor below 10000): see "Curve database". The full one is the repo `affinemess-ecdata`. |
| `data/mordell-ext/NN.json.gz` | Extension of the table to \|k\| ≤ 150,000: shard NN (00 to 13) holds 10⁴(NN+1) < \|k\| ≤ 10⁴(NN+2), same fields plus `fails`. Loaded on first use (`mtGet`): fetched on the site, inlined without generators in the artifact. See "Mordell table extension". |
| `sage/` | Scripts that made the table: `mordell_table.py` (|k| ≤ 1000), `mordell_shard.py` (resumable shards), `mordell_retry.py` (curves where mwrank/ellrank failed: analytic rank 0/1 via Gross–Zagier–Kolyvagin, generator from ellrank or a Heegner point, per-curve time cap), `merge_compare.py` (merge, compare with v K–M). Need passagemath (pip: passagemath-schemes, -eclib, -pari). |
| `tests/` | `engine_test.js` (node, unit tests), `cubic_test.js` (plane cubics vs LMFDB), `famous_test.js`, `eslp_test.js`, `binquad_crosscheck.js` (random binary quadratics vs brute force), `binquad_one.js` (inspect one), `ui_smoke.py` (Playwright). |

Publishing: build, then publish `build/index.html` to the artifact slug above (Claude's artifact tools,
`publish_files` with the live base version; the curve table's files go along as `ec/<name>`, see "Curve database").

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

## Launch on affinemess.com: plan for Sage (agreed 2026-12-02)

Outside claude.ai the page is not sandboxed, so it can embed a SageMathCell cell (official
`embedded_sagecell.js`) and read the cell's output from the page, removing the copy-paste step. Use it only on a
user's click ("Run in Sage"), one curve or equation at a time: elliptic curves beyond the table (and the unsettled
k), cubic Thue equations, quartic genus 1, wherever `codeFor` already writes Sage code. Verify every returned point
as with paste-back, and save results to the log so later visitors get them without Sage. Never auto-run per
analysis or in bulk: SageMathCell is a free best-effort service. (As built, 2026-12-09: the page speaks the embedded
cell's own protocol, `/kernel` plus SockJS, without loading the 1 MB embed script; `/service` has no CORS. See
"Run in Sage" below.) The page must still give its own answer if Sage
is slow or down. "Ask Claude" needs a different route there (the `sample` capability exists only in claude.ai):
an API key behind a small server.

## Egyptian fractions and symmetry (2026-12-02)
- `unitFractionForm` recognizes Σ a_i/x_i = A after the parser clears denominators. `egyptianSolve` enumerates every positive solution: the largest remaining term is ≥ 1/m of what is left (upper bound), earlier terms bound it from below, the last two come from divisors of q²ab in (px − qa)(py − qb) = q²ab. Checked against OEIS A002966/A002967 (n ≤ 6) and triple loops. 4/199 with four terms: 19,523 up to order (466,371 ordered) in ~2.5 s.
- Signed integers: two terms cancel, so an n ≥ 3 equation with a positive (n−2)-term solution has an infinite family; n = 2 is solved by signed divisors.
- Timeout fallback: greedy (Fibonacci–Sylvester) expansion padded by 1/x = 1/(x+1) + 1/(x(x+1)). The other one-expansion methods (Golomb, binary remainder, Bleicher/Erdős) don't fix the number of terms, so they add nothing for completeness.
- `permGroup(P)`: the subgroup of S_n preserving the system (all n! permutations for n ≤ 7); `blocks` = classes of the transpositions it contains. Searches and box enumeration keep only tuples sorted within each block (apart from the solved variable); the page expands orbits back (when ≤ 30,000 points) and lists one representative per orbit with "k orderings".

## Polynomial identities (2026-12-03)
- `IDENTITIES` in engine.js: trivial cube family, Mahler (1936), Lehmer's degree-10 family (1956), Werebrusow (1908), Ryley-type rational family (any right-hand side d, over Q), Ramanujan and Euler–Binet for x³+y³+z³=w³, Euler's degree-7 family for a⁴+b⁴=c⁴+d⁴, a 4.3.3 quartic identity, Gaussian cubes for x²+y²=z³, a⁴+b⁴+(a+b)⁴=2(a²+ab+b²)², and scaled cubes for x³+y³=z². All were checked with sympy before entry.
- `matchIdentities(P)` matches up to renaming, sign changes of odd-degree variables, a constant factor, and scaling x → μx for homogeneous left sides (μ integer over Z). Each family is proved on the page: deg+1 values of the parameter (a (deg+1)² grid for two), with `deg` a bound on the degree of the substituted polynomial (recorded in the catalog).
- The proof checks the equation only; constraints (positive, …) filter the listed members, never the family (2026-12-05: with "positive", the Taxicab families used to vanish). Members of a homogeneous equation over Z are divided by their gcd; for equal sums of like powers, trivial members and rearrangements are dropped. If fewer than 4 survive, a grid of parameters (|t| ≤ 40, or coprime |s|, |t| ≤ 12) is scanned, up to 6. The card lists them with their parameter values, and the equal-sums card and verdict point to it.
- Parameters that clash with the user's variables are renamed for display (`renamed` holds the catalog names).
- Brudno's sixth-power results are not polynomial identities (they come from elliptic curves), so they stay in the equal-sums card.
- To add an identity: append to `IDENTITIES` with a safe `deg`, verify it with sympy, add a case to tests/identity_test.js.

## Linear elimination (2026-12-03)
- `linearElim(P)`: variables that occur only as (constant)·(variable) form L; the system is A·ℓ = b(f). `smithForm(A)` gives U A V = diag(d); with ℓ = V w, d_i w_i = (U b)_i(f). When the leftover rows (U b)_i, i > r, vanish identically, the solutions are all f satisfying d_i | (U b)_i(f) (checked over every residue class mod lcm d_i, at most 200,000) times free kernel parameters, each solution once. tests/linelim_test.js compares with brute force.
- Leftover equations (rank of A below the number of equations), unimodular case: one equation in one unknown → integer roots, other unknowns free; one equation in two unknowns → binary quadratic solver on the reduced equation (`S.sub`), solutions lifted back. Not yet: other leftover shapes, non-unimodular A with leftovers; general genus-0 curves (integral points via a rational parametrization, as in Poulakis–Voskresenskaya) beyond the "graph of polynomials" case covered here.

## Claude's report (2026-12-03)
- One card: summary, argument, steps checked by expansion, families, proposed solutions, references, then methods/next steps folded. Families ask for members (verified), an optional polynomial `param` (checked by expansion) and an optional `map` (applied twice to members); the status line says what was checked, with no disclaimer. LaTeX fields are stripped of $ delimiters; long formulas split at the top-level "=".

## Settled by a theorem (2026-12-03)
- Classification families may carry `settles: true` (status 'theorem', badge "settled"); `theoremSolver` in app.js turns them into a final verdict, constraints included, with no search, no congruence card, and no generic "homogeneous" card. First user: Fermat's equation (three pure powers, coefficients ±1): the trivial families from the sign pattern and parity of n; ≠0/positive → none, gcd = 1 → finite list, ≥ 0 / distinct restrict the families. `fermatTheorem(n)` credits the smallest case n reduces to: 3 Euler, 4 Fermat's descent, 5 Dirichlet–Legendre, 7 Lamé, odd primes < 37 Kummer, otherwise Wiles. Definite even sums → only 0.
- Candidates for the same treatment: Catalan/Mihăilescu (x^a − y^b = 1), Beal-type cases with known theorems (Darmon–Merel x^n + y^n = 2z^n, x^n + y^n = z^2 and z^3), Markov-type equations already handled.

## Bremner–Macleod, N ≤ 200 (2026-12-03)
- `data/bremner200.json` (46 KB): for each N ≤ 200, E_N: y² = x³ + (4N²+12N−3)x² + 32(N+3)x with proven rank (how each rank is proved is in `rankProof`, see "Minimality certificate" below; the flag `proved` alone cannot tell mwrank from PARI), generators, torsion, and the point giving the smallest positive solution (`k`, `T`, `hhat`; found as the first positive point in canonical height, proved smallest by the certificate), with exact digit counts and first/last 15 digits where Sage computed it. Built by `sage/bremner_table.py` → `bremner_smallest.py` (elliptic logs; scan in height order) → `bremner_exact.py`.
- Ranks: 95 × 0, 95 × 1, 10 × 2. Positive solutions exist for 47 N: the 46 rows with a `smallest` point (38 of rank 1, 8 of rank 2) and N = 2, where the torsion gives (1, 1, 3) (an earlier version of this note said 44). The rest have rank 0 or no rational point on the egg (x < 0). Checked: N = 4 → 9P (81 digits); N = 24 → 107P + T (33,644 digits), matching Alon's HackMD note; N = 178 → 2945P (≈173 million digits).
- N = 156 and 198: PARI found no point on E_N, but a 2-isogenous curve has a small one; mapping it back and saturating gives the generator (`sage/bremner_isogeny.py`, the trick Bremner–Macleod used). Smallest: 353P + T (5,231,784 digits) and 121P + T (726,373 digits).
- Cross-check: all 38 rows of the corrected Table 2 (Bremner–Macleod corrigendum, 2025) agree with ours in the multiple and the digit count. Our table adds the rank-2 N with positive solutions (34, 94, 98, 114, 144, 152, 160, 166), which Table 2 does not list. N = 178's size (173,112,152 digits) is taken from the corrigendum.
- The browser computes the smallest solution exactly up to ~6,000 digits (reduced rational arithmetic; Jacobian coordinates blow up without gcds).

### Constraints, full numbers, the chart (2026-12-09, Alon)
- **Constraints.** `bremnerSolver` used to answer only "no constraints" and "Positive alone", over Z; with "≥ 0" it stepped
  aside and the bounded search could not reach the 81-digit solution (Alon's report). It now handles every setting, over Z and Q:
  - Rank 0: the rational points are the torsion points, so every solution is listed (± each triple, plus the poles and
    (0, 0, 0) when the cleared cubic was typed, where the denominators exclude nothing) and each is run through `DE.verify`,
    which applies the constraints. gcd 1 over Z gives a finite complete list; otherwise "multiples t·(a, b, c)".
  - Rank > 0 with Positive or ≥ 0: a solution with c = 0 needs a² − Nab + b² = 0, rational only for N = ±2, and two equal
    coordinates need (2N − 3)(2N + 5) square, only N = 2 (N = −3 is degenerate). E_2 has rank 0, so for rank > 0 a
    nonnegative solution is positive, and Distinct / ≠ 0 / gcd 1 change nothing. The card says so under ≥ 0.
  - Rank > 0 without a sign condition: plain Z as before; with ≠ 0, Distinct, gcd 1 or over Q the solver returns and the general
    cubic route answers ("infinitely many primitive solutions: (−1, 11, 4) has infinite order").
- **Solutions card.** When the smallest positive solution is too large to compute in the browser (over 6,000 digits) the card
  shows it from the table's first and last 15 digits, with the digit counts (`bmHuge` in `renderSolutions`); N = 178 has only its size.
- **Full numbers.** `data/bremner/N<N>.txt` holds every digit for the 15 N whose solution has 6,001 to 260,000 digits (5 MB in
  all, each file under 1 MB; `sage/bremner_fulltext.py`, plain Python + gmpy2, 4 seconds; it rebuilds the triple, checks the
  equation and compares with the table's digits, head and tail). The card and the Solutions card link to the file (`bmFileLink`;
  the artifact links to affinemess.com). Above 260,000 digits (17 N, up to 173 million digits) there is no file: say so if asked,
  and ask Alon before adding bigger files (repo size). In-browser BigInt takes 106 s for N = 24, so computing on demand is out.
- **Python script** (Alon, 2026-12-09: "I can't imagine what anyone would do with such massive files"; do not host files above
  260,000 digits, offer code instead). `bmPython(b)` fills the template `BM_PY` (plain Python 3, exact fractions as integer pairs,
  gmpy2 used when installed, checks the equation, writes `bremner-macleod-N<N>.txt`) with the curve, generators, multiples and
  torsion point; the "Python script (.py)" button is on the elliptic-curve card and the Solutions card for every N with a
  positive solution. Timed: plain Python 0.7 s at 33,644 digits, 15 s at 259,000, about 9 minutes at 1.6 million (quadratic gcd);
  with gmpy2 13 s at 1.6 million and 53 s at 5.2 million. `bmPyTime` prints the estimate; N = 200 and 178 were not timed.
  Generators can be fractions (N = 144), so coordinates are passed as strings. The UI test downloads and runs the script.
- **"Full numbers" button** (`fullBtn`, `saveText`): saves a text file made in the browser. On: solution chips with a number
  over 120 digits (now shown as first 24…last 24; up to 120 digits are written out, so N = 4 still shows all 81), the huge
  Pell fundamental solution, and the cattle herd (1.9 MB). A `param` line may be `{ full, filename, textFn, label }`.
- **Chart.** For this family the picture uses the chart a + b + c = 1 (`V.sum`): the line a + b + c = 0 meets the cubic only
  in the three poles (1, −1, 0), which are on the unbounded component, so the egg is a bounded oval around the dashed triangle
  a, b, c > 0. In the old chart c = 1 the egg ran to infinity along the axes. For large N the curve is within about 1/N of
  the three lines a + b = 0, b + c = 0, c + a = 0 (N = 178 looks like three lines; the egg is the triangle between the hollow
  points), so the "runs along an excluded line" filter is off in this chart.
- Tests: `tests/bremner_ui_test.py` (site build; 28 constraint cases, the links and buttons, the chart), `tests/bremner_test.js`
  (the files against the table). Benchmark regime 22 ("Examples menu and constraint variants", 52 cases): every Examples entry
  is now a benchmark case (17 of 42 were missing), plus Bremner–Macleod and other examples under more constraint settings;
  truth `open` (x³ + y³ + z³ = 114) scores WRONG only if the Analyzer claims to settle it.

### Minimality certificate (2026-12-10, after an outside audit shared by Alon)
- **The gap.** The card used to argue "scanning points in order of height, the first positive one is the smallest solution".
  That is not a proof: the digits of a triple are about 0.65 ĥ only up to a bounded error, and on E₃₄ the point
  1008P₁ + 917P₂ + T is higher than 1497P₁ − 604P₂ yet gives a smaller triple (8,858,942 against 8,858,943 digits; computed
  exactly here too). All 46 listed solutions were nevertheless right.
- **"Smallest" is defined everywhere**: least largest entry among positive integer solutions, reorderings counted once (then
  also least sum and fewest digits). Over Q the page says "smallest primitive integer representative" (verdict, card,
  Solutions card), since rational solutions scale.
- **The certificate** (`certs/bremner/`, README there has the proof): a bound ln max(a, b, c), ln(a + b + c) = (3/2)ĥ(Q) + O(1)
  with explicit constants gives a buffer W_N (< 67.3) such that any positive point above ĥ(P) + W_N has a larger triple; all
  points up to ĥ(P) + 80 are then decided by interval arithmetic (21,806 vectors, 43,612 sign tests). The same run proves the
  rank and that the generators are saturated for all 105 rows of positive rank, and that the other 153 values of N (all but N = 2) have no
  positive solution. Pure Python, ~40 s, explicit raises (survives `python3 -O`). Output: `data/bremner200-cert.json`.
- **Binding.** Each certificate entry has the `key` of its row (`certs/bremner/rowkey.py`). `build.py` gives a row its `cert`
  only if the key matches; without it `S.bm.certd` is false and the verdict, card, Solutions card, text file and script say
  "a positive solution … a candidate for the smallest, not certified". After any change to `bremner200.json` run
  `python3 certs/bremner/certify.py --write`.
- **Provenance.** Rows now carry `rankProof` {method: descent | lvalue | pari-ellrank, lower, upper} and, for rank > 0,
  `saturation` {status, indexBound, primes}; `rankWhy` and `satWhy` in `bremnerSolver` word them. 176 ranks by 2-isogeny
  descent, 22 by a certified central L-value, N = 1 and 125 by PARI's ellrank. The old wording "proved by 2-descent with
  mwrank" for every `proved: true` was not recoverable from the data and is gone.
- **The Python script** (`BM_PY`): asserts replaced by `fail()` (raises ArithmeticError), because `python3 -O` strips asserts
  and the script then printed "Checked" for P in place of 9P. It now checks its input (points on the curve, one multiple per
  generator, a sum that is not the point at infinity), rechecks gcd 1, and says that it does not prove minimality (17P for
  N = 4 passes every check: a valid 286-digit solution) and where the proof is.
- **Badge** (Alon, 2026-12-10): the verdict stays "Proven by the Analyzer"; the elliptic-curve card says that the rank,
  generators, torsion and the smallest point come from a table the Analyzer precomputed for N ≤ 200.
- The hosted text files `data/bremner/N<N>.txt` keep their headers ("The smallest positive integer solution"): true, and
  rewriting them would add 5 MB to the repo's history for one line.
- Tests: `tests/bremner_cert_test.py` (recomputes the certificate, also under -O; the two controls; page wording; script
  controls; a page with one certificate removed). Benchmark regime 22: six more cases (N = 34 over Z and Q, 200, 111, 84, 125).

## Plane curves and smooth plane cubics (2026-12-05)
- `smoothCheck(F, d)` (d ≤ 7): after a change of coordinates that puts y^(d−1) in all three partials, Res_y(F_x, F_y) and Res_y(F_x, F_z) (binary forms of degree (d−1)², by evaluation and interpolation) with no common root on P¹ prove the projective curve smooth, so the genus is exactly (d−1)(d−2)/2. Singular is reported only with a rational singular point; otherwise "at most". Used by the `planecurve` and ternary `homog` cards.
- Smooth cubics (`cubicReport`, worker job `cubic`, card "Elliptic curve"): rational points of projective height ≤ 12 plus the search's points; origin O = a rational flex if one is known (points at infinity first). Weierstrass model by Riemann–Roch: T the tangent at O, Q the third point on it, x = ℓ/T (ℓ through Q), y = G/T² (G a conic through O tangent at Q; G = ℓ₂T when O is a flex); the relation among 1, x, y, x², xy, y², x³ is the 1-dimensional kernel of a linear system on sextic forms mod F. Then the reduced minimal model (Kraus–Laska–Connell / Cremona's b2 = −c6 mod 12 construction) and exact maps both ways. With a flex origin the map is linear over T and is shown.
- Torsion: gcd of #E(F_p) over good odd primes, then Nagell–Lutz on the short model (needs the discriminant factored). Orders of points by the group law on the cubic itself (integer chord-and-tangent, P + R = O*(P*R)): order ≤ 12 or infinite (Mazur).
- Rank estimate: canonical heights from the naive height of the primitive triple, symmetric doubling (h(mP) + h(−mP))/2m², numbers capped at 3000 bits; ours are 3/2 of the LMFDB normalization (checked on 1638.b2, 9747.d1, 5077.a1). Greedy: a point joins the basis when its residual height after projection is > 5%; otherwise the pairing suggests coefficients and the relation n·Q = Σ cᵢPᵢ (+ torsion) is checked exactly. Lower bound 1 is proven by a point of infinite order; the rest is an estimate (Alon's idea: watch which combinations collide).
- Integer points (`cubicSlices`, quick solver over Z): when the top form has exactly one real root and it is rational [a : b], every integer point lies on a line b x − a y = m; on it f = A(m)s² + B(m)s + C(m) and Δ(m) = B² − 4AC is a quartic with negative leading coefficient, so only m inside Fujiwara's bound can carry real points; each is solved exactly. Complete, no elliptic logs; covers x³ ± y³ = n and the like (Alon's example: m = x − y, Δ = −3m⁴ + 6m³ + 9m² + 156m + 156). Sage's E.integral_points() does not answer this: the map to E has denominators. Not applicable with three real asymptotes or an irrational one (Thue x³ − 2y³ = n), or a triple root (Mordell).
- Over Q (and for ternary forms over Z), a point of infinite order gives the verdict "infinitely many"; the solutions list shows small combinations. Over Z, integral combinations are added to the list. tests/cubic_test.js. Next: integral points on the cubic via elliptic logs (map back from the model), 2-descent for a rank upper bound, Selmer-type curves without a point.

## Roadmap (agreed 2026-12-02)

1. Rational points on quadrics: Legendre / Hasse–Minkowski, find a point, parametrize (conics and higher).
2. Integer points on indefinite quadric surfaces. DONE (2026-12-02): `quadricSurfaceFamily` slices by planes n·v = c (|n_i| ≤ 2, |c| ≤ 12), solves each slice with `solveBinQuad`, and reports the first infinite slice as an explicit family (polynomial preferred, else a Pell orbit). Proves "infinitely many"; does not give all solutions. Benchmark 74/90, 0 wrong.
3. Mordell table to |k| ≤ 10⁴: done 2026-12-02 except ~190 hard curves (mostly rank 1 with a large generator); rerun `mordell_retry.py` with a longer `CAP`. Later: Thue cubics and quartic genus 1.
4. Linear over ℚ; linear with ≥ 0 constraints (Frobenius, counting).
5. Grow the famous-equation catalog toward 40–50.
6. (Done 2026-12-02: `tests/benchmark.json`, `tests/benchmark.py`, results in `tests/results/`.) Benchmark of ~100 equations across the regimes (single variable, linear, quadratic curves/surfaces/higher,
   cubic curves, other genus 1, del Pezzo, K3, sporadic), scored before and after each change.
7. **Benchmark v2, after items 1–5** (spec from Alon and Dot, 2026-12-02). The point is whether the Analyzer makes the
   *right claim*: complete list, proof of no solutions, complete parametrization, or only a verified witness or bounded
   search. Each case records its source and the exact claim; correctness and completeness are scored separately (a valid
   point found by search is never a complete solution).
   - Cases: a varied ~100 from Grechuk's size ordering H = Σ |coef| · 2^(degree), using the solved database in §9 of
     Ratcliffe, *Two Thousand Solved Examples* (https://arxiv.org/pdf/2404.08719v3#page=447): mix finite lists,
     impossibility proofs, infinite families, not just the first 100 rows. Harder cases from Grechuk's open-problem
     tables (https://arxiv.org/html/2404.08518v11); the unofficial tracker (https://jagbanwa.github.io/OpenDiophantineTracker/)
     helps find cases, but check the underlying reference ("no known polynomial parametrization" ≠ "no known solution").
     Pin a small first batch and run it on the current Analyzer before changing anything.
   - Quadratics vs PARI/GP: `qfbsolve(Q, n, 3)` for the nonsingular, nonzero norm-equation cases, imprimitive solutions
     included; compare orbits, not seed coordinates, and check the congruence filters back to integer points. For
     rational quadrics, `qfsolve` on the homogenized form (a projective witness with last coordinate 0 is not an affine one).
   - Mordell: keep Sage provenance; check against von Känel–Matschke
     (https://bmatschke.github.io/solving-classical-diophantine-equations/#data-for-mordell-equations, |k| ≤ 10^4,
     CC BY-NC 3.0: check only, never ship) and Bennett–Ghadermarzi (https://personal.math.ubc.ca/~bennett/BeGa-data.html).
     Dot found the 1000-table agrees with v K–M on ranks and integral points for all 2000 curves (incl. the 90 PARI
     fallbacks). Regressions: k = −10000 has (25, ±75) (missing from B–G's negative-k PDF, p. 18); k = 8569 has
     (110781386, ±1166004406095). A rank/point match does not show our generators are saturated.
   - Beyond Mordell: Cremona's ecdata (https://github.com/JohnCremona/ecdata) and LMFDB for other elliptic curves
     (same model; compare generators as bases); v K–M cubic Thue tables
     (https://bmatschke.github.io/solving-classical-diophantine-equations/#data-for-cubic-thue-equations), integral
     solutions only over ℤ.

## Pending log entries (2026-12-05)
- Only the owner writes `kb`. Anyone else's entries (solutions, Sage certificates, notes, references, arguments, Claude's
  verified solutions) go to `pending/<their user id>`, one doc with an `items` array; each item keeps the kb entry's fields
  plus `pid`, `proposedStatus`, `status: 'pending'`, `submitted`, and `lines`/`cons` (the raw equations, so a reviewer can
  rebuild the problem). The submitter's pending solutions and certificates count for them at once (`kbView()`).
- db rules (declared on the artifact): `""` read view / write owner; `pending` read admin / write owner;
  `pending/{self}` read view / write view. A public artifact refuses looser rules, so declaring them needs public sharing
  off for a moment (the owner turns it off, Claude declares, the owner turns it back on).
- The owner sees "Waiting for approval (n)" in the Log pane with Approve / Reject. Approve adds a kb entry
  (`status: proposedStatus`, `approved`, `submittedBy`) and marks the item `approved`; Reject marks it `rejected`.
  Visitors see "Your submissions" with each status. Remove buttons show only to the owner.
- Claude reviewing for the owner (Alon's wish once traffic grows: Claude approves most, brings unsure ones to him):
  `db_list` collection `pending` on the artifact, save the lines to a file, `node review/check_pending.js file`.
  Approve only items it prints OK for (solutions and certificates, re-verified exactly): `db_write` a kb doc with the
  same fields as the page's Approve, then `update` `pending/<uid>` with that item's status set, using `ifVersion`.
  References, arguments and notes print NEEDS JUDGMENT: check the source; when unsure, ask Alon.
- Tests: `tests/pending_test.py` (mock `window.claude` with these rules, visitor and owner pages).

## Compute elsewhere: code that solves (2026-12-05)

- `codeFor` returns `about`, one or two sentences saying what the code computes for this equation (shown at the top
  of the card): the complete answer, a description of all solutions, a search, or only geometry (genus, singular
  points, factorization).
- Solving code: Pell-type (continued fraction of sqrt(D), fundamental unit, Nagell's bounds; `pellCode`), general
  binary quadratics with positive non-square discriminant (reduced to Pell; `binQuadPellCode`), ellipses
  (bounded enumeration; `ellipseCode`), linear (SymPy; Magma `Solution`), one variable (integer roots), sums of
  squares equal to a constant (bounded check). Mordell, Thue, genus 1, conics and cubics as before.
- Only code that prints a complete finite list may print a line starting `SOLUTIONS` (that line feeds the
  certify box). Infinite cases print "some solutions".
- tests/compute_elsewhere_test.py runs the Sage code (plain Python apart from one display line) and the SymPy
  code. The Magma code is not run anywhere.
## Constraints and families; variables only in a denominator (2026-12-05, Dot's reports)

- A parametric identity counts toward "infinitely many" under constraints only if the engine proves that infinitely
  many members meet them (`consInfinite` in engine.js: along a ray of the parameters each coordinate is a polynomial
  in T; Newton differences give its leading term, hence its sign for large T). Otherwise the identity card says the
  family does not settle the question, and the search goes on.
- Sign obstruction: with Positive (or Nonnegative and a nonzero constant), an equation whose coefficients all have
  the same sign has no solutions.
- (Superseded 2026-12-30 by "Free variables" at the end of this file: the problem is now solved in the other variables
  and lifted, for every solver. `liftFree`, `freeDemote` and the `freeOK` flag are no longer reached with a free
  variable next to a used one, and can be deleted.)
- A variable that occurs in no equation, only in a denominator, is "free". `liftFree` (app.js) turns a complete
  list for the other variables into the exact answer (each listed tuple, with any value of the free variables that
  keeps the denominators nonzero and meets the constraints). Wired in for the cubic slices and the bounded/finite
  binary quadratic solvers. Any other complete or "none" verdict is withheld (`verdict()` wrapper) unless the
  solver set `freeOK`, and the search runs (`freeDemote`).
- Tests: tests/dot_regress_test.py (site build), tests/identity_test.js (consInf cases).
- Output explains itself (Alon, 2026-12-05): every snippet prints its steps, defines each symbol before using it
  (x1, y1, u, v, A2, ...), and prints lists one per line, numbered. Sage code is native Sage (QuadraticField,
  continued_fraction, isqrt, is_square, [a..b]), no math imports. The test runs the Sage code with passagemath
  (pip install passagemath-standard) when it is installed.

## Archimedes' cattle problem; huge Pell units (2026-12-05)

- `pellBySquare(D)`: for x² − Dy² = 1 with D = D0·f², the solutions are the powers of D0's fundamental unit whose
  √D0-coefficient is divisible by f (the units of Z[f√D0] form a subgroup), so the fundamental solution is ε0^k with k
  the order found by arithmetic mod f. D = 410286423278424 = 9314²·4729494 gives k = 2329 and a 103,273-digit unit in
  about 20 ms. The page computes it exactly but shows it abbreviated (first and last 20 digits, digit count, regulator)
  once it passes 400 digits (`BIG_DIGITS`); the direct continued fraction of √410286423278424 used to hang the page.
  The plain Pell solver now has a 4 s deadline.
- Famous catalog: `cattle` (x² − 4729494y² = 1), `cattle9314`, and `cattlesys`, the poem as nine equations in
  W, B, D, Y, w, b, d, y, m, n. `cattleHerd()` computes the smallest herd (206,545 digits) and checks all nine
  equations exactly; the famous card shows the reduction and the herd abbreviated. The system is recognized from the
  catalog (any variable names and equation order), not by a general reduction: the general route would be linear
  elimination with congruence conditions mod 586782 plus a binary quadratic, which `setupReduction` does not do yet.
- `matchFamous` with more than 6 unknowns tries only the permutations that respect a per-variable fingerprint
  (coefficients up to sign and exponents, equation by equation); 10! permutations were too many.
- Compute elsewhere: `pellPowerCode` (huge Pell) and `cattleCode` (the system) build the unit as a power and print only
  its ends; Sage (passagemath) and Python/SymPy runs are in `tests/compute_elsewhere_test.py`; Magma is untested.

## Linear weak spots (2026-12-05)

- Linear systems over Q: `linearQSolver` (Gauss–Jordan with exact rationals) gives a certified unique solution, a
  parametrization by the free unknowns, or "none" (a row 0 = c). With one free unknown and Positive/≥ 0 (optionally
  ≠ 0, Distinct), every unknown is affine in it, so the constraints give an exact interval: none, one point, or
  infinitely many. More free unknowns under constraints would need linear programming; not done.
- Linear over Z with Positive/≥ 0: `linearBox` bounds each unknown from an equation whose coefficients share a sign,
  and checks the whole box (≤ 3·10⁶ points). 6x + 9y + 20z = 43, nonnegative: none, proven.
- Benchmark after this: 81 proven, 6 found, 3 missed, 0 wrong (was 78/8/4/0).

## Linear systems under sign constraints (2026-12-05, Alon: "for completeness")

- `linearPoly` (app.js): the equations give x = a + M t; Positive / ≥ 0 become linear inequalities in t, decided by exact
  Fourier–Motzkin elimination (`fmElim`, `fmPoint`, `fmProject`; capped at 4000 inequalities per stage).
- Over Q (two or more free unknowns): none, exactly one point (every parameter pinned), or infinitely many.
- Over Z (the lattice from `solveLinearZ`): bounded relaxation → every integer point of the box of projections is
  checked (≤ 2·10⁶); unbounded → an integer direction r with M r ≥ 0 from the recession cone plus one integer solution
  t0 gives t0 + m r, m ≥ 0. If no integer point is found near the rational one, the page says nothing (search runs).
- ≠ 0 / Distinct: an unknown identically 0, or two identically equal, means none; otherwise they remove only finitely
  many points of a ray unless something is constant along it (checked; then it falls back to the search).
- Not covered: Primitive (gcd = 1) with these; inequality input such as x ≤ 5 (the Analyzer has no such input yet).
- Checked: 40 random small systems against brute force, no mismatch; benchmark 81/6/3/0.

## Exponential equations (2026-12-05, roadmap family 1)
- A variable in an exponent no longer stops the parser: `evalAst` throws `ExpoSignal`, `parseEquation` re-reads the sides with
  `xEval` (exponential polynomials), and `buildProblem` returns `{ ok: false, expo: X }` so the polynomial pipeline never sees
  it; app.js `runExpo` takes over (`S.X`; `renderAll`, `verdict`, `allSolutions` delegate). Exponents are nonnegative integers;
  bases are integers (factored into primes, so 4^n = 2^(2n), 6^n = 2^n 3^n) or products of variables (x^n); exponents linear
  with nonnegative coefficients. Towers, sums as bases, and systems are rejected with a scope message. Only over Z.
- Methods: `xLocal` (congruences: each exponent runs over preperiod + period mod m, so an obstruction is a proof);
  `xMordellPlan`/`xMordellSolve` (α y^2 + c A^n + d = 0: n = 3m + r gives Y^2 = X^3 + e u^2 with u = −cαA^r; cubes with n = 2m + r;
  the Mordell table's proven points finish it, so Ramanujan–Nagell is proved on the page); `xPillai` (c1 A^x + c2 B^y + c0 = 0,
  gcd(A, B) = 1: bounded when the variable terms share a sign; otherwise for x ≥ N, mod A^N fixes y mod T = ord(B), and primes ℓ
  with ord_ℓ(B) | T kill every class of x: tries both roles, N ≤ 64, T ≤ 3·10^6); `xCatalan` (x^a − y^b = 1: complete description,
  Mihăilescu plus the elementary cases; settles with no constraint or "positive"); `xSearch` (exponents by increasing max, last
  non-exponent variable solved exactly). Literature notes in `xNotes` (Ramanujan–Nagell, Pillai, S-unit / Jeśmanowicz, Lebesgue–Nagell).
- Random check: 150 random c1 A^x − c2 B^y = c, 83 proven by the sieve, 0 disagreements with brute force (exponents ≤ 70).
  tests/expo_test.js. Benchmark regime 11 (7 cases). (Since 2026-12-10 a polynomial equal to a product of prime powers,
  such as x(x+1) = 2^a, is proved by coprime factors: see that section.) Not yet: three exponential terms (3^x + 4^y = 5^z is only searched), shared
  bases (2^x − 2^y = 6 is only searched), Lebesgue–Nagell x^2 + D = y^n, the picture, Ask Claude tools for these equations.

## Sums of three and four squares (2026-12-05, roadmap family 2)
- Legendre / Hasse–Minkowski over Q was already complete (`quadricSolve`). New: `sumSquaresSolver` (app.js) for x1² + … + xk² = n,
  k = 3, 4: Gauss–Legendre (n = 4^a(8b+7) → none), otherwise every representation up to signs and order (`sumSquaresReps`: largest
  coordinate first, the last two from Z[i] via Cornacchia, `twoSquaresAll`), count checked against Jacobi's r4 for k = 4. Constraints
  positive, ≥ 0, ≠ 0, gcd = 1 are applied to the representatives; "distinct" falls back. More than 3000 solutions: one per orbit is listed.
  tests/squares_test.js (r3, r4 vs brute force to 400).
- Pre-merge fixes (Dot, 2026-12-05): exponent coefficients stay BigInt (only the parity matters for a −1 base; other bases refuse
  coefficients above 10^5 rather than round); `xVerify` applies gcd = 1; the squares count is the number of solutions the verifier
  accepts (constraints and excluded denominators), and with excluded denominators and more than 3000 solutions the solver steps aside.
  Rule: every count or certificate goes through the same verifier as the listed solutions.

## Quadratic certificates (2026-12-05, Grechuk–Go, arXiv:2610.18916)
- A certificate for F(x, y) = 0 is a list of identities H·T ≡ U² + d·V² (mod F), each with a Bézout identity
  E·U + G·V ≡ c·R (mod F) (R: optional product of quadratics in x whose discriminant has the square class of −d, field `Rf`).
  If on every integer solution some identity has Jacobi(−d, H₀) = −1 (H₀ the part of |H| prime to 2d), Proposition 2 gives an
  odd prime p with Jacobi(−d, p) = −1 dividing H, T, U, V; then p | c (primes dividing R have (−d/p) = +1 except the few
  dividing 2·lc·disc, which are added), and for each candidate F = H = T = U = V = 0 has no solution mod p. Contradiction.
- `ggVerify` (engine.js) checks every step: identities by reduction mod F (constant leading coefficient in y); E, G integral;
  the sign of H (positive definite quadratic in y, or `ggSignLinear` for H linear in y and F monic cubic in y: for |x| ≥ X0
  (Cauchy bounds) the cubic has one real root (discriminant < 0) on a fixed side of H = 0, and every integer solution with
  |x| < X0 is found exactly); the character n ↦ (−d/n) is reduced to its conductor f, and the solutions modulo p^a for p | f
  (lifted one power at a time, deeper where H is too divisible to read off) give H₀ mod f, plus the parity of v_q for q | 2d
  with χ(q) = −1. Solutions modulo a product are exactly tuples of local solutions, so the product of local classes is exact.
- Catalog `GRECHUK_CERTS`, written by `certs/make_catalog.py` from `certs/paper.json` (Props 6, 7, 10), `certs/table2.json`
  (`certs/table2.py`: Table 2 transcribed, T/E/G/c/R computed with sympy) and `certs/found.json` (`certs/grechuk_search.py`:
  H = q y² + (b1 x + b0) y + C(x), class filter vectorized with numpy, a cheap norm-signature filter on Res_y(F, H)(x0), then
  sympy factorization over Q(√−d)). An equation may have several certificates; `grechukMatch` uses the first that verifies.
  Table 2's certificate for y³ + xy = x⁴ + x − 3 fails here (common zero mod 13; the paper must argue more), the search's works.
- Optional J·H + N·T in the prime-support identity (2026-12-06, Dot's certificate for Prop 8, `certs/prop8.py` -> `extra.json`):
  then a nonvanishing identity K·U + L·V ≡ S (mod F), S in x with no integer root (`ggNoIntRoot`), shows U, V never vanish together.
- Result: 22 of the 25 non-† Table 1 equations and Proposition 10 proven on the page by single identities; the other three (Prop 9 and the two "coupled" ones) by the Hilbert-symbol checker below. Still missing: the
  five † equations (cubic reciprocity, Section 5); since 2026-12-06 they show "No integer solutions (cited proof; not
  checked here)" with the cited tag, from `GG_TABLE3` in app.js (Table 3 of §5), independent of the classification lookup.
- tests/grechuk_test.js: every catalog equation verifies (renamed and swapped variables too); tampered certificates (c, T, U, d,
  E/2) fail; brute force |x| ≤ 120, |y| ≤ 800. Benchmark regime 12 "higher genus curves" (26 cases, 22 solved).
- Also fixed: a leading negative coefficient printed as (−14)x³ (`negHoist` in astTex).

## Markov–Hurwitz equations (2026-12-06, roadmap family 3)
- x1² + … + xn² = a·x1⋯xn, 3 ≤ n ≤ 8, a a nonzero integer (any common coefficient on the squares). `hurwitzData` (engine.js)
  finds the fundamental solutions by a proven finite search: for a sorted fundamental solution (largest coordinate cannot be
  lowered by a Vieta move), 3 ≤ aQ ≤ n with Q = x1⋯x(n−2), and (aQ − 2)·x(n−1)² ≤ x1² + … + x(n−2)². `hurwitzTree` grows the
  trees. app.js `hurwitzSolver` replaces the old n = 3 Markov block: no fundamental solutions → only 0 (complete); otherwise
  infinite, with signs (an even number of negatives, odd when a < 0) and primitivity (a move keeps the gcd, so filter the
  fundamental solutions). Constraints other than positive / nonneg / nonzero / primitive, or excluded denominators: not settled.
- The old code ignored constraints: x² + y² + z² = xyz with Primitive said "infinitely many"; now "none" (all are 3 × Markov).
- tests/hurwitz_test.js: n = 3, 4, 5, a = 1..9, every positive solution up to a bound descends to a listed fundamental one.
  Benchmark: six regime-10 cases.

## Verdict soundness (2026-12-06, Dot's item 1)

A none / complete / infinite verdict must hold for the problem as typed: original variables, domain,
constraints and exclusions (denominators). Two wrong verdicts Dot found, both from denominator-only variables:

- `(x^2*y+y^3+x^2)/z=0` with Primitive said "infinite". The numerator forces x = y = 0, so primitivity
  forces z = ±1: complete, 2 solutions. `liftFree` now tries only ±1 when primitive is set, one free
  variable and every other coordinate is 0; a primitive tuple it cannot settle returns null (unsure).
- `(x^3-y^3+3xy-13)/z^10=0` said "none". `liftFree` tried too few values of z to avoid the roots of z^10,
  returned null, and the cubic-slices fallback then reported "none" for the numerator alone. Now the number
  of tries is (sum of exclusion degrees in the free variables) + #vars + 1, and the cubic fallback only
  speaks when there are no free variables.

Regression: six cases in regime 10 (z, z^2-1, z*w, z^3, z^10; with and without Primitive), all SOLVED.
`tests/benchmark.py --rewrite swap|scale|rename` reruns the benchmark on solution-preserving rewrites
(equation sides swapped; both sides scaled by 2; variables renamed v1.. in reverse order with explicit
products). All three match the base run verdict for verdict, 0 WRONG.

## Grechuk–Go classification lookup and proof cards (2026-12-06, Dot's item 2)

**Classification lookup.** Grechuk and Go published complete classifications of the two-variable equations
P(x, y) = 0 through length ℓ ≤ 12 (report v1.2: 751,836 classes, 527,512 YES, 224,323 NO, 1 OPEN) and through size
H ≤ 35 (report v1.1: 243,145 classes), with reproducibility archives, at github.com/II-eugene-II/diophantine-certificates
(releases v1.2 and v1.1); 210 of the hardest NO equations have self-contained proofs and Lean 4 proofs there.
`certs/make_classification.py` builds `data/gg-classification.json.gz` (470 KB; their data is CC BY 4.0, credited in the file and on the page) from the two archives and the
repository README: every NO class except "NO mod m" (the page's congruence check finds those), the OPEN class
(x⁵ + 4y³ + x + y + 1 = 0, i.e. 4y³ + y = x⁵ + x + 1), the 53 YES classes whose least coordinate exceeds 1000 (with the
report's witness), and the H ≤ 35 NO classes not in the length-12 ledger and not obstructed modulo a prime power ≤ 49:
66,453 rows. Key: the polynomial divided by its content, the least string over the 16 maps (±x, ±y, swap, overall
sign), the report's own equivalence. `ggClassKey` in app.js computes the same key; the 210 repository equations
(parsed from its README) all match rows, which checks the two key computations against each other.
The artifact inlines the gzip (base64); the site fetches it. A NO class gives "No solutions", basis *proved in a
cited source*, only when nothing on the page proved it first (a verified verdict always wins). OPEN gives "open".
YES witnesses are added to the solutions after exact verification (all 8 sign/swap images are tried).
`window.__dio.noCite(true)` turns the lookup off (for cross-checks of the page against the reports).

**Verdict basis.** Every verdict carries `basis`: *verified here* (a computation on the page), *proved in a cited
source* (literature, the classification, the Sage-precomputed Mordell table, pasted Sage certificates), *searched up
to a bound* (partial verdicts). Shown as a tag after the badge.

**Proof cards.** "Download proof card" (under the verdict) saves a JSON record: the problem (equations as SymPy text,
denominators, constraints), the verdict and its basis, the solutions with their sources, and claims, each with its
basis and the data to replay it: `solutions`, `congruence` (modulus, primitive, homogenized), `quadratic-certificate`
(the catalog certificate and the variable map), `classification` (class id, method, key, Lean folder), `search`
(bound, bounded variables, solved variable), and otherwise `computation` / `reference` / `literature` (recorded, not
replayable). `replay/replay_card.py` (Python 3 + SymPy, served on the site) rechecks them independently: exact
substitution, all residues mod m, exact division of the certificate identities by the equation (SymPy `reduced`),
the class key, and an exhaustive search to min(card bound, --bound). The sign of H and the residue part of a
quadratic certificate are not replayed in Python yet. In the artifact the card is saved through the `downloads`
capability (declared 2026-12-06); if that is unavailable it is shown in a text box to copy. `tests/replay_test.py`
replays the sample cards in `tests/cards/` and tampered copies (each tampering must fail).
`replay/replay_card.ipynb` (2026-12-26) runs the script in Google Colab on a sample card or an uploaded one; the page links it
next to Download proof card and in the Proof card entry. It downloads the script, the schema and the sample from `main`.
Cross-check (2026-12-06, lookup off, `tests/results/2026-12-06-classification-crosscheck.json`): 329 classes sampled
from the length-12 ledger. 209 NO (40 "NO mod m": all 40 proved here by the congruence check, which justifies leaving
them out of the table; 169 others: 43 proved here, 126 left partial), 120 YES (118 with solutions found, 2 parametric
families). No contradiction: no solution found for a NO class, no "none" for a YES class.

**Replay audit (2026-12-26).** ChatGPT audited `replay_card.py` for Alon with 25 forged cards that all ended "All
replayed checks passed". The script checked pieces and never asked whether they give the verdict. Since then:

- Three results, in the last line and the exit status: 0 `VERDICT RECHECKED IN FULL`, 2 `CHECKS PASSED, VERDICT NOT
  CONFIRMED BY THEM ALONE` (reasons named), 1 `FAILED`. A handler adds `'exact'` (the card's list is every solution) or
  `'infinite'` to `proved` only when all its own checks passed with nothing skipped and the claim's basis is `verified`;
  the summary compares `proved` with what the verdict asserts. A new claim kind must say which of the two it proves, or
  its cards end with status 2.
- What the verdict asserts comes from `verdict.status` (schema 1.8: the grade `v.g` of the status label, `cardStatus`
  in app.js); older cards are read by `kind`, so an old family card (kind `complete`) ends with status 2.
- The listed solutions are substituted for every card (arity, duplicates), not only when a `solutions` claim is present.
- Card strings pass `safe()` before SymPy (whose parser evaluates its input): integers, the allowed names, operators,
  parentheses, integer exponents up to 10000. A card could run Python before this.
- Bugs fixed: Runge dropped y when |y^k| >= 10^6; descent counted duplicate rows and accepted a composite "prime";
  family ignored excluded denominators and the number of coordinates; an affine congruence was accepted over Q, and
  "primitive" without a reason; order-bound trusted `lower`; form-split accepted m = 0 and a non-primitive factor;
  product-split accepted constant or repeated factors; padic-descent did not require the zero solution to be listed;
  S = 0 and q = 0 passed.
- Cubic descent (no `quartic`): when the equation is a Weierstrass equation as written, the change of model is checked
  as a polynomial identity and the torsion group by Nagell-Lutz plus the gcd of #E(F_p) over eight good primes; rank 0
  then compares the pulled-back torsion points with the card's list. Other cubics still say NOT REPLAYED.
- `problem.input` is compared with the equations when the typed lines use the card's variable names; a mismatch gives
  status 2, not 1, because the Analyzer may rewrite an input in ways the script does not model (renamed variables are
  not compared at all).
- Not taken from the audit's patch: a verifier that refuses most card kinds, a notebook with the script embedded, links
  pinned to a commit. `tests/cards-forged/` keeps its 25 cards; `tests/replay_test.py` requires status 1 or 2 for each.

Follow-ups from Dot (2026-12-06, `tests/ui_regress.py`, two new regime-10 cases):
- `liftFree` with Primitive: the general solution and the verdict now list the finite exceptions (other coordinates all 0,
  free variable ±1) next to the infinite family, and each family tuple with gcd g > 1 says "z coprime to g" (e.g. (2,2,z)
  needs z odd). The "all but finitely many values work" sentence is used only without Primitive.
- Proof cards are built from the analyzed snapshot `S.ran` (input, domain, constraints), not from settings changed since.
- `replay_card.py` finds integer roots exactly (`Poly.ground_roots` over Q) instead of rounding numerical roots.

## Coupled reciprocity: Hilbert-symbol certificates (2026-12-06, Dot's item 3)

One rule covers Proposition 9 and the two coupled gaps of Table 1 (d of one identity is another identity's H). A certificate
(`certs/hilbert.py` -> `certs/hilbert.json` and `HILBERT_CERTS` in engine.js) is a list of pairs (A, B), integer polynomials
or nonzero constants, with A·TA ≡ UA² − B·VA² (mod F), B·TB ≡ UB² − A·VB² when B is not constant, L·A + M·B ≡ c when both
are polynomials, and for each identity a Bézout identity E·U + G·V ≡ c or a constant V. `hilbertVerify` checks: the
identities (exact reduction mod F); the signs of A and B on all integer solutions (`ggPositive`, `ggSignLinear`), which give
(A, B)_∞; S = {2} ∪ primes of every constant, c and constant V, outside which every (A, B)_p = 1 (the "good prime" lemma);
at p ∈ S, the Hilbert symbol at every solution modulo p^k, read from the classes (valuation parity, unit mod p or mod 8) of
A, B, or of TA, TB via the norm identities, or 1 when an entry is a unit square, lifting a solution one power further
where nothing can be read; and finally that no product of one local vector per prime equals the vector at ∞ (Hilbert's
product formula). The certificates are transcribed from the self-contained proofs E851604_1 (Proposition 9, eq. (33), y³ + xy = x⁴ + x + 2;
three pairs, S = {2, 3, 37}, from 666 = 2·3²·37), E6550800_1 (§3.3, first coupled construction, y³ + 2y = x⁴ + x + 4; two
pairs, S = {2, 3, 5, 13, 19}) and E245655_16 (§3.3, second coupled construction, y³ + y = x⁴ + 2x − 4; one pair,
S = {2, 3, 83}, from 332 = 4·83; labelled Proposition 9 here until Dot's correction, 2026-12-06) in
II-eugene-II/diophantine-certificates; the page recomputes every sign, S and every local table itself (for E851604_1 the
2-adic vectors agree with the proof's table). Matching allows swapped variables and sign changes (x -> -x, y -> -y).
Result: all 25 non-† Table 1 equations proven on the page. `tests/hilbert_test.js`: variants verify, tamperings fail
(including dropping a pair, which leaves no contradiction), the Hilbert symbol satisfies the product formula for all
0 < |a|, |b| <= 60, brute force |x| <= 400, |y| <= 3000. Proof cards carry a `reciprocity-certificate` claim; the replay
script rechecks its identities (signs and local symbols stay page-only). Benchmark 134 solved / 8 found / 2 miss / 0 wrong of 144.

## Help popovers and glossary (2026-12-06)

- am-kit tip v1 (app.html, CSS and JS blocks marked `am-kit tip v1`): `<button class="am-tip" data-tip="key">i</button>`;
  the page supplies `window.amTipContent(key) -> {title, html, more}`. One popover at a time, fixed position (flips
  above when there is no room), opens on click/tap, closes on Escape, outside click, second click, scroll or resize;
  "More in About" opens the drawer at the glossary entry. Written to be lifted into am-kit unchanged.
- `GLOSSARY` in app.js is the one source: the popovers, the About drawer's Glossary (`#glossary`, ids `g-<key>`) and
  the verdict tags (`BASIS_LABEL`) read it. Keys: basis-verified/cited/searched, proof-card, domain, constraints,
  congruences, quadratic-certificate, reciprocity-certificate. Keep each under ~50 words.
- `GLOSSARY_MORE` holds the longer About form of each entry (Alon, 2026-12-06: "More in About" must say more; the
  bases section explains computed vs cited proof vs bounded search). ui_regress checks each About entry is longer.
- Placed at: the ℤ/ℚ switch, the Constraints label, each verdict tag, Download proof card, and the headings of the
  Congruences, Quadratic certificate and Reciprocity certificate cards. tests/ui_regress.py checks desktop and phone.
- Cited NO verdicts now read "No integer solutions (cited proof; not checked here)." (Dot, 2026-12-06).
- Labels corrected (Dot, 2026-12-06): E851604_1 is Proposition 9, eq. (33); E6550800_1 and E245655_16 are the first
  and second coupled constructions of §3.3. Certificates unchanged.
- Benchmark after these changes: 134/8/2/0 of 144, the same under --rewrite swap, scale and rename
  (tests/results/2026-12-06-tips.json).

## Proof card schema (2026-12-06, Alon)

- Cards carry `schema_version` ("1.0") and `schema` (URL of `replay/proof-card.schema.json`, JSON Schema 2020-12).
  `replay/SPEC.md` is the short human spec (fields, bases, claim kinds and what the replay checks, versioning rules:
  minor = optional additions, major = a 1.x reader could misread). The proof-card ⓘ links to SPEC.md.
- `replay_card.py` refuses a major version other than 1, reads unversioned (older) cards as 1.0, and validates against
  the schema first when `jsonschema` is installed. tests/replay_test.py: sample cards validate; wrong version, domain R,
  a non-rational value and a congruence without modulus are refused. tests/ui_regress.py validates fresh cards from the
  page (none/positive, reciprocity, cited §5, congruence, rational, searched).
- Later, optional: Lean statements for the verified identities, as a minor-version field.

## Math is typeset by KaTeX everywhere (2026-12-06, Alon)

- KaTeX's stylesheet is loaded now (site: quora/katex first, then cdnjs; artifact: cdnjs) and `tex()` emits KaTeX's
  own HTML once `window.__katexCss` is set; before that (or if the CSS fails) it falls back to browser MathML. The old
  page used MathML only, so formulas came out in the browser's math font with odd spacing.
- `uniMathSplit` / `uniToTex` (app.js) find formulas written in plain text or Unicode inside prose (y² = x³ − 5,
  0 < |k| ≤ 10⁷, k ≡ ±4 (mod 9), ℤ[√−k], lone variables such as "divides n") and send them through `tex()`.
  `proseHtml` (all `rich()` prose, family texts, notes, verdicts, steps) and `mathText` (titles, badges, citations,
  headers) use it. New strings should still write `$...$` directly (see the math-latex-typesetting skill).
- tests/math_text_scan.py runs every benchmark problem, every Example and the About drawer and flags any text node
  outside KaTeX/code/inputs/buttons with Unicode math, relation signs or x^2-style powers: 153 hits before, 0 after.

## Proven here vs proven via citation (2026-12-06, Alon)

"Proven" meant two things. The headline now says **proven here** (every step computed on the page: a certificate,
a finished search, a complete algorithm, a found solution that settles existence) or **proven, relies on cited
results** (a published theorem, the Grechuk–Go reports, the Sage-computed Mordell table), with a "Relies on …" line
naming the source (`v.relies`, `reliesOf`, `MORDELL_RELIES`, `famRelies`). The proof card carries it as
`verdict.relies_on` (schema 1.1). The benchmark records `basis` and `relies` per row and splits SOLVED into here /
cited (`tests/bench_dash.py` builds the page's datasets).
- Mordell coverage check (2026-12-06) found three mislabels, now fixed: Fermat-type verdicts (`theoremSolver`) carry
  `basis: 'cited'` on `S.res.complete`, which `verdict()` passes through; exponential equations get proof cards
  (`expoCard`, `problem.exponent_variables`, schema 1.2; the replay requires exponents ≥ 0); famous entries with
  `zeroFam: true` (x⁴ ± y⁴ = z²) answer "no solutions" under Positive or ≠ 0. Its 113 cases with a known answer are
  benchmark regime 14 (14 Mordell-curve "finite" labels with no points corrected to "none").

## Congruent numbers (2026-12-06, Alon)

`congruentForm` recognizes, over ℚ: a² + b² = c² with ab = 2n; y² = x³ − n²x (any common multiple); x² − n = y²,
x² + n = z². `congruentInfo` reduces n to its squarefree class m and computes: a triangle (search over coprime r > s,
rs(r² − s²) = m t², or Zagier's for 157, checked exactly); Tunnell's counts; the 2-Selmer rank by Monsky's matrix
(arXiv 2604.26183 has the matrices); a torsion bound from #E(F_p) = p + 1, p ≡ 3 (mod 4). Verdicts (`cnVerdict`,
before everything else in `verdict0`):
- triangle found → infinitely many, **proven here** (the point has y ≠ 0, so infinite order);
- s(m) = 0 → not congruent, cited (Monsky's formula); Tunnell counts unequal → not congruent, cited
  (Tunnell + Coates–Wiles); m prime ≡ 5, 7 (mod 8) or 2p with p ≡ 3 (mod 4) → congruent, cited (Heegner, Monsky);
- Tunnell equal or m ≡ 5, 6, 7 (mod 8), no triangle → partial, new basis **conditional on BSD**.
The curve form always lists the three points of order 2. The card explains each piece; Compute elsewhere gets Sage code
(rank, a generator, the triangle from it). Proof card claim `congruent-number` (schema 1.2): the replay recomputes the
squarefree class, the triangle, Tunnell's counts and s(m). Validated for squarefree n < 1200: Monsky parity ≡ root
number, s = 0 ⇒ Tunnell unequal. Benchmark regime 13 (16 cases; 137 is congruent but only under BSD here).

## Unit fractions (2026-12-07, roadmap family 4)

The Egyptian-fraction solver (`egyptianSolve`, `twoTerm`) already listed every positive solution of a fixed number of
terms (Stewart's bound: the largest remaining term is at least 1/m of what is left; the last two terms come from the
divisors of q²ab). New:
- **Scaling rule** (`scaleFamily`, app): if every equation and every denominator is homogeneous of positive degree, k·v is
  a solution for every k ≥ 1, and the constraints positive, ≥ 0, ≠ 0 and distinct survive (primitive does not). One
  solution with a nonzero coordinate then proves infinitely many: verdict infinite, proven here. It also settles
  1/x + 1/y = 1/z, 1/x² + 1/y² = 1/z² and a⁵ + b⁵ + c⁵ + d⁵ = e⁵ (Positive).
- **Identities**: `harmonic` (x = a(a + b), y = b(a + b), z = ab, Dickson vol. 2), `invpyth` (x = 2ab(a² + b²),
  y = (a² − b²)(a² + b²), z = 2ab(a² − b²)), `erdosstraus3` (n = 4m + 3, x = m + 1, y = z = 2(m + 1)(4m + 3); the
  Erdős–Straus conjecture itself is open, Elsholtz–Tao in the notes).
- Benchmark regime 15 (16 cases): all settled.

## Factorials (2026-12-07, roadmap family 5)

`n!` parses as a postfix factorial (`n!=720` reads as n! = 720, not ≠). In the exponential framework a factor
`{fact: true, n, m}` stands for (n!)^m, monomial key `F~n`; factorial variables range over n ≥ 0.
- **Kempner bound** (`kempner`, `xFactBound`): K(m) is the least N with m | N!. For n ≥ K(m) every n! term vanishes mod m;
  if the rest has no root mod m then n < K(m), and each smaller n is solved exactly for the other variable. Complete,
  proven here (e.g. n! + 3 = y², n! + 5 = y³).
- **Growth** (`xFactSum`): x! + y! = z! is settled by a growth argument (z! outgrows x! + y! once z exceeds both by enough).
- **Cited**: x! = y² (Erdős–Selfridge, via Bertrand's postulate); Brocard n! + 1 = m² is open (Berndt–Galway to 10⁹,
  Overholt: finite under abc); n! + A = y² (Dąbrowski).
- Cards: "Factorial Diophantine equation" classification, "Factorials vanish modulo m", "Factorial bound".
- Benchmark regime 16 (11 cases): 10 settled; n! + 1 = 2^k is found (n = 0, 1) but not proved complete.

## Harder curves (2026-12-07, roadmap family 6)

Three complete methods for two-variable integer equations, and an exact rank for elliptic curves with a 2-torsion point:
- **Definite top form** (`definiteBox`, called from `boundedBox`): P(x, y) = 0 of even degree 4–8 whose top-degree form F
  is definite (F(t, 1) has no real root by an exact Sturm count over ℚ, F(1, 0) ≠ 0). The real curve is compact; x is
  extreme only where ∂P/∂y = 0, so at real roots of Res_y(P, ∂P/∂y) (interpolated from d(d − 1) + 1 integer resultants,
  checked at one more point). `realRootBound` takes a float estimate and proves it with Sturm counts on both sides.
  Then `enumerateBox`. Claim `bounded-region`, replayed with SymPy (count_roots, resultant).
- **Split binary forms** (`formSplit`, via the box job): F(x, y) = m, F a form of degree ≥ 3 with a rational linear
  factor L = ax + by: L divides m; on each line L = k (one integer parameter t) the equation is a polynomial in t, solved
  exactly. Settles x⁴ − y⁴ = c, x³y + xy³ = c, x⁵ − y⁵ = c, … Claim `form-split`, replayed.
- **Delaunay–Nagell** (`delaunayNagell`, app): x³ + dy³ = 1 (d ≠ 0) has at most one solution besides (1, 0); once the
  search finds it the list is complete, cited (Conrad's note has a modern proof).
- **2-isogeny descent** (`twoIsogenyDescent`, in `cubicReport`): from the minimal model, move a 2-torsion point to (0, 0):
  Y² = X³ + AX² + BX, isogenous to A' = −2A, B' = A² − 4B. For each squarefree d | B (both signs) either a point on
  N² = dM⁴ + AM²e² + (B/d)e⁴ (height ≤ 40) puts d in the image, or a local obstruction (real, or: no p-primitive (M, e)
  makes the quartic a square mod p^k, p^k ≤ 2·10⁵, p | 2·d·(B/d)·(A² − 4B)) keeps it out; any undecided d (Sha, or a
  large point) and we give up. 2^(r+2) = n·n' then gives the rank exactly. Rank 0 makes the rational points the torsion
  points (Nagell–Lutz, already computed): verdict complete over ℚ, and over ℤ for non-homogeneous cubics. Checked on
  y² = x³ − n²x, n ≤ 60: every decided n matches the congruent-number ranks (34 and 41: rank 2); undecided 17, 32, 37,
  47, 53, 55. Claim `two-isogeny-descent` (schema 1.3), replayed except the change of model and the torsion group.
- Not done: Thue equations with an irreducible form (still: finitely many, cited, plus PARI's thue code), Runge's method,
  full 2-descent without a 2-torsion point, integral points on genus-1 curves (elliptic logarithms).
- Benchmark regime 17 (19 cases).

## Andreescu coverage fixes (2026-12-07, coordinator queue)

From the coverage check against Andreescu–Andrica–Cucurezeanu, *An Introduction to Diophantine Equations* (report:
claude.ai artifact BTXJe89csxjQn6W7E3kPcr; cases and harness in the project files, analyzer/andreescu-coverage/).
- **Bounding by size** (`orderBound`, box job after `boundedBox` and `formSplit`): one equation, all variables ≥ a lower
  bound (Positive / Nonneg). Order each symmetry block (`permGroup` blocks), substitute x = B + s and later variables
  as (their lower bound) + t; if every coefficient then has one sign and the constant is nonzero, x < B. Recurse and solve
  the last variable exactly. Settles xy + yz + zx − xyz = 2, 1/x + 1/y + 1/z = 1, 3(xy + yz + zx) = 4xyz,
  x + y + z + w = xyzw, four unit fractions summing to 1 (215), bounded quadrics. Claim `order-bound`, replayed by
  rerunning the case tree in SymPy and checking the block symmetry.
- **Product split** (`prodSplit`): C^(n−1)(f + s) = ∏ F_v(x_v), one-variable factors (found from the pure and two-variable
  monomials, checked exactly term by term). Each factor value divides N, so all integer solutions come from the
  divisors of N. 1.1 E1 is [(x + 1)(y − 1)]² = 4; (x − 1)(y − 1)(z − 1) = 8. Also after eliminating linear unknowns
  (integral elimination only). Claim `product-split`, replayed (identity, then the divisor enumeration). Products of
  general linear forms ((x + y)(y + z)(z + x) = 8) are not done.
- **Even quartics** (`evenQuartic`): s·z² = −(rest) with rest in x⁴, x²y², y⁴ (or x⁴, x², 1) becomes
  W² = aX⁴ + bX²Y² + cY⁴, mapped to E: v² = u³ + bu² + acu by u = aX²/Y², v = aXW/Y³. If the 2-isogeny descent
  gives rank 0, the rational points are the pullbacks of the torsion points (Nagell–Lutz): 2(m⁴ + n⁴) = k²,
  x² − 2y⁴ = 1, x⁴ + y⁴ = 2z² (infinitely many, all g·(±1, ±1, ±1) scaled), x⁴ + 1 = 2y². The card's descent claim
  carries `quartic`, and the replay checks the link to E, the torsion points and the pullback too.
- **Mordell reduction**: a·x² + b·x + c = d·y³ becomes Y² = X³ + k (s0 = 4ad, m³ | s0 largest) and uses the table
  (x² + x + 2 = y³ is Y² = X³ − 112).
- **Line families** (`lineFamily`): x_j = ±x_i + b or x_j = k making every equation vanish identically proves
  "infinitely many" (x³ + y³ = (x + y)² on y = −x). Not under Primitive.
- **Constraints**: Pell-type systems that reduce to a binary quadratic now keep "infinitely many" under Positive when a
  family's far members meet the constraints. The "infinitely many known" verdict for equal sums of like powers is
  cited unless an identity proves it.
- Result (3 shards, 5 s): 114 of 203 inputs settled (100 here, 14 cited), was 94; 0 wrong; brute force agrees on all
  59 small settled cases. Benchmark regime 19 holds the 197 labeled inputs (17 finite ones carry the brute-confirmed count).
- Benchmark 524 (`tests/results/2026-12-07-andreescu.json`): 405 proven (320 here, 85 cited), 97 correct, 22 no answer,
  0 wrong; the same under swap and scale, and 407 proven when renamed. Regimes 1–18 alone: 290 proven (was 288).
- Left: products of linear forms, Runge, generalized Vieta ((x + y + z)² = 7xyz), quadric intersections that are
  genus 1 but not even quartics (2.2 X6, 2.3 E3), Lebesgue–Nagell / exponential (13^x + 3 = y², x² + 4 = y^n),
  4xy − x − y = z² (positive), 14 fourth powers = 15999.

## Items 0–10 and the small fixes (2026-12-07, Alon: "go through all of these")

- **Explicit infinite families** (`familyFinder`, claim `family`, schema 1.5): scaling, norm forms, quadrics with a
  point, cubic norm forms, affine closures, nodal curves (parameter field), two squares, divide-to-Pell, linear-factor
  continuation, Pell and congruence families. 45 of the 48 benchmark cases labeled infinite are now proven.
- **Thue, binomial** (`binomialThue`): |aX^n − bY^n| = 1 has at most one positive solution (Bennett 2001), cited.
  General irreducible Thue equations (x⁴ − 8y⁴ = 1, x³ − 3xy² − y³ = 1) still need Baker bounds + LLL (Sage/PARI).
- **Lebesgue–Nagell** (`xLebesgueNagell`): the Bugeaud–Mignotte–Siksek 2006 table for x² + D = y^n, 2 ≤ D ≤ 100.
- **Linear factor** (`linSplit`): F = c with a linear factor L of F: L divides c, each divisor gives a binary quadratic.
- **Jacobi obstruction** (`qrProductObstruction`): A·xy − x − y = z², A even, positive: none.
- **Two quadrics** (`twoQuadricShape`): a system of two quadrics that becomes an even quartic; rank 0 settles it.
- **Separable congruences**: equations whose terms are each in one variable get a residue-convolution check to
  moduli 4096 (14 fourth powers = 15999 mod 16), in the engine and the replay.
- **Even quartics** extended: two variables over Q; primitive ternary x⁴ + .. = z² (|s| < 16); positive rank with a
  rational point at infinity (a or c a square) proves infinitely many (x⁴ − 2y⁴ = z²).
- **Ternary cubic forms of rank 0** (`cubicApply`): a homogeneous smooth cubic in three variables whose elliptic curve
  has rank 0 (2-isogeny descent, or j = 0 and the Mordell table, `mordellKOf`) has finitely many projective points;
  every integer solution is a multiple of one, so the constraints settle it (2a(a² + 3b²) = c³: none distinct positive).
  Also when variables occur only through powers (x⁶ − y⁶ = 4z³ via x², y²), for none-verdicts under Positive/Nonzero.
- **p-adic infinite descent** (`padicDescent`, claim `padic-descent`, schema 1.6): no constant term; F_t multiplies a
  degree-d term by p^(t(d − dmin)); if every solution of F_t mod p^K is divisible by p for t ≤ T, only zero solves it
  (a² + b² + c² = a²b²). Replayed.
- **Discriminant must be a square** (`discSquare`): quadratic in v with a nonvanishing leading coefficient; the
  discriminant is (monomial)²·G(w) with G bounded (negative even degree) or a quadratic with square leading
  coefficient (difference of squares); surviving w are substituted and solved. Two-equation systems eliminate a
  variable first (x + y = z², 3xy = z⁴ − z). Not replayed separately (rerun claim).
- **Runge** (`rungeSquares`, claim `runge`): a·y^(2k) + b·y^k + G(x) = 0 → W² = Q(x); the polynomial part T of √Q gives
  |Rm(x)| ≥ |dT(x)| unless W = ±T, so |x| ≤ X0; linear excluded denominators are divided out first. Replayed.
- **Størmer / Lehmer** (`xStormer`, cited Lehmer 1964): c₁U₁ − c₂U₂ = 1 or 2 with U₁, U₂ products of fixed bases to
  exponent variables (S ≤ 8 primes ≤ 200). Every S-smooth pair (B, B + d) gives x² − Dy² = 1 with y S-smooth, D > 1
  squarefree over S, and such a solution is among the first max(3, (P + 1)/2) powers of the fundamental one. The
  {2,3,5} and {2,3,5,7} pair counts (10, 23) match the literature.
- **Parity then factor** (`xParityFactor`): A + B = C with A = p^x (odd prime, p ∤ BC), B, C forced to be squares
  (even multiplier, or an odd exponent is impossible modulo some M ≤ 64): p^x = (c^w − b^v)(c^w + b^v) gives
  c^w − b^v = 1 (Størmer) (3^x + 4^y = 5^z).
- **Vieta jumping** (`vietaDescent`): symmetric, three positive unknowns, quadratic in each with constant leading
  coefficient, x' = −B/a − x a positive integer; the fundamental region (g(y, z) = F(y, y, z) ≥ 0 and the vertex
  condition) is bounded by coefficient signs after z = Z + t, y = z + s, then searched exactly. "None" only when no
  fundamental solution exists ((x + y + z)² = 7xyz). Not replayed separately.
- **Run in Sage** (Alon approved 2026-12-07; transport fixed 2026-12-09): on click only, the generated Sage code runs
  on sagecell.sagemath.org and the certify box certifies from its SOLUTIONS line (cited basis, every solution
  re-verified). PARI's [[a, b], …] output is read. Equations already in long Weierstrass form get
  `integral_points(both_signs=True)` code. Transport (`sageCell` in app.js): SageMathCell's one-shot `/service`
  endpoint sends no `Access-Control-Allow-Origin`, so a page on another site can never read its answer; that is why
  Alon's first live try (y² + xy + y = x³ − 19x + 26) said "blocked or offline". The page now does what SageMathCell's
  own embedded cells do: POST `/kernel` (accepted_tos=true; this one allows other origins) returns a kernel id, then
  a SockJS websocket `wss://sagecell.sagemath.org/sockjs/<3 digits>/<random>/websocket` carries Jupyter messages
  framed `["<kernel id>/channels,<json>"]`; stdout comes as `stream` messages and the run ends at `status: idle`. A
  plain websocket to `/kernel/<id>/channels` is refused (1006). Verified live from affinemess.com on 2026-12-09 (the
  curve above: 10 integral points in about a second). Tests mock it with `tests/sagecell_mock.{js,py}`. The claude.ai
  artifact's sandbox blocks outside connections, so there the button fails with a message that says so and points to
  affinemess.com; Open in SageMathCell and paste-back work everywhere.
  **Silent connections** (2026-12-09, Alon's second try waited three minutes on y² + y = x³ + x² − 2x, which Sage does
  in 2 s): in bursts, up to half the websockets open ("o") and then never say anything, not even `iopub_welcome`
  (probably another machine than the one holding the kernel; `credentials: 'include'` does not help, and sending
  `kernel_info_request` first makes the later `execute_request` go unanswered, so don't). A live one greets within
  0.25 s. So `sageCell` drops a try that is silent for 2.5 s and starts a fresh kernel, up to 8 times; once anything
  was heard, only the 3 minute limit ends the wait, and a started run is never repeated. To test against the real
  server use the built-in browser on Alon's computer (the sandbox cannot reach it).
- **Build stamp** (2026-12-09): `build.py` puts "Build <date> · <6 hex of the sources' hash>" at the top of the About
  drawer (same for the site page and the artifact). The site footer's version counts website changes only.
- **Compute elsewhere layout** (Alon, 2026-12-08): the Sage actions sit in one row under the code (Run in Sage, Open in
  SageMathCell, Copy), each explained in a line beneath. Where the code certifies (Z, SOLUTIONS line), Run in Sage checks
  Sage's list; pasting output by hand is folded into "Ran it elsewhere? Paste Sage's output for the Analyzer to check"
  (button "Check pasted output", formerly "Certify"). Elsewhere (over Q, exponential equations) Run in Sage shows Sage's
  output in place (`sageBlock`, `runSagePlain`).
- **Solution chips** (Alon, 2026-12-08): KaTeX fractions overflowed a chip by a pixel, and with overflow-x:auto that showed
  both scrollbars; `.sol` now clips vertically and wraps its source tag. Tuples use \bigl( \bigr) and \allowbreak after
  each comma (KaTeX cannot break inside \left...\right), so long tuples wrap. Solutions sit in a card like the other
  sections. Test: tests/sol_chip_test.js.
- Small fixes done: 176–181, 208, 349, 389, 392, 414, 415, 470, 471, 472, 520. Fixed: a one-variable exponential
  equation true at one value was reported as a family (the 2^53 + 1 benchmark case).
- Still open, and what each needs:
  - genus-1 integral points not in Weierstrass form (3y(y + 1) = x(x + 1)(x + 2)): a model change whose integral
    points can be pulled back (Sage, via the new button once the code is written for it);
  - S-units beyond differences 1, 2 (5^x 7^y + 4 = 3^z): de Weger's reduction (Sage S_unit_solver);
  - Vieta with fundamental solutions (an infinite tree; not claimed), Vieta systems (x² + 1 = uy, y² + 1 = vx);
  - one-off LTE / Pell-power arguments (2^x + 1 = x²y, 13^x + 3 = y²);
  - 338, 339, 356 (genus-0 integral points, divisibility with a quotient, symmetric systems by ordering).
- Benchmark after this batch: 524: 483 proven (388 by the Analyzer, 95 cited), 31 correct, 10 no answer, 0 wrong; swap 483, scale 485, rename 484 proven, 0 wrong in every mode

## Proof rules (2026-12-07, Dot's proposal; Alon approved)

General infrastructure for proof-producing inference, and the first rule. A **proof rule** is a theorem, a bounded
recognizer, a machine-checkable certificate, an independent verifier, and the propagation of its conclusion. The
recognizers only propose; `ruleVerify` rechecks a certificate from the problem alone. A rule that fires proves a
necessary condition (a monomial vanishes); a rule that does not fire proves nothing.

- **Rule `triangle-area`** (engine `ruleFind` → `ruleCert` → `ruleVerify`). Theorem: if $d$ is not congruent, rationals
  $a, b, c, q$ with $a^2 + b^2 = c^2$, $ab = 2\delta q^2$, $|\delta| = d r^2$ ($r \ne 0$) have $q = 0$ (if $q \ne 0$, $|a|, |b|, |c|$
  form a rational right triangle of area $d (rq)^2$). The certificate gives $a, b, c, q$ as polynomials, $\delta, d, r$, and one
  multiplier per equation for each identity $a^2 + b^2 - c^2 = \sum \lambda_r E_r$, $ab - 2\delta q^2 = \sum \mu_r E_r$ (constants
  from the exact rational row space, or one equation times a polynomial by exact division). $q$ is a monomial, so one of
  its variables is 0.
- **Non-congruence** is certified only by Tunnell's counts $A \ne 2B$ (Tunnell 1983, the direction that rests on
  Coates–Wiles 1977; unconditional), recounted by the verifier; $d = 1$ is also Fermat's right-triangle theorem. Never BSD.
  `tunnellCounts` (engine) duplicates the Congruent card's `cnTunnell` (app), counts up to $N \le 4 \cdot 10^7$.
- **Recognizers** (`triCandidates`): (1) *diagonal*, Stage B: for each triple of squares, the row-space vectors supported
  on it (`rsSupported`); one-dimensional ones paired on two shared variables give $X^2 + \alpha Y^2 = s^2K^2$,
  $X^2 - \alpha Y^2 = t^2L^2$ with $a = sK + tL$, $b = sK - tL$, $c = 2X$, $q = Y$, $\delta = \alpha$. Stage A: the unscaled
  templates for $d \in \{1, 2, 3, 10, 11\}$ tested for membership directly (covers higher-dimensional intersections).
  (2) *right-triangle*: $X^2 + p^2Y^2 = s^2Z^2$ and $XY = eW^2$ in the row space, $\delta = pe/2$ (Andreescu 2.2 X6).
  (3) *curve*: $\alpha y^2 = \beta x^3 + \gamma x$ with $-\alpha^2\beta\gamma = m^2$: $X = \alpha\beta x$, $Y = \alpha^2\beta y$,
  $a = X^2 - m^2$, $b = 2mX$, $q = Y$, $\delta = m$. (4) *quartic*: $\alpha w^{2|4} = \beta u^4 + \gamma v^4$ ($v^4$ may be a
  constant) with $\alpha\beta = s^2$: if $\alpha\gamma = k^2$ the legs are $su^2, kv^2$ ($q = uv$, $\delta = sk/2$; $y^2 = x^4 + 1$
  is class 2), if $\alpha\gamma = -k^2$ Euclid's triangle from $m = su^2$, $n = kv^2$ ($q = \alpha uvw$, $\delta = sk$).
- **Propagation** (`ruleSolve`): Positive or Nonzero → no solutions. Otherwise each forced zero is substituted and the
  rest solved by `binomialFams`: monomial equations branch on their variables, one-variable equations on their rational
  roots, and the remaining system must row-reduce to relations $x_p^k = r\,x_f^j$ ($k \mid j$, one power per variable):
  $x_p = \pm\rho\, t^{j/k}$ or 0 when $r$ has no rational $k$-th root; over ℤ the parameter is a multiple of the least $L$
  making every coordinate integral. `famConstrain` applies the constraints and denominators: every subset of parameters set
  to 0 is its own family; a sign pattern is kept when three large members verify (signs and coincidences of monomials
  change only finitely often); Primitive with one parameter lists $t = \pm 1$. Anything else: the zero stays a proven
  necessary condition (the card says so) and the other methods continue. `binomialSystem` applies the same solver to
  systems that are binomial as typed (fixes $x^2 = z^2$, $x^2 = w^2$, whose family answer missed the sign branches).
- **App**: `ruleApply` at the end of `quickSolvers` (before line families; it replaces a non-final verdict, never a final
  one, so the two-quadric descent still settles the Dec 5 case under Positive, proven here). Verdict basis: cited
  (`RULE_RELIES`). The proof-rule card shows the theorem, the certificate in LaTeX (equations as $E_r$), Tunnell's counts and
  the verifier's result. Proof card claim `proof-rule` (schema 1.7), replayed by `replay_card.py` (identities with SymPy,
  $|\delta| = dr^2$, Tunnell recounted, $q$ a monomial). Famous entries with `zeroFam` (Fermat's right-triangle equations)
  no longer give their fixed text when a solver settled the problem: that text named the catalog's variables and ignored
  Primitive, Nonneg and Distinct.
- Tests: `tests/rules_test.js` (fires in disguise, negative controls $d = 5, 6, 7, 34$, the Euler brick, congruent curves;
  seven tamperings rejected; solved families equal brute force on a box under five constraint sets). Benchmark regime 20
  (21 cases).
- Benchmark 545 (regime 20 added; old build run on the same file as the baseline): 505 proven (400 by the Analyzer, 105
  cited), 31 correct, 9 no answer, 0 wrong (`tests/results/2026-12-07-proof-rules.json`); swap, scale and rename: 506
  proven each, 0 wrong. The old build: 501 / 30 / 11 / 3 wrong (the Fermat right-triangle text under
  Nonneg, Distinct and renamed variables). Gains: Andreescu 2.2 X6 ($x^2 + y^2 = z^2$, $xy = 2w^2$, positive), the
  row-mixed Dec 5 system, the three wrong verdicts. Six infinite cases move from "by the Analyzer" (one explicit family)
  to "cited" (all solutions described, which rests on the theorem). The Dec 5 Grechuk set: 129 of 130 both before and
  after (the literal system under Positive was already settled by the two-quadric descent this morning; the 130th is
  $(-1)^{9007199254740993n} + 2^n = 1$). One row changed for an unrelated reason: $x^2 + 1 = y^{n+2}$ (regime 19) flips
  between settled and found with machine load, in the old build too.
- Next rules for the registry: other theorems with checkable certificates (divisibility, bounds), more non-congruent
  shapes (twists $y^2 = x^3 - n x$ with $n$ not a square via 2-isogeny), Stage A with scaled templates.

## Exact parameter sets under constraints (2026-12-07, Alon)

- `consSetUni` (app.js) decides exactly which integer values of a one-parameter family meet the constraints.
  Beyond a Cauchy bound B of every coordinate (and every difference, for Distinct) nothing changes sign or vanishes,
  and membership is periodic mod M = lcm(D, N), N a nonzero resultant of two numerators (the gcd of the
  coordinates divides it). Checking |t| <= B + M directly settles every t; gives up when B or M exceeds 3000.
  `consSetTex` words it: "every odd integer z", "every integer z >= 3", "every integer z with z = 1, 5 (mod 6)",
  "every integer z except z = ...", or a finite list.
- Used by linElimSolver (one free variable, no kernel): the verdict is now final under constraints, with the exact
  set, or "none" / a finite list. A variable fixed at +-1 makes gcd 1 automatic (no hedge). Also used by
  familyApply (replaces "large enough to meet the constraints") and the quadric-surface plane family.
- Tests: tests/dot_regress_test.py (x = 1, y = z^2 and six more). Benchmark 545: unchanged, 0 wrong.

## Sage rank: "rank not provably correct" (2026-12-08, Alon)

- E.rank() alone is mwrank's 2-descent; on y^2 = x^3 + k for k = 123, 174, 213 it stops with "rank not provably
  correct". Every generated Sage code that needs a Mordell-Weil group now goes through the helper SAGE_MW
  (engine.js): rank_and_basis(E) tries E.rank(), then E.rank(only_use_mwrank=False) (L(E,1) != 0 proves rank 0,
  L'(E,1) != 0 with root number -1 proves rank 1: Gross-Zagier, Kolyvagin), then prints E.rank_bounds() and sets
  UNPROVEN. Bases come from E.gens(proof=False) saturated with E.saturation; integral points use
  E.integral_points(mw_base=basis). With UNPROVEN the stamped code prints no PROBLEM line, so its output only
  verifies solutions. The congruent card prints RANK r proven|lfunction, or RANK_BOUNDS lo hi (no verdict).
- Untested against a live Sage (the sandbox reaches neither SageMathCell nor passagemath); tests/sage_rank_test.py
  checks the code text and that it compiles.

## The remaining benchmark problems, group 1 (2026-12-08, Alon: "sequence all of these")

The 39 problems the Analyzer did not prove on the 545-case benchmark (list: claude.ai artifact VXWyiFfJBrY5zo8aFEqVt9),
worked in four groups. Group 1, general mechanisms rather than one-off matches:
- **One exponent variable alone** (`xOneVar`): f(n) = Σ c n^k (±1)^n β^n. In each parity class of n the largest β
  with a nonzero polynomial coefficient dominates from an explicit N on (C·N^K·β₂^N < β^N, and n^K (β₂/β)^n decreases
  after K/ln(β/β₂)); n < N is checked exactly. Settles (−1)^(9007199254740993n) + 2^n = 1 (the exponent's parity was
  always exact; the equation simply had no complete method).
- **Factorial with an exponent variable** (`xFactExp`, inside `xFactBound`): for n ≥ K(m) the factorial terms vanish
  mod m; if the rest vanishes mod m only at exponents k before the powers mod m start repeating, k is in a finite set
  S, and each k ∈ S leaves a polynomial in n!; each n < K(m) leaves a one-variable exponential equation (`xOneVar`).
  n! + 1 = 2^k (m = 2).
- **Class-restricted congruences** (`xSubstClass`, `xClassLocal`): x = Lm + r substituted (bases b → b^L, polynomial
  powers of x expanded, constraints dropped so the check covers a superset), then `xLocal`. Used by:
  - the Mordell reduction: a case whose curve is not in the table is closed if its class is impossible mod some m
    (13^x + 3 = y^2: x ≡ 2 mod 3 dies mod 61, so Y^2 = X^3 + 85683 is not needed);
  - **y^2 = G(x) by parity** (`xSquareSplit`): when the top term c·b^x has c·b^r a square s², then
    (y − s b^m)(y + s b^m) = R(m) and s b^m ≤ |R(m)| unless R(m) = 0 (zeros of R found by `xOneVar`); this needs every
    other base β with β² < b. A class where c·b^r is not a square must die by a congruence. 7^x + x^4 + 47 = y^2.
- **Lebesgue–Nagell with a fixed exponent** (`lebesgueNagellSolver`, app; since 2026-12-11 proved by descent where possible, see the last section): x^2 + D = y^n, n ≥ 3, 1 ≤ D ≤ 100 from the
  BMS table (`DE.lnTable`, filtered to e = n; the table lists every representation), D = 1 by Lebesgue (1850). Cited.
- **Quadratic in a polynomial** (`fpQuadraticIn`, in `familyFinder`): E = a(G² + bG + c) found by an approximate square
  root (graded order; stop when the remainder's degree is ≤ deg G, then check remainder = bG + c); each rational root r of
  t² + bt + c gives a branch G = r, which the family methods then try. (n^2 − mn − m^2)^2 = 1: the branch G = 1 is
  Pell-type. The family text names the branch.
- **Variable divides the constant** (`divSplit` + `subSolve`, engine; quickSolvers after the product split): a variable
  in every nonconstant term divides the constant; each divisor is a case solved completely by the quick complete
  methods (roots, bounded box, product split, form split, binary quadratic with finitely many points, ordering, and
  `divSplit` again, depth ≤ 3); any case that is not settled, or that leaves a variable free, abandons the split.
  1 + x + 2xy = xyz. tests/divsplit_test.js (random, brute force on a box under three constraint sets).
- **Cube sums through the 3-isogeny** (`mtRowFor`): a j = 0 curve y² = x³ + k not in the Mordell table borrows the rank
  of its 3-isogenous curve y² = x³ − 27k (sixth powers removed). x³ + y³ = 5z³ is y² = x³ − 10800, 3-isogenous to
  y² = x³ + 400 (rank 0): no nonzero solutions.
- **Positive rank under constraints** (cubicApply): a found point meeting the strict form of the constraints (nonzero,
  positive, distinct) has a neighbourhood of rational points meeting them, since multiples of a point of infinite order
  are dense in the identity component; so "infinitely many" holds under Primitive/Nonzero/Positive/Distinct too.
  x³ + y³ = 6z³ (gcd 1, nonzero).
- tests/expo2_test.js: random one-variable, square-split and factorial equations against brute force.
- **x^2 + 1 = y^(n+c), c ≥ 2, made deterministic**: it was proven only when the family job (seeded by a timed search)
  happened to find the family, so it flipped with machine load. `xLebesgueNagell` now takes D = 1 (Lebesgue): exactly
  x = 0, y = 1 for every n, and x = 0, y = −1 for n + c even; a cited family verdict, no search involved.
- **Run in Sage counts separately** (Alon chose this, 2026-12-08): `benchmark.py --sage` clicks Run in Sage (or the
  congruent card's) on every problem left unproven, as a visitor would; SageMathCell is answered by a local passagemath
  (`tests/local_sagecell.py`: preparse, then run with sage.all__sagemath_{repl,schemes,symbolics}; pip install
  passagemath-schemes passagemath-eclib passagemath-pari passagemath-flint passagemath-symbolics passagemath-repl
  works in the cloud sandbox now). A problem proven that way scores SAGE ("proven with Run in Sage"), apart from SOLVED.
  First real test of the generated Sage code: Thue (PARI thue), and integral points work.
- **Run in Sage for A y^2 + a1 xy + a3 y = c3 x^3 + …** (any A, c3 ≠ 0): X = A c3 x, Y = A² c3 y, times A³c3², is an
  integral Weierstrass model; the SOLUTIONS line keeps the integral points with X, Y divisible by A c3, A² c3.
  3y(y + 1) = x(x + 1)(x + 2) now certifies.
- **Groups 2 and 3.** With `--sage`, the two Thue equations, both elliptic-curve equations and the congruent number 137
  are proven with Run in Sage. (x(x − 1)/2)² = y(y − 1)/2 is a quartic of genus 1 (integral points on y² = quartic need
  Magma's IntegralQuarticPoints; Sage has none), still open. Famous entries `serre17` (x⁴ + y⁴ = 17 over ℚ,
  Flynn–Wetherell 2001) and `casselsguy` (5x³ + 9y³ + 10z³ + 12w³ = 0, Cassels–Guy 1966), cited.
- **Primitive local check by lifting** (`primLift`, end of `localCheck`): classes mod p with not every coordinate
  divisible by p, lifted p^n ways per level while they survive, up to 10⁶ evaluations; reaches moduli brute force
  cannot (x³ + 2y³ = 7(z³ + 2w³), gcd 1: none mod 49). Random forms with a planted primitive zero: never obstructed.
- **Group 4 (olympiad arguments), general mechanisms:**
  - `discSquare2` + `squareValues`: two unknowns, quadratic in v with any leading coefficient A(w). The discriminant
    is S(w)² G(w) (S from repeated rational roots); G(w) must be a square, found exactly when G is negative outside a
    range, a difference of squares (degree 2), or by Runge (even degree ≥ 4, square leading coefficient: G = T² + R,
    deg R < deg T, so W = ±T unless |R| ≳ 2|T|). Also every w with A(w) = 0 or S(w) = 0. Under Nonzero/Positive a common
    monomial is divided out. x²(y − 1) + y²(x − 1) = 1; (x² + y)(x + y²) = (x − y)³. tests/discsq2_test.js.
  - `elimSolve`: two equations, three unknowns, one linear in u with a constant coefficient: substitute, clear the
    denominator, solve the two-unknown equation (`discSquare2`, else `subSolve`), read off u. x³ + y³ + z³ = 3 with
    x + y + z = 3; x² + y² = z² with xy = 2(x + y + z). tests/elim_test.js.
  - `squareGapSystem`: w₁² = s₁² + L₁, w₂² = s₂² + L₂ (positive, L linear with positive coefficients): gaps d, e ≥ 1 with
    L = d(2s + d); both ≥ 2 is refuted by Fourier–Motzkin (`fmEmpty`), and d = 1 or e = 1 leaves a system for
    `elimSolve`. x² + y = z², x + y² = t² (none); x² + 3y = u², y² + 3x = v² (3 solutions: the benchmark said 1, but
    (11, 16) and (16, 11) solve it too; label corrected, brute force to 3000).
  - `xLteFamily`: A^x ± 1 = ±xy has the family x = p^j for an odd prime p | A ± 1 (lifting the exponent). 2^x + 1 = xy.
  - `famCuspCubes`: diagonal cubics in 3 or 4 unknowns; x_i + x_j = b turns the pair into a square plus a constant, a
    constant for a fourth unknown can cancel the rest, and α U² + β z³ = 0 is a cusp: U = αβ² t³, z = −αβ t².
    x³ + y³ + z³ + w³ = 2008: (10 + 60t³, 10 − 60t³, −60t², 2).
  - `squareSqueeze`: k·G(x, y)² = H(x, y) with G = ±L₁L₂ splitting over ℚ and deg H ≤ 1. On L₁ = 0 or L₂ = 0 the
    equation has one variable; elsewhere |G| ≥ m = max(|L₁|, |L₂|) and |H| ≤ A·m + |h₀| (x, y written through L₁, L₂),
    so k m² ≤ A m + |h₀| bounds m, and every factor pair up to it is checked. (x² − y²)² = 1 + 16y. tests/squeeze_test.js.
  - `discQuartic`: one equation in x, y, z quadratic in V = z or z² with a constant leading coefficient, whose
    discriminant is an even binary quartic a x⁴ + b x²y² + c y⁴; if `evenQuartic` gives rank 0 and every torsion point
    has xy = 0, Nonzero/Positive leave no solutions. x²y² = z²(z² − x² − y²). tests/discquartic_test.js.
  - `xKnown`: catalog of known exponential equations, matched **exactly**: the normalized terms (numeric bases merged
    per exponent variable) equal a constant multiple of the catalog equation's terms under some renaming, so swap, scale
    and rename are recognized and nothing else. First entry: IMO 1990 Problem 3, n² | 2ⁿ + 1 only for n = 1, 3
    (2^x + 1 = x²y). Cited. The first version (8b5078a) compared values at sample points, and Dot found
    2^n + 1 = n²y + 3(n−1)(n−4)(n−5)(n−6) taken for it (Complete: 1 solution, missing (3, 5)); fixed 2026-12-09.
    Rule: a citation applies only to the exact equation. tests/xknown_test.js, tests/recognizer_adversarial_test.js
    (famous catalog and Lebesgue–Nagell under vanishing-term perturbations). Audit: matchFamous, matchIdentities,
    Lebesgue–Nagell and the BMS table already match terms exactly; the Lebesgue family now stays out under Distinct.
  - **Soundness fix in `xSquareSplit`**: when every term but the top one vanishes (y² = 2·2^x), R(m) = 0 for every m and
    there are infinitely many solutions; the method used to return the finite list from its search range. Found by
    tests/expo2_test.js (random), which now runs clean.

## Dot's 250-case audit (2026-12-09)

Dot ran 250 sourced equations (AoPS, Math.SE, Quora cross-posts, Grechuk's catalog, Bennett–Ghadermarzi Mordell curves
beyond the table) on the released build: 121 definitive verdicts corroborated, 0 contradicted, 1 browser stall. What was
done about each recommendation:

1. **The stall, `(x^7-1)/(x-1) = y^5-1`.** Three independent fixes.
   - `buildProblem` divides out a denominator that still divides the cleared equation (`termsDivExact`, exact division
     of integer polynomials in any number of variables). Its zeros are excluded anyway, so the solution set on the
     admissible domain is unchanged; the exclusion stays, and the division is a visible step. The example becomes the
     degree-6 superelliptic curve.
   - `smoothCheck` first tries the 13 projective points with coordinates in {−1, 0, 1} (the cleared degree-7 curve is
     singular at [0 : 1 : 0]), and decides whether the two resultants are coprime with `qCoprime`: a gcd modulo a large
     prime that divides neither leading coefficient. A trivial gcd mod p proves a trivial gcd over ℚ, and there is no
     coefficient growth (the old rational Euclid reached 8,900-bit coefficients). A nontrivial gcd modulo all three
     primes is "not shown coprime", as before.
   - `smoothCheck(F, d, budgetMs = 1500)` has a time budget; past it the result is `{ smooth: null, timedOut: true }`
     and the card says "smoothness was not checked". No badge depends on an unfinished check.
   A worker for `classify` was not needed after this: every degree-7 curve tried classifies in under 150 ms.
2. **Mordell table to |k| ≤ 100,000: done 2026-12-09, computed here** (Alon chose our own computation; the
   Bennett–Ghadermarzi page has no licence or reuse statement, so their tables are only cited). See "Mordell table
   extension" below.
3. **Pell slices** (`familyFinder`, last pass, three unknowns): fix one unknown at k = ±1 … ±60 and keep the slices
   that are binary quadratics with positive nonsquare discriminant (`famPell`, 1.2 s each, about 2.5 s more in all).
   x³y² = z² − 6 is settled by x = 19. `famPell` now puts the smaller square coefficient first: with the other order the
   integrality step of `solveBinQuad` timed out on z² − 6859y² = 6. A slice proves "infinitely many", never completeness;
   `familyApply` sets `familyOnly`, so the Solutions card says "gives infinitely many more", not "produces them all".
4. **Completeness.**
   - `zeroDimSolve` (engine): systems with finitely many solutions, by elimination, over ℤ or ℚ. Steps: an equation in
     one unknown (rational roots); c·v + R = 0 with c constant (substitute); two equations in the same two unknowns
     (resultant by evaluation and interpolation, then rational roots). Every rational value allowed by a necessary
     condition is followed up, so the list is complete when it finishes; an unknown left undetermined makes it give
     up. AoPS #35 (coefficients that are the roots: 3 rational triples). tests/zerodim_test.js (2,600 systems vs brute force).
   - `sysOrderBound` (engine): systems in positive or nonnegative integers. Besides the equations it uses their
     cross-products (p₁p₂ = q₁q₂ and p₁q₂ = q₁p₂ for equations pᵢ = qᵢ split by sign), orders symmetric unknowns, bounds
     an unknown when the substituted polynomial has coefficients of one sign (as `orderBound`), and hands the rest to
     `zeroDimSolve`. AoPS #91 (friendly rectangles: 45). tests/sysbound_test.js.
   - `quadricNear` (app, in `quadricSolver`): an affine quadric over ℚ under Positive, ≥ 0, ≠ 0 or Distinct. These are
     open conditions; if a solution p meets them strictly, O is a rational point and Q(p − O) ≠ 0 for the quadratic
     part Q, the second intersection of the line through O is continuous in the direction near p − O, so rational
     directions nearby give infinitely many solutions meeting the constraints. AoPS #4 (x² + 3y² = 1, positive).
   - `singularCubicQ` (app): a plane cubic over ℚ with a rational singular point S, no constraints: lines of rational
     slope t through S meet it at s = −A(t)/B(t); infinitely many rational solutions. AoPS #5, #40.
   - **Not done: AoPS #19** (x³ + y³ + z³ = n x²y²z², 7 solutions found, not proven complete). Its proof chains a
     divisibility bound (z² | x³ + y³) with n ≥ 1 and the ordering; none of the general bounds covers that, and a rule
     for one equation was not added.
5. **Presentation.** With variables in exponents and ℚ selected, the verdict line is followed by a **Domain** note
   (`v.domainNote`, set in `verdict()`): the answer is over ℤ. "Infinitely many" stays settled (integers are rationals);
   a complete list or "no solutions" over ℤ is shown as partial ("Over the integers: …; the rational problem is not
   settled by this"). For x^y = y^x the note gives the classical rational solutions ((1 + 1/n)^n, (1 + 1/n)^(n+1)), e.g.
   (9/4, 27/8). Scaling families lead with the least degenerate seed (`prefSeeds`: most distinct absolute values, no
   zero, then smallest): 1/a² − 1/b² = 1/c² − 1/d² now shows (56λ, 8λ, 14λ, 7λ) instead of (λ, λ, λ, λ).
6. **Large witnesses.** `KNOWN.threecubes.reps` gained 30, 52, 75, 84, 165, 579, 795, 906 with credits; each is checked
   exactly (existence only). The seed for 313(x³ + y³) = t³ (Elkies, Math.SE 1613119) is not included: the page was not
   reachable from the sandbox.

Benchmark regime 21 holds 116 of the audit's cases (all AoPS / Math.SE / Quora cases with a definite expectation that
were not already in the benchmark, 14 of the Grechuk cases, 4 Mordell curves). tests/audit_test.js covers items 1, 3, 6.
tests/audit_ui_test.py checks the same on the built page.

Benchmark 661 (tests/results/2026-12-09-audit.json): 613 proven (486 by the Analyzer, 127 cited), 35 correct, 13 no
answer, 0 wrong; swap and scale 613, rename 612 (the timing-dependent norm form), 0 wrong. Regimes 1–20 are unchanged at
529 proven; regime 21: 84 proven, 23 correct, 9 no answer. Run as four shards in parallel (regimes 1–8, 9–18, 19–20, 21),
about 11 minutes per mode.

## PARI/GP in the browser (2026-12-09, Alon: "explore compiled PARI/GP"; prototype, not yet pushed)

- `pari/`: PARI/GP 2.15.2 + GMP 6.2.1 compiled to WebAssembly (`build.sh`, Emscripten 4.0.10; `pari.js` 81 KB,
  `pari.wasm.gz` 2.5 MB, 7.4 MB unpacked). GPL v2+: `COPYING` ships with it and the source archives must be offered
  (release `pari-wasm-2.15.2`). Build gotchas: PARI's mmap stack must be off (`HAS_MMAP`), the stack is resized
  through `am_setsize` in `glue.c` (never `default(parisize)` inside an eval), and `alarm()` does nothing in
  WebAssembly, so the only deadline is terminating the worker.
- `pari/am.gp` (version in `am_version`, mirrored by `GP_LIB_VERSION` in engine.js): `am_mw` proven rank and basis
  (upper bound `ellrank`; lower bound only from exhibited independent points, never `ellrank`'s parity-based lower
  bound; fallback `ellanalyticrank` 0/1; saturation by Silverman bound + `ellratpoints` + Siksek index bound +
  `ellsaturation`), `am_intpts` integral points by elliptic logarithms (after Sage's `integral_points`, with
  adaptive precision), `am_integral` / `am_rank` printed reports. Heegner points are off (`am_heegner=0`): they
  cannot be interrupted in the browser. GP gotchas: parenthesize `x -> seq` closures; closures capture by value
  (a `listput` inside one is lost); multi-line statements need braces.
- engine.js `gpCode(P, cls, o)` writes the GP code (Mordell, Weierstrass, monic genus 1, Thue via
  `thue(thueinit(f, 1), m)` so no GRH, hyperelliptic search, quartic rank, conics, affine cubics); `codeFor`
  returns it as `gp`. app.js: `pari(code, timeoutMs)` runs it in a blob Web Worker that loads `PARI_BASE`
  (`build.py` fills it: relative on the site, null for the artifact, where claude.ai blocks other hosts, so the GP code is text only) on the first click only;
  `gpBlock` / `runGp` / `certifyFromPari` reuse the Sage certificate rules (PROBLEM key, SOLUTIONS rechecked by
  substitution, basis "relies on a PARI/GP computation"). `cnGpCode` is the congruent card's GP code (text only;
  that card's button still calls Sage).
- Tests: `tests/pari_node.js` (runs GP in node as the worker does), `tests/pari_ui_test.py` (Playwright against the
  site build served from the repo root on port 8765). Validation 2026-12-09: 20,000 Mordell curves |k| <= 10^4:
  19,640 equal to the table, 0 differ, 358 unsettled (356 rank 1 with a large generator, 2 rank undecided);
  996 random Weierstrass curves against Sage: 981 equal, 15 settled only by PARI, 0 differ.
- Decided by Alon 2026-12-09: the binary lives in this repo (exception in CLAUDE.md). Releases cannot be created from
  a cloud session, so the source archives are in the project files (`analyzer/pari-wasm/`) until Alon attaches them.
- Open: PARI in the Claude artifact (would need the files published as the artifact's own), running PARI without a
  click for general Weierstrass curves (Thue and Mordell are done: see "Runtime solver"), the congruent card's button,
  removing Run in Sage.

## Curve database: "look it up in the LMFDB" done by the page (2026-12-09, Alon)

- **The LMFDB cannot be read from a web page.** Tested from affinemess.com in a real browser: `/api/ec_curvedata/…`,
  the curve pages and `download_all` all answer, but none sends `Access-Control-Allow-Origin`, so `fetch` is blocked
  (and so it is from the claude.ai artifact). An iframe would show the page but give the Analyzer no data.
- So the Analyzer keeps a copy of the LMFDB's own source, J. E. Cremona's tables (github.com/JohnCremona/ecdata,
  Artistic License 2.0; every curve of conductor below 500000, 3,064,705 curves). `sage/ecdata_build.py` (plain Python)
  turns the `curvedata` files into shards: `manifest.json` plus `<n>.json.gz`, each a JSON object
  `"a1,a2,a3,a4,a6"` → `[lmfdb_label, rank, rank_proven, analytic_rank, torsion_structure, generators, sha_an,
  integral_x]`; shard = FNV-1a(32) of the key modulo the shard count. **A generator `[x, y, z]` means
  (x/z², y/z³)**, the tables' convention (not projective coordinates). Regulator and Cremona label are left out
  (a quarter of the size).
- **Two copies.** The full table (78 MB, 2043 shards) belongs in its own repo, `alonamit1729/affinemess-ecdata`,
  served by GitHub Pages (Alon chose this, 2026-12-09, as for Lego). The small one (conductor below 10000, 1.2 MB,
  43 shards) is `data/ec/` here. `EC_URLS` (set by `build.py`) lists the full table first, then the small one; the first
  whose manifest answers is used for the visit. A built copy of the full table is in the project files,
  `analyzer/ecdata/affinemess-ecdata.tar`. Rebuild either only when Cremona's database changes.
- **Flow** (`ecLookup`, `run`): after the cubic job gives the minimal model, the page fetches one shard (once per curve,
  nothing goes to the LMFDB), then reruns the cubic job with `opts.db = { key, row }`. The engine (`cubicReport`)
  checks every generator and integral point on the minimal model exactly, carries them back to the user's cubic
  (`W.fromMin`), puts the generators first when the basis is chosen, and returns `out.db` (`gensOk`, `intOk`,
  `intMap`, `basisIsDb`, the points in both coordinates). A row whose points fail is shown as failing and backs nothing.
- **Verdicts** (`cubicApply`, `ecUsable`), all with `src: 'curve database'`, so basis `cited` and "Relies on cited
  data: J. E. Cremona's database…" (`EC_RELIES`); never "proven by the Analyzer":
  - rank 0 there: the rational points are the torsion points (found here by Nagell–Lutz), for cubic forms too;
  - domain ℤ, and the map to the minimal model is polynomial with integer coefficients (`intMap`: flex at infinity,
    integer coefficients): the integer solutions are among the listed integral points, carried back. If the page found
    an integer solution that is not on the list, it claims nothing and reports the conflict;
  - rank ≥ 1 over ℚ: "infinitely many" stays proven here (a point of infinite order is checked here); the card says
    the rank is cited.
  `ecUsable` refuses a row that contradicts the page (rank 0 but a point of infinite order found; torsion orders differ).
- **Card** (`ecBlock`): label with a link to the curve's LMFDB page, conductor, rank, analytic rank, torsion, analytic
  order of Ш (exact for rank 0, rounded otherwise), generators, integral points, and what was and was not rechecked.
  Badge "rank r (cited)". A miss says the conductor is at least the table's bound (the tables are complete below it).
  No table reachable: the old "Look it up in the LMFDB" link.
- **Second table, beyond 500000 (2026-12-09, Alon's y² + y = x³ − 19x + 60, LMFDB 1129211.a1).** The LMFDB also lists
  curves of prime conductor up to 300 million and of 7-smooth conductor; they are not in Cremona's ecdata. Its download
  routes: search-page downloads (capped by time and size), the API (100 rows a request, offset at most 10000), and the
  public read-only Postgres mirror (devmirror.lmfdb.xyz, see lmfdb.org/api/options), the only one fit for bulk. The
  sandbox reaches none of them, so the export ran on Alon's iMac (Remote Control): `ec_curvedata` joined with `ec_mwbsd`
  for conductor ≥ 500000, 759,667 curves, saved as the branch `lmfdb-extra-raw` of `affinemess-ecdata` (one JSON row a
  line: label, conductor, ainvs, rank, analytic_rank, torsion_structure, sha, rank_bounds, gens, xcoord_integral_points).
  `sage/ecdata_build.py <dir>/x --lmfdb <export>` writes it in the same layout to `x/` (506 shards, 17 MB) of the data
  repo, whose main manifest names it under `"more": ["x/"]`. Checked on every row: generators lie on the curve (same
  weighted convention), count = rank, rank_bounds meet, every integral generator is among the integral points.
  `ecLookup` consults the directories in `more` only after a miss in the first table (one more small fetch); a hit is
  marked `lmfdb: true`, and the wording (`ecSrc`, `EC_RELIES_LMFDB`, `ecBlock`) then names the LMFDB's tables (CC BY-SA
  4.0, credited in the card and the repo's README), not Cremona's. This table is **not complete** for any conductor
  range, so a miss in it says nothing about the conductor; the card then says so and keeps the LMFDB search link
  (and states the conductor when the minimal discriminant is squarefree: `min.cond`, `min.condPrime`). The small
  table (`data/ec`, the artifact) has no `more`. Refresh `x/` when the LMFDB extends its ranges.
- The artifact cannot fetch from other hosts (claude.ai's content security policy), so the small table is published
  with it as its own files: `build.py` writes `build/ec/` (the same shards as plain `.json`, since claude.ai serves no `.gz`; manifest marked
  `plain`) and `publish_files` sends `build/index.html` as `index.html` and each `build/ec/<name>` as `ec/<name>`. The full table is too large for an artifact.
- PARI/GP in WebAssembly (separate thread) could compute conductor, rank and generators locally; that would be
  "computed here", and this lookup would remain the cross-check and the source of the label and of the integral points.
- Tests: `tests/ecdata_test.js` (rows vs the engine, tampered rows refused, one whole shard checked, a row of the second table);
  `tests/benchmark.py` answers the table's URLs from `EC_DIR` (default `data/ec`; `--no-ec` for none; a checkout of `affinemess-ecdata` gives both tables).

## Scope and design choices (revisitable)

- **No Fibonacci or Lucas input (Alon, 2026-12-07).** The current Analyzer deliberately does not accept explicit
  F_n or L_n (Fibonacci and Lucas numbers as functions of a variable index). Supporting them would open a whole
  area (linear recurrences, the Bugeaud–Mignotte–Siksek results on perfect powers in recurrences, and more) that the
  engine does not handle yet. Users can rewrite such problems as polynomial equations: n is a Fibonacci number iff
  5n² + 4 or 5n² − 4 is a square, so for example "F_n is a perfect square" becomes 5x⁴ ± 4 = y². We may revisit this later.
- The About drawer's Scope section (src/app.html) states what input is accepted (polynomial equations and systems over ℤ or ℚ;
  over ℤ one equation with variable exponents or factorials of a variable) and what is not. Update it whenever the
  parser's scope changes: it said "No factorials" for four days after factorials arrived (fixed 2026-12-11).
- Truly Diophantine problems only (Alon, 2026-12-05): linear systems with sign constraints are handled, but not
  general inequalities, linear programming or integer programming.

## Mordell table extension, 10⁴ < |k| ≤ 1.5·10⁵ (2026-12-09)

Alon's decision after Dot's audit: compute our own table rather than reuse the Bennett–Ghadermarzi files.

- **Computation** (passagemath 10.8 in the cloud sandbox, 4 cores, about 4.6 hours for the first pass and 2 hours for
  the retry): `sage/mordell_shard.py` with `CAP=20` on all 180,000 curves (Mordell–Weil basis by mwrank, else PARI
  ellrank with matching bounds and saturation; then `integral_points`), then `sage/mordell_retry_quick.py` on the
  11,697 curves that failed (analytic rank 0 or 1 proves the rank by Gross–Zagier–Kolyvagin; a rank-1 generator from
  `ellrank(2)`; rank ≥ 2 needs matching ellrank bounds). `sage/mordell_merge_ext.py` writes the shards and rechecks
  every point. Raw output (JSON lines) is kept in the project folder `analyzer/mordell100k/`, not in the repo.
- **Result**: 171,246 curves settled (50,002 points with y ≥ 0), 8,754 not settled (4.9%; 8,515 of them have analytic
  rank 1 and a generator too large for 2-descent to find; the other 239 have matching ellrank bounds r ≥ 2 but fewer
  than r independent points were found, recorded as `basis size mismatch`). The share grows
  with |k|: 492 in the first shard, 1,312 in the last. The old retry script's Heegner-point step is hopeless at this
  size (PARI stack overflow at 1 GB on k = −10354), which is why the quick retry skips it. An unsettled curve behaves
  as before: search, the note "Sage could not settle the rank", and the Bennett–Ghadermarzi citation; Run in Sage is
  still offered.
- **Checks**: `sage/mordell_ext_check.py` finds every point with x ≤ 10⁷ on all 180,000 curves by brute force (50,089
  points): each one on a settled curve is in the table, and every table point with x ≤ 10⁷ is found (65 table points
  have larger x). The four Bennett–Ghadermarzi curves Dot sampled (k = −51751, −24883, −50143, −21428) agree.
  `tests/mordell_ext_test.py` loads three curves per shard in both builds.
- **In the Analyzer**: `MT_EXT` (`{lo, N, step, url | b64}`), `MTX`, `mtGet(k)` (replaces every `MT.d[k]`; a first
  lookup in a shard starts loading it and the analysis is redone when it arrives; `__dio.state().busy` stays true
  meanwhile), `mtGetWait` for Claude's `lookup_mordell` tool, `mtN()` for the range named in texts. The site fetches
  `data/mordell-ext/NN.json.gz` (about 400 KB each, 3.6 MB in all); the artifact carries the shards inline without
  generators and torsion points (about 1.05 MB of base64), so its Mordell card shows no generators for these k.
- **Rational points on the artifact's shards** (Dot's report, 2026-12-09, fixed the same day): the artifact's shards
  carry no torsion list, and the rank-0 branch over ℚ read the missing list as "no torsion", so y² = x³ + 10404 was
  called unsolvable although (0, ±102) are on it (108 curves, 201 points affected; the site build was right). Now a row
  without a torsion list takes the torsion points from its integral points (rank 0: every rational point is torsion,
  and by Nagell–Lutz integral), requires exactly t − 1 of them, each verified, and gives no verdict otherwise. A rank
  > 0 row without generators says "infinitely many" as a cited verdict (`src: 'Sage table'`). `tests/mordell_ext_test.py`
  runs every rank-0 curve with torsion over ℚ in the artifact build; benchmark cases y² = x³ + 10404 and + 15625 over ℚ.
  Lesson: a slimmed data row must make "absent" different from "empty".
- **Benchmark**: before merging with main, 661 problems: 617 proven as written, swapped and scaled (4 more than
  before: Dot's four sampled curves are now proven via citation with no Run in Sage), 615 renamed (the norm form and
  x/y + y/z + z/x = n are timing-dependent there), 0 wrong. After merging (713 problems): 669 proven, 31 correct, 13
  no answer, 0 wrong; the rewrites of regimes 6 and 14 (the Mordell curves) 0 wrong.
- **To |k| ≤ 150,000** (Alon asked; same day): the same two passes on 100,000 < |k| ≤ 150,000 (2.6 hours, then 3.2
  hours of retries on 9,255 curves): 92,934 settled, 7,066 not (7.1%). The table now has 14 shards, 264,180 of 280,000
  curves settled, 73,514 points with y ≥ 0; 15,820 unsettled. Brute force to x ≤ 10⁷ on all 280,000 curves (73,701
  points) agrees. Site: 5.6 MB in all, one 400 KB file per use; artifact: 1.7 MB of base64 inline. The folder is
  `data/mordell-ext/`; `HI=150000 python3 sage/mordell_merge_ext.py data/mordell-ext shard*.jsonl retry.jsonl`
  rewrites only shards whose bytes change. The family wording `famHedge` now says "(except where a denominator
  vanishes)" when the problem has denominators.
- **Left**: the 15,820 unsettled curves. More 2-descent effort will not find huge generators; the sound way to close
  them is the Thue route Bennett and Ghadermarzi use (binary cubic forms of discriminant −108k, F(u, v) = 1 solved
  by PARI's `thue`), which needs no Mordell–Weil group. Extending to |k| ≤ 150,000 is the same run again (Alon asked,
  not urgent).

## Mordell table audit (2026-12-10)

Alon had the 10⁴ < |k| ≤ 10⁵ extension audited independently (ChatGPT; note and scripts in the project folder
`analyzer/mordell-audit/`). It found no wrong list but showed that three links of the proof were not certified. All
its claims were checked here and are right. What was done, for the whole table (|k| ≤ 150,000, the first 10⁴ included):

- **Rank** (5,110 rows labelled "analytic rank", from PARI's `ellanalyticrank`, a numerical test with no error bound).
  `sage/mordell_audit_rank.py`: for a rank 1 row, PARI `ellrank` seeded with the stored generator returns the upper
  bound 1 on 2,144 of 2,211 rows, an algebraic proof (these rows are now labelled `pari`); the bound stays 3 on 67.
  Those 67 and all 2,899 rank 0 rows have a certified nonzero L(E,1) or L'(E,1) (`sage/lvalue_cert.py`): exact
  conductor, root number and a_n from PARI; the sum 2·Σ aₙ/n·qⁿ, q = exp(−2π/√N) (with E₁(2πn/√N) in place of qⁿ for
  the derivative), in Arb ball arithmetic at 128 bits; tail after M terms at most 4q^(M+1)/(1−q) from |aₙ| ≤ 2n.
  Smallest certified lower bound: 5.31; most terms: 9.1 million. Certificates: `data/lvalue-cert-mordell.json.gz`.
  Gross–Zagier–Kolyvagin then gives the rank without any conjecture. The two rows of the Bremner–Macleod table with
  "analytic rank 0" (N = 84, 122) were certified the same way (L(E,1) ≥ 3.82 and 4.26).
- **Saturation**. `E.saturation(...)[0]` prints a warning and still returns points when eclib fails, and `E.gens()`
  saturates only at primes below 1,000. `sage/mordell_audit_saturation.py` reruns eclib on the stored generators of
  every positive-rank row with `max_prime=-1` and requires `ok`, index 1 and the stored rank: all 185,093 rows pass.
- **Integral points**. Sage's `integral_points` has an open bug report (sagemath/sage#27015, Cremona 2019: 12 points
  missed on 11 curves of his database, each just beyond a too-small bound on the Mordell–Weil coefficients; the fix,
  PR 43044, is not merged). Rerunning Sage cannot rule this out, so the table was compared with the published
  lists of Bennett and Ghadermarzi, who solved every |k| ≤ 10⁷ through Thue equations (`sage/mordell_bg_compare.py`;
  Alon, 2026-12-10: compare only, their data is not used or stored in the repo). **All 283,993 settled rows
  agree exactly**, except k = −10000, where their file has no row (it jumps from −9989 to −10007 at a seam) and the
  table has the solution (25, ±75). So no point was missed, and every list but that one has an independent check.
- **Labels and NOTES**: the 122 extension rows labelled `pari ellrank(4)` were computed at effort 2 and are now
  `pari ellrank(2)`; the description of the 239 `basis size mismatch` failures above was wrong and is corrected.
- **Unsettled curves** (`sage/mordell_unsettled_iso.py`): 220 more are settled, 199 with a generator carried over the
  3-isogeny from E₍₋ₖ/₂₇₎ when 27 | k and that curve is a rank 1 row (label `3-isogeny generator`; the rank bound 1
  is from ellrank and the saturation is strict, so the row does not depend on the source row being right), 21 by
  ellrank seeded with searched points. All 220 agree with Bennett–Ghadermarzi. A wider search (`ellratpoints` to
  height 20,000 on E_k and on E₍₋₂₇ₖ₎) found no further generator: 478 curves have rank bound 2 and one known point,
  184 curves with |k| ≤ 10⁴ have rank 1 and no point found. Unsettled now: 185 with |k| ≤ 10⁴, 15,602 above.
  Bennett–Ghadermarzi list solutions for 282 of these 15,787 curves and none for the rest; that is not shown.
- **Order of work for any further extension**: `mordell_shard.py`, `mordell_retry_quick.py`, `mordell_merge_ext.py`,
  then `mordell_audit_rank.py`, `mordell_audit_saturation.py`, `mordell_unsettled_iso.py`, `mordell_bg_compare.py`,
  and `mordell_audit_apply.py`, which refuses to write a row that lacks its certificate.
- **Still trusted, not proved here**: PARI's exact arithmetic and descent, eclib's saturation, Arb's enclosures,
  and, for the completeness of each list, Sage's elliptic-logarithm routine together with the agreement with
  Bennett–Ghadermarzi. A proof independent of both would be our own Thue solver (see "PARI/GP in the browser").
- **In the Analyzer**: `methodText` (certified L-values, `pari ellrank…`, `3-isogeny generator`), `MORDELL_RELIES`
  and the Mordell certificate now say what was certified and that the list matches Bennett–Ghadermarzi's.

## Scaled families and denominators (Dot's report, 2026-12-09)

`cubicApply`, rank-0 ternary cubic form: the families λP were built from the points P that pass the full verifier,
so a point excluded by a denominator took all its multiples with it: (x³ + y³ − 3xyz − 4z³)/(x² − 4) = 0 with
Positive was "no solutions" although (2k, 2k, k) is a solution for every k ≥ 2. The constraints are unchanged by
positive scaling; a denominator is not. Now P is tested against the constraints alone (`ok0`), and `badScales(P)` finds
the scales excluded by each denominator: restricted to the line λP it is a polynomial in λ, whose nonzero integer
(over ℚ: rational) roots are found by the rational root theorem. A denominator that vanishes on the whole line drops
the family; coefficients too large for the root search give no verdict. The verdict names P and says "except where a
denominator vanishes"; the certificate lists the excluded scales; the listed solution is the smallest allowed multiple.
Primitive over ℤ keeps the representative-only test. Over ℚ the multiples are now called rational, not integer.
`tests/cubic_scale_test.py`; two benchmark cases (717 in all). Lesson: "unchanged by scaling" has to be checked for
every condition the verifier applies, denominators included.


## Runtime solver: Thue equations and Mordell beyond the table (2026-12-10, Alon: "build the runtime method")

PARI/GP now runs **without a click** for two families (`rtPlan` / `rtRun` in app.js, after the cubic job and before
the proof rules), ℤ only, one equation, two variables:

- **Thue equation** F(x, y) = m, F irreducible of degree ≥ 3: `thue(thueinit(f, 1), m)`. Flag 1 certifies the class
  group and units, so no GRH. PARI decides irreducibility (`REDUCIBLE` → the other methods take it). A Thue equation
  already settled by a cited theorem (Bennett's binomial theorem) is tried too, quietly, up to degree 7 and 10 s, and
  the proof here replaces the citation.
- **Mordell's equation** y² = x³ + k when the table has no row (|k| > 150,000, or one of the unsettled rows): the
  classical reduction (Mordell; Bennett–Ghadermarzi 2015). A solution (X, Y) gives the form x³ − 3Xxy² + 2Yy³ of
  discriminant −108k with value 1 at (1, 0); the Hessian H = (b² − 3ac)x² + (bc − 9ad)xy + (c² − 3bd)y² is a covariant
  and H(1, 0) = 9X. So: list a form in every GL₂(ℤ)-class of forms with 3 | b, 3 | c and discriminant −108k
  (engine `mordellForms`), solve F(u, v) = 1 for each, X = H(u, v)/9 (`mordellFromForm`, which also checks that
  X³ + k is a square). **A missed class loses solutions silently**, so `mordellForms` lists *every reduced form*,
  duplicates included, from bounds derived in its header comment (not from a remembered table of inequalities):
  D > 0: Hessian reduced, a² ≤ 4P³/(27D), P ≤ √D, |b| ≤ 3a/2 + √P; D < 0: the complex root in the fundamental
  domain (tested numerically with slack, so a borderline form is kept), a⁴ ≤ 16|D|/27, |b| ≤ 3a/2 + (|D|/3)^¼,
  |c| ≤ 3a/4 + (|D|/3)^¼ + (|D|/4)^⅓ a^(−⅓); a = 0 separately; d from the discriminant (its discriminant in d is
  16P³ − 108a²D). Only one of F(x, y), F(x, −y) is kept (same X). Reducible forms are solved exactly in JS
  (`cubicFormSplit`: F = L·q, L = q = ±1), irreducible ones by PARI. No Mordell–Weil group is needed.
- **Validation** (`tests/mordell_thue_validate.js`, WebAssembly PARI in node, 4 shards): all 300,000 curves
  0 < |k| ≤ 150,000. **All 284,213 settled rows agree exactly; 0 differences, 0 timeouts**; mean 27 ms per curve,
  slowest 11 s (four processes at once), at most 70 forms. The 15,787 unsettled rows were all solved too, and
  `tests/mordell_thue_bg_compare.py` (compare only; nothing of theirs stored) finds them all equal to
  Bennett–Ghadermarzi's lists (282 have solutions). Beyond the table, a sample of 16,785 curves with 150,000 < |k| < 10⁶ (2,685 with solutions) is equal to their
  lists as well. Raw output: project folder `analyzer/mordell-thue/`. Not yet
  done: putting those 15,787 lists into the table (they would need a row format without rank and generators). `tests/mordell_thue_test.js` (classical lists, form checks, `cubicFormSplit` against brute
  force) and `tests/runtime_ui_test.py` (both builds).
- **Deadline and honesty**: budget 4 × Time limit (20 / 60 / 240 s) including loading PARI; past it the PARI worker is
  terminated (`pariStop`) and the card says "too hard in N s", claims nothing, and offers **Keep going (up to 5
  minutes)** (`S.rtLong`, reset when the equation changes). Solved Thue equations are cached for the visit (`RTC`), so
  Keep going resumes. Listing the forms costs about |D|^¾ steps: the default cap (`maxWork` 6·10⁷, about a second)
  reaches |k| ≈ 10⁸, Keep going (1.5·10⁹) about 10¹⁰; beyond that the card says "too large". Progress
  ("Thue equation 3 of 17") shows in the verdict line. A new analysis stops a running PARI.
- **Safety net**: `finish` refuses the result if any listed tuple fails exact substitution or if a solution already
  known (search, session) is missing from the list; PARI's output line must parse completely or nothing is used.
- **Labels**: basis `verified` with `basisHow`: "proven by the Analyzer (PARI thue, unconditional)"; no suffix when
  every form was reducible (no PARI involved). The glossary says what is trusted (PARI's implementation; real
  arithmetic with rigorous bounds). `C.rt` verdicts come ahead of a famous-equation citation in `verdict0`.
- **Claude artifact**: PARI cannot load there; the card says so and links to
  `affinemess.com/diophantine-analyzer.html#eq=…` with the equation (see "Links to a problem"). A Mordell k whose forms are all reducible is
  still solved there.
- **Benchmark** (740 cases, site build): as written, swapped and scaled 696 proven (562 by the Analyzer, 134 cited),
  30 correct not proven, 14 no answer; renamed 694 (the two known rename gaps); 0 wrong in all four. Before: 673 of
  717 (531 / 142). Of the 44 cases unproven before, 3 were Thue equations and are proven now (x³ − 3xy² − y³ = 1
  twice, x⁴ − 8y⁴ = 1); 7 Thue cases moved from cited (Bennett) to proven by the Analyzer; 20 of the 23 new cases
  are proven and 3 are too hard on purpose. For PARI a Thue equation is oriented so that the leading coefficient is
  the smaller one (the renamed x³ − 1003x²y + … = 1 timed out before that). Results: project folder
  `analyzer/benchmark-2026-12-10/`. Regime 23 (23 cases); `__dio.state()` has `rt` and stays `busy` while the runtime solver may still
  come (`S.rtWait`). `__dio.rtBudget(ms)` sets the budget in tests. Examples menu: four new entries (easy Thue, easy
  Mordell, a Mordell that needs Keep going, a Thue too hard for a browser).
- Timings (browser, PARI loaded): Mordell k ≈ 10⁶: under a second; k = 10⁹ + 1: about a minute, one Thue equation
  takes most of it; x³ − 1003x²y + 7xy² − 11y³ = 1: a few seconds; the same with 10007: minutes; with 1000003: not
  within 5 minutes. Degree is not the obstacle (x¹³ − 2y¹³ = 1 takes a second); a large regulator is.
## Curves of genus 1 on a surface: elliptic fibrations (2026-12-10, Alon)

Alon's prompt: Gram Zeppi's Quora answer on a/(a²+1) + b/(b²+1) = c/(c²+1) finds positive rational points by fixing
c and working on the fibre, an elliptic curve. "Not a way to find all rational points, but a good way of finding some";
consider the corner cases, and tell the user that it was tried whether it succeeded or failed.

**What runs** (`fibrationFinder` in the engine, worker job `fibration`, started by `fibJob` after everything else,
unless the problem is completely settled):

- One equation of degree ≥ 3 defining a surface: three unknowns over ℚ, or a homogeneous equation in four unknowns
  (ℤ or ℚ; points are primitive integer tuples up to sign). The affine case is homogenized with a fourth coordinate w.
- Pencils of planes L₁ = t·L₂, with L₁, L₂ among the coordinates and xᵢ ± xⱼ (58 pencils after removing duplicates;
  with w a coordinate, "x = t" and "x + y = t" are pencils). The plane gets a basis whose first two vectors span the
  base line L₁ = L₂ = 0, so a base line lying on the surface shows as a power of the third coordinate and is divided
  out. That is how Euler's quartic a⁴ + b⁴ = c⁴ + d⁴ works: the planes through one of its lines leave plane cubics.
- A fibre is used when it is a plane cubic (smooth: genus 1; with a rational singular point: a rational curve), a conic,
  or of degree 2 in one plane coordinate y: A y² + B y + C with D = B² − 4AC = S²·D₀, D₀ squarefree (Yun's algorithm,
  checked by multiplying back). Then v² = D₀(x), v = (2Ay + B)/S: genus 1 when D₀ has projective degree 4, a conic
  for degree 2, two graphs for degree 0, genus ≥ 2 beyond (not used). Where A(x) = 0 the equation is linear in y and
  v = B/S is its root y = −C/B (the other root is at infinity).
- **Everything of genus 1 becomes a plane cubic**, so one group law serves all (`cubicGroup`, integer chord and
  tangent). v² = quartic with a rational point: move the point to X = 0 (a unimodular change of the binary quartic),
  E(0) = V₀². If V₀ ≠ 0, V = V₀ + X·s gives the cubic e₄X³ + e₃X² + e₂X + e₁ − 2V₀s − Xs² = 0; if V₀ = 0, U = 1/X,
  W = V/X² gives W² = e₁U³ + e₂U² + e₃U + e₄ (this covers a cubic D₀: the point at infinity). `smoothCheck` must prove
  the cubic smooth, or the fibre is skipped.
- Rational points on the cubic: small height (`cubicPoints`), points of the quartic model of small height, and the
  solutions already found (they also choose which planes to look at first when there are constraints). With one point
  as origin, another whose first 12 multiples are not the origin has infinite order (Mazur). Its multiples, and their
  sums with the other points, are carried back to the surface and **each is verified in the user's equation**, with
  constraints and denominators.
- Rational fibres give families too: lines through a point of a conic, or through the singular point of a cubic.
- Threefolds (four unknowns over ℚ, or five homogeneous): cut by a hyperplane first (an unknown set to 1, 2, 1/2, 0,
  −1, 3, −2; or xᵢ = 0, ±xⱼ, 2xⱼ, xⱼ/2), skipping cuts the constraints rule out. Dimension 4 and more: not attempted.

**Why "infinitely many" is proven** (restated 2026-12-11 after the independent audit; see "Audit of 2026-12-10" below).
A point B of infinite order gives infinitely many rational points on the fibre; the map back to the surface is not
constant and is defined outside finitely many of them. Which of them are solutions:

- *No sign, nonzero or distinct constraint, and no denominator that is non-homogeneous in a homogeneous problem:* all
  but finitely many (a denominator is nonzero at a verified solution on the irreducible curve, so it has finitely many
  zeros there). This is the only case where "all but finitely many" is said.
- *Otherwise:* a **witness**, a generated point that is a verified solution meeting every condition strictly, plus
  density. For a rational point Q of the elliptic curve, the points Q + 2nB are dense in the real component through Q
  (2B lies in the identity component, a circle, and has infinite order; translates reach the other component, so the
  multiples of B need not). For a rational curve, rational slopes are dense. Signs, nonzero, distinct, and (affine
  case) nonzero denominators hold at the witness, hence on a small arc around it. So infinitely many rational points
  are solutions; infinitely many others may fail. The witness must lie on the parametrized component: on a direct
  conic the starting point is shown but does not count as a witness (a pair of lines: projections from a point of one
  line land on the other).
- *Primitive tuples* (homogeneous equations) are arithmetic, not an open condition: the whole tuple is cleared of
  denominators and divided by its gcd; distinct projective points give tuples distinct up to sign.
- *A denominator that is not homogeneous, in a homogeneous problem* (e.g. (x²w − yz²)/(z − 1) = 0) is evaluated at the
  primitive tuple, which is not continuous in the point, and the admissible points are not an open set (the excluded
  (1, m, m², 1) tend to the admissible (0, 0, 1, 0)). Argument: write the denominator D as a sum of homogeneous parts
  and let D_top be the part of highest degree k that does not vanish identically on the cone over the curve (D does
  not vanish identically there, since the witness is a solution). D_top has finitely many zeros on the curve; on a
  closed arc V near the witness that avoids them, with points normalized to max norm 1, |D_top| ≥ ε and the lower parts
  are bounded, so for a primitive tuple v = h·r with r in V, D(v) = h^k (D_top(r) + O(1/h)) ≠ 0 once h is large. Only
  finitely many integer tuples have bounded height, and V holds infinitely many rational points, so infinitely many
  primitive tuples pass. The sign conditions are unaffected by positive scaling.
- *Nonnegative* is tested as Positive, except for unknowns that are 0 on the whole plane of the fibre (the plane's
  basis has 0 in that coordinate, or the threefold was cut by that unknown = 0): those may stay 0 and the others must
  be positive at the witness (`zeroVars`). With Positive or Nonzero such a fibre is still rejected.

With no witness the result is "unconstrained": reported, no verdict.
Over ℤ with a non-homogeneous equation the method is not used: a genus-1 curve has finitely many integer points.

**The card** ("Plane sections of the surface", in Certificates & checks, `fibCard`; renamed 2026-12-10 after Dot's note: the pencil count is a quick screen by shape at two sample planes and proves nothing about genus, so the card reports "screened N pencils, examined K planes individually, confirmed G sections of genus 1"; on y^2 = (x+z+1)^3 the screen names 55 candidate pencils and G = 0, status `noconfirmed` when nothing else is found) is shown whenever the method
was considered: found (with the plane, the minimal model when its numbers are small, the points A and B, the count of
solutions generated); found but not under the constraints; only torsion points; no rational point; no fibration among
the pencils (x⁴ + y⁴ + z⁴ = w⁴: Elkies's fibration is not a pencil of planes); not attempted, with the reason
(integers, dimension, size). It always lists what was tried. No card when the problem is completely settled. The
verdict is set only when nothing else gave one (`fibApply`); otherwise the card stands beside the other answer.

**Limits and gotchas.** The minimal model is computed only when the cubic's coefficients are below 10⁷: `factor` (rho)
does not watch the clock, and one fibre once took 16 s there. Time: 2 s + 0.3 × Time limit, at most 12 s; 2.5 s when
another method already answered. The Brudno sextic (a fourfold) only gets the "not attempted" card: its families live
on surfaces cut out by further equations, so it needs systems, which this does not take. Not done: fibrations that
are not plane pencils, sections over ℚ(t) (families in a parameter, as in Zeppi's answer), rank beyond "one point of
infinite order", systems of equations defining a surface.

Tests: `tests/fibration_test.js` (node). Benchmark regime 24 (15 cases): 14 proven, 3 before this.

### Audit of 2026-12-10 (independent, sent by Alon 2026-12-11)

The note and its regression programs are in `tests/fibration_audit/` (`python3 tests/fibration_audit/run-regressions.py
src/engine.js`; all five suites pass since this change; on the audited code two failed, as the note says). Its
programs find private functions by exact source markers (`function fibrationCore(P, F4, d, shape, names, userOf, seeds,
opts) {`, `function fibWhy(o, f) {`, `function fibApply(P, o) {`, `function fibCard() {`): keep those signatures, or
update the programs with the change. No false "infinitely many" was found; what was wrong and what changed:

- **EF-01, lost witnesses.** On a homogeneous threefold cut by q·xᵢ = p·xⱼ the four kept coordinates were made
  primitive before xᵢ was restored, giving (1, 3, 5, 7, 1/2) instead of (2, 6, 10, 14, 1), which `verify` then rejected.
  Now every coordinate is restored first, then denominators are cleared and the whole tuple divided by its gcd.
- **EF-02, EF-04, wording of the proof.** "All but finitely many of them are solutions" was false under sign
  constraints and with excluded denominators, and primitivity was called an open condition. `fibWhy` now gives the
  argument above (`admit`).
- **EF-03.** The `noconfirmed` text said every examined section was singular. `smoothCheck` can return "unknown" for a
  smooth cubic, so the card now says no section of genus 1 was certified, and the counts separate rational or
  reducible sections (`genus0`), smoothness not certified (`unknown`), other shapes (`other`) and failures (`errors`).
- **EF-05.** `torsion` is reported only when every point found on the curve was tested; points over 45 digits or a
  test cut short by the clock give `uncertified` (status and card: "no point of infinite order certified").
- **EF-06.** One of the six coordinate changes in `smoothCheck` had determinant 0 (a wasted attempt, never a false
  certificate). Fixed, four more added, and all are filtered by a nonzero determinant. The audit's cubic
  x³ − 3x²y + 3y³ + 9xyz − 9y²z − 3z³ is now certified smooth. `order` no longer computes a 13th multiple.
- **EF-07.** Nonnegative boundary fibres, as described above.
- **Not done (EF-08 and the certificate):** points where the chart maps are undefined and a vertical line inside a
  double cover are still skipped (discovery only); the proof card still records the fibration claim as a computation
  that `replay_card.py` does not replay. The audit's section 7 lists what a replayable certificate should hold.

## Examples browser (2026-12-10)
- The Examples dropdown is gone; the top bar's **Examples** button opens a drawer (`#expane`, same mechanics as About, 1080px
  wide; `#examples` in the URL opens it). Code: `EX_SECTIONS`, `EX_EXTRA`, `EXAMPLES`, `loadExample` and the "examples drawer"
  block in app.js; styles `.am-examples`, `.ex*` in app.html.
- An example is `{ t title, e equations, d, c, v, n one-line note ($…$ is TeX), g tags }`. The first tag is its section (a kind
  of equation, `EX_SECTIONS`, optional blurb `b`); the others are extra sections or themes (`EX_EXTRA`: famous, open, no
  solutions, rational, PARI, 3D). One tag is active at a time; the search box filters by words in title, note, equation and
  tag names. Under a section's tag its own examples come first, the rest under "Related, from other sections".
- Notes state only what is known or what the benchmark confirms the Analyzer does; keep them that way.
- Rule kept: every example is a benchmark case with the same equations, domain and constraints. `node tests/examples_test.js`
  checks it (and that equations parse, tags are declared, titles are unique). 68 examples at the start; the 19 new ones were
  chosen among existing benchmark cases, so the benchmark did not change.
- Tests reach examples through `__dio.examples()` and `__dio.example(i)`; tests/math_text_scan.py scans the drawer too.

## The report's structure (2026-12-10, Alon: redesign for a structure users can follow)

One order for every result, polynomial or exponential. The mockup Alon approved is in
`/mnt/project-files/analyzer/results-redesign/` (project files, not this repo).

- **Problem** (`#problem`): the equation as typed, then Unknowns / Domain / Constraints / Kind.
- **1 Answer** (`#answer`; the box is `#verdict` with `#vhead`, `#general`, `#solutions`, `#rests`): a status label
  (Settled / Partial / Open, a dot marker, never a filled box), one sentence, the general solution when there is one,
  the solutions, then **What this rests on** (`restsRows`): one claim per row, tagged Proven, Proven cited, Cited,
  Conditional, Searched, Not known. The main row carries `class="main"` and `data-label` (the old basis label; tests read it).
- **2 How it was obtained** (`#checks`, `renderChecks` / `howHtml`): numbered steps in the order they happened (read,
  kind, the argument, the method cards, catalog, search, verification), then **Not used** with a reason per method.
  The existing cards are turned into steps by `cardToStep`: a card's `<h4>` is the step title, its badge the outcome
  chip; a folded card, a body starting "Not needed:" / "Not available:" / "Not applicable:", or a badge "not attempted /
  not run / not used" lands under Not used. So a new method only has to produce a card, as before.
- **3 What you can do next** (`#next`: `renderOffers`, `renderElsewhere` → `codeOffer`, `renderClaudePanel`,
  `renderKeep`, `renderContribute`): offers grouped Verify / Discover / Understand / Keep and contribute. Every offer
  is `offer({ title, get, why, body })`: the title is the result the visitor gets, "You get" and "Why" are mandatory.
  The code offer is never "compute elsewhere": its title depends on the state (confirm a settled answer, settle an
  unsettled one, compute the rank, search further), "You get" is the engine's `about` text; each tool shows its
  actions and keeps its code in a fold (`codeFold`; Copy reads it folded).
- **About this kind of equation** (`#classes`): the classification cards, marked "the class, not your equation".
  `placeClasses` moves it into the right column (`#rail`, under the picture) at 1400px and wider, to the end of the
  report otherwise. Cross-references look in both (`xrefTarget`).

Rules (Alon): a fact appears once (the count is in the headline, not again above the chips; source tags on chips only
when the sources differ; "verified" is one row under What this rests on). Filled means on (Alon, 2026-12-31;
until then every report button was filled): an action is never filled, the main one of a row (its first button) has the
accent outline, and a mode with a word on it (the constraints, Trivial solutions) carries a switch (`.am-sw`) and keeps
its label. Still true (Alon, 2026-12-15): a badge, tag or status label is never filled (`.badge.complete` /
`.badge.ok` are ink text in an ink outline). `tests/fill_rule_test.py` checks that only choices that are on are filled. A named work or algorithm is a link where it is named.
Results from the Analyzer's own table of Mordell curves are "Proven" by the Analyzer (`v.table`, basis `verified`),
with Bennett–Ghadermarzi as "also checked against"; the curve database stays cited. "Submit a solution (or a
comment)" is on every result, exponential ones included (those are checked with `xVerify` and kept for the visit).
`setHtml` re-renders a pane without closing the folds the visitor opened.
## The status label (2026-12-15, Alon: "Settled" only for a complete description of all solutions)

Alon's report: $x^3 + y^3 + z^3 = 1$ said "Settled", though only families are known. The old label had three words in
use (Settled, Partial, Open) and gave Settled to every proof of "infinitely many". Now the label is a head word and a
phrase (`GRADES`, `gradeOf`, `headHtml` in `src/app.js`); `verdict()` adds `v.g` and `v.open`, and `__dio.state()`
returns them as `g` and `open`:

| `g` | Label |
|---|---|
| `none` | Settled: no solutions, proven |
| `list` | Settled: complete list of solutions, proven |
| `general` | Settled: general solution giving every solution, proven |
| `fin0` | Partial: finitely many solutions, proven; none found |
| `finsome` | Partial: finitely many solutions, proven; some found, list not proven complete |
| `inf` | Partial: infinitely many solutions, proven; no description of all of them |
| `inf0` | Partial: infinitely many solutions, proven; none found yet |
| `unk0` | Unknown: no solutions found; not known whether any exist |
| `unksome` | Unknown: some solutions found; not known whether there are others, or infinitely many |

- **Open problem** replaces the head word Unknown (`v.open`) only when the catalog of known results records the
  question as open (a note with `status: 'open'`: three cubes for 114, Brocard). "Unknown" is not "open": most
  equations the Analyzer cannot finish are only beyond what it did.
- `v.b` is unchanged: it is the class of the claim that was proven (`complete` still covers "infinitely many, proven"),
  and the benchmark scores it as before. The grade is what the visitor reads. Tests about the label read `g`.
- An infinite answer is `general` when `C.param` is a general solution (not `familyOnly`), or the sentence says "the
  general solution is below", or it describes every solution in words (`EXACT_RE`: "exactly the multiples", "all of
  the form", "every solution is"); otherwise `inf`. So **a new solver that describes every solution must set
  `C.param` without `familyOnly`, or use one of those sentences**; a family that is not everything sets `familyOnly`.
  An elliptic curve of positive rank over $\mathbb{Q}$ is `general` when proven generators are shown, `inf` when only
  the rank is known (congruent numbers, "a point of infinite order").
- A verdict with basis `conditional` (BSD, GRH) is graded by what is proven without the hypothesis: Unknown or Partial.
- `inf0` is only for a sentence that says "none was found" (Hasse–Minkowski existence); a solution too large to list
  (Bremner–Macleod, the cattle problem) counts as found.
- The label carries the status and the sentence only the specifics, so `headHtml` drops from the sentence what the
  label says ("Complete:", "completeness not established", "not all solutions", a bare "No solutions."). `v.t` itself
  is unchanged (tests and proof cards read it).
- `inf` answers get a "Not known" row: a description of all the solutions.
- Test: `node tests/status_label_test.js`. A run of all 933 benchmark cases (2026-12-15) gave Settled 674
  (list 368, none 205, general 101), Partial 205 (inf 197, finsome 6, fin0 2), Unknown 49, Open problem 3.
## A polynomial equal to a product of prime powers: coprime factors (2026-12-10, Alon: x(x+1) = 2^a)

Alon's case: $x(x+1) = 2^a$ was only searched (two solutions, "completeness not established"). The general method is
`xCoprime` (engine), for $F(x) = c\,p_1^{e_1} \cdots p_k^{e_k}$: one polynomial variable $x$, exactly one term with
exponent variables, whose bases are numbers (so $6^a$ and $2^{a+b}$ are fine); `copShape` recognizes it.

- **Proof.** $F = (\text{content}) \prod f_j^{k_j}$: linear factors from the rational roots, the rest as one factor
  (`copCore`). Each $f_j(x)$ divides the right side, so it is $\pm$ (a divisor of the part of $c$ prime to the $p_i$)
  times powers of the $p_i$. $\gcd(f_i(x), f_j(x))$ divides $\mathrm{Res}(f_i, f_j)$, and $f_j(x)$ is never divisible by
  $p^{k+1}$ when $f_j$ has no root modulo $p^{k+1}$ (`copVmax`, which also settles one-factor cases such as $x^2 + 1 = 2^a$).
  So for each prime, only its "owner" (the factor where its exponent is largest) can hold a high power. Every choice of
  owners is a case: a factor that owns no prime takes finitely many values, solved exactly; if every factor owns a prime,
  a linear factor $f_i = a_1x - b_1$ and a factor $f_j$ with $a_1^d f_j = h_d f_i^d + h_0$ (always so when $f_j$ is linear;
  also $x$ with $x^2 + 1$) give a two-term equation $c_1U_1 + c_2U_2 + c_0 = 0$ between products of powers of disjoint sets
  of primes.
- **Two-term equations** (`copTwoUnit`): same signs → bounded; one prime a side → `xPillai`'s sieve; $|c_0| \le 2$ →
  `xStormer` (Lehmer's bound: the verdict is then "relies on cited results"); a prime of a side dividing $c_0$ is split
  off (exponent 0, or moved into the coefficient and divided out). Anything else is not settled and the whole method
  declines (returns null), so the page falls back to the search as before. Nothing is claimed from a partial case list.
- **Candidates** are put back into the equation and the exponents solved exactly; every solution passes `xVerify`, which
  applies the constraints. So Positive, ≥ 0, ≠ 0, Distinct and gcd = 1 only filter a complete list.
- **Over ℚ** (`X.domainAsked`, set by `buildExpo`): the exponents stay nonnegative integers, so the right side is an
  integer and a rational $x$ has denominator dividing the leading coefficient $L$; the proof is run for $y = Lx$ with
  $L^{d-1}F(y/L)$. `qExtra` holds the rational solutions that are not integers ($2x(2x+1) = 2^a$: $x = 1/2$), `qNote` the
  Domain text. A non-integer solution goes through `checkConstraints` as a whole rational tuple (Dot, 2026-12-11: the
  first version checked the constraints by hand there and skipped Distinct, so $(2x+1)(2x+2)(2-2x) = 2^a3^b$ with Positive
  and Distinct listed $(1, 1, \tfrac12)$; tests/coprime_test.js now compares all 16 constraint sets with an independent filter).
  This is the one place where an equation with exponent variables is answered over ℚ; everywhere else the
  verdict is still downgraded to "over the integers" there. Not with gcd = 1.
- **App** (four hooks, kept small because the results page was being redesigned at the same time): `E.cop` in `runExpo`,
  `expoSettled`, `expoSolutions`, and `copV()` in `expoVerdict` (after a local obstruction over ℤ, before the Mordell
  reduction, so $x^2 - 1 = 2^a$ is now proven here instead of resting on the table). The proof text is built by the
  engine (`copText`). `xNotes` adds the card "A polynomial whose values are products of fixed primes" (finitely many:
  Pólya, Siegel, Mahler) when $F$ has two different roots.
- **Not done:** two-term equations with several primes on a side and a constant other than $\pm 1, \pm 2$ after the
  splitting ($x(x+5) = 2^a3^b7^c$ leads to $2^i3^j - 7^k = \pm 5$): that is the general S-unit equation, which needs Baker
  bounds and lattice reduction (de Weger). A nonlinear factor that is not a binomial in a linear one. More than one
  polynomial variable ($xy = 2^a$, $x^2 - y^2 = 2^a$: infinite families by distributing the primes), which would be a
  families answer, not a finite list. Exponent variables on the polynomial side.
- Tests: `tests/coprime_test.js` (fixed cases; 273 random equations settled, all equal to brute force over $|x| \le 30000$;
  the two-term solver alone). Benchmark regime 25 (32 cases, counts from an independent brute force): 31 proven (27 here,
  4 cited via Lehmer), 1 found (the known gap above). Example "Three consecutive integers from 2s and 3s".

## Answers in the letters as entered; Lebesgue–Nagell credits and descent (2026-12-11, Alon)

Alon's report: $x^2 + 19 = y^5$ was answered $(x, y) = (55, \pm 22434)$ and credited to Bugeaud–Mignotte–Siksek.

- **The cause was general.** `standardNames` renamed the variables to the family's standard roles ($y^m = f(x)$), so the
  page analyzed $y^2 + 19 = x^5$, while the Problem line (new in the results redesign) shows the equation as entered. Every
  solver had verified its tuples, but against the renamed problem. $x^2 = y^3 - 2$ was shown as $(3, \pm 5)$ too. The
  benchmark could not see it: it compares solutions up to order and sign.
- **Rule now:** when the letters entered are already standard ones and only their roles differ, nothing is renamed
  (`run`, app): the whole page speaks the user's $x$ and $y$. Other letters ($a^2 + 19 = b^5$) are still renamed, and the
  page says so twice: an "Analyzed as" row in the Problem block (with the map), and "In the letters you entered, …"
  above the solutions. `S.P0` is the problem as entered, `S.back` the map.
- **The check** (`satisfiesEntered`, in `allSolutions0`; `xVerify` in `expoSolutions`): every tuple is substituted into
  `S.P0` before it is shown. A failure is not shown, is counted, and the page prints "Check failed" (`rejectedNote`).
- **Tests:** `tests/entered_check_test.js` (browser; 29 equations with the roles of the letters exchanged or other letters:
  each shown solution is substituted, in the order of the heading, into the equation as typed).
  `tests/benchmark.py --rewrite perm` reruns the benchmark with the letters cyclically exchanged.
- **Credits for $x^2 + D = y^n$, $D \le 100$** (`lnCredit`, app; source: the introduction of BMS 2006): BMS tabulate
  every $D \le 100$ but solved 19 of them (7, 15, 18, 23, 25, 28, 31, 39, 45, 47, 60, 63, 71, 72, 79, 87, 92, 99, 100).
  Cohn (1993) settled 77 ($D = 19$ in Cohn 1992, which has the solution $22434^2 + 19 = 55^5$), Mignotte–de Weger (1996)
  74 and 86 for the exponent 5, Bennett–Skinner (2004) 55 and 95. The card names the solver and BMS as the table.
- **Descent** (`lnDescent`, engine; proof text `lnDescentCert`, app): for a fixed $n \ge 3$ the Analyzer now proves the
  answer itself where the classical argument works, for any $D \le 10^6$, not only $D \le 100$. Even $n$: a difference of
  two squares. Odd prime $p \mid n$: $D$ squarefree, $D \not\equiv 7 \pmod 8$, $p \nmid h(\mathbb{Q}(\sqrt{-D}))$ (reduced
  forms counted, `classNumberNeg`), $(D, p) \ne (3, 3)$; then $x + \sqrt{-D} = \alpha^p$, the coefficient of $\sqrt{-D}$
  gives $b = \pm 1$ and a polynomial in $a$ equal to $\pm 1$ (or $\pm 2^p$, $a$ odd, when $D \equiv 3 \pmod 4$), whose
  integer roots are found exactly (`polyIntRoots`: real roots isolated between integers through the derivative's).
  When it does not apply and $D \le 100$, the table is cited as before; beyond that the page only searches.
  For $D \le 100$ the descent must reproduce the table's rows or the solver says nothing.
- **Checked:** `tests/lebesgue_nagell_test.js`: the descent equals the BMS table on all 2,041 pairs $(D, n)$, $D \le 100$,
  $n \le 30$ where it applies; 41 brute-force solutions with $100 < D \le 3000$ are all in its lists. Class numbers equal
  PARI's `qfbclassno` for all 12,160 squarefree $D \le 20000$. $x^2 + 163 = y^5$ (none) and $x^2 + 341 = y^5$
  ($\pm 2759646, 377$): PARI `nfroots`/`thue` on the same polynomials, and a search to $y = 2 \cdot 10^6$.
- **Not done:** $D$ with a square factor or $D \equiv 7 \pmod 8$ beyond the table (the factors are no longer coprime;
  Cohn treats some), $p \mid h$ (Mignotte–de Weger's case; needs Thue equations over the class group), and the exponent as
  an unknown for $D > 100$ (needs a bound on $n$: linear forms in logarithms or the modular method, as in BMS).
- Benchmark regime 26 (12 cases).


## Fermat's lines and denominators (Dot's report, 2026-12-11)

`theoremSolver` (Fermat's equation $ax^n + by^n + cz^n = 0$, coefficients $\pm 1$): every solution has a zero coordinate,
so the solutions lie on lines $t \cdot u$ through the origin. The shortcut decided "infinitely many" by testing $t = \pm 2$
with the full verifier, so a denominator that vanishes at exactly those two members hid the whole line:
$(x^3 + y^3 - z^3)/(x^2 + y^2 + z^2 - 8) = 0$ was "Exactly 7 solutions" although $(t, 0, t)$ works for every $t \ne \pm 2$.
The same mistake as the rank-0 cubic (see "Scaled families and denominators"), in a second place.

- Now $t = \pm 2$ is tested against the constraints only (they are unchanged by scaling, except Primitive over ℤ, which
  $t = 2$ fails, leaving the separate check of $t = \pm 1$ with the full verifier). The denominators are restricted to
  the line by `lineBadScales(P, u)` (hoisted from `cubicApply`, which now calls it too): a denominator that vanishes
  identically drops the line; otherwise its integer (over ℚ: rational) roots are excluded and shown in the general
  solution as $t \ne r$ or $t \notin \{\dots\}$; coefficients too large for the root search give no verdict from here.
- The verdict says "(except where a denominator vanishes)" when some $t$ is excluded; with no line left it says the
  denominators (not "the constraints") rule the solutions out. Samples are the smallest allowed $|t|$ on each line.
- **Other shortcuts, checked the same day** with 61 denominator variants (quadrics, Pell, linear, binary quadratic
  families, the descent families of $x^4 \pm y^4 = z^2$, weighted scaling, Darmon–Merel shapes, Mordell, Markov): no
  other wrong verdict. Finite lists are verified point by point, and families either came from a verified seed (so a
  denominator is not identically zero on them) or go through `famConstrain`, which drops a family where a denominator
  vanishes identically. What several did was describe a family or "general solution" with no word about the members a
  denominator removes ("$(t, 0, \pm t^2)$ for every integer $t$" with $x - 1$ below; Pell and linear general solutions;
  the two-family binary quadratics; $\lambda$-scaling of a seed). `verdict()` now appends "(except where a denominator
  vanishes)" to every infinite-family verdict of a problem with denominators (`denHedge`), unless the solver computed
  the excluded members exactly and says so itself (`C.denExact`: the Fermat lines and the rank-0 cubic).
- Rule: a test of one or two members of a family may be run only against conditions that are unchanged along the family.
  Denominators never are; restrict them to the family and look at the polynomial.
- Tests: `tests/fermat_den_test.py` (15 cases, site build; `__dio.general()` returns the TeX of the general solution).
  Benchmark: 7 cases in regime 18 (813 in all).

## Examples audit (2026-12-11, external audit by ChatGPT that Alon shared)

Every card, section introduction and tag of the Examples drawer was audited; 11 corrections and 14 clarifications were
proposed, plus four glossary items. Each was checked here before it was applied (numbers recomputed, the Analyzer's
answer read for the example). The wording is ours, not the audit's.

- **Rule for card notes, sharper than before:** a note must be true for the equation, domain and constraints the card
  loads, not for the textbook version of the problem. Catalan's card loads Positive, which allows exponent 1, so the note
  says so (the engine already gave those families). "Smallest solution" names its measure and says "positive" where
  $(\pm 1, 0)$ exists. A year attached to a result is the paper's year unless the discovery date is certain. A note
  about a runtime example says what the Analyzer does if PARI/GP does not finish; it never promises that it will or will not.
- **Numbers in the Mordell introduction** (284213 settled of 300000, 15787 not) come from the data files;
  `tests/examples_test.js` now recomputes them, so extending the table without editing the text fails the test.
- The Thue introduction now states the hypotheses (irreducible form, integer coefficients, $m \ne 0$):
  $(x - y)^3 = 1$ has infinitely many solutions.
- Tags renamed: "Solved by PARI" is "PARI/GP in your browser" (two of its four examples are there because PARI/GP does
  not finish), "Elliptic curves" is "Elliptic and genus 1 curves" (Selmer's cubic has no rational point).
- Glossary: "Proven" no longer says "no floating point, no step taken on trust" (PARI/GP uses real numbers with rigorous
  bounds; the Mordell table is precomputed in Sage); Selmer's example is described with nonzero solutions; BSD's known
  cases are stated by order of vanishing; the quadratic certificate is described by the odd-power argument the checker
  really uses (a Jacobi symbol $-1$ forces a prime with $(-d/p) = -1$ to an odd power in $H$).
- Result text: "precomputed for all $0 < |k| \le N$" was false (the table has gaps); it now says the table holds this curve.
- Not taken from the audit: "Open problems" keeps its name (the Erdős–Straus card now says that the case $n = 13$ is
  settled); the audit's replacement glossary texts were not copied (they dropped the explanation of what PARI's Thue
  solver does); its statement of an arXiv revision date for Booker–Sutherland was not used (the card says "as of 2026").
- Defects found while reading the Analyzer's answers for the cards, fixed in the same commit:
  - the chip on a long rational solution counted the "/" as a digit (Zagier's triangle showed "50, 48, 95 digits"; now
    "25/24, 24/23, 48/46 digits");
  - an integral point built by the group law (for $y^2 = x^3 + 1000000001$: $2P = (2250000002000, \pm 3375000004500000001)$)
    was named in the elliptic-curve step but missing from Solutions, because the solution list's memo key did not see
    `S.res.known.sols` grow; such points are now labelled "engine", not "literature";
  - for an equation already in Weierstrass form the step said the map to the model "has denominators";
  - `replay_card.py` in prose was read as mathematics by `uniMathSplit` (five KaTeX errors in the glossary): an underscore
    between two words is now prose.

## Descent in a quadratic field; two proofs of one equation (2026-12-11, Alon)

Alon's question: can the Analyzer solve an equation by factoring it over a number field and arguing with the class group
and the units? Until now only `lnDescent` did ($x^2 + D = y^n$, $D$ squarefree, $D \not\equiv 7 \pmod 8$, $p \nmid h$). Now
there is a general method for one family, and a way to show two proofs of the same equation.

- **Family** (`DE.qdShape`, engine): $Ax^2 + Bx + C = m\,y^n$, one equation, two unknowns, over ℤ, $n \ge 3$ with an odd
  prime factor $p \le 19$ (the smallest is used), $B^2 \ne 4AC$. Completing the square: $X^2 + D = M\,W^p$ with
  $X = \mathrm{den}\cdot x + \mathrm{off}$, $W = y^{n/p}$. This contains every Mordell equation ($n = 3$), Lebesgue–Nagell with
  any $D$ of either sign, $y^2 = x^5 + k$, $2x^2 + 1 = y^5$, $x^2 + x + 2 = y^5$.
- **Method** (`am_qd(D, M, p)` in `pari/am.gp`; the derivation is in the comment above it). $-D = s^2 d_0$, $K = \mathbb{Q}(\sqrt{d_0})$,
  $\theta = s\sqrt{d_0}$, $(X + \theta)(X - \theta) = M W^p$.
  1. $(X + \theta) = \mathfrak{a}\mathfrak{b}^p$, $\mathfrak{a}$ supported above $2DM$, exponents $e(\mathfrak{p}) \in [0, p-1]$ with
     $e(\mathfrak{p}) + e(\bar{\mathfrak{p}}) \equiv v_\mathfrak{p}(M)$. Ramified and inert primes: one value. Split prime not dividing $2D$: one
     exponent is 0. Split prime dividing $2D$: the smaller true exponent is at most $v_q(2s)$ (`am_qdopts`). An inert prime
     dividing $M$ but not $2D$: no solution at all.
  2. For each $\mathfrak{a}$, the classes $c$ with $c^p = [\mathfrak{a}]$ (none, or $|Cl[p]|$ of them); an ideal $\mathfrak{c}$ in each;
     $\mathfrak{a}\mathfrak{c}^{-p} = (\gamma)$ (`bnfisprincipal`, the generator rechecked with `idealhnf`), $\beta \in \mathfrak{c}$.
  3. Units modulo $p$-th powers: $\varepsilon^j$, $0 \le j < p$ in a real field; $\zeta^j$ only for $\mathbb{Q}(\sqrt{-3})$, $p = 3$.
  4. $\beta = a\omega_1 + b\omega_2$ on a ℤ-basis of $\mathfrak{c}$; the coefficient of $\sqrt{d_0}$ in $u\gamma\beta^p$ equals $s$: a form of
     degree $p$ equal to a constant. `am_formsolve`: irreducible → `thue(thueinit(f, 1), m)` after `am_formred` (a GL₂(ℤ)
     change of variables from LLL on Julia's quadratic form; without it $k = 199$ took more than a minute, with it 26 ms,
     because $\varepsilon^j$ makes the coefficients huge); reducible → each factor equals a divisor, resultants.
  When $-D$ is a square the same is done over ℤ: $X - s = a_1U^p$, $X + s = a_2V^p$, $a_2V^p - a_1U^p = 2s$.
  `bnfinit` is certified by `bnfcertify`, so nothing assumes GRH. More than 400 cases → "too many cases", nothing claimed.
- **App** (`nfPlan`, `nfRun`, `nfProofHtml`, `nfCard`; state `S.nf`, runs after `rtRun`): three roles.
  `main`: nothing else settled the equation; the result becomes the verdict (`C.qd`, basis `verified`, `basisHow`
  "descent in a quadratic field: …"). `second`: another method of the Analyzer already proved the answer (Mordell table,
  cubic forms, a curve): the descent is a second proof, and the two lists must be equal, otherwise state `conflict` and the
  verdict claims nothing. `upgrade`: the answer rested on a citation (BMS table, Grechuk–Go class): the descent takes its
  place and the citation becomes the second tab. Not run when a congruence obstruction or `lnDescent` already gave the
  proof (the same argument, without PARI). Budget: 4 × Time limit as main, at most 20 s as a second proof, 5 minutes after
  Keep going. Results are cached for the visit (`NFC`). `__dio.state()` has `nf`, `nfRole`, and stays busy (`S.nfWait`).
- **The proof on the page** is written from PARI's data, in the letters entered: factoring; which prime ideals can be
  shared (one bullet per prime); the class group; the units; comparing coefficients (prose when there is one case, a table
  otherwise: $\mathfrak{a}$, $\mathfrak{c}$ and its basis, $\gamma$, $j$, the equation, how it was solved, $(a, b)$, the point); conclusion.
  Columns that are trivial are left out, so $y^2 = x^3 - 2$ reads as Euler's proof. Forms with coefficients over 9 digits
  are shown reduced, with a footnote; elements too long to print are named, not printed.
- **Two proofs** (Alon chose "two tabs under How it was obtained", 2026-12-11): the step "The argument: two proofs" has an
  `am-seg` switch (`data-ptab`, `S.proofTab`); the Answer gets a row "A second proof gives the same list". While the
  second proof is being computed its tab shows that. For an upgrade the tabs are the proof and "From the literature".
- **Checked.** `tests/qdescent_validate.js`: against the Mordell table, all 19,815 settled curves with $|k| \le 10^4$ and
  66,464 more up to 60,000: equal, no difference, no timeout. `tests/qdescent_test.js`: 27 fixed cases (Conrad's examples
  $k = -1, -2, -4, 16, 1, -26, -51, 7$ among them), the BMS table for $p = 5, 7$ and every $2 \le D \le 100$ (198 pairs, all
  equal: square factors, $7 \bmod 8$ and $p \mid h$ included), 400 random $Ax^2 + Bx + C = my^n$ against brute force.
  `tests/qdescent_ui_test.js` (53 checks, the three roles, tabs, timeout). Benchmark regime 27 (21 cases). Whole benchmark after this
  change (837 cases): 791 proven (713 by the Analyzer, 78 cited), 31 found, 15 no answer, 0 wrong.
- Also fixed on the way: a card's badge is carried into its step heading as typeset HTML (`outHtml`), not as plain text, so
  "rank ≥ 2?" on the elliptic-curve step is typeset (the typesetting scan flagged it).
- **Timing.** Degree 3 and 5: well under a second. Degree 7 with a real field or several split primes can take tens of
  seconds (each Thue equation certifies a field of degree 7).
- **Not done.** (a) $x^2 + Dy^2 = z^n$ with three unknowns: the same factoring gives parametrized families, and the page
  has no proof of that kind yet. (b) The exponent as an unknown: for $p > 30$ with $p \nmid h$ Bilu–Hanrot–Voutier would
  finish it, small $p$ by this method. (c) Fields of higher degree ($f(x) = y^n$ with $\deg f \ge 3$ needs more than Thue).
  (d) Fermat-type descents in cyclotomic fields. (e) Rational solutions. (f) The artifact inside claude.ai cannot load
  PARI: it says so and links to the site. (g) A cited Lebesgue–Nagell verdict is still shown when a congruence already
  rules the equation out ($x^2 + 4 = y^5$ modulo 11): the citation wins over the congruence there.
  Conrad's notes could not be fetched from the sandbox; the examples above are from memory of them.

## Descents on genus-1 covers; ranks and integral points at run time (2026-12-12, Alon: Cohen Ch. 6 batch)

Source: Henri Cohen, *Number Theory I: Tools and Diophantine Equations*, Ch. 6 (review in
`/mnt/project-files/analyzer/cohen-ch6/`). Alon chose the batch "Fermat quartics, diagonal cubics, a x^4 + b y^4 = c z^2"
and asked that answers show primitive solutions, not one solution and its multiples.

**What was added**
- `DE.cvShape(P)` (engine.js) recognizes three shapes; `cvRun` (app.js, state `S.cv`, card `cvCard`) settles them with PARI/GP
  at run time (pari/am.gp, library version 3):
  - `q4`: `a x^4 + b x^2 y^2 + c y^4 = s z^2` over Z, and `y^2 = quartic` over Q. First a local test in the weights
    (1, 1, 2) in JS (`DE.quarticLocalObstruction`; x^4 + y^4 = 3z^2, 7z^2). Then `am_q4`: the solutions correspond to the
    points of `E: Y^2 = X(X^2 + bX + ac)` with `X` in the class of `a` modulo squares (Cohen Prop. 6.5.5). Rank and
    generators by `ellrank`; the 2-descent map is a homomorphism, so the image is the group generated by the classes of the
    generators and the torsion. Not in the image: no solution. In the image, rank 0: finitely many primitive solutions.
    In the image, rank > 0: infinitely many primitive solutions; the small ones are listed (combinations of generators).
  - `dc`: `a x^3 + b y^3 + c z^3 = 0`. `am_dc`: `E: Y^2 = X^3 + (4abc)^2`, 3-descent map `Y - 4abc` modulo cubes, target
    class `b/c` (Prop. 6.4.14, 6.4.15). Same three outcomes. The preimage `(2bc l : -cX : b l^2)` gives the solutions.
  - `fq`: `x^4 + y^4 = c` over Q (and `x^4 + y^4 = c z^4`). `am_fq2`: rank 0 of `E_c: Y^2 = X^3 - cX` or
    `F_c: Y^2 = X^3 + c^2 X` (Prop. 6.6.12); else the Bremner–Morton descent in Z[zeta_8] (`am_bm`, Cor. 6.6.11: conditions
    mod 8, mod 3 and at the primes dividing c, over all choices of primes and 16 unit classes); else Dem'yanenko (rank of
    E_c at most 1, Thm 6.6.13, cited). c = 4481 is cited to Bremner–Morton (1983); 7537 and 8882 stay open, as in the book.
- Automatic rank of an elliptic curve that no table settles (`erRun`, state `S.er`, PARI `am_er`). Runs when the cubic job
  has a minimal model but the 2-isogeny descent, the Mordell table and the curve database give no verdict. Rank 0: only
  torsion points. Rank > 0: the generators are carried back to the equation (engine `cubicReport`, option `pr`, checked on
  the model exactly like the database's) and feed the group-law verdict. Over Z, when the map to the model has integer
  coefficients: `am_mw` proves a basis (saturation with a height bound) and `am_intpts` lists every integral point
  (elliptic logarithms), which bounds the integer solutions. This also settles Mordell curves that are too big for the
  Thue route: y^2 = x^3 + 10^9 + 1 (rank 2, 2 s) and + 10^12 + 1 (rank 4, 10 s).
- Congruent numbers (`cnRun`, PARI `am_cn`): when Tunnell and Monsky leave n open, the rank of y^2 = x^3 - n^2 x is computed
  without a click. A point gives a triangle, rechecked exactly; rank 0 proves n is not congruent. 137 is now proven.
- Heegner points (`am_mwph`): when the L-function shows rank 1 and no point was found, `ellheegner` computes one. Used by
  `am_q4`, `am_dc`, `am_cn`. 313(x^3 + y^3) = t^3: generator of height 385; solutions correspond to nP + T, and real
  elliptic logarithms show that the first one with x, y, t > 0 is n = 9, with numbers of 6,766 to 6,769 digits.
- For a Fermat quartic over Q the code offered to run elsewhere used to solve the integer Thue equation; `cvFqCode` now
  gives GP, Sage, Magma and Python code about rational points.

**What rests on what** (shown on the page)
- A rank proven by 2-descent with the Cassels pairing (`ellrank`) plus exhibited points: "proven by the Analyzer".
- A rank that needs the L-function (L(E,1) != 0, or a simple zero): cited to Kolyvagin and Gross–Zagier (`cvLfRelies`).
- Dem'yanenko's theorem and c = 4481: cited.
- If PARI's data contradicts the Analyzer's own (torsion order, a point of infinite order on a "rank 0" curve, a found
  solution missing from the integral points) nothing is claimed (`pr.conflict`).

**Validation**
- Fermat quartics: all 109 everywhere locally soluble fourth-power-free c <= 10^4 (E0 11, F0 37, bm 30, dem 1, open 30 =
  the 27 with points, 4481, 7537, 8882); `am_bm` excludes exactly 692 of the 831 candidates c <= 10^5 (the book's count)
  and none of the 491 c with a known rational point.
- x^4 + y^4 = c z^2, squarefree locally soluble c <= 10001: equal to the table on p. 395 except 2801 and 8081 (rank not
  determined). Diagonal cubics (1, b, c), b < c <= 22: equal to Cor. 6.4.11; the book's large solutions for (17, 41) and
  (41, 59) are reproduced.
- `am_er` with integral points against the curve database: 984 curves (all of rank >= 2 among the first 250, a sample of
  ranks 0 and 1), 939 equal (rank and the full list of integral x), 45 not decided (basis not proven), 0 different.
- Tests: `tests/covers_test.js` (PARI in node, 33 checks), `tests/covers_ui_test.js` (the page, 37 checks). Benchmark
  regime 28 (33 cases); the two "hard Mordell" cases of regime 23 are now expected to be solved.

**Performance notes**
- Class comparisons use `am_ispow` on the ratio, never a factorization (am_dc(1, 17, 41) went from 109 s to 10 ms).
- `cubicAnalysis` computed the order of a point by its first 12 multiples; with a 20-digit generator that took 40 s. When
  the torsion subgroup is known completely, a point outside the list has infinite order (`ordOf`). Group-law combinations
  that would exceed 700 digits are skipped.
- GP closures must be wrapped in parentheses inside `my(...)`; `iferr` also catches stack overflows.

**Not done**
- Parametrizations of all primitive solutions (Cohen Cor. 6.3.14/15, Prop. 6.4.16) and the sextic of Prop. 6.5.9.
- Cohen items D to I (exponent as an unknown, p = 5, 7, 11 lists, elementary second proofs, the local test at 2kl + 1,
  Dem'yanenko's identities, complete parametrizations): queued, not started.
- The claude.ai artifact has no PARI, so none of this runs there.
- 1063 is congruent by Heegner–Monsky; computing its triangle (a Heegner point, 28 s natively) exceeds the default time.

## Four additions from Andreescu–Andrica, Ch. 5 (2026-12-12, Alon: queue item "four small additions")

Source: the review of Andreescu–Andrica, *Quadratic Diophantine Equations*, Ch. 4–5 (2026-12-11), ranks 2–5.

1. **Power substitution** (x^6 − Dy^2 = 1, x^(2n) − Dy^2 = 1, n(n−1) = 2y^6, x^5 − 2y^2 = 1): needed no new code. The
   quadratic-field descent of 2026-12-11 (`qdShape`, `am_qd`) proves every one whose exponent has an odd prime factor
   p <= 19. They are now benchmark cases (regime 29).
2. **Bennett–Skinner (2004), Theorem 1.1** (`DE.bennettSkinner`, hook in `quickSolvers`): X^n + Y^n = CZ^2, n >= 4,
   C in {1, 2, 3, 5, 6, 10, 11, 13, 17} has no solution in nonzero pairwise coprime integers with |XY| > 1, except
   (n, C) = (4, 17) and (5, 2, 3, −1, ±11), (5, 11, 3, 2, ±5). The theorem's statement in the paper's introduction
   omits "|XY| > 1"; the proof and Prop. 8.1 make clear that X = Y = 1, C = 2 is allowed, and the rule lists those.
   Two shapes are read: x^n + y^n = Cz^2 with **Primitive** ticked (C is squarefree, so primitive means pairwise
   coprime), and x^n ± 1 = Cz^2 (Y = ±1). An exponent n = dk uses the theorem with exponent d and X = x^k (x^46 − 1
   = 2y^2 uses 23). Basis: cited. Where the quadratic-field descent reaches (odd prime factor <= 19) it replaces the
   citation and the citation becomes the second tab, as for every cited answer. C = 1 with three unknowns is left to
   the generalized Fermat table (Darmon–Merel). Not read: Theorems 1.2–1.6 of the paper (x^n + 2^a y^n = Cz^2 and
   the cubic analogues), x^n + a^n = Cz^2 with |a| > 1.
3. **Coprime split with a constant** (`DE.coprimeSplit`): (αx + β)(γx + δ) = M y^n with αδ − βγ = ±1 and n >= 3. The
   factors are coprime for every x, so αx + β = A u^n, γx + δ = B v^n with |AB| made of the prime powers of M, and
   eliminating x gives γA u^n − αB v^n = ±1 for each choice. Each case goes to `binomialThue` (Bennett 2001: at most
   one solution in positive integers, so the case is closed once that solution is found), or is closed by signs or
   by a congruence. **If one case has no solution found and no obstruction, the rule claims nothing** (x(x+1) =
   6y^23: 6u^23 − v^23 = 1). So in practice it settles M = ±1, ±2 and lucky others: n(n−1) = 2y^46, triangular
   numbers that are perfect powers. For exponent 4 the squares-in-Pell-sequences work is the right tool.
4. **Four cubes, one solution to infinitely many** (`DE.fourCubesFamily`, `fourCubesVerdict` in the verdict, after
   the search): x^3 + y^3 + z^3 + t^3 = N with any signs on the cubes. For a found solution (a, b, c, d) and a
   pairing, x = a + X, y = b − X, z = c + Y, t = d − Y turns the equation into pU^2 + qV^2 = K with p = a + b,
   q = c + d, U = 2X + a − b, V = 2Y + c − d. When −pq is positive and not a square, a unit s + t√D of norm 1 with
   2p | t acts on pU + V√D and keeps integrality and parity, so there are infinitely many solutions. The rule tries
   the 60 smallest found solutions and the three pairings, keeps the one whose second new solution is smallest, and
   verifies the two new solutions exactly. Basis: verified (the Analyzer's own proof); the text says it is not a
   complete description. Not used with constraints. N = 2 and N = 1 keep their polynomial families, which the
   Analyzer already had.

Tests: `tests/aa_additions_test.js` (node, 200 checks: the rules against brute force), `tests/aa_additions_ui_test.js`
(page, 56 checks). Benchmark regime 29 (27 cases). Two new Examples (x^23 + y^23 = 2z^2 primitive; four cubes = 4).

## Squares in Pell sequences; even quartics of positive rank (2026-12-12, Alon: "Pell with squares")

Alon's instruction (2026-12-11): an Analyzer proof first, the citations as a complement.

- **Shape** (`DE.pellSquareShape`): one equation in two unknowns over Z, quadratic in one of them, A v^2 + B(y) v +
  C(y) = 0 with A a constant. A solution makes the discriminant a square, w^2 = B^2 − 4AC with w = ±(2Av + B). The
  rule applies when the discriminant is a U^4 + b U^2 + c with U = y^k (k >= 1), or becomes that after the shift that
  kills the cubic term (U = 2x − 1 for (x(x−1)/2)^2 = y(y−1)/2). A common square factor is divided out. Needs
  a c (b^2 − 4ac) != 0 (otherwise the curve has genus 0 and other rules apply).
- **Proof** (`am_eq4(a, b, c)` in pari/am.gp, version 4; app stage `pqRun` after `erRun`, state `S.pq`): X = aU^2,
  Y = aUW sends an integral point of W^2 = aU^4 + bU^2 + c to an integral point of E: Y^2 = X^3 + bX^2 + acX.
  `am_mw` proves the rank and a basis, `am_intpts` lists all integral points of E (elliptic logarithms; this works on
  the model as given, which need not be minimal), and those with X/a a square give the pairs (U, W).
  `DE.pellSquareSolve` works back to the unknowns and verifies. If the rank or the basis is not proven, or PARI runs
  out of time, nothing is claimed. Basis: verified, unless the L-function was needed for the rank (then cited, as
  for every run-time rank).
- **Roles**: main (nothing else settled the equation) or upgrade (the answer rested on a citation, e.g. x^4 + 1 = 2y^2
  by Bennett–Skinner, n(n−1) = 2y^4 by the coprime split and Bennett): the Analyzer's proof takes its place and the
  certificate ends with "The literature has the same answer: …". If the two lists differ nothing is replaced
  (state `conflict`).
- **Literature as a companion** (`pellSquareNote`, a card under "About this kind of equation", id `pellsq`): chosen
  by sub-shape. x^2 + 1 = 2y^4: Ljunggren 1942, Steiner–Tzanakis 1991. x^2 + 1 = dy^4: Chen–Voutier 1997.
  x^4 − Dy^2 = 1: Cohn 1997 (exception D = 1785 and its multiples by 4, 16). 3x^4 − 2y^2 = 1: Bumby 1967.
  b^2X^4 − dY^2 = 1: Bennett–Walsh 1999. aX^4 − bY^2 = 1: Akhtari 2009. x^2 − Dy^4 = 1: Ljunggren,
  Togbé–Voutier–Walsh 2005. x^2 − kxy^2 + y^4 = 1, 4: Walsh 1999. Method: Tzanakis 1996. The DOIs were checked
  against OpenAlex (2026-12-12); Ljunggren's 1942 paper has none and is cited in words only. The classification
  texts use plain Unicode maths like the other cards (the page typesets it), not $…$.
- **Validation**: all 20 unproven equations of the Andreescu–Andrica Ch. 5 review are now proven, each in
  milliseconds natively. `am_eq4` against brute force (|U| <= 30000) on 693 random quartics: 693 decided, 0
  mismatches (native gp). `tests/pellsq_test.js` (node, wasm PARI, 302 checks: the book's solutions, brute force for
  every listed equation, 160 random quartics through the whole chain), `tests/pellsq_ui_test.js` (page, 50 checks).
  Benchmark regime 30 (26 cases, all proven by the Analyzer). Two new Examples (Ljunggren's equation; Cohn's 1785).
- **Not done**: discriminants that are quartics without the even shape (general quartic models go through the cubic
  job only when it finds a rational point); A depending on the other unknown; equations in three unknowns such as
  x^2 − Dy^4 = z^2; the code offered under "Run code" does not yet call `am_eq4`; the claude.ai artifact (no PARI).

## The shared exact engine: lib/algebraic.js (2026-12-13, Alon: "Go, built into the page")

The site has one engine for exact algebraic arithmetic, `lib/algebraic.js` (repo root; `lib/README.md`). It grew out
of this engine's rational code, and the Analyzer now uses it instead of carrying its own copy.

- **How it gets in.** `makeEngine()` starts with `const ALG = /*__ALGEBRAIC__*/…/*__END_ALGEBRAIC__*/`. In the source
  the part between the markers is a loader for Node (tests, certificates: `require`, or a search upward from the
  working directory when the source is run through `new Function`). `build.py` replaces it with the file itself, for
  both outputs, so the page, its Web Workers (`makeEngine.toString()`) and the single-file artifact carry it. Alon
  chose this over a live `<script src>`: a change to `lib/` by another project reaches the Analyzer only at its next
  build, after its tests and benchmark. `tests/lib_sync_test.py` fails while a built page carries an older copy; the
  build stamp's hash covers the pasted file.
- **What comes from it.** `R, radd, rsub, rmul, rdiv, rneg, rpow, rstr, rIsInt` (same `{ n, d }` representation as
  before), `upResultant` (= `zResultant`), `isSquarefree` (`zGcd`), exact integer and rational roots
  (`integerRoots`, `rationalRoots`, added to the lib for this: roots mod a small prime, lifted p-adically past the
  bound, tested exactly), factoring over Q (`factor`). New exact arithmetic goes into the lib, not here.
- **What stays here.** Integer factoring, primality and divisors (`factor` in engine.js is the integer one), `rParse`
  (the Analyzer's input syntax), multivariate polynomials and rational functions, `sturmAbove` / `realRootBound`
  (rigorous already), quadratic-field descents, elliptic curves; number fields in general stay in PARI.
- **Two bugs this fixed.** (1) `polyIntRoots`, used by the Lebesgue–Nagell descent, bisected between integer critical
  points and lost roots when two critical points shared a unit interval: it returned only 2 for (x−1)(x−2)(x^2−2).
  No descent polynomial is known to have hit it. (2) `uIntRoots` took candidates from a floating-point root finder
  and so lost integer roots beyond 2^53 (1, 10^9, 10^18: lost 10^18); with `exact` it first tried to factor the
  constant term, and for (x−N)(x^2+1), N a product of two 20-digit primes, ran 85 s and returned nothing (the page
  stayed on "Searching…"). Now: degree <= 2 closed form; a constant term of at most 64 bits: its divisors, as before;
  otherwise float candidates, tested exactly, then the found roots are divided out and the rest is proven to have no
  integer root (no root modulo a small prime, or the lib's exact root finder, which also supplies missed roots).
  The result says `exact: true` only when the list is proven complete. `exact = false` is kept for the search's
  inner loops, which only look for solutions. `uRatRoots` no longer needs to factor anything.
- **New: reducible binary forms** (`formFactorSplit`, reached from `formSplit` when the form has no rational linear
  factor). F = G·H over Q with G irreducible; in F(x, y) = m the integer G(x, y) is a divisor k of m and
  H(x, y) = m/k; the resultant in x of the two curves is a nonzero polynomial in y, its integer roots are exact, and
  each gives finitely many x. Complete and elementary. (x^2−2y^2)(x^2−3y^2) = 6 and (x^2−2y^2)(x^3−2y^3) = 119 were
  "found, completeness not established" before. Not covered: F irreducible or c·G^e (a Thue equation, PARI's job),
  more than 1000 divisors, domain Q.
- **Speed.** The search's inner loop is unchanged. The exact path costs about the same as before on small inputs
  (200,000 cubics: 385 ms against 435 ms).
- **Validation.** `tests/shared_engine_test.js` (30 checks: both bugs, 3000 random polynomials against factoring
  over Q, nine reducible forms against brute force), `node lib/tests/algebraic_test.js` (133 checks). Benchmark regime
  31 (10 cases). Full benchmark before and after: see the commit message.

## Links to a problem (2026-12-15, Alon: "a deep link to the solution to a specific equation")

- Before: only `#q-<hex of JSON>` (made for the site's Ask Claude button; both pages read it), no readable address and
  nothing to copy.
- Readable form, for affinemess.com: `diophantine-analyzer.html#eq=y^2=x^3-5&over=Z`. One `eq=` per equation; then
  `with=positive,nonneg,nonzero,distinct,primitive` (the keys of `CONS`) when any is set; `over=Z` or `over=Q` last, so
  the address ends in a letter (mail and chat programs cut trailing brackets and punctuation). Spaces next to an
  operator are dropped, `+ - * / ^ = ( ) , . !` stay as typed, the rest is percent-encoded. By hand, `over=` may be
  left out (integers). Anything else wrong (unknown key, domain or constraint, bad escape) loads nothing, as with `#q-`.
  The time limit and the view are not part of a link. `linkHash`, `parseLink`, `readLink` (either form) in src/app.js.
- The link opens the standalone page, not `affinemess.com/#applets/diophantine-analyzer` (the homepage viewer does not
  pass a hash to the frame).
- Inside claude.ai the copied link is `CLAUDE_URL#q-<hex>`: claude.ai passes only a plain `#name` to the page, so the
  readable form cannot arrive there. `shareUrl` picks by `IN_CLAUDE`; `siteUrl` is always the affinemess.com address
  (used by "Open this equation on affinemess.com").
- Where: "Copy a link to this answer" under Keep and contribute (`linkOffer`), built from the analyzed snapshot
  `S.ran`, with the address shown as text (selected instead when the clipboard is refused). A problem over 2000
  characters of hash gets no link and the offer says so.
- Address bar: after each analysis `syncAddress` puts the link in the address with `replaceState` (no history entry),
  when the page is the top window; inside claude.ai it sets `#q-<hex>` on its frame instead, which claude.ai copies
  into its own address and Share link (per the artifact rules; not verified on claude.ai from the sandbox); `#about` and `#examples` survive the first automatic run. A
  `hashchange` loads a link pasted into a tab that already shows the Analyzer.
- `tests/link_test.py` (both builds, framed, in-Claude stub, all examples round-trip).

## Free variables: a variable that cancels, or occurs only in a denominator (2026-12-30, Alon, after a review by ChatGPT)

The fault. `x + y = y + 2` with gcd 1 was answered "no solutions, proven": `y` cancelled, the problem became `x = 2`
in one unknown, and gcd(2) is not 1. Likewise `y^2 + z = x^3 - 2 + z` was "complete list, 2 solutions" with `z`
forgotten, and `x = x` was "unknown, search to height 0". ChatGPT's patch kept the cancelled variable among the
unknowns, which fixed those, but every finiteness result for the curve in the other variables was then stated for
the whole tuple ("finitely many solutions, proven" for `y^2 + z = x^3 - 2 + z`). The live page already had that
second fault for a variable that occurs only in a denominator (`(y^2 - x^3 + 2)/z = 0`), through the class's
`status: 'finite'` in the status label.

What is done now, for every solver at once:

- `buildProblem` (engine.js) keeps every variable that was typed: one that cancels joins `P.vars` and `P.cancelled`,
  with a step saying so. An equation that simplifies to 0 = 0 next to real ones is dropped (its denominators stay).
- A variable in no equation is free. `DE.reduceProblem(P)` gives the problem in the other variables (`P.lifted` holds
  the full problem): sign constraints and "distinct" stay, since they are necessary for those coordinates; gcd = 1 is
  switched off, and the denominators that involve a free variable are set aside. `run()` analyzes that problem, so
  no solver ever sees a free variable. While it runs with gcd = 1 selected, `S.cons` (which the solvers read) has it
  off and `S.ucons` holds the selection; everything that shows or saves the constraints reads `userCons()`.
- `DE.liftTuple(R, t)` says how a solution `t` of the reduced problem is completed: `none` (a denominator vanishes at
  `t` for every value of the free variables), `finite` (`t = 0`, one free variable, gcd 1: only ±1), or `infinite`
  (every remaining case: the denominators and "distinct" exclude the zeros of a nonzero polynomial, and the values
  allowed by the signs and by gcd 1 are not confined to such a set). It returns witnesses, each substituted into the
  full problem as entered. `allSolutions` drops a tuple that cannot be completed and keeps the lift with the others.
- `liftVerdict` (app.js) turns the graded verdict for the other variables into the one for the full tuple:
  none stays none; a complete list or general solution gives "Settled: general solution" (each listed tuple with any
  allowed value of the free variables), or a complete finite list when every tuple extends finitely; anything else
  gives "Partial: infinitely many solutions, proven; no description of all of them" as soon as one found tuple
  extends, and Unknown otherwise. "Finitely many" is never inherited from the curve in the other variables.
- An identity (every equation 0 = 0, every variable free) is answered in `quickSolvers`: every allowed tuple, or ±1
  for one unknown with gcd 1.
- The report: Unknowns lists every variable; "Analyzed as" gives the reduced equation and says which variable is free
  and why; the solution list shows the tuples of the other variables under a note on the free ones. No renaming to
  standard letters when a standard letter is the name of a free variable. A denominator with a free variable can
  remove one tuple of a symmetric pair, so the ± and ordering groups are off then (`liftSkew`).
- `__dio.state()` gives full tuples (the witnesses) in `sols`, with `vars`, `free` and `reduced`; `n` counts them.
- Proof cards (schema 1.9): the card's problem is the reduced one, `problem.free_variables` records the rest, and a
  `free-variables` claim lists the completions. `replay_card.py` substitutes them into the full problem and marks the
  step to the full tuple NOT REPLAYED, so such a card ends with status 2 at best. `eqKey` of a reduced problem carries
  the free variables, so the log, cached reports and certificates of `y^2 = x^3 - 2` are not shared with it.
- Variables in exponents: `2^x + y = y + 8` is refused with the reason (a cancelled variable may have been restricted
  by standing in an exponent). Not done: carrying it through that pipeline.

Also from the patch, kept as written and checked in a browser:

- `DE.parseAssignment` reads a typed solution whole: `(x,y)=(2,3)`, tuples and named values; `x=2^2`, `2e5`, a
  duplicate or an unexpected variable are errors (before, `x=2^2, y=3` was "Verified: (2, 3)"). With a free variable
  the full tuple is asked for and checked against the full problem.
- Settings changed while the equation is being edited wait in `S.pendingSettings` until Analyze, so the report keeps
  the settings it was made with, and a sticky "Earlier result · Inputs have changed" bar with "Analyze changes" marks
  it. A solution is not checked against an analysis that is out of date.

Tests: `node tests/free_var_test.js` (engine: reduction, lifts, the typed-solution reader),
`python3 tests/free_var_test.py` (page: every row of the review's table, the denominator versions, constraints on the
whole tuple, the checker, the banner), five `free-*.json` cards and six tampered ones in `tests/replay_test.py`,
benchmark regime 32 (28 cases).


Found while running every test for this change: `binomialThue` kept searching to its bound after it had found the one
positive solution Bennett's theorem allows (4.6 s for $n(n-1) = 2y^{46}$, against the coprime split's 4 s limit, so on a
busy machine the proof was lost and `tests/aa_additions_ui_test.js` failed, on main as well). It now stops 1000 past the
solution found: 0.1 s. `tests/ui_regress.py` expects the new wording for a denominator-only variable.
