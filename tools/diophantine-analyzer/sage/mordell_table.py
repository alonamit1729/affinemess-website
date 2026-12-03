# Integral points on y^2 = x^3 + k, 0 < |k| <= N, proven:
# Mordell-Weil basis from mwrank, or else from PARI ellrank (when its unconditional rank bounds agree) + saturation;
# then Sage's integral_points (elliptic logarithms). Also records the rank and torsion order.
import sys, json, time
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
N = int(sys.argv[1]); out = sys.argv[2]
res, fails = {}, {}
t0 = time.time()
for k in list(range(-N, 0)) + list(range(1, N + 1)):
    E = EllipticCurve([0, 0, 0, 0, k]); method = 'mwrank'
    try:
        try:
            B = E.gens(); r = len(B)
        except Exception:
            method = 'pari'
            lo, hi, _, P = pari(E).ellrank()
            if lo != hi: raise RuntimeError(f'rank bounds {lo}..{hi}')
            pts = [E(list(p)) for p in P]
            B = E.saturation(pts)[0] if pts else []
            r = int(lo)
            if len(B) != r: raise RuntimeError('basis size mismatch')
        ip = E.integral_points(mw_base=list(B))
        pts = sorted({(int(Q[0]), abs(int(Q[1]))) for Q in ip})
        for x, y in pts: assert y * y == x ** 3 + k
        gens = [[str(G[0]), str(G[1])] for G in B]
        tors = [[str(Q[0]), str(Q[1])] for Q in E.torsion_points() if Q[2] != 0]
        res[k] = {'p': [[x, y] for x, y in pts], 'r': r, 't': int(E.torsion_order()), 'm': method, 'g': gens, 'T': tors}
    except Exception as e:
        fails[k] = repr(e)[:160]
    if k % 100 == 0: print(k, int(time.time() - t0), 'fails', len(fails), flush=True)
json.dump({'N': N, 'points': {str(k): v for k, v in res.items()}, 'fails': {str(k): v for k, v in fails.items()}, 'seconds': int(time.time() - t0)}, open(out, 'w'))
print('DONE', len(res), 'fails', len(fails), int(time.time() - t0), flush=True)
