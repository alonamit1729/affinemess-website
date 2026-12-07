// Proof rules (engine: ruleFind, ruleVerify, ruleSolve, binomialSystem). node tests/rules_test.js
// The triangle-area rule must fire on the non-congruent cases (in any disguise), never on congruent d (negative controls),
// its certificates must pass the independent verifier and fail it when tampered with, and the solved families must match
// brute force on a box.
const DE = require('../src/engine.js')();
let fails = 0; const check = (ok, what) => { if (!ok) { fails++; console.log('FAIL', what); } };
const P = (eqs, d = 'Z', c = {}) => DE.buildProblem(eqs, { domain: d, constraints: c });
const fires = (eqs, d = 'Z') => DE.ruleFind(P(eqs, d));
// 1. it fires, with the expected class d and forced variables
for (const [eqs, d, dd, zero] of [
  [['x^2 + y^2 = z^2', 'x^2 - y^2 = w^2'], 'Z', '1', 'y'],
  [['5x^2 - y^2 - 2z^2 - 3w^2 = 0', '3x^2 + 7y^2 - 5z^2 + 2w^2 = 0'], 'Z', '1', 'y'], // Dot's example 1: hidden by row operations
  [['x^2 + y^2 = 2z^2', 'x^2 - y^2 = w^2'], 'Z', '2', 'w'],                             // Dot's example 2: another progression
  [['z^2 - x^2 = y^2', 'w^2 + y^2 = x^2'], 'Z', '1', 'y'],                               // renamed and rearranged
  [['x^2 + 11y^2 = z^2', 'x^2 - 11y^2 = w^2'], 'Q', '11', 'y'],                         // Tunnell: 11 is not congruent
  [['4x^2 + 3y^2 = z^2', '4x^2 - 3y^2 = w^2'], 'Z', '3', 'y'],
  [['x^2 + y^2 = z^2', 'x*y = 2*w^2'], 'Z', '1', 'w'],                                  // square area
  [['y^2 = x^3 - x'], 'Q', '1', 'y'], [['y^2 = 4x^3 - 4x'], 'Q', '1', 'y'], [['y^2 = x^3 - 9x'], 'Z', '3', 'y'],
  [['y^2 = x^4 + 1'], 'Z', '2', 'x'], [['x^4 + y^4 = z^2'], 'Z', '2', 'x,y'], [['x^4 - y^4 = z^2'], 'Z', '1', 'x,y,z'],
  [['x^4 + 4y^4 = z^2'], 'Z', '1', 'x,y'], [['y^2 = x^4 - 1'], 'Q', '1', 'x,y'],
]) { const cs = fires(eqs, d); const c = cs[0]; check(c && c.d === dd && c.zero_one_of.join() === zero, `fires on ${eqs.join(' ; ')}: got ${c ? c.d + ' / ' + c.zero_one_of : 'nothing'}`);
  if (c) check(DE.ruleVerify(P(eqs, d), c).ok, `verifier accepts ${eqs.join(' ; ')}`); }
// 2. negative controls: congruent d (5, 6, 7, 34), the Euler brick, a congruent curve
for (const [eqs, d] of [[['x^2 + 5y^2 = z^2', 'x^2 - 5y^2 = w^2'], 'Z'], [['x^2 + 6y^2 = z^2', 'x^2 - 6y^2 = w^2'], 'Z'], [['x^2 + 7y^2 = z^2', 'x^2 - 7y^2 = w^2'], 'Q'],
  [['x^2 + 34y^2 = z^2', 'x^2 - 34y^2 = w^2'], 'Q'], [['x^2 + y^2 = a^2', 'y^2 + z^2 = b^2', 'x^2 + z^2 = c^2'], 'Z'], [['y^2 = x^3 - 25x'], 'Q'], [['y^2 = x^3 - 36x'], 'Q'],
  [['x^2 + y^2 = z^2', 'x*y = 12*w^2'], 'Z'], [['x^4 + 9y^4 = z^2'], 'Z']])
  check(!fires(eqs, d).length, `must not fire on ${eqs.join(' ; ')}`);
