"""Where the one-parameter families meet: the special sets each family card passes on its way round, and the cards of the
other families that pass them too.  Writes ../data/meet/ and ../data/meet.json, for the line "Passes through" on the cards.

On the closed curve of a family (merge/paths.py) a set is special when two of its d distances become equal: it then has
fewer than d distances and is itself on a card of the table, a rigid one or a member of a family. events() finds these sets
(sign changes of the differences of the squared distances by bisection, touching ones by golden section, between the samples
of the curve on a polynomial through them), identify() looks them up: the same numbers of points and distances, the same ratios of all pairs to
within 1e-3 and the same pattern of equal distances, or for a family the same pattern. States where points merge are not
special sets, and crossings found next to one (two points closer than 3% of the diameter, and no card fits) are part of it.
A family can have further loops, apart from the one that the card plays: loops.py finds those with a rigid special set. It also
finds, for all families, larger ones included, which rigid sets they pass. For the five-point families with 4 and 5 distances the
result is the same as in the exact arc lists (`strat` in applet_data.json). All this is numerical.

    python3 meet/places.py             # about 4 min on 4 cores; needs node, gcc, numpy, scipy; run it after merge/paths.py
    python3 meet/places.py 6,7         # trace only these cells again, the others come from the cache meet/.cache.pkl

Rerun it whenever merge/paths.py is rerun, or cards are added or renumbered.
Families, data/meet/f/<n>_<d>/<k>.json (cards 100k to 100k+99): c: {card: {p: [[set, [frames], [one-parameter cards of the same
cell], number of families in other cells, loop, [larger families of the same cell]], ...], o: number of further special sets, on
families with fewer distances, l: [motions of the other loops, as in data/merge/]}}, the rigid sets p loop by loop, in order of
their distances, the last two entries only if needed (loop 0: the one in data/merge/); a frame is a position (with fraction) in
the motion of the loop; s: the drawings of the sets, by "d,card": p: points (2 characters a number, merge/paths.py enc), c:
classes of the pairs, r: ratios, n: name. Rigid cards, data/meet/r/<n>_<d>/<k>.json (cards 500k to 500k+499): c: {card: [cards of
the families with one distance more, number of families with still more]}, s: drawings of those families, d: parameters if not 1.
data/meet.json: which cards have an entry, and top: {n: d}, up to which number of distances the table has all families of n points
(it shows only a part of the 7-distance families; they are left out of the numbers, not of the lists)."""
import os; os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
import sys, json, pickle, shutil, subprocess, collections
from multiprocessing import Pool
import numpy as np
from scipy.spatial import cKDTree
HERE=os.path.dirname(os.path.abspath(__file__)); FD=os.path.dirname(HERE); sys.path[:0]=[FD,os.path.join(FD,'merge')]
import datautil
from paths import Fam, curve, rot, enc, dec
import loops
# ---- the special sets on a curve
def near(X,i,j):
    """the curve at sample i as a polynomial through up to 9 samples, by the way u gone from sample i to its neighbour j (Newton's
    method is no help close to a singular point of the curve, where it slides along the curve); and u at sample j"""
    N=len(X); c=X[i]; t=(rot(X[j],c)-c).ravel(); l=np.linalg.norm(t); t/=l; S=[0.]; Y=[c]
    for q in sorted(range(max(0,i-5),min(N,i+6)),key=lambda q:abs(q-i)):
        r=rot(X[q],c); s=(r-c).ravel()@t
        if len(S)<9 and all(abs(s-x)>1e-3*l for x in S): S.append(s); Y.append(r)
    S=np.array(S); Y=np.array(Y); w=np.array([np.prod([S[p]-S[q] for q in range(len(S)) if q!=p]) for p in range(len(S))])
    def at(u):
        e=u-S; z=np.nonzero(e==0)[0]
        if len(z): return Y[z[0]]
        return np.tensordot(np.prod(e)/(e*w),Y,1)
    return at,float((rot(X[j],c)-c).ravel()@t)
