#!/usr/bin/env python3
"""Independent exact tests of the Analyzer's smoothness and cubic group code.

Usage: python3 smooth_group_regression.py /absolute/path/to/engine.js
Dependencies: Python 3 standard library and Node.js. No network, no writes to engine.

The oracle is affine general-Weierstrass arithmetic using fractions.Fraction.
The tested implementation uses projective homogeneous chord-and-tangent arithmetic.
"""
from fractions import Fraction as Q
from functools import reduce
from math import gcd, lcm
from pathlib import Path
import json
import subprocess
import sys


def require(condition, message):
    if not condition:
        raise RuntimeError(message)


def add(E, P, R):
    a1, a2, a3, a4, a6 = map(Q, E)
    if P is None:
        return R
    if R is None:
        return P
    x, y = P
    u, v = R
    if x == u and y + v + a1 * x + a3 == 0:
        return None
    slope = ((3*x*x + 2*a2*x + a4 - a1*y) / (2*y + a1*x + a3)
             if P == R else (v-y)/(u-x))
    intercept = y - slope*x
    xx = slope*slope + a1*slope - a2 - x - u
    return xx, -(slope+a1)*xx-intercept-a3


def neg(E, P):
    return None if P is None else (P[0], -P[1]-E[0]*P[0]-E[2])


def mul(E, P, n):
    if n < 0:
        P, n = neg(E, P), -n
    ans = None
    while n:
        if n & 1:
            ans = add(E, ans, P)
        P, n = add(E, P, P), n >> 1
    return ans


def on_curve(E, P):
    if P is None:
        return True
    a1, a2, a3, a4, a6 = E
    x, y = P
    return y*y+a1*x*y+a3*y == x*x*x+a2*x*x+a4*x+a6


def discriminant(E):
    a1, a2, a3, a4, a6 = E
    b2 = a1*a1+4*a2
    b4 = 2*a4+a1*a3
    b6 = a3*a3+4*a6
    b8 = a1*a1*a6+4*a2*a6-a1*a3*a4+a2*a3*a3-a4*a4
    return -b2*b2*b8-8*b4*b4*b4-27*b6*b6+9*b2*b4*b6


def inverse(M):
    A = [list(map(Q, row))+[Q(int(i == j)) for j in range(3)]
         for i, row in enumerate(M)]
    for j in range(3):
        p = next(i for i in range(j, 3) if A[i][j])
        A[p], A[j] = A[j], A[p]
        z = A[j][j]
        A[j] = [v/z for v in A[j]]
        for i in range(3):
            if i != j:
                z = A[i][j]
                A[i] = [a-z*b for a, b in zip(A[i], A[j])]
    return [row[3:] for row in A]


