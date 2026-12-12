// Descents on genus-1 covers, the automatic rank of an elliptic curve, and the congruent number rank, on the page
// (site build served on :8765): node tests/covers_ui_test.js [url]
// Cohen, Number Theory I, Ch. 6: Fermat quartics (6.6), diagonal cubics (6.4), a x^4 + b y^4 = c z^2 (6.5).
const { chromium } = require('playwright');
const URL0 = process.argv[2] || 'http://localhost:8765/diophantine-analyzer.html';
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1300, height: 900 } }); let fail = 0, n = 0; const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, String(info).slice(0, 400)); } };
  await pg.goto(URL0); await pg.waitForFunction(() => window.__dio);
  const load = async (eq, d = 'Z', cons = []) => { await pg.evaluate(([e, dd, c]) => window.__dio.load(e.split(' ; '), dd, c), [eq, d, cons]); const t0 = Date.now(); for (;;) { await pg.waitForTimeout(300); const st = await pg.evaluate(() => window.__dio.state()); if ((!st.busy && !/^(Searching|Solving|Analyzing)/.test(st.t || '')) || Date.now() - t0 > 120000) return st; } };
  const text = sel => pg.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
  const J = st => JSON.stringify(Object.assign({}, st, { sols: (st.sols || []).slice(0, 3) })).slice(0, 400);
  const has = (st, v) => st.sols.some(s => s.join() === v.join());
  // [equation, domain, constraints, cv result, verdict b, basis, text the verdict must match, a solution that must be listed, words under How it was obtained]
  const cases = [
    ['x^4 + y^4 = 3z^2', 'Z', [], 'local', 'complete', 'verified', /only the zero solution/, ['0', '0', '0'], []],
    ['x^4 + y^4 = 17z^2', 'Z', ['positive'], 'infinite', 'complete', 'verified', /^Infinitely many/, ['2', '13', '41'], ['2-descent']],
    ['x^4 + y^4 = 1513z^2', 'Z', ['positive'], 'none', 'none', 'verified', /./, null, ['2-descent']],
    ['x^4 - y^4 = 17z^2', 'Z', ['positive'], 'finite', 'none', 'verified', /./, null, []],
    ['x^4 - 2y^4 = z^2', 'Z', ['positive', 'primitive'], 'infinite', 'complete', 'verified', /^Infinitely many/, ['3', '2', '7'], []],
    ['x^4 + y^4 = 146', 'Q', [], 'none', 'none', 'verified', /./, null, ['rank 0']],
    ['x^4 + y^4 = 2642', 'Q', [], 'none', 'none', 'verified', /./, null, ['Bremner']],
    ['x^4 + y^4 = 4481', 'Q', [], 'none', 'none', 'cited', /./, null, ['Bremner']],
    ['x^3 + 55y^3 + 66z^3 = 0', 'Z', [], 'none', 'complete', 'verified', /only the zero solution/, ['0', '0', '0'], ['3-descent']],
    ['3x^3 + 4y^3 + 5z^3 = 0', 'Z', [], 'none', 'complete', 'verified', /only the zero solution/, ['0', '0', '0'], []],
    ['x^3 + 17y^3 + 41z^3 = 0', 'Z', ['nonzero'], 'infinite', 'complete', 'verified', /^Infinitely many/, null, []],
  ];
  for (const [eq, d, cons, res, bb, basis, re, sol, words] of cases) { const st = await load(eq, d, cons);
    check(`${eq}: state`, st.cv === 'done' && st.cvResult === res && st.b === bb && st.basis === basis && re.test(st.t || ''), J(st));
    if (sol) check(`${eq}: lists (${sol.join(', ')})`, has(st, sol), J(st));
    const how = await text('#checks'); for (const w of words) check(`${eq}: the argument says "${w}"`, how.includes(w), how.slice(0, 200)); }
  { const st = await load('x^4 + y^4 = 7537', 'Q'); check('x^4 + y^4 = 7537 over Q is left open', st.b === 'partial' && st.cvResult === 'open', J(st)); }
  { const st = await load('313*(x^3+y^3)=t^3', 'Z', ['positive']); // a Heegner point of height 385; the first positive solution is 9P + T, with 6,769-digit numbers
    check('313(x^3 + y^3) = t^3, positive: a solution from a Heegner point', st.cv === 'done' && st.cvResult === 'infinite' && /^Infinitely many/.test(st.t) && st.n >= 1 && st.sols[0].every(v => /^\d{6000,}$/.test(v)), J(st).slice(0, 200)); }
  // the rank of an elliptic curve that no table knows
  { const st = await load('y^2 = x^3 + 315844x', 'Q'); check('rank 0 over Q by ellrank', st.er === 'done' && st.b === 'complete' && st.n === 1 && st.basis === 'verified', J(st)); const how = await text('#checks'); check('the elliptic-curve card says rank 0', /Rank, computed by the Analyzer/.test(how) && /2-descent with the Cassels pairing/.test(how), how.slice(0, 200)); }
  { const st = await load('y^2 = x^3 + 17x + 1000003', 'Z'); check('rank 0 over Z: no solutions', st.er === 'done' && st.b === 'none' && st.basis === 'verified', J(st)); }
  { const st = await load('y^2 + x*y + 3y = x^3 + 2x^2 + 4x + 500', 'Z'); check('rank 1 over Z: all integral points', st.er === 'done' && st.b === 'complete' && st.n === 4 && has(st, ['86', '764']) && has(st, ['-8', '-7']) && st.basis === 'verified', J(st)); const how = await text('#checks'); check('the argument names elliptic logarithms', /elliptic logarithms/.test(how), how.slice(0, 200)); }
  { const st = await load('y^2 = x^3 + 1000000001', 'Z'); check('a Mordell curve beyond the table and the Thue route', st.b === 'complete' && st.n === 4 && has(st, ['2250000002000', '3375000004500000001']), J(st)); }
  { const st = await load('y^2 = x^3 - 7x + 10', 'Z'); check('a curve in the database is not recomputed', st.er === null && st.b === 'complete' && st.n === 26, J(st)); }
  // congruent numbers
  { const st = await load('a^2 + b^2 = c^2 ; a*b = 274', 'Q'); check('137 is congruent: a triangle from PARI', st.cn === 'done' && /^Infinitely many/.test(st.t) && st.basis === 'verified' && st.n === 8, J(st)); }
  { const st = await load('a^2 + b^2 = c^2 ; a*b = 12', 'Q'); check('6 is congruent without PARI', st.cn === null && /^Infinitely many/.test(st.t), J(st)); }
  // nothing is claimed after a timeout, and PARI restarts (an equation that needs seconds of PARI, so a 1 ms budget always runs out)
  { await pg.evaluate(() => window.__dio.rtBudget(1)); const st = await load('397*(x^3+y^3)=t^3', 'Z', ['positive']); check('timeout claims nothing', st.cv === 'timeout' && st.b === 'partial', J(st)); await pg.evaluate(() => window.__dio.rtBudget(0)); }
  { const st = await load('397*(x^3+y^3)=t^3', 'Z', ['positive']); check('PARI restarts after a timeout', st.cv === 'done' && st.b === 'none', J(st)); }
  { const st = await load('x^4 + y^4 = 146', 'Q'); await pg.evaluate(() => { for (const d of document.querySelectorAll('details')) d.open = true; }); const all = await text('body'); check('the code offered for a rational Fermat quartic is about rational points', /Rational points of x\^4 \+ y\^4 = 146/.test(all) && !/full list of integer solutions/.test(all), ''); }
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(fail ? `${fail} FAILED of ${n}` : `all ${n} passed`); await b.close(); process.exit(fail ? 1 : 0);
})();
