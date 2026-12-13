// The Analyzer on the shared engine lib/algebraic.js (2026-12-13): the rational core is the shared one, integer and
// rational roots are exact (two bugs of the old root finders are pinned here), and reducible binary forms are solved
// by factoring over Q.   node tests/shared_engine_test.js
const path = require('path');
const DE = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const A = require(path.join(__dirname, '..', '..', '..', 'lib', 'algebraic.js'));
let pass = 0, fail = 0;
const ok = (c, m) => { if (c) pass++; else { fail++; console.log('FAIL', m); } };
const prod = (roots, extra = [1n]) => roots.reduce((c, r) => A.zMul(c, [-r, 1n]), extra);
const asc = xs => [...xs].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)).join(',');

// 1. one engine: the Analyzer's rationals are the shared engine's
ok(DE.R === A.R && DE.radd === A.radd && DE.rmul === A.rmul && DE.rdiv === A.rdiv, 'the rational arithmetic is lib/algebraic.js');
ok(DE.upResultant === A.zResultant, 'the resultant is lib/algebraic.js');
ok(DE.rstr(DE.radd(DE.R(1n, 2n), DE.R(1n, -3n))) === '1/6', '1/2 - 1/3 = 1/6');
{ let t = null; try { DE.rdiv(DE.R(1n), DE.R(0n)); } catch (e) { t = e; } ok(t && t.message === 'division by zero', 'division by zero still says so'); }

// 2. the old bisection (polyRootFloors) lost roots when two critical points shared a unit interval
ok(asc(DE.polyIntRoots(prod([1n, 2n], [-2n, 0n, 1n]))) === '1,2', '(x-1)(x-2)(x^2-2): roots 1, 2 (the old code returned only 2)');
ok(asc(DE.polyIntRoots(prod(Array.from({ length: 20 }, (_, i) => BigInt(i + 1)), [-2n, 0n, 1n]))) === Array.from({ length: 20 }, (_, i) => i + 1).join(','), '(x-1)...(x-20)(x^2-2)');
ok(DE.polyIntRoots([5n]).length === 0 && DE.polyIntRoots([]).length === 0, 'constants have no roots');

// 3. the old float root finder lost integer roots beyond 2^53, and hung on a constant term it could not factor
{ const r = DE.uIntRoots(prod([1n, 10n ** 9n, 10n ** 18n]), true); ok(r.exact && asc(r.roots) === '1,1000000000,1000000000000000000', 'roots 1, 10^9, 10^18: ' + r.roots); }
{ const r = DE.uIntRoots(prod([10n ** 17n + 3n, 10n ** 17n + 5n, -(10n ** 17n)]), true); ok(r.exact && r.roots.length === 3, 'three roots near 10^17: ' + r.roots); }
{ const N = 10000000000000000051n * 10000000000000000087n, t0 = Date.now(), r = DE.uIntRoots(prod([N], [1n, 0n, 1n]), true);
  ok(r.exact && asc(r.roots) === String(N) && Date.now() - t0 < 2000, `(x-N)(x^2+1), N a product of two 20-digit primes: found in ${Date.now() - t0} ms (was 85 s and no root)`);
  const P = DE.buildProblem([`(x - ${N})*(x^2 + 1) = 0`], { domain: 'Z' }), s = DE.subSolve(P);
  ok(s && s.how === 'roots' && s.solutions.length === 1 && s.solutions[0][0] === String(N), 'the one-variable equation is solved: x = N'); }
{ const r = DE.uIntRoots(prod([3n, 3n, 5n, 0n], [1n, 0n, 1n]), true); ok(r.exact && asc(r.roots) === '0,3,5', 'x (x-3)^2 (x-5)(x^2+1): ' + r.roots); }
{ const r = DE.uIntRoots([-2n, 0n, 0n, 1n], true); ok(r.exact && !r.roots.length, 'x^3 - 2 has no integer root, proven'); }
{ // (x^2-2)(x^2-3)(x^2-6) has a root modulo every prime: the exact root finder must settle it
  const c = A.zMul(A.zMul([-2n, 0n, 1n], [-3n, 0n, 1n]), [-6n - 10n ** 30n, 0n, 1n]), r = DE.uIntRoots(c, true); ok(r.exact && !r.roots.length, 'no integer root, with a large constant term'); }
{ let seed = 99, bad = 0; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  for (let t = 0; t < 3000; t++) {
    let c = [BigInt(rnd(9) - 4) || 1n];
    for (let i = 1 + rnd(4); i > 0; i--) c = A.zMul(c, rnd(2) ? [BigInt(rnd(2001) - 1000) * (rnd(4) ? 1n : 10n ** 15n), 1n] : [BigInt(rnd(21) - 10), BigInt(rnd(7) - 3), BigInt(1 + rnd(4))]);
    const want = A.factor(c).factors.filter(F => F.f.length === 2 && F.f[0] % F.f[1] === 0n).map(F => -F.f[0] / F.f[1]);
    const r = DE.uIntRoots(c, true); if (!r.exact || asc(r.roots) !== asc(want)) bad++;
    const q = DE.uRatRoots(c), wq = A.factor(c).factors.filter(F => F.f.length === 2).map(F => DE.rstr(DE.R(-F.f[0], F.f[1]))).sort().join(' ');
    if (!q || q.map(DE.rstr).sort().join(' ') !== wq) bad++;
  }
  ok(bad === 0, 'integer and rational roots agree with factoring over Q on 3000 random polynomials (' + bad + ' bad)'); }
