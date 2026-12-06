# Build data/gg-classification.json.gz: the two-variable equations that the Grechuk-Go classification reports
# decide in a way this page cannot check by itself (no congruence obstruction), and the open one.
#   python3 certs/make_classification.py <length-12 archive dir> <H<=35 archive dir> <clone of the repository>
# Archives (releases v1.2 and v1.1 of github.com/II-eugene-II/diophantine-certificates):
#   Two_Variable_Integer_Existence_all_length12_final_reproducibility.zip -> all_length12_reproducibility/
#   integer_solvability_H_le_35_reproducibility.zip
# Kept: every NO class except "NO mod m" (the page's own congruence check, m up to ~1500, finds those), every OPEN
# class, and the YES classes whose least coordinate exceeds 1000 (with the report's witness). From the H <= 35
# report, the NO classes not in the length-12 ledger and with no obstruction modulo a prime power <= 49.
# Key: the polynomial divided by its content, least string over the 16 maps (x,y) -> (+-x,+-y), swap, overall sign;
# a term is "c,i,j" for c x^i y^j, terms sorted by (i, j). app.js computes the same key (ggClassKey).
import json, re, csv, gzip, math, os, sys
L12, H35, REPO = sys.argv[1], sys.argv[2], sys.argv[3]
here = os.path.dirname(os.path.abspath(__file__))
def key(terms):
    g = 0
    for c, i, j in terms: g = math.gcd(g, abs(c))
    best = None
    for sw in (0, 1):
        for sx in (1, -1):
            for sy in (1, -1):
                for s in (1, -1):
                    t = sorted(((j, i) if sw else (i, j)) + (c // g * s * sx ** i * sy ** j,) for c, i, j in terms)
                    k = ';'.join(f'{c},{i},{j}' for i, j, c in t)
                    if best is None or k < best: best = k
    return best
def parse(s):  # "2x^3-xy^2+3y+1"
    terms = []
    for sg, body in re.findall(r'([+-]?)([^+-]+)', s):
        m = re.fullmatch(r'(\d*)((?:[xy](?:\^\d+)?)*)', body); assert m, (s, body)
        c = (int(m.group(1)) if m.group(1) else 1) * (-1 if sg == '-' else 1); i = j = 0
        for v, e in re.findall(r'([xy])(?:\^(\d+))?', m.group(2)):
            if v == 'x': i += int(e or 1)
            else: j += int(e or 1)
        terms.append([c, i, j])
    return terms
def modobs(terms, m):
    return all(sum(c * pow(x, i, m) * pow(y, j, m) for c, i, j in terms) % m for x in range(m) for y in range(m))
methods, mi, rows, allk = [], {}, [], set()
def meth(m):
    if m not in mi: mi[m] = len(methods); methods.append(m)
    return mi[m]
for line in open(os.path.join(L12, 'exports/final_length12/all_751836_results.jsonl')):
    r = json.loads(line); k = key(r['terms']); allk.add(k); cert = r['certificate'] or ''
    if r['status'] == 'YES':
        w = r['witness']
        if not w or min(abs(w[0]), abs(w[1])) <= 1000: continue
        rows.append(f"{k}|{r['id']}|{meth('YES')}|{w[0]},{w[1]}"); continue
    if r['status'] == 'OPEN': rows.append(f"{k}|{r['id']}|{meth('OPEN')}"); continue
    if re.match(r'NO mod \$\d+\$', cert): continue
    m = re.sub(r'\\hyperref\[[^\]]*\]\{proof [^}]*\}', 'individual proof', cert).replace('NO; ', '').rstrip('.')
    if m.startswith('H:'): rows.append(f"{k}|{m[2:]}|{meth('transported from the H<=35 report')}"); continue
    rows.append(f"{k}|{r['id']}|{meth(m)}")
n12 = len(rows)
MS = [2, 3, 4, 5, 7, 8, 9, 11, 13, 16, 17, 19, 23, 25, 27, 29, 31, 32, 37, 41, 43, 47, 49]
for r in csv.DictReader(open(os.path.join(H35, 'output/final_H_le_35/equations_H_le_35.csv'))):
    if r['status'] != 'NO': continue
    t = parse(r['polynomial']); k = key(t)
    if k in allk or any(modobs(t, m) for m in MS): continue
    rows.append(f"{k}|{r['id']}|{meth('H<=35 report')}")
lean = {}  # the 210 equations of the repository, with a self-contained PDF proof and a Lean 4 proof each
for line in open(os.path.join(REPO, 'README.md')):
    m = re.match(r'\| \[(E\w+)\]\(([^)]+)\) \| \$([^$=]+)=0\$ \|[^|]*\|[^|]*\| ([^|]+) \|', line)
    if m: lean[key(parse(m.group(3)))] = m.group(2) + '|' + m.group(4).strip()
assert len(lean) == 210, len(lean)
out = {'lean': lean, 'about': 'Grechuk-Go classification reports (github.com/II-eugene-II/diophantine-certificates): length-12 report v1.2 '
        '(751,836 classes; 527,512 YES, 224,323 NO, 1 OPEN) and H<=35 report v1.1 (243,145 classes). Rows: key|class id|method index[|witness]. '
                'Derived from data (c) 2026 Bogdan Grechuk and Eugene Go, licensed CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/); selected and re-keyed.',
       'methods': methods, 'n12': n12, 'rows': '\n'.join(rows)}
dst = os.path.join(here, '..', 'data', 'gg-classification.json.gz')
raw = json.dumps(out, separators=(',', ':')).encode()
gz = gzip.compress(raw, 9, mtime=0)
if not os.path.exists(dst) or gzip.decompress(open(dst, 'rb').read()) != raw: open(dst, 'wb').write(gz)
print(len(rows), 'rows (', n12, 'from length 12 )', len(methods), 'methods', len(gz), 'bytes gz')
