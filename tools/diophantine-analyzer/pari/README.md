# PARI/GP in the browser, for the Diophantine Analyzer

| File | What |
|---|---|
| `pari.js`, `pari.wasm.gz` | [PARI/GP](https://pari.math.u-bordeaux.fr/) 2.15.2 with GMP 6.2.1, compiled to WebAssembly by `build.sh` (Emscripten 4.0.10). 7.4 MB, 2.5 MB gzipped. The page loads them when a visitor clicks **Run PARI here**, and by itself for a Thue equation or a Mordell equation outside its table (NOTES.md, "Runtime solver"). |
| `glue.c` | The three C entry points the page calls: start PARI, resize its stack, evaluate a string of GP code. |
| `am.gp` | The Analyzer's GP library: a proven Mordell–Weil rank and basis (`am_mw`), all integral points of an elliptic curve (`am_intpts`), and the printed reports the generated code uses (`am_integral`, `am_rank`). |
| `am.gp`, second part | `am_qd(D, M, p)`: every integer solution of x² + D = M·yᵖ (p an odd prime) by descent in ℚ(√−D): the ideals the two factors can share, the class group (`bnfinit`, `bnfcertify`), the units, and one Thue equation per case (`am_formsolve`, after a reduction of the form, `am_formred`). The derivation is in the comment above it; NOTES.md, "Descent in a quadratic field". |
| `am.gp`, third part | Descents on genus-1 covers (Cohen, *Number Theory I*, Ch. 6): `am_q4(a, b, c)` for a·x⁴ + b·x²y² + c·y⁴ = z² (2-descent image), `am_dc(a, b, c)` for a·x³ + b·y³ + c·z³ = 0 (3-descent image on Y² = X³ + (4abc)²), `am_fq(c)` for x⁴ + y⁴ = c over ℚ (rank 0 of two covers, the Bremner–Morton descent `am_bm`, Dem'yanenko). `am_mwp`, `am_mwph`: rank and points for a descent map, with a Heegner point when the L-function shows rank 1 and no point was found. `am_er(a, ip)`: rank, generators and (ip = 1) all integral points of a curve, for the Analyzer's automatic run. `am_cn(n)`: the congruent number curve. NOTES.md, "Descents on genus-1 covers". |
| `am.gp`, fourth part | `am_eq4(a, b, c)`: all integral points of W² = a·U⁴ + b·U² + c, through the integral points of Y² = X³ + b·X² + a·c·X with X = a·U² (squares in Pell sequences; library version 4). |
| `build.sh` | The exact build. |
| `COPYING` | The GNU General Public License, version 2. |

## Licence

PARI/GP is free software by the PARI group, under the GNU GPL version 2 or later; GMP is under the LGPL v3 or
the GPL v2. So `pari.js` and `pari.wasm.gz` are distributed under the GPL (v2 or later; text in `COPYING`), with
no warranty. Their complete source is the two unmodified upstream source trees named in `build.sh`, plus `glue.c`
and `build.sh` in this folder; the PARI tree is the one bundled in the cypari 2.5.4 source
distribution. The upstream archives are
on <https://pari.math.u-bordeaux.fr/download.html> (PARI 2.15.2) and
<https://gmplib.org/> (GMP 6.2.1); copies of exactly the source that was compiled are kept with
the site's files and are sent to anyone who asks (see the About tab of affinemess.com for contact), and are to be
attached to this repository's release `pari-wasm-2.15.2`. `am.gp` and `glue.c` are by the Analyzer's authors and are under the GPL v2 or later as well
(`am_intpts` follows Sage's `integral_points`, which is GPL).

The Analyzer's page talks to this program only by sending GP text to a Web Worker and reading text back.

## What `am.gp` proves, and what it relies on

- **Rank.** The upper bound is PARI's `ellrank` (2-descent with the Cassels pairing). The lower bound is the number
  of independent points of infinite order actually exhibited, never a parity argument (`ellrank`'s own lower bound
  assumes the 2-part of Ш is finite, so it is not used). If the two do not meet, the L-function is tried:
  `ellanalyticrank` 0 gives rank 0 (Kolyvagin), 1 gives rank 1 (Gross–Zagier, Kolyvagin); this step evaluates
  L(E, s) numerically.
- **Basis.** Every non-torsion point has canonical height at least λ: a point with smaller height would have
  naive height at most λ + B with B Silverman's bound (1990, with Bremner's constant), and `ellratpoints` lists all
  of those. Then the index of the points found is at most √(Reg·γᵣʳ/λʳ) (Siksek 1995), and `ellsaturation` removes
  every prime up to that bound.
- **Integral points.** Elliptic logarithms: David's lower bound for linear forms, LLL reduction, then a check of
  every remaining combination (Stroeker–Tzanakis, Gebel–Pethő–Zimmer; Cohen, *Number Theory* I, §8.7). The code
  follows Sage's implementation with two changes: the working precision follows the size of the numbers (Sage uses
  53 bits throughout), and a failed reduction step is retried at a larger scale.
- When any step is not proven, the generated code says so and prints no `PROBLEM` line, so the page certifies nothing.

Checked 2026-12-09: all 20,000 curves y² = x³ + k, 0 < |k| ≤ 10⁴: 19,640 agree with the Analyzer's Mordell table
(rank and every integral point), none disagree, 358 are not settled (356 have rank 1 with a generator too large
for `ellrank` to find, 2 have an undecided rank). Median 8 ms per curve natively.