def events(f,path,G):
    X=np.array(path); N=len(X); D=((X[:,f.I]-X[:,f.J])**2).sum(2)[:,f.rep]; c=D.shape[1]; seen=[(float(i),np.array(q),1) for i,q in G]
    def add(s,P):
        if P is not None and not any(abs(t-s)<1.5 and np.linalg.norm(rot(P,Q)-Q)<1e-3 for t,Q,_ in seen): seen.append((float(s),P,0))
    for a in range(c):
        for b in range(a+1,c):
            g=D[:,a]-D[:,b]; h=abs(g)
            def gap(P): q=f.d2(P)[f.rep]; return q[a]-q[b]
            for i in np.nonzero(g[:-1]*g[1:]<=0)[0]:
                if g[i]==0: add(i,X[i]); continue
                at,l=near(X,i,i+1); lo,hi=0.,l
                for _ in range(45):
                    m=(lo+hi)/2
                    if gap(at(m))*g[i]>0: lo=m
                    else: hi=m
                add(i+lo/l,at(lo))
            for i in range(1,N-1):
                if h[i]<=h[i-1] and h[i]<=h[i+1] and h[i]<0.004 and g[i-1]*g[i]>0 and g[i]*g[i+1]>0:
                    at,l=near(X,i,i+1); lo,hi=-near(X,i,i-1)[1],l
                    for _ in range(45):
                        u,v=lo+(hi-lo)*.382,lo+(hi-lo)*.618
                        if abs(gap(at(u)))<abs(gap(at(v))): hi=v
                        else: lo=u
                    if abs(gap(at(lo)))<1e-7: add(i+lo/l,at(lo))
    return [(s,P) for s,P,merged in sorted(seen,key=lambda x:x[0]) if not merged]
def job(kv):
    k,v=kv; f=Fam(v['n'],v['cls']); P=f.fix(np.array(v['P'])); out=curve(f,P)
    return k,events(f,out[0],out[1]) if out else None
# ---- which card is it?
def pattern(n,cls):
    """a hash of the pattern of equal distances, the same for all orders of the points; and one for each point"""
    T=np.zeros((n,n),int); T[np.triu_indices(n,1)]=cls; T=T+T.T; h=[0]*n; cs=set(cls)
    for _ in range(3):
        cc={c:hash(tuple(sorted((min(h[i],h[j]),max(h[i],h[j])) for i in range(n) for j in range(i+1,n) if T[i,j]==c))) for c in cs}
        h=[hash((h[i],tuple(sorted((cc[T[i,j]],h[j]) for j in range(n) if j!=i)))) for i in range(n)]
    return hash(tuple(sorted(h))),h,T
def same(n,a,b):
    """is there an order of the points that carries one pattern into the other?"""
    x,g,A=pattern(n,a); y,h,B=pattern(n,b)
    if x!=y: return False
    def go(p,m,w):
        i=len(p)
        if i==n: return True
        for q in range(n):
            if q in p or g[i]!=h[q]: continue
            u,v=dict(m),dict(w)
            if all(u.setdefault(A[i,j],B[q,p[j]])==B[q,p[j]] and v.setdefault(B[q,p[j]],A[i,j])==A[i,j] for j in range(i)) and go(p+[q],u,v): return True
        return False
    return go([],{},{})
def shape(P): I,J=np.triu_indices(len(P),1); d=np.sqrt(((P[I]-P[J])**2).sum(1)); return d/d.mean()
class Cards:
    def __init__(s,C):
        s.rigid={}; s.fam=collections.defaultdict(list); s.C=C
        for key,cat in C.items():
            n,d=map(int,key.split(',')); T=[]; N=[]
            if n>10 or d>6: continue
            for i,it in enumerate(cat['items']):
                if it.get('dim'): s.fam[n,d,pattern(n,it['cls'])[0]].append((i+1,it['cls']))
                else: T.append(np.sort(shape(np.array(it['coords'],float)[:,:2]))); N.append(i+1)
            if T: s.rigid[n,d]=(cKDTree(np.array(T)),N)
    def find(s,P,most):
        """(distances, card, residue) of the set P, which has fewer than `most` distances; a family's card number is negative"""
        n=len(P); q=shape(P); o=np.argsort(q); z=q[o]
        for tol in (2e-5,2e-4,1e-3,3e-3):
            v=np.zeros(len(q),int); v[o]=np.concatenate([[0],np.cumsum(np.diff(z)>tol)]); d=int(v.max())+1
            if d>=most: continue                                             # P is not quite exact: compare with a wider tolerance
            if (n,d) in s.rigid:
                T,N=s.rigid[n,d]                                         # up to 8 different cards have the same distances, equally often
                for x,y in sorted((np.linalg.norm(T.data[y]-z),y) for y in T.query_ball_point(z,1e-3)):
                    if same(n,list(v),s.C[f'{n},{d}']['items'][N[y]-1]['cls']): return d,N[y],float(x)
            for num,cls in s.fam.get((n,d,pattern(n,list(v))[0]),[]):
                if same(n,list(v),cls): return d,-num,0.
        return None
