# Data invariants after the 2026-12-10 audit: every method label is one the Analyzer explains, every row whose rank
# rests on an L-value has its certificate, generators match the rank, points are on the curve.  python3 tests/mordell_audit_test.py
import gzip, json, os, sys
R = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'); sys.path.insert(0, os.path.join(R, 'sage'))
from mordell_audit_common import load
rows, fails = load(); cert = json.load(gzip.open(os.path.join(R, 'data', 'lvalue-cert-mordell.json.gz'))); app = open(os.path.join(R, 'src', 'app.js')).read()
labels = set(v['m'] for v in rows.values()); bad = 0
def ok(c, msg):
    global bad
    if not c: bad += 1; print('FAIL', msg)
ok(labels <= {'mwrank', 'pari', 'analytic rank 0', 'analytic rank 1 + ellrank point', 'analytic rank 1 + Heegner', 'pari ellrank(4)', 'pari ellrank(2)', '3-isogeny generator'}, f'labels {labels}')
ok("m.startsWith('pari ellrank')" in app and "'3-isogeny generator'" in app and 'certified nonzero value' in app, 'methodText covers the labels')
n = 0
for k, v in rows.items():
    if v['m'].startswith('analytic rank'):
        n += 1; c = cert.get(str(k)); ok(c and c[3] > 0 and c[1] == (1 if v['r'] == 0 else -1), f'certificate {k}')
    ok(len(v['g']) == v['r'], f'generators {k}'); ok(all(int(y) ** 2 == int(x) ** 3 + k for x, y in v['p']), f'points {k}')
    if abs(k) > 10000: ok(v['m'] != 'pari ellrank(4)', f'label {k}')
ok(n == len(cert) == 2966, f'{n} analytic rows, {len(cert)} certificates'); ok(not set(rows) & set(fails), 'settled and unsettled overlap')
ok(len(rows) + len(fails) == 300000, f'{len(rows)} + {len(fails)}'); ok(-77841 in rows and rows[-77841]['p'] == [], 'k = -77841 settled, no solutions')
print('rows', len(rows), 'unsettled', len(fails), 'ALL OK' if not bad else f'{bad} FAILED'); sys.exit(1 if bad else 0)
