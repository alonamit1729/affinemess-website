#!/usr/bin/env python3
"""Replay a Diophantine Analyzer proof card (https://affinemess.com/diophantine-analyzer.html).
Run it in the browser, nothing to install:
https://colab.research.google.com/github/alonamit1729/affinemess-website/blob/main/tools/diophantine-analyzer/replay/replay_card.ipynb

    python3 replay_card.py card.json [--bound 200] [--max-work 2000000]

Needs Python 3 and SymPy. Independent of the Analyzer: it reads the problem from the card and rechecks each claim
from scratch. Every claim carries a basis:
  verified  - computed by the Analyzer; rechecked by this script where this script knows how (see below)
  cited     - proved in a published source or by an outside computation; the reference is printed, not rechecked
  searched  - a search up to a bound, not a proof; rerun here up to a (smaller) bound
What is rechecked:
  solutions               every listed solution satisfies the equations, the denominators and the constraints
  congruence              no solution (primitive, or after homogenizing, where the card says so) modulo m
  reciprocity-certificate the identities A*TA = UA^2 - B*VA^2, B*TB = UB^2 - A*VB^2, the Bezout and cross identities
  quadratic-certificate   the polynomial identities H*T = U^2 + d*V^2, the Bezout identity E*U + G*V (+ J*H + N*T) = c*R
                          and any nonvanishing identity K*U + L*V = S, each modulo the equation (exact division);
                          the sign of H and the residue checks of the certificate are not rechecked here
  classification          the equation's normalized form is the one the card cites (the key of the cited class)
  proof-rule              the triangle-area rule: a^2 + b^2 - c^2 and ab - 2 delta q^2 are the stated combinations of
                          the equations, |delta| = d r^2, Tunnell's counts for d differ, and q is a monomial (the theorem
                          itself, Fermat / Tunnell with Coates-Wiles, is cited)
  family                  an explicit family: the coordinates satisfy the equations identically and meet the
                          constraints for all large parameters (Pell: the unit's norm; norm forms: the norm identity)
  search                  an exhaustive search over the bounded variables up to min(card bound, --bound), solving
                          exactly for the remaining variable; every solution found must be on the card's list
Exit status 1 if any check fails. The format is specified in SPEC.md and proof-card.schema.json beside this script;
with the jsonschema package installed the card is validated against the schema first.
"""
import json, math, sys, itertools
from fractions import Fraction
import sympy as sp

args = sys.argv[1:]
if not args or args[0] in ('-h', '--help'): print(__doc__); sys.exit(0)
opt = lambda k, d: int(args[args.index(k) + 1]) if k in args else d
BOUND, WORK = opt('--bound', 200), opt('--max-work', 2_000_000)
card = json.load(open(args[0]))
# The card format: SPEC.md and proof-card.schema.json beside this script. Any 1.x card is read; cards made before
# versioning (2026-12-06) carry no schema_version and are read as 1.0. A different major version is refused.
ver = str(card.get('schema_version', '1.0'))
if ver.split('.')[0] != '1': sys.exit(f'This script reads proof cards of schema version 1.x; this card is version {ver}.')
try:
    import os, jsonschema
    _sp = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'proof-card.schema.json')
    if os.path.exists(_sp) and 'schema_version' in card:
        _errs = list(jsonschema.Draft202012Validator(json.load(open(_sp))).iter_errors(card))
        if _errs: sys.exit('The card does not match proof-card.schema.json: ' + '; '.join(e.message + ' at /' + '/'.join(map(str, e.absolute_path)) for e in _errs[:5]))
except ImportError: pass  # jsonschema is optional: without it the structure is checked only as the claims are read
prob = card['problem']
names = prob['variables']
X = sp.symbols(names)
loc = {n: s for n, s in zip(names, X)}
P = lambda s: sp.expand(sp.sympify(s.replace('^', '**'), locals=loc))
eqs = [P(e.split('=')[0]) - P(e.split('=')[1]) for e in prob['equations']]
dens = [P(d) for d in prob.get('denominators_nonzero', [])]
cons = set(prob.get('constraints', []))
expv = [loc[v] for v in prob.get('exponent_variables', [])]  # since 1.2: variables in exponents range over n >= 0
dom = prob['domain']
fails = 0
def report(ok, what):
    global fails
    tag = {True: 'PASS', False: 'FAIL', None: 'NOT REPLAYED'}[ok]
    if ok is False: fails += 1
    print(f'  [{tag}] {what}')

def ok_point(vals):
    sub = dict(zip(X, vals))
    if any(e.subs(sub) != 0 for e in eqs): return 'an equation fails'
    if any(d.subs(sub) == 0 for d in dens): return 'a denominator vanishes'
    if dom == 'Z' and any(v.q != 1 for v in vals): return 'not an integer'
    if any(sub[x] < 0 for x in expv): return 'a negative exponent'
    if 'positive' in cons and any(v <= 0 for v in vals): return 'not positive'
    if 'nonneg' in cons and any(v < 0 for v in vals): return 'negative'
    if 'nonzero' in cons and any(v == 0 for v in vals): return 'a zero'
    if 'distinct' in cons and len(set(vals)) < len(vals): return 'not distinct'
    if 'primitive' in cons and dom == 'Z' and math.gcd(*[int(v) for v in vals]) != 1: return 'not primitive'
    return None

def check_solutions(c):
    bad = []
    for s in card['solutions']:
        vals = [sp.Rational(Fraction(v)) for v in s['values']]
        why = ok_point(vals)
        if why: bad.append((s['values'], why))
    report(not bad, f"{len(card['solutions'])} solution(s) substituted exactly" + (f'; failing: {bad[:5]}' if bad else ''))

