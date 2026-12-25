"""Every set of the cell (14,8) is rigid: the linearised equations "equal distances stay equal" have rank 2n - 4 = 24, so the set is
isolated up to similarity. For the lattice pieces the rank is computed modulo a prime, which can only lower it, so 24 is a proof;
for the pieces of regular polygons it is the numerical rank (the 24th singular value is printed).
    python3 d8/check_rigid.py       (needs numpy)"""
import itertools, json, math, os
import numpy as np
from apply import HERE, POLY
p=2**31-1
def rows(P,form,key):
    """one row per pair beyond the first of its class: the difference of the two linearised squared distances"""
    n=len(P); first={}; out=[]
    for i,j in itertools.combinations(range(n),2):
        a,b=P[i][0]-P[j][0],P[i][1]-P[j][1]; r=[0]*(2*n); g=(2*a+form*b,2*b+form*a)
        r[2*i],r[2*i+1],r[2*j],r[2*j+1]=g[0],g[1],-g[0],-g[1]; k=key(a*a+form*a*b+b*b)
        if k in first: out.append([x-y for x,y in zip(r,first[k])])
        else: first[k]=r
    assert len(first)==8
    return out
def rank(M):
    M=[[x%p for x in r] for r in M]; k=0
    for c in range(len(M[0])):
        i=next((i for i in range(k,len(M)) if M[i][c]),None)
        if i is None: continue
        M[k],M[i]=M[i],M[k]; inv=pow(M[k][c],-1,p); piv=[x*inv%p for x in M[k]]
        for i in range(k+1,len(M)):
            f=M[i][c]
            if f: M[i]=[(x-f*y)%p for x,y in zip(M[i],piv)]
        k+=1
    return k
if __name__=='__main__':
    L=json.load(open(os.path.join(HERE,'lattice-sets.json')))
    ranks={rank(rows(S,1,int)) for S in L['14']}; sq={rank(rows(S,0,int)) for S in L['14 square']}
    print('triangular lattice:',len(L['14']),'sets, ranks',ranks,'; square lattice:',len(L['14 square']),'ranks',sq)
    assert ranks==sq=={24}
    low=[]
    for M,ks,centre,_ in POLY[14]:
        P=[(math.cos(2*math.pi*k/M),math.sin(2*math.pi*k/M)) for k in ks]+([(0.0,0.0)] if centre else [])
        s=np.linalg.svd(np.array(rows(P,0,lambda v: round(v,9))),compute_uv=False); assert s[24]<1e-9<1e-3<s[23]; low.append(s[23])
    print('polygons:',len(low),'sets, smallest 24th singular value',min(low))
