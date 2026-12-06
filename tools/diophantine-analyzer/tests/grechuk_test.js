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
ok(table1.filter(s => { const g = E.grechukMatch(P(s)); return g && g.ok; }).length >= 22, 'at least 22 of the 25 Table 1 equations proven');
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
// Proposition 8 (Dot's certificate): J·H + N·T in the prime-support identity, plus the nonvanishing identity K·U + L·V = S
{ const eq = 'y^3 + x*y = x^4 + 4', Q = P(eq), ren = { x: 'x', y: 'y' };
  const c = E.GRECHUK_CERTS.find(c => c.eq === eq && c.ids[0].nz); ok(!!c, 'Proposition 8 certificate in the catalog');
  const g = E.ggVerify(Q, c, ren); ok(g.ok && g.ids[0].primes.join() === '5,11', 'Proposition 8 verifies with candidate primes 5, 11: ' + (g.primes || g.ids && g.ids[0].primes));
  // regression facts: H = 2 (mod 4) and H = 1 (mod 3) on F = 0; F = H = 0 mod 5 at (1,0), (2,0) with T = 3, 4; mod 11 only (5,8), T = 7
  const I = c.ids[0], f = (s, x, y) => Function('x', 'y', 'return ' + s.replace(/\^/g, '**').replace(/(\d+)/g, '$1n'))(BigInt(x), BigInt(y));
  const Fv = (x, y) => f('y^3 + x*y - x^4 - 4', x, y), md = (v, m) => ((v % BigInt(m)) + BigInt(m)) % BigInt(m);
  const Iq = I;
  let h4 = new Set(), h3 = new Set();
  for (let x = 0; x < 24; x++) for (let y = 0; y < 24; y++) if (md(Fv(x, y), 24) === 0n) { h4.add(md(f(Iq.H, x, y), 4)); h3.add(md(f(Iq.H, x, y), 3)); }
  ok([...h4].join() === '2' && [...h3].join() === '1', 'on F = 0: H = 2 (mod 4), H = 1 (mod 3)');
  const zs = p => { const o = []; for (let x = 0; x < p; x++) for (let y = 0; y < p; y++) if (md(Fv(x, y), p) === 0n && md(f(Iq.H, x, y), p) === 0n) o.push([x, y, Number(md(f(Iq.T, x, y), p))]); return JSON.stringify(o); };
  ok(zs(5) === '[[1,0,3],[2,0,4]]', 'mod 5: F = H = 0 at (1,0), (2,0) with T = 3, 4: ' + zs(5));
  ok(zs(11) === '[[5,8,7]]', 'mod 11: F = H = 0 only at (5,8) with T = 7: ' + zs(11));
  const tw = f2 => ({ eq, ids: [Object.assign({}, I, f2(I))] });
  for (const [what, b] of [['no nonvanishing identity', tw(() => ({ nz: undefined }))], ['S with an integer root', tw(J => ({ nz: Object.assign({}, J.nz, { S: '(' + J.nz.S + ')*(x-3)' , K: '(' + J.nz.K + ')*(x-3)', L: '(' + J.nz.L + ')*(x-3)' }) }))],
    ['S changed', tw(J => ({ nz: Object.assign({}, J.nz, { S: J.nz.S + '+1' }) }))], ['J dropped', tw(() => ({ J: undefined }))], ['N + 1', tw(J => ({ N: J.N + '+1' }))], ['c = 1320/11', tw(() => ({ c: '120' }))]]) {
    let r; try { r = E.ggVerify(Q, b, ren); } catch (e) { r = { ok: false, why: e.message }; } ok(!r.ok, `Proposition 8 tampered (${what}) rejected: ${r.why}`); }
}
// equations that are not in the catalog get nothing
ok(E.grechukMatch(P('y^3 = x^4 + 1')) === null, 'uncatalogued equation: no certificate');
ok(E.grechukMatch(P('x^2 + y^2 + z^2 = 7')) === null, 'three variables: no certificate');
console.log(fails ? fails + ' FAILED' : 'ALL OK');
process.exit(fails ? 1 : 0);
