# Certificate for the Bremner–Macleod table

`data/bremner200.json` lists, for each $N \le 200$, the curve
$E_N: y^2 = x^3 + (4N^2+12N-3)x^2 + 32(N+3)x$ that parametrizes $\frac{a}{b+c} + \frac{b}{a+c} + \frac{c}{a+b} = N$,
its rank, generators and torsion, and for 46 values of $N$ a point that gives the **smallest positive solution**.
This folder proves what the table says. Nothing here uses Sage, floating point, or a stored height.

```sh
cd tools/diophantine-analyzer
python3 certs/bremner/certify.py            # recompute everything, compare with data/bremner200-cert.json (about 40 s)
python3 certs/bremner/certify.py --write    # after the table changes: rewrite the certificate and the provenance fields
node certs/bremner/pari_ellrank.js          # refresh pari_ellrank.json (only N = 1 and 125 depend on it)
python3 tests/bremner_cert_test.py          # the regression test (needs the built page served on port 8765)
```

Python 3.9+, standard library only. Every decision is an explicit `raise`, so `python3 -O` changes nothing.

## What "smallest" means

Among the positive integer solutions $(a, b, c)$, the one whose largest entry $\max(a, b, c)$ is least; reorderings count
as one solution. A smallest solution is primitive (dividing by a common factor lowers the maximum). The certificate
shows that the listed triple is the only minimizer up to reordering, and that it also has the least sum $a+b+c$ and the
fewest digits. Over $\mathbb{Q}$ there is no smallest solution (solutions scale); the page there speaks of the smallest
*primitive integer representative*.

## Why height order is not a proof

The table was built by scanning points $k_1P_1 + k_2P_2 + T$ in order of canonical height and taking the first one that
gives a positive triple. The triple of a point $Q$ has about $0.65\,\hat h(Q)$ digits, but only up to a bounded error,
so a point of larger height can give a smaller triple. It does happen: on $E_{34}$, with the table's generators,
$U = 1497P_1 - 604P_2$ has $\hat h(U) = 13598978.65\ldots$ and a largest entry of 8,858,943 digits, while
$V = 1008P_1 + 917P_2 + (0,0)$ has $\hat h(V) = 13598978.76\ldots$ and a largest entry of 8,858,942 digits
(`reversal` in the certificate; also computed exactly with gmpy2 on 2026-12-10, 146 s).

## The proof

Write $K = 8(N+3)$, $A = 4N^2+12N-3$, $B = 32(N+3)$, and $\hat h(P) = \lim 4^{-j}\ln H_x(2^jP)$, where
$H_x = \max(|X|, |Z|)$ for $x = X/Z$ in lowest terms (the normalization of Sage and of the table).

1. **Size from the $x$-height.** A positive solution comes from a point with $-A < x < -4$. Write $x = -u/w^2$,
   $y = v/w^3$ in lowest terms, so $H_x = u$. The triple is $(R_1, R_2, R_3)/g$ with
   $R_{1,2} = Kw^3 + uw \pm v$, $R_3 = 2(N+2)uw - Kw^3$, and $g \mid K(2N+5)$ because
   $(N+2)(R_1+R_2) - R_3 = K(2N+5)w^3$ and $g$ is prime to $w$. From $4w^2 < u < (2N+3)^2w^2$:
   $$\frac{u^{3/2}}{(2N+3)\,K\,(2N+5)} < \max(a,b,c) \le a+b+c < 2(N+3)\,u^{3/2}.$$
2. **$x$-height from the canonical height.** Doubling is $x \mapsto F/G$ with $F = (X^2-BZ^2)^2$,
   $G = 4XZ(X^2+AXZ+BZ^2)$, of resultant $256B^4(A^2-4B)^2$. With $C = \max((1+B)^2, 4(1+A+B))$,
   $H^4/(8!\,C^7) \le H_x(2P) \le C\,H^4$, so $-\tfrac13\ln(8!\,C^7) \le \hat h - \ln H_x \le \tfrac13\ln C$.
3. **The cutoff.** Together: if $P$ and $Q$ give positive triples and $\hat h(Q) > \hat h(P) + W_N$, then the largest entry
   of $Q$'s triple exceeds the sum of $P$'s. $W_N$ is the `buffer` of each row; it is below 67.3 for $N \le 200$.
4. **The finite check.** `certify.py` encloses the height pairing rigorously (`height.py`), lists every
   $\pm(k_1P_1+k_2P_2)$ of height at most $\hat h(P) + 80$, and decides for each, with $T = O$ and $T = (0,0)$, whether the
   triple is positive (`points.py`, interval arithmetic on a grid of $2^{-768}$; an undecided sign aborts). The other
   torsion points and the sign of the point only permute the triple. In 45 rows the listed point is the only positive
   one in the window. For $N = 34$ there is a second, $11P_2$; its largest entry (302 digits against 270) is bounded
   below rigorously without writing it out (`sizes.py`).
5. **All rational points are covered.** `basis.py` proves the rank by 2-isogeny descent (Tate's formula; the local
   tests keep any class they cannot exclude), bounds the index of the listed generators in $E_N(\mathbb{Q})$/torsion by
   a Hermite-type height bound (every nontorsion point has $\hat h > \ln 3$, by an exhaustive search for small points,
   which also shows the torsion is the six multiples of $(K, K(2N+5))$), and rules out each prime up to that bound by
   reduction modulo good primes. This is done for all 105 rows of positive rank.
6. **The other rows.** $N = 1$: Nesbitt's inequality. $N = 2$: rank 0, and the torsion gives the multiples of
   $(1, 1, 3)$. For 140 values of $N$ the first descent list has no negative class, so no rational point has $x < 0$.
   For the last 12 the rank is 0 (`central.py`: $L(E_N, 1) \ne 0$ by a certified computation, then Kolyvagin) and the
   six torsion points have $x \ge 0$.

Ranks: 176 by descent, 22 by the central value, 2 (N = 1 and 125) by PARI's `ellrank` (lower bound = upper bound;
`pari_ellrank.json`, PARI 2.15.2). The table's old flag `proved` could not say which program had proved a rank, so each
row now has `rankProof` (`method`, `lower`, `upper`) and, for positive rank, `saturation` (`status`, `indexBound`,
`primes`), both written by `certify.py --write`.

## Binding to the table

Each certificate entry carries `key`, a hash of its row (`rowkey.py`: everything except the two provenance fields).
`src/build.py` attaches a row's certificate to the page only if the key still matches; otherwise the page calls the
listed point "a candidate for the smallest, not certified", and the downloaded script claims only "a positive integer
solution". So after any change to `bremner200.json`: run `certify.py --write`, read the diff, rebuild.

## Where this came from

On 2026-12-09 Alon shared an audit of the table written with ChatGPT. It confirmed all 46 listed solutions and showed
that the page's argument ("first positive point in order of height") was insufficient, with the $E_{34}$ example
above. `height.py`, `points.py`, `sizes.py`, `basis.py` and `central.py` are that audit's verifier, unchanged except
that `central.py` accepts any $N$; `certify.py` is its `verify.py` reworked to bind the result to the table and write
the provenance. Before adopting it, the Analyzer's session re-derived the bounds of steps 1–3, checked the algebraic
identities symbolically, recomputed the minimum for the smaller rows by exact brute force over all six torsion points
(independent code), computed the $E_{34}$ pair exactly, and compared ranks and saturation with PARI.
