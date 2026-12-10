"""Rigorous height bounds for y^2 = x^3 + A x^2 + B x, A,B integral.

Pure Python 3.9+. All public bounds are inclusive pairs of fractions.Fraction,
using natural logs and the Sage height H(P) = lim 4^-n h_x(2^n P).
No elliptic logs or floating point input; the given point need not be a
primitive generator. This module does not establish Mordell--Weil saturation.
"""
from fractions import Fraction as F
from functools import lru_cache
from math import gcd, isqrt

# Integer fixed-point intervals at unit 1/S.  For 0 <= z <= 1/3,
# 2 atanh(z) = sum_{j=0}^{43} 2 z^(2j+1)/(2j+1) + r,
# where r <= 2/(3^89 * (1-1/9)) < 1/S.
S = 1 << 128

def _atanh2(a, b):
    if not (0 <= 3*a <= b and b > 0):
        raise ValueError("atanh argument out of bounds")
    a1, b1 = a*S//b, -(-a*S//b)
    a2, b2 = a1*a1//S, -(-b1*b1//S)
    lo = hi = 0
    for k in range(1, 89, 2):
        lo += 2*a1//k
        hi -= (-2*b1)//k
        a1, b1 = a1*a2//S, -(-b1*b2//S)
    return lo, hi + 1

_L2 = _atanh2(1, 3)

@lru_cache(maxsize=4096)
def _log(n):
    """Enclose S log(n), for n a positive integer."""
    if n <= 0:
        raise ValueError("log of nonpositive integer")
    e = n.bit_length() - 1
    a, b = _atanh2(n - (1 << e), n + (1 << e))
    return a + e*_L2[0], b + e*_L2[1]

def ln(n):
    """Enclose log(n), for n a positive rational number."""
    n = F(n)
    a, b = _log(n.numerator)
    c, d = _log(n.denominator)
    return F(a-d, S), F(b-c, S)

def resultant(row):
    """Absolute resultant of the duplication quartics."""
    return _constants(int(row["a2"]), int(row["a4"]))[1]

def _constants(A, B):
    # x(2P) is the quartic pair (f,g) below. C bounds both coefficient
    # 1-norms. R = |Res(f,g)| from f=(X^2-B Z^2)^2 and factorization of g.
    C = max((1+abs(B))**2, 4*(1+abs(A)+abs(B)))
    R = 256*B**4*(A*A-4*B)**2
    if not R:
        raise ValueError("singular curve")
    return C, R

def xheight_error(row):
    """Bound H(P) - h_x(P), uniformly for all rational P on this curve."""
    C, _ = _constants(int(row["a2"]), int(row["a4"]))
    # Multiply f,g by the four cubic monomials. The resulting Sylvester
    # matrix sends the degree-seven monomial vector to these eight products.
    # Its adjugate has entries bounded by 7! C^7, and recovers R times
    # that monomial vector, up to sign. Hence for coprime inputs X,Z:
    # gcd(f,g) divides R and max(|f|,|g|)/gcd >= max(|X|,|Z|)^4/(8! C^7).
    # The upper bound is C max(|X|,|Z|)^4. Sum the log errors with
    # weights 1/4, 1/16, ... .
    return -ln(40320*C**7)[1]/3, ln(C)[1]/3

# Closed real intervals with integer endpoints.  Shifts may be negative.
def _mul(x, y):
    a, b = x
    c, d = y
    p = a*c, a*d, b*c, b*d
    return min(p), max(p)

def _add(x, y):
    return x[0]+y[0], x[1]+y[1]

def _scale(k, x):
    a, b = k*x[0], k*x[1]
    return min(a, b), max(a, b)

def _shift(x, e):
    a, b = x
    if e < 0:
        return a << -e, b << -e
    return a >> e, -((-b) >> e)

def _mag(x):
    return max(0, x[0], -x[1]), max(-x[0], x[1])

def _arch(x, z, A, B, steps, bits):
    """Enclose S times log norm of the raw quartic iterate (without gcd)."""
    e = 0
    for _ in range(steps):
        xx, xz, zz = _mul(x, x), _mul(x, z), _mul(z, z)
        a = _add(xx, _scale(-B, zz))
        f = _mul(a, a)
        g = _scale(4, _mul(xz, _add(_add(xx, _scale(A, xz)), _scale(B, zz))))
        # Raw pair lies in 2^e * (x,z). Quartic homogeneity gives 2^(4e)
        # at the next step, followed by another exact power-of-two rescaling.
        d = max(_mag(f)[1], _mag(g)[1]).bit_length() - bits
        x, z, e = _shift(f, d), _shift(g, d), 4*e+d
    a, b = (max(i, j) for i, j in zip(_mag(x), _mag(z)))
    if a <= 0 or b > 2*a:
        raise ArithmeticError("increase bits")
    return _add((_log(a)[0], _log(b)[1]), _scale(e, _L2))

