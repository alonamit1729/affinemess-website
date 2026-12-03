// node tests/bremner_test.js : Bremner-Macleod curves: exact arithmetic, the back map, and the table's smallest points
const path = require('path'); const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const T = require(path.join(__dirname, '..', 'data', 'bremner200.json'));
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', m); };
const sat = (N, v) => { const [a, b, c] = v.map(BigInt), n = BigInt(N); return a ** 3n + b ** 3n + c ** 3n === (n - 1n) * (a * a * (b + c) + b * b * (a + c) + c * c * (a + b)) + (2n * n - 3n) * a * b * c; };
const row = N => T.find(r => r.N === N);
// N = 4: the famous 80-digit solution at 9P
const v4 = E.bmEvalA(4, row(4), [9], null).map(String);
ok(v4.join() === '154476802108746166441951315019919837485664325669565431700026634898253202035277999,36875131794129999827197811565225474825492979968971970996283137471637224634055579,4373612677928697257861252602371390152816537558161613618621437993378423467772036', 'N = 4: 9P is the known 81-digit solution');
// N = 24: P maps to (731, -676, 1271) (Alon's HackMD note), and the table says 107P + T
ok(E.bmEvalA(24, row(24), [1], null).map(String).join() === '731,-676,1271', 'N = 24: P -> (731, -676, 1271)');
ok(JSON.stringify(row(24).smallest.k) === '[107]' && row(24).smallest.T, 'N = 24: smallest positive point 107P + T');
// every table entry small enough to compute here: the smallest point gives a positive solution
for (const r of T.filter(r => r.smallest && r.smallest.k && r.smallest.hhat < 2500)) {
  const v = E.bmEvalA(r.N, r, r.smallest.k, r.smallest.T); const pos = v && v.every(x => x > 0n) && sat(r.N, v);
  ok(pos, `N = ${r.N}: ${r.smallest.k} ${r.smallest.T ? '+ T' : ''} gives a positive solution with ${v ? Math.max(...v.map(x => String(x).length)) : '?'} digits`);
}
// the egg (x < 0) decides existence: odd N have none, N = 4 has
ok(E.bmOnEgg(row(4).gens[0][0]) && !row(19).gens.some(g => E.bmOnEgg(g[0])), 'egg: N = 4 has a point on it, N = 19 does not');
console.log(bad ? bad + ' FAILURES' : 'ALL OK');
