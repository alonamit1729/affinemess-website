// node tests/free_var_test.js [src/engine.js] : variables that cancel or occur only in a denominator (reduceProblem,
// liftTuple), identities, and the reader of typed solutions (parseAssignment). Alon, 2026-12-30, after a review by ChatGPT:
// x + y = y + 2 with gcd 1 was answered "no solutions", because y was forgotten once it cancelled.
const path = require('path');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, m) => { if (!c || process.env.V) console.log((c ? 'ok   ' : 'FAIL ') + m); if (!c) fails++; };
const B = (s, cons, d) => E.buildProblem(Array.isArray(s) ? s : [s], { constraints: cons || {}, domain: d || 'Z' });
const rt = v => v.map(x => E.rParse(String(x)));
const lift = (s, t, cons, d) => { const P = B(s, cons, d), Rp = E.reduceProblem(P); return Object.assign(E.liftTuple(Rp, rt(t)), { P, Rp }); };

// 1. a cancelled variable stays a coordinate
{ const P = B('x+y=y+2');
  ok(P.ok && P.vars.join() === 'x,y' && P.cancelled.join() === 'y', 'x + y = y + 2 keeps y as an unknown');
  ok(P.steps.some(s => /cancels/.test(s)), 'and says so in the steps');
  const Rp = E.reduceProblem(P);
  ok(Rp && Rp.vars.join() === 'x' && Rp.lifted.names.join() === 'y' && Rp.eqs[0].terms.length === 2, 'reduced to x = 2 with y free');
  ok(E.eqKey(Rp) !== E.eqKey(B('x=2')), 'the key of the reduced problem differs from that of x = 2 alone'); }
ok(E.reduceProblem(B('x^2+y^2=5')) === null, 'no free variable: nothing to reduce');
ok(E.reduceProblem(B('x*y=y*x')) === null && B('x*y=y*x').vars.join() === 'x,y' && B('x*y=y*x').eqs.every(e => !e.terms.length), 'x*y = y*x: an identity in x and y (every variable free)');
{ const P = B('x=x'); ok(P.ok && P.vars.join() === 'x' && !P.eqs[0].terms.length, 'x = x is an identity in x, not an empty problem'); }
{ const P = B('x+1+y=x+y'); ok(P.ok && P.vars.length === 2 && P.eqs[0].deg === 0, 'x + 1 + y = x + y: a contradiction, with both unknowns kept'); }
{ const P = B(['x+w=x+w', 'y^2=x^3-2']); ok(P.eqs.length === 1 && P.vars.join() === 'w,x,y' && P.steps.some(s => /0 = 0/.test(s)), 'an identity next to a real equation is dropped, its variable kept'); }
{ const P = B('(y^2-x^3+2)/z=0'), Rp = E.reduceProblem(P); ok(Rp.lifted.names.join() === 'z' && !Rp.lifted.cancelled.length && Rp.lifted.exFree.length === 1 && !Rp.exclusions.length, 'a denominator-only variable is free, and its denominator goes to the lift'); }
{ const P = B('x+y=y+2', { primitive: true }), Rp = E.reduceProblem(P); ok(Rp.constraints.primitive === false && P.constraints.primitive === true, 'gcd = 1 is not applied to the reduced tuple'); }

