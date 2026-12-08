// node engine_test.js <path to engine.js>
const path = require('path');
const E = require(path.resolve(process.argv[2]))();
let fails = 0; const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const prob = (s, o = {}) => E.buildProblem(Array.isArray(s) ? s : [s], o);
const fams = P => E.classify(P).fam.map(f => f.id);

// parsing
let p = E.parseEquation('6x^3-8x^2y=4'); ok(p.ok, 'parse 6x^3-8x^2y=4: ' + p.latex);
p = E.parseEquation('x² + y² = z²'); ok(p.ok && /x\^\{2\}/.test(p.latex), 'unicode superscripts: ' + p.latex);
p = E.parseEquation('2^x = y'); ok(p.ok && p.expo, 'variable exponent: exponential equation');
{ const Pf = E.buildProblem(['n! = y^2'], { domain: 'Z', constraints: {} }); ok(Pf.expo && Pf.expo.hasFact, 'factorial accepted (exponent/factorial pipeline, since 2026-12-07)'); }
p = E.parseEquation('sqrt(x)=2'); ok(!p.ok && p.scope, 'function rejected');
p = E.parseEquation('(x+1)(x-1) = y'); ok(p.ok, 'implicit paren mult: ' + p.latex);
p = E.parseEquation('x1 + x_2 = 3'); ok(p.ok && /x_\{1\}/.test(p.latex), 'subscripts: ' + p.latex);
p = E.parseEquation('x^2 = 2 = y'); ok(!p.ok, 'two = rejected');

// normalization
let P = prob('6x^3-8x^2y=4'); ok(P.ok && E.eqTex(P.eqs[0], P.vars) === '3x^{3} - 4x^{2} y = 2', 'normalized: ' + E.eqTex(P.eqs[0], P.vars));
P = prob('y^2 = x^3 - 5'); ok(fams(P).includes('mordell'), 'Mordell detected ' + fams(P));
let c = E.classify(P).fam.find(f => f.id === 'mordell'); ok(c.data.k === -5n, 'Mordell k = -5');
P = prob('x^3 - y^2 = 17'); c = E.classify(P).fam.find(f => f.id === 'mordell'); ok(c && c.data.k === -17n, 'x^3 - y^2 = 17 -> y^2 = x^3 - 17 : k=' + (c && c.data.k));
P = prob('y^2 + x^3 = 2'); c = E.classify(P).fam.find(f => f.id === 'mordell'); ok(c && c.data.flipX && c.data.k === 2n, 'flip x: k=' + (c && c.data.k));
P = prob('x^3+y^3+z^3=42'); ok(fams(P).includes('threecubes'), 'three cubes');
P = prob('x^2-61y^2=1'); ok(fams(P).includes('binquad'), 'Pell');
P = prob('(x^5-1)/(x-1)=y^2'); ok(fams(P).includes('nagell'), 'Nagell-Ljunggren from quotient: ' + fams(P));
ok(P.exclusions.length === 1, 'exclusion x-1 recorded');
P = prob('1+x+x^2+x^3 = y^2'); ok(fams(P).includes('nagell'), 'Nagell-Ljunggren from sum');
P = prob('a/(b+c)+b/(c+a)+c/(a+b)=4'); ok(fams(P).includes('bremnermacleod') && E.classify(P).fam.find(f => f.id === 'bremnermacleod').data.N === 4n, 'Bremner-Macleod N=4: ' + fams(P));
P = prob('x^2+y^2+z^2=3xyz'); ok(fams(P).includes('markov'), 'Markov');
P = prob('x^5+y^5=z^5'); ok(fams(P).includes('fermat'), 'Fermat');
P = prob('x^2+y^3=z^7'); ok(fams(P).includes('genfermat'), 'generalized Fermat (2,3,7)');
P = prob('x^3-2y^3=1'); ok(fams(P).includes('thue'), 'Thue');
P = prob('y^2=x^5+1'); ok(fams(P).includes('hyperelliptic'), 'hyperelliptic');
P = prob('y^2=x^4+1'); ok(fams(P).includes('genus1'), 'genus 1 quartic');
P = prob('3x^2+4y^2=5z^2'); ok(fams(P).includes('ternquad'), 'ternary quadratic');
P = prob('x^3+y^3+z^3=x+y+z+1'); ok(fams(P).includes('surface'), 'surface fallback');

