// node tests/qsurf_test.js : infinite-family finder for quadric surfaces; every listed member must satisfy the equation
const path = require('path'); const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
let bad = 0;
const show = (s, r) => { if (!r) return 'no family'; if (r.timeout) return 'timeout'; const pts = [-2, -1, 0, 1, 2, 7].map(k => E.qsFamilyAt(r, k)); return `${r.type} on ${r.normal.join(',')}·v = ${r.c}: ` + pts.map(p => p.join(',')).join(' | '); };
for (const s of ['x^2 + y^2 - z^2 = 5', 'x^2 + y^2 = z^2 + 1', 'x^2 + y^2 + z^2 = 100', 'x^2 - 2y^2 + z^2 = 3', 'xy + yz + zx = 1', 'x^2 + y^2 = 3z^2 + 2', 'x^2 - 7y^2 - z = 1', 'x^2 + y^2 - 3z^2 = 1', '2x^2 - 3y^2 + 5z^2 = 7']) {
  const P = E.buildProblem([s], { domain: 'Z' }); const r = E.quadricSurfaceFamily(P, { deadline: Date.now() + 5000 });
  let ok = true; if (r && !r.timeout) for (let k = -6; k <= 6; k++) { const v = E.qsFamilyAt(r, k); if (!E.verify(P, v.map(x => E.R(x))).ok) { ok = false; break; } }
  if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', s.padEnd(26), show(s, r).slice(0, 150));
}
console.log(bad ? `${bad} FAILURES` : 'ALL OK');
