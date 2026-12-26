"""Motions of the family cards round their curves and through states where points merge: writes ../data/merge/<n>_<d>/<k>.json (cards 100k to
100k+99) and ../data/merge.json, the number of mergers of each card, which build_html.py puts in the page.

The sets of a family, up to similarity, satisfy "equal distances stay equal": A d^2 = 0, with d^2 the squared distances.
For a one-parameter family this is an algebraic curve, and a compact one once the size is fixed. trace() follows it from
the card's drawing in small steps, each corrected by Newton's method to 1e-13, and goes straight on where the curve
crosses itself or points coincide, until it is back at the drawing. For a family with more parameters it follows a curve
inside it: the sets for which some ratios of two distances, as many as needed, keep their values (or, if no such curve
meets a merger, a linear relation between squared distances that holds for the drawing and for a set with merged points).
The merged states are located by interpolation along the curve (distance below 1e-6, set to 0). A path is used only if
between any two mergers there is a set of n different points with exactly d distances. If the curve cannot be followed all
the way round, the motion goes as far as the middle of the last such stretch and back. A one-parameter family whose curve
closes up without a merger goes once round it too (its count in merge.json is 0). Curves that trace() cannot follow
are done by special(): (6,7) cards 231 and 265, with a cusp, and card 2305, by a formula; and by touching(): (5,5) card 393 and (6,6) card 44470 (planar-distance-sets/loops/loops.pdf).

    python3 merge/paths.py             # every family card, about 5 min on 4 cores; needs node and numpy
    python3 merge/paths.py 5,4 6,7     # only these cells

Rerun it for a cell when its family cards or their recipes change.
Chunk: {card: {f: frames, g: indices of the frames where points coincide, t: seconds for one way, r: 1 if the motion
returns the same way (otherwise the last frame is the first)}}. A frame is 2n numbers x0,y0,x1,y1,... in the recipe's
coordinates, relative to the box c = [x, y, half width]; each number is two characters, see enc()."""
import os; os.environ.setdefault('OPENBLAS_NUM_THREADS','1')
import sys, json, math, time, random, itertools, subprocess
from multiprocessing import Pool
import numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); FD=os.path.dirname(HERE); sys.path.insert(0,FD)
import datautil
def norm(P): P=P-P.mean(0); return P/np.sqrt((P**2).sum())
def turn(A,B): a=A[:,0]+1j*A[:,1]; b=B[:,0]+1j*B[:,1]; z=(a.conj()*b).sum(); return z/abs(z)
def spin(A,z): w=(A[:,0]+1j*A[:,1])*z; return np.stack([w.real,w.imag],1)
def rot(A,B): return spin(A,turn(A,B))                   # A (centred) turned onto B, no reflection
class Fam:
    def __init__(s,n,cls):
        s.n=n; s.I,s.J=np.triu_indices(n,1); s.m=len(cls); s.r=np.arange(s.m); rep={}; A=[]
        for k,c in enumerate(cls):
            if c in rep: r=np.zeros(s.m); r[k]=1; r[rep[c]]=-1; A.append(r)
            else: rep[c]=k
        s.A0=s.A=np.array(A).reshape(-1,s.m); s.rep=[rep[c] for c in sorted(rep)]
    def d2(s,P): D=P[s.I]-P[s.J]; return (D*D).sum(1)
    def jac(s,P):
        D=2*(P[s.I]-P[s.J]); G=np.zeros((s.m,2*s.n))
        for c in (0,1): G[s.r,2*s.I+c]=D[:,c]; G[s.r,2*s.J+c]=-D[:,c]
        g=np.zeros((4,2*s.n)); g[0,::2]=1; g[1,1::2]=1; g[2]=P.ravel(); g[3]=np.stack([-P[:,1],P[:,0]],1).ravel()   # shifts, size, rotation
        return np.vstack([s.A@G,g])
    def res(s,P): return abs(s.A@s.d2(P)).max() if len(s.A) else 0.
    def fix(s,P,pair=None):
        """Newton onto the family (with pair: onto its sets where these two points coincide)"""
        P=norm(P); last=9
        for _ in range(14 if pair is None else 60):
            r=s.A@s.d2(P); J=s.jac(P)
            if pair: B=np.zeros((2,2*s.n)); a,b=pair; B[0,2*a]=B[1,2*a+1]=1; B[0,2*b]=B[1,2*b+1]=-1; J=np.vstack([B,J]); r=np.concatenate([P[a]-P[b],r])
            e=abs(r).max() if len(r) else 0
            if e<1e-13 or (e<1e-12 and e>=last/2): return P
            last=e; P=norm(P-(np.linalg.pinv(J,rcond=1e-8)@np.concatenate([r,np.zeros(4)])).reshape(-1,2))
        return P if pair is None and s.res(P)<1e-11 else None
    def tangent(s,P):
        S,V=np.linalg.svd(s.jac(P))[1:]; S=np.concatenate([S,np.zeros(max(0,2*s.n-len(S)))]); return V[-1],S[2*s.n-2]
