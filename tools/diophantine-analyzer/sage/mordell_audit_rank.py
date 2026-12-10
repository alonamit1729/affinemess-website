# Audit step 1 (2026-12-10): certify the rank of every table row whose rank came from PARI's numerical
# ellanalyticrank. Rank 1 rows: PARI ellrank seeded with the stored generator must return the upper bound 1
# (an algebraic proof). Rank 0 rows, and rank 1 rows where the descent bound stays above 1: a certified nonzero
# L(E,1) or L'(E,1) (lvalue_cert.py), which proves the rank by Gross-Zagier-Kolyvagin.
#   python3 mordell_audit_rank.py out.jsonl     (about 25 minutes on 4 cores for 5,110 rows; this runs one core)
import sys, json
from sage.all__sagemath_schemes import *
from mordell_audit_common import load
from lvalue_cert import certify
rows, _ = load(); out = open(sys.argv[1], 'w')
for k in sorted(rows, key=lambda k: (abs(k), k)):
    v = rows[k]; m = v['m']
    if not m.startswith('analytic rank'): continue
    rec = {'k': k, 'r': v['r']}
    if v['r'] == 1:
        l, h, s, P = pari(EllipticCurve([0, 0, 0, 0, k])).ellrank(0, [[QQ(a), QQ(b)] for a, b in v['g']])
        rec['descent'] = [int(l), int(h), len(P)]
        if int(h) == 1 and len(P) >= 1: rec['ok'] = True; out.write(json.dumps(rec) + '\n'); continue
    for target in (0.02, 1e-4, 1e-7):
        c = certify(k, target=target)
        if c['ok'] or 'why' in c: break
    rec.update(c); rec['ok'] = bool(c['ok'] and c['w'] == (1 if v['r'] == 0 else -1))
    out.write(json.dumps(rec) + '\n'); out.flush()
