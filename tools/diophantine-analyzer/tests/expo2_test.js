// Exponential methods of 2026-12-08: one-variable growth (xOneVar), y^2 = G(x) by even/odd split (xSquareSplit),
// n! with an exponent variable (xFactBound's xFactExp). Each complete answer is compared with brute force.
// node tests/expo2_test.js
const DE = require('../src/engine.js')();
let fails = 0, proven = { one: 0, sq: 0, fact: 0 }, total = 0;
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const sgn = c => (c < 0 ? ' - ' : ' + ') + Math.abs(c);
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
function check(eq, got, brute, tag) {
  total++;
  if (!got) return;
  proven[tag]++;
  if (!same(got, brute)) { fails++; console.log('MISMATCH', tag, eq, 'got', got, 'brute', brute); }
}
// 1. one variable: c1 b1^n + c2 b2^n + c3 n^k + c0 = 0, also with (-1)^n
for (let it = 0; it < 400; it++) {
  const b1 = rnd(2, 7), b2 = rnd(1, 6), k = rnd(0, 3);
  const c1 = rnd(-3, 3) || 1, c2 = rnd(-3, 3), c3 = rnd(-2, 2), sgnb = Math.random() < 0.3 ? '(-1)^n*' : '';
  const n0 = rnd(0, 8);
  const val = n => BigInt(c1) * BigInt(b1) ** BigInt(n) * (sgnb && n % 2 ? -1n : 1n) + BigInt(c2) * BigInt(b2) ** BigInt(n) + BigInt(c3) * BigInt(n) ** BigInt(k);
  const c0 = -val(n0); // make n0 a solution
  const eq = `${c1}*${sgnb}${b1}^n${sgn(c2)}*${b2}^n${sgn(c3)}*n^${k}${c0 < 0n ? ' - ' + (-c0) : ' + ' + c0} = 0`;
  let P; try { P = DE.buildProblem([eq]); } catch (e) { continue; } if (!P.expo) continue;
  const r = DE.xOneVar(P.expo);
  const brute = []; for (let n = 0; n <= 200; n++) if (DE.xVerify(P.expo, [BigInt(n)]).ok) brute.push(String(n));
  check(eq, r && r.solutions.map(v => v[0]), brute, 'one');
}
// 2. y^2 = c b^x + d a^x + e x^k + f
for (let it = 0; it < 400; it++) {
  const b = [4, 9, 2, 3, 5, 7, 13, 16, 25][rnd(0, 8)], c = [1, 1, 4, 9, 2, 3][rnd(0, 5)], a = rnd(1, 3), d = rnd(-2, 2), e = rnd(-2, 2), k = rnd(0, 4), f = rnd(-60, 60);
  const eq = `y^2 = ${c}*${b}^x${sgn(d)}*${a}^x${sgn(e)}*x^${k}${sgn(f)}`;
  for (const cons of [{}, { positive: true }]) {
    let P; try { P = DE.buildProblem([eq], { constraints: cons }); } catch (e2) { continue; } if (!P.expo) continue;
    const X = P.expo; let r; try { r = DE.xSquareSplit(X, { timeMs: 1500 }); } catch (e2) { console.log('THROW', eq, e2.message); fails++; continue; }
    const xi = X.vars.indexOf('x'), yi = 1 - xi; const brute = [];
    for (let x = 0; x <= 90; x++) { const v = [0n, 0n]; v[xi] = BigInt(x); const G = BigInt(c) * BigInt(b) ** BigInt(x) + BigInt(d) * BigInt(a) ** BigInt(x) + BigInt(e) * BigInt(x) ** BigInt(k) + BigInt(f);
      if (G < 0n) continue; const y = DE.isqrt(G); if (y * y !== G) continue; for (const yy of y ? [y, -y] : [y]) { v[yi] = yy; if (DE.xVerify(X, v).ok) brute.push(v.map(String).join(',')); } }
    check(eq + JSON.stringify(cons), r && r.solutions.map(v => v.join(',')), brute, 'sq');
  }
}
// 3. c n! + d b^k + e = 0
for (let it = 0; it < 300; it++) {
  const b = rnd(2, 7), c = rnd(-3, 3) || 1, d = rnd(-3, 3) || 1, e = rnd(-40, 40);
  const eq = `${c}*n!${sgn(d)}*${b}^k${sgn(e)} = 0`;
  let P; try { P = DE.buildProblem([eq]); } catch (e2) { continue; } if (!P.expo) continue;
  const X = P.expo; const r = DE.xFactBound(X, { timeMs: 3000 });
  const ni = X.vars.indexOf('n'), ki = X.vars.indexOf('k'); const brute = [];
  for (let n = 0; n <= 25; n++) for (let k = 0; k <= 120; k++) { const v = []; v[ni] = BigInt(n); v[ki] = BigInt(k); if (DE.xVerify(X, v).ok) brute.push(v.map(String).join(',')); }
  check(eq, r && r.done && r.kind === 'exp' ? r.sols.map(v => v.join(',')) : null, brute, 'fact');
}
console.log(`${total} equations; proven: one variable ${proven.one}, square split ${proven.sq}, factorial ${proven.fact}; mismatches: ${fails}`);
process.exit(fails ? 1 : 0);
