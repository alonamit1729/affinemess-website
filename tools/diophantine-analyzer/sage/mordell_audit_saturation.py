# Audit step 2 (2026-12-10): strict saturation check of the stored generators of every positive-rank row.
# eclib saturates at all primes up to its own index bound (max_prime=-1); unlike E.saturation(...)[0] and E.gens()
# (which stops at primes below 1000), the success flag is kept: a row passes only with ok = True, index 1 and the
# stored number of generators. About 50 minutes on 4 cores for 185,000 rows.
#   python3 mordell_audit_saturation.py PART NPARTS out.jsonl
import json, sys
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from sage.libs.eclib.all import mwrank_MordellWeil
from cysignals.alarm import alarm, AlarmInterrupt, cancel_alarm
from mordell_audit_common import load
part, NP, fn = int(sys.argv[1]), int(sys.argv[2]), sys.argv[3]
def strict(k, g):
    E = EllipticCurve([0, 0, 0, 0, k]); Em = E.minimal_model(); phi = E.isomorphism_to(Em); v = []
    for a, b in g:
        x, y = phi(E([QQ(a), QQ(b)])).xy(); d = x.denominator().lcm(y.denominator()); v.append([x * d, y * d, d])
    mw = mwrank_MordellWeil(Em.mwrank_curve(), False); mw.process(v, saturation_bound=0); r0 = mw.rank()
    ok, index, unsat = mw.saturate(max_prime=-1, min_prime=2)
    return [bool(ok), int(index), int(r0), int(mw.rank())]
rows, _ = load(); done = set()
try:
    for l in open(fn): done.add(json.loads(l)['k'])
except Exception: pass
out = open(fn, 'a')
for k in sorted((k for k in rows if rows[k]['r'] > 0), key=lambda k: (abs(k), k))[part::NP]:
    if k in done: continue
    try: alarm(120); res = strict(k, rows[k]['g'])
    except AlarmInterrupt: res = 'timeout'
    except Exception as e: res = 'err ' + repr(e)[:100]
    finally: cancel_alarm()
    out.write(json.dumps({'k': k, 'r': rows[k]['r'], 'res': res}) + '\n'); out.flush()
