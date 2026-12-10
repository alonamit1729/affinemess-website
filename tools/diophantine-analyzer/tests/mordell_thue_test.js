// The runtime Mordell solver's engine parts: node tests/mordell_thue_test.js
// (the full comparison with the table is tests/mordell_thue_validate.js)
const path = require('path'), assert = require('assert');
const DE = require(path.join(__dirname, '..', 'src', 'engine.js'))();
(async () => {
  const run = await require(path.join(__dirname, 'pari_node.js'))(); let n = 0; const ok = (c, m) => { assert(c, m); n++; };
  const solve = k => { const r = DE.mordellForms(k), X = new Map(); for (const F of r.forms) { const sp = DE.cubicFormSplit(F); assert(!(sp && sp.unknown));
    const sols = sp ? sp.sols : JSON.parse(run(`print(thue(thueinit(${F[0]}*x^3+(${F[1]})*x^2+(${F[2]})*x+(${F[3]}),1),1))`).trim().split('\n').pop());
    for (const [u, v] of sols) { const p = DE.mordellFromForm(F, u, v, k); assert(p, 'map'); X.set(String(p[0]), p); } } return { r, xs: [...X.keys()].map(Number).sort((a, b) => a - b) }; };
  // classical lists
  const known = { 17: [-2, -1, 2, 4, 8, 43, 52, 5234], '-2': [3], '-7': [2, 32], 1: [-1, 0, 2], 8: [-2, 1, 2, 46], '-432': [12], 7: [], '-5': [], '-10000': [25],
    1025: [-10, -5, -4, -1, 4, 10, 20, 40, 50, 64, 155, 166, 446, 920, 3631, 3730], 1000004: [-100, 5141, 56250200], '-999999': [100, 224999800] };
  for (const [k, xs] of Object.entries(known)) ok(JSON.stringify(solve(BigInt(k)).xs) === JSON.stringify(xs), 'k = ' + k);
  // every form listed has the right discriminant and shape; the forms of the solutions themselves are found (up to equivalence a solution exists)
  for (const k of [17n, -7n, 225n, -10000n, 2089n, 100001n]) { const { r } = solve(k); ok(r.D === -108n * k, 'D');
    for (const F of r.forms) ok(DE.cubicDisc(...F) === r.D && F[1] % 3n === 0n && F[2] % 3n === 0n, 'form ' + F); }
  // reducible forms: all solutions of F = 1 in a box agree with cubicFormSplit
  for (const F of [[0n, 3n, 0n, 4n], [1n, 0n, -3n, 2n], [2n, 3n, -3n, -2n], [0n, 3n, 3n, 7n], [1n, 3n, 3n, 2n], [6n, -7n, 0n, 1n], [4n, 0n, -13n, 6n]]) { if (DE.cubicDisc(...F) === 0n) continue; const sp = DE.cubicFormSplit(F); ok(sp && !sp.unknown, 'split ' + F);
    const bf = []; for (let u = -60n; u <= 60n; u++) for (let v = -60n; v <= 60n; v++) if (F[0] * u * u * u + F[1] * u * u * v + F[2] * u * v * v + F[3] * v * v * v === 1n) bf.push(u + ',' + v);
    ok(JSON.stringify(bf.sort()) === JSON.stringify(sp.sols.map(s => s.join(',')).sort()), 'split solutions ' + F + ' ' + bf + ' vs ' + sp.sols); }
  ok(DE.cubicFormSplit([1n, 0n, 0n, -2n]) === null, 'irreducible');
  ok(DE.mordellForms(10n ** 12n + 1n).tooBig === true, 'too big');
  console.log('mordell_thue_test:', n, 'checks passed');
})();
