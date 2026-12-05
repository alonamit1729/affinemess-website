"""Minimal polynomials and isolating intervals for the closed-form coordinates of the table's configurations.

The catalog items carry their exact coordinates as closed-form strings (`exact`: '√3/2', 'cos(2π·7/9)',
'(3−√5)/2·sin(3π/5)', ...).  There are only a few hundred distinct strings, so this script turns each one into
an algebraic number in the usual exact form, once:

    "√3/2": {"poly": [4, 0, -3], "iso": ["3/4", "7/8"]}

`poly` is the minimal polynomial over Q, integer coefficients from the leading one down (primitive, leading
coefficient positive); `iso` is an interval with rational endpoints that contains exactly one real root of
`poly`, the coordinate (sympy's exact real-root isolation, refined to width below 1e-6; a rational number gets
the degenerate interval [r, r]).  Every string is checked against the decimal coordinate stored beside it in
every item that uses it (a few hand-entered items give their closed forms for a similar copy of the decimal
coordinates, with the same point labels: they are listed under `own_frame`, after checking that the closed forms
realize the item's distance pattern).  `v` is the value as a double.  The result, data/exact_alg.json, is embedded in the page by build_html.py and used by
the page's JSON export.

    python3 tools/fixed-distances/build_exact_alg.py          (needs sympy)
"""
import json, os, re, sys
from fractions import Fraction
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import datautil
import sympy as sp
from sympy.parsing.sympy_parser import parse_expr, standard_transformations, implicit_multiplication_application

X = sp.Symbol('x')
TR = standard_transformations + (implicit_multiplication_application,)

def to_sympy(s):
    t = s.replace('−', '-').replace('·', '*').replace('π', '*pi')
    t = re.sub(r'√(\d+)', r'sqrt(\1)', t)
    t = re.sub(r'√\(', 'sqrt(', t)
    t = re.sub(r'\(\*pi', '(pi', t).replace('**pi', '*pi')
    t = re.sub(r'^\*pi', 'pi', t)
    if '√' in t: raise ValueError('unparsed root in ' + s)
    return parse_expr(t, transformations=TR, local_dict={'pi': sp.pi, 'sqrt': sp.sqrt, 'cos': sp.cos, 'sin': sp.sin})

def alg(s):
    e = to_sympy(s)
    p = sp.Poly(sp.minimal_polynomial(e, X), X)
    c = [int(a) for a in p.all_coeffs()]
    if c[0] < 0: c = [-a for a in c]
    val = sp.N(e, 40)
    if p.degree() == 1:
        r = Fraction(-c[1], c[0]); return {'poly': c, 'iso': [str(r), str(r)]}, float(val)
    ivs = [iv for iv, _ in sp.Poly(c, X).intervals(eps=sp.Rational(1, 10**6))]
    hit = [(a, b) for a, b in ivs if a <= val <= b]
    assert len(hit) == 1, (s, ivs, val)
    a, b = hit[0]
    return {'poly': c, 'iso': [str(sp.Rational(a)), str(sp.Rational(b))]}, float(val)

def main():
    data = datautil.load(os.path.join(HERE, 'data', 'applet_data.json'))
    strings = sorted({e for cat in data['cats'].values() for it in cat['items'] if it.get('exact')
                      for P in it['exact'] if P for e in P if e is not None})
    alg_of, val = {}, {}
    for s in strings:
        alg_of[s], val[s] = alg(s)
        alg_of[s]['v'] = repr(val[s])
    # every item: the closed forms either agree with the decimal coordinates point by point, or (a few hand-entered
    # items) describe a similar copy with the same point labels; the second kind is listed, and checked to have the
    # same distance pattern as the item
    mismatch = []
    for key, cat in data['cats'].items():
        for i, it in enumerate(cat['items']):
            if not it.get('exact'): continue
            agree = all(abs(val[e] - float(q)) <= 1e-6 * max(1, abs(val[e]))
                        for P, Q in zip(it['exact'], it['coords']) if P for e, q in zip(P, Q) if e is not None)
            if agree: continue
            assert all(P and None not in P for P in it['exact']), (key, i + 1, 'partial closed forms in another frame')
            E = [(val[a], val[b]) for a, b in it['exact']]
            assert pattern(E) == it['cls'], (key, i + 1, 'closed forms do not realize the distance pattern')
            mismatch.append(f'{key}#{i + 1}')
    out = {'alg': alg_of, 'own_frame': mismatch}
    fn = os.path.join(HERE, 'data', 'exact_alg.json')
    new = json.dumps(out, ensure_ascii=False, separators=(',', ':'), sort_keys=True)
    if not os.path.exists(fn) or open(fn, encoding='utf-8').read() != new:
        open(fn, 'w', encoding='utf-8').write(new)
    print(len(alg_of), 'closed forms,', len(mismatch), 'items with closed forms in their own frame ->', fn, os.path.getsize(fn),
          'bytes; max degree', max(len(a['poly']) - 1 for a in alg_of.values()))

def pattern(P):
    """distance classes of the pairs (i, j), i < j, in lexicographic order, numbered by increasing distance"""
    import itertools, math
    D = [math.dist(P[i], P[j]) for i, j in itertools.combinations(range(len(P)), 2)]
    u = []
    for x in sorted(D):
        if not u or x - u[-1] > 1e-6 * max(1, x): u.append(x)
    return [min(range(len(u)), key=lambda k: abs(u[k] - x)) for x in D]

if __name__ == '__main__':
    main()
