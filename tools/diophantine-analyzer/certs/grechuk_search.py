# Search for quadratic certificates (Grechuk–Go, arXiv:2610.18916) for F(x, y) = 0 with F monic cubic in y.
#   python3 certs/grechuk_search.py [eq ...]   -> writes certs/found.json; then certs/make_catalog.py puts it in engine.js (the page re-checks every certificate)
# A certificate: H = q y^2 + B(x) y + C(x) positive definite, d in {1, 2, -2, 3, -3}, with H*T ≡ U^2 + d V^2 (mod F),
# U, V in Z[x]; on every solution H_0 (the part of |H| prime to 2d) lies in the bad classes of Corollary 3, so an odd
# prime p (in the right classes) divides H, T, U, V; the Bezout identity E U + G V = c bounds p; for each such p the
# system F = H = T = U = V = 0 (mod p) has no solution.
import json, os, sys, itertools, time
from sympy import symbols, Poly, resultant, factor_list, sqrt, I, expand, rem, div, gcdex, invert, together, fraction, factorint, ZZ, QQ, lcm, Rational, nsimplify, im, re, conjugate
x, y = symbols('x y')
here = os.path.dirname(os.path.abspath(__file__))

COND = {1: (4, {3}), 2: (8, {5, 7}), -2: (8, {3, 5}), 3: (3, {2}), -3: (12, {5, 7})}

def sols_mod(Fc, m):  # Fc: python function F(x, y) on ints
    return [(a, b) for a in range(m) for b in range(m) if Fc(a, b) % m == 0]

def v(n, p, cap):
    k = 0
    while n % p == 0 and k < cap: n //= p; k += 1
    return k

