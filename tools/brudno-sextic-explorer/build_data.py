#!/usr/bin/env python3
"""Build brudno-sextic-explorer.html: its data block and its script (app.js, inlined so the applet stays one file).

Reads the research files from a checkout of alonamit1729/brudno-sextic next to this repo
(../brudno-sextic, or $BRUDNO_SEXTIC) and writes the JSON between /*DATA-START*/ and /*DATA-END*/
in ../../brudno-sextic-explorer.html. Every tag it writes is re-derived here, not copied:
  - class (V, S, X, off M2) from primitive_M100000_classified.txt (labels V, W(=S), X, *);
  - Brudno's quartic and the curves of degree 7 and 6 on Choudhry's S by enumerating the parametrisations;
  - the integer values |C| <= CMAX of x+y+Cz=u+v+Cw over all 2304 arrangements;
and the script checks the counts against the paper (Atlas / draft v5) before writing.
"""
import json, os, re, sys, itertools
from math import gcd
from collections import Counter

HERE = os.path.dirname(os.path.abspath(__file__))
SITE = os.path.normpath(os.path.join(HERE, '..', '..'))
RES = os.environ.get('BRUDNO_SEXTIC') or os.path.normpath(os.path.join(SITE, '..', 'brudno-sextic'))
HTML = os.path.join(SITE, 'brudno-sextic-explorer.html')
CMAX = 60

def key(t):
    a = tuple(sorted(abs(x) for x in t[:3])); b = tuple(sorted(abs(x) for x in t[3:]))
    return tuple(sorted([a, b]))

