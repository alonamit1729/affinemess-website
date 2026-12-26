"""Checks the number of parameters and the drawing of every family card, numerically (doubles).
    node cards.js; python3 params.py      -> params.json, in the current folder (about a minute on 4 cores)
Per card: dim the number on the card; T0 the dimension of the tangent space of the family at the drawing (an upper bound);
L the number of independent motions of its construction (a lower bound where the equalities are independent, full); far the
tangent dimensions at sets of the same pattern found from random starts; mind closest pair / diameter; gap smallest relative
difference of two distances.  Expected exceptions: (6,7) card 2305 has T0 = 2 (settled in Singular: dimension 1); (5,5) cards 198,
221, 239 and (5,6) card 92 share their pattern with a larger family, which has its own card."""
import os,sys,json,numpy as np
from multiprocessing import Pool
FD=os.path.dirname(os.path.dirname(os.path.abspath(__file__)));sys.path[:0]=[FD+'/merge',FD]
import paths,datautil
from paths import Fam,norm
def tdim(f,P,tol=1e-6):
    J=f.jac(P); s=np.linalg.svd(J,compute_uv=0); s=np.concatenate([s,np.zeros(max(0,2*f.n-len(s)))])
    r=(s>tol).sum(); return 2*f.n-int(r), float(s[r-1]), float(s[r]) if r<len(s) else 0.
def isvalid(f,P):
    d=np.sort(np.sqrt(f.d2(P)[f.rep])); return np.diff(d,prepend=0).min()
def job(kv):
    k,v=kv; f=Fam(v['n'],v['cls']); R=v['R']; P0=np.array(R['P']).reshape(-1,2); P=norm(P0); o=dict(k=k,dim=v['dim'],rdim=R['dim'],res0=float(f.res(P)))
    P=f.fix(P); d=np.sqrt(f.d2(P)); diam=d.max(); o['mind']=float(d.min()/diam); q=np.sort(d[f.rep]); o['gap']=float((np.diff(q)/q[1:]).min()) if len(q)>1 else 1.; o['moved']=float(np.abs(P-norm(P0)).max())
    o['T0'],o['s0'],o['z0']=tdim(f,P)
    # lower bound from the construction: rank of its free motions in shape space
    E=np.array(R['dE']).reshape(len(R['dE']),-1).T; dP=np.array(R['dP']).reshape(len(R['dP']),-1)  # unknown x coords
    m=len(R['dP']); Kr=np.eye(m); full=True
    if E.size:
        U,s,V=np.linalg.svd(E); r=(s>1e-6*max(1,s[0])).sum(); full=bool(r==E.shape[0]); Kr=V[r:]
    M=Kr@dP; c=P0-P0.mean(0); g=np.zeros((4,2*f.n)); g[0,::2]=1;g[1,1::2]=1;g[2]=c.ravel();g[3]=np.stack([-c[:,1],c[:,0]],1).ravel()
    Q=np.linalg.qr(g.T)[0]; M=M-(M@Q)@Q.T; s=np.linalg.svd(M,compute_uv=0); o['L']=int((s>1e-5).sum()); o['full']=full; o['Ls']=[float(x) for x in s]
    # tangent dimension at nearby points
    rng=np.random.default_rng(0); o['near']=[]
    for eps in (3e-3,3e-2):
        t=[]
        for _ in range(8):
            q=f.fix(P+rng.normal(size=P.shape)*eps)
            if q is not None and f.res(q)<1e-10 and isvalid(f,q)>1e-4: t.append(tdim(f,q)[0])
        o['near'].append(t)
    # far starts: is there a bigger component of the same pattern?
    cnt={};best=(o['mind'],)
    for _ in range(150):
        q=f.fix(rng.normal(size=P.shape))
        if q is not None and f.res(q)<1e-11:
            g=isvalid(f,q)
            if g>5e-3: t=tdim(f,q)[0]; cnt[t]=cnt.get(t,0)+1
    o['far']=cnt
    return o
if __name__=='__main__':
    D=datautil.load(FD+'/data/applet_data.json')['cats'];R=json.load(open('rec.json'))
    J={f'{c},{i+1}':dict(dim=it['dim'],cls=it['cls'],n=it['n'],R=R[f'{c},{i+1}']) for c in D for i,it in enumerate(D[c]['items']) if it.get('dim')}
    assert set(J)==set(R)
    with Pool(4) as p: O=p.map(job,J.items(),chunksize=8)
    json.dump(O,open('params.json','w'))
