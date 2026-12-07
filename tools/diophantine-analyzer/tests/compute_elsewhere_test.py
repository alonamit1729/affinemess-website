# "Compute elsewhere" code that solves: runs the generated Sage code (with passagemath, pip install
# passagemath-standard; skipped if it is missing) and the SymPy code, and checks their answers and that the output
# explains itself. Needs node and python3 with sympy.
# From tools/diophantine-analyzer: python3 tests/compute_elsewhere_test.py   (Magma code is not run here)
import json, os, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__)); eng = os.path.join(here, '..', 'src', 'engine.js')
GEN = "const DE = require(process.argv[1])(); const P = DE.buildProblem(process.argv[2].split(';'), { domain: 'Z' }); console.log(JSON.stringify(DE.codeFor(P, DE.classify(P))));"
SAGE = 'import sys\nfrom sage.all import *\nfrom sage.repl.preparse import preparse_file\nexec(preparse_file(sys.stdin.read()))'
try:
    import sage.all  # noqa
    HAVE_SAGE = True
except Exception:
    HAVE_SAGE = False; print('note: Sage (passagemath) not installed, Sage code not run')
fails = 0
def ok(c, m):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', m)
def code(eq): return json.loads(subprocess.run(['node', '-e', GEN, eng, eq], capture_output=True, text=True, check=True).stdout)
def run(src, sage=False):
    r = subprocess.run([sys.executable, '-c', SAGE if sage else src], input=src if sage else None, capture_output=True, text=True, timeout=300); return r.stdout + r.stderr
CASES = [  # equation, text every output must contain, words the summary must contain
    ('x^2-61y^2=1', ['x1 = 1766319049,  y1 = 226153980', 'k = 2:  x = 6239765965720528801,  y = 798920165762330040', 'Step 3. Every solution'], ['continued fraction', 'complete']),
    ('x^2-61y^2=-1', ['u = 29718,  v = 3805', '2.  x = 104982939026082,  y = 13441687959085', 'fundamental solutions: solutions of'], ['Nagell']),
    ('x^2-2y^2=7', ['u = 3,  v = 1', '2.  x = 5,  y = 3', '3.  x = 13,  y = 9'], ['Pell']),
    ('x^2-3y^2=-1', ['there are none, so x^2 - 3*y^2 = -1 has no integer solutions'], ['Pell']),
    ('3x^2-xy-y^2=36', ['x = 4,  y = 2', 'x = 6,  y = 6', 'x = 10,  y = 12', 'Y^2 - 13*X^2 = -5616'], ['discriminant 13']),
    ('x^2+3y^2=28', ['(-5, -1)', '(1, 3)', '(4, -2)', '12.'], ['ellipse']),
    ('x^2-410286423278424y^2=1', ['j = 2329', 'x1 = 37653445023472058840...84777023371728320049  (103273 digits)', 'Check: x1^2 - 410286423278424*y1^2 = 1.'], ['103273 digits', '9314']),
    ('W = 5/6 B + Y;B = 9/20 D + Y;D = 13/42 W + Y;w = 7/12 (B + b);b = 9/20 (D + d);d = 11/30 (Y + y);y = 13/42 (W + w);W + B = m^2;D + Y = n(n+1)/2',
     ['(50389082 cattle in all when k = 1)', 'In all 77602714064868182695...23406626719455081800  (206545 digits)', 'D + Y = n(n + 1)/2 with n = (x1 - 1)/2: True.'], ['2329th power', 'cattle']),
    ('x^2+xy+y^2+3x-5y=10', ['(-8, 10)', '(2, 3)', '6.  (2, 3)'], ['ellipse']),
]
for eq, want, words in CASES:
    c = code(eq)
    for kind in ('sage', 'sympy') if HAVE_SAGE else ('sympy',):
        out = run(c[kind], kind == 'sage')
        ok(all(w in out for w in want) and 'Traceback' not in out, f'{eq} {kind}: {out.strip().splitlines()[-1][:140] if out.strip() else "(no output)"}')
        if kind == 'sage': ok('import math' not in c['sage'] and 'from math' not in c['sage'], f'{eq}: native Sage, no math imports')
    ok(all(w in c['about'] for w in words), f'{eq} summary: {c["about"][:100]}')
c = code('x^3-2x-4=0'); ok('SOLUTIONS' in c['sage'] and 'roots' in c['sympy'] and 'complete answer' in c['about'], 'one variable: integer roots')
out = run(c['sympy']); ok('solutions: x = 2' in out, 'one variable, SymPy: ' + out.strip()[-60:])
c = code('x^4+y^4=z^2'); ok(c['about'].startswith('A quartic of genus 1') and 'EllipticCurve([0, 0, 0, 1, 0])' in c['sage'], 'even quartic: elliptic curve code: ' + c['about'][:80])
c = code('x^2*y^3 + z^5 = w^7 + 1'); ok(c['about'].startswith('Only structure'), 'no method: the summary says so: ' + c['about'][:80])
c = code('x^3+y^3=7'); ok('Thue' in c['about'] and 'complete' in c['about'], 'Thue: ' + c['about'][:80])
c = code('3x+5y=7'); ok('linear' in c['about'] and 'IsConsistent(A' in c['magma'], 'linear')
out = run(c['sympy']); ok('(x, y) = (5*t_0 + 14, -3*t_0 - 7)' in out, 'linear, SymPy: ' + out.strip()[-50:])
if HAVE_SAGE: out = run(c['sage'], True); ok('one solution is (14, -7)' in out and 't1 * (5, -3)' in out, 'linear, Sage: ' + out.strip()[-50:])
print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
