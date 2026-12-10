"""Digit counts and primitive size comparisons, with no large triple expansion."""
from math import gcd,lcm
from fractions import Fraction as F
from height import ln,height_correction,resultant,gram,quadratic
from points import multiples,translate,raw,require,positive

def lift(g):
    x,y=map(F,g)
    z=lcm(x.denominator,y.denominator)
    return int(x*z),int(y*z),z

def local(r,k,t,steps):
    # A projective triple here is an elliptic point X:Y:Z, never a,b,c.
    # Keep locally primitive coordinates up to a unit at every prime of R.
    A,B=int(r['a2']),int(r['a4'])
    R=resultant(r)
    target=R**steps
    mod=target*R**96
    def trim(*v):
        nonlocal mod
        d=gcd(mod,*v)
        mod//=d
        require(mod%target==0,'increase modular guard precision')
        return tuple((a//d)%mod for a in v)
    def join(p,q,dbl=False):
        if not p: return q
        if not q: return p
        X,Y,Z=p
        u,v,w=q
        if dbl:
            a=3*X*X+2*A*X*Z+B*Z*Z
            b=2*Y*Z
            D,C=Z,2*X
        else:
            a,b=v*Z-Y*w,u*Z-X*w
            D,C=Z*w,X*w+u*Z
        a,b,D,C=[i%mod for i in (a,b,D,C)]
        U=(a*a*D-b*b*(A*D+C))%mod
        V=b*b*D%mod
        return trim(b*Z*U, a*(X*V-U*Z)-b*Y*V, b*Z*V)
    q=None
    for c,g in zip(k,r['gens']):
        if not c: continue
        x,y,z=lift(g)
        base=(x,y if c>0 else -y,z)
        p=base
        for bit in bin(abs(c))[3:]:
            p=join(p,p,True)
            if bit=='1': p=join(p,base)
        q=join(q,p)
    X,Y,Z=q
    if t: X,Y,Z=trim(B*X*Z,-B*Y*Z,X*X)
    n=r['N']
    K=8*(n+3)
    D=K*(2*n+5)
    require(mod%D==0 and gcd(X,Y,Z,R)==1,'local precision')
    g=gcd(D,K*Z-X+Y,K*Z-X-Y,-K*Z-2*(n+2)*X)
    X,Z=trim(X,Z)
    return X,Z,g

def log_sizes(r,k,t,M=None,p=None,steps=32):
    # For x=-u/w^2<-4, h_x=log u, log w=(h_x-log|x|)/2.
    n=r['N']
    if M is None: M=gram(r)
    h=quadratic(M,k)
    if p is None: p=translate(n,multiples(r)(k),t)
    x,y=p
    require(positive(n,x),'point is not positive')
    X,Z,g=local(r,k,t,steps)
    d=height_correction(r,x.pair(),X,Z,steps=steps,bits=512)
    u,v=(-x).pair()
    lo=(h[0]-d[1]-ln(v)[1])*3/2-ln(g)[1]
    hi=(h[1]-d[0]-ln(u)[0])*3/2-ln(g)[0]
    out=[]
    for z in raw(n,p):
        a,b=z.pair()
        require(a>0,'bad raw coordinate')
        out.append((lo+ln(a)[0],hi+ln(b)[1]))
    return out

def logmax(sizes):
    return tuple(map(max,zip(*sizes)))

def digits(interval):
    a,b=interval
    l,h=ln(10)
    require(a>0 and a//h==b//l,'inconclusive digit count')
    return a//h+1
