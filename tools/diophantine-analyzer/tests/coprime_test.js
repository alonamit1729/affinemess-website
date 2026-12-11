// node tests/coprime_test.js src/engine.js : F(x) = c p1^a1 ... pk^ak by coprime factors (xCoprime), against brute force
const path = require('path');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, m) => { if (!c || process.env.V) console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const X = (s, cons, d) => { const P = E.buildProblem([s], { constraints: cons || {}, domain: d || 'Z' }); if (!P.expo) throw new Error(s + ': ' + P.error); return P.expo; };
const set = sols => sols.map(v => v.join(',')).sort().join(' ');
const named = (x, r) => set(r.solutions.map(v => x.vars.map((n, i) => n + '=' + v[i]).sort()));
// fixed cases: [equation, constraints, domain, expected solutions as "var=value" sets, or null when the method must decline]
const fixed = [
  ['x(x+1) = 2^a', {}, 'Z', ['a=1,x=-2', 'a=1,x=1']],
  ['x(x+1) = 2^a', { positive: true }, 'Z', ['a=1,x=1']],
  ['x(x+1) = 2^a', {}, 'Q', ['a=1,x=-2', 'a=1,x=1']],
  ['x^2 + x = 2^a', {}, 'Z', ['a=1,x=-2', 'a=1,x=1']],
  ['2^a = x + x^2', {}, 'Z', ['a=1,x=-2', 'a=1,x=1']],
  ['x(x+1)(x+2) = 2^a*3^b', {}, 'Z', ['a=1,b=1,x=1', 'a=3,b=1,x=2']],
  ['x(x+1)(x+2) = 2^a*3^b', { positive: true }, 'Z', ['a=1,b=1,x=1', 'a=3,b=1,x=2']],
  ['n(n+3) = 5^a', {}, 'Z', []],
  ['n(n+6) = 7^a', {}, 'Z', ['a=1,n=-7', 'a=1,n=1']],
  ['n(n+2) = 3^a', {}, 'Z', ['a=1,n=-3', 'a=1,n=1']],
  ['x^2 + 1 = 2^a', {}, 'Z', ['a=0,x=0', 'a=1,x=-1', 'a=1,x=1']],
  ['x^2 - 1 = 2^a', {}, 'Z', ['a=3,x=-3', 'a=3,x=3']],
  ['x^2 + x = 6^a', {}, 'Z', ['a=1,x=-3', 'a=1,x=2']],
  ['x^2(x+1) = 2^a', {}, 'Z', ['a=1,x=1']],
  ['x(x^2+1) = 2^a*5^b', {}, 'Z', ['a=1,b=0,x=1', 'a=1,b=1,x=2']],
  ['x^2 + 7 = 2^a', {}, 'Z', null],          // one irreducible factor with roots modulo every power of 2: Ramanujan–Nagell, not this method
  ['x = 2^a', {}, 'Z', null],                 // infinitely many
  ['x^2 = 2^a', {}, 'Z', null],               // infinitely many
  ['x*y = 2^a', {}, 'Z', null],               // two polynomial variables
  ['x(x+1) = 2^a + 1', {}, 'Z', ['a=0,x=-2', 'a=0,x=1']], // x^2 + x - 1 is always odd
  ['x(x+1) = 2^a + 3^b', {}, 'Z', null],      // not a single product of prime powers
];
for (const [s, cons, d, want] of fixed) {
  const x = X(s, cons, d), r = E.xCoprime(x, { timeMs: 6000 });
  if (want === null) { ok(r === null, `${s}: declined`); continue; }
  ok(r && r.done && named(x, r) === want.map(w => w.split(',').sort().join(',')).sort().join(' '), `${s} [${d}${Object.keys(cons).length ? ', ' + Object.keys(cons) : ''}]: ${r ? named(x, r) : 'null'}`);
  if (r) ok(r.solutions.every(v => E.xVerify(x, v).ok), `${s}: every solution verifies`);
  if (r && d === 'Q') ok(r.qNote && !r.qExtra.length, `${s}: over Q, same answer`);
}
{ // a non-monic polynomial over Q: 2x(2x+1) = 2^a has x = 1/2 besides x = -1
  const x = X('2x(2x+1) = 2^a', {}, 'Q'), r = E.xCoprime(x);
  ok(r && named(x, r) === 'a=1,x=-1' && r.qExtra.length === 1 && r.qExtra[0][x.vars.indexOf('x')] === '1/2' && r.qExtra[0][x.vars.indexOf('a')] === '1', '2x(2x+1) = 2^a over Q: x = -1 and x = 1/2');
  const z = X('2x(2x+1) = 2^a', {}, 'Z'), rz = E.xCoprime(z); ok(rz && named(z, rz) === 'a=1,x=-1' && !rz.qNote, '2x(2x+1) = 2^a over Z: x = -1 only');
}
{ // Størmer pairs: x(x+1) = 2^a 3^b 5^c has exactly the 10 pairs of consecutive 5-smooth numbers (x = 1, ..., 80) and their mirrors
  const x = X('x(x+1) = 2^a*3^b*5^c'), r = E.xCoprime(x, { timeMs: 8000 }); const xi = x.vars.indexOf('x');
  ok(r && r.lehmer && set(r.solutions.map(v => [v[xi]]).filter(v => v[0] > 0)) === set([1, 2, 3, 4, 5, 8, 9, 15, 24, 80].map(n => [String(n)])), 'x(x+1) = 2^a 3^b 5^c: x in {1,2,3,4,5,8,9,15,24,80}, cited (Lehmer)');
}
{ // constraints on rational solutions that are not integers (Dot, 2026-12-11): the full tuple goes through checkConstraints
  const eq = '(2*x+1)*(2*x+2)*(2-2*x) = 2^a*3^b'; const q = cons => { const x = X(eq, cons, 'Q'), r = E.xCoprime(x); return r && { all: [...r.solutions, ...r.qExtra].map(v => x.vars.map((n, i) => n + '=' + v[i]).join(',')).sort() }; };
  const all = q({}).all, has = (cons, s) => q(cons).all.includes(s);
  ok(has({ positive: true }, 'a=1,b=1,x=1/2') && q({ positive: true }).all.length === 1, eq + ' over Q, positive: only (1, 1, 1/2)');
  ok(q({ positive: true, distinct: true }).all.length === 0, eq + ' over Q, positive and distinct: none');
  // every constraint set: the answer equals the unconstrained list filtered by an independent check
  const val = s => { const [n, d] = s.split('/').map(Number); return d ? n / d : n; };
  const pass = (s, cons) => { const v = s.split(',').map(t => val(t.split('=')[1])); return !(cons.positive && v.some(t => t <= 0)) && !(cons.nonneg && v.some(t => t < 0)) && !(cons.nonzero && v.some(t => t === 0)) && !(cons.distinct && new Set(v).size !== v.length); };
  for (const e2 of [eq, '(2x+1)(3x+1) = 2^a*3^b*5^c', '2x(2x+1) = 2^a', '(2x-1)(2x+3) = 3^a*5^b']) { const x0 = X(e2, {}, 'Q'), r0 = E.xCoprime(x0); const base = [...r0.solutions, ...r0.qExtra].map(v => x0.vars.map((n, i) => n + '=' + v[i]).join(',')).sort();
    for (let m = 0; m < 16; m++) { const cons = { positive: !!(m & 1), nonneg: !!(m & 2), nonzero: !!(m & 4), distinct: !!(m & 8) }; const x = X(e2, cons, 'Q'), r = E.xCoprime(x);
      const got = [...r.solutions, ...r.qExtra].map(v => x.vars.map((n, i) => n + '=' + v[i]).join(',')).sort();
      ok(got.join(' ') === base.filter(s => pass(s, cons)).join(' '), `${e2} over Q with ${Object.keys(cons).filter(k => cons[k]).join('+') || 'no constraints'}: ${got.length} of ${base.length}`); } }
}
// two-term equations by themselves
{ const ctx = () => ({ deadline: Date.now() + 5000, memo: new Map(), leaves: [], lehmer: false });
  const tu = (c1, S1, c2, S2, c0) => { const r = E.copTwoUnit(c1, S1, c2, S2, c0, ctx()); return r && r.map(p => p.join(':')).sort().join(' '); };
  ok(tu(1n, [3n], -1n, [2n], -1n) === '3:2 9:8', '3^j - 2^i = 1: (3, 2), (9, 8)');
  ok(tu(1n, [2n], -1n, [3n], -1n) === '2:1 4:3', '2^i - 3^j = 1: (2, 1), (4, 3)');
  ok(tu(1n, [2n], 1n, [3n], -5n) === '2:3 4:1', '2^i + 3^j = 5 (bounded)');
  ok(tu(1n, [2n, 3n], -1n, [5n], -1n) === '2:1 6:5', '2^i 3^j - 5^k = 1 (Lehmer)');
  ok(tu(1n, [2n], -1n, [3n], -3n) === '4:1', '2^i - 3^j = 3: 3 divides the constant, split, only 4 - 1');
  ok(tu(1n, [2n, 3n], -1n, [5n, 7n], -11n) === null, 'a difference of 11 between products of two primes each: declined');
}
// random equations: prod of linear (and sometimes one quadratic) factors = c * primes^exponents, against brute force |x| <= B
let seed = 20261210; const rnd = n => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % n; };
const B = 30000; let settled = 0, declined = 0, total = 0, withSols = 0;
for (let it = 0; it < 400; it++) {
  const nl = 1 + rnd(3), quad = rnd(5) === 0; const fs = []; const seen = new Set();
  while (fs.length < nl) { const a = [1, 1, 1, 1, 2, 3][rnd(6)], b = rnd(13) - 6; const g = Number(E.bgcd(BigInt(a), BigInt(b))); if (g !== 1 && !(a === 1)) continue; const k = a + ',' + b; if (seen.has(k)) continue; seen.add(k); fs.push([a, b]); }
  const qk = quad ? [1, 2, 3, 5, 7, -2, -3][rnd(7)] : 0;
  const ps = [2, 3, 5, 7, 11]; const np = 1 + rnd(3); const S = []; while (S.length < np) { const p = ps[rnd(5)]; if (!S.includes(p)) S.push(p); } S.sort((a, b) => a - b);
  const c = [1, 1, 1, 1, 2, 3, 5, 6, -1, -2][rnd(10)], mult = S.map(() => (rnd(6) === 0 ? 2 : 1)), names = ['a', 'b', 'c'];
  const lhs = fs.map(([a, b]) => `(${a === 1 ? '' : a + '*'}x${b < 0 ? ' - ' + (-b) : ' + ' + b})`).join('*') + (quad ? `*(x^2${qk < 0 ? ' - ' + (-qk) : ' + ' + qk})` : '');
  const rhs = `${c < 0 ? '(0 - ' + (-c) + ')' : c}*` + S.map((p, i) => `${p}^(${mult[i] === 1 ? '' : mult[i] + '*'}${names[i]})`).join('*');
  const eq = `${lhs} = ${rhs}`; let x; try { x = X(eq); } catch (e) { continue; }
  const r = E.xCoprime(x, { timeMs: 6000 }); total++;
  if (!r) { declined++; if (process.env.D && !(nl === 1 && !quad)) console.log('declined: ' + eq); continue; } settled++;
  // brute force with Numbers (|F| stays below 2^53 for these sizes)
  const F = t => fs.reduce((v, [a, b]) => v * (a * t + b), 1) * (quad ? t * t + qk : 1);
  const want = [];
  for (let t = -B; t <= B; t++) { let V = F(t); if (V === 0 || V % c) continue; V /= c; if (V < 0) continue; const e = [];
    let good = true; S.forEach((p, i) => { let k = 0; while (V % p === 0) { V /= p; k++; } if (k % mult[i]) good = false; e.push(k / mult[i]); });
    if (good && V === 1) { const v = new Array(x.vars.length); v[x.vars.indexOf('x')] = String(t); S.forEach((p, i) => { v[x.vars.indexOf(names[i])] = String(e[i]); }); want.push(v); } }
  const got = r.solutions.filter(v => Math.abs(Number(v[x.vars.indexOf('x')])) <= B);
  if (want.length) withSols++;
  ok(set(got) === set(want), `${eq}: ${r.solutions.length} solutions${r.lehmer ? ' (Lehmer)' : ''}` + (set(got) === set(want) ? '' : ` | got ${set(got)} | brute ${set(want)}`));
  ok(r.solutions.every(v => E.xVerify(x, v).ok), `${eq}: solutions verify`);
}
console.log(`random: ${total} equations, ${settled} settled (${withSols} with solutions), ${declined} declined; all settled ones agree with brute force |x| <= ${B}`);
console.log(fails ? fails + ' FAILED' : 'all ok');
process.exit(fails ? 1 : 0);
