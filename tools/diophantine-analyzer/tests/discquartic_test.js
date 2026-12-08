// discQuartic (2026-12-08): A V^2 + B V + C = 0 with V = z or z^2, B, C even forms in x, y; a "none" answer vs brute force.
// node tests/discquartic_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let tried = 0, proven = 0, fails = 0;
for (let it = 0; it < 600; it++) {
  const V = rnd(0, 1) ? 'z^2' : 'z'; const A = [1, -1, 2, -2, 3][rnd(0, 4)];
  const eq = `${A}*(${V})^2 + (${rnd(-3, 3)}*x^2 + ${rnd(-3, 3)}*y^2)*${V} + ${rnd(-3, 3)}*x^4 + ${rnd(-4, 4)}*x^2*y^2 + ${rnd(-3, 3)}*y^4 = 0`;
  const P = DE.buildProblem([eq], { constraints: { positive: true } }); if (!P.ok || P.vars.length !== 3) continue; tried++;
  let r; try { r = DE.discQuartic(P); } catch (e) { fails++; console.log('THROW', eq, e.message); continue; } if (!r) continue; proven++;
  const B = 25; let hit = null;
  for (let x = 1; x <= B && !hit; x++) for (let y = 1; y <= B && !hit; y++) for (let z = 1; z <= 60 && !hit; z++) if (DE.verify(P, P.vars.map(v => DE.R(BigInt({ x, y, z }[v])))).ok) hit = [x, y, z];
  if (hit) { fails++; console.log('MISMATCH', eq, hit); }
}
console.log(`${tried} equations, ${proven} settled by discQuartic, mismatches: ${fails}`);
