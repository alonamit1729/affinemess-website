# Diophantine Analyzer proof cards, schema version 1.3

A proof card is a JSON file that the [Diophantine Analyzer](https://affinemess.com/diophantine-analyzer.html) downloads for
one verdict. It records the problem as it was analyzed, the solutions found, and each claim the verdict rests on, with
what that claim rests on in turn. [`replay_card.py`](replay_card.py) (Python 3, SymPy; [notebook for Google Colab](replay_card.ipynb)) rechecks the claims without the
page. [`proof-card.schema.json`](proof-card.schema.json) (JSON Schema 2020-12) is the formal schema; this page explains it.
The format is our own, not a standard.

## Versioning

- `schema_version` is `"MAJOR.MINOR"`, now `"1.7"`. `schema` is the schema's URL. 1.1 added `verdict.relies_on`; 1.2 added the
  `conditional` basis and the `congruent-number` claim; 1.3 added the `bounded-region`, `form-split` and
  `two-isogeny-descent` claims; 1.4 added the `order-bound` and `product-split` claims and the `quartic` field of
  `two-isogeny-descent`; 1.5 added the `family` claim; 1.6 added the `padic-descent` and `runge` claims; 1.7 added the `proof-rule` claim.
- A minor bump adds optional fields or new claim kinds. A 1.x reader ignores fields it does not know and reports an unknown
  claim kind as not replayable.
- A major bump means a 1.x reader could misread the card (a field renamed, its meaning changed). `replay_card.py` refuses
  any other major version.
- Cards downloaded before versioning (before 2026-12-06) have no `schema_version` and are read as 1.0.

## Top level

| field | |
|---|---|
| `schema_version`, `schema` | as above |
| `format`, `created`, `page`, `replay`, `bases` | informative: name, ISO time, the page, how to replay, what the bases mean |
| `problem` | what was analyzed (below) |
| `verdict` | `kind`, `text`, `basis`, `basis_meaning` ("proven by the Analyzer", "proven, relies on cited results", …), `relies_on` (cited and conditional verdicts: what the page does not reproduce, or the conjecture assumed), `argument` |
| `solutions` | list of `{values, sources}`: one exact value per variable (`"3"`, `"-1/2"`), in the order of `problem.variables` |
| `claims` | list of claims (below) |

**`problem`**: `input` (the equations as typed), `domain` (`"Z"` integers or `"Q"` rationals), `constraints` (any of
`positive`, `nonneg`, `nonzero`, `distinct`, `primitive`), `variables`, `equations` (polynomial equations after clearing
denominators, `"lhs = 0"` in SymPy syntax), `denominators_nonzero` (polynomials that must not vanish), and since 1.2 `exponent_variables` (variables that occur in
exponents, such as `n` in `x^2 + 7 - 2^n = 0`; they range over the nonnegative integers).

**`verdict.kind`**: `none` (no solutions), `complete` (every solution is listed or described by a family; this includes
infinitely many), `partial` (solutions found, the list not proved complete) or `open` (a known open problem). The schema
also admits `finite` and `infinite`, which the page does not emit now.

## Claims and bases

Every claim has `basis`, `kind` and `statement`; `replayed` (optional) says what a replay can recheck. The basis is one of

- `verified`: computed on the page; the replay rechecks what it can,
- `cited`: a published proof or an outside computation; the reference is printed, not rechecked,
- `searched`: a search up to a bound, not a proof; the replay reruns it to a (smaller) bound,
- `conditional` (since 1.2): follows from a named conjecture (so far only the Birch–Swinnerton-Dyer conjecture), not proven.

| `kind` | extra fields | what `replay_card.py` checks |
|---|---|---|
| `solutions` | | each listed solution satisfies the equations, denominators and constraints exactly |
| `congruence` | `modulus`, `prime`, `primitive`, `homogenized` | no solution (primitive / after homogenizing, if flagged) modulo `modulus` |
| `quadratic-certificate` | `variables` `{x, y}`, `certificate` `{eq, ids}` | each identity H·T = U² + dV², E·U + G·V (+ J·H + N·T) = c·R, and K·U + L·V = S, modulo the equation |
| `reciprocity-certificate` | `variables`, `signs`, `certificate` `{eq, pairs}`, `primes`, `at_infinity`, `local` | the norm identities A·TA = UA² − B·VA², B·TB = UB² − A·VB², the Bézout and cross identities; signs and local Hilbert symbols are rechecked on the page only |
| `classification` | `key`, `class`, `method`, `source`, `url`, `lean` | the equation's normalized key is the cited class's key |
| `search` | `bound`, `bounded`, `solvedFor`, `rational`, `projective`, `theory` | exhaustive search over the bounded variables, solving exactly for `solvedFor`; every solution found is on the card |
| `congruent-number` | `n`, `m` (squarefree class), `triangle` `{a, b, c, source}`, `tunnell` `{A, B, forms, N}`, `selmer_rank`, `relies_on` | `m` is the squarefree class of `n`; the triangle has a² + b² = c² and ab/2 = n exactly; Tunnell's counts and the 2-Selmer rank (Monsky's matrix) are recomputed. The theorems linking them to the verdict (Tunnell, Coates–Wiles, Monsky, Heegner) or the conjecture (BSD) are printed, not replayed |
| `bounded-region` (1.3) | `bounds` `[Bx, By]`, `method` | one equation P(x, y) = 0 whose top-degree form is definite: F(t, 1) has no real root (Sturm count) and F(1, 0) ≠ 0; Res_y(P, ∂P/∂y) has no real root with \|x\| ≥ Bx, and likewise for y (so the compact real curve lies in the box); then every x in the box is tried, solving exactly for y |
| `form-split` (1.3) | `factor` `[a, b]`, `m`, `lines` | the equation is F(x, y) = m with F a form divisible by L = ax + by; for each divisor k of m (both signs) the line L = k is parametrized and the integer roots of the resulting polynomial are found exactly; every solution found is on the card |
| `two-isogeny-descent` (1.3) | `model` `{A, B}`, `isogenous` `{A, B}`, `image`, `image_isogenous` (rows `{d, in, point \| obstruction}`), `rank`, `weierstrass`, `torsion`, `torsion_points` | the two curves y² = x³ + Ax² + Bx are 2-isogenous; the rows are exactly the squarefree divisors d of B; each d in the image has a point (M, e, N) on N² = dM⁴ + AM²e² + (B/d)e⁴; each other d has no real point or no p-primitive (M, e) making the quartic a square mod p^k; and 2^(rank+2) is the product of the image sizes. The change of model and the torsion group are not replayed, except with `quartic` (1.4: `x`, `y`, `z`, `s`, `a`, `b`, `c`, `torsion`, `points`): with W = s·z the equation is W² = aX⁴ + bX²Y² + cY⁴ (Y = 1 when `y` is null), the curve is A = b, B = ac, the affine torsion points are exactly `torsion` (Nagell–Lutz), and their pullbacks are exactly `points` (X : Y : W) |
| `order-bound` (1.4) | `order`, `blocks`, `lower`, `cases` | one equation, every variable ≥ `lower`, symmetric in each block (variables of a block taken in increasing order); for each variable in `order`, given the earlier values, substituting x = B + s (later ones: their lower bound + t) leaves a polynomial whose coefficients all have the sign of its nonzero constant, so x < B; every case of the tree is rerun with SymPy, the last variable solved exactly, and every solution (with the block symmetries) is on the card |
| `product-split` (1.4) | `vars`, `factors` (coefficient lists, constant first), `N` | the product of the one-variable factors minus N is a nonzero constant times the equation; each factor value divides N, so running through the divisors of N (both signs) and the integer roots of each factor minus a divisor gives every integer solution; those meeting the constraints are exactly the card's |
| `family` (1.5) | `method`; with `coordinates` (one coefficient list per variable, constant first, in a parameter t), `t0`, `step`; or `quadratic`, `unit`, `seed`, `fixed` (Pell), `m`, `order`, `unit`, `seed` (cubic norm form), `determinant`, `seed` (quadric) | infinitely many solutions: with t = t0 + step·s the coordinates satisfy every equation identically in s, some coordinate is nonconstant, and the constraints hold for all large s (leading coefficients; nonzero differences; for gcd = 1 a resultant whose primes never divide two coordinates at once). Pell: the unit has norm 1 (the reduction is rechecked only by the Analyzer). Norm form: the norm is multiplicative and the unit has norm 1. Quadric: nonzero determinant and a point; density of rational points is cited |
| `runge` (1.6) | `x`, `y`, `k`, `a`, `b`, `T` (rational coefficients, constant first), `d`, `X0` | the equation is aY² + bY + G(x) = 0 with Y = y^k, so W = 2aY + b has W² = Q(x) = b² − 4aG(x); dT has integer coefficients and Rm = d²Q − (dT)² has degree below deg T; (dT)² − Rm² has a positive leading coefficient and no real root beyond X0, so |dW| ≠ |dT| is impossible for \|x\| > X0 and |dW| = |dT| forces Rm(x) = 0; every x with \|x\| ≤ X0 or Rm(x) = 0 is checked, and the solutions meeting the constraints are exactly the card's |
| `padic-descent` (1.6) | `p`, `K`, `T` | no equation has a constant term; F_t multiplies each term of degree d by p^(t(d − d_min)), so F_t(p·x) = p^(d_min)·F_(t+1)(x); for t = 0..T (from T on, F_t mod p^K no longer changes) every solution of F_t ≡ 0 mod p^K has all coordinates divisible by p, so a nonzero solution would be divisible by every power of p: only the zero solution exists |
| `proof-rule` (1.7) | `rule` (`triangle-area`), `certificate` {`a`, `b`, `c`, `q` (polynomials as terms `{c, e}`), `delta`, `d`, `r`, `pyth`, `area` (one multiplier polynomial per equation), `tunnell`}, `zero_one_of` | a² + b² − c² = Σ pyth_r·E_r and ab − 2δq² = Σ area_r·E_r identically (E_r the card's equations), \|δ\| = d·r² with d squarefree, Tunnell's counts for d are unequal, and q is a monomial in exactly the variables of `zero_one_of`. Cited: if d is not congruent such rationals force q = 0 (Fermat for d = 1; Tunnell 1983 with Coates–Wiles 1977). What follows from the zero is rechecked through the listed solutions |
| `computation`, `reference`, `literature` | `refs` (literature) | printed, not replayed |

Polynomials are strings in SymPy syntax over the card's variables (`^` and `**` both mean a power). In certificates, `x`
and `y` are the certificate's own variables; `variables` maps them to the problem's, and `signs` (reciprocity) records a
sign change x → ±x, y → ±y. Integers that may be large (`c`, `d`) can be strings.

## Later

Lean statements for the `verified` identities may be added as an optional field in a minor version.
