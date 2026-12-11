// The quadratic-field descent (am_qd in pari/am.gp, WebAssembly PARI) against the Mordell table: y^2 = x^3 + k is
// Y^2 + D = X^3 with D = -k, so am_qd(-k, 1, 3) must return exactly the table's points for every settled row.
//   node tests/qdescent_validate.js <lo> <hi> <shard> <nshards> <out.jsonl> [capMs]
// Runs |k| in (lo, hi], both signs, k with (|k| mod nshards) = shard. Resumable. Unsettled rows are recorded.
const { Worker, isMainThread, parentPort } = require('worker_threads');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const solveOne = (k, run) => { const out = run(`print(am_js(am_qd(${-k}, 1, 3)))`).trim().split('\n').pop(); if (!/^\[.*\]$/.test(out)) return { err: 'PARI: ' + out.slice(0, 200) };
  const r = JSON.parse(out), sols = r[r[0] === 'split' ? 7 : 10], cases = r[r[0] === 'split' ? 6 : 9];
  const m = new Map(); for (const [Y, X] of sols) { const y = BigInt(Y) < 0n ? -BigInt(Y) : BigInt(Y); m.set(X + ',' + y, [X, String(y)]); }
  return { kind: r[0], cases: cases.length, thue: cases.filter(c => c.includes('thue')).length, pts: [...m.values()].sort((p, q) => (BigInt(p[0]) < BigInt(q[0]) ? -1 : 1)) }; };
if (!isMainThread) { (async () => { const run = await require(path.join(__dirname, 'pari_node.js'))(); parentPort.on('message', k => { const t = Date.now(); let r; try { r = solveOne(k, run); } catch (e) { r = { err: String(e && e.message || e) }; } r.k = k; r.ms = Date.now() - t; parentPort.postMessage(r); }); parentPort.postMessage({ ready: true }); })(); }
else { const [lo, hi, sh, ns, out, cap] = process.argv.slice(2); const capMs = +(cap || 60000);
  const data = path.join(__dirname, '..', 'data'), load = f => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString());
  const T = new Map(); const add = t => { for (const [k, v] of Object.entries(t.points)) T.set(k, v.p); };
  add(load(path.join(data, 'mordell10000.json.gz'))); for (const f of fs.readdirSync(path.join(data, 'mordell-ext'))) if (f.endsWith('.json.gz')) add(load(path.join(data, 'mordell-ext', f)));
  const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).k) : []);
  const ks = []; for (let n = +lo + 1; n <= +hi; n++) if (n % +ns === +sh) for (const k of [n, -n]) if (!done.has(k)) ks.push(k);
  let i = 0, w = null, timer = null, cur = null; const tally = { ok: 0, DIFF: 0, unsettled: 0, timeout: 0, err: 0 };
  const rec = r => { const tp = T.get(String(r.k)); r.st = r.err ? (r.err === 'timeout' ? 'timeout' : 'err') : !tp ? 'unsettled' : JSON.stringify(tp.map(p => p.map(String))) === JSON.stringify(r.pts) ? 'ok' : 'DIFF';
    tally[r.st]++; if (r.st === 'DIFF') { r.table = tp; console.log('DIFF', JSON.stringify(r)); } if (r.st === 'err') console.log('ERR', JSON.stringify(r)); if (r.st === 'ok') delete r.pts; fs.appendFileSync(out, JSON.stringify(r) + '\n'); };
  const next = () => { if (i >= ks.length) { console.log('done', JSON.stringify(tally)); process.exit(0); } cur = ks[i++]; timer = setTimeout(() => { w.terminate(); w = null; rec({ k: cur, err: 'timeout', ms: capMs }); start(); }, capMs); w.postMessage(cur); };
  const start = () => { w = new Worker(__filename); w.on('message', r => { if (r.ready) return next(); clearTimeout(timer); rec(r); if (i % 1000 === 0) console.log(i, '/', ks.length, JSON.stringify(tally)); next(); }); };
  start(); }
