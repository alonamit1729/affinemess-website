// xKnown (2026-12-09): the catalog of known exponential equations must match exactly (renaming, swapping sides, scaling),
// never by values at sample points. Dot's soundness report: 2^n+1 = n^2 y + 3(n-1)(n-4)(n-5)(n-6) was taken for IMO 1990.
// node tests/xknown_test.js
const DE = require('../src/engine.js')();
let fails = 0;
const known = (e, cons = { positive: true }) => { const P = DE.buildProblem([e], { constraints: cons }); if (!P.expo) throw new Error('not exponential: ' + e); return DE.xKnown(P.expo); };
const must = ['2^n + 1 = n^2*y', '2^x + 1 = x^2*y', 'y*n^2 = 2^n + 1', '3*2^n + 3 = 3*n^2*y', '-2^a - 1 + a^2*b = 0', '2^t + 1 - t^2*s = 0', '4*2^n + 4 = 4*y*n^2'];
for (const e of must) { const r = known(e); if (!r || r.solutions.length !== 2) { fails++; console.log('NOT RECOGNIZED', e, r && r.solutions); } }
// adversarial: perturbations vanishing at many small n, and near misses
const p = '(n-1)*(n-2)*(n-3)*(n-4)*(n-5)*(n-6)*(n-7)';
const mustNot = ['2^n+1=n^2*y+3*(n-1)*(n-4)*(n-5)*(n-6)', `2^n + 1 = n^2*y + ${p}`, `2^n + 1 = n^2*y + y*${p}`, `2^n + 1 = n^2*y + 2^n*${p}`,
  '2^n + 1 = n^2*y + y^2 - y^2', '2^n + 3 = n^2*y', '2^n + 1 = n^3*y', '2^n - 1 = n^2*y', '3^n + 1 = n^2*y', '2^n + 1 = n*y', '2^n + 1 = n^2*y + n', '4^n + 1 = n^2*y',
  '2^n + 1 = n^2*y + (n-1)*(n-3)*y', '2^n + 1 = n^2*y*(1 + (n-1)*(n-3))'];
for (const e of mustNot) { let P; try { P = DE.buildProblem([e], { constraints: { positive: true } }); } catch (er) { continue; } if (!P.expo) continue;
  const r = DE.xKnown(P.expo);
  // a match is acceptable only if the equation really is the catalog one (e.g. y^2 - y^2 cancels): then every catalog solution verifies
  if (r && e !== '2^n + 1 = n^2*y + y^2 - y^2') { fails++; console.log('FALSE MATCH', e); } }
// Dot's case: (3, 5) must stay a solution and nothing may claim completeness via the catalog
{ const P = DE.buildProblem(['2^n+1=n^2*y+3*(n-1)*(n-4)*(n-5)*(n-6)'], { constraints: { positive: true } }); if (!DE.xVerify(P.expo, P.expo.vars.map(v => v === 'n' ? 3n : 5n)).ok) { fails++; console.log('(3,5) should verify'); } }
console.log(`${must.length} rewrites, ${mustNot.length} perturbations; failures: ${fails}`);
process.exit(fails ? 1 : 0);