_cards=None
_known={}
def round_trip(x):
    """a family: the special sets on the loop of its card and on its other loops (with their motions), and all rigid sets it passes"""
    k,cls,dim,E,P0=x; n,d,_=map(int,k.split(',')); main=[(s,P,_cards.find(P,d)) for s,P in E]
    more,hits,bad=loops.find(k,cls,dim,main,_known[n,d])
    return k,main,[(ev,loops.motion(k,cls,np.array(P0),path)) for ev,path in more],hits,bad
# ---- where in the card's motion
def decode(e,n): f=e['f']; return np.array([dec(f[i:i+2]) for i in range(0,len(f),2)]).reshape(-1,n,2)
def motion(k):
    n,d,c=k.split(','); e=json.load(open(os.path.join(FD,'data','merge',f'{n}_{d}',f'{int(c)//100}.json')))[c]; return decode(e,int(n))
STEP=40
def dense(L):
    """the motion as the page draws it (glide() in the template), STEP sets from frame to frame; complex, centred, of size 1"""
    N=len(L); T=np.concatenate([[0],np.cumsum(np.maximum(1e-9,np.sqrt(((L[1:]-L[:-1])**2).sum((1,2)))))]); out=[]; e=(np.arange(STEP)/STEP)[:,None,None]
    for i in range(N-1):
        a,b,h=max(0,i-1),min(N-1,i+2),T[i+1]-T[i]
        out.append((2*e**3-3*e**2+1)*L[i]+(e**3-2*e**2+e)*h/(T[i+1]-T[a])*(L[i+1]-L[a])+(3*e**2-2*e**3)*L[i+1]+(e**3-e**2)*h/(T[b]-T[i])*(L[b]-L[i]))
    return unit(np.concatenate(out+[L[-1:]]))
