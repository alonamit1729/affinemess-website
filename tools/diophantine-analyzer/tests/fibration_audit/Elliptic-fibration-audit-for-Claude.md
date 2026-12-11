# Independent audit of the Diophantine Analyzer elliptic-fibration solver

Prepared for Alon Amit and Claude — December 10, 2026 (America/Los_Angeles).

## Here is what I did

I read the solver introduced in `2cd4bdc4cebcd1f3a5109e2a47cf37dc3466889b`, the update `ef63f39ff8796827cc9169c62d893494a00e821f`, and the subsequent `main` head `c62c07dccdf56a4a2aff3015c35780d48b51c3e6`. I checked the actual code and reporting functions, derived the relevant algebraic identities independently, constructed exact small counterexamples, and ran independent arithmetic and geometry regressions against all three engine snapshots. I also ran the repository's existing fibration test file against the inspected head.

The audit separates three questions: whether a displayed tuple is a solution, whether infinitely many solutions have been proved, and whether the explanation accurately states what was established. Passing point-substitution tests alone does not answer the other two questions.

**Result:** the reported homogeneous-threefold lifting error is real and persists through the inspected head. Two reporting claims need correction, and the explanation of primitive representatives with nonhomogeneous denominator exclusions has a repairable proof gap. The positive smoothness certificate, the two quartic-to-cubic maps, exact cubic group arithmetic, and the use of Mazur's theorem survived the independent checks. **No false infinitude verdict was demonstrated by this audit.** This is a scoped result, not a proof that every solver path is correct.

All work was read-only with respect to the repository. The tests load source files and, where private functions must be inspected, inject narrowly documented accessors into an in-memory copy. The proposed lifting correction was tested in memory. No source change, commit, deployment, message to Claude, or external computation service was made.

## Findings and classification

| ID | Finding | Classification | Evidence and consequence |
|---|---|---|---|
| EF-01 | A rational threefold slice is normalized before its eliminated coordinate is restored. | Demonstrated implementation error; lost valid witnesses. | The actual `userOf` closure returns `(1,3,5,7,1/2)` instead of the valid primitive tuple `(2,6,10,14,1)`. An already valid integer seed can be lost in the same way. This demonstrates a false rejection in the lifting step, not an end-to-end false “no solutions” verdict. |
| EF-02 | `fibWhy` says all but finitely many points of a fibre are solutions. | Demonstrated false explanatory claim. | An actually returned rational fibre has infinitely many positive primitive points excluded by `z-1=0`, and infinitely many that survive. Its infinitude verdict remains correct. Sign constraints can also discard infinitely many orbit points. |
| EF-03 | `noconfirmed` prose says every examined section was singular. | Unsupported inference; independently disproved as a general interpretation of the checker. | A specific smooth cubic returns `smooth:null` without timing out. A rendering unit test exposes the overstatement. I did not reproduce this specific cubic inside a full surface search that emits that sentence. |
| EF-04 | The projective proof treats all constraints as open after primitive normalization. | Repairable proof gap. | Primitivity is arithmetic, and nonhomogeneous denominator conditions on primitive representatives need not be projectively open. A complete elementary replacement proof is given below. |
| EF-05 | `torsion:true` can mean no infinite-order point was certified before a size/time cutoff. | Reporting/control-flow gap. | The code may skip points above 45 digits or stop the order-testing loop on time. “Every rational point found has finite order” is stronger than the recorded evidence. No forced timeout counterexample is claimed. |
| EF-06 | One proposed smoothness coordinate matrix has determinant zero. | Demonstrated implementation defect with conservative effect. | Its determinant is zero; replacing one entry gives determinant one. This wastes a certificate attempt. The remaining checks prevent it from yielding a false smoothness certificate. |
| EF-07 | Nonnegative is tested as Positive in every coordinate. | Demonstrated per-fibre missed opportunity. | A `w=0` elliptic fibre supplies 12 verified nonnegative primitive samples and a certified non-torsion point, yet has `strict:0`. The ordinary search may still succeed on another fibre. |
| EF-08 | Exceptional points, vertical components, and some smooth cubics are skipped. | Discovery limitations. | Finite chart omissions and a separately omitted rational line are explicitly tested. They do not refute the accepted elliptic component's infinitude argument. |

## Versions and subsequent fixes