def trace(f,P0,sgn,hmax=0.02,Lmax=30,tmax=12):
    """follow the curve from P0, straight on through its singular points: the sets, and 'closed' if it came back"""
    v,gap=f.tangent(P0)
    if gap<1e-7: return [P0],'singular'
    v0=v=v*sgn; P=P0; path=[P0]; h=0.005; k=0*v; L=0; t0=time.time()
    while L<Lmax and time.time()-t0<tmax:
        while True:
            if h<2e-6: return path,'stuck'
            Q0=norm(P+(h*v+h*h/2*k).reshape(-1,2)); Q=f.fix(Q0)
            if Q is not None and np.linalg.norm(Q-Q0)<0.02*h+1e-9:
                w=f.tangent(Q)[0]; w=w if w@v>0 else -w
                if w@v>0.985 and np.linalg.norm(w-v-h*k)<0.05+0.5*h: break
            h/=2
        k=(w-v)/h
        if np.linalg.norm(k)>=20: k=0*k
        l=np.linalg.norm(Q-P); L+=l; z=turn(P0,P); a=spin(P0,z)
        if L>0.1 and np.linalg.norm(a-P)<1.5*hmax:       # back at the start (turned), and in the same direction?
            u=((a-P).ravel()@v)
            if 0<=u<=l*1.0001 and np.linalg.norm(a-P-(Q-P)*u/l)<0.1*h+1e-7 and spin(v0.reshape(-1,2),z).ravel()@v>0.9: return path+[a],'closed'
        P,v=Q,w; path.append(P); h=min(hmax,h*1.6)
    return path,'long'
def mergers(f,path):
    """the states of the path where points coincide: (index of a sample next to it, the state)"""
    X=np.array(path); N=len(X); d=np.sqrt(((X[:,f.I]-X[:,f.J])**2).sum(2)); G=[]
    low=(d[1:-1]<=d[:-2])&(d[1:-1]<=d[2:])&(d[1:-1]<0.03)
    for i,e in zip(*np.nonzero(low)):
        i=int(i)+1; c=X[i]; t=(X[i+1]-X[i-1]).ravel(); t/=np.linalg.norm(t)
        R=[rot(X[j],c) for j in range(max(0,i-5),min(N,i+6))]; s=np.array([(r-c).ravel()@t for r in R]); keep=[]
        for q in np.argsort(abs(s)):
            if all(abs(s[q]-s[p])>1e-3 for p in keep): keep.append(q)
        keep=keep[:9]; S=s[keep]; Y=np.array([R[q] for q in keep]); a,b=f.I[e],f.J[e]
        def at(u): return np.tensordot([math.prod((u-S[q])/(S[p]-S[q]) for q in range(len(S)) if q!=p) for p in range(len(S))],Y,1)
        def gap(u): q=at(u); return math.hypot(*(q[a]-q[b]))
        u=min(np.linspace(-0.022,0.022,45),key=gap); w=1e-3
        for _ in range(40): u=min((u-w,u-w/2,u,u+w/2,u+w),key=gap); w/=2
        if gap(u)>=1e-6: continue
        q=at(u); assert f.res(q)<1e-6
        for p in range(f.n):                                                # equal points exactly equal
            same=np.hypot(*(q-q[p]).T)<1e-5; q[same]=q[same].mean(0)
        if not any(abs(i-j)<=3 and np.linalg.norm(rot(q,r)-r)<1e-3 for j,r in G): G.append((i,q))
    return sorted(G,key=lambda g:g[0])
