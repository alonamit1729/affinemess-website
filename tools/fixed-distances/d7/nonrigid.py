"""The subsets found by enum7 that are not infinitesimally rigid: which of them are isolated all the same, and which move?
For every subset of the files out/<source>_<nmin>_<nmax>.txt written by run.py:
1. the rank of the linearised equations of its pattern, modulo a prime (exact; jrank.c).  Rank 2n - 4 proves the set rigid.  When the
   rank is smaller, a second prime is tried;
2. for the others, one per similarity class: with two points fixed, let v run through the kernel and q be the quadratic part
   of the equations.  When q(v) is in the image of the linear part only for v = 0, the set is isolated (exact_rigidity.py has the proof);
3. every set that fails this test is moved numerically along the solutions of its pattern, a small step from the set itself.
The isolated sets of step 2 are written to nonrigid.jsonl; add7.py puts them into the list as the lines of kind S.
Result of 26 December 2026, on the sources of summary.json with 7 to 13 points: 84,212 classes are not infinitesimally rigid; 31 of them are
isolated, all with 7 points, and each of the others moves, except that the test gives no small step for 8 points equally spaced on a line, which
bend into a circular arc.
usage: gcc -O2 -shared -fPIC -o jrank.so jrank.c && python3 nonrigid.py       (numpy; 2 minutes on 4 cores)"""
import sys, os, json, glob, itertools, collections, ctypes
os.environ['OPENBLAS_NUM_THREADS']='1'
import numpy as np
from multiprocessing import Pool
from cyclo import Ring
import exact_rigidity as X, famtest
U64=ctypes.c_uint64
LIB=X.functools.lru_cache(None)(lambda: ctypes.CDLL('./jrank.so'))
def jrank(U,V,col,p):
    n=len(U); return LIB().jrank(n,(U64*n)(*U),(U64*n)(*V),(ctypes.c_int*len(col))(*col),U64(p))
def scan(fn):
    name=os.path.basename(fn).split('_')[0]; m=json.load(open(f'out/{name}.pts.json')); K=Ring(m['M']); PT=m['pts']; M=K.M; ids={}; low={}
    Z=[K.num(a) for a in PT]; C=collections.Counter(); H=[]
    for p,z in (X.powers(M),X.powers(M,1)):
        H.append((p,[sum(c*z[k] for k,c in enumerate(a) if c)%p for a in PT],[sum(c*z[-k%M] for k,c in enumerate(a) if c)%p for a in PT]))
    for line in open(fn):
        n,*S=map(int,line.split()); E=list(itertools.combinations(S,2))
        for e in E:
            if e not in ids: ids[e]=K.norm2(K.sub(PT[e[0]],PT[e[1]]))
        d={}; col=[d.setdefault(ids[e],len(d)) for e in E]; assert len(d)==7
        r=0
        for p,U,V in H:
            if r<2*n-4: r=max(r,jrank([U[i] for i in S],[V[i] for i in S],col,p))
        C[n,2*n-4-r]+=1
        if r<2*n-4:
            v=[0]*7
            for (i,j),c in zip(E,col): v[c]=abs(Z[i]-Z[j])**2
            o=sorted(range(7),key=lambda c:v[c]); rk={c:k for k,c in enumerate(o)}; rows=[[0]*7 for _ in S]
            for (i,j),c in zip(itertools.combinations(range(n),2),col): rows[i][rk[c]]+=1; rows[j][rk[c]]+=1
            low.setdefault((n,tuple(round(v[c]/v[o[0]],6) for c in o),tuple(sorted(map(tuple,rows)))),(n,name,S,col,[(Z[i].real,Z[i].imag) for i in S],M,[PT[i] for i in S]))
    return name,C,low
def rref(R,p,width):
    R=[[x%p for x in r] for r in R]; piv=[]
    for c in range(width):
        k=len(piv); i=next((i for i in range(k,len(R)) if R[i][c]),None)
        if i is None: continue
        R[k],R[i]=R[i],R[k]; v=pow(R[k][c],-1,p); R[k]=[x*v%p for x in R[k]]
        for i in range(len(R)):
            if i!=k and R[i][c]: f=R[i][c]; R[i]=[(x-f*y)%p for x,y in zip(R[i],R[k])]
        piv.append(c)
    return R,piv
