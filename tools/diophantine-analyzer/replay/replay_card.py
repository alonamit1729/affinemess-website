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
  two-isogeny-descent     the descent itself; for a curve in Weierstrass form also the change of model and the torsion
                          group (Nagell-Lutz, with the orders of the curve modulo good primes as a second bound)
The last line says what the replay amounts to, and the exit status repeats it:
  0  VERDICT RECHECKED IN FULL: every step the verdict rests on was recomputed here, and those steps give the verdict
  2  CHECKS PASSED, VERDICT NOT CONFIRMED BY THEM ALONE: nothing failed, but the verdict also rests on steps that were
     not rechecked here (a cited theorem, a step only the Analyzer rechecks, a bound smaller than the card's); each
     such step is named
  1  FAILED: a check failed, or the card is malformed
The listed solutions are always substituted, whatever the card's claims say. The strings of a card are read as plain
polynomials (integers, the card's variables, + - * / ^ and parentheses) and nothing else. The script checks the
problem as the card states it under "Problem": compare that line with the problem you meant, since the card's
equations are the ones after clearing denominators.
The format is specified in SPEC.md and proof-card.schema.json beside this script; with the jsonschema package
installed the card is validated against the schema first (without it the script says so).
"""
import json, math, re, sys, itertools
from fractions import Fraction
import sympy as sp

args = sys.argv[1:]
if not args or args[0] in ('-h', '--help'): print(__doc__); sys.exit(0)
opt = lambda k, d: int(args[args.index(k) + 1]) if k in args else d
BOUND, WORK = opt('--bound', 200), opt('--max-work', 2_000_000)
def _no_dup(pairs):  # a JSON object with a repeated key is ambiguous: refuse it
    d = {}
    for k, v in pairs:
        if k in d: sys.exit(f'The card is not valid: the key "{k}" occurs twice in one object.')
        d[k] = v
    return d
try: card = json.load(open(args[0], encoding='utf8'), object_pairs_hook=_no_dup)
except (OSError, ValueError) as e: sys.exit(f'The card could not be read as JSON: {e}')
if not isinstance(card, dict): sys.exit('The card is not valid: a JSON object is expected.')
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
except ImportError: print('(the jsonschema package is not installed: the card is not validated against proof-card.schema.json, only read)')
for _k in ('problem', 'verdict', 'solutions', 'claims'):
    if _k not in card: sys.exit(f'The card is not valid: "{_k}" is missing.')
prob = card['problem']
names = prob['variables']
if not names or len(set(names)) != len(names) or not all(isinstance(n, str) and re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*', n) for n in names) or 'factorial' in names:
    sys.exit('The card is not valid: the variables must be distinct names made of letters, digits and underscores.')
X = [sp.Symbol(n) for n in names]
loc = {n: s for n, s in zip(names, X)}
expn = [v for v in prob.get('exponent_variables', [])]  # since 1.2: variables in exponents range over n >= 0
_TOKEN = re.compile(r'\s*(?:(\d+)|([A-Za-z_][A-Za-z0-9_]*)|(\*\*|\^|[-+*/()]))')
def safe(s, allowed, exponents=False):
    """A card is data. SymPy's parser evaluates what it is given, so a string reaches it only if it is made of
    integers, the allowed names, + - * / ^ ** and parentheses; an exponent is a plain integer up to 10000 (in a card
    with exponent variables it may also be a name or a parenthesis, and factorial( ) is allowed)."""
    s = str(s); toks, pos = [], 0
    if len(s) > 200000: raise ValueError('an expression of more than 200000 characters')
    while s[pos:].strip():
        m = _TOKEN.match(s, pos)
        if not m: raise ValueError(f'unexpected text {s[pos:pos + 20].strip()!r} in the expression {s[:60]!r}')
        toks.append(m); pos = m.end()
    for i, m in enumerate(toks):
        num, name, op = m.groups()
        if name and name not in allowed and not (exponents and name == 'factorial'): raise ValueError(f'unknown name {name!r} in the expression {s[:60]!r}')
        if op in ('**', '^'):
            nx = toks[i + 1].groups() if i + 1 < len(toks) else (None, None, None)
            after = toks[i + 2].group(3) if i + 2 < len(toks) else None
            plain = nx[0] is not None and int(nx[0]) <= 10000 and after not in ('**', '^')
            if not plain and not (exponents and (nx[1] or nx[2] == '(' or nx[0] is not None)): raise ValueError(f'an exponent that is not a plain integer up to 10000 in the expression {s[:60]!r}')
    return ' '.join(m.group(0).strip() for m in toks).replace('^', '**')
def P(s, names_=None, locals_=None):
    return sp.expand(sp.sympify(safe(s, names if names_ is None else names_, bool(expn) and names_ is None), locals=loc if locals_ is None else locals_))
def _sides(e):
    parts = str(e).split('=')
    if len(parts) != 2: raise ValueError(f'an equation needs exactly one "=": {str(e)[:60]!r}')
    return P(parts[0]) - P(parts[1])
try:
    eqs = [_sides(e) for e in prob['equations']]
    dens = [P(d) for d in prob.get('denominators_nonzero', [])]
except (ValueError, sp.SympifyError, SyntaxError, TypeError) as e: sys.exit(f'The card is not valid: {e}')
cons = set(prob.get('constraints', []))
expv = [loc[v] for v in expn if v in loc]
dom = prob['domain']
if dom not in ('Z', 'Q'): sys.exit(f'The card is not valid: the domain is {dom!r}, not Z or Q.')
fails = skips = 0
notes = []      # why a passing replay still does not confirm the verdict by itself
proved = set()  # what the fully replayed claims establish: 'exact' (the card's list is every solution), 'infinite'
def report(ok, what):
    global fails, skips
    tag = {True: 'PASS', False: 'FAIL', None: 'NOT REPLAYED'}[ok]
    if ok is False: fails += 1
    if ok is None: skips += 1; notes.append(what)
    print(f'  [{tag}] {what}')
def need(c, *keys):  # the fields a check reads: a claim without them fails instead of crashing
    miss = [k for k in keys if k not in c]
    if miss: report(False, f"the claim lacks the field{'s' if len(miss) > 1 else ''} {', '.join(miss)}")
    return not miss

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

def check_solutions(c=None):  # run once for every card, whether or not it carries a 'solutions' claim
    bad, seen = [], set()
    for s in card['solutions']:
        if len(s['values']) != len(X): bad.append((s['values'], f'{len(s["values"])} values for {len(X)} variables')); continue
        vals = [sp.Rational(Fraction(v)) for v in s['values']]
        why = ok_point(vals)
        if not why and tuple(vals) in seen: why = 'listed twice'
        seen.add(tuple(vals))
        if why: bad.append((s['values'], why))
    report(not bad, f"{len(card['solutions'])} solution(s) substituted exactly" + (f'; failing: {bad[:5]}' if bad else ''))
def zero_listed():  # the zero vector, where it is admissible, has to be on the card's list
    z = [sp.Integer(0)] * len(X)
    return ok_point(z) is not None or tuple('0' for _ in X) in listed_set()
def homogeneous():
    return all(sp.Poly(e, *X).is_homogeneous and sp.Poly(e, *X).total_degree() > 0 for e in eqs)

def check_congruence(c):
    if not need(c, 'modulus'): return
    if expv: report(None, 'a congruence for an equation with exponent variables is rechecked by the Analyzer only'); return
    m = int(c['modulus']); p = int(c.get('prime') or 0); prim, hom = bool(c.get('primitive')), bool(c.get('homogenized'))
    if m < 2: report(False, f'{m} is not a modulus'); return
    # what a congruence proves depends on the domain: over Q only the homogenized equation counts, and "primitive"
    # (no solution with the residues not all divisible by p) needs a reason why solutions may be taken primitive
    if dom == 'Q' and not hom and not homogeneous(): report(False, 'over Q a congruence on the equation as written proves nothing: the homogenized equation is needed'); return
    if dom == 'Q' and not prim: report(False, 'over Q only primitive solutions of the homogeneous equation can be excluded'); return
    if prim:
        if not sp.isprime(p) or m % p: report(False, f'p = {p} is not a prime dividing the modulus {m}'); return
        if not (hom or homogeneous() or ('primitive' in cons and dom == 'Z')): report(False, 'solutions cannot be taken primitive here: the equation is not homogeneous, was not homogenized, and gcd = 1 is not a constraint'); return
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
        if 0 not in reach: proved.add('exact')
        return
    if m ** n > WORK: report(None, f'modulus {m} in {n} variables: {m ** n} residue tuples exceed --max-work'); return
    fs = [sp.lambdify(vs, e, 'math') for e in polys]
    for t in itertools.product(range(m), repeat=n):
        if c.get('primitive') and all(v % p == 0 for v in t): continue
        if all(int(f(*t)) % m == 0 for f in fs):
            report(False, f'a solution modulo {m} exists: {t}'); return
    report(True, f"no {'primitive ' if c.get('primitive') else ''}solution modulo {m}" + (' after homogenizing' if c.get('homogenized') else '') + f' ({m ** n} residue tuples checked)')
    if prim and not hom and not ('primitive' in cons and dom == 'Z'):  # a homogeneous equation: every nonzero solution is a multiple of a primitive one
        if not zero_listed(): report(False, 'a homogeneous equation always has the zero solution, which meets the constraints here, and the card does not list it'); return
    proved.add('exact')

def divisible(f, F):
    q, r = sp.reduced(sp.expand(f), [F], *X)
    return r == 0

def check_quadratic(c):
    if len(eqs) != 1 or len(X) != 2: report(False, 'a quadratic certificate needs one equation in two variables'); return
    F = eqs[0]; ren = c['variables']
    cx, cy = sp.symbols('x y')
    sub = {cx: loc[ren['x']], cy: loc[ren['y']]}
    Q = lambda s: sp.expand(P(s, ('x', 'y'), {'x': cx, 'y': cy}).subs(sub, simultaneous=True))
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
            roots = [r for r in sp.Poly(S, xs).ground_roots()] if S != 0 and S.free_symbols <= {xs} else None  # S = 0 vanishes everywhere
            report(roots is not None and not any(sp.Rational(r).q == 1 for r in roots), f'S = {S} is not zero and has no integer root{tag}')
    report(None, 'the sign of H and the residue checks (Jacobi symbols on the solutions modulo p^a): rechecked by the Analyzer only')

def check_reciprocity(c):
    if len(eqs) != 1 or len(X) != 2: report(False, 'a reciprocity certificate needs one equation in two variables'); return
    F = eqs[0]; ren = c['variables']; sg = c.get('signs') or {'x': 1, 'y': 1}
    cx, cy = sp.symbols('x y')
    sub = {cx: sg['x'] * loc[ren['x']], cy: sg['y'] * loc[ren['y']]}
    Q = lambda s: sp.expand(P(s, ('x', 'y'), {'x': cx, 'y': cy}).subs(sub, simultaneous=True))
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
    if len(set(others)) != len(others) or sv in others: report(False, 'the search does not split the variables into bounded ones and one solved for'); return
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
    f0 = fails; f = eqs[0]; x, y = X; t = sp.Symbol('t'); d = sp.Poly(f, x, y).total_degree()
    top = sum(m for m in sp.Add.make_args(sp.expand(f)) if sp.Poly(m, x, y).total_degree() == d)
    ft = sp.Poly(top.subs({x: t, y: 1}), t)
    report(ft.degree() == d and ft.count_roots() == 0, f'the top form {top} has no real linear factor (Sturm count of real roots of F(t, 1) = 0, F(1, 0) != 0)')
    B = [int(b) for b in c['bounds']]
    if len(B) != 2 or min(B) < 0: report(False, 'two nonnegative bounds are needed'); return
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
    exact = not missing and found == len(listed)
    report(exact, f'every |{x}| <= {B[0]} checked, {y} solved exactly: {found} solution(s), exactly the card\'s list' if exact else f'missing from the card: {missing[:5]}' if missing else f'the card lists {len(listed)} solutions, the curve has {found}')
    if exact and fails == f0: proved.add('exact')

def check_form_split(c):  # F(x, y) = m with a rational linear factor L = a x + b y of the form F
    if dom != 'Z' or len(X) != 2 or len(eqs) != 1: report(None, 'not a single equation in two integer variables'); return
    f0 = fails; f = eqs[0]; x, y = X; a, b = (int(v) for v in c['factor']); m = int(c['m']); L = a * x + b * y
    # L(x, y) divides m at an integer solution only if m != 0 and the cofactor F / L has integer coefficients; that
    # holds when L is primitive (Gauss's lemma), and then L = k has integer points for every k
    if m == 0 or math.gcd(a, b) != 1: report(False, f'the argument needs m != 0 and a linear factor with coprime coefficients (m = {m}, L = {L})'); return
    F = sp.expand(f + m)
    if not sp.Poly(F, x, y).is_homogeneous: F = sp.expand(-f + m)  # the card's equation may be m - F
    q, r = sp.div(sp.Poly(F, x, y), sp.Poly(L, x, y))
    report(r.is_zero and sp.Poly(F, x, y).is_homogeneous and sp.Poly(F, x, y).total_degree() > 0 and all(sp.Rational(k).q == 1 for k in q.coeffs()), f'the equation is F = {m} with F a form divisible by {L} (cofactor {q.as_expr()}, integer coefficients)')
    if fails > f0: return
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
    exact = not missing and found == len(listed)
    report(exact, f'every line {L} = k with k | {m}, solved exactly: {found} solution(s), exactly the card\'s list' if exact else f'missing from the card: {missing[:5]}' if missing else f'the card lists {len(listed)} solutions, the lines give {found}')
    if exact and fails == f0: proved.add('exact')

def check_descent(c):  # 2-isogeny descent: y^2 = x^3 + A x^2 + B x and y^2 = x^3 - 2A x^2 + (A^2 - 4B) x
    def side(A, B, rows, nm):
        ds = set()
        for p in sp.factorint(abs(B)):
            ds |= {d * p for d in ds} | {p}
        ds = {1} | ds; ds |= {-d for d in ds}
        got = [int(w['d']) for w in rows]
        report(set(got) == ds and len(got) == len(ds), f'{nm}: the candidates d are exactly the {len(ds)} squarefree divisors of {B} (both signs), each once')
        if set(got) != ds or len(got) != len(ds): return 0
        n = 0
        for w in rows:
            d = int(w['d']); e4 = B // d
            if w['in'] not in (True, False) or ('point' if w['in'] else 'obstruction') not in w: report(False, f'{nm}: d = {d}: the row has neither a point nor an obstruction'); continue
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
                    p, k = int(ob['p']), int(ob['k'])
                    if not sp.isprime(p) or k < 1 or p**k > WORK: report(False if not sp.isprime(p) or k < 1 else None, f'{nm}: d = {d}: {p}^{k} is not a prime power' if not sp.isprime(p) or k < 1 else f'{nm}: d = {d}: {p}^{k} exceeds --max-work'); continue
                    q = p**k; sq = bytearray(q)
                    for y in range(q): sq[y * y % q] = 1
                    Q = lambda M, e: (d * M**4 + A * M * M * e * e + e4 * e**4) % q
                    bad = any(sq[Q(M, 1)] for M in range(q)) or any(sq[Q(1, e)] for e in range(0, q, p))
                    report(not bad, f'{nm}: d = {d}: no p-primitive (M, e) makes the quartic a square mod {p}^{k}')
        return n
    f0, s0 = fails, skips
    A, B = int(c['model']['A']), int(c['model']['B']); A2, B2 = int(c['isogenous']['A']), int(c['isogenous']['B'])
    report(A2 == -2 * A and B2 == A * A - 4 * B and B != 0 and B2 != 0, f'the curves y^2 = x^3 + {A}x^2 + {B}x and y^2 = x^3 + {A2}x^2 + {B2}x are 2-isogenous and smooth')
    if fails > f0: return
    n1 = side(A, B, c['image'], 'alpha'); n2 = side(A2, B2, c['image_isogenous'], "alpha'"); rank = int(c['rank'])
    report(n1 * n2 == 2 ** (rank + 2), f'2^(r+2) = {n1} * {n2}, so r = {rank}')
    if fails > f0: return
    # torsion of E: y^2 = x^3 + A x^2 + B x. Nagell-Lutz: a torsion point has integer coordinates and y = 0 or y^2 | disc;
    # a candidate is torsion when its multiples return to the point at infinity (Mazur: within 12 steps)
    disc = 16 * B * B * (A * A - 4 * B)
    def add(P1, P2):
        if P1 is None: return P2
        if P2 is None: return P1
        (x1, y1), (x2, y2) = P1, P2
        if x1 == x2 and y1 == -y2: return None
        l = (3 * x1 * x1 + 2 * A * x1 + B) / (2 * y1) if P1 == P2 else (y2 - y1) / (x2 - x1)
        x3 = l * l - A - x1 - x2; return (x3, -(y1 + l * (x3 - x1)))
    def torsion():
        tors = []; root = 1; tv = sp.Symbol('t')
        for pp, ee in sp.factorint(abs(disc)).items(): root *= pp ** (ee // 2)
        ys = [0] + sp.divisors(root)  # the y > 0 with y^2 | disc
        if len(ys) > 20000: return None
        for y in ys:
            for x in int_roots(tv**3 + A * tv**2 + B * tv - y * y, tv):
                for yy in {y, -y}:
                    P0 = (Fraction(x), Fraction(yy)); Pk = P0; fin = False
                    for _ in range(12):
                        Pk = add(Pk, P0)
                        if Pk is None: fin = True; break
                        if Pk[0].denominator != 1: break
                    if fin and P0 not in tors: tors.append(P0)
        return sorted(tors)
    def reduction_bound():  # for an odd prime p of good reduction the torsion group injects into E(F_p)
        g, used = 0, []
        for p in sp.primerange(3, 200):
            if disc % p == 0: continue
            g = math.gcd(g, 1 + sum(1 + legendre(x**3 + A * x * x + B * x, p) for x in range(p))); used.append(p)
            if len(used) == 8: break
        return g, used
    def torsion_checked():
        tors = torsion()
        if tors is None: report(None, 'the torsion group: too many candidates for Nagell-Lutz to replay'); return None
        g, used = reduction_bound(); n = len(tors) + 1
        report(g % n == 0, f'E(Q) has exactly {n} torsion points: the affine ones are {[(int(t[0]), int(t[1])) for t in tors]} (Nagell-Lutz), and {n} divides {g}, the gcd of the orders of E modulo p = {", ".join(map(str, used))}' + (', which proves by itself that there are no others' if g == n else ''))
        return tors if g % n == 0 else None
    if 'quartic' not in c:
        # the curve as the card states it: a Weierstrass equation in the two variables, carried to the model by
        # (x, y) -> (k^2 (4x - e), k^3 (8y + 4 a1 x + 4 a3)), e a rational root of the 2-division cubic; the map is invertible over Q, so rational points correspond
        link = None
        if len(X) == 2 and len(eqs) == 1 and not dens and not expv:
            for xs, ys_ in ((X[0], X[1]), (X[1], X[0])):
                pe = sp.Poly(eqs[0], ys_, xs); co = lambda i, j: sp.Rational(pe.coeff_monomial(ys_**i * xs**j))
                lam = co(2, 0)
                if lam == 0 or co(0, 3) != -lam or any((i, j) not in ((2, 0), (1, 1), (1, 0), (0, 3), (0, 2), (0, 1), (0, 0)) for (i, j) in pe.monoms()): continue
                a1, a3, a2, a4, a6 = co(1, 1) / lam, co(1, 0) / lam, -co(0, 2) / lam, -co(0, 1) / lam, -co(0, 0) / lam
                b2, b4, b6 = a1 * a1 + 4 * a2, 2 * a4 + a1 * a3, a3 * a3 + 4 * a6
                tv = sp.Symbol('t')
                for e in sp.Poly(tv**3 + b2 * tv**2 + 8 * b4 * tv + 16 * b6, tv).ground_roots():
                    A0, B0 = 3 * e + b2, 3 * e * e + 2 * b2 * e + 8 * b4
                    if B0 == 0: continue
                    k4 = sp.Rational(B, 1) / B0
                    if k4 <= 0: continue
                    k = sp.real_root(k4, 4)
                    if not k.is_rational or A != k * k * A0: continue
                    Xm, Ym = k * k * (4 * xs - e), k**3 * (8 * ys_ + 4 * a1 * xs + 4 * a3)
                    W = ys_**2 + a1 * xs * ys_ + a3 * ys_ - xs**3 - a2 * xs**2 - a4 * xs - a6
                    if sp.expand(Ym**2 - Xm**3 - A * Xm**2 - B * Xm - 64 * k**6 * W) == 0 and sp.expand(eqs[0] - lam * W) == 0: link = (xs, ys_, k, e, a1, a3, Xm, Ym)
                    if link: break
                if link: break
        if not link:
            report(None, f"the model's link to the equation (Weierstrass {c.get('weierstrass')}) and the torsion group {c.get('torsion')} are not replayed: the equation is not a Weierstrass equation in its two variables as written"); return
        xs, ys_, k, e, a1, a3, Xm, Ym = link
        report(True, f'(X, Y) = ({Xm}, {Ym}) carries the equation to Y^2 = X^3 + {A}X^2 + {B}X (a polynomial identity) and is invertible over Q, so the rational solutions are the affine rational points of that curve')
        tors = torsion_checked()
        if tors is None: return
        if rank > 0:
            if dom == 'Q' and not cons and fails == f0 and skips == s0: proved.add('infinite'); report(True, f'rank {rank} > 0: the group of rational points is infinite, so there are infinitely many rational solutions')
            else: report(None, f'rank {rank} > 0: what the infinitely many rational points say about the solutions asked for is not replayed')
            return
        got = set()
        for (u, v) in tors:  # rank 0: the rational points are the torsion points; pull each back
            xv = (sp.Rational(u) / (k * k) + e) / 4; yv = (sp.Rational(v) / k**3 - 4 * a1 * xv - 4 * a3) / 8
            vals = [xv if t is xs else yv for t in X]
            if ok_point(vals) is None: got.add(tuple(str(t) for t in vals))
        report(got == listed_set(), f'rank 0, so the rational points are the torsion points; pulled back, those meeting the domain and constraints are exactly the card\'s {len(got)} solution(s)' if got == listed_set() else f'rank 0: the torsion points give {sorted(got)}, the card lists {sorted(listed_set())}')
        if fails == f0 and skips == s0: proved.add('exact')
        return
    q = c['quartic']; a, b, cc, s = (int(q[k]) for k in 'abcs')
    if dom not in ('Z', 'Q') or len(eqs) != 1: report(False, 'the even-quartic claim needs one equation'); return
    Xv, Z = loc[q['x']], loc[q['z']]; Y = loc[q['y']] if q.get('y') else sp.Integer(1)
    report(sp.expand(s * eqs[0] - (s * s * Z**2 - (a * Xv**4 + b * Xv**2 * Y**2 + cc * Y**4))) == 0, f'with W = {s}*{q["z"]} the equation is W^2 = {a}X^4 + {b}X^2Y^2 + {cc}Y^4')
    report(A == b and B == a * cc, f'(X : Y : W) -> (u, v) = (aX^2/Y^2, aXW/Y^3) maps it to y^2 = x^3 + {A}x^2 + {B}x')
    tors = torsion_checked()
    if tors is None: return
    claimed = sorted((Fraction(int(t[0])), Fraction(int(t[1]))) for t in q['torsion'])
    report(tors == claimed, 'the affine torsion points are the ones the card records')
    if rank != 0: report(None, f'rank {rank} > 0: the points of the quartic are not determined by the torsion group; not replayed'); return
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
    if q.get('y') or dom != 'Z' or dens: report(None, 'how the points of the quartic give the listed solutions (a third variable, or rational solutions) is not replayed'); return
    got = set()
    for (M, e, N) in pts:  # two variables over Z: the solutions are the points with Y = 1 and s | W
        if e != 1 or N % s: continue
        vals = [sp.Integer(M) if t is Xv else sp.Integer(N // s) for t in X]
        if ok_point(vals) is None: got.add(tuple(str(t) for t in vals))
    report(got == listed_set(), f'the points with Y = 1 and W divisible by {s} that meet the constraints are exactly the card\'s {len(got)} solution(s)' if got == listed_set() else f'the points give {sorted(got)}, the card lists {sorted(listed_set())}')
    if fails == f0 and skips == s0: proved.add('exact')

def check_runge(c):  # W = 2aY + b, Y = y^k: W^2 = Q(x); T = polynomial part of sqrt(Q); squeeze bound X0
    if dom != 'Z' or len(eqs) != 1: report(None, 'not a single integer equation'); return
    f0 = fails; x, y = loc[c['x']], loc[c['y']]; k, a, b, d, X0 = int(c['k']), int(c['a']), int(c['b']), int(c['d']), int(c['X0'])
    if len(X) != 2 or x is y or k < 1 or X0 < 0 or 2 * X0 + 1 > WORK: report(False if 2 * X0 + 1 <= WORK else None, 'the Runge claim needs one equation in two different variables, k >= 1 and a bound X0 >= 0 within --max-work'); return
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
            r0 = int(sp.integer_nthroot(abs(Yval), k)[0])  # exact integer k-th root, whatever the size
            for yv in {r0, -r0}:
                if yv**k == Yval:
                    vals = [sp.Integer(xv) if s_ == x else sp.Integer(yv) for s_ in X]
                    if ok_point(vals) is None: found.add(tuple(str(v) for v in vals))
    report(found == listed_set(), f'every x with |x| <= {X0} or Rm(x) = 0 was checked: {len(found)} solutions meeting the constraints, exactly those on the card' if found == listed_set() else f'every x with |x| <= {X0} or Rm(x) = 0 was checked: the solutions are {sorted(found)[:8]}, the card lists {sorted(listed_set())[:8]}')
    if fails == f0: proved.add('exact')

def check_padic(c):  # infinite descent at p: F_t = sum c p^(t (d - dmin)) m; solutions of F_t mod p^K are all divisible by p
    if dom != 'Z': report(None, 'the descent claim needs integer equations'); return
    f0 = fails; p, K, T = int(c['p']), int(c['K']), int(c['T']); M = p**K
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
    zero = tuple('0' for _ in X); want = {zero} if ok_point([sp.Integer(0)] * len(X)) is None else set()
    report(listed_set() == want, 'so the only solution is zero, and the card lists exactly that' if want else 'so only zero could be a solution; it does not meet the constraints, and the card lists nothing')
    if fails == f0: proved.add('exact')

def check_proof_rule(c):  # the triangle-area rule: two polynomial identities modulo the equations, |delta| = d r^2, Tunnell's counts
    C = c['certificate']
    if c.get('rule') != 'triangle-area': report(None, f"the rule {c.get('rule')!r} is not one this script knows"); return
    if any(len(t['e']) != len(X) for k in ('a', 'b', 'c', 'q') for t in C[k]) or any(len(t['e']) != len(X) for L in (C['pyth'], C['area']) for ts in L for t in ts): report(False, 'an exponent vector does not have one entry per variable'); return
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
    zs = [str(x) for x, k in zip(X, mono.monoms()[0]) if k] if q != 0 and len(mono.terms()) == 1 else None
    report(bool(zs) and zs == c['zero_one_of'], f'q is a nonzero monomial in {", ".join(c["zero_one_of"])}, so one of them is 0 on every solution')
    report(None, 'the theorem (no such rationals unless q = 0) is cited, and what follows once one of these variables is 0 is rechecked only through the listed solutions')

def check_product_split(c):  # C^(n-1) (f + s) = prod F_v(x_v): each factor value divides N
    if dom != 'Z' or len(eqs) != 1: report(None, 'not a single integer equation'); return
    f0 = fails; f = eqs[0]; N = int(c['N'])
    if sorted(c['vars']) != sorted(names) or len(c['factors']) != len(names): report(False, 'the factors must be one per variable, each variable once'); return
    vs = [loc[v] for v in c['vars']]
    Fs = [sum(int(a) * v**k for k, a in enumerate(cs)) for v, cs in zip(vs, c['factors'])]
    if any(sp.degree(F, v) < 1 for F, v in zip(Fs, vs)): report(False, 'a factor is constant, so its variable would be free'); return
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
    if fails == f0: proved.add('exact')

def check_family(c):  # infinitely many solutions from an explicit family
    m = c.get('method')
    f0, s0 = fails, skips
    if 'coordinates' in c:
        if len(c['coordinates']) != len(X) or int(c['step']) == 0 or expv: report(False, 'a family needs one coordinate per variable and a nonzero step'); return
        sv = sp.Symbol('s'); t = int(c['t0']) + int(c['step']) * sv
        U = [sp.expand(sum(int(a) * t**k for k, a in enumerate(u))) for u in c['coordinates']]
        sub = dict(zip(X, U)); zero = all(sp.expand(e.subs(sub, simultaneous=True)) == 0 for e in eqs)
        report(zero, f'({", ".join(map(str, U))}) satisfies every equation identically in s')
        if not zero: return
        if dens: report(all(sp.expand(d.subs(sub, simultaneous=True)) != 0 for d in dens), 'no excluded denominator vanishes identically on the family, so each is nonzero for all large s')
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
        if fails == f0 and skips == s0: proved.add('infinite')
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
        report(len(c['seed']) == len(X) and ok_point([sp.Integer(int(x)) for x in c['seed']]) is None, f'the seed {tuple(c["seed"])} is a solution')
        if cons or dens or len(X) != 3: report(None, 'that infinitely many of the solutions seed * unit^n meet the constraints is rechecked only by the Analyzer')
        elif fails == f0 and skips == s0: proved.add('infinite')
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
    f0 = fails; f = eqs[0]; lo = int(c['lower']); n = len(X)
    # "every variable >= lower" has to follow from the constraints, and the order has to name every variable once
    floor = 1 if 'positive' in cons else 0 if 'nonneg' in cons else None
    if floor is None or lo > floor: report(False, f'the lower bound {lo} does not follow from the constraints ({", ".join(sorted(cons)) or "none"})'); return
    if sorted(c['order']) != sorted(names) or any(v not in names for b in c.get('blocks', []) for v in b) or len({v for b in c.get('blocks', []) for v in b}) != sum(len(b) for b in c.get('blocks', [])): report(False, 'the order must name every variable once, and the blocks must be disjoint sets of variables'); return
    order = [loc[v] for v in c['order']]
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
    listed = listed_set(); found, missing, allf = 0, [], []
    for w in sols:
        for perm in itertools.permutations(range(n)):
            vals = [None] * n
            for i, x in enumerate(X): vals[i] = w[x]
            # apply the block symmetries: permute values only inside blocks
            ok2 = all(block.get(X[i]) == block.get(X[perm[i]]) and (X[i] in block) or i == perm[i] for i in range(n))
            if not ok2: continue
            vv = [sp.Integer(vals[perm[i]]) for i in range(n)]
            if ok_point(vv): continue
            key = tuple(str(t) for t in vv); allf.append(key)
            if key in listed: found += 1
            else: missing.append(key)
    missing = sorted(set(missing)); allf = set(allf)
    exact = not missing and allf == listed
    report(exact, f'{cases} cases rechecked with SymPy; the solutions they give (with the block symmetries) are exactly the card\'s {len(listed)}' if exact else f'missing from the card: {missing[:5]}' if missing else f'the card lists {len(listed)} solutions, the cases give {len(allf)}')
    if fails == f0: proved.add('exact')

def check_free(c):
    """Free variables (since 1.9): variables that are in no equation after simplification (they cancelled, or occur only in
    a denominator). The card's problem is the one in the other variables; the verdict is about the full tuple. Rechecked
    here: every listed completion extends a listed solution and meets the constraints and denominators of the full
    problem. Not rechecked: that the listed completions are of the stated kind (none, finitely or infinitely many
    values of the free variables), which is the step from the other variables to the verdict. So a card with this claim
    never ends with status 0."""
    if not need(c, 'free', 'all_variables', 'completions'): return
    fv = prob.get('free_variables') or {}
    allv, free = [str(v) for v in c['all_variables']], [str(v) for v in c['free']]
    if any(not re.fullmatch(r'[A-Za-z][A-Za-z0-9_]*', v) for v in allv) or len(set(allv)) != len(allv) or not free or not set(free) <= set(allv) or [v for v in allv if v not in free] != sorted(names, key=allv.index if set(names) <= set(allv) else None):
        report(False, f'the free variables {free} and the variables {names} of the card do not make up {allv}'); return
    fcons = set(fv.get('constraints', []))
    if not fcons <= {'positive', 'nonneg', 'nonzero', 'distinct', 'primitive'}: report(False, f'unknown constraints {sorted(fcons)}'); return
    syms = {v: sp.Symbol(v) for v in allv}
    fdens = [sp.expand(sp.sympify(safe(d, allv), locals=syms)) for d in fv.get('denominators_nonzero', [])]
    if any(e.free_symbols & {syms[v] for v in free} for e in eqs): report(False, 'an equation of the card contains a variable that is called free'); return
    bad, n = [], 0
    for comp in c['completions']:
        base = [sp.Rational(Fraction(v)) for v in comp['values']]
        if len(base) != len(names): bad.append((comp['values'], 'wrong length')); continue
        for w in comp.get('witnesses', []):
            n += 1
            if len(w) != len(allv): bad.append((w, 'wrong length')); continue
            vals = [sp.Rational(Fraction(v)) for v in w]; sub = dict(zip([syms[v] for v in allv], vals))
            why = None
            if [sub[syms[v]] for v in names] != base: why = 'does not extend the solution it is listed under'
            elif any(e.subs({X[i]: base[i] for i in range(len(X))}) != 0 for e in eqs): why = 'an equation fails'
            elif any(d.subs({X[i]: base[i] for i in range(len(X))}) == 0 for d in dens) or any(d.subs(sub) == 0 for d in fdens): why = 'a denominator vanishes'
            elif dom == 'Z' and any(v.q != 1 for v in vals): why = 'not an integer'
            elif 'positive' in fcons and any(v <= 0 for v in vals): why = 'not positive'
            elif 'nonneg' in fcons and any(v < 0 for v in vals): why = 'negative'
            elif 'nonzero' in fcons and any(v == 0 for v in vals): why = 'a zero'
            elif 'distinct' in fcons and len(set(vals)) < len(vals): why = 'not distinct'
            elif 'primitive' in fcons and dom == 'Z' and math.gcd(*[int(v) for v in vals]) != 1: why = 'not primitive'
            if why: bad.append((w, why))
        if comp.get('kind') in ('infinite', 'finite') and not comp.get('witnesses'): bad.append((comp['values'], 'said to extend, but no completion is listed'))
    report(not bad, f"{n} completion(s) in ({', '.join(allv)}) substituted exactly, with the constraints {sorted(fcons) or 'none'} on the full tuple" + (f'; failing: {bad[:5]}' if bad else ''))
    report(None, f"the verdict is about ({', '.join(allv)}), and the problem above is the one in ({', '.join(names)}): which values of {', '.join(free)} complete each solution (none, finitely many, infinitely many) is not replayed")

HANDLERS = {'free-variables': check_free, 'congruence': check_congruence, 'quadratic-certificate': check_quadratic, 'reciprocity-certificate': check_reciprocity,
            'classification': check_classification, 'search': check_search, 'congruent-number': check_congruent,
            'bounded-region': check_bounded_region, 'two-isogeny-descent': check_descent, 'order-bound': check_order_bound, 'product-split': check_product_split,
            'padic-descent': check_padic, 'proof-rule': check_proof_rule, 'runge': check_runge, 'family': check_family, 'form-split': check_form_split}
print(f"Problem ({dom}{', ' + ', '.join(sorted(cons)) if cons else ''}): " + '; '.join(str(e) + ' = 0' for e in eqs) + (f"   [nonzero: {', '.join(map(str, dens))}]" if dens else '') + (f"   [exponents >= 0: {', '.join(expn)}]" if expn else ''))
def check_input():
    """The equations above are what every check uses. The card also records the lines as typed; where those use the
    same variable names and plain polynomial syntax, they are compared: clearing denominators in the typed line must
    give the card's equation (up to a constant and the excluded factors), with the same excluded factors."""
    lines = [str(t) for t in prob.get('input') or []]
    if not lines: return
    print('As typed in the Analyzer: ' + '; '.join(lines))
    sup = {'\u2070': '0', '\u00b9': '1', '\u00b2': '2', '\u00b3': '3', '\u2074': '4', '\u2075': '5', '\u2076': '6', '\u2077': '7', '\u2078': '8', '\u2079': '9'}
    by_len = sorted(names, key=len, reverse=True)
    def typed(side):  # split products written without a sign (11x, xy, 2(x+1)) into the card's variables
        side = re.sub('[' + ''.join(sup) + ']+', lambda m: '^' + ''.join(sup[ch] for ch in m.group(0)), side.replace('\u2212', '-').replace('\u00b7', '*'))
        out, i, prev = [], 0, False
        while i < len(side):
            ch = side[i]
            if ch.isspace(): i += 1; continue
            if ch.isdigit():
                j = i
                while j < len(side) and side[j].isdigit(): j += 1
                tok, operand = side[i:j], True
            elif ch.isalpha() or ch == '_':
                tok = next((nm for nm in by_len if side.startswith(nm, i)), None)
                if tok is None: raise ValueError('other variable names')
                j, operand = i + len(tok), True
            elif side.startswith('**', i): tok, j, operand = '**', i + 2, False
            elif ch in '+-*/^()': tok, j, operand = ch, i + 1, False
            else: raise ValueError(f'the character {ch!r}')
            if prev and (operand or tok == '('): out.append('*')
            out.append(tok); prev = operand or tok == ')'; i = j
        return sp.sympify(safe(' '.join(out), names), locals=loc)
    def prime_factors(polys):
        fs = set()
        for q in polys:
            for f, _ in sp.factor_list(sp.expand(q))[1]: fs.add(sp.Poly(f, *X).primitive()[1].as_expr() if sp.Poly(f, *X).LC() > 0 else -sp.Poly(f, *X).primitive()[1].as_expr())
        return fs
    try:
        if expn or len(lines) != len(eqs): raise ValueError('exponent variables, or a different number of equations')
        fr = []
        for ln in lines:
            if ln.count('=') != 1: raise ValueError('a line without exactly one "="')
            l, r = ln.split('='); fr.append(sp.fraction(sp.together(typed(l) - typed(r))))
    except (ValueError, sp.SympifyError, SyntaxError, TypeError, ZeroDivisionError) as e:
        print(f'  (the typed lines were not compared with the equations above: {e}; compare them yourself)'); return
    holes = prime_factors(dens); left = list(eqs); ok = prime_factors([d for _, d in fr]) == holes
    for num, _ in fr:
        hit = None
        for e in left:
            ratio = sp.cancel(sp.expand(num) / e) if e != 0 else sp.Integer(0)
            if ratio != 0 and prime_factors(sp.fraction(ratio)) <= holes: hit = e; break
        if hit is None: ok = False; break
        left.remove(hit)
    global input_differs
    input_differs = not ok
    report(True if ok else None, 'clearing denominators in the typed lines gives exactly these equations and excluded factors' if ok else 'the typed lines do not reduce to these equations and excluded factors by clearing denominators alone; the checks below are about the equations above, so compare them with the problem you mean')
input_differs = False
check_input()
v = card['verdict']
print(f"Verdict: {v['text']}  [{v.get('basis_meaning') or v.get('basis')}]")
print(f"- the listed solutions ({len(card['solutions'])}):")
try: check_solutions()
except (ValueError, TypeError, ZeroDivisionError) as e: report(False, f'a listed solution could not be read: {e}')
cited = []
for c in card['claims']:
    if not isinstance(c, dict) or not all(k in c for k in ('kind', 'basis', 'statement')): report(False, 'a claim without kind, basis and statement'); continue
    if c['kind'] == 'solutions': continue  # done above, for every card
    print(f"- {c['kind']} ({c['basis']}): {c['statement']}")
    fn = HANDLERS.get(c['kind'])
    before = len(proved)
    if fn:
        try: fn(c)
        except (KeyError, IndexError, ValueError, TypeError, ZeroDivisionError, AttributeError, sp.SympifyError, sp.PolynomialError) as e: report(False, f'the claim could not be read ({type(e).__name__}: {str(e)[:120]})')
    else: report(None, c.get('replayed') or 'not replayable: ' + c['basis'])
    if c['basis'] != 'verified':
        if len(proved) > before: proved.clear()  # a claim that is cited, searched or conditional proves nothing by its replay
        cited.append(f"{c['kind']} ({c['basis']})")

# What the verdict asserts (verdict.status since 1.8; older cards: verdict.kind), and whether the replayed claims give it
status = v.get('status') or {'none': 'none', 'complete': 'list', 'finite': 'fin', 'infinite': 'inf'}.get(v.get('kind'), 'unk')
n = len(card['solutions']); why = []
if v.get('basis') in ('cited', 'conditional'): why.append(f"the verdict is {v.get('basis')}: it rests on " + ('; '.join(map(str, v.get('relies_on') or [])) or 'a source') + ', which this script does not recheck')
elif status == 'none':
    if n: report(False, 'the verdict says there are no solutions, and the card lists some')
    elif 'exact' not in proved: why.append('no replayed claim proves that there are no solutions')
elif status == 'list':
    if 'exact' not in proved: why.append("no replayed claim proves that the card's list is complete" + ('; the family that was replayed proves that there are infinitely many solutions, not that it gives all of them' if 'infinite' in proved else ''))
elif status in ('inf', 'inf0'):
    if 'infinite' not in proved: why.append('no replayed claim proves that there are infinitely many solutions')
elif status == 'general': why.append('that the description gives every solution is not rechecked here' + ('; the replay does prove that there are infinitely many' if 'infinite' in proved else ''))
elif status in ('fin', 'fin0', 'finsome'): why.append('that there are finitely many solutions is not rechecked here')
if 'exact' in proved and 'infinite' in proved: report(False, 'one claim gives a complete finite list and another infinitely many solutions')
claims_little = status not in ('none', 'list', 'inf', 'inf0', 'general', 'fin', 'fin0', 'finsome') and v.get('basis') not in ('cited', 'conditional')
if input_differs: why.append('the lines as typed are not the equations that were checked (see the top)')
if not claims_little:
    if skips and not why: why.append(f'the verdict also rests on {skips} step(s) marked NOT REPLAYED above')
    if cited and not why: why.append('the verdict also rests on ' + ', '.join(cited))
    short = lambda t: t if len(t) <= 160 else t[:157] + '...'
    if why and notes: why.append('not rechecked: ' + ' | '.join(short(t) for t in notes[:3]) + (f' | and {len(notes) - 3} more' if len(notes) > 3 else ''))
print()
if fails:
    print(f'RESULT: FAILED. {fails} check(s) failed: the card does not hold together as it stands.'); sys.exit(1)
if why:
    print('RESULT: CHECKS PASSED, VERDICT NOT CONFIRMED BY THEM ALONE. Nothing that was rechecked failed, but ' + '; '.join(why) + '.'); sys.exit(2)
said = {'none': 'there are no solutions', 'list': f"the card's {n} solution(s) are all the solutions", 'inf': 'there are infinitely many solutions', 'inf0': 'there are infinitely many solutions'}.get(status)
if said: print(f'RESULT: VERDICT RECHECKED IN FULL. Every step it rests on was recomputed here: {said}' + ', for the problem as stated above.')
else: print(f'RESULT: VERDICT RECHECKED IN FULL. It claims only that the {n} listed solution(s) are solutions, and they are; it does not say there are no others.' if n else 'RESULT: NOTHING TO RECHECK. The verdict claims no proof and lists no solution.')
sys.exit(0)
