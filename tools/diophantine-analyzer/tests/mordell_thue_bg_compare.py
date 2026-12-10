# Compare the runtime Mordell solver's output (tests/mordell_thue_validate.js, JSON lines) with the published lists of
# Bennett and Ghadermarzi. Their files are NOT in this repo and none of their data is stored or shown (Alon,
# 2026-12-10: compare only). Download the PDFs for the range from https://personal.math.ubc.ca/~bennett/BeGa-data.html
# (negative k: "0-10^6.pdf", positive k: "0-10^6n.pdf", ...), run pdftotext -layout on each, then:
#   python3 tests/mordell_thue_bg_compare.py neg.txt pos.txt out1.jsonl [out2.jsonl ...]
# A row with status "ok" equals the Analyzer's table (already compared with their lists); every other row carries its
# points and is compared here. Prints counts only.
import re, sys, json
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
lo, hi = min(map(abs, bg)), max(map(abs, bg))
n = same = withpts = 0; diff = []; other = {}
for fn in sys.argv[3:]:
    for l in open(fn):
        r = json.loads(l)
        if 'pts' not in r: other[r['st']] = other.get(r['st'], 0) + 1; continue
        if abs(r['k']) > hi: continue
        n += 1; ours = set((int(x), int(y)) for x, y in r['pts']); theirs = set((x, abs(y)) for x, y in bg.get(r['k'], []))
        withpts += bool(ours)
        if ours == theirs: same += 1
        else: diff.append(r['k'])
print('rows compared (not taken from the table):', n, '| equal:', same, '| with solutions:', withpts, '| different:', len(diff), diff[:20])
print('rows not compared here:', other)
