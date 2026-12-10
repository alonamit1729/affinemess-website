// Solution chips and the plain Run in Sage box, in headless Chromium (Alon, 2026-12-08).
// Serve the repo root (python3 -m http.server 8765) and run: node tests/sol_chip_test.js [URL]
// 1. y^2 = x^3 + 174 over Q: chips holding KaTeX fractions show no scrollbars, no glyph is clipped, the Solutions
//    section sits in a card like the others, and nothing scrolls sideways at 390, 800, 1440 and 2560 px.
// 2. Long integer solutions (x^2 - 991y^2 = 1) wrap inside their chip, breaking after commas; a chip scrolls sideways
//    only when a single coordinate is wider than the column.
// 3. Over Q the Sage code gets a Run in Sage button that shows SageMathCell's output (the service is mocked here);
//    over Z the certify box keeps its own Run in Sage, and the plain one is absent.
const { chromium } = require('playwright');
const URL = process.argv[2] || process.env.BENCH_URL || 'http://localhost:8765/diophantine-analyzer.html';
const fails = []; const check = (ok, what) => { console.log((ok ? 'ok  ' : 'FAIL') + ' ' + what); if (!ok) fails.push(what); };
async function run(pg, eq, d) {
  await pg.evaluate(([e, d]) => window.__dio.load([e], d, []), [eq, d]);
  for (let i = 0; i < 100; i++) { await pg.waitForTimeout(300); const s = await pg.evaluate('window.__dio.state()'); if (!s.busy && !/^(Searching|Solving|Analyzing)/.test(s.t || '')) return s; }
}
const chipInfo = `[...document.querySelectorAll('#solutions .sol')].map(e => { const r = e.getBoundingClientRect(), cs = getComputedStyle(e), bx = parseFloat(cs.borderLeftWidth) + parseFloat(cs.borderRightWidth), by = parseFloat(cs.borderTopWidth) + parseFloat(cs.borderBottomWidth);
  const glyphs = [...e.querySelectorAll('.katex .mord, .katex .mopen, .katex .mclose, .katex .frac-line, .longnums')].map(g => g.getBoundingClientRect()).filter(g => g.width > 0);
  const card = e.closest('#verdict').getBoundingClientRect(), widest = Math.max(0, ...[...e.querySelectorAll('.katex-html > .base')].map(b => b.getBoundingClientRect().width));
  return { vbar: Math.round(e.offsetWidth - e.clientWidth - bx), hbar: Math.round(e.offsetHeight - e.clientHeight - by), hscroll: e.scrollWidth > e.clientWidth + 1, oneTooWide: widest > e.clientWidth - 16,
    clipped: glyphs.some(g => g.top < r.top - 0.5 || g.bottom > r.bottom + 0.5), inCard: r.left >= card.left - 0.5 && r.right <= card.right + 0.5, oy: cs.overflowY, long: e.classList.contains('longsol') }; })`;
(async () => {
  const br = await chromium.launch(); const errs = [];
  for (const W of [390, 800, 1440, 2560]) {
    const pg = await br.newPage({ viewport: { width: W, height: 900 } }); pg.on('pageerror', e => errs.push(String(e)));
    await pg.goto(URL); await pg.waitForTimeout(1500);
    await run(pg, 'y^2=x^3+174', 'Q');
    const c = await pg.evaluate(chipInfo);
    check(c.length >= 3 && c.some((x, i) => i > 0), `${W}px: ${c.length} chips over Q`);
    check(await pg.evaluate(`!!document.querySelector('#verdict > #solutions > .sols')`), `${W}px: Solutions sit in the Answer box`);
    check(c.every(x => x.vbar === 0 && x.hbar === 0), `${W}px: no scrollbar on any chip ${JSON.stringify(c.map(x => [x.vbar, x.hbar]))}`);
    check(c.every(x => !x.clipped), `${W}px: no fraction clipped`);
    check(c.every(x => x.inCard && !x.hscroll), `${W}px: every chip fits its card without scrolling`);
    check(!(await pg.evaluate('document.documentElement.scrollWidth > innerWidth')), `${W}px: no horizontal page scroll`);
    if (W === 390 || W === 1440) {
      await run(pg, 'x^2-991*y^2=1', 'Z'); const L = await pg.evaluate(chipInfo);
      check(L.some(x => x.long) && L.every(x => x.inCard && (!x.hscroll || x.oneTooWide) && x.vbar === 0), `${W}px: long integer solutions wrap inside their chips (${L.filter(x => x.long).length} long)`);
    }
    await pg.close();
  }
  const pg = await br.newPage({ viewport: { width: 1440, height: 900 } }); pg.on('pageerror', e => errs.push(String(e)));
  await require('./sagecell_mock.js')(pg, () => ({ success: true, stdout: 'rank 1, proven by mwrank\ngenerator (-5 : 7 : 1)\n' }));
  await pg.goto(URL); await pg.waitForTimeout(1500);
  await run(pg, 'y^2=x^3+174', 'Q');
  check(await pg.evaluate(`!!document.getElementById('runSagePlain') && !document.getElementById('runSage')`), 'Q: plain Run in Sage shown, no certify box');
  await pg.click('#runSagePlain'); await pg.waitForSelector('#sagePlainOut', { timeout: 5000 }).catch(() => {});
  check(/generator \(-5 : 7 : 1\)/.test(await pg.evaluate(`(document.getElementById('sagePlainOut') || {}).textContent || ''`)), 'Q: Run in Sage shows the output in place');
  await run(pg, 'y^2=x^3+174', 'Z');
  check(await pg.evaluate(`!!document.getElementById('runSage') && !document.getElementById('runSagePlain')`), 'Z: certify box keeps its Run in Sage');
  // The real server sometimes accepts the connection and then says nothing: the page must drop that try and start another.
  const pg2 = await br.newPage({ viewport: { width: 1440, height: 900 } }); pg2.on('pageerror', e => errs.push(String(e)));
  await require('./sagecell_mock.js')(pg2, () => ({ success: true, stdout: 'rank 1, proven by mwrank\ngenerator (-5 : 7 : 1)\n' }), { silentFirst: 2 });
  await pg2.goto(URL); await pg2.waitForTimeout(1500); await run(pg2, 'y^2=x^3+174', 'Q');
  await pg2.click('#runSagePlain'); await pg2.waitForSelector('#sagePlainOut', { timeout: 12000 }).catch(() => {});
  check(/generator \(-5 : 7 : 1\)/.test(await pg2.evaluate(`(document.getElementById('sagePlainOut') || {}).textContent || ''`)), 'Run in Sage retries after two silent connections');
  check(/^Build \d{4}-\d\d-\d\d · [0-9a-f]{6}$/.test(await pg2.evaluate(`document.getElementById('am-build').textContent`)), 'About shows a build stamp');
  await pg2.close();
  check(!errs.length, 'no page errors ' + errs.join('; '));
  await br.close();
  console.log(fails.length ? `${fails.length} FAILED` : 'all ok'); process.exit(fails.length ? 1 : 0);
})();
