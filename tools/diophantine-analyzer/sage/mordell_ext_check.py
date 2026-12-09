# Independent check of the extension shards (data/mordell100k/): find every integer point of y^2 = x^3 + k with
# LO < |k| <= HI and x <= XMAX by brute force (for each x, the few y with |y^2 - x^3| <= HI) and compare with the table.
# Every brute-force point on a curve the table settles must be in the table, and every table point with x <= XMAX
# must be found. Plain Python.   python3 mordell_ext_check.py data/mordell100k [XMAX]
import sys, os, json, gzip
from math import isqrt
d = sys.argv[1]; XMAX = int(sys.argv[2]) if len(sys.argv) > 2 else 10 ** 7
tab, fails, LO, HI = {}, set(), None, 0
for f in sorted(os.listdir(d)):
    doc = json.load(gzip.open(os.path.join(d, f)))
    LO = doc['lo'] if LO is None else min(LO, doc['lo']); HI = max(HI, doc['N'])
    for k, v in doc['points'].items(): tab[int(k)] = {(int(x), int(y)) for x, y in v['p']}
    fails.update(int(k) for k in doc['fails'])
found = {}
xmin = -int(round(HI ** (1 / 3))) - 2
for x in range(xmin, XMAX + 1):
    c = x ** 3; lo = c - HI; hi = c + HI
    if hi < 0: continue
    y = isqrt(lo) if lo > 0 else 0
    if y * y < lo: y += 1
    while y * y <= hi:
        k = y * y - c
        if LO < abs(k) <= HI: found.setdefault(k, set()).add((x, y))
        y += 1
missing = [(k, p) for k, ps in found.items() if k in tab for p in ps if p not in tab[k]]
extra = [(k, p) for k, ps in tab.items() for p in ps if p[0] <= XMAX and p not in found.get(k, ())]
on_fails = sum(len(ps) for k, ps in found.items() if k in fails)
print('curves in table', len(tab), 'fails', len(fails), 'brute-force points', sum(map(len, found.values())), '(on unsettled curves:', on_fails, ')')
print('table points', sum(map(len, tab.values())), 'of which x >', XMAX, ':', sum(1 for ps in tab.values() for p in ps if p[0] > XMAX))
print('brute-force points missing from the table:', len(missing), missing[:5])
print('table points not found by brute force:', len(extra), extra[:5])
sys.exit(1 if missing or extra else 0)
