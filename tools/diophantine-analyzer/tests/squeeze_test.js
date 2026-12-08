// squareSqueeze (2026-12-08): k (L1 L2)^2 = h0 x + h1 y + h2; complete answers vs brute force in a box.
// node tests/squeeze_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let tried = 0, proven = 0, fails = 0;
for (let it = 0; it < 400; it++) {
  const l = () => `(${rnd(-3, 3)}*x + ${rnd(-3, 3)}*y)`;
  const eq = `${[1, 2, -1, 3][rnd(0, 3)]}*(${l()}*${l()})^2 = ${rnd(-30, 30)}*x + ${rnd(-30, 30)}*y + ${rnd(-40, 40)}`;
  for (const cons of [{}, { positive: true }]) {
    const P = DE.buildProblem([eq], { constraints: cons }); if (!P.ok || P.vars.length !== 2) continue; tried++;
    let r; try { r = DE.squareSqueeze(P); } catch (e) { fails++; console.log('THROW', eq, e.message); continue; } if (!r) continue; proven++;
    const B = 120; const brute = [];
    for (let x = -B; x <= B; x++) for (let y = -B; y <= B; y++) if (DE.verify(P, [DE.R(BigInt(x)), DE.R(BigInt(y))]).ok) brute.push(`${x},${y}`);
    const got = r.solutions.map(s => s.join(','));
    if (got.some(g => g.split(',').some(v => Math.abs(+v) > B))) { console.log('BIG', eq, got); }
    if (brute.some(b => !got.includes(b)) || got.filter(g => g.split(',').every(v => Math.abs(+v) <= B)).length !== brute.length) { fails++; console.log('MISMATCH', eq, JSON.stringify(cons), got, brute); }
  }
}
console.log(`${tried} equations, ${proven} settled by squareSqueeze, mismatches: ${fails}`);
