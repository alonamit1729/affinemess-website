"""Every set of the cells (14,8) to (19,8) is infinitesimally rigid, and no two sets of a cell are similar. Exact, standard library only.
The linearised equations "equal distances stay equal" have rank 2n - 4, the largest possible value. The rank is computed modulo a prime,
which can only lower it, so 2n - 4 is a proof. For lattice pieces the equations have integer coefficients. For a piece of the regular M-gon take
u = x + iy, v = x - iy: the vertices are (z^k, z^-k) with z = e^(2 pi i/M), the squared distance is uv, and an element of order M in F_p
(a zero of the M-th cyclotomic polynomial) can take the place of z. Which distances are equal is decided before the reduction.
The sets are different because the numbers of times that each distance, in increasing order, occurs at each point are.
The approach was proposed by ChatGPT, for n = 14. The proof is written out in planar-distance-sets, eight-distances/ranks/smaller-sets.pdf
(Proposition 13, 14 to 17 points), with a separate program, rigid.py, that starts from the matrices of distances.
    python3 d8/check_rigid.py"""
import itertools, json, os
from apply import HERE, POLY, SETS
P0=2**31-1
prime=lambda p: all(p%q for q in range(2,int(p**.5)+2))
def root(M):
    """a prime p = 1 mod M and an element of order M"""
    p=next(p for p in itertools.count(10**5//M*M+1,M) if prime(p))
    return p,next(z for z in (pow(g,(p-1)//M,p) for g in range(2,p)) if all(pow(z,k,p)!=1 for k in range(1,M)))
def lattice(S,c):
    """points (a, b), squared length a^2 + c a b + b^2: points, squared distance and its gradient, prime"""
    d=lambda i,j: (S[i][0]-S[j][0],S[i][1]-S[j][1])
    return len(S),lambda i,j: (lambda a,b: a*a+c*a*b+b*b)(*d(i,j)),lambda i,j: (lambda a,b: (2*a+c*b,2*b+c*a))(*d(i,j)),P0
def polygon(M,ks,centre):
    """the chord over k steps is 2 sin(pi k/M) and the radius is its value at k = M/6, so 6k and M are in the order of the distances"""
    p,z=root(M); ks=list(ks)+[None]*centre; S=[(0,0) if k is None else (pow(z,k,p),pow(z,-k,p)) for k in ks]
    def key(i,j):
        if ks[i] is None or ks[j] is None: return M
        k=abs(ks[i]-ks[j]); return 6*min(k,M-k)
    return len(S),key,lambda i,j: (S[i][1]-S[j][1],S[i][0]-S[j][0]),p
def check(n,key,grad,p):
    """(rank modulo p, how often each distance occurs at each point)"""
    first={}; M=[]; at=[[] for _ in range(n)]
    for i,j in itertools.combinations(range(n),2):
        k=key(i,j); g=grad(i,j); r=[0]*(2*n); r[2*i:2*i+2]=g; r[2*j:2*j+2]=(-g[0],-g[1]); at[i].append(k); at[j].append(k)
        if k in first: M.append([(x-y)%p for x,y in zip(r,first[k])])
        else: first[k]=r
    assert len(first)==8 and 0 not in first
    k=0
    for c in range(2*n):
        i=next((i for i in range(k,len(M)) if M[i][c]),None)
        if i is None: continue
        M[k],M[i]=M[i],M[k]; inv=pow(M[k][c],-1,p)
        for i in range(k+1,len(M)):
            f=M[i][c]*inv%p
            if f: M[i]=[(x-f*y)%p for x,y in zip(M[i],M[k])]
        k+=1
    return k,tuple(sorted(tuple(a.count(v) for v in sorted(first)) for a in at))
if __name__=='__main__':
    assert prime(P0)
    L=json.load(open(os.path.join(HERE,'lattice-sets.json')))
    for n,count in ((14,1906),(15,572),(16,137),(17,27),(18,5),(19,1)):
        cases=[lattice(S,1) for S in L.get(str(n),[])]+[lattice(S,0) for S in L.get(f'{n} square',[])]+[lattice(S,1) for S,_ in SETS.get(n,[])]
        cases+=[polygon(M,ks,centre) for M,ks,centre,_ in POLY.get(n,[])]
        assert len(cases)==count and all(c[0]==n for c in cases)
        res=[check(*c) for c in cases]
        assert {r for r,_ in res}=={2*n-4} and len({v for _,v in res})==count
        print(f'({n},8): {count} sets, all of rank {2*n-4}, no two similar',flush=True)
