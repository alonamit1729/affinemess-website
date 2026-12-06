// node tests/grechuk_test.js src/engine.js : Grechuk–Go quadratic certificates (arXiv:2610.18916)
// Every catalog certificate must verify (also with renamed and swapped variables), every tampered one must fail,
// and an independent brute force must find no small solutions.
const path = require('path');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const P = s => E.buildProblem([s], { domain: 'Z' });
const swapXY = s => s.replace(/[xy]/g, v => (v === 'x' ? 'y' : 'x'));
const rename = s => s.replace(/x/g, 'a').replace(/y/g, 'b');

ok(E.GRECHUK_CERTS.length >= 20, 'catalog has ' + E.GRECHUK_CERTS.length + ' certificates');
const eqs = [...new Set(E.GRECHUK_CERTS.map(c => c.eq))];
const table1 = require('fs').readFileSync(path.join(__dirname, '..', 'certs', 'table1.txt'), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#'));
ok(table1.filter(s => { const g = E.grechukMatch(P(s)); return g && g.ok; }).length >= 21, 'at least 21 of the 25 Table 1 equations proven');
for (const eq of eqs) {
  const g = E.grechukMatch(P(eq));
  ok(g && g.ok, `${eq}: verifies (${g && g.ok ? g.ids.map(i => 'd = ' + i.d + ', primes ' + (i.primes.join('/') || 'none')).join('; ') : g && g.why})`);
  const g2 = E.grechukMatch(P(rename(eq)));
  ok(g2 && g2.ok && g2.ren.x === 'a', `${eq}: verifies with variables a, b`);
  const g3 = E.grechukMatch(P(swapXY(eq)));
  ok(g3 && g3.ok && g3.ren.x === 'y', `${eq}: verifies with x and y swapped`);
  // tampering: each must be caught
  const c = g.cert, ren = { x: 'x', y: 'y' }, Q = P(eq);
  const tweak = f => ({ eq: c.eq, src: c.src, ids: (c.ids || [c]).map((I, k) => (k === 0 ? Object.assign({}, I, f(I)) : I)) });
  const bad = [
    ['c + 2', I => ({ c: String(BigInt(I.c) + 2n) })],
    ['T + 1', I => ({ T: I.T + '+1' })],
    ['U + x', I => ({ U: I.U + '+x' })],
    ['d negated', I => ({ d: -I.d })],
    ['d + 4', I => ({ d: I.d + 4 })],
    ['E / 2', I => ({ E: '(' + I.E + ')/2', c: String(BigInt(I.c) / 2n) })],
  ];
  for (const [what, f] of bad) { let r; try { r = E.ggVerify(Q, tweak(f), ren); } catch (e) { r = { ok: false, why: e.message }; } ok(!r.ok, `${eq}: tampered (${what}) rejected: ${r.why}`); }
  // a different equation (constant changed) must not match this certificate
  const other = E.grechukMatch(P(eq.includes('= 0') ? eq.replace('= 0', '= 1000') : eq + ' + 1000'));
  ok(!other || !other.ok, `${eq}: does not certify a neighbour`);
  // independent brute force
  const [L, Rr] = eq.split('=');
  const f = new Function('x', 'y', `return (${L.replace(/\^/g, '**')}) - (${Rr.replace(/\^/g, '**')});`);
  let found = null;
  for (let x = -120; x <= 120 && !found; x++) for (let y = -800; y <= 800; y++) if (f(x, y) === 0) { found = [x, y]; break; }
  ok(!found, `${eq}: no solution with |x| <= 120, |y| <= 800${found ? ' (found ' + found + ')' : ''}`);
}
// the sign step must refuse a wrong sign: y^3 = x^4 + 5 has the solution-free H = y - 1 > 0 ... use an equation with solutions
{ const Q = P('y^3 - y = x^4 - 1'); // (x, y) = (1, 0), (1, 1), (1, -1), ...: H = y has both signs
  const r = E.ggVerify(Q, { ids: [{ H: 'y', T: '1', U: '0', V: '0', d: 1, E: '0', G: '0', c: '1' }] }, { x: 'x', y: 'y' });
  ok(!r.ok, 'a bogus certificate on an equation with solutions is rejected: ' + r.why); }
// equations that are not in the catalog get nothing
ok(E.grechukMatch(P('y^3 = x^4 + 1')) === null, 'uncatalogued equation: no certificate');
ok(E.grechukMatch(P('x^2 + y^2 + z^2 = 7')) === null, 'three variables: no certificate');
console.log(fails ? fails + ' FAILED' : 'ALL OK');
process.exit(fails ? 1 : 0);
