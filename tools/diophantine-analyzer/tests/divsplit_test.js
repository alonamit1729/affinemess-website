// divSplit / subSolve (2026-12-08): a variable dividing every nonconstant term. Complete answers must contain every
// solution in a box found by brute force, and nothing else. node tests/divsplit_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let proven = 0, fails = 0, tried = 0;
const mons = ['y', 'z', 'y*z', 'y^2', 'z^2', 'y^2*z', '1'];
for (let it = 0; it < 500; it++) {
  const k = rnd(1, 3); const parts = [];
  for (let j = 0; j < k; j++) parts.push(`${rnd(-3, 3) || 1}*x${Math.random() < 0.3 ? '^2' : ''}*${mons[rnd(0, mons.length - 1)]}`);
  const eq = parts.join(' + ') + ` + ${rnd(-30, 30) || 7} = 0`;
  for (const cons of [{}, { positive: true }, { positive: true, distinct: true }]) {
    const P = DE.buildProblem([eq], { constraints: cons }); if (!P.ok || P.vars.length < 2) continue; tried++;
    const r = DE.divSplit(P); if (!r) continue; proven++;
    const n = P.vars.length, B = 25; const brute = []; const v = Array(n).fill(-B);
    for (;;) { if (DE.verify(P, v.map(q => DE.R(BigInt(q)))).ok) brute.push(v.join(','));
      let i = 0; while (i < n && v[i] === B) { v[i] = -B; i++; } if (i === n) break; v[i]++; }
    const got = new Set(r.solutions.map(s => s.join(',')));
    const inBox = r.solutions.filter(s => s.every(q => Math.abs(Number(q)) <= B)).map(s => s.join(','));
    if (brute.some(b => !got.has(b)) || inBox.length !== brute.length) { fails++; console.log('MISMATCH', eq, JSON.stringify(cons), 'got', inBox.length, 'brute', brute.length); }
  }
}
console.log(`${tried} problems, ${proven} settled by divSplit, mismatches: ${fails}`);
process.exit(fails ? 1 : 0);
