# Audit step 5 (2026-12-10): apply the audit results to the data files. Plain Python.
#   python3 mordell_audit_apply.py rank.jsonl saturation.jsonl new_rows.jsonl
# - every row with a numerical "analytic rank" label must have a certificate in rank.jsonl (mordell_audit_rank.py);
#   a rank 1 row proved by the seeded descent is relabelled 'pari', the others keep their label, and their L-value
#   certificates go to data/lvalue-cert-mordell.json.gz as {k: [conductor, root number, terms, lower bound for |L| or |L'|]};
# - every positive-rank row must pass in saturation.jsonl (mordell_audit_saturation.py);
# - 'pari ellrank(4)' rows of the extension become 'pari ellrank(2)' (the effort mordell_retry_quick.py really used);
# - rows from mordell_unsettled_iso.py are added and leave `fails`.
# A row that lacks its certificate stops the script: nothing uncertified is written as settled.
import sys, json, gzip, io, glob, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
rank = {}; sat = {}; new = {}
for l in open(sys.argv[1]): r = json.loads(l); rank[r['k']] = r
for l in open(sys.argv[2]): r = json.loads(l); sat[r['k']] = r
for l in open(sys.argv[3]):
    r = json.loads(l)
    if 'p' in r: new[r.pop('k')] = r
big = lambda c: c if abs(c) < 2 ** 53 else str(c)
cert = {}; stats = {'relabelled pari': 0, 'L-certified': 0, 'ellrank(2)': 0, 'added': 0, 'saturation checked': 0}
for f in [os.path.join(D, 'mordell10000.json.gz')] + sorted(glob.glob(os.path.join(D, 'mordell-ext', '*.json.gz'))):
    d = json.load(gzip.open(f)); ext = 'lo' in d; lo = d.get('lo', 0)
    for ks, v in d['points'].items():
        k = int(ks)
        if v['m'].startswith('analytic rank'):
            c = rank[k]; assert c['ok'] and c['r'] == v['r'], k
            if 'descent' in c and c['descent'][1] == 1: v['m'] = 'pari'; stats['relabelled pari'] += 1
            else: assert c['lower'] > 0 and c['w'] == (1 if v['r'] == 0 else -1); cert[ks] = [c['N'], c['w'], c['M'], round(c['lower'], 6)]; stats['L-certified'] += 1
        if ext and v['m'] == 'pari ellrank(4)': v['m'] = 'pari ellrank(2)'; stats['ellrank(2)'] += 1
        if v['r'] > 0:
            s = sat[k]['res']; assert s[0] is True and s[1] == 1 and s[2] == s[3] == v['r'] == len(v['g']), (k, s); stats['saturation checked'] += 1
    for k, r in new.items():
        if lo < abs(k) <= d['N'] and str(k) in d['fails']:
            for x, y in r['p']: assert y * y == x ** 3 + k
            d['points'][str(k)] = dict(r, p=[[big(x), big(y)] for x, y in r['p']]); del d['fails'][str(k)]; stats['added'] += 1
    d['points'] = {str(k): d['points'][str(k)] for k in sorted(map(int, d['points']))}
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, compresslevel=9) as g: g.write(json.dumps(d, separators=(',', ':')).encode())
    if open(f, 'rb').read() != buf.getvalue(): open(f, 'wb').write(buf.getvalue())
    print(f[-30:], len(d['points']), 'settled', len(d['fails']), 'unsettled')
buf = io.BytesIO()
with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, compresslevel=9) as g: g.write(json.dumps(cert, separators=(',', ':')).encode())
open(os.path.join(D, 'lvalue-cert-mordell.json.gz'), 'wb').write(buf.getvalue())
print(stats, 'certificate file', len(buf.getvalue()), 'bytes')
