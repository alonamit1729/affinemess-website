// Adversarial perturbations for the citation recognizers (2026-12-09, after Dot's report on xKnown): a cited theorem must
// apply only to the exact equation (up to renaming, swapping sides, scaling), never to one that agrees at many points.
// node tests/recognizer_adversarial_test.js
const DE = require('../src/engine.js')();
let fails = 0, n = 0;
const famous = (e, d = 'Z') => DE.matchFamous(DE.buildProblem([e], { domain: d })).map(m => m.f.id);
const expect = (cond, msg) => { n++; if (!cond) { fails++; console.log('FAIL', msg); } };
// famous catalog: exact rewrites match, perturbed ones do not
for (const [id, good, bad] of [
  ['serre17', ['x^4 + y^4 = 17', 'b^4 + a^4 = 17', '2*x^4 + 2*y^4 = 34'], ['x^4 + y^4 = 17 + (x-1)*(x-2)*(x+1)*(x+2)', 'x^4 + y^4 + (x^2-1)*(x^2-4)*(y^2-1)*(y^2-4) = 17', 'x^4 + y^4 = 17*x^0 + x - x + y']],
  ['casselsguy', ['5x^3 + 9y^3 + 10z^3 + 12w^3 = 0', '5a^3 + 9b^3 + 10c^3 + 12d^3 = 0'], ['5x^3 + 9y^3 + 10z^3 + 12w^3 = x*y*z*w', '5x^3 + 9y^3 + 10z^3 + 12w^3 = (x-y)*(y-z)*(z-w)']],
  ['selmer', ['3x^3 + 4y^3 + 5z^3 = 0', '6x^3 + 8y^3 + 10z^3 = 0'], ['3x^3 + 4y^3 + 5z^3 = x*y*z', '3x^3 + 4y^3 + 5z^3 = (x-y)*(x-z)*(y-z)']]]) {
  for (const e of good) expect(famous(e).includes(id), `${id} should match ${e}`);
  for (const e of bad) expect(!famous(e).includes(id), `${id} must not match ${e}`); }
// Lebesgue / Bugeaud–Mignotte–Siksek: x^2 + D = y^n with n an exponent variable; a perturbed equation must not be recognized
const ln = e => { const P = DE.buildProblem([e]); return P.expo ? DE.xLebesgueNagell(P.expo) : null; };
expect(!!ln('x^2 + 7 = y^(n+3)'), 'x^2 + 7 = y^(n+3) should be recognized');
for (const e of ['x^2 + 7 = y^(n+3) + (x-1)*(x-3)*(x-5)', 'x^2 + 7 = y^(n+3) + n*(n-1)*(n-2)', 'x^2 + 7 + x*y = y^(n+3)', 'x^2 + 7 = 2*y^(n+3)'])
  expect(!ln(e), `Lebesgue–Nagell must not recognize ${e}`);
// known exponential equations: see tests/xknown_test.js (Dot's case and its relatives)
console.log(`${n} checks; failures: ${fails}`);
process.exit(fails ? 1 : 0);