def h0_classes(Hc, S2, S3, d, K2=64, K3=27):
    """set of H_0 mod M over all solutions, or None if not determined (needs H > 0)"""
    M, bad = COND[d]
    twos = []  # (a, odd part mod 8)
    for (a_, b_) in S2:
        h = Hc(a_, b_) % K2
        if h == 0: return None
        a = v(h, 2, 6)
        if a + 3 > 6: return None
        twos.append((a, (h >> a) % 8))
    if d in (1, 2, -2):
        return {o % M for (_, o) in twos}
    threes = []
    for (a_, b_) in S3:
        h = Hc(a_, b_) % K3
        if h == 0: return None
        b = v(h, 3, 3)
        if b + 1 > 3: return None
        threes.append((b, (h // 3 ** b) % 3))
    out = set()
    for (a, o8) in twos:
        for (b, r3) in threes:
            # H0 = H / (2^a 3^b): mod 3 -> r3 * inv(2^a); mod 4 -> o8 * inv(3^b)
            m3 = (r3 * pow(2, a, 3)) % 3  # inv(2) = 2 mod 3, 2^a self-inverse
            m4 = (o8 * pow(3, b, 4)) % 4
            if d == 3: out.add(m3)
            else: out.add(next(z for z in range(12) if z % 3 == m3 and z % 4 == m4))
    return out

def poly_eval_fn(P):
    p = Poly(P, x, y)
    terms = [(int(c), e) for e, c in zip(p.monoms(), p.coeffs())]
    return lambda a, b: sum(c * a ** e[0] * b ** e[1] for c, e in terms)

def represent(R, d):
    """U, V in Z[x] and kappa with kappa*R = U^2 + d V^2, or None"""
    ext = I if d == 1 else sqrt(-d)
    try:
        lc, facs = factor_list(R, x, extension=ext)
    except Exception:
        return None
    # pair conjugate factors; a factor equal to its own conjugate (up to scaling) must occur to an even power
    pool = [(f, e) for f, e in facs]
    W = 1
    used = [False] * len(pool)
    for i, (f, e) in enumerate(pool):
        if used[i]: continue
        fc = expand(f.subs(ext, -ext)) if True else None
        j = next((k for k in range(len(pool)) if not used[k] and k != i and expand(pool[k][0] - fc) == 0), None)
        if j is None:
            # self-conjugate (rational) factor: needs an even power
            if e % 2: return None
            W *= f ** (e // 2); used[i] = True
        else:
            if pool[j][1] != e: return None
            W *= f ** e; used[i] = used[j] = True
    W = expand(W)
    Wc = expand(W.subs(ext, -ext))
    U = expand((W + Wc) / 2); Vs = expand((W - Wc) / 2)
    V = expand(Vs / ext)
    if U.has(ext) or V.has(ext): return None
    # scale to integer coefficients
    den = 1
    for c in Poly(U, x).coeffs() + (Poly(V, x).coeffs() if V != 0 else []):
        den = lcm(den, Rational(c).q)
    U, V = expand(U * den), expand(V * den)
    kappa_num = expand(U ** 2 + d * V ** 2)
    k = expand(kappa_num / R)
    if not k.is_Rational: return None
    k = Rational(k)
    if k <= 0: return None
    if k.q != 1:
        U, V = expand(U * k.q), expand(V * k.q); k = Rational(k.p * k.q)
    return U, V, int(k)

def certify(F, H, d, Fc, S2, S3):
    Hc = poly_eval_fn(H)
    cl = h0_classes(Hc, S2, S3, d)
    M, bad = COND[d]
    if cl is None or not cl or not cl <= bad: return None
    R = expand(resultant(F, H, y))
    if R == 0: return None
    rep = represent(R, d)
    if not rep: return None
    U, V, kappa = rep
    # T = kappa * R / H in Q(x)[y]/(F)
    inv = invert(H, F, y)
    T = rem(expand(kappa * R * inv), F, y)
    T = together(T); num, den = fraction(T)
    if Poly(den, x, y).total_degree() > 0: return None
    T = expand(num / den)
    if any(Rational(c).q != 1 for c in Poly(T, x, y).coeffs()):
        s = 1
        for c in Poly(T, x, y).coeffs(): s = lcm(s, Rational(c).q)
        T = expand(T * s); U = expand(U * s); V = expand(V * s)  # H T s^2? keep identity: scale needs square
        return None
    if expand(rem(expand(H * T - U ** 2 - d * V ** 2), F, y)) != 0: return None
    # Bezout in x
    if V == 0: return None
    s_, t_, g = gcdex(Poly(U, x, domain=QQ), Poly(V, x, domain=QQ))
    if g.degree() > 0: return None
    den = 1
    for c in s_.coeffs() + t_.coeffs() + g.coeffs(): den = lcm(den, Rational(c).q)
    E = expand(s_.as_expr() * den / g.as_expr()); G = expand(t_.as_expr() * den / g.as_expr())
    c = int(expand(E * U + G * V))
    if c == 0: return None
    primes = [p for p in factorint(abs(c)) if p % 2 == 1 and (p % M in bad if d != -3 else p % 12 in bad) and (2 * d) % p != 0]
    if d == 3: primes = [p for p in factorint(abs(c)) if p % 3 == 2 and p != 2]
    Tc, Uc, Vc = poly_eval_fn(T), poly_eval_fn(U + 0 * y), poly_eval_fn(V + 0 * y)
    for p in primes:
        if p > 20000: return None
        for a in range(p):
            if Uc(a, 0) % p or Vc(a, 0) % p: continue
            for b in range(p):
                if Fc(a, b) % p == 0 and Hc(a, b) % p == 0 and Tc(a, b) % p == 0: return None
    return dict(H=str(H), T=str(T), U=str(U), V=str(V), d=d, E=str(E), G=str(G), c=str(c), primes=primes, kappa=kappa)

def prefilter(q, b1, b0, S2x, S2y, S3x, S3y):
    """all (c2, c1, c0, d) with the class condition, vectorized over c2, c1, c0"""
    import numpy as np
    C2, C1, C0 = np.meshgrid(np.arange(1, 2 * CRNG + 1), np.arange(-CRNG, CRNG + 1), np.arange(-CRNG, CRNG + 1), indexing='ij')
    C2, C1, C0 = C2.ravel(), C1.ravel(), C0.ravel()
    A2, A1, A0 = b1 * b1 - 4 * q * C2, 2 * b1 * b0 - 4 * q * C1, b0 * b0 - 4 * q * C0
    pd = (A2 < 0) & (A1 * A1 - 4 * A2 * A0 < 0)
    C2, C1, C0 = C2[pd], C1[pd], C0[pd]
    if not len(C2): return []
    def vals(X, Y, m):
        base = (q * Y * Y + (b1 * X + b0) * Y) % m
        return (base[None, :] + C2[:, None] * (X * X)[None, :] + C1[:, None] * X[None, :] + C0[:, None]) % m
    h = vals(S2x, S2y, 64)
    a = np.zeros_like(h); t = h.copy()
    for _ in range(6):
        ev = (t % 2 == 0) & (t != 0); a += ev; t = np.where(ev, t // 2, t)
    good2 = (h != 0).all(1) & (a <= 3).all(1)
    o = t % 8  # odd part mod 8 (valid since a <= 3)
    out = []
    for d in (1, 2, -2):
        M, bad = COND[d]
        ok = good2 & np.isin(o % M, list(bad)).all(1)
        out += [(int(C2[i]), int(C1[i]), int(C0[i]), d) for i in np.nonzero(ok)[0]]
    if len(S3x):
        h3 = vals(S3x, S3y, 27)
        bb = np.zeros_like(h3); t3 = h3.copy()
        for _ in range(3):
            ev = (t3 % 3 == 0) & (t3 != 0); bb += ev; t3 = np.where(ev, t3 // 3, t3)
        good3 = (h3 != 0).all(1) & (bb <= 2).all(1)
        r3 = t3 % 3
        # H0 mod 3 = r3 * 2^a (mod 3): need the same for every pair of points -> test each point separately (sufficient
        # for d = 3 when every a and every r3 combine to 2; certify() does the exact pairwise test)
        par = (a % 2)
        cand = np.nonzero(good2 & good3)[0]
        for i in cand:
            s2 = set(zip(par[i].tolist(), o[i].tolist())); s3 = set(zip(bb[i].tolist(), r3[i].tolist()))
            for d in (3, -3):
                M, bad = COND[d]; cls = set()
                for (pa, o8) in s2:
                    for (b_, r_) in s3:
                        m3 = (r_ * (1 if pa == 0 else 2)) % 3; m4 = (o8 * (1 if b_ % 2 == 0 else 3)) % 4
                        cls.add(m3 if d == 3 else next(z for z in range(12) if z % 3 == m3 and z % 4 == m4))
                if cls and cls <= bad: out.append((int(C2[i]), int(C1[i]), int(C0[i]), d))
    return out


SMALLP = [p for p in range(3, 400) if all(p % k for k in range(2, int(p ** 0.5) + 1))]
def jac(a, n):
    a %= n; r = 1
    while a:
        while a % 2 == 0:
            a //= 2
            if n % 8 in (3, 5): r = -r
        a, n = n, a
        if a % 4 == 3 and n % 4 == 3: r = -r
        a %= n
    return r if n == 1 else 0

def norm_sig(Fy, q, b1, b0, c2, c1, c0, d, xs):
    """cheap necessary test: R(x0) = Res_y(F, H)(x0) must be kappa times a norm from Q(sqrt(-d)) for a fixed kappa, so its sign
    (d > 0) and its set of inert primes with odd valuation must not depend on x0. Fy: coefficient lists of F in y at each x0."""
    sig = None
    for x0, f in zip(xs, Fy):
        B, C = b1 * x0 + b0, c2 * x0 * x0 + c1 * x0 + c0
        r = list(f)  # pseudo-remainder of f (high -> low) by q y^2 + B y + C
        while len(r) > 2:
            lead = r[0]; r = [q * t for t in r]
            r[1] -= lead * B; r[2] -= lead * C; r = r[1:]
        r1, r0 = r
        N = q * r0 * r0 - B * r0 * r1 + C * r1 * r1
        if N == 0: return False
        sgn = (N > 0) if d > 0 else True
        n = abs(N); odd = []
        for p in SMALLP:
            if p * p > n and n < 400 and n > 1: pass
            if n % p == 0:
                k = 0
                while n % p == 0: n //= p; k += 1
                if k % 2 and q % p and (2 * d) % p and jac(-d, p) == -1: odd.append(p)
        if n > 1 and n < 160000 and jac(-d, n) == -1 and q % n and (2 * d) % n: odd.append(n)  # n prime here
        t = (sgn, tuple(odd))
        if sig is None: sig = t
        elif t != sig: return False
    return True

RNG, CRNG, QMAX = int(os.environ.get('RNG', '3')), int(os.environ.get('CRNG', '8')), int(os.environ.get('QMAX', '4'))

def search(F):
    import numpy as np
    Fc = poly_eval_fn(F)
    S2, S3 = sols_mod(Fc, 64), sols_mod(Fc, 27)
    S2x, S2y = np.array([p[0] for p in S2], dtype=np.int64), np.array([p[1] for p in S2], dtype=np.int64)
    S3x, S3y = np.array([p[0] for p in S3], dtype=np.int64), np.array([p[1] for p in S3], dtype=np.int64)
    cands = []
    for q in range(1, QMAX + 1):
        for b1, b0 in itertools.product(range(-RNG, RNG + 1), repeat=2):
            for (c2, c1, c0, d) in prefilter(q, b1, b0, S2x, S2y, S3x, S3y):
                cands.append((q, b1, b0, c2, c1, c0, d))
    xs = list(range(-7, 8))
    Fp = Poly(F, y); Fco = [poly_eval_fn(cf + 0 * y) for cf in Fp.all_coeffs()]
    Fy = [[fc(x0, 0) for fc in Fco] for x0 in xs]
    cands = [t for t in cands if norm_sig(Fy, *t, xs)]
    cands.sort(key=lambda t: (t[0] + abs(t[1]) + abs(t[2]) + t[3] + abs(t[4]) + abs(t[5])))  # small H first
    for (q, b1, b0, c2, c1, c0, d) in cands:
        H = q * y ** 2 + (b1 * x + b0) * y + c2 * x ** 2 + c1 * x + c0
        r = certify(F, H, d, Fc, S2, S3)
        if r: return r
    return None

def run_one(s):
    from sympy import sympify
    L, Rr = s.split('=')
    F = expand(sympify(L.replace('^', '**')) - sympify(Rr.replace('^', '**')))
    t0 = time.time(); r = search(F)
    print(f'{s:32} {"CERT d=" + str(r["d"]) + " H=" + r["H"] + " primes " + str(r["primes"]) if r else "-"}  {time.time() - t0:.0f}s', flush=True)
    return dict(eq=s, **r) if r else None

if __name__ == '__main__':
    from multiprocessing import Pool
    eqs = [l.strip() for l in open(os.path.join(here, 'table1.txt')) if l.strip() and not l.startswith('#')]
    only = sys.argv[1:]
    eqs = [s for s in eqs if not only or s in only]
    outp = os.path.join(here, 'found.json')
    prev = json.load(open(outp)) if os.path.exists(outp) and os.environ.get('KEEP') else []
    done = {r['eq'] for r in prev}
    out = prev
    with Pool(int(os.environ.get('JOBS', '3'))) as pool:
        for r in pool.imap_unordered(run_one, [s for s in eqs if s not in done], chunksize=1):
            if r:  # written as soon as each certificate is found, so a timeout loses nothing
                out.append(r); json.dump(out, open(outp, 'w'), indent=1)
