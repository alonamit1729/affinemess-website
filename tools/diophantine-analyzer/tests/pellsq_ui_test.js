// Squares in Pell sequences and even quartics of positive rank, on the page (site build served on :8765):
// node tests/pellsq_ui_test.js [url]
// The Analyzer proves each list itself from the integral points of an elliptic curve (PARI/GP at run time, am_eq4); the
// literature (Ljunggren, Cohn, Bumby, Bennett–Walsh, ...) is a companion card. Andreescu–Andrica, Quadratic Diophantine Equations, 5.1.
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
  // [equation, constraints, verdict, number of solutions, a solution that must be listed, words on the page]
  const cases = [
    ['x^2 - 2*y^4 = -1', [], 'complete', 8, ['239', '13'], ['Integral points of an elliptic curve', 'Ljunggren (1942)']],
    ['x^2 + 1 = 2*y^4', ['positive'], 'complete', 2, ['239', '13'], ['elliptic logarithms']],
    ['x^2 - 3*y^4 = 1', [], 'complete', 10, ['7', '2'], ['Togbé, Voutier and Walsh']],
    ['x^2 - 28560*y^4 = 1', [], 'complete', 10, ['6525617281', '6214'], []],
    ['x^2 - 15*y^4 = 4', [], 'complete', 6, ['62', '4'], []],
    ['x^4 - 1785*y^2 = 1', [], 'complete', 10, ['239', '1352'], ['Cohn (1997)', 'D = 1785']],
    ['x^4 - 5*y^2 = 1', [], 'complete', 6, ['3', '4'], ['Cohn (1997)']],
    ['3*x^4 - 2*y^2 = 1', [], 'complete', 8, ['3', '11'], ['Bumby (1967)']],
    ['4*x^4 - 3*y^2 = 1', [], 'complete', 4, ['1', '1'], ['Bennett and Walsh (1999)']],
    ['5*x^4 - 4*y^2 = 1', [], 'complete', 4, ['1', '1'], ['Akhtari (2009)']],
    ['x^2 - 4*x*y^2 + y^4 = 1', [], 'complete', 10, ['15', '2'], ['Walsh (1999)']],
    ['x^2 - 338*x*y^2 + y^4 = 1', [], 'complete', 10, ['13051348805', '6214'], []],
    ['x^2 - 6*x*y^2 + y^4 = 4', [], 'complete', 2, ['2', '0'], []],
    ['x^8 - 13*y^2 = 1', [], 'complete', 2, ['1', '0'], []],
    ['(x*(x-1)/2)^2 = y*(y-1)/2', [], 'complete', 12, ['4', '9'], ['U=2x−1']],
    ['x^4 - 2*y^2 = 1', ['positive'], 'none', 0, null, []],
  ];
  for (const [eq, cons, bb, cnt, sol, words] of cases) { const st = await load(eq, 'Z', cons);
    check(`${eq}: state`, st.b === bb && st.basis === 'verified' && st.n === cnt && (st.pq === 'done' || bb === 'none'), J(st));
    if (sol) check(`${eq}: lists (${sol.join(', ')})`, has(st, sol), J(st));
    const body = (await text('body')).replace(/\s+/g, ''); for (const w of words) check(`${eq}: the page says "${w}"`, body.includes(w.replace(/\s+/g, '')), body.slice(body.indexOf('The argument'), body.indexOf('The argument') + 300)); }
  // a citation is replaced by the Analyzer's own proof, and kept beside it
  { const st = await load('x^4 + 1 = 2*y^2'); const how = await text('#checks');
    check('x^4 + 1 = 2 y^2: proven by the Analyzer', st.b === 'complete' && st.basis === 'verified' && st.n === 4 && st.pq === 'done', J(st));
    check('x^4 + 1 = 2 y^2: the citation is kept', /The literature has the same answer: Bennett–Skinner/.test(how), how.slice(0, 300)); }
  { const st = await load('n*(n-1) = 2*y^4'); check('n(n-1) = 2 y^4: proven by the Analyzer', st.b === 'complete' && st.basis === 'verified' && st.n === 6, J(st)); }
  // typesetting: no raw TeX or dollar signs in the argument or the companion card
  { await load('x^2 - 2*y^4 = -1'); const body = await text('body'); check('no raw TeX on the page', !/\\(sqrt|pm|ge|mathbb)|\$/.test(body), (body.match(/.{40}(\\(sqrt|pm|ge|mathbb)|\$).{40}/) || [''])[0]); }
  // rank 0 is still decided without PARI by the older rule, and other shapes are left alone
  { const st = await load('y^2 = x^4 + 1'); check('y^2 = x^4 + 1: still settled', st.b === 'complete' && st.n === 2, J(st)); }
  { const st = await load('x^2 - 2*y^2 = 1'); check('a Pell equation is not sent to this stage', st.pq === null && /^Infinitely many/.test(st.t), J(st)); }
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(fail ? `${fail} of ${n} checks FAILED` : `all ${n} checks passed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
