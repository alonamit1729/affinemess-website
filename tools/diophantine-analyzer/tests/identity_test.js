// node tests/identity_test.js : parametric identities are matched (permutations, signs, scaling) and proved
const path = require('path'); const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', m); };
const cases = [
  ['x^3+y^3+z^3=1', 'Z', ['trivcube', 'mahler', 'lehmer']], ['X^3+Y^3+Z^3=1000', 'Z', ['trivcube', 'mahler', 'lehmer']], ['x^3+y^3+z^3=2', 'Z', ['werebrusow']],
  ['x^3+y^3+z^3=16', 'Z', ['werebrusow']], ['x^3 + y^3 = 1 - z^3', 'Z', ['trivcube', 'mahler', 'lehmer']], ['x^3+y^3+z^3=3', 'Z', []], ['x^3+y^3+z^3=7', 'Q', ['ryley']],
  ['x^3+y^3+z^3=2/9', 'Q', ['ryley']], ['a^3+b^3=c^3+d^3', 'Z', ['ramanujan3', 'eulerbinet']], ['x^3+y^3+z^3=w^3', 'Z', ['ramanujan3', 'eulerbinet']], ['p^4+q^4=r^4+s^4', 'Z', ['euler4']],
  ['a^4+b^4+c^4=d^4+e^4+f^4', 'Z', ['quartic433']], ['x^2+y^2=z^3', 'Z', ['gaussian']], ['u^2 + v^2 = w^3', 'Z', ['gaussian']], ['x^4+y^4+z^4=2w^2', 'Z', ['quart2']], ['x^3+y^3=z^2', 'Z', ['cubesq']],
  ['x^3+y^3+z^3=1000', 'Q', ['trivcube', 'mahler', 'lehmer', 'ryley']], ['2x^3+2y^3+2z^3=2', 'Z', ['trivcube', 'mahler', 'lehmer']], ['x^3+y^3=z^3', 'Z', []], ['x^3+y^3+z^3=0', 'Z', []]];
for (const [s, d, want] of cases) {
  const P = E.buildProblem([s], { domain: d }); const t0 = Date.now(); const m = E.matchIdentities(P); const got = m.map(x => x.id);
  const allOk = m.every(x => x.members.length >= 3 && x.members.every(v => E.verify(P, v.map(E.rParse)).ok));
  ok(JSON.stringify(got) === JSON.stringify(want) && allOk, `${s} over ${d}: ${got.join(', ') || 'none'} ${Date.now() - t0} ms ${m.map(x => x.id + ' μ=' + x.mu + ' [' + x.coordsTex.join('; ') + '] e.g. (' + x.members[1] + ')').join(' | ').slice(0, 260)}`);
}
console.log(bad ? bad + ' FAILURES' : 'ALL OK');
