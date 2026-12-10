# Audit step 3 (2026-12-10): a second look at unsettled curves.
# (a) 27 | k: E_k is 3-isogenous to E_c with c = -k/27 (up to sixth powers). When E_c is a rank 1 row of the table, its
#     generator is carried over the isogeny; PARI ellrank seeded with that point must bound the rank by 1, the point is
#     saturated strictly (eclib, success flag required), then integral_points.
# (b) other curves that are not "generator not found": rational point search, then ellrank seeded with the points;
#     accepted only when the number of independent points equals the proven upper bound.
#   python3 mordell_unsettled_iso.py PART out.jsonl      (PART = 0..3; a few minutes)
import json,sys,time
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from sage.libs.eclib.all import mwrank_MordellWeil
from cysignals.alarm import alarm, AlarmInterrupt, cancel_alarm
from mordell_audit_common import load
rows, allfails = load(); part = int(sys.argv[1])
tab = rows
def strict_sat(E,pts):
    Em=E.minimal_model(); phi=E.isomorphism_to(Em); v=[]
    for P in pts:
        x,y=phi(P).xy(); d=x.denominator().lcm(y.denominator()); v.append([x*d,y*d,d])
    mw=mwrank_MordellWeil(Em.mwrank_curve(),False); mw.process(v,saturation_bound=0)
    ok,index,unsat=mw.saturate(max_prime=-1,min_prime=2)
    if not ok: raise RuntimeError('saturation not certified')
    psi=~phi
    return [psi(Em(P)) for P in mw.points()]
def iso_point(k):
    if k%27: return None
    c=-k//27; d=3
    # remove sixth powers from c
    for p in (2,3,5,7):
        while c%p**6==0: c//=p**6; d*=p
    src=tab.get(c)
    if not src or src['r']!=1 or src['m'] not in('mwrank','pari'): return None
    u,v=QQ(src['g'][0][0]),QQ(src['g'][0][1])
    k1=-27*k; X,Y=d*d*u,d**3*v; assert Y*Y==X**3+k1
    if X==0: return None
    X2,Y2=(X**3+4*k1)/X**2, Y*(X**3-8*k1)/X**3; assert Y2*Y2==X2**3-27*k1
    x,y=X2/9,Y2/27; assert y*y==x**3+k
    return [x,y],c
fails=sorted(allfails.items(),key=lambda t:(abs(t[0]),t[0]))
out=open(sys.argv[2],'w'); n=0
for k,why in fails:
    ip=iso_point(k); gnf=bool(ip)
    if not ip and 'generator not found' in why: continue
    n+=1
    if n%4!=part: continue
    E=EllipticCurve([0,0,0,0,k]); pe=pari(E); rec={'k':k}
    try:
        alarm(240)
        if gnf:
            P,c=ip; l,h,s,Ps=pe.ellrank(0,[P])
            if not(int(h)==1 and len(Ps)>=1): raise RuntimeError(f'rank bounds {l}..{h}')
            B=strict_sat(E,[E(P)]); method='3-isogeny generator'; rec['src']=c
        else:
            pts=[list(p) for p in pe.ellratpoints(2000)]
            for eff in (1,2,4):
                l,h,s,Ps=pe.ellrank(eff,pts)
                if int(h)==len(Ps): break
            if int(h)!=len(Ps): raise RuntimeError(f'rank bounds {l}..{h}, {len(Ps)} points')
            B=strict_sat(E,[E(list(p)) for p in Ps]) if len(Ps) else []
            if len(B)!=int(h): raise RuntimeError('basis size mismatch')
            method='pari'
        ipts=E.integral_points(mw_base=list(B))
        pts=sorted({(int(Q[0]),abs(int(Q[1]))) for Q in ipts})
        for x,y in pts: assert y*y==x**3+k
        rec.update({'p':[[x,y] for x,y in pts],'r':len(B),'t':int(E.torsion_order()),'m':method,
            'g':[[str(G[0]),str(G[1])] for G in B],'T':[[str(Q[0]),str(Q[1])] for Q in E.torsion_points() if Q[2]!=0]})
    except AlarmInterrupt: rec['fail']='timeout'
    except Exception as e: rec['fail']=repr(e)[:160]
    finally: cancel_alarm()
    out.write(json.dumps(rec)+'\n'); out.flush()
print('DONE',part)