def valid(f,path,a,b):
    """is there a set of n points with exactly d distances between samples a and b?"""
    S=np.sort(np.sqrt(np.array([f.d2(q)[f.rep] for q in path[a:b+1]])),1); return np.min(np.diff(S,axis=1,prepend=0),1).max()>2e-3
def good(f,p,G,closed):
    c=[0]+[i for i,_ in G]+[len(p)-1]; ok=[valid(f,p,a,b) for a,b in zip(c,c[1:])]
    if closed: ok[0]=ok[-1]=ok[0] or ok[-1]                                 # one stretch, on both sides of the drawing
    return ok
def cusp(f,P0):
    """the closed path of a curve with a cusp at a state T where the points sit in three places, the corners of an equilateral
    triangle: trace() gets stuck there from both sides, with the same direction towards T. The path through T, and T"""
    E=[trace(f,P0,s,0.01) for s in (1,-1)]
    if any(st!='stuck' for _,st in E): return None
    A=[]
    for p,_ in E:
        q=p[-1]; z=q[:,0]+1j*q[:,1]; lab=[int(np.argmax(abs(z-x)<1e-3)) for x in z]; L=sorted(set(lab))
        if len(L)!=3: return None
        u=(z[L[2]]-z[L[0]])/(z[L[1]]-z[L[0]]); w=np.exp(1j*np.pi/3*np.sign(u.imag))
        if abs(u-w)>1e-2: return None
        T=np.array([(0,1,w)[L.index(x)] for x in lab]); A.append((lab,w,norm(np.stack([T.real,T.imag],1))))
    if A[0][0]!=A[1][0] or A[0][1]!=A[1][1]: return None
    T=A[0][2]; far=lambda p:[q for q in p if np.linalg.norm(rot(q,T)-T)>2e-3]; a,b=far(E[0][0]),far(E[1][0])
    # T + r u + r^1.5 c: the direction towards T, extrapolated from two samples on each side, must be the same
    def ray(p):
        D=[rot(q,T)-T for q in p]; r=[np.linalg.norm(x) for x in D]; i=len(p)-1; j=max(k for k in range(i) if r[k]>3*r[i])
        x,y=D[i]/r[i],D[j]/r[j]; return x-(y-x)*r[i]**.5/(r[j]**.5-r[i]**.5)
    if np.linalg.norm(ray(a)-ray(b))>0.05: return None
    z=turn(T,a[-1]); T=spin(T,z); z=turn(b[-1],T); return a+[T]+[spin(q,z) for q in b[::-1]],T      # one turned onto the other
def trapezoid(f,P0):
    """the pattern of (6,7) card 2305: points 0, 1, -1, 2 on a line and (1.5,h), (-1.5,h). The equations have rank one too low all
    along this curve, so trace() cannot follow it. h = tan t goes round through infinity, the state T. The path, and T"""
    X=lambda t:norm(np.array([[0,0],[1,0],[-1,0],[2,0],[1.5,0],[-1.5,0]])*math.cos(t)+np.array([[0,0]]*4+[[0,1]]*2)*math.sin(t))
    if f.n!=6 or len(f.rep)!=7 or f.res(X(1.))>1e-12: return None
    a,b=P0[1]-P0[0],P0[4]-P0[0]; t=math.atan((a[0]*b[1]-a[1]*b[0])/(a@a))%math.pi
    if np.linalg.norm(rot(X(t),P0)-P0)>1e-5: return None
    T=X(math.pi/2); T[:4]=T[:4].mean(0); T[4:]=T[4:].mean(0); end=math.pi/2 if t<math.pi/2 else 3*math.pi/2
    return [X(x) for x in np.linspace(t,end,400)[:-1]]+[T if end<2 else -T]+[X(x) for x in np.linspace(end,t+math.pi,400)[1:]],T if end<2 else -T
