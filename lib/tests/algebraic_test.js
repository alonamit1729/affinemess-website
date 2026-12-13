// Tests for lib/algebraic.js.   node lib/tests/algebraic_test.js
// Run them after any change to the engine, together with the tests of every applet that uses it (lib/README.md).
'use strict';
const A = require('../algebraic.js');
let fail = 0, pass = 0;
function ok(cond, msg) { if (cond) pass++; else { fail++; console.log('FAIL', msg); } }
const poly = c => A.zStr(c.map(BigInt));
const t0 = Date.now();

// 1. denested radicals and other identities: the value is the rational on the right
const RAT = [
  ['(sqrt(2)+sqrt(8))^2', '18'],
  ['cbrt(2+sqrt(5))+cbrt(2-sqrt(5))', '1'],
  ['cbrt(20+14*sqrt(2))+cbrt(20-14*sqrt(2))', '4'],
  ['cbrt(9+4*sqrt(5))+cbrt(9-4*sqrt(5))', '3'],
  ['sqrt(3+2*sqrt(2))-sqrt(2)', '1'],
  ['sqrt(5+2*sqrt(6))-sqrt(2)-sqrt(3)', '0'],
  ['root(4,4)^2', '2'],
  ['root(6,4)^3', '2'],
  ['(1+sqrt(2))^7+(1-sqrt(2))^7', '478'],
  ['phi^12+(-1/phi)^12', '322'],
  ['cbrt(cbrt(2)-1)-(cbrt(1/9)-cbrt(2/9)+cbrt(4/9))', '0'],     // Ramanujan
  ['sqrt(2)*sqrt(8)/4', '1'],
  ['(sqrt(2)+sqrt(3))^2-2*sqrt(6)', '5'],
  ['abs(1-sqrt(2))-sqrt(2)', '-1'],
  ['2^(3/2)/sqrt(2)', '2'],
  ['1.5*2/3', '1'],
];
for (const [e, r] of RAT) {
  let v; try { v = A.parse(e); } catch (err) { ok(false, e + ': ' + err.message); continue; }
  ok(v.isRational() && A.rstr(v.rational()) === r, `${e} = ${r}, got ${v}`);
}

// 2. minimal polynomials
const MIN = [
  ['sqrt(2)+sqrt(8)', [-18, 0, 1]],
  ['sqrt(2)+sqrt(3)', [1, 0, -10, 0, 1]],
  ['cbrt(2+sqrt(5))', [-1, -1, 1]],                         // it is phi
  ['phi^10', [1, -123, 1]],
  ['(1+sqrt(5))/3', [-4, -6, 9]],
  ['cbrt(2)+cbrt(4)', [-6, -6, 0, 1]],
  ['sqrt(2)^(1/3)', [-2, 0, 0, 0, 0, 0, 1]],
];
for (const [e, f] of MIN) {
  const v = A.parse(e);
  ok(poly(v.minimalPolynomial()) === poly(f), `minpoly ${e}: ${poly(v.minimalPolynomial())}, want ${poly(f)}`);
}
// the Swinnerton-Dyer polynomial of 2, 3, 5, 7, 11 is irreducible of degree 32 (16 quadratic factors mod every p)
{ const t = Date.now(), v = A.parse('sqrt(2)+sqrt(3)+sqrt(5)+sqrt(7)+sqrt(11)');
  ok(v.degree === 32, 'degree of sqrt2+sqrt3+sqrt5+sqrt7+sqrt11: ' + v.degree);
  console.log('  sqrt(2)+...+sqrt(11): degree', v.degree, (Date.now() - t) + ' ms'); }

// 3. which powers are integers
{ const p = A.parse('sqrt(2)+sqrt(8)').integerPowers(8);
  ok(p.map(x => x === null ? '-' : String(x)).join(',') === '1,-,18,-,324,-,5832,-,104976', 'integer powers of sqrt2+sqrt8: ' + p); }
{ const p = A.parse('(1+sqrt(5))/3').integerPowers(50);
  ok(p.slice(1).every(x => x === null), 'no power of (1+sqrt5)/3 is an integer'); }
{ const p = A.parse('phi').integerPowers(60);
  ok(p.slice(1).every(x => x === null), 'no power of phi is an integer'); }
{ const p = A.parse('root(6,2)*cbrt(3)').integerPowers(12);    // 2^(1/6) 3^(1/3): integer when 6 | n
  ok(p.map((x, n) => x !== null ? n : '').filter(String).join(',') === '0,6,12', 'powers of 2^(1/6) 3^(1/3): ' + p); }

