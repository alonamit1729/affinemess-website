# Diophantine Analyzer proof cards, schema version 1.2

A proof card is a JSON file that the [Diophantine Analyzer](https://affinemess.com/diophantine-analyzer.html) downloads for
one verdict. It records the problem as it was analyzed, the solutions found, and each claim the verdict rests on, with
what that claim rests on in turn. [`replay_card.py`](replay_card.py) (Python 3, SymPy) rechecks the claims without the
page. [`proof-card.schema.json`](proof-card.schema.json) (JSON Schema 2020-12) is the formal schema; this page explains it.
The format is our own, not a standard.

## Versioning

- `schema_version` is `"MAJOR.MINOR"`, now `"1.2"`. `schema` is the schema's URL. 1.1 added `verdict.relies_on`; 1.2 added the
  `conditional` basis and the `congruent-number` claim.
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
| `verdict` | `kind`, `text`, `basis`, `basis_meaning` ("proven here", "proven, relies on cited results", …), `relies_on` (cited and conditional verdicts: what the page does not reproduce, or the conjecture assumed), `argument` |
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
| `computation`, `reference`, `literature` | `refs` (literature) | printed, not replayed |

Polynomials are strings in SymPy syntax over the card's variables (`^` and `**` both mean a power). In certificates, `x`
and `y` are the certificate's own variables; `variables` maps them to the problem's, and `signs` (reciprocity) records a
sign change x → ±x, y → ±y. Integers that may be large (`c`, `d`) can be strings.

## Later

Lean statements for the `verified` identities may be added as an optional field in a minor version.