def check_congruence(c):
    m, p = c['modulus'], c['prime']
    polys, n = eqs, len(X)
    if c.get('homogenized'):
        z = sp.Symbol('z_hom'); vs = list(X) + [z]; polys = []
        for e in eqs:
            pe = sp.Poly(e, *X); D = pe.total_degree()
            polys.append(sp.expand(sum(co * sp.prod([v ** k for v, k in zip(X, mon)]) * z ** (D - sum(mon)) for mon, co in pe.terms())))
        n += 1
    else: vs = list(X)
    sep = not c.get('primitive') and not c.get('homogenized') and len(polys) == 1 and all(sum(1 for k in mon if k) <= 1 for mon in sp.Poly(polys[0], *vs).monoms())
    if sep:  # separable: the residues of a sum of one-variable polynomials are a convolution of per-variable residue sets
        pe = sp.Poly(polys[0], *vs); reach = {int(pe.coeff_monomial(1)) % m}
        for i, v in enumerate(vs):
            gi = sum(co * v ** mon[i] for mon, co in pe.terms() if mon[i])
            if gi == 0: continue
            vals = {int(gi.subs(v, x)) % m for x in range(m)}; reach = {(r + w) % m for r in reach for w in vals}
        report(0 not in reach, f'no solution modulo {m}: the equation is a sum of one-variable polynomials, and adding their residue sets never reaches 0' if 0 not in reach else f'0 is reachable modulo {m}')
        return
    if m ** n > WORK: report(None, f'modulus {m} in {n} variables: {m ** n} residue tuples exceed --max-work'); return
    fs = [sp.lambdify(vs, e, 'math') for e in polys]
    for t in itertools.product(range(m), repeat=n):
        if c.get('primitive') and all(v % p == 0 for v in t): continue
        if all(int(f(*t)) % m == 0 for f in fs):
            report(False, f'a solution modulo {m} exists: {t}'); return
    report(True, f"no {'primitive ' if c.get('primitive') else ''}solution modulo {m}" + (' after homogenizing' if c.get('homogenized') else '') + f' ({m ** n} residue tuples checked)')

def divisible(f, F):
    q, r = sp.reduced(sp.expand(f), [F], *X)
    return r == 0

def check_quadratic(c):
    if len(eqs) != 1 or len(X) != 2: report(False, 'a quadratic certificate needs one equation in two variables'); return
    F = eqs[0]; ren = c['variables']
    cx, cy = sp.symbols('x y')
    sub = {cx: loc[ren['x']], cy: loc[ren['y']]}
    Q = lambda s: sp.expand(sp.sympify(str(s).replace('^', '**'), locals={'x': cx, 'y': cy}).subs(sub, simultaneous=True))
    cert = c['certificate']
    ids = cert.get('ids') or [cert]
    for k, I in enumerate(ids, 1):
        H, T, U, V, E, G = (Q(I[key]) for key in 'HTUVEG'); d = int(I['d']); cc = int(I['c'])
        J = Q(I['J']) if I.get('J') else 0; N = Q(I['N']) if I.get('N') else 0
        R = sp.prod([Q(f) for f in I.get('Rf', [])]) if I.get('Rf') else 1
        tag = f' (identity {k})' if len(ids) > 1 else ''
        report(divisible(H * T - U ** 2 - d * V ** 2, F), f'H*T - U^2 - {d}*V^2 is a multiple of the equation{tag}')
        report(cc != 0 and divisible(E * U + G * V + J * H + N * T - cc * R, F), f"E*U + G*V{' + J*H + N*T' if I.get('J') or I.get('N') else ''} - {cc}*R is a multiple of the equation{tag}")
        if I.get('nz'):
            K, L, S = (Q(I['nz'][key]) for key in 'KLS')
            report(divisible(K * U + L * V - S, F), f'K*U + L*V - S is a multiple of the equation{tag}')
            xs = loc[ren['x']]
            roots = [r for r in sp.Poly(S, xs).ground_roots()] if S.free_symbols <= {xs} else None
            report(roots is not None and not any(sp.Integer(r) == r for r in roots), f'S = {S} has no integer root{tag}')
    report(None, 'the sign of H and the residue checks (Jacobi symbols on the solutions modulo p^a): rechecked by the Analyzer only')

def check_reciprocity(c):
    if len(eqs) != 1 or len(X) != 2: report(False, 'a reciprocity certificate needs one equation in two variables'); return
    F = eqs[0]; ren = c['variables']; sg = c.get('signs') or {'x': 1, 'y': 1}
    cx, cy = sp.symbols('x y')
    sub = {cx: sg['x'] * loc[ren['x']], cy: sg['y'] * loc[ren['y']]}
    Q = lambda s: sp.expand(sp.sympify(str(s).replace('^', '**'), locals={'x': cx, 'y': cy}).subs(sub, simultaneous=True))
    pairs = c['certificate']['pairs']
    for k, pr in enumerate(pairs, 1):
        tag = f' (pair {k})' if len(pairs) > 1 else ''
        A, B = Q(pr['A']), Q(pr['B'])
        for nm, Xp, Yp, side in (('A', A, B, pr.get('ta')), ('B', B, A, pr.get('tb'))):
            if not side: continue
            T, U, V = Q(side['T']), Q(side['U']), Q(side['V'])
            report(divisible(Xp * T - U ** 2 + Yp * V ** 2, F), f'{nm}*T{nm} - U{nm}^2 + {"B" if nm == "A" else "A"}*V{nm}^2 is a multiple of the equation{tag}')
            if side.get('bez'):
                b = side['bez']; report(int(b['c']) != 0 and divisible(Q(b['E']) * U + Q(b['G']) * V - int(b['c']), F), f'Bezout E*U{nm} + G*V{nm} = {b["c"]} on the curve{tag}')
        if pr.get('cross'):
            cr = pr['cross']; report(int(cr['c']) != 0 and divisible(Q(cr['L']) * A + Q(cr['M']) * B - int(cr['c']), F), f'L*A + M*B = {cr["c"]} on the curve{tag}')
    report(None, f"signs of A and B and the local Hilbert symbols at S = {{{', '.join(c.get('primes', []))}}}: rechecked by the Analyzer only")

