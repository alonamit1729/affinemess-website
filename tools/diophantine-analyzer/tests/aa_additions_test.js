// node tests/aa_additions_test.js src/engine.js
// Andreescu–Andrica additions (2026-12-12): Bennett–Skinner Theorem 1.1, the coprime split with a constant, four cubes from a seed.
const path = require('path');
const E = require(path.resolve(process.argv[2] || path.join(__dirname, '../src/engine.js')))();
let fails = 0, n = 0; const ok = (c, msg) => { n++; if (!c) { fails++; console.log('FAIL', msg); } };
const prob = (s, cons = {}) => E.buildProblem([s], { domain: 'Z', constraints: cons });
const key = v => v.join(',');
const same = (got, want) => { const a = got.map(key).sort().join(' | '), b = want.map(v => v.map(String)).map(key).sort().join(' | '); return a === b ? true : (console.log('   got ', a, '\n   want', b), false); };

// ---- Bennett–Skinner, two unknowns: x^n +- 1 = C z^2 against brute force for |x| <= 60 ----
const isq = r => { if (r < 0n) return null; const z = E.isqrt(r); return z * z === r ? z : null; };
for (const C of [1n, 2n, 3n, 5n, 6n, 10n, 11n, 13n, 17n]) for (const nn of [4, 5, 6, 7, 8, 9, 10, 12, 23, 46]) for (const dl of [1n, -1n]) {
  const P = prob(`x^${nn} ${dl > 0n ? '+' : '-'} 1 = ${C}*z^2`); const r = E.bennettSkinner(P);
  const brute = []; for (let x = -60n; x <= 60n; x++) { const v = x ** BigInt(nn) + dl; if (v % C) continue; const z = isq(v / C); if (z === null) continue; for (const zz of z ? [z, -z] : [0n]) brute.push([x, zz]); }
  if (r) ok(same(r.solutions, brute), `x^${nn} ${dl > 0n ? '+' : '-'} 1 = ${C} z^2: ${r.solutions.length} solutions`);
  else if (nn === 4 && C === 17n && dl === 1n) ok(brute.some(v => v[0] === 2n), 'x^4 + 1 = 17 z^2 is left alone (it has x = 2)');
}
{ const r = E.bennettSkinner(prob('x^5 - 1 = 2*z^2')); ok(r && r.exc && r.solutions.some(v => v[0] === '3' && v[1] === '11'), 'x^5 - 1 = 2 z^2 has (3, 11)'); }
{ const r = E.bennettSkinner(prob('2*y^2 - 1 = x^23')); ok(r && r.d === 23 && same(r.solutions, [[1, 1], [1, -1], [-1, 0]]), '2 y^2 - 1 = x^23'); }
{ const r = E.bennettSkinner(prob('x^23 - 2*y^2 = 1')); ok(r && same(r.solutions, [[1, 0]]), 'x^23 - 2 y^2 = 1: only (1, 0)'); }
{ const r = E.bennettSkinner(prob('x^29 + 1 = 3*y^2')); ok(r && same(r.solutions, [[-1, 0]]), 'x^29 + 1 = 3 y^2: only (-1, 0)'); }
{ const r = E.bennettSkinner(prob('x^46 - 1 = 2*y^2')); ok(r && r.d === 23 && same(r.solutions, [[1, 0], [-1, 0]]), 'x^46 - 1 = 2 y^2 uses exponent 23'); }
ok(E.bennettSkinner(prob('x^8 - 1 = 2*y^2')) === null, 'x^8 - 1 = 2 y^2 is not covered (no odd factor)');
ok(E.bennettSkinner(prob('x^23 + 1 = 7*y^2')) === null, 'C = 7 is not covered');
ok(E.bennettSkinner(prob('x^23 + 2 = 3*y^2')) === null, 'constant 2 is not covered');
ok(E.bennettSkinner(prob('x^3 + 1 = 2*y^2')) === null, 'exponent 3 is not covered');

// ---- Bennett–Skinner, three unknowns, primitive ----
const prim3 = (nn, C, s, H) => { const out = []; const N = BigInt(nn); for (let x = -H; x <= H; x++) for (let y = -H; y <= H; y++) { const v = x ** N + s * y ** N; if (v % C) continue; const z = isq(v / C); if (z === null) continue; for (const zz of z ? [z, -z] : [0n]) if (E.bgcd(E.bgcd(x, y), zz) === 1n) out.push([x, y, zz]); } return out; };
for (const [nn, C, s, H] of [[5, 2n, 1n, 12n], [5, 11n, 1n, 12n], [5, 11n, -1n, 12n], [4, 2n, 1n, 25n], [6, 5n, 1n, 15n], [7, 5n, 1n, 9n], [7, 13n, -1n, 9n], [8, 17n, 1n, 12n], [5, 3n, 1n, 12n], [9, 6n, 1n, 6n]]) {
  const P = prob(`x^${nn} ${s > 0n ? '+' : '-'} y^${nn} = ${C}*z^2`, { primitive: true }); const r = E.bennettSkinner(P);
  ok(r && same(r.solutions, prim3(nn, C, s, H)), `x^${nn} ${s > 0n ? '+' : '-'} y^${nn} = ${C} z^2 primitive: ${r ? r.solutions.length : 'null'}`);
}
{ const r = E.bennettSkinner(prob('x^23 + y^23 = 2*z^2', { primitive: true })); ok(r && same(r.solutions, [[1, 1, 1], [1, 1, -1], [1, -1, 0], [-1, 1, 0]]), 'x^23 + y^23 = 2 z^2'); }
{ const r = E.bennettSkinner(prob('2*z^2 + x^5 = y^5', { primitive: true })); ok(r && r.solutions.some(v => key(v) === '1,3,11') && r.solutions.some(v => key(v) === '-3,-1,-11'), '2 z^2 + x^5 = y^5: (1, 3, +-11), (-3, -1, +-11)'); }
ok(E.bennettSkinner(prob('x^5 + y^5 = 2*z^2')) === null, 'without Primitive the rule does not apply');
ok(E.bennettSkinner(prob('x^4 + y^4 = 17*z^2', { primitive: true })) === null, '(4, 17) is excluded');
ok(E.bennettSkinner(prob('x^4 - y^4 = 2*z^2', { primitive: true })) === null, 'x^4 - y^4 is not covered');
ok(E.bennettSkinner(prob('x^5 + y^5 = 7*z^2', { primitive: true })) === null, 'C = 7 is not covered');

