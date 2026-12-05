"""Numerical family test for a non-rigid set P with colouring col (7 classes).
Coordinates are normalised (p0 = (0,0), p1 = (1,0)); x = the other 2n-4 coordinates; F(x) = the equal-distance
equations of the pattern. From x0 we step eps = 1e-3 along a random unit kernel vector v of J(x0) and solve
F(x) = 0, v.(x - x0) = eps by Gauss-Newton. Success = residual < 1e-12 and the moved set still has exactly the 7
classes of col (no class merged, gaps > 1e-6) and is not similar to P (it moved by eps in normalised coordinates).
The dimension is 2n - 4 - rank J(x1) at the moved point, which must also be >= 1. Returns (dim, moved set) or None."""
import itertools, math
import numpy as np
def _setup(P,col):
    n=len(P); P=np.array(P,float); E=list(itertools.combinations(range(n),2))
    a=P[1]-P[0]; s=np.hypot(*a); c,si=a/s
    R=np.array([[c,si],[-si,c]]); Q=((P-P[0])@R.T)/s
    first={}; eqs=[]
    for k,(i,j) in enumerate(E):
        if col[k] in first: eqs.append((first[col[k]],(i,j)))
        else: first[col[k]]=(i,j)
    return n,Q,E,eqs
def _full(x,n): return np.vstack([[0,0],[1,0],x.reshape(n-2,2)])
def _F(x,n,eqs):
    Z=_full(x,n); return np.array([np.sum((Z[a]-Z[b])**2)-np.sum((Z[c]-Z[d])**2) for (a,b),(c,d) in eqs])
def _J(x,n,eqs):
    Z=_full(x,n); M=np.zeros((len(eqs),2*n))
    for r,((a,b),(c,d)) in enumerate(eqs):
        for (p,q),sg in (((a,b),1),((c,d),-1)):
            dd=Z[p]-Z[q]; M[r,2*p:2*p+2]+=2*sg*dd; M[r,2*q:2*q+2]-=2*sg*dd
    return M[:,4:]
def _rank(M):
    s=np.linalg.svd(M,compute_uv=False); return int((s>1e-8*max(1.0,s[0])).sum())
def family(P,col,rng,tries=3):
    n,Q,E,eqs=_setup(P,col); x0=Q[2:].reshape(-1)
    J0=_J(x0,n,eqs); U,s,Vt=np.linalg.svd(J0); r=int((s>1e-8*max(1.0,s[0])).sum()); K=Vt[r:]
    if K.shape[0]==0: return None
    for _ in range(tries):
        v=rng.normal(size=K.shape[0])@K; v/=np.linalg.norm(v); eps=1e-3
        x=x0+eps*v; ok=False
        for it in range(40):
            f=np.append(_F(x,n,eqs),v@(x-x0)-eps)
            if np.abs(f).max()<1e-12: ok=True; break
            A=np.vstack([_J(x,n,eqs),v]); x=x-np.linalg.lstsq(A,f,rcond=None)[0]
        if not ok: continue
        Z=_full(x,n); ds=np.array([np.sum((Z[i]-Z[j])**2) for i,j in E])
        cv={}
        for k,c in enumerate(col): cv.setdefault(c,[]).append(ds[k])
        if any(max(v_)-min(v_)>1e-10*ds.max() for v_ in cv.values()): continue
        vals=sorted(v_[0] for v_ in cv.values())
        if vals[0]<1e-8 or min(b-a for a,b in zip(vals,vals[1:]))<1e-6*vals[-1]: continue
        dim=2*n-4-_rank(_J(x,n,eqs))
        if dim>=1: return dim,[tuple(p) for p in Z]
    return None