// 4. factoring over Q
for (let n = 1; n <= 36; n++) {
  const c = new Array(n + 1).fill(0n); c[0] = -1n; c[n] = 1n;
  let d = 0; for (let k = 1; k <= n; k++) if (n % k === 0) d++;
  ok(A.factor(c).factors.length === d, `x^${n} - 1 has ${d} factors`);
}
{ const F = A.factor([-4n, 0n, 0n, 0n, 0n, 0n, 1n]).factors.map(x => poly(x.f)).sort();
  ok(F.join(' | ') === 'x^3 + 2 | x^3 - 2', 'x^6 - 4 = (x^3 - 2)(x^3 + 2): ' + F); }
{ const F = A.factor([0n, 0n, -12n, 4n, 4n]);   // 4x^4 + 4x^3 - 12x^2 = 4 x^2 (x^2 + x - 3)
  ok(F.content === 4n && F.factors.length === 2 && F.factors.find(x => x.e === 2 && poly(x.f) === 'x'), 'content and multiplicity: ' + JSON.stringify(F, (k, v) => typeof v === 'bigint' ? String(v) : v)); }
// random products of random polynomials: the factors multiply back, and there are at least as many as we put in
{ let s = 12345; const rnd = m => { s = (s * 1103515245 + 12345) % 2147483648; return s % m; };
  for (let trial = 0; trial < 40; trial++) {
    const k = 1 + rnd(3); let P = [1n];
    for (let j = 0; j < k; j++) { const d = 1 + rnd(5); const q = Array.from({ length: d + 1 }, () => BigInt(rnd(41) - 20)); q[d] = BigInt(1 + rnd(5)); P = A.zMul(P, q); }
    P = A.zTrim(P); if (P.length < 2) continue;
    const F = A.factor(P); let Q = [F.content];
    for (const { f, e } of F.factors) for (let i = 0; i < e; i++) Q = A.zMul(Q, f);
    ok(poly(Q) === poly(P), 'factors multiply back: ' + poly(P));
  }
}

// 5. real roots, comparison, limits
{ const r = A.realRoots(A.zMul([-2n, 0n, 1n], [-1n, -1n, 0n, 1n]));
  ok(r.map(x => x.toDecimal(6)).join(' ') === '-1.414214 1.324718 1.414214', 'real roots: ' + r.map(x => x.toDecimal(6))); }
ok(A.parse('sqrt(2)+sqrt(3)').cmp(A.parse('sqrt(10)')) === -1, 'sqrt2 + sqrt3 < sqrt10 (3.146 < 3.162)');
ok(A.parse('cbrt(3)').cmp(A.parse('root(4,4)')) === 1, '3^(1/3) > 4^(1/4)');
ok(A.parse('sqrt(2)').toDecimal(30) === '1.414213562373095048801688724210', 'sqrt2 to 30 digits: ' + A.parse('sqrt(2)').toDecimal(30));
{ let threw = null; try { A.withLimits({ maxDegree: 8 }, () => A.parse('sqrt(2)+sqrt(3)+sqrt(5)+sqrt(7)')); } catch (e) { threw = e; }
  ok(threw instanceof A.LimitError, 'degree limit gives LimitError: ' + threw); }
{ let threw = null; try { A.withLimits({ timeMs: 0 }, () => A.parse('sqrt(2)+sqrt(3)+sqrt(5)+sqrt(7)+sqrt(11)')); } catch (e) { threw = e; }
  ok(threw instanceof A.LimitError, 'time limit gives LimitError: ' + threw); }
{ let threw = null; try { A.parse('sqrt(1-sqrt(2))'); } catch (e) { threw = e; }
  ok(threw instanceof RangeError, 'even root of a negative number: ' + threw); }

