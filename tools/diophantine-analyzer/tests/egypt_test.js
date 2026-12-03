// node tests/egypt_test.js : Egyptian fraction solver and symmetry groups
const path = require('path'); const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', m); };
const prob = (s, cons = {}) => { const P = E.buildProblem([s], { domain: 'Z' }); Object.assign(P.constraints, cons); return P; };
// OEIS A002966: solutions of 1 = 1/x_1 + ... + 1/x_n with x_1 <= ... <= x_n
const A002966 = [1, 1, 3, 14, 147, 3462], A002967 = [1, 1, 10, 215, 12231, 2025462];
for (let n = 1; n <= 6; n++) { if (n < 2) continue; const vs = 'abcdefgh'.slice(0, n).split(''); const P = prob(vs.map(v => '1/' + v).join('+') + '=1', { positive: true });
  const t0 = Date.now(); const r = E.egyptianSolve(P, { deadline: Date.now() + 60000 }); ok(r && r.complete && r.count === A002966[n - 1] && r.ordered === A002967[n - 1], `1 as ${n} unit fractions: ${r && r.count} (A002966 says ${A002966[n - 1]}); ordered ${r && r.ordered} (A002967 says ${A002967[n - 1]}) ${Date.now() - t0} ms, ${r && r.nodes} nodes`); }
// brute force check for small cases: 4/m = 1/x+1/y+1/z, sorted x<=y<=z, z bounded by m(m+1)...; compare against a direct loop with exact divisibility
function brute3(p, q) { let c = 0; for (let x = 1n; x <= 3n * q / p; x++) { const n1 = p * x - q, d1 = q * x; if (n1 <= 0n) continue; for (let y = x; y <= 2n * d1 / n1; y++) { const n2 = n1 * y - d1, d2 = d1 * y; if (n2 <= 0n) continue; if (d2 % n2 === 0n && d2 / n2 >= y) c++; } } return c; }
for (const m of [5n, 7n, 13n, 17n, 29n, 73n, 97n, 193n]) { const r = E.egyptianSolve(prob(`1/x+1/y+1/z=4/${m}`, { positive: true }), { deadline: Date.now() + 20000 }); const b = brute3(4n, m); ok(r.complete && r.count === b, `4/${m} as 3 unit fractions: ${r.count} vs brute ${b}`); }
for (const [p, q] of [[3n, 7n], [5n, 11n], [2n, 3n]]) { const r = E.egyptianSolve(prob(`1/x+1/y+1/z=${p}/${q}`, { positive: true }), { deadline: Date.now() + 20000 }); const b = brute3(p, q); ok(r.complete && r.count === b, `${p}/${q} as 3: ${r.count} vs brute ${b}`); }
// every listed solution satisfies the equation
{ const P = prob('1/a+1/b+1/c+1/d=4/199', { nonneg: true }); const t0 = Date.now(); const r = E.egyptianSolve(P, { deadline: Date.now() + 120000 });
  ok(r.complete && r.sols.every(v => E.verify(P, v.map(x => E.R(x))).ok), `4/199 as 4 unit fractions: ${r.count} sorted solutions, ${Date.now() - t0} ms, largest denominator ${r.maxDen}`); }
// 4 terms against a plain triple loop (x <= y <= z, then w from divisibility)
function brute4(p, q) { let c = 0; for (let x = 1n; x <= 4n * q / p; x++) { const n1 = p * x - q, d1 = q * x; if (n1 <= 0n) continue; for (let y = x; y <= 3n * d1 / n1; y++) { const n2 = n1 * y - d1, d2 = d1 * y; if (n2 <= 0n) continue; for (let z = y; z <= 2n * d2 / n2; z++) { const n3 = n2 * z - d2, d3 = d2 * z; if (n3 > 0n && d3 % n3 === 0n && d3 / n3 >= z) c++; } } } return c; }
for (const m of [5n, 7n, 11n, 13n]) { const r = E.egyptianSolve(prob(`1/a+1/b+1/c+1/d=4/${m}`, { positive: true }), { deadline: Date.now() + 20000 }); const b = brute4(4n, m); ok(r.complete && r.count === b, `4/${m} as 4 unit fractions: ${r.count} vs triple loop ${b}`); }
// weighted: 2/x + 3/y + 1/z = 1, compare brute
{ const P = prob('2/x+3/y+1/z=1', { positive: true }); const r = E.egyptianSolve(P, { deadline: Date.now() + 20000 }); let c = 0; for (let x = 3n; x <= 200n; x++) for (let y = 4n; y <= 400n; y++) { const n2 = x * y - 2n * y - 3n * x, d2 = x * y; if (n2 > 0n && d2 % n2 === 0n) c++; } ok(r.complete && r.count === c, `2/x+3/y+1/z=1: ${r.count} vs brute ${c}`); }
// signed: 1/x+1/y+1/z = 1/2 over Z: infinitely many
{ const r = E.egyptianSolve(prob('1/x+1/y+1/z=1/2'), {}); ok(r.infinite, 'signed 3-term: infinite family ' + JSON.stringify(r.infinite, (k, v) => typeof v === 'bigint' ? String(v) : v)); }
{ const P = prob('1/x+1/y=1/6'); const r = E.egyptianSolve(P, {}); ok(r.complete && r.sols.every(v => E.verify(P, v.map(x => E.R(x))).ok), 'signed 1/x+1/y=1/6: ' + r.count + ' solutions'); }
// symmetry groups
const G = s => { const P = E.buildProblem([s], { domain: 'Z' }); const g = E.permGroup(P); return [g.perms.length, JSON.stringify(g.blocks)]; };
for (const [s, k] of [['x^2+y^2+z^2=3xyz', 6], ['x^3+y^3+z^3=3', 6], ['x^2y+y^2z+z^2x=1', 3], ['x^2+y^2=z^2', 2], ['1/a+1/b+1/c+1/d=4/199', 24], ['xy+zw=5', 8], ['x+2y+z=4', 2]]) { const [c, b] = G(s); ok(c === k, `${s}: |G| = ${c} (want ${k}) blocks ${b}`); }
console.log(bad ? bad + ' FAILURES' : 'ALL OK');
