# Mordell-Weil data for the Bremner-Macleod curves E_N: y^2 = x^3 + (4N^2+12N-3)x^2 + 32(N+3)x, which parametrize
# a/(b+c) + b/(c+a) + c/(a+b) = N. Resumable: one JSON line per N in out.jsonl.
# Rank and generators: mwrank (provably complete when it certifies), else PARI ellrank + saturation. 'proved' is true in both
# cases, so it does not say which program proved the rank: certs/bremner/certify.py --write re-proves every rank and records the
# method in each row's rankProof, and the saturation of the generators in saturation (2026-12-10).
import sys, json, os, signal
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from cysignals.alarm import alarm, cancel_alarm, AlarmInterrupt
Ns, out, cap = [int(s) for s in sys.argv[1].split(',')], sys.argv[2], int(sys.argv[3]) if len(sys.argv) > 3 else 600
done = set()
if os.path.exists(out):
    for line in open(out):
        try: done.add(json.loads(line)['N'])
        except Exception: pass
for N in Ns:
    if N in done: continue
    E = EllipticCurve([0, 4*N*N + 12*N - 3, 0, 32*(N + 3), 0])
    rec = {'N': N, 'a2': str(4*N*N + 12*N - 3), 'a4': str(32*(N + 3))}
    try:
        alarm(cap)
        T = E.torsion_subgroup(); rec['torsion'] = [[str(q[0]), str(q[1])] for q in (p.element() for p in T.gens())]; rec['torsion_order'] = int(T.order())
        try:
            r = E.rank(only_use_mwrank=True); g = E.gens(only_use_mwrank=True); proved = True
        except Exception:
            res = E.pari_curve().ellrank(); lo, hi, g0 = int(res[0]), int(res[1]), res[3]; proved = (lo == hi); r = lo
            g = E.saturation([E(QQ(p[0]), QQ(p[1])) for p in g0])[0] if len(g0) else []
            if not proved:  # analytic rank 0 or 1 proves the rank (Kolyvagin; Gross-Zagier + Kolyvagin)
                ar = E.analytic_rank()
                if ar == 0 and lo == 0: proved, r = 'analytic rank 0 (Kolyvagin)', 0
                elif ar == 1 and lo >= 1: proved, r = 'analytic rank 1 (Gross-Zagier, Kolyvagin)', 1
                elif ar == 1 and lo == 0:
                    hp = E.heegner_point(E.heegner_discriminants_list(1)[0]).point_exact(); proved, r = 'analytic rank 1, Heegner point', 1
                    g = E.saturation([hp])[0] if not hp.is_zero() else []
        g = E.saturation(list(g))[0] if g else []
        rec.update({'rank': int(r), 'gens': [[str(p[0]), str(p[1])] for p in g], 'proved': proved if isinstance(proved, str) else bool(proved), 'regulator': float(E.regulator_of_points(g)) if g else 0.0})
        cancel_alarm()
    except AlarmInterrupt:
        rec['timeout'] = cap
    except Exception as e:
        cancel_alarm(); rec['error'] = str(e)[:200]
    with open(out, 'a') as f: f.write(json.dumps(rec) + '\n')
    print(N, rec.get('rank'), rec.get('gens'), rec.get('timeout', ''), flush=True)
