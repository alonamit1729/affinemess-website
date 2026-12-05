"""Verify the subsets printed by enum7 and classify them.
For each subset: the squared distances are recomputed exactly in Z[zeta_M] and must take exactly 7 distinct values;
the pattern (which pairs are equal) gives the system |p_i - p_j|^2 = |p_k - p_l|^2 for pairs in one class, and the
set is certified rigid (isolated up to similarity) when the Jacobian of that system has rank 2n - 4 (its 2n - 4th
singular value, coordinates scaled to diameter 1, is above 1e-7, far above floating-point error).
Writes verified/<name>.jsonl: one line per subset: [n, indices, rigid, rows, ratios, colouring]
usage: python3 verify.py OUTFILE"""
import sys, json, os, itertools, math
import numpy as np
from cyclo import Ring
def jac_rank_ok(X,col,n):
    E=list(itertools.combinations(range(n),2)); first={}
    rows=[]
    for k,(i,j) in enumerate(E):
        c=col[k]
        if c not in first: first[c]=(i,j); continue
        a,b=first[c]; r=np.zeros(2*n)
        for (p,q),sg in (((i,j),1),((a,b),-1)):
            d=X[p]-X[q]; r[2*p:2*p+2]+=2*sg*d; r[2*q:2*q+2]-=2*sg*d
        rows.append(r)
    J=np.array(rows); s=np.linalg.svd(J,compute_uv=False)
    need=2*n-4
    return len(s)>=need and s[need-1]>1e-7*max(1.0,s[0]), (float(s[need-1]) if len(s)>=need else 0.0)
def main(fn):
    name=os.path.basename(fn).split('_')[0]
    meta=json.load(open(f'out/{name}.pts.json')); K=Ring(meta['M']); P=meta['pts']
    Z=np.array([[K.num(p).real,K.num(p).imag] for p in P])
    cache={}
    def pid(i,j):
        if i>j: i,j=j,i
        k=cache.get((i,j))
        if k is None: k=cache[(i,j)]=K.norm2(K.sub(P[i],P[j]))
        return k
    os.makedirs('verified',exist_ok=True)
    out=open(f'verified/{os.path.basename(fn)[:-4]}.jsonl','w'); nr=nf=0
    for line in open(fn):
        a=list(map(int,line.split())); n=a[0]; S=a[1:]
        E=list(itertools.combinations(range(n),2))
        exact=[pid(S[i],S[j]) for i,j in E]
        distinct=set(exact)
        if len(distinct)!=7: raise SystemExit('not seven distances: '+line)
        X=Z[S]; X=X-X.mean(0); diam=max(np.hypot(*(X[i]-X[j])) for i,j in E); X=X/diam
        vals={e:float(np.sum((X[i]-X[j])**2)) for e,(i,j) in zip(exact,E)}
        order=sorted(set(exact),key=lambda e: vals[e]); rank={e:r for r,e in enumerate(order)}
        col=[rank[e] for e in exact]
        ratios=[vals[e]/vals[order[0]] for e in order]
        rows=[[0]*7 for _ in range(n)]
        for (i,j),c in zip(E,col): rows[i][c]+=1; rows[j][c]+=1
        rows=sorted(map(tuple,rows))
        ok,sv=jac_rank_ok(X,col,n)
        nr+=ok; nf+=not ok
        out.write(json.dumps([n,S,bool(ok),rows,[round(r,12) for r in ratios],col])+'\n')
    out.close(); print(fn,'rigid',nr,'not certified rigid',nf,flush=True)
if __name__=='__main__': main(sys.argv[1])
