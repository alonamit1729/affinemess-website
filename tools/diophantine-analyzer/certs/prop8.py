# Grechuk–Go (arXiv:2610.18916), Proposition 8: y^3 + xy = x^4 + 4, as a checkable certificate (construction by Dot, 2026-12-06).
# U and V share the factor A = x^2 + 2x + 2, whose primes have (-1/p) = 1, not the (-3/p) = -1 we need, so the plain Bezout
# E U + G V = c R does not bound p. Instead E U + G V + J H + N T = 1320 (mod F) with all four of H, T, U, V, and a separate
# nonvanishing identity K U + L V = S with S = 165 A > 0 shows U and V never vanish together.
#   python3 certs/prop8.py   -> certs/extra.json (then certs/make_catalog.py)
import json, os
from sympy import symbols, expand, rem
x, y = symbols('x y')
here = os.path.dirname(os.path.abspath(__file__))
F = y**3 + x*y - x**4 - 4
A = x**2 + 2*x + 2; P = x + 1; B = x**2 - 2*x - 2
L = P - 4*A; M = -A*B
H = y**2 + y + 4*A
T = 4*(L**2 + (y - 1)*(L*y + L - M))
U = A*(2*x**2 - 4*x - 19); V = 5*A*(2*x + 1)
Z = (x + 2)*P
Q = -12*P + 4 + 32*A - 4*H - B*(2 - y)
W = 4*(A - 3 + Z*Q)
E, G, J, N = 10*W, -(2*x - 5)*W, -660*Z*(x + y), 165*Z
K, Lk, S = -10, 2*x - 5, 165*A
modF = lambda e: expand(rem(expand(e), F, y))
assert modF(H*T - U**2 - 3*V**2) == 0, 'norm identity'
assert modF(E*U + G*V + J*H + N*T - 1320) == 0, 'prime-support identity'
assert expand(K*U + Lk*V - S) == 0, 'nonvanishing identity'
st = lambda e: str(expand(e)).replace('**', '^').replace(' ', '')
cert = dict(eq='y^3 + x*y = x^4 + 4', src='Grechuk–Go, Proposition 8 (checkable certificate by Dot)',
            ids=[dict(H=st(H), T=st(rem(expand(T), F, y)), U=st(U), V=st(V), d=3, E=st(rem(expand(E), F, y)), G=st(rem(expand(G), F, y)),
                      J=st(J), N=st(N), c='1320', nz=dict(K=st(K), L=st(Lk), S=st(S)))])
json.dump([cert], open(os.path.join(here, 'extra.json'), 'w'), indent=1, ensure_ascii=False)
print('ok')
