// zeroDimSolve (2026-12-09, Dot's 250-case audit, AoPS #35): systems with finitely many solutions, by elimination.
// Complete answers are compared with brute force in a box (integers) and on a grid of small fractions (rationals);
// systems that are not finite must be declined.   node tests/zerodim_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let fails = 0, tried = 0, proven = 0;
const fixed = [
  [['a+b+c=-a', 'a*b+b*c+c*a=b', 'a*b*c=-c'], 'Q', {}, 3],       // AoPS #35: coefficients that are also the roots
  [['x+y+z=6', 'x^2+y^2+z^2=14', 'x*y*z=6'], 'Z', {}, 6],
  [['x^2+y^2=25', 'x*y=12'], 'Z', { positive: true }, 2],
  [['x^2+y=7', 'x+y^2=11'], 'Q', {}, 1],
  [['x^2+y^2=1', 'x^2+y^2=1'], 'Q', {}, null],                  // a curve, not finite: must decline
  [['x*y=0', 'x*(y-1)=0'], 'Q', {}, null],                      // contains the line x = 0: must decline
  [['x*y=0', 'x*z=0', 'y*z=0'], 'Z', {}, null],
  [['x^2=4', 'x*y=6', 'y+z=1'], 'Z', {}, 2],
];
for (const [eqs, d, c, want] of fixed) {
  const r = DE.zeroDimSolve(DE.buildProblem(eqs, { domain: d, constraints: c }));
  const got = r ? r.solutions.length : null;
  if (got !== want) { fails++; console.log('FIXED', eqs.join(' ; '), 'got', got, 'want', want); }
}
const mons2 = ['x', 'y', 'x*y', 'x^2', 'y^2'], mons3 = ['x', 'y', 'z', 'x*y', 'y*z', 'x*z', 'x^2', 'y^2', 'z^2', 'x*y*z'];
const poly = (mons, k) => Array.from({ length: k }, () => `${rnd(-3, 3)}*${mons[rnd(0, mons.length - 1)]}`).join(' + ') + ` = ${rnd(-12, 12)}`;
for (let it = 0; it < 900; it++) {
  const three = it % 3 === 0; const eqs = three ? [poly(mons3, 3), poly(mons3, 3), `${rnd(1, 2)}*z + ${rnd(-2, 2)}*x + ${rnd(-2, 2)}*y = ${rnd(-5, 5)}`] : [poly(mons2, 3), poly(mons2, 3)];
  for (const [d, cons] of [['Z', {}], ['Z', { positive: true }], ['Q', {}]]) {
    const P = DE.buildProblem(eqs, { domain: d, constraints: cons }); const n = three ? 3 : 2; if (!P.ok || P.vars.length !== n) continue; tried++;
    let r; try { r = DE.zeroDimSolve(P); } catch (e) { fails++; console.log('THROW', eqs, e.message); continue; } if (!r) continue; proven++;
    const brute = [];
    if (d === 'Z') { const B = three ? 12 : 40; const v = new Array(n).fill(-B);
      for (;;) { if (DE.verify(P, v.map(q => DE.R(BigInt(q)))).ok) brute.push(v.join(',')); let i = 0; while (i < n && v[i] === B) { v[i] = -B; i++; } if (i === n) break; v[i]++; }
      const got = r.solutions.filter(s => s.every(q => Math.abs(Number(q)) <= B)).map(s => s.join(','));
      if (brute.some(b => !got.includes(b)) || got.length !== brute.length) { fails++; console.log('MISMATCH', eqs.join(' ; '), JSON.stringify(cons), got, brute); }
    } else if (!three) { const vals = []; for (let den = 1; den <= 4; den++) for (let num = -12; num <= 12; num++) { const q = DE.R(BigInt(num), BigInt(den)); if (!vals.some(w => DE.rstr(w) === DE.rstr(q))) vals.push(q); }
      for (const a of vals) for (const b of vals) if (DE.verify(P, [a, b]).ok) brute.push(DE.rstr(a) + ',' + DE.rstr(b));
      const got = r.solutions.map(s => s.join(','));
      if (brute.some(b => !got.includes(b))) { fails++; console.log('MISSING', eqs.join(' ; '), got, brute); }
    }
    for (const sol of r.solutions) if (!DE.verify(P, sol.map(DE.rParse)).ok) { fails++; console.log('BAD SOLUTION', eqs.join(' ; '), sol); }
  }
}
console.log(`${tried} systems, ${proven} settled by zeroDimSolve, mismatches: ${fails}`);
process.exit(fails ? 1 : 0);