ok(DE.uRatRoots([0n, 6n, -5n, -5n, 6n]).map(DE.rstr).join(' ') === '0 -1', 'rational roots keep their order: 0 first');
ok(DE.uRatRoots([-3n, 4n, 4n]).map(DE.rstr).join(' ') === '1/2 -3/2', 'rational roots of 4x^2+4x-3: ' + DE.uRatRoots([-3n, 4n, 4n]).map(DE.rstr));

// 4. reducible binary forms without a rational linear factor: complete, against brute force
const brute = (f, B) => { const out = []; for (let x = -B; x <= B; x++) for (let y = -B; y <= B; y++) if (f(BigInt(x), BigInt(y))) out.push(x + ',' + y); return out.sort().join(' '); };
for (const [eq, f] of [
  ['(x^2-2y^2)(x^2-3y^2) = 6', (x, y) => (x * x - 2n * y * y) * (x * x - 3n * y * y) === 6n],
  ['(x^2-2y^2)(x^2-3y^2) = -2', (x, y) => (x * x - 2n * y * y) * (x * x - 3n * y * y) === -2n],
  ['(x^2+y^2)(x^2-2y^2) = 10', (x, y) => (x * x + y * y) * (x * x - 2n * y * y) === 10n],
  ['(x^2-2y^2)(x^3-2y^3) = 119', (x, y) => (x * x - 2n * y * y) * (x * x * x - 2n * y * y * y) === 119n],
  ['x^4 - 4y^4 = 60', (x, y) => x ** 4n - 4n * y ** 4n === 60n],
  ['x^4 + 4y^4 = 85', (x, y) => x ** 4n + 4n * y ** 4n === 85n],
  ['x^6 - 8y^6 = 56', (x, y) => x ** 6n - 8n * y ** 6n === 56n],
  ['2(x^2-2y^2)(x^2-5y^2) = 8', (x, y) => 2n * (x * x - 2n * y * y) * (x * x - 5n * y * y) === 8n],
  ['x^4 - 5x^2y^2 + 6y^4 = 2', (x, y) => x ** 4n - 5n * x * x * y * y + 6n * y ** 4n === 2n],
]) {
  const r = DE.formSplit(DE.buildProblem([eq], { domain: 'Z' }));
  const got = r && r.solutions ? r.solutions.map(s => s.join(',')).sort().join(' ') : 'null';
  ok(r && r.complete && r.kind === 'factors' && got === brute(f, 200), `${eq}: ${got || 'none'} (brute force: ${brute(f, 200) || 'none'})`);
}
for (const eq of ['(x^2-2y^2)^2 = 49', 'x^4 - 2y^4 = 14', 'x^3 + x^2y - 2xy^2 - y^3 = 1'])
  ok(DE.formSplit(DE.buildProblem([eq], { domain: 'Z' })) === null, eq + ': a power of one form, or irreducible: not claimed here');
{ const r = DE.formSplit(DE.buildProblem(['x^3 - y^3 = 7'], { domain: 'Z' })); ok(r && r.complete && !r.kind && r.solutions.length === 2, 'a rational linear factor still takes the old path: x^3 - y^3 = 7'); }

console.log(`${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