def touching(f,P0):
    """the patterns of (5,5) card 393 and (6,6) card 44470. Their curve touches, at a state where the points sit in two places, a curve
    of sets with merged points, and trace() can leave along that one. Formulas, t from 0 to 2 pi; the size is chosen so that nothing
    goes to infinity. The path, and its states with merged points"""
    s,c=math.sin,math.cos; x=lambda t:2*c(2*t)-1; y=lambda t:2*s(2*t)
    F=[(5,5,lambda t:s(t/2)*np.array([[-1,0],[1,0],[x(t),y(t)],[0,0],[0,-4*s(t)]])+c(t/2)*np.array([[0,0]]*3+[[0,1]]*2)),
       (6,6,lambda t:c(t/2)*np.array([[-1,0],[1,0],[-x(t),y(t)],[x(t),y(t)],[0,4*s(t)],[0,0]])-s(t/2)*np.array([[0,0]]*4+[[0,1]]*2))]
    for n,d,X in F:
        if f.n!=n or len(f.rep)!=d or f.res(norm(X(1.)))>1e-12: continue
        off=lambda t:np.linalg.norm(rot(norm(X(t)),P0)-P0); t=min(np.linspace(0,2*math.pi,2001),key=off); w=2e-3
        for _ in range(50): t=min((t-w,t-w/3,t,t+w/3,t+w),key=off); w/=1.7
        if off(t)>1e-5: continue
        z=turn(norm(X(t)),P0); p=[spin(norm(X(u)),z) for u in np.linspace(t,t+2*math.pi,1500)]; G=mergers(f,p)
        if len(G)==6 and all(good(f,p,G,True)): return p,G,0
def special(f,P0):
    """the two kinds of curves that trace() cannot follow round"""
    for way in (trapezoid,cusp):
        r=way(f,P0)
        if r:
            p,T=r; i=min(range(len(p)),key=lambda i:np.linalg.norm(p[i]-T)); G=sorted([g for g in mergers(f,p) if abs(g[0]-i)>3]+[(i,p[i])],key=lambda g:g[0])
            if all(good(f,p,G,True)): return p,G,0
def length(p): return float(sum(np.linalg.norm(a-b) for a,b in zip(p,p[1:])))
def curve(f,P0):
    """one-parameter family: (path, mergers, there and back?)"""
    part=touching(f,P0)
    if part: return part
    for h in (0.02,0.013,0.031):
        for s in (1,-1):
            p,st=trace(f,P0,s,h); G=mergers(f,p); ok=good(f,p,G,st=='closed')
            if st=='closed' and all(ok): return p,G,0
            m=0                                                             # the valid stretches from the drawing on
            while m<len(ok) and ok[m]: m+=1
            if st=='closed' or m<2: continue
            m=min(m,5); a=G[m-2][0]; b=G[m-1][0] if m<=len(G) else len(p)-1
            D=[f.d2(q).min() for q in p[a:b+1]]; e=a+int(np.argmax(D))      # end where the points are farthest apart
            if e-a>4 and (part is None or m>len(part[1])+1): part=(p[:e+1],G[:m-1],1)
    return special(f,P0) or part
def slices(f,P0,dim):
    """family with more parameters: a closed curve in it through 1 to 4 mergers, not too long"""
    rg=random.Random(1); D=f.d2(P0); got=[]; t=time.time(); k=len(f.rep); R=[f.rep.index(r) for r in f.rep]
    def attempt(rows,limit):
        f.A=np.vstack([f.A0,rows]) if len(rows) else f.A0; p,st=trace(f,P0,1,Lmax=12,tmax=3); G=mergers(f,p) if st=='closed' else []
        if G and all(good(f,p,G,True)): got.append((abs(length(p)-5)+max(0,len(G)-4),len(got),p,G,0))
        return len(got)>=limit
    pairs=list(itertools.combinations(R,2)); ch=list(itertools.combinations(pairs,dim-1)) if dim<4 else [tuple(rg.sample(pairs,dim-1)) for _ in range(40)]; rg.shuffle(ch)
    for c in ch[:30]:
        rows=[]
        for x,y in c: r=np.zeros(f.m); r[f.rep[x]]=D[f.rep[y]]; r[f.rep[y]]=-D[f.rep[x]]; rows.append(r/abs(r).max())
        if attempt(rows,5) or time.time()-t>8: break
    if not got:
        nr=np.random.default_rng(1); pr=list(zip(f.I.tolist(),f.J.tolist())); t=time.time()
        for _ in range(60):
            f.A=f.A0; M=f.fix(P0+nr.normal(size=P0.shape)*0.1,pair=rg.choice(pr))
            if M is None or np.sum(f.d2(M)<1e-9)>2*f.n//2: continue
            B=np.zeros((2,k)); B[0]=D[f.rep]; B[1]=f.d2(M)[f.rep]; N=np.linalg.svd(B)[2][2:]
            if len(N)<dim-1: continue
            C=np.linalg.qr(nr.normal(size=(len(N),dim-1)))[0].T@N; rows=np.zeros((dim-1,f.m)); rows[:,f.rep]=C
            if attempt(rows,2) or time.time()-t>10: break
    f.A=f.A0
    return min(got)[2:] if got else None
