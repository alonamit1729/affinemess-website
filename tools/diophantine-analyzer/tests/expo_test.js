// node tests/expo_test.js src/engine.js : exponential equations (variables in exponents)
const path = require('path'), zlib = require('zlib'), fs = require('fs');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
const raw = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(__dirname, '..', 'data', 'mordell10000.json.gz'))));
const rows = {}; for (const [k, v] of Object.entries(raw.points)) rows[k] = v.p.flat();
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const X = (s, cons) => { const P = E.buildProblem([s], { constraints: cons || {} }); if (!P.expo) throw new Error(s + ': ' + P.error); return P.expo; };
const set = sols => sols.map(v => v.join(',')).sort().join(' ');
const brute = (x, H = 40, B = 300) => { // independent brute force: exponents <= H, other variables |v| <= B
  const E2 = [], Q = []; x.ev.forEach((e, i) => (e ? E2 : Q).push(i)); const out = [];
  const rec = (k, v) => { if (k === x.vars.length) { try { if (E.xVal(x, v) === 0n) out.push(v.map(String)); } catch (e) { /* too big */ } return; }
    const r = x.ev[k] ? [0, H] : [-B, B]; for (let t = r[0]; t <= r[1]; t++) { v[k] = BigInt(t); rec(k + 1, v); } };
  rec(0, new Array(x.vars.length)); return out;
};
// parsing
{ const p = E.parseEquation('2^x = y'); ok(p.ok && p.expo, 'variable exponent parses as exponential'); }
{ const p = E.parseEquation('2^(2^n) = x'); ok(!p.ok && p.scope, 'tower rejected: ' + p.error); }
{ const p = E.parseEquation('(x+1)^n = 8'); ok(!p.ok && p.scope, 'sum as base rejected: ' + p.error); }
ok(X('4^n + 2^(n+1) = 8').tex === '2^{2n} + 2 \\cdot 2^{n} = 8', '4^n folds to 2^{2n}: ' + X('4^n + 2^(n+1) = 8').tex);
ok(X('6^n = 36').terms[0].f.length === 2, '6^n stored as 2^n 3^n');
ok(E.xVerify(X('(-2)^n = x'), ['3', '-8']).ok && !E.xVerify(X('(-2)^n = x'), ['3', '8']).ok, '(-2)^n sign');
ok(!E.xVerify(X('2^n = x'), ['-1', '0']).ok, 'negative exponent refused');
// Mordell reduction vs brute force
for (const [s, want] of [['2^n - 7 = x^2', 10], ['2^n = x^2 + 1', 3], ['x^3 = 2^n + 1', 0], ['3*2^n + 1 = y^2', 6], ['y^2 = 2^n + 17', 8], ['y^3 = 2^n - 3', 3], ['2y^2 = 3^n + 1', 2]]) {
  const x = X(s); const plan = E.xMordellPlan(x); const r = E.xMordellSolve(x, plan, rows);
  const b = brute(x, 40, 2000);
  ok(r.solutions && r.solutions.length === want && b.every(v => r.solutions.some(w => w.join() === v.join())), `Mordell ${s}: ${r.solutions && r.solutions.length} (want ${want}), brute force ${b.length} all included`);
}
ok(set(E.xMordellSolve(X('2^n - 7 = x^2'), E.xMordellPlan(X('2^n - 7 = x^2')), rows).solutions).includes('15,181'), 'Ramanujan–Nagell includes n = 15');
// Pillai sieve vs brute force
for (const [s, want] of [['3^x - 2^y = 1', 2], ['2^x - 3^y = 1', 2], ['2^x - 3^y = 5', 2], ['3^x - 2^y = 5', 1], ['2^x + 1 = 3^y', 2], ['2^x - 3^y = 13', 2], ['5^x - 2^y = 3', 1], ['7^x - 3^y = 4', 1], ['2^x + 3^y = 5', 2], ['2^x + 3^y = -5', 0]]) {
  const x = X(s); const r = E.xPillai(x, { timeMs: 6000 }); const b = brute(x, 60, 0);
  ok(r && r.done && r.sols.length === want && set(r.sols) === set(b), `Pillai ${s}: ${r && r.done ? r.how + (r.N ? ' N=' + r.N : '') : 'not proven'}, ${r && r.sols ? r.sols.length : '-'} (want ${want}), brute ${b.length}`);
}
// congruence obstructions
for (const s of ['2^(2n+1) - 3 = y^2', '3^n + 2 = 4y', '2^x + 3 = 7^y + 9z']) { const r = E.xLocal(X(s)); ok(!!r.obstruction === !s.includes('9z'), `local ${s}: ${r.obstruction ? 'no solution mod ' + r.obstruction.m : 'none'}`); }
// a solvable equation must never get an obstruction
for (const s of ['2^n - 7 = x^2', '3^x + 4^y = 5^z', 'x^a - y^b = 1', '2^x - 3^y = 13', 'n*2^n = 64', 'x^x = 27']) ok(!E.xLocal(X(s)).obstruction, `no false obstruction: ${s}`);
// Catalan
{ const c = E.xCatalan(X('x^a - y^b = 1', { positive: true })); ok(c && c.settles && c.sample.some(v => v.join() === '2,3,3,2'), 'Catalan (positive) includes 3^2 - 2^3'); }
{ const x = X('x^a - y^b = 1'); const c = E.xCatalan(x); const b = brute(x, 6, 12);
  // every brute-force solution fits one of the described cases
  const fits = v => { const [a, bb, xx, yy] = v.map(Number); return a === 1 || bb === 1 || (a === 0 && yy === 0) || (yy === 0 && bb >= 1) || (xx === 0 && yy === -1 && bb % 2 === 1) || (Math.abs(xx) === 3 && a === 2 && yy === 2 && bb === 3); };
  ok(c && b.every(fits), `Catalan description covers all ${b.length} brute-force solutions (vars ${x.vars})`); }
// search
{ const r = E.xSearch(X('3^x + 4^y = 5^z'), { timeMs: 500 }); ok(r.solutions.some(v => v.join() === '2,2,2'), 'search finds 3^2 + 4^2 = 5^2'); }
{ const r = E.xSearch(X('n*2^n = 64'), { timeMs: 300 }); ok(set(r.solutions) === '4', 'n 2^n = 64'); }
// regressions (Dot, 2026-12-05): exact exponent coefficients; gcd = 1 applies to exponential equations
{ const x = X('(-1)^(9007199254740993*n) + 2^n = 1'); const b = brute(x, 30, 0); const s = E.xSearch(x, { timeMs: 300 });
  ok(!E.xLocal(x).obstruction && set(s.solutions) === '1' && set(b) === '1', 'odd huge coefficient keeps its parity: only n = 1'); }
{ const p = E.buildProblem(['2^(9007199254740993*n) = 1']); ok(!p.ok && p.scope, 'huge coefficient on a real base: scope message'); }
{ const x = X('2^x + 3^y = 13', { primitive: true }); const r = E.xPillai(x); ok(r.done && r.sols.length === 0, '2^x + 3^y = 13 with gcd = 1: none, got ' + JSON.stringify(r.sols));
  ok(!E.xVerify(x, ['2', '2']).ok, 'xVerify rejects gcd 2'); }
console.log(fails ? fails + ' FAILURES' : 'ALL OK');
