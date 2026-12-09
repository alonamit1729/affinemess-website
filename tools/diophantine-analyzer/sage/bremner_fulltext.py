# Writes the smallest positive solution of a/(b+c) + b/(a+c) + c/(a+b) = N in full, one text file per N, for the
# Analyzer's "full numbers" link: data/bremner/N<N>.txt. Plain Python with gmpy2 (pip install gmpy2), no Sage needed.
#   python3 sage/bremner_fulltext.py            every N whose solution has 6,001 to 260,000 digits
#   python3 sage/bremner_fulltext.py 24 60      just these N
# The point k_1 P_1 + k_2 P_2 + T comes from data/bremner200.json; the triple is rebuilt here from scratch (exact
# rational arithmetic on E_N), checked by substitution, and compared with the digit counts and the first and last 15
# digits that Sage stored in the table. Solutions up to 6,000 digits are computed by the Analyzer itself in the browser;
# above 260,000 digits a file would pass 1 MB (see the repo's CLAUDE.md, "Large files").
import json, os, sys
from gmpy2 import mpq, mpz, gcd
here = os.path.dirname(os.path.abspath(__file__)); data = os.path.join(here, '..', 'data')
T = json.load(open(os.path.join(data, 'bremner200.json')))
LO, HI = 6001, 260000

def add(cv, P, Q):  # affine points on y^2 = x^3 + a2 x^2 + a4 x; None is the point at infinity
    a2, a4 = cv
    if P is None: return Q
    if Q is None: return P
    if P[0] == Q[0]:
        if P[1] != Q[1] or P[1] == 0: return None
        lam = (3 * P[0] * P[0] + 2 * a2 * P[0] + a4) / (2 * P[1])
    else: lam = (Q[1] - P[1]) / (Q[0] - P[0])
    x = lam * lam - a2 - P[0] - Q[0]
    return (x, -(lam * (x - P[0]) + P[1]))
def mul(cv, P, k):
    if k < 0: P, k = (P[0], -P[1]), -k
    R = None
    for bit in bin(k)[2:]:
        R = add(cv, R, R)
        if bit == '1': R = add(cv, R, P)
    return R
def triple(N, Q):  # a : b : c = (8(N+3) - x + y) : (8(N+3) - x - y) : (-8(N+3) - 2(N+2)x)
    x, y = Q; K = 8 * (N + 3)
    v = [K - x + y, K - x - y, -K - 2 * (N + 2) * x]
    L = mpz(1)
    for t in v: L = L * t.denominator // gcd(L, t.denominator)
    v = [mpz(t * L) for t in v]; g = gcd(gcd(v[0], v[1]), v[2]); v = [t // g for t in v]
    return [-t for t in v] if v[0] < 0 else v
def digits_of(sm):
    d = sm.get('digits'); return max(d) if isinstance(d, list) else d or sm.get('digitsLit') or round(sm['hhat'] * 0.6512)

want = [int(a) for a in sys.argv[1:]]
os.makedirs(os.path.join(data, 'bremner'), exist_ok=True)
for r in T:
    sm = r.get('smallest'); N = r['N']
    if not sm or not sm.get('k'): continue
    if want and N not in want: continue
    if not want and not (LO <= digits_of(sm) <= HI): continue
    cv = (mpq(int(r['a2'])), mpq(int(r['a4']))); pt = lambda p: (mpq(p[0]), mpq(p[1]))
    Q = pt(sm['T']) if sm.get('T') else None
    for k, g in zip(sm['k'], r['gens']):
        if k: Q = add(cv, Q, mul(cv, pt(g), k))
    a, b, c = triple(N, Q)
    assert a > 0 and b > 0 and c > 0, N
    assert a * (a + b) * (a + c) + b * (b + a) * (b + c) + c * (c + a) * (c + b) == N * (a + b) * (b + c) * (c + a), N  # the equation, denominators cleared
    s = [str(t) for t in (a, b, c)]
    if isinstance(sm.get('digits'), list):  # the table's own record of the same numbers
        assert [len(t) for t in s] == sm['digits'] and [t[:15] for t in s] == sm['head'] and [t[-15:] for t in s] == sm['tail'], N
    kP = ' + '.join(f"{k}*P{i + 1 if len(r['gens']) > 1 else ''}" for i, k in enumerate(sm['k']) if k).replace('+ -', '- ') + (' + T' if sm.get('T') else '')
    head = [f"# The smallest positive integer solution of a/(b+c) + b/(a+c) + c/(a+b) = {N}.",
            f"# It comes from the point {kP} on the elliptic curve E_{N}: y^2 = x^3 + {r['a2']}x^2 + {r['a4']}x, where "
            + ', '.join(f"P{i + 1 if len(r['gens']) > 1 else ''} = ({g[0]}, {g[1]})" for i, g in enumerate(r['gens'])) + (f", T = ({sm['T'][0]}, {sm['T'][1]})" if sm.get('T') else '') + '.',
            f"# a, b, c have {len(s[0])}, {len(s[1])}, {len(s[2])} digits. Checked by substitution (exact integer arithmetic).",
            "# From the Diophantine Analyzer, https://affinemess.com/#applets/diophantine-analyzer (A. Bremner and A. Macleod,",
            "# An unusual cubic representation problem, Annales Math. Inform. 43 (2014) 29-41).", '']
    text = '\n'.join(head) + ''.join(f"{n} = {t}\n\n" for n, t in zip('abc', s))
    path = os.path.join(data, 'bremner', f'N{N}.txt')
    old = open(path).read() if os.path.exists(path) else None
    if old != text: open(path, 'w').write(text)
    print(f"N = {N}: {kP}, {len(s[0])} digits, {len(text):,} bytes{'' if old != text else ' (unchanged)'}", flush=True)