// witnesses for the controls really are solutions (the rule would be wrong to fire)
check(DE.verify(P(['x^2 + 5y^2 = z^2', 'x^2 - 5y^2 = w^2']), ['31', '41', '12', '49'].map(DE.rParse)).ok, 'd = 5 witness (w, x, y, z) = (31, 41, 12, 49)');
check(DE.verify(P(['x^2 + 6y^2 = z^2', 'x^2 - 6y^2 = w^2']), ['1', '5', '2', '7'].map(DE.rParse)).ok, 'd = 6 witness (1, 5, 2, 7)');
// 3. tampering: every field the verifier depends on
{ const Q = P(['5x^2 - y^2 - 2z^2 - 3w^2 = 0', '3x^2 + 7y^2 - 5z^2 + 2w^2 = 0']); const c = DE.ruleFind(Q)[0];
  const bad = [c => { c.d = '5'; c.r = '1'; c.delta = '5'; }, c => { c.pyth[0] = [{ c: '1', e: [0, 0, 0, 0] }]; }, c => { c.area = c.area.map(() => []); }, c => { c.q = [{ c: '1', e: [0, 0, 1, 1] }]; },
    c => { c.zero_one_of = ['x']; }, c => { c.delta = '2'; }, c => { c.a = [{ c: '1', e: [1, 0, 0, 0] }]; }];
  bad.forEach((f, i) => { const t = JSON.parse(JSON.stringify(c)); f(t); check(!DE.ruleVerify(Q, t).ok, `tampered certificate ${i} rejected`); }); }
// 4. solving after the zero, against brute force on a box (|v| <= B), with constraints
const cons = [{}, { nonneg: true }, { positive: true }, { distinct: true }, { primitive: true }];
const brute = (Q, B) => { const n = Q.vars.length, out = []; const v = new Array(n).fill(-B); for (;;) { if (DE.verify(Q, v.map(x => DE.R(BigInt(x)))).ok) out.push(v.join()); let i = 0; while (i < n && v[i] === B) { v[i] = -B; i++; } if (i === n) break; v[i]++; } return out; };
const famIn = (Q, res, B) => { // every brute-force point lies in a listed family (or the finite list) and vice versa within the box
  const pts = new Set((res.finite || []).map(v => v.join())); for (const it of res.infinite) { const np = it.fam.params.length; const T = B;
    const rec = (q, us) => { if (q === np) { for (const pt of it.pats) { const vals = DE.famMember(it.fam, us.map((u, k) => DE.R((pt.ps >> k & 1 ? -1n : 1n) * BigInt(u))), pt.sg); if (vals.every(x => Math.abs(Number(x)) <= B) && DE.verify(Q, vals.map(DE.rParse)).ok) pts.add(vals.join()); } return; }
      for (let u = 1; u <= T; u++) rec(q + 1, [...us, u]); };
    rec(0, []); }
  return pts; };
for (const eqs of [['x^2 + y^2 = z^2', 'x^2 - y^2 = w^2'], ['5x^2 - y^2 - 2z^2 - 3w^2 = 0', '3x^2 + 7y^2 - 5z^2 + 2w^2 = 0'], ['x^2 + y^2 = 2z^2', 'x^2 - y^2 = w^2'], ['x^2 + y^2 = z^2', 'x*y = 2*w^2'], ['x^4 + y^4 = z^2'], ['x^4 - y^4 = z^2'], ['y^2 = x^4 + 1'], ['x^2 = z^2', 'x^2 = w^2'], ['x^2 = 4z^2', 'x^2 = 9w^2']])
  for (const c of cons) { const Q = P(eqs, 'Z', c); const cs = DE.ruleFind(Q); let res = null;
    if (cs.length) { const s = DE.ruleSolve(Q, cs[0]); if (!s.solved) { check(false, `not solved: ${eqs} ${JSON.stringify(c)}`); continue; } res = s.verdict === 'none' && !s.constrained ? { infinite: [], finite: [] } : s.constrained; }
    else { const b = DE.binomialSystem(Q); if (!b) { check(false, `no rule and not binomial: ${eqs}`); continue; } res = b.constrained; }
    const B = eqs.some(e => e.includes('^4')) ? 4 : 6; const want = new Set(brute(Q, B)); const got = famIn(Q, res, B);
    // the zero tuple and finite members come from res.finite; families with a parameter set to 0 are listed as sub-families
    const miss = [...want].filter(x => !got.has(x)), extra = [...got].filter(x => !want.has(x));
    check(!miss.length && !extra.length, `${eqs.join(' ; ')} ${JSON.stringify(c)}: missing ${miss.slice(0, 3)} extra ${extra.slice(0, 3)}`); }
console.log(fails ? `${fails} FAILED` : 'rules_test: all passed'); process.exit(fails ? 1 : 0);
