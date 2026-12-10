# Quick retry for a large range: like mordell_retry.py but with no Heegner-point construction (hopeless for a rank-1
# curve whose generator is huge) and a short cap, so that the pass over ~10^4 failed curves takes about an hour.
# Rank 0 and rank 1 are proved by the analytic rank (root number, L(1) or L'(1) nonzero; Gross-Zagier-Kolyvagin);
# rank >= 2 needs matching ellrank bounds. A curve that is still not settled stays a fail.
# AUDIT (2026-12-10): ellanalyticrank is numerical and E.saturation(...)[0] drops eclib's success flag, so the output
# of this script is not yet a proof. Run mordell_audit_rank.py and mordell_audit_saturation.py on the merged table,
# then mordell_audit_apply.py, which refuses any row without its certificate. See NOTES "Mordell table audit".
#   CAP=25 NP=4 PART=0 python3 mordell_retry_quick.py shard0.jsonl,shard1.jsonl out.jsonl
import sys, json, os, time
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from cysignals.alarm import alarm, AlarmInterrupt, cancel_alarm
CAP = int(os.environ.get('CAP', '25')); NP = int(os.environ.get('NP', '1')); PART = int(os.environ.get('PART', '0'))
src, out = sys.argv[1], sys.argv[2]
done = set()
if os.path.exists(out):
    for line in open(out):
        try: done.add(json.loads(line)['k'])
        except Exception: pass
ks = set()
for f in src.split(','):
    for line in open(f):
        try: r = json.loads(line)
        except Exception: continue
        if 'fail' in r and r['k'] not in done: ks.add(r['k'])
ks = [k for i, k in enumerate(sorted(ks, key=lambda k: (abs(k), k))) if i % NP == PART]
fo = open(out, 'a'); t0 = time.time(); n = 0
for k in ks:
    E = EllipticCurve([0, 0, 0, 0, k]); rec = {'k': k}
    try:
        alarm(CAP)
        pe = pari(E); ar = int(pe.ellanalyticrank()[0])
        if ar == 0: B, method = [], 'analytic rank 0'
        else:
            l, h, _, Ps = pe.ellrank(2)
            if ar >= 2 and not (l == h == ar): raise RuntimeError(f'rank bounds {l}..{h}, analytic {ar}')
            B = E.saturation([E(list(p)) for p in Ps])[0] if Ps else []
            if len(B) != ar: raise RuntimeError('generator not found' if ar == 1 else 'basis size mismatch')
            method = 'analytic rank 1 + ellrank point' if ar == 1 else 'pari ellrank(2)'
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
    fo.write(json.dumps(rec) + '\n'); fo.flush(); n += 1
    if n % 100 == 0: print(PART, n, len(ks), int(time.time() - t0), flush=True)
print('DONE retry', PART, n, int(time.time() - t0), flush=True)
