"""Paths that take the family cards to a collinear state: writes ../data/collinear.json, which build_html.py puts in the page.

Every collinear set bends into a circular arc with the same distance pattern, so it belongs to a family
(planar-distance-sets/collinear). For each card whose family contains one, this finds a motion from the drawing of the
card (its Construction Tool recipe) to the line: every frame satisfies the family's equations to 1e-9 (1-parameter
families are followed along their curve, larger ones are steered towards the line). Where the card's own motion cannot
get there (two points would merge on the way, or no path was found), the line is treated as another branch: then the frames are the circular arc that
straightens ("f": 1) and the page fades to it.

    python3 collinear/paths.py        # about 20 s; needs node, numpy and ../planar-distance-sets next to this repository,
                                      # where `python3 collinear/lines.py 8` has been run (needs z3-solver)

Rerun it when a cell with n <= d+1 gains or renumbers family cards (after planar-distance-sets/collinear/match.py).
Output: {"n,d": {card: {x: positions on the line, p: frames [x0,y0,x1,y1,...] in the recipe's coordinates,
m: 1 if the family has other collinear sets too, f: 1 for another branch}}}"""
import json, sys, os, math, itertools, pickle, re, subprocess, tempfile
from multiprocessing import Pool
import numpy as np
os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
HERE=os.path.dirname(os.path.abspath(__file__)); FD=os.path.dirname(HERE)
PDS=os.path.join(os.environ.get('PLANAR_DISTANCE_SETS') or os.path.join(FD,'..','..','..','planar-distance-sets'),'collinear')
sys.path[:0]=[FD,PDS]
import datautil
from lines import pairs
allv=pickle.load(open(os.path.join(PDS,'lines8.pkl'),'rb'))
CARDS={}            # (n, d, card) -> the dimensions, on the line, of its collinear patterns
for l in open(os.path.join(PDS,'match.log')):
    m=re.match(r'(\d),(\d) line-dim (\d) ',l)
    if m:
        for c in re.findall(r"\(\d, 'card (\d+)'\)",l): CARDS.setdefault((int(m[1]),int(m[2]),int(c)),[]).append(int(m[3]))
P0s=json.loads(subprocess.run(['node',os.path.join(HERE,'loops.js'),json.dumps(sorted(CARDS))],check=True,capture_output=True,text=True).stdout)
_D=datautil.load(os.path.join(FD,'data','applet_data.json'))
ITEMS={k:_D['cats'][f'{k[0]},{k[1]}']['items'][k[2]-1] for k in CARDS}; del _D
def norm(P): P=P-P.mean(0); return P/np.sqrt((P**2).sum())
class Card:
    def __init__(s,key,cls):
        s.key=key; s.n=n=key[0]; s.cls=cls; s.E=pairs(n)
        s.I=np.array([e[0] for e in s.E]); s.J=np.array([e[1] for e in s.E]); rep={}; A=[]
        for k,c in enumerate(cls):
            if c in rep: r=np.zeros(len(cls)); r[k]=1; r[rep[c]]=-1; A.append(r)
            else: rep[c]=k
        s.A=np.array(A) if A else np.zeros((0,len(cls)))
    def d2(s,P): D=P[s.I]-P[s.J]; return (D**2).sum(1)
    def jac(s,P):
        n=s.n; D=2*(P[s.I]-P[s.J]); G=np.zeros((len(s.E),2*n)); r=np.arange(len(s.E))
        for c in (0,1): G[r,2*s.I+c]=D[:,c]; G[r,2*s.J+c]=-D[:,c]
        g=np.zeros((4,2*n)); g[0,::2]=1; g[1,1::2]=1; g[2]=P.flatten(); g[3]=np.stack([-P[:,1],P[:,0]],1).flatten()
        return np.vstack([s.A@G,g]),G
    def fix(s,P,tol=1e-12):
        for _ in range(12):
            r=s.A@s.d2(P); J,_=s.jac(P)
            if len(r)==0 or abs(r).max()<tol: return norm(P)
            P=P-(np.linalg.pinv(J,rcond=1e-7)@np.concatenate([r,np.zeros(4)])).reshape(-1,2); P=norm(P)
        return P if abs(s.A@s.d2(P)).max()<1e-9 else None
    def null(s,P,dim):
        J,_=s.jac(P); return np.linalg.svd(J)[2][-dim:]
