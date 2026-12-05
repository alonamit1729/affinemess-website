# "Compute elsewhere" code that solves: runs the generated Sage code (plain Python apart from one display line,
# stubbed here) and the SymPy code, and checks their answers. Needs node and python3 with sympy.
# From tools/diophantine-analyzer: python3 tests/compute_elsewhere_test.py   (Magma code is not run here)
import json, os, subprocess, sys
here = os.path.dirname(os.path.abspath(__file__)); eng = os.path.join(here, '..', 'src', 'engine.js')
GEN = "const DE = require(process.argv[1])(); const P = DE.buildProblem([process.argv[2]], { domain: 'Z' }); console.log(JSON.stringify(DE.codeFor(P, DE.classify(P))));"
STUB = 'continued_fraction = lambda x: "<cf>"\nsqrt = lambda x: x\n'
fails = 0
def ok(c, m):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', m)
def code(eq): return json.loads(subprocess.run(['node', '-e', GEN, eng, eq], capture_output=True, text=True, check=True).stdout)
def run(src): r = subprocess.run([sys.executable, '-c', src], capture_output=True, text=True, timeout=120); return r.stdout + r.stderr
CASES = [  # equation, text every output must contain, words the summary must contain
    ('x^2-61y^2=1', ['(1766319049, 226153980)', '(6239765965720528801, 798920165762330040)'], ['continued fraction', 'complete']),
    ('x^2-61y^2=-1', ['(29718, 3805)', '(104982939026082, 13441687959085)'], ['Nagell']),
    ('x^2-2y^2=7', ['(3, 1)', '(5, 3)', '(13, 9)'], ['Pell']),
    ('x^2-3y^2=-1', ['none, so there are no solutions'], ['Pell']),
    ('3x^2-xy-y^2=36', ['(4, 2)', '(6, 6)', '(10, 12)'], ['discriminant 13']),
    ('x^2+3y^2=28', ['(-5, -1)', '(1, 3)', '(4, -2)'], ['ellipse']),
    ('x^2+xy+y^2+3x-5y=10', ['(-8, 10)', '(2, 3)'], ['ellipse']),
]
for eq, want, words in CASES:
    c = code(eq)
    for kind in ('sage', 'sympy'):
        out = run((STUB if kind == 'sage' else '') + c[kind])
        ok(all(w in out for w in want), f'{eq} {kind}: {out.strip().splitlines()[-1][:140] if out.strip() else "(no output)"}')
    ok(all(w in c['about'] for w in words), f'{eq} summary: {c["about"][:100]}')
c = code('x^3-2x-4=0'); ok('SOLUTIONS' in c['sage'] and 'roots' in c['sympy'] and 'complete answer' in c['about'], 'one variable: integer roots')
out = run(c['sympy']); ok('[2]' in out, 'one variable, SymPy: ' + out.strip()[-60:])
c = code('x^4+y^4=z^2'); ok(c['about'].startswith('Only structure'), 'no method: the summary says so: ' + c['about'][:80])
c = code('x^3+y^3=7'); ok('Thue' in c['about'] and 'complete' in c['about'], 'Thue: ' + c['about'][:80])
c = code('3x+5y=7'); ok('linear' in c['about'] and 'Solution(A' in c['magma'], 'linear')
print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
