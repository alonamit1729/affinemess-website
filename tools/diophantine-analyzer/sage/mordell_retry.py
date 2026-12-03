# Retry curves where mwrank and ellrank did not settle the rank: use the analytic rank (Gross-Zagier-Kolyvagin makes
# analytic rank 0 or 1 equal to the rank), a Heegner point for rank 1, and ellrank with more effort otherwise.
import sys, json, os, time
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from cysignals.alarm import alarm, AlarmInterrupt, cancel_alarm
CAP = int(os.environ.get('CAP', '60')); NP = int(os.environ.get('NP', '1')); PART = int(os.environ.get('PART', '0'))
src, out = sys.argv[1], sys.argv[2]
only = int(sys.argv[3]) if len(sys.argv) > 3 else None
done = set()
if os.path.exists(out):
    for line in open(out):
        try: done.add(json.loads(line)['k'])
        except Exception: pass
ks = []
for f in src.split(','):
    for line in open(f):
        r = json.loads(line)
        if 'fail' in r and r['k'] not in done: ks.append(r['k'])
fo = open(out, 'a'); t0 = time.time()
for i, k in enumerate([only] if only is not None else sorted(set(ks), key=abs)):
    if only is None and i % NP != PART: continue
    E = EllipticCurve([0, 0, 0, 0, k]); rec = {'k': k}
    alarm(CAP)
    try:
        pe = pari(E); ar = int(pe.ellanalyticrank()[0])
        if ar == 0: B, method = [], 'analytic rank 0'
        elif ar == 1:
            l, h, _, Ps = pe.ellrank(3)
            if Ps: B = E.saturation([E(list(p)) for p in Ps])[0]; method = 'analytic rank 1 + ellrank point'
            else: P = E(list(pe.ellheegner())); B = E.saturation([P])[0]; method = 'analytic rank 1 + Heegner'
            if len(B) != 1: raise RuntimeError('rank-1 basis not found')
        else:
            l, h, _, Ps = pe.ellrank(4)
            if l != h or l != ar: raise RuntimeError(f'rank bounds {l}..{h}, analytic {ar}')
            B = E.saturation([E(list(p)) for p in Ps])[0]; method = 'pari ellrank(4)'
            if len(B) != ar: raise RuntimeError('basis size mismatch')
        ip = E.integral_points(mw_base=list(B))
        pts = sorted({(int(Q[0]), abs(int(Q[1]))) for Q in ip})
        for x, y in pts: assert y * y == x ** 3 + k
        rec.update({'p': [[x, y] for x, y in pts], 'r': len(B), 't': int(E.torsion_order()), 'm': method,
                    'g': [[str(G[0]), str(G[1])] for G in B], 'T': [[str(Q[0]), str(Q[1])] for Q in E.torsion_points() if Q[2] != 0]})
    except AlarmInterrupt:
        rec['fail'] = f'timeout {CAP}s'
    except Exception as e:
        rec['fail'] = repr(e)[:160]
    finally:
        cancel_alarm()
    fo.write(json.dumps(rec) + '\n'); fo.flush()
print('DONE retry', len(ks), int(time.time() - t0), flush=True)
