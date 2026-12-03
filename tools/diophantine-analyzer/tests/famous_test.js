const path = require('path'); const E = require(path.resolve(process.argv[2]))();
const cases = ['3x^3+4y^3+5z^3=0', '3a^3 + 5c^3 = -4b^3', '4p^3 + 3q^3 + 5r^3 = 0', '3x^3+4y^3=5z^3', 'x^4-17=2y^2', '2y^2 + 17 = x^4', 'x^4+y^4=z^2', 'n(n+1)(2n+1)/6 = m^2', 'n(n+1)(2n+1) = 6m^2', 'a^4+b^4+c^4=d^4', 'x^5+y^5+z^5+w^5=v^5', 'x^2+y^2=z^2', '4/n = 1/x+1/y+1/z', '3x^3+4y^3+6z^3=0'];
for (const c of cases) { const P = E.buildProblem([c]); const m = E.matchFamous(P); console.log(c.padEnd(26), '->', m.map(x => x.f.id).join(',') || '(none)', m[0] && m[0].f.sols.length ? 'sol0 ' + m[0].toUser(m[0].f.sols[0]).join(',') + ' ok=' + E.verify(P, m[0].toUser(m[0].f.sols[0]).map(E.rParse)).ok : ''); }
const sys = E.buildProblem(['x^2+y^2=u^2', 'y^2+z^2=w^2', 'x^2+z^2=v^2']); const m = E.matchFamous(sys); console.log('brick system ->', m.map(x => x.f.id), m[0] && E.verify(sys, m[0].toUser(m[0].f.sols[0]).map(E.rParse)).ok);
for (const f of ['elkies', 'lp5', 'eulerbrick']) { }
