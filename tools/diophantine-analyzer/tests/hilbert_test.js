// node tests/hilbert_test.js src/engine.js : coupled reciprocity (Hilbert-symbol) certificates, certs/hilbert.py
// Every catalog certificate verifies (also with renamed, swapped and sign-changed variables), every tampered one fails,
// the Hilbert symbols satisfy the product formula on all pairs of small integers, and a brute force finds no solutions.
const path = require('path'), fs = require('fs');
const file = path.resolve(process.argv[2] || 'src/engine.js');
const E = require(file)();
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const P = s => E.buildProblem([s], { domain: 'Z' });
ok(E.HILBERT_CERTS.length === 3, 'catalog has ' + E.HILBERT_CERTS.length + ' certificates');
const table1 = fs.readFileSync(path.join(__dirname, '..', 'certs', 'table1.txt'), 'utf8').split('\n').filter(l => l.trim() && !l.startsWith('#'));
ok(table1.every(s => { const g = E.grechukMatch(P(s)); return g && g.ok; }), 'all 25 non-dagger Table 1 equations proven');
const variants = s => [s, s.replace(/x/g, 'a').replace(/y/g, 'b'), s.replace(/[xy]/g, v => (v === 'x' ? 'y' : 'x')),
  s.replace(/x/g, '(-x)'), s.replace(/y/g, '(-y)'), s.replace(/x/g, '(-x)').replace(/y/g, '(-y)')];
for (const c of E.HILBERT_CERTS) {
  for (const v of variants(c.eq)) { const g = E.hilbertMatch(P(v)); ok(g && g.ok, `${c.name}: ${v} verifies (S = {${g && g.S ? g.S.join(', ') : ''}}${g && !g.ok ? '; ' + g.why : ''})`); }
  const Q = P(c.eq), ren = { x: 'x', y: 'y' };
  const tw = f => { const d = JSON.parse(JSON.stringify(c)); f(d); return d; };
  const bad = [['cross c + 1', d => { const q = d.pairs.find(q => q.cross); q.cross.c = String(BigInt(q.cross.c) + 1n); }],
    ['UA + x', d => { d.pairs[0].ta.U += '+x'; }], ['TA + 1', d => { d.pairs[0].ta.T += '+1'; }],
    ['B negated', d => { d.pairs[0].B = '-(' + d.pairs[0].B + ')'; }], ['no cross identity', d => { delete d.pairs[0].cross; }],
    ['no identity for B', d => { delete d.pairs[0].tb; }]];
  if (c.pairs.length === 3) bad.push(['middle pair dropped (the product formula then has no contradiction)', d => { d.pairs.splice(1, 1); }]);
  for (const [name, f] of bad) { const r = E.hilbertVerify(Q, tw(f), ren); ok(!r.ok, `${c.name}: tampered (${name}) fails: ${r.why}`); }
  // brute force: the cubic in y has at most 3 integer roots for each x
  const F = Q.eqs[0], ys = []; let found = 0;
  for (let x = -400n; x <= 400n; x++) for (let y = -3000n; y <= 3000n; y++) { let s = 0n; for (const t of F.terms) s += t.c * x ** BigInt(t.e[0]) * y ** BigInt(t.e[1]); if (s === 0n) found++; }
  ok(found === 0, `${c.name}: no solution with |x| <= 400, |y| <= 3000`);
}
// the Hilbert symbol: the product formula holds for all small nonzero integers
const src = fs.readFileSync(file, 'utf8');
const pick = n => { const i = src.indexOf(n); return src.slice(i, src.indexOf('\n}', i) + 2); };
eval(pick('function jacobi(a, n)').replace('function jacobi', 'globalThis.jacobi = function'));
for (const n of ['function hbClass(', 'function hbClassInt(', 'function hbSymbol(']) eval(pick(n).replace(/^function (\w+)/, 'globalThis.$1 = function'));
globalThis.hbLeg = (u, p) => Number(jacobi(BigInt(u), BigInt(p)));
const primes = n => { n = Math.abs(n); const o = []; for (let p = 2; p * p <= n; p++) if (n % p === 0) { o.push(p); while (n % p === 0) n /= p; } if (n > 1) o.push(n); return o; };
let pf = 0; for (let a = -60; a <= 60; a++) for (let b = -60; b <= 60; b++) { if (!a || !b) continue; let s = a < 0 && b < 0 ? -1 : 1;
  for (const p of new Set([2, ...primes(a), ...primes(b)])) s *= hbSymbol(hbClassInt(BigInt(a), p), hbClassInt(BigInt(b), p), p); if (s !== 1) pf++; }
ok(pf === 0, 'product formula for all 0 < |a|, |b| <= 60');
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
