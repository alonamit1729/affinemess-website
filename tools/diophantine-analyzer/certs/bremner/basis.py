"""Check Mordell-Weil bases by 2-isogeny descent and elementary saturation.

Usage: python basis.py bremner200.json
Only the positive rows are processed. Each emitted JSON object means that
the stated rank and generators (modulo order-six torsion) were verified.
See basis.md for the proof and the meaning of each output field.
"""
from fractions import Fraction as F
from functools import lru_cache
from math import gcd, isqrt
import json
import sys

import height


def check(cond, reason):
    if not cond:
        raise ValueError(reason)


@lru_cache(None)
def primes(n):
    """Distinct prime divisors, by trial division."""
    ans = []
    n = abs(n)
    p = 2
    while p*p <= n:
        if n % p == 0:
            ans.append(p)
            while n % p == 0:
                n //= p
        p += 1 if p == 2 else 2
    if n > 1:
        ans.append(n)
    return tuple(ans)


def classes(B):
    ds = [1, -1]
    for p in primes(B):
        ds += [d*p for d in ds]
    return sorted(ds)


def possible(d, A, e, p):
    """Reject only if every primitive local residue class is obstructed."""
    def visit(a, b, x, q, n):
        # On x+q Z_p (q=p^n), our polynomial is fixed modulo q.
        z = a*x**4 + A*x*x + b
        if z == 0:
            return True
        k = 0
        while z % p == 0:
            z //= p
            k += 1
        if k + (3 if p == 2 else 1) <= n:
            return k % 2 == 0 and (z % 8 == 1 if p == 2 else pow(z, (p-1)//2, p) == 1)
        if n >= (11 if p == 2 else (4 if p <= 11 else 2)):
            return True  # No exclusion at the precision cap.
        return any(visit(a, b, x+t*q, p*q, n+1) for t in range(p))

    # s divisible by p: normalize r=1. Otherwise normalize s=1.
    return visit(e, d, 0, p, 1) or any(visit(d, e, x, p, 1) for x in range(p))


def local(A, B, S):
    check(B > 0, 'descent needs positive B')
    return [d for d in classes(B) if (d > 0 or A > 0)
            and all(possible(d, A, B//d, p) for p in S)]


def descent(A, B):
    D = A*A - 4*B
    S = primes(2*B*D)
    return local(A, B, S), local(-2*A, D, S)


def cubeceil(m):
    u = 1
    while u**3 < m:
        u *= 2
    v = u//2
    while v+1 < u:
        w = (v+u)//2
        if w**3 >= m:
            u = w
        else:
            v = w
    return u


def dup(a, b, A, B):
    """Reduced homogeneous x-coordinate of 2P."""
    f = (a*a-B*b*b)**2
    g = 4*a*b*(a*a+A*a*b+B*b*b)
    z = gcd(f, g)
    return f//z, g//z


def low_sieve(A, B, u):
    """Rule out any other point with canonical height at most log(3)."""
    D = A*A - 4*B
    L = cubeceil(16*B*B*D)
    H = 3*L
    check(8*A >= 24*(isqrt(B)+1)+B, 'archimedean bound')
    count = 0
    for d in u:
        e = B//d
        smax = isqrt(H)
        mask0 = (1 << (smax+1))-2  # bits 1 through smax inclusive
        filters = []
        for m in [32, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53]:
            sq = {i*i % m for i in range(m)}
            # Repeat each allowed m-bit pattern to cover every candidate s.
            period = ((1 << ((smax//m+1)*m))-1)//((1 << m)-1)
            masks = [period * sum(1 << s for s in range(m)
                                  if (d*r**4+A*r*r*s*s+e*s**4) % m in sq)
                     for r in range(m)]
            filters.append((m, masks))
        for r in range(1, isqrt(H//abs(d))+1):
            mask = mask0
            for m, masks in filters:
                mask &= masks[r % m]
                if not mask:
                    break
            while mask:
                bit = mask & -mask
                mask -= bit
                s = bit.bit_length()-1
                if gcd(s, d*r) != 1:
                    continue
                z = d*r**4+A*r*r*s*s+e*s**4
                if z < 0 or isqrt(z)**2 != z:
                    continue
                a, b = d*r*r, s*s
                if b == 1 and a in (4, B//4):
                    continue  # known torsion. x=0 and infinity were omitted.
                count += 1
                for k in range(1, 7):
                    a, b = dup(a, b, A, B)
                    if max(abs(a), abs(b)) > 3**(4**k)*L:
                        break
                else:
                    raise ValueError(('unresolved small point', A, B, d, r, s))
    return count


def sieve_witness(row, p):
    """Certify p-saturation using reductions at good primes q."""
    A, B, N = int(row['a2']), int(row['a4']), row['N']
    T = (8*(N+3), 8*(N+3)*(2*N+5))
    gens = [(F(x), F(y)) for x, y in row['gens']]
    directions = [(1,)] if len(gens) == 1 else [(1, i) for i in range(p)]+[(0, 1)]
    cert = []
    for q in range(5, 5000, 2):
        if primes(q) != (q,) or B*(A*A-4*B) % q == 0:
            continue
        if any(x.denominator % q == 0 for P in gens for x in P):
            continue

        def reduce(x):
            return x.numerator * pow(x.denominator, -1, q) % q

        def add(P, Q):
            if P is None:
                return Q
            if Q is None:
                return P
            x, y = P
            u, v = Q
            if x == u:
                if (y+v) % q == 0:
                    return None
                slope = (3*x*x+2*A*x+B)*pow(2*y, -1, q) % q
            else:
                slope = (v-y)*pow(u-x, -1, q) % q
            w = (slope*slope-x-u-A) % q
            return w, (slope*(x-w)-y) % q

        def mul(n, P):
            V = None
            while n:
                if n & 1:
                    V = add(V, P)
                P = add(P, P)
                n //= 2
            return V

        # List E(F_q), then p E(F_q) + <T mod q>. Include both signs.
        roots = {i*i % q: i for i in range(q)}
        pts = [None]
        for x in range(q):
            y = roots.get(x*(x*x+A*x+B) % q)
            if y is not None:
                pts.append((x, y))
                if y:
                    pts.append((x, -y % q))
        if len(pts) % p != 0:
            continue
        Tq = tuple(x % q for x in T)
        image = {mul(p, P) for P in pts}
        targets = {add(X, mul(i, Tq)) for X in image for i in range(6)}
        imgs = [(reduce(x), reduce(y)) for x, y in gens]

        def kernel(d):
            V = None
            for i, X in zip(d, imgs):
                V = add(V, mul(i, X))
            return V in targets

        rest = [d for d in directions if kernel(d)]
        if len(rest) < len(directions):
            directions = rest
            cert.append(q)
        if not directions:
            return cert
    raise ValueError(('no saturation witnesses', N, p, directions))


def verify(row):
    A, B, N = int(row['a2']), int(row['a4']), row['N']
    check(N >= 4 and A == 4*N*N+12*N-3 and B == 32*(N+3), 'wrong curve')
    u, v = descent(A, B)
    rank = len(row['gens'])
    check(1 <= rank <= 2 and len(u)*len(v) <= 2**(2+rank), 'rank unresolved')
    count = low_sieve(A, B, u)
    G = height.gram(row)
    check(height.eigen_lower(G) > 0, 'independence unresolved')
    # Hermite bound for the square of the index. Use log(3)>1.
    cap = G[0][0][1]
    if rank == 2:
        cap *= 4*G[1][1][1]/3
    bound = isqrt(cap.numerator//cap.denominator)
    witnesses = {p: sieve_witness(row, p) for p in range(2, bound+1)
                 if primes(p) == (p,)}
    return dict(N=N, rank=rank, classes=[u, v], small=count,
                index_bound=bound, witnesses=witnesses)


if __name__ == '__main__':
    with open(sys.argv[1] if len(sys.argv) > 1 else 'bremner200.json') as src:
        data = json.load(src)
    for row in data:
        if row['smallest']:
            print(json.dumps(verify(row)))
