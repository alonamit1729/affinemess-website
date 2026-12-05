"""Point sources for the d = 7 search, as exact elements of Z[zeta_M] (cyclic coefficient lists)."""
import math, itertools
from cyclo import Ring

def tri_lattice(R2):
    """triangular lattice a + b*w (w = exp(i pi/3)) with norm a^2+ab+b^2 <= R2, origin first, then the points
    after the origin in (y, x) order: every subset of the lattice is a translate of exactly one subset that contains
    the origin as its smallest point"""
    K=Ring(6); pts=[]
    r=int(math.isqrt(4*R2))+2
    for a in range(-r,r+1):
        for b in range(-r,r+1):
            if a*a+a*b+b*b<=R2:
                y=b; x2=2*a+b   # 2x
                if (y,x2)>(0,0): pts.append(((y,x2),K.elem({0:a,1:b})))
    pts.sort(key=lambda t:t[0])
    return K,[K.elem({})]+[p for _,p in pts],[0]

def sq_lattice(R2):
    K=Ring(4); pts=[]
    r=int(math.isqrt(R2))+1
    for a in range(-r,r+1):
        for b in range(-r,r+1):
            if a*a+b*b<=R2 and (b,a)>(0,0): pts.append(((b,a),K.elem({0:a,1:b})))
    pts.sort(key=lambda t:t[0])
    return K,[K.elem({})]+[p for _,p in pts],[0]

def polygon(m,centre=True,M=None):
    M=M or m; K=Ring(M); step=M//m
    P=[K.elem({step*k:1}) for k in range(m)]
    if centre: P.append(K.elem({}))
    return K,P,list(range(len(P)))

def sumset(m,k=2,centre_only=False):
    """R_m + R_m (+ ...): all sums of k m-th roots of unity, deduplicated exactly"""
    K=Ring(m); seen={}; out=[]
    for c in itertools.combinations_with_replacement(range(m),k):
        e=K.elem({}); 
        for t in c: e[t%m]+=1
        key=K.reduce(e)
        if key not in seen: seen[key]=1; out.append(e)
    return K,out,list(range(len(out)))

def sumle(m,k):
    """all sums of at most k m-th roots of unity (the centre, R_m, R_m + R_m, ...), deduplicated exactly"""
    K=Ring(m); seen={}; out=[]
    for j in range(k+1):
        for c in itertools.combinations_with_replacement(range(m),j):
            e=K.elem({})
            for t in c: e[t%m]+=1
            key=K.reduce(e)
            if key not in seen: seen[key]=1; out.append(e)
    return K,out,list(range(len(out)))