def _finite(X, Z, A, B, R, steps):
    """Enclose S times log of all factors removed from the raw iterate."""
    modulus = R**steps
    x, z = X % modulus, Z % modulus
    t = (0, 0)
    for _ in range(steps):
        xx, xz, zz = x*x % modulus, x*z % modulus, z*z % modulus
        f = (xx-B*zz)**2 % modulus
        g = 4*xz*(xx+A*xz+B*zz) % modulus
        # The actual gcd divides R, so this recovers it exactly and the
        # reduced coordinates are determined at least modulo modulus/R.
        d = gcd(f, g, R)
        modulus //= R
        x, z = f//d % modulus, g//d % modulus
        t = _add(_scale(4, t), _log(d))
    return t

def height_x(row, x, steps=38, bits=384):
    """Enclose H(P) from a rational x(P). Caller ensures P is on E."""
    if steps < 1 or bits < 32:
        raise ValueError("invalid precision")
    A, B = int(row["a2"]), int(row["a4"])
    _, R = _constants(A, B)
    x = F(x)
    X, Z = x.numerator, x.denominator
    arch = _arch((X, X), (Z, Z), A, B, steps, bits)
    finite = _finite(X, Z, A, B, R, steps)
    lo, hi = _add(arch, _scale(-1, finite))
    a, b = xheight_error(row)
    return (F(lo, S)+a)/4**steps, (F(hi, S)+b)/4**steps

def height_correction(row, xr, X, Z, steps=24, bits=384):
    """Enclose H(P)-h_x(P) from real and modular information alone.

    xr = (lower, upper), rational interval containing affine x(P).
    X:Z represent x(P) in projective coordinates modulo resultant(row)**steps,
    obtained from reduced coordinates by multiplication by any unit. Each
    quartic step multiplies by the fourth power of that unit, preserving
    all gcds. At infinity in the real field this API does not apply.
    """
    if steps < 1 or bits < 32 or xr[1] < xr[0]:
        raise ValueError("invalid precision or interval")
    A, B = int(row["a2"]), int(row["a4"])
    R = resultant(row)
    if gcd(X, Z, R) != 1:
        raise ValueError("modular coordinates are not primitive")
    d = 1 << bits
    x = int(F(xr[0])*d//1), -int(-F(xr[1])*d//1)
    arch = _arch(x, (d, d), A, B, steps, bits)
    finite = _finite(X, Z, A, B, R, steps)
    lo, hi = _add(arch, _scale(-1, finite))
    a, b = xheight_error(row)
    # The lift initialized with (d*x(P),d) instead of a primitive pair
    # scales by the 4**steps power of that change. Subtract its initial
    # log norm to obtain the correction, independent of the real scale.
    u, v = _mag(x)
    return ((F(lo, S)+a)/4**steps - ln(max(v,d))[1],
            (F(hi, S)+b)/4**steps - ln(max(u,d))[0])

def gram(row, steps=38, bits=384):
    """Gram matrix of the listed generators. Entries are (lo,hi) bounds."""
    A, B = int(row["a2"]), int(row["a4"])
    pts = [(F(x), F(y)) for x, y in row["gens"]]
    if not 1 <= len(pts) <= 2 or row["rank"] != len(pts):
        raise ValueError("need one or two generators matching rank")
    for x, y in pts:
        if y*y != x*(x*x+A*x+B):
            raise ValueError("generator off curve")
    a = height_x(row, pts[0][0], steps, bits)
    if len(pts) == 1:
        return [[a]]
    (x, y), (u, v) = pts
    if x == u:
        raise ValueError("dependent generators")
    b = height_x(row, u, steps, bits)
    s = height_x(row, ((v-y)/(u-x))**2-A-x-u, steps, bits)
    c = (s[0]-a[1]-b[1])/2, (s[1]-a[0]-b[0])/2
    return [[a,c],[c,b]]

def quadratic(M, k):
    """Enclose k^t M k."""
    if len(M) != len(k):
        raise ValueError("dimension mismatch")
    t = (F(0), F(0))
    for i, row in enumerate(M):
        for j, a in enumerate(row):
            t = _add(t, _scale(k[i]*k[j], a))
    return t

def eigen_lower(M):
    """Bound the least eigenvalue from below. A positive bound proves
    independence of the listed points modulo torsion, not saturation."""
    if len(M) == 1:
        return M[0][0][0]
    if len(M) != 2:
        raise ValueError("unsupported dimension")
    # Replace diagonals by lower endpoints, a negative semidefinite change.
    # Larger |off-diagonal| can only decrease the smaller eigenvalue.
    a, b = M[0][0][0], M[1][1][0]
    c = max(map(abs, M[0][1]))
    r = (a-b)**2 + 4*c*c
    upper = F(1+isqrt((r.numerator << 256)//r.denominator),1 << 128)
    return (a+b-upper)/2
