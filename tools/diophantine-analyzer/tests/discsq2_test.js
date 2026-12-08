// discSquare2 / squareValues (2026-12-08): A(w) v^2 + B(w) v + C(w) = 0. A complete answer must hold every solution
// that brute force finds in a box, and nothing else there. node tests/discsq2_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const poly = (d, w) => { const t = []; for (let k = 0; k <= d; k++) { const c = rnd(-4, 4); if (c) t.push(`${c}*${w}^${k}`); } return t.length ? '(' + t.join(' + ') + ')' : '0'; };
let tried = 0, proven = 0, fails = 0;
for (let it = 0; it < 1500; it++) {
  const eq = `${poly(rnd(0, 2), 'y')}*x^2 + ${poly(rnd(0, 2), 'y')}*x + ${poly(rnd(0, 4), 'y')} = 0`;
  for (const cons of [{}, { nonzero: true }]) {
    const P = DE.buildProblem([eq], { constraints: cons }); if (!P.ok || P.vars.length !== 2) continue; tried++;
    let r; try { r = DE.discSquare2(P); } catch (e) { fails++; console.log('THROW', eq, e.message); continue; } if (!r) continue; proven++;
    const B = 80, xi = P.vars.indexOf('x'), yi = P.vars.indexOf('y'); const brute = [];
    for (let x = -B; x <= B; x++) for (let y = -B; y <= B; y++) { const v = []; v[xi] = DE.R(BigInt(x)); v[yi] = DE.R(BigInt(y)); if (DE.verify(P, v).ok) brute.push(v.map(DE.rstr).join(',')); }
    const got = r.solutions.filter(s => s.every(q => Math.abs(Number(q)) <= B)).map(s => s.join(','));
    if (brute.some(b => !got.includes(b)) || got.length !== brute.length) { fails++; console.log('MISMATCH', eq, JSON.stringify(cons), got, brute); }
  }
}
console.log(`${tried} problems, ${proven} settled by discSquare2, mismatches: ${fails}`);
process.exit(fails ? 1 : 0);
