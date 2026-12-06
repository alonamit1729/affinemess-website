#!/usr/bin/env python3
"""Replay a Diophantine Analyzer proof card (https://affinemess.com/diophantine-analyzer.html).

    python3 replay_card.py card.json [--bound 200] [--max-work 2000000]

Needs Python 3 and SymPy. Independent of the page: it reads the problem from the card and rechecks each claim
from scratch. Every claim carries a basis:
  verified  - computed on the page; rechecked here where this script knows how (see below)
  cited     - proved in a published source or by an outside computation; the reference is printed, not rechecked
  searched  - a search up to a bound, not a proof; rerun here up to a (smaller) bound
What is rechecked:
  solutions               every listed solution satisfies the equations, the denominators and the constraints
  congruence              no solution (primitive, or after homogenizing, where the card says so) modulo m
  quadratic-certificate   the polynomial identities H*T = U^2 + d*V^2, the Bezout identity E*U + G*V (+ J*H + N*T) = c*R
                          and any nonvanishing identity K*U + L*V = S, each modulo the equation (exact division);
                          the sign of H and the residue checks of the certificate are not rechecked here
  classification          the equation's normalized form is the one the card cites (the key of the cited class)
  search                  an exhaustive search over the bounded variables up to min(card bound, --bound), solving
                          exactly for the remaining variable; every solution found must be on the card's list
Exit status 1 if any check fails.
"""
import json, math, sys, itertools
from fractions import Fraction
import sympy as sp

args = sys.argv[1:]
if not args or args[0] in ('-h', '--help'): print(__doc__); sys.exit(0)
opt = lambda k, d: int(args[args.index(k) + 1]) if k in args else d
BOUND, WORK = opt('--bound', 200), opt('--max-work', 2_000_000)
card = json.load(open(args[0]))
prob = card['problem']
names = prob['variables']
X = sp.symbols(names)
loc = {n: s for n, s in zip(names, X)}
P = lambda s: sp.expand(sp.sympify(s.replace('^', '**'), locals=loc))
eqs = [P(e.split('=')[0]) - P(e.split('=')[1]) for e in prob['equations']]
dens = [P(d) for d in prob.get('denominators_nonzero', [])]
cons = set(prob.get('constraints', []))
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
    report(None, 'the sign of H and the residue checks (Jacobi symbols on the solutions modulo p^a): rechecked on the page only')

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

def int_roots(poly, var):
    pe = sp.Poly(poly, var)
    if pe.is_zero: return None  # every value
    cs = [int(x) for x in pe.all_coeffs()]
    if len(cs) == 1: return []
    if len(cs) == 2: return [-cs[1] // cs[0]] if cs[1] % cs[0] == 0 else []
    out = set()
    for r in sp.Poly(pe, var).nroots(n=30, maxsteps=200):
        if abs(sp.im(r)) > 1e-6 * (1 + abs(r)): continue
        r0 = int(sp.floor(sp.re(r)))
        for t in (r0 - 1, r0, r0 + 1, r0 + 2):
            if pe.eval(t) == 0: out.add(t)
    return sorted(out)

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
    if B < int(c['bound']): print(f"    (the page searched to {c['bound']}; rerun with --bound {c['bound']} for the full box)")

print(f"Problem ({dom}{', ' + ', '.join(sorted(cons)) if cons else ''}): " + '; '.join(prob['equations']))
v = card['verdict']
print(f"Verdict: {v['text']}  [{v.get('basis_meaning') or v.get('basis')}]")
for c in card['claims']:
    print(f"- {c['kind']} ({c['basis']}): {c['statement']}")
    fn = {'solutions': check_solutions, 'congruence': check_congruence, 'quadratic-certificate': check_quadratic,
          'classification': check_classification, 'search': check_search}.get(c['kind'])
    if fn: fn(c)
    else: report(None, c.get('replayed') or 'not replayable: ' + c['basis'])
print('FAILED' if fails else 'All replayed checks passed.')
sys.exit(1 if fails else 0)
