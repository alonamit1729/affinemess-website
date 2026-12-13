// Shared harness: serve the repo, open orbit-explorer.html in headless Chromium, run a case, summarize the result.
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright');

export const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg' };

export async function openApplet() {
  const srv = http.createServer((req, res) => {
    const p = path.join(REPO, decodeURIComponent(req.url.split('?')[0]));
    if (!p.startsWith(REPO) || !fs.existsSync(p) || fs.statSync(p).isDirectory()) { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(p)] || 'application/octet-stream' });
    fs.createReadStream(p).pipe(res);
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error' && !/ERR_FAILED/.test(m.text())) errors.push(m.text()); });   // ERR_FAILED: the blocked CDN
  await page.route(/^https?:\/\/(?!127\.0\.0\.1)/, r => r.abort());   // offline: KaTeX falls back to the local copy or plain text
  await page.goto(`http://127.0.0.1:${srv.address().port}/orbit-explorer.html`);
  await page.waitForFunction(() => window.OrbitExplorerTest && window.OrbitExplorerTest.state.res);
  return { page, errors, close: async () => { await browser.close(); srv.close(); } };
}

/* runs in the page: load the case, wait for the result, and reduce it to plain data */
export async function runCase(page, c) {
  return page.evaluate(async ({ input, julia }) => {
    const T = window.OrbitExplorerTest, E = window.DynEngine;
    const t0 = performance.now();
    const R = await T.run(input);
    const ms = Math.round(performance.now() - t0);
    const out = { kind: R.kind, ms };
    if (R.kind === 'error') { out.error = R.msg; return out; }
    // the periods table as shown: period -> {count text, tag text}
    const table = {};
    T.panel().querySelectorAll('table.oc-pt tbody tr[data-p]').forEach(tr => {
      const td = tr.querySelectorAll('td');
      table[tr.dataset.p] = { count: td[1].textContent.trim(), tag: td[td.length - 1].textContent.trim() };
    });
    out.table = table;
    out.text = T.panel().innerText;
    out.periods = R.periods.map(P => {
      const o = { p: P.p, n: P.orbits.length };
      if (R.kind === 'real') {
        o.proved = P.orbits.filter(q => q.cert && q.cert.state === 'proved').length;
        o.kinds = P.orbits.map(q => q.kind);
        if (P.continuum) o.continuum = P.cstate;
        if (P.full) o.full = true;
        o.pts = P.orbits.slice(0, 50).map(q => q.pts);
      } else if (R.kind === 'complex') {
        o.expected = P.expected != null ? P.expected / P.p : null;
        o.attracting = P.orbits.filter(q => q.kind === 'attracting').length;
        o.absorbed = P.absorbed || 0;
      } else {
        o.pts = P.orbits.slice(0, 50).map(q => q.keys);
      }
      return o;
    });
    if (R.kind === 'real') {
      out.cont = R.contCert.state; out.inv = R.invCert ? R.invCert.state : null;
      out.sharkBest = R.shark.best; out.sharkCond = R.shark.cond ? R.shark.cond.p : null;
      // proof method of each proved cycle, and the degree over Q of each cycle's exact values (0: none found)
      out.methods = {}; out.exDeg = {};
      R.periods.forEach(P => P.orbits.forEach(q => { if (q.cert && q.cert.state === 'proved') (out.methods[P.p] = out.methods[P.p] || []).push(q.cert.method); }));
      if (R.EX) R.A.cyc.forEach(c => { (out.exDeg[c.p] = out.exDeg[c.p] || []).push(c.ex && c.ex[0] ? c.ex[0].deg || 0 : 0); });
      out.drawn = [...R.drawnP].sort((a, b) => a - b);
      out.nodes = R.graph.nodes.length;
      // where the sample orbits go: cycleP (converges to or lies on a cycle of least period P), esc, leaves, wander, undef
      out.samples = {};
      for (const [k, n] of R.A.counts) {
        const d = k === 'id' ? 'cycle' + R.A.idPeriod : k[0] === 'c' ? 'cycle' + R.A.cyc[+k.slice(1)].p : k;
        out.samples[d] = (out.samples[d] || 0) + n;
      }
    } else if (R.kind === 'discrete') {
      out.counts = R.res.counts; out.stats = R.stats; out.drawnCycles = R.graph.cycles.length; out.nodes = R.graph.nodes.length;
      out.escWhy = R.escWhy;
    }
    if (julia) {   // the escape-time picture, with the applet's own compiled map and the shading's escape rule
      const fc = R.fc, H = E.HC, res = {};
      const bounded = (zr, zi) => { for (let k = 0; k < (julia.it || 200); k++) { fc(zr, zi); zr = H.R; zi = H.I; if (!(Math.abs(zr) + Math.abs(zi) < 1e3)) return false; } return true; };
      for (const [name, [zr, zi]] of Object.entries(julia.points || {})) res[name] = bounded(zr, zi);
      if (julia.area) {
        const [x0, x1, y0, y1] = julia.area, n = 120; let b = 0;
        for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (bounded(x0 + (x1 - x0) * (i + 0.5) / n, y0 + (y1 - y0) * (j + 0.5) / n)) b++;
        res.areaFraction = b / (n * n);
      }
      out.julia = res;
    }
    return out;
  }, { input: c.input, julia: c.julia || null });
}

/* an Engine case: call one DynEngine function directly (no UI), e.g. certifyIterateIdentity(parse(src).ast, {}, n) */
export async function runUnit(page, u) {
  return page.evaluate(({ fn, src, n }) => {
    const E = window.DynEngine, t0 = performance.now();
    const ast = E.parse(src).ast;
    // sequences: makeRefuter answers for the candidate arrays in n, in order (one callback, so its reuse of proofs
    // is exercised); exactCycle the degrees of makeExact(f).cycle for each array in n (0: not named)
    if (fn === 'makeRefuter') { const f = E.makeRefuter(ast, {}); return { kind: 'unit', ms: Math.round(performance.now() - t0), seq: n.map(p => f(p)) }; }
    // exIsolate of a hand-made object: n = { f: integer coefficients (constant first), lo: [num, den], hi: [num, den] }
    if (fn === 'exIsolate') {
      const q = ([u, v]) => E.Q.make(BigInt(u), BigInt(v)), lo = q(n.lo), hi = q(n.hi);
      const o = { deg: n.f.length - 1, f: n.f.map(BigInt), lo, hi, X: (lo.n << 384n) / lo.d, alg: true };
      return { kind: 'unit', ms: Math.round(performance.now() - t0), seq: E.exIsolate(o) };
    }
    if (fn === 'exactCycle') { const X = E.makeExact(E.polyQ(ast, {})); return { kind: 'unit', ms: Math.round(performance.now() - t0), seq: n.map(p => X.cycle(p, 64).map(o => o ? o.deg : -1)) }; }
    const r = E[fn](ast, {}, n);
    return { kind: 'unit', ms: Math.round(performance.now() - t0), state: r.state, ids: r.ids || null, reason: r.reason || null };
  }, u);
}