def projective(P, inv):
    p = [Q(0), Q(1), Q(0)] if P is None else [P[0], P[1], Q(1)]
    p = [sum(a*b for a, b in zip(row, p)) for row in inv]
    den = lcm(*(v.denominator for v in p))
    p = [int(v*den) for v in p]
    g = reduce(gcd, p)
    p = [v//g for v in p]
    if next(v for v in p[::-1] if v) < 0:
        p = [-v for v in p]
    return list(map(str, p))


def pmul(A, B):
    C = {}
    for a, c in A.items():
        for b, d in B.items():
            e = tuple(x+y for x, y in zip(a, b))
            C[e] = C.get(e, Q(0))+c*d
    return {e: c for e, c in C.items() if c}


def form(E, M):
    a1, a2, a3, a4, a6 = E
    F = {(0, 2, 1): Q(1), (1, 1, 1): a1, (0, 1, 2): a3,
         (3, 0, 0): Q(-1), (2, 0, 1): -a2,
         (1, 0, 2): -a4, (0, 0, 3): -a6}
    terms = {}
    for e, c in F.items():
        sub = {(0, 0, 0): c}
        for i in range(3):
            linear = {tuple(int(j == k) for j in range(3)): Q(M[i][k])
                      for k in range(3)}
            for _ in range(e[i]):
                sub = pmul(sub, linear)
        for ex, co in sub.items():
            terms[ex] = terms.get(ex, Q(0))+co
    den = lcm(*(v.denominator for v in terms.values()))
    return [{'c': str(int(c*den)), 'e': list(e)} for e, c in terms.items() if c]


def fixtures():
    # Coefficients in y²+a1xy+a3y=x³+a2x²+a4x+a6.
    examples = [
        ('infinite Mordell', (0, 0, 0, 0, -2), (3, 5), 0),
        ('order 2', (0, 0, 0, -1, 0), (0, 0), 2),
        ('order 3', (0, 0, 1, 0, 0), (0, 0), 3),
        ('order 4', (1, -1, -1, 0, 0), (0, 0), 4),
        ('order 5', (0, -1, -1, 0, 0), (0, 0), 5),
        ('order 6', (0, -2, -2, 0, 0), (0, 0), 6),
        ('order 7', (-1, 2, 2, 0, 0), (0, 0), 7),
        ('order 8', (7, -3, -3, 0, 0), (0, 0), 8),
        ('order 9', (3, 6, 6, 0, 0), (0, 0), 9),
        ('order 10', (-5, -24, -24, 0, 0), (0, 0), 10),
        ('order 12', (-1, Q(-10, 3), Q(-10, 3), 0, 0), (0, 0), 12),
    ]
    matrices = [
        [[1, 0, 0], [0, 1, 0], [0, 0, 1]],
        [[1, 2, 0], [0, 1, 1], [1, 0, 1]],
        [[2, 1, 1], [1, 1, 0], [1, 0, 2]],
    ]
    out = []
    for name, E, P, expected_order in examples:
        E, P = tuple(map(Q, E)), tuple(map(Q, P))
        require(discriminant(E) != 0, name+' is singular')
        require(on_curve(E, P), name+' point is off curve')
        oracle_order = next((n for n in range(1, 13) if mul(E, P, n) is None), 0)
        require(oracle_order == expected_order, name+' oracle order mismatch')
        points = [mul(E, P, n) for n in [-2, -1, 0, 1, 2, 3]]
        for mi, M in enumerate(matrices):
            inv = inverse(M)
            for oi, O in enumerate([None, P]):
                def subO(p):
                    return add(E, p, neg(E, O))
                cases = []
                for p in points:
                    cases.append({'op': 'neg', 'p': projective(p, inv),
                                  'want': projective(add(E, mul(E, O, 2), neg(E, p)), inv)})
                    for n in [-3, 0, 1, 2, 5]:
                        cases.append({'op': 'mul', 'p': projective(p, inv), 'n': n,
                                      'want': projective(add(E, O, mul(E, subO(p), n)), inv)})
                    for q in points:
                        cases.append({'op': 'add', 'p': projective(p, inv), 'q': projective(q, inv),
                                      'want': projective(subO(add(E, p, q)), inv)})
                out.append({'name': f'{name}; matrix={mi}; origin={oi}', 'F': form(E, M),
                            'O': projective(O, inv), 'P': projective(add(E, O, P), inv),
                            'order': expected_order, 'cases': cases})
    return out


RUNNER = r'''
const fs = require('fs');
const D = require(process.argv[1])();
const fixtures = JSON.parse(fs.readFileSync(0, 'utf8'));
let checks = 0, smoothConfirmed = 0, smoothUnknown = 0, formerlyMissedSmooth = null;
function check(c, m) { if (!c) throw new Error(m); checks++; }
function eq(p,q) {
  if (!p || !q || !p.some(x=>x!==0n) || !q.some(x=>x!==0n)) return false;
  return p[0]*q[1] === p[1]*q[0] && p[0]*q[2] === p[2]*q[0] && p[1]*q[2] === p[2]*q[1];
}
for (const f of fixtures) {
  const F=f.F.map(t=>({c:BigInt(t.c),e:t.e})), O=f.O.map(BigInt), P=f.P.map(BigInt);
  const sm=D.smoothCheck(F,3,5000);
  check(sm.smooth!==false, f.name+': smooth oracle curve declared singular');
  if(sm.smooth===true) smoothConfirmed++; else smoothUnknown++;
  const G=D.cubicGroup(F,O);
  check(G.order(O)===1, f.name+': origin order');
  check(G.order(P)===f.order, f.name+': point order');
  for(const c of f.cases) {
    const p=c.p.map(BigInt);
    const got=c.op==='add'?G.add(p,c.q.map(BigInt)):c.op==='mul'?G.mul(p,c.n):G.neg(p);
    check(eq(got,c.want.map(BigInt)),f.name+': '+c.op+' differs from affine Fraction oracle');
    check(D.fEval(F,got)===0n,f.name+': group result off cubic');
  }
}
for(const [name,eqn,expected] of [
  ['cusp','y^2*z=x^3',false],
  ['node','y^2*z=x^2*(x+z)',false],
  ['non-real singularities','z*(x^2+y^2+z^2)=0','not-true'],
  ['quadratic-real singularities','y*(x^2+y^2-2*z^2)=0','not-true'],
  ['smooth formerly missed by coordinate guards','x^3-3*x^2*y+3*y^3+9*x*y*z-9*y^2*z-3*z^3=0','not-false'],
]) {
  const P=D.buildProblem([eqn],{domain:'Q',constraints:{}}),F=P.eqs[0].terms;
  const sm=D.smoothCheck(F,3,5000);
  const okay=expected==='not-true'?sm.smooth!==true:expected==='not-false'?sm.smooth!==false:sm.smooth===expected;
  check(okay,name+': unexpected smoothness result '+JSON.stringify(sm,(_,v)=>typeof v==='bigint'?String(v):v));
  if(expected==='not-false') formerlyMissedSmooth=sm;
}
console.log(JSON.stringify({checks,groupFixtures:fixtures.length,smoothConfirmed,smoothUnknown,
  formerlyMissedSmooth,
  result:'PASS: independent group oracle; singularities over quadratic extensions; conservative smoothness limitation'},null,2));
'''


def poly_add(A, B):
    C = [0]*max(len(A), len(B))
    for i, c in enumerate(A): C[i] += c
    for i, c in enumerate(B): C[i] += c
    return C


def poly_mul(A, B):
    C = [0]*(len(A)+len(B)-1)
    for i, c in enumerate(A):
        for j, d in enumerate(B): C[i+j] += c*d
    return C


def main():
    if len(sys.argv) != 2:
        raise SystemExit(__doc__)
    # Exact certificate for the smooth-but-unconfirmed cubic, independent of any CAS.
    A, B = [-1, 0, 0, -3, 1], [1, 3, -2, 3]
    U, V = [-155, 175, -177], [46, 37, -196, 59]
    require(poly_add(poly_mul(U, A), poly_mul(V, B)) == [201, 0, 0, 0, 0, 0, 0],
            'smoothness Bezout identity failed')
    engine = str(Path(sys.argv[1]).resolve(strict=True))
    done = subprocess.run(['node', '-e', RUNNER, engine], input=json.dumps(fixtures()),
                          text=True, capture_output=True, timeout=60)
    print(done.stdout, end='')
    if done.returncode:
        print(done.stderr, file=sys.stderr)
        raise SystemExit(done.returncode)


if __name__ == '__main__':
    main()