def flat(P): e=np.linalg.eigvalsh(P.T@P); return math.sqrt(max(e[0],0)/e[1])
def targets(c):
    """labelled collinear realizations with the card's pattern: list of (positions by label, int positions)"""
    out=[]; n=c.n
    for col,(R,B,pt) in allv[n].items():
        if max(col)!=max(c.cls): continue
        if sorted(np.bincount(col))!=sorted(np.bincount(c.cls)): continue
        if len(B)>1:   # smallest integer member with distinct classes
            best=None
            for N in range(n-1,40):
                for g in itertools.combinations(range(1,N),n-2):
                    x=(0,)+g+(N,); D={}
                    if all(D.setdefault(q,x[j]-x[i])==x[j]-x[i] for q,(i,j) in zip(col,c.E)) and len(set(D.values()))==len(D):
                        # prefer balanced gaps
                        best=x;break
                if best: break
            x=best
        else:
            L=math.lcm(*[t.denominator for t in pt]); x=[0]+list(itertools.accumulate(int(t*L) for t in pt)); g=math.gcd(*x); x=tuple(t//g for t in x)
        ix={}
        for k,(i,j) in enumerate(c.E): ix[i,j]=ix[j,i]=k
        for p in itertools.permutations(range(n)):  # label a sits at position index p[a]
            f={};g={}
            if all(f.setdefault(c.cls[k],col[ix[p[i],p[j]]])==col[ix[p[i],p[j]]] and g.setdefault(col[ix[p[i],p[j]]],c.cls[k])==c.cls[k] for k,(i,j) in enumerate(c.E)): out.append((np.array([x[p[a]] for a in range(n)],float),x))
    return out
MIN=0.035
def trace(c,P,sgn,h=0.02,N=1500):
    """1-parameter family: follow the curve"""
    path=[P]; v=c.null(P,1)[0]*sgn
    for _ in range(N):
        step=min(h,max(0.004,0.35*flat(P)))
        Q=c.fix(P+step*v.reshape(-1,2))
        if Q is None: return path,'stuck'
        w=c.null(Q,1)[0]; w=w if w@v>0 else -w
        if w@v<0.8: 
            Q=c.fix(P+0.002*v.reshape(-1,2)); 
            if Q is None: return path,'sharp'
            w=c.null(Q,1)[0]; w=w if w@v>0 else -w
        P,v=Q,w; path.append(P)
        if math.sqrt(c.d2(P).min())<MIN*0.7: return path,'collision'
        if flat(P)<0.02: return path,'line'
    return path,'long'
def descend(c,P,T,dim,rng,walk,h=0.02):
    """steer towards the labelled line T (distances)"""
    x=T-T.mean(); x=x/np.sqrt((x**2).sum()); td=np.abs(x[c.I]-x[c.J]); path=[P]
    v=None
    for k in range(700):
        d=np.sqrt(c.d2(P)); J,G=c.jac(P); Nn=np.linalg.svd(J)[2][-dim:]
        if k<walk:
            if v is None: v=Nn.T@rng.normal(size=dim)
            u=Nn.T@(Nn@v)
        else:
            u=-Nn.T@(Nn@(G.T@((d-td)/d))); 
            # keep points apart
            rep=np.where(d<2.2*MIN,(2.2*MIN-d)/MIN,0); u+=0.6*Nn.T@(Nn@(G.T@(rep/d)))*np.linalg.norm(d-td)
        nu=np.linalg.norm(u)
        if nu<1e-7: break
        v=u; step=min(h,0.5*np.linalg.norm(d-td)) if k>=walk else h
        Q=c.fix(P+step*(u/nu).reshape(-1,2))
        if Q is None: return path,'stuck'
        P=Q; path.append(P)
        if math.sqrt(c.d2(P).min())<MIN*0.6: return path,'collision'
        if flat(P)<0.02 and np.abs(np.sqrt(c.d2(P))-td).max()<0.02: return path,'line'
    return path,'local'
def length(p): return sum(np.linalg.norm(a-b) for a,b in zip(p,p[1:]))
def run(key):
    it=ITEMS[key]; c=Card(key,it['cls']); loop=[np.array(q,float) for q in P0s[','.join(map(str,key))]]
    P=norm(loop[0]); r=abs(c.A@c.d2(P)).max() if len(c.A) else 0
    T=targets(c); P1=c.fix(P)
    msg=[f'{key} dim {it["dim"]} residual {r:.1e} targets {len(T)} {sorted(set(t[1] for t in T))}']
    best=None
    if it['dim']==1:
        for s in (1,-1):
            p,st=trace(c,P1,s); msg.append(f'  {st} steps {len(p)} len {length(p):.2f} flat {flat(p[-1]):.3f}')
            if st=='line' and math.sqrt(c.d2(p[-1]).min())>0.08 and (best is None or length(p)<length(best)): best=p
    else:
        rng=np.random.default_rng(3); res={}
        x=lambda t:(lambda y:y/np.sqrt((y**2).sum()))(t-t.mean())
        order=sorted(T,key=lambda t:np.linalg.norm(np.sqrt(c.d2(P1))-np.abs(x(t[0])[c.I]-x(t[0])[c.J])))
        for walk in (0,0,15,30,30,45):
            for t,xx in order[:24]:
                p,st=descend(c,P1,t,it['dim'],rng,walk); res[st]=res.get(st,0)+1
                if st=='line' and (best is None or length(p)<length(best[0] if isinstance(best,tuple) else best)): best=(p,xx)
            if best: break
        msg.append(f'  {res}'+(f' best len {length(best[0]):.2f} -> {best[1]}' if best else ''))
        best=best and best[0]
    if best:
        md=min(math.sqrt(c.d2(p).min()) for p in best); msg.append(f'  OK path min distance {md:.3f}')
    else: msg.append('  *** NO PATH')
    return key,best,'\n'.join(msg)
def arc(x,ang):
    t=(x-x.min())/(x.max()-x.min())*ang; return norm(np.stack([np.cos(t),np.sin(t)],1))
def relax(c,p,dim):
    if dim==1: return p
    p=resample(p,60)
    for _ in range(400):
        q=[p[0]]+[c.fix(0.5*b+0.25*(a+d)) for a,b,d in zip(p,p[1:],p[2:])]+[p[-1]]
        if any(x is None for x in q) or min(math.sqrt(c.d2(x).min()) for x in q)<0.05: break
        p=q
    return p
def resample(p,K):
    s=np.concatenate([[0],np.cumsum([np.linalg.norm(a-b) for a,b in zip(p,p[1:])])]); r=[]
    for t in np.linspace(0,s[-1],K):
        i=min(max(np.searchsorted(s,t)-1,0),len(p)-2); e=(t-s[i])/(s[i+1]-s[i]+1e-15); r.append(p[i]+e*(p[i+1]-p[i]))
    return r
def diam(P): return max(math.dist(a,b) for a in P for b in P)
def box(P): P=np.asarray(P).reshape(-1,2); return (P.min(0)+P.max(0))/2
def rot(A,B):  # rotate A (centred, no reflection) onto B
    a=A-A.mean(0); b=B-B.mean(0); z=((a[:,0]-1j*a[:,1])*(b[:,0]+1j*b[:,1])).sum(); z/=abs(z)
    w=(a[:,0]+1j*a[:,1])*z; return np.stack([w.real,w.imag],1)
def frames(k):
    _,best,_=run(k)
    it=ITEMS[k]; c=Card(k,it['cls']); T=targets(c); loop=np.array(P0s[','.join(map(str,k))],float); P0=loop[0]; p=best; fade=p is None
    if fade:
        t=min(T,key=lambda t:(t[1],t[0].tolist())); fr=[arc(t[0],a) for a in np.linspace(2.7,0.05,30)]
        q=fr[0]; j,kk=int(np.argmin(t[0])),int(np.argmax(t[0])); th=-math.atan2(*(q[kk]-q[j])[::-1]); R=np.array([[math.cos(th),-math.sin(th)],[math.sin(th),math.cos(th)]])
        fr=[x@R.T for x in fr]
        if fr[0][:,1].mean()<fr[0][[j,kk],1].mean(): fr=[x*[1,-1] for x in fr]
    else:
        fr=resample(relax(c,p,it['dim']),36)
        d=np.sqrt(c.d2(fr[-1])); nr=lambda t:(lambda y:np.abs(y[c.I]-y[c.J])/np.sqrt((y**2).sum()))(t-t.mean())
        t=min(T,key=lambda t:np.abs(d-nr(t[0])).max()); assert np.abs(d-nr(t[0])).max()<0.02,k
        fr[0]=norm(P0)
        fr=[c.fix(x) if i else x for i,x in enumerate(fr)]
    for i in range(1,len(fr)): fr[i]=rot(fr[i],fr[i-1])
    # last frame: exactly on the line
    x=t[0]; L=np.stack([x-x.mean(),0*x],1); L=rot(L,fr[-1])
    L2=rot(L*[1,1],fr[-1]); L=norm(L2); assert np.linalg.norm(L-norm(fr[-1]))<0.06,(k,np.linalg.norm(L-norm(fr[-1])))
    fr.append(L)
    D0=max(diam(P0),0) if not fade else max(np.ptp(loop.reshape(-1,2),axis=0)); C0=box(P0); C1=box(loop)
    F=[]
    for i,q in enumerate(fr):
        e=i/(len(fr)-1); q=q*D0/diam(q); F.append(q-box(q)+((1-e)*C0+e*C1 if not fade else C1))
    if not fade:
        off=np.abs(F[0]-P0).max(); assert off<1e-6,(k,off)
    step=max(np.abs(a-b).max() for a,b in zip(F,F[1:]))/D0
    mind=min(min(math.dist(a,b) for a,b in itertools.combinations(q.tolist(),2)) for q in F)/D0
    X=sorted(int(v) for v in x); rx=sorted(X[-1]-v for v in X); X=min(X,rx)
    many=len(CARDS[k])>1 or max(CARDS[k])>0
    e={'x':X,'p':[[round(float(v)/1,4) for v in q.flatten()] for q in F]}
    if many: e['m']=1
    if fade: e['f']=1
    return k,e,' '.join(map(str,(k,'line',X,'many' if many else '','other branch' if fade else '','max step %.3f'%step,'min dist %.3f'%mind,'D0 %.2f'%D0)))
if __name__=='__main__':
    out={}
    with Pool(4) as pool:
        for k,e,msg in pool.imap(frames,sorted(ITEMS),chunksize=1): print(msg,flush=True); out.setdefault(f'{k[0]},{k[1]}',{})[str(k[2])]=e
    json.dump(out,open(os.path.join(FD,'data','collinear.json'),'w'),separators=(',',':'))
