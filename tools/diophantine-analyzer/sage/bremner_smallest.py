# For each N in bremner200.json: the smallest positive solution of a/(b+c)+b/(c+a)+c/(a+b) = N in canonical height.
# Points of E_N(Q) are sum(k_i P_i) + T; hhat = k^T M k exactly (M = height pairing matrix), so scanning k in order of
# hhat and testing positivity of the real point (via the elliptic exponential) finds the smallest positive point.
import json, sys
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
from cysignals.alarm import alarm, cancel_alarm, AlarmInterrupt
rows = json.load(open(sys.argv[1])); KMAX = int(sys.argv[2]) if len(sys.argv) > 2 else 3000
import os; prog = sys.argv[1] + '.smallest.jsonl'; done = {}
if os.path.exists(prog):
    for l in open(prog): d = json.loads(l); done[d['N']] = d['smallest']
def back(N, x, y):
    return ((8*(N+3) - x + y) / (2*(4 - x)*(N+3)), (8*(N+3) - x - y) / (2*(4 - x)*(N+3)), (-4*(N+3) - (N+2)*x) / ((4 - x)*(N+3)))
for r in rows:
    N = r['N']
    if N in done: r['smallest'] = done[N]; continue
    r.pop('smallest', None)
    E = EllipticCurve([0, int(r['a2']), 0, int(r['a4']), 0]); T = list(E.torsion_points())
    if r['rank'] == 0:
        r['smallest'] = None
        with open(prog, 'a') as f: f.write(json.dumps({'N': N, 'smallest': None}) + '\n')
        continue
    if len(r['gens']) < r['rank']:
        r['smallest'] = {'nogen': True}
        with open(prog, 'a') as f: f.write(json.dumps({'N': N, 'smallest': r['smallest']}) + '\n')
        continue
    if not any(QQ(x) < 0 for x, y in r['gens']) and not any((not t.is_zero()) and t[0] < 0 for t in T):  # nothing on the egg
        r['smallest'] = None
        with open(prog, 'a') as f: f.write(json.dumps({'N': N, 'smallest': None, 'egg': False}) + '\n')
        print(N, r['rank'], 'no rational point on the egg', flush=True); continue
    g = [E(QQ(x), QQ(y)) for x, y in r['gens']]; M = matrix(RR, r['hpm']); L = E.period_lattice()
    try:
        alarm(900)
        zg = [L.elliptic_logarithm(p, prec=200) for p in g]; zt = [(t, L.elliptic_logarithm(t, prec=200) if not t.is_zero() else 0) for t in T]
        if r['rank'] == 1: cands = [((k,), M[0][0] * k * k) for k in range(1, KMAX)]
        else:
            B = 120; cands = sorted((((i, j), (vector(RR, [i, j]) * M * vector(RR, [i, j]))) for i in range(0, B) for j in range(-B, B) if (i, j) != (0, 0) and (i > 0 or j > 0)), key=lambda c: c[1])
        found = None
        for ks, h in cands:
            if found and h > found['hhat'] + 1e-9: break
            z0 = sum(k * z for k, z in zip(ks, zg))
            for t, zt_ in zt:
                z = z0 + zt_
                try: X, Y = L.elliptic_exponential(z)[:2]
                except Exception: continue
                X, Y = RealField(200)(X.real()), RealField(200)(Y.real())
                if abs(X - 4) < 1e-30: continue
                v = back(N, X, Y)
                if all(s > 0 for s in v) or all(s < 0 for s in v):
                    tt = [str(t[0]), str(t[1])] if not t.is_zero() else None
                    if not found or h < found['hhat'] - 1e-9: found = {'k': list(ks), 'T': tt, 'hhat': float(h)}
        cancel_alarm()
        if found:  # exact check of the point when it is small enough to compute
            if found['hhat'] < 400:
                Q = sum(k * p for k, p in zip(found['k'], g)) + (E(QQ(found['T'][0]), QQ(found['T'][1])) if found['T'] else E(0))
                a, b, c = back(N, Q[0], Q[1]); den = lcm([a.denominator(), b.denominator(), c.denominator()]); v = [ZZ(s * den) for s in (a, b, c)]; gg = gcd(v); v = [s // gg for s in v]
                if v[0] < 0: v = [-s for s in v]
                assert all(s > 0 for s in v) and sum(QQ(v[i]) / (v[(i+1)%3] + v[(i+2)%3]) for i in range(3)) == N
                found['digits'] = max(len(str(s)) for s in v)
        r['smallest'] = found
    except AlarmInterrupt:
        r['smallest'] = {'timeout': True}
    print(N, r['rank'], r['smallest'], flush=True)
    with open(prog, 'a') as f: f.write(json.dumps({'N': N, 'smallest': r['smallest']}) + '\n')
json.dump(rows, open(sys.argv[1], 'w'))