| Snapshot | What changed or was checked |
|---|---|
| [Introduction: `2cd4bdc`](https://github.com/alonamit1729/affinemess-website/commit/2cd4bdc4cebcd1f3a5109e2a47cf37dc3466889b) | Introduces the plane-section solver and fibration tests. EF-01 is present. |
| [Update: `ef63f39`](https://github.com/alonamit1729/affinemess-website/commit/ef63f39ff8796827cc9169c62d893494a00e821f) | Correctly separates the two-plane candidate screen from confirmed genus-one sections and introduces `noconfirmed`. The engine diff changes only status ranking and final status selection; it does not change lifting, smoothness, maps, group arithmetic, or density handling. |
| [Inspected head: `c62c07d`](https://github.com/alonamit1729/affinemess-website/commit/c62c07dccdf56a4a2aff3015c35780d48b51c3e6) | Subsequent commits concern other features. The entire fibration block is byte-identical to the update. The `fibWhy` function is identical across all three app versions. EF-01 and the cofinite wording remain. |

I rechecked `main` at **2026-12-11 04:27 UTC / December 10, 8:27 p.m. Pacific**; it still pointed to `c62c07d`. The fibration block in that commit's generated `diophantine-analyzer.html` also matches `src/engine.js`. This verifies repository build consistency for the inspected block; it does not claim an independent live-browser deployment check.

The exact Git blob IDs and SHA-256 hashes are in `SOURCE-MANIFEST.json` in the regression archive. Relevant immutable source links:

- [Threefold slice and lift, engine lines 6738–6750](https://github.com/alonamit1729/affinemess-website/blob/c62c07dccdf56a4a2aff3015c35780d48b51c3e6/tools/diophantine-analyzer/src/engine.js#L6738-L6750).
- [Smoothness and group law, engine lines 5938–6022](https://github.com/alonamit1729/affinemess-website/blob/c62c07dccdf56a4a2aff3015c35780d48b51c3e6/tools/diophantine-analyzer/src/engine.js#L5938-L6022).
- [Fibre analysis and maps, engine lines 6754–6963](https://github.com/alonamit1729/affinemess-website/blob/c62c07dccdf56a4a2aff3015c35780d48b51c3e6/tools/diophantine-analyzer/src/engine.js#L6754-L6963).
- [Proof prose and status rendering, app lines 1645–1710](https://github.com/alonamit1729/affinemess-website/blob/c62c07dccdf56a4a2aff3015c35780d48b51c3e6/tools/diophantine-analyzer/src/app.js#L1645-L1710).

## 1. Projective lifting: exact reproduction and correction

The eliminated coordinate in a homogeneous threefold slice can satisfy

\[
qv_i=pv_j.
\]

The current implementation first divides the four retained integer coordinates by their gcd and then inserts `(p/q)` times the retained `j` coordinate. The resulting five-tuple may contain a fraction. `verify` correctly rejects that particular tuple over Z, but the lift should have selected its integral projective representative first.

To avoid the parser's alphabetic variable reordering, the regression uses the equivalent names `(a,b,c,d,e)` and the homogeneous equation

\[
a^3+b^3+c^3+d^3=3968e^3,
\qquad 2e=a.
\]

The retained projective point `(1,3,5,7)` satisfies the slice equation after restoring `e=1/2`, since

\[
1+27+125+343=496=3968/8.
\]

The actual closure returns `(1,3,5,7,1/2)` and its negative. Neither is integral. But

\[
(a,b,c,d,e)=(2,6,10,14,1)
\]

is positive, pairwise distinct, primitive, and satisfies both the original equation and the slice. Even feeding the retained part `(2,6,10,14)` of this valid seed to the closure leads it to divide by 2 and lose the valid representative.

### Correct integer construction

Given retained coordinates `X`, define the full integer vector by

\[
Y_k=qX_k\quad\text{for every retained coordinate},
\qquad Y_i=pX_j,
\]

and only then divide **all** coordinates by their gcd. Return both simultaneous signs, then verify the user's original equation, domain, constraints, and denominator exclusions. For the allowed homogeneous zero-coordinate slice, insert zero and use the same full-tuple normalization. This construction is invariant under nonzero rational projective scaling and preserves the slice relation exactly.

An equivalent implementation using the existing rational `lift` is:

```javascript
const projectiveUsers = X => {
  const r = lift(X.map(x => R(x)));     // Restore every coordinate first.
  const D = r.reduce((l, c) => blcm(l, c.d), 1n);
  const a = r.map(c => c.n * (D / c.d));
  const g = gcdAll(a);
  if (!g) return [];
  const w = a.map(x => x / g);
  return [w.map(x => R(x)), w.map(x => R(-x))];
};
```

Use this in the **homogeneous threefold** branch. The affine branch represents actual affine coordinates and must retain its existing dehomogenization; arbitrary common scaling there would change the problem.

The standalone lift regression has two expected failures on every audited snapshot. Applying only the proposed replacement **in memory** changes them to passes. The independent integer construction also passes 140 exact combinations of vectors, signs, slice ratios, and restored-coordinate positions. These are targeted correctness checks, not a claim that the whole search now finds every admissible fibre.

## 2. What to change first

1. **Fix the full-tuple lift (EF-01).** Keep exact verification after normalization. Add the failing primitive-seed regression.
2. **Correct proof and status prose (EF-02, EF-03, EF-05).** Say “infinitely many admissible points,” “smoothness not certified,” and “no point of infinite order certified” when those are the actual conclusions. Record singular, unknown, error, skipped, and unfinished counts separately. Preserve the useful candidate-screen correction from `ef63f39`.
3. **Document the complete density and denominator theorem (EF-04).** Store a strict witness on the normalization, identify its image component, and separate arithmetic primitivity from real openness. The elementary proof in Section 5 closes the nonhomogeneous-denominator gap without invoking a new heavy computational method.
4. **Remove the singular smoothness matrix and improve conservative discovery.** Add invertible coordinate choices or an additional exact fallback. Do not turn an inconclusive check into a positive certificate.
5. **Recover useful boundary cases.** Under Nonnegative, permit coordinates proved identically zero on the selected image and require positivity for the others. Recover exceptional points and rational components separately when useful.
6. **Export a compact certificate.** Keep the plane and slice, residual polynomial, normalization identities, origin and non-torsion point, exact multiples 1 through 12, map domain, and strict witness. This makes the mathematical chain replayable independently of the search order and UI state.

The following sections give the detailed derivations, proof qualifications, and exact examples supporting these recommendations.


## 3. Smoothness, exact group arithmetic, and Mazur

### Why the positive smoothness certificate works

Let \(F\) be a homogeneous ternary form of degree \(d\), in characteristic zero, and write \(m=d-1\). By Euler's identity, simultaneous vanishing of the three partial derivatives implies \(F=0\). Thus a projective singular point is exactly a nonzero projective common zero of those derivatives.

After substituting one of its matrices, `smoothCheck` requires the coefficient of \(y^m\) in each of \(G_x,G_y,G_z\) to be nonzero. Each derivative consequently has full degree \(m\) in \(y\) at every specialization of \((x,z)\). The homogeneous resultants

\[
 R_1(x,z)=\operatorname{Res}_y(G_x,G_y),\qquad
 R_2(x,z)=\operatorname{Res}_y(G_x,G_z)
\]

are binary forms of degree \(m^2\). Every simultaneous zero of all three partials with \((x,z)\ne(0,0)\) maps to a common projective root of \(R_1,R_2\). The code computes \(R_i(x,1)\) by \(m^2+1\) exact evaluations and rational interpolation, which suffices for that degree bound. The explicit `inf1`/`inf2` check handles \((x:z)=(1:0)\). The omitted projection centre \([0:1:0]\) cannot be singular because the three leading coefficients are nonzero.

`qCoprime` clears denominators and uses an exact polynomial gcd modulo one of three prime numbers, only when both leading coefficients remain nonzero modulo that prime. Any common nonconstant factor over ℚ would survive such a degree-preserving reduction, so a constant modular gcd proves coprimality over ℚ and hence the absence of a common algebraic root. This is a valid one-sided certificate. A nonconstant modular gcd may be caused by a bad prime, and the code correctly refuses to infer singularity from it.

The certificate is sufficient, not necessary. Pairwise resultants can have a common projected root arising from different roots in \(y\), even when no triple common root exists. The limited matrix choices may also fail the leading-coefficient guards. A failure to certify must remain “unknown.”

The fifth matrix is

\[
\begin{pmatrix}2&1&1\\1&1&0\\1&0&1\end{pmatrix},
\]

with determinant zero. The six determinants are \(1,1,1,1,0,6\). Replacing its bottom-right entry by 2 gives determinant 1. A singular matrix does not undermine the positive certificate: its pullback form depends on at most two independent linear forms and has a projective singularity at a kernel point, which the valid resultant test cannot certify smooth. Nevertheless, filter candidate matrices by nonzero determinant to avoid spending a proof attempt on it.

### Explicit smooth cubic that the current checker leaves unknown

Take

\[
F=x^3-3x^2y+3y^3+9xyz-9y^2z-3z^3.
\]

All three audited versions give `{smooth:null}` using a generous 5-second budget; in the local run the complete regression suite took under one second. All six matrix attempts fail at least one leading-coefficient guard for this cubic.

Here is a short exact proof that it is smooth over an algebraic closure of ℚ. Its partials divided by 3 are

\[
x^2-2xy+3yz,
\quad -x^2+3y^2+3xz-6yz,
\quad 3xy-3y^2-3z^2.
\]

If \(z=0\), the third equation gives \(y(x-y)=0\), and the first then forces \(x=y=0\), not a projective point. Set \(z=1\). The third equation gives \(y\ne0\) and \(x=y+1/y\). Substitution into the first two equations implies

\[
A(y)=y^4-3y^3-1=0,\qquad
B(y)=3y^3-2y^2+3y+1=0.
\]

But

\[
(-177y^2+175y-155)A(y)
+(59y^3-196y^2+37y+46)B(y)=201.
\]

This explicit polynomial identity rules out any common root over any characteristic-zero extension. It is checked with integer polynomial arithmetic in the supplied regression script, independently of the Analyzer and without a CAS.

The test suite also uses \(z(x^2+y^2+z^2)=0\), whose two singularities are non-real, and \(y(x^2+y^2-2z^2)=0\), whose singularities are real but defined only over ℚ(√2). Neither may be certified smooth. On the audited versions both produce `smooth:null`, a conservative and correct response.

### Exact third intersection and the arbitrary-origin group law

For distinct projective points \(p,q\) on a cubic, write

\[
F(p+tq)=\alpha t+\beta t^2
\]

using \(F(p)=F(q)=0\). Evaluating at \(t=1,-1\) gives

\[
\alpha=\frac{F(p+q)-F(p-q)}2,\qquad
\beta=\frac{F(p+q)+F(p-q)}2.
\]

The third intersection is represented by \(\beta p-\alpha q\), exactly the secant formula in `cubicThird`. The divisions by 2 are exact integers.

For the tangent, the code chooses \(v\) on the tangent line and independent of \(p\). Then

\[
F(p+tv)=At^2+F(v)t^3,\qquad
A=\frac{F(p+v)+F(p-v)}2.
\]

The third intersection is \(F(v)p-Av\). On a smooth plane cubic neither the secant nor tangent formula can yield the zero triple: that would make the whole line a component of the cubic. `primT` then changes only the representative.

Let `*` denote this third-intersection operation, and let \(O\) be any chosen rational point. Identify a point \(P\) with its divisor class \([P-O]\) in ⁠Pic⁰. If \(h\) is the class of a line section minus \(3O\), then

\[
[P*Q-O]=h-[P-O]-[Q-O].
\]

In particular \(Q_0=O*O\) has class \(h\). Therefore

\[
P+_O Q=O*(P*Q),\qquad -_O P=P*Q_0.
\]

These are precisely `cubicGroup`'s addition and negation. The origin need not be a flex. Binary multiplication follows from the same group law, including negative multipliers.

For defensive certificate verification, explicitly reject the zero triple, verify every intermediate point lies on the cubic, and keep `peqT` from accepting the zero triple as equal to an ordinary point. These guards improve auditability and error isolation; this audit found no valid smooth-cubic inputs making the current correct formulas reach a zero triple.

### Mazur criterion and reporting limits

Mazur's torsion theorem gives cyclic torsion orders \(1,2,\ldots,10,12\), or groups ℤ/2ℤ × ℤ/2mℤ with \(1\le m\le4\). Consequently every individual rational torsion point has order at most 12. Once the code has proved the cubic smooth and verified the rational origin and input point, exact inequalities

\[
[n]P\ne O\quad(1\le n\le12)
\]

prove infinite order. The test is not a heuristic estimate of rank. It makes no assertion that the point generates the full Mordell–Weil group, and none is needed here. A rank-zero conclusion would require additional evidence and cannot follow from finding only torsion in a bounded point search.

Source: B. Mazur, *Rational Isogenies of Prime Degree*, Inventiones Mathematicae 44 (1978), 129–162, Theorem 2 on printed page 130 and Theorem 4.1. The original paper is available at [the author's paper](https://www.math.columbia.edu/~goldfeld/Mazur-Goldfeld1978.pdf).

The current `order` routine computes an unnecessary 13th multiple after checking the 12th. It can return immediately after the twelfth inequality; this is a small performance opportunity, not an error.

The `elliptic` loop can skip points with more than 45 decimal digits or stop when time expires. A no-success result must record `tested`, `skipped`, and `unfinished`; use “no point of infinite order certified” unless every found point has a certified finite order. The renderer's `noconfirmed` branch should say “no genus-1 section was certified in the examined planes,” with separate counts for certified singular, smoothness unknown, and caught errors.


## 4. Plane sections and birational maps

### Plane restriction and base-line removal

Let `B[0], B[1], B[2]` be linearly independent vectors spanning the plane, with the first two spanning the pencil's base line. The substitution

\[
X=uB_0+vB_1+sB_2
\]

is an embedding of the plane, not a many-to-one parametrization. `restrict` expands the homogeneous surface polynomial exactly in these coordinates. If every term has an `s`-factor, the code removes the largest common power `s^k`; the residual degree is exactly `d-k`.

Every zero of the residual equation is a zero of the original plane restriction. The converse fails on `s=0`, where removed components may contribute further points. This is acceptable for an infinitude proof, but the result should not be described as a parametrization or enumeration of the entire plane section.

`planeCoords` uses a nonzero three-row minor and Cramer's rule, then explicitly verifies the resulting four-coordinate identity. The factors it introduces are a common projective scale. The construction of `planeOf` ensures the third vector is outside the base line. No failure of plane injectivity was found.

### Completing the square and removing repeated factors

On the affine plane chart used for a degree-`e` fibre, write

\[
G(x,y)=A(x)y^2+B(x)y+C(x),\qquad D(x)=B(x)^2-4A(x)C(x).
\]

The code's squarefree routine returns

\[
D=\ell S^2D_0,
\]

with `D0` monic and squarefree. It verifies this identity by exact multiplication, and separately checks squarefreeness when `deg D0 >= 2`. If the leading scalar is negative it is retained, not silently discarded. Integer rescaling subsequently constructs an integer polynomial `dz` and rational polynomial `Sx` satisfying the exact identity

\[
D=S_x^2\,d_z.
\]

The use of a square multiplier `m^2`, followed by simultaneous division of `dz` by a small prime square and multiplication of `Sx` by that prime, preserves this identity. Removing only a bounded list of small prime squares affects size, not validity.

The branch count is correctly calculated as

\[
b=\deg D_0+\bigl((2e-2-\deg D)\bmod 2\bigr).
\]

The homogeneous discriminant has degree `2e-2`; the term in parentheses records whether infinity is an odd-order zero. Equivalently it is the parity of `deg D0`. Thus `b` is even. For a geometrically connected double cover with squarefree branch divisor (here `b>=2`), its smooth model has genus `(b-2)/2`. The `b=0` constant-squareclass case is treated separately by the graphs/nonsquare branch. In particular, `b=4` is the genus-one case. This remains correct when the original plane curve has repeated factors, because the construction selects the double-cover component after square factors are removed.

On `A(x) Sx(x) != 0`, the inverse formulas are

\[
v=\frac{2Ay+B}{S_x},\qquad
y=\frac{S_xv-B}{2A},\qquad v^2=d_z(x).
\]

The first equation shows injectivity in the `y`-coordinate on this open subset. The map retains `x`, so it is nonconstant. It therefore maps infinitely many rational points to infinitely many original fibre points after deleting finitely many exceptional points.

#### Exceptional cases

* If `A=0` and `B!=0`, the code uses the branch with `Sx*v=B` and returns `y=-C/B`. This is correct. Locally the alternative expression `y=-2C/(Sx*v+B)` shows the extension is continuous at such a point; it is not an arbitrary assignment at a pole.
* The other sign above `A=0, B!=0` corresponds to a point escaping to infinity and is rejected.
* If `Sx=0`, the forward normalization map can identify branches. The inverse intentionally returns `null`; excluding these finitely many `x` values is harmless for infinitude.
* If `A=B=0` and `C!=0`, there is no affine solution.
* If `A=B=C=0`, the original fibre contains an entire vertical line. This line is absent from the selected double-cover component. The code returns `null` rather than recovering the line. This is a **missed opportunity**, not evidence that the accepted elliptic component is wrong.

An inexpensive example for the last case is

\[
(x-2z)(y^2z-x^3-xz^2-z^3)+w^4=0
\]

on the plane `w=0`. The entire line `x=2z` lies on the section, including `[x:y:z]=[2:3:1]`. The double-cover inverse rejects this point because its normalizing square factor vanishes. A separate common-factor/vertical-component routine could recover the line without changing the elliptic proof.

### Moving a rational point on the quartic

The normalized curve is a binary quartic

\[
V^2=D_h(p,q).
\]

For a primitive rational base point `(p0:q0:V0)`, the code finds integers `r,s` with `r*q0-s*p0=1` and substitutes

\[
p=rX+p_0Z,\qquad q=sX+q_0Z.
\]

Consequently the binary quartic becomes

\[
E(X,Z)=e_4X^4+e_3X^3Z+e_2X^2Z^2+e_1XZ^3+e_0Z^4,
\qquad e_0=V_0^2.
\]

The code checks the constant-coefficient identity explicitly. Its weighted coordinate scaling is correct: `V` changes by the square of a common scale for `p,q`.

The special `X=0` forward branch compares `V` directly to `V0`. This is correct for the present callers because every `(p,q)` passed in is coprime and has the same sign convention. In a future reusable helper accepting arbitrary weighted representatives, the comparison must instead be scale-aware (`V=V0*Z^2`). That is a **contract caveat**, not a demonstrated error in current inputs.

### Nonzero base ordinate

For `V0 != 0`, on `Z=1` put `V=V0+X*s`. After canceling `X`, the plane cubic is

\[
K(X,s,Z)=e_4X^3+e_3X^2Z+e_2XZ^2+e_1Z^3
-2V_0sZ^2-Xs^2=0.
\]

The exact polynomial identity is

\[
XK(X,s,1)=E(X,1)-(V_0+Xs)^2.
\]

This proves the backward formula. On `X!=0` the inverse is `s=(V-V0)/X`, proving birationality rather than just point preservation.

The base point with positive ordinate is sent to `[0:e1:2V0]`, the correct limiting slope. The base point with negative ordinate is sent to `[0:1:0]`. The current backward map rejects every cubic point with `Z=0`; in particular it does not recover that second base point. These are finite omissions. An explicit rational map of smooth projective curves extends over them, but extension is not necessary to prove infinitude on the open subset. Recovering them could improve witness discovery, especially under constraints.

### Zero base ordinate

For `V0=0`, squarefreeness means `e1 != 0`. Put `U=Z/X` and `W=V/X^2`. The cubic is

\[
W^2Z=e_1U^3+e_2U^2Z+e_3UZ^2+e_4Z^3.
\]

On `X!=0` this follows immediately by dividing the quartic equation by `X^4`. Conversely, in its affine chart,

\[
p=r+p_0U,\quad q=s+q_0U,\quad
x=p/q,\quad v=W/q^2.
\]

These are exactly the implemented formulas. The cubic point at infinity recovers the zero-ordinate base point if it belongs to the chosen original affine chart. A zero value of `q` is intentionally rejected. Tests include both a finite base point and a base point at infinity, with zero ordinate, so this less common route is exercised directly.

### Rational projections

For a conic with rational point `P`, homogeneous expansion gives

\[
G(P+tD)=tL(D)+t^2G(D).
\]

For a cubic with a *certified singular* rational point `P`,

\[
G(P+tD)=t^2Q(D)+t^3G(D).
\]

In either case `c1=G(P+D)-G(D)` is respectively `L(D)` or `Q(D)`, and the residual point is represented by `G(D)P-c1 D`, as implemented. Points for which the formula degenerates are skipped and every retained point is independently substituted back.

The threshold of four distinct images is conservative. Because these are evaluations of a rational map from an irreducible parameter space, two genuinely distinct defined images already imply nonconstancy, hence an infinite rational image. Four points are therefore adequate when the map identity and singularity premise are established. Four unrelated samples with no map identity would not be an infinitude proof. Retaining a compact map certificate would make that distinction explicit.


## 5. Density, constraints, and denominator exclusions

### The real-density argument is sound when stated precisely

Let E/Q be a smooth projective genus-one curve, with rational origin O and a certified non-torsion point P. The identity component E(R)^0 is a circle. Since the component group has order at most two, 2P lies in E(R)^0. It remains non-torsion. Its image in R/Z is therefore irrational, so the set of multiples 2nP is dense in E(R)^0.

For **every** rational Q, the translate Q+2nP is dense in the real component containing Q. Consequently every sufficiently small nonempty open arc around Q contains infinitely many distinct rational points. This is enough; one must not assume that multiples of P visit both real components. Translates handle the other component.

Suppose phi:E --> C is a nonconstant rational map to the fibre curve, extended to a morphism of projective curves. The strict witness must have a rational preimage Q on this chosen normalization, with the relevant map defined or continuously extended there; a solitary real singular point of C without a real preimage is insufficient. A finite-degree map has finite fibres, so infinitely many points in a small arc give infinitely many image points. If phi is birational this is especially immediate. At a point whose affine image is defined and satisfies strict sign, nonzero, and distinctness constraints, continuity preserves these conditions on a sufficiently small arc. An affine excluded denominator that is nonzero there is also nonzero on a smaller arc.

The strict witness need not itself be a multiple of the chosen generator. A translate Q+2nP is available for any rational Q. The current code's `pts` list and generated `cand` list therefore need not be restricted to one particular group orbit for this argument to work.

Primary research source: Alex Cowan, *The distribution of multiples of real points on an elliptic curve*, Journal of Number Theory 211 (2020), 530–544, https://arxiv.org/abs/1901.10656, https://doi.org/10.1016/j.jnt.2019.12.010. The local circle-group argument above is supplied explicitly and does not depend on a numerical distribution experiment.

#### Primitivity is enforced algebraically, not by openness

For a homogeneous equation over Z, the proof first gives infinitely many distinct projective rational points. Lift each entire projective tuple to integers by a common denominator and then divide the full tuple by its gcd. Distinct projective points give distinct primitive tuples up to simultaneous sign. Primitivity is not a real open condition and should not be included in the prose assertion that all constraints are open. The original four-dimensional lift must be normalized only after the fifth coordinate is restored; Section 1 addresses that bug.

### Nonhomogeneous denominator exclusions need a separate projective argument

Suppose the cleared equation is homogeneous but the original denominator is not, for example z-1. The solver evaluates this denominator on the selected primitive integer representative. Selecting that representative is not a continuous map on real projective space. Thus one cannot simply call the exclusion an open condition on the real elliptic curve.

A concrete failure of openness occurs on the rational conic of the surface

    (x^2*w-y*z^2)/(z-1) = 0.

Use order (w,x,y,z). The primitive tuples (1,m,m^2,1), m>=2, lie on the cleared surface and are all excluded. Projectively they tend to (0,0,1,0), which satisfies the original equation because its denominator is -1. Therefore the allowed primitive representatives do not define an open subset of the rational projective locus in general.

#### A sufficient theorem with an elementary proof

Let C/Q be a geometrically integral projective curve. Suppose rational points on C are infinite and dense in a nonempty real arc U. Suppose the image in P^(N-1) is nonconstant, with finitely many exceptional points, and that the scale-invariant strict constraints hold on U after one continuous choice of sign. For each original denominator D_j in Q[X_1,...,X_N], assume D_j is not identically zero on the affine cone over this image. Then infinitely many primitive integer representatives of points in U satisfy every denominator exclusion.

Proof:

1. Write D_j = sum_k D_{j,k}, where D_{j,k} is homogeneous of degree k. Let d_j be the largest degree for which D_{j,d_j} does not vanish identically on the cone. Parts of larger degree vanish at all tuples on the cone and can be ignored.
2. A nonzero homogeneous polynomial restricted to an integral projective curve has only finitely many zeros. Remove the finitely many zeros of all leading effective parts, and the map's finitely many exceptional points, from U. There remains a nonempty open subarc. Shrink it to an arc V with compact closure and with the chosen sign fixed.
3. Choose continuous real representatives r(q) on that closure, normalized to max norm 1. For every j there is epsilon_j>0 with |D_{j,d_j}(r(q))|>=epsilon_j throughout V. All lower homogeneous parts are uniformly bounded there.
4. For a primitive integer representative v=h*r(q), h=||v||_infinity>0, homogeneity gives D_j(v)=h^d_j*(D_{j,d_j}(r(q))+O(1/h)), uniformly for q in V. Hence D_j(v) is nonzero for all sufficiently large h, simultaneously for all finitely many denominators.
5. There are only finitely many integer tuples of bounded height. The dense rational points in V provide infinitely many distinct projective points, so infinitely many primitive representatives have sufficiently large height. Their sign/nonzero/distinct conditions are preserved by positive scaling and by the fixed sign choice.

This proves **infinitely many allowed primitive points**. It does not claim that only finitely many points of the entire real component are excluded. The proof works for a rational curve as well as an elliptic curve, provided rational points are dense on the chosen arc and all witnesses refer to the same irreducible image component.

A fully verified primitive witness generated from a rational point of the chosen normalization implies the nonidentity hypothesis for each D_j: if every homogeneous part vanished on the cone, then D_j would vanish at that witness. For a reducible residual curve, record the image component and the branch producing the strict witness. A point on a different component is not sufficient. In the smooth elliptic route there is a single irreducible source and hence an irreducible image. The genus-zero routes need the same association to a nonconstant parametrized component.

### Demonstrated false proof prose: not all but finitely many are solutions

`fibWhy` says, for both elliptic and rational routes, that all but finitely many points are solutions, before appending its constraints paragraph. This is too strong under positivity: a non-torsion orbit can visit both positive and negative arcs infinitely often. The correct conclusion is that a suitable open arc contains infinitely many admissible points.

There is also a precise denominator counterexample on an **actually returned rational fibre**, even with all sign constraints satisfied:

    Input: (x^2*w-y*z^2)/(z-1) = 0
    Domain: Z
    Constraint: Positive
    Seed in variable order (w,x,y,z): (4,2,1,4)

All three inspected versions return status `infinite`, with first fibre w=2x and route `singular`. On that fibre:

* For every integer m>=1, the tuple (w,x,y,z)=(2m,m,2m^3,1) is positive, primitive, and satisfies x^2*w-y*z^2=0. Its denominator is zero. There are infinitely many excluded primitive points on this single fibre.
* For every positive integer a coprime to 3, the tuple (18a,9a,2a^3,27) is positive, primitive, satisfies the same cubic and fibre, and has denominator 26. There are infinitely many allowed primitive points.

The **infinitude verdict is correct**. The **cofinite assertion in its explanation is false**. These should be recorded as different claims.

Suggested prose:

> The fibre has infinitely many rational points. A verified point lies in an admissible real arc, and rational points are dense on that arc. The map back is nonconstant and is defined outside a finite exceptional set. The argument for denominator exclusions and primitive representatives shows that infinitely many mapped points satisfy the original problem.

For affine input, this can be shortened to continuity of the map and of the original denominators. For homogeneous input with homogeneous denominators, finite zero sets suffice. For homogeneous input with nonhomogeneous denominators, use the leading-part theorem above. Avoid the blanket claim that all constraints, including primitivity, are open.

### Missed opportunity: nonnegative boundary fibres

The code forms `Pstrict` by replacing Nonnegative with Positive for **all** coordinates. This is a sufficient criterion for infinitude, but loses whole fibres on which one coordinate is identically zero.

An exact example is

    y^2*z-x^3+x*z^2-z^3+w^3 = 0,
    fibre w=0, domain Z, Nonnegative and Primitive.

The fibre is E: y^2*z=x^3-x*z^2+z^3. It is smooth (discriminant -368 for y^2=x^3-x+1). The rational point (x,y)=(0,1) is non-torsion: doubling gives (1/4,-7/8), which is not integral, contradicting Nagell–Lutz if the original point were torsion. Near the rational point (x,y,z)=(1,1,1), all three non-fixed coordinates remain positive. The density theorem yields infinitely many nonnegative primitive quadruples with w=0.

The scoped regression calls the existing fibre routine on the plane w=0 by adding an audit-only dispatch **in memory**. It gets `genus:1`, `infinite:true`, 12 valid nonnegative primitive samples, but `strict:0`. The source files are not modified. This is a per-fibre missed opportunity, not a demonstrated false end-to-end answer: the normal search might find another fibre with all-positive points.

A safe improvement: prove which coordinate functions vanish identically on the image curve. Under Nonnegative, accept these fixed zero coordinates and require strict positivity only for the remaining coordinates. Nonzero and Positive must still reject an identically zero coordinate. More ambitious local analysis can admit an even-order isolated zero, but requires an exact sign certificate; it should not be inferred from one sample.


## 6. Regression evidence and how to reproduce it

The downloadable archive contains only the independently written note, regression programs, run logs, and provenance. It expects an engine file from the repository; it does not need Sage, PARI, npm packages, API keys, or internet access during execution. Requirements are Python 3.9+ and a modern Node.js supporting BigInt. The audit used Node 24.24.0.

From the unpacked archive:

```sh
python3 run-regressions.py /absolute/path/to/tools/diophantine-analyzer/src/engine.js
```

The runner uses `app.js` beside the engine when available. For separately saved snapshots:

```sh
python3 run-regressions.py /absolute/path/to/engine.js \
  --app /absolute/path/to/app.js --json results.json
```

It verifies that source hashes remain unchanged. It caps each subprocess at 60 seconds. The focused suite took approximately **1–2 seconds per snapshot** in this environment; that is an observed local time, not a cross-platform guarantee.

| Suite | What is independently checked | Observed result |
|---|---|---|
| Projective lift | Actual `userOf` closure; valid primitive witness and its integer seed; independent integer construction over 140 cases. | Two expected failures on each engine version, two passing checks. Both failures disappear with the in-memory reference correction. |
| Smoothness and group law | Affine general-Weierstrass arithmetic over Python `Fraction` versus projective chord/tangent arithmetic; 11 curves, 66 origin/coordinate fixtures; singularities over quadratic extensions; an exact Bézout smoothness identity. | **9,707 checks pass per engine version.** |
| Birational maps | Independent fractions/polynomials, 15 squarefree decompositions, seven map configurations, 22 full point round trips, 13 deliberately excluded chart cases. | **542 checks pass per engine version.** |
| Density and denominators | An ordinary finder call plus explicit infinite excluded/surviving families; non-openness sequence; scoped nonnegative boundary fibre. | Three probes pass per engine version. Known discovery limitations are reported as observations. |
| Proof prose | Actual `fibWhy` and `fibCard` functions evaluated with minimal state. | Two expected assertion failures on the inspected head: cofinite wording and unknown-as-singular wording. This rendering test is not a full browser/search reproduction. |
| Repository's existing fibration tests | Existing upstream test file, unmodified, against inspected head. | `ALL OK (fibrations)`. Its point checks reuse the engine verifier, so this is supplementary to the independent oracles. |

The default runner deliberately exits **1** on the audited code. On the head this is two failing suites, comprising four failed assertions: two manifestations of EF-01 and the two prose checks. Do not interpret that expected baseline failure as a broken audit harness. A corrected implementation should make the affected checks pass. No prose suite was run for the two historical snapshots in the archived aggregate logs; the historical `fibWhy` functions were compared directly and are identical to the head's, while `noconfirmed` was introduced by the update.

To demonstrate the lifting correction without editing any source:

```sh
node projective-lift-regressions.cjs /absolute/path/to/engine.js --reference-fix
```

This mode changes only the known lifting expression in the loaded text, checks the real resulting closure, and produces four passes. It is a targeted reference experiment, not a deployed fix. The arithmetic regressions also use explicit exceptions instead of disableable Python assertions; the smooth/group suite passed under `python3 -O`.

The private-function and rendering hooks require unique source markers and stop if those markers change. A legitimate refactor may therefore require reviewing the harness. The smoothness regression accepts a future successful certificate for the currently missed smooth cubic; the nonnegative probe similarly records a future recognized boundary witness rather than demanding that the old limitation remain. The returned-fibre test is intentionally tied to an explicit small example and should be reviewed if search ordering changes substantially.

### Limits of the audit

The audit covers the specified elliptic-fibration feature and directly relevant helpers. It does not exhaustively verify arbitrary input parsing, every rational component, every timeout interleaving, the full website, other Diophantine solvers, or all possible surfaces. The examples prove specific mathematical facts and identify specific gaps; broad “zero wrong” benchmark claims are not used as a substitute for those proofs.

The positive results are supported by symbolic derivations as well as exact cross-checks. The missed-witness and false-prose results are demonstrated. The control-flow warning about unchecked points being described as torsion is established from the source, without claiming a forced public-UI reproduction. No finding here demonstrates a false `infinite` verdict.

## 7. Compact certificate format recommended for Claude

For each accepted fibre, retain enough exact data to reconstruct the proof without re-running the search:

| Stage | Suggested certificate data and independent checks |
|---|---|
| Original problem | Variable order, domain, constraints, cleared polynomial, and all original denominator exclusions. |
| Slice and plane | Rational slice equation, full-coordinate lift, plane basis with rank three, exact substituted polynomial. |
| Residual component | Removed base-line factor, residual polynomial, any selected vertical/rational component. Verify factor identities. |
| Normalization | `A,B,C,Sx,dz`, identity `B^2-4AC=Sx^2*dz`, squarefreeness and branch count, determinant-one coordinate change, base point. |
| Smooth cubic | Exact cubic coefficients and a replayable smoothness certificate. Keep failed attempts distinct from proven singularity. |
| Infinite order | Nonzero on-curve projective origin O and point P; points `[n]P` for n=1,...,12, exact group relations and inequality from O. No saturated basis or full-rank computation is needed. |
| Maps | Forward/backward rational expressions, their inverse identity on a specified open subset, finite exceptional set or nonconstant-map proof. |
| Admissibility | A rational preimage Q of the strict witness, image-component identity, maps defined/extended at Q, sign/nonzero/distinct checks, denominator nonidentity premise. |
| Integer output | Full-tuple denominator clearing and gcd normalization after all lifts; both orientations where appropriate; exact substitution of every displayed tuple. |
| Verdict | “Infinitely many” with the applicable density/denominator theorem. Never infer completeness, rank zero, or nonexistence from this search. |

For reducible direct conics, the starting point can lie on one rational line while generic projection samples lie on the other. For example, on `(x-z)(y+z)=0`, the positive point `[1:2:1]` lies on `x=z`, whereas generic projection through it lands on `y=-z`. Infinitude near the starting point is still valid on its own rational line, but a certificate should identify that component. More generally, a strict point on a singular image must have a real preimage on the selected normalization; a solitary real singular point by itself is not an open-arc witness. Elliptic witnesses actually generated as `back(p)` have the required preimage.

## References

1. [Introduction commit, December 10 solver](https://github.com/alonamit1729/affinemess-website/commit/2cd4bdc4cebcd1f3a5109e2a47cf37dc3466889b).
2. [December 10 candidate-screen/status update](https://github.com/alonamit1729/affinemess-website/commit/ef63f39ff8796827cc9169c62d893494a00e821f).
3. [Inspected subsequent head](https://github.com/alonamit1729/affinemess-website/commit/c62c07dccdf56a4a2aff3015c35780d48b51c3e6), including the immutable source links above and the Git blob IDs in the archive.
4. B. Mazur, [*Modular curves and the Eisenstein ideal*](https://www.numdam.org/articles/10.1007/BF02684339/), Publications Mathématiques de l'IHÉS 47 (1977), 33–186. Original torsion theorem cited by the application.
5. B. Mazur, [*Rational Isogenies of Prime Degree*](https://www.math.columbia.edu/~goldfeld/Mazur-Goldfeld1978.pdf), Inventiones Mathematicae 44 (1978), 129–162, Theorem 2, printed p. 130. A directly inspected primary-source statement of the fifteen possible rational torsion groups.
6. A. Cowan, [*The distribution of multiples of real points on an elliptic curve*](https://arxiv.org/abs/1901.10656), Journal of Number Theory 211 (2020), 530–544. The note supplies its own elementary circle-group argument for the density fact needed here.
7. N. Elkies, [Harvard Math 223 course notes, Fall 2024](https://abel.math.harvard.edu/~elkies/M223.24/index.html), discussion of real elliptic-curve components and density, and the divisor-class construction of the group law.

The explicit lifting counterexample, smoothness Bézout identity, denominator families, normalization derivations, and regression oracles in this note are independent audit calculations. All mathematical reasoning needed for the recommended corrections is included here; the archive provides executable checks and exact provenance.