def unit(X): z=X[...,0]+1j*X[...,1]; z=z-z.mean(-1,keepdims=True); return z/np.sqrt((abs(z)**2).sum(-1,keepdims=True))
def passes(X,P):
    """the frames in which the motion shows the set P (turned, the points in the same order)"""
    r=np.sqrt(np.maximum(0,2-2*abs((X.conj()@unit(P))))); w=[i for i in range(len(r)) if r[i]<0.02 and r[i]==r[max(0,i-STEP//4):i+STEP//4+1].min()]
    return [(i/STEP,float(r[i])) for i in w]
def frames_of(L,W):
    X=dense(L); out={}
    for key,Ps in W.items():
        F=[]
        for P in Ps:
            for t,r in passes(X,P):
                if not any(abs(t-u)<0.3 for u,_ in F): F.append((t,r))
        m=min([r for _,r in F],default=0); out[key]=sorted(x for x in F if x[1]<=max(4e-3,3*m))      # the others only come close
    return out
def picture(it,name=False):
    e=dict(p=''.join(enc(x) for q in it['draw'] for x in q),c=''.join(map(str,it['cls'])))
    if name: e['r']=it['ratios']; e.update({'n':it['label']} if len(it['label'])<38 and 'distances 1' not in it['label'] else {})
    return e
def dump(x,*fn): fn=os.path.join(FD,'data',*fn); os.makedirs(os.path.dirname(fn),exist_ok=True); json.dump(x,open(fn,'w'),ensure_ascii=False,separators=(',',':'))
def main(cells):
    global _cards
    C=datautil.load(os.path.join(FD,'data','applet_data.json'))['cats']; cache=os.path.join(HERE,'.cache.pkl')
    dims={f'{c},{i+1}':it['dim'] for c in C for i,it in enumerate(C[c]['items']) if it.get('dim')}
    J={f'{c},{i+1}':dict(cls=it['cls'],n=it['n']) for c in C for i,it in enumerate(C[c]['items']) if it.get('dim')==1}
    E=pickle.load(open(cache,'rb')) if cells and os.path.exists(cache) else {}
    todo=[k for k in J if k not in E or k.rsplit(',',1)[0] in cells]; E={k:E[k] for k in J if k in E}
    L=json.loads(subprocess.run(['node',os.path.join(FD,'collinear','loops.js'),json.dumps([list(map(int,k.split(','))) for k in todo])],check=True,capture_output=True,text=True).stdout)
    for k in todo: J[k]['P']=L[k][0]
    with Pool() as pool:
        for i,(k,e) in enumerate(pool.imap_unordered(job,[(k,J[k]) for k in todo])):
            E[k]=e
            if i%200==199: print(i+1,'of',len(todo),'traced',flush=True)
    pickle.dump(E,open(cache,'wb'))
    _cards=Cards(C); loops.lib()
    for k in dims:
        n,d,_=map(int,k.split(','))
        if (n,d) not in _known: _known[n,d]=loops.cards(C,n,d)
    P0=json.loads(subprocess.run(['node',os.path.join(FD,'collinear','loops.js'),json.dumps([list(map(int,k.split(','))) for k in J])],check=True,capture_output=True,text=True).stdout)
    with Pool() as pool: R=pool.map(round_trip,[(k,C[k.rsplit(',',1)[0]]['items'][int(k.split(',')[2])-1]['cls'],m,E.get(k) or [],P0[k][0] if k in J else None) for k,m in dims.items()],chunksize=4)
    num=lambda k:int(k.rsplit(',',1)[1]); cell=lambda k:k.rsplit(',',1)[0]; dist=lambda k:int(k.split(',')[1])
    top={}                                                                  # up to this number of distances every family is in the table
    for c,x in C.items():
        n,d=map(int,c.split(','))
        if n<=10 and x.get('complete'): top[n]=max(top.get(n,0),d)
    H=collections.defaultdict(set); bad=[]; lost=[]; F={}; Q={}; has={'f':{},'r':{}}; extra=0
    for k,main,more,hits,trouble in R:
        for h in hits: H[int(k.split(',')[0]),*h].add(k)
        bad+=[(k,x) for x in trouble]
        for ev in [main]+[ev for ev,_ in more]: lost+=[(k,round(s,1)) for s,P,h in ev if h is None and shape(P).min()>=0.03*shape(P).max()]
    for k,main,more,hits,_ in R:
        if k not in J: continue
        n,d,c=map(int,k.split(',')); p=[]; done=set(); o=[]; motions=[]
        for j,(ev,mo) in enumerate([(main,motion(k))]+more):
            w=collections.defaultdict(list)
            for s,P,h in ev:
                if h and h[1]>0: w[h[:2]].append(P)
                elif h:
                    z=np.sort(shape(P))
                    if not any(len(x)==len(z) and np.abs(x-z).max()<2e-3 for x in o): o.append(z)
            new=sorted(set(w)-done) or sorted(w); done|=set(w)              # a set on two loops is shown with the first
            T=frames_of(mo if j==0 else decode(mo,n),{q:w[q] for q in new})
            for q in new:
                bad+=[(k,j,q,round(t,2),round(r,4)) for t,r in T[q] if r>8e-3]
                if not T[q]: bad.append((k,j,q,'not in the motion')); continue
                mates=H[n,*q]-{k}; mine=[sorted(num(x) for x in mates if cell(x)==cell(k) and (dims[x]==1)==one) for one in (True,False)]
                x=[f'{q[0]},{q[1]}',[round(t,2) for t,_ in T[q]],mine[0],sum(cell(x)!=cell(k) and dist(x)<=top[n] for x in mates)]
                p.append(x+([j,mine[1]] if mine[1] else [j] if j else []))
            if j: motions.append(mo); extra+=1
        ch=F.setdefault((f'{n}_{d}',c//100),dict(c={},s={})); ch['c'][c]=dict(p=p,o=len(o),**({'l':motions} if motions else {})); has['f'].setdefault(cell(k),[]).append(c)
        for x in p: ch['s'][x[0]]=picture(C[f'{n},{x[0].split(",")[0]}']['items'][int(x[0].split(',')[1])-1],True)
    for (n,d,c),ks in sorted(H.items()):
        nxt=sorted(num(k) for k in ks if dist(k)==d+1); far=sum(d+1<dist(k)<=top[n] for k in ks)
        if not nxt and (not far or d+1>top[n]): continue
        ch=Q.setdefault((f'{n}_{d}',c//500),dict(c={},s={})); ch['c'][c]=[nxt,far]; has['r'].setdefault(f'{n},{d}',[]).append(c)
        for x in nxt: ch['s'][x]=picture(C[f'{n},{d+1}']['items'][x-1]); ch['s'][x].update({} if dims[f'{n},{d+1},{x}']==1 else {'d':dims[f'{n},{d+1},{x}']})
    shutil.rmtree(os.path.join(FD,'data','meet'),ignore_errors=True)
    for t,X in (('f',F),('r',Q)):
        for (c,k),x in X.items(): dump(x,'meet',t,c,f'{k}.json')
    dump({**{t:{c:[v[0]]+[b-a for a,b in zip(v,v[1:])] for c,v in x.items()} for t,x in has.items()},'top':top},'meet.json')      # differences of the card numbers
    print(len(R),'families,',len(J),'with one parameter,',extra,'further loops;',len(H),'rigid cards met')
    print('no card found:',len(lost),lost[:9]); print('to look at:',len(bad),bad[:20])
loops.M=sys.modules[__name__]
if __name__=='__main__': main(sys.argv[1:])
