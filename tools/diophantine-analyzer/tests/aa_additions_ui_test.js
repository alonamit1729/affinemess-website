// Andreescu–Andrica additions on the page (site build served on :8765): node tests/aa_additions_ui_test.js [url]
// Bennett–Skinner Theorem 1.1, the coprime split with a constant, four cubes from a seed, and the power substitutions that the
// quadratic-field descent already proves (Andreescu–Andrica, Quadratic Diophantine Equations, Ch. 5).
const { chromium } = require('playwright');
const URL0 = process.argv[2] || 'http://localhost:8765/diophantine-analyzer.html';
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1300, height: 900 } }); let fail = 0, n = 0; const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, String(info).slice(0, 400)); } };
  await pg.goto(URL0); await pg.waitForFunction(() => window.__dio);
  const load = async (eq, d = 'Z', cons = []) => { await pg.evaluate(([e, dd, c]) => window.__dio.load(e.split(' ; '), dd, c), [eq, d, cons]); const t0 = Date.now(); for (;;) { await pg.waitForTimeout(300); const st = await pg.evaluate(() => window.__dio.state()); if ((!st.busy && !/^(Searching|Solving|Analyzing)/.test(st.t || '')) || Date.now() - t0 > 90000) return st; } };
  const text = sel => pg.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
  const J = st => JSON.stringify(Object.assign({}, st, { sols: (st.sols || []).slice(0, 3) })).slice(0, 400);
  const has = (st, v) => st.sols.some(s => s.join() === v.join());
  // [equation, constraints, verdict b, basis, number of solutions, a solution that must be listed, words under How it was obtained]
  const cases = [
    ['x^23 - 2*y^2 = 1', [], 'complete', 'cited', 1, ['1', '0'], ['Bennett–Skinner (2004)', 'pairwise coprime']],
    ['x^23 - 2*y^2 = -1', [], 'complete', 'cited', 3, ['1', '1'], ['Bennett–Skinner (2004)']],
    ['x^29 + 1 = 3*y^2', [], 'complete', 'cited', 1, ['-1', '0'], ['Bennett–Skinner (2004)']],
    ['x^46 - 1 = 2*y^2', [], 'complete', 'cited', 2, ['1', '0'], ['Bennett–Skinner (2004)']],
    ['x^46 + 1 = 17*y^2', [], 'none', 'cited', 0, null, ['Bennett–Skinner (2004)']],
    ['x^23 + y^23 = 2*z^2', ['primitive'], 'complete', 'cited', 4, ['1', '1', '1'], ['Bennett–Skinner (2004)', 'squarefree']],
    ['x^5 + y^5 = 11*z^2', ['primitive'], 'complete', 'cited', 6, ['3', '2', '5'], ['listed exceptions']],
    ['x^5 + y^5 = 2*z^2', ['primitive'], 'complete', 'cited', 8, ['3', '-1', '11'], ['listed exceptions']],
    ['x^6 + y^6 = 5*z^2', ['primitive'], 'none', 'cited', 0, null, []],
    ['n*(n-1) = 2*y^46', [], 'complete', 'cited', 6, ['2', '1'], ['Coprime factors', "Bennett's theorem (2001)"]],
    ['x*(x+1)/2 = y^23', [], 'complete', 'cited', 4, ['1', '1'], ['Coprime factors']],
    ['(2*x+1)*(3*x+1) = 2*y^31', [], 'complete', 'cited', 1, null, ['Coprime factors']],
    ['x^2 - 3*x + 2 = 2*y^46', [], 'complete', 'cited', 6, ['3', '1'], ['Coprime factors']],
  ];
  for (const [eq, cons, bb, basis, cnt, sol, words] of cases) { const st = await load(eq, 'Z', cons);
    check(`${eq}: state`, st.b === bb && st.basis === basis && st.n === cnt, J(st));
    if (sol) check(`${eq}: lists (${sol.join(', ')})`, has(st, sol), J(st));
    const how = await text('#checks'); for (const w of words) check(`${eq}: the argument says "${w}"`, how.includes(w), how.slice(0, 300)); }
  // the Analyzer's own proof comes first where the quadratic-field descent reaches; the citation is the second tab
  { const st = await load('x^5 - 1 = 2*y^2'); check('x^5 - 1 = 2 y^2: proven by the Analyzer, (3, 11) listed', st.b === 'complete' && st.basis === 'verified' && st.n === 3 && has(st, ['3', '11']), J(st));
    const how = await text('#checks'); check('x^5 - 1 = 2 y^2: the citation is kept beside the proof', /Bennett–Skinner|literature/.test(how), how.slice(0, 300)); }
  // exponents divisible by 4: the integral points of an elliptic curve give the Analyzer's own proof, and the citation is kept beside it
  for (const [eq, bb, cnt] of [['x^8 + 1 = 17*y^2', 'none', 0], ['x*(x+1)/2 = y^8', 'complete', 6], ['x^2 - 3*x + 2 = 2*y^8', 'complete', 6]]) { const st = await load(eq);
    check(`${eq}: proven by the Analyzer`, st.b === bb && st.basis === 'verified' && st.n === cnt && st.pq === 'done', J(st));
    const how = await text('#checks'); check(`${eq}: the citation is kept`, /The literature has the same answer/.test(how), how.slice(0, 300)); }
  // power substitution: the quadratic-field descent proves these (exponent with an odd prime factor)
  for (const [eq, cnt] of [['x^6 - 2*y^2 = 1', 2], ['x^6 - 7*y^2 = 1', 6], ['x^10 - 122*y^2 = 1', 6], ['x^7 - 2*y^2 = 1', 1], ['x^9 - 7*y^2 = 1', 1], ['n*(n-1) = 2*y^6', 6]]) { const st = await load(eq);
    check(`${eq}: proven by the Analyzer`, st.b === 'complete' && st.basis === 'verified' && st.n === cnt, J(st)); }
  // not covered: nothing is claimed
  for (const [eq, cons] of [['x*(x+1) = 6*y^23', []], ['x^23 + 1 = 7*y^2', []], ['x^5 + y^5 = 7*z^2', ['primitive']]]) { const st = await load(eq, 'Z', cons);
    check(`${eq}: left unproven`, st.b === 'partial', J(st)); }
  { const st = await load('x^23 + y^23 = 2*z^2'); check('x^23 + y^23 = 2 z^2 without Primitive: the theorem is not used', st.basis !== 'cited', J(st)); }
  // four cubes
  { const st = await load('x^3 + y^3 + z^3 + t^3 = 4'); check('four cubes = 4: infinitely many from a seed', st.b === 'complete' && st.basis === 'verified' && /^Infinitely many solutions: a Pell equation/.test(st.t), J(st));
    const how = await text('#checks'); check('four cubes = 4: the argument shows the Pell step and two new solutions', /From one solution to infinitely many/.test(how) && /Andreescu–Andrica/.test(how) && /The next two are/.test(how), how.slice(0, 400));
    const body = await text('body'); check('four cubes = 4: no raw TeX on the page', !/\\sqrt|\\cdot|\$/.test(how), how.slice(0, 300)); void body; }
  { const st = await load('x^3 - y^3 - z^3 - t^3 = 20'); check('x^3 - y^3 - z^3 - t^3 = 20: infinitely many', st.b === 'complete' && /^Infinitely many/.test(st.t), J(st)); }
  { const st = await load('x^3 + y^3 + z^3 + t^3 = 4', 'Z', ['positive']); check('four cubes = 4, positive: finitely many, the Pell family is not used', !/Pell/.test(st.t || ''), J(st)); }
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(fail ? `${fail} of ${n} checks FAILED` : `all ${n} checks passed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