// 6. cos and sin of rational multiples of pi
for (const [r, want] of [['2/7', '8*x^3 + 4*x^2 - 4*x - 1'], ['1/9', '8*x^3 - 6*x - 1'], ['1', 'x + 1'], ['5/3', '2*x - 1'], ['1/2', 'x'], ['7/12', '16*x^4 - 16*x^2 + 1']]) {
  const c = A.cosPi(r), d = Math.cos(Math.PI * eval(r));
  ok(A.zStr(c.minimalPolynomial()) === want && Math.abs(c.approx() - d) < 1e-12, `cos(${r} pi): ${c}`);
}
ok(A.sinPi('1/4').mul(A.sinPi('1/4')).equals(A.fromRational(A.R(1n, 2n))), 'sin(pi/4)^2 = 1/2');
ok(A.cosPi('1/9').mul(2).pow(3).sub(A.cosPi('1/9').mul(6)).equals(A.fromRational(A.R(1n))), '(2cos(pi/9))^3 - 3 (2cos(pi/9)) = 1');

// 7. integer and rational roots (exact, by p-adic lifting): cases where float root finders go wrong, and a check
//    against the linear factors found by factoring
{ const prod = (roots, extra = [1n]) => roots.reduce((c, r) => A.zMul(c, typeof r === 'bigint' ? [-r, 1n] : [-r.n, r.d]), extra);
  const is = (c, want, label) => ok(A.integerRoots(c).join(',') === want, `integer roots of ${label}: ${A.integerRoots(c)}`);
  is(prod([1n, 2n], [-2n, 0n, 1n]), '1,2', '(x-1)(x-2)(x^2-2)');
  is(prod([1n, 10n ** 9n, 10n ** 18n]), '1,1000000000,1000000000000000000', '(x-1)(x-10^9)(x-10^18)');
  is(prod([10n ** 17n + 3n, 10n ** 17n + 5n, -(10n ** 17n)]), '-100000000000000000,100000000000000003,100000000000000005', 'three roots near 10^17');
  const N = 10000000000000000051n * 10000000000000000087n;
  is(prod([N], [1n, 0n, 1n]), String(N), '(x-N)(x^2+1), N a product of two 20-digit primes');
  is(prod([3n, 3n, 5n, 0n, 0n], [1n, 0n, 1n]), '0,3,5', 'x^2 (x-3)^2 (x-5)(x^2+1)');
  is(prod(Array.from({ length: 20 }, (_, i) => BigInt(i + 1)), [-2n, 0n, 1n]), Array.from({ length: 20 }, (_, i) => i + 1).join(','), '(x-1)...(x-20)(x^2-2)');
  is([7n], '', 'the constant 7'); is([6n, -5n, 1n], '2,3', 'x^2-5x+6'); is([1n, 2n], '', '2x+1');
  const rs = c => A.rationalRoots(c).map(A.rstr).join(',');
  ok(rs(prod([A.R(1n, 2n), A.R(-3n, 4n), A.R(5n)], [3n, 0n, 0n, 7n])) === '-3/4,1/2,5', 'rational roots -3/4, 1/2, 5: ' + rs(prod([A.R(1n, 2n), A.R(-3n, 4n), A.R(5n)], [3n, 0n, 0n, 7n])));
  ok(rs([0n, 0n, -1n, 0n, 4n]) === '-1/2,0,1/2', 'rational roots of 4x^4 - x^2: ' + rs([0n, 0n, -1n, 0n, 4n]));
  let seed = 12345; const rnd = n => { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed % n; };
  let bad = 0;
  for (let t = 0; t < 400; t++) {
    let c = [BigInt(rnd(9) - 4) || 1n];
    for (let i = 1 + rnd(5); i > 0; i--) c = A.zMul(c, rnd(3) ? [BigInt(rnd(41) - 20), BigInt(1 + rnd(6))] : [BigInt(rnd(21) - 10), BigInt(rnd(7) - 3), BigInt(1 + rnd(4))]);
    const want = A.factor(c).factors.filter(F => F.f.length === 2).map(F => A.R(-F.f[0], F.f[1])).sort(A.rcmp).map(A.rstr).join(',');
    const wantInt = want.split(',').filter(x => x && !x.includes('/')).join(',');
    if (rs(c) !== want || A.integerRoots(c).join(',') !== wantInt) { bad++; if (bad < 4) console.log('  mismatch', c.join(' '), '|', rs(c), '|', want); }
  }
  ok(bad === 0, 'rational and integer roots agree with the linear factors on 400 random products');
}

console.log(`${pass} passed, ${fail} failed, ${Date.now() - t0} ms`);
process.exit(fail ? 1 : 0);