// local checks
P = prob('x^3+y^3+z^3=4'); let L = E.localCheck(P); ok(L.obstruction && L.obstruction.m === 9, 'three cubes = 4 obstructed mod 9: ' + JSON.stringify(L.obstruction));
P = prob('x^2+y^2=3'); L = E.localCheck(P); ok(L.obstruction && L.obstruction.m === 4, 'x^2+y^2=3 obstructed mod 4');
P = prob('3x^2+4y^2=5z^2', { domain: 'Z' }); L = E.localCheck(P); console.log('     3x^2+4y^2=5z^2 local:', JSON.stringify(L.obstruction), 'checked', L.checked.slice(0, 12).join(','));
P = prob('x^2+y^2=3', { domain: 'Q' }); L = E.localCheck(P); ok(L.obstruction, 'x^2+y^2=3 over Q obstructed: ' + JSON.stringify(L.obstruction));
P = prob('y^2 = x^3 + 7'); L = E.localCheck(P); console.log('     y^2=x^3+7 local obstruction mod m:', JSON.stringify(L.obstruction), '(none expected; Lebesgue argument is global)');
ok(E.noRealSolutions(prob('x^2+y^4+1=0').eqs[0]), 'no real solutions certificate');

// search
P = prob('y^2 = x^3 - 2'); let S = E.search(P, { bound: 50 }); ok(S.solutions.some(s => s[0] === '3' && s[1] === '5'), 'y^2=x^3-2 finds (3,5): ' + JSON.stringify(S.solutions));
P = prob('x^2-2y^2=1'); S = E.search(P, { bound: 100 }); ok(S.solutions.some(s => s.join() === '17,12'), 'Pell finds 17,12: ' + S.solutions.length + ' sols');
P = prob('(x^5-1)/(x-1)=y^2'); S = E.search(P, { bound: 40 }); ok(S.solutions.some(s => s.join() === '3,11'), 'NL finds (3,11): ' + JSON.stringify(S.solutions));
ok(!S.solutions.some(s => s[0] === '1'), 'NL excludes x=1');
P = prob('x^2+y^2=z^2', { constraints: { positive: true } }); S = E.search(P, { bound: 30 }); ok(S.solutions.some(s => s.join() === '3,4,5'), 'Pythagorean primitive: ' + S.solutions.slice(0, 5).map(s => s.join(',')).join(' | '));
P = prob('y^2 = x^3 + 1', { domain: 'Q' }); S = E.search(P, { bound: 20 }); ok(S.solutions.length > 0, 'rational y^2=x^3+1: ' + JSON.stringify(S.solutions));
P = prob('x^2+y^2=2', { domain: 'Q' }); S = E.search(P, { bound: 12 }); ok(S.solutions.some(s => s.join() === '1/5,7/5'), 'rational circle x^2+y^2=2: ' + S.solutions.slice(0, 8).map(s => s.join(',')).join(' | '));
P = prob('x^3+y^3+z^3=29'); S = E.search(P, { bound: 6 }); ok(S.solutions.some(s => s.join() === '1,1,3' || s.slice().sort().join() === '1,1,3'), 'cubes 29: ' + S.solutions.slice(0, 4).map(s => s.join(',')).join(' | '));

// verification of known three-cubes data
for (const r of E.KNOWN.threecubes.reps) { const Pk = prob(`x^3+y^3+z^3=${r.k}`); const v = E.verify(Pk, r.x.map(E.rParse)); ok(v.ok, `known rep of ${r.k} by ${r.by}: ${v.ok ? 'verified' : v.why}`); }
for (const s of E.KNOWN.nagell) { const Pk = prob(`(x^${s.n}-1)/(x-1)=y^${s.q}`); ok(E.verify(Pk, [E.rParse(s.x), E.rParse(s.y)]).ok, `NL known (${s.x},${s.y}) n=${s.n} q=${s.q}`); }

