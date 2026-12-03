# Build the single-file page: python3 build.py [out.html]
# Inlines engine.js and app.js into app.html and injects the Mordell table from ../data/.
import json, os, sys
here = os.path.dirname(os.path.abspath(__file__))
rd = lambda p: open(os.path.join(here, p)).read()
t, e, a = rd('app.html'), rd('engine.js').replace("if (typeof module !== 'undefined') module.exports = makeEngine;", ''), rd('app.js')
assert '</script' not in e and '</script' not in a
data = os.path.join(here, '..', 'data')
import gzip
def load(f): return json.load(gzip.open(f, 'rt') if f.endswith('.gz') else open(f))
tabs = [load(os.path.join(data, f)) for f in os.listdir(data) if f.startswith('mordell') and (f.endswith('.json') or f.endswith('.json.gz'))]
mt = max(tabs, key=lambda t: t['N']) if tabs else None
if mt:
    d = {}
    for k, v in mt['points'].items():
        flat = []
        for x, y in v['p']: flat += [x if abs(x) < 2**53 else str(x), y if abs(y) < 2**53 else str(y)]
        d[k] = [v['r'], v['t'], v['m'], flat] + ([v['g'], v['T']] if 'g' in v else [])
    a = a.replace('/*__MORDELL__*/null', json.dumps({'N': mt['N'], 'd': d}, separators=(',', ':')))
    print('mordell table', len(d), 'entries, fails', len(mt['fails']))
bm = os.path.join(data, 'bremner200.json')
if os.path.exists(bm):
    rows = load(bm); keep = ['N', 'a2', 'a4', 'rank', 'proved', 'gens', 'torsion', 'torsion_order', 'smallest']
    a = a.replace('/*__BREMNER__*/null', json.dumps([{k: r[k] for k in keep if k in r} for r in rows], separators=(',', ':')))
    print('bremner table', len(rows), 'curves')
out = t.replace('/*__ENGINE__*/', e).replace('/*__APP__*/', a)
dst = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', 'build', 'index.html')
os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
open(dst, 'w').write(out); print(len(out), 'bytes ->', dst)
