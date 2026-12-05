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
// with a constraint the families are still proved; members are filtered (positive, nontrivial, primitive, distinct up to rearranging)
{ const P = E.buildProblem(['a^3+b^3=c^3+d^3'], { domain: 'Z', constraints: { positive: true } }); const m = E.matchIdentities(P); const ed = E.eslpData(P);
  const good = m.length === 2 && m.every(x => x.members.length >= 4 && x.params.join() === 's,t' && x.memberParams.length === x.members.length
    && x.members.every(v => E.verify(P, v.map(E.rParse)).ok && v.every(c => BigInt(c) > 0n) && !E.eslpKey(ed, v).trivial)
    && new Set(x.members.map(v => E.eslpKey(ed, v).key)).size === x.members.length);
  ok(good && m[0].members.some(v => [...v].sort((a, b) => a - b).join() === '1,9,10,12'), `taxicab, positive: ${m.map(x => x.id + ' ' + x.members.map(v => '(' + v + ')').join(' ')).join(' | ')}`); }
// parameters are renamed when they clash with the user's variables
{ const P = E.buildProblem(['s^3+t^3=u^3+v^3'], { domain: 'Z' }); const m = E.matchIdentities(P);
  ok(m.length === 2 && m.every(x => x.renamed && x.params.every(p => !P.vars.includes(p))), `parameters renamed: ${m.map(x => x.params.join(',') + ' ' + x.coordsTex[0]).join(' | ')}`); }
// Dot (2026-12-05): a family counts toward "infinitely many" under constraints only if infinitely many members meet them
for (const [s, d, cons, want] of [
  ['x^3+y^3+z^3+w^3=0', 'Z', { positive: true }, {}], // matches Ramanujan's identity up to signs; no positive member at all
  ['x^3+y^3+z^3+w^3=0', 'Z', {}, { ramanujan3: true, eulerbinet: true }],
  ['x^3+y^3+z^3=w^3', 'Z', { positive: true }, { ramanujan3: true }], // (3s^2+5st-5t^2, ...) at (s, t) = (T, 1), T large
  ['x^3+y^3+z^3=w^3', 'Z', { distinct: true, nonzero: true }, { ramanujan3: true, eulerbinet: true }],
  ['x^3+y^3+z^3=1', 'Z', { positive: true }, { trivcube: false, mahler: false, lehmer: false }], // (1, t, -t) and its kin are never all positive
  ['x^3+y^3+z^3=1', 'Z', { nonzero: true }, { trivcube: true, mahler: true, lehmer: true }],
  ['x^3+y^3+z^3=2', 'Z', { positive: true }, { werebrusow: false }],
  ['x^2+y^2=z^3', 'Z', { positive: true }, { gaussian: true }]]) {
  const P = E.buildProblem([s], { domain: d, constraints: cons }); const m = E.matchIdentities(P); const got = Object.fromEntries(m.map(x => [x.id, x.consInf]));
  const good = Object.entries(want).every(([k, v]) => got[k] === v) && (Object.keys(want).length || m.every(x => !x.consInf));
  ok(good, `${s} ${JSON.stringify(cons)}: ${JSON.stringify(got)} ${m.filter(x => x.consInf && x.consWhy).map(x => x.consWhy).join(' | ').slice(0, 160)}`);
}
console.log(bad ? bad + ' FAILURES' : 'ALL OK');
