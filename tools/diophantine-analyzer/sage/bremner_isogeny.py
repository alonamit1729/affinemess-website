import sys, json
from sage.all__sagemath_schemes import *
from sage.all__sagemath_eclib import *
N = int(sys.argv[1]); E = EllipticCurve([0, 4*N*N + 12*N - 3, 0, 32*(N + 3), 0])
C = E.isogeny_class(); print('class size', len(C), flush=True)
for i, E2 in enumerate(C):
    if E2.is_isomorphic(E): continue
    try:
        res = E2.pari_curve().ellrank(6); pts = [E2(QQ(p[0]), QQ(p[1])) for p in res[3]]
        print(i, 'ellrank', res[:3], [float(p.height()) for p in pts], flush=True)
        if not pts: continue
        phi = C.isogenies()[i][[j for j, F in enumerate(C) if F.is_isomorphic(E)][0]] if hasattr(C, 'isogenies') else None
        # map E2 -> E with an isogeny, then saturate on E
        iso = [f for f in E2.isogenies_prime_degree() + E2.isogenies_prime_degree(3) if f.codomain().is_isomorphic(E)]
        if not iso:
            for f in E2.isogenies_prime_degree():
                for g in f.codomain().isogenies_prime_degree() + f.codomain().isogenies_prime_degree(3):
                    if g.codomain().is_isomorphic(E): iso.append((f, g))
        for f in iso:
            maps = f if isinstance(f, tuple) else (f,)
            Q = pts[0]
            for m in maps: Q = m(Q)
            Q = maps[-1].codomain().isomorphism_to(E)(Q)
            if Q.is_zero() or Q.order() < oo: continue
            g, idx, reg = E.saturation([Q]); print('GEN on E, saturation index', idx, 'height', float(g[0].height()), flush=True)
            M = E.height_pairing_matrix(g)
            json.dump({'N': N, 'gens': [[str(g[0][0]), str(g[0][1])]], 'hpm': [[float(M[0][0])]], 'note': 'found on an isogenous curve (as Bremner-Macleod did)'}, open(f'gen{N}.json', 'w'))
            raise SystemExit
    except SystemExit: raise
    except Exception as e: print(i, 'err', str(e)[:120], flush=True)
print('no generator found')
