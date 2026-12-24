"""Check the algebraic certificates of rigid six-point seven-distance sets. Standard library only.

    python3 verify.py certificates.json[l][.gz] ...        (a file holds one certificate per line, or a list)

A certificate gives an integer polynomial P of degree k, a rational interval (a, c), and polynomials X_i, U_i, W with
integer coefficients and denominators D.  With t the root of P in (a, c) and P' the derivative, the six points are

    p0 = (0,0),  p1 = (1,0),  p_i = (x_i, u_i*s),   s = sqrt(w),
    x_i = X_i(t)/(D P'(t)),   u_i = U_i(t)/(D P'(t)),   w = W(t)/(D P'(t)),   u_b = 1.

For each certificate the script proves, in integer arithmetic only:
  1. P is irreducible over Q: it is irreducible modulo the prime given, or its factorization degrees
     modulo several primes rule out a proper factor, or Zassenhaus' lifting method finds none.  So K = Q(t) has degree k and P is t's minimal polynomial.
  2. P has exactly one root t in (a, c), and w(t) > 0: the points are real.
  3. All eight equations |p_a p_b|^2 = |p_c p_d|^2 of the distance pattern hold in K (identities modulo P).
  4. The seven squared distances are pairwise different and not zero: exactly seven distances.
  5. The 8 x 8 Jacobian of the equations at the points is nonsingular (its determinant, up to the factor w^2, is nonzero
     in a residue field of K).  So the set is rigid: isolated up to similarity among the sets with its pattern.
  6. The degree of the coordinate field L = K(s): either w is not a square in K (it is not one in a residue field of odd
     characteristic), and [L:Q] = 2k, or a square root of w in K is given, and [L:Q] = k.
  7. The coordinates agree with the decimals on the card to 9 digits.
"""
import sys, json, gzip, itertools
from fractions import Fraction as Fr
E = list(itertools.combinations(range(6), 2))
PRIMES = [p for p in range(2, 20000) if all(p % r for r in range(2, int(p ** .5) + 1))]

# ---- polynomials over F_p, lists from the constant term up
def trim(a):
    while a and a[-1] == 0: a.pop()
    return a
def rem(a, h, p):
    a = [c % p for c in a]; n = len(h) - 1; iv = pow(h[-1], -1, p)
    for i in range(len(a) - 1, n - 1, -1):
        c = a[i] * iv % p
        if c:
            for j in range(n + 1): a[i - n + j] = (a[i - n + j] - c * h[j]) % p
    return trim(a[:n])
def mul(a, b, h, p):
    if not a or not b: return []
    r = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        if x:
            for j, y in enumerate(b): r[i + j] += x * y
    return rem(r, h, p)
def sub(a, b, p):
    m = max(len(a), len(b)); return trim([((a[i] if i < len(a) else 0) - (b[i] if i < len(b) else 0)) % p for i in range(m)])
def power(a, e, h, p):
    r = rem([1], h, p)
    while e:
        if e & 1: r = mul(r, a, h, p)
        a = mul(a, a, h, p); e >>= 1
    return r
def gcd(a, b, p):
    a, b = trim([c % p for c in a]), trim([c % p for c in b])
    while b: a, b = b, rem(a, b, p)
    return a
