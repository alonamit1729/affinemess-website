"""The other loops of the one-parameter families (used by places.py). The sets with one pattern of equal distances can form several
separate loops, and the motion of a card (data/merge/) follows one of them. A further loop that contains a rigid set with fewer
distances is found from that set: find() puts the family's pattern on every rigid card with fewer distances in all possible ways
(label.c), leaves out the labelled sets that lie on the loops known so far, and traces the curve through each of the others.
Loops without any rigid special set are not found this way. Needs gcc."""
import os, ctypes, subprocess, tempfile
import numpy as np
M=None                                                                      # the module places.py, which sets it
from paths import Fam, curve, norm, rot, width, middle, job as motion_job
_lib=None
def lib():
    global _lib
    if _lib is None:
        with tempfile.TemporaryDirectory() as d:
            so=os.path.join(d,'label.so'); subprocess.run(['gcc','-O2','-shared','-fPIC','-o',so,os.path.join(M.HERE,'label.c')],check=True); _lib=ctypes.CDLL(so)
    return _lib
def table(n,v): T=np.zeros((n,n),np.int8); T[np.triu_indices(n,1)]=v; return T+T.T
def ways(n,F,S):
    size=64
    while True:
        out=np.zeros((size,n),np.int8); c=lib().ways(n,F.ctypes.data_as(ctypes.c_void_p),S.ctypes.data_as(ctypes.c_void_p),out.ctypes.data_as(ctypes.c_void_p),size)
        if c<=size: return out[:c]
        size=c
def ranks(P,values):
    """for each pair the number of its distance among the distances of the card (both in units of their mean)"""
    return abs(M.shape(P)[:,None]-values).argmin(1)
class Labels:
    """labelled sets, up to the symmetries of the family's pattern: the numbers of the distances of all pairs fix one"""
    def __init__(s,n,cls):
        s.n=n; s.F=table(n,cls); s.I,s.J=np.triu_indices(n,1); s.auto=ways(n,s.F,s.F); s.seen=set()
    def key(s,ref,r): T=table(s.n,r); return ref,min(T[a[s.I],a[s.J]].tobytes() for a in s.auto)
def cards(C,n,d):
    """the rigid cards of n points with fewer than d distances: (reference, points, numbers of the distances, distances)"""
    out=[]
    for e in range(1,d):
        for i,it in enumerate(C.get(f'{n},{e}',{'items':[]})['items']):
            if it.get('dim'): continue
            P=norm(np.array(it['coords'],float)[:,:2]); q=M.shape(P); z=np.sort(q); cut=np.concatenate([[0],np.nonzero(np.diff(z)>1e-5)[0]+1,[len(z)]])
            v=np.array([z[a:b].mean() for a,b in zip(cut,cut[1:])]); assert len(v)==e,(n,e,i+1,len(v)); out.append(((e,i+1),P,abs(q[:,None]-v).argmin(1),v,table(n,abs(q[:,None]-v).argmin(1)),np.bincount(abs(q[:,None]-v).argmin(1))))
    return out
def fits(a,b):
    """can classes of sizes a be joined to classes of sizes b? (a quick necessary test: sums)"""
    sums={0}
    for x in a: sums|={x+y for y in sums}
    return all(x in sums for x in b)
def beside(f,Q,dim):
    """a set of the family next to its special set Q, or None: does the family (of dimension dim) really pass Q? The equalities
    also hold on families with fewer distances and, for a few patterns, on components of another dimension"""
    n=f.n; sv=np.linalg.svd(f.jac(Q)); s=np.concatenate([sv[1],np.zeros(max(0,2*n-len(sv[1])))]); K=sv[2][(s<1e-6)[:2*n]] if (s<1e-6).any() else None
    if K is None: return None                                               # an isolated solution of the equations
    rng=np.random.default_rng(1); plain=len(K)==1
    tries=[K[0]*h for h in (.01,-.01,.023,-.023)] if plain else [h*(c@K)/np.linalg.norm(c) for h in (.01,.004,.03) for c in rng.normal(size=(16,len(K)))]
    for v in tries:
        X=f.fix(Q+v.reshape(-1,2)); h=np.linalg.norm(v)
        if X is None or np.linalg.norm(rot(X,Q)-Q)>3*h or np.diff(np.sort(np.sqrt(np.r_[0,f.d2(X)[f.rep]]))).min()<1e-6: continue
        if plain or n*2-np.linalg.matrix_rank(f.jac(X),tol=1e-7)==dim: return X
    return None
def find(k,cls,dim,events,known):
    """events: (place, set, hit) on the loop of the card (none for dim > 1); known: cards(). Returns [(events, path)] of the other
    loops, the rigid sets that the family passes, and those of them whose curve could not be followed"""
    n,d,_=map(int,k.split(',')); f=Fam(n,cls); L=Labels(n,cls); val={r:v for r,_,_,v,_,_ in known}; size=np.bincount(cls); memo={}; loops=[]; bad=[]; hits=set()
    def note(ev):
        for _,P,h in ev:
            if h and h[1]>0: L.seen.add(L.key(h[:2],ranks(P,val[h[:2]]))); hits.add(h[:2])
    note(events)
    for ref,P,r,v,S,b in known:
        t=tuple(sorted(b))
        if t not in memo: memo[t]=fits(size,t)
        if not memo[t]: continue
        for p in ways(n,L.F,S):
            if dim>1 and ref in hits: break
            key=L.key(ref,S[p[L.I],p[L.J]])
            if key in L.seen: continue
            L.seen.add(key); Q=f.fix(P[p]); X=beside(f,Q,dim)
            if X is None: continue
            hits.add(ref)
            if dim>1: continue
            c=curve(f,X)
            if not c: bad.append(ref); continue
            ev=[(s,X,M._cards.find(X,d)) for s,X in M.events(f,c[0],c[1])]
            if not any(h and h[:2]==ref and np.linalg.norm(rot(Y,Q)-Q)<1e-3 for _,Y,h in ev): ev.append((0.,Q,(*ref,0.)))
            note(ev); loops.append((ev,c[0]))
    return loops,hits,bad
def start(f,path):
    """a good set to begin a loop with: all distances well apart, no points close"""
    def gap(q): v=np.sort(np.sqrt(np.r_[0,f.d2(q)[f.rep]])); return np.diff(v).min()
    return max(path,key=gap)
def motion(k,cls,P0,path):
    """the motion on another loop, as merge/paths.py writes it, in the size and place of the card's drawing P0"""
    n=len(P0); f=Fam(n,cls); Q=start(f,path); Q=Q*width(P0,f.I,f.J)/width(Q,f.I,f.J); Q=Q-middle(Q)+middle(P0)
    return motion_job((k,dict(n=n,cls=cls,dim=1,P=Q.tolist())))[1]
