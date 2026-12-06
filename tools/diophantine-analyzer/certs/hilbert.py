# Coupled reciprocity certificates (Hilbert symbols), transcribed from the self-contained proofs in
# github.com/II-eugene-II/diophantine-certificates (h_le_34/E851604_1, E6550800_1, E245655_16; Grechuk-Go Table 1, the
# three equations the single-identity checker cannot do: Proposition 9 and the two "coupled" ones).
# Writes certs/hilbert.json: for each equation a list of pairs (A, B) of polynomials with
#   A*TA = UA^2 - B*VA^2   (mod F)      ta: {T, U, V[, bez: {E, G, c}]}  (E*U + G*V = c mod F: p does not divide both U and V)
#   B*TB = UB^2 - A*VB^2   (mod F)      tb (when B is not constant)
#   L*A + M*B = c          (mod F)      cross (when both are not constant: a prime outside S divides at most one of them)
# The page (engine.js, hilbertVerify) checks the identities, finds the signs of A and B on the curve, the set S of primes, the
# local Hilbert symbols at p in S from the solutions modulo powers of p, and the product formula. This script checks the
# identities with SymPy as it writes them.
import json, os
import sympy as sp
x, y = sp.symbols('x y')
here = os.path.dirname(os.path.abspath(__file__))
P = lambda s: sp.expand(sp.sympify(s))
def mod0(e, F): return sp.reduced(sp.expand(e), [F], x, y)[1] == 0
def ident(F, A, B, T, U, V):
    assert mod0(A * T - U ** 2 + B * V ** 2, F), (A, B)
    return {'T': str(sp.expand(T)), 'U': str(sp.expand(U)), 'V': str(sp.expand(V))}
def bez(F, U, V, E, G, c):
    assert mod0(E * U + G * V - c, F); return {'E': str(sp.expand(E)), 'G': str(sp.expand(G)), 'c': str(c)}
def cross(F, A, B, L, M, c):
    assert mod0(L * A + M * B - c, F); return {'L': str(sp.expand(L)), 'M': str(sp.expand(M)), 'c': str(c)}
out = []

# E851604_1: x^4 + xy + x + y^3 + 2 = 0 (Grechuk–Go Proposition 9, eq. (33): y^3 + xy = x^4 + x + 2 after y -> -y)
F = P('x**4+x*y+x+y**3+2')
H1, T1, U1, V1 = P('x-y'), P('5*x**2+2*x*y+8*x+2*y**2+3'), P('x**2+x+2'), P('x+1')
H2, T2, U2, V2 = P('x**2+x-3*y'), P('9*x**4+28*x**3+2*x**2*y+32*x**2+2*x*y+22*x+6*y**2+3'), P('3*x**3+2*x**2-x-6'), P('5*x**2+8*x+3')
H3, T3, U3, V3 = P('-y-1'), P('x+y**2-y+1'), P('x**2'), sp.Integer(1)
U4, V4 = P('x**2-1'), x
lam, mu = P('-60*x**3-15*x**2*y-22*x**2-15*x*y**2+32*x*y+5*x+32*y**2-3'), P('15*x**3+13*x**2+9*x+1')
A, B = -H1, -H2
out.append({'eq': 'x^4 + x*y + x + y^3 + 2 = 0', 'name': 'E851604_1', 'src': 'Grechuk–Go, Proposition 9, equation (33) (three Hilbert symbols; repository proof h_le_34/E851604_1)', 'pairs': [
    {'A': str(A), 'B': str(B), 'ta': dict(ident(F, A, B, -T1, U1, V1), bez=bez(F, U1, V1, 1, -x, 2)),
     'tb': dict(ident(F, B, A, -T2, U2, V2), bez=bez(F, U2, V2, P('-35*x-146'), P('21*x**2+68*x-70'), 666)), 'cross': cross(F, A, B, -lam, -mu, 64)},
    {'A': str(H3), 'B': '-1', 'ta': ident(F, H3, -1, T3, U3, V3)},
    {'A': str(H3), 'B': '-2', 'ta': dict(ident(F, H3, -2, T3, U4, V4), bez=bez(F, U4, V4, -1, x, 1))}]})