def factor_degrees(f, p):
    """degrees of the irreducible factors of f mod p (f squarefree mod p, else None)"""
    f = trim([c % p for c in f]); df = trim([i * c % p for i, c in enumerate(f)][1:])
    if len(gcd(f, df, p)) != 1: return None
    out = []; d = 0; y = rem([0, 1], f, p)
    while len(f) > 1:
        d += 1
        if 2 * d > len(f) - 1: out.append(len(f) - 1); break
        y = power(rem(y, f, p), p, f, p); g = gcd(f, sub(y, rem([0, 1], f, p), p), p)
        out += [d] * ((len(g) - 1) // d)
        if len(g) > 1:                                  # f := f / g
            q = []; a = f[:]; iv = pow(g[-1], -1, p)
            for i in range(len(f) - len(g), -1, -1):
                c = a[i + len(g) - 1] * iv % p; q.append(c)
                for j in range(len(g)): a[i + j] = (a[i + j] - c * g[j]) % p
            f = q[::-1]
    return out
def irreducible_mod(h, p): return len(h) == 2 or factor_degrees(h, p) == [len(h) - 1]

# ---- exact arithmetic modulo P over Q
def zmul(a, b):
    r = [0] * (len(a) + len(b) - 1)
    for i, x in enumerate(a):
        for j, y in enumerate(b): r[i + j] += x * y
    return r
def zadd(*T):
    """sum of c*poly over (c, poly)"""
    r = [0] * max(len(a) for _, a in T)
    for c, a in T:
        for i, x in enumerate(a): r[i] += c * x
    return r
def divisible(a, P):
    """P | a over Q (pseudo-division)"""
    a = a[:]; n = len(P) - 1; l = P[-1]
    while len(a) > n:
        c = a.pop()
        if c:
            a = [l * x for x in a]; s = len(a) - n
            for j in range(n): a[s + j] -= c * P[j]
    return not any(a)
def irreducible_lifting(P):
    """P is irreducible over Q, by Zassenhaus' method at a prime where P splits into k different linear factors:
    lift the roots to modulus p^e beyond twice the bound for the coefficients of l*(factor), l the leading coefficient,
    and see that no product of fewer than k factors divides P"""
    k = len(P) - 1; l = P[-1]; norm = sum(c * c for c in P)
    val = lambda f, x, m: sum(c * pow(x, i, m) for i, c in enumerate(f)) % m
    for p in PRIMES[1:]:
        if l % p == 0: continue
        R = [x for x in range(p) if val(P, x, p) == 0]
        if len(R) == k: break
    else: raise AssertionError('irreducibility not shown')
    bound = 2 * abs(l) * 2 ** k * (int(norm ** .5) + 1); m = p; dP = [i * c for i, c in enumerate(P)][1:]
    while m <= bound:
        m = m * m; R = [(x - val(P, x, m) * pow(val(dP, x, m), -1, m)) % m for x in R]
    for r in range(1, k // 2 + 1):
        for S in itertools.combinations(R, r):
            f = [l % m]
            for x in S: f = [((f[i - 1] if i else 0) - x * (f[i] if i < len(f) else 0)) % m for i in range(len(f) + 1)]
            f = [c - m if 2 * c > m else c for c in f]
            assert not divisible(P, f), 'reducible'
    return 'irreducible by lifting its roots mod %d' % p
# ---- rational interval arithmetic
def imul(a, b):
    v = [x * y for x in a for y in b]; return min(v), max(v)
def ival(a, t):
    r = (Fr(0), Fr(0))
    for c in reversed(a): r = imul(r, t); r = (r[0] + c, r[1] + c)
    return r
def idiv(a, b):
    assert b[0] > 0 or b[1] < 0; return imul(a, (1 / b[1], 1 / b[0]))

def check(C):
    P = C['poly']; k = len(P) - 1; cls = C['classes']; b = C['b']; dP = [i * c for i, c in enumerate(P)][1:]
    assert len(cls) == 15 and len(set(cls)) == 7
    # 1. irreducible
    if C['inert_prime']:
        p = C['inert_prime']; assert P[-1] % p; how = 'irreducible mod %d' % p
        assert irreducible_mod([c % p for c in P], p)
    else:
        poss = set(range(1, k)); used = []              # possible degrees of a proper factor
        for p in PRIMES[2:120]:
            D = factor_degrees(P, p) if P[-1] % p else None
            if D:
                S = {0}
                for d in D: S |= {s + d for s in S}
                if poss - S: used.append(p); poss &= S
            if not poss: break
        how = irreducible_lifting(P) if poss else 'irreducible by its factor degrees mod ' + ', '.join(map(str, used))
    # 2. the root
    a, c = map(Fr, C['interval']); val = lambda t: sum(x * t ** i for i, x in enumerate(P))
    if a == c: assert val(a) == 0
    else: assert a < c and val(a) * val(c) < 0
    I = (a, c); dI = ival(dP, I); assert dI[0] > 0 or dI[1] < 0
    # common denominator: every coordinate is N/(M P'(t))
    raw = {('x', i): C['x'][str(i)] for i in range(2, 6)} | {('u', i): C['u'][str(i)] for i in range(2, 6)} | {'w': C['w']}
    M = 1
    from math import lcm
    for q in raw.values(): M = lcm(M, q[0])
    N = {key: [M // q[0] * z for z in q[1:]] for key, q in raw.items()}
    one = [M * z for z in dP]; X = [[0], one] + [N['x', i] for i in range(2, 6)]; U = [[0], [0]] + [N['u', i] for i in range(2, 6)]; W = N['w']
    assert divisible(zadd((1, U[b]), (-1, one)), P)
    num = lambda A: idiv(ival(A, I), ival(one, I))
    w = num(W); assert w[0] > 0
    # 3. equations.  dist * (M P')^3 = dx^2 * (M P') + du^2 * W
    dist = {}
    for e in E:
        dx = zadd((1, X[e[0]]), (-1, X[e[1]])); du = zadd((1, U[e[0]]), (-1, U[e[1]]))
        dist[e] = zadd((1, zmul(zmul(dx, dx), one)), (1, zmul(zmul(du, du), W)))
    first = {}; Q = []
    for e, z in zip(E, cls):
        if z in first: Q.append((first[z], e)); assert divisible(zadd((1, dist[e]), (-1, dist[first[z]])), P), 'equation fails'
        else: first[z] = e
    assert len(Q) == 8
    # 4. seven different nonzero values
    V = [dist[e] for e in first.values()]
    assert not any(divisible(v, P) for v in V) and not any(divisible(zadd((1, v), (-1, z)), P) for v, z in itertools.combinations(V, 2))
    # 5. Jacobian, in the residue field F_p[t]/h.  Nonzero there implies nonzero in K.
    def jac(h, p):
        R = lambda A: rem(A, h, p); J = []
        for e1, e2 in Q:
            r = [[] for _ in range(8)]
            for (i, j), s in ((e1, 1), (e2, -1)):
                for g, o in ((i, j), (j, i)):
                    if g > 1:
                        r[2 * g - 4] = sub(r[2 * g - 4], R(zadd((s, X[o]), (-s, X[g]))), p)
                        r[2 * g - 3] = sub(r[2 * g - 3], R(zadd((s, U[o]), (-s, U[g]))), p)
            J.append(r)
        q = p ** (len(h) - 1)
        for col in range(8):
            piv = next((i for i in range(col, 8) if J[i][col]), None)
            if piv is None: return False
            J[col], J[piv] = J[piv], J[col]; iv = power(J[col][col], q - 2, h, p)
            for i in range(col + 1, 8):
                if J[i][col]:
                    f = mul(J[i][col], iv, h, p); J[i] = [sub(z, mul(f, y, h, p), p) for z, y in zip(J[i], J[col])]
        return True
    tests = ([[C['inert_prime'], [z % C['inert_prime'] for z in P]]] if C['inert_prime'] else []) + ([C['w_nonsquare']] if C['w_nonsquare'] else []) 
    more = ([p, [-r % p, 1]] for p in PRIMES[20:] if P[-1] % p for r in range(p) if sum(c * pow(r, i, p) for i, c in enumerate(P)) % p == 0)
    ok = False
    for p, h in itertools.chain(tests, itertools.islice(more, 100)):
        assert P[-1] % p and p > 2 and not rem(P, h, p) and irreducible_mod(h, p)
        if jac(h, p): ok = True; break
    if not ok: raise AssertionError('Jacobian not shown nonsingular')
    # 6. the coordinate field
    if C['w_nonsquare']:
        p, h = C['w_nonsquare']; D, *S = C['w']                                     # w times the square (D P')^2:
        z = mul(rem(S, h, p), rem([D * c for c in dP], h, p), h, p)
        assert p > 2 and z and power(z, (p ** (len(h) - 1) - 1) // 2, h, p) != [1]; L = 2 * k
    else:
        D, *S = C['sqrt_w']; assert divisible(zadd((M, zmul(S, S)), (-D * D, zmul(W, dP))), P); L = k
    assert (k, L) == (C['degree_K'], C['degree_L'])
    # 7. the card.  s = |y_b| up to sign
    s = float((w[0] + w[1]) / 2) ** .5; mid = lambda A: float(sum(num(A)) / 2)
    if float(C['coords'][b][1]) < 0: s = -s
    for i in range(6):
        x, y = map(float, C['coords'][i]); tol = 1e-8 * max(1, abs(x), abs(y))
        assert abs(mid(X[i]) - x) < tol and abs(mid(U[i]) * s - y) < tol, 'card'
    return k, L, how

def read(fn):
    s = (gzip.open(fn, 'rt') if fn.endswith('.gz') else open(fn)).read()
    if s.lstrip().startswith('['): return json.loads(s)
    return [json.loads(l) for l in s.splitlines() if l.strip()]
if __name__ == '__main__':
    n = 0; C = [c for fn in sys.argv[1:] for c in read(fn)]
    from multiprocessing import Pool
    with Pool() as pool:
        for c, (k, L, how) in zip(C, pool.imap(check, C)):
            n += 1
            if len(C) <= 20: print('card %d: exists, exactly 7 distances, rigid; [K:Q] = %d, [L:Q] = %d; %s' % (c['card'], k, L, how), flush=True)
    print(n, 'certificates verified')
