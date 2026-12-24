"""Find algebraic certificates for the rigid six-point seven-distance sets of the table that were first certified by the
Newton-Kantorovich theorem (their catalog has decimals only).

    python3 find.py                    all of them -> certificates.jsonl.gz
    python3 find.py 1349 1585 ...      these cards -> five.json-style list on standard output

Needs python-flint, sympy, mpmath and the program msolve (pip install passagemath-msolve; or set MSOLVE).
Nothing here has to be trusted: verify.py checks every certificate from scratch, with the standard library only.

Method.  Put p0 = (0,0), p1 = (1,0), p_i = (x_i, u_i s), s^2 = w, u_b = 1 for one point p_b off the line p0p1.  The eight
equal-distance equations are polynomials in the eight unknowns x_i, u_i, w.  msolve (Groebner bases) eliminates to one
polynomial for one unknown (or a linear form), with the others as rational functions of it; when the pattern also has
flexible or degenerate solutions, w, the distances and then their differences are made invertible first.  The factor
over Q that vanishes at the card's decimals defines K = Q(x_i, u_i, w).  Then the generator with the smallest
polynomial is chosen among the coordinates, squared distances and their inverses, and everything is rewritten in it."""
import json,itertools,mpmath as mp,subprocess,re,os,time,sys
E=list(itertools.combinations(range(6),2))
HERE=os.path.dirname(os.path.abspath(__file__)); CAT=os.path.join(HERE,'..','..','data','catalogs','6_7.json')
def items():
    L=json.load(open(CAT)); return {i+1:it for i,it in enumerate(L) if 'random distance pattern' in it['label']}
def eqs(cls):
    f={};Q=[]
    for e,c in zip(E,cls):
        if c in f: Q.append((f[c],e))
        else: f[c]=e
    return Q
