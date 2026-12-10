# Certified nonvanishing of L(E,1) (root number +1) or L'(E,1) (root number -1) for E: y^2 = x^3 + k.
# L(E,1) = 2*sum a_n/n * q^n, L'(E,1) = 2*sum a_n/n * E1(c n), c = 2*pi/sqrt(N), q = exp(-c).
# Tail after M terms is at most 4 q^(M+1)/(1-q) (|a_n| <= d(n) sqrt(n) <= 2n; E1(t) <= exp(-t) for t >= 1).
# All arithmetic is Arb ball arithmetic (python-flint); conductor, root number and a_n are exact (PARI).
# Needs python-flint and cypari2 (pip). Usage: python3 lvalue_cert.py k1 k2 ...   (Mordell parameters)
import math
from flint import arb, arb_poly, ctx
from cypari2 import Pari
pari = Pari(); pari.allocatemem(2 * 10**9, silent=True)
BL = 1 << 16
def certify(k, target=0.02, bits=128, maxM=4 * 10**7):
    # k: the Mordell parameter, or a list of Weierstrass coefficients [a1, a2, a3, a4, a6]
    ctx.prec = bits
    e = pari.ellinit(k if isinstance(k, list) else [0, 0, 0, 0, k]); N = int(pari.ellglobalred(e)[0]); w = int(pari.ellrootno(e))
    c = 2 * arb.pi() / arb(N).sqrt(); q = (-c).exp(); cf = 2 * math.pi / math.sqrt(N)
    M = int(math.log(4 / (target * cf)) / cf) + 2
    if M > maxM: return {'k': k, 'N': N, 'w': w, 'M': M, 'ok': False, 'why': 'too many terms'}
    assert cf * (M + 1) > 1
    an = [int(a) for a in pari.ellan(e, M)]
    tot = arb(0)
    if w == 1:
        qB = q ** BL; pw = q
        for s in range(0, M, BL):
            blk = an[s:s + BL]
            p = arb_poly([arb(a) / (s + i + 1) for i, a in enumerate(blk)])
            tot += pw * p(q); pw *= qB
    else:
        for n, a in enumerate(an, 1):
            if a: tot += (arb(a) / n) * (c * n).gamma_upper(0)
    tail = 4 * q ** (M + 1) / (1 - q)
    val = 2 * tot; lo = abs(val).lower() - tail.upper()   # certified lower bound for |L| or |L'|
    return {'k': k, 'N': N, 'w': w, 'M': M, 'val': float(val.mid()), 'rad': float(val.rad()), 'tail': float(tail.upper()),
            'lower': float(lo), 'ok': bool(lo > 0)}
if __name__ == '__main__':
    import sys, time
    for k in map(int, sys.argv[1:]):
        t = time.time(); print(certify(k), round(time.time() - t, 1))
