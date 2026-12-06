# Grechuk–Go (arXiv:2610.18916), Table 2: H, U, V, d for 19 equations of Table 1 (two rows = both identities are used).
# Computes T (H·T ≡ U² + dV² mod F), the common factor R of U and V, and the Bezout data E·U + G·V = c·R; writes table2.json.
#   python3 certs/table2.py   (then certs/make_catalog.py)
import json, os
from sympy import symbols, sympify, expand, Poly, invert, rem, together, fraction, gcd, gcdex, QQ, lcm, Rational, factor_list, div
x, y = symbols('x y')
here = os.path.dirname(os.path.abspath(__file__))
S = lambda s: sympify(s.replace('^', '**'))
ROWS = [  # equation, d, H, U, V  (transcribed from Table 2)
 ('y^3 + y^2 + x*y = x^4 + 1', 1, 'x^2+2*x+2*y', 'x^3+3*x^2+2', '2-3*x^2'),
 ('y^3 + x*y = x^4 + x + 3', 2, '2*x^2-5*x+y^2+2*y*(x-2)+6', 'x^4-2*x^3+2*x^2-3*x+11', '2*(x^3-3*x^2+7*x-4)'),
 ('y^3 + x*y = x^4 + x + 3', 2, '4*x^2+4*x+4*y^2+5*y+3', '4*(8*x^4-11*x^2+2*x-10)', '4*(13-16*x^2)'),
 ('y^3 + x*y = x^4 - x - 3', -3, 'x^2+4*x+2*y+1', 'x^3+6*x^2+25*x+22', '3*x^2+14*x+13'),
 ('y^3 + x*y = x^4 + x - 3', 2, '8*x^2-2*x+y^2+2*y*(x+2)+11', '(x^2+2)*(x^2-20*x+12)', '(5*x+11)*(x^2+2)'),
 ('y^3 + x*y + y = x^4 - x + 1', 2, '-4*x+2*y+5', '8*x-11', '2*(x^2-4*x+2)'),
 ('y^3 + y^2 = x^4 + x + 4', 7, '2*x+y+3', '2*x^2+8*x+9', '2*x+1'),
 ('y^3 - y^2 = x^4 + 2*x + 2', -2, 'x^2-2*x+2*y-3', 'x^3-3*x^2+11*x-5', '3*x^2-8*x+3'),
 ('y^3 + y^2 = x^4 + 2*x - 2', -6, '-2*y+(x-1)^2', '(x-1)^3-4', 'x^2+1'),
 ('y^3 - y^2 + x*y = x^4 + 2', -5, 'x^2+5*x-2*y+5', '2*x^3+15*x^2+35*x+19', '3*x^2+3*x+5'),
 ('y^3 + y = x^4 + x + 6', 7, '3*x^2+6*x+2*y^2-y*(x-2)+8', '5*x^4+11*x^3+13*x^2+8', 'x^4-3*x^3-13*x^2-20*x-8'),
 ('y^3 + y = x^4 + x - 6', 3, '3*x^2-3*x+y^2+y*(2*x+1)+5', '2*x^4-10*x^3+11*x^2-19*x-11', '4*x^3-3*x^2+9*x-15'),
 ('y^3 + y = x^4 + 2*x + 4', -2, '-2*x+y+2', 'x^2-4*x+8', '2*x-5'),
 ('y^3 + x*y = x^4 + x + 4', 3, 'y-1', 'x^2', '1'),
 ('y^3 + x*y = x^4 + x + 4', 6, '4*x+2*y+3', '4*(x^2+4*x+2)', '3'),
 ('y^3 + x*y = x^4 - x - 4', 3, 'x^2+y^2+y*(x-2)+4', '2*x^4-2*x^3-2*x^2-7*x-4', '2*x^3+5*x-4'),
 ('y^3 + x*y = x^4 + x^2 + 2', -2, '-4*x+2*y+1', '2*(2*x^2-8*x+7)', '3*(4*x-3)'),
 ('y^3 + x*y = x^4 + x^2 + 2', -210, '20*x+10*y-19', '10*(10*x^2+40*x-11)', '40*x-17'),
 ('y^3 + y^2 + y = x^4 + x + 2', -21, '2*x^2-x*y+7*x+y^2+7', '2*x^4+5*x^3+31*x^2+57*x+39', 'x^3+x^2-x-3'),
 ('y^3 + y^2 - y = x^4 + x + 2', 7, 'x+2*y+2', '16*x^2+x+2', '3*(x+2)'),
 ('y^3 - y = x^4 - x^2 + x + 2', 7, 'x^2+x+y', '2*x^3+3*x^2+1', 'x^2-1'),
 ('y^3 - y = x^4 - x^2 + x + 2', 7, '3*x+8*y+2', '5*x^2-13*x-58', '17*x^2+x-6'),
 ('y^3 - y = x^4 - x^2 + x - 2', -5, 'x^2+x-2*y-3', '2*x^3+3*x^2-15*x-7', 'x^2-5*x-3'),
]
def ints(e): return all(Rational(c).q == 1 for c in Poly(e, x, y).coeffs())
def one(eq, d, Hs, Us, Vs):
    L, R_ = eq.split('='); F = expand(S(L) - S(R_)); H, U, V = expand(S(Hs)), expand(S(Us)), expand(S(Vs))
    N = expand(U ** 2 + d * V ** 2)
    T = rem(expand(N * invert(H, F, y)), F, y); num, den = fraction(together(T)); T = expand(num / den)
    assert Poly(den, x, y).total_degree() == 0 and ints(T), (eq, 'T not integral', T)
    assert expand(rem(expand(H * T - N), F, y)) == 0
    g = gcd(U, V) if V != 0 else U
    g = Poly(g, x).primitive()[1].as_expr() if Poly(g, x).degree() > 0 else 1
    Rf = [str(f) for f, e in factor_list(g)[1] for _ in range(e)] if g != 1 else []
    U1, V1 = expand(div(U, g, x)[0]), expand(div(V, g, x)[0])
    if Poly(V1, x).degree() <= 0 and V1 != 0:
        E, G = 0, 1; c = V1  # V' is a constant
    else:
        s_, t_, h = gcdex(Poly(U1, x, domain=QQ), Poly(V1, x, domain=QQ)); assert h.degree() == 0
        den = 1
        for q in s_.coeffs() + t_.coeffs(): den = lcm(den, Rational(q).q)
        E, G = expand(s_.as_expr() * den / h.as_expr()), expand(t_.as_expr() * den / h.as_expr()); c = expand(E * U1 + G * V1)
    c = Rational(c); assert c.q == 1
    if c < 0: E, G, c = expand(-E), expand(-G), -c
    st = lambda e: str(e).replace('**', '^').replace(' ', '')
    return dict(H=st(H), T=st(T), U=st(U), V=st(V), d=d, E=st(E), G=st(G), c=str(int(c)), **({'Rf': [st(f) for f in Rf]} if Rf else {}))
out = {}
for eq, d, Hs, Us, Vs in ROWS:
    out.setdefault(eq, []).append(one(eq, d, Hs, Us, Vs))
res = [dict(eq=eq, ids=ids, src='Grechuk–Go, Table 2' + (' (two identities)' if len(ids) > 1 else '')) for eq, ids in out.items()]
json.dump(res, open(os.path.join(here, 'table2.json'), 'w'), indent=1, ensure_ascii=False)
print(len(res), 'equations')
