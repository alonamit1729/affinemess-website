"""Random search for rigid six-point seven-distance sets, each certified by the Newton-Kantorovich theorem.
A random partition of the 15 pairs of K6 into 7 classes gives 8 equations |p_a-p_b|^2 = |p_c-p_d|^2 in the 8
coordinates left after fixing p0 = (0,0), p1 = (1,0). Newton from a random start; a converged point x0 is refined in
60-digit arithmetic, and then:
  beta  >= ||J(x0)^-1||   (Frobenius norm of the inverse, 60 digits, an upper bound for the 2-norm)
  L      = 8*sqrt(8)       (Lipschitz constant of J: each equation has a constant Hessian of 2-norm <= 8)
  eta   >= ||J(x0)^-1 F(x0)||
If h = beta*L*eta <= 1/2, an exact solution x* exists with |x* - x0| <= 2*eta, and J(x*) is nonsingular, so x* is a
rigid configuration (isolated up to similarity). The seven class values at x0 are then required to be separated by
far more than their possible change over that ball (and the smallest to be far from 0): exactly 7 distances.
usage: python3 num6.py SEED SECONDS  -> verified/num6s<SEED>.jsonl"""
import sys, json, time, itertools, math
import numpy as np, mpmath as mp
mp.mp.dps=60
n=6; E=list(itertools.combinations(range(n),2)); L=8*math.sqrt(8)
def eqs(col):
    first={}; Q=[]
    for k,(i,j) in enumerate(E):
        c=col[k]
        if c in first: Q.append((first[c],(i,j)))
        else: first[c]=(i,j)
    return Q
def full(x,lib=np):
    return [(0,0),(1,0)]+[(x[2*k],x[2*k+1]) for k in range(4)]
def F(x,Q):
    P=full(x); return np.array([ (P[a][0]-P[b][0])**2+(P[a][1]-P[b][1])**2-(P[c][0]-P[d][0])**2-(P[c][1]-P[d][1])**2 for (a,b),(c,d) in Q])
def J(x,Q):
    P=full(x); M=np.zeros((8,8))
    for r,((a,b),(c,d)) in enumerate(Q):
        for (p,q),sg in (((a,b),1),((c,d),-1)):
            dx=P[p][0]-P[q][0]; dy=P[p][1]-P[q][1]
            for v,s2 in ((p,1),(q,-1)):
                if v>=2: M[r,2*(v-2)]+=2*sg*s2*dx; M[r,2*(v-2)+1]+=2*sg*s2*dy
    return M
def Fm(x,Q):
    P=full(x); return mp.matrix([ (P[a][0]-P[b][0])**2+(P[a][1]-P[b][1])**2-(P[c][0]-P[d][0])**2-(P[c][1]-P[d][1])**2 for (a,b),(c,d) in Q])
def Jm(x,Q):
    P=full(x); M=mp.zeros(8,8)
    for r,((a,b),(c,d)) in enumerate(Q):
        for (p,q),sg in (((a,b),1),((c,d),-1)):
            dx=P[p][0]-P[q][0]; dy=P[p][1]-P[q][1]
            for v,s2 in ((p,1),(q,-1)):
                if v>=2: M[r,2*(v-2)]+=2*sg*s2*dx; M[r,2*(v-2)+1]+=2*sg*s2*dy
    return M
def rows_ratios(P,col):
    ds=[(P[i][0]-P[j][0])**2+(P[i][1]-P[j][1])**2 for i,j in E]
    cv=[None]*7
    for k,c in enumerate(col): cv[c]=ds[k]
    order=sorted(range(7),key=lambda c: cv[c]); rank={c:r for r,c in enumerate(order)}
    col2=[rank[c] for c in col]; rat=[cv[c]/cv[order[0]] for c in order]
    rows=[[0]*7 for _ in range(n)]
    for (i,j),c in zip(E,col2): rows[i][c]+=1; rows[j][c]+=1
    return sorted(rows),rat,col2
def main(seed,T):
    rng=np.random.default_rng(seed); t0=time.time(); out=open(f'verified/num6s{seed}.jsonl','w'); tries=found=0
    while time.time()-t0<T:
        tries+=1
        col=list(range(7))+list(rng.integers(0,7,8)); rng.shuffle(col); Q=eqs(col)
        x=rng.normal(0,1.2,8)
        ok=False
        for it in range(40):
            f=F(x,Q)
            if not np.all(np.isfinite(f)) or np.abs(x).max()>50: break
            if np.abs(f).max()<1e-13: ok=True; break
            try: x=x-np.linalg.solve(J(x,Q),f)
            except np.linalg.LinAlgError: break
        if not ok: continue
        P=full(x); ds=np.array([(P[i][0]-P[j][0])**2+(P[i][1]-P[j][1])**2 for i,j in E]); 
        cv=sorted(set(ds[[col.index(c) for c in range(7)]]))
        if min(cv)<1e-4*max(cv) or max(cv)>1e4: continue
        if min(b-a for a,b in zip(cv,cv[1:]))<1e-5*max(cv): continue
        # certification
        xm=[mp.mpf(float(v)) for v in x]
        try:
            for _ in range(4):
                xm=list(mp.matrix(xm)-mp.lu_solve(Jm(xm,Q),Fm(xm,Q)))
            Jx=Jm(xm,Q); Ji=Jx**-1
        except Exception: continue
        beta=mp.sqrt(sum(Ji[i,j]**2 for i in range(8) for j in range(8)))
        eta=mp.norm(Ji*Fm(xm,Q),2)
        h=beta*L*eta
        if not (h<=mp.mpf(1)/2 and beta<1e8): continue
        r=2*eta
        Pm=full(xm); vals={}
        for k,(i,j) in enumerate(E): vals.setdefault(col[k],(Pm[i][0]-Pm[j][0])**2+(Pm[i][1]-Pm[j][1])**2)
        # a squared distance changes by at most 2*|p_i-p_j|*|delta| + |delta|^2 with |delta| <= 2r: bound by 4*(D+1)*r
        Dmax=max(mp.sqrt(v) for v in vals.values()); slack=4*(Dmax+1)*r+mp.mpf(10)**-45
        vs=sorted(vals.values())
        if vs[0]<=slack or min(b-a for a,b in zip(vs,vs[1:]))<=2*slack: continue
        Pf=[(float(a),float(b)) for a,b in Pm]
        rows,rat,col2=rows_ratios(Pf,col)
        out.write(json.dumps([6,[list(p) for p in Pf],True,rows,[round(v,12) for v in rat],col2])+'\n'); found+=1
        if found%1000==0: out.flush()
    out.close(); print('seed',seed,'tries',tries,'certified',found,flush=True)
if __name__=='__main__': main(int(sys.argv[1]),float(sys.argv[2]))