def class_key(f):
    pe = sp.Poly(f, *X); terms = [(int(co), m[0], m[1]) for m, co in pe.terms()]
    g = 0
    for co, i, j in terms: g = math.gcd(g, abs(co))
    best = None
    for sw in (0, 1):
        for sx in (1, -1):
            for sy in (1, -1):
                for s in (1, -1):
                    t = sorted(((j, i) if sw else (i, j)) + (co // g * s * sx ** i * sy ** j,) for co, i, j in terms)
                    k = ';'.join(f'{co},{i},{j}' for i, j, co in t)
                    if best is None or k < best: best = k
    return best

def check_classification(c):
    if len(eqs) != 1 or len(X) != 2: report(False, 'not one equation in two variables'); return
    k = class_key(eqs[0])
    report(k == c['key'], f"the equation is class {c['class']} of the cited report (normalized key {k})")
    report(None, f"{c['statement']} Source: {c['source']}" + (f" Lean proof: {c['lean']}" if c.get('lean') else ''))

def int_roots(poly, var):  # exact: SymPy's ground_roots factors over Q; keep the integer roots
    pe = sp.Poly(poly, var, domain='QQ')
    if pe.is_zero: return None  # every value
    if pe.degree() <= 0: return []
    return sorted(int(r) for r in pe.ground_roots() if sp.Rational(r).q == 1)

def check_search(c):
    if dom != 'Z' or c.get('rational') or c.get('projective') or c.get('solvedFor') not in names or any(o not in names for o in c.get('bounded', [])):
        report(None, 'this search (rational, projective or over the denominator) is not replayed'); return
    B = min(int(c['bound']), BOUND); sv = loc[c['solvedFor']]; others = [loc[o] for o in c['bounded']]
    if len(others) + 1 != len(X) or (2 * B + 1) ** len(others) > WORK: report(None, f'search box (2*{B}+1)^{len(others)} exceeds --max-work'); return
    listed = {tuple(str(sp.Rational(Fraction(v))) for v in s['values']) for s in card['solutions']}
    found, missing = 0, []
    for t in itertools.product(range(-B, B + 1), repeat=len(others)):
        sub = dict(zip(others, t)); cand = None
        for e in eqs:
            rs = int_roots(sp.expand(e.subs(sub)), sv)
            if rs is None: continue
            cand = set(rs) if cand is None else cand & set(rs)
        if cand is None: report(None, f'{c["solvedFor"]} is free at {sub}: not replayed'); return
        for y in cand:
            vals = [sp.Integer(sub[v]) if v in sub else sp.Integer(y) for v in X]
            if ok_point(vals): continue
            found += 1; key = tuple(str(v) for v in vals)
            if key not in listed: missing.append(key)
    report(not missing, f"search over |{', '.join(c['bounded'])}| <= {B}, {c['solvedFor']} solved exactly: {found} solution(s), all on the card's list" if not missing else f'solutions missing from the card: {missing[:5]}')
    if B < int(c['bound']): print(f"    (the Analyzer searched to {c['bound']}; rerun with --bound {c['bound']} for the full box)")

def legendre(a, p):
    a %= p
    return 0 if a == 0 else (1 if pow(a, (p - 1) // 2, p) == 1 else -1)

def monsky_selmer(m):  # 2-Selmer rank of y^2 = x^3 - m^2 x, m squarefree (Monsky's matrix, appendix to Heath-Brown 1994)
    odd = [p for p in sp.primefactors(m) if p != 2]; k = len(odd); even = m % 2 == 0
    if not k: return 0
    bit = lambda a, p: 1 if legendre(a, p) == -1 else 0
    E = [[0 if i == j else bit(pj, pi) for j, pj in enumerate(odd)] for i, pi in enumerate(odd)]
    for i in range(k): E[i][i] = sum(E[i][j] for j in range(k) if j != i) % 2
    D2, Dm1, Dm2 = [bit(2, p) for p in odd], [bit(-1, p) for p in odd], [bit(-2, p) for p in odd]
    M = [[0] * (2 * k) for _ in range(2 * k)]
    for i in range(k):
        for j in range(k):
            d = i == j
            M[i][j] = D2[i] if d else 0
            M[i][k + j] = E[i][j] ^ (D2[i] if d else 0)
            M[k + i][j] = (E[j][i] if even else E[i][j]) ^ ((D2[i] if even else Dm2[i]) if d else 0)
            M[k + i][k + j] = (Dm1[i] if even else D2[i]) if d else 0
    rank, A = 0, [r[:] for r in M]
    for c in range(2 * k):
        piv = next((r for r in range(rank, 2 * k) if A[r][c]), None)
        if piv is None: continue
        A[rank], A[piv] = A[piv], A[rank]
        for r in range(2 * k):
            if r != rank and A[r][c]: A[r] = [x ^ y for x, y in zip(A[r], A[rank])]
        rank += 1
    return 2 * k - rank

def tunnell_counts(m):  # (A, B): representations of m (odd) or m/2 (even) by Tunnell's ternary forms
    even = m % 2 == 0; N = m // 2 if even else m; a = 4 if even else 2; A = B = 0
    z = 0
    while 8 * z * z <= N:
        y = 0
        while a * y * y + 8 * z * z <= N:
            r = N - a * y * y - 8 * z * z; x = math.isqrt(r)
            if x * x == r:
                w = (2 if x else 1) * (2 if y else 1) * (2 if z else 1); A += w
                if z % 2 == 0: B += w
            y += 1
        z += 1
    return A, B

def check_congruent(c):
    n = Fraction(c['n']); m = int(c['m'])
    core = sp.factorint(n.numerator * n.denominator); kern = 1
    for q, e in core.items():
        if e % 2: kern *= q
    report(kern == m, f'the squarefree class of n = {n} is m = {m}')
    t = c.get('triangle')
    if t:
        a, b, h = (Fraction(t[k]) for k in ('a', 'b', 'c'))
        report(a * a + b * b == h * h and a * b / 2 == n, f'the triangle has a^2 + b^2 = c^2 and area ab/2 = {n} (exact)')
    if 'tunnell' in c:
        if m > 10 ** 9: report(None, 'Tunnell counts not recounted (m too large)')
        else:
            A, B = tunnell_counts(m)
            report(A == c['tunnell']['A'] and B == c['tunnell']['B'], f"Tunnell's counts recounted: A = {A}, B = {B} ({'equal: A = 2B' if A == 2 * B else 'unequal'})")
    if 'selmer_rank' in c:
        s = monsky_selmer(m)
        report(s == c['selmer_rank'], f"2-Selmer rank by Monsky's matrix: s(m) = {s}")
    print('    (the theorems that turn these numbers into a verdict are cited, not replayed: ' + '; '.join(c.get('relies_on', [])) + ')' if c.get('relies_on') else '    (no cited theorem needed: an explicit triangle settles it)')

def listed_set():
    return {tuple(str(sp.Rational(Fraction(v))) for v in s['values']) for s in card['solutions']}

def check_bounded_region(c):  # P(x, y) = 0 whose top-degree form is definite: the real curve is compact
    if dom != 'Z' or len(X) != 2 or len(eqs) != 1: report(None, 'not a single equation in two integer variables'); return
    f = eqs[0]; x, y = X; t = sp.Symbol('t'); d = sp.Poly(f, x, y).total_degree()
    top = sum(m for m in sp.Add.make_args(sp.expand(f)) if sp.Poly(m, x, y).total_degree() == d)
    ft = sp.Poly(top.subs({x: t, y: 1}), t)
    report(ft.degree() == d and ft.count_roots() == 0, f'the top form {top} has no real linear factor (Sturm count of real roots of F(t, 1) = 0, F(1, 0) != 0)')
    B = [int(b) for b in c['bounds']]
    for i, (u, w) in enumerate([(x, y), (y, x)]):
        res = sp.Poly(sp.resultant(f, sp.diff(f, w), w), u)
        if res.is_zero: report(False, f'the resultant eliminating {w} vanishes identically'); return
        n = res.count_roots(B[i], None) + res.count_roots(None, -B[i])
        report(n == 0, f'Res_{w}(P, dP/d{w}) has no real root with |{u}| >= {B[i]}, so |{u}| < {B[i]} on the curve')
    if (2 * B[0] + 1) > WORK: report(None, 'box exceeds --max-work'); return
    found, missing, listed = 0, [], listed_set()
    for a in range(-B[0], B[0] + 1):
        rs = int_roots(sp.expand(f.subs(x, a)), y)
        if rs is None: report(False, f'{y} free at {x} = {a}'); return
        for b in rs:
            vals = [sp.Integer(a), sp.Integer(b)]
            if ok_point(vals): continue
            found += 1
            if tuple(str(v) for v in vals) not in listed: missing.append((a, b))
    report(not missing, f'every |{x}| <= {B[0]} checked, {y} solved exactly: {found} solution(s), all on the card\'s list' if not missing else f'missing from the card: {missing[:5]}')

def check_form_split(c):  # F(x, y) = m with a rational linear factor L = a x + b y of the form F
    if dom != 'Z' or len(X) != 2 or len(eqs) != 1: report(None, 'not a single equation in two integer variables'); return
    f = eqs[0]; x, y = X; a, b = (int(v) for v in c['factor']); m = int(c['m']); L = a * x + b * y
    F = sp.expand(f + m)
    q, r = sp.div(sp.Poly(F, x, y), sp.Poly(L, x, y))
    report(r.is_zero and all(sp.Poly(mm, x, y).total_degree() > 0 for mm in sp.Add.make_args(F)), f'the equation is F = {m} with F a form divisible by {L} (cofactor {q.as_expr()})')
    g, u0, v0 = sp.gcdex(a, b)[2], sp.gcdex(a, b)[0], sp.gcdex(a, b)[1]
    t = sp.Symbol('t'); found, missing, listed = 0, [], listed_set()
    for k in sp.divisors(abs(m)):
        for kk in (k, -k):
            x0, y0 = u0 * kk / g, v0 * kk / g
            if x0.q != 1 or y0.q != 1: continue
            rs = int_roots(sp.expand(F.subs({x: x0 + b * t, y: y0 - a * t}, simultaneous=True) - m), t)
            if rs is None: report(False, f'a whole line {L} = {kk} solves it'); return
            for tt in rs:
                vals = [sp.Integer(x0 + b * tt), sp.Integer(y0 - a * tt)]
                if ok_point(vals): continue
                found += 1
                if tuple(str(v) for v in vals) not in listed: missing.append(tuple(vals))
    report(not missing, f'every line {L} = k with k | {m}, solved exactly: {found} solution(s), all on the card\'s list' if not missing else f'missing from the card: {missing[:5]}')

def check_descent(c):  # 2-isogeny descent: y^2 = x^3 + A x^2 + B x and y^2 = x^3 - 2A x^2 + (A^2 - 4B) x
    def side(A, B, rows, nm):
        ds = set()
        for p in sp.factorint(abs(B)):
            ds |= {d * p for d in ds} | {p}
        ds = {1} | ds; ds |= {-d for d in ds}
        got = {int(w['d']) for w in rows}
        report(got == ds, f'{nm}: the candidates d are exactly the {len(ds)} squarefree divisors of {B} (both signs)')
        n = 0
        for w in rows:
            d = int(w['d']); e4 = B // d
            if w['in']:
                M, e, N = (int(t) for t in w['point'])
                okp = N * N == d * M**4 + A * M * M * e * e + e4 * e**4 and (M, e) != (0, 0)
                report(okp, f'{nm}: d = {d} is in the image: N^2 = d M^4 + A M^2 e^2 + (B/d) e^4 at (M, e, N) = ({M}, {e}, {N})'); n += 1
            else:
                ob = w['obstruction']
                if ob['p'] == 'inf':
                    okr = d < 0 and e4 < 0 and not (A > 0 and A * A - 4 * B > 0)
                    report(okr, f'{nm}: d = {d}: the quartic is negative for real M, e not both 0')
                else:
                    p, k = int(ob['p']), int(ob['k']); q = p**k
                    sq = bytearray(q)
                    for y in range(q): sq[y * y % q] = 1
                    Q = lambda M, e: (d * M**4 + A * M * M * e * e + e4 * e**4) % q
                    bad = any(sq[Q(M, 1)] for M in range(q)) or any(sq[Q(1, e)] for e in range(0, q, p))
                    report(not bad, f'{nm}: d = {d}: no p-primitive (M, e) makes the quartic a square mod {p}^{k}')
        return n
    A, B = int(c['model']['A']), int(c['model']['B']); A2, B2 = int(c['isogenous']['A']), int(c['isogenous']['B'])
    report(A2 == -2 * A and B2 == A * A - 4 * B and B != 0 and B2 != 0, f'the curves y^2 = x^3 + {A}x^2 + {B}x and y^2 = x^3 + {A2}x^2 + {B2}x are 2-isogenous and smooth')
    n1 = side(A, B, c['image'], 'alpha'); n2 = side(A2, B2, c['image_isogenous'], "alpha'")
    report(n1 * n2 == 2 ** (int(c['rank']) + 2), f'2^(r+2) = {n1} * {n2}, so r = {c["rank"]}')
    if 'quartic' not in c:
        report(None, f"the model's link to the equation (Weierstrass {c['weierstrass']}) and the torsion group {c['torsion']} are not replayed"); return
    q = c['quartic']; a, b, cc, s = (int(q[k]) for k in 'abcs')
    if dom not in ('Z', 'Q') or len(eqs) != 1: report(False, 'the even-quartic claim needs one equation'); return
    X, Z = loc[q['x']], loc[q['z']]; Y = loc[q['y']] if q.get('y') else sp.Integer(1)
    report(sp.expand(s * eqs[0] - (s * s * Z**2 - (a * X**4 + b * X**2 * Y**2 + cc * Y**4))) == 0, f'with W = {s}*{q["z"]} the equation is W^2 = {a}X^4 + {b}X^2Y^2 + {cc}Y^4')
    report(A == b and B == a * cc, f'(X : Y : W) -> (u, v) = (aX^2/Y^2, aXW/Y^3) maps it to y^2 = x^3 + {A}x^2 + {B}x')
    # torsion by Nagell-Lutz: integer points with y = 0 or y^2 | disc, of finite order
    disc = 16 * B * B * (A * A - 4 * B)
    def add(P1, P2):
        if P1 is None: return P2
        if P2 is None: return P1
        (x1, y1), (x2, y2) = P1, P2
        if x1 == x2 and y1 == -y2: return None
        l = (3 * x1 * x1 + 2 * A * x1 + B) / (2 * y1) if P1 == P2 else (y2 - y1) / (x2 - x1)
        x3 = l * l - A - x1 - x2; return (x3, -(y1 + l * (x3 - x1)))
    tors = []
    ys = [0] + [y for y in range(1, math.isqrt(abs(disc)) + 1) if disc % (y * y) == 0]
    for y in ys:
        for x in sp.polys.polytools.real_roots(sp.Poly(sp.Symbol('t')**3 + A * sp.Symbol('t')**2 + B * sp.Symbol('t') - y * y)):
            if not x.is_integer: continue
            x = int(x)
            for yy in {y, -y}:
                P0 = (Fraction(x), Fraction(yy)); Pk = P0; fin = False
                for _ in range(12):
                    Pk = add(Pk, P0)
                    if Pk is None: fin = True; break
                    if Pk[0].denominator != 1: break
                if fin and P0 not in tors: tors.append(P0)
    claimed = sorted((Fraction(int(t[0])), Fraction(int(t[1]))) for t in q['torsion'])
    report(sorted(tors) == claimed, f'the affine torsion points are exactly {[(int(t[0]), int(t[1])) for t in sorted(tors)]} (Nagell-Lutz), so E(Q) has {len(tors) + 1} points')
    # pull back: every point of E(Q) with u != 0 gives X/Y = t, t^2 = u/a, W/Y^2 = v/(a t); u = 0 needs X = 0
    pts = set()
    if a > 0 and math.isqrt(a) ** 2 == a: r = math.isqrt(a); pts |= {(1, 0, r), (1, 0, -r)}
    for (u, v) in tors:
        if u == 0:
            if cc >= 0 and math.isqrt(cc) ** 2 == cc: r = math.isqrt(cc); pts |= {(0, 1, r), (0, 1, -r)}
            continue
        t2 = u / a
        if t2 < 0: continue
        nn, dd = math.isqrt(t2.numerator), math.isqrt(t2.denominator)
        if nn * nn != t2.numerator or dd * dd != t2.denominator: continue
        for sg in (1, -1):
            M, e = sg * nn, dd; N = v * e**3 / (a * M)
            if N.denominator == 1: pts.add((M, e, int(N)))
    claimedp = {tuple(int(t) for t in p) for p in q['points']}
    report(pts == claimedp, f'pulling back gives exactly the points (X : Y : W) = {sorted(pts)}, primitive in (X, Y)')

def check_runge(c):  # W = 2aY + b, Y = y^k: W^2 = Q(x); T = polynomial part of sqrt(Q); squeeze bound X0
    if dom != 'Z' or len(eqs) != 1: report(None, 'not a single integer equation'); return
    x, y = loc[c['x']], loc[c['y']]; k, a, b, d, X0 = int(c['k']), int(c['a']), int(c['b']), int(c['d']), int(c['X0'])
    f = eqs[0]
    for dn in dens:  # a denominator that divides the equation: its zeros are excluded, so divide it out
        q_, r_ = sp.div(sp.Poly(f, *X), sp.Poly(dn, *X))
        if r_.is_zero: f = q_.as_expr(); report(True, f'the excluded denominator {dn} divides the equation; dividing it out')
    G = sp.expand(f - a * y**(2 * k) - b * y**k)
    if y in G.free_symbols: f = -f; G = sp.expand(f - a * y**(2 * k) - b * y**k)
    report(sp.Poly(G, x, y).degree(y) <= 0 and a != 0, f'the equation is {a}*Y^2 + {b}*Y + G({c["x"]}) = 0 with Y = {c["y"]}^{k}')
    Q = sp.expand(b * b - 4 * a * G)
    T = sum(sp.Rational(t) * x**i for i, t in enumerate(c['T']))
    Rm = sp.expand(d * d * Q - (d * T)**2); m = sp.Poly(T, x).degree()
    report(all(sp.Rational(cf).q == 1 for cf in sp.Poly(d * T, x).all_coeffs()) and (Rm == 0 or sp.Poly(Rm, x).degree() < m), f'd*T has integer coefficients and d^2 Q - (dT)^2 = {Rm} has degree below {m}')
    if Rm == 0: report(False, 'Q is a square'); return
    H = sp.Poly(sp.expand((d * T)**2 - Rm**2), x); cs = H.all_coeffs(); L = cs[0]
    bound = max([-(-abs(int(cc)) // int(L)) for cc in cs[1:]] + [0]) + 1
    report(L > 0 and bound <= X0, f'(dT)^2 - Rm^2 has positive leading coefficient and no real root beyond {bound} <= {X0}, so |dT| > |Rm| for |x| > {X0}')
    xs = set(range(-X0, X0 + 1)) | {int(r) for r in sp.Poly(Rm, x).ground_roots() if r.is_integer}
    found = set()
    for xv in xs:
        q = int(Q.subs(x, xv))
        if q < 0: continue
        w = math.isqrt(q)
        if w * w != q: continue
        for W in {w, -w}:
            if (W - b) % (2 * a): continue
            Yval = (W - b) // (2 * a)
            for yv in {r for r in range(-abs(Yval) - 1, abs(Yval) + 2)} if k > 1 and abs(Yval) < 10**6 else ([Yval] if k == 1 else []):
                if yv**k == Yval:
                    vals = [sp.Integer(xv) if s_ == x else sp.Integer(yv) for s_ in X]
                    if ok_point(vals) is None: found.add(tuple(str(v) for v in vals))
    report(found == listed_set(), f'every x with |x| <= {X0} or Rm(x) = 0 was checked: {len(found)} solutions meeting the constraints, exactly those on the card')

def check_padic(c):  # infinite descent at p: F_t = sum c p^(t (d - dmin)) m; solutions of F_t mod p^K are all divisible by p
    if dom != 'Z': report(None, 'the descent claim needs integer equations'); return
    p, K, T = int(c['p']), int(c['K']), int(c['T']); M = p**K
    if not sp.isprime(p) or K < 1 or M ** len(X) > 2_000_000: report(False, f'p = {p}, K = {K}: not a prime or too large to replay'); return
    fams = []
    for f in eqs:
        terms = sp.Poly(f, *X).terms(); ds = [sum(e) for e, _ in terms]; dmin = min(ds)
        if dmin == 0: report(False, 'an equation has a constant term'); return
        fams.append((terms, dmin))
    gaps = [d - dm for terms, dm in fams for d in (sum(e) for e, _ in terms) if d > dm]
    report(bool(gaps) and T * min(gaps) >= K, f'from t = {T} on every higher-degree term has a coefficient divisible by {p}^{K}, so F_t mod {M} no longer changes')
    import itertools
    bad = None
    for t in range(T + 1):
        red = [[(int(cf) * p**(t * (sum(e) - dm)) % M, e) for e, cf in terms] for terms, dm in fams]
        red = [[(cf, e) for cf, e in r if cf] for r in red]
        for x in itertools.product(range(M), repeat=len(X)):
            if all(v % p == 0 for v in x): continue
            if all(sum(cf * math.prod(pow(xi, k, M) for xi, k in zip(x, e)) for cf, e in r) % M == 0 for r in red): bad = (t, x); break
        if bad: break
    report(bad is None, f'for t = 0..{T}, every solution of F_t = 0 mod {M} has all coordinates divisible by {p}' + (f' (counterexample t = {bad[0]}, x = {bad[1]})' if bad else ''))
    report(not card['solutions'] or all(all(int(v) == 0 for v in s['values']) for s in card['solutions']), 'so the only solution is zero, and the card lists nothing else')

def check_proof_rule(c):  # the triangle-area rule: two polynomial identities modulo the equations, |delta| = d r^2, Tunnell's counts
    C = c['certificate']
    poly = lambda ts: sum((sp.Rational(Fraction(t['c'])) * sp.Mul(*[x**k for x, k in zip(X, t['e'])]) for t in ts), sp.Integer(0))
    a, b, cc, q = (poly(C[k]) for k in ('a', 'b', 'c', 'q'))
    delta, d, r = sp.Rational(Fraction(C['delta'])), int(C['d']), sp.Rational(Fraction(C['r']))
    comb = lambda L: sum((poly(ts) * e for ts, e in zip(L, eqs)), sp.Integer(0))
    if len(C['pyth']) != len(eqs) or len(C['area']) != len(eqs): report(False, 'one multiplier per equation is needed'); return
    report(sp.expand(a**2 + b**2 - cc**2 - comb(C['pyth'])) == 0, f'a^2 + b^2 - c^2 is the stated combination of the equations (a = {a}, b = {b}, c = {cc})')
    report(sp.expand(a * b - 2 * delta * q**2 - comb(C['area'])) == 0, f'a*b - 2*({delta})*q^2 is the stated combination of the equations (q = {q})')
    sqf = d >= 1 and all(e == 1 for e in sp.factorint(d).values())
    report(r != 0 and abs(delta) == d * r**2 and sqf, f'|delta| = {abs(delta)} = {d} * ({r})^2 with {d} squarefree')
    A, B = tunnell_counts(d)
    report(A != 2 * B, f"Tunnell's counts for {d}: A = {A}, 2B = {2 * B}, unequal, so {d} is not congruent (Tunnell 1983 with Coates-Wiles 1977; for d = 1 also Fermat)")
    mono = sp.Poly(q, *X)
    zs = [str(x) for x, k in zip(X, mono.monoms()[0]) if k] if len(mono.terms()) == 1 else None
    report(zs is not None and zs == c['zero_one_of'], f'q is a monomial, so one of {", ".join(c["zero_one_of"])} is 0 on every solution')

def check_product_split(c):  # C^(n-1) (f + s) = prod F_v(x_v): each factor value divides N
    if dom != 'Z' or len(eqs) != 1: report(None, 'not a single integer equation'); return
    f = eqs[0]; N = int(c['N']); vs = [loc[v] for v in c['vars']]
    Fs = [sum(int(a) * v**k for k, a in enumerate(cs)) for v, cs in zip(vs, c['factors'])]
    prod = sp.expand(sp.Mul(*Fs)); lam = sp.cancel((prod - N) / f)
    report(lam.is_number and lam != 0, f'the equation is equivalent to {" * ".join("(" + str(F) + ")" for F in Fs)} = {N} (the difference is {lam} times the equation)')
    if not (lam.is_number and lam != 0): return
    if N == 0: report(None, 'the zero product case is not replayed'); return
    ds = sp.divisors(abs(N)); opts = []
    for v, F in zip(vs, Fs):
        o = []
        for d0 in ds:
            for d in (d0, -d0):
                for r in int_roots(sp.expand(F - d), v) or []: o.append((r, d))
        opts.append(o)
    sols = []
    def dfs(q, rem, vals):
        if q == len(vs) - 1:
            for r, d in opts[q]:
                if d == rem: sols.append(vals + [r])
            return
        for r, d in opts[q]:
            if rem % d == 0: dfs(q + 1, rem // d, vals + [r])
    dfs(0, N, [])
    order = [X.index(v) for v in vs]; listed = listed_set(); missing = []; kept = 0
    for w in sols:
        vals = [None] * len(X)
        for i, x in zip(order, w): vals[i] = sp.Integer(x)
        if ok_point(vals): continue
        kept += 1
        key = tuple(str(t) for t in vals)
        if key not in listed: missing.append(key)
    report(not missing and kept == len(listed), f'running through the divisors of {N} gives {len(sols)} integer solutions, {kept} meeting the constraints, and they are exactly the ones on the card' if not missing and kept == len(listed) else f'mismatch: {len(missing)} missing, {kept} found vs {len(listed)} listed')

def check_family(c):  # infinitely many solutions from an explicit family
    m = c.get('method')
    if 'coordinates' in c:
        sv = sp.Symbol('s'); t = int(c['t0']) + int(c['step']) * sv
        U = [sp.expand(sum(int(a) * t**k for k, a in enumerate(u))) for u in c['coordinates']]
        sub = dict(zip(X, U)); zero = all(sp.expand(e.subs(sub, simultaneous=True)) == 0 for e in eqs)
        report(zero, f'({", ".join(map(str, U))}) satisfies every equation identically in s')
        if not zero: return
        report(any(sp.degree(u, sv) > 0 for u in U), 'some coordinate is nonconstant, so the family is infinite')
        lc = lambda u: sp.Poly(u, sv).LC() if u != 0 else 0
        if 'positive' in cons or 'nonneg' in cons: report(all(lc(u) > 0 or (u.is_number and u >= (1 if 'positive' in cons else 0)) for u in U), 'each coordinate has positive leading coefficient (or is a constant meeting the sign constraint), so the sign constraints hold for all large s')
        if 'nonzero' in cons: report(all(u != 0 for u in U), 'no coordinate is the zero polynomial')
        if 'distinct' in cons: report(all(sp.expand(a - b) != 0 for a, b in itertools.combinations(U, 2)), 'no two coordinates are equal polynomials')
        if 'primitive' in cons and dom == 'Z':
            if any(u.is_number and abs(u) == 1 for u in U): report(True, 'a coordinate is the constant 1 or -1, so every member is primitive'); return
            done = False
            for a, b in itertools.combinations(U, 2):
                R = sp.resultant(a, b, sv) if not (a.is_number or b.is_number) else None
                if not R: continue
                ok = all(any((a.subs(sv, r) % p, b.subs(sv, r) % p) != (0, 0) for r in [r0]) for p in sp.primefactors(R) for r0 in range(p))
                if ok: report(True, f'the coordinates {a} and {b} have resultant {R}, and for each of its prime factors p they are never both divisible by p, so every member is primitive'); done = True; break
            if not done: report(False, 'no pair of coordinates certifies primitivity')
        return
    if m in ('pell', 'divide'):
        D, u = int(c['quadratic']['D']), [int(x) for x in c['unit']] if c.get('unit') else None
        if u: report(u[0] ** 2 - D * u[1] ** 2 == 4, f'the unit ({u[0]} + {u[1]}*sqrt({D}))/2 has norm 1')
        report(None, 'the reduction to the binary quadratic equation (fixed coordinates: ' + (', '.join(c.get('fixed') or []) or 'none') + ') is rechecked only by the Analyzer')
        return
    if m == 'cnorm':
        mm = int(c['m']); a, b, d = [loc[v] for v in c['order']]
        Nf = lambda x, y, z: x**3 + mm * y**3 + mm**2 * z**3 - 3 * mm * x * y * z
        e = eqs[0]; const = sp.expand(e - Nf(a, b, d)); const2 = sp.expand(e + Nf(a, b, d))
        report(len(eqs) == 1 and (const.is_number or const2.is_number), f'the equation is N(x + y*t + z*t^2) = constant with t^3 = {mm}')
        u = [int(x) for x in c['unit']]; report(Nf(*u) == 1 and any(u[1:]), f'the unit {tuple(u)} has norm 1 and is not rational, so its powers are all different')
        p, q = sp.symbols('p0:3'), sp.symbols('q0:3')
        mul = (p[0]*q[0] + mm*(p[1]*q[2] + p[2]*q[1]), p[0]*q[1] + p[1]*q[0] + mm*p[2]*q[2], p[0]*q[2] + p[1]*q[1] + p[2]*q[0])
        report(sp.expand(Nf(*mul) - Nf(*p) * Nf(*q)) == 0, 'the norm is multiplicative (checked as a polynomial identity)')
        report(ok_point([sp.Integer(int(x)) for x in c['seed']]) is None, f'the seed {tuple(c["seed"])} is a solution')
        return
    if m == 'quadric':
        if len(eqs) != 1: report(None, 'not a single equation'); return
        H = sp.hessian(eqs[0], X); report(sp.Matrix(H).det() != 0 and sp.Poly(eqs[0], *X).is_homogeneous, 'the equation is a quadratic form with nonzero determinant')
        sd = [sp.Integer(int(x)) for x in c['seed']]; report(any(sd) and eqs[0].subs(dict(zip(X, sd))) == 0, f'the seed {tuple(c["seed"])} is a nonzero point of the quadric')
        report(None, 'the density of rational points near a smooth point is a theorem, not rechecked')
        return
    report(None, f'family method {m} is not replayed')

def check_order_bound(c):  # bounding by size: rerun the whole case tree with SymPy
    if dom != 'Z' or len(eqs) != 1: report(None, 'not a single integer equation'); return
    f = eqs[0]; order = [loc[v] for v in c['order']]; lo = int(c['lower']); n = len(order)
    block = {}
    for i, b in enumerate(c.get('blocks', [])):
        for v in b: block[loc[v]] = i
    for b in c.get('blocks', []):  # the equation must be symmetric in each block
        for u, w in zip(b, b[1:]):
            g = sp.expand(f.subs({loc[u]: loc[w], loc[w]: loc[u]}, simultaneous=True))
            if g != f and g != -f: report(False, f'the equation is not symmetric in {u}, {w}'); return
    report(True, f"symmetric in each block {c.get('blocks', [])}, so the variables of a block may be taken in increasing order")
    S = sp.symbols(f'_s0:{n}')
    def prev(q):
        for r in range(q - 1, -1, -1):
            if order[q] in block and block.get(order[r]) == block[order[q]]: return r
        return -1
    def definite(expr):
        P = sp.Poly(sp.expand(expr), *S); cs = P.coeffs(); c0 = P.coeff_monomial(1)
        return c0 != 0 and all((x > 0) == (c0 > 0) for x in cs if x != 0)
    sols, cases, ok = [], 0, True
    def rec(pos, val):
        nonlocal cases, ok
        if not ok: return
        cases += 1; v = order[pos]; pr = prev(pos); L = val[order[pr]] if pr >= 0 else lo
        if pos == n - 1:
            rs = int_roots(sp.expand(f.subs({order[q]: val[order[q]] for q in range(pos)})), v)
            if rs is None: ok = False; return
            for r in rs:
                if r >= L: w = dict(val); w[v] = r; sols.append(w)
            return
        B = None
        for b in range(L, L + 401):
            sub = {}
            for q in range(n):
                u = order[q]
                if q < pos: sub[u] = val[u]
                elif q == pos: sub[u] = b + S[q]
                else:
                    same = u in block and block.get(u) == block.get(v)
                    pq = prev(q); fixed = pq >= 0 and pq < pos
                    sub[u] = (b + S[pos] + S[q]) if same else ((val[order[pq]] if fixed else lo) + S[q])
            if definite(f.subs(sub, simultaneous=True)): B = b; break
        if B is None: ok = False; return
        for x in range(L, B):
            w = dict(val); w[v] = x; rec(pos + 1, w)
    rec(0, {})
    if not ok: report(False, 'a step of the bounding argument does not go through'); return
    listed = listed_set(); found, missing = 0, []
    for w in sols:
        for perm in itertools.permutations(range(n)):
            vals = [None] * n
            for i, x in enumerate(X): vals[i] = w[x]
            # apply the block symmetries: permute values only inside blocks
            ok2 = all(block.get(X[i]) == block.get(X[perm[i]]) and (X[i] in block) or i == perm[i] for i in range(n))
            if not ok2: continue
            vv = [sp.Integer(vals[perm[i]]) for i in range(n)]
            if ok_point(vv): continue
            key = tuple(str(t) for t in vv)
            if key in listed: found += 1
            else: missing.append(key)
    missing = sorted(set(missing))
    report(not missing, f'{cases} cases rechecked with SymPy; every solution they give (with the block symmetries) is on the card' if not missing else f'missing from the card: {missing[:5]}')

print(f"Problem ({dom}{', ' + ', '.join(sorted(cons)) if cons else ''}): " + '; '.join(prob['equations']))
v = card['verdict']
print(f"Verdict: {v['text']}  [{v.get('basis_meaning') or v.get('basis')}]")
for c in card['claims']:
    print(f"- {c['kind']} ({c['basis']}): {c['statement']}")
    fn = {'solutions': check_solutions, 'congruence': check_congruence, 'quadratic-certificate': check_quadratic, 'reciprocity-certificate': check_reciprocity,
          'classification': check_classification, 'search': check_search, 'congruent-number': check_congruent,
          'bounded-region': check_bounded_region, 'two-isogeny-descent': check_descent, 'order-bound': check_order_bound, 'product-split': check_product_split, 'padic-descent': check_padic, 'proof-rule': check_proof_rule, 'runge': check_runge, 'family': check_family, 'form-split': check_form_split}.get(c['kind'])
    if fn: fn(c)
    else: report(None, c.get('replayed') or 'not replayable: ' + c['basis'])
print('FAILED' if fails else 'All replayed checks passed.')
sys.exit(1 if fails else 0)
