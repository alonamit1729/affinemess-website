"""Closed-form coordinates entered in the frame of a larger set, moved into the frame of the item's decimals.

Thirteen items of (7,4), cards 7 to 18 and 41, take their closed forms from the set they are part of (the nine-point
four-distance set, the square with four apexes, the pentagon with its inner pentagon, Lan–Wei's fig. 741), while
exactify.py puts each item's decimal coordinates in a frame found from its own seven points.  The closed forms then
described a similar copy of the decimals, and the page printed the two side by side: A (−1, 0) ≈ (1, 0).

to_item_frame(exact, coords, frame) returns the closed forms in the frame of the decimals:

 1. The similarity z -> a z + b (or a z̄ + b) that carries the closed forms onto the decimals is found exactly, from
    two points whose coordinates the frame fixes: in a regular N-gon frame, points on the unit circle at multiples
    of 2π/N.
 2. Every point is moved exactly (SymPy) and written in the notation of the page.
 3. Checks, all of which must pass: each new string, parsed again, equals the moved point exactly (the minimal
    polynomial of the difference is x), and agrees with the decimal coordinate to 1e-9.  So the new closed forms are
    an exactly similar copy of the old ones, with the same point labels, in the frame the item names.

    python3 reframe_exact.py     rewrites data/applet_data.json (only items whose closed forms disagree with their
                                 decimals; it does nothing the second time), then build_exact_alg.py, build_html.py

build_data2.py calls to_item_frame for the same items, so a rebuild from scratch gives the same strings.
build_exact_alg.py stops if an item's closed forms and decimals disagree.  (sympy)
"""
import cmath, json, math, os, sys
from fractions import Fraction
HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import sympy as sp
from build_exact_alg import to_sympy
from exactify import trig_exact

X = sp.Symbol('x')
S3, S5 = sp.sqrt(3), sp.sqrt(5)
M = '−'                                  # the page's minus sign

def is_zero(e):
    """exactly zero: the minimal polynomial of an algebraic number is x only for 0"""
    return sp.minimal_polynomial(e, X) == X

_val = {}
def val(s):
    """the closed form s as a double (cached: the catalogs repeat a few hundred strings)"""
    if s not in _val: _val[s] = float(sp.N(to_sympy(s), 30))
    return _val[s]

def agree(exact, coords, tol=1e-6):
    """the test of build_exact_alg.py: closed forms and decimals name the same numbers"""
    return all(abs(val(e) - float(q)) <= tol * max(1, abs(val(e)))
               for P, Q in zip(exact, coords) if P for e, q in zip(P, Q) if e is not None)

def rat(f):
    f = Fraction(f)
    s = str(abs(f.numerator)) + ('/%d' % f.denominator if f.denominator != 1 else '')
    return (M if f < 0 else '') + s

def q3_string(v):
    """a + b√3 with a, b in Z/4, as the page writes it; None if v is not of that form"""
    val = float(sp.N(v, 30)); hit = None
    for k in range(-24, 25):
        b = Fraction(k, 4); a4 = (val - float(b) * 3 ** .5) * 4
        if abs(a4 - round(a4)) < 1e-9:
            a = Fraction(round(a4), 4)
            if hit is None or abs(a) + abs(b) < abs(hit[0]) + abs(hit[1]): hit = (a, b)
    if hit is None: return None
    a, b = hit
    if not b: return rat(a)
    root = lambda c: (M if c < 0 else '') + ('' if abs(c.numerator) == 1 else str(abs(c.numerator))) + '√3' + ('/%d' % c.denominator if c.denominator != 1 else '')
    if not a: return root(b)
    if abs(a) == abs(b) and a.denominator != 1:          # (√3−1)/2, −(√3+1)/2, ...
        n, den = abs(a.numerator), a.denominator
        if n == 1:
            inner = '√3' + ('+' if (a > 0) == (b > 0) else M) + '1'
            return (M if b < 0 else '') + '(' + inner + ')/%d' % den
    return rat(a) + (M if b < 0 else '+') + root(abs(b))

RADII = [(sp.Integer(1), None), ((3 - S5) / 2, '(3−√5)/2'), ((3 + S5) / 2, '(3+√5)/2')]

