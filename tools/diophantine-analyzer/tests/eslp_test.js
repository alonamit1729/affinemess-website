const path = require('path'); const E = require(path.resolve(process.argv[2]))();
for (const [eq, c] of [['x^6+y^6+z^6 = a^6+b^6+c^6', { nonzero: true }], ['a^4+b^4=c^4+d^4', {}], ['a^3+b^3=c^3+d^3', { positive: true }], ['a^2+b^2=c^2+d^2', {}]]) {
  const P = E.buildProblem([eq], { constraints: c }); const cl = E.classify(P); const d = E.eslpData(P);
  const t = Date.now(); const r = E.eslpSearch(P, d, { timeMs: 4000 });
  console.log(eq, cl.fam.map(f => f.id).join(','), 'N=', r.radius, 'sols', r.solutions.length, (Date.now() - t) + 'ms');
  console.log('  first:', r.solutions.slice(0, 3).map(s => E.eslpKey(d, s).key).join(' | '));
}
