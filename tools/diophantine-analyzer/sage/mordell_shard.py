# Resumable shard of the Mordell table: y^2 = x^3 + k for lo < |k| <= hi, k = shard (mod nshards) in a fixed order.
# Same proven method as mordell_table.py: Mordell-Weil basis (mwrank, else PARI ellrank with matching bounds + saturation),
# then Sage's integral_points (elliptic logarithms). One JSON line per k in out.jsonl; restart skips finished k.
import sys, json, time, os
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from cysignals.alarm import alarm, AlarmInterrupt, cancel_alarm
CAP = int(os.environ.get('CAP', '0'))  # per-curve time cap in seconds (0 = none); a capped curve is recorded as a fail for mordell_retry.py
lo, hi, shard, nsh, out = int(sys.argv[1]), int(sys.argv[2]), int(sys.argv[3]), int(sys.argv[4]), sys.argv[5]
done = set()
if os.path.exists(out):
    for line in open(out):
        try: done.add(json.loads(line)['k'])
        except Exception: pass
ks = [k for m in range(lo + 1, hi + 1) for k in (m, -m)]
ks = [k for i, k in enumerate(ks) if i % nsh == shard and k not in done]
f = open(out, 'a'); t0 = time.time(); n = 0
for k in ks:
    E = EllipticCurve([0, 0, 0, 0, k]); method = 'mwrank'; rec = {'k': k}
    try:
        if CAP: alarm(CAP)
        try:
            B = E.gens(); r = len(B)
        except Exception:
            method = 'pari'
            l, h, _, P = pari(E).ellrank()
            if l != h: raise RuntimeError(f'rank bounds {l}..{h}')
            pts = [E(list(p)) for p in P]
            B = E.saturation(pts)[0] if pts else []
            r = int(l)
            if len(B) != r: raise RuntimeError('basis size mismatch')
        ip = E.integral_points(mw_base=list(B))
        pts = sorted({(int(Q[0]), abs(int(Q[1]))) for Q in ip})
        for x, y in pts: assert y * y == x ** 3 + k
        rec.update({'p': [[x, y] for x, y in pts], 'r': r, 't': int(E.torsion_order()), 'm': method,
                    'g': [[str(G[0]), str(G[1])] for G in B], 'T': [[str(Q[0]), str(Q[1])] for Q in E.torsion_points() if Q[2] != 0]})
    except AlarmInterrupt:
        rec['fail'] = f'timeout {CAP}s'
    except Exception as e:
        rec['fail'] = repr(e)[:160]
    finally:
        cancel_alarm()
    f.write(json.dumps(rec) + '\n'); f.flush(); n += 1
    if n % 200 == 0: print(shard, n, len(ks), int(time.time() - t0), flush=True)
print('DONE', shard, n, int(time.time() - t0), flush=True)
