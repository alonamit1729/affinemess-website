// node cubic_test.js <path to engine.js>: smoothness, Weierstrass models, torsion, orders and rank estimates for plane cubics
// Expected curves checked against the LMFDB: 1638.b2 (rank 1), 27.a (Z/3), 9747.d1 (rank 2), 389.a1 (rank 2), 5077.a1 (rank 3).
const path = require('path');
const E = require(path.resolve(process.argv[2]))();
let fails = 0; const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const rep = (s, d = 'Q') => E.cubicReport(E.buildProblem([s], { domain: d }));
const sm = s => { const P = E.buildProblem([s]); const cf = E.curveForm(P); return E.smoothCheck(cf.F, cf.d).smooth; };
ok(sm('x^3-y^3+3xy=13') === true, 'x^3-y^3+3xy=13 smooth');
ok(sm('x^3-y^3-3xy=1') !== true, 'x^3-y^3-3xy=1 not proved smooth (it factors; the singular points are not rational)');
ok(sm('x^3+y^3=3xy') === false, 'folium singular');
ok(sm('x^4+y^4=17') === true, 'x^4+y^4=17 smooth (genus 3)');
ok(sm('y^2=x^4+1') === false, 'y^2 = x^4 + 1: singular at infinity');
let r = rep('x^3-y^3+3xy=13');
ok(r.min.a.join(',') === '1,-1,0,174,-964', 'minimal model 1638.b2: ' + r.min.a);
ok(r.tors.struct === 'trivial', 'torsion trivial');
const p21 = r.points.find(q => q.user && q.user.join(',') === '2,1');
ok(p21 && p21.order === 0 && p21.min.join(',') === '19,85', '(2,1) has infinite order and maps to (19,85)');
ok(r.rankEst === 1 && r.rankLB === 1, 'rank estimate 1');
ok(Math.abs(r.heights[0] * 2 / 3 - 0.36138) < 0.01, 'canonical height ~0.36138: ' + r.heights[0] * 2 / 3);
ok(r.gens.some(g => g.how === '3P' || g.how === '-3P'), 'group-law combinations');
r = rep('x^3+y^3+z^3=0', 'Z');
ok(r.min.a.join(',') === '0,0,1,0,-7' && r.tors.struct === 'Z/3' && r.rankEst === 0, 'Fermat cubic: 27a1, Z/3, no point of infinite order');
r = rep('x^3+y^3=19');
ok(r.min.a.join(',') === '0,0,1,0,-2437' && r.rankEst === 2 && Math.abs(r.regulator * 4 / 9 - 0.79940) < 0.02, 'x^3+y^3=19: rank 2, regulator ' + r.regulator * 4 / 9);
r = rep('y^2+y=x^3+x^2-2x'); ok(r.rankEst === 2, '389a1 rank estimate 2');
r = rep('y^2+y=x^3-7x+6'); ok(r.rankEst === 3 && Math.abs(r.regulator * 8 / 27 - 0.41714) < 0.02, '5077a1 rank estimate 3, regulator ' + r.regulator * 8 / 27);
ok(r.mapTex.join() === 'X = x,Y = y', 'already Weierstrass: identity map ' + r.mapTex);
r = rep('x^3-2y^3=xy+5'); ok(!r.O.flex && r.min.a.join(',') === '1,0,0,-45,-685', 'non-flex origin: Weierstrass model ' + r.min.a);
r = rep('3x^3+4y^3+5z^3=0', 'Z'); ok(r.noPoint, 'Selmer: no rational point found');
r = rep('x^3+y^3+1=5xy'); ok(r.tors.struct === 'Z/6' && r.rankEst === 0, 'x^3+y^3+1=5xy: torsion Z/6');
r = rep('x^3-y^3+3xy=13'); ok(r.mapTex[0] === 'X = \\frac{-2x + 2y + 40}{x - y + 1}', 'map ' + r.mapTex[0]);
// integer points by slicing along the single real asymptote, cross-checked by brute force
const sl = s => E.cubicSlices(E.buildProblem([s], { domain: 'Z' }));
let c = sl('x^3-y^3+3xy=13'); ok(c && c.solutions.map(v => v.join(',')).sort().join(' ') === '-1,-2 2,1', 'x^3-y^3+3xy=13: exactly (2,1), (-1,-2)');
c = sl('x^3+y^3=1729'); ok(c && c.solutions.length === 4, 'taxicab 1729: four solutions');
ok(sl('x^3+y^3+3xy=1') === null, 'x^3+y^3+3xy=1 has a line component: not applicable');
ok(sl('y^2=x^3+17') === null && sl('x^3-2y^3=5') === null, 'not applicable: Mordell, irrational asymptote');
{ let seed = 7; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % (2 * k + 1) - k; }; let tried = 0, bad = 0;
  for (let it = 0; it < 400 && tried < 60; it++) {
    const cs = [rnd(3), rnd(3), rnd(3), rnd(3), rnd(4), rnd(4), rnd(4), rnd(5), rnd(5), rnd(30)];
    const mons = ['x^3', 'x^2*y', 'x*y^2', 'y^3', 'x^2', 'x*y', 'y^2', 'x', 'y', '1'];
    const src = cs.map((k, i) => `(${k})*${mons[i]}`).join('+') + '=0'; const P = E.buildProblem([src], { domain: 'Z' }); if (!P.ok || P.eqs[0].deg !== 3) continue;
    const r = E.cubicSlices(P); if (!r || !r.solutions) continue; tried++;
    const got = new Set(r.solutions.map(v => v.join(','))); const eq = P.eqs[0]; const ix = E.usedVars(eq);
    if (ix.length !== 2 || P.vars.length !== 2) continue;
    for (let x = -60; x <= 60; x++) for (let y = -60; y <= 60; y++) if (E.evalTermsInt(eq.terms, [BigInt(x), BigInt(y)]) === 0n && !got.has(x + ',' + y)) { bad++; console.log('  missing', src, x, y); }
  }
  ok(tried >= 20 && bad === 0, `slices vs brute force on ${tried} random cubics`); }
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
