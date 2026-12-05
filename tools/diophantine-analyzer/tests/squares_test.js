// node tests/squares_test.js src/engine.js : sums of three and four squares vs brute force and Jacobi's r4
const path = require('path');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); fails++; } };
const fact = m => { let v = 1; for (let i = 2; i <= m; i++) v *= i; return v; };
const signedCount = (t, k) => { const m = new Map(); t.forEach(x => m.set(x, (m.get(x) || 0) + 1)); let c = fact(k); for (const v of m.values()) c /= fact(v); return c * 2 ** t.filter(x => x !== 0n).length; };
for (let n = 0; n <= 400; n++) for (const k of [3, 4]) {
  let brute = 0; const B = Math.floor(Math.sqrt(n));
  const rec = (kk, s) => { if (s > n) return; if (kk === 0) { if (s === n) brute++; return; } for (let x = -B; x <= B; x++) rec(kk - 1, s + x * x); };
  rec(k, 0);
  const r = E.sumSquaresReps(BigInt(n), k).reps; const tot = r.reduce((s, t) => s + signedCount(t, k), 0);
  ok(tot === brute, `r${k}(${n}) = ${tot}, brute force ${brute}`);
  if (k === 4 && n > 0) ok(Number(E.jacobiR4(BigInt(n))) === brute, `Jacobi r4(${n})`);
  if (k === 3) ok((brute === 0) === !!E.gaussForm(BigInt(n)) || n === 0, `Gauss–Legendre at ${n}`);
}
for (const M of [5n, 65n, 1105n, 2n ** 20n, 3n * 3n * 5n, 21n, 1000000007n * 2n]) {
  const t = E.twoSquaresAll(M); let c = 0; for (let x = 0n; x * x <= M; x++) { const y2 = M - x * x; const y = E.isqrt(y2); if (y * y === y2 && x >= y) c++; }
  ok(t.length === c && t.every(([a, b]) => a * a + b * b === M), `two squares ${M}: ${t.length} vs ${c}`);
}
{ const r = E.sumSquaresReps(1000003n, 4, { deadline: Date.now() + 5000 }); const tot = r.reps.reduce((s, t) => s + signedCount(t, 4), 0); ok(BigInt(tot) === E.jacobiR4(1000003n), 'r4(1000003) = Jacobi ' + tot); }
console.log(fails ? fails + ' FAILURES' : 'ALL OK');
