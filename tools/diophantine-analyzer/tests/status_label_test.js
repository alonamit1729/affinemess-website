// The status in the Answer box (Alon, 2026-12-15), on the page (site build served on :8765):
// node tests/status_label_test.js [url]
// A head word and a phrase. "Settled" only when every solution is described, with proof; "Partial" when the number of
// solutions is proven but they are not all described; "Unknown" when nothing is proven about the rest; "Open problem"
// in place of Unknown only when the literature records the question as open. See NOTES.md "The status label".
const { chromium } = require('playwright');
const URL0 = process.argv[2] || 'http://localhost:8765/diophantine-analyzer.html';
const PH = {
  none: 'no solutions, proven', list: 'complete list of solutions, proven', general: 'general solution giving every solution, proven',
  fin0: 'finitely many solutions, proven; none found', finsome: 'finitely many solutions, proven; some found, list not proven complete',
  inf: 'infinitely many solutions, proven; no description of all of them', inf0: 'infinitely many solutions, proven; none found yet',
  unk0: 'no solutions found; not known whether any exist', unksome: 'some solutions found; not known whether there are others, or infinitely many',
};
const HEAD = g => (/^(none|list|general)$/.test(g) ? 'Settled' : /^(fin|inf)/.test(g) ? 'Partial' : 'Unknown');
// [equation, domain, constraints, grade, open problem?, words the sentence must not repeat]
const CASES = [
  ['x^2 + y^2 = 3', 'Q', [], 'none', false, ['No solutions']],
  ['y^2 = x^3 - 2', 'Z', [], 'list', false, ['Complete:']],
  ['x^2 - 2*y^2 = 1', 'Z', [], 'general', false, ['general solution is below']],
  ['x^2 + y^2 = z^2', 'Z', [], 'general', false, []],
  ['y^2 = x^3 + 2', 'Q', [], 'general', false, []],                       // rank 1 with a proven generator
  ['x^3 + y^3 + z^3 = 1', 'Z', [], 'inf', false, ['not all solutions']],  // the case Alon reported: families only
  ['x^3 + y^3 + z^3 = 2', 'Z', [], 'inf', false, ['not all solutions']],
  ['x^3 + y^3 + z^3 + w^3 = 0', 'Z', [], 'inf', false, []],
  ['y^2 = x^3 - 25*x', 'Q', [], 'inf', false, []],                         // congruent number: only the rank is known
  ['a/(b+c) + b/(c+a) + c/(a+b) = 24', 'Z', ['positive'], 'inf', false, []], // a solution too large to list is still found
  ['x^3 + y^4 = z^7', 'Z', ['primitive'], 'finsome', false, []],            // Darmon–Granville
  ['3*x^3 + 3*x + 7 = y^3', 'Z', [], 'finsome', false, ['completeness not established']],
  ['(x^7-1)/(x-1) = y^5-1', 'Z', [], 'fin0', false, []],
  ['x^3 + y^3 + z^3 = 42', 'Z', [], 'unksome', false, ['completeness not established']],
  ['5^x + 7^y = 2^z', 'Z', ['nonneg'], 'unksome', false, []],
  ['8 + x^2 + y^2 + x*y*z + z^2 = 0', 'Z', [], 'unk0', false, []],
  ['x^3 + y^3 + z^3 = 114', 'Z', [], 'unk0', true, ['Open problem']],
  ['n! + 1 = m^2', 'Z', ['positive'], 'unksome', true, []],                 // Brocard
];
(async () => {
  const b = await chromium.launch(), pg = await b.newPage({ viewport: { width: 1300, height: 900 } }); let fail = 0, n = 0; const errs = [];
  pg.on('pageerror', e => errs.push(e.message));
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, String(info).slice(0, 300)); } };
  await pg.goto(URL0); await pg.waitForFunction(() => window.__dio);
  const load = async (eq, d, cons) => { await pg.evaluate(([e, dd, c]) => window.__dio.load(e.split(' ; '), dd, c), [eq, d, cons]); let prev = ''; const t0 = Date.now();
    for (;;) { await pg.waitForTimeout(400); const st = await pg.evaluate(() => window.__dio.state()); const sig = st.t + st.n + st.busy; if (!st.busy && st.b && !/…$/.test(st.t || '') && sig === prev) return st; prev = sig; if (Date.now() - t0 > 90000) return st; } };
  for (const [eq, d, cons, g, open, absent] of CASES) {
    const st = await load(eq, d, cons), name = `${eq} [${d}${cons.length ? ' ' + cons.join(',') : ''}]`;
    const dom = await pg.evaluate(() => { const s = document.querySelector('#vhead .status'); return { head: s ? s.querySelector('b').textContent : '', ph: s ? s.querySelector('.ph').textContent : '', g: s ? s.dataset.grade : '', say: document.querySelector('#vhead .say').textContent,
      rows: [...document.querySelectorAll('#rests li')].map(li => li.textContent) }; });
    check(name + ': grade ' + g, st.g === g && dom.g === g, `got ${st.g} "${st.t}"`);
    check(name + ': open problem ' + open, st.open === open, st.open);
    check(name + ': head word', dom.head === (open ? 'Open problem' : HEAD(g)), dom.head);
    check(name + ': phrase', dom.ph === PH[g], dom.ph);
    for (const w of absent) check(name + `: the sentence does not repeat "${w}"`, !dom.say.includes(w), dom.say);
    // "Settled" never sits on an answer that leaves solutions undescribed, and such an answer says what is not known
    if (g === 'inf' || g === 'inf0') check(name + ': a Not known row', dom.rows.some(x => /Not known/.test(x) && /description of all the solutions/.test(x)), dom.rows.join(' | '));
    if (HEAD(g) === 'Settled') check(name + ': no Not known row', !dom.rows.some(x => /^Not known/.test(x)), dom.rows.join(' | '));
  }
  check('no page errors', !errs.length, errs.join(' ; '));
  console.log(fail ? `${fail} of ${n} checks FAILED` : `all ${n} checks passed`);
  await b.close(); process.exit(fail ? 1 : 0);
})();
