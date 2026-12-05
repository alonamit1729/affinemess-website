"""Exact arithmetic in the cyclotomic ring Z[zeta_M], enough to compare squared distances exactly.
An element is a tuple of phi(M) integers (coefficients of 1, z, ..., z^(phi-1), z = exp(2 pi i/M))."""
import math
from functools import lru_cache
from fractions import Fraction

@lru_cache(None)
def cyclotomic(M):
    """coefficients of Phi_M, lowest degree first (integers, monic)"""
    # Phi_M = prod_{d|M} (x^d - 1)^{mu(M/d)}; compute by exact polynomial division
    num=[1]; den=[1]
    def mul(a,b):
        r=[0]*(len(a)+len(b)-1)
        for i,x in enumerate(a):
            if x:
                for j,y in enumerate(b): r[i+j]+=x*y
        return r
    def mu(k):
        res=1; p=2
        while p*p<=k:
            if k%p==0:
                k//=p
                if k%p==0: return 0
                res=-res
            p+=1
        if k>1: res=-res
        return res
    for d in range(1,M+1):
        if M%d==0:
            m=mu(M//d); f=[-1]+[0]*(d-1)+[1]
            if m==1: num=mul(num,f)
            elif m==-1: den=mul(den,f)
    # divide num by den
    num=num[:]; q=[0]*(len(num)-len(den)+1)
    for i in range(len(q)-1,-1,-1):
        c=num[i+len(den)-1]//den[-1]; q[i]=c
        for j,y in enumerate(den): num[i+j]-=c*y
    assert all(x==0 for x in num[:len(den)-1])
    return tuple(q)

class Ring:
    def __init__(s,M):
        s.M=M; s.phi=cyclotomic(M); s.deg=len(s.phi)-1
        s.z=[complex(math.cos(2*math.pi*k/M),math.sin(2*math.pi*k/M)) for k in range(M)]
    def reduce(s,cyc):
        """cyc: list of length M (coefficients of z^0..z^(M-1)) -> canonical tuple mod Phi_M"""
        a=list(cyc); P=s.phi; d=s.deg
        for i in range(len(a)-1,d-1,-1):
            c=a[i]
            if c:
                for j in range(d+1): a[i-d+j]-=c*P[j]
        return tuple(a[:d])
    def elem(s,terms):
        """terms: dict exponent -> integer coefficient"""
        a=[0]*s.M
        for k,c in terms.items(): a[k%s.M]+=c
        return a   # cyclic form (length M)
    def norm2(s,a):
        """|a|^2 for a in cyclic form, exact (canonical tuple)"""
        M=s.M; nz=[(k,c) for k,c in enumerate(a) if c]; r=[0]*M
        for i,x in nz:
            for j,y in nz: r[(i-j)%M]+=x*y
        return s.reduce(r)
    def sub(s,a,b): return [x-y for x,y in zip(a,b)]
    def num(s,a): return sum(c*s.z[k] for k,c in enumerate(a))
