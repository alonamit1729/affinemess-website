// node tests/entered_check_test.js [url] : every solution the page shows satisfies the equation as it was entered,
// with the values read in the order of the letters in the "Solutions (…)" heading (or, when the page renamed the
// letters, through the "In the letters you entered" line). Serve the repo root first: python3 -m http.server 8765.
// Alon, 2026-12-11: x^2 + 19 = y^5 was answered (x, y) = (55, ±22434); the benchmark compares solutions up to order
// and sign, so it could not see that.
const { chromium } = require('playwright');
const CASES = ['x^2 + 19 = y^5', 'y^2 + 19 = x^5', 'x^2 = y^3 - 2', 'y^2 = x^3 - 2', 'x^2 + 341 = y^5', 'x^2 + 17 = y^4', 'a^2 + 19 = b^5', 'b^2 = a^3 + 17', 'x^3 = y^2 + 2',
  'y^2 - 2x^2 = 1', 'x^2 - 2y^2 = 1', 'x^4 + 1 = 2y^2', '2x^2 = y^4 + 1', 'x^2 = y^4 + 3y + 1', 'y^3 = x^2 + x', 'x^3 = y^2 + y', '(y^5 - 1) = x^2*(y - 1)', 'u^2 + 7 = v^3', 'p^2 - 5q^2 = 4',
  'x^2 + y^2 = z^2 + 1', 'z^2 = x^3 + y^3', 'x^2 + 74 = y^5', 'y^2 = x^5 - 7', 'x^2 = y^3 + 1', 'm^2 = n^3 + 1', 'y^4 = x^2 + 17', 'x^3 + 1 = y^2', 's^2 + 163 = t^5', 't^2 + 341 = s^5'];
const evalEq = (eq, env) => { // exact: both sides as BigInt
  const side = s => { let js = s.replace(/\s+/g, '').replace(/(\d)([a-z(])/g, '$1*$2').replace(/([a-z)])\(/g, '$1*(').replace(/\^/g, '**').replace(/\d+|[a-z]/g, t => /\d/.test(t) ? t + 'n' : `(${env[t]}n)`); return eval(js); };
  const [l, r] = eq.split('='); return side(l) === side(r); };
(async () => {
  const b = await chromium.launch(), p = await b.newPage({ viewport: { width: 1400, height: 900 } }); const errs = []; p.on('pageerror', e => errs.push(String(e)));
  await p.goto(process.argv[2] || 'http://localhost:8765/diophantine-analyzer.html'); await p.waitForTimeout(1500);
  let fails = 0, shown = 0;
  for (const eq of CASES) {
    await p.evaluate(([l]) => window.__dio.load(l, 'Z', []), [[eq]]); const t0 = Date.now(); await p.waitForTimeout(700); let s;
    while (Date.now() - t0 < 30000) { s = await p.evaluate('window.__dio.state()'); if (!s.busy && !/^(Searching|Solving|Analyzing)/.test(s.t || '')) { await p.waitForTimeout(700); const s2 = await p.evaluate('window.__dio.state()'); if (s2.t === s.t && s2.n === s.n) break; } await p.waitForTimeout(300); }
    const page = await p.evaluate(() => { const h = document.querySelector('#solutions h3'), e = document.querySelector('#solutions .entered');
      return { head: h ? h.dataset.vars || '' : '', m: e ? e.dataset.map : '', warn: !!document.querySelector('#solutions .warn'), as: !!document.querySelector('#problem .analyzedas') }; });
    const names = page.head.split(',').filter(Boolean); const map = {}, m = page.m; // shown letter -> entered letter
    if (m) for (const part of m.split(',')) { const [u, v] = part.split('='); map[v] = u; }
    const letters = [...new Set(eq.match(/[a-z]/g))]; let bad = 0;
    for (const v of s.sols || []) { if (v.some(t => /\//.test(t))) continue; const env = {}; names.forEach((nm, i) => { env[map[nm] || nm] = v[i]; });
      if (letters.some(c => env[c] === undefined) || !evalEq(eq, env)) bad++; else shown++; }
    const renamed = letters.some(c => !names.includes(c));
    const ok = !bad && !page.warn && (!renamed || (page.as && !!m) || !s.n) && (s.n === 0 || names.length === letters.length);
    if (!ok) { fails++; console.log(`FAIL ${eq}: heading ${page.head}, ${bad} of ${s.n} fail, renamed ${renamed}, note ${JSON.stringify(m)}, warning ${page.warn}`); } else console.log(`ok   ${eq}: ${s.n} shown as ${page.head}${m ? ' with ' + m : ''}`);
  }
  await b.close(); if (errs.length) { console.log('page errors', errs.slice(0, 3)); fails++; }
  console.log(fails ? `${fails} FAILED` : `all passed (${shown} solutions substituted into the equations as entered)`); process.exit(fails ? 1 : 0);
})();