def prim(t):
    g = 0
    for x in t: g = gcd(g, x)
    return [x // g for x in t] if g else t

def bq(m, n):  # Brudno 1976 quartic (paper v5, eq. brudno-quartic)
    return [2*m**4+4*m**3*n-5*m**2*n**2-12*m*n**3-9*n**4, 3*m**4+9*m**3*n+18*m**2*n**2+21*m*n**3+9*n**4,
            -m**4-10*m**3*n-17*m**2*n**2-12*m*n**3, m**4-3*m**3*n-14*m**2*n**2-15*m*n**3-9*n**4,
            3*m**4+8*m**3*n+9*m**2*n**2, 2*m**4+12*m**3*n+19*m**2*n**2+18*m*n**3+9*n**4]

def d7(m, n):  # the degree-7 curve on Choudhry's S (paper v5, eq. deg7)
    return [-(m+n)**2*(4*m**5+2*m**4*n+9*m**3*n**2-m**2*n**3-4*m*n**4-5*n**5),
            m*(4*m**6+8*m**5*n+21*m**4*n**2+37*m**3*n**3+46*m**2*n**4+33*m*n**5+11*n**6),
            -n**2*(13*m**5+28*m**4*n+38*m**3*n**2+35*m**2*n**3+21*m*n**4+5*n**5),
            (m+n)*(4*m**6+8*m**5*n+13*m**4*n**2+11*m**3*n**3+17*m**2*n**4+12*m*n**5+5*n**6),
            -m*(4*m**6+6*m**5*n+7*m**4*n**2-3*m**3*n**3-14*m**2*n**4-15*m*n**5-5*n**6),
            -n*(8*m**6+23*m**5*n+37*m**4*n**2+37*m**3*n**3+32*m**2*n**4+18*m*n**5+5*n**6)]

def d6(m, n):  # the degree-6 curve on Choudhry's S (ChatGPT, Dec 2026; rechecked)
    a, b, R = m*m+6*m*n-14*n*n, m*m-6*m*n-14*n*n, 6*(m*m+14*n*n)
    d, h = (-a-b, a, b), (a-b, a+2*b, -2*a-b)
    s, q, t = -(a-b)*(a+2*b)*(2*a+b), -25*a*a+5*a*b-25*b*b, 3*(a-b)*R
    return [s+q*h[j]+e*t*d[j] for e in (1, -1) for j in range(3)]

def scan(f, N, keys):
    hits = {}
    for m in range(-N, N+1):
        for n in range(-N, N+1):
            if gcd(m, n) != 1: continue
            t = prim(f(m, n))
            if not any(t): continue
            assert sum(x**6 for x in t[:3]) == sum(x**6 for x in t[3:])
            k = key(t)
            if k in keys and k not in hits: hits[k] = [m, n]
    return hits

def cvals(t):
    """integer |C| <= CMAX with some arrangement on x+y+Cz=u+v+Cw"""
    L, R = t[:3], t[3:]
    out = set()
    for A, B in ((L, R), (R, L)):
        for pa in itertools.permutations(A):
            for pb in itertools.permutations(B):
                for sa in itertools.product((1, -1), repeat=3):
                    x, y, z = (pa[i]*sa[i] for i in range(3))
                    for sb in itertools.product((1, -1), repeat=3):
                        u, v, w = (pb[i]*sb[i] for i in range(3))
                        d = z - w
                        if d == 0: continue
                        num = u + v - x - y
                        if num % d == 0 and abs(num // d) <= CMAX: out.add(abs(num // d))
    return sorted(out)

def main():
    lab = {'V': 'V', 'W': 'S', 'X': 'X', '*': 'O'}
    sols = []
    for line in open(os.path.join(RES, 'primitive_M100000_classified.txt')):
        p = line.split(); sols.append((list(map(int, p[:6])), lab[p[6]]))
    assert len(sols) == 1003
    sols.sort(key=lambda s: sum(x**6 for x in s[0][:3]))
    keys = {key(t): c for t, c in sols}
    hq = scan(bq, 200, keys); h7 = scan(d7, 40, keys)
    assert len(hq) == 219 and all(keys[k] == 'V' for k in hq)
    assert len(h7) == 19 and all(keys[k] == 'S' for k in h7)
    h6 = scan(d6, 60, keys)
    for m, n in ((7, 2), (3, 5), (-4, 9)):
        t = d6(m, n); assert all(sum(x**r for x in t[:3]) == sum(x**r for x in t[3:]) for r in (1, 2, 6))
    assert len(h6) == 8 and all(keys[k] == 'S' for k in h6) and len(set(h6) & set(h7)) == 2, len(h6)
    out = []
    for i, (t, c) in enumerate(sols, 1):
        k = key(t)
        rec = {'i': i, 't': t, 'c': c, 'h': max(abs(x) for x in t), 'C': cvals(t)}
        if k in hq: rec['q'] = hq[k]
        if k in h7: rec['d7'] = h7[k]
        if k in h6: rec['d6'] = h6[k]
        out.append(rec)
    cnt = Counter(r['c'] for r in out)
    assert cnt == Counter({'V': 726, 'S': 131, 'X': 81, 'O': 65}), cnt
    # check against the Atlas hyperplane census (|C| <= 15)
    atlas = {'X': [5,0,6,5,4,6,0,11,3,5,1,2,3,1,1,5], 'V': [8,0,13,227,10,28,19,22,8,14,15,18,9,12,3,7],
             'S': [0,131,0,0,0,1,0,0,0,1,0,0,1,1,0,2], 'O': [0,1,3,1,0,0,2,3,0,2,0,3,1,0,0,0]}
    for c, row in atlas.items():
        mine = [sum(1 for r in out if r['c'] == c and C in r['C']) for C in range(16)]
        assert mine == row, (c, mine, row)
    # Y_7 to 10^6 (computations/Y_geometry/Y7_points_B1e6.txt): census points plus the ones above 10^5
    y7 = {}
    for line in open(os.path.join(RES, 'computations/Y_geometry/Y7_points_B1e6.txt')):
        t = list(map(int, line.split()[:6])); y7.setdefault(key(t), t)
    extra = [t for k, t in y7.items() if k not in keys]
    assert len(y7) == 35 and len(extra) == 2, (len(y7), len(extra))
    assert sum(1 for r in out if 7 in r['C'] and r['c'] != 'O') == 33
    # hyperplane curves on V (search to 30000)
    hc = json.load(open(os.path.join(RES, 'V_hyperplane_curves_M30000.json')))
    curves = [{'H': c['hyperplane'], 'deg': c['degree'], 'g': c['genus'], 'n': c['points'], 'rank': c['rank'],
               'cond': c['conductor'], 'ws': c['weierstrass'], 'pt': c['smallest']} for c in hc]
    # the twelve section orbits of degree <= 12 of the Brudno pencil (paper v5, Table 'sections'),
    # one representative each, as binary forms in (m, n); checked to satisfy the sextic identically
    bd = json.load(open(os.path.join(RES, 'applet/brudno_data.json')))
    secs = []
    for s in bd['sections']:
        if not s.get('rep'): continue
        F = s['forms']
        ev = lambda m, n: [sum(c * m**(len(f)-1-j) * n**j for j, c in enumerate(f)) for f in F]
        for m, n in ((1, 2), (3, -5), (7, 4)):
            t = ev(m, n); assert sum(x**6 for x in t[:3]) == sum(x**6 for x in t[3:]), s['name']
        secs.append({'orbit': s['orbit'], 'mw': s['mw'], 'deg': s['deg'], 'forms': F})
    assert [s['deg'] for s in secs] == [1, 2, 4, 5, 5, 6, 7, 8, 9, 10, 11, 11], [s['deg'] for s in secs]
    # ranks of the fibres of Choudhry's pencil that carry census points of S (height <= 30000)
    fib = json.load(open(os.path.join(RES, 'computations/choudhry_surface/fibre_ranks_W.json')))
    # rank [-1, -1] means the rank was not determined; it is shown as '?'
    chfib = Counter(('?' if v['rank'][0] < 0 else str(v['rank'][0]) if v['rank'][0] == v['rank'][1] else '%d-%d' % tuple(v['rank'])) for v in fib.values())
    assert all(k != '0' for k in chfib), chfib
    data = {'sols': out, 'sections': secs, 'chfib': dict(chfib), 'y7extra': [{'t': t, 'c': 'V', 'h': max(abs(x) for x in t)} for t in sorted(extra, key=lambda t: max(map(abs, t)))],
            'vcurves': curves}
    s = json.dumps(data, separators=(',', ':'))
    html = open(HTML).read()
    new = re.sub(r'/\*DATA-START\*/.*?/\*DATA-END\*/', lambda m: '/*DATA-START*/const DATA=' + s + ';/*DATA-END*/', html, flags=re.S)
    app = open(os.path.join(HERE, 'app.js')).read()
    new = re.sub(r'/\*APP-START\*/.*?/\*APP-END\*/', lambda m: '/*APP-START*/\n' + app + '\n/*APP-END*/', new, flags=re.S)
    if new != html:
        open(HTML, 'w').write(new); print('wrote', HTML, len(s), 'bytes of data')
    else:
        print('unchanged')

if __name__ == '__main__':
    main()
