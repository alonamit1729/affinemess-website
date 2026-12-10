# Audit step 4 (2026-12-10): compare every settled row of the table with the published lists of Bennett and
# Ghadermarzi (all integer solutions for |k| <= 10^7, found through Thue equations; LMS J. Comput. Math. 18 (2015)).
# Their files are NOT in this repo (no licence statement; Alon, 2026-12-10: compare only, publish none of their data).
# Download 0-10^6.pdf and 0-10^6n.pdf from https://personal.math.ubc.ca/~bennett/BeGa-data.html, run
# pdftotext -layout on each, and pass the two text files:
#   python3 mordell_bg_compare.py neg.txt pos.txt [new_rows.jsonl]
# Result on 2026-12-10: all 283,993 settled rows agree except k = -10000, where their file has no row and the table
# has the solution (25, 75) (their file jumps from -9989 to -10007 at a seam). The 220 new rows agree too.
import re, sys, json
from mordell_audit_common import load
def parse(fn):
    toks = re.findall(r'\[-?\d+,-?\d+\]|-?\d+', open(fn).read().replace('\f', '\n')); recs = {}; i = 0
    while i < len(toks):
        k, c = int(toks[i]), int(toks[i + 1]); i += 2; pts = []
        while i < len(toks) and toks[i][0] == '[':
            x, y = map(int, toks[i][1:-1].split(',')); pts.append((x, y)); i += 1
        assert len(pts) == c and all(y * y == x ** 3 + k for x, y in pts) and k not in recs, k
        recs[k] = pts
    return recs
bg = {}
for fn in sys.argv[1:3]: bg.update(parse(fn))
rows, fails = load()
if len(sys.argv) > 3:
    for l in open(sys.argv[3]):
        r = json.loads(l)
        if 'p' in r: rows[r['k']] = r
diff = []
for k, v in rows.items():
    ours = set((int(x), int(y)) for x, y in v['p']); theirs = set((x, abs(y)) for x, y in bg.get(k, []))
    if ours != theirs: diff.append((k, sorted(ours - theirs), sorted(theirs - ours)))
print('settled rows', len(rows), 'differences', len(diff), diff[:20])
print('unsettled', len(fails), 'of which their lists are nonempty:', sum(1 for k in fails if k in bg and k not in rows))