// ---- coprime split ----
const bruteXY = (f, nn, H) => { const out = []; for (let x = -H; x <= H; x++) { const v = f(x); for (let y = -40n; y <= 40n; y++) if (v === y ** BigInt(nn) * 1n * f.m) out.push([x, y]); } return out; };
for (const [eq, f, m, nn, order] of [
  ['n*(n-1) = 2*y^46', x => x * (x - 1n), 2n, 46, 'xy'], ['x*(x+1) = 2*y^8', x => x * (x + 1n), 2n, 8, 'xy'],
  ['x^2 + x = 2*y^29', x => x * x + x, 2n, 29, 'xy'], ['(2*x+1)*(3*x+1) = 2*y^31', x => (2n * x + 1n) * (3n * x + 1n), 2n, 31, 'xy'], ['x*(x+1) = y^37', x => x * (x + 1n), 1n, 37, 'xy'],
  ['x^2 - 3*x + 2 = 2*y^8', x => x * x - 3n * x + 2n, 2n, 8, 'xy'], ['x*(x+1)/2 = y^23', x => x * (x + 1n), 2n, 23, 'xy']]) {
  const P = prob(eq); const r = E.coprimeSplit(P); f.m = m;
  const br = bruteXY(f, nn, 3000n); const xi = P.vars.indexOf(eq.startsWith('n') ? 'n' : 'x');
  ok(r && same(r.solutions, br.map(v => xi === 0 ? v : [v[1], v[0]])), `${eq}: ${r ? r.solutions.length + ' solutions, ' + r.cases.length + ' cases' : 'null'}`);
}
ok(E.coprimeSplit(prob('x*(x+1) = 6*y^23')) === null, 'x(x+1) = 6 y^23: the case 6u^23 - v^23 = 1 has no solution found and no congruence obstruction, so nothing is claimed');
ok(E.coprimeSplit(prob('x*(x+2) = 2*y^23')) === null, 'x(x+2): the factors are not always coprime, left alone');
ok(E.coprimeSplit(prob('x^2 + 1 = 2*y^23')) === null, 'x^2 + 1 does not factor');
ok(E.coprimeSplit(prob('x*(x+1) = 2*y^2')) === null, 'exponent 2 is a Pell equation, not this rule');

// ---- four cubes from a seed ----
for (const eq of ['x^3 + y^3 + z^3 + t^3 = 4', 'x^3 + y^3 + z^3 + t^3 = 2', 'x^3 + y^3 = z^3 + t^3 + 1', 'x^3 + y^3 + z^3 + t^3 = 20', 'x^3 - y^3 - z^3 - t^3 = 20', 'x^3 + y^3 + z^3 + t^3 = 1000001']) {
  const P = prob(eq); const good = []; const H = eq.includes('1000001') ? 0 : 9;
  for (let a = -H; a <= H; a++) for (let b = -H; b <= H; b++) for (let c = -H; c <= H; c++) for (let d = -H; d <= H; d++) if (E.verify(P, [a, b, c, d].map(x => E.R(BigInt(x)))).ok) good.push([a, b, c, d]);
  if (!H) good.push([100, 1, 5, -5]);
  const r = E.fourCubesFamily(P, good.map(s => s.map(String)));
  ok(good.length > 0, eq + ': test seeds are solutions');
  ok(r && r.members.length === 2 && r.members.every(v => E.verify(P, v.map(x => E.R(BigInt(x)))).ok) && key(r.members[0]) !== key(r.members[1]) && key(r.seed) !== key(r.members[0]), `${eq}: seed (${r && r.seed}), D = ${r && r.D}, next (${r && r.members[0]}), then (${r && r.members[1]})`);
  if (r) { // the unit really has norm 1 and 2p | t
    const [s, t] = r.unit.map(BigInt), D = BigInt(r.D), p = BigInt(r.p); ok(s * s - D * t * t === 1n && t % (2n * (p < 0n ? -p : p)) === 0n, eq + ': unit of norm 1 with 2p | t'); }
}
ok(E.fourCubesFamily(prob('x^3 + y^3 + z^3 + t^3 = 4'), [['1', '1', '1', '1']]) === null, 'seed (1,1,1,1) alone gives no Pell equation (p q > 0)');
ok(E.fourCubesFamily(prob('x^3 + y^3 + z^3 + 2*t^3 = 4'), [['1', '1', '0', '1']]) === null, 'coefficient 2 is not this shape');

console.log(fails ? `${fails} of ${n} checks FAILED` : `all ${n} checks passed`);
process.exit(fails ? 1 : 0);
