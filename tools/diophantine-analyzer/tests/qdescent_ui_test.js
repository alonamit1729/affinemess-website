// The descent in a quadratic field on the page (site build served on :8765): node tests/qdescent_ui_test.js [url]
// Roles: main (nothing else settles the equation), second (two proofs as tabs), upgrade (a citation becomes the second tab).
const { chromium } = require('playwright');
const URL0 = process.argv[2] || 'http://localhost:8765/diophantine-analyzer.html';
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1300, height: 900 } }); let fail = 0, n = 0; const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, String(info).slice(0, 300)); } };
  await pg.goto(URL0); await pg.waitForFunction(() => window.__dio);
  const load = async (eq, cons = []) => { await pg.evaluate(([e, c]) => window.__dio.load([e], 'Z', c), [eq, cons]); const t0 = Date.now(); for (;;) { await pg.waitForTimeout(300); const st = await pg.evaluate(() => window.__dio.state()); if (!st.busy || Date.now() - t0 > 90000) return st; } };
  const text = sel => pg.evaluate(s => { const e = document.querySelector(s); return e ? e.innerText : ''; }, sel);
  const cases = [ // equation, role, verdict, number of solutions, words the proof must contain
    ['x^2 - 2 = y^5', 'main', 'complete', 2, ['Factoring in a ring of integers', 'fundamental unit', 'Comparing coefficients', 'Conclusion']],
    ['x^2 + 200 = y^5', 'main', 'none', 0, ['class number 1', 'Conclusion']],
    ['x^2 + x + 2 = y^5', 'main', 'complete', 2, ['complete the square', 'splits']],
    ['y^2 = x^5 + 2', 'main', 'complete', 2, ['real field']],
    ['x^2 + 47 = y^5', 'upgrade', 'complete', 2, ['Since 5 divides', 'need not be principal']],
    ['x^2 + 7 = 2*y^5', 'upgrade', 'none', 0, ['Which prime ideals']],
    ['y^2 = x^3 - 2', 'second', 'complete', 2, []], ['y^2 = x^3 + 16', 'second', 'complete', 2, []], ['y^2 = x^3 - 26', 'second', 'complete', 4, []], ['y^2 = x^3 + 17', 'second', 'complete', 16, []], ['y^2 = x^3 - 51', 'second', 'none', 0, []]];
  for (const [eq, role, bb, cnt, words] of cases) { const st = await load(eq);
    check(`${eq}: state`, st.nf === 'done' && st.nfRole === role && st.b === bb && st.n === cnt && st.basis === 'verified', JSON.stringify(st).slice(0, 300));
    const how = await text('#checks'); for (const w of words) check(`${eq}: proof says "${w}"`, how.includes(w), how.slice(0, 200));
    if (role === 'second') { check(`${eq}: two tabs`, (await pg.$$('#checks [data-ptab]')).length === 2 && /two proofs agree/i.test(how));
      check(`${eq}: second-proof row`, /A second proof gives the same list/.test(await text('#rests')));
      await pg.click('#checks [data-ptab="1"]'); await pg.waitForTimeout(150); const h2 = await text('#checks'); check(`${eq}: tab 2 is the descent`, /Conclusion\./.test(h2) && /(Factoring in a ring of integers|Factoring\.)/.test(h2), h2.slice(0, 300));
      await pg.click('#checks [data-ptab="0"]'); await pg.waitForTimeout(150); check(`${eq}: tab 1 is the first proof`, !/Comparing coefficients/.test(await text('#checks'))); }
    if (role === 'upgrade') { check(`${eq}: tabs`, (await pg.$$('#checks [data-ptab]')).length === 2); await pg.click('#checks [data-ptab="1"]'); await pg.waitForTimeout(150); check(`${eq}: citation tab`, /Relies on|literature/.test(await text('#checks .ptab'))); }
  }
  { const st = await load('y^2 = x^3 - 2', ['positive']); check('constraints filter the list', st.n === 1 && st.nf === 'done' && st.b === 'complete', JSON.stringify(st).slice(0, 200)); }
  { const st = await load('x^2 + 163 = y^5'); check('the classical descent keeps its cases', st.nf === null && st.b === 'none' && st.basis === 'verified', JSON.stringify(st).slice(0, 200)); }
  { const st = await load('x^2 + 1 = 3*y^5'); check('a congruence obstruction comes first', st.nf === null && st.b === 'none', JSON.stringify(st).slice(0, 200)); }
  { await pg.evaluate(() => window.__dio.rtBudget(1)); const st = await load('x^2 - 2 = y^7'); const how = await text('#checks'); check('timeout claims nothing', st.nf === 'timeout' && st.b !== 'complete' && st.b !== 'none' && /too hard in/.test(how), JSON.stringify(st).slice(0, 200)); await pg.evaluate(() => window.__dio.rtBudget(0)); }
  { const st = await load('y^2 = x^3 - 2'); check('PARI restarts after a timeout', st.nf === 'done' && st.nfRole === 'second', JSON.stringify(st).slice(0, 200)); }
  check('no page errors', !errs.length, errs.join(' | '));
  console.log(fail ? `${fail} FAILED of ${n}` : `all ${n} passed`); await b.close(); process.exit(fail ? 1 : 0);
})();