def second(M,P,col):
    """the test of exact_rigidity.second_order modulo a prime: (dimension of the kernel, number of independent conditions on v)"""
    p,z=X.powers(M); n=len(P); N=2*n-4; eqs=X.equations(n,col)
    U=[sum(c*z[k] for k,c in enumerate(a) if c)%p for a in P]; V=[sum(c*z[-k%M] for k,c in enumerate(a) if c)%p for a in P]
    J=[r[4:] for r in X.jacobian(U,V,eqs)]; A,piv=rref(J,p,N); ker=[]
    for c in (c for c in range(N) if c not in piv):
        v=[0]*(4+N); v[4+c]=1
        for r,b in zip(A,piv): v[4+b]=-r[c]
        ker.append(v)
    def polar(v,w,e): i,j=e; d=lambda x,k: x[2*i+k]-x[2*j+k]; return d(v,0)*d(w,1)+d(v,1)*d(w,0)
    pairs=list(itertools.combinations_with_replacement(ker,2))
    piv=rref([r+[polar(a,b,g)-polar(a,b,e) for a,b in pairs] for r,(e,g) in zip(J,eqs)],p,N+len(pairs))[1]
    return len(ker),sum(c>=N for c in piv)
def moves(P,col):
    """is there a solution of the pattern at distance about eps from P, in a direction of the kernel?"""
    n,Z,E,eqs=famtest._setup(P,col); x0=Z[2:].reshape(-1); s,Vt=np.linalg.svd(famtest._J(x0,n,eqs))[1:]; K=Vt[int((s>1e-8*s[0]).sum()):]
    rng=np.random.default_rng(1); size=max(1.0,np.linalg.norm(x0)); eps=1e-3*size/3
    for t in range(6 if len(K)>1 else 2):
        v=rng.normal(size=len(K))@K if len(K)>1 else K[0]*(1-2*t)
        v/=np.linalg.norm(v); x=x0+eps*v
        for _ in range(25):
            f=np.append(famtest._F(x,n,eqs),v@(x-x0)-eps)
            if np.abs(f).max()<1e-13*size**2: break
            x=x-np.linalg.lstsq(np.vstack([famtest._J(x,n,eqs),v]),f,rcond=1e-10)[0]
        else: continue
        if np.linalg.norm(x-x0)<3*eps: return True
    return False
def settle(s):
    n,name,S,col,P,M,PT=s; k,r=second(M,PT,col)
    if r==k*(k+1)//2: assert X.second_order(M,PT)==(k,True); return 'isolated',k      # and again in exact arithmetic over Q(zeta)
    return ('moves' if moves(P,col) else 'no small step found'),k
def main():
    files=sorted(glob.glob('out/*_*.txt'),key=lambda f:-os.path.getsize(f)); C=collections.Counter(); low={}
    with Pool() as pool:
        for name,c,l in pool.imap_unordered(scan,files):
            C+=c
            for k,v in l.items():
                if k not in low or (v[1],v[2])<(low[k][1],low[k][2]): low[k]=v
        L=sorted(low.values(),key=lambda s:(s[0],s[1],s[2])); R=pool.map(settle,L,chunksize=100)
    print('subsets, by (points, defect of the rank), over all sources:',sorted(C.items()))
    print('classes that are not infinitesimally rigid, by points, outcome and dimension of the kernel:')
    for k,v in sorted(collections.Counter((s[0],*r) for s,r in zip(L,R)).items()): print('  ',*k,':',v)
    with open('nonrigid.jsonl','w') as f:
        for s,r in zip(L,R):
            if r[0]!='moves': f.write(json.dumps(dict(n=s[0],outcome=r[0],kernel=r[1],source=s[1],M=s[5],points=s[6],xy=s[4]))+'\n')
if __name__=='__main__': main()