def point_strings(x, y, N):
    """closed forms of the coordinates x, y (real SymPy numbers) of a point, in the page's notation"""
    sx, sy = q3_string(x), q3_string(y)
    if sx is not None and sy is not None: return sx, sy
    w = complex(float(sp.N(x, 30)), float(sp.N(y, 30)))
    for R, name in RADII:                                # R·(cos, sin) at a multiple of π/N
        if abs(abs(w) - float(R)) > 1e-9: continue
        k = cmath.phase(w) / (math.pi / N)
        if abs(k - round(k)) > 1e-7: continue
        k = round(k) % (2 * N)
        if name is None:
            return trig_exact(k // 2, N) if k % 2 == 0 else ('cos(%dπ/%d)' % (k, N), 'sin(%dπ/%d)' % (k, N))
        if k % N == 0: return ((M if k else '') + name, '0')
        return ('%s·cos(%dπ/%d)' % (name, k, N), '%s·sin(%dπ/%d)' % (name, k, N))
    raise ValueError('no closed form in the page\'s notation for (%s, %s)' % (x, y))

def to_item_frame(exact, coords, frame):
    """the closed forms `exact` (one [x, y] per point), moved into the frame of the decimal coordinates `coords`"""
    if agree(exact, coords): return [list(P) for P in exact]
    if '-gon frame' not in frame: raise ValueError('only regular polygon frames are handled: ' + frame)
    assert all(P and None not in P for P in exact), 'partial closed forms in another frame'
    N = int(frame.split('-gon')[0].split()[-1])
    E = [(to_sympy(a), to_sympy(b)) for a, b in exact]
    En = [complex(val(a), val(b)) for a, b in exact]
    D = [complex(float(x), float(y)) for x, y in coords]
    # points that the frame fixes exactly: on the unit circle, at a multiple of 2π/N
    fixed = {}
    for i, d in enumerate(D):
        k = cmath.phase(d) / (2 * math.pi / N)
        if abs(abs(d) - 1) < 1e-9 and abs(k - round(k)) < 1e-7:
            k = round(k) % N; fixed[i] = (sp.cos(2 * sp.pi * k / N), sp.sin(2 * sp.pi * k / N))
    assert len(fixed) >= 3, 'the frame fixes fewer than three points'
    i, j = sorted(fixed)[:2]
    for s in (1, -1):                                    # s = -1: the copy is a mirror image
        fn = (lambda z: z.conjugate()) if s < 0 else (lambda z: z)
        an = (D[i] - D[j]) / (fn(En[i]) - fn(En[j])); bn = D[i] - an * fn(En[i])
        if max(abs(an * fn(e) + bn - d) for e, d in zip(En, D)) < 1e-8: break
    else: raise ValueError('the closed forms are not a similar copy of the decimals')
    # z -> a z + b on the points (x, s y), in real arithmetic: a = (F_i - F_j) / (E_i - E_j)
    wx, wy = E[i][0] - E[j][0], s * (E[i][1] - E[j][1])
    vx, vy = fixed[i][0] - fixed[j][0], fixed[i][1] - fixed[j][1]
    den = wx ** 2 + wy ** 2
    ar, ai = (vx * wx + vy * wy) / den, (vy * wx - vx * wy) / den
    move = lambda x, y: (ar * x - ai * s * y, ai * x + ar * s * y)
    mx, my = move(*E[i]); bx, by = fixed[i][0] - mx, fixed[i][1] - my
    out = []
    for x, y in E:
        mx, my = move(x, y); px, py = sp.simplify(mx + bx), sp.simplify(my + by)
        sx, sy = point_strings(px, py, N)
        assert is_zero(to_sympy(sx) - px) and is_zero(to_sympy(sy) - py), (sx, sy, 'is not the moved point')
        out.append([sx, sy])
    for k, (fx, fy) in fixed.items():                    # the frame's own points come out as the frame says
        assert is_zero(to_sympy(out[k][0]) - fx) and is_zero(to_sympy(out[k][1]) - fy)
    assert agree(out, coords, 1e-9), 'the moved closed forms do not match the decimals'
    return out

def main():
    import datautil
    fn = os.path.join(HERE, 'data', 'applet_data.json')
    data = json.load(open(fn, encoding='utf-8'))          # as stored: the big cells' items are in data/catalogs/
    full = datautil.load(fn)
    done = []
    for key, cat in full['cats'].items():
        for i, it in enumerate(cat['items']):
            if not it.get('exact') or agree(it['exact'], it['coords']): continue
            assert data['cats'][key]['items'], 'an item of a catalog stored in data/catalogs/: %s#%d' % (key, i + 1)
            data['cats'][key]['items'][i]['exact'] = to_item_frame(it['exact'], it['coords'], it['frame'])
            done.append('%s#%d' % (key, i + 1))
    if done:
        open(fn, 'w', encoding='utf-8').write(json.dumps(data, ensure_ascii=False, separators=(',', ':')))
    print('closed forms moved into the frame of the decimals:', ', '.join(done) if done else 'none (nothing to do)')

if __name__ == '__main__':
    main()