// 2. the lift of a reduced solution
{ const r = lift('x+y=y+2', [2], { primitive: true });
  ok(r.kind === 'infinite' && r.g === '2' && r.witnesses.every(w => BigInt(w[1]) % 2n !== 0n) && r.witnesses.length === 3, 'x = 2, gcd 1: infinitely many y, all odd'); }
{ const r = lift('x+y=y', [0], { primitive: true });
  ok(r.kind === 'finite' && r.witnesses.map(w => w.join()).sort().join(' ') === '0,-1 0,1', 'x = 0, gcd 1: exactly y = 1 and y = -1'); }
{ const r = lift('x+y=y', [0], { primitive: true, positive: true }); ok(r.kind === 'none', 'x = 0 is not positive: nothing'); }
{ const r = lift('x+y=y', [0], {}); ok(r.kind === 'infinite', 'x = 0 without gcd: any y'); }
{ const r = lift('x+y+z=y+z', [0], { primitive: true }); ok(r.kind === 'infinite' && r.witnesses.every(w => E.verify(r.P, rt(w)).ok), 'x = 0 with two free variables and gcd 1: infinitely many coprime pairs'); }
{ const r = lift('x^3+y^3+z=z+9', [1, 2], {}); ok(r.kind === 'infinite' && r.witnesses[0].join() === '1,2,1', '(1, 2) extends by any z'); }
{ const r = lift('x^3+y^3+z=z+9', [1, 2], { distinct: true }); ok(r.kind === 'infinite' && r.witnesses.every(w => !['1', '2'].includes(w[2])), 'distinct: z avoids 1 and 2'); }
{ const r = lift('x^3+y^3+z=z+9', [1, 3], {}); ok(r.kind === 'none' && r.why === 'reduced', 'a tuple that does not solve the reduced equation lifts to nothing'); }
{ const r = lift('(x^2-4)/(z*(x-2))=0', [2], {}); ok(r.kind === 'none' && r.why === 'denominator', 'x = 2 makes the denominator z(x - 2) vanish for every z'); }
{ const r = lift('(x^2-4)/(z*(x-2))=0', [-2], {}); ok(r.kind === 'infinite' && r.witnesses.every(w => w[1] !== '0'), 'x = -2 extends by any nonzero z'); }
{ const r = lift('(x^3-y^3+3*x*y-13)/(z-x)=0', [2, 1], {}); ok(r.kind === 'infinite' && r.witnesses.every(w => w[2] !== '2'), 'denominator z - x: z avoids x'); }
{ const r = lift('x^2+y^2+z=z+8', [2, 2], { primitive: true }); ok(r.kind === 'infinite' && r.witnesses.every(w => BigInt(w[2]) % 2n !== 0n), '(2, 2) with gcd 1: z odd'); }
{ const r = lift('(x-6)/((y-1)*(y+1)*(y-5)*(y+5)*(y-7)*(y+7))=0', [6], { primitive: true }); ok(r.kind === 'infinite' && r.witnesses.length === 3 && r.witnesses.every(w => E.verify(r.P, rt(w)).ok), 'x = 6, gcd 1, small coprime values excluded: witnesses are still found'); }
{ const r = lift('x+y=y+1/2', ['1/2'], {}, 'Q'); ok(r.kind === 'infinite', 'over Q: x = 1/2, any y'); }
{ const r = lift('x+y=y+2', [2], { primitive: true }, 'Q'); ok(r.kind === 'infinite' && r.witnesses[0].join() === '2,1', 'over Q gcd = 1 does not apply'); }
// every witness satisfies the full problem, exactly
for (const [s, t, cons] of [['x+y=y+2', [2], { primitive: true }], ['y^2+z=x^3-2+z', [3, -5], { nonzero: true }], ['x^2+z=2*y^2+1+z', [17, 12], { positive: true, primitive: true, distinct: true }], ['x+y+z=y+z+2', [2], { primitive: true }]]) {
  const r = lift(s, t, cons); ok(r.witnesses.length > 0 && r.witnesses.every(w => E.verify(r.P, rt(w)).ok), `witnesses of ${s} at (${t}) satisfy the equation as entered and its constraints`); }

// 3. variables in exponents: a cancelled variable is refused, not dropped
{ const P = B('2^x+y=y+8'); ok(!P.ok && !P.expo && P.scope && /y cancels/.test(P.error), '2^x + y = y + 8 is refused with a reason'); }
{ const P = B('2^x=8'); ok(!!P.expo, '2^x = 8 is still analyzed'); }

// 4. typed solutions: every token must be read, nothing guessed
const P2 = B('x+y=5');
const read = s => { try { return E.parseAssignment(P2, s).map(E.rstr).join(); } catch (e) { return 'ERR ' + e.message; } };
ok(read('(x,y)=(2,3)') === '2,3', 'the labelled tuple (x,y)=(2,3) is read');
ok(read('(2, 3)') === '2,3' && read('2 3') === '2,3' && read('[2,3]') === '2,3', 'plain tuples are read');
ok(read('x=2, y=3') === '2,3' && read('y=3; x=2') === '2,3' && read('x = 2 y = 3') === '2,3', 'named assignments are read, in any order');
ok(read('x=-2, y=7') === '-2,7' && read('x=−2, y=7') === '-2,7' && read('x=1/2, y=9/2') === '1/2,9/2', 'signs and fractions are read');
ok(/^ERR/.test(read('x=2^2, y=3')), 'an expression is rejected (x=2^2 was read as 2)');
ok(/^ERR/.test(read('x=2e5, y=3')), 'scientific notation is rejected');
ok(/^ERR duplicate/.test(read('x=1, x=2, y=3')), 'a duplicate variable is reported');
ok(/^ERR unexpected/.test(read('x=2, y=3, z=50')), 'an unexpected variable is reported');
ok(/^ERR/.test(read('x=2')) && /^ERR/.test(read('2')) && /^ERR/.test(read('2,3,4')), 'too few or too many values are rejected');
ok(/^ERR/.test(read('x=2, y=3 or so')), 'trailing text is rejected');
ok(E.parseAssignment(P2, { x: '2', y: '3' }).map(E.rstr).join() === '2,3' && E.parseAssignment(P2, ['2', '3']).map(E.rstr).join() === '2,3', 'objects and arrays still work');
{ const P3 = B('x_1+x_2=5'); let r; try { r = E.parseAssignment(P3, 'x_1=2, x_2=3').map(E.rstr).join(); } catch (e) { r = 'ERR ' + e.message; } ok(r === '2,3', 'indexed variables are read: ' + r); }

console.log(fails ? `${fails} FAILED` : 'ALL OK'); process.exit(fails ? 1 : 0);
