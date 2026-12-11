// Curves of genus 1 on a surface (engine: fibrationFinder). From tools/diophantine-analyzer:
//   node tests/fibration_test.js src/engine.js
const DE = require(require('path').resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } };
const run = (eq, domain, constraints, opts = {}) => { const P = DE.buildProblem([eq], { domain, constraints }); if (!P.ok) throw new Error('parse: ' + eq); return [P, DE.fibrationFinder(P, Object.assign({ timeMs: 5000 }, opts))]; };
// every solution reported must satisfy the problem as posed, constraints and denominators included
const allVerified = (P, r) => r.found.every(f => f.sols.every(v => DE.verify(P, v.map(DE.rParse)).ok));

{ // Gram Zeppi's quintic surface: positive rational solutions through a genus-1 fibre (quadratic in one coordinate)
  const [P, r] = run('a/(a^2+1) + b/(b^2+1) = c/(c^2+1)', 'Q', { positive: true });
  ok(r && r.applicable && r.status === 'infinite', 'Zeppi: infinite under positivity');
  ok(r.found[0].infinite && r.found[0].route === 'quartic' && r.found[0].strict > 0, 'Zeppi: a quartic-route fibre with a point of infinite order');
  ok(allVerified(P, r) && r.found[0].sols.every(v => v.every(x => DE.rParse(x).n > 0n)), 'Zeppi: solutions verified and positive');
  // his solution on the fibre c = 2 is a solution (the finder is free to use another fibre)
  ok(DE.verify(P, ['1171261/98318', '495045/176732', '2'].map(DE.rParse)).ok, 'Zeppi: the published point is a solution');
  const [P2, r2] = run('a/(a^2+1) + b/(b^2+1) = c/(c^2+1)', 'Q', {});
  ok(r2.status === 'infinite' && r2.found[0].model === 'Y^2 = X^3 - X^2 + 240X + 4092' && allVerified(P2, r2), 'Zeppi without constraints: the fibre a = 2 and its minimal model');
}
{ // Euler's quartic: planes through a line of the surface leave plane cubics
  const [P, r] = run('a^4 + b^4 = c^4 + d^4', 'Z', { positive: true, distinct: true });
  ok(r.status === 'infinite' && r.found[0].route === 'cubic' && r.found[0].base === 1, 'Euler quartic: cubic fibres after removing a line');
  ok(allVerified(P, r) && r.found[0].sols.length > 0, 'Euler quartic: solutions verified');
  ok(r.found.some(f => f.sols.some(v => v.slice().sort().join() === ['1584749', '2061283', '2219449', '555617'].join())), 'Euler quartic: finds 2219449^4 + 555617^4 = 2061283^4 + 1584749^4');
}
{ // sums of cubes over Q, with and without positivity
  const [P, r] = run('x^3 + y^3 + z^3 = 1', 'Q', { positive: true });
  ok(r.status === 'infinite' && allVerified(P, r), 'x^3+y^3+z^3=1 positive: infinite');
  const [, r2] = run('x^3 + y^3 + z^3 = -1', 'Q', { positive: true }, { timeMs: 1500 });
  ok(r2.applicable && r2.status !== 'infinite' && r2.found.every(f => !f.sols.length), 'x^3+y^3+z^3=-1 positive: no claim (there are no solutions)');
  ok(r2.status === 'unconstrained' && r2.found[0].free.length > 0, 'x^3+y^3+z^3=-1 positive: reports the family found without the constraints');
}
{ // not a case for the method, and it says why
  ok(run('x^3 + y^3 + z^3 = 1', 'Z', {})[1].why === 'integers', 'affine over Z: not used (Siegel)');
  ok(run('x^6 + y^6 + z^6 = a^6 + b^6 + c^6', 'Z', {})[1].why === 'dimension', 'Brudno sextic: dimension 4');
  ok(run('x^2 + y^2 + z^2 = 1', 'Q', {})[1] === null, 'a quadric: not this method');
  ok(run('x^3 + y^3 = z^3', 'Z', {})[1] === null, 'a curve: not this method');
}
{ // no fibration of the kind tried
  const [, r] = run('x^4 + y^4 + z^4 = w^4', 'Z', { nonzero: true });
  ok(r.applicable && r.status === 'nofibration' && !r.found.length, 'x^4+y^4+z^4=w^4: no plane pencil with genus-1 fibres');
}
{ // rational curves: singular cubic fibres, conic bundles
  const [P, r] = run('x*y*z = x + y + z + 1', 'Q', { positive: true });
  ok(r.status === 'infinite' && r.found[0].genus === 0 && r.found[0].family && allVerified(P, r), 'xyz = x+y+z+1: a rational fibre');
  const [P2, r2] = run('x^2*y^2 + y^2*z^2 + z^2*x^2 = 3*x*y*z', 'Q', { positive: true });
  ok(r2.status === 'infinite' && r2.found[0].route === 'conicbundle' && allVerified(P2, r2), 'a conic bundle');
}
{ // a threefold, cut by a hyperplane first
  const [P, r] = run('x^3 + y^3 + z^3 + w^3 = 1', 'Q', {});
  ok(r.status === 'infinite' && !!r.slice && allVerified(P, r), 'threefold: sliced, infinite');
  const [P2, r2] = run('x^3 + y^3 + z^3 = w^3 + v^3', 'Z', { positive: true, distinct: true });
  ok(r2.status === 'infinite' && allVerified(P2, r2) && r2.found[0].sols.every(v => new Set(v).size === 5 && v.every(x => BigInt(x) > 0n)), 'homogeneous threefold under positive, distinct');
}
{ // a homogeneous cubic surface over Z, gcd 1
  const [P, r] = run('x^3 + 2*y^3 + 3*z^3 = 4*w^3', 'Z', { nonzero: true, primitive: true });
  ok(r.status === 'infinite' && allVerified(P, r), 'x^3+2y^3+3z^3=4w^3: infinite, primitive');
}
{ // seeds steer the scan under constraints, and the time limit is honoured
  const t = Date.now(); const [P, r] = run('a/(a^2+1) + b/(b^2+1) = c/(c^2+1)', 'Q', { positive: true }, { seeds: [['22/3', '28/75', '2/3']], timeMs: 3000 });
  ok(r.status === 'infinite' && allVerified(P, r) && Date.now() - t < 6000, 'seeded scan within the time limit');
}
{ // Dot, 2026-12-10: every plane section of y^2 = (x+z+1)^3 is rational; the screen's candidates must not be counted as genus 1
  const [P, r] = run('y^2 = (x+z+1)^3', 'Q', { positive: true });
  ok(r.status === 'infinite' && allVerified(P, r) && r.nEll > 0 && r.stats.fibres > 0 && r.stats.genus1 === 0 && r.found.every(f => !f.infinite), 'y^2=(x+z+1)^3: no genus-1 section confirmed, infinite through a rational section');
}
// ---- the independent audit of 2026-12-10 (tests/fibration_audit/ holds its own regressions; run-regressions.py there) ----
{ // EF-07: under Nonnegative a coordinate that is 0 on the whole plane is allowed; the others must be positive
  const [P, r] = run('y^2*z - x^3 + x*z^2 - z^3 + w^3 = 0', 'Z', { nonneg: true, primitive: true });
  const f = r.found[0];
  ok(r.status === 'infinite' && allVerified(P, r) && f.infinite && f.strict > 0, 'boundary fibre w = 0 under Nonnegative: infinite');
  ok(f.zeroVars && f.zeroVars.join() === 'w' && f.sols.every(v => v[0] === '0'), 'boundary fibre: w is recorded as identically 0');
  const [P2, r2] = run('y^2*z - x^3 + x*z^2 - z^3 + w^3 = 0', 'Z', { positive: true, primitive: true });
  ok(r2.status === 'infinite' && allVerified(P2, r2) && !r2.found[0].zeroVars && r2.found[0].sols.every(v => v.every(x => BigInt(x) > 0n)), 'the same surface under Positive: no zero coordinate accepted');
  const [P3, r3] = run('y^2*z - x^3 + x*z^2 - z^3 + w^3 = 0', 'Z', { nonneg: true, nonzero: true, primitive: true });
  ok(r3.status === 'infinite' && allVerified(P3, r3) && r3.found[0].sols.every(v => v.every(x => BigInt(x) > 0n)), 'Nonnegative with Nonzero: no zero coordinate accepted');
}
{ // EF-02: a rational fibre with infinitely many excluded and infinitely many admissible primitive points; the verdict is right
  const [P, r] = run('(x^2*w - y*z^2)/(z - 1) = 0', 'Z', { positive: true });
  ok(r.status === 'infinite' && allVerified(P, r) && r.found[0].strict > 0, 'nonhomogeneous denominator: infinite, every solution verified');
  ok(!DE.verify(P, ['2', '1', '2', '1'].map(DE.rParse)).ok && DE.verify(P, ['18', '9', '2', '27'].map(DE.rParse)).ok, 'excluded (2m, m, 2m^3, 1) and admissible (18a, 9a, 2a^3, 27)');
}
{ // EF-06: every coordinate change in the smoothness certificate is invertible; a smooth cubic that used to stay unknown
  const F = DE.buildProblem(['x^3 - 3*x^2*y + 3*y^3 + 9*x*y*z - 9*y^2*z - 3*z^3 = 0'], { domain: 'Z', constraints: {} }).eqs[0].terms;
  ok(DE.smoothCheck(F, 3, 5000).smooth === true, 'smoothCheck certifies x^3-3x^2y+3y^3+9xyz-9y^2z-3z^3');
  const sing = s => DE.smoothCheck(DE.buildProblem([s], { domain: 'Z', constraints: {} }).eqs[0].terms, 3, 3000).smooth;
  ok(sing('z*(x^2 + y^2 + z^2) = 0') !== true && sing('y*(x^2 + y^2 - 2*z^2) = 0') !== true, 'cubics singular only over a quadratic field are not certified smooth');
}
{ // EF-05: the counts say what was tested; "torsion" needs every found point tested
  const [, r] = run('x^3 + y^3 + z^3 = 1', 'Q', {});
  ok(['fibres', 'genus1', 'withPoint', 'torsionOnly', 'uncertified', 'rational', 'genus0', 'unknown', 'errors', 'other'].every(k => typeof r.stats[k] === 'number'), 'stats carry separate counts');
  ok(r.stats.genus1 + r.stats.genus0 + r.stats.unknown + r.stats.errors + r.stats.other === r.stats.fibres, 'every examined plane is counted once');
}
console.log(fails ? `${fails} FAILED` : 'ALL OK (fibrations)'); process.exit(fails ? 1 : 0);
