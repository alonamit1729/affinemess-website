"""Estimate of the total number of rigid six-point seven-distance sets (not a bound).
Draws labelled partitions of the 15 pairs of K6 into exactly 7 classes uniformly at random (a uniform surjection onto
7 colours, relabelled), runs Newton's method from STARTS random starts (p0 = (0,0), p1 = (1,0)), and counts the
distinct nonsingular real solutions with exactly 7 distinct values, a reflection identified. Total estimate:
S(15,7) * mean / 6! (S(15,7) = 408,741,333 labelled patterns; 720 labellings of a set without symmetry).
Dec 2026: seeds 1-4, 380 patterns each, 400 starts: mean 3.54 (s.e. 0.12) -> about 2.0 million; 5% of the
solutions were found only in the second half of the starts, so the true number is probably somewhat higher.
usage: python3 est6.py SEED NPATTERNS STARTS  -> res<SEED>.json, [solutions, found in the first half] per pattern"""
import sys, itertools, math, json, time
import numpy as np
n=6; E=list(itertools.combinations(range(n),2))
def eqs(col):
    first={}; Q=[]
    for k,(i,j) in enumerate(E):
        c=col[k]
        if c in first: Q.append((first[c],(i,j)))
        else: first[c]=(i,j)
    return Q
def full(x): return np.vstack([[0,0],[1,0],x.reshape(4,2)])
def F(x,Q):
    P=full(x); return np.array([np.sum((P[a]-P[b])**2)-np.sum((P[c]-P[d])**2) for (a,b),(c,d) in Q])
def J(x,Q):
    P=full(x); M=np.zeros((8,12))
    for r,((a,b),(c,d)) in enumerate(Q):
        for (p,q),sg in (((a,b),1),((c,d),-1)):
            dd=P[p]-P[q]; M[r,2*p:2*p+2]+=2*sg*dd; M[r,2*q:2*q+2]-=2*sg*dd
    return M[:,4:]
def solve(Q,col,rng,starts,scale):
    sols=[]; first_half=0
    for s in range(starts):
        x=rng.normal(0,scale[s%len(scale)],8); ok=False
        for it in range(50):
            f=F(x,Q)
            if not np.all(np.isfinite(f)) or np.abs(x).max()>1e3: break
            if np.abs(f).max()<1e-12: ok=True; break
            try: x=x-np.linalg.solve(J(x,Q),f)
            except np.linalg.LinAlgError: break
        if not ok: continue
        if abs(np.linalg.det(J(x,Q)))<1e-9: continue
        P=full(x); ds=np.array([np.sum((P[i]-P[j])**2) for i,j in E])
        cv=sorted(set(np.round(ds[[col.index(c) for c in range(7)]],9)))
        if len(cv)<7 or cv[0]<1e-8*cv[-1]: continue
        if min(b-a for a,b in zip(cv,cv[1:]))<1e-7*cv[-1]: continue
        key=tuple(np.round(np.abs(x[1::2]),7))+tuple(np.round(x[0::2],7))   # mirror y -> -y identified
        # canonical up to reflection: compare x with mirrored
        xm=x.copy(); xm[1::2]*=-1
        k1=tuple(np.round(x,7)); k2=tuple(np.round(xm,7)); key=min(k1,k2)
        if key not in sols:
            sols.append(key)
            if s<starts//2: first_half+=1
    return len(sols),first_half
def main(seed,npat,starts):
    rng=np.random.default_rng(seed); out=[]
    while len(out)<npat:
        col=list(rng.integers(0,7,15))
        if len(set(col))<7: continue
        m={};col=[m.setdefault(c,len(m)) for c in col]
        k,h=solve(eqs(col),col,rng,starts,[0.7,1.5,4.0])
        out.append((k,h))
    json.dump(out,open(f'res{seed}.json','w'))
if __name__=='__main__': main(int(sys.argv[1]),int(sys.argv[2]),int(sys.argv[3]))