// bounded / complete
P = prob('x^2+3y^2=31', {}); let box = E.boundedBox(P); ok(box, 'bounded box for x^2+3y^2=31'); let en = E.enumerateBox(P, box); ok(en && en.complete && en.solutions.length === 4, 'x^2+3y^2=31 complete: ' + JSON.stringify(en && en.solutions));
P = prob('x^2+y^2+z^2=27', { constraints: { positive: true } }); box = E.boundedBox(P); en = E.enumerateBox(P, box); ok(en && en.solutions.length > 0, 'x^2+y^2+z^2=27 positive: ' + JSON.stringify(en && en.solutions));

// linear
let lin = E.solveLinearZ([[6n, 10n, 15n]], [1n]); ok(lin && lin.basis.length === 2 && 6n * lin.particular[0] + 10n * lin.particular[1] + 15n * lin.particular[2] === 1n, 'linear 6x+10y+15z=1: ' + JSON.stringify(lin, (k, v) => typeof v === 'bigint' ? v.toString() : v));
lin = E.solveLinearZ([[2n, 4n]], [3n]); ok(lin === null, 'linear 2x+4y=3 unsolvable');
lin = E.solveLinearZ([[1n, 1n, 1n], [1n, 2n, 3n]], [6n, 14n]); ok(lin && lin.basis.length === 1, 'linear system: ' + JSON.stringify(lin, (k, v) => typeof v === 'bigint' ? v.toString() : v));

// Pell
let pe = E.pellFundamental(61n); ok(pe && pe.x === 1766319049n && pe.y === 226153980n, 'Pell 61: ' + (pe && pe.x));
pe = E.pellFundamental(2n); ok(pe && pe.x === 3n && pe.minusOne && pe.minusOne.x === 1n, 'Pell 2 with -1');

// univariate
ok(JSON.stringify(E.uIntRoots([-6n, 11n, -6n, 1n], true).roots.map(String).sort()) === '["1","2","3"]', 'cubic integer roots 1,2,3');
ok(E.uRatRoots([-1n, 0n, 0n, 2n]).length === 0 && E.uRatRoots([1n, -3n, 2n]).length === 2, 'rational roots');

// verify / parse assignment
P = prob('x^2-2y^2=1'); ok(E.verify(P, E.parseAssignment(P, '(3, 2)')).ok, 'verify (3,2)'); ok(!E.verify(P, E.parseAssignment(P, 'x=3, y=1')).ok, 'reject (3,1)');

// code generation
P = prob('y^2 = x^3 - 5'); const code = E.codeFor(P, E.classify(P)); ok(/EllipticCurve\(\[0, 0, 0, 0, -5\]\)/.test(code.sage), 'sage code mordell');
console.log(code.sympy);
console.log(fails ? `\n${fails} FAILURES` : '\nALL OK');
// extras
{
  const id = E.identityCheck('(x-1)(x^4+x^3+x^2+x+1)', 'x^5-1'); ok(id.identical, 'identity check true');
  const id2 = E.identityCheck('(x+y)^2', 'x^2+y^2'); ok(!id2.identical && id2.difference_numerator === '2*x*y', 'identity diff: ' + id2.difference_numerator);
  let P = prob('x^3+y^3+z^3=4'); ok(!E.checkMod(P, 9).solvable, 'checkMod 9');
  P = prob('3x^2 - 4xy + 5y^2 - 2x = 100'); const fam = E.classify(P).fam.find(f => f.id === 'binquad'); const el = E.ellipticQuadratic(P, fam.data); ok(el && el.complete, 'elliptic quadratic complete: ' + JSON.stringify(el.solutions) + ' range ' + el.range);
  P = prob('x^2 + xy + y^2 = 7'); const f2 = E.classify(P).fam.find(f => f.id === 'binquad'); const el2 = E.ellipticQuadratic(P, f2.data); ok(el2.solutions.length === 12, 'x^2+xy+y^2=7 has 12 solutions: ' + el2.solutions.length);
  ok(E.solTex(['1/5', '-7', '0']) === '\\bigl(\\tfrac{1}{5},\\allowbreak\\ -7,\\allowbreak\\ 0\\bigr)' && E.solTex(['2', '-7']) === '(2,\\allowbreak\\ -7)', 'solTex');
  console.log('     key hash', E.hashKey(E.eqKey(P)));
}
console.log(fails ? `\n${fails} FAILURES` : '\nALL OK (extras)');
