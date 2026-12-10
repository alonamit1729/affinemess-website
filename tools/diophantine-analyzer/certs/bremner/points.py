"""Independent real sign certificates. Only integer endpoints, no elliptic logs."""
from fractions import Fraction as F
from functools import lru_cache
from math import gcd,isqrt

def require(condition, why):
    if not condition: raise ArithmeticError(why)

def primes():
    n=2
    while True:
        if all(n%d for d in range(2, isqrt(n)+1)): yield n
        n+=1

def torsion_bound(n):
    # Good reduction is injective on rational torsion for p >= 3.
    a,b=4*n*n+12*n-3,32*(n+3)
    g=0
    for p in primes():
        if p>1000: raise ArithmeticError(('torsion', n,g))
        if p<5 or b*(a*a-4*b)%p==0: continue
        squares={x*x%p for x in range(p)}
        card=1
        for x in range(p):
            t=x*(x*x+a*x+b)%p
            card+= (1 if t==0 else 2 if t in squares else 0)
        g=gcd(g,card)
        if g==(12 if n==2 else 6): return g,p

# Intervals [l/2^bits,h/2^bits]. All operations enclose their exact targets.
bits=768
S=1<<bits
class Box:
    __slots__='l','h'
    def __init__(self,l,h):
        require(l<=h,'reversed interval')
        self.l,self.h=l,h
    def __neg__(self): return Box(-self.h,-self.l)
    def __add__(self,b):
        if isinstance(b,int): return Box(self.l+b*S,self.h+b*S)
        return Box(self.l+b.l,self.h+b.h)
    __radd__=__add__
    def __sub__(self,b): return self+(-b)
    def __rsub__(self,b): return -self+b
    def __mul__(self,b):
        if isinstance(b,int):
            return Box(self.l*b,self.h*b) if b>=0 else (-self)*(-b)
        v=(self.l*b.l,self.l*b.h,self.h*b.l,self.h*b.h)
        return Box(min(v)//S,-(-max(v)//S))
    __rmul__=__mul__
    def __truediv__(self,b):
        require(b.l>0 or b.h<0,'division interval contains zero')
        return self*Box(S*S//b.h,-((-S*S)//b.l))
    def sign(self):
        if self.l>0: return 1
        if self.h<0: return -1
        raise ArithmeticError('indeterminate sign, increase bits')
    def pair(self): return F(self.l,S),F(self.h,S)

def box(q):
    x=F(q)*S
    return Box(x.numerator//x.denominator,-((-x.numerator)//x.denominator))

def curve(r):
    n=r['N']
    A,B=4*n*n+12*n-3,32*(n+3)
    require((A,B)==(int(r['a2']),int(r['a4'])),('model',n))
    require(len(r['gens'])==r['rank'],('missing point',n))
    for u,v in r['gens']+r['torsion']:
        x,y=F(u),F(v)
        require(y*y==x*(x*x+A*x+B),('point',n))
    return A,B

def add(A,B,p,q,dbl=False):
    if p is None: return q
    if q is None: return p
    x,y=p
    u,v=q
    m=((3*x*x+2*A*x+B)/(2*y)) if dbl else (v-y)/(u-x)
    X=m*m-A-x-u
    return X,m*(x-X)-y

def multiples(r):
    A,B=curve(r)
    gens=[tuple(map(box,g)) for g in r['gens']]
    @lru_cache(None)
    def mult(i,k):
        if not k: return None
        if k<0:
            x,y=mult(i,-k)
            return x,-y
        if k==1: return gens[i]
        h=mult(i,k//2)
        p=add(A,B,h,h,True)
        return add(A,B,p,gens[i]) if k%2 else p
    def evaluate(k):
        q=None
        for i,c in enumerate(k): q=add(A,B,q,mult(i,c))
        require(q is not None, 'zero vector')
        return q
    return evaluate

def translate(n,p,t):
    # Translate by (0,0). Other torsion translates just permute each triple.
    if not t: return p
    x,y=p
    z=box(32*(n+3))/x
    return z,-y*z/x

def positive(n,x):
    # The two strict polynomial tests are equivalent to a,b,c>0.
    a=-(n+2)*x-4*(n+3)
    b=x*(x+4*n*(n+3))+16*(n+3)**2
    if a.h<0 or b.h<0: return False
    if a.l>0 and b.l>0: return True
    raise ArithmeticError('unresolved boundary')

def raw(n,p):
    x,y=p
    K=8*(n+3)
    return (K-x+y,K-x-y,-K-2*(n+2)*x)
