// The runtime Mordell solver (cubic forms of discriminant -108k, then Thue equations in the WebAssembly PARI) against
// the Mordell table. Every settled row must give exactly the table's points; unsettled rows are recorded.
//   node tests/mordell_thue_validate.js <lo> <hi> <shard> <nshards> <out.jsonl> [capMs]
// Runs |k| in (lo, hi], both signs, k with (|k| mod nshards) = shard. PARI runs in a worker thread that is ended when one
// curve passes capMs (default 60000), as in the page. Resumable: curves already in <out.jsonl> are skipped.
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const fs = require('fs'), path = require('path'), zlib = require('zlib');
const DE = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const solveOne = (k, run) => { const r = DE.mordellForms(k); if (!r || r.tooBig) return { err: 'too big' }; const X = new Map(); let red = 0;
  for (const F of r.forms) { const sp = DE.cubicFormSplit(F); let sols;
    if (sp) { if (sp.unknown) return { err: 'split failed ' + F }; red++; sols = sp.sols; }
    else { const out = run(`print(thue(thueinit(${F[0]}*x^3+(${F[1]})*x^2+(${F[2]})*x+(${F[3]}),1),1))`).trim().split('\n').pop(); if (!/^\[.*\]$/.test(out)) return { err: 'PARI: ' + out.slice(0, 200) }; sols = JSON.parse(out); }
    for (const [u, v] of sols) { const p = DE.mordellFromForm(F, u, v, k); if (!p) return { err: `bad map ${F} ${u},${v}` }; X.set(String(p[0]), p); } }
  return { forms: r.forms.length, red, pts: [...X.values()].sort((p, q) => (p[0] < q[0] ? -1 : 1)).map(p => [String(p[0]), String(p[1])]) }; };
if (!isMainThread) { (async () => { const run = await require(path.join(__dirname, 'pari_node.js'))(); parentPort.on('message', k => { const t = Date.now(); let r; try { r = solveOne(BigInt(k), run); } catch (e) { r = { err: String(e && e.message || e) }; } r.k = k; r.ms = Date.now() - t; parentPort.postMessage(r); }); parentPort.postMessage({ ready: true }); })(); }
else { const [lo, hi, sh, ns, out, cap] = process.argv.slice(2); const capMs = +(cap || 60000);
  const data = path.join(__dirname, '..', 'data'), load = f => JSON.parse(zlib.gunzipSync(fs.readFileSync(f)).toString());
  const T = new Map(); const add = t => { for (const [k, v] of Object.entries(t.points)) T.set(k, v.p); };
  add(load(path.join(data, 'mordell10000.json.gz'))); for (const f of fs.readdirSync(path.join(data, 'mordell-ext'))) if (f.endsWith('.json.gz')) add(load(path.join(data, 'mordell-ext', f)));
  const done = new Set(fs.existsSync(out) ? fs.readFileSync(out, 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l).k) : []);
  const ks = []; for (let n = +lo + 1; n <= +hi; n++) if (n % +ns === +sh) for (const k of [n, -n]) if (!done.has(k)) ks.push(k);
  let i = 0, w = null, timer = null, cur = null; const tally = { ok: 0, DIFF: 0, unsettled: 0, timeout: 0, err: 0 };
  const rec = r => { const tp = T.get(String(r.k)); r.st = r.err ? (r.err === 'timeout' ? 'timeout' : 'err') : !tp ? 'unsettled' : JSON.stringify(tp.map(p => p.map(String))) === JSON.stringify(r.pts) ? 'ok' : 'DIFF';
    tally[r.st]++; if (r.st === 'DIFF') { r.table = tp; console.log('DIFF', JSON.stringify(r)); } if (r.st === 'ok') delete r.pts; fs.appendFileSync(out, JSON.stringify(r) + '\n'); };
  const next = () => { if (i >= ks.length) { console.log('done', JSON.stringify(tally)); process.exit(0); } cur = ks[i++]; timer = setTimeout(() => { w.terminate(); w = null; rec({ k: cur, err: 'timeout', ms: capMs }); start(); }, capMs); w.postMessage(cur); };
  const start = () => { w = new Worker(__filename); w.on('message', r => { if (r.ready) return next(); clearTimeout(timer); rec(r); if (i % 2000 === 0) console.log(i, '/', ks.length, JSON.stringify(tally)); next(); }); };
  start(); }
