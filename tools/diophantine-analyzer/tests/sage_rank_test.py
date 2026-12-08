# Generated Sage code and "rank not provably correct" (Alon, 2026-12-08).
# E.rank() alone uses mwrank's 2-descent and fails on y^2 = x^3 + k for k = 123, 174, 213. Every generator that needs
# a Mordell-Weil group must go through the helper rank_and_basis: E.rank(), then E.rank(only_use_mwrank=False)
# (the L-function, a proof for rank 0 or 1), then rank bounds with no completeness claim. Checks the code text,
# that it compiles as Python, that no bare E.rank() / E.gens() / E.integral_points() is left, and that the problem key
# is printed only when the rank was proven. Needs node and python3.
# From tools/diophantine-analyzer: python3 tests/sage_rank_test.py
import json, os, re, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__)); eng = os.path.join(here, '..', 'src', 'engine.js')
GEN = "const DE = require(process.argv[1])(); const P = DE.buildProblem(process.argv[2].split(';'), { domain: 'Z' }); console.log(JSON.stringify(DE.codeFor(P, DE.classify(P))));"
def code(eq): return json.loads(subprocess.run(['node', '-e', GEN, eng, eq], capture_output=True, text=True, check=True).stdout)
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
def sage_to_py(src):  # enough preparsing to compile: R.<x,y> = QQ[] and ^ are Sage syntax
    src = re.sub(r'^(\s*)(\w+)\.<[^>]*> = .*$', r'\1\2 = None', src, flags=re.M)
    return src
CASES = ['y^2 = x^3 + 123', 'y^2 = x^3 + 174', 'y^2 = x^3 + 213', 'y^2 = x^3 - 2',
         'y^2 = x^3 + x^2 + 3x + 5', 'y^2 + xy = x^3 - x + 1', 'x^4 + 3x^2y^2 - y^4 = z^2', 'x^3 + y^3 = 7z^3']
for eq in CASES:
    c = code(eq); s = c.get('sage') or ''
    if 'EllipticCurve' not in s: ok(False, f'{eq}: no elliptic-curve Sage code'); continue
    ok('def rank_and_basis' in s and 'only_use_mwrank=False' in s and 'rank_bounds()' in s, f'{eq}: helper with only_use_mwrank=False and rank bounds')
    body = s.split('# --- end of helper ---', 1)[-1]
    body = '\n'.join(l for l in body.split('\n') if not l.lstrip().startswith('#'))  # comments may name them
    bare = re.findall(r'\b\w+\.(?:rank\(\)|gens\(\)|integral_points\((?!mw_base))', body)
    ok(not bare, f'{eq}: no bare rank()/gens()/integral_points() outside the helper {bare}')
    try: compile(sage_to_py(s), eq, 'exec'); ok(True, f'{eq}: compiles as Python')
    except SyntaxError as e: ok(False, f'{eq}: does not compile: {e}')
for k in (123, 174, 213):
    s = code(f'y^2 = x^3 + {k}')['sage']
    ok(f'EllipticCurve([0, 0, 0, 0, {k}])' in s and 'proven_integral_points(E)' in s and 'NOT proven complete' in s, f'k = {k}: integral points from a proven basis, honest fallback')
# the problem key is printed only when the rank was proven (app.js stampSage)
app = open(os.path.join(here, '..', 'src', 'app.js'), encoding='utf-8').read()
ok("'if not UNPROVEN: '" in app and '(?:if not UNPROVEN: )?' in app, 'stampSage guards the PROBLEM line with UNPROVEN, and sageCodeBody strips it')
ok('E.rank(only_use_mwrank=False)' in app and 'RANK_BOUNDS' in app and 'analytic_rank()' not in app, 'congruent card: only_use_mwrank=False, rank bounds, no bare analytic rank')
# the congruent card's code, with n = 5, compiles as Python
i = app.index('function cnSageCode'); j = app.index('].join', i)
lines = [m.group(1) for m in re.finditer(r'^\s*`(.*)`,?\s*$', app[i:j], flags=re.M)]
src = '\n'.join(lines).replace('${m}', '5')
src = re.sub(r'\$\{[^}]*\}', '0', src)
try: compile(src, 'cnSageCode', 'exec'); ok('r = E.rank(only_use_mwrank=False)' in src, 'congruent card code compiles and uses only_use_mwrank=False')
except SyntaxError as e: ok(False, f'congruent card code does not compile: {e}')
print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
