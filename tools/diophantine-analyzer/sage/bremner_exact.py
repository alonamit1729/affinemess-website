# Exact smallest positive solutions: for each N whose smallest point sum(k_i P_i) + T is known, compute (a, b, c) exactly,
# verify it, and record digit counts and the first/last 15 digits (the browser computes small ones itself).
import json, sys, os
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from cysignals.alarm import alarm, cancel_alarm, AlarmInterrupt
src, prog = sys.argv[1], sys.argv[1] + '.exact.jsonl'; rows = json.load(open(src)); done = set()
if os.path.exists(prog): done = {json.loads(l)['N'] for l in open(prog)}
def back(N, x, y):
    return ((8*(N+3) - x + y) / (2*(4 - x)*(N+3)), (8*(N+3) - x - y) / (2*(4 - x)*(N+3)), (-4*(N+3) - (N+2)*x) / ((4 - x)*(N+3)))
for r in sorted(rows, key=lambda r: (r.get('smallest') or {}).get('hhat', 0)):
    sm = r.get('smallest') or {}; N = r['N']
    if 'k' not in sm or N in done or sm['hhat'] > float(os.environ.get('HMAX', '2.5e6')): continue
    E = EllipticCurve([0, int(r['a2']), 0, int(r['a4']), 0]); g = [E(QQ(x), QQ(y)) for x, y in r['gens']]
    rec = {'N': N}
    try:
        alarm(1800)
        Q = sum(k * p for k, p in zip(sm['k'], g)) + (E(QQ(sm['T'][0]), QQ(sm['T'][1])) if sm['T'] else E(0))
        a, b, c = back(N, Q[0], Q[1]); den = lcm([a.denominator(), b.denominator(), c.denominator()]); v = [ZZ(s * den) for s in (a, b, c)]
        gg = gcd(v); v = [s // gg for s in v]
        if v[0] < 0: v = [-s for s in v]
        assert all(s > 0 for s in v) and v[0]**3 + v[1]**3 + v[2]**3 == (N - 1) * (v[0]**2*(v[1]+v[2]) + v[1]**2*(v[0]+v[2]) + v[2]**2*(v[0]+v[1])) + (2*N - 3) * v[0]*v[1]*v[2]
        ss = [str(s) for s in v]; rec.update({'digits': [len(s) for s in ss], 'head': [s[:15] for s in ss], 'tail': [s[-15:] for s in ss]})
        cancel_alarm()
    except AlarmInterrupt: rec['timeout'] = True
    except AssertionError: rec['check_failed'] = True
    with open(prog, 'a') as f: f.write(json.dumps(rec) + '\n')
    print(N, rec.get('digits'), rec.get('timeout', ''), rec.get('check_failed', ''), flush=True)
