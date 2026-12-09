// sysOrderBound (2026-12-09, Dot's 250-case audit, AoPS #91): systems in positive or nonnegative integers, bounded by size
// with the help of products of the equations, then finished by elimination. Complete answers vs brute force in a box.
//   node tests/sysbound_test.js
const DE = require('../src/engine.js')();
const rnd = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
let fails = 0, tried = 0, proven = 0;
const run = (eqs, cons, B) => {
  const P = DE.buildProblem(eqs, { domain: 'Z', constraints: cons }); if (!P.ok) return null; const n = P.vars.length; if (n < 2 || n > 4) return null; tried++;
  let r; try { r = DE.sysOrderBound(P, { timeMs: 3000 }); } catch (e) { fails++; console.log('THROW', eqs.join(' ; '), e.message); return null; } if (!r) return null; proven++;
  const lo = cons.positive ? 1 : 0; const v = new Array(n).fill(lo); const brute = [];
  for (;;) { if (DE.verify(P, v.map(q => DE.R(BigInt(q)))).ok) brute.push(v.join(',')); let i = 0; while (i < n && v[i] === B) { v[i] = lo; i++; } if (i === n) break; v[i]++; }
  const got = r.solutions.filter(s => s.every(q => Number(q) <= B)).map(s => s.join(','));
  if (brute.some(b => !got.includes(b)) || got.length !== brute.length) { fails++; console.log('MISMATCH', eqs.join(' ; '), JSON.stringify(cons), got.length, brute.length); }
  for (const sol of r.solutions) if (!DE.verify(P, sol.map(DE.rParse)).ok) { fails++; console.log('BAD SOLUTION', eqs.join(' ; '), sol); }
  return r;
};
const fr = run(['2*(a+b)=c*d', '2*(c+d)=a*b'], { positive: true }, 60); // AoPS #91, friendly rectangles: 45 ordered solutions
if (!fr || fr.solutions.length !== 45) { fails++; console.log('friendly rectangles: expected 45, got', fr && fr.solutions.length); }
const ab = run(['a+b=c*d', 'c+d=a*b'], { positive: true }, 40); if (!ab || ab.solutions.length !== 9) { fails++; console.log('a+b=cd, c+d=ab: expected 9, got', ab && ab.solutions.length); }
for (let it = 0; it < 260; it++) {
  const k1 = rnd(1, 4), k2 = rnd(1, 4), c1 = rnd(0, 6), c2 = rnd(0, 6);
  const shapes = [
    [`${k1}*(a+b)+${c1}=c*d`, `${k2}*(c+d)+${c2}=a*b`],
    [`${k1}*(a+b)=c*d+${c1}`, `${k2}*(c+d)=a*b+${c2}`],
    [`a+b+${c1}=${k1}*c*d`, `c+d+${c2}=${k2}*a*b`],
    [`${k1}*(x+y)+${c1}=z^2`, `x*y=${k2}*z+${c2}`],
    [`x+y+z=${k1}*x*y+${c1}`, `x*y*z=${k2}*(x+y)+${c2}`],
    [`a*b=${k1}*(c+d)+${c1}`, `c*d=${k2}*(a+b)+${c2}`, `a+c=b+d+${rnd(-3, 3)}`],
  ];
  const eqs = shapes[it % shapes.length];
  run(eqs, { positive: true }, eqs[0].includes('x') ? 30 : 22); run(eqs, { nonneg: true }, eqs[0].includes('x') ? 30 : 22);
}
console.log(`${tried} systems, ${proven} settled by sysOrderBound, mismatches: ${fails}`);
process.exit(fails ? 1 : 0);
