"""Independent check of the published lists ../data/catalogs/d7/n<n>.txt.gz, from the files alone:
every line has exactly 7 distinct distances (exact integers / exact cyclotomic arithmetic for tri, sq, cycM;
relative gap 1e-9 for the numerical lines, 1e-7 for the 10-digit and family lines), the lines of kind R are certified rigid again (Jacobian of the
equal-distance equations of rank 2n - 4, in floating point; exact_rigidity.py proves it exactly, and settles the lines of kind S), and the rigid lines of a file are pairwise non-similar (no two share
the sorted distance-rank rows and the squared-distance ratios to 1e-9).
usage: python3 check_lists.py [n ...]"""
import sys, gzip, os, itertools, math
import numpy as np
from cyclo import Ring
HERE=os.path.dirname(os.path.abspath(__file__))
def exact_vals(src,toks):
    if src=='tri':
        P=[tuple(map(int,t.split(','))) for t in toks]
        f=lambda p,q: (p[0]-q[0])**2+(p[0]-q[0])*(p[1]-q[1])+(p[1]-q[1])**2
        return [f(P[i],P[j]) for i,j in itertools.combinations(range(len(P)),2)],None
    if src=='sq':
        P=[tuple(map(int,t.split(','))) for t in toks]
        return [(p[0]-q[0])**2+(p[1]-q[1])**2 for p,q in itertools.combinations(P,2)],None
    M=int(src[3:]); K=Ring(M)
    P=[K.elem({}) if t=='o' else K.elem({}) for t in toks]
    for e,t in zip(P,toks):
        if t!='o':
            for k in t.split('+'): e[int(k)%M]+=1
    return [K.norm2(K.sub(p,q)) for p,q in itertools.combinations(P,2)],K
def fl(src,toks):
    if src=='tri':
        return [(a+b/2,b*math.sqrt(3)/2) for a,b in (map(int,t.split(',')) for t in toks)]
    if src=='sq': return [tuple(map(float,t.split(','))) for t in toks]
    if src.startswith('cyc'):
        M=int(src[3:]); return [(0.0,0.0) if t=='o' else (sum(math.cos(2*math.pi*int(k)/M) for k in t.split('+')),sum(math.sin(2*math.pi*int(k)/M) for k in t.split('+'))) for t in toks]
    return [tuple(map(float,t.split(','))) for t in toks]
def key(P,tol=1e-9):
    n=len(P); E=list(itertools.combinations(range(n),2)); ds=[(P[i][0]-P[j][0])**2+(P[i][1]-P[j][1])**2 for i,j in E]
    sv=sorted(ds); vals=[sv[0]]
    for x in sv[1:]:
        if x-vals[-1]>tol*sv[-1]: vals.append(x)
    rk=[min(range(len(vals)),key=lambda k:abs(vals[k]-x)) for x in ds]
    rows=[[0]*len(vals) for _ in range(n)]
    for (i,j),c in zip(E,rk): rows[i][c]+=1; rows[j][c]+=1
    return len(vals),tuple(sorted(map(tuple,rows))),tuple(round(v/vals[0],7) for v in vals)
def main(ns):
    for n in ns:
        seen={}; bad=0; R=F=0
        for line in gzip.open(os.path.join(HERE,'..','data','catalogs','d7',f'n{n}.txt.gz'),'rt'):
            if line.startswith('#'): continue
            kind,src,*toks=line.split(); assert len(toks)==n
            if src in ('tri','sq') or src.startswith('cyc'):
                v,_=exact_vals(src,toks); assert len(set(v))==7,line
            P=fl(src,toks); vals7=None; nv,rows,rat=key(P,1e-7 if src in ('table',) or src.startswith('fam') else 1e-9); assert nv==7,line
            if kind=='S':                                       # isolated, not infinitesimally rigid: exact_rigidity.py
                R+=1; k=(rows,rat); bad+=k in seen; seen[k]=1
            elif kind=='R':
                R+=1
                X=np.array(P); X=(X-X.mean(0)); X/=max(np.hypot(*(X[i]-X[j])) for i,j in itertools.combinations(range(n),2))
                E=list(itertools.combinations(range(n),2)); ds=[np.sum((X[i]-X[j])**2) for i,j in E]
                sv_=sorted(ds); vals7=[sv_[0]]
                for x in sv_[1:]:
                    if x-vals7[-1]>1e-7: vals7.append(x)
                assert len(vals7)==7
                first={}; rowsJ=[]
                for k,(i,j) in enumerate(E):
                    c=min(range(7),key=lambda t: abs(vals7[t]-ds[k]))
                    if c not in first: first[c]=(i,j); continue
                    a,b=first[c]; r=np.zeros(2*n)
                    for (p,q),sg in (((i,j),1),((a,b),-1)):
                        dd=X[p]-X[q]; r[2*p:2*p+2]+=2*sg*dd; r[2*q:2*q+2]-=2*sg*dd
                    rowsJ.append(r)
                sv=np.linalg.svd(np.array(rowsJ),compute_uv=False)
                assert sv[2*n-5]>1e-7*max(1,sv[0]), ('not rigid',line)
                k=(rows,rat)
                if k in seen: bad+=1
                seen[k]=1
            else: F+=1
        print(f'n={n}: {R} rigid, {F} family lines, all with exactly 7 distances; rigid lines with a coinciding similarity key: {bad}',flush=True)
if __name__=='__main__': main([int(a) for a in sys.argv[1:]] or range(6,14))
