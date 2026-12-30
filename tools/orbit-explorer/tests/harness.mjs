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
  return page.evaluate(async ({ input, julia, then }) => {
    const T = window.OrbitExplorerTest, E = window.DynEngine;
    // Edge crossings in the diagram as laid out, computed here from the node positions alone (independently of
    // the applet's layout code): every arrow is a straight segment (steps, dashed approach arrows, the dashed
    // arrows out of repelling cycles) except a dashed arrow the layout routed (layout.routes), which is its polyline; a ring is its circle traced between consecutive cycle points, and a fixed
    // point's loop is a circle of radius 8 whose centre lies 9.5 units from the point in the direction ANG.
    // Two curves that share an endpoint do not count; anything else that meets counts once.
    function countCrossings(g, L) {
      const segs = [];   // [x0, y0, x1, y1, endpointA, endpointB]
      const n = g.nodes.length;
      for (let u = 0; u < n; u++) {
        const w = g.next[u];
        if (w < 0 || !L.placed[u] || !L.placed[w] || g.nodes[u].cyc >= 0) continue;
        segs.push([L.X[u], L.Y[u], L.X[w], L.Y[w], u, w]);
      }
      const curves = [];   // polylines: [points, endpoint ids]
      // a dashed arrow with a route (one closing a loop among components) is that polyline, otherwise a segment
      (g.extra || []).forEach((x, ei) => {
        if (!L.placed[x.from] || !L.placed[x.to]) return;
        const r = L.routes && L.routes.get(ei);
        if (r) curves.push([r, [x.from, x.to]]);
        else segs.push([L.X[x.from], L.Y[x.from], L.X[x.to], L.Y[x.to], x.from, x.to]);
      });
      g.cycles.forEach((ids, ci) => {
        const geo = L.cycGeom[ci]; if (!geo || !ids.every(id => L.placed[id])) return;
        if (ids.length === 1) {
          const id = ids[0], a = L.ANG[id], cx = L.X[id] + 9.5 * Math.cos(a), cy = L.Y[id] + 9.5 * Math.sin(a), pts = [];
          for (let k = 0; k <= 32; k++) pts.push([cx + 8 * Math.cos(2 * Math.PI * k / 32), cy + 8 * Math.sin(2 * Math.PI * k / 32)]);
          curves.push([pts, [id]]);
          return;
        }
        for (let i = 0; i < ids.length; i++) {
          const a0 = L.ANG[ids[i]]; let a1 = L.ANG[ids[(i + 1) % ids.length]]; while (a1 <= a0) a1 += 2 * Math.PI;
          const pts = []; for (let k = 0; k <= 16; k++) { const a = a0 + (a1 - a0) * k / 16; pts.push([geo[0] + geo[2] * Math.cos(a), geo[1] + geo[2] * Math.sin(a)]); }
          curves.push([pts, [ids[i], ids[(i + 1) % ids.length]]]);
        }
      });
      for (const [pts, ends] of curves) for (let k = 0; k + 1 < pts.length; k++) {
        // the first and last pieces of a ring arc touch its cycle points; a loop touches nothing but its point
        const e = [k === 0 ? ends[0] : -1, k + 2 === pts.length ? ends[ends.length - 1] : -1];
        segs.push([pts[k][0], pts[k][1], pts[k + 1][0], pts[k + 1][1], e[0], e[1], ends]);
      }
      const orient = (ax, ay, bx, by, cx, cy) => (bx - ax) * (cy - ay) - (by - ay) * (cx - ax);
      const hit = (s, t) => {
        const d1 = orient(s[0], s[1], s[2], s[3], t[0], t[1]), d2 = orient(s[0], s[1], s[2], s[3], t[2], t[3]);
        const d3 = orient(t[0], t[1], t[2], t[3], s[0], s[1]), d4 = orient(t[0], t[1], t[2], t[3], s[2], s[3]);
        return ((d1 > 0 && d2 < 0) || (d1 < 0 && d2 > 0)) && ((d3 > 0 && d4 < 0) || (d3 < 0 && d4 > 0));
      };
      const owner = s => s[6] || [s[4], s[5]];
      let count = 0;
      const pairs = new Set();
      for (let i = 0; i < segs.length; i++) for (let j = i + 1; j < segs.length; j++) {
        const s = segs[i], t = segs[j], os = owner(s), ot = owner(t);
        if (os === ot) continue;   // pieces of the same curve
        if (os.some(a => a >= 0 && ot.includes(a))) continue;   // curves that share an endpoint
        if (!hit(s, t)) continue;
        const key = (s[6] ? 'c' + s[6].join('.') : 'e' + s[4] + '.' + s[5]) + '|' + (t[6] ? 'c' + t[6].join('.') : 'e' + t[4] + '.' + t[5]);
        if (!pairs.has(key)) { pairs.add(key); count++; }
      }
      return count;
    }
    const t0 = performance.now();
    let R = await T.run(input);
    // then: type new parameter values into the bar after loading, as a user would, and wait for the new result
    for (const [name, value] of Object.entries((then && then.params) || {})) {
      const el = document.querySelector('[data-pt="' + name + '"]');
      if (!el) throw new Error('no box for parameter ' + name);
      const before = T.state.res;
      el.value = value; el.dispatchEvent(new Event('input', { bubbles: true }));
      for (let k = 0; T.state.res === before; k++) { if (k > 600) throw new Error('no result after setting ' + name); await new Promise(r => setTimeout(r, 25)); }
      R = T.state.res;
    }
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
    // (counting takes time quadratic in the nodes: skipped for the huge rings of Z/n, n > 4500, drawn without trees)
    if (R.graph && R.layout && R.graph.nodes.length <= 4500) out.crossings = countCrossings(R.graph, R.layout);
    // the view on the diagram: how much of the canvas the laid-out picture fills (its larger side, as a fraction of
    // the canvas side) and how far its centre sits from the canvas centre (fractions of width and height)
    if (R.graph && R.layout && T.state.views.G) {
      const v = T.state.views.G, cv = document.querySelector('#cv').getBoundingClientRect(), [x0, y0, x1, y1] = R.layout.bbox;
      const sx = x => cv.width / 2 + (x - v.cx) * v.s, sy = y => cv.height / 2 + (y - v.cy) * v.s;
      out.view = { fill: Math.max((sx(x1) - sx(x0)) / cv.width, (sy(y1) - sy(y0)) / cv.height),
        offX: ((sx(x0) + sx(x1)) / 2 - cv.width / 2) / cv.width, offY: ((sy(y0) + sy(y1)) / 2 - cv.height / 2) / cv.height,
        inside: sx(x0) >= -1 && sx(x1) <= cv.width + 1 && sy(y0) >= -1 && sy(y1) <= cv.height + 1 };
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
  }, { input: c.input, julia: c.julia || null, then: c.then || null });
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
    // where f fails to be continuous on [n[0], n[1]]: the point as a number, or an isolating interval's midpoint and width
    if (fn === 'certifyContinuity') {
      const r = E.certifyContinuity(ast, {}, [E.Q.int(n[0]), E.Q.int(n[1])]), N = E.Q.toNumber, at = r.at;
      return { kind: 'unit', ms: Math.round(performance.now() - t0), state: r.state, seq: !at ? [] : Array.isArray(at) ? [+((N(at[0]) + N(at[1])) / 2).toFixed(9), 'approx'] : [E.Q.str(at)] };
    }
    // the degree of f as a polynomial, or 'null'
    if (fn === 'censusDegree') return { kind: 'unit', ms: Math.round(performance.now() - t0), state: String(E.censusDegree(ast, {}, {})) };
    const r = E[fn](ast, {}, n);
    return { kind: 'unit', ms: Math.round(performance.now() - t0), state: r.state, ids: r.ids || null, reason: r.reason || null };
  }, u);
}