def refine(it,dps):
    mp.mp.dps=dps+20
    x=[mp.mpf(a) for p in it['coords'][2:] for a in p]; Q=eqs(it['cls'])
    k=0
    while True:
        P=[(mp.mpf(0),mp.mpf(0)),(mp.mpf(1),mp.mpf(0))]+[(x[2*i],x[2*i+1]) for i in range(4)]
        F=[];J=[]
        for e1,e2 in Q:
            r=[mp.mpf(0)]*8;v=0
            for (p,q),s in ((e1,1),(e2,-1)):
                dx=P[p][0]-P[q][0];dy=P[p][1]-P[q][1];v+=s*(dx*dx+dy*dy)
                for a,t in((p,1),(q,-1)):
                    if a>1:r[2*a-4]+=2*s*t*dx;r[2*a-3]+=2*s*t*dy
            F.append(v);J.append(r)
        d=mp.lu_solve(mp.matrix(J),mp.matrix(F)); x=[a-b for a,b in zip(x,d)]
        k+=1
        if max(abs(a) for a in d)<mp.mpf(10)**(-dps//2-5): 
            return [(mp.mpf(0),mp.mpf(0)),(mp.mpf(1),mp.mpf(0))]+[(x[2*i],x[2*i+1]) for i in range(4)]
        assert k<30
def system(it,base=None):
    """invariant unknowns: x_i, u_i=y_i/y_b, w=y_b^2"""
    P=[(float(a),float(b)) for a,b in it['coords']]
    b=base or max(range(2,6),key=lambda i:abs(P[i][1]))
    X={0:'0',1:'1'};U={0:'0',1:'0',b:'1'};V=[]
    for i in range(2,6): X[i]=f'x{i}';V.append(X[i])
    for i in range(2,6):
        if i!=b:U[i]=f'u{i}';V.append(U[i])
    V.append('w'); return b,X,U,V
import sympy as sp,flint,tempfile
from multiprocessing import Pool
def find_msolve():
    if os.environ.get('MSOLVE'): return os.environ['MSOLVE']
    import shutil,sysconfig,site
    if shutil.which('msolve'): return shutil.which('msolve')
    for d in site.getsitepackages()+[site.getusersitepackages()]:
        f=os.path.join(d,'sage_wheels','bin','msolve')
        if os.path.exists(f): return f
    sys.exit('msolve not found: pip install passagemath-msolve, or set MSOLVE')
MS=find_msolve()
I=items()
def build(it,lvl):
    b,X,U,V=system(it);S={v:sp.Symbol(v) for v in V}
    g=lambda s:S[s] if s in S else sp.Integer(s)
    d=lambda e:(g(X[e[0]])-g(X[e[1]]))**2+(g(U[e[0]])-g(U[e[1]]))**2*S['w']
    pol=[sp.expand(d(a)-d(c)) for a,c in eqs(it['cls'])]
    T=[];
    def inv(f):
        t=sp.Symbol(f't{len(T)}');T.append(str(t));pol.append(sp.expand(t*f)-1)
    first={}
    for e,c in zip(E,it['cls']): first.setdefault(c,e)
    inv(S['w'])
    if lvl>=1:
        for c,e in first.items():
            if e!=(0,1): inv(d(e))
    if lvl>=2:
        for c1,c2 in itertools.combinations(first,2): inv(d(first[c1])-d(first[c2]))
    return b,X,U,T+V,pol
def msolve(VV,pol,T,P='2',char=0):
    with tempfile.TemporaryDirectory() as D:
        open(D+'/i','w').write(','.join(VV)+f'\n{char}\n'+',\n'.join(str(p).replace('**','^').replace(' ','') for p in pol)+'\n')
        try: subprocess.run([MS,'-f',D+'/i','-o',D+'/o','-P',P],capture_output=True,timeout=T)
        except subprocess.TimeoutExpired: return None
        s=open(D+'/o').read()
    return json.loads(s.strip().rstrip(':').replace("'",'"'))
def go(num,T=20):
    it=I[num];t=time.time()
    for lvl in (0,1,2):
        b,X,U,VV,pol=build(it,lvl)
        try:R=msolve(VV,pol,T)
        except Exception as e: R=repr(e)
        if R is None: return dict(num=num,lvl=lvl,st='timeout')
        if isinstance(R,str): return dict(num=num,lvl=lvl,st=R[:200])
        if R[0]==0: break
    else: return dict(num=num,lvl=2,st='posdim')
    _,nv,D,vs,form,par=R[1]
    w=par[1][0][1]
    mp.mp.dps=60;Pt=refine(it,60);yb=Pt[b][1]
    val={v:mp.mpf(0) for v in vs}
    for i in range(2,6): val[f'x{i}']=Pt[i][0];val[f'u{i}']=Pt[i][1]/yb
    val['w']=yb**2
    dd=lambda e:(Pt[e[0]][0]-Pt[e[1]][0])**2+(Pt[e[0]][1]-Pt[e[1]][1])**2
    first={}
    for e,c in zip(E,it['cls']): first.setdefault(c,e)
    tv=[yb**2]+([dd(e) for c,e in first.items() if e!=(0,1)] if lvl>=1 else [])+([dd(first[a])-dd(first[b2]) for a,b2 in itertools.combinations(first,2)] if lvl>=2 else [])
    for i,x in enumerate(tv): val[f't{i}']=1/x
    form=form if form else [0]*(len(vs)-1)+[1]
    usest=any(c and v.startswith('t') for c,v in zip(form,vs)) 
    th=sum(c*val[v] for c,v in zip(form,vs) if v in val)
    if 'A' in vs: th=-th
    fac=flint.fmpz_poly(w).factor()[1];best=None
    for f,e in fac:
        co=[int(c) for c in f.coeffs()]
        dv=sum(i*c*th**(i-1) for i,c in enumerate(co) if i);r=abs(sum(c*th**i for i,c in enumerate(co)))/max(abs(dv),mp.mpf(10)**-30)
        if best is None or r<best[0]: best=(r,co,e)
    return dict(num=num,lvl=lvl,st='ok',ideal=D,wdeg=len(w)-1,form=dict((v,c) for v,c in zip(vs,form) if c),usest=usest,deg=len(best[1])-1,mult=best[2],f=best[1],H=max(len(str(abs(c))) for c in best[1]),err=float(best[0]),facs=sorted((g.degree() for g,e in fac),reverse=True),sec=round(time.time()-t,2),disp=len({x for x in it['cls']}))
from fractions import Fraction as Fr
import flint
Q=flint.fmpq_poly
def qp(co): return Q([flint.fmpq(c.numerator,c.denominator) if isinstance(c,Fr) else flint.fmpq(c) for c in co])
def ev(p,th): 
    r=mp.mpf(0)
    for c in reversed(p.coeffs()): r=r*th+mp.mpf(int(c.p))/int(c.q)
    return r
def inv(a,f):
    g,s,t=a.xgcd(f); assert g.degree()==0; return s/g[0]
def field(num,R0=None):
    """f irreducible, theta (mp), and dict of coordinates x_i,u_i,w as polynomials mod f"""
    r=go(num); it=I[num]; assert r['st']=='ok'
    b,X,U,VV,pol=build(it,r['lvl']); R=msolve(VV,pol,60); _,nv,D,vs,form,par=R[1]
    w=qp(par[1][0][1]); wp=w.derivative(); f=qp(r['f']); wi=inv(wp%f,f)
    mp.mp.dps=60; Pt=refine(it,60); yb=Pt[b][1]
    val={f'x{i}':Pt[i][0] for i in range(2,6)}|{f'u{i}':Pt[i][1]/yb for i in range(2,6)}|{'w':yb**2}
    ps=par[1][2]; out={}
    names=vs if len(ps)==len(vs) else vs[:-1]
    # recover theta by polishing the best real root
    rr=[z for z,m in flint.fmpz_poly(r['f']).complex_roots()]
    best=None
    for (v,p) in zip(names,ps):
        if v not in val or v==f'u{b}': continue
        out[v]=(-(qp(p[0][1])*wi)/flint.fmpq(p[1]))%f
    for v in val:
        if v not in out and v!=f'u{b}':
            assert v==vs[-1],(v,vs,form); out[v]=Q([0,1])%f
    flint.ctx.dps=80
    for z in rr:
        if abs(float(z.imag.mid()))>1e-20: continue
        th=mp.mpf(z.real.mid().str(70,radius=False))
        e=max(abs(ev(p,th)-val[v]) for v,p in out.items())
        if best is None or e<best[0]: best=(e,th)
    return dict(num=num,b=b,f=f,theta=best[1],err=best[0],co=out,ideal=r['ideal'],it=it,lvl=r['lvl'])
def coords(F):
    b=F['b'];x=[Q([0]),Q([1])]+[F['co'][f'x{i}'] for i in range(2,6)]
    u=[Q([0]),Q([0])]+[Q([1]) if i==b else F['co'][f'u{i}'] for i in range(2,6)]
    return x,u,F['co']['w']
def det(M,f):
    M=[r[:] for r in M];n=len(M);d=Q([1])
    for k in range(n):
        p=next((i for i in range(k,n) if M[i][k]!=0),None)
        if p is None: return Q([0])
        if p!=k: M[k],M[p]=M[p],M[k];d=-d
        d=d*M[k][k]%f;iv=inv(M[k][k],f)
        for i in range(k+1,n):
            if M[i][k]!=0:
                c=M[i][k]*iv%f; M[i]=[(a-c*z)%f for a,z in zip(M[i],M[k])]
    return d
def verify(F):
    f=F['f'];x,u,w=coords(F);cls=F['it']['cls']
    assert len(flint.fmpz_poly([int(c) for c in (f*f.denom()).coeffs()]).factor()[1])==1
    d={e:((x[e[0]]-x[e[1]])**2+(u[e[0]]-u[e[1]])**2*w)%f for e in E}
    val={}
    for e,c in zip(E,cls): assert val.setdefault(c,d[e])==d[e],'eq'
    vs=list(val.values());assert all(a!=z for a,z in itertools.combinations(vs,2)) and all(v!=0 for v in vs),'distinct'
    J=[]
    for e1,e2 in eqs(cls):
        r=[Q([0])]*8
        for (p,q),s in((e1,1),(e2,-1)):
            for a,z,t in((p,q,1),(q,p,-1)):
                if a>1: r[2*a-4]+=s*(x[a]-x[z]);r[2*a-3]+=s*(u[a]-u[z])
        J.append(r)
    D=det(J,f);assert D!=0,'singular'
    assert ev(w,F['theta'])>0
    return val,D
def lift_square(w,f):
    '''is w a square in K=Q[x]/f?  charpoly P(X) of w*c^2 irreducible => square iff P(X^2) reducible'''
    n=f.degree()
    for c in (Q([1]),Q([0,1]),Q([1,1]),Q([2,-1,3]),Q([5,2,1,1])):
        v=w*c*c%f; M=[];p=Q([1])
        for i in range(n): M.append([p[j] if j<=p.degree() else 0 for j in range(n)]);p=p*v%f
        A=flint.fmpq_mat(M)
        if A.rank()<n: continue
        s=A.transpose().solve(flint.fmpq_mat([[p[j]] for j in range(n)]))
        P=Q([-s[i,0] for i in range(n)]+[1]); P2=Q([z for i in range(n+1) for z in (P[i],0)][:-1])
        return len(flint.fmpz_poly([int(z) for z in (P2*P2.denom()).coeffs()]).factor()[1])>1
    raise ValueError
import collections
def powmat(v,f):
    n=f.degree();M=[];p=Q([1])
    for i in range(n+1): M.append([p[j] for j in range(n)]);p=p*v%f
    return M
def minpoly_full(v,f):
    """minimal polynomial (primitive integer) of v if it generates K, and the matrix of its powers"""
    n=f.degree();M=powmat(v,f);A=flint.fmpq_mat(M[:n])
    if A.rank()<n: return None
    s=A.transpose().solve(flint.fmpq_mat([[c] for c in M[n]]))
    P=Q([-s[i,0] for i in range(n)]+[1]);P=flint.fmpz_poly([int(c) for c in (P*P.denom()).coeffs()])
    P=P/P.content() if hasattr(P,'content') else P
    return P,A
def hgt(P): return max(len(str(abs(int(c)))) for c in P.coeffs())
def special1860():
    it=I[1860];f=Q([-105,0,1]);s=Q([0,1]);r=lambda a,b:flint.fmpq(a,b)
    co=dict(x2=Q([r(1,4)]),x3=Q([r(17,16),r(1,16)]),x4=Q([r(1,2)]),x5=Q([r(3,4)]),u3=Q([r(-1,4),r(1,28)]),u4=Q([0]),u5=Q([-1]),w=Q([r(7,16)]))
    mp.mp.dps=60
    return dict(num=1860,b=2,f=f,theta=mp.sqrt(105),err=0,co=co,ideal=None,it=it,lvl=None)
def make(num):
    F=special1860() if num==1860 else field(num);verify(F)
    f=F['f'];n=f.degree();x,u,w=coords(F);it=F['it'];b=F['b']
    d={}
    for e,c in zip(E,it['cls']): d.setdefault(c,(e,((x[e[0]]-x[e[1]])**2+(u[e[0]]-u[e[1]])**2*w)%f))
    cand=[(f'x{i}',x[i]) for i in range(2,6)]+[('w',w)]+[(f'u{i}',u[i]) for i in range(2,6) if i!=b]+[('|P%d P%d|^2'%e,v) for e,v in d.values()]
    cand+=[('1/('+a+')',inv(v,f)) for a,v in cand if v!=0]
    if num==1860: cand=[('16*x3-17',Q([0,1]))]
    best=None
    for a,v in cand:
        r=minpoly_full(v,f)
        if r and (best is None or hgt(r[0])<hgt(best[2][0])): best=(a,v,r)
    name,v,(P,A)=best; Pq=Q([int(c) for c in P.coeffs()]);dP=Pq.derivative();T=A.transpose()
    def conv(z): # z(theta) -> polynomial in beta, times P'(beta)
        s=T.solve(flint.fmpq_mat([[z[j]] for j in range(n)]));q=Q([s[i,0] for i in range(n)])*dP%Pq
        D=q.denom();return [int(D)]+[int(c) for c in (q*D).coeffs()]
    beta=mp.mpf(0)
    B=v; bv=ev(B,F['theta'])
    # polish beta to 60 digits
    mp.mp.dps=120
    co=[int(c) for c in P.coeffs()]
    bv=mp.mpf(bv)
    for _ in range(8): bv-=mp.polyval(co[::-1],bv)/mp.polyval([i*c for i,c in enumerate(co)][:0:-1],bv)
    k=int(mp.floor(bv*mp.mpf(10)**80));
    if n==1: iso=[f'{-co[0]}/{co[1]}']*2
    else: iso=[f'{k-1}/{10**80}',f'{k+2}/{10**80}']
    # irreducible residue: p and an irreducible factor h of P mod p; inert p if one exists
    S=collections.Counter();inert=None;ws=None;pf=[]
    cw=conv(w)
    for p in range(5,20000 if n>20 else 6000):
        if not sp.isprime(p) or co[-1]%p==0 or cw[0]%p==0: continue
        N=flint.nmod_poly
        fl=N(co,p).factor()[1]
        if any(e>1 for _,e in fl): continue
        S[tuple(sorted(h.degree() for h,_ in fl))]+=1
        if inert is None and len(fl)==1: inert=p
        if ws is None:
            for h,_ in fl:
                W=N(cw[1:],p)%h; Dp=N([i*c for i,c in enumerate(co)][1:],p)%h
                z=W*Dp*N([cw[0]],p)%h  # W/(D P') ~ W*D*P' up to squares
                if z==0: continue
                q=(p**h.degree()-1)//2;r=N([1],p);a=z
                while q:
                    if q&1:r=r*a%h
                    a=a*a%h;q>>=1
                if r!=N([1],p): ws=(p,[int(c) for c in h.coeffs()]);break
    sq=lift_square(w,f); assert not(sq and ws),(sq,ws)
    root=None
    if sq:
        # sqrt(w): v = w c^2 generates K, chi(X^2) = +-g(X)g(-X), g(s) = A(s^2) + s B(s^2) = 0, so s = -A(v)/B(v)
        wv=(Q([flint.fmpq(c,cw[0]) for c in cw[1:]])*inv(dP%Pq,Pq))%Pq if n>1 else Q([flint.fmpq(cw[1],cw[0])])*inv(dP,Q([0,1]))
        r=None
        for c in (Q([1]),Q([0,1]),Q([1,1]),Q([2,-1,3]),Q([5,2,1,1])):
            v2=wv*c*c%Pq;mm=minpoly_full(v2,Pq)
            if not mm: continue
            co2=[int(a) for a in mm[0].coeffs()]
            g=flint.fmpz_poly([z for a in co2 for z in (a,0)][:-1]).factor()[1][0][0];gc=[int(a) for a in g.coeffs()]
            sub=lambda L:sum((Q([a])*pw for a,pw in zip(L,pows)),Q([0]))%Pq
            pows=[Q([1])]
            for _ in range(n): pows.append(pows[-1]*v2%Pq)
            r=-sub(gc[0::2])*inv(sub(gc[1::2]),Pq)*inv(c%Pq,Pq)%Pq;break
        assert (r*r-wv)%Pq==0
        root=r*dP%Pq;D=root.denom();root=[int(D)]+[int(c) for c in (root*D).coeffs()]
    tr=[p for p in S if p.count(2)==1 and all(q%2 for q in p if q!=2)]
    two=(1,n-1) in S or (n>2 and sp.isprime(n) and (n,) in S)
    Sn=(n==1) or (n==2) or bool(two and tr)
    cert=dict(card=num,classes=it['cls'],coords=it['coords'],b=b,generator=name,poly=co,interval=iso,inert_prime=inert,
      x={str(i):conv(x[i]) for i in range(2,6)},u={str(i):conv(u[i]) for i in range(2,6)},w=cw,
      w_nonsquare=ws,sqrt_w=root,degree_K=n,degree_L=n if sq else 2*n,galois_K='S_%d'%n if Sn else None,
      cycle_types=sorted(map(list,S)) if not Sn else [list(p) for p in ([(1,n-1)] if (1,n-1) in S else [(n,)])+tr[:1]] if n>2 else [],ideal_degree=F['ideal'])
    return cert
def safe(n):
    try: return make(n)
    except Exception as e:
        import traceback;return n,traceback.format_exc()

if __name__=='__main__':
    nums=[int(a) for a in sys.argv[1:]]
    with Pool() as p:
        C=[]
        for c in p.imap(safe,nums or sorted(I)):
            if isinstance(c,tuple): print('card %d failed:\n%s'%c,file=sys.stderr); continue
            C.append(c)
    if nums: print('[\n'+',\n'.join(json.dumps(c) for c in C)+'\n]')
    else:
        import gzip
        with open(os.path.join(HERE,'certificates.jsonl.gz'),'wb') as o, gzip.GzipFile(fileobj=o,mode='wb',mtime=0,filename='') as z:
            z.write(''.join(json.dumps(c,separators=(',',':'))+'\n' for c in C).encode())
        print(len(C),'certificates written')
