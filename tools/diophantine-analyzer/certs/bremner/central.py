"""Certify rank zero for a Bremner-Macleod curve E_N by a central L-value. Standalone, Python 3.9+.

For each rational curve use modularity, the Fricke fixed point and Kolyvagin.
No databases, stored ranks, floating-point decisions, or conjectural BSD.
The elementary bounds used for every analytic quantity are in this file.
"""
from fractions import Fraction as F
from math import isqrt, gcd
import json

CASES = (52, 62, 70, 84, 88, 100, 118, 120, 122, 142, 154, 192)
S = 1 << 128

def check(condition):
    if not condition:
        raise ArithmeticError("certificate failed")

def factors(n):
    p = 2
    while p*p <= n:
        if n%p == 0:
            v = 0
            while n%p == 0:
                n //= p
                v += 1
            yield p, v
        p += 1 if p == 2 else 2
    if n > 1:
        yield n, 1

def conductor(N):
    # x=4X, y=8Y+4X. Then Y^2+XY=X^3+a X^2+b X.
    a, b = N*(N+3)-1, 2*(N+3)
    A, B = 4*a+1, 16*b
    D = b*b*(A*A-64*b)
    check(D == 4*(N+3)**2*(2*N-3)*(2*N+5)**3)
    c4 = A*A-48*b
    C = 1
    for p, v in factors(D):
        check(v < 12)                 # minimal here
        if c4%p:
            C *= p                    # multiplicative
        else:
            # Additive, with good reduction after a tame extension.
            # Adjoin s^4=3 and scale the original short-in-y equation
            # by x=s^2 U, y=s^3 V. Coefficients A/s^2 and B/s^4
            # are integral at 3, discriminant 2^12 D/s^12 is a unit.
            check(p == 3 and v == 3 and A%3 == B%3 == 0)
            C *= 9                    # tame additive conductor exponent 2
    return C

def ap(N, p):
    # Count all projective points, singular point included at bad reduction.
    if p == 2:
        a, b = N*(N+3)-1, 2*(N+3)
        return 2-sum((y*y+x*y-x**3-a*x*x-b*x)%2 == 0
                     for x in range(2) for y in range(2))
    A, B = (4*N*(N+3)-3)%p, (32*(N+3))%p
    chi = [-1]*p
    chi[0] = 0
    for t in range(1,(p+1)//2):
        chi[t*t%p] = 1
    return -sum(chi[(x*((x+A)*x+B))%p] for x in range(p))

def coefficients(N,C,M):
    # Linear sieve for a_{mp}=a_m a_p - [p|m, p good] p a_{m/p},
    # writing each composite n as m*p with p its least prime factor.
    a, primes = [None,1]+[None]*(M-1), []
    for m in range(2,M+1):
        if a[m] is None:
            primes.append(m)
            a[m] = ap(N,m)
            check(a[m]**2 <= 4*m if C%m else abs(a[m]) == int(C%(m*m)!=0))
        for p in primes:
            if m*p > M:
                break
            a[m*p] = a[m]*a[p]
            if m%p == 0:
                if C%p:
                    a[m*p] -= p*a[m//p]
                break
    return a

def atan_bounds(t):
    # Alternating series for atan(1/t).
    u = sum(F((-1)**j,(2*j+1)*t**(2*j+1)) for j in range(32))
    return u, u+F(1,65*t**65)

def exp_bounds(x):
    # Alternating series for exp(-x).
    check(0 < x < 1)
    u = v = F(1)
    for i in range(1,16):
        v *= -x/i
        u += v
    return u, u-v*x/16

def q_bounds(C):
    # Return integer enclosures l <= S exp(-2 pi/sqrt(C)) <= u.
    a,b = atan_bounds(5)
    c,d = atan_bounds(239)
    j = isqrt(S*S*C)
    lo = exp_bounds((32*b-8*c)*S/j)[0]
    hi = exp_bounds((32*a-8*d)*S/(j+1))[1]
    l,u = lo*S//1, -(-hi*S//1)
    check(0 < l <= u < S)
    return l,u

def verify(N):
    C = conductor(N)
    M = 4*(1+isqrt(C))
    a = coefficients(N,C,M)
    l,u = q_bounds(C)
    low = high = S
    f0 = f1 = L0 = L1 = 0
    for n in range(1,M+1):
        low, high = low*l//S, -(-high*u//S)
        x, y = sorted((low*a[n],high*a[n]))
        f0 += x
        f1 += y
        L0 += (2*x)//n
        L1 -= (-2*y)//n
    # Hasse + Euler products give |a_n| <= d(n)*sqrt(n) <= 2n.
    # Bound tails of f by sum 2n q^n, of the central formula by sum 4q^n.
    q = F(u,S)
    first = F(high,S)*q
    tf = 2*first*(M+1-M*q)/(1-q)**2
    tl = 4*first/(1-q)
    f0, f1 = F(f0,S)-tf, F(f1,S)+tf
    L0, L1 = F(L0,S)-tl, F(L1,S)+tl
    # For the normalized weight-2 newform f attached to E by modularity,
    # f(i/sqrt(C)) = w f(i/sqrt(C)), w the functional equation sign.
    # Nonzero at this fixed point forces w=+1. Splitting the Mellin
    # integral there gives L(E,1)=2 sum a_n q^n/n. Kolyvagin gives rank 0.
    check(f0 > 0 or f1 < 0)
    check(L0 > 0)
    # Output inclusive integer bounds in millionths.
    def out(x,y):
        return [x*10**6//1, -(-y*10**6//1)]
    return dict(N=N, conductor=C, terms=M, scale=10**6, fricke=out(f0,f1),
                central=out(L0,L1), rank=0)

if __name__ == "__main__":
    for N in CASES:
        print(json.dumps(verify(N)), flush=True)