# ---- drawing
E12=12
def width(P,I,J): return (((P[I]-P[J])**2).sum(1)**(E12/2)).sum()**(1/E12)              # a smooth stand-in for the diameter
def middle(P):                                                                          # ... and for the middle of the bounding box
    c=(P.max(0)+P.min(0))/2; s=np.ptp(P,axis=0).max()
    for _ in range(30): u=(P-c)/s; c=c+s*(u**(E12-1)).sum(0)/np.maximum(1e-9,(E12-1)*(u**(E12-2)).sum(0))
    return c
def spline(K,x):
    """the page's interpolation (glide() in the template): cubic, tangents from the neighbouring frames, chord lengths as times"""
    K=np.asarray(K); T=np.concatenate([[0],np.cumsum(np.maximum(1e-9,np.sqrt(((K[1:]-K[:-1])**2).sum((1,2)))))]); N=len(K); i=min(int(x),N-2); e=x-i
    def tan(j): a,b=max(0,j-1),min(N-1,j+1); return (K[b]-K[a])/(T[b]-T[a])
    h=T[i+1]-T[i]; return (2*e**3-3*e*e+1)*K[i]+(e**3-2*e*e+e)*h*tan(i)+(3*e*e-2*e**3)*K[i+1]+(e**3-e*e)*h*tan(i+1)
