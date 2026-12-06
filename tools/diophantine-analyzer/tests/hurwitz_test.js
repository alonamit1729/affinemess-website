// node tests/hurwitz_test.js src/engine.js : Markov–Hurwitz x1² + … + xn² = a·x1⋯xn (Vieta jumping) against brute force
const path = require('path');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, m) => { console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const V = 'abcdefgh';
const eqOf = (n, a) => V.slice(0, n).split('').map(v => v + '^2').join('+') + '=' + a + '*' + V.slice(0, n).split('').join('*');
const holds = (t, a) => t.reduce((s, v) => s + v * v, 0n) === a * t.reduce((p, v) => p * v, 1n);
const descend = (t, a) => { t = t.slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0));
  for (;;) { const n = t.length; let P = a; for (let i = 0; i < n - 1; i++) P *= t[i]; const o = P - t[n - 1]; if (o >= t[n - 1]) return t; t[n - 1] = o; t.sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)); } };
for (const [n, B] of [[3, 120], [4, 40], [5, 14]]) for (let ai = 1; ai <= 9; ai++) {
  const a = BigInt(ai); const P = E.buildProblem([eqOf(n, ai)], {}); const hz = E.hurwitzData(P);
  if (!hz) { ok(false, eqOf(n, ai) + ': not recognized'); continue; }
  const fk = new Set(hz.fund.map(t => t.join(',')));
  ok(hz.fund.every(t => holds(t, a)), `${eqOf(n, ai)}: fundamental solutions ${[...fk].join(' ') || 'none'} hold`);
  // every positive solution with all coordinates <= B descends to a listed fundamental one
  let cnt = 0, bad = null; const t = new Array(n);
  const rec = (k, lo) => { if (bad) return; if (k === n) { if (holds(t, a)) { cnt++; const f = descend(t, a).join(','); if (!fk.has(f)) bad = t.join(',') + ' -> ' + f; } return; }
    for (let v = lo; v <= B; v++) { t[k] = BigInt(v); rec(k + 1, v); } };
  rec(0, 1);
  ok(!bad, `${eqOf(n, ai)}: ${cnt} sorted positive solutions up to ${B}, all descend to a fundamental one${bad ? ' (not: ' + bad + ')' : ''}`);
  const tree = E.hurwitzTree(hz, 200); ok(tree.every(s => holds(s, a)) && (hz.fund.length === 0) === (tree.length === 0), `${eqOf(n, ai)}: tree of ${tree.length} solutions all hold`);
}
ok(E.hurwitzData(E.buildProblem(['x^2+y^2+z^2=3xyz+1'], {})) === null, 'a constant term: not this family');
ok(E.hurwitzData(E.buildProblem(['x^2+2y^2+z^2=3xyz'], {})) === null, 'unequal squares: not this family');
ok(E.hurwitzData(E.buildProblem(['2x^2+2y^2+2z^2=3xyz'], {})) === null, 'a = 3/2: not handled');
ok(String(E.hurwitzData(E.buildProblem(['x^2+y^2+z^2+3xyz=0'], {})).a) === '-3', 'x² + y² + z² + 3xyz = 0 has a = −3');
console.log(fails ? fails + ' FAILED' : 'ALL OK'); process.exit(fails ? 1 : 0);
