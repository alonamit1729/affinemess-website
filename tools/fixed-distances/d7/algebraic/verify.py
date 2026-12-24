"""Check the algebraic certificates of rigid six-point seven-distance sets. Standard library only.

    python3 verify.py [--catalog 6_7.json] certificates.json[l][.gz] ...        (a file holds one certificate per line, or a list)

A certificate gives an integer polynomial P of degree k, a rational interval (a, c) (or a single rational a = c), and
polynomials X_i, U_i, W with integer coefficients and denominators D.  With t the root of P there and P' the derivative,
the six points are

    p0 = (0,0),  p1 = (1,0),  p_i = (x_i, u_i*s),   s = +sqrt(w) or -sqrt(w),
    x_i = X_i(t)/(D P'(t)),   u_i = U_i(t)/(D P'(t)),   w = W(t)/(D P'(t)),   u_b = 1.

For each certificate the script proves, in integer arithmetic only:
  1. P is irreducible over Q: it is irreducible modulo the prime given, or its factorization degrees modulo several
     primes rule out a proper factor, or Zassenhaus' lifting method finds none.  So Q(t) has degree k.
  2. P has exactly one root t in the interval, and w(t) > 0: the points are real.
  3. All eight equations |p_a p_b|^2 = |p_c p_d|^2 of the distance pattern hold in Q(t) (identities modulo P).
  4. The seven squared distances are pairwise different and not zero: exactly seven distances.
  5. The 8 x 8 Jacobian of the equations at the points is nonsingular (its determinant, up to nonzero factors, is
     nonzero in a residue field of Q(t)).  So the set is rigid: isolated up to similarity among the sets with its pattern.
  6. t equals the named generator, a coordinate x_i, a ratio u_i, w, a squared distance, or the inverse of one.  These lie
     in the field K of the ratios of squared distances, so K = Q(t) and [K:Q] = k.
  7. The degree of the coordinate field L = K(s): either w is not a square in K (it is not one in a residue field of odd
     characteristic, given by a prime and an irreducible divisor of P modulo it, both checked), and [L:Q] = 2k, or a
     square root of w in K is given, and [L:Q] = k.
  8. Every coordinate is within 10^-9 max(1, |d|) of the decimal d on the card, by interval arithmetic.
With --catalog ../../data/catalogs/6_7.json it also checks that card numbers, patterns and decimals are the catalog's.
Not checked: the Galois groups, cycle types and ideal degrees recorded in the certificates.

Checks raise ValueError, so they also run under python -O.  The checks of the generator, of both residue fields and of
denominators, the interval test of the decimals and --catalog come from an audit by Dot (a ChatGPT agent), 24 December
2026, which found that an earlier version accepted some wrong certificates; test_verify.py keeps those.
"""
import json, gzip, itertools, argparse
from math import isqrt, lcm
from fractions import Fraction as Fr
E = list(itertools.combinations(range(6), 2))
PRIMES = [p for p in range(2, 20000) if all(p % r for r in range(2, isqrt(p) + 1))]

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
    else: raise ValueError('irreducibility not shown')
    bound = 2 * abs(l) * 2 ** k * (isqrt(norm) + 1); m = p; dP = [i * c for i, c in enumerate(P)][1:]
    while m <= bound:
        m = m * m; R = [(x - val(P, x, m) * pow(val(dP, x, m), -1, m)) % m for x in R]
    for r in range(1, k // 2 + 1):
        for S in itertools.combinations(R, r):
            f = [l % m]
            for x in S: f = [((f[i - 1] if i else 0) - x * (f[i] if i < len(f) else 0)) % m for i in range(len(f) + 1)]
            f = [c - m if 2 * c > m else c for c in f]
            require(not divisible(P, f), 'reducible')
    return 'irreducible by lifting its roots mod %d' % p
# ---- rational interval arithmetic
def imul(a, b):
    v = [x * y for x in a for y in b]; return min(v), max(v)
def ival(a, t):
    r = (Fr(0), Fr(0))
    for c in reversed(a): r = imul(r, t); r = (r[0] + c, r[1] + c)
    return r
def idiv(a, b):
    require(b[0] > 0 or b[1] < 0, 'interval denominator')
    return imul(a, (1 / b[1], 1 / b[0]))

def require(ok, message):
    if not ok:
        raise ValueError(message)

def integers(a):
    return isinstance(a, list) and all(type(z) is int for z in a)

def rational(x):
    require(type(x) in (str, int), 'expected exact decimal or rational')
    return Fr(x)

def residue(P, p, h=None):
    """Validate one field independently of any Jacobian search."""
    require(type(p) is int and p > 2 and p % 2 and
            all(p % d for d in range(3, isqrt(p) + 1, 2)), 'odd prime required')
    require(P[-1] % p, 'degree drop')
    if h is None:
        h = [c % p for c in P]
    require(integers(h) and 2 <= len(h) <= len(P) and h[-1] % p, 'bad residue polynomial')
    h = [c % p for c in h]
    require(not rem(P, h, p), 'residue polynomial does not divide P')
    require(irreducible_mod(h, p), 'reducible residue polynomial')
    return p, h

def check_generator(name, X, U, W, one, dist, P):
    # Numerator and denominator of a rational expression in shape invariants.
    expressions = {'w': (W, one), '16*x3-17': (zadd((16, X[3]), (-17, one)), one)}
    for i in range(2, 6):
        expressions['x%d' % i] = X[i], one
        expressions['u%d' % i] = U[i], one
    cube = zmul(zmul(one, one), one)
    for e in E:
        expressions['|P%d P%d|^2' % e] = dist[e], cube
    require(isinstance(name, str), 'generator name')
    inverse = name.startswith('1/(') and name.endswith(')')
    key = name[3:-1] if inverse else name
    require(key in expressions, 'unknown generator')
    A, B = expressions[key]
    if inverse:
        A, B = B, A
    require(not divisible(B, P) and divisible(zadd((1, A), (-1, [0] + B)), P),
            'generator does not equal t')

def sqrt_bounds(w):
    # Outward rounding to a dyadic grid. A wide enclosure can only reject.
    scale = 1 << 128
    def floor_root(x):
        return isqrt(x.numerator * scale**2 // x.denominator)
    return Fr(floor_root(w[0]), scale), Fr(floor_root(w[1]) + 1, scale)

def check(C):
    P = C['poly']; cls = C['classes']; b = C['b']
    require(integers(P) and len(P) >= 2 and P[-1], 'bad polynomial')
    require(integers(cls) and len(cls) == 15 and len(set(cls)) == 7, 'classes')
    require(type(b) is int and 2 <= b <= 5, 'base index')
    require(all(type(C[key]) is int and C[key] > 0 for key in ('card', 'degree_K', 'degree_L')),
            'card or degree')
    k = len(P) - 1; dP = [i * c for i, c in enumerate(P)][1:]
    tests = []
    if C['inert_prime'] is not None:
        tests.append(residue(P, C['inert_prime']))
        how = 'irreducible mod %d' % C['inert_prime']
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
    require(isinstance(C['interval'], list) and len(C['interval']) == 2, 'isolator')
    a, c = map(rational, C['interval']); val = lambda t: sum(x * t ** i for i, x in enumerate(P))
    if a == c: require(val(a) == 0, 'singleton')
    else: require(a < c and val(a) * val(c) < 0, 'root bracket')
    I = (a, c); dI = ival(dP, I); require(dI[0] > 0 or dI[1] < 0, 'derivative')
    # common denominator: every coordinate is N/(M P'(t))
    raw = {('x', i): C['x'][str(i)] for i in range(2, 6)} | {('u', i): C['u'][str(i)] for i in range(2, 6)} | {'w': C['w']}
    M = 1
    for q in raw.values():
        require(integers(q) and q and q[0], 'coordinate denominator or coefficients')
        M = lcm(M, q[0])
    N = {key: [M // q[0] * z for z in q[1:]] for key, q in raw.items()}
    one = [M * z for z in dP]; X = [[0], one] + [N['x', i] for i in range(2, 6)]; U = [[0], [0]] + [N['u', i] for i in range(2, 6)]; W = N['w']
    require(divisible(zadd((1, U[b]), (-1, one)), P), 'base height')
    num = lambda A: idiv(ival(A, I), ival(one, I))
    w = num(W); require(w[0] > 0, 'positive height')
    # 3. equations.  dist * (M P')^3 = dx^2 * (M P') + du^2 * W
    dist = {}
    for e in E:
        dx = zadd((1, X[e[0]]), (-1, X[e[1]])); du = zadd((1, U[e[0]]), (-1, U[e[1]]))
        dist[e] = zadd((1, zmul(zmul(dx, dx), one)), (1, zmul(zmul(du, du), W)))
    first = {}; Q = []
    for e, z in zip(E, cls):
        if z in first:
            Q.append((first[z], e))
            require(divisible(zadd((1, dist[e]), (-1, dist[first[z]])), P), 'equation fails')
        else: first[z] = e
    require(len(Q) == 8, 'equation count')
    # 4. seven different nonzero values
    V = [dist[e] for e in first.values()]
    require(not any(divisible(v, P) for v in V), 'zero distance')
    require(not any(divisible(zadd((1, v), (-1, z)), P)
                    for v, z in itertools.combinations(V, 2)), 'merged classes')
    check_generator(C['generator'], X, U, W, one, dist, P)
    witness = C['w_nonsquare']
    if witness is not None:
        require(isinstance(witness, list) and len(witness) == 2 and witness[1] is not None,
                'bad nonsquare witness')
        field = residue(P, *witness)
        tests.append(field)
    require((witness is None) != (C['sqrt_w'] is None), 'supply exactly one square-status proof')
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
    more = ([p, [-r % p, 1]] for p in PRIMES[20:] if P[-1] % p for r in range(p) if sum(c * pow(r, i, p) for i, c in enumerate(P)) % p == 0)
    if not any(jac(h, p) for p, h in itertools.chain(tests, itertools.islice(more, 100))):
        raise ValueError('Jacobian not shown nonsingular')
    # 6. The nonzero product forces D and P' to be units at h.
    if witness is not None:
        p, h = field  # saved validated field, independent of where jac succeeded
        D, *S = C['w']
        z = mul(rem(S, h, p), rem([D * c for c in dP], h, p), h, p)
        require(z and power(z, (p ** (len(h) - 1) - 1) // 2, h, p) == [p - 1],
                'nonsquare not proved')
        L = 2 * k
    else:
        root = C['sqrt_w']
        require(integers(root) and root and root[0], 'square-root denominator or coefficients')
        D, *S = root
        require(divisible(zadd((M, zmul(S, S)), (-D * D, zmul(W, dP))), P), 'wrong square root')
        L = k
    require((k, L) == (C['degree_K'], C['degree_L']), 'field degrees')
    # 7. Enclose every coordinate, using one reflection for the whole card.
    coords = C['coords']
    require(isinstance(coords, list) and len(coords) == 6 and
            all(isinstance(row, list) and len(row) == 2 for row in coords), 'coordinates')
    s = sqrt_bounds(w)
    if rational(coords[b][1]) < 0:
        s = -s[1], -s[0]
    for i, pair in enumerate(coords):
        for d, (lo, hi) in zip(map(rational, pair), (num(X[i]), imul(num(U[i]), s))):
            tol = Fr(1, 10**9) * max(1, abs(d))
            require(d - tol < lo and hi < d + tol, 'card decimals')
    return k, L, how

def read(fn):
    with (gzip.open if fn.endswith('.gz') else open)(fn, 'rt', encoding='utf-8') as stream:
        s = stream.read()
    if s.lstrip().startswith('['): return json.loads(s)
    return [json.loads(l) for l in s.splitlines() if l.strip()]

def bind(cards, catalog):
    seen = set()
    for c in cards:
        i = c['card']
        require(type(i) is int and 1 <= i <= len(catalog) and i not in seen, 'card ID')
        seen.add(i)
        row = catalog[i - 1]
        require((row['cls'], row['coords']) == (c['classes'], c['coords']), 'catalog mismatch')

if __name__ == '__main__':
    parser = argparse.ArgumentParser(description='Check algebraic certificates')
    parser.add_argument('--catalog', help='trusted 6_7.json for IDs, classes and coordinates')
    parser.add_argument('files', nargs='+')
    args = parser.parse_args()
    n = 0; C = [c for fn in args.files for c in read(fn)]
    require(C, 'empty input')
    if args.catalog:
        bind(C, read(args.catalog))
    from multiprocessing import Pool
    with Pool() as pool:
        for c, (k, L, how) in zip(C, pool.imap(check, C)):
            n += 1
            if len(C) <= 20: print('card %d: exists, exactly 7 distances, rigid; [K:Q] = %d, [L:Q] = %d; %s' % (c['card'], k, L, how), flush=True)
    print(n, 'certificates verified')
