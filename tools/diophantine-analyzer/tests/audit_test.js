// Regressions from Dot's 250-case audit (2026-12-09).   node tests/audit_test.js
//  1. (x^7-1)/(x-1) = y^5-1 stalled the browser in the projective smoothness check of the degree-7 cleared curve.
//     Now: a denominator that still divides the cleared equation is divided out (the exclusion stays); smoothCheck
//     looks for small singular points first, decides coprimality of the two resultants modulo large primes (no
//     coefficient growth), and has a time budget ("smoothness not checked" instead of a stall).
//  2. Pell slices: x^3 y^2 = z^2 - 6 has infinitely many solutions on the slice x = 19.
//  3. Known large sums of three cubes are exact.
const DE = require('../src/engine.js')();
let fails = 0; const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } };
const timed = f => { const t = Date.now(); const r = f(); return [r, Date.now() - t]; };
{ // 1a. the original input: the factor x - 1 is divided out, x = 1 stays excluded
  const [P, ms] = timed(() => DE.buildProblem(['(x^7-1)/(x-1)=y^5-1'], { domain: 'Z' }));
  ok(P.ok && P.eqs[0].deg === 6 && P.exclusions.length === 1, 'the factor x - 1 is divided out and the exclusion kept');
  ok(P.steps.some(s => /divided it out/.test(s)), 'the division is a visible step');
  ok(!DE.verify(P, [DE.R(1n), DE.R(1n)]).ok, 'x = 1 is still excluded');
  const [c, ms2] = timed(() => DE.classify(P)); ok(ms + ms2 < 2000, `classification of the original input took ${ms + ms2} ms`);
  ok(c.fam.length > 0, 'the original input is classified');
}
{ // 1b. the expanded form with no exclusion: degree 7, singular at [0 : 1 : 0], no stall, no smoothness claim
  const P = DE.buildProblem(['x^7-1=(y^5-1)*(x-1)'], { domain: 'Z' }); ok(P.eqs[0].deg === 7 && !P.exclusions.length, 'expanded form keeps degree 7');
  const [c, ms] = timed(() => DE.classify(P)); ok(ms < 3000, `classification of the expanded form took ${ms} ms`);
  const pc = c.fam.find(f => f.id === 'planecurve'); ok(pc && pc.data.smooth === false && pc.status !== 'finite', 'expanded form: singular, no finiteness badge from a smooth genus');
  const cf = DE.curveForm(P); const sm = DE.smoothCheck(cf.F, 7); ok(sm.smooth === false && sm.point.join() === '0,1,0', 'singular point [0 : 1 : 0] found by the cheap check');
}
{ // 1c. a forced timeout is reported as "not checked", never as smooth or singular
  const P = DE.buildProblem(['x^7+x^3*y^2+y^7+3*x*y=5'], { domain: 'Z' }); const cf = DE.curveForm(P);
  const sm = DE.smoothCheck(cf.F, 7, -1); ok(sm.smooth === null && sm.timedOut === true, 'forced timeout gives smooth: null, timedOut');
  ok(DE.smoothCheck(cf.F, 7).smooth === true, 'the same curve is proved smooth within the budget');
}
{ // 1d. smooth and singular curves of degree 3 to 7 still come out right (singular points away from the small ones too)
  for (const [eq, want] of [['y^2=x^3-5', true], ['y^2=x^3-3*x+2', false], ['x^4+y^4=17', true], ['x^5+y^5=1+x^2*y^2', true], ['(x-2)^2*(x^5+1)+(y-3)^2*(y^5+7)=0', false], ['x^7+y^7=1+x^2*y^2', true], ['(x^2-2)^2*(x^3+1)+(y^2-3)^2*(y^3+7)=0', null]]) {
    const P = DE.buildProblem([eq], { domain: 'Z' }); const cf = DE.curveForm(P); const [sm, ms] = timed(() => DE.smoothCheck(cf.F, cf.d));
    ok(sm.smooth === want && ms < 3000, `${eq}: smooth = ${sm.smooth} (want ${want}), ${ms} ms`); }
}
{ // a denominator that does not divide the equation is left alone; one that divides twice is divided twice
  const P1 = DE.buildProblem(['(x^2+1)/(x-1)=y'], { domain: 'Z' }); ok(P1.eqs[0].deg === 2 && !P1.steps.some(s => /divided it out/.test(s)), 'no division when the denominator is not a factor');
  const P2 = DE.buildProblem(['(x-1)^2*(x+y)/(x-1)=(x-1)*y^2'], { domain: 'Z' }); ok(P2.ok && P2.exclusions.length === 1 && !DE.verify(P2, [DE.R(1n), DE.R(5n)]).ok, 'divided problem keeps x = 1 excluded');
  ok(DE.verify(P2, [DE.R(0n), DE.R(0n)]).ok && DE.verify(P2, [DE.R(2n), DE.R(2n)]).ok && !DE.verify(P2, [DE.R(2n), DE.R(3n)]).ok, 'divided problem has the same solutions: x + y = y^2 with x != 1');
}
{ // 2. Pell slices
  const P = DE.buildProblem(['x^3*y^2=z^2-6'], { domain: 'Z', constraints: {} }); const f = DE.familyFinder(P, { seeds: [], timeMs: 6000 });
  ok(f && f.method === 'pell' && f.slice && f.subs[0].k === 19n, 'x^3 y^2 = z^2 - 6: the slice x = 19');
  ok(f && f.sample.length >= 3 && f.sample.every(v => DE.verify(P, v.map(x => DE.R(BigInt(x)))).ok), 'members of the slice family verify in the original equation');
  ok(f && f.sample.some(v => v.join() === '19,-755031379,-62531004125' || v.join() === '19,755031379,62531004125'), 'the published seed (19, 755031379, 62531004125) is on the family');
  const P2 = DE.buildProblem(['x^3*y^2=z^2-6'], { domain: 'Z', constraints: { positive: true } }); const f2 = DE.familyFinder(P2, { seeds: [], timeMs: 6000 });
  ok(!f2 || f2.sample.every(v => v.every(x => BigInt(x) > 0n)), 'under Positive every listed member is positive');
}
{ // 3. sums of three cubes
  for (const r of DE.KNOWN.threecubes.reps) ok(r.x.reduce((s, x) => s + BigInt(x) ** 3n, 0n) === BigInt(r.k), `three cubes for ${r.k}`);
  ok([30, 52, 75, 84, 165, 579, 795, 906].every(k => DE.KNOWN.threecubes.reps.some(r => r.k === k)), 'the large witnesses are listed');
}
console.log(fails ? `audit_test: ${fails} failure(s)` : 'audit_test: all passed');
process.exit(fails ? 1 : 0);
