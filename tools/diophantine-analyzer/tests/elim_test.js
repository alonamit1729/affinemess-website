// elimSolve (2026-12-08): c u + R(x, y) = 0 and a second equation; complete answers vs brute force in a box.
// node tests/elim_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
const mons = ['x', 'y', 'x*y', 'x^2', 'y^2', '1'];
const lin = () => [0, 1, 2].map(() => `${rnd(-3, 3)}*${mons[rnd(0, 5)]}`).join(' + ');
let tried = 0, proven = 0, fails = 0;
for (let it = 0; it < 700; it++) {
  const e1 = `${[1, -1, 2, 3][rnd(0, 3)]}*z + ${lin()} = 0`;
  const e2 = `${rnd(-2, 2) || 1}*z^2 + ${rnd(-2, 2)}*z*x + ${lin()} + ${rnd(-2, 2)}*x^2*y = ${rnd(-20, 20)}`;
  for (const cons of [{}, { positive: true }]) {
    const P = DE.buildProblem([e1, e2], { constraints: cons }); if (!P.ok || P.vars.length !== 3) continue; tried++;
    let r; try { r = DE.elimSolve(P); } catch (e) { fails++; console.log('THROW', e1, e2, e.message); continue; } if (!r) continue; proven++;
    const B = 30; const brute = []; const v = [-B, -B, -B];
    for (;;) { if (DE.verify(P, v.map(q => DE.R(BigInt(q)))).ok) brute.push(v.join(',')); let i = 0; while (i < 3 && v[i] === B) { v[i] = -B; i++; } if (i === 3) break; v[i]++; }
    const got = r.solutions.filter(s => s.every(q => Math.abs(Number(q)) <= B)).map(s => s.join(','));
    if (brute.some(b => !got.includes(b)) || got.length !== brute.length) { fails++; console.log('MISMATCH', e1, '|', e2, JSON.stringify(cons), got.length, brute.length); }
  }
}
console.log(`${tried} systems, ${proven} settled by elimSolve, mismatches: ${fails}`);
process.exit(fails ? 1 : 0);