# E6550800_1: x^4 + x + y^3 + 2y + 4 = 0 (Grechuk–Go §3.3, first coupled construction: y^3 + 2y = x^4 + x + 4; see the matcher for signs)
F = P('x**4+x+y**3+2*y+4')
H1 = P('-4*x-y-5'); T1 = P('256*x**4-64*x**3*y-16512*x**3+16*x**2*y**2+4208*x**2*y-54672*x**2-1072*x*y**2+8416*x*y-59504*x-764*y**2+3820*y-23163')
U1, V1 = P('-4*x**3+262*x**2+580*x+332'), sp.Integer(13)
H2, T2, U2, V2 = P('-y-1'), P('4*y**2-4*y+11'), P('2*x**2'), sp.Integer(1)
H3 = P('-x-y+6'); T3 = P('x**4-x**3*y-15*x**3+x**2*y**2+9*x**2*y+59*x**2-3*x*y**2-3*x*y+66*x-15*y**2-90*y+513')
U3, V3 = P('-x**3+2*x**2-x+72'), sp.Integer(19)
H4, T4, U4, V4 = P('-y-2'), P('y**2-2*y+5'), P('x**2'), sp.Integer(1)
l1, m1 = P('x**3-x**2-16*x*y-15*x+4*y**2-20*y-24'), P('-x**3+65*x**2+175*x+132')
l2, m2 = P('x**3+8*x**2-x*y+62*x+y**2+6*y+521'), P('-x**3-7*x**2-74*x-483')
A1, B1, A2, B2 = H1, 15 * H2, H3, -3 * H4
out.append({'eq': 'x^4 + x + y^3 + 2*y + 4 = 0', 'name': 'E6550800_1', 'src': 'Grechuk–Go, §3.3, first coupled construction (two Hilbert symbols; repository proof h_le_34/E6550800_1)', 'pairs': [
    {'A': str(A1), 'B': str(B1), 'ta': ident(F, A1, B1, T1, U1, V1), 'tb': ident(F, B1, A1, 15 * T2, 15 * U2, 15 * V2), 'cross': cross(F, A1, B1, 15 * l1, m1, 60)},
    {'A': str(A2), 'B': str(B2), 'ta': ident(F, A2, B2, T3, U3, V3), 'tb': ident(F, B2, A2, -3 * T4, 3 * U4, 3 * V4), 'cross': cross(F, A2, B2, 3 * l2, -m2, 3 * 4096)}]})

# E245655_16: x^4 + 2x + y^3 + y - 4 = 0 (Grechuk–Go §3.3, second coupled construction: y^3 + y = x^4 + 2x - 4)
F = P('x**4+2*x+y**3+y-4')
H1 = P('-2*x-y+4'); T1 = P('36*x**4-18*x**3*y-432*x**3+9*x**2*y**2+180*x**2*y+2457*x**2-72*x*y**2-864*x*y-5832*x+288*y**2+1152*y+6432')
U1, V1 = P('-3*x**3+24*x**2-120*x+144'), sp.Integer(16)
H2 = P('-x-2*y+5'); T2 = P('72*x**4-144*x**3*y-2025*x**3+288*x**2*y**2+3330*x**2*y+20979*x**2-5220*x*y**2-24732*x*y-96255*x+23364*y**2+58410*y+334725')
U2, V2 = P('-24*x**3+219*x**2-24*x+405'), sp.Integer(332)
l1, m1 = P('2*x**3-2*x**2-6*x*y+34*x+3*y**2+12*y-59'), P('-x**3+7*x**2-41*x+55')
A, B = -3 * H1, -3 * H2
out.append({'eq': 'x^4 + 2*x + y^3 + y - 4 = 0', 'name': 'E245655_16', 'src': 'Grechuk–Go, §3.3, second coupled construction (one Hilbert symbol; repository proof h_le_34/E245655_16)', 'pairs': [
    {'A': str(A), 'B': str(B), 'ta': ident(F, A, B, -3 * T1, 3 * U1, 3 * V1), 'tb': ident(F, B, A, -3 * T2, 3 * U2, 3 * V2), 'cross': cross(F, A, B, -l1, -m1, 81)}]})

json.dump(out, open(os.path.join(here, 'hilbert.json'), 'w'), indent=1, ensure_ascii=False)
print(len(out), 'certificates, all identities checked')

# into src/engine.js, between the HILBERT_CERTS markers
import re
eng = os.path.join(here, '..', 'src', 'engine.js'); s = open(eng).read()
block = 'const HILBERT_CERTS = [ // generated by certs/hilbert.py\n' + ''.join('  ' + json.dumps(r, ensure_ascii=False) + ',\n' for r in out) + '];'
s2 = re.sub(r'const HILBERT_CERTS = \[ // generated[\s\S]*?\n\];', lambda m: block, s, count=1)
assert s2 != s or block in s, 'marker missing'
open(eng, 'w').write(s2)