CH=[chr(c) for c in range(35,127) if c!=92]; B=len(CH)                                  # 91 characters that JSON leaves alone
def enc(v): q=round((v+1)/2*(B*B-1)); assert 0<=q<B*B,v; return CH[q//B]+CH[q%B]
def dec(s): return (CH.index(s[0])*B+CH.index(s[1]))/(B*B-1)*2-1
def frames(f,P0,p,G,back):
    """the path in the card's own frame: evenly spaced sets on every stretch between mergers, dense enough for spline()"""
    p=[q for q in p]; cuts=[]
    for i,q in reversed(G):                                                 # put the merged states in, in place of samples next to them
        if q is p[i]: cuts=[i]+cuts; continue                               # already there: special()
        q=rot(q,p[i]); near=[j for j in range(max(1,i-3),min(len(p)-1,i+4)) if np.linalg.norm(rot(p[j],q)-q)<2e-3]
        t=(p[min(i+1,len(p)-1)]-p[i-1]).ravel(); c=[((rot(p[j],q)-q).ravel()@t,j) for j in range(max(0,i-3),min(len(p),i+4)) if j not in near]
        lo=max(j for s,j in c if s<0); hi=min(j for s,j in c if s>0); assert lo<hi; p[lo+1:hi]=[q]; cuts=[lo+1]+[x-(hi-lo-2) for x in cuts]
    for i in range(1,len(p)): p[i]=rot(p[i],p[i-1])
    S=np.concatenate([[0],np.cumsum([np.linalg.norm(a-b) for a,b in zip(p,p[1:])])])
    if not back:                                                            # a closed path comes back turned: spread the turn evenly
        phi=np.angle(turn(p[-1],p[0])); p=[spin(q,np.exp(1j*phi*s/S[-1])) for q,s in zip(p,S)]
    w0=width(P0,f.I,f.J); c0=middle(P0); X=np.array([(lambda q:q-middle(q)+c0)(q*w0/width(q,f.I,f.J)) for q in p])
    X=np.array([X[0]+0*X[0]]+list(X[1:])); assert np.abs(X[0]-P0).max()<1e-4*w0,np.abs(X[0]-P0).max()
    S=np.concatenate([[0],np.cumsum(np.sqrt(((X[1:]-X[:-1])**2).sum((1,2))))]); at=lambda s:np.array([np.interp(s,S,X[:,i,c]) for i in range(f.n) for c in (0,1)]).reshape(f.n,2)
    st=[0]+cuts+[len(X)-1]; num=[max(3,math.ceil((S[b]-S[a])/(0.2*w0))) for a,b in zip(st,st[1:])]
    for _ in range(6):                                                      # refine the stretches where the interpolation is off by > 0.4 %
        sk=[0.]; g=[]
        for a,b,m in zip(st,st[1:],num): sk+=list(np.linspace(S[a],S[b],m+1)[1:]); g.append(len(sk)-1)
        K=[X[a] if a is not None else at(s) for s,a in ((s,next((c for c in st if abs(S[c]-s)<1e-12),None)) for s in sk)]; bad=set()
        for i in range(len(K)-1):
            if max(np.abs(spline(K,i+e)-at(sk[i]+z*(sk[i+1]-sk[i]))).max() for e,z in ((.5,.5),(.25,.25),(.75,.75)))>0.004*w0: bad.add(next(j for j,x in enumerate(g) if i<x))
        if not bad: break
        num=[m*3//2+1 if j in bad else m for j,m in enumerate(num)]
    return K,g[:-1],len(bad)
def job(kv):
    k,v=kv; f=Fam(v['n'],v['cls']); P0=np.array(v['P']); P=f.fix(P0); out=curve(f,P) if v['dim']==1 else slices(f,P,v['dim'])
    if not out: return k,None,'no motion'
    p,G,back=out; L=length(p); K,g,bad=frames(f,P0,p,G,back)
    c=middle(P0); w=0.55*width(P0,f.I,f.J); hw=max(w,max(np.abs(q-c).max() for q in K)*1.001)
    s=''.join(enc(x) for q in K for x in ((q-c)/hw).ravel()); c=[round(float(x),5) for x in c]+[round(float(hw),5)]
    # check what the page will play: decoded frames keep the pattern, and points coincide exactly in the frames g
    Q=(np.array([dec(s[i:i+2]) for i in range(0,len(s),2)])*c[2]).reshape(-1,f.n,2); w=width(P0,f.I,f.J)
    for i,q in enumerate(Q):
        d=np.sqrt(f.d2(q)); r=[np.ptp(d[np.array(v['cls'])==z]) for z in set(v['cls'])]; assert max(r)<2e-3*w,(k,i,max(r)/w); assert (d.min()==0)==(i in g),(k,i,d.min()/w)
    e=dict(f=s,g=g,t=round(min(16,max(4 if not back else 3,L/0.65)),1),c=c)
    if back: e['r']=1
    return k,e,f'mergers {len(g)} length {L:.1f} frames {len(K)}'+(' there and back' if back else '')+(f' COARSE {bad}' if bad else '')
if __name__=='__main__':
    D=datautil.load(os.path.join(FD,'data','applet_data.json'))['cats']; cells=sys.argv[1:] or list(D)
    J={f'{c},{i+1}':dict(dim=it['dim'],cls=it['cls'],n=it['n']) for c in cells for i,it in enumerate(D[c]['items']) if it.get('dim')}
    L=json.loads(subprocess.run(['node',os.path.join(FD,'collinear','loops.js'),json.dumps([list(map(int,k.split(','))) for k in J])],check=True,capture_output=True,text=True).stdout)
    for k in J: J[k]['P']=L[k][0]
    F=os.path.join(FD,'data','merge.json'); M=json.load(open(F)) if os.path.exists(F) else {}
    R={}
    with Pool() as pool:
        for k,e,msg in pool.imap_unordered(job,sorted(J.items(),key=lambda x:-x[1]['dim'])): R[k]=e; print(k,'dim',J[k]['dim'],msg,flush=True)
    for c in cells:
        ch={}; M.pop(c,None)
        for k in sorted((k for k in R if R[k] and k.rsplit(',',1)[0]==c),key=lambda k:int(k.split(',')[2])):
            num=int(k.split(',')[2]); ch.setdefault(num//100,{})[str(num)]=R[k]; M.setdefault(c,{})[str(num)]=len(R[k]['g'])
        d=os.path.join(FD,'data','merge',c.replace(',','_')); old=set(os.listdir(d)) if os.path.isdir(d) else set()
        for q,x in ch.items(): os.makedirs(d,exist_ok=True); json.dump(x,open(os.path.join(d,f'{q}.json'),'w'),separators=(',',':')); old.discard(f'{q}.json')
        for o in old: os.remove(os.path.join(d,o))
    M=dict(sorted(M.items(),key=lambda x:list(map(int,x[0].split(','))))); json.dump(M,open(F,'w'),separators=(',',':'))
    print(len(R),'families,',sum(e is not None for e in R.values()),'with a motion')
