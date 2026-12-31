{
const DE = makeEngine();
const BREMNER = /*__BREMNER__*/null; // Mordell-Weil data for the Bremner-Macleod curves E_N, N <= 200 (sage/bremner_table.py)
let MT = /*__MORDELL__*/null; // proven integral points on y^2 = x^3 + k, 0 < |k| <= MT.N (Sage)
const PARI_BASE = (b => { try { return b ? new URL(b, location.href).href : null; } catch (e) { return null; } })(/*__PARI_BASE__*/null); // where pari.js, pari.wasm.gz and am.gp live

/* Elliptic curve lookup. The LMFDB's API sends no CORS header, so a page on another site cannot read it; the Analyzer
   keeps its own copy of the LMFDB's source instead (Cremona's tables, built by sage/ecdata_build.py into data/ec/:
   one small gzip file per group of curves, found by a hash of the minimal model). One file is fetched per analyzed
   curve; nothing is sent to the LMFDB. See NOTES.md "Curve database". */
const EC_URLS = /*__ECDATA_URLS__*/null; // directories holding a table (trailing slash), best first: the full one (its own repo,
// alonamit1729/affinemess-ecdata, all conductors below 500000), then the small one in data/ec (below 10000)
let EC_URL = null, EC_MAN = null, EC_TRIED = false; const EC_SHARDS = new Map(), EC_MORE = new Map();
const ecHash = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
async function ecFetch(url, gz, ms) {
  const ac = typeof AbortController === 'function' ? new AbortController() : null; const t = ac ? setTimeout(() => ac.abort(), ms) : null;
  try { const r = await fetch(url, ac ? { signal: ac.signal } : undefined); if (!r.ok) throw new Error('HTTP ' + r.status);
    return await (gz ? new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json() : r.json()); }
  finally { if (t) clearTimeout(t); }
}
// { status: 'hit', key, row, below } | { status: 'miss', below } (not among the curves of conductor < below) | { status: 'unavailable' }
async function ecLookup(ainvs, ms = 6000) {
  if (!EC_URLS || typeof DecompressionStream !== 'function' || typeof fetch !== 'function') return { status: 'unavailable' };
  const key = ainvs.join(',');
  try {
    if (!EC_MAN && !EC_TRIED) { EC_TRIED = true; // the first table that answers is used for the rest of the visit
      for (const u of EC_URLS) { try { const m = await ecFetch(u + 'manifest.json', false, ms); if (m && m.shards > 0 && m.conductor_below) { EC_MAN = m; EC_URL = u; break; } } catch (e) { /* next */ } } }
    if (!EC_MAN) return { status: 'unavailable' };
    const i = ecHash(key) % EC_MAN.shards;
    if (!EC_SHARDS.has(i)) { if (EC_SHARDS.size > 8) EC_SHARDS.clear(); EC_SHARDS.set(i, await ecFetch(EC_URL + i + (EC_MAN.plain ? '.json' : '.json.gz'), !EC_MAN.plain, ms)); } // plain: the artifact's copy (claude.ai serves no .gz files)
    const row = EC_SHARDS.get(i)[key];
    if (row) return { status: 'hit', key, row, below: EC_MAN.conductor_below };
    // further tables named by the manifest ("more"): the LMFDB's curves beyond Cremona's range (prime and 7-smooth conductors)
    let more = false;
    for (const d of EC_MAN.more || []) { try {
      if (!EC_MORE.has(d)) EC_MORE.set(d, await ecFetch(EC_URL + d + 'manifest.json', false, ms));
      const m = EC_MORE.get(d); const sh = await ecFetch(EC_URL + d + (ecHash(key) % m.shards) + '.json.gz', true, ms); more = true;
      if (sh[key]) return { status: 'hit', key, row: sh[key], below: EC_MAN.conductor_below, lmfdb: true };
    } catch (e) { console.warn('curve database (more)', e); } }
    return { status: 'miss', below: EC_MAN.conductor_below, more };
  } catch (e) { console.warn('curve database', e); return { status: 'unavailable' }; }
}
const MT_URL = /*__MORDELL_URL__*/null; // site build: the table is fetched (gzip) instead of inlined
const MT_EXT = /*__MORDELL_EXT__*/null; // extension shards, MT_EXT.lo < |k| <= MT_EXT.N, one per MT_EXT.step of |k|: { lo, N, step, url } (site: fetched) or { lo, N, step, b64: [...] } (artifact: inlined gzip); loaded on first use
const MTX = { d: {}, st: {}, pr: {}, pending: 0 }; // rows of the loaded shards; st[i] = 'loading' | 'ok' | 'fail'
function mtRowsOf(raw) { const d = {}; for (const [k, v] of Object.entries(raw.points)) d[k] = [v.r, v.t, v.m, v.p.flat()].concat('g' in v ? [v.g, v.T] : []); return d; }
function mtShard(k) { // index of the extension shard holding k, or -1
  if (!MT_EXT || typeof DecompressionStream !== 'function') return -1; let a; try { a = BigInt(k); } catch (_) { return -1; } if (a < 0n) a = -a;
  return a > BigInt(MT_EXT.lo) && a <= BigInt(MT_EXT.N) ? Number((a - BigInt(MT_EXT.lo) - 1n) / BigInt(MT_EXT.step)) : -1; }
function mtState(k) { const i = mtShard(k); return i < 0 ? 'none' : (MTX.st[i] || 'idle'); }
function mtN() { return MT_EXT ? MT_EXT.N : MT ? MT.N : 0; } // the table covers 0 < |k| <= mtN()
function mtGet(k) { // the table's row for y^2 = x^3 + k; a first lookup in an extension shard starts loading it and the analysis is redone when it arrives
  const key = String(k); if (MT && MT.d[key]) return MT.d[key]; if (MTX.d[key]) return MTX.d[key];
  const i = mtShard(key); if (i < 0 || MTX.st[i]) return undefined;
  MTX.st[i] = 'loading'; MTX.pending++;
  const body = MT_EXT.b64 ? Promise.resolve(new Blob([Uint8Array.from(atob(MT_EXT.b64[i]), c => c.charCodeAt(0))]).stream()) : fetch(MT_EXT.url + String(i).padStart(2, '0') + '.json.gz').then(r => { if (!r.ok) throw new Error(r.status); return r.body; });
  MTX.pr[i] = body.then(b => new Response(b.pipeThrough(new DecompressionStream('gzip'))).json()).then(raw => { Object.assign(MTX.d, mtRowsOf(raw)); MTX.st[i] = 'ok'; }).catch(() => { MTX.st[i] = 'fail'; })
    .then(() => { MTX.pending--; if (!S.dirty) run(); });
  return undefined; }
async function mtGetWait(k) { const e = mtGet(k); if (e) return e; const i = mtShard(String(k)); if (i >= 0 && MTX.pr[i]) await MTX.pr[i]; return mtGet(k); }
const GGC_B64 = /*__GGCLASS__*/null, GGC_URL = /*__GGCLASS_URL__*/null; // Grechuk–Go classification lookup (certs/make_classification.py)
let GGC = null; // { rows: Map key -> 'id|method index[|x,y]', methods, lean }
function ggClassKey(P) { // same key as certs/make_classification.py: content removed, least string over signs, swap, overall sign
  if (!P || P.eqs.length !== 1 || P.vars.length !== 2 || P.domain !== 'Z') return null;
  const ts = P.eqs[0].terms.filter(t => t.c !== 0n);
  if (!ts.length || !ts.some(t => t.e[0] > 0) || !ts.some(t => t.e[1] > 0) || ts.some(t => (t.c < 0n ? -t.c : t.c) > 10n ** 9n)) return null;
  let g = 0n; for (const t of ts) { let a = t.c < 0n ? -t.c : t.c, b = g; while (b) [a, b] = [b, a % b]; g = a; }
  let best = null;
  for (const sw of [0, 1]) for (const sx of [1n, -1n]) for (const sy of [1n, -1n]) for (const s of [1n, -1n]) {
    const arr = ts.map(t => { const [i, j] = t.e; const c = t.c / g * s * (i % 2 ? sx : 1n) * (j % 2 ? sy : 1n); return sw ? [j, i, c] : [i, j, c]; });
    arr.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
    const k = arr.map(([i, j, c]) => `${c},${i},${j}`).join(';');
    if (best === null || k < best) best = k;
  }
  return best;
}
function ggcLookup(P) {
  if (!GGC || S.noCite) return null; const k = ggClassKey(P); if (!k) return null; const r = GGC.rows.get(k); if (!r) return null;
  const [id, mi, w] = r.split('|'); const m = GGC.methods[+mi]; const lean = GGC.lean[k];
  return { id, m, w: w ? w.split(',') : null, lean: lean ? { dir: lean.split('|')[0], how: lean.split('|')[1] } : null, h35: id.startsWith('H') };
}
// the five equations of Grechuk–Go Table 3 (§5, cubic reciprocity): proved insoluble there, not replayed here
const GG_TABLE3 = { '-2,0,0;-1,0,1;-1,0,2;-1,0,3;-1,1,0;-1,4,0': 'y^3 - y^2 + y = x^4 + x + 2', '-2,0,0;-1,0,1;-1,0,4;-1,1,0;1,1,1;1,3,0': 'y^3 + xy - y = x^4 + x + 2',
  '-4,0,0;-1,0,1;-1,0,3;-1,1,1;-1,4,0': 'y^3 + xy + y = x^4 + 4', '-4,0,0;-1,0,1;1,0,3;-1,1,1;-1,4,0': 'y^3 + xy - y = x^4 + 4', '-4,0,0;-1,0,1;1,0,3;-1,1,1;1,4,0': 'y^3 + xy - y = x^4 - 4' };
const GG_REPO = 'https://github.com/II-eugene-II/diophantine-certificates';
function ggcCite(g) { // the citation, as prose for rich()
  const rep = g.h35 ? `Grechuk–Go classification reports: the report through size H = 35 (v1.1, October 2026), class ${g.id}` : `Grechuk–Go classification reports: the report through length 12 (v1.2, November 2026), class ${g.id}`;
  const how = g.m === 'OPEN' || g.m === 'H<=35 report' ? '' : g.m === 'transported from the H<=35 report' ? ' (proof transported from the H = 35 report)' : `, method “${g.m}”`;
  const lean = g.lean ? ` This is one of the 210 equations with a self-contained proof (${g.lean.how.toLowerCase()}) and a Lean 4 formalization, folder \`${g.lean.dir}\` of II-eugene-II/diophantine-certificates.` : '';
  return `${rep}${how}. Companion to arXiv:2610.18916.${lean}`;
}
async function ggcLoad() {
  if (GGC || typeof DecompressionStream !== 'function' || !(GGC_B64 || GGC_URL)) return;
  const body = GGC_B64 ? new Blob([Uint8Array.from(atob(GGC_B64), c => c.charCodeAt(0))]).stream() : (await fetch(GGC_URL).then(r => { if (!r.ok) throw new Error(r.status); return r.body; }));
  const raw = await new Response(body.pipeThrough(new DecompressionStream('gzip'))).json();
  const rows = new Map(); for (const line of raw.rows.split('\n')) { const i = line.indexOf('|'); rows.set(line.slice(0, i), line.slice(i + 1)); }
  GGC = { rows, methods: raw.methods, lean: raw.lean };
}
// On affinemess.com there is no window.claude: no Ask Claude, no shared log; contributed solutions are kept for the visit
const IN_CLAUDE = typeof window.claude === 'object' && !!window.claude && typeof window.claude.use === 'function';
const $ = (s, r = document) => r.querySelector(s);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const today = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
// Chrome's MathML ignores mathvariant other than "normal": write blackboard, fraktur and script letters as Unicode characters
const MATH_ALPHA = {
  'double-struck': { up: 0x1D538, lo: 0x1D552, dg: 0x1D7D8, ex: { C: 0x2102, H: 0x210D, N: 0x2115, P: 0x2119, Q: 0x211A, R: 0x211D, Z: 0x2124 } },
  'fraktur': { up: 0x1D504, lo: 0x1D51E, ex: { C: 0x212D, H: 0x210C, I: 0x2111, R: 0x211C, Z: 0x2128 } },
  'script': { up: 0x1D49C, lo: 0x1D4B6, ex: { B: 0x212C, E: 0x2130, F: 0x2131, H: 0x210B, I: 0x2110, L: 0x2112, M: 0x2133, R: 0x211B, e: 0x212F, g: 0x210A, o: 0x2134 } }
};
function mathAlpha(html) {
  return html.replace(/<mi mathvariant="(double-struck|fraktur|script)">([A-Za-z0-9]+)<\/mi>/g, (m, v, txt) => {
    const t = MATH_ALPHA[v]; const out = [...txt].map(ch => { if (t.ex[ch]) return String.fromCodePoint(t.ex[ch]); const c = ch.charCodeAt(0);
      if (c >= 65 && c <= 90) return String.fromCodePoint(t.up + c - 65); if (c >= 97 && c <= 122) return String.fromCodePoint(t.lo + c - 97); if (c >= 48 && c <= 57 && t.dg) return String.fromCodePoint(t.dg + c - 48); return ch; }).join('');
    return `<mi mathvariant="normal">${out}</mi>`; });
}
function tex(s, display) {
  if (window.katex) { try { // KaTeX's own HTML once its stylesheet is in (window.__katexCss); browser MathML until then
    const h = katex.renderToString(String(s), { output: window.__katexCss ? 'html' : 'mathml', throwOnError: false, displayMode: !!display });
    return (window.__katexCss ? h : mathAlpha(h)).replace(/\n/g, ' '); /* no raw newlines: prose turns them into <br>, which breaks the SVG paths of sqrt */ } catch (e) { /* fall through */ } }
  const plain = String(s).replace(/\\left|\\right|\\[,; ]|\\ /g, '').replace(/\\tfrac\{([^}]*)\}\{([^}]*)\}/g, '$1/$2').replace(/\\cdot/g, '·').replace(/\\mathbb\{([A-Za-z])\}/g, (m, c) => mathAlpha(`<mi mathvariant="double-struck">${c}</mi>`).replace(/<[^>]+>/g, '')).replace(/[{}]/g, '').replace(/\\/g, '');
  return '<span class="mv">' + esc(plain) + '</span>';
}
function renderStaticTex() { document.querySelectorAll('.tex[data-tex]').forEach(el => { el.innerHTML = tex(el.dataset.tex); }); }
/* Claude's prose: escape, then typeset $...$ and $$...$$ */
// a general-solution line: display math, or prose with inline $math$ when it starts with 'P:' (prose must wrap, display math does not)
// a huge integer, abbreviated for TeX: its first and last 20 digits
const BIG_DIGITS = 400;
function abbrevTex(n) { const s = (n < 0n ? -n : n).toString(); return (n < 0n ? '-' : '') + (s.length <= 48 ? s : `${s.slice(0, 20)}\\ldots${s.slice(-20)}`); }
// Archimedes' cattle problem: the reduction to Pell, and the smallest herd computed exactly (shown abbreviated)
// Full numbers. Huge values are shown by their first and last digits; next to them a button saves every digit as a text file.
const FULL = new Map();
const BM_FILES = /*__BM_FILES__*/null; // folder with data/bremner/N<N>.txt (smallest solutions of 6,001 to 260,000 digits; sage/bremner_fulltext.py)
const BM_FILE_LO = 6001, BM_FILE_HI = 260000;
function fullBtn(key, filename, textFn, label) { FULL.set(key, { filename, textFn }); return `<button class="am-btn fullnum" data-full="${esc(key)}" title="Save every digit as a text file">${esc(label || 'Full numbers (.txt)')}</button>`; }
function fullText(headLines, pairs) { return headLines.map(l => '# ' + l).join('\n') + '\n\n' + pairs.map(([n, v]) => `${n} = ${v}\n\n`).join(''); }
const FULL_BY = 'From the Diophantine Analyzer, https://affinemess.com/#applets/diophantine-analyzer';
async function saveText(name, data, btn) {
  const say = t => { if (btn) { const o = btn.textContent; btn.textContent = t; setTimeout(() => { btn.textContent = o; }, 2500); } };
  if (IN_CLAUDE) { try { const dl = await claude.use('downloads'); if (dl) { await dl.save({ filename: name, data }); return; } } catch (e) { /* declined or unavailable: copy instead */ }
    try { await navigator.clipboard.writeText(data); say('Copied'); } catch (e) { say('Not available here'); } return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/plain' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('[data-full]'); if (!b) return; const f = FULL.get(b.dataset.full); if (!f) return; let text; try { text = f.textFn(); } catch (err) { return; } saveText(f.filename, text, b); });
const longNum = v => { const neg = v[0] === '-', d = neg ? v.slice(1) : v; return d.length <= 120 ? v : `${neg ? '-' : ''}${d.slice(0, 24)}…${d.slice(-24)}`; };
let CATTLE = null;
function cattleLines(m) {
  try { if (!CATTLE) CATTLE = DE.cattleHerd(); } catch (e) { return ''; } const h = CATTLE; if (!h) return '';
  const F = DE.buildProblem(m.f.eqs), un = {}; F.vars.forEach((v, i) => { un[v] = { name: DE.varTex(S.P.vars[m.perm[i]]), neg: m.sgn[i] < 0n }; });
  const nm = v => un[v] ? un[v].name : v, val = (v, x) => un[v] && un[v].neg ? -x : x;
  const fmt = n => n.toLocaleString('en-US'), V = DE.CATTLE_V, [W, B, D, Y, w, b, d, y] = ['W', 'B', 'D', 'Y', 'w', 'b', 'd', 'y'].map(nm), M = nm('m'), N = nm('n');
  const lead = (() => { const t = h.total.toString(); return t[0] + '.' + t.slice(1, 7) + '\\cdot 10^{' + (t.length - 1) + '}'; })();
  const lines = [
    `P:**The reduction.** The seven linear relations say that every herd is a multiple $k$ of the smallest one, $(${[W, B, D, Y, w, b, d, y].join(', ')}) = k\\,(${V.join(', ')})$, which has ${fmt(50389082)} cattle. Then $${W} + ${B} = 17826996\\,k = 2^2\\cdot 3\\cdot 11\\cdot 29\\cdot 4657\\,k$ is a square exactly when $k = 4456749\\,s^2$ (with $4456749 = 3\\cdot 11\\cdot 29\\cdot 4657$, and then $${M} = 8913498\\,s$), and $${D} + ${Y} = 11507447\\,k = ${N}(${N}+1)/2$ becomes`,
    `(2${N} + 1)^2 - 410286423278424\\,s^2 = 1,`,
    `P:a Pell equation, with $410286423278424 = 9314^2\\cdot 4729494$. Its fundamental solution is`,
    `2${N} + 1 + s\\sqrt{410286423278424} = \\varepsilon_0^{${h.pb.k}},\\qquad \\varepsilon_0 = x_0 + y_0\\sqrt{4729494},`,
    `P:where $x_0 = ${h.pb.x0}$ and $y_0 = ${h.pb.y0}$ is the fundamental solution of $x^2 - 4729494\\,y^2 = 1$, and ${h.pb.k} is the smallest power whose $y$ is divisible by 9314. Computed exactly by the Analyzer: $s = ${abbrevTex(h.s)}$ (${fmt(h.pb.digitsY)} digits). Higher powers give the larger herds, so there are infinitely many.`,
    `P:**The smallest herd** (first and last 20 digits of each count): ${[[W, h.herd[0], 'W'], [B, h.herd[1], 'B'], [D, h.herd[2], 'D'], [Y, h.herd[3], 'Y'], [w, h.herd[4], 'w'], [b, h.herd[5], 'b'], [d, h.herd[6], 'd'], [y, h.herd[7], 'y']].map(([t, x, v]) => `$${t} = ${abbrevTex(val(v, x))}$`).join(', ')}; in all $${abbrevTex(h.total)}$, a number with ${fmt(h.total.toString().length)} digits, about $${lead}$.${h.ok ? ' The Analyzer checked all nine equations exactly.' : ''}`,
    { full: 'cattle', filename: 'archimedes-cattle-smallest-herd.txt', label: 'Full numbers (.txt, 1.9 MB)', textFn: () => fullText(["Archimedes' cattle problem: the smallest herd, every digit.", 'Computed exactly; all nine conditions checked.', FULL_BY], [...[['W', 0], ['B', 1], ['D', 2], ['Y', 3], ['w', 4], ['b', 5], ['d', 6], ['y', 7]].map(([v, i]) => [nm(v).replace(/[\\{}]/g, ''), String(val(v, h.herd[i]))]), ['total', String(h.total)]]) }];
  return lines.map(paramLine).join('');
}
function paramLine(l) { if (l && l.full) return `<div class="paramtext"><p>${fullBtn(l.full, l.filename, l.textFn, l.label)}</p></div>`; return String(l).startsWith('P:') ? `<div class="paramtext">${rich(String(l).slice(2))}</div>` : `<div class="bigeq param">${tex(l)}</div>`; }
function rich(s) {
  const out = []; const str = String(s || '');
  const re = /\$\$([\s\S]+?)\$\$|\$([^$\n]+?)\$/g; let last = 0, m;
  while ((m = re.exec(str))) { out.push(proseHtml(str.slice(last, m.index))); out.push(m[1] ? tex(m[1], true) : tex(m[2])); last = re.lastIndex; }
  out.push(proseHtml(str.slice(last)));
  return out.join('').split(/\n{2,}/).map(p => '<p>' + p.replace(/\n/g, '<br>') + '</p>').join('');
}
/* ---------------- plain-text mathematics in prose -> KaTeX ----------------
   Prose written with Unicode math (y² = x³ − 5, 0 < |k| ≤ 10⁷, x² − 34y² = −1, k ≡ ±4 (mod 9), Z[√−k]) is found by
   uniMathSplit and typeset through tex(), so every formula on the page is set by KaTeX (Alon, 2026-12-06). A run of
   math tokens (one-letter variables, numbers, operators, super/subscripts, brackets) becomes a formula when it holds
   a relation or a clearly mathematical sign; English words end a run. Text inside $...$ never reaches this. */
const UM_SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', 'ⁿ': 'n', 'ˣ': 'x', 'ʸ': 'y', 'ᵐ': 'm', 'ᵏ': 'k', 'ᵖ': 'p', 'ᵠ': 'q', '⁺': '+', '⁻': '-' };
const UM_SUB = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', 'ₙ': 'n', 'ₖ': 'k', 'ᵢ': 'i', 'ⱼ': 'j', 'ₘ': 'm', '₊': '+', '₋': '-' };
const UM_STOP = new Set(['a', 'A', 'I', 'is', 'an', 'and', 'or', 'of', 'to', 'in', 'on', 'at', 'by', 'for', 'the', 'its', 'it', 'as', 'be', 'if', 'no', 'not', 'has', 'are', 'so', 'iff', 'all', 'any', 'but', 'can', 'one', 'two', 'six', 'ten', 'how', 'who', 'was', 'via', 'per', 'see', 'set', 'two', 'yet', 'up', 'we', 'he', 'she', 'his', 'her', 'off', 'out', 'new', 'old', 'now', 'than', 'then', 'also', 'e.g', 'i.e', 'eq', 'p.', 'pp', 'ch', 'vol', 'no.', 'ed', 'eds', 'nr', 'st', 'nd', 'rd', 'th', 'til', 'av', 'de', 'la', 'le', 'en', 'et', 'al', 'und', 'der', 'die', 'das', 'von', 'van', 'du', 'des', 'sur', 'til']);
const UM_FUNC = { mod: '\\bmod', gcd: '\\gcd', lcm: '\\operatorname{lcm}', deg: '\\deg', log: '\\log', max: '\\max', min: '\\min' };
const UM_STRONG = /[²³⁴⁵⁶⁷⁸⁹⁰¹ⁿˣʸᵐᵏᵖᵠ₀-₉ₙₖᵢⱼₘ≤≥≡≢≠√^_𝔽ℤℚℝℂ⋯±∓=<>−∣∤]/u;
const UM_TOKEN = /([A-Za-zα-ωΑ-Ω]+)|(\d+(?:\.\d+)?)|([²³⁴⁵⁶⁷⁸⁹⁰¹ⁿˣʸᵐᵏᵖᵠ⁺⁻]+)|([₀-₉ₙₖᵢⱼₘ₊₋]+)|(\s+)|(.)/gu;
const UM_OK = new Set([...'+-−×·⋅/=<>≤≥≡≢≠±∓^_()[]{}|∣∤,…⋯√#!:\'*', '𝔽', 'ℤ', 'ℚ', 'ℝ', 'ℂ']);
function uniMathSplit(t) {
  const toks = []; let m; UM_TOKEN.lastIndex = 0;
  while ((m = UM_TOKEN.exec(t))) {
    const [s, w, num, sup, sub, sp] = m;
    let kind = 'x';
    if (w) kind = w.length === 1 && !UM_STOP.has(w) ? 'm' : UM_FUNC[w] ? 'm' : (w.length <= 3 && !UM_STOP.has(w.toLowerCase()) && /^[a-z]+$/.test(w)) ? 'w3' : 'x';
    else if (num || sup || sub) kind = 'm'; else if (sp) kind = 's'; else if (s === '*' && (t[m.index + 1] === '*' || t[m.index - 1] === '*')) kind = 'x'; else if (UM_OK.has(s)) kind = 'm';
    toks.push({ s, kind, i: m.index });
  }
  const nsp = (k, d) => { for (let q = k + d; q >= 0 && q < toks.length; q += d) if (toks[q].kind !== 's') return toks[q]; return null; };
  const glued = k => toks[k + 1] && /^[\^_²³⁴⁵⁶⁷⁸⁹⁰¹ⁿˣʸᵐᵏᵖᵠ₀-₉ₙₖᵢⱼₘ]/u.test(toks[k + 1].s);
  for (let k = 0; k < toks.length; k++) {
    const t0 = toks[k];
    // a word of one to three letters glued to a power or index is math (Ax^p, By^q, xy²)
    if (/^[A-Za-z]{1,3}$/.test(t0.s) && glued(k)) { t0.kind = 'm'; continue; }
    // an underscore inside a file name (replay_card.py) is not an index
    if (t0.s === '_' && toks[k - 1] && /^[A-Za-z]{2,}$/.test(toks[k - 1].s) && toks[k + 1] && /^[A-Za-z]{2,}$/.test(toks[k + 1].s)) { t0.kind = 'x'; continue; }
    // "a"/"A" is a variable when an operator is next to it (with a = 2, c·A^n), not in "is a sum"
    if ((t0.s === 'a' || t0.s === 'A') && t0.kind === 'x') {
      const p1 = nsp(k, -1), n1 = nsp(k, 1), n2 = n1 && nsp(toks.indexOf(n1), 1);
      if ([p1, n1].some(x => x && x.kind === 'm' && UM_STRONG.test(x.s)) || (n1 && n1.kind === 'm' && n2 && /^[₀-₉ₙₖᵢⱼₘ]/u.test(n2.s))) t0.kind = 'm';
    }
    // " · " with spaces on both sides separates items (Integer solutions · x ≥ 0 · gcd = 1)
    if (t0.s === '·' && toks[k - 1] && toks[k - 1].kind === 's' && toks[k + 1] && toks[k + 1].kind === 's') t0.kind = 'x';
  }
  // a short lowercase word (xy, xyz) counts as math only when it touches a superscript/operator or sits next to a relation
  for (let k = 0; k < toks.length; k++) if (toks[k].kind === 'w3') {
    const nb = [toks[k - 1], toks[k + 1], toks[k + 2], toks[k - 2]].filter(Boolean).filter(x => x.kind !== 's');
    toks[k].kind = nb.slice(0, 2).some(x => x.kind === 'm' && UM_STRONG.test(x.s)) || (toks[k + 1] && toks[k + 1].kind === 'm' && /^[²³⁴⁵⁶⁷⁸⁹⁰¹ⁿ₀-₉]/u.test(toks[k + 1].s)) ? 'm' : 'x';
  }
  const out = []; let k = 0, last = 0;
  while (k < toks.length) {
    if (toks[k].kind !== 'm') { k++; continue; }
    let j = k; while (j + 1 < toks.length && (toks[j + 1].kind === 'm' || (toks[j + 1].kind === 's' && toks[j + 2] && toks[j + 2].kind === 'm'))) j++;
    // trim punctuation at the ends, and brackets that do not match
    let a = k, b = j;
    const trimEnd = () => {
      for (;;) {
        while (b >= a && (/^[,:.'!*(\[]$/.test(toks[b].s) || toks[b].kind === 's')) b--;
        // a trailing "(1995)" or "(Lind 1940" group without mathematics is prose
        if (b >= a && toks[b].s === ')') { let q = b; while (q > a && toks[q].s !== '(') q--; const g = toks.slice(q, b + 1).map(x => x.s).join('');
          if (toks[q].s === '(' && q > a && toks[q - 1].kind === 's' && !UM_STRONG.test(g) && !/^\(\s*mod\b/.test(g)) { b = q - 1; continue; } }
        break;
      }
    };
    while (a <= b && /^[,:.')\]!*|]$/.test(toks[a].s)) a++;
    trimEnd();
    for (let guard = 0; guard < 6; guard++) {
      const seg = toks.slice(a, b + 1).map(x => x.s).join('');
      const bal = (o, c) => [...seg].filter(ch => ch === o).length - [...seg].filter(ch => ch === c).length;
      if (bal('(', ')') > 0 && toks[a].s === '(') { a++; continue; }
      if (bal('(', ')') < 0 && toks[b].s === ')') { b--; trimEnd(); continue; }
      if (bal('[', ']') > 0 && toks[a].s === '[') { a++; continue; }
      if (bal('[', ']') < 0 && toks[b].s === ']') { b--; trimEnd(); continue; }
      break;
    }
    // "335–367 (|k| ≤ 10⁴)": page numbers before a parenthesized formula stay prose
    { let q = a; while (q <= b && (toks[q].kind === 's' || /^[\d.,]+$/.test(toks[q].s))) q++;
      if (q > a && q <= b && toks[q].s === '(' && toks[b].s === ')' && toks[q - 1].kind === 's') a = q; }
    const seg = a <= b ? toks.slice(a, b + 1).map(x => x.s).join('') : '';
    const words = toks.slice(a, b + 1).filter(x => x.kind === 'm' && /^[A-Za-z]{2,}$/.test(x.s));
    // a lone variable in prose ("divides n", "for every x") is math too, but not p-adic, e.g., (b) or a contraction
    const lone = /^[b-df-hj-np-z]$/.test(seg) && (() => { const st = toks[a].i, pc = t[st - 1] || ' ', nc = t[st + 1] || ' ', nn = t[st + 2] || ' ';
      return !/[-‐'’.\w(]/.test(pc) && !/[-‐'’\w)]/.test(nc) && !(nc === '.' && /\w/.test(nn)); })();
    if (seg && (UM_STRONG.test(seg) || lone) && !(words.length && words.every(x => UM_FUNC[x.s]) && !/[=<>≤≥≡≠±∓^_²³⁴⁵⁶⁷⁸⁹⁰¹ⁿ√]/u.test(seg.replace(/mod|gcd/g, '')))) {
      const st = toks[a].i, en = toks[b].i + toks[b].s.length;
      if (st > last) out.push({ math: false, s: t.slice(last, st) });
      out.push({ math: true, s: uniToTex(seg) }); last = en;
    }
    k = j + 1;
  }
  if (last < t.length) out.push({ math: false, s: t.slice(last) });
  return out;
}
function uniToTex(s) {
  let r = s.replace(/\(\s*mod\s+([^()]+)\)/g, (m0, n) => `\\pmod{${n.trim()}}`);
  r = r.replace(/[²³⁴⁵⁶⁷⁸⁹⁰¹ⁿˣʸᵐᵏᵖᵠ⁺⁻]+/gu, m0 => `^{${[...m0].map(c => UM_SUP[c]).join('')}}`)
    .replace(/[₀-₉ₙₖᵢⱼₘ₊₋]+/gu, m0 => `_{${[...m0].map(c => UM_SUB[c]).join('')}}`)
    .replace(/\^\(([^()]*)\)/g, '^{$1}').replace(/\^([A-Za-z0-9]{2,})/g, '^{$1}').replace(/_([A-Za-z0-9]{2,})/g, '_{$1}')
    .replace(/√\s*(−|-)?\s*([A-Za-z0-9]+)/g, (m0, neg, x) => `\\sqrt{${neg ? '-' : ''}${x}}`)
    .replace(/\b(mod|gcd|lcm|deg|log|max|min)\b/g, w => UM_FUNC[w] + ' ')
    .replace(/𝔽/gu, '\\mathbb{F}').replace(/ℤ/g, '\\mathbb{Z}').replace(/ℚ/g, '\\mathbb{Q}').replace(/ℝ/g, '\\mathbb{R}').replace(/ℂ/g, '\\mathbb{C}')
    .replace(/−/g, '-').replace(/[·⋅]/g, '\\cdot ').replace(/×/g, '\\times ').replace(/\*/g, '\\cdot ').replace(/⋯/g, '\\cdots ').replace(/…/g, '\\ldots ')
    .replace(/≤/g, '\\le ').replace(/≥/g, '\\ge ').replace(/≢/g, '\\not\\equiv ').replace(/≡/g, '\\equiv ').replace(/≠/g, '\\ne ')
    .replace(/±/g, '\\pm ').replace(/∓/g, '\\mp ').replace(/∣/g, '\\mid ').replace(/∤/g, '\\nmid ').replace(/#/g, '\\#');
  return r;
}
// prose with **bold**, `code`, linked names, and plain-text formulas typeset by KaTeX
function proseHtml(t) {
  return String(t).split(/(`[^`]+`)/).map(part => /^`[^`]+`$/.test(part) ? '<code>' + esc(part.slice(1, -1)) + '</code>'
    : uniMathSplit(part).map(q => q.math ? tex(q.s) : linkNames(esc(q.s))).join('').replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>')).join('');
}
// a title, label or citation: formulas typeset, nothing linked
const mathText = t => uniMathSplit(String(t == null ? '' : t)).map(q => q.math ? tex(q.s) : esc(q.s)).join('');
/* author names in prose become links to the cited work */
const NAME_LINKS = [['Bugeaud–Mignotte–Siksek (2006)', 'bms2006'], ['Cohn (1992)', 'cohn92'], ['Cohn (1993)', 'cohn93'], ['Mignotte–de Weger (1996)', 'mdw96'], ['Bennett–Skinner (2004)', 'bennettskinner04'], ['Bennett\'s theorem (2001)', 'bennett01b'], ['Darmon–Merel (1997)', 'darmonmerel97'], ['Andreescu–Andrica', 'andreescuandrica15'], ['Ratcliffe–Grechuk', 'ratcliffegrechuk'], ['Conrad\'s note', 'conradx3'], ['Berndt–Galway 2000', 'berndtgalway'], ['Overholt 1993', 'overholt93'], ['Erdős–Selfridge 1975', 'erdosselfridge'], ['Heath-Brown 1994', 'heathbrown94'], ['Coates–Wiles', 'coateswiles'], ['Heegner 1952', 'heegner52'], ['Monsky 1990', 'monsky90'], ['Tian (2014)', 'tian14'], ["Koblitz's book", 'koblitz'], ['format is specified here', 'cardspec'], ['arXiv:2610.18916', 'grechukgo26'], ['this Colab notebook', 'replaynb'], ['replay_card.py', 'replaycard'], ['Grechuk–Go classification reports', 'ggreports'], ['The Ladies’ Diary', 'ryley1825'], ['Rowland (2005)', 'rowland05'], ['Richmond (1930)', 'richmond30'], ['Elsholtz–Tao', 'elsholtztao'], ['Stewart (1954)', 'stewart54'], ['Salez (2014)', 'salez14'], ['Mihnea–Dumitru (2025)', 'mihneadumitru25'], ['A002966', 'oeisA002966'], ['A002967', 'oeisA002967'], ['Bennett–Ghadermarzi', 'bennettghad'], ['Booker–Sutherland', 'boosuth'], ['Booker & Sutherland', 'boosuth'], ['Conrad I', 'conrad1'], ['Lander–Parkin–Selfridge', 'lps'], ['Brudno (1970, 1976)', 'brudno70'], ['Bremner (1981)', 'bremner81'], ['Amit (2026)', 'amit2610'], ['OEIS A359314', 'oeis359314'], ["Alpern's solver", 'alpern'], ["Conrad's Pell notes", 'conradpell2'], ['Elsenhans & Jahnel', 'elsenhans'], ['Huisman', 'huisman'], ['Bruin–Stoll', 'bruinstoll'], ['Epoch AI', 'epoch114'], ['Bremner–Macleod', 'bmcorr'], ['Grechuk–Ratcliffe', 'shortestcubic'], ['SymPy', 'sympydio'], ['PARI', 'pari'], ['LMFDB', 'lmfdb'], ['Selmer (1951)', 'selmer51'], ['Lectures on Elliptic Curves §18', 'cassels'], ["Selmer's example", 'selmerconrad'], ['MathOverflow discussion', 'mo2779'], ['Reichardt 1942', 'reichardt'], ['Elkies (1988)', 'elkies88'], ['Lander and Parkin, 1966', 'lp66'], ["Tunnell's theorem", 'tunnell'], ["Robertson's LMM algorithm", 'robertson'], ["Alpern's solver", 'alpern'], ["Conrad's Pell notes", 'conradpell2'], ["Mihăilescu's theorem", 'metsankyla'], ['Darmon–Granville', 'darmongranville'], ['Gebel–Pethő–Zimmer', 'gpz'], ['Tzanakis–de Weger', 'tzanakisdeweger'], ["Archimedes' cattle problem", 'cattlewiki'], ['Williams, German and Zarnke (1965)', 'wgz65'], ['Lenstra (2002)', 'lenstrapell'], ['Vardi (1998)', 'vardi98']];
function linkNames(html) {
  for (const [name, id] of NAME_LINKS) { const r = REFS[id]; if (!r || !/^https:\/\//.test(r.u || '')) continue; const e = esc(name); if (html.includes(e)) html = html.split(e).join(`<a href="${esc(r.u)}" target="_blank" rel="noopener">${e}</a>`); }
  return html;
}
const httpsLink = (u, label) => (/^https:\/\//.test(u || '') ? `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(label || 'link')}</a>` : '');

/* ---------------- curated bibliography ---------------- */
const REFS = {
  replaycard: { c: 'replay_card.py: the Analyzer\'s proof-card replay script (Python 3, SymPy).', u: 'https://affinemess.com/tools/diophantine-analyzer/replay/replay_card.py' },
  replaynb: { c: 'A Colab notebook that runs replay_card.py on a proof card you upload, in the browser.', u: 'https://colab.research.google.com/github/alonamit1729/affinemess-website/blob/main/tools/diophantine-analyzer/replay/replay_card.ipynb' },
  cardspec: { c: 'The proof card format: a short specification and a JSON Schema (schema_version 1.x).', u: 'https://github.com/alonamit1729/affinemess-website/blob/main/tools/diophantine-analyzer/replay/SPEC.md' },
  ggreports: { c: 'B. Grechuk and E. Go, complete classification reports: two-variable equations through length 12 (v1.2, 2026) and through size H = 35 (v1.1, 2026), with reproducibility archives; 210 proofs formalized in Lean 4.', u: 'https://github.com/II-eugene-II/diophantine-certificates' },
  grechukgo26: { c: 'B. Grechuk and E. Go, Certifying non-existence of integer points on curves, arXiv:2610.18916 (2026).', u: 'https://arxiv.org/abs/2610.18916' },
  ramanujan13: { c: 'S. Ramanujan, Question 464, J. Indian Math. Soc. 5 (1913) 120.' },
  nagell48: { c: 'T. Nagell, Løsning til oppgave nr 2, Norsk Mat. Tidsskr. 30 (1948) 62–64; in English: The Diophantine equation x² + 7 = 2ⁿ, Ark. Mat. 4 (1961) 185–187.', u: 'https://doi.org/10.1007/BF02592006' },
  cohn92: { c: 'J. H. E. Cohn, The Diophantine equation x² + 19 = yⁿ, Acta Arith. 61 (1992) 193–197.', u: 'https://doi.org/10.4064/aa-61-2-193-197' },
  mdw96: { c: 'M. Mignotte and B. M. M. de Weger, On the Diophantine equations x² + 74 = y⁵ and x² + 86 = y⁵, Glasgow Math. J. 38 (1996) 77–85.', u: 'https://doi.org/10.1017/S0017089500031293' },
  bennettskinner04: { c: 'M. A. Bennett and C. M. Skinner, Ternary Diophantine equations via Galois representations and modular forms, Canad. J. Math. 56 (2004) 23–54.', u: 'https://doi.org/10.4153/CJM-2004-002-2' },
  cohn93: { c: 'J. H. E. Cohn, The Diophantine equation x² + C = yⁿ, Acta Arith. 65 (1993) 367–381.', u: 'https://doi.org/10.4064/aa-65-4-367-381' },
  beukers81: { c: 'F. Beukers, On the generalized Ramanujan–Nagell equation I, Acta Arith. 38 (1981) 389–410.', u: 'https://doi.org/10.4064/aa-38-4-389-410' },
  pillai31: { c: 'S. S. Pillai, On the inequality 0 < aˣ − bʸ ≤ n, J. Indian Math. Soc. 19 (1931) 1–11.' },
  bms2006: { c: 'Y. Bugeaud, M. Mignotte and S. Siksek, Classical and modular approaches to exponential Diophantine equations II. The Lebesgue–Nagell equation, Compositio Math. 142 (2006) 31–62.', u: 'https://arxiv.org/abs/math/0405220' },
  bennett01b: { c: 'M. A. Bennett, Rational approximation to algebraic numbers of small height: the Diophantine equation |axⁿ − byⁿ| = 1, J. reine angew. Math. 535 (2001) 1–49.', u: 'https://doi.org/10.1515/crll.2001.044' },
  darmonmerel97: { c: 'H. Darmon and L. Merel, Winding quotients and some variants of Fermat\'s Last Theorem, J. reine angew. Math. 490 (1997) 81–100.', u: 'https://doi.org/10.1515/crll.1997.490.81' },
  andreescuandrica15: { c: 'T. Andreescu and D. Andrica, Quadratic Diophantine Equations, Springer, 2015.', u: 'https://doi.org/10.1007/978-0-387-54109-9' },
  steinertzanakis91: { c: 'R. Steiner and N. Tzanakis, Simplifying the solution of Ljunggren\'s equation X² + 1 = 2Y⁴, J. Number Theory 37 (1991) 123–132.', u: 'https://doi.org/10.1016/S0022-314X(05)80029-0' },
  chenvoutier97: { c: 'Chen Jian Hua and P. Voutier, Complete solution of the Diophantine equation X² + 1 = dY⁴ and a related family of quartic Thue equations, J. Number Theory 62 (1997) 71–99.', u: 'https://doi.org/10.1006/jnth.1997.2018' },
  cohn97: { c: 'J. H. E. Cohn, The Diophantine equation x⁴ − Dy² = 1, II, Acta Arith. 78 (1997) 401–403.', u: 'https://doi.org/10.4064/aa-78-4-401-403' },
  bumby67: { c: 'R. T. Bumby, The Diophantine equation 3x⁴ − 2y² = 1, Math. Scand. 21 (1967) 144–148.', u: 'https://doi.org/10.7146/math.scand.a-10854' },
  bennettwalsh99: { c: 'M. A. Bennett and P. G. Walsh, The Diophantine equation b²X⁴ − dY² = 1, Proc. Amer. Math. Soc. 127 (1999) 3481–3491.', u: 'https://doi.org/10.1090/S0002-9939-99-05041-8' },
  akhtari09: { c: 'S. Akhtari, The Diophantine equation aX⁴ − bY² = 1, J. reine angew. Math. 630 (2009) 33–57.', u: 'https://doi.org/10.1515/CRELLE.2009.034' },
  tvw05: { c: 'A. Togbé, P. M. Voutier and P. G. Walsh, Solving a family of Thue equations with an application to the equation x² − Dy⁴ = 1, Acta Arith. 120 (2005) 39–58.', u: 'https://doi.org/10.4064/aa120-1-3' },
  walsh99: { c: 'P. G. Walsh, A note on a theorem of Ljunggren and the Diophantine equations x² − kxy² + y⁴ = 1, 4, Arch. Math. 73 (1999) 119–125.', u: 'https://doi.org/10.1007/s000130050376' },
  tzanakis96: { c: 'N. Tzanakis, Solving elliptic Diophantine equations by estimating linear forms in elliptic logarithms. The case of quartic equations, Acta Arith. 75 (1996) 165–190.', u: 'https://doi.org/10.4064/aa-75-2-165-190' },
  bennett01: { c: 'M. A. Bennett, On some exponential equations of S. S. Pillai, Canad. J. Math. 53 (2001) 897–922.', u: 'https://doi.org/10.4153/CJM-2001-036-6' },
  scottstyer: { c: 'R. Scott and R. Styer, On pˣ − qʸ = c and related three term exponential Diophantine equations with prime bases, J. Number Theory 105 (2004) 212–234.', u: 'https://doi.org/10.1016/j.jnt.2003.11.008' },
  sierpinski55: { c: 'W. Sierpiński, O równaniu 3ˣ + 4ʸ = 5ᶻ, Wiadom. Mat. 1 (1955/56) 194–195.' },
  jesmanowicz: { c: 'L. Jeśmanowicz, Several remarks on Pythagorean numbers, Wiadom. Mat. 1 (1955/56) 196–202.' },
  mahler33: { c: 'K. Mahler, Zur Approximation algebraischer Zahlen I, Math. Ann. 107 (1933) 691–730.', u: 'https://doi.org/10.1007/BF01448915' },
  evertse: { c: 'J.-H. Evertse and K. Győry, Unit Equations in Diophantine Number Theory, Cambridge Studies in Advanced Mathematics 146, CUP, 2015.', u: 'https://doi.org/10.1017/CBO9781316160749' },
  flynnwetherell: { c: 'E. V. Flynn and J. L. Wetherell, Covering collections and a challenge problem of Serre, Acta Arith. 98 (2001) 197–205.', u: 'https://doi.org/10.4064/aa98-2-9' },
  casselsguy: { c: 'J. W. S. Cassels and M. J. T. Guy, On the Hasse principle for cubic surfaces, Mathematika 13 (1966) 111–120.', u: 'https://www.cambridge.org/core/journals/mathematika/article/on-the-hasse-principle-for-cubic-surfaces/5F81607DFFB69A2E3BF4B29DA424D6D2' },
  lebesgue1850: { c: 'V. A. Lebesgue, Sur l\'impossibilité, en nombres entiers, de l\'équation xᵐ = y² + 1, Nouv. Ann. Math. (1) 9 (1850) 178–181.' },
  bms06: { c: 'Y. Bugeaud, M. Mignotte and S. Siksek, Classical and modular approaches to exponential Diophantine equations II. The Lebesgue–Nagell equation, Compos. Math. 142 (2006) 31–62.', u: 'https://doi.org/10.1112/S0010437X05001739' },
  bugeaudexp: { c: 'Y. Bugeaud, Linear Forms in Logarithms and Applications, IRMA Lectures in Mathematics and Theoretical Physics 28, EMS, 2018.', u: 'https://doi.org/10.4171/183' },
  grechuk: { c: 'B. Grechuk, Polynomial Diophantine Equations: A Systematic Approach, Springer, 2024.', u: 'https://link.springer.com/book/10.1007/978-3-031-62949-5' },
  grechukarxiv: { c: 'B. Grechuk, Diophantine equations: a systematic approach, arXiv:2108.08705.', u: 'https://arxiv.org/abs/2108.08705' },
  grechukopen: { c: 'B. Grechuk, A systematic approach to Diophantine equations: open problems (updated list), arXiv:2404.08518.', u: 'https://arxiv.org/abs/2404.08518' },
  ratcliffegrechuk: { c: 'A. Ratcliffe and B. Grechuk, Generalised Fermat equation: a survey of solved cases, arXiv:2412.11933 (v2, 2025).', u: 'https://arxiv.org/abs/2412.11933' },
  beukers98: { c: 'F. Beukers, The Diophantine equation Ax^p + By^q = Cz^r, Duke Math. J. 91 (1998) 61–88.' },
  ratcliffe: { c: 'A. Ratcliffe, A systematic approach to Diophantine equations: two thousand solved examples, arXiv:2404.08719.', u: 'https://arxiv.org/abs/2404.08719' },
  threemono: { c: 'B. Grechuk et al., Diophantine equations with three monomials, arXiv:2307.02513.', u: 'https://arxiv.org/abs/2307.02513' },
  shortestcubic: { c: 'B. Grechuk and A. Ratcliffe, On the shortest open cubic equations, arXiv:2603.29831 (2026).', u: 'https://arxiv.org/abs/2603.29831' },
  certify: { c: 'Certifying non-existence of integer points on curves, arXiv:2610.18916 (2026).', u: 'https://arxiv.org/abs/2610.18916' },
  conrad1: { c: 'K. Conrad, Examples of Mordell\'s equation (congruence methods, Lebesgue\'s trick, unique factorization).', u: 'https://kconrad.math.uconn.edu/blurbs/gradnumthy/mordelleqn1.pdf' },
  conrad2: { c: 'K. Conrad, Examples of Mordell\'s equation, II (class-number arguments when ℤ[√−k] lacks unique factorization).', u: 'https://kconrad.math.uconn.edu/blurbs/gradnumthy/mordelleqn2.pdf' },
  bennettghad: { c: 'M. A. Bennett and A. Ghadermarzi, Mordell\'s equation: a classical approach, LMS J. Comput. Math. 18 (2015) 633–646 (all |k| ≤ 10⁷).', u: 'https://arxiv.org/abs/1311.7077' },
  gpz: { c: 'J. Gebel, A. Pethő and H. G. Zimmer, On Mordell\'s equation, Compositio Math. 110 (1998) 335–367 (|k| ≤ 10⁴).', u: 'https://doi.org/10.1023/A:1000281602647' },
  matschke: { c: 'R. von Känel and B. Matschke, data: S-integral points on Mordell curves.', u: 'https://www.math.u-bordeaux.fr/~bmatschke/data/' },
  boosuth: { c: 'A. R. Booker and A. V. Sutherland, On a question of Mordell, PNAS 118 (2021) e2022377118.', u: 'https://doi.org/10.1073/pnas.2022377118' },
  booker33: { c: 'A. R. Booker, Cracking the problem with 33, Research in Number Theory 5 (2019), article 26.', u: 'https://doi.org/10.1007/s40993-019-0162-1' },
  elsenhans: { c: 'A.-S. Elsenhans and J. Jahnel, New sums of three cubes, Math. Comp. 78 (2009) 1227–1230.', u: 'https://doi.org/10.1090/S0025-5718-08-02168-6' },
  beck3cubes: { c: 'M. Beck, E. Pine, W. Tarrant and K. Yarbrough Jensen, New integer representations as the sum of three cubes, Math. Comp. 76 (2007) 1683–1690.', u: 'https://doi.org/10.1090/S0025-5718-07-01947-3' },
  bernstein3cubes: { c: 'D. J. Bernstein, threecubes: a history of the computations, with credits.', u: 'https://cr.yp.to/threecubes.html' },
  huisman: { c: 'S. G. Huisman, Newer sums of three cubes, arXiv:1604.07746 (2016).', u: 'https://arxiv.org/abs/1604.07746' },
  epoch114: { c: 'Epoch AI, FrontierMath open problems: three cubes summing to 114 (open as of July 2026).', u: 'https://epoch.ai/files/open-problems/sum-of-three-cubes.pdf' },
  bremnermacleod: { c: 'A. Bremner and A. Macleod, An unusual cubic representation problem, Annales Math. Inform. 43 (2014) 29–41.', u: 'https://geodesic.mathdoc.fr/item/AMI_2014_43_a3/' },
  bmcorr: { c: 'A. Bremner and A. Macleod, Corrigendum: An unusual cubic representation problem, Annales Math. Inform. 62 (2025) 26–27 (corrects Table 2).', u: 'https://doi.org/10.33039/ami.2025.10.022' },
  bmcert: { c: 'The certificate for this table (ranks, generators, and the proof that each listed solution is the smallest) and the Python program that rechecks it.', u: 'https://github.com/alonamit1729/affinemess-website/tree/main/tools/diophantine-analyzer/certs/bremner' },
  bremnerguy: { c: 'A. Bremner and R. K. Guy, Two more representation problems, Proc. Edinburgh Math. Soc. 40 (1997) 1–17.', u: 'https://doi.org/10.1017/S0013091500023397' },
  amitquora: { c: 'A. Amit, How do you find the positive integer solutions to x/(y+z) + y/(z+x) + z/(x+y) = 4? (Quora; cited in the Bremner–Macleod corrigendum).', u: 'https://www.quora.com/How-do-you-find-the-positive-integer-solutions-to-frac-x-y+z-+-frac-y-z+x-+-frac-z-x+y-4' },
  stewart54: { c: 'B. M. Stewart, Sums of distinct divisors, Amer. J. Math. 76 (1954) 779–785: finitely many t-term representations, found by exhaustive search.', u: 'https://doi.org/10.2307/2372651' },
  eppsteinegypt: { c: 'D. Eppstein, Algorithms for Egyptian fractions (survey with code): greedy, splitting, Golomb, binary remainder, Bleicher/Erdős, and the bounded search for a fixed number of terms.', u: 'https://ics.uci.edu/~eppstein/numth/egypt/' },
  elsholtztao: { c: 'C. Elsholtz and T. Tao, Counting the number of solutions to the Erdős–Straus equation on unit fractions, J. Aust. Math. Soc. 94 (2013) 50–105.', u: 'https://arxiv.org/abs/1107.1010' },
  salez14: { c: 'S. E. Salez, The Erdős–Straus conjecture: new modular equations and checking up to N = 10¹⁷ (2014).', u: 'https://arxiv.org/abs/1406.6307' },
  mihneadumitru25: { c: 'S. Mihnea and B. C. Dumitru, Further verification and empirical evidence for the Erdős–Straus conjecture (2025): checked to 10¹⁸.', u: 'https://arxiv.org/abs/2509.00128' },
  oeisA002967: { c: 'OEIS A002967: the same count with every ordering counted (1, 1, 10, 215, 12231, 2025462, …).', u: 'https://oeis.org/A002967' },
  oeisA002966: { c: 'OEIS A002966: number of solutions of 1 = 1/x₁ + … + 1/xₙ with x₁ ≤ … ≤ xₙ (1, 1, 3, 14, 147, 3462, 294314, …).', u: 'https://oeis.org/A002966' },
  mahler36: { c: 'K. Mahler, Note on hypothesis K of Hardy and Littlewood, J. London Math. Soc. 11 (1936) 136–138.', u: 'https://doi.org/10.1112/jlms/s1-11.2.136' },
  lehmer56: { c: 'D. H. Lehmer, On the Diophantine equation x³ + y³ + z³ = 1, J. London Math. Soc. 31 (1956) 275–280.', u: 'https://doi.org/10.1112/jlms/s1-31.3.275' },
  mordell42: { c: 'L. J. Mordell, On sums of three cubes, J. London Math. Soc. 17 (1942) 139–144.', u: 'https://doi.org/10.1112/jlms/s1-17.3.139' },
  paynevaserstein92: { c: 'G. Payne and L. N. Vaserstein, Sums of three cubes, in The Arithmetic of Function Fields (Columbus, 1991), de Gruyter (1992) 443–454.', u: 'https://doi.org/10.1515/9783110886153.443' },
  verebrusov08: { c: 'A. S. Werebrusow (Verebrusov), On the equation x³ + y³ + z³ = 2u³ (in Russian), Mat. Sbornik 26 (1908) 622–624; JFM 39.0259.02.', u: 'https://portal.mardi4nfdi.de/wiki/Item:Q1491671' },
  hblt93: { c: 'D. R. Heath-Brown, W. M. Lioen and H. J. J. te Riele, On solving the Diophantine equation x³ + y³ + z³ = k on a vector computer, Math. Comp. 61 (1993) 235–244.', u: 'https://doi.org/10.1090/S0025-5718-1993-1202610-5' },
  rowland05: { c: 'E. Rowland, Known families of integer solutions of x³ + y³ + z³ = n (2005): survey of the polynomial families and a search for new ones.', u: 'https://ericrowland.github.io/papers/Known_families_of_integer_solutions_of_x^3+y^3+z^3=n.pdf' },
  mathpages071: { c: 'K. S. Brown, Sums of three cubes (MathPages): Werebrusow, Ramanujan and the Euler–Binet parametrization.', u: 'https://www.mathpages.com/home/kmath071.htm' },
  ryley1825: { c: 'S. Ryley, The Ladies’ Diary 122 (1825), 35: every rational number is a sum of three rational cubes, by a one-parameter formula (as cited by Avagyan–Dallakyan).', u: 'https://arxiv.org/abs/1802.06776' },
  richmond30: { c: 'H. W. Richmond, On rational solutions of x³ + y³ + z³ = R, Proc. Edinburgh Math. Soc. 2 (1930) 92–100 (on Ryley’s 1825 formula).', u: 'https://www.cambridge.org/core/journals/proceedings-of-the-edinburgh-mathematical-society/article/on-rational-solutions-of-x3-y3-z3-r/83C2B18408E842400B434976CE827B32' },
  euler1772: { c: 'L. Euler, Observationes circa bina biquadrata (1772), E428; English translation by J. Bell.', u: 'https://arxiv.org/abs/math/0505629' },
  piezas1510: { c: 'Notes on the Diophantine equation A⁴ + aB⁴ = C⁴ + aD⁴ (arXiv 1510.03422): Euler’s first solution in explicit form.', u: 'https://arxiv.org/abs/1510.03422' },
  simul2206: { c: 'Simultaneous Diophantine equations (arXiv 2206.07049), quoting the two-parameter identity for three fourth powers.', u: 'https://arxiv.org/abs/2206.07049' },
  robertson: { c: 'J. P. Robertson, Solving the generalized Pell equation x² − Dy² = N (2004): the LMM algorithm via PQa.', u: 'http://www.jpr2718.org/pell.pdf' },
  conradpell2: { c: 'K. Conrad, Pell\'s equation II (solving the generalized Pell equation x² − dy² = n).', u: 'https://kconrad.math.uconn.edu/blurbs/ugradnumthy/pelleqn2.pdf' },
  alpern: { c: 'D. Alpern, Generic two integer variable equation solver (step-by-step quadratic solutions).', u: 'https://www.alpertron.com.ar/QUAD.HTM' },
  matthews: { c: 'K. R. Matthews, The Diophantine equation ax² + bxy + cy² = N, D = b² − 4ac > 0, J. Théor. Nombres Bordeaux 14 (2002) 257–270.', u: 'https://www.numdam.org/item/JTNB_2002__14_1_257_0/' },
  sympydio: { c: 'SymPy, Diophantine module (classify_diop, diophantine, diop_DN, diop_ternary_quadratic).', u: 'https://docs.sympy.org/latest/modules/solvers/diophantine.html' },
  cohen1: { c: 'H. Cohen, Number Theory, Vol. I: Tools and Diophantine Equations, GTM 239, Springer, 2007.' },
  cohen2: { c: 'H. Cohen, Number Theory, Vol. II: Analytic and Modern Tools, GTM 240, Springer, 2007.' },
  smart: { c: 'N. P. Smart, The Algorithmic Resolution of Diophantine Equations, LMS Student Texts 41, Cambridge, 1998.' },
  mordellbook: { c: 'L. J. Mordell, Diophantine Equations, Academic Press, 1969.' },
  niven: { c: 'I. Niven, H. S. Zuckerman and H. L. Montgomery, An Introduction to the Theory of Numbers, 5th ed., Wiley.' },
  legendre: { c: 'K. Ireland and M. Rosen, A Classical Introduction to Modern Number Theory, GTM 84, ch. 17 (Legendre\'s theorem on ax² + by² + cz² = 0).' },
  irelandrosen: { c: 'K. Ireland and M. Rosen, A Classical Introduction to Modern Number Theory, 2nd ed., GTM 84, Springer (1990), Ch. 17 (Fermat’s Last Theorem).', u: 'https://doi.org/10.1007/978-1-4757-2103-4' },
  ribenboim13: { c: 'P. Ribenboim, 13 Lectures on Fermat’s Last Theorem, Springer (1979): the history case by case (Euler, Dirichlet, Legendre, Lamé, Kummer).', u: 'https://doi.org/10.1007/978-1-4684-9342-9' },
  edwardsflt: { c: 'H. M. Edwards, Fermat’s Last Theorem: A Genetic Introduction to Algebraic Number Theory, GTM 50, Springer (1977): Kummer’s theory, which proves the theorem for all prime exponents below 37.', u: 'https://link.springer.com/book/9780387950020' },
  wiles: { c: 'A. Wiles, Modular elliptic curves and Fermat\'s Last Theorem, Ann. of Math. 141 (1995) 443–551.', u: 'https://doi.org/10.2307/2118559' },
  darmongranville: { c: 'H. Darmon and A. Granville, On the equations z^m = F(x, y) and Ax^p + By^q = Cz^r, Bull. LMS 27 (1995) 513–543.', u: 'https://doi.org/10.1112/blms/27.6.513' },
  bennettfermat: { c: 'M. A. Bennett, I. Chen, S. R. Dahmen and S. Yazdani, Generalized Fermat equations: a miscellany, Int. J. Number Theory 11 (2015).' },
  hurwitz: { c: 'A. Hurwitz, Über eine Aufgabe der unbestimmten Analysis, Archiv der Math. und Physik 11 (1907).' },
  vieta: { c: 'A. Engel, Problem-Solving Strategies, Springer, 1998 (Vieta jumping / root flipping).' },
  tzanakis: { c: 'N. Tzanakis, Solving Elliptic Diophantine Equations by Estimating Linear Forms in Elliptic Logarithms, Birkhäuser, 2013.' },
  cremona: { c: 'J. E. Cremona, Algorithms for Modular Elliptic Curves, 2nd ed., Cambridge, 1997.' },
  faltings: { c: 'G. Faltings, Endlichkeitssätze für abelsche Varietäten über Zahlkörpern, Invent. Math. 73 (1983) 349–366.', u: 'https://eudml.org/doc/143051' },
  stoll: { c: 'M. Stoll, Rational points on curves, J. Théor. Nombres Bordeaux 23 (2011) 257–277.', u: 'https://doi.org/10.5802/jtnb.760' },
  bruinstoll: { c: 'N. Bruin and M. Stoll, Two-cover descent on hyperelliptic curves, Math. Comp. 78 (2009).', u: 'https://arxiv.org/abs/0803.2052' },
  schinzeltijdeman: { c: 'A. Schinzel and R. Tijdeman, On the equation y^m = P(x), Acta Arith. 31 (1976).' },
  thue: { c: 'A. Thue, Über Annäherungswerte algebraischer Zahlen, J. reine angew. Math. 135 (1909) 284–305.', u: 'https://doi.org/10.1515/crll.1909.135.284' },
  baker: { c: 'A. Baker, Transcendental Number Theory, Cambridge, 1975.' },
  cattlewiki: { c: "Archimedes's cattle problem, Wikipedia (the poem, its history and the solution).", u: 'https://en.wikipedia.org/wiki/Archimedes%27s_cattle_problem' },
  amthor1880: { c: 'B. Krumbiegel and A. Amthor, Das Problema bovinum des Archimedes, Zeitschrift für Mathematik und Physik 25 (1880) 121–136, 153–171.' },
  wgz65: { c: 'H. C. Williams, R. A. German and C. R. Zarnke, Solution of the cattle problem of Archimedes, Math. Comp. 19 (1965) 671–674.', u: 'https://doi.org/10.2307/2003954' },
  nelson81: { c: "H. L. Nelson, A solution to Archimedes' cattle problem, J. Recreational Math. 13 (1980–81) 162–176 (all 206545 digits)." },
  lenstrapell: { c: 'H. W. Lenstra Jr., Solving the Pell equation, Notices Amer. Math. Soc. 49 (2002) 182–192.', u: 'https://www.ams.org/notices/200202/fea-lenstra.pdf' },
  vardi98: { c: "I. Vardi, Archimedes' cattle problem, Amer. Math. Monthly 105 (1998) 305–319.", u: 'https://doi.org/10.2307/2589706' },
  tzanakisdeweger: { c: 'N. Tzanakis and B. M. M. de Weger, On the practical solution of the Thue equation, J. Number Theory 31 (1989) 99–132.', u: 'https://doi.org/10.1016/0022-314X(89)90014-0' },
  bugeaudmignotte: { c: 'Y. Bugeaud and M. Mignotte, L\'équation de Nagell–Ljunggren (xⁿ − 1)/(x − 1) = y^q, Enseign. Math. 48 (2002).' },
  ljunggren: { c: 'W. Ljunggren, Noen setninger om ubestemte likninger av formen (xⁿ − 1)/(x − 1) = y^q, Norsk Mat. Tidsskr. 25 (1943).' },
  poonen: { c: 'B. Poonen, Undecidability in number theory, Notices AMS 55 (2008) 344–350.', u: 'https://math.berkeley.edu/~poonen/papers/h10_notices.pdf' },
  poulakis: { c: 'D. Poulakis and E. Voskresenskaya, On the practical solution of genus zero Diophantine equations, J. Symbolic Comput. 30 (2000).' },
  selmer51: { c: 'E. S. Selmer, The Diophantine equation ax³ + by³ + cz³ = 0, Acta Math. 85 (1951) 203–362.', u: 'https://projecteuclid.org/journals/acta-mathematica/volume-85/issue-none/The-diophantine-equation-ax3by3cz30/10.1007/BF02395746.full' },
  cassels: { c: 'J. W. S. Cassels, Lectures on Elliptic Curves, LMS Student Texts 24, Cambridge, 1991 (§18: Selmer\'s curve).', u: 'https://doi.org/10.1017/CBO9781139172530' },
  selmerconrad: { c: 'K. Conrad, Selmer\'s example (expository note: the local solutions, and the proof via the field Q(∛6)).', u: 'https://kconrad.math.uconn.edu/blurbs/gradnumthy/selmerexample.pdf' },
  mo2779: { c: 'MathOverflow 2779, Proof of no rational point on Selmer\'s curve 3x³ + 4y³ + 5z³ = 0 (discussion with pointers to proofs).', u: 'https://mathoverflow.net/questions/2779/proof-of-no-rational-point-on-selmers-curve-3x34y35z3-0' },
  aitkenlemm: { c: 'W. Aitken and F. Lemmermeyer, Counterexamples to the Hasse principle (elementary introduction to Lind–Reichardt-type examples), arXiv:1108.6310.', u: 'https://arxiv.org/abs/1108.6310' },
  metsankyla: { c: 'T. Metsänkylä, Catalan\'s conjecture: another old Diophantine problem solved, Bull. AMS 41 (2004) 43–57 (survey of Mihăilescu\'s proof).', u: 'https://www.ams.org/journals/bull/2004-41-01/S0273-0979-03-00993-5' },
  lind: { c: 'C.-E. Lind, Untersuchungen über die rationalen Punkte der ebenen kubischen Kurven vom Geschlecht Eins, thesis, Uppsala, 1940.' },
  reichardt: { c: 'H. Reichardt, Einige im Kleinen überall lösbare, im Grossen unlösbare diophantische Gleichungen, J. reine angew. Math. 184 (1942) 12–18.', u: 'https://eudml.org/doc/150100' },
  watson: { c: 'G. N. Watson, The problem of the square pyramid, Messenger of Math. 48 (1918) 1–22.' },
  anglin: { c: 'W. S. Anglin, The square pyramid puzzle, Amer. Math. Monthly 97 (1990) 120–124.' },
  elkies88: { c: 'N. D. Elkies, On A⁴ + B⁴ + C⁴ = D⁴, Math. Comp. 51 (1988) 825–835.', u: 'https://doi.org/10.1090/S0025-5718-1988-0930224-9' },
  lp66: { c: 'L. J. Lander and T. R. Parkin, Counterexample to Euler\'s conjecture on sums of like powers, Bull. AMS 72 (1966) 1079.', u: 'https://projecteuclid.org/euclid.bams/1183528522' },
  guyupint: { c: 'R. K. Guy, Unsolved Problems in Number Theory, 3rd ed., Springer, 2004.', u: 'https://doi.org/10.1007/978-0-387-26677-0' },
  coateswiles: { c: 'J. Coates and A. Wiles, On the conjecture of Birch and Swinnerton-Dyer, Invent. Math. 39 (1977) 223–251.', u: 'https://doi.org/10.1007/BF01402975' },
  heathbrown94: { c: 'D. R. Heath-Brown, The size of Selmer groups for the congruent number problem II, with an appendix by P. Monsky, Invent. Math. 118 (1994) 331–370.', u: 'https://doi.org/10.1007/BF01231536' },
  heegner52: { c: 'K. Heegner, Diophantische Analysis und Modulfunktionen, Math. Z. 56 (1952) 227–253.', u: 'https://doi.org/10.1007/BF01174749' },
  monsky90: { c: 'P. Monsky, Mock Heegner points and congruent numbers, Math. Z. 204 (1990) 45–67.', u: 'https://doi.org/10.1007/BF02570859' },
  tian14: { c: 'Y. Tian, Congruent numbers and Heegner points, Cambridge J. Math. 2 (2014) 117–161.', u: 'https://doi.org/10.4310/CJM.2014.v2.n1.a4' },
  koblitz: { c: 'N. Koblitz, Introduction to Elliptic Curves and Modular Forms, 2nd ed., GTM 97, Springer (1993), Chapter I (Zagier\'s triangle for 157).', u: 'https://doi.org/10.1007/978-1-4612-0909-6' },
  delaunay16: { c: 'B. N. Delaunay, La solution générale de l\'équation X³ρ + Y³ = 1, C. R. Acad. Sci. Paris 162 (1916) 150–151.' },
  nagell25: { c: 'T. Nagell, Solution complète de quelques équations cubiques à deux indéterminées, J. Math. Pures Appl. 4 (1925) 209–270.' },
  conradx3: { c: 'K. Conrad, The equation x³ − 2y³ = 1 (expository note; proof of the Delaunay–Nagell theorem).', u: 'https://kconrad.math.uconn.edu/blurbs/gradnumthy/x3-2y3=1.pdf' },
  berndtgalway: { c: 'B. C. Berndt and W. F. Galway, On the Brocard–Ramanujan Diophantine equation n! + 1 = m², Ramanujan J. 4 (2000) 41–42.', u: 'https://doi.org/10.1023/A:1009873805276' },
  overholt93: { c: 'M. Overholt, The Diophantine equation n! + 1 = m², Bull. London Math. Soc. 25 (1993) 104.', u: 'https://doi.org/10.1112/blms/25.2.104' },
  dabrowski96: { c: 'A. Dąbrowski, On the Diophantine equation x! + A = y², Nieuw Arch. Wisk. (4) 14 (1996) 321–324.' },
  erdosselfridge: { c: 'P. Erdős and J. L. Selfridge, The product of consecutive integers is never a power, Illinois J. Math. 19 (1975) 292–301.', u: 'https://doi.org/10.1215/ijm/1256050816' },
  dickson2: { c: 'L. E. Dickson, History of the Theory of Numbers, Vol. II: Diophantine Analysis, Carnegie Institution of Washington (1920), Chapter XXI (sums of reciprocals).' },
  tunnell: { c: 'J. B. Tunnell, A classical Diophantine problem and modular forms of weight 3/2, Invent. Math. 72 (1983) 323–334.', u: 'https://doi.org/10.1007/BF01389327' },
  mihailescu: { c: 'P. Mihăilescu, Primary cyclotomic units and a proof of Catalan\'s conjecture, J. reine angew. Math. 572 (2004) 167–195.' },
  lps: { c: 'L. J. Lander, T. R. Parkin and J. L. Selfridge, A survey of equal sums of like powers, Math. Comp. 21 (1967) 446–459.', u: 'https://doi.org/10.1090/S0025-5718-1967-0222008-0' },
  subbarao: { c: 'K. Subba Rao, On sums of sixth powers, J. London Math. Soc. 9 (1934) 172–173.' },
  brudno70: { c: 'S. Brudno, On generating infinitely many solutions of the Diophantine equation A⁶ + B⁶ + C⁶ = D⁶ + E⁶ + F⁶, Math. Comp. 24 (1970) 453–454.', u: 'https://www.ams.org/mcom/1970-24-110/S0025-5718-1970-0271020-4/' },
  brudno76: { c: 'S. Brudno, Triples of sixth powers with equal sums, Math. Comp. 30 (1976) 646–648.', u: 'https://doi.org/10.1090/S0025-5718-1976-0406923-6' },
  brudnokaplansky: { c: 'S. Brudno and I. Kaplansky, Equal sums of sixth powers, J. Number Theory 6 (1974) 401–403.', u: 'https://doi.org/10.1016/0022-314X(74)90036-5' },
  bremner81: { c: 'A. Bremner, A geometric approach to equal sums of sixth powers, Proc. London Math. Soc. (3) 43 (1981) 544–581.', u: 'https://doi.org/10.1112/plms/s3-43.3.544' },
  amit2610: { c: 'A. Amit, The arithmetic of a sextic: equal sums of three sixth powers, Hexagon preprint 2610.00191 (2026).', u: 'https://hexagonmath.org/2610.00191' },
  oeis359314: { c: 'OEIS A359314: sextuples with equal sums of sixth powers and of squares.', u: 'https://oeis.org/A359314' },
  pari: { c: 'The PARI Group, PARI/GP (thue, qfsolve, ellrank, hyperellratpoints).', u: 'https://pari.math.u-bordeaux.fr/' },
  silverman: { c: 'J. H. Silverman, The Arithmetic of Elliptic Curves, 2nd ed., GTM 106, Springer, 2009.', u: 'https://doi.org/10.1007/978-0-387-09494-6' },
  mazur78: { c: 'B. Mazur, Rational isogenies of prime degree, Invent. Math. 44 (1978) 129–162 (Theorem 2: the fifteen possible torsion groups).', u: 'https://doi.org/10.1007/BF01390348' },
  mazur77: { c: 'B. Mazur, Modular curves and the Eisenstein ideal, Publ. Math. IHÉS 47 (1977) 33–186 (torsion points have order at most 12).', u: 'https://doi.org/10.1007/BF02684339' },
  lmfdb: { c: 'The LMFDB Collaboration, The L-functions and Modular Forms Database (elliptic and genus 2 curves).', u: 'https://www.lmfdb.org/' },
};
$('#biblio').innerHTML = Object.values(REFS).map(r => `<li>${mathText(r.c)} ${httpsLink(r.u)}</li>`).join('');
/* ---------------- glossary: one source for the ⓘ popovers, the About drawer's Glossary and the verdict tags ---------------- */
const GLOSSARY = {
  'basis-verified': { t: 'Proven', tag: 'proven by the Analyzer', x: 'The Analyzer proved the verdict itself: each listed solution was checked exactly, and the argument that there are no others (a congruence, a certificate, a complete algorithm) ran in the Analyzer. The table of Mordell curves that the Analyzer carries, computed beforehand in Sage, counts as its own computation. The proof card records the method and the data needed to recheck it. With “(PARI thue, unconditional)” the complete algorithm was PARI/GP’s Thue solver, which the Analyzer runs in your browser; see the longer note in About.' },
  'basis-cited': { t: 'Proven, cited', tag: 'relies on cited results', x: 'Proven, but not end to end by the Analyzer: the verdict rests on a published proof or an outside computation, named under What this rests on (a paper, the Grechuk–Go classification reports, the elliptic-curve database). The Analyzer checks what it can, such as the listed solutions, and names the source, but does not redo the proof.' },
  'basis-conditional': { t: 'Conditional', tag: 'conditional on BSD', x: 'Not proven: the verdict follows from the Birch–Swinnerton-Dyer conjecture, which is widely believed and checked in many cases but open. Here it is the congruent number criterion: Tunnell\'s counts are equal (or $n \\equiv 5, 6, 7 \\pmod 8$), which makes $n$ congruent if BSD holds.' },
  congruent: { t: 'Congruent numbers', x: 'A positive rational $n$ is congruent if it is the area of a right triangle with rational sides, as $6$ is for $3, 4, 5$. Equivalently $y^2 = x^3 - n^2x$ has a rational point with $y \\ne 0$, or $x^2 - n$, $x^2$, $x^2 + n$ are all rational squares. Tunnell\'s theorem decides it, one direction assuming BSD.' },
  'basis-searched': { t: 'Searched', tag: 'searched up to a bound', x: 'No proof. The Analyzer searched for solutions up to a bound. Every solution shown is real, but "no more found" only covers the range searched; larger solutions may exist.' },
  'proof-card': { t: 'Proof card', x: 'A JSON file recording this verdict: the equation, domain and constraints as analyzed, the solutions, and each claim with what it rests on. The script replay_card.py (Python 3 and SymPy) recomputes what it can on its own: `python3 replay_card.py card.json`. Its last line says whether that recheck gives the whole verdict, or passed while the verdict also rests on steps it does not recheck (a cited theorem, a step only the Analyzer rechecks), or failed. The format is specified here.' },
  domain: { t: 'Integers or rationals', x: 'Solve in integers ($\\mathbb{Z}$) or in rationals ($\\mathbb{Q}$). The answers can differ sharply: $y^2 = x^3 - 2$ has only the integer solutions $(3, \\pm 5)$ but infinitely many rational ones, and $x^2 + y^2 = 3$ has no rational solution at all.' },
  constraints: { t: 'Constraints', x: 'Restrict which solutions count: Positive (every variable > 0), ≥ 0, ≠ 0, Distinct (no two variables equal) and gcd = 1 (the variables share no common factor). The verdict, the solution list and the proof card all respect the constraints in force when you pressed Analyze.' },
  congruences: { t: 'Congruences', x: 'If an equation has no solution modulo some $m$, it has no integer solution: a local obstruction. The converse fails: an equation can have solutions modulo every $m$ and over the reals and still none in integers. Selmer\'s example $3x^3 + 4y^3 + 5z^3 = 0$ has nonzero solutions over the reals and over every $p$-adic field, but only the zero solution in integers.' },
  'quadratic-certificate': { t: 'Quadratic certificate', x: 'A proof that there are no integer solutions, after Grechuk–Go: polynomials with $H \\cdot T = U^2 + dV^2$ on the curve, with a congruence condition that forces a prime $p$, modulo which $-d$ is not a square, to divide $H$ to an odd power. Such a prime must divide all of $H$, $T$, $U$, $V$, and further identities rule that out. The Analyzer re-checks every identity.' },
  'reciprocity-certificate': { t: 'Reciprocity certificate', x: 'A proof that there are no integer solutions through Hilbert symbols: pairs $(A, B)$ of polynomials with norm identities on the curve. The product of the local symbols over all places must be 1, and the certificate shows every allowed choice of local values gives −1. The Analyzer checks every identity and local value.' },
};
/* the About drawer's longer forms (paragraphs separated by a blank line); the popover shows the short form x */
const GLOSSARY_MORE = {
  'basis-conditional': '"Conditional on BSD" means the verdict is what the Birch–Swinnerton-Dyer conjecture predicts, and the Analyzer says so instead of calling it proven. BSD relates the rank of an elliptic curve to the order of vanishing of its L-function at $s = 1$; it is one of the Millennium Prize problems, open in general. What is proved (Gross–Zagier and Kolyvagin): when the L-function vanishes to order 0 or 1 at $s = 1$, the rank is that order.\n\nFor congruent numbers it enters like this: if Tunnell\'s counts satisfy $A = 2B$ (and always when $n \\equiv 5, 6, 7 \\pmod 8$, where the root number is $-1$), BSD says the curve $y^2 = x^3 - n^2x$ has positive rank, so $n$ is congruent. Finding an actual triangle turns such a verdict into a proof; the opposite direction (unequal counts, so not congruent) is a theorem and needs no conjecture.',
  congruent: 'The congruent number problem asks which $n$ are areas of rational right triangles. A triangle with legs $a, b$, hypotenuse $c$ and area $n$ gives the point $((c/2)^2, (a^2 - b^2)c/8)$ on $E_n: y^2 = x^3 - n^2x$, and the points arising this way are exactly the doubles $2Q$ of the points of infinite order (the torsion points are $O$, $(0, 0)$, $(\\pm n, 0)$). So $n$ is congruent exactly when $E_n$ has positive rank, and then there are infinitely many triangles. Only the squarefree part of $n$ matters.\n\nThe Analyzer (1) searches for a triangle from primitive Pythagorean triples and checks it exactly; (2) runs Tunnell\'s test: for odd squarefree $n$, $A_n = \\#\\{x^2 + 2y^2 + 8z^2 = n\\}$ and $B_n = \\#\\{x^2 + 2y^2 + 32z^2 = n\\}$ (with $4y^2$ and $n/2$ for even $n$); $A_n \\ne 2B_n$ proves $n$ is not congruent, and $A_n = 2B_n$ makes it congruent under BSD; (3) computes the 2-Selmer rank by Monsky\'s matrix, where rank 0 proves $n$ is not congruent. Proven unconditionally: primes $p \\equiv 3 \\pmod 8$ are not congruent; primes $p \\equiv 5, 7 \\pmod 8$ and $2p$ with $p \\equiv 3 \\pmod 4$ are (Heegner, Monsky). Triangles can be huge: Zagier\'s for $157$ has a 48-digit hypotenuse numerator.',
  'basis-verified': '"Proven" (by the Analyzer) means the Analyzer established the verdict by its own computation, without leaning on a published theorem or an outside database. The proof depends on the equation: a complete algorithm run to the end, a congruence with no solutions, a certificate whose identities are checked exactly, or a row of the table of Mordell curves that the Analyzer carries, computed beforehand in Sage. Every listed solution is substituted back exactly. The computation is in exact integer arithmetic, with two exceptions that are always named: the Sage table, and PARI/GP (below). In each case the correctness of the program is what is trusted. The steps are shown under How it was obtained.\n\nMost of these proofs can also be rechecked away from the Analyzer: download the proof card and run replay_card.py, which recomputes the solutions, the congruences and the certificate identities with SymPy. Where a step is rechecked only by the Analyzer (for example the local Hilbert symbols of a reciprocity certificate), the card says so, and the script then reports that its checks passed without confirming the verdict by themselves.\n\nWhen the label adds "(PARI thue, unconditional)", the complete algorithm was the Thue solver of PARI/GP, a number theory system that the Analyzer carries with it (compiled to WebAssembly) and runs on your device. That solver works with high-precision real numbers under rigorous error bounds (Baker\'s method and lattice reduction), and it certifies the class group and units it uses, so the result does not assume the generalized Riemann hypothesis. The solutions it returns are then substituted back exactly. What is trusted is the correctness of PARI\'s implementation. The proof card cannot replay this step with SymPy.\n\nWhen the label says "descent in a quadratic field", the Analyzer factored the equation in the ring of integers of a quadratic field and wrote the whole argument out: which prime ideals the two factors can share, what the class group allows, what the units contribute, and the Thue equation each remaining case leads to. PARI/GP supplies the class group and the units (certified, so again nothing assumes the generalized Riemann hypothesis) and solves the Thue equations; the reasoning between those computations is written out in the report and can be followed by hand. For an equation that the Analyzer also settles another way, such as a Mordell equation in its table, both proofs are shown, as two tabs.',
  'basis-cited': '"Proven, cited" means the answer is a theorem, but at least one step rests on a proof the Analyzer did not carry out (each such step is named under What this rests on): a published theorem, a classification such as the Grechuk–Go classification reports, or an outside computation such as the database of elliptic curves. The Analyzer recognizes that the equation is the one the source covers (up to renaming variables and signs), checks every solution it lists, and names the source; the source\'s argument itself is taken on trust.\n\nThat is a different kind of evidence from "proven by the Analyzer", though usually a very good one: refereed papers, proofs formalized in Lean 4 (as some Grechuk–Go proofs are), or reproducible computations. The proof card records the reference and, for a classification, the normalized key of the cited class, so anyone can confirm it is the same equation and look the proof up.',
  'basis-searched': 'There is no proof, only a search. The Analyzer looked for solutions in a box (the bound is stated) and lists what it found. Every listed solution is checked exactly, so the list is right as far as it goes, but it says nothing about solutions outside the box.\n\nSolutions can hide far out: the smallest solution of $x^3 + y^3 + z^3 = 42$, found by Booker–Sutherland, has 17-digit numbers. For many equations finiteness is known in principle (Siegel, Faltings) without any usable bound, and for others nothing is known. A searched verdict is a statement about the box, not about the equation; the proof card records the bound, and replay_card.py can rerun the search.',
  'proof-card': 'A proof card is a JSON file that records one verdict, so it can be checked, cited or archived without the Analyzer. It holds the problem as analyzed (the equations after clearing denominators, the domain, the constraints and the denominators that must not vanish); the verdict and its basis; every solution, as exact numbers; and the claims the verdict rests on, each with its own basis: a certificate with all its polynomial identities, a congruence modulus, a citation with its class key, or the bound of a search.\n\nTo replay a card in the browser, open this Colab notebook and upload the card. On your own computer, save replay_card.py next to the card and run `python3 replay_card.py card.json` (Python 3 with SymPy). The script substitutes every listed solution, recomputes each claim it knows how to recompute, reruns a search to a smaller bound, and prints cited claims as references. Its last line is one of three results. "Verdict rechecked in full" (exit status 0): every step the verdict rests on was recomputed, and those steps give the verdict. "Checks passed, verdict not confirmed by them alone" (status 2): nothing failed, but the verdict also rests on steps the script does not recheck, such as a cited theorem or a step only the Analyzer rechecks; each is named. "Failed" (status 1): a check failed or the card is malformed. The script checks the problem as the card states it, so compare that with the problem you mean. Each card carries a schema version; the format is specified here.',
  domain: 'Over $\\mathbb{Z}$ the Analyzer looks for integer solutions, over $\\mathbb{Q}$ for rational ones, and the two theories differ. For rational points on a curve the genus decides the shape of the answer: a conic has none or infinitely many, an elliptic curve has a finitely generated group of them (Mordell–Weil), and a curve of genus at least 2 has finitely many (Faltings). Integer points on an affine curve of genus at least 1 are always finite (Siegel), and often computable.\n\nSo the same equation can be easy over one domain and hard over the other. Over $\\mathbb{Q}$ the gcd = 1 constraint does not apply, and congruence checks use the homogenized equation.',
  constraints: 'Positive: every variable is greater than 0. ≥ 0: none is negative. ≠ 0: none is zero. Distinct: no two variables are equal. gcd = 1: the variables have no common factor (integers only); for a homogeneous equation every solution is a multiple of such a primitive one, so this keeps one representative of each.\n\nConstraints can change the answer completely: $x^2 + y^2 = z^2$ has infinitely many solutions either way, but with gcd = 1 and Positive they are exactly the primitive Pythagorean triples. The Analyzer filters both solutions and families by the constraints, and the verdict answers the constrained problem. Changing a constraint after Analyze changes neither the result shown nor the proof card until you analyze again.',
  congruences: 'The Analyzer tries small moduli (prime powers and their products) for a local obstruction. Over $\\mathbb{Q}$ it tests the homogenized equation, whose primitive integer solutions correspond to the rational ones. An obstruction is a complete proof; the proof card records the modulus, and replay_card.py rechecks it.\n\nFinding none proves nothing. Selmer\'s example $3x^3 + 4y^3 + 5z^3 = 0$ has nonzero solutions over the reals and over every $p$-adic field, yet no rational solution other than zero. Deciding such cases needs global tools: the Hasse principle where it holds (for quadratic forms, by Hasse–Minkowski), descent, or reciprocity certificates.',
  'quadratic-certificate': 'Grechuk–Go (arXiv:2610.18916) prove that many curves have no integer points with one identity. Suppose $H \\cdot T = U^2 + dV^2$ holds modulo the equation and is never zero on a solution. An odd prime $p$ modulo which $-d$ is not a square can divide $U^2 + dV^2$ only if it divides both $U$ and $V$, and then it divides $U^2 + dV^2$ to an even power. A sign and congruence condition on $H(x, y)$ (a Jacobi symbol equal to $-1$) forces such a prime to divide $H$ to an odd power; so it divides $T$ as well, and with it all of $H$, $T$, $U$, $V$. A Bézout identity confines a prime dividing all four to a fixed finite set, and each of those is excluded by a check modulo $p$: a contradiction.\n\nThe Analyzer rechecks every identity exactly, the sign of $H$ and the residue conditions; the proof card carries all the polynomials, and replay_card.py rechecks the identities.',
  'reciprocity-certificate': 'Some equations need several identities of the quadratic kind that refer to one another (the $d$ of one is the $H$ of another). Hilbert symbols handle them together: for nonzero rationals $a, b$ and each place $v$ (every prime and $\\infty$) the symbol $(a, b)_v$ is $\\pm 1$, and the product over all places is 1 (Hilbert reciprocity).\n\nA certificate gives pairs $(A, B)$ of polynomials. At an integer solution, norm identities make their symbols 1 at every prime outside a small set $S$; at the primes of $S$ the Analyzer lists every possible value from the solutions modulo prime powers; at $\\infty$ the signs of $A$ and $B$ decide. If no choice of possible local values multiplies to 1, there is no integer solution. The certificates are transcribed from the Grechuk–Go repository; the Analyzer recomputes the signs, $S$ and every local table itself.',
};
const glossHtml = k => rich(GLOSSARY[k].x).replace(/^<p>|<\/p>$/g, '');
window.amTipContent = k => GLOSSARY[k] ? { title: esc(GLOSSARY[k].t), html: glossHtml(k), more: 'g-' + k } : null;
const tipBtn = (k, label) => `<button type="button" class="am-tip" data-tip="${k}" aria-label="${esc(label || 'What is ' + GLOSSARY[k].t + '?')}" aria-expanded="false">i</button>`;
function renderGlossary() { const g = $('#glossary'); if (g) g.innerHTML = Object.keys(GLOSSARY).map(k => `<dt id="g-${k}">${esc(GLOSSARY[k].t)}</dt><dd>${GLOSSARY_MORE[k] ? rich(GLOSSARY_MORE[k]) : glossHtml(k)}</dd>`).join(''); }
renderGlossary(); addEventListener('katex-ready', renderGlossary);
const refItem = id => REFS[id] ? `<li>${mathText(REFS[id].c)} ${httpsLink(REFS[id].u)}</li>` : '';
function matchRef(r) { // Claude reference -> curated id or null
  if (r && r.id && REFS[r.id]) return r.id;
  const words = String((r && r.cite) || '').toLowerCase().match(/[a-zà-ÿ]{4,}/g) || [];
  let best = null, score = 0;
  for (const [id, v] of Object.entries(REFS)) { const t = v.c.toLowerCase(); const s = words.filter(w => t.includes(w)).length; if (s > score) { score = s; best = id; } }
  return score >= 4 ? best : null;
}

/* ---------------- state ---------------- */
// The Examples browser (a drawer, like About). Each example: t title, e equations, d domain (default Z), c constraints,
// v picture view, n one line on what to expect ($...$ is TeX), g tags: the first is its section, the rest are extra tags.
// Every example must also be a case of tests/benchmark.json with the same equations, domain and constraints
// (tests/examples_test.js checks this), so adding one here means adding it there.
const EX_SECTIONS = [
  { k: 'linear', l: 'Linear' },
  { k: 'quadratic', l: 'Quadratic' },
  { k: 'pell', l: 'Pell' },
  { k: 'mordell', l: 'Mordell', b: 'The curves $y^2 = x^3 + k$ with $k \\ne 0$. For $|k| \\le 150000$ the answer comes from a table computed with Sage, which settles 284213 of the 300000 curves. For the other 15787, and beyond the table, the Analyzer reduces the equation to Thue equations and runs PARI/GP in your browser, within a time limit.' },
  { k: 'elliptic', l: 'Elliptic and genus 1 curves' },
  { k: 'cubic', l: 'Cubic' },
  { k: 'thue', l: 'Thue', b: 'Equations $F(x, y) = m$ with $F$ an irreducible form of degree at least 3 with integer coefficients and $m \\ne 0$. By Thue\'s theorem they have finitely many integer solutions; PARI/GP looks for all of them in your browser, and the Analyzer says whether it finished within the time limit.' },
  { k: 'surface', l: 'Surfaces and fibrations', b: 'Equations in three or more unknowns. Where it can, the Analyzer cuts the surface by planes and looks for sections whose smooth model has genus 1, with a rational point of infinite order.' },
  { k: 'cert', l: 'Quadratic certificates', b: 'Equations with no integer solutions, proved by a certificate in the manner of Grechuk and Go: polynomial identities, with sign and residue conditions, all of which the Analyzer checks.' },
  { k: 'higher', l: 'Higher degree' },
  { k: 'expo', l: 'Exponents and factorials' },
  { k: 'fractions', l: 'Unit fractions' },
  { k: 'systems', l: 'Systems' },
];
const EX_EXTRA = [
  { k: 'famous', l: 'Famous equations' },
  { k: 'open', l: 'Open problems' },
  { k: 'nosol', l: 'No solutions' },
  { k: 'rational', l: 'Rational solutions' },
  { k: 'field', l: 'Number fields', b: 'Equations $ax^2 + bx + c = m\\,y^n$ solved by factoring in a quadratic field: the prime ideals the two factors can share, the class group, the units, and then one Thue equation per case. PARI/GP does the arithmetic in your browser. For a Mordell equation this is a second proof, shown beside the one from the elliptic curve.' },
  { k: 'pari', l: 'PARI/GP in your browser' },
  { k: 'threeD', l: '3D picture' },
];
const EXAMPLES = [
  // linear
  { t: 'One linear equation', e: ['6x + 10y + 15z = 1'], g: ['linear'], n: 'All solutions, with two free parameters.' },
  { t: 'Blocked by a common divisor', e: ['3x + 6y = 5'], g: ['linear', 'nosol'], n: 'The left side is always a multiple of 3.' },
  { t: 'A linear system', e: ['x + y + z = 6', 'x - y = 2'], g: ['linear', 'systems'], n: 'Two equations, three unknowns: a line of integer points.' },
  { t: 'Coins of 6, 9 and 20', e: ['6x + 9y + 20z = 43'], c: { nonneg: true }, g: ['linear', 'famous', 'nosol'], n: 'The Frobenius coin problem: 43 is the largest amount that cannot be paid.' },
  // quadratic
  { t: 'Ellipse', e: ['x^2 + xy + y^2 = 49'], g: ['quadratic'], n: 'A bounded curve: exactly 18 integer points.' },
  { t: 'Hyperbola', e: ['3x^2 - xy - y^2 = 36'], g: ['quadratic', 'pell'], n: 'Infinitely many solutions, in six families generated by a Pell unit.' },
  { t: 'Parabola', e: ['x^2 - 2xy + y^2 = y'], g: ['quadratic'], n: 'A degenerate quadratic form: infinitely many solutions, given by polynomials.' },
  { t: 'Congruence classes', e: ['3z = x^2 + y^2 + 1'], g: ['quadratic'], n: 'Solvable exactly when $x^2 + y^2 + 1$ is a multiple of 3: the answer is a list of classes modulo 3.' },
  { t: 'Rational points on a circle', e: ['x^2 + y^2 = 2'], d: 'Q', g: ['quadratic', 'rational'], n: 'One rational point gives all of them, by lines through it.' },
  { t: 'A circle with no rational points', e: ['x^2 + y^2 = 3'], d: 'Q', g: ['quadratic', 'rational', 'nosol'], n: 'A local obstruction: the Hasse–Minkowski theorem at work.' },
  { t: 'Legendre\'s equation', e: ['3x^2 + 4y^2 = 5z^2'], g: ['quadratic', 'famous'], n: 'Only the zero solution. Modulo 3, $y$ and $z$ must be multiples of 3, and then so must $x$: there is no primitive solution modulo 9, as Legendre\'s theorem predicts.' },
  { t: 'Sphere', e: ['x^2 + y^2 + z^2 = 100'], g: ['quadratic', 'threeD'], n: 'The 30 integer points of a sphere, drawn in 3D.' },
  { t: 'Hyperboloid', e: ['x^2 + y^2 = z^2 + 1'], v: 'all', g: ['quadratic', 'threeD'], n: 'A quadric surface with infinitely many integer points.' },
  // Pell
  { t: 'Pell\'s equation for 61', e: ['x^2 - 61y^2 = 1'], g: ['pell', 'famous'], n: 'Fermat\'s challenge of 1657: the smallest positive solution is $(1766319049, 226153980)$.' },
  { t: 'Negative Pell with no solutions', e: ['x^2 - 34y^2 = -1'], g: ['pell', 'nosol'], n: 'It has rational solutions but no integer ones: the continued fraction of $\\sqrt{34}$ has even period.' },
  { t: 'Archimedes\' cattle problem: the Pell form', e: ['x^2 - 4729494y^2 = 1'], g: ['pell', 'famous'], n: 'The Pell equation behind the cattle problem.' },
  { t: 'Archimedes\' cattle problem: the herd\'s Pell equation', e: ['x^2 - 410286423278424z^2 = 1'], g: ['pell', 'famous'], n: 'Its smallest positive solution has 103273 digits in $x$ and 103266 in $z$. The Analyzer shows it abbreviated and offers the full numbers as a file.' },
  { t: 'Archimedes\' cattle problem: the original system', e: ['W = 5/6 B + Y', 'B = 9/20 D + Y', 'D = 13/42 W + Y', 'w = 7/12 (B + b)', 'b = 9/20 (D + d)', 'd = 11/30 (Y + y)', 'y = 13/42 (W + w)', 'W + B = m^2', 'D + Y = n(n+1)/2'], c: { positive: true }, g: ['pell', 'famous', 'systems'], n: 'Nine equations in ten unknowns, as Archimedes posed them. The smallest herd has 206545 digits.' },
  { t: 'Eliminate, then Pell', e: ['x^2 + y - z = 0', '2x + 5y^2 - 4z = 10'], g: ['pell', 'systems'], n: 'Eliminating $z$ leaves a conic, which is solved as a Pell-type equation.' },
  // Mordell
  { t: 'Mordell curve with no points', e: ['y^2 = x^3 - 5'], g: ['mordell', 'nosol'], n: 'No integer solutions, by a classical argument with congruences (Conrad\'s notes).' },
  { t: 'Fermat\'s $y^2 = x^3 - 2$', e: ['y^2 = x^3 - 2'], g: ['mordell', 'famous', 'field'], n: 'Fermat\'s claim: 26 is the only integer that comes right after a square and right before a cube. The only integer solutions are $(3, \\pm 5)$. Two proofs: Euler\'s, in $\\mathbb{Z}[\\sqrt{-2}]$, and the elliptic curve.' },
  { t: 'Mordell curve with 16 points', e: ['y^2 = x^3 + 17'], g: ['mordell', 'famous', 'field'], n: 'Sixteen integer solutions, the largest with $x = 5234$. The second proof works in the real field $\\mathbb{Q}(\\sqrt{17})$, where the units matter.' },
  { t: 'A class number divisible by 3', e: ['y^2 = x^3 - 26'], g: ['mordell', 'field'], n: 'In $\\mathbb{Q}(\\sqrt{-26})$ the class number is 6, so an ideal whose cube is principal need not be principal. The principal class gives $(35, \\pm 207)$ and two other classes give $(3, \\pm 1)$.' },
  { t: 'A Mordell equation solved over the integers', e: ['y^2 = x^3 + 16'], g: ['mordell', 'field'], n: 'Here $k$ is a square, so $(y - 4)(y + 4) = x^3$ factors without leaving $\\mathbb{Z}$. The only solutions are $(0, \\pm 4)$.' },
  { t: 'Mordell beyond the table', e: ['y^2 = x^3 + 1000004'], g: ['mordell', 'pari'], n: 'Beyond the table: the Analyzer reduces it to Thue equations and runs PARI/GP in your browser. When that finishes, the six solutions it finds are proved to be all.' },
  { t: 'A hard Mordell curve', e: ['y^2 = x^3 + 1000000001'], g: ['mordell', 'pari'], n: 'For $k$ this large the Thue equations are out of reach, so the Analyzer takes the other road: PARI/GP computes the rank (2) and a basis of the group of rational points, and the method of elliptic logarithms finds every integral point. One of them has $x = 2250000002000$.' },
  { t: 'A Mordell curve in disguise', e: ['yz = x^3 + 17', 'y^2 = z^2'], g: ['mordell', 'systems'], n: 'A system that reduces to $y^2 = x^3 + 17$ and $-y^2 = x^3 + 17$.' },
  // elliptic curves
  { t: 'An elliptic curve of rank 0', e: ['y^2 = x^3 - x'], d: 'Q', g: ['elliptic', 'rational'], n: 'Exactly three rational solutions, $(0, 0)$ and $(\\pm 1, 0)$: with the point at infinity, the points of order dividing 2. So 1 is not a congruent number.' },
  { t: 'An elliptic curve of positive rank', e: ['y^2 = x^3 - 25x'], d: 'Q', g: ['elliptic', 'rational'], n: 'Infinitely many rational points: 5 is a congruent number.' },
  { t: 'A right triangle of area 157', e: ['a^2 + b^2 = c^2', 'ab = 314'], d: 'Q', g: ['elliptic', 'rational', 'famous', 'systems'], n: 'Rational sides exist, but they are large: in Zagier\'s triangle the legs have numerators and denominators of 23 to 25 digits, and the hypotenuse of 48 and 46.' },
  { t: 'Fibonacci\'s congruum', e: ['x^2 - 5 = y^2', 'x^2 + 5 = z^2'], d: 'Q', g: ['elliptic', 'rational', 'famous', 'systems'], n: 'Three rational squares in arithmetic progression with difference 5; Fibonacci found $x = 41/12$.' },
  { t: 'Selmer\'s cubic', e: ['3x^3 + 4y^3 + 5z^3 = 0'], g: ['elliptic', 'cubic', 'famous'], n: 'It has nonzero solutions over the reals and over every $p$-adic field, yet its only rational solution is $(0, 0, 0)$: the Hasse principle fails.' },
  { t: 'A cubic with enormous solutions', e: ['313*(x^3+y^3)=t^3'], c: { positive: true }, g: ['elliptic', 'cubic', 'pari'], n: 'The curve has rank 1, and its generator is a Heegner point too large for any search. PARI/GP computes it, and the first multiple with $x, y, t > 0$ gives a solution in numbers of about 6,770 digits.' },
  { t: 'Rank and integral points on demand', e: ['y^2 + x*y + 3y = x^3 + 2x^2 + 4x + 500'], g: ['elliptic', 'pari'], n: 'A curve of conductor beyond the tables. PARI/GP computes its rank (1) and a generator in your browser, and elliptic logarithms give all integer solutions: four of them.' },
  { t: 'A right triangle of area 137', e: ['a^2 + b^2 = c^2', 'ab = 274'], d: 'Q', g: ['elliptic', 'rational', 'systems', 'pari'], n: 'Tunnell\'s test only says that 137 is congruent if the Birch–Swinnerton-Dyer conjecture holds. PARI/GP finds two independent points on $y^2 = x^3 - 137^2x$, and one of them gives a triangle.' },
  { t: 'The fruit puzzle', e: ['a/(b+c) + b/(c+a) + c/(a+b) = 4'], c: { positive: true }, g: ['elliptic', 'famous'], n: 'Bremner and Macleod: the smallest positive solution (least largest entry) has numbers of 79, 80 and 81 digits.' },
  { t: 'Lucas\'s cannonballs', e: ['n(n+1)(2n+1)/6 = m^2'], g: ['elliptic', 'famous'], n: 'When is a square pyramid of cannonballs a square number? Only for 1 and 24 layers (Watson, 1918). Over all integers the equation also has $n = 0$ and $n = -1$, with $m = 0$.' },
  { t: 'Nagell–Ljunggren', e: ['(x^5 - 1)/(x - 1) = y^2'], g: ['elliptic', 'famous'], n: 'A quartic of genus 1: $1 + 3 + 9 + 27 + 81 = 11^2$ is the only case with $|x| > 1$ (Ljunggren). The other integer solutions have $x = 0$ or $x = -1$.' },
  // cubic
  { t: 'The taxicab number 1729', e: ['x^3 + y^3 = 1729'], g: ['cubic', 'famous'], n: 'Hardy\'s taxi: $1729 = 1^3 + 12^3 = 9^3 + 10^3$, with a proof that there is no other way, apart from the order of the two cubes.' },
  { t: 'Fermat\'s Last Theorem for cubes', e: ['x^3 + y^3 = z^3'], c: { nonzero: true }, g: ['cubic', 'famous', 'nosol'], n: 'Euler\'s theorem: no solutions in nonzero integers.' },
  { t: 'Sum of three cubes: 42', e: ['x^3 + y^3 + z^3 = 42'], g: ['cubic', 'famous', 'surface'], n: 'Solved by Booker and Sutherland in 2019, with 17-digit numbers.' },
  { t: 'Sum of three cubes: 114', e: ['x^3 + y^3 + z^3 = 114'], g: ['cubic', 'open', 'surface'], n: 'As of 2026, the smallest positive number for which nobody knows whether a solution exists.' },
  { t: 'Sum of three cubes: 3', e: ['x^3 + y^3 + z^3 = 3'], g: ['cubic', 'open', 'famous', 'surface'], n: 'Mordell asked whether there are solutions beyond the small ones. One was found in 2019; whether there are infinitely many is open.' },
  { t: 'Mahler\'s families', e: ['X^3 + Y^3 + Z^3 = 1000'], g: ['cubic', 'surface'], n: 'A cube as a sum of three cubes: infinitely many solutions from polynomial families.' },
  { t: 'Ryley\'s theorem', e: ['x^3 + y^3 + z^3 = 7'], d: 'Q', g: ['cubic', 'rational', 'surface'], n: 'Every rational number is a sum of three rational cubes, by an explicit formula.' },
  // Thue
  { t: 'A Thue equation', e: ['x^3 - 2y^3 = 1'], g: ['thue', 'cubic'], n: 'Two solutions, $(1, 0)$ and $(-1, -1)$, and a proof that there are no others.' },
  { t: 'A Thue equation with nine solutions', e: ['x^3 + x^2*y - 2x*y^2 - y^3 = 1'], g: ['thue', 'cubic', 'pari'], n: 'An irreducible cubic form of discriminant 49, with three real roots: PARI/GP finds all nine solutions in your browser.' },
  { t: 'A demanding Thue equation', e: ['x^3 - 1000003x^2*y + 7x*y^2 - 11y^3 = 1'], g: ['thue', 'cubic', 'pari'], n: 'PARI/GP rarely finishes this one within the browser\'s time limit. The Analyzer then says so, offers to keep going, and gives code to run elsewhere.' },
  // surfaces
  { t: 'Markov numbers', e: ['x^2 + y^2 + z^2 = 3xyz'], c: { positive: true }, g: ['surface', 'famous'], n: 'The Markov tree: every positive solution comes from $(1, 1, 1)$ by Vieta jumping.' },
  { t: 'The Markov surface, all signs', e: ['x^2 + y^2 + z^2 = 3xyz'], g: ['surface', 'threeD'], n: 'The same equation without the sign condition, drawn in 3D.' },
  { t: 'Hurwitz\'s equation in four unknowns', e: ['a^2+b^2+c^2+d^2=a*b*c*d'], c: { positive: true }, g: ['surface', 'famous'], n: 'The Markov equation\'s relative: all positive solutions descend from $(2, 2, 2, 2)$.' },
  { t: 'Taxicab numbers', e: ['a^3 + b^3 = c^3 + d^3'], c: { positive: true }, g: ['surface', 'cubic', 'famous'], n: 'Sums of two positive cubes in two ways: infinitely many, for instance $(t, 12t, 9t, 10t)$ for every $t \\ge 1$. As set here, the same pair on both sides counts too.' },
  { t: 'Euler\'s quartic', e: ['a^4 + b^4 = c^4 + d^4'], c: { positive: true, distinct: true }, g: ['surface', 'higher', 'famous'], n: 'Sums of two fourth powers in two ways, starting with $59^4 + 158^4 = 133^4 + 134^4$.' },
  { t: 'Elliptic fibres on a surface', e: ['a/(a^2+1) + b/(b^2+1) = c/(c^2+1)'], d: 'Q', c: { positive: true }, g: ['surface', 'rational'], n: 'A plane section whose smooth model has genus 1, with a positive rational point and a point of infinite order: this proves there are infinitely many positive rational solutions.' },
  { t: 'Euler\'s conjecture for fourth powers', e: ['x^4 + y^4 + z^4 = w^4'], c: { positive: true }, g: ['surface', 'higher', 'famous'], n: 'Euler conjectured that there are no positive solutions. Elkies showed in a paper of 1988 that there are infinitely many; the one with the smallest $w$, found by Frye, is $95800^4 + 217519^4 + 414560^4 = 422481^4$.' },
  { t: 'Equal sums of sixth powers', e: ['x^6 + y^6 + z^6 = a^6 + b^6 + c^6'], c: { nonzero: true }, g: ['surface', 'higher'], n: 'As a projective variety this is a fourfold, beyond the plane sections the Analyzer tries. It lists known solutions, starting with $3^6 + 19^6 + 22^6 = 10^6 + 15^6 + 23^6$ (Subba Rao), and Brudno\'s infinitely many.' },
  // quadratic certificates
  { t: 'A certificate from the Grechuk–Go table', e: ['y^3 - y = x^4 + 2*x - 2'], g: ['cert', 'nosol', 'higher'], n: 'No integer solutions: the identities of the certificate would force a prime divisor that cannot exist.' },
  { t: 'A certificate with a mixed term', e: ['y^3 + x*y = x^4 + 4'], g: ['cert', 'nosol', 'higher'], n: 'No integer solutions; the Analyzer verifies each identity of the certificate.' },
  { t: 'A certificate for a quartic in both unknowns', e: ['2*x^4 + x - y^4 + 2*y + 1 = 0'], g: ['cert', 'nosol', 'higher'], n: 'No integer solutions, from a proposition of the Grechuk–Go paper.' },
  // higher degree
  { t: 'Fermat\'s descent', e: ['x^4 + y^4 = z^2'], c: { positive: true }, g: ['higher', 'famous', 'nosol'], n: 'Fermat\'s own proof by infinite descent: no positive solutions.' },
  { t: 'Fourth powers adding to 17 squares', e: ['x^4 + y^4 = 17z^2'], c: { positive: true }, g: ['higher', 'elliptic', 'pari'], n: 'Infinitely many solutions that are not multiples of one another: $(1, 2, 1)$, $(2, 13, 41)$, $(38, 43, 569)$, and so on. They come from the points of an elliptic curve of rank 2 whose image under the 2-descent map is the class of 17.' },
  { t: 'A quartic that fools every congruence', e: ['x^4 + y^4 = 1513z^2'], c: { positive: true }, g: ['higher', 'elliptic', 'nosol', 'pari'], n: 'Soluble in the reals and modulo every prime power, yet without solutions: the elliptic curve $Y^2 = X(X^2 + 1513^2)$ has no rational point whose $X$ is 1513 times a square.' },
  { t: 'A Fermat quartic without rational points', e: ['x^4 + y^4 = 2642'], d: 'Q', g: ['higher', 'rational', 'nosol', 'pari'], n: 'No congruence excludes it and both elliptic curves it covers have positive rank. Bremner and Morton\'s descent in $\\mathbb{Z}[\\zeta_8]$, carried out by the Analyzer, shows that it has no rational point.' },
  { t: 'A diagonal cubic of rank 1', e: ['x^3 + 15y^3 + 22z^3 = 0'], g: ['cubic', 'elliptic', 'nosol', 'pari'], n: 'Everywhere locally soluble, and the elliptic curve behind it has infinitely many points, but none of them comes from a solution: the class of $15/22$ is not in the image of the 3-descent map. Only $(0, 0, 0)$.' },
  { t: 'Twenty-third powers and twice a square', e: ['x^23 + y^23 = 2z^2'], c: { primitive: true }, g: ['higher'], n: 'A theorem of Bennett and Skinner (2004), proved with modular forms: apart from $1 + 1 = 2 \\cdot 1^2$ and $1 + (-1) = 0$ there are no primitive solutions.' },
  { t: 'Four cubes adding to 4', e: ['x^3 + y^3 + z^3 + t^3 = 4'], g: ['cubic', 'pell'], n: 'Starting from $(-5, 4, 1, 4)$, a Pell equation produces infinitely many solutions; the Analyzer shows the step and the next two solutions.' },
  { t: 'Ljunggren\'s equation', e: ['x^2 + 1 = 2y^4'], c: { positive: true }, g: ['higher', 'famous', 'elliptic', 'pari'], n: 'Only $(1, 1)$ and $(239, 13)$. Ljunggren\'s 1942 proof is famously hard; the Analyzer proves it from the integral points of the elliptic curve $Y^2 = X^3 - 2X$.' },
  { t: 'Cohn\'s exceptional 1785', e: ['x^4 - 1785y^2 = 1'], g: ['higher', 'pell', 'elliptic', 'pari'], n: 'A fourth power in a Pell sequence. For every other $D$ there is at most one positive solution; here $x = 13$ and $x = 239$ both work.' },
  { t: 'Lebesgue–Nagell beyond the tables', e: ['x^2 + 341 = y^5'], g: ['higher'], n: 'Proved by the Analyzer, by descent in $\\mathbb{Q}(\\sqrt{-341})$: up to the sign of $x$ the only solution is $2759646^2 + 341 = 377^5$.' },
  { t: 'An exponent that divides the class number', e: ['x^2 + 47 = y^5'], g: ['higher', 'field', 'pari'], n: 'The class number of $\\mathbb{Q}(\\sqrt{-47})$ is 5, the case the classical descent cannot handle. The solutions $(\\pm 14, 3)$ come from two non-principal classes.' },
  { t: 'A fifth power in a real quadratic field', e: ['x^2 - 2 = y^5'], g: ['higher', 'field', 'pari'], n: 'In $\\mathbb{Z}[\\sqrt{2}]$ the units $\\pm(1 + \\sqrt{2})^k$ leave five Thue equations of degree 5. The only solutions are $(\\pm 1, -1)$.' },
  { t: 'A quadratic equal to a fifth power', e: ['x^2 + x + 2 = y^5'], g: ['higher', 'field', 'pari'], n: 'Completing the square leads to $\\mathbb{Q}(\\sqrt{-7})$, where 2 splits. The solutions are $x = 5$ and $x = -6$, with $y = 2$.' },
  { t: 'Twice a square plus one', e: ['2*x^2 + 1 = y^5'], g: ['higher', 'field', 'pari'], n: 'Solved in $\\mathbb{Z}[\\sqrt{-2}]$: besides $(0, 1)$ the only solutions are $2 \\cdot 11^2 + 1 = 3^5$ with either sign of $x$.' },
  { t: 'A curve of genus 2', e: ['y^2 = x^5 + 2'], g: ['higher', 'field', 'pari'], n: 'A hyperelliptic curve solved in $\\mathbb{Z}[\\sqrt{2}]$: the only integer points are $(-1, \\pm 1)$.' },
  { t: 'Lander and Parkin\'s counterexample', e: ['a^5 + b^5 + c^5 + d^5 = e^5'], c: { positive: true }, g: ['higher', 'famous'], n: 'Four fifth powers that add up to a fifth power: $27^5 + 84^5 + 110^5 + 133^5 = 144^5$.' },
  { t: 'Generalized Fermat, exponents 2, 3, 7', e: ['x^2 + y^3 = z^7'], c: { primitive: true }, g: ['higher', 'famous'], n: 'Coprime solutions are finite in number and all known (Poonen, Schaefer and Stoll).' },
  // exponents and factorials
  { t: 'Ramanujan–Nagell', e: ['2^n - 7 = x^2'], g: ['expo', 'famous'], n: 'Ramanujan\'s question, settled by Nagell: $n = 3, 4, 5, 7, 15$.' },
  { t: 'Catalan\'s equation', e: ['x^a - y^b = 1'], c: { positive: true }, g: ['expo', 'famous'], n: 'Mihăilescu\'s theorem: with both exponents greater than 1, the only solution is $3^2 - 2^3 = 1$. Exponent 1 is allowed here, so the Analyzer also gives those infinite families.' },
  { t: 'A Pillai equation', e: ['2^x - 3^y = 13'], g: ['expo'], n: 'A fixed difference between a power of 2 and a power of 3.' },
  { t: 'Three consecutive integers from 2s and 3s', e: ['x(x+1)(x+2) = 2^a*3^b'], g: ['expo'], n: 'Two of the factors share at most a factor of 2, and there are three factors for two primes, so one factor is $\\pm 1$ or $\\pm 2$: only $1 \\cdot 2 \\cdot 3$ and $2 \\cdot 3 \\cdot 4$.' },
  { t: 'Sierpiński\'s $3^x + 4^y = 5^z$', e: ['3^x + 4^y = 5^z'], g: ['expo', 'famous'], n: 'The Pythagorean triple 3, 4, 5 with unknown exponents.' },
  { t: 'Brocard\'s problem', e: ['n! + 1 = m^2'], g: ['expo', 'open', 'famous'], n: 'Known for $n = 4, 5, 7$. Whether there are others is open.' },
  // unit fractions
  { t: 'Erdős–Straus for 13', e: ['1/x + 1/y + 1/z = 4/13'], c: { positive: true }, g: ['fractions', 'famous', 'open'], n: 'The conjecture says that $4/n$ is a sum of three positive unit fractions for every $n \\ge 2$; it is open in general. For $n = 13$ the Analyzer lists every solution, such as $1/4 + 1/26 + 1/52$.' },
  { t: 'Four unit fractions', e: ['1/a + 1/b + 1/c + 1/d = 4/199'], c: { positive: true }, g: ['fractions'], n: 'Writing $4/199$ as a sum of four unit fractions.' },
  { t: 'One as six unit fractions', e: ['1/a + 1/b + 1/c + 1/d + 1/e + 1/f = 1'], c: { positive: true }, g: ['fractions'], n: '3462 solutions up to order, repeated denominators allowed.' },
  // systems
  { t: 'Eliminate linear unknowns', e: ['x^2 + y - z = 0', '2x + 5y - 4z = 0'], g: ['systems'], n: 'Two unknowns appear only linearly, so they can be eliminated.' },
  { t: 'Sum and sum of squares', e: ['x + y + z = 6', 'x^2 + y^2 + z^2 = 14'], g: ['systems'], n: 'A plane meets a sphere: the six orderings of $(1, 2, 3)$.' },
  { t: 'Euler bricks', e: ['a^2 + b^2 = d^2', 'a^2 + c^2 = e^2', 'b^2 + c^2 = f^2'], c: { positive: true }, g: ['systems', 'famous'], n: 'Boxes whose edges and face diagonals are all integers. The one with the shortest longest edge has edges 44, 117, 240.' },
];
const CONS = [
  { k: 'positive', l: 'Positive' }, { k: 'nonneg', l: '≥ 0' }, { k: 'nonzero', l: '≠ 0' }, { k: 'distinct', l: 'Distinct' }, { k: 'primitive', l: 'gcd = 1' },
];
const S = { searchSec: 5, lines: ['y^2 = x^3 - 5'], domain: 'Z', cons: { positive: false, nonneg: false, nonzero: false, distinct: false, primitive: false }, bound: 60,
  P: null, cls: null, code: null, res: {}, kb: [], claude: null, claudeBusy: false, idLog: [], runId: 0, claudeVerified: new Set(), dbChecked: false };
try { const saved = JSON.parse(localStorage.getItem('dio-state') || 'null'); if (saved && Array.isArray(saved.lines) && saved.lines.length) { S.lines = saved.lines; S.domain = saved.domain === 'Q' ? 'Q' : 'Z'; Object.assign(S.cons, saved.cons || {}); S.searchSec = [5, 15, 60].includes(+saved.searchSec) ? +saved.searchSec : 5; } } catch (e) { /* no storage */ }
const save = () => { try { localStorage.setItem('dio-state', JSON.stringify({ lines: S.lines, domain: S.domain, cons: userCons(), searchSec: S.searchSec })); } catch (e) { /* ignore */ } };
// A problem travels in the URL as #q-<hex of UTF-8 JSON>: claude.ai passes only a plain #name (letters, digits,
// hyphens) from the artifact's link to the page, so the site's "Open in Claude" link encodes the equation this way.
const CLAUDE_URL = 'https://claude.ai/artifact/WzG9t4ZVeRQUVnFyGM7j9A';
// One limit, the same on both ends: the JSON payload may be at most HANDOFF_MAX bytes. A problem that does not fit
// is never shortened: the sender offers to copy it instead, and the receiver ignores an oversized or malformed hash.
const HANDOFF_MAX = 3000;
function encodeProblem(snap) { // snap = { l: [equations], d: 'Z'|'Q', c: [constraint keys] } -> 'q-<hex>' or null
  const bytes = new TextEncoder().encode(JSON.stringify({ l: snap.l, d: snap.d, c: snap.c }));
  if (!snap.l.length || bytes.length > HANDOFF_MAX) return null;
  return 'q-' + Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
function decodeProblem(hash) { // '#q-<hex>' -> snapshot, or null; never a partial problem
  const m = /^#?q-([0-9a-f]+)$/.exec(hash || ''); if (!m || m[1].length % 2 || m[1].length > 2 * HANDOFF_MAX) return null;
  try {
    const o = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(m[1].match(/../g).map(x => parseInt(x, 16)))));
    if (!o || !Array.isArray(o.l) || !o.l.length || !o.l.every(x => typeof x === 'string')) return null;
    if (o.d !== 'Z' && o.d !== 'Q') return null;
    if (!Array.isArray(o.c) || !o.c.every(k => Object.prototype.hasOwnProperty.call(S.cons, k))) return null;
    return { l: o.l.slice(), d: o.d, c: o.c.slice() };
  } catch (e) { return null; }
}
/* A link to a problem that a person can read and type (2026-12-15): #eq=y^2=x^3-5&over=Z, one eq= per equation, then
   with=positive,distinct (the constraint keys) when there are any, and over=Z or over=Q last, so that the address never
   ends in a bracket or other punctuation that a mail or chat program would cut off. Spaces next to an operator are
   dropped (the parser ignores them); everything outside letters, digits and + - * / ^ = ( ) , . ! is percent-encoded.
   The affinemess.com page is addressed this way. The copy inside claude.ai still needs #q-<hex> (see above), so both
   pages read both forms. As with #q-, a link that is malformed or names something unknown loads nothing. */
const SITE_URL = 'https://affinemess.com/diophantine-analyzer.html', LINK_MAX = 2000;
function linkHash(snap) { // snapshot -> 'eq=...&over=Z', or null when it would be too long for an address
  if (!snap || !snap.l.length) return null;
  const val = s => encodeURIComponent(s.trim().replace(/\s+/g, ' ').replace(/ ?([-+*\/^=(),]) ?/g, '$1')).replace(/%5E/g, '^').replace(/%2B/g, '+').replace(/%2F/g, '/').replace(/%3D/g, '=').replace(/%2C/g, ',');
  const h = snap.l.map(l => 'eq=' + val(l)).concat(snap.c.length ? ['with=' + snap.c.join(',')] : [], ['over=' + snap.d]).join('&');
  return h.length > LINK_MAX ? null : h;
}
function parseLink(hash) { // '#eq=...&over=Z' -> snapshot, or null; over= may be left out (integers), nothing else may be wrong
  const h = String(hash || '').replace(/^#/, ''); if (!/^eq=/.test(h) || h.length > 4 * LINK_MAX) return null;
  const snap = { l: [], d: 'Z', c: [] };
  try {
    for (const part of h.split('&')) {
      const i = part.indexOf('='); if (i < 0) return null;
      const k = part.slice(0, i), v = decodeURIComponent(part.slice(i + 1)).trim();
      if (k === 'eq') { if (!v) return null; snap.l.push(v); }
      else if (k === 'over') { if (v !== 'Z' && v !== 'Q') return null; snap.d = v; }
      else if (k === 'with') { for (const c of v.split(',').filter(Boolean)) { if (!Object.prototype.hasOwnProperty.call(S.cons, c)) return null; if (!snap.c.includes(c)) snap.c.push(c); } }
      else return null;
    }
  } catch (e) { return null; }
  return snap.l.length ? snap : null;
}
const readLink = hash => decodeProblem(hash) || parseLink(hash);
// The address to give someone for a problem: inside claude.ai the Analyzer's page there, anywhere else affinemess.com
function shareUrl(snap) { if (IN_CLAUDE) { const h = snap && encodeProblem(snap); return h ? CLAUDE_URL + '#' + h : null; } const h = linkHash(snap); return h ? SITE_URL + '#' + h : null; }
function siteUrl(snap) { const h = linkHash(snap); return h ? SITE_URL + '#' + h : null; }
(function loadFromHash() {
  const snap = readLink(location.hash); if (!snap) return;
  S.lines = snap.l; S.domain = snap.d; for (const k in S.cons) S.cons[k] = snap.c.includes(k);
})();
// a link opened in a tab that already shows the Analyzer changes only the hash: load it then too
addEventListener('hashchange', () => { const snap = readLink(location.hash); if (snap) window.__dio.load(snap.l, snap.d, snap.c); });
// After each analysis the address bar holds the link to it (replaceState: no history entry; only when the Analyzer is the
// top window or inside claude.ai, since the address of any other frame is not shown). #about and #examples are left alone on the first run.
function syncAddress() {
  let top = false; try { top = window.self === window.top; } catch (e) { /* framed */ }
  if (!S.ran || (!top && !IN_CLAUDE)) return;
  if (S.runId <= 1 && /^#(about|examples)$/.test(location.hash)) return;
  const h = IN_CLAUDE ? encodeProblem(S.ran) : linkHash(S.ran); // claude.ai copies a plain #name of its frame into its own address and its Share link
  try { history.replaceState(history.state, '', location.pathname + location.search + (h ? '#' + h : '')); } catch (e) { /* file: pages */ }
}

/* ---------------- editor ---------------- */
function loadExample(i) {
  const x = EXAMPLES[i]; if (!x) return;
  S.lines = x.e.slice(); loadSettings(x.d || 'Z', x.c || {});
  if (V.mode !== (x.v || 'shape')) setView(x.v || 'shape'); buildRows(); syncControls(); schedule(0);
}
function buildRows() {
  $('#rows').innerHTML = S.lines.map((l, i) => `<div class="eqrow"><input class="am-input eq" data-i="${i}" value="${esc(l)}" spellcheck="false" autocomplete="off" aria-label="Equation ${i + 1}" placeholder="${i ? 'another equation' : 'e.g. y^2 = x^3 + 17'}">${S.lines.length > 1 ? `<button class="am-btn" data-del="${i}" aria-label="Remove equation ${i + 1}">×</button>` : '<span></span>'}<div class="preview" id="pv${i}"></div></div>`).join('');
  S.lines.forEach((_, i) => preview(i));
}
// Pasting several lines into an equation box splits them into one row each (a system copied from elsewhere)
$('#rows').addEventListener('paste', e => {
  const t = e.target; if (!t.matches || !t.matches('input.eq')) return;
  const rows = (e.clipboardData && e.clipboardData.getData('text') || '').split(/\r?\n/).map(x => x.trim()).filter(Boolean);
  if (rows.length < 2) return;
  e.preventDefault(); const i = +t.dataset.i;
  S.lines.splice(i, 1, ...(S.lines[i].trim() ? [S.lines[i]].concat(rows) : rows)); buildRows(); markDirty();
});
function preview(i) {
  const el = $('#pv' + i); if (!el) return; const s = S.lines[i];
  if (!s.trim()) { el.className = 'preview'; el.innerHTML = ''; return; }
  let p = DE.parseEquation(s);
  if (!p.ok && !p.scope) { // tolerate unfinished typing: close parentheses
    const open = (s.match(/[([{]/g) || []).length - (s.match(/[)\]}]/g) || []).length;
    if (open > 0) { const p2 = DE.parseEquation(s + ')'.repeat(open)); if (p2.ok) p = p2; }
  }
  if (p.ok) { el.className = 'preview'; el.innerHTML = tex(p.latex); }
  else { el.className = 'preview err'; el.textContent = p.error; }
}
$('#rows').addEventListener('input', e => { const i = e.target.dataset.i; if (i == null) return; S.lines[+i] = e.target.value; preview(+i); markDirty(); });
$('#rows').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input.eq')) { e.preventDefault(); go(); } });
$('#rows').addEventListener('click', e => { const d = e.target.closest('[data-del]'); if (!d) return; S.lines.splice(+d.dataset.del, 1); buildRows(); markDirty(); });
$('#goBtn').addEventListener('click', go);
/* The engine runs only on Enter / Analyze (or an example pick). Settings re-run at once, unless the equation is being edited. */
function markDirty() {
  const draft = S.pendingSettings || { cons: userCons(), domain: S.domain, searchSec: S.searchSec };
  const settingsMatch = S.ran && draft.domain === S.ran.d &&
    S.ranSec === draft.searchSec && Object.keys(draft.cons).every(k => !!draft.cons[k] === S.ran.c.includes(k));
  if (settingsMatch) S.pendingSettings = null;
  S.dirty = !settingsMatch || S.lines.join('\n') !== S.ranLines;
  syncGo();
}
function syncGo() {
  $('#goBtn').classList.toggle('am-main', !!S.dirty);
  $('#dirtyNote').textContent = S.dirty ? 'Edited: press Enter or Analyze to update the report.' : '';
  $('#earlierReport').hidden = !(S.dirty && S.ran);
}
$('#updateReport').addEventListener('click', () => {
  go();
  $('#report').scrollTop = 0;
  $('#goBtn').focus({ preventScroll: true });
});
function go() { clearTimeout(timer); run(); }
// Worker callbacks, report renderers and exports use S.cons, S.domain and
// S.searchSec. Do not relabel an earlier result with uncommitted controls.
function editSettings() {
  if (!S.pendingSettings) S.pendingSettings = { cons: { ...userCons() }, domain: S.domain, searchSec: S.searchSec };
  return S.pendingSettings;
}
function loadSettings(domain, cons) {
  const draft = editSettings();
  draft.domain = domain;
  for (const k in draft.cons) draft.cons[k] = !!cons[k];
}
function commitSettings() {
  if (S.ucons) { S.cons = S.ucons; S.ucons = null; } // back to the constraints as selected (see userCons)
  if (S.pendingSettings) { Object.assign(S, S.pendingSettings); S.pendingSettings = null; }
}
/* The constraints as the user selected them. They are S.cons, except while a problem with a free variable is analyzed
   with gcd = 1 selected: the equations are then solved in the other variables without that constraint (S.cons, which
   every solver reads, has it off), and the gcd of the whole solution is settled when the free variables are put back
   (liftVerdict). S.ucons holds the selection meanwhile; controls, saved state, links and exports read userCons(). */
function userCons() { return S.ucons || S.cons; }
function settingChanged() { if (S.dirty) { markDirty(); if (!S.dirty) return; $('#dirtyNote').textContent = 'Settings changed: they apply when you press Enter or Analyze.'; return; } schedule(0); }
$('#addEq').addEventListener('click', () => { S.lines.push(''); buildRows(); markDirty(); const ins = document.querySelectorAll('input.eq'); ins[ins.length - 1].focus(); });
$('#chips').innerHTML = CONS.map(c => `<button class="am-btn am-sw" data-c="${c.k}" aria-pressed="false">${esc(c.l)}</button>`).join('');
$('#chips').addEventListener('click', e => { const b = e.target.closest('[data-c]'); if (!b) return; const k = b.dataset.c, draft = editSettings(); draft.cons[k] = !draft.cons[k]; if (k === 'positive' && draft.cons.positive) draft.cons.nonneg = false; if (k === 'nonneg' && draft.cons.nonneg) draft.cons.positive = false; syncControls(); settingChanged(); });
function setDomain(d) { editSettings().domain = d; syncControls(); settingChanged(); }
$('#domZ').addEventListener('click', () => setDomain('Z'));
$('#domQ').addEventListener('click', () => setDomain('Q'));
document.addEventListener('click', e => { if (e.target && e.target.id === 'bqMore' && !S.dirty) { editSettings().searchSec = 60; syncControls(); go(); } });
$('#secSeg').addEventListener('click', e => { const b = e.target.closest('[data-sec]'); if (!b) return; editSettings().searchSec = +b.dataset.sec; syncControls(); settingChanged(); });
function syncControls() {
  const draft = S.pendingSettings || { cons: userCons(), domain: S.domain, searchSec: S.searchSec };
  for (const [id, d] of [['domZ', 'Z'], ['domQ', 'Q']]) { const b = $('#' + id); b.classList.toggle('is-on', draft.domain === d); b.setAttribute('aria-pressed', draft.domain === d); }
  document.querySelectorAll('[data-c]').forEach(b => { const on = !!draft.cons[b.dataset.c]; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); b.disabled = draft.domain === 'Q' && b.dataset.c === 'primitive'; });
  document.querySelectorAll('[data-sec]').forEach(b => { const on = +b.dataset.sec === draft.searchSec; b.classList.toggle('is-on', on); b.setAttribute('aria-pressed', on); });
}
let timer = null;
function schedule(ms = 450) { clearTimeout(timer); timer = setTimeout(run, ms); }

/* ---------------- workers ---------------- */
const engineSrc = makeEngine.toString();
const workerUrl = URL.createObjectURL(new Blob([`const DE=(${engineSrc})();
onmessage=(e)=>{const {id,op,P,opts}=e.data;try{let out;
if(op==='local')out=DE.localCheck(P,opts);
else if(op==='box'){const b=DE.boundedBox(P);if(b)out={box:{lo:b.lo.map(String),hi:b.hi.map(String),reason:b.reason,kind:b.kind||'',bounds:b.bounds||null},res:DE.enumerateBox(P,b,opts)};else{const fs=DE.formSplit(P);if(fs)out={box:{kind:'split',reason:fs.reason,factor:fs.factor,m:fs.m,lines:fs.lines},res:{solutions:fs.solutions,complete:true}};else{const ob=DE.orderBound(P,{timeMs:Math.min(6000,opts.timeMs||4000)});out=ob?{box:{kind:'order',reason:ob.reason,order:ob.order,blocks:ob.blocks,lo:ob.lo,nodes:ob.nodes},res:{solutions:ob.solutions,complete:true}}:null;}}}
else if(op==='search')out=DE.search(P,opts);
else if(op==='xlocal')out=DE.xLocal(P,opts);
else if(op==='xpillai')out=DE.xPillai(P,opts);
else if(op==='xsearch')out=DE.xSearch(P,opts);
else if(op==='family')out=DE.familyFinder(P,opts);
else if(op==='xfamily')out=DE.xFamily(P,opts);
else if(op==='xfact')out=DE.xFactBound(P,opts);
else if(op==='cubic')out=DE.cubicReport(P,opts);
else if(op==='fibration')out=DE.fibrationFinder(P,opts);
else if(op==='eslp')out=DE.eslpSearch(P,DE.eslpData(P),opts);
else if(op==='bmsmall'){out=DE.bmEvalA(opts.N,opts.row,opts.k,opts.T);out=out&&out.map(String);}
else if(op==='mforms')out=DE.mordellForms(opts.k,opts);
else if(op==='egypt'){const r=DE.egyptianSolve(P,{deadline:Date.now()+opts.timeMs});out=r;}
else if(op==='qsurf')out=DE.quadricSurfaceFamily(P,{deadline:Date.now()+opts.timeMs});
else if(op==='quadric')out=DE.quadricSolve(P,{deadline:Date.now()+opts.timeMs});
else if(op==='binquad')out=opts.dat.D<0n?{elliptic:DE.ellipticQuadratic(P,opts.dat,opts.cap)}:DE.solveBinQuad(opts.dat,{X:opts.X,Y:opts.Y,deadline:Date.now()+opts.timeMs});
postMessage({id,ok:true,out});}catch(err){postMessage({id,ok:false,err:String(err&&err.message||err)});}};`], { type: 'text/javascript' }));
function makeJobRunner() {
  let w = null, seq = 0; const pending = new Map();
  const ensure = () => { if (!w) { w = new Worker(workerUrl); w.onmessage = e => { const p = pending.get(e.data.id); if (!p) return; pending.delete(e.data.id); e.data.ok ? p.res(e.data.out) : p.rej(new Error(e.data.err)); }; } return w; };
  return {
    run(op, P, opts) { const id = ++seq; return new Promise((res, rej) => { pending.set(id, { res, rej }); ensure().postMessage({ id, op, P, opts }); }); },
    cancel() { if (w) { w.terminate(); w = null; } for (const p of pending.values()) p.rej(new Error('cancelled')); pending.clear(); },
  };
}
const jobs = makeJobRunner();      // the page's own pipeline
const toolJobs = makeJobRunner();  // Claude's tool calls

/* Python (SymPy) in a worker, loaded on demand */
const PY_BASE = 'https://cdn.jsdelivr.net/pyodide/v0.29.3/full/';
const PY_WRAP = `import sys, io, traceback
__buf = io.StringIO(); __old = (sys.stdout, sys.stderr); sys.stdout = __buf; sys.stderr = __buf
try:
    __ns = {}
    exec("from sympy import *\\nfrom sympy.solvers.diophantine.diophantine import *\\n", __ns)
    exec(__user_code, __ns)
except Exception:
    traceback.print_exc()
finally:
    sys.stdout, sys.stderr = __old
__buf.getvalue()[-12000:]`;
const pyUrl = URL.createObjectURL(new Blob([`let py=null,ready=null;
async function init(){importScripts('${PY_BASE}pyodide.js');py=await loadPyodide({indexURL:'${PY_BASE}'});await py.loadPackage('sympy');}
onmessage=async(e)=>{const {id,code}=e.data;try{if(!ready)ready=init();await ready;if(code==null){postMessage({id,ok:true,out:'ready'});return;}
py.globals.set('__user_code',code);const out=py.runPython(${JSON.stringify(PY_WRAP)});postMessage({id,ok:true,out:String(out)});}catch(err){ready=ready&&py?ready:null;postMessage({id,ok:false,err:String(err&&err.message||err)});}};`], { type: 'text/javascript' }));
const PY = { w: null, seq: 0, pending: new Map(), state: 'off' };
function py(code, timeoutMs = 120000) {
  if (!PY.w) { PY.w = new Worker(pyUrl); PY.w.onmessage = e => { const p = PY.pending.get(e.data.id); if (!p) return; PY.pending.delete(e.data.id); clearTimeout(p.t); e.data.ok ? p.res(e.data.out) : p.rej(new Error(e.data.err)); }; PY.w.onerror = () => { for (const p of PY.pending.values()) p.rej(new Error('Python could not start here')); PY.pending.clear(); PY.w = null; setPyState('failed'); }; }
  const id = ++PY.seq;
  return new Promise((res, rej) => { const t = setTimeout(() => { PY.pending.delete(id); PY.w && PY.w.terminate(); PY.w = null; setPyState('off'); rej(new Error('Python timed out and was restarted')); }, timeoutMs); PY.pending.set(id, { res, rej, t }); PY.w.postMessage({ id, code }); });
}
function setPyState(s) { PY.state = s; renderElsewhere(); renderClaudePanel(); }
async function loadPython() { if (PY.state === 'ready' || PY.state === 'loading') return; setPyState('loading'); try { await py(null, 180000); setPyState('ready'); } catch (e) { setPyState('failed'); PY.err = e.message; } }

/* PARI/GP in a worker: PARI 2.15 compiled to WebAssembly (pari/build.sh), loaded on request. One evaluation at a
   time; a run that passes its deadline is ended by terminating the worker (PARI's own alarm() does nothing here).
   The worker reads the Analyzer's GP library pari/am.gp once; when PARI's stack overflows it is enlarged and the
   code runs again. */
const pariUrl = URL.createObjectURL(new Blob([`let M=null,ev=null,ready=null,out=[],size=64;
async function init(base){importScripts(base+'pari.js');
const r=await fetch(base+'pari.wasm.gz');if(!r.ok)throw new Error('PARI could not be fetched ('+r.status+')');
const bin=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
const lr=await fetch(base+'am.gp?v=${DE.GP_LIB_VERSION}');if(!lr.ok)throw new Error('am.gp could not be fetched ('+lr.status+')');const lib=await lr.text();
M=await createPari({wasmBinary:bin,print:s=>out.push(s),printErr:s=>out.push(s)});M._am_init(size<<20);ev=M.cwrap('am_eval','string',['string']);out=[];ev(lib);}
onmessage=async(e)=>{const {id,code,base}=e.data;try{if(!ready)ready=init(base);await ready;if(code==null){postMessage({id,ok:true,out:'ready'});return;}
for(;;){out=[];const r=String(ev(code)||'').trim();if(/the PARI stack overflows/.test(r)&&size<1024){size*=4;M._am_setsize(size<<20);continue;}postMessage({id,ok:true,out:{text:out.join('\\n')+(r?'\\n'+r:''),error:!!r&&!/^%\\d+ = /.test(r)}});break;}}
catch(err){postMessage({id,ok:false,err:String(err&&err.message||err)});}};`], { type: 'text/javascript' }));
const PARI = { w: null, seq: 0, pending: new Map(), state: 'off' };
function pariStop(why) { for (const p of PARI.pending.values()) { clearTimeout(p.t); p.rej(new Error(why)); } PARI.pending.clear(); if (PARI.w) PARI.w.terminate(); PARI.w = null; PARI.state = 'off'; }
function pari(code, timeoutMs = 120000) {
  if (!PARI_BASE) return Promise.reject(new Error('PARI is not available in this build'));
  const drop = pariStop;
  if (!PARI.w) { PARI.w = new Worker(pariUrl);
    PARI.w.onmessage = e => { const p = PARI.pending.get(e.data.id); if (!p) return; PARI.pending.delete(e.data.id); clearTimeout(p.t); if (e.data.ok) { PARI.state = 'ready'; p.res(e.data.out); } else { p.rej(new Error(e.data.err)); drop('PARI stopped'); } };
    PARI.w.onerror = () => drop('PARI could not start here'); }
  const id = ++PARI.seq;
  return new Promise((res, rej) => { const t = setTimeout(() => { PARI.pending.delete(id); rej(new Error('timeout')); drop('PARI was stopped'); }, timeoutMs); PARI.pending.set(id, { res, rej, t }); PARI.w.postMessage({ id, code, base: PARI_BASE }); });
}

/* ---------------- runtime solvers: PARI/GP run by the Analyzer itself, without a click ----------------
   (Alon, 2026-12-10.) Two families where a complete method exists and PARI's thue() is the engine:
   - a Thue equation F(x, y) = m, F irreducible of degree >= 3: thue(thueinit(f, 1), m), unconditional (flag 1
     certifies the class group and units, so no GRH);
   - Mordell's equation y^2 = x^3 + k when the table has no row: every reduced binary cubic form of discriminant -108k
     (engine: mordellForms), F(u, v) = 1 for each (PARI for the irreducible ones, cubicFormSplit for the others), and
     X = H(u, v)/9 (mordellFromForm). No Mordell-Weil group is needed.
   The budget is 4 x the Time limit (20 / 60 / 240 s), or 5 minutes after "Keep going"; a run that passes it ends by
   terminating PARI's worker, and the Analyzer says the equation was too hard in that time. Solved Thue equations are
   remembered for the visit (RTC), so "Keep going" does not start over. S.rt: { kind, state: run | done | timeout |
   toobig | nopari | error, step, ... }. */
const RTC = new Map();
const rtBudget = () => S.rtTest || (S.rtLong ? 300000 : S.searchSec * 4000); // S.rtTest: a budget set by the tests (__dio.rtBudget)
const rtSec = ms => ms >= 60000 ? `${Math.round(ms / 60000)} minute${Math.round(ms / 60000) === 1 ? '' : 's'}` : `${Math.round(ms / 1000)} s`;
function rtPlan(P) {
  if (!P || !P.ok || P.expo || P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2 || !S.cls) return null;
  const fam = id => S.cls.fam.find(f => f.id === id), mo = fam('mordell'), th = fam('thue');
  const C = S.res.complete, up = !!(C && C.final && C.basis === 'cited' && !C.rt && th); // a Thue equation settled by a cited theorem: try to prove it here as well (quietly, small degrees only)
  if ((C && (C.final || C.verdict) && !up) || (S.res.local && S.res.local.obstruction) || certFor(P)) return null;
  if (mo) return MTX.pending > 0 || (MT && mtGet(String(mo.data.k))) ? null : { kind: 'mordell', mo };
  if (th) { const eq = P.eqs[0], used = DE.usedVars(eq), fp = DE.formPlusConst(eq); if (used.length !== 2 || !fp || fp.d < 3 || fp.m === 0n) return null;
    const co = new Array(fp.d + 1).fill(0n); for (const t of fp.form) co[t.e[used[0]]] = t.c; const ab = v => v < 0n ? -v : v;
    if (ab(co[fp.d]) > ab(co[0]) && co[0] !== 0n) { co.reverse(); used.reverse(); } // PARI is much faster on the variable with the smaller leading coefficient (monic if possible)
    return up && fp.d > 7 ? null : { kind: 'thue', co, m: fp.m, d: fp.d, xi: used[0], yi: used[1], up }; }
  return null;
}
// one Thue equation sum co[j] x^j y^(d-j) = m in PARI: [[u, v], ...] as strings, or 'reducible'; throws Error('timeout')
async function rtThue(co, m, deadline) {
  const d = co.length - 1, key = co.join(',') + '|' + m; if (RTC.has(key)) return RTC.get(key);
  const ms = deadline - performance.now(); if (ms < 250) throw new Error('timeout');
  const f = co.map((c, j) => c ? `(${c})*x^${j}` : '').filter(Boolean).join('+') || '0';
  const res = await pari(`{my(f=${f});if(poldegree(f)<${d}||!polisirreducible(f),print("REDUCIBLE"),print(thue(thueinit(f,1),${m})))}`, ms);
  const line = String(res.text || '').trim().split('\n').pop().trim(); let out = null;
  if (line === 'REDUCIBLE') out = 'reducible';
  else { const ps = [...line.matchAll(/\[(-?\d+), (-?\d+)\]/g)].map(q => [q[1], q[2]]); if (!res.error && '[' + ps.map(q => `[${q[0]}, ${q[1]}]`).join(', ') + ']' === line) out = ps; } // the whole line must be read, or nothing is
  if (out === null) throw new Error('PARI: ' + line.slice(0, 160));
  RTC.set(key, out); return out;
}
async function rtRun(P, id) {
  const plan = rtPlan(P); if (!plan) return;
  const R = S.rt = { kind: plan.kind, state: 'run', step: '', t0: performance.now(), budget: plan.up ? Math.min(10000, rtBudget()) : rtBudget(), usedPari: false, up: !!plan.up }; const deadline = R.t0 + R.budget;
  let last = 0; const say = (t, force) => { R.step = t; if (id === S.runId && (force || performance.now() - last > 400)) { last = performance.now(); renderAll(); } };
  const pariStep = t => say(`${PARI.state === 'ready' ? 'PARI/GP' : 'loading PARI/GP (2.5 MB, once), then'}: ${t} (up to ${rtSec(R.budget)})`, PARI.state !== 'ready');
  S.res.solving = true; say('', true);
  const known = allSolutions().map(s => s.vals.join(','));
  const finish = (all, cert, how) => { // all: every integer solution (tuples of strings), each checked below
    const bad = all.find(v => { try { return !DE.verify(Object.assign({}, P, { constraints: {}, exclusions: [] }), rationalTuple(v)).ok; } catch (e) { return true; } });
    const set = new Set(all.map(v => v.join(','))), miss = known.find(s => !set.has(s));
    if (bad || miss) { console.error('runtime solver: inconsistent result', bad, miss); R.state = 'error'; R.err = bad ? `(${bad.join(', ')}) is not a solution` : `the list misses the verified solution (${miss})`; return; }
    const sols = all.filter(v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } });
    const C = S.res.complete || (S.res.complete = {}); R.state = 'done'; R.n = all.length;
    Object.assign(C, { final: true, rt: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'runtime', basisHow: how, cert, basis: undefined, relies: undefined, vtext: undefined }, !sols.length && all.length ? { vtext: 'No solutions satisfying the constraints.' } : {});
    allSolutions.memo = null; };
  try {
    if (plan.kind === 'thue') {
      if (!PARI_BASE) { R.state = 'nopari'; return; }
      pariStep('solving the Thue equation'); R.usedPari = true;
      const out = await rtThue(plan.co.map(String), String(plan.m), deadline); if (id !== S.runId) return;
      if (out === 'reducible') { S.rt = null; return; } // not a Thue equation in the strict sense: the other methods take it
      R.sols = out;
      finish(out.map(([u, v]) => { const t = P.vars.map(() => '0'); t[plan.xi] = u; t[plan.yi] = v; return t; }),
        `Proven complete list, computed by the Analyzer: the left side is an irreducible binary form of degree ${plan.d}, so this is a Thue equation with finitely many solutions (Thue 1909), and PARI/GP's thue found all of them from Baker's bounds for linear forms in logarithms and lattice reduction (Bilu–Hanrot). It ran in your browser, with the class group and units of the number field certified (thueinit with flag 1), so the result does not assume GRH. Every solution was then verified by substitution.`, 'PARI thue, unconditional');
    } else {
      const mo = plan.mo, k = mo.data.k; say('listing the binary cubic forms', true);
      const fr = await jobs.run('mforms', P, { k: String(k), maxWork: S.rtLong ? 1.5e9 : 6e7 }); if (id !== S.runId) return;
      if (!fr || fr.tooBig) { R.state = 'toobig'; return; }
      const forms = fr.forms.map(F => ({ F, split: DE.cubicFormSplit(F) })); R.forms = forms; R.D = fr.D;
      if (forms.some(f => f.split && f.split.unknown)) { R.state = 'error'; R.err = 'a reducible form could not be factored'; return; }
      const irr = forms.filter(f => !f.split); R.nIrr = irr.length;
      if (irr.length && !PARI_BASE && !irr.every(f => RTC.has([f.F[3], f.F[2], f.F[1], f.F[0]].join(',') + '|1'))) { R.state = 'nopari'; return; }
      let q = 0; for (const f of forms) {
        if (f.split) f.sols = f.split.sols.map(s => s.map(String));
        else { q++; R.at = q; pariStep(`Thue equation ${q} of ${irr.length}`); R.usedPari = true; const out = await rtThue([f.F[3], f.F[2], f.F[1], f.F[0]].map(String), '1', deadline); if (id !== S.runId) return; if (out === 'reducible') throw new Error('PARI and the Analyzer disagree on a factorization'); f.sols = out; }
      }
      const X = new Map(); for (const f of forms) { f.pts = []; for (const [u, v] of f.sols) { const p = DE.mordellFromForm(f.F, u, v, k); if (!p) throw new Error('a Thue solution did not give a point'); f.pts.push(p); X.set(String(p[0]), p); } }
      const all = []; for (const [x, y] of [...X.values()].sort((p, q2) => (p[0] < q2[0] ? -1 : p[0] > q2[0] ? 1 : 0))) for (const yy of (y ? [y, -y] : [y])) { const t = P.vars.map(() => '0'); t[mo.data.xi] = (mo.data.flipX ? -x : x).toString(); t[mo.data.yi] = yy.toString(); all.push(t); }
      const nR = forms.length - irr.length;
      finish(all, `Proven complete list, computed by the Analyzer through the classical reduction to Thue equations (Mordell; Bennett–Ghadermarzi 2015). An integer solution $(X, Y)$ of $Y^2 = X^3 ${k < 0n ? '-' : '+'} ${k < 0n ? -k : k}$ gives the binary cubic form $x^3 - 3Xxy^2 + 2Yy^3$, of discriminant $-108k = ${fr.D}$, which takes the value 1 at $(1, 0)$; conversely, if $F(u, v) = 1$ for a form $F$ of that discriminant, then $X = H_F(u, v)/9$, with $H_F$ the Hessian of $F$. The Analyzer listed a reduced form in every class of such forms (${forms.length} form${forms.length === 1 ? '' : 's'}) and solved $F(u, v) = 1$ for each: ${irr.length ? `the ${irr.length} irreducible one${irr.length === 1 ? '' : 's'} with PARI/GP's thue, run in your browser with the class group and units certified (no GRH)` : ''}${irr.length && nR ? ', and ' : ''}${nR ? `the ${nR} reducible one${nR === 1 ? '' : 's'} by factoring` : ''}. Every solution was verified by substitution. The forms and their solutions are under How it was obtained.`, irr.length ? 'PARI thue, unconditional' : '');
    }
  } catch (e) { if (e.message === 'cancelled') throw e; if (id === S.runId) { R.state = e.message === 'timeout' ? 'timeout' : 'error'; R.err = e.message; } }
  finally { R.ms = performance.now() - R.t0; if (id === S.runId) { S.res.solving = false; if (S.rt && S.rt.state === 'run') S.rt.state = 'error'; if (S.rt && S.rt.up && S.rt.state !== 'done') S.rt = null; renderAll(); plotFit(); } }
}
const rtFormTex = F => { const [a, b, c, d] = F, mono = ['x^3', 'x^2y', 'xy^2', 'y^3']; let s = ''; [a, b, c, d].forEach((co, i) => { if (!co) return; const mag = co < 0n ? -co : co; s += (co < 0n ? (s ? ' - ' : '-') : (s ? ' + ' : '')) + (mag === 1n ? '' : mag) + mono[i]; }); return s; };
function rtCard() {
  const R = S.rt, P = S.P; if (!R || R.state === 'run' || !P) return '';
  const isM = R.kind === 'mordell', took = R.ms ? ` It took ${R.ms < 950 ? Math.round(R.ms) + ' ms' : (R.ms / 1000).toFixed(1) + ' s'}.` : '';
  const card = (title, b, label, text, html = '') => `<div class="card"><h4>${title} ${badge(b, label)}</h4><p>${richInline(text)}${html ? ' ' + html : ''}</p>`;
  const siteLink = (() => { const h = S.ran && siteUrl(S.ran); return h ? `<a href="${esc(h)}" target="_blank" rel="noopener">Open this equation on affinemess.com &#8599;</a>` : `<a href="https://affinemess.com/#applets/diophantine-analyzer" target="_blank" rel="noopener">Open the Analyzer on affinemess.com &#8599;</a>`; })();
  if (R.state === 'nopari') return card('Runtime solver: needs PARI/GP', 'partial', 'not run', `${isM ? `This $k$ is not in the table. The Analyzer can solve it at run time through ${R.nIrr} cubic Thue equation${R.nIrr === 1 ? '' : 's'}` : 'The Analyzer can solve a Thue equation completely at run time'}, with PARI/GP compiled for the browser. This copy runs inside claude.ai, which does not let it load PARI, so nothing was proven. On affinemess.com it is solved automatically.`, siteLink) + '</div>';
  if (R.state === 'toobig') return card('Runtime solver: too large', 'partial', 'not run', `Outside its table the Analyzer solves $y^2 = x^3 + k$ through the binary cubic forms of discriminant $-108k$. ${S.rtLong ? 'For $|k|$ this large (roughly beyond $10^{10}$) listing those forms alone takes too long in a browser, so this equation is too hard to solve in a browser in a reasonable time.' : 'For $|k|$ beyond about $10^8$ listing those forms alone takes more than a moment, so it was not attempted within the time limit.'} The search below still looks for solutions, without proving the list complete.`, S.rtLong ? '' : '<button class="am-btn" id="rtMore2">Keep going (up to 5 minutes)</button>') + '</div>';
  if (R.state === 'timeout') return card(`Runtime solver: too hard in ${rtSec(R.budget)}`, 'partial', 'out of time', `The method is complete, but PARI/GP did not finish ${isM ? `Thue equation ${R.at} of ${R.nIrr}` : 'the Thue equation'} within the ${rtSec(R.budget)} allowed${isM && R.at > 1 ? ` (${R.at - 1} ${R.at === 2 ? 'was' : 'were'} solved)` : ''}, so nothing is claimed. The slow part is usually certifying the class group and units of the number field.${S.rtLong ? ' This equation is too hard for the browser in a reasonable time. The search below still looks for solutions, without proving the list complete; the PARI/GP code under What you can do next has no time limit in your own gp.' : isM && R.at > 1 ? ' The equations already solved are kept.' : ''}`, S.rtLong ? '' : '<button class="am-btn" id="rtMore2">Keep going (up to 5 minutes)</button>') + '</div>';
  if (R.state === 'error') return card('Runtime solver: no result', 'partial', 'not used', `The runtime solver stopped without a result that could be trusted (${String(R.err || 'unknown').slice(0, 200).replace(/[$`*]/g, '')}), so nothing is claimed from it.`) + '</div>';
  if (!isM) return card('Runtime solver: Thue equation', 'complete', 'solved', `PARI/GP (compiled to WebAssembly, running on your device) solved the Thue equation with \`thue(thueinit(f, 1), m)\` and returned ${R.n} solution${R.n === 1 ? '' : 's'}; each was verified by substitution.${took}`) + '</div>';
  const rows = R.forms.slice(0, 60).map(f => `<tr><td>${tex(rtFormTex(f.F))}</td><td>${f.split ? 'factoring' : 'PARI thue'}</td><td>${f.sols.length ? tex(f.sols.map(s => `(${s[0]}, ${s[1]})`).join(',\\ ')) : 'none'}</td><td>${f.pts.length ? tex(f.pts.map(p => p[1] ? `(${p[0]}, \\pm ${p[1]})` : `(${p[0]}, 0)`).join(',\\ ')) : ''}</td></tr>`).join('');
  return card('Runtime solver: cubic forms and Thue equations', 'complete', 'solved', `Every reduced binary cubic form $F = ax^3 + bx^2y + cxy^2 + dy^3$ with $3 \\mid b$, $3 \\mid c$ and discriminant $-108k = ${R.D}$, the solutions of $F(u, v) = 1$, and the points $X = H_F(u, v)/9$ they give, where $H_F = (b^2 - 3ac)x^2 + (bc - 9ad)xy + (c^2 - 3bd)y^2$. A point can come from more than one form.${took}`)
    + `<div class="tablewrap"><table class="rt"><thead><tr><th>form ${tex('F')}</th><th>solved by</th><th>${tex('(u, v)')}</th><th>points ${tex('(X, \\pm Y)')}</th></tr></thead><tbody>${rows}</tbody></table></div>${R.forms.length > 60 ? `<p class="note">${R.forms.length - 60} more forms are not shown.</p>` : ''}</div>`;
}
document.addEventListener('click', e => { if (e.target && (e.target.id === 'rtMore' || e.target.id === 'rtMore2')) { S.rtLong = true; run(); } });

/* ---------------- descent in a quadratic field: PARI/GP, run by the Analyzer itself ----------------
   (Alon, 2026-12-11: "factor over a suitable number field, then argue with the unit group and the class group".)
   A x^2 + B x + C = m y^n with an odd prime p | n (DE.qdShape). Completing the square gives X^2 + D = M W^p; in
   K = Q(sqrt(-D)) the ideal (X + th) is A*B^p with A from a finite list supported above 2DM; the class group gives
   finitely many (ga, C) with X + th = u * ga * be^p, be in C, u a unit modulo p-th powers; comparing coefficients
   gives one Thue equation per case (pari/am.gp: am_qd, where the derivation is written out). When -D is a square the
   same is done over Z. S.nf: { state: run | done | timeout | error | nopari | conflict, role, sh, out, ... }.
   role 'main': nothing else settled the equation, and the result becomes the verdict. 'second': another method of the
   Analyzer already proved the answer; this is a second, independent proof, shown beside it (two tabs under "How it
   was obtained"; Alon's choice, 2026-12-11). 'upgrade': the answer so far rested on a citation; this proof takes its
   place and the citation becomes the second tab. */
const NFC = new Map();
const nfAbs = v => v < 0n ? -v : v, nfVal = (n, q) => { let k = 0; while (n && n % q === 0n) { n /= q; k++; } return k; };
function nfPlan(P) {
  if (!P || !P.ok || P.expo || P.domain !== 'Z' || !S.cls) return null;
  const sh = DE.qdShape(P); if (!sh) return null;
  const C = S.res.complete; if ((S.res.local && S.res.local.obstruction) || (C && C.lnDescent) || certFor(P)) return null; // lnDescent: the same argument, already carried out without PARI
  if (S.rt && S.rt.state !== 'done') return null; // the runtime solver could not finish: this method meets the same hard Thue equations, and the search should not wait for it
  const v = verdict() || {};
  if (!settledB(v.b)) return { sh, role: 'main' };
  if (!['none', 'complete'].includes(v.b) || (C && C.verdict === 'infinite') || /^Infinitely/.test(v.t || '')) return null;
  return v.basis === 'verified' ? { sh, role: 'second' } : v.basis === 'cited' ? { sh, role: 'upgrade', other: { cert: v.cert || '', relies: (v.reliesOn || []).slice() } } : null;
}
// integer k-th root of W (BigInt), or null
function nfRoot(W, k) { if (k === 1) return W; if (W < 0n && k % 2 === 0) return null; const neg = W < 0n, a = neg ? -W : W; let lo = 0n, hi = 1n; while (hi ** BigInt(k) <= a) hi *= 2n; while (hi - lo > 1n) { const mid = (lo + hi) / 2n; if (mid ** BigInt(k) <= a) lo = mid; else hi = mid; } return lo ** BigInt(k) === a ? (neg ? -lo : lo) : null; }
function nfBack(sh, X, W) { // the solutions (x, y) of the equation as analyzed that come from (X, W)
  const out = [], num = BigInt(X) - sh.off; if (num % sh.den !== 0n) return out; const x = num / sh.den, r = nfRoot(BigInt(W), sh.q); if (r === null) return out;
  for (const y of sh.q % 2 === 0 && r !== 0n ? [r, -r] : [r]) out.push([x, y]); return out; }
async function nfRun(P, id) {
  const plan = nfPlan(P); if (!plan) return;
  const sh = plan.sh, main = plan.role === 'main';
  const R = S.nf = { state: 'run', role: plan.role, sh, other: plan.other || null, t0: performance.now(), budget: S.rtTest || (S.rtLong ? 300000 : main ? S.searchSec * 4000 : Math.min(20000, S.searchSec * 4000)), step: '' };
  if (!PARI_BASE) { R.state = 'nopari'; renderAll(); return; }
  R.step = `${PARI.state === 'ready' ? 'PARI/GP' : 'loading PARI/GP (2.5 MB, once), then'}: class group, units and Thue equations (up to ${rtSec(R.budget)})`;
  if (main) S.res.solving = true; renderAll();
  try {
    const key = `${sh.D},${sh.M},${sh.p}`; let out = NFC.get(key);
    if (!out) { const res = await pari(`print(am_js(am_qd(${sh.D}, ${sh.M}, ${sh.p})))`, R.budget); if (id !== S.runId) return;
      const line = String(res.text || '').trim().split('\n').pop().trim(); if (res.error || !/^\[.*\]$/.test(line)) throw new Error('PARI: ' + line.slice(0, 160));
      out = JSON.parse(line); NFC.set(key, out); }
    R.out = out; const split = out[0] === 'split', raw = out[split ? 7 : 10];
    const all = [], seen = new Set(); R.back = [];
    for (const [X, W] of raw) { const pts = nfBack(sh, X, W); R.back.push({ X, W, pts }); for (const [x, y] of pts) { const t = P.vars.map(() => '0'); t[sh.xi] = String(x); t[sh.yi] = String(y); if (!seen.has(t.join(','))) { seen.add(t.join(',')); all.push(t); } } }
    const bad = all.find(v => { try { return !DE.verify(Object.assign({}, P, { constraints: {}, exclusions: [] }), rationalTuple(v)).ok; } catch (e) { return true; } });
    if (bad) throw new Error(`(${bad.join(', ')}) is not a solution`);
    const sols = all.filter(v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } }), mine = new Set(sols.map(v => v.join(',')));
    const known = allSolutions().map(s => s.vals.join(',')), miss = known.find(k => !mine.has(k));
    R.n = all.length; R.sols = sols;
    if (!main && plan.role === 'second') { // two proofs must give the same list
      if (miss || mine.size !== new Set(known).size) { R.state = 'conflict'; console.error('descent: the two methods disagree', [...mine], known); }
      else { R.state = 'done'; R.agree = true; }
    } else {
      if (miss) throw new Error(`the list misses the verified solution (${miss})`);
      const C = S.res.complete || (S.res.complete = {}); R.state = 'done';
      Object.assign(C, { final: true, qd: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'runtime', cert: nfShort(R), basis: undefined, relies: undefined, vtext: undefined, param: undefined,
        basisHow: split ? 'factoring over the integers, then Thue equations in PARI/GP, unconditional' : 'descent in a quadratic field: class group, units and Thue equations in PARI/GP, unconditional' }, !sols.length && all.length ? { vtext: 'No solutions satisfying the constraints.' } : {});
      allSolutions.memo = null;
    }
  } catch (e) { if (e.message === 'cancelled') throw e; if (id === S.runId) { R.state = e.message === 'timeout' ? 'timeout' : /too many cases/.test(e.message) ? 'toomany' : 'error'; R.err = e.message; if (R.state === 'error') console.error('descent', e); } }
  finally { R.ms = performance.now() - R.t0; if (id === S.runId) { if (main) S.res.solving = false; if (R.state === 'run') R.state = 'error'; renderAll(); plotFit(); } }
}
/* ---- the proof, written out from PARI's data ---- */
const nfSq = d0 => d0 === '-1' ? 'i' : `\\sqrt{${d0}}`;
const nfGcd = (a, b) => { a = nfAbs(a); b = nfAbs(b); while (b) [a, b] = [b, a % b]; return a; };
const nfFrac = s => { const [n, d] = String(s).split('/'); return [BigInt(n), BigInt(d || '1')]; };
function nfElTex(e, d0) { // [r0, r1] = r0 + r1*sqrt(d0), rationals as strings
  const [n0, e0] = nfFrac(e[0]), [n1, e1] = nfFrac(e[1]), den = e0 * e1 / nfGcd(e0, e1), u = n0 * (den / e0), v = n1 * (den / e1), sq = nfSq(d0);
  let num = v === 0n ? String(u) : (u !== 0n ? String(u) + (v < 0n ? ' - ' : ' + ') : (v < 0n ? '-' : '')) + (nfAbs(v) === 1n ? '' : String(nfAbs(v))) + sq;
  if (num.length > 46) return null;
  return den === 1n ? num : `\\tfrac{${num}}{${den}}`;
}
const nfEl = (e, d0) => nfElTex(e, d0) || '\\text{(a large element)}';
const nfIdealTex = (I, d0) => I[0] === '1' ? '(1)' : (() => { const a = nfElTex(I[1], d0), b = nfElTex(I[2], d0); return a && b ? (b === '0' ? `(${a})` : `(${a},\\ ${b})`) : `\\text{(norm } ${I[0]}\\text{)}`; })();
function nfFormTex(co, a, b) { const n = co.length - 1; let s = '';
  co.forEach((c, i) => { const v = BigInt(c); if (!v) return; const k = n - i, mag = nfAbs(v), mono = (k ? a + (k > 1 ? `^{${k}}` : '') : '') + (i ? b + (i > 1 ? `^{${i}}` : '') : '');
    s += (v < 0n ? (s ? ' - ' : '-') : (s ? ' + ' : '')) + (mag === 1n && mono ? '' : String(mag)) + mono; });
  return s || '0'; }
function nfQFormTex(co, a, b) { // a form with rational coefficients (strings): over a common denominator
  const fr = co.map(nfFrac); let den = 1n; for (const [, d] of fr) den = den * d / nfGcd(den, d); const num = nfFormTex(fr.map(([n, d]) => String(n * (den / d))), a, b);
  return den === 1n ? num : `\\tfrac{1}{${den}}\\big(${num}\\big)`; }
const nfOrd = k => k === 3 ? 'cube' : `${k}th power`;
const nfPow = (b, k) => k === 1 ? b : `${b}^{${k}}`;
function nfNames(R) { const P = S.P, sh = R.sh, used = new Set(P.vars), x = DE.varTex(P.vars[sh.xi]), y = DE.varTex(P.vars[sh.yi]);
  const pick = c => c.find(n => !used.has(n) && !used.has(n.toLowerCase()) && !used.has(n.toUpperCase())) || c[0];
  const plain = sh.den === 1n && sh.off === 0n; return { x, y, X: plain ? x : pick(['X', 'T', 'Z']), W: sh.q === 1 ? y : pick(['W', 'V', 'Z']), plain }; }
const nfSigned = (v, lead) => (v < 0n ? (lead ? '-' : ' - ') : (lead ? '' : ' + ')) + nfAbs(v);
function nfReduced(R) { // the opening lines: from the equation as analyzed to X^2 + D = M W^p
  const sh = R.sh, N = nfNames(R), D = sh.D, M = sh.M, p = sh.p, s = [];
  const core = `${N.X}^2 ${nfSigned(D)} = ${M === 1n ? '' : M === -1n ? '-' : M + '\\,'}${N.W}^{${p}}`;
  if (!N.plain) { const mult = sh.den === sh.A ? sh.A : 4n * sh.A, lin = `${sh.den === 1n ? '' : sh.den}${N.x}${sh.off ? nfSigned(sh.off) : ''}`;
    s.push(`${mult === 1n ? 'Complete the square' : `Multiply the equation by $${mult}$ and complete the square`}: with $${N.X} = ${lin}$ it becomes $${core}$${sh.q > 1 ? `, where $${N.W} = ${N.y}^{${sh.q}}$ (the exponent $${sh.n}$ is divisible by $${p}$)` : ''}.`); }
  else if (sh.q > 1) s.push(`The exponent $${sh.n}$ is divisible by $${p}$: put $${N.W} = ${N.y}^{${sh.q}}$, so that $${core}$.`);
  return { text: s.join(' '), core, N };
}
function nfShort(R) { const o = R.out, split = o[0] === 'split', sh = R.sh;
  return split ? `Proven complete list, computed by the Analyzer: the equation factors over the integers into two factors whose common divisors are bounded, which leaves ${o[6].length} equation${o[6].length === 1 ? '' : 's'} of the form $a_2V^{${sh.p}} - a_1U^{${sh.p}} = ${2n * BigInt(o[4])}$, all solved. Every solution was then verified by substitution.`
    : `Proven complete list, computed by the Analyzer by descent in the ring of integers of $\\mathbb{Q}(${nfSq(o[4])})$: the equation factors there, the class group and the units leave finitely many cases, and each case is a Thue equation of degree ${sh.p}. Every solution was then verified by substitution.`; }
function nfProofHtml(R) {
  const o = R.out, sh = R.sh, split = o[0] === 'split', p = sh.p, red = nfReduced(R), N = red.N, P = S.P, html = [];
  const para = t => html.push(rich(t)), D = sh.D, M = sh.M, MW = `${M === 1n ? '' : M === -1n ? '-' : M + '\\,'}${N.W}^{${p}}`;
  const how = { thue: 'PARI <code>thue</code>', factoring: 'factoring', content: 'no solution: a common factor of the left side does not divide the right side' };
  const ptsTex = list => list.length ? tex(list.map(q => `(${q[0]}, ${q[1]})`).join(',\\ ')) : '';
  const big = co => co.some(c => String(c).replace('-', '').length > 9);
  let anyRed = false; const CAP = 40;
  const eqCell = (c, F, m, Fr, a, b) => { const useR = Fr && big(F) && !big(Fr); if (useR) anyRed = true; const f = useR ? Fr : F; return big(f) ? `a form with coefficients of up to ${Math.max(...f.map(x => String(x).replace('-', '').length))} digits ${tex('= ' + m)}` : tex(`${nfFormTex(f, a, b)} = ${m}`) + (useR ? ' *' : ''); };
  const table = (head, rows, total) => html.push(`<div class="tablewrap"><table class="rt"><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>${total > rows.length ? `<p class="note">${total - rows.length} more cases are not shown; none of the solutions come from them unless listed in the conclusion.</p>` : ''}${anyRed ? `<p class="note">* shown after a change of variables $(a, b) \\mapsto (ta + ub, va + wb)$ with $tw - uv = \\pm 1$ that makes the coefficients small; the solutions $(a, b)$ are in the original variables.</p>`.replace(/\$(.+?)\$/g, (m0, t) => tex(t)) : ''}`);
  if (red.text) para(red.text);
  let nCases = 0, nThue = 0, usedGamma = false;
  if (split) {
    const s = BigInt(o[4]), prs = o[5], cases = o[6]; nCases = cases.length; nThue = cases.filter(c => c[3] === 'thue').length;
    para(`**1. Factoring.** Here $${-D} = ${s}^2$ is a square, so the left side factors over the integers: $(${N.X} - ${s})(${N.X} + ${s}) = ${MW}$.`);
    const li = prs.map(([q, , opts]) => `<li>${rich(`$${q}$: the exponents $(e, e')$ of $${q}$ in $(a_1, a_2)$ are ${opts.map(e => `$(${e[0]}, ${e[1]})$`).join(', ')}${(2n * s) % BigInt(q) ? ` ($${q}$ does not divide $${2n * s}$, so it divides only one of the factors)` : opts.length < p ? ` (the factors differ by $${2n * s}$, so one of the two exponents is at most ${nfVal(2n * s, BigInt(q))})` : ''}.`).replace(/^<p>|<\/p>$/g, '')}</li>`).join('');
    para(`**2. Common factors.** A prime dividing both factors divides their difference $${2n * s}$. For every other prime, the whole power of it in $${MW}$ sits in one factor. So $${N.X} - ${s} = a_1 U^{${p}}$ and $${N.X} + ${s} = a_2 V^{${p}}$ with integers $U, V$ and positive integers $a_1, a_2$ free of ${nfOrd(p)}s (signs are absorbed, since $${p}$ is odd), built from the primes dividing $${nfAbs(2n * s * M)}$: the exponents of each such prime in $a_1$ and $a_2$ add up to ${nfAbs(M) === 1n ? `a multiple of $${p}$` : `its exponent in $${M}$, modulo $${p}$`}.`);
    html.push(`<ul class="steps">${li}</ul>`);
    para(`**3. One equation per case.** Subtracting, $a_2 V^{${p}} - a_1 U^{${p}} = ${2n * s}$ (shown with common factors divided out). A form that is irreducible is a Thue equation, solved by PARI/GP; one that factors is solved by setting each factor equal to a divisor of the right side.`);
    table([tex('(a_1, a_2)'), 'equation', 'solved by', tex('(U, V)'), tex(`(${N.X}, ${N.W})`)], cases.slice(0, CAP).map(c => [tex(`(${c[0][0]}, ${c[0][1]})`), (big(c[1]) ? eqCell(c, c[1], c[2], c[6], 'U', 'V') : tex(`${c[1][p] === '1' ? '' : c[1][p]}V^{${p}} - ${c[1][0] === '-1' ? '' : String(-BigInt(c[1][0]))}U^{${p}} = ${c[2]}`)), how[c[3]], ptsTex(c[4]), ptsTex(c[5])]), cases.length);
  } else {
    const d0 = o[4], s = BigInt(o[5]), [h, cyc, gens] = o[6], U = o[7], prs = o[8], cases = o[9], sq = nfSq(d0), th = s === 1n ? sq : `${s}${sq}`, d0n = BigInt(d0);
    const m4 = ((d0n % 4n) + 4n) % 4n === 1n, ring = d0 === '-1' ? '\\mathbb{Z}[i]' : m4 ? `\\mathbb{Z}\\big[\\tfrac{1 + ${sq}}{2}\\big]` : `\\mathbb{Z}[${sq}]`;
    const full = cases.filter(c => c[3] !== 'noclass'), dead = cases.length - full.length; nCases = full.length; nThue = full.filter(c => c[10] === 'thue').length;
    const nA = prs.reduce((a, q) => a * q[3].length, 1), trivA = nA === 1 && prs.every(q => q[3][0].every(e => e === '0'));
    para(`**1. Factoring in a ring of integers.** ${s > 1n ? `Since $${-D} = ${s}^2 \\cdot ${d0n < 0n ? `(${d0})` : d0}$, work` : 'Work'} in the field $K = \\mathbb{Q}(${sq})$, whose ring of integers is $\\mathcal{O} = ${ring}$. There the equation reads $(${N.X} + ${th})(${N.X} - ${th}) = ${MW}$.`);
    const Sl = prs.map(q => q[0]).join(', ');
    para(`**2. Which prime ideals can divide both factors.** A prime ideal dividing both factors divides their difference $${2n * s}${sq}$, so it lies above a prime number dividing $${nfAbs(2n * D)}$. For any other prime ideal $\\mathfrak{p}$, one of the factors is prime to $\\mathfrak{p}$ and the other carries the whole power of $\\mathfrak{p}$ in $(${MW})$. Conjugation exchanges the two factors, so the exponents of $\\mathfrak{p}$ and of its conjugate $\\bar{\\mathfrak{p}}$ in the ideal $(${N.X} + ${th})$ add up to the exponent of $\\mathfrak{p}$ in $(${MW})$. So every exponent in $(${N.X} + ${th})$ is a multiple of $${p}$, except possibly at the primes above $${Sl}$:`);
    let blocked = null;
    html.push(`<ul class="steps">${prs.map(([q, ty, gen, opts]) => { let t;
      if (ty === 'ramified') t = `$${q}$ ramifies, $(${q}) = \\mathfrak{p}_{${q}}^2$${gen[0] ? ` with $\\mathfrak{p}_{${q}} = (${q},\\ ${nfEl(gen[0], d0)})$` : ''}: twice the exponent of $\\mathfrak{p}_{${q}}$ equals the exponent of $\\mathfrak{p}_{${q}}$ in $(${MW})$, so it is $\\equiv ${opts[0][0]} \\pmod{${p}}$.`;
      else if (ty === 'inert') { if (!opts.length) { blocked = q; t = `$${q}$ is inert (it stays prime in $\\mathcal{O}$) and divides $${M}$ but not $${2n * D}$: the prime ideal $(${q})$ would divide one factor, hence its conjugate, the other factor, and so their difference. That is impossible.`; } else t = `$${q}$ is inert (it stays prime in $\\mathcal{O}$): the exponent of $(${q})$ is the same in both factors, so it is $\\equiv ${opts[0][0]} \\pmod{${p}}$.`; }
      else t = `$${q}$ splits, $(${q}) = \\mathfrak{p}_{${q}}\\bar{\\mathfrak{p}}_{${q}}$ with $\\mathfrak{p}_{${q}} = (${q},\\ ${nfEl(gen[0], d0)})$: modulo $${p}$, the exponents $(e, \\bar{e})$ of $\\mathfrak{p}_{${q}}, \\bar{\\mathfrak{p}}_{${q}}$ are ${opts.map(e => `$(${e[0]}, ${e[1]})$`).join(', ')}${(2n * D) % BigInt(q) ? ` ($${q}$ does not divide $${nfAbs(2n * D)}$, so one of them is 0)` : opts.length < p ? ` (the two factors differ by $${2n * s}${sq}$, so one of the two exponents is at most ${nfVal(2n * s, BigInt(q))})` : ''}.`;
      return `<li>${rich(t).replace(/^<p>|<\/p>$/g, '')}</li>`; }).join('')}</ul>`);
    if (blocked) { para(`So there is no solution.`); }
    else {
      para(trivA ? `Hence $(${N.X} + ${th}) = \\mathfrak{b}^{${p}}$ for an ideal $\\mathfrak{b}$ of $\\mathcal{O}$.` : `Hence $(${N.X} + ${th}) = \\mathfrak{a}\\,\\mathfrak{b}^{${p}}$, where $\\mathfrak{b}$ is an ideal of $\\mathcal{O}$ and $\\mathfrak{a}$ is the product of the prime ideals above, each with one of the listed exponents taken in $[0, ${p - 1}]$: ${nA === 1 ? 'one ideal' : nA + ' ideals'} $\\mathfrak{a}$.`);
      const hN = Number(h), grp = cyc.length > 1 ? ` (isomorphic to $${cyc.map(c => `C_{${c}}`).join(' \\times ')}$)` : '', pDiv = hN % p === 0, anyC = full.some(c => c[3][0] !== '1');
      let t3 = `**3. The class group.** `;
      if (hN === 1) t3 += `$K$ has class number 1: every ideal of $\\mathcal{O}$ is principal. So $\\mathfrak{b} = (\\beta)$${trivA ? '' : ' and $\\mathfrak{a} = (\\gamma)$'} with $\\beta${trivA ? '' : ', \\gamma'} \\in \\mathcal{O}$.`;
      else { t3 += `The class group of $K$ has order $h = ${h}$${grp}${gens.length ? `, generated by the class${gens.length > 1 ? 'es' : ''} of ${gens.map(g => `$${nfIdealTex(g, d0)}$`).join(', ')}` : ''}. `;
        t3 += pDiv ? `Since $${p}$ divides $h$, the ideal $\\mathfrak{b}$ need not be principal: its class $c$ only has to satisfy $c^{${p}} = [\\mathfrak{a}]^{-1}$, which has ${p} solutions for some $\\mathfrak{a}$ and none for others. ` : (trivA ? `Since $${p}$ does not divide $h$ and $\\mathfrak{b}^{${p}}$ is principal, $\\mathfrak{b}$ itself is principal: $\\mathfrak{b} = (\\beta)$ with $\\beta \\in \\mathcal{O}$.` : `Since $${p}$ does not divide $h$, the class of $\\mathfrak{b}$ is determined by that of $\\mathfrak{a}$: it is the unique class $c$ with $c^{${p}} = [\\mathfrak{a}]^{-1}$. `);
        if (pDiv || !trivA) t3 += `For each possible class, fix an ideal $\\mathfrak{c}$ in the inverse class. Then $\\mathfrak{b}\\mathfrak{c} = (\\beta)$ with $\\beta \\in \\mathfrak{c}$, and $\\mathfrak{a}\\,\\mathfrak{c}^{-${p}} = (\\gamma)$ is principal, so $(${N.X} + ${th}) = (\\gamma\\beta^{${p}})$.${dead ? ` For ${dead} of the ${nA} ideals $\\mathfrak{a}$ there is no such class, and they give no solution.` : ''}`; }
      para(t3);
      let t4 = `**4. The units.** `;
      if (U[0] === 'real') { const eps = nfElTex(U[1], d0); t4 += `$K$ is a real field: the units of $\\mathcal{O}$ are $\\pm\\varepsilon^k$, with fundamental unit ${eps ? `$\\varepsilon = ${eps}$` : `$\\varepsilon$ (too long to print; $\\log \\varepsilon \\approx ${Number(U[2]).toFixed(3)}$)`}. Since $-1$ and $\\varepsilon^{${p}}$ are ${nfOrd(p)}s, a unit matters only through $\\varepsilon^j$ with $0 \\le j < ${p}$. So $${N.X} + ${th} = \\varepsilon^j\\,${trivA && hN === 1 ? '' : '\\gamma\\,'}\\beta^{${p}}$.`; }
      else if (U[0] === 'roots') t4 += `The units of $\\mathcal{O}$ are the ${U[2] === '6' ? 'sixth' : U[2] + 'th'} roots of unity. Modulo ${nfOrd(p)}s they are $\\zeta^j$, $0 \\le j < ${p}$, with $\\zeta = ${nfEl(U[1], d0)}$. So $${N.X} + ${th} = \\zeta^j\\,${trivA && hN === 1 ? '' : '\\gamma\\,'}\\beta^{${p}}$.`;
      else t4 += `The units of $\\mathcal{O}$ are ${U[2] === '4' ? '$\\pm 1, \\pm i$' : U[2] === '6' ? 'the sixth roots of unity' : '$\\pm 1$'}, each of them a ${nfOrd(p)}, so a unit can be absorbed into $\\beta$. So $${N.X} + ${th} = ${trivA && hN === 1 ? '' : '\\gamma\\,'}\\beta^{${p}}$.`;
      para(t4);
      const showA = !trivA, showC = anyC, showG = full.some(c => !(c[4][0] === '1' && c[4][1] === '0')), showU = U[0] !== 'trivial';
      const solvedBy = `An irreducible form makes this a Thue equation, solved completely by PARI/GP; a form that factors is solved by setting each factor equal to a divisor of the right side.`;
      if (full.length === 1 && !showA && !showC && !showG && !showU) { const c = full[0], w2 = nfEl(c[7], d0), one = /^[^+\- ]+$/.test(w2) && !/tfrac/.test(w2);
        para(`**5. Comparing coefficients.** Write $\\beta = a + b${one ? w2 : `\\cdot ${w2}`}$ with integers $a, b$, and expand $\\beta^{${p}}$. Its coefficient of $${sq}$ must be $${s}$${c[10] === 'content' ? '' : `, and $${N.X}$ is the rest: $${N.X} = ${c[14] ? nfQFormTex(c[14], 'a', 'b') : '\\dots'}$`}. After clearing denominators and common factors, the first condition is $$${nfFormTex(c[8], 'a', 'b')} = ${c[9]}.$$ ${c[10] === 'content' ? `The left side is always divisible by $${c[8].map(BigInt).reduce((g, x) => nfGcd(g, x), 0n)}$ and the right side is not, so there is no solution.` : c[10] === 'thue' ? `The left side is an irreducible form of degree $${p}$, so this is a Thue equation; PARI/GP's <code>thue</code> finds every solution: ${c[11].length ? `$(a, b) = ${c[11].map(q => `(${q[0]}, ${q[1]})`).join(',\\ ')}$` : 'there is none'}.` : `The left side factors, so each factor is a divisor of $${c[9]}$, which leaves finitely many cases: ${c[11].length ? `$(a, b) = ${c[11].map(q => `(${q[0]}, ${q[1]})`).join(',\\ ')}$` : 'none of them has a solution'}.`}`.replace(/<code>thue<\/code>/, '`thue`'));
      } else {
        para(`**5. Comparing coefficients.** Write $\\beta = a\\,\\omega_1 + b\\,\\omega_2$ with integers $a, b$, where $\\omega_1, \\omega_2$ is a basis of ${anyC ? '$\\mathfrak{c}$ (of $\\mathcal{O}$ when $\\mathfrak{c} = (1)$)' : `$\\mathcal{O}$: $\\omega_1 = 1$, $\\omega_2 = ${nfEl(full.length ? full[0][7] : ['0', '1'], d0)}$`}. On the left the coefficient of $${sq}$ is $${s}$; on the right it is a form of degree $${p}$ in $a, b$. So each case is one equation $F(a, b) = m$ (denominators cleared, common factors divided out), and $${N.X}$ is the other coefficient. ${solvedBy}`);
        const head = [...(showA ? [tex('\\mathfrak{a}')] : []), ...(showC ? [tex('\\mathfrak{c}'), tex('(\\omega_1, \\omega_2)')] : []), ...(showG ? [tex('\\gamma')] : []), ...(showU ? [tex('j')] : []), 'equation', 'solved by', tex('(a, b)'), tex(`(${N.X}, ${N.W})`)];
        table(head, full.slice(0, CAP).map(c => [...(showA ? [tex(nfIdealTex(c[1], d0))] : []), ...(showC ? [tex(nfIdealTex(c[3], d0)), tex(`(${nfEl(c[6], d0)},\\ ${nfEl(c[7], d0)})`)] : []), ...(showG ? [tex(nfEl(c[4], d0))] : []), ...(showU ? [c[5]] : []), eqCell(c, c[8], c[9], c[13], 'a', 'b'), how[c[10]], ptsTex(c[11]), ptsTex(c[12])]), full.length);
      }
      usedGamma = showG;
    }
  }
  // conclusion, in the letters of the equation
  const back = R.back || [], lost = back.filter(b => !b.pts.length), stepNo = split ? 4 : 6, sols = R.sols || [], cons = R.n !== sols.length;
  let end = `**${stepNo}. Conclusion.** `;
  if (!back.length) end += `No case has a solution, so the equation has none.`;
  else { end += `The cases give $(${N.X}, ${N.W}) = ${back.map(b => `(${b.X}, ${b.W})`).join(',\\ ')}$.`;
    if (!N.plain || sh.q > 1) end += ` Going back to $${N.x}$ and $${N.y}$${!N.plain ? ` ($${N.x} = (${N.X}${sh.off ? nfSigned(-sh.off) : ''})/${sh.den}$ must be an integer)` : ''}${sh.q > 1 ? ` ($${N.W}$ must be ${sh.q === 2 ? 'a square' : sh.q === 3 ? 'a cube' : 'a ' + nfOrd(sh.q)})` : ''}: ${lost.length ? `${lost.length} of them ${lost.length === 1 ? 'does' : 'do'} not qualify` : 'all of them qualify'}.`;
    end += sols.length ? ` So the solutions${cons ? ' that meet the constraints' : ''} are exactly $(${DE.varTex(P.vars[0])}, ${DE.varTex(P.vars[1])}) = ${sols.map(v => `(${v[0]}, ${v[1]})`).join(',\\ ')}$.` : ` So there is no solution${cons ? ' that meets the constraints' : ''}.`; }
  para(end);
  const took = R.ms ? ` It took ${R.ms < 950 ? Math.round(R.ms) + ' ms' : (R.ms / 1000).toFixed(1) + ' s'}.` : '';
  html.push(`<p class="note">${split ? '' : 'The class group, its generators and the units come from PARI/GP (<code>bnfinit</code>, certified by <code>bnfcertify</code>, so nothing here assumes GRH)' + (usedGamma ? '; each generator &gamma; was checked by recomputing the ideal it generates. ' : '. ')}${nThue ? `The ${nThue === 1 ? 'Thue equation was' : nThue + ' Thue equations were'} solved by <code>thue</code> with certified data (Baker's bounds, then lattice reduction: Bilu–Hanrot). ` : ''}PARI/GP ran in your browser. Every solution was verified by substitution.${took}</p>`);
  return html.join('');
}
const nfTabName = R => R.out && R.out[0] === 'split' ? 'Factoring over the integers' : R.out ? `Ring of integers of ${tex(`\\mathbb{Q}(${nfSq(R.out[4])})`)}` : 'Ring of integers';
function nfCard() { // states that are not a proof
  const R = S.nf; if (!R || R.state === 'run' || R.state === 'done') return '';
  const card = (title, b, label, text, html = '') => `<div class="card"><h4>${title} ${badge(b, label)}</h4><p>${richInline(text)}${html ? ' ' + html : ''}</p></div>`;
  const more = S.rtLong ? '' : '<button class="am-btn" id="rtMore2">Keep going (up to 5 minutes)</button>', main = R.role === 'main', what = main ? 'so nothing is claimed from it' : 'so the answer above rests on the other method alone';
  const siteLink = (() => { const h = S.ran && siteUrl(S.ran); return h ? `<a href="${esc(h)}" target="_blank" rel="noopener">Open this equation on affinemess.com &#8599;</a>` : ''; })();
  if (R.state === 'nopari') return main ? card('Descent in a quadratic field: needs PARI/GP', 'partial', 'not run', 'The Analyzer can solve this equation completely by factoring it in a quadratic field (class group, units, then Thue equations), with PARI/GP compiled for the browser. This copy runs inside claude.ai, which does not let it load PARI, so nothing was proven. On affinemess.com it is solved automatically.', siteLink) : card('Descent in a quadratic field', 'partial', 'not run', 'Not available: a second proof, by factoring in a quadratic field, needs PARI/GP, which this copy inside claude.ai cannot load. On affinemess.com it is shown beside the first.');
  if (R.state === 'timeout') return card(`Descent in a quadratic field: too hard in ${rtSec(R.budget)}`, 'partial', 'out of time', `The method is complete, but PARI/GP did not finish the class group, the units and the Thue equations within the ${rtSec(R.budget)} allowed, ${what}.${S.rtLong ? ' This equation is too hard for the browser in a reasonable time.' : ''}`, more);
  if (R.state === 'toomany') return card('Descent in a quadratic field: too many cases', 'partial', 'not run', `Factoring this equation in a quadratic field leaves more than 400 cases (many primes split), ${what}.`);
  if (R.state === 'conflict') return card('Two methods disagree', 'partial', 'check failed', 'The descent in a quadratic field and the other method returned different lists of solutions. One of them is wrong, so no complete list is claimed. Please report this equation.');
  return card('Descent in a quadratic field: no result', 'partial', 'not used', `The descent stopped without a result that could be trusted (${String(R.err || 'unknown').slice(0, 200).replace(/[$\`*]/g, '')}), ${what}.`);
}
document.addEventListener('click', e => { const b = e.target && e.target.closest && e.target.closest('[data-ptab]'); if (b) { S.proofTab = +b.dataset.ptab; renderChecks(); } });

/* ---------------- descent on genus-1 covers: PARI/GP, run by the Analyzer itself ----------------
   (Alon, 2026-12-12, after Cohen's Number Theory I, chapter 6.) Three families whose rational points are read off from
   the Mordell-Weil group of an elliptic curve (engine: cvShape; pari/am.gp: am_q4, am_dc, am_fq, where the maps are
   written out):
   - 'q4': W^2 = a X^4 + b X^2 Y^2 + c Y^4. The solutions with gcd(X, Y) = 1 are the points P of
     E: v^2 = u^3 + b u^2 + ac u with alpha(P) = a, alpha the 2-descent map (Cohen, Proposition 6.5.5). So: no solution
     when a is not in the image of alpha, and infinitely many primitive ones when it is and the rank is positive.
     Before PARI, a local test in the weights (1, 1, 2): no solution modulo p^k with p not dividing both X and Y.
   - 'dc': a x^3 + b y^3 + c z^3 = 0. The same with the 3-descent map on Y^2 = X^3 + (4abc)^2 (Proposition 6.4.15).
   - 'fq': x^4 + y^4 = c over Q. Rank 0 of E_c: Y^2 = X^3 - cX or F_c: Y^2 = X^3 + c^2 X (Proposition 6.6.12) gives the
     complete list; the descent in Z[zeta_8] of Bremner and Morton (Proposition 6.6.8) excludes most other c;
     Dem'yanenko's theorem (rank of E_c at most 1) is cited.
   S.cv: { state: run | done | nopari | timeout | error, sh, out, result: none | finite | infinite | open | local }.
   Runs after the descent in a quadratic field, when nothing has settled the equation (for 'q4' also when only
   "infinitely many" is known, to list primitive solutions). Results are cached for the visit (CVC). */
const CVC = new Map();
const cvAbs = v => v < 0n ? -v : v, cvGcd = (a, b) => { a = cvAbs(a); b = cvAbs(b); while (b) [a, b] = [b, a % b]; return a; };
function cvPlan(P) {
  if (!P || !P.ok || P.expo || !S.cls) return null;
  const sh = DE.cvShape(P); if (!sh) return null;
  const C = S.res.complete;
  if ((S.res.local && S.res.local.obstruction) || certFor(P) || (C && C.final)) return null;
  if (C && C.verdict && !(sh.kind === 'q4' && C.verdict === 'infinite' && !C.param)) return null;
  if (sh.kind !== 'dc' && (S.famous || []).some(m => m.f.verdict && m.f.verdict[P.domain])) return null; // a famous equation with its own verdict
  if (S.cong || (S.rules && S.rules.solved)) return null;
  const big = [sh.a, sh.b, sh.c, sh.A, sh.B, sh.s].filter(v => v !== undefined).some(v => cvAbs(v) > 10n ** 12n); if (big) return null;
  return { sh };
}
const cvNum = s => { s = String(s); const neg = s.startsWith('-'), a = neg ? s.slice(1) : s; if (a.includes('/')) { const [p, q] = a.split('/'); return `${neg ? '-' : ''}\\tfrac{${cvBig(p)}}{${cvBig(q)}}`; } return (neg ? '-' : '') + cvBig(a); };
const cvBig = a => a.length > 36 ? `${a.slice(0, 8)}\\ldots${a.slice(-6)}` : a; // long numbers are shortened in the prose (the solutions themselves are shown in full in the list)
const cvPt = p => p.length < 2 ? 'O' : `\\left(${cvNum(p[0])}, ${cvNum(p[1])}\\right)`;
const cvSigned = (v, lead) => { const neg = String(v).startsWith('-'), a = neg ? String(v).slice(1) : String(v); return lead ? (neg ? '-' : '') + a : (neg ? ' - ' : ' + ') + a; };
const cvOk = (P, v) => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
const cvNeg = v => v.map(x => (x.startsWith('-') ? x.slice(1) : x === '0' ? '0' : '-' + x));
const cvRankTex = o => { const lo = +o[5], hi = +o[6], lf = o[16] === '1'; return lo === hi ? `its rank is ${hi} (${lf ? 'from its $L$-function: ' + (o[14] || []).join('; ').replace(/L\(E,1\)/g, '$L(E, 1)$').replace(/L\(E,s\)/g, '$L(E, s)$').replace(/s = 1/g, '$s = 1$') : hi ? `at most ${hi} by a 2-descent with the Cassels pairing, at least ${hi} by the points below` : 'a 2-descent with the Cassels pairing proves it'})` : `its rank is between ${lo} and ${hi} (not determined)`; };
const cvLfRelies = 'the theorems of Kolyvagin and of Gross and Zagier (with modularity): an elliptic curve over $\\mathbb{Q}$ whose $L$-function does not vanish at $s = 1$ has rank 0, and one with a simple zero has rank 1; the $L$-value was computed by the Analyzer (PARI/GP)';
// every solution is a multiple of one of the primitive integer points pts (up to sign): the verdict under the constraints
function cvLines(P, C, pts, head, base) {
  const zero = P.vars.map(() => '0'), anyCons = Object.values(S.cons).some(Boolean), overQ = P.domain === 'Q';
  if (S.cons.primitive) { const sols = []; for (const q of pts) for (const v of [q, cvNeg(q)]) if (cvOk(P, v) && !sols.some(w => w.join() === v.join())) sols.push(v);
    Object.assign(C, base, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, vtext: sols.length ? `Complete: ${sols.length} primitive solution${sols.length === 1 ? '' : 's'}.` : 'No primitive solutions meeting the constraints.', cert: head + ' The primitive solutions are these points and their negatives' + (anyCons ? ', kept when they meet the constraints.' : '.') }); return; }
  const fams = []; for (const q of pts) { const v = cvOk(P, q) ? q : cvOk(P, cvNeg(q)) ? cvNeg(q) : null; if (v) fams.push({ v, both: cvOk(P, q) && cvOk(P, cvNeg(q)) }); }
  if (!fams.length) { const z = cvOk(P, zero);
    Object.assign(C, base, { final: true, verdict: z ? 'complete' : 'none', solutions: z ? [zero] : [], vtext: z ? 'Complete: only the zero solution.' : 'No solutions meeting the constraints.', cert: head + (pts.length ? ` A multiple $\\lambda P$ meets the constraints only if $P$ or $-P$ does, and none of these points does${z ? ', so only the zero solution remains' : ''}.` : '') }); return; }
  const lam = overQ ? 'rational' : 'integer', allBoth = fams.every(f => f.both);
  Object.assign(C, base, { final: false, verdict: 'infinite', order: 'sample', noSearch: true, solutions: fams.map(f => f.v), sampleNote: `every solution is ${overQ ? 'a rational' : 'an integer'} multiple of one of these.`,
    vtext: `Infinitely many: exactly the multiples $\\lambda P$ (${lam} $\\lambda ${allBoth ? '\\ne 0' : '> 0'}$${allBoth && cvOk(P, zero) ? ', and the zero solution' : ''}) of ${fams.map(f => `$P = (${f.v.join(', ')})$`).join(fams.length === 2 ? ' and ' : ', ')}.`,
    cert: head + ` Every solution is ${overQ ? 'a rational' : 'an integer'} multiple of one of them${anyCons ? ', and a multiple meets the constraints exactly when its sign is right' : ''}.` });
}
async function cvRun(P, id) {
  const plan = cvPlan(P); if (!plan) return;
  const sh = plan.sh, R = S.cv = { state: 'run', sh, t0: performance.now(), budget: S.rtTest || (S.rtLong ? 300000 : S.searchSec * 4000), step: '' };
  const C = S.res.complete || (S.res.complete = {});
  try {
    if (sh.kind === 'q4') { const ob = DE.quarticLocalObstruction(sh.a, sh.b, sh.c); if (ob) { R.local = ob; R.result = 'local'; R.state = 'done'; cvQ4None(P, C, sh, ob, null); allSolutions.memo = null; return; } }
    if (!PARI_BASE) { R.state = 'nopari'; return; }
    R.step = `${PARI.state === 'ready' ? 'PARI/GP' : 'loading PARI/GP (2.5 MB, once), then'}: rank and generators of an elliptic curve (up to ${rtSec(R.budget)})`;
    S.res.solving = true; renderAll();
    let code;
    if (sh.kind === 'fq') { const g = cvGcd(sh.A, sh.B); code = `am_fq2(${cvAbs(sh.B) / g}, ${cvAbs(sh.A) / g})`; }
    else code = `${sh.kind === 'q4' ? 'am_q4' : 'am_dc'}(${sh.a}, ${sh.b}, ${sh.c})`;
    let out = CVC.get(code);
    if (!out) { const res = await pari(`print(am_js(${code}))`, R.budget); if (id !== S.runId) return;
      const line = String(res.text || '').trim().split('\n').pop().trim(); if (res.error || !/^\[.*\]$/.test(line)) throw new Error('PARI: ' + line.slice(0, 160));
      out = JSON.parse(line); CVC.set(code, out); }
    R.out = out;
    if (sh.kind === 'q4') cvQ4(P, C, R, out); else if (sh.kind === 'dc') cvDc(P, C, R, out); else cvFq(P, C, R, out);
    R.state = 'done'; allSolutions.memo = null;
  } catch (e) { if (e.message === 'cancelled') throw e; if (id === S.runId) { R.state = e.message === 'timeout' ? 'timeout' : 'error'; R.err = e.message; if (R.state === 'error') console.error('covers', e); } }
  finally { R.ms = performance.now() - R.t0; if (id === S.runId) { S.res.solving = false; if (R.state === 'run') R.state = 'error'; if (!Object.keys(C).length) S.res.complete = null; renderAll(); plotFit(); } }
}
/* ---- W^2 = a X^4 + b X^2 Y^2 + c Y^4 ---- */
const cvQ4Tex = (sh, X, Y) => { const t = (co, m, lead) => { if (co === 0n) return ''; const mag = cvAbs(co); return (co < 0n ? (lead ? '-' : ' - ') : (lead ? '' : ' + ')) + (mag === 1n && m ? '' : mag) + m; };
  const a = t(sh.a, `${X}^4`, true), b = t(sh.b, Y === '1' ? `${X}^2` : `${X}^2${Y}^2`, false), c = t(sh.c, Y === '1' ? '' : `${Y}^4`, false); return a + b + c; };
function cvQ4Pre(P, sh) { const V = P.vars.map(DE.varTex), X = V[sh.xi], Y = sh.n === 3 ? V[sh.yi] : '1', s = BigInt(sh.s);
  return `With $W = ${cvAbs(s) === 1n ? '' : cvAbs(s)}${V[sh.zi]}$ the equation reads $W^2 = ${cvQ4Tex(sh, X, Y)}$${sh.n === 3 ? `, and a solution can be scaled, $(${X}, ${Y}, W) \\mapsto (g${X}, g${Y}, g^2W)$, so only those with $\\gcd(${X}, ${Y}) = 1$ need to be found` : ''}.`; }
function cvQ4None(P, C, sh, ob, o) { // no solution other than (0, 0, 0)
  const V = P.vars.map(DE.varTex), X = V[sh.xi], Y = sh.n === 3 ? V[sh.yi] : 'Y', zero = P.vars.map(() => '0'), z = sh.n === 3 && cvOk(P, zero);
  const why = ob ? (ob.p === 'inf' ? ' The right side is negative for all real values that are not both zero, so it is never a square.'
      : ` Modulo $${ob.p}${ob.k > 1 ? '^{' + ob.k + '}' : ''}$ the right side is not a square for any $${X}$${sh.n === 3 ? `, $${Y}$` : ' (written as a fraction in lowest terms, numerator and denominator)'} that are not both divisible by $${ob.p}$: the Analyzer checked every residue class.`)
    : ' ' + cvQ4Arg(P, sh, o) + ` The classes above generate a group that does not contain the class of $${sh.a}$, so there is no such point.`;
  Object.assign(C, { final: true, cv: true, verdict: z ? 'complete' : 'none', solutions: z ? [zero] : [], vtext: z ? 'Complete: only the zero solution.' : 'No solutions.', param: undefined,
    basisHow: ob ? 'a congruence in the weights (1, 1, 2)' : '2-descent on an elliptic curve, PARI/GP ellrank', cert: cvQ4Pre(P, sh) + why + (z ? ' So only the zero solution remains.' : ' So there is no solution.') }, o && o[16] === '1' ? { basis: 'cited', relies: [cvLfRelies] } : { basis: undefined, relies: undefined });
}
function cvQ4Arg(P, sh, o) { // the curve, the map, the group, the classes
  const V = P.vars.map(DE.varTex), X = V[sh.xi], Y = sh.n === 3 ? V[sh.yi] : '1', ac = sh.a * sh.c, G = o[7], T = o[9], cls = o[10];
  const E = `v^2 = u^3${sh.b ? cvSigned(sh.b) + 'u^2' : ''}${cvSigned(ac)}u`;
  const gens = G.map((p, i) => `$\\alpha${cvPt(p)} = ${cls[i]}$`).concat(T.map((p, i) => `$\\alpha${cvPt(p)} = ${cls[G.length + i]}$ (a torsion point)`));
  return `A solution gives the point $(u, v) = \\left(${sh.a}${X}^2${Y === '1' ? '' : '/' + Y + '^2'},\\ ${sh.a}${X}W${Y === '1' ? '' : '/' + Y + '^3'}\\right)$ of the elliptic curve $E: ${E}$, and a point of $E$ comes from a solution exactly when $u/${sh.a < 0n ? '(' + sh.a + ')' : sh.a}$ is the square of a rational number (the point at infinity counts when $${sh.a}$ is a square, and $(0, 0)$ when $${sh.c}$ is). The map $\\alpha(u, v) = u$ modulo squares, with $\\alpha(0, 0) = ${ac}$, is a homomorphism from $E(\\mathbb{Q})$ to $\\mathbb{Q}^*/\\mathbb{Q}^{*2}$ (the 2-descent map; Cohen, Number Theory I, Proposition 6.5.5), so the solutions are the points $P$ with $\\alpha(P) = ${sh.a}$ modulo squares. PARI/GP, run in your browser, computed the group $E(\\mathbb{Q})$: ${cvRankTex(o)}${+o[5] === +o[6] ? `, and it is generated modulo $2E(\\mathbb{Q})$ by ${G.length + T.length} point${G.length + T.length === 1 ? '' : 's'}` : ''}: ${gens.join(', ')}.`;
}
function cvQ4(P, C, R, o) {
  const sh = R.sh, n = sh.n, sQ = BigInt(sh.s), lo = +o[5], hi = +o[6], inImg = o[12] === '1', complete = o[15] === '1', sols = o[13].map(t => t.map(BigInt));
  const V = P.vars.map(DE.varTex), cons = Object.values(S.cons).some(Boolean), lf = o[16] === '1';
  if (!inImg && complete) { R.result = 'none'; cvQ4None(P, C, sh, null, o); return; }
  if (!inImg) { R.result = 'open'; return; }
  if (hi === 0) { // finitely many primitive solutions: all of them are in sols
    R.result = 'finite'; if (!(P.domain === 'Z' || n === 2)) { R.result = 'open'; return; }
    const pts = []; for (const [M, e, N] of sols) { pts.push([M, e, N]); if (N) pts.push([M, e, -N]); if (n === 2 && M) { pts.push([-M, e, N]); pts.push([-M, e, -N]); } }
    for (const k of ['verdict', 'vtext', 'solutions', 'cert', 'order']) delete C[k];
    q4Rank0(P, C, { shape: sh, points: pts.map(p => p.map(String)), torsion: new Array(Math.max(0, +o[8].reduce((x, y) => x * +y, 1) - 1)), descent: { A: String(sh.b), B: String(sh.a * sh.c) } }, `PARI/GP, run in your browser, proves that $E$ has rank 0 (${lf ? 'its $L$-function does not vanish at $s = 1$' : 'a 2-descent with the Cassels pairing'})`, false);
    if (C.final) { C.cv = true; C.basisHow = '2-descent on an elliptic curve, PARI/GP ellrank'; if (lf) { C.basis = 'cited'; C.relies = [cvLfRelies]; } } else if (C.verdict === 'infinite') C.noSearch = true;
    return; }
  if (lo < 1) { R.result = 'open'; return; }
  // positive rank and a point in the right class: infinitely many primitive solutions
  const smp = [];
  for (const [M, e, N] of sols) { if (smp.length >= 10) break;
    if (n === 3) { let g = 1n; while ((g * g * N) % sQ !== 0n && g < cvAbs(sQ)) g++; if ((g * g * N) % sQ !== 0n) continue;
      for (const [sm, se, sn] of [[1n, 1n, 1n], [1n, 1n, -1n], [-1n, 1n, 1n], [1n, -1n, 1n], [-1n, -1n, 1n], [-1n, 1n, -1n], [1n, -1n, -1n], [-1n, -1n, -1n]]) { const v = P.vars.map(() => '0'); v[sh.xi] = String(sm * g * M); v[sh.yi] = String(se * g * e); v[sh.zi] = String(sn * g * g * N / sQ); if (cvOk(P, v)) { if (!smp.some(w => w.join() === v.join())) smp.push(v); break; } } }
    else { if (!e) continue; for (const [sm, sn] of [[1n, 1n], [1n, -1n], [-1n, 1n], [-1n, -1n]]) { const v = P.vars.map(() => '0'); v[sh.xi] = DE.rstr(DE.R(sm * M, e)); v[sh.zi] = DE.rstr(DE.R(sn * N, sQ * e * e)); if (cvOk(P, v)) { if (!smp.some(w => w.join() === v.join())) smp.push(v); break; } } } }
  if (!smp.length) { R.result = 'open'; return; }
  R.result = 'infinite'; const k = smp.length, X = V[sh.xi], Y = n === 3 ? V[sh.yi] : '', Z = V[sh.zi];
  const first = sols[0];
  const vtext = n === 2 ? `Infinitely many rational solutions${cons ? ' meeting the constraints' : ''}; ${k === 1 ? 'one is' : k + ' small ones are'} listed.`
    : S.cons.primitive ? `Infinitely many primitive solutions${Object.keys(S.cons).some(q => q !== 'primitive' && S.cons[q]) ? ' meeting the constraints' : ''}; ${k === 1 ? 'one is' : k + ' small ones are'} listed.`
    : `Infinitely many solutions with $\\gcd(${X}, ${Y}) = 1$${cons ? ' meeting the constraints' : ''}, not multiples of one another; ${k === 1 ? 'one is' : k + ' small ones are'} listed. Every other solution is $(g${X}, g${Y}, g^2${Z})$ for one of these.`;
  Object.assign(C, { final: false, cv: true, verdict: 'infinite', order: 'sample', noSearch: true, solutions: smp, param: undefined, sampleNote: n === 2 ? 'there are infinitely many.' : `each has $\\gcd(${X}, ${Y}) = 1$, and changing the sign of any of $${X}$, $${Y}$, $${Z}$ gives a solution too.`, vtext,
    cert: cvQ4Pre(P, sh) + ' ' + cvQ4Arg(P, sh, o) + ` The class of $${sh.a}$ is in the group these generate: the solution $(${X}${n === 3 ? ', ' + Y : ''}, W) = (${first[0]}${n === 3 ? ', ' + first[1] : first[1] === 1n ? '' : '/' + first[1]}, ${first[2]})$ comes from such a point $P_0$. The points with $\\alpha(P) = ${sh.a}$ are then $P_0 + Q$ with $\\alpha(Q) = 1$, and since the rank is positive there are infinitely many $Q$${n === 3 ? ': infinitely many solutions with coprime $' + X + '$ and $' + Y + '$' : ''}. The ones listed come from small combinations of the generators; each was checked by substitution.${n === 3 && cons ? ` Only finitely many of them have a zero coordinate or two equal ones, and the signs of $${X}$, $${Y}$, $${Z}$ are free, so the constraints leave infinitely many.` : ''}` }, { basis: undefined, relies: undefined });
}
/* ---- a x^3 + b y^3 + c z^3 = 0 ---- */
function cvDcArg(P, sh, o) {
  const V = P.vars.map(DE.varTex), [x, y, z] = sh.n === 3 ? V : [V[0], V[1], '1'], k = 4n * sh.a * sh.b * sh.c, G = o[7], T = o[9], cls = o[10];
  const gens = G.map((p, i) => `$\\alpha${cvPt(p)} = ${cls[i]}$`).concat(T.map((p, i) => `$\\alpha${cvPt(p)} = ${cls[G.length + i]}$ (a torsion point)`));
  const bz = sh.n === 3 ? `${sh.b}${y}^3 ${sh.c < 0n ? '+' : '-'} ${cvAbs(sh.c)}${z}^3` : `${sh.b}${y}^3 ${sh.c < 0n ? '+' : '-'} ${cvAbs(sh.c)}`;
  return `${sh.n === 2 ? `Write the equation as $${sh.a}${x}^3 ${cvSigned(sh.b)}${y}^3 ${cvSigned(sh.c)}Z^3 = 0$ with $Z = 1$. ` : ''}With $k = 4 \\cdot (${sh.a}) \\cdot (${sh.b}) \\cdot (${sh.c}) = ${k}$, a solution gives the point $(X, Y) = \\left(\\frac{-k\\,${x}${y}${sh.n === 3 ? z : ''}}{${sh.a}${x}^3},\\ \\frac{-k\\,(${bz})}{${sh.a}${x}^3}\\right)$ of the elliptic curve $E: Y^2 = X^3 + k^2$. The map $\\alpha(X, Y) = Y - k$ modulo cubes (with $\\alpha(0, k) = 4k^2$) is a homomorphism from $E(\\mathbb{Q})$ to $\\mathbb{Q}^*/\\mathbb{Q}^{*3}$ (the 3-descent map), and the points that come from solutions are exactly those with $\\alpha(P) = ${sh.b}/${sh.c < 0n ? '(' + sh.c + ')' : sh.c}$ modulo cubes; each of them comes from one solution up to scaling (Cohen, Number Theory I, Proposition 6.4.15). PARI/GP, run in your browser, computed the group $E(\\mathbb{Q})$: ${cvRankTex(o)}${+o[5] === +o[6] ? `, and it is generated modulo $3E(\\mathbb{Q})$ by ${G.length + T.length} point${G.length + T.length === 1 ? '' : 's'}` : ''}: ${gens.join(', ')}. The class of $${sh.b}/${sh.c < 0n ? '(' + sh.c + ')' : sh.c}$ is that of $${o[11]}$.`;
}
function cvDc(P, C, R, o) {
  const sh = R.sh, n = sh.n, lo = +o[5], hi = +o[6], inImg = o[12] === '1', complete = o[15] === '1', lf = o[16] === '1', sols = o[13];
  const V = P.vars.map(DE.varTex), cons = Object.values(S.cons).some(Boolean), zero = P.vars.map(() => '0');
  const base = Object.assign({ cv: true, param: undefined, basisHow: '3-descent on an elliptic curve, PARI/GP ellrank' }, lf ? { basis: 'cited', relies: [cvLfRelies] } : { basis: undefined, relies: undefined });
  const aff = t => t[2] === '0' ? null : [DE.rstr(DE.R(BigInt(t[0]), BigInt(t[2]))), DE.rstr(DE.R(BigInt(t[1]), BigInt(t[2])))];
  if (!inImg && complete) { R.result = 'none'; const z = n === 3 && cvOk(P, zero);
    Object.assign(C, base, { final: true, verdict: z ? 'complete' : 'none', solutions: z ? [zero] : [], vtext: z ? 'Complete: only the zero solution.' : 'No solutions.',
      cert: cvDcArg(P, sh, o) + ` It is not in the group generated by the classes above, so no point of $E$ comes from a solution: ${z ? 'only the zero solution remains' : 'there is no solution'}.` }); return; }
  if (!inImg) { R.result = 'open'; return; }
  if (hi === 0) { R.result = 'finite'; // the torsion points in the right class give every solution up to scaling
    const head = cvDcArg(P, sh, o) + ` The rank is 0, so $E(\\mathbb{Q})$ is finite, and its points in that class give exactly ${sols.length} solution${sols.length === 1 ? '' : 's'} up to scaling: ${sols.map(t => '$(' + t.join(' : ') + ')$').join(', ')}.`;
    if (n === 3) cvLines(P, C, sols, head, base);
    else { const out = sols.map(aff).filter(Boolean).filter(v => cvOk(P, v)); Object.assign(C, base, { final: true, verdict: out.length ? 'complete' : 'none', solutions: out, vtext: undefined, cert: head + ` The rational solutions are $(${V[0]}, ${V[1]}) = (x/z, y/z)$ for those with $z \\ne 0$.` }); }
    return; }
  if (lo < 1) { R.result = 'open'; return; }
  // positive rank: the rational points are dense in the real curve (one real component), so a sign condition leaves
  // infinitely many exactly when it holds on an open arc
  const sg = v => v > 0n ? 1 : -1, signCon = S.cons.positive || S.cons.nonneg;
  if (signCon && (n === 3 ? sg(sh.a) === sg(sh.b) && sg(sh.b) === sg(sh.c) : sg(sh.a) === sg(sh.c) && sg(sh.b) === sg(sh.c))) { R.result = 'open'; return; }
  const smp = []; for (const t of sols) { if (smp.length >= 10) break; const cand = n === 3 ? [t, cvNeg(t)] : [aff(t)].filter(Boolean); for (const v of cand) if (cvOk(P, v)) { smp.push(v); break; } }
  if (!smp.length) { R.result = 'open'; return; }
  R.result = 'infinite'; const k = smp.length;
  const vtext = n === 2 ? `Infinitely many rational solutions${cons ? ' meeting the constraints' : ''}; ${k === 1 ? 'one is' : k + ' small ones are'} listed.`
    : S.cons.primitive ? `Infinitely many primitive solutions${Object.keys(S.cons).some(q => q !== 'primitive' && S.cons[q]) ? ' meeting the constraints' : ''}; ${k === 1 ? 'one is' : k + ' small ones are'} listed.`
    : `Infinitely many solutions with $\\gcd(${V.join(', ')}) = 1$${cons ? ' meeting the constraints' : ''}, not multiples of one another; ${k === 1 ? 'one is' : k + ' small ones are'} listed. Every other solution is ${P.domain === 'Q' ? 'a rational' : 'an integer'} multiple of one of these.`;
  Object.assign(C, base, { final: false, verdict: 'infinite', order: 'sample', noSearch: true, solutions: smp, sampleNote: n === 2 ? 'there are infinitely many.' : 'each is primitive, and no two are multiples of one another.', vtext, basis: undefined, relies: undefined,
    cert: cvDcArg(P, sh, o) + ` It is in the group generated by the classes above, so the equation has a solution: $(${sols[0].join(' : ')})$. The points in that class are $P_0 + Q$ with $\\alpha(Q) = 1$, and since the rank is positive there are infinitely many, each giving a different solution up to scaling. The ones listed come from small combinations of the generators; each was checked by substitution.${signCon ? ' The rational points are dense in the real curve, which has a single piece, and the sign conditions hold on an arc of it, so infinitely many solutions meet them.' : ''}` });
}
/* ---- x^4 + y^4 = c ---- */
function cvFq(P, C, R, o) {
  const sh = R.sh, n = sh.n, c0 = o[1], method = o[2], m = BigInt(o[9]), q = BigInt(o[10]), V = P.vars.map(DE.varTex), X = V[sh.xi], Y = V[sh.yi];
  const g = cvGcd(sh.A, sh.B), cTex = cvAbs(sh.A) / g === 1n ? String(cvAbs(sh.B) / g) : `\\tfrac{${cvAbs(sh.B) / g}}{${cvAbs(sh.A) / g}}`;
  const pre = (n === 3 ? `A solution with $${V[sh.zi]} \\ne 0$ is a rational point $(u, v) = (${X}/${V[sh.zi]}, ${Y}/${V[sh.zi]})$ of the curve $u^4 + v^4 = ${cTex}$` : `The equation is $${X}^4 + ${Y}^4 = ${cTex}$`) + (m === 1n && q === 1n ? '. ' : `; multiplying by fourth powers, its rational points are $${m === 1n ? '' : m}${q === 1n ? '' : '/' + q}$ times those of $x^4 + y^4 = ${c0}$, where $${c0}$ has no fourth-power factor. `);
  const pts = o[3].map(t => t.map(s => DE.rstr(DE.rParse(`${BigInt(s.split('/')[0]) * m}/${BigInt(s.split('/')[1] || '1') * q}`))));
  const EF = method[0] === 'E' ? `E: Y^2 = X^3 - ${c0}X` : `F: Y^2 = X^3 + ${BigInt(c0) * BigInt(c0)}X`, map = method[0] === 'E' ? '(x, y) \\mapsto (-x^2, xy^2)' : `(x, y) \\mapsto (${c0}x^2/y^2, ${BigInt(c0) * BigInt(c0)}x/y^3)`;
  const base = { cv: true, param: undefined, basis: undefined, relies: undefined };
  const finish = (head, how, cite) => { // pts: every rational point of the curve
    Object.assign(base, { basisHow: how }, cite ? { basis: 'cited', relies: cite } : {});
    if (n === 2) { const user = pts.filter(v => cvOk(P, v)); Object.assign(C, base, { final: true, verdict: user.length ? 'complete' : 'none', solutions: user, vtext: undefined, cert: head }); return; }
    const prim = []; for (const v of pts) { const a = DE.rParse(v[0]), b = DE.rParse(v[1]); const r = a.d / cvGcd(a.d, b.d) * b.d; const t = P.vars.map(() => '0'); t[sh.xi] = String(a.n * (r / a.d)); t[sh.yi] = String(b.n * (r / b.d)); t[sh.zi] = String(r); if (!prim.some(w => w.join() === t.join() || w.join() === cvNeg(t).join())) prim.push(t); }
    cvLines(P, C, prim, head + (prim.length ? ` In integers, up to scaling: ${prim.map(t => '$(' + t.join(', ') + ')$').join(', ')}.` : ` So $${V[sh.zi]} = 0$, and then $${X} = ${Y} = 0$.`), base); };
  if (['E0', 'F0', 'E0L', 'F0L'].includes(method)) { R.result = pts.length ? 'finite' : 'none'; const L = method.length === 3;
    finish(pre + `The map $${map}$ sends the rational points of $x^4 + y^4 = ${c0}$ to rational points of the elliptic curve $${EF}$. PARI/GP, run in your browser, proves that this curve has rank 0 (${L ? 'its $L$-function does not vanish at $s = 1$' : 'a 2-descent with the Cassels pairing'}), so it has only its ${o[6].length} torsion points, and checking which of them come from the quartic gives ${o[3].length ? `exactly ${o[3].length} rational point${o[3].length === 1 ? '' : 's'}: ${o[3].slice(0, 16).map(t => '$(' + t.map(cvNum).join(', ') + ')$').join(', ')}` : 'no rational point at all'} (Cohen, Number Theory I, Proposition 6.6.12).`,
      'rank 0 of an elliptic curve covered by the quartic, PARI/GP ellrank', L ? [cvLfRelies] : null); return; }
  if (method === 'bm') { R.result = 'none'; const rows = o[7], tot = rows.length * 16, by = {}; rows.forEach(r => r[1].forEach(w => { by[w] = (by[w] || 0) + 1; }));
    const parts = Object.keys(by).sort((a, b) => +a - +b).map(w => `${by[w]} modulo $${w}$`);
    pts.length = 0; finish(pre + `Suppose $x^4 + y^4 = ${c0}w^4$ with coprime integers $x, y$ ($w$ is then odd). In $\\mathbb{Z}[\\zeta]$, $\\zeta = e^{2\\pi i/8}$, which has unique factorization, $x^4 + y^4 = (x + \\zeta y)(x + \\zeta^3 y)(x + \\zeta^5 y)(x + \\zeta^7 y)$, and the four factors have no common prime factor except $1 + \\zeta$. Every odd prime $p$ dividing $${c0}$ is $\\equiv 1 \\pmod 8$ and splits into four primes, exactly one of which divides $x + \\zeta y$. So $x + \\zeta y = \\gamma\\,\\alpha^4$, where $\\gamma$ is a unit (one of 16 modulo fourth powers) times ${BigInt(c0) % 2n === 0n ? '$1 + \\zeta$ times ' : ''}one prime above each $p$ (to the power in which $p$ divides $${c0}$): ${tot} candidates for $\\gamma$. For each one the Analyzer (PARI/GP, in your browser) tested three necessary conditions: that $\\gamma\\alpha^4$ can have the shape $x + \\zeta y$ modulo 8 with $x, y$ of the right parity; the same modulo 3 with $x, y$ not both divisible by 3; and, for each $p$ dividing $${c0}$, that the values of $x + \\zeta^j y$ modulo the prime of $\\gamma$ above $p$ are compatible with being $\\gamma$'s conjugates times fourth powers. Every candidate fails: ${parts.join(', ')}. So there is no rational point. This is the method of Bremner and Morton (Cohen, Number Theory I, Proposition 6.6.8 and Corollary 6.6.11); the candidates are listed in the next step.`, 'descent in the ring of 8th roots of unity, after Bremner and Morton', null); return; }
  if (method === 'dem') { R.result = 'none'; pts.length = 0;
    finish(pre + `The map $(x, y) \\mapsto (-x^2, xy^2)$ sends its rational points to the elliptic curve $E: Y^2 = X^3 - ${c0}X$, and PARI/GP, run in your browser, proves that $E$ has rank at most 1 (rank ${o[4][0] === o[4][1] ? o[4][1] : 'between ' + o[4][0] + ' and ' + o[4][1]}). By a theorem of Dem'yanenko, $x^4 + y^4 = c$ with $c \\ge 3$ free of fourth powers has no rational point when that rank is at most 1 (Cohen, Number Theory I, Theorem 6.6.13).`, '',
      ["Dem'yanenko's theorem: for $c \\ge 3$ free of fourth powers, $x^4 + y^4 = c$ has no rational point when $Y^2 = X^3 - cX$ has rank at most 1 (Cohen, Number Theory I, Theorem 6.6.13); the rank was computed by the Analyzer"]); return; }
  if (c0 === '4481') { R.result = 'none'; pts.length = 0;
    finish(pre + 'For $c = 4481$ the elliptic curves covered by the quartic both have rank 2 and the descent in $\\mathbb{Z}[\\zeta_8]$ leaves two candidates, so the Analyzer\'s own methods do not decide it. Bremner and Morton settled this value by a separate argument: there is no rational point (A. Bremner and P. Morton, A new characterization of the integer 5906, Manuscripta Math. 44 (1983); Cohen, Number Theory I, p. 409).', '',
      ['Bremner and Morton (1983): $x^4 + y^4 = 4481$ has no rational solution (reported in Cohen, Number Theory I, section 6.6)']); return; }
  R.result = 'open';
}
function cvCard() {
  const R = S.cv, P = S.P; if (!R || R.state === 'run' || !P) return '';
  const sh = R.sh, what = sh.kind === 'q4' ? 'a 2-descent on an elliptic curve' : sh.kind === 'dc' ? 'a 3-descent on an elliptic curve' : 'elliptic curves covered by the quartic and a descent in the 8th roots of unity';
  const card = (title, b, label, text, html = '') => `<div class="card"><h4>${title} ${badge(b, label)}</h4><p>${richInline(text)}</p>${html}</div>`;
  const more = S.rtLong ? '' : '<p><button class="am-btn" id="rtMore2">Keep going (up to 5 minutes)</button></p>';
  const siteLink = (() => { const h = S.ran && siteUrl(S.ran); return h ? `<p><a href="${esc(h)}" target="_blank" rel="noopener">Open this equation on affinemess.com &#8599;</a></p>` : ''; })();
  if (R.state === 'nopari') return card('Descent on an elliptic curve: needs PARI/GP', 'partial', 'not run', `The Analyzer can decide equations of this shape through ${what}, with PARI/GP compiled for the browser. This copy runs inside claude.ai, which does not let it load PARI, so nothing was proven. On affinemess.com it runs automatically.`, siteLink);
  if (R.state === 'timeout') return card(`Descent on an elliptic curve: too hard in ${rtSec(R.budget)}`, 'partial', 'out of time', `PARI/GP did not finish the rank and generators of the elliptic curve within the ${rtSec(R.budget)} allowed, so nothing is claimed from it.`, more);
  if (R.state === 'error') return card('Descent on an elliptic curve: no result', 'partial', 'not used', `The computation stopped without a result that could be trusted (${String(R.err || 'unknown').slice(0, 200).replace(/[$`*]/g, '')}), so nothing is claimed from it.`);
  const o = R.out; if (!o) return '';
  const took = R.ms ? ` It took ${R.ms < 950 ? Math.round(R.ms) + ' ms' : (R.ms / 1000).toFixed(1) + ' s'}.` : '';
  if (sh.kind === 'fq') { const c0 = o[1], rk = r => r[0] === r[1] ? r[0] : `${r[0]} to ${r[1]}`;
    const ranks = `Ranks computed: $E: Y^2 = X^3 - ${c0}X$ has rank ${rk(o[4])}, $F: Y^2 = X^3 + ${BigInt(c0) * BigInt(c0)}X$ has rank ${rk(o[5])}.`;
    const rows = (o[7] || []).slice(0, 64).map(r => { const by = {}; r[1].forEach(w => { by[w] = (by[w] || 0) + 1; }); const g = r[0].map((co, i) => ({ c: BigInt(co), i })).filter(t => t.c).map((t, j) => { const mag = cvAbs(t.c), mono = ['', '\\zeta', '\\zeta^2', '\\zeta^3'][t.i]; return (t.c < 0n ? (j ? ' - ' : '-') : (j ? ' + ' : '')) + (mag === 1n && mono ? '' : mag) + mono; }).join('');
      return `<tr><td>${tex(g || '0')}</td><td>${Object.keys(by).sort((a, b) => +a - +b).map(w => w === '0' ? `${by[w]} pass every test` : `${by[w]} fail modulo ${w}`).join(', ')}</td></tr>`; }).join('');
    const table = rows ? `<div class="tablewrap"><table class="rt"><thead><tr><th>product of the chosen primes</th><th>its 16 unit multiples</th></tr></thead><tbody>${rows}</tbody></table></div>${o[7].length > 64 ? `<p class="note">${o[7].length - 64} more rows are not shown.</p>` : ''}` : '';
    if (R.result === 'open') return card('Fermat quartic: not decided', 'partial', 'no proof', `For $x^4 + y^4 = ${c0}$ the Analyzer tried rank 0 of the two elliptic curves the quartic covers, the descent in $\\mathbb{Z}[\\zeta_8]$ of Bremner and Morton, and Dem'yanenko's theorem; none of them applies. ${ranks}${rows ? ' Some candidates of the descent pass every test:' : ''} By Faltings' theorem the curve has finitely many rational points.${took}`, table);
    return card('Fermat quartic', 'complete', o[2] === 'bm' ? 'descent' : o[2] === 'dem' ? 'cited theorem' : 'rank 0', `${ranks}${o[2] === 'bm' ? ' The candidates $\\gamma$ of the descent in $\\mathbb{Z}[\\zeta_8]$, each with its 16 unit multiples $\\zeta^j\\varepsilon^k\\gamma$ ($\\varepsilon = 1 + \\zeta - \\zeta^3$), and the modulus at which each is excluded.' : ''}${took}`, o[2] === 'bm' ? table : '');
  }
  const p = sh.kind === 'q4' ? 2 : 3, G = o[7], T = o[9], cls = o[10];
  const rows = G.map((q, i) => `<tr><td>${tex(cvPt(q))}</td><td>infinite order</td><td>${tex(cls[i])}</td></tr>`).concat(T.map((q, i) => `<tr><td>${tex(cvPt(q))}</td><td>torsion</td><td>${tex(cls[G.length + i])}</td></tr>`)).join('');
  const table = rows ? `<div class="tablewrap"><table class="rt"><thead><tr><th>point</th><th></th><th>its class modulo ${p === 2 ? 'squares' : 'cubes'}</th></tr></thead><tbody>${rows}</tbody></table></div>` : '';
  const E = sh.kind === 'q4' ? `v^2 = u^3${sh.b ? cvSigned(sh.b) + 'u^2' : ''}${cvSigned(sh.a * sh.c)}u` : `Y^2 = X^3 + ${(4n * sh.a * sh.b * sh.c) ** 2n}`;
  const target = sh.kind === 'q4' ? String(sh.a) : o[11];
  if (R.result === 'local') return '';
  if (R.result === 'open') return card(`${p}-descent on an elliptic curve: not decided`, 'partial', 'no proof', `The solutions correspond to the points of $${E}$ whose class under the ${p}-descent map is that of $${target}$. PARI/GP found the points below, but ${+o[5] === +o[6] ? 'the Analyzer could not turn them into a verdict under these constraints' : `could not determine the rank (between ${o[5]} and ${o[6]}), so the group may be larger and nothing is claimed`}.${took}`, table);
  return card(`${p}-descent on an elliptic curve`, 'complete', R.result === 'infinite' ? 'infinitely many' : R.result === 'none' ? 'no solution' : 'finitely many', `The curve $${E}$, of rank ${o[6]}, with the points that generate it modulo ${p === 2 ? '$2E(\\mathbb{Q})$' : '$3E(\\mathbb{Q})$'} and their classes; the class to reach is that of $${target}$.${took}`, table);
}

/* ---------------- an elliptic curve that no table settles: rank, generators, integral points by PARI/GP ----------------
   (Cohen batch, 2026-12-12: "automatic rank for Weierstrass curves".) When the cubic job found a Weierstrass model but
   neither the Analyzer's 2-isogeny descent, nor the Mordell table, nor the curve database gives the rank, PARI/GP's
   ellrank is run on the minimal model (pari/am.gp: am_er). Rank 0: only torsion points. Rank > 0: the generators are
   carried back to the equation and feed the group-law verdict. Over Z, for a cubic whose map to the model has integer
   coefficients, all integral points of the model are computed by elliptic logarithms (am_intpts), which bounds the
   integer solutions. S.er: { state: run | done | timeout | error, opts, meta, step }. */
const ERC = new Map();
/* ===== Squares in Pell sequences, even quartics of positive rank: integral points of W^2 = a U^4 + b U^2 + c by PARI (am_eq4) =====
   DE.pellSquareShape reads the equation (quadratic in one unknown, discriminant an even quartic); the integral points of the
   elliptic curve Y^2 = X^3 + b X^2 + a c X with X = a U^2 give every solution. Roles: 'main' (nothing settled the equation) or
   'upgrade' (the answer rested on a citation: this proof takes its place and the citation is kept beside it). */
const PQC = new Map();
function pqPlan(P) {
  if (!P || !P.ok || P.expo || P.domain !== 'Z' || !PARI_BASE || !S.cls) return null;
  let sh = null; try { sh = DE.pellSquareShape(P); } catch (e) { sh = null; } if (!sh) return null;
  const C = S.res.complete; if ((S.res.local && S.res.local.obstruction) || certFor(P)) return null;
  if ((S.rt && S.rt.state === 'timeout') || (S.cv && S.cv.state === 'timeout') || (S.nf && S.nf.state === 'timeout') || (S.er && S.er.state === 'timeout')) return null;
  const v = verdict() || {};
  if (!settledB(v.b)) return { sh, role: 'main' };
  if (!['none', 'complete'].includes(v.b) || (C && C.verdict === 'infinite') || /^Infinitely/.test(v.t || '')) return null;
  return v.basis === 'cited' ? { sh, role: 'upgrade', other: { cert: v.cert || '', relies: (v.reliesOn || []).slice() } } : null;
}
const pqPoly = (cs, v) => { const parts = []; for (let k = cs.length - 1; k >= 0; k--) { const a = BigInt(cs[k]); if (!a) continue; const m = k === 0 ? '' : k === 1 ? v : `${v}^{${k}}`; const mag = a < 0n ? -a : a; parts.push((a < 0n ? '-' : '+') + (m && mag === 1n ? '' : String(mag)) + m); } let t = parts.join(' ').replace(/ ([+-])/g, ' $1 '); if (t[0] === '+') t = t.slice(1); return t.replace(/^-/, '-') || '0'; };
function pqCert(R) {
  const P = S.P, sh = R.sh, m = R.meta, V = P.vars.map(DE.varTex), v = V[sh.vi], y = V[sh.yi];
  const a = sh.a, b = sh.b, c = sh.c; const quart = pqPoly([c, 0n, b, 0n, a], 'U'), cub = pqPoly([0n, a * c, b, 1n], 'X');
  const sg = sh.A < 0n ? -1n : 1n, Bt = pqPoly(sh.B.map(x => x * sg), y), lin = sh.B.length ? `(${2n * sh.A * sg}${v} ${Bt.startsWith('-') ? '- ' + Bt.slice(1) : '+ ' + Bt})` : `${2n * sh.A * sg}${v}`;
  const shifted = sh.m !== 1n || sh.h !== 0n; const Udef = shifted ? `${sh.m === 1n ? '' : sh.m}${y}${sh.h === 0n ? '' : (sh.h < 0n ? ' - ' : ' + ') + (sh.h < 0n ? -sh.h : sh.h)}` : sh.k === 1 ? y : `${y}^{${sh.k}}`;
  const direct = !shifted && sh.k === 1 && pqPoly(sh.D, 'U') === quart;
  const gens = (R.out[4] || []).map(g => `(${g[0]}, ${g[1]})`);
  const pts = R.pts.map(p => `(${p[0]}, ${p[1]})`).join(', ');
  const back = R.rows.filter(r => r.sols.length).map(r => `$U = ${r.U}$ gives $${r.sols.map(s => DE.solTex(s)).join(',\\ ')}$`).join('; ');
  const dead = R.rows.filter(r => !r.sols.length).map(r => `$${r.U}$`);
  return `Integral points of an elliptic curve. The equation is quadratic in $${v}$, so in an integer solution its discriminant is a square: $w^2 = ${pqPoly(sh.D, y)}$ with $w = \\pm ${lin}$. ` +
    (direct ? `Write $U = ${y}$, $W = w$: this is $W^2 = ${quart}$. ` : `With $U = ${Udef}$ and $W$ a fixed multiple of $w$ this becomes $W^2 = ${quart}$. `) +
    `Then $X = ${a === 1n ? '' : a}U^2$, $Y = ${a === 1n ? '' : a}UW$ is an integral point of the elliptic curve $E: Y^2 = ${cub}$. ` +
    `For $E$, ${erRankTex(m)}${gens.length ? `, with ${gens.length === 1 ? 'generator' : 'generators'} $${gens.join(', ')}$ modulo torsion (the Analyzer checked with PARI/GP that no point of $E$ is missing from the group ${gens.length === 1 ? 'it generates' : 'they generate'})` : ''}. ` +
    `${m.hi === 0 ? 'So $E$ has only its torsion points, and' : 'All integral points of $E$ were then found by elliptic logarithms (bounds for linear forms, then lattice reduction), and'} those with $X/${a}$ a square give ${R.pts.length ? `$(U, W) = ${pts}$ with $U, W \\ge 0$` : 'no pair $(U, W)$'}. ` +
    (R.pts.length ? `Working back to $${y}$ and $${v}$: ${back || 'none of them gives an integer solution'}${dead.length && back ? `; ${dead.length === 1 ? `$U = ${dead[0].slice(1, -1)}$ gives` : `the values $U = ${dead.map(d => d.slice(1, -1)).join(', ')}$ give`} none` : ''}. ` : '') +
    `So the list is complete; the Analyzer verified every solution.`;
}
async function pqRun(P, id) {
  const plan = pqPlan(P); if (!plan) return;
  const sh = plan.sh, main = plan.role === 'main';
  const R = S.pq = { state: 'run', role: plan.role, sh, other: plan.other || null, t0: performance.now(), budget: S.rtTest || (S.rtLong ? 300000 : main ? S.searchSec * 4000 : Math.min(20000, S.searchSec * 4000)), step: '' };
  R.step = `${PARI.state === 'ready' ? 'PARI/GP' : 'loading PARI/GP (2.5 MB, once), then'}: integral points of an elliptic curve (up to ${rtSec(R.budget)})`;
  if (main) S.res.solving = true; renderAll();
  try {
    const code = `am_eq4(${sh.a}, ${sh.b}, ${sh.c})`; let out = PQC.get(code);
    if (!out) { const res = await pari(`print(am_js(${code}))`, R.budget); if (id !== S.runId) return;
      const line = String(res.text || '').trim().split('\n').pop().trim(); if (res.error || !/^\["eq4",.*\]$/.test(line)) throw new Error('PARI: ' + line.slice(0, 160));
      out = JSON.parse(line); PQC.set(code, out); }
    R.out = out; const st = +out[1], lo = +out[2], hi = +out[3], done = out[7] === '1';
    R.meta = { st, lo, hi, notes: out[5] || [], lf: out[6] === '1', ints: done, tors: +out[9] };
    if (!done) { R.state = 'done'; R.result = 'open'; return; } // the rank or the basis is not proven: nothing is claimed
    R.pts = out[8] || []; const back = DE.pellSquareSolve(P, sh, R.pts); R.rows = back.rows; const sols = back.solutions, mine = new Set(sols.map(v => v.join(',')));
    const known = allSolutions().map(s => s.vals.join(',')), miss = known.find(k => !mine.has(k));
    if (miss) throw new Error(`the list misses the verified solution (${miss})`);
    if (!main && mine.size !== new Set(known).size) { R.state = 'conflict'; console.error('integral points: the list differs from the cited one', [...mine], known); return; }
    const C = S.res.complete || (S.res.complete = {}); R.state = 'done'; R.result = sols.length ? 'complete' : 'none'; R.sols = sols;
    const any = back.rows.some(r => r.sols.length);
    Object.assign(C, { final: true, pq: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'runtime', vtext: undefined, param: undefined, noSearch: undefined,
      cert: pqCert(R) + (plan.other && plan.other.relies.length ? ` The literature has the same answer: ${plan.other.relies.join('; ')}.` : ''),
      basisHow: 'integral points of an elliptic curve: rank, generators and elliptic logarithms in PARI/GP' }, R.meta.lf ? { basis: 'cited', relies: [cvLfRelies] } : { basis: undefined, relies: undefined }, !sols.length && any ? { vtext: 'No solutions satisfying the constraints.' } : {});
    allSolutions.memo = null;
  } catch (e) { if (e.message === 'cancelled') throw e; if (id === S.runId) { R.state = e.message === 'timeout' ? 'timeout' : 'error'; R.err = e.message; if (R.state === 'error') console.error('integral points', e); } }
  finally { R.ms = performance.now() - R.t0; if (id === S.runId) { if (main) S.res.solving = false; if (R.state === 'run') R.state = 'error'; renderAll(); plotFit(); } }
}
function erPlan(P) {
  const c = S.res && S.res.cubic; if (!P || !P.ok || !c || !c.min || !c.tors || !c.tors.pts || !PARI_BASE || c.pr) return null;
  const C = S.res.complete; if ((C && (C.final || C.verdict)) || certFor(P) || (S.res.local && S.res.local.obstruction)) return null;
  if (ecUsable(c) || (c.descent && c.descent.rank === 0)) return null;
  if (S.cong || (S.cv && S.cv.state === 'done' && S.cv.out)) return null; // the congruent number stage, or a descent on the same curve, already asked PARI for this rank
  if ((S.rt && S.rt.state === 'timeout') || (S.cv && S.cv.state === 'timeout') || (S.nf && S.nf.state === 'timeout')) return null; // PARI already ran out of time on this equation
  if (c.min.a.some(x => x.length > 40)) return null;
  return { a: c.min.a, ip: P.domain === 'Z' && !c.homog && !Object.values(P.exclusions || []).length };
}
const erUsable = c => { const p = c && c.pr; return p && p.meta && p.gensOk && !p.conflict ? p : null; };
function erAttach(out) { // the PARI data belongs to the curve, not to one run of the cubic job
  const R = S.er; if (!R || !R.meta || !out || !out.pr) return out;
  out.pr.meta = R.meta; const m = R.meta;
  if (m.hi === 0 && out.rankLB) out.pr.conflict = 'the Analyzer found a point of infinite order, PARI/GP says rank 0';
  if (out.tors && out.tors.pts && out.tors.pts.length + 1 !== m.tors) out.pr.conflict = 'the torsion orders differ';
  if (m.lo === m.hi && out.pr.gens.length !== m.lo) out.pr.conflict = 'the number of generators differs from the rank';
  if (out.pr.conflict) console.error('elliptic rank: ' + out.pr.conflict);
  return out;
}
async function erRun(P, id) {
  const plan = erPlan(P); if (!plan) return;
  const R = S.er = { state: 'run', t0: performance.now(), budget: S.rtTest || (S.rtLong ? 300000 : S.searchSec * 4000), step: '', ip: plan.ip };
  try {
    R.step = `${PARI.state === 'ready' ? 'PARI/GP' : 'loading PARI/GP (2.5 MB, once), then'}: rank and generators of the elliptic curve${plan.ip ? ', then its integral points' : ''} (up to ${rtSec(R.budget)})`;
    S.res.solving = true; renderAll();
    const code = `am_er([${plan.a.join(',')}], ${plan.ip ? 1 : 0})`;
    let out = ERC.get(code);
    if (!out) { const res = await pari(`print(am_js(${code}))`, R.budget); if (id !== S.runId) return;
      const line = String(res.text || '').trim().split('\n').pop().trim(); if (res.error || !/^\["er",.*\]$/.test(line)) throw new Error('PARI: ' + line.slice(0, 160));
      out = JSON.parse(line); ERC.set(code, out); }
    const st = +out[1], lo = +out[2], hi = +out[3], done = out[7] === '1';
    R.meta = { st, lo, hi, notes: out[5] || [], lf: out[6] === '1', ints: done, tors: +out[9], basis: plan.ip && st === 2 };
    R.opts = { key: plan.a.join(','), gens: out[4] || [], ints: done ? out[8] || [] : null };
    const extra = allSolutions().map(s => s.vals).slice(0, 40);
    const o2 = await jobs.run('cubic', P, { ms: 3000, extra, pr: R.opts }); if (id !== S.runId) return;
    if (!o2 || !o2.points || !o2.pr) throw new Error('the curve could not be re-read with the generators');
    S.res.cubic = erAttach(o2); R.state = 'done'; cubicApply(P); allSolutions.memo = null;
  } catch (e) { if (e.message === 'cancelled') throw e; if (id === S.runId) { R.state = e.message === 'timeout' ? 'timeout' : 'error'; R.err = e.message; if (R.state === 'error') console.error('elliptic rank', e); } }
  finally { R.ms = performance.now() - R.t0; if (id === S.runId) { S.res.solving = false; if (R.state === 'run') R.state = 'error'; renderAll(); plotFit(); } }
}
const erNotes = m => (m.notes || []).filter(n => /Kolyvagin/.test(n)).join('; ').replace(/L'\(E,1\)/g, "$L'(E, 1)$").replace(/L\(E,1\)/g, '$L(E, 1)$').replace(/L\(E,s\)/g, '$L(E, s)$').replace(/s = 1/g, '$s = 1$').replace(/rank <= (\d+)/g, 'rank at most $1');
// "its rank is ..." for the certificate
const erRankTex = m => m.lf ? `the Analyzer computed its rank with PARI/GP, from a 2-descent and the $L$-function (${erNotes(m)})` : m.hi === 0 ? 'the Analyzer computed its rank with PARI/GP: a 2-descent with the Cassels pairing (ellrank) proves that the rank is 0' : `the Analyzer computed its rank with PARI/GP: it is ${m.hi} (at most ${m.hi} by a 2-descent with the Cassels pairing, at least ${m.hi} by the independent points found)`;
const erBase = m => Object.assign({ er: true, basisHow: m.ints ? 'rank, generators and integral points of an elliptic curve, PARI/GP' : 'rank of an elliptic curve, PARI/GP ellrank' }, m.lf ? { basis: 'cited', relies: [cvLfRelies] } : {});

/* ---------------- congruent numbers: the rank of y^2 = x^3 - n^2 x by PARI/GP, without a click ----------------
   When neither a triangle, nor Tunnell's test, nor the 2-Selmer rank settles n, PARI/GP computes the rank (pari/am.gp:
   am_cn; a Heegner point when the L-function shows rank 1). A point of infinite order gives a triangle, rechecked
   exactly; rank 0 proves n is not congruent. S.cong.pari: { state: run | done | timeout | error, rank, lf, ... }. */
async function cnRun(P, id) {
  const I = S.cong; if (!I || I.tri || !PARI_BASE || !['bsd', 'bsd-parity', 'unknown', 'congruent-heegner'].includes(I.verdict) || I.m.toString().length > 12) return;
  const R = I.pari = { state: 'run', t0: performance.now(), budget: S.rtTest || (S.rtLong ? 300000 : S.searchSec * 4000) };
  try {
    S.cnStep = `${PARI.state === 'ready' ? 'PARI/GP' : 'loading PARI/GP (2.5 MB, once), then'}: rank of the congruent number curve (up to ${rtSec(R.budget)})`;
    S.res.solving = true; renderAll();
    const res = await pari(`print(am_js(am_cn(${I.m})))`, R.budget); if (id !== S.runId || S.cong !== I) return;
    const line = String(res.text || '').trim().split('\n').pop().trim(); if (res.error || !/^\["cn",.*\]$/.test(line)) throw new Error('PARI: ' + line.slice(0, 160));
    const out = JSON.parse(line), lo = +out[3], hi = +out[4];
    Object.assign(R, { lo, hi, lf: out[7] === '1', notes: out[6] || [], heegner: (out[6] || []).some(n => /Heegner/.test(n)), pts: out[5] || [] });
    const q = x => { const [a, b = '1'] = String(x).split('/'); return cnRed([BigInt(a), BigInt(b)]); }, ab = x => x[0] < 0n ? [-x[0], x[1]] : x;
    const div = (x, y) => cnRed([x[0] * y[1] * (y[0] < 0n ? -1n : 1n), x[1] * (y[0] < 0n ? -y[0] : y[0])]), sub = (x, y) => cnRed([x[0] * y[1] - y[0] * x[1], x[1] * y[1]]), add = (x, y) => cnRed([x[0] * y[1] + y[0] * x[1], x[1] * y[1]]);
    if (R.pts.length) { const x = q(R.pts[0][0]), y = q(R.pts[0][1]), n = [I.m, 1n], xx = cnMul(x, x), nn = cnMul(n, n);
      const t = { a: ab(div(sub(xx, nn), y)), b: ab(div(cnMul(cnMul([2n, 1n], n), x), y)), c: ab(div(add(xx, nn), y)), how: 'PARI' };
      const ok = cnCheck(t, [I.m, 1n]) && cnScale(t, I);
      if (ok) { I.tri = ok; I.verdict = 'congruent'; R.point = [R.pts[0][0], R.pts[0][1]]; } else R.bad = true; }
    else if (hi === 0) I.verdict = 'not-pari';
    else if (hi === 1 && R.lf && I.verdict !== 'congruent-heegner') I.verdict = 'congruent-lf'; // rank 1 from the L-function, no point computed
    R.state = 'done'; allSolutions.memo = null;
  } catch (e) { if (e.message === 'cancelled') throw e; if (id === S.runId) { R.state = e.message === 'timeout' ? 'timeout' : 'error'; R.err = e.message; if (R.state === 'error') console.error('congruent rank', e); } }
  finally { R.ms = performance.now() - R.t0; S.cnStep = ''; if (id === S.runId) { S.res.solving = false; if (R.state === 'run') R.state = 'error'; renderAll(); plotFit(); } }
}

// Code to run elsewhere for a Fermat quartic x^4 + y^4 = c over Q (c a positive integer): the generic code for this
// shape solves the integer Thue equation, which says nothing about rational points.
function cvFqCode(P, sh) {
  const g = cvGcd(sh.A, sh.B); if (cvAbs(sh.A) / g !== 1n) return null; const c = cvAbs(sh.B) / g, x = P.vars[sh.xi], y = P.vars[sh.yi];
  const gp = [
    `\\\\ Rational points of ${x}^4 + ${y}^4 = ${c}   (PARI/GP with the Analyzer's library am.gp, version ${DE.GP_LIB_VERSION})`,
    `c = ${c}; E = ellinit([0, 0, 0, -c, 0]); F = ellinit([0, 0, 0, c^2, 0]);`,
    `print("Step 1. A rational point (x, y) of x^4 + y^4 = c, with c = ", c, ", gives the point (-x^2, x*y^2) of E: Y^2 = X^3 - c*X");`,
    `print("        and, when y != 0, the point (c*x^2/y^2, c^2*x/y^3) of F: Y^2 = X^3 + c^2*X (Cohen, Number Theory I, Prop. 6.6.12).");`,
    `rE = ellrank(E); rF = ellrank(F);`,
    `print("Step 2. Ranks by ellrank (a 2-descent with the Cassels pairing), as lower bound <= rank <= upper bound:");`,
    `print("        E: ", rE[1], " <= rank <= ", rE[2], ";   F: ", rF[1], " <= rank <= ", rF[2], ".");`,
    `print("        If one rank is 0, that curve has only its torsion points, and the quartic has only the points that map to them.");`,
    `o = am_fq(c);`,
    `print("Step 3. The Analyzer's routine am_fq(c). Method: ", o[3], " (E0, F0: rank 0 of E or F by 2-descent; E0L, F0L: rank 0 through the L-function; bm: the Bremner-Morton descent in Z[zeta_8]; dem: Dem'yanenko, rank of E at most 1; open: not decided).");`,
    `print("        Rational points it found (x, y), up to signs and order: ", o[4]);`,
    `{ if (o[3] == "open" && #o[4] == 0, print("        No conclusion: neither a point nor a proof that there is none."), #o[4] == 0, print("        Conclusion: no rational point."), print("        Conclusion: these points, with all signs and both orders", if (o[3] == "E0" || o[3] == "F0" || o[3] == "E0L" || o[3] == "F0L", ", and no others.", "; the list is not proven complete."))); }`,
  ].join('\n');
  const sage = [
    `# Rational points of ${x}^4 + ${y}^4 = ${c}`,
    `c = ${c}`,
    `E = EllipticCurve(QQ, [-c, 0]); F = EllipticCurve(QQ, [c^2, 0])`,
    `print("Step 1. A rational point (x, y) of x^4 + y^4 = c, with c = %s, gives the point (-x^2, x*y^2) of E: Y^2 = X^3 - c*X" % c)`,
    `print("        and, when y != 0, the point (c*x^2/y^2, c^2*x/y^3) of F: Y^2 = X^3 + c^2*X (Cohen, Number Theory I, Prop. 6.6.12).")`,
    `print("Step 2. Rank bounds from 2-descent (lower, upper).  E:", E.rank_bounds(), "  F:", F.rank_bounds())`,
    `print("        If one rank is 0, that curve has only its torsion points, and the quartic has only the points that map to them.")`,
    `print("        Torsion of E:", E.torsion_points(), "  torsion of F:", F.torsion_points())`,
    `print("Step 3. A search for rational points x = a/d, y = b/d with a, b, d up to 200 (a search, not a proof):")`,
    `found = sorted({(QQ(a)/d, QQ(b)/d) for d in range(1, 201) for a in range(0, 201) for b in range(a, 201) if gcd(gcd(a, b), d) == 1 and a^4 + b^4 == c*d^4})`,
    `print("        points with 0 <= x <= y:", found if found else "none")`,
  ].join('\n');
  const magma = [`// Rational points of ${x}^4 + ${y}^4 = ${c}: the ranks of the two elliptic curves it maps to`, `c := ${c};`, `E := EllipticCurve([-c, 0]); F := EllipticCurve([c^2, 0]);`, `print "Rank bounds of E: Y^2 = X^3 - c*X:", RankBounds(E);`, `print "Rank bounds of F: Y^2 = X^3 + c^2*X:", RankBounds(F);`, `P<x,y,z> := ProjectiveSpace(Rationals(), 2); C := Curve(P, x^4 + y^4 - c*z^4);`, `print "Points of small height on the quartic:", PointSearch(C, 1000);`].join('\n');
  const sympy = [`# Rational points of ${x}^4 + ${y}^4 = ${c}: a search only (x = a/d, y = b/d in lowest terms, so a^4 + b^4 = c*d^4)`, `from math import gcd`, `c = ${c}`, `found = []`, `for d in range(1, 121):`, `    for a in range(0, 121):`, `        for b in range(a, 121):`, `            if a**4 + b**4 == c * d**4 and gcd(gcd(a, b), d) == 1:`, `                found.append((a, b, d))`, `print("Searched a, b, d up to 120. Points (a/d, b/d) with 0 <= a <= b:", found if found else "none")`, `print("A search proves nothing about larger points; the Analyzer's answer rests on the elliptic curves named in its argument.")`].join('\n');
  return { gp, sage, magma, sympy, about: 'Rational points on a Fermat quartic. The quartic maps to two elliptic curves, $Y^2 = X^3 - cX$ and $Y^2 = X^3 + c^2X$; the PARI/GP code computes their ranks and runs the routine the Analyzer itself uses, and the Sage and Magma code compute the same ranks independently and search for points of small height.' };
}
/* ---------------- pipeline ---------------- */
function run() {
  commitSettings();
  save(); S.ranSec = S.searchSec; S.ranLines = S.lines.join('\n'); S.dirty = false; syncGo();
  S.ran = { l: S.lines.filter(l => l.trim()), d: S.domain, c: Object.keys(S.cons).filter(k => S.cons[k]) }; // the analyzed snapshot (Ask Claude link)
  const lines = S.lines.filter(l => l.trim());
  let P = DE.buildProblem(lines, { domain: S.domain, constraints: S.cons });
  // A variable in no equation (it cancelled, or occurs only in a denominator) is free: the problem is solved in the other
  // variables, and every answer is lifted to the full tuple afterwards (liftVerdict, liftOf).
  { const Rp = P.ok ? DE.reduceProblem(P) : null; if (Rp) { if (S.cons.primitive) { S.ucons = S.cons; S.cons = Object.assign({}, S.cons, { primitive: false }); } P = Rp; } }
  S.P = P; S.res = {}; S.claude = null; S.idLog = []; S.runId++; jobs.cancel(); S.X = null; S.liftMemo = null;
  syncAddress();
  if ((S.rt && S.rt.state === 'run') || (S.nf && S.nf.state === 'run') || (S.cv && S.cv.state === 'run') || (S.er && S.er.state === 'run') || (S.pq && S.pq.state === 'run') || (S.cong && S.cong.pari && S.cong.pari.state === 'run')) pariStop('a new analysis started'); // a runtime computation of the previous problem
  if (S.rtLong && S.rtLongFor !== S.lines.join('\n') + S.domain) S.rtLong = false; S.rtLongFor = S.lines.join('\n') + S.domain; S.rt = null; S.rtWait = false; S.nf = null; S.nfWait = false; S.cv = null; S.cvWait = false; S.er = null; S.erWait = false; S.pq = null; S.pqWait = false; S.cnWait = false; S.cnStep = ''; S.proofTab = 0;
  if (P.expo) { runExpo(P.expo); return; } // variables in exponents: a separate pipeline
  if (!P.ok) { S.cls = null; renderAll(); plotSetup(); return; }
  S.cls = DE.classify(P);
  // Standard names (x, y, z) are for problems entered with other letters. When the letters are already these and
  // only their roles differ (x^2 + 19 = y^5), the problem is analyzed as entered: the answer must be in the user's x and y.
  let std = DE.standardNames(P, S.cls); if (std && Object.values(std.map).every(v => P.vars.includes(v))) std = null;
  if (std && P.lifted && Object.values(std.map).some(v => P.lifted.names.includes(v))) std = null; // a standard letter is already the name of a free variable
  const P2 = std && DE.renameProblem(P, std.map); S.P0 = P; S.back = P2 ? std.map : null;
  if (P2) {
    const pairs = Object.entries(std.map).filter(([u, v]) => u !== v);
    const isSwap = pairs.length === 2 && pairs[0][0] === pairs[1][1] && pairs[0][1] === pairs[1][0];
    P2.steps.unshift(isSwap ? `Swapped ${[pairs[0][0], pairs[0][1]].sort().join(' and ')}${std.why ? ' to match the standard form ' + std.why : ''}.` : `Renamed the variables${std.why ? ' to the standard form ' + std.why : ''}: ${pairs.map(([u, v]) => u + ' → ' + v).join(', ')}.`);
    S.P = P2; S.cls = DE.classify(P2);
  }
  const Pn = S.P; S.code = DE.codeFor(Pn, S.cls); S.famous = DE.matchFamous(Pn); S.split = Pn.eqs.length > 1 ? DE.splitBranches(Pn) : null; if (S.split) S.split.branches.forEach(b => { b.cls = DE.classify(b.sub); });
  S.bqPending = null; S.ec = null; S.sub = null; S.bm = null; S.bmJob = null; S.qdPending = false; S.qsPending = false; S.pg = DE.permGroup(Pn); try { S.idents = DE.matchIdentities(Pn); } catch (e) { S.idents = []; console.warn('identities', e); } S.egPending = Pn.domain === 'Z' && !!DE.unitFractionForm(Pn); S.cubicPending = cubicEligible(Pn); S.res.bqTimeout = null;
  try { S.ggc = ggcLookup(S.P); } catch (e) { S.ggc = null; console.warn('classification', e); }
  try { S.cong = congruentInfo(S.P); } catch (e) { S.cong = null; console.warn('congruent', e); }
  S.cnWait = !!(S.cong && !S.cong.tri && PARI_BASE && ['bsd', 'bsd-parity', 'unknown', 'congruent-heegner'].includes(S.cong.verdict));
  if (S.cong && S.code) S.code = Object.assign({}, S.code, { sage: cnSageCode(S.cong), magma: cnMagmaCode(S.cong), about: CN_ABOUT });
  if (S.cong && S.code) S.code = Object.assign({}, S.code, { gp: cnGpCode(S.cong) });
  try { const sh = S.code && Pn.domain === 'Q' ? DE.cvShape(Pn) : null, fc = sh && sh.kind === 'fq' ? cvFqCode(Pn, sh) : null; if (fc) S.code = Object.assign({}, S.code, fc); } catch (e) { console.warn('quartic code', e); }
  if (S.code && S.code.sage) S.code = Object.assign({}, S.code, { sage: stampSage(S.P, S.code.sage) });
  if (S.code && S.code.gp) S.code = Object.assign({}, S.code, { gp: stampGp(S.P, S.code.gp) });
  S.fib = null; S.fibPending = false; try { const fs = DE.fibrationShape(Pn); if (fs && fs.applicable) S.fibPending = true; else if (fs) S.fib = fs; } catch (e) { console.warn('fibration', e); }
  try { quickSolvers(); } catch (e) { console.warn('quick solver', e); }
  S.rtWait = Pn.domain === 'Z' && Pn.eqs.length === 1 && Pn.vars.length === 2 && S.cls.fam.some(f => f.id === 'thue' || f.id === 'mordell'); // the runtime solver may still come (for __dio.state)
  S.nfWait = Pn.domain === 'Z' && !!DE.qdShape(Pn); // the descent in a quadratic field may still come
  S.cvWait = !!DE.cvShape(Pn); // a descent on a genus-1 cover may still come
  S.erWait = !!S.cubicPending && !!PARI_BASE; // the rank of an elliptic curve may still be computed
  S.pqWait = !!PARI_BASE && Pn.domain === 'Z' && (() => { try { return !!DE.pellSquareShape(Pn); } catch (e) { return false; } })(); // integral points of an even quartic may still come
  try { identityVerdict(); } catch (e) { console.warn('identity verdict', e); }
  freeDemote();
  S.res.known = knownData();
  renderAll(); plotSetup(); loadCachedReport();
  const id = S.runId;
  (async () => {
    try {
      const P = S.P;
      S.res.local = await jobs.run('local', P, { timeMs: 2500 }); if (id !== S.runId) return; renderAll(); plotDraw();
      if (S.cubicPending) { // smooth plane cubic: Weierstrass model, torsion, orders, rank estimate (in the worker)
        let out = null; try { out = await jobs.run('cubic', P, { ms: 3000 }); } catch (e) { if (e.message === 'cancelled') throw e; console.warn('cubic', e); }
        if (id !== S.runId) return; S.cubicPending = false; S.res.cubic = out; cubicApply(P); renderAll(); plotDraw();
        if (out && out.min && EC_URLS) { // the curve database: one small file from the Analyzer's own copy; then recheck its points here
          S.ec = { status: 'pending' }; renderAll();
          const L = await ecLookup(out.min.a); if (id !== S.runId) return; if (L.status === 'hit') L.busy = true; S.ec = L;
          if (L.status === 'hit') { let o2 = null; try { o2 = await jobs.run('cubic', P, { ms: 3000, db: { key: L.key, row: L.row } }); } catch (e) { if (e.message === 'cancelled') throw e; console.warn('cubic+db', e); }
            if (id !== S.runId) return; L.busy = false; if (o2 && o2.points) { S.res.cubic = o2; cubicApply(P); } }
          renderAll(); plotFit();
        }
      }
      if (!S.res.cubic && P.domain === 'Z' && P.eqs.length === 1 && (S.cons.positive || S.cons.nonzero) && !(S.res.complete && (S.res.complete.final || S.res.complete.verdict))) { // x^2, y^2 in place of x, y: maybe a cubic form
        const g = P.vars.map((_, i) => { let d = 0; for (const t of P.eqs[0].terms) { let a = t.e[i], b = d; while (b) [a, b] = [b, a % b]; d = a; } return d; });
        const opts = g.map(k => { const r = []; for (let d = 1; d <= Math.max(1, k); d++) if (!k || k % d === 0) r.push(d); return r; }); let best = null;
        const rec = (i, acc) => { if (best) return; if (i === g.length) { if (acc.some(d => d >= 2) && P.eqs[0].terms.every(t => t.e.reduce((a, k, j) => a + k / acc[j], 0) === 3)) best = acc.slice(); return; } for (const d of opts[i]) { acc.push(d); rec(i + 1, acc); acc.pop(); } };
        rec(0, []); g.splice(0, g.length, ...(best || g.map(() => 1)));
        if (best) { let P2 = null; try { P2 = DE.buildProblem([DE.termsText(P.eqs[0].terms.map(t => ({ c: t.c, e: t.e.map((k, i) => g[i] ? k / g[i] : k) })), P.vars) + ' = 0'], { domain: 'Z' }); } catch (e) { P2 = null; }
          if (P2 && P2.vars.length === P.vars.length && cubicEligible(P2)) { let out = null; try { out = await jobs.run('cubic', P2, { ms: 3000 }); } catch (e) { if (e.message === 'cancelled') throw e; }
            if (id !== S.runId) return; if (out) { powCubicApply(P, P2, g, out); renderAll(); } } } }
      try { await rtRun(P, id); } finally { if (id === S.runId) S.rtWait = false; } if (id !== S.runId) return; // Thue and Mordell equations: PARI/GP at run time
      try { await nfRun(P, id); } finally { if (id === S.runId) S.nfWait = false; } if (id !== S.runId) return; // descent in a quadratic field (a proof of its own, or a second proof)
      try { await cvRun(P, id); } finally { if (id === S.runId) S.cvWait = false; } if (id !== S.runId) return; // descent on a genus-1 cover (Fermat quartics, diagonal cubics, even quartics)
      try { await cnRun(P, id); } finally { if (id === S.runId) S.cnWait = false; } if (id !== S.runId) return; // a congruent number that the tests leave open: the rank by PARI/GP
      try { await erRun(P, id); } finally { if (id === S.runId) S.erWait = false; } if (id !== S.runId) return; // an elliptic curve no table settles: its rank by PARI/GP
      try { await pqRun(P, id); } finally { if (id === S.runId) S.pqWait = false; } if (id !== S.runId) return; // squares in Pell sequences: integral points of an even quartic by PARI/GP
      if (P.eqs.length === 1 && ['Z', 'Q'].includes(P.domain) && !(S.res.complete && S.res.complete.final)) { // proof rules for one equation: only when the Analyzer's own methods (descent, the tables) did not settle it
        const C = S.res.complete || {}; try { ruleApply(P, C); } catch (e) { console.warn('proof rules', e); } if (Object.keys(C).length) S.res.complete = C; renderAll(); }
      if (S.bmJob && S.bm) { // the smallest positive solution of a/(b+c) + b/(c+a) + c/(a+b) = N, computed exactly
        S.res.solving = true; renderAll(); const sm = S.bmJob;
        const tr = await jobs.run('bmsmall', P, { N: S.bm.N, row: { gens: S.bm.row.gens }, k: sm.k, T: sm.T, timeMs: 120000 }); if (id !== S.runId) return;
        S.res.solving = false; const C = S.res.complete || (S.res.complete = {});
        if (Array.isArray(tr)) { const v = new Array(P.vars.length).fill('0'); S.bm.used.forEach((i, j) => { v[i] = tr[j]; });
          let ok = false; try { ok = DE.verify(P, rationalTuple(v)).ok; } catch (e) { /* no */ } if (ok) { C.solutions = [v, ...(S.bm.extra || [])]; S.bm.exact = tr; } }
        renderAll(); plotFit();
      }
      if (S.egPending) { // unit fractions: exhaustive in positive integers
        S.res.solving = true; renderAll();
        const out = await jobs.run('egypt', P, { timeMs: S.searchSec * 1000 }); if (id !== S.runId) return;
        S.res.solving = false; const C = S.res.complete || (S.res.complete = {});
        if (out) egyptSolver(P, C, out);
        renderAll(); plotFit();
      }
      if (S.qsPending && !(S.res.local && S.res.local.obstruction)) { // quadric surface over Z: look for an infinite plane slice
        S.res.solving = true; renderAll();
        const out = await jobs.run('qsurf', P, { timeMs: Math.max(2000, S.searchSec * 500) }); if (id !== S.runId) return;
        S.res.solving = false; const C = S.res.complete || (S.res.complete = {});
        if (out && !out.timeout) qsurfSolver(P, C, out);
        renderAll(); plotFit();
      }
      if (S.qdPending) { // rational points on a quadric (or primitive integer points on a homogeneous one)
        S.res.solving = true; renderAll();
        const out = await jobs.run('quadric', P, { timeMs: S.searchSec * 1000 }); if (id !== S.runId) return;
        S.res.solving = false; const C = S.res.complete || (S.res.complete = {});
        if (out && out.timeout) S.res.bqTimeout = out.timeout; else if (out) quadricSolver(P, C, out);
        renderAll(); plotFit();
      }
      if (S.bqPending && !(S.res.local && S.res.local.obstruction)) { // exact solver for binary quadratics, in the worker, within the time limit
        const d = S.bqPending; S.res.solving = true; renderAll(); const sub = S.sub, PQ = sub ? sub.P : P;
        const out = await jobs.run('binquad', PQ, { dat: d, X: DE.varTex(PQ.vars[d.i]), Y: DE.varTex(PQ.vars[d.j]), timeMs: S.searchSec * 1000, cap: 800000 * S.searchSec }); if (id !== S.runId) return;
        S.res.solving = false; const C0 = S.res.complete || (S.res.complete = {}); const C = sub ? {} : C0;
        if (out && 'elliptic' in out) { const el = out.elliptic; let lfE = null; if (!el) S.res.bqTimeout = 'the bounded enumeration of the ellipse'; else if ((lfE = el.raw && liftFree(PQ, el.raw)) && lfE.free.length) Object.assign(C, lfE.C, { cert: `${lfE.C.cert} The values of ${lfE.usedList} come from the conic, a bounded ellipse: every integer point in the range of ${DE.varTex(PQ.vars[d.i])} was checked exactly.` }); else Object.assign(C, { final: true, verdict: el.solutions.length ? 'complete' : 'none', solutions: el.solutions, cert: el.empty ? 'The real locus is empty (negative definite discriminant with no real points).' : `Negative discriminant: the curve is a bounded ellipse, so ${DE.varTex(P.vars[d.i])} lies in [${el.range[0]}, ${el.range[1]}]; every value was checked exactly.` }); }
        else if (out && out.timeout) S.res.bqTimeout = out.timeout;
        else if (out) { const saved = Object.assign({}, S.cons); if (sub) for (const k in S.cons) S.cons[k] = false; try { binQuadSolver(PQ, d, C, out); } finally { Object.assign(S.cons, saved); } }
        if (sub && C.verdict === 'infinite' && Object.values(S.cons).some(Boolean)) { // constraints on the whole system: keep 'infinite' only if a family stays inside them
          const okP = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
          const at = (fm, k) => { const pt = DE.bqAt(out, fm, k); const v = PQ.vars.map(() => '0'); v[d.i] = pt[0].toString(); v[d.j] = pt[1].toString(); return sub.lift(v); };
          const far = fm => fm.type === 'orbit' ? [[25, 26, 27], [-25, -26, -27]] : [[10n ** 30n, 10n ** 30n + 1n], [-(10n ** 30n), -(10n ** 30n) - 1n]];
          const good = (out.families || []).filter(fm => far(fm).some(ks => ks.every(k => okP(at(fm, k)))));
          if (!good.length) { for (const k in C) delete C[k]; }
          else { const smp = []; for (const fm of good) for (let k = -30; k <= 30; k++) { const kk = fm.type === 'orbit' ? k : BigInt(k); const v = at(fm, kk); if (okP(v) && !smp.some(w => w.join() === v.join()) && v.join('').length < 400) smp.push(v); }
            C.solutions = []; C.liftedSample = smp; C.vtext = 'Infinitely many solutions meeting the constraints; the general solution is below (the constraints select part of it).'; }
        }
        if (sub && (C.verdict || C.final)) { // lift the solved two-variable equation back to the whole system
          const sols = [...(C.solutions || []).map(sub.lift), ...(C.liftedSample || [])].filter(v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } });
          const par = Array.isArray(C.param) ? C.param : C.param ? [C.param] : [];
          Object.assign(C0, C, { solutions: sols, param: [`P:${sub.pre}`, sub.reducedTex, ...par, `P:In every case $${sub.elimTex}$.`], cert: `${sub.pre.replace(/:$/, '.')} ${C.cert || ''}`.trim() });
        }
        renderAll(); plotFit();
      }
      freeDemote();
      if (S.res.complete && S.res.complete.final && S.res.complete.egypt) { renderAll(); plotFit(); return; }
      const box = await jobs.run('box', P, { timeMs: Math.max(4000, S.searchSec * 1000), blocks: symBlocks() }); if (id !== S.runId) return;
      if (box && box.res) { S.res.box = box; renderAll(); plotFit(); return; }
      if (P.eqs.length > 1 && P.domain === 'Z') for (let k = 0; k < P.eqs.length; k++) { // one equation alone may already have finitely many solutions
        const Pk = DE.buildProblem([DE.termsText(P.eqs[k].terms, P.vars).replace(/\*\*/g, '^') + ' = 0'], { domain: P.domain, constraints: S.cons });
        if (!Pk.ok || Pk.expo || Pk.vars.length !== P.vars.length || Pk.vars.some((v, i) => v !== P.vars[i])) continue;
        const bk = await jobs.run('box', Pk, { timeMs: Math.max(3000, S.searchSec * 600) }); if (id !== S.runId) return;
        if (bk && bk.res && bk.res.complete !== false) { const sols = bk.res.solutions.filter(v => { try { return DE.verify(P, rationalTuple(v.map(String))).ok; } catch (e) { return false; } });
          S.res.box = { box: Object.assign({}, bk.box, { kind: 'sub', sub: k, subKind: bk.box.kind, subCount: bk.res.solutions.length }), res: { solutions: sols, complete: true } }; renderAll(); plotFit(); return; } }
      if (S.res.complete && (S.res.complete.final || S.res.complete.noSearch)) { renderAll(); plotFit(); return; }
      S.res.searching = true; renderAll();
      const useEslp = S.cls.fam.some(f => f.id === 'eslp') && P.domain === 'Z';
      S.res.search = await jobs.run(useEslp ? 'eslp' : 'search', P, useEslp ? { timeMs: Math.min(4500, S.searchSec * 1000), cap: S.searchSec >= 60 ? 6000000 : S.searchSec >= 15 ? 3000000 : 1500000 } : { timeMs: S.searchSec * 1000, max: 150, blocks: symBlocks() }); S.res.searching = false; if (id !== S.runId) return;
      renderAll(); plotFit();
      { const C0 = S.res.complete; const sols = (S.res.search && S.res.search.solutions) || [];
        if (!(C0 && (C0.final || (C0.verdict && !(C0.verdict === 'param' && Object.values(S.cons).some(Boolean))))) && P.domain === 'Z' && !S.X) { const fam = await jobs.run('family', P, { seeds: sols.slice(0, 60), pref: prefSeeds(sols), timeMs: Math.min(6000, 1500 + S.searchSec * 300) }); if (id !== S.runId) return;
          if (fam) { const C = S.res.complete || (S.res.complete = {}); try { familyApply(P, C, fam); } catch (e) { console.warn('family text', e); } renderAll(); plotFit(); } } }
      const cu = S.res.cubic; if (cu && cu.points && S.res.search && S.res.search.solutions) { // feed the search's points to the group-law analysis
        const known = new Set(cu.points.filter(q => q.user).map(q => q.user.join(','))); const extra = S.res.search.solutions.filter(v => !known.has(v.join(',')));
        if (extra.length) { const out = await jobs.run('cubic', P, { ms: 1500, extra: extra.slice(0, 40), db: S.ec && S.ec.status === 'hit' ? { key: S.ec.key, row: S.ec.row } : undefined, pr: S.er && S.er.opts || undefined }); if (id !== S.runId) return; if (out && out.points) { S.res.cubic = erAttach(out); cubicApply(P); renderAll(); plotFit(); } }
      }
    } catch (e) { if (e.message !== 'cancelled') { S.res.jobError = e.message; S.res.searching = false; S.rtWait = false; S.nfWait = false; S.cvWait = false; S.erWait = false; S.pqWait = false; S.cnWait = false; renderAll(); } }
  })().then(() => fibJob(id)).catch(e => console.warn('fibration', e));
}
const rationalTuple = vals => vals.map(v => DE.rParse(v));
/* "infinitely many" from an explicit family (engine: familyFinder, xFamily) */
const famPolyTex = (m, vars) => { const ts = DE.fpToTerms(m); return ts.length ? DE.termsTex(ts, vars) : '0'; };
const uniTex = (u, t = 't') => { const c = u.map(BigInt); const parts = []; for (let k = c.length - 1; k >= 0; k--) { const a = c[k]; if (!a) continue; const mag = a < 0n ? -a : a; const mono = k === 0 ? '' : k === 1 ? t : `${t}^{${k}}`; parts.push((a < 0n ? '-' : '+') + ' ' + (mono && mag === 1n ? '' : String(mag)) + mono); } if (!parts.length) return '0'; let s = parts.join(' '); if (s.startsWith('+ ')) s = s.slice(2); else s = '-' + s.slice(2); return s; };
// the only constraint is gcd = 1 and one coordinate is the constant +-1: every member meets it, not just large ones
const famAllT = fam => { const on = Object.entries(S.cons).filter(([, v]) => v).map(([k]) => k); return on.length === 1 && on[0] === 'primitive' && !!fam.U && fam.U.some(u => u.length && u.slice(1).every(c => BigInt(c) === 0n) && (BigInt(u[0]) === 1n || BigInt(u[0]) === -1n)); };
// exactly which members of a one-parameter family meet the constraints (null without constraints or out of reach)
function famExact(P, fam) {
  if (fam._exact !== undefined) return fam._exact;
  fam._exact = null; if (!Object.values(S.cons).some(Boolean) || !fam.U || P.domain !== 'Z') return null;
  const U = fam.U.map(u => u.map(BigInt)); const ev = t => U.map(u => u.reduceRight((a, c) => a * t + c, 0n));
  const member = t => { try { return DE.verify(P, ev(t).map(x => DE.R(x))).ok; } catch (e) { return false; } };
  return (fam._exact = consSetUni(U.map(u => ({ num: u, den: 1n })), member));
}
const famHedge = fam => { const den = S.P && S.P.exclusions && S.P.exclusions.length; return famAllT(fam) && !den ? '' : Object.values(S.cons).some(Boolean) ? (den ? ' (meeting the constraints, and with no denominator zero)' : ' (large enough to meet the constraints)') : den ? ' (except where a denominator vanishes)' : ''; };
const famForT = fam => { const R = famExact(S.P, fam); return R && !R.finite ? `for ${consSetTex(R, 't')}` : `for every integer $t$${famHedge(fam)}`; };
const famForFree = (fam, fr) => { const R = famExact(S.P, fam); const r = fam.ray && fam.ray.length === 1 ? fam.ray[0] : null;
  if (R && !R.finite && fr.length === 1 && r && r.a === '1' && r.b === '0') return `for ${consSetTex(R, fr[0])}`;
  return `for every integer value of $${fr.join(', ')}$${famHedge(fam)}`; };
function familyConsText(P, fam) {
  const on = Object.entries(S.cons).filter(([, v]) => v).map(([k]) => k); if (!on.length) return '';
  { const R = famExact(P, fam); if (R && !R.finite) return ` Exactly the members with ${consSetTex(R, 't')} meet the constraints: ${consSetWhy(R, 't')}`; }
  if (famAllT(fam)) return ' Every member meets the constraint gcd $= 1$: one coordinate is the constant $\\pm 1$.';
  const prim = fam.t0 !== undefined && fam.step !== undefined && BigInt(fam.step) !== 1n;
  return ` For every large $t$${prim ? ` of the form $t = ${fam.t0} + ${fam.step}s$` : ''} the members meet the constraints: ${on.includes('positive') || on.includes('nonneg') ? 'each coordinate is a polynomial in $t$ with positive leading coefficient' : 'each coordinate is a nonzero polynomial in $t$'}${on.includes('distinct') ? ', any two differ by a nonzero polynomial' : ''}${on.includes('primitive') ? (prim ? `, and two of them have resultant $\\pm${fam.step}$ and are coprime at $t = ${fam.t0}$, so they are coprime all along the progression` : ', and one coordinate is the constant $\\pm 1$') : ''}.`;
}
// the few least degenerate solutions found (most distinct absolute values, no zero coordinate, then smallest): seeds for a scaling family
function prefSeeds(sols) {
  const key = s => { try { const a = s.map(x => { const v = BigInt(x); return v < 0n ? -v : v; }); return [-new Set(a.map(String)).size, a.some(v => !v) ? 1 : 0, Number(a.reduce((m, v) => v > m ? v : m, 0n))]; } catch (e) { return null; } };
  return sols.map(s => [key(s), s]).filter(x => x[0]).sort((x, y) => x[0][0] - y[0][0] || x[0][1] - y[0][1] || x[0][2] - y[0][2]).slice(0, 5).map(x => x[1]);
}
function familyApply(P, C, fam) {
  const V = P.vars.map(DE.varTex), n = P.vars.length; const ok = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
  const uniSample = () => { const out = []; const U = fam.U.map(u => u.map(BigInt)); const t0 = BigInt(fam.t0), st = BigInt(fam.step); for (let s = 1n; s <= 40n && out.length < 8; s++) { const v = U.map(u => u.reduceRight((a, c) => a * (t0 + st * s) + c, 0n).toString()); if (ok(v) && !out.some(w => w.join() === v.join())) out.push(v); } return out; };
  let vtext = '', cert = '', sample = [], param = null;
  const brG = fam.branch ? DE.termsTex(fam.branch.G.map(t => ({ c: BigInt(t.c), e: t.e })), P.vars) : '';
  const brW = fam.branch ? `on the branch $${brG} = ${fam.branch.r}$ ` : '', brS = fam.branch ? `The equation is a quadratic in $G = ${brG}$ with the root $G = ${fam.branch.r}$, so every solution of $${brG} = ${fam.branch.r}$ solves it. That branch is` : 'The equation is';
  if (fam.method === 'scale') { const w = fam.scale.w; sample = uniSample();
    const lam = (x, c) => { const L = x === 1 ? '\\lambda' : `\\lambda^{${x}}`; return c === '1' ? L : c === '-1' ? '-' + L : c === '0' ? '0' : `${c}${L}`; };
    vtext = `Infinitely many solutions: $(${V.join(', ')}) = (${w.map((x, i) => lam(x, fam.scale.seed[i])).join(', ')})$ for every integer $\\lambda \\ge 1$.`;
    cert = `With weight ${w.map((x, i) => `$${x}$ for $${V[i]}$`).join(', ')}, every term has the same weighted degree, so $(${V.join(', ')}) \\mapsto (${w.map((x, i) => `\\lambda^{${x}}${V[i]}`).join(', ')})$ multiplies the whole equation by a power of $\\lambda$ and maps solutions to solutions. Starting from the solution $(${fam.scale.seed.join(', ')})$ this gives a different solution for each $\\lambda$.` + familyConsText(P, fam); }
  else if (fam.method === 'cusp') { const q = fam.cusp; sample = fam.sample;
    const ct = ([c0, c1, k]) => { const a = BigInt(c1), b0 = BigInt(c0); const m = k === 0 || !a ? '' : (a === 1n ? '' : a === -1n ? '-' : String(a)) + (k === 1 ? 't' : `t^{${k}}`); return !m ? String(b0) : b0 ? `${b0} ${a < 0n ? '-' : '+'} ${m.replace(/^-/, '')}` : m; };
    vtext = `Infinitely many solutions: $(${V.join(', ')}) = (${fam.coord.map(ct).join(',\\ ')})$ for every integer $t$.`;
    cert = `With $${V[q.i]} + ${V[q.j]} = ${q.b}$ the two cubes combine to $${V[q.i]}^3 + ${V[q.j]}^3 = ${q.b}^3 - 3\\cdot ${q.b}^2 ${V[q.i]} + 3\\cdot ${q.b}\\, ${V[q.i]}^2$, a perfect square in $${V[q.i]} - ${BigInt(q.b) / 2n}$ plus a constant${q.l !== null ? `, and $${V[q.l]} = ${q.c}$ cancels the rest of the constant` : ''}. What is left has the form $\\alpha U^2 + \\beta ${V[q.k]}^3 = 0$ with $U = ${V[q.i]} - ${BigInt(q.b) / 2n}$, $\\alpha = ${q.alpha}$, $\\beta = ${q.beta}$: a cubic curve with a cusp, parametrized by $U = \\alpha\\beta^2 t^3$, $${V[q.k]} = -\\alpha\\beta t^2$. Substituting the family makes the equation vanish identically in $t$.` + familyConsText(P, fam); }
  else if (fam.method === 'norm') { const { d, k, xi, yi, zi } = fam.norm; sample = uniSample();
    vtext = `Infinitely many solutions: $(${V.join(', ')}) = (${fam.U.map(u => uniTex(u)).join(',\\ ')})$.`;
    cert = `Write $(t + \\sqrt{-${d}})^{${k}} = X + Y\\sqrt{-${d}}$. Taking norms, $X^2 + ${d === '1' ? '' : d}Y^2 = (t^2 + ${d})^{${k}}$, which gives the family above (up to signs). It is an identity in $t$.` + familyConsText(P, fam); }
  else if (fam.method === 'affine' && fam.twosq) { sample = uniSample(); const q = fam.twosq; const X = DE.varTex(q.x), Y = DE.varTex(q.y), Z = DE.varTex(q.z); const g = q.g.replace('s', 't');
    vtext = `Infinitely many solutions: $(${V.join(', ')}) = (${fam.U.map(u => uniTex(u)).join(',\\ ')})$ ${famForT(fam)}.`;
    cert = `The equation says $${X}^2 + ${Y}^2$ equals a polynomial in $${Z}$. With $${Z} = ${g}$, ${q.a ? `$${Z}$ itself and the rest of that polynomial are` : 'that polynomial is'} sums of two squares of polynomials in $t$, and the product of sums of two squares is again one: $(a^2 + b^2)(c^2 + d^2) = (ac - bd)^2 + (ad + bc)^2$. This gives the family above, and substituting it makes the equation vanish identically in $t$.` + familyConsText(P, fam); }
  else if (fam.method === 'affine' && fam.nodal) { sample = uniSample(); const subT = (fam.subs || []).map(q0 => ({ j: q0.j, i: q0.i, k: String(q0.k), a: String(q0.a), b: String(q0.b) })).map(q => `$${V[q.j]} = ${q.i === undefined ? q.k : `${q.a === '1' ? '' : q.a === '-1' ? '-' : q.a}${V[q.i]}${q.b === '0' ? '' : (q.b.startsWith('-') ? ' - ' + q.b.slice(1) : ' + ' + q.b)}`}$`).join(' and ');
    const v = DE.varTex(fam.nodal.v), w = DE.varTex(fam.nodal.w);
    vtext = `Infinitely many solutions: $(${V.join(', ')}) = (${fam.U.map(u => uniTex(u)).join(',\\ ')})$ ${famForT(fam)}.`;
    cert = `${subT ? 'Setting ' + subT + ' leaves' : 'The equation is'} a cubic curve in $${v}, ${w}$ with a node at the origin: only $${v}^2$, $${w}^2$ and $${w}^3$ occur. A line $${v} = t${w}$ through the node meets the curve in one more point, whose coordinates are polynomials in $t$. This gives the family above, and substituting it makes the equation vanish identically in $t$.` + familyConsText(P, fam); }
  else if (fam.method === 'affine') { sample = uniSample(); const fr = fam.free.map(i => V[i]);
    const lines = fam.coord.map((m, i) => fam.free.includes(i) && !(fam.reparam || []).some(r => r.v === P.vars[i]) ? null : `${V[i]} = ${famPolyTex(m, P.vars)}`).filter(Boolean);
    const rp = (fam.reparam || []).map(r => `$${DE.varTex(r.v)}$ replaced by $${r.C}${DE.varTex(r.v)} + ${r.r}$`).join(', ');
    vtext = `Infinitely many solutions: $${lines.join(',\\ ')}$ ${famForFree(fam, fr)}.`;
    cert = `Substituting ${rp ? rp + ' and ' : ''}$${lines.join(',\\ ')}$ makes every equation vanish identically. Along $${fam.ray.map(r => `${DE.varTex(r.v)} = ${r.a === '1' ? '' : r.a === '-1' ? '-' : r.a}t${r.b !== '0' ? ' + ' + r.b : ''}`).join(',\\ ')}$ the solutions are $(${V.join(', ')}) = (${fam.U.map(u => uniTex(u)).join(',\\ ')})$.` + familyConsText(P, fam); }
  else if (fam.method === 'pell') { const pl = fam.pell; sample = fam.sample; const d = pl.dat; const X = V[pl.i], Y = V[pl.j];
    const q = DE.termsTex([[d.a, [2, 0]], [d.b, [1, 1]], [d.c, [0, 2]], [d.d, [1, 0]], [d.e, [0, 1]], [d.f, [0, 0]]].map(([c, e]) => ({ c: BigInt(c), e })).filter(t => t.c), [pl.i, pl.j].map(q => fam.divide && q === fam.divide.v ? 'u' : P.vars[q]));
    const dvT = fam.divide ? `Writing $${V[fam.divide.v]} = u${V[fam.divide.w]}$ and dividing by $${V[fam.divide.w]}^2$ (every other term contains it), ` : '';
    const fixed = fam.coord.map((m, i) => m && i !== pl.i && i !== pl.j ? `${V[i]} = ${famPolyTex(m, P.vars)}` : null).filter(Boolean);
    const withT = fixed.length ? `with $${fixed.join(',\\ ')}$ ` : brW, setT = fixed.length ? `Setting $${fixed.join(',\\ ')}$ leaves` : brS;
    if (!pl.orbit) { vtext = `Infinitely many solutions: ${dvT ? 'w' + dvT.slice(1) : withT}the equation becomes $${q} = 0$, which has the family $${pl.tex}$.`; cert = `${setT} $${q} = 0$ (discriminant $${d.D}$), solved completely by the binary-quadratic algorithm; one of its families is $${pl.tex}$, for every integer $t$. Members with large $t$ were checked to meet the constraints.`; }
    else { vtext = `Infinitely many solutions: ${dvT ? 'w' + dvT.slice(1) : withT}the equation becomes $${q} = 0$, a Pell-type equation with infinitely many solutions.`;
    cert = `${dvT ? dvT + 'the equation becomes' : setT} $${q} = 0$, whose discriminant $${d.D}$ is positive and not a square. It has the solution $(${X}, ${Y}) = (${pl.seed.join(', ')})$, and the unit $(${pl.unit[0]} + ${pl.unit[1] === '1' ? '' : pl.unit[1]}\\sqrt{${d.D}})/2$ of norm 1 generates infinitely many more (Lagrange). Members far out along the orbit were checked to meet the constraints.`; } }
  else if (fam.method === 'quadric') { const qd = fam.quadric; sample = [];
    vtext = `Infinitely many solutions: a nonsingular quadratic form in ${n} variables with the solution $(${qd.seed.join(', ')})$.`;
    cert = `The equation is a quadratic form in ${n} variables with nonzero determinant (${qd.det}), so the quadric is smooth. It has the rational point $(${qd.seed.join(':')})$, so it is rational (project from that point) and its rational points are dense near it in the real topology. The constraints hold on an open neighbourhood of that point, so infinitely many rational points satisfy them, and each gives a different primitive integer solution.`; }
  else if (fam.method === 'cnorm') { const cn = fam.cnorm; sample = fam.sample; const [i, j, k] = cn.order.map(q => V[q]); const m = cn.m;
    const th = `\\sqrt[3]{${m}}`; const el = (a, b, c) => `${a} ${b.startsWith('-') ? '-' : '+'} ${b.replace('-', '')}\\theta ${c.startsWith('-') ? '-' : '+'} ${c.replace('-', '')}\\theta^2`;
    vtext = `Infinitely many solutions: the equation says that $${i} + ${j}\\theta + ${k}\\theta^2$ has a fixed norm, where $\\theta = ${th}$, and multiplying by a unit of norm 1 keeps it.`;
    cert = `With $\\theta = ${th}$, the norm of $${i} + ${j}\\theta + ${k}\\theta^2$ is $${i}^3 ${BigInt(m) < 0n ? '-' : '+'} ${BigInt(m) < 0n ? -BigInt(m) : m}${j}^3 + ${BigInt(m) * BigInt(m)}${k}^3 ${BigInt(m) < 0n ? '+' : '-'} ${3n * (BigInt(m) < 0n ? -BigInt(m) : BigInt(m))}${i}${j}${k}$, so the equation fixes the norm. The element $u = ${el(...cn.unit)}$ has norm $1$ (checked exactly), and it is not a root of unity, so multiplying the solution $(${cn.seed.join(', ')})$ by $u, u^2, u^3, \\dots$ gives infinitely many different solutions, each checked by substitution.`; }
  if (fam.factored && cert) cert = 'After the substitutions the remaining equation has a linear factor; the other factor is used below, and its solutions are solutions of the original equation. ' + cert;
  if (!vtext) return;
  Object.assign(C, { verdict: 'infinite', order: 'sample', solutions: sample, family: fam, familyOnly: true, vtext, cert });
}
function xFamilyText(E) {
  const f = E.fam, V = E.X.vars.map(DE.varTex); const vi = v => DE.varTex(v);
  if (f.kind === 'scale') { const z = V[f.z]; return `if $(${V.join(', ')})$ is a solution, so is the tuple with ${V.map((x, i) => i === f.z ? null : `$${x}$ times $${f.b}^{${f.m * f.w[i]}}$`).filter(Boolean).join(', ')} and $${z}$ increased by $${f.d}$ (every polynomial term has weighted degree ${f.d}); starting from $(${f.seed.join(', ')})$ this never repeats.`; }
  if (f.kind === 'identity') return `with $${vi(f.sub.v)} = ${vi(f.sub.to)}$ the equation holds identically, for every value of the other variable${E.X.vars.length > 2 ? 's' : ''}.`;
  if (f.kind === 'solve') return `with $${vi(f.sub.v)} = ${vi(f.sub.to)}$, the equation can be solved for $${vi(f.solved)}$, which is then an integer meeting the constraints for every large value of the other variable${E.X.vars.length > 3 ? 's' : ''}.`;
  if (f.kind === 'poly') return `with $${vi(f.sub.v)} = ${vi(f.sub.to)}$ the equation is a polynomial one with the family $(${V.join(', ')}) = (${f.fam.U.map(u => uniTex(u)).join(',\\ ')})$.`;
  return '';
}

function methodText(m) {
  if (m === 'pari') return "PARI's ellrank (matching unconditional rank bounds) plus saturation";
  if (m === 'analytic rank 0') return 'a certified nonzero value of $L(E, 1)$ (interval arithmetic), so the rank is 0 (Gross–Zagier–Kolyvagin)';
  if (m && m.startsWith('analytic rank 1')) return `root number $-1$ and a certified nonzero value of $L'(E, 1)$ (interval arithmetic), so the rank is 1 (Gross–Zagier–Kolyvagin), with a generator from ${m.includes('Heegner') ? 'a Heegner point' : "PARI's ellrank"}, saturated`;
  if (m && m.startsWith('pari ellrank')) return "PARI's ellrank at higher effort (matching unconditional rank bounds) plus saturation";
  if (m === '3-isogeny generator') return "a generator carried over a 3-isogeny from a curve already in the table, PARI's ellrank (which bounds the rank by 1) and saturation";
  return 'mwrank';
}
function mordellTexFor(sub, mo) { const X = DE.varTex(sub.vars[mo.data.xi]), Y = DE.varTex(sub.vars[mo.data.yi]); const k = mo.data.k; return `${Y}^2 = ${mo.data.flipX ? `(-${X})` : X}^3 ${k < 0n ? '-' : '+'} ${k < 0n ? -k : k}`; }
function branchMordell(b) { // complete integer solutions of a split branch via the Mordell table, mapped back to the user's variables
  const mo = b.cls && b.cls.fam.find(f => f.id === 'mordell'); if (!mo || !MT || !mtGet(String(mo.data.k)) || b.sub.eqs.length !== 1) return null;
  const [r, , meth, flat] = mtGet(String(mo.data.k)); const pts = [];
  for (let q = 0; q < flat.length; q += 2) { const X = BigInt(flat[q]), Y = BigInt(flat[q + 1]); for (const y of (Y ? [Y, -Y] : [Y])) { const v = b.sub.vars.map(() => '0'); v[mo.data.xi] = (mo.data.flipX ? -X : X).toString(); v[mo.data.yi] = y.toString(); const u = b.back(v); if (DE.verify(S.P, rationalTuple(u)).ok) pts.push(u); } }
  return { k: mo.data.k, r, meth, pts, tex: mordellTexFor(b.sub, mo) };
}
// complete solution of a x^2 + b xy + c y^2 + d x + e y + f = 0 with D >= 0 (engine: solveBinQuad)
// Denominators along the line lambda*v through the origin (a denominator is not unchanged by scaling). Used by the rank-0 cubic
// families and by the Fermat lines.
function lineBadScales(P, v) { const overQ = P.domain === 'Q'; // rational lambda != 0 with a vanishing denominator at lambda*v: sorted strings; 'all' if some denominator vanishes on the whole line; null if not computable
  const out = new Map(); const b = v.map(x => BigInt(x));
  for (const ex of P.exclusions) {
    const co = []; for (const t of ex) { let val = t.c, d = 0; t.e.forEach((e, i) => { for (let k = 0; k < e; k++) val *= b[i]; d += e; }); co[d] = (co[d] || 0n) + val; }
    for (let i = 0; i < co.length; i++) if (co[i] === undefined) co[i] = 0n;
    while (co.length && co[co.length - 1] === 0n) co.pop();
    if (!co.length) return 'all';
    let lo = 0; while (co[lo] === 0n) lo++; // lambda = 0 is not a multiple we list
    const a0 = co[lo] < 0n ? -co[lo] : co[lo], an = co[co.length - 1] < 0n ? -co[co.length - 1] : co[co.length - 1];
    if (lo === co.length - 1) continue; // a monomial in lambda: no nonzero root
    if (a0 > 10n ** 12n || an > 10n ** 12n) return null;
    const divs = n => { const r = []; for (let d = 1n; d * d <= n; d++) if (n % d === 0n) { r.push(d); if (d * d !== n) r.push(n / d); } return r; };
    for (const pn of divs(a0)) for (const qn of divs(an)) for (const sg of [1n, -1n]) { // root sg*pn/qn: sum co[i] pn^i qn^(deg-i) sg^i = 0
      let sum = 0n; const deg = co.length - 1; for (let i = lo; i <= deg; i++) sum += co[i] * (sg * pn) ** BigInt(i) * qn ** BigInt(deg - i);
      if (sum !== 0n) continue; const g = DE.rParse(`${sg * pn}/${qn}`); if (!overQ && g.d !== 1n) continue; out.set(DE.rstr(g), g);
    }
  }
  return [...out.values()].sort((x, y) => (x.n * y.d < y.n * x.d ? -1 : 1));
}
// an equation settled by a theorem (Fermat's Last Theorem and relatives): state the complete answer, constraints included
function theoremSolver(P, C) {
  const f = S.cls.fam.find(x => x.id === 'fermat' && x.settles); if (!f || P.eqs.length !== 1) return;
  const { n, c, definite } = f.data; const V = P.vars.map(DE.varTex); const Q = P.domain === 'Q';
  const fams = [];
  if (!definite) for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) { const s = -c[i] * c[j]; // x_i^n = s x_j^n, x_k = 0
    if (s === 1n) { fams.push({ i, j, k, sig: 1n }); if (n % 2 === 0) fams.push({ i, j, k, sig: -1n }); } else if (n % 2 === 1) fams.push({ i, j, k, sig: -1n }); }
  const vec = (fm, t) => { const v = [0n, 0n, 0n]; v[fm.i] = fm.sig * t; v[fm.j] = t; return v; };
  const ok = v => { try { return DE.verify(P, v.map(x => DE.R(x))).ok; } catch (e) { return false; } };
  // A line t*u is unchanged by scaling as far as the constraints go (Primitive over Z apart, which t = 2 fails), but a
  // denominator is not (Dot, 2026-12-11: (x^3+y^3-z^3)/(x^2+y^2+z^2-8) = 0 has (t, 0, t) for every t except +-2, and the
  // old test of t = +-2 alone called the line empty). So t = +-2 is tested against the constraints only, and the
  // denominators are restricted to the line: one that vanishes identically drops the line, otherwise its roots are excluded.
  const P0 = P.exclusions.length ? Object.assign({}, P, { exclusions: [] }) : P;
  const ok0 = v => { try { return DE.verify(P0, v.map(x => DE.R(x))).ok; } catch (e) { return false; } };
  const inf = []; const pts = new Map(); const add = v => { if (ok(v)) pts.set(v.join(), v.map(String)); };
  add([0n, 0n, 0n]);
  for (const fm of fams) { const pos = ok0(vec(fm, 2n)), neg = ok0(vec(fm, -2n)), zero = ok([0n, 0n, 0n]);
    if (pos || neg) { const bad = P.exclusions.length ? lineBadScales(P, vec(fm, 1n)) : [];
      if (bad === null) return; // could not decide which t a denominator excludes: no verdict from here
      if (bad !== 'all') inf.push(Object.assign(fm, { pos, neg, zero, bad: bad.filter(g => g.n > 0n ? pos : neg) })); }
    for (const t of [1n, -1n]) add(vec(fm, t)); }
  const who = definite ? '' : f.data.who; const dom = Q ? '\\mathbb{Q}' : '\\mathbb{Z}';
  const cert = definite ? f.text : `Every solution has a zero coordinate, by ${who}; see the classification card for the history and references.`;
  if (inf.length) {
    const anyBad = inf.some(fm => fm.bad.length);
    const lines = inf.map(fm => { const flip = fm.pos && fm.neg && fm.sig === -1n && fm.i < fm.j; const coord = [0, 1, 2].map(q => q === fm.k ? '0' : q === fm.i ? (flip ? 't' : fm.sig < 0n ? '-t' : 't') : (flip ? '-t' : 't'));
      const range = fm.pos && fm.neg ? (fm.zero ? `t \\in ${dom}` : `t \\in ${dom},\\ t \\ne 0`) : fm.pos ? (fm.zero ? `t \\ge 0` : `t > 0`) : (fm.zero ? `t \\le 0` : `t < 0`);
      const bad = fm.bad.map(g => DE.rstr(flip ? { n: -g.n, d: g.d } : g)); if (flip) bad.reverse();
      return `(${V.join(', ')}) = (${coord.join(', ')}),\\quad ${range}${bad.length ? (bad.length === 1 ? `,\\ t \\ne ${bad[0]}` : `,\\ t \\notin \\{${bad.join(', ')}\\}`) : ''}`; });
    const sample = []; for (const fm of inf) { let got = 0; for (let m = 1n; m <= BigInt(fm.bad.length) + 3n && got < 2; m++) for (const t of [m, -m]) { const v = vec(fm, t); if (ok(v) && !sample.some(w => w.join() === v.join())) { sample.push(v); got++; } } }
    Object.assign(C, { final: true, noSearch: true, verdict: 'infinite', denExact: true, order: 'sample', src: 'complete', solutions: sample.map(v => v.map(String)),
      param: [`P:Every solution has a zero coordinate (${who}), so the solutions are exactly`, ...lines, ...(anyBad ? ['P:The excluded values of $t$ are those where a denominator vanishes: on each line a denominator is a polynomial in $t$, and its ' + (Q ? 'rational' : 'integer') + ' roots are removed.'] : [])],
      vtext: `Infinitely many solutions, all with a zero coordinate, by ${who}${anyBad ? ' (except where a denominator vanishes)' : ''}.`, cert: '', basis: 'cited', relies: [f.data.who || f.title] });
    return;
  }
  const sols = [...pts.values()];
  Object.assign(C, { final: true, noSearch: true, verdict: sols.length ? 'complete' : 'none', src: 'complete', solutions: sols,
    vtext: sols.length ? `Exactly ${sols.length} solution${sols.length === 1 ? '' : 's'}${definite ? '' : `, by ${who}`}.` : `No solutions: by ${who}, every solution has a zero coordinate, and the ${P.exclusions.length ? (Object.values(P.constraints).some(Boolean) ? 'constraints and the denominators' : 'denominators') : 'constraints'} rule those out.`, cert: sols.length ? cert : '', basis: 'cited', relies: [f.data.who || f.title] });
}
/* Who solved x^2 + D = y^n (n >= 3) for a given 1 <= D <= 100. Bugeaud–Mignotte–Siksek (2006) tabulate every D <= 100, but
   they solved 19 of them; the introduction of their paper gives the rest: Cohn (1993) 77 values (D = 19 in his 1992
   paper), Mignotte–de Weger 74 and 86 (the exponent 5, which Cohn left), Bennett–Skinner 55 and 95. Alon, 2026-12-11. */
const LN_BMS19 = [7, 15, 18, 23, 25, 28, 31, 39, 45, 47, 60, 63, 71, 72, 79, 87, 92, 99, 100];
function lnCredit(D, n) { // n: the exponent when it is fixed
  D = Number(D);
  if (D === 1) return { who: 'Lebesgue (1850)', refs: ['lebesgue1850'] };
  if (D === 19) return { who: 'Cohn (1992)', refs: ['cohn92', 'bms06'] };
  if ((D === 74 || D === 86) && n) return n % 5 === 0 ? { who: 'Mignotte–de Weger (1996)', refs: ['mdw96', 'bms06'] } : { who: 'Cohn (1993)', refs: ['cohn93', 'bms06'] };
  if (D === 74 || D === 86) return { who: 'Cohn (1993) and, for the exponents divisible by 5, Mignotte–de Weger (1996)', refs: ['cohn93', 'mdw96', 'bms06'] };
  if (D === 55 || D === 95) return { who: 'Bennett–Skinner (2004)', refs: ['bennettskinner04', 'bms06'] };
  if (LN_BMS19.includes(D)) return { who: 'Bugeaud–Mignotte–Siksek (2006)', refs: ['bms06'], own: true };
  return { who: 'Cohn (1993)', refs: ['cohn93', 'bms06'] };
}
// the sentence that credits the result and names the table it is read from
function lnCreditText(D, n) { const c = lnCredit(D, n), ex = n ? (n % 5 === 0 && (Number(D) === 74 || Number(D) === 86) ? 'the exponents divisible by 5' : 'every $n \\ge 3$') : 'every $n \\ge 3$'; return c.own ? `Bugeaud–Mignotte–Siksek (2006) solved $x^2 + ${D} = y^n$ for every $n \\ge 3$, combining linear forms in logarithms with the modular method; it is one of the 19 values of $D \\le 100$ that had resisted earlier methods` : `$x^2 + ${D} = y^n$ was solved for ${n ? ex : 'every $n \\ge 3$'} by ${c.who}; the solutions are read from the table of Bugeaud–Mignotte–Siksek (2006), which lists every solution for $1 \\le D \\le 100$`; }
function lnRelies(D, n) { const c = lnCredit(D, n); return c.own ? [`Bugeaud–Mignotte–Siksek (2006): every solution of $x^2 + ${D} = y^n$ with $n \\ge 3$`] : [`${c.who}: every solution of $x^2 + ${D} = y^n$ ${n && n % 5 === 0 && (Number(D) === 74 || Number(D) === 86) ? 'with $5 \\mid n$' : 'with $n \\ge 3$'}`, 'the table of Bugeaud–Mignotte–Siksek (2006), which lists them for $1 \\le D \\le 100$']; }
function lnPolyTex(G, v) { const out = []; for (let e = G.length - 1; e >= 0; e--) { const c = BigInt(G[e]); if (c === 0n) continue; const a = c < 0n ? -c : c; out.push((c < 0n ? '-' : out.length ? '+' : '') + (a === 1n && e ? '' : a) + (e ? v + (e > 1 ? `^{${e}}` : '') : '')); } return out.join(' '); }
function lnDescentCert(r, X, Y) { // the proof behind DE.lnDescent, in the user's letters
  const D = r.D, n = r.n, pw = k => k === 3 ? 'cube' : k === 2 ? 'square' : k + ([11, 12, 13].includes(k % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][k % 10] || 'th') + ' power';
  if (r.kind === 'even') { const k = n / 2, W = k === 1 ? Y : `${Y}^{${k}}`;
    const rows = r.rows.map(w => `$${w.d1} \\cdot ${w.d2}$: ${w.why ? 'the factors differ in parity' : `$${W} = ${w.Y}$, $${X} = ${w.x}$` + (w.y === null ? `, and $${w.Y}$ is not ${k === 2 ? 'a square' : k === 3 ? 'a cube' : `a ${pw(k)}`}` : k > 1 ? `, so $${Y} = \\pm ${w.y}$` : '')}`);
    return `The exponent is even, so $${X}^2 + ${D} = ${Y}^{${n}}$ is a difference of two squares: $(${W} - ${X})(${W} + ${X}) = ${D}$. Changing the signs of $${X}$ and $${Y}$ if necessary, both factors are positive, $${W} - ${X} = d_1 \\le d_2 = ${W} + ${X}$ with $d_1 d_2 = ${D}$, and then $${W} = (d_1 + d_2)/2$, $${X} = (d_2 - d_1)/2$. The factorizations of $${D}$: ${rows.join('; ')}.`; }
  const p = r.p, q = n / p, W = q === 1 ? Y : 'W', Dn = BigInt(D), sq = `\\sqrt{-${D}}`, G = lnPolyTex(r.G, 'a');
  const s = [];
  s.push(`This is the Lebesgue–Nagell equation $${X}^2 + ${D} = ${Y}^{${n}}$, and for this $D$ the classical descent in $\\mathbb{Q}(${sq})$ settles it.` + (q > 1 ? ` Since $${p}$ divides $${n}$, put $W = ${Y}^{${q}}$; then $${X}^2 + ${D} = W^{${p}}$.` : ''));
  const par = Dn % 4n === 1n ? `if $${X}$ were odd, $${X}^2 + ${D} \\equiv 2 \\pmod 4$ could not be a perfect ${pw(p)}, so $${X}$ is even and $${W}$ is odd` : Dn % 4n === 2n ? `if $${X}$ were even, $${X}^2 + ${D} \\equiv 2 \\pmod 4$ could not be a perfect ${pw(p)}, so $${X}$ and $${W}$ are odd` : `if $${X}$ were odd, $${X}^2 + ${D} \\equiv 4 \\pmod 8$ could not be a perfect ${pw(p)}, so $${X}$ is even and $${W}$ is odd`;
  s.push(`**1. Parity and common factors.** $${W}$ is odd and prime to $${D}$. Here $${D} \\equiv ${Dn % 8n} \\pmod 8$: ${par}. A prime dividing both $${D}$ and $${W}$ would divide $${X}$, and its square would divide $${D} = ${W}^{${p}} - ${X}^2$; but $${D}$ is squarefree.`);
  s.push(`**2. A ${pw(p)} in the ring of integers.** In the ring of integers $\\mathcal{O}$ of $\\mathbb{Q}(${sq})$, $(${X} + ${sq})(${X} - ${sq}) = ${W}^{${p}}$. A prime ideal dividing both factors would contain $2${sq}$ and $${W}$, which step 1 excludes; so the ideal $(${X} + ${sq})$ is the ${pw(p)} of an ideal. The class number of $\\mathbb{Q}(${sq})$ is $h = ${r.h}$ (the Analyzer counted the reduced forms of discriminant $${r.disc}$), which $${p}$ does not divide, so that ideal is principal. The units of $\\mathcal{O}$ are ${D === '3' ? 'the sixth roots of unity' : D === '1' ? '$\\pm 1, \\pm i$' : '$\\pm 1$'}, all of them ${pw(p)}s. Hence $${X} + ${sq} = \\alpha^{${p}}$ with $\\alpha \\in \\mathcal{O}$.`);
  const caseText = c => { const lhs = `${G} = ${c.rhs}`; return `$${lhs}$: ${c.roots.length ? `$a = ${c.roots.join(', ')}$` + (c.pts.length ? `, giving ${c.pts.map(t => `$(${X}, ${W}) = (${t.x}, ${t.Y})$`).join(', ')}` : '') : 'no integer root'}`; };
  const full = r.cases.filter(c => c.R === '1'), hf = r.cases.filter(c => c.R !== '1');
  const Gab = `\\sum_{k} \\tbinom{${p}}{2k+1} (-${D})^k a^{${p - 1}-2k} b^{2k}`;
  if (!r.half) s.push(`**3. Comparing coefficients.** Here $\\mathcal{O} = \\mathbb{Z}[${sq}]$, so $\\alpha = a + b${sq}$ with integers $a, b$. The coefficient of $${sq}$ in $\\alpha^{${p}}$ is $b \\cdot ${Gab}$, and it must equal $1$. So $b = \\pm 1$, and $a$ is an integer root of $${G} = \\pm 1$.`);
  else s.push(`**3. Comparing coefficients.** Since $${D} \\equiv 3 \\pmod 4$, $\\mathcal{O} = \\mathbb{Z}[(1 + ${sq})/2]$ and $\\alpha = (a + b${sq})/2$ with integers $a \\equiv b \\pmod 2$. Comparing the coefficients of $${sq}$ in $2^{${p}}(${X} + ${sq}) = (a + b${sq})^{${p}}$ gives $2^{${p}} = b \\cdot ${Gab}$. If $a$ and $b$ are odd, then $b$ is an odd divisor of $2^{${p}}$, so $b = \\pm 1$ and $a$ is an odd root of $${G} = \\pm ${hf[0].R}$. If they are even, halve them: $\\alpha = a + b${sq}$ and the coefficient is $1$, so $b = \\pm 1$ and $a$ is a root of $${G} = \\pm 1$.`);
  s.push(`**4. The integer roots**, found exactly (the real roots are isolated between consecutive integers): ${full.concat(hf).map(caseText).join('; ')}${r.half ? ' (odd roots only where the right side is $\\pm ' + hf[0].R + '$)' : ''}.`);
  const sols = r.sols, dropped = r.dropped || [];
  if (q > 1) s.push(`**5. Back to the original unknown.** $W = ${Y}^{${q}}$ must be ${q === 2 ? 'a square' : q === 3 ? 'a cube' : `a ${pw(q)}`}: ${sols.concat(dropped).length ? sols.map(t => `$W$ gives $${Y} = ${t[1]}$ with $${X} = \\pm ${t[0]}$`).concat(dropped.map(t => `$W = ${t[1]}$ is not`)).join('; ') : 'there is no $W$ to test'}.`);
  s.push(sols.length ? `So the solutions are exactly ${sols.map(t => `$(${X}, ${Y}) = (\\pm ${t[0]}, ${t[1]})$`).join(' and ')}, each checked by substitution.` : `So there is no solution.`);
  return s.join('\n\n');
}
// x^2 + D = y^n with a fixed n >= 3. Proved here by descent where that applies (DE.lnDescent: even n, or squarefree
// D != 7 mod 8 and an odd prime p | n not dividing the class number); otherwise, for D <= 100, from the literature.
function lebesgueNagellSolver(P, C) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return;
  const ts = P.eqs[0].terms; if (ts.length !== 3) return;
  for (const [xi, yi] of [[0, 1], [1, 0]]) {
    const tx = ts.find(t => t.e[xi] === 2 && !t.e[yi]), ty = ts.find(t => t.e[yi] >= 3 && !t.e[xi]), t0 = ts.find(t => !t.e[xi] && !t.e[yi]);
    if (!tx || !ty || !t0 || (tx.c !== 1n && tx.c !== -1n) || ty.c !== -tx.c) continue;
    const n = ty.e[yi], D = t0.c * tx.c; if (D < 1n) continue;
    const desc = D > 1n ? DE.lnDescent(D, n) : null, proved = desc && desc.kind !== 'blocked';
    if (!proved && D > 100n) return;
    const pts = proved ? desc.sols.map(v => v.map(BigInt)) : D === 1n ? [[0n, 1n, BigInt(n)]] : DE.lnTable(D).filter(r => Number(r[2]) === n);
    if (proved && D <= 100n) { // the table must agree with the proof; if it ever does not, say nothing
      const a = pts.map(v => `${v[0]},${v[1]}`).sort().join(' '), b = DE.lnTable(D).filter(r => Number(r[2]) === n).map(v => `${v[0]},${v[1]}`).sort().join(' ');
      if (a !== b) { console.error('Lebesgue-Nagell: the descent and the table disagree', String(D), n, a, b); return; } }
    const sols = [];
    for (const [x, y] of pts) for (const sx of x ? [1n, -1n] : [1n]) for (const sy of n % 2 ? [1n] : [1n, -1n]) {
      const v = P.vars.map(() => '0'); v[xi] = String(sx * x); v[yi] = String(sy * y);
      if (DE.verify(P, rationalTuple(v)).ok && !sols.some(w => w.join() === v.join())) sols.push(v); }
    const X = DE.varTex(P.vars[xi]), Y = DE.varTex(P.vars[yi]);
    if (proved) {
      const also = D <= 100n ? `\n\nThe result agrees with the literature: ${lnCreditText(D, n)}.` : desc.kind === 'descent' ? '\n\nThe method is classical; Cohn (1993) used it to settle most $D \\le 100$.' : '';
      Object.assign(C, { final: true, noSearch: true, verdict: sols.length ? 'complete' : 'none', src: 'complete', solutions: sols, lnDescent: desc,
        vtext: sols.length ? `Exactly ${sols.length} solution${sols.length === 1 ? '' : 's'}.` : 'No solutions.', cert: lnDescentCert(desc, X, Y) + also, basis: 'verified', relies: [],
        basisHow: desc.kind === 'even' ? 'a difference of two squares' : 'descent in an imaginary quadratic field' });
      return;
    }
    const who = lnCredit(D, n).who;
    const blocked = desc && desc.kind === 'blocked' ? ` The descent in $\\mathbb{Q}(\\sqrt{-${D}})$ that the Analyzer carries out itself does not apply here: the class number is $${desc.h}$, divisible by $${desc.primes.join(', ')}$.` : '';
    const cert = D === 1n ? `This is $${X}^2 + 1 = ${Y}^{${n}}$. Lebesgue (1850) proved that $x^2 + 1 = y^n$ with $n \\ge 2$ has no solution with $x \\ne 0$: working in $\\mathbb{Z}[i]$, $x + i$ and $x - i$ are coprime, so $x + i$ is a unit times an $n$-th power, and comparing imaginary parts leaves only $x = 0$.` :
      `This is the Lebesgue–Nagell equation $${X}^2 + ${D} = ${Y}^{${n}}$. ${lnCreditText(D, n)}. The solutions with $n = ${n}$ are taken from that table, and each was checked by substitution.${blocked}`;
    Object.assign(C, { final: true, noSearch: true, verdict: sols.length ? 'complete' : 'none', src: 'complete', solutions: sols,
      vtext: sols.length ? `Exactly ${sols.length} solution${sols.length === 1 ? '' : 's'}, by ${who}.` : `No solutions, by ${who}.`, cert, basis: 'cited',
      relies: D === 1n ? ['Lebesgue (1850): $x^2 + 1 = y^n$ has no solution with $x \\ne 0$'] : lnRelies(D, n) });
    return;
  }
}
// a/(b+c) + b/(c+a) + c/(a+b) = N: the elliptic curve E_N settles it (Mordell-Weil data precomputed with Sage for N <= 200)
const subDigits = n => String(n).replace(/\d/g, d => '₀₁₂₃₄₅₆₇₈₉'[d]);
function bmRow(N) { return BREMNER && BREMNER.find(r => r.N === Number(N)); }
function bremnerSolver(P, C) {
  const f = S.cls.fam.find(x => x.id === 'bremnermacleod'); if (!f || (P.domain !== 'Z' && P.domain !== 'Q')) return;
  const N = Number(f.data.N), row = bmRow(N); if (!row || row.gens.length < row.rank) return; // no generator known yet: leave it open
  const cons = S.cons, Qd = P.domain === 'Q', sign = cons.positive || cons.nonneg, anyCons = Object.values(cons).some(Boolean);
  // rank > 0 without a sign condition: plain Z is handled below; with other constraints, or over Q, the general cubic route answers
  if (row.rank > 0 && !sign && (anyCons || Qd)) return;
  if (row.rank > 0 && N === 2) return; // never: E_2 has rank 0. (N = 2 is the only N with a zero or a repeated coordinate.)
  f.status = 'theorem'; f.settles = true;
  const used = f.data.vars || [0, 1, 2];
  const toVals = tr => { const v = new Array(P.vars.length).fill('0'); used.forEach((i, j) => { v[i] = String(tr[j]); }); return v; };
  const okV = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
  const { cv, pts } = DE.bmTorsion(N, row);
  const torsTriples = pts.map(p => DE.bmTriple(cv, p)).filter(Boolean);
  const egg = row.gens.some(g => DE.bmOnEgg(g[0])) || (row.torsion || []).some(t => DE.bmOnEgg(t[0]));
  const E = `E_{${N}}: y^2 = x^3 + ${row.a2}x^2 + ${row.a4}x`;
  // how the rank was proved (rankProof, written by certs/bremner/certify.py) is kept apart from the old flag `proved`,
  // which cannot say whether mwrank or PARI gave the proof
  const rp = row.rankProof && row.rankProof.lower === row.rank && row.rankProof.upper === row.rank ? row.rankProof.method : null;
  const rankWhy = rp === 'descent' ? 'proved by 2-isogeny descent' : rp === 'lvalue' ? `proved: $L(E_{${N}}, 1) \\ne 0$ by a certified computation, so the rank is 0 by Kolyvagin's theorem`
    : rp === 'pari-ellrank' ? "proved by 2-descent: the lower and upper bounds of PARI's ellrank agree" : row.proved === true ? 'proved by 2-descent' : 'proved: ' + String(row.proved);
  const satWhy = row.rank && row.saturation && row.saturation.status === 'proved' ? `The generator${row.rank > 1 ? 's generate' : ' generates'} $E_{${N}}(\\mathbb{Q})$ modulo torsion: ${row.saturation.indexBound <= 1 ? 'a height bound shows the index is 1' : `a height bound shows the index is at most ${row.saturation.indexBound}, and reduction modulo good primes rules out the prime${row.saturation.primes.length > 1 ? 's' : ''} $${row.saturation.primes.join(', ')}$`}.` : '';
  S.bm = { N, row, E, egg, rankWhy, satWhy, used, extra: [], certd: !!(row.smallest && row.cert) };
  // The poles of the map to E_N are the triples where a denominator vanishes. The fraction form excludes them; when the cleared cubic
  // was typed they (and the zero triple) can be solutions, so they are checked one by one. Up to scaling they have entries in {-1, 0, 1}.
  const poles = []; let zeroOK = false;
  for (const a of [1, 0, -1]) for (const b of [1, 0, -1]) for (const c of [1, 0, -1]) { if (a + b && b + c && a + c) continue;
    const v = toVals([a, b, c]); if (!okV(v)) continue; if (!a && !b && !c) zeroOK = true; else poles.push(v); }
  const negV = v => v.map(x => x === '0' ? '0' : x[0] === '-' ? x.slice(1) : '-' + x);
  const upToSign = L => { const out = []; for (const v of L) if (!out.some(w => w.join() === v.join() || w.join() === negV(v).join())) out.push(v); return out; };
  const signed = L => { const out = []; for (const v of L) for (const w of [v, negV(v)]) if (okV(w) && !out.some(u => u.join() === w.join())) out.push(w); return out; };
  const consWords = [cons.positive ? 'positive' : cons.nonneg ? 'nonnegative' : '', cons.nonzero && !cons.positive ? 'nonzero' : '', cons.distinct ? 'distinct' : '', cons.primitive && !Qd ? 'with gcd 1' : ''].filter(Boolean);
  const kind = cons.positive ? 'positive ' : cons.nonneg ? 'nonnegative ' : '';
  // why a zero coordinate is impossible (used under "nonnegative"): c = 0 leaves a^2 - N ab + b^2 = 0
  const noZero = `A solution with a zero coordinate, say $c = 0$, would need $a^2 - ${N}ab + b^2 = 0$, which has no rational solution with $ab \\ne 0$ because $${N}^2 - 4 = ${N * N - 4}$ is not a square`;
  if (row.rank === 0) { // finitely many rational points: list them all, then apply the constraints to each
    const all = signed([...torsTriples.map(toVals), ...poles]); if (zeroOK) all.push(toVals([0, 0, 0]));
    const base = `$${E}$ has rank 0 (${rankWhy}), so its only rational points are the ${row.torsion_order} torsion points; each was mapped back and checked${consWords.length ? ' against the constraints' : ''}.`;
    if (!all.length) {
      Object.assign(C, { final: true, noSearch: true, verdict: 'none', solutions: [],
        vtext: `No ${kind}solutions${consWords.filter(w => w + ' ' !== kind).length ? ' meeting the constraints' : ''}: the elliptic curve E${subDigits(N)} has rank 0, and none of its ${row.torsion_order} torsion points gives one.`, cert: base });
      return; }
    const finite = cons.primitive && !Qd; // gcd 1 over Z: no scaling left
    const reps = finite ? all : sign ? all : upToSign(all);
    const tSet = Qd ? (sign ? 'every positive rational $t$' : 'every rational $t \\ne 0$') : (sign ? 'every integer $t \\ge 1$' : 'every integer $t \\ne 0$');
    const nonzeroReps = reps.filter(v => v.some(x => x !== '0'));
    if (finite || !nonzeroReps.length) {
      Object.assign(C, { final: true, noSearch: true, verdict: 'complete', src: 'complete', solutions: reps,
        vtext: `Exactly ${reps.length} ${kind}solution${reps.length === 1 ? '' : 's'}: the elliptic curve E${subDigits(N)} has rank 0.`, cert: base });
      return; }
    Object.assign(C, { final: true, noSearch: true, verdict: 'infinite', order: 'sample', src: 'complete', solutions: reps,
      param: [`P:$E_{${N}}$ has rank 0, so its only rational points are the ${row.torsion_order} torsion points. The equation is homogeneous, so the ${kind}solutions${consWords.filter(w => w + ' ' !== kind).length ? ' meeting the constraints' : ''} are the multiples $t\\cdot(a, b, c)$, for ${tSet}, of`, ...nonzeroReps.map(v => '(' + v.join(', ') + ')'), ...(zeroOK ? ['P:together with $(0, 0, 0)$.'] : [])],
      vtext: `Infinitely many ${kind}solutions, all multiples of ${nonzeroReps.length === 1 ? 'one' : nonzeroReps.length} ${Qd ? 'of them' : `primitive one${nonzeroReps.length === 1 ? '' : 's'}`}: the curve has rank 0.`, cert: base });
    return;
  }
  if (!sign) { // all integers, no constraints (the equation is homogeneous: solutions are multiples of primitive ones)
    Object.assign(C, { verdict: 'infinite', order: 'sample', familyOnly: true, vtext: `Infinitely many solutions: the elliptic curve E${subDigits(N)} has rank ${row.rank}, and every rational point away from the poles gives one.`, cert: '' });
    return;
  }
  // rank > 0 with a sign condition. Here N != 2, so no solution off the poles has a zero coordinate: nonnegative ones are positive
  // (poles have two entries of opposite sign, or are the zero triple). Positive solutions are distinct for N != 2 as well, and scale freely.
  const zeroNote = cons.nonneg ? ` ${noZero}; two zero coordinates make a denominator vanish${zeroOK ? ', which leaves only $(0, 0, 0)$' : ''}. So every nonnegative solution${zeroOK ? ' other than $(0, 0, 0)$' : ''} is positive.` : '';
  const extra = zeroOK ? [toVals([0, 0, 0])] : []; S.bm.extra = extra; S.bm.zeroNote = zeroNote;
  if (!egg) {
    const why = `no rational point of the elliptic curve E${subDigits(N)} lies on its bounded real component (the "egg"), where the positive solutions live`;
    Object.assign(C, { final: true, noSearch: true, verdict: extra.length ? 'complete' : 'none', solutions: extra, ...(extra.length ? { src: 'complete' } : {}),
      vtext: extra.length ? `Exactly one nonnegative solution, (0, 0, 0): ${why}.` : `No ${kind}solutions: ${why}.`,
      cert: `$${E}$ has rank ${row.rank} (${rankWhy}). The egg is the part with $x < 0$; lying on it is a homomorphism $E(\\mathbb{Q}) \\to \\mathbb{Z}/2$, and no generator or torsion point lies on it.${satWhy ? ' ' + satWhy : ''}${zeroNote}` });
    return;
  }
  const sm = row.smallest; if (!sm || !sm.k) return;
  const kTex = (sm.k.length === 1 ? `${sm.k[0] === 1 ? '' : sm.k[0]}P` : sm.k.map((k, i) => `${k === 1 ? '' : k === -1 ? '-' : k}P_{${i + 1}}`).join(' + ').replace(/\+ -/g, '- ')) + (sm.T ? ' + T' : '');
  const exactD = Array.isArray(sm.digits) ? Math.max(...sm.digits) : typeof sm.digits === 'number' ? sm.digits : sm.digitsLit || null;
  const digits = exactD || Math.round(sm.hhat * 0.6512), about = exactD ? '' : 'about ';
  S.bm.kTex = kTex; S.bm.digits = digits; S.bm.sm = sm;
  const also = [cons.nonneg ? `Every nonnegative solution${zeroOK ? ' other than (0, 0, 0)' : ''} is positive. ` : '', Qd ? 'Every positive rational solution is a positive rational multiple of a primitive positive integer one (so there is no smallest rational solution). ' : ''].join('');
  // "smallest" always means: the least largest entry, reorderings counted once. It is claimed only with a certificate
  // bound to this row (S.bm.certd); without one the listed point is a candidate.
  const from = `it comes from ${kTex.replace(/_\{(\d+)\}/g, (m, d) => subDigits(d))} on the elliptic curve E${subDigits(N)}`;
  const small = S.bm.certd ? `The ${Qd ? 'smallest primitive integer representative' : 'smallest one'} (least largest entry, up to reordering) has ${about}${digits.toLocaleString('en-US')} digits; ${from}.`
    : `A ${Qd ? 'primitive integer representative' : 'positive solution'} with ${about}${digits.toLocaleString('en-US')} digits is known (a candidate for the smallest, not certified); ${from}.`;
  Object.assign(C, { final: true, noSearch: true, verdict: 'infinite', order: 'sample', familyOnly: true, solutions: extra.slice(),
    vtext: `Infinitely many ${kind}solutions. ${also}${small}`, cert: '' });
  S.bm.about = about;
  if (digits <= 6000) S.bmJob = sm;
}
// after eliminating linear unknowns, one equation in two unknowns may be left: hand it to the binary quadratic solver, then lift back
function setupReduction(P, L, C) {
  if (P.domain !== 'Z' || !L.d.every(x => x === 1n) || L.kern || L.residual.length !== 1 || S.cons.distinct || S.cons.primitive) return;
  const signOnly = Object.values(S.cons).some(Boolean);
  const V0 = P.vars.map(DE.varTex); const usedR = L.free.filter(i => L.residual[0].some(t => t.e[i]));
  if (usedR.length === 1 && signOnly) return;
  if (usedR.length === 1) { // the leftover equation involves one unknown: its integer roots, the other free unknowns arbitrary
    const i = usedR[0], c = []; for (const t of L.residual[0]) c[t.e[i]] = (c[t.e[i]] || 0n) + t.c; for (let k = 0; k < c.length; k++) c[k] = c[k] || 0n;
    const rr = DE.uRatRoots(c); if (!rr) return; const roots = rr.filter(r => r.d === 1n).map(r => r.n);
    const others = L.free.filter(j => j !== i);
    const elimTex = L.pure.map((p, j) => `${V0[p]} = ${L.ell[j].num.length ? DE.termsTex(L.ell[j].num, P.vars) : '0'}`).join(',\\ ');
    const pre = `$${L.pure.map(p => V0[p]).join(', ')}$ occur${L.pure.length === 1 ? 's' : ''} only linearly: $${elimTex}$. Substituting leaves $${DE.termsTex(L.residual[0], P.vars)} = 0$, which involves only $${V0[i]}$`;
    if (!roots.length) { Object.assign(C, { final: true, noSearch: true, verdict: 'none', cert: `${pre}, and it has no integer root.` }); return; }
    const sols = []; for (const r0 of roots) for (const t of [0n, 1n, -1n, 2n, -2n]) { const fv = L.free.map(j => j === i ? r0 : others.length ? t : 0n); const v = L.at(fv, []).map(DE.rstr); if (!sols.some(w => w.join() === v.join())) sols.push(v); }
    const fam = roots.map(r0 => { const x = P.vars.map(() => 0n); const sub = L.pure.map((p, j) => { const ts = L.ell[j].num.map(t => { const e = t.e.slice(); let c2 = t.c; if (e[i]) { c2 *= r0 ** BigInt(e[i]); e[i] = 0; } return { c: c2, e }; }); const M = new Map(); for (const t of ts) { const k = t.e.join('.'); M.set(k, (M.get(k) || 0n) + t.c); } const tt = [...M].filter(([, v]) => v).map(([k, v]) => ({ c: v, e: k.split('.').map(Number) })); return `${V0[p]} = ${tt.length ? DE.termsTex(tt, P.vars) : '0'}`; });
      return `${V0[i]} = ${r0},\\ ${sub.join(',\\ ')}`; });
    Object.assign(C, { final: true, noSearch: true, verdict: others.length ? 'infinite' : 'complete', order: 'sample', src: 'complete', solutions: sols.filter(v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } }),
      param: [`P:${pre}, with integer root${roots.length === 1 ? '' : 's'} ${roots.map(r0 => '$' + r0 + '$').join(' and ')}. ${others.length ? `So the solutions are, for every $${others.map(j => V0[j]).join(', ')} \\in \\mathbb{Z}$:` : 'So the solutions are:'}`, ...fam],
      vtext: others.length ? `Infinitely many solutions, in ${roots.length} famil${roots.length === 1 ? 'y' : 'ies'}; the general solution is below.` : undefined,
      cert: `${pre}; its integer roots are ${roots.join(', ')} (rational root theorem). Every solution arises exactly once.` });
    return;
  }
  if (usedR.length !== 2 || L.free.length !== 2) return;
  const eqText = DE.termsText(L.residual[0], P.vars).replace(/\*\*/g, '^') + ' = 0';
  const P2 = DE.buildProblem([eqText], { domain: 'Z' }); if (!P2.ok) return;
  const bq = DE.classify(P2).fam.find(f => f.id === 'binquad'); if (!bq) return;
  const V = P.vars.map(DE.varTex);
  const lift = v2 => { const fv = L.free.map(i => BigInt(v2[P2.vars.indexOf(P.vars[i])])); return L.at(fv, []).map(DE.rstr); };
  const elimTex = L.pure.map((i, j) => { const e = L.ell[j]; return `${V[i]} = ${e.num.length ? DE.termsTex(e.num, P.vars) : '0'}`; }).join(',\\ ');
  S.sub = { P: P2, lift, elimTex, pre: `$${L.pure.map(i => V[i]).join(', ')}$ occur${L.pure.length === 1 ? 's' : ''} only linearly${L.pure.length === 1 ? '' : ', with a unimodular coefficient matrix'}: $${elimTex}$. Substituting leaves one equation in $${L.free.map(i => V[i]).join(', ')}$:`, reducedTex: DE.eqTex(P2.eqs[0], P2.vars) };
  S.bqPending = bq.data;
}
/* Exactly which integer values of a one-parameter family's parameter meet the constraints.
   coords: each coordinate as { num: BigInt[] (coefficients, low degree first), den: BigInt }; member(t) decides one value.
   Beyond the Cauchy bound B of every coordinate (and difference, for Distinct) no sign changes and no zeros occur, and
   membership is periodic modulo M = lcm(D, N), where N is a nonzero resultant of two numerators (the gcd of the
   coordinates divides it). So checking |t| <= B + M directly settles every t. Returns null when out of reach. */
function consSetUni(coords, member, D = 1n) {
  const babs = a => a < 0n ? -a : a, gcd = (a, b) => { a = babs(a); b = babs(b); while (b) [a, b] = [b, a % b]; return a; };
  const trim = c => { c = c.slice(); while (c.length && !c[c.length - 1]) c.pop(); return c; };
  const cauchy = c => { c = trim(c); if (c.length < 2) return 0n; const lc = babs(c[c.length - 1]); let m = 0n; for (let k = 0; k < c.length - 1; k++) { const q = (babs(c[k]) + lc - 1n) / lc; if (q > m) m = q; } return m + 1n; };
  const polys = coords.map(c => trim(c.num));
  if (S.cons.distinct) for (let i = 0; i < coords.length; i++) for (let j = i + 1; j < coords.length; j++) { const a = coords[i], b = coords[j], L = Math.max(a.num.length, b.num.length);
    polys.push(trim([...Array(L).keys()].map(k => (a.num[k] || 0n) * b.den - (b.num[k] || 0n) * a.den))); }
  let B = 0n; for (const c of polys) { const b = cauchy(c); if (b > B) B = b; }
  let M = D;
  if (S.cons.primitive) { let N = 0n;
    for (let i = 0; i < polys.length && i < coords.length; i++) for (let j = i + 1; j < coords.length; j++) { const r = babs(DE.upResultant(polys[i], polys[j])); if (r && (!N || r < N)) N = r; }
    for (const c of polys.slice(0, coords.length)) if (c.length === 1 && (!N || babs(c[0]) < N)) N = babs(c[0]);
    if (!N) return null; M = M / gcd(M, N) * N; }
  if (B > 3000n || M > 3000n) return null;
  const b = Number(B), m = Number(M), mod = t => ((t % m) + m) % m, memo = new Map();
  const f = t => { if (!memo.has(t)) { let ok = false; try { ok = !!member(BigInt(t)); } catch (e) { ok = false; } memo.set(t, ok); } return memo.get(t); };
  const Cp = new Set(), Cn = new Set();
  for (let t = b + 1; t <= b + m; t++) if (f(t)) Cp.add(mod(t));
  for (let t = -b - m; t < -b; t++) if (f(t)) Cn.add(mod(t));
  let zp = b + 1; while (zp - 1 >= -b - 1 && f(zp - 1) === Cp.has(mod(zp - 1))) zp--;
  let zn = -b - 1; while (zn + 1 <= b + 1 && f(zn + 1) === Cn.has(mod(zn + 1))) zn++;
  zn = Math.min(zn, zp - 1);
  const mid = []; for (let t = zn + 1; t < zp; t++) if (f(t)) mid.push(t);
  // the smallest period of a residue set
  const per = C => { for (let d = 1; d <= m; d++) { if (m % d) continue; let ok = true; for (let r = 0; r < m && ok; r++) if (C.has(r) !== C.has(r % d)) ok = false; if (ok) return { d, cls: [...Array(d).keys()].filter(r => C.has(r)) }; } return { d: m, cls: [...C].sort((x, y) => x - y) }; };
  const same = Cp.size === Cn.size && [...Cp].every(r => Cn.has(r));
  const out = { pos: Cp.size ? Object.assign(per(Cp), { from: (() => { let t = zp; while (!f(t)) t++; return t; })() }) : null,
    neg: Cn.size ? Object.assign(per(Cn), { to: (() => { let t = zn; while (!f(t)) t--; return t; })() }) : null, mid, B: b, M: m, same };
  if (same && Cp.size) { // one pattern on both sides: list the exceptions instead
    const exc = [], ext = []; for (let t = -b - m; t <= b + m; t++) { const want = Cp.has(mod(t)); if (want && !f(t)) exc.push(t); if (!want && f(t)) ext.push(t); }
    if (exc.length + ext.length <= 12) Object.assign(out, { all: per(Cp), exc, ext }); }
  if (mid.length > 12 && !out.all) return null;
  out.empty = !Cp.size && !Cn.size && !mid.length; out.finite = !Cp.size && !Cn.size;
  return out;
}
// "every odd integer $t \ge 3$, or $t = 0$": the set consSetUni found, in words
function consSetTex(R, t) {
  const listT = a => a.map(String).join(', ');
  const cls = (p, sign) => p.d === 1 ? 'every integer' : p.d === 2 ? (p.cls[0] === 1 ? 'every odd integer' : 'every even integer') : 'every integer';
  const congr = p => p.d <= 2 ? '' : ` with $${t} \\equiv ${listT(p.cls)} \\pmod{${p.d}}$`;
  if (R.all) { const p = R.all; let s = `${cls(p)} $${t}$${congr(p)}`;
    if (R.exc.length) s += ` except $${t} = ${listT(R.exc)}$`; if (R.ext.length) s += `, and also $${t} = ${listT(R.ext)}$`; return s; }
  const parts = [];
  if (R.pos) parts.push(`${cls(R.pos)} $${t} \\ge ${R.pos.from}$${congr(R.pos)}`);
  if (R.neg) parts.push(`${cls(R.neg)} $${t} \\le ${R.neg.to}$${congr(R.neg)}`);
  if (R.mid.length) parts.push(`$${t} = ${listT(R.mid)}$`);
  return parts.join(', or ');
}
const consSetWhy = (R, t) => `beyond $|${t}| > ${R.B}$ (a Cauchy bound for every coordinate${S.cons.distinct ? ' and every difference of two' : ''}) no coordinate changes sign or vanishes${S.cons.primitive || R.M > 1 ? `, and membership repeats with period ${R.M}${S.cons.primitive ? ' (the gcd of the coordinates divides a resultant of two of them, so it depends only on the residue)' : ''}` : ''}; every $${t}$ with $|${t}| \\le ${R.B + R.M}$ was checked directly.`;
// variables that occur only linearly (with constant coefficients) are eliminated exactly: a complete parametrization
function linElimSolver(P, C) {
  const L = DE.linearElim(P); if (!L || L.tooMany) return;
  if (L.reduced) { setupReduction(P, L, C); return; }
  const V = P.vars.map(DE.varTex), F = L.free.map(i => V[i]), Lv = L.pure.map(i => V[i]);
  const list = xs => xs.length === 1 ? '$' + xs[0] + '$' : xs.slice(0, -1).map(x => '$' + x + '$').join(', ') + ' and $' + xs[xs.length - 1] + '$';
  // a variable fixed at +-1 makes gcd = 1 automatic: that constraint then removes nothing and the parametrization stays complete
  const unitJ = P.domain === 'Z' ? L.pure.findIndex((i, j) => { const e = L.ell[j]; return e.den === 1n && !(e.t || []).some(c => c) && e.num.length === 1 && e.num[0].e.every(x => !x) && (e.num[0].c === 1n || e.num[0].c === -1n); }) : -1;
  const autoPrim = S.cons.primitive && unitJ >= 0;
  const anyCons = Object.entries(S.cons).some(([k, v]) => v && !(k === 'primitive' && autoPrim));
  const primNote = autoPrim ? ` Every solution has $${Lv[unitJ]} = ${L.ell[unitJ].num[0].c}$, so its gcd is $1$ automatically and the gcd $= 1$ constraint removes none of them.` : '';
  if (L.none) { Object.assign(C, { final: true, noSearch: true, verdict: 'none', cert: `The system is linear in ${list(Lv)}; eliminating ${Lv.length === 1 ? 'it' : 'them'} exactly (Smith normal form) leaves the condition that ${L.d.filter(x => x !== 1n).join(' and ')} divide${L.d.filter(x => x !== 1n).length === 1 ? 's' : ''} certain polynomials in ${list(F)}, and no residue class of ${list(F)} modulo ${L.D} satisfies it.` }); return; }
  const tNames = [...Array(L.kern).keys()].map(k => L.kern === 1 ? 't' : `t_{${k + 1}}`);
  const rowTex = j => { const e = L.ell[j]; let s = e.num.length ? DE.termsTex(e.num, P.vars) : '0'; if (e.den !== 1n) s = `\\tfrac{${s}}{${e.den}}`;
    e.t.forEach((c, k) => { if (!c) return; const a1 = c < 0n ? -c : c; s = (s === '0' ? (c < 0n ? '-' : '') : s + (c < 0n ? ' - ' : ' + ')) + (a1 === 1n ? '' : a1) + tNames[k]; }); return s; };
  const rows = L.pure.map((i, j) => `${V[i]} &= ${rowTex(j)}`);
  const dom = P.domain === 'Q' ? '\\mathbb{Q}' : '\\mathbb{Z}';
  const params = [...F, ...tNames];
  let cond = '';
  if (L.good && L.D > 1n) {
    const fmt = g => L.free.length === 1 ? String(g[0]) : '(' + g.join(', ') + ')';
    const cls = L.good.length <= 16 ? L.good.map(fmt).join(', ') : `${L.good.length} of the ${L.classes} classes`;
    cond = `${F.length === 1 ? '$' + F[0] + '$' : '$(' + F.join(', ') + ')$'} congruent modulo ${L.D} to ${L.good.length === 1 ? '' : 'one of '}${cls} (exactly the choices that make the fractions integers)`;
  }
  const param = [`\\begin{aligned}${rows.join('\\\\')}\\end{aligned}`, cond ? `P:for $${params.join(', ')} \\in ${dom}$ with ${cond}.` : `P:for every $${params.join(', ')} \\in ${dom}$.`];
  // sample solutions
  const sols = []; const seen = new Set(); const k = L.free.length;
  const fr = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5]; const tr = L.kern ? [0, 1, -1] : [0];
  outer: for (let s = 0; s < 400 && sols.length < 14; s++) {
    const fv = []; let q = s; for (let j = 0; j < k; j++) { fv.push(BigInt(fr[q % fr.length])); q = Math.floor(q / fr.length); } if (q > 0) break;
    for (const t of (L.kern === 0 ? [[]] : L.kern === 1 ? tr.map(x => [BigInt(x)]) : tr.flatMap(x => tr.map(y => [BigInt(x), BigInt(y), ...new Array(L.kern - 2).fill(0n)])))) {
      const v = L.at(fv, t); if (P.domain === 'Z' && v.some(x => x.d !== 1n)) continue; const key = v.map(DE.rstr).join(','); if (seen.has(key)) continue; seen.add(key);
      if (DE.verify(P, v).ok) sols.push(v.map(DE.rstr)); if (sols.length >= 14) break outer; } }
  const D1 = L.d.every(x => x === 1n);
  Object.assign(C, { final: !anyCons, noSearch: !anyCons, verdict: anyCons ? 'param' : 'infinite', order: 'sample', solutions: sols, src: 'complete', param,
    vtext: `Infinitely many solutions; the general solution is below${D1 || P.domain === 'Q' ? '' : ` (${L.good.length} residue class${L.good.length === 1 ? '' : 'es'} modulo ${L.D})`}.`,
    cert: `The system is linear in ${list(Lv)} with constant coefficients, so ${Lv.length === 1 ? 'it' : 'they'} can be eliminated exactly: with the Smith normal form $UAV = \\mathrm{diag}(${L.d.join(', ')})$ of the coefficient matrix, ${P.domain === 'Q' ? 'every rational choice of the other variables gives exactly one solution' + (L.kern ? ' for each value of the free parameters' : '') : D1 ? `the coefficient matrix is unimodular, so every integer choice of ${list(F)} gives exactly one integer solution` + (L.kern ? ' for each value of the free parameters' : '') : `a choice of ${list(F)} gives integer values exactly when it satisfies the congruences mod ${L.D}, found by checking all ${L.classes} residue classes`}. Every solution arises exactly once.${primNote}` });
  // one free variable under constraints: find exactly which of its values give solutions meeting them
  if (anyCons && P.domain === 'Z' && L.free.length === 1 && !L.kern) {
    const z = L.free[0], zT = V[z];
    const coords = P.vars.map((_, i) => { if (i === z) return { num: [0n, 1n], den: 1n }; const j = L.pure.indexOf(i), e = L.ell[j]; const c = [];
      for (const tm of e.num) { const k = tm.e[z] || 0; while (c.length <= k) c.push(0n); c[k] += tm.c; } return { num: c, den: e.den }; });
    const at = t => L.at([t], []), member = t => { const v = at(t); return v.every(x => x.d === 1n) && DE.verify(P, v).ok; };
    const R = consSetUni(coords, member, BigInt(L.D || 1n));
    if (R) { const why = ' With the constraints: ' + consSetWhy(R, zT);
      const pick = []; for (let k = 0; k < 400 && pick.length < 14; k++) { const t = BigInt(k % 2 ? (k + 1) / 2 : -k / 2); if (member(t)) pick.push(at(t).map(DE.rstr)); }
      const base = C.cert;
      if (R.empty) Object.assign(C, { final: true, noSearch: true, verdict: 'none', solutions: [], param: undefined, vtext: undefined, cert: base + why + ' No value of $' + zT + '$ meets them.' });
      else if (R.finite) Object.assign(C, { final: true, noSearch: true, verdict: 'complete', order: 'sample', solutions: R.mid.map(t => at(BigInt(t)).map(DE.rstr)), param: undefined, vtext: undefined, cert: base + why + ` Only $${zT} = ${R.mid.join(', ')}$ meet${R.mid.length === 1 ? 's' : ''} them.` });
      else Object.assign(C, { final: true, noSearch: true, verdict: 'infinite', solutions: pick, param: [param[0], `P:for ${consSetTex(R, zT)}, and no other values.`],
        vtext: `Infinitely many solutions meeting the constraints; the general solution is below, for ${consSetTex(R, zT)}.`, cert: base + why }); }
  }
}
// parametric identities: infinitely many solutions, with explicit families (not all of them)
function identityVerdict() {
  const P = S.P, ids = S.idents || []; if (!ids.length) return;
  const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
  if (S.cls.fam.some(f => f.id === 'eslp' && f.data && f.data.infinite)) return; // the equal-sums card already settles these
  // under constraints a family counts only if infinitely many of its members meet them (proved in the engine, along a ray)
  const ok = ids.filter(m => m.consInf !== false); if (!ok.length) return;
  const main = ok.find(m => !m.trivial) || ok[0]; const dom = P.domain === 'Q' ? 'rational' : 'integer';
  const anyCons = Object.values(S.cons).some(Boolean);
  Object.assign(C, { verdict: 'infinite', familyOnly: true, order: 'sample', solutions: [], vtext: `Infinitely many ${dom} solutions${anyCons ? ' meeting the constraints' : ''}: ${main.name.replace(/ \(\d{4}\).*$/, '')} gives a ${main.params.length === 1 ? 'one' : 'two'}-parameter family (see How it was obtained; not all solutions).`, cert: 'The identity card below gives the family and its proof.' + (anyCons && main.consWhy ? ` Under the constraints: ${main.consWhy}.` : '') });
}
// A self-contained Python script that computes the smallest positive solution of a/(b+c) + b/(a+c) + c/(a+b) = N, every digit
// Every check in it is an explicit `raise`: an `assert` disappears under `python3 -O`, and the script would still report success.
// The script rebuilds one point and checks its triple; it cannot show that the triple is the smallest (17P for N = 4 passes
// every check too), so its text points to the table certificate for that.
// (Alon, 2026-12-09: rather than hosting files of millions of digits). Plain Python; gmpy2 is used if present.
// Timed 2026-12-09: plain Python 15 s at 259,000 digits and quadratic beyond; with gmpy2 13 s at 1.6 million, 53 s at 5.2 million.
const BM_PY = String.raw`# @WHAT@ of a/(b+c) + b/(a+c) + c/(a+b) = @N@, every digit.
# Plain Python 3, nothing to install:  python3 @FILE@
# If the gmpy2 package is installed (pip install gmpy2) it is used, and the script runs much faster.
# @TIME@
#
# Clearing denominators gives a cubic curve, and the substitution of Bremner and Macleod turns it into the
# elliptic curve  E: y^2 = x^3 + @A2@x^2 + @A4@x.  A rational point (x, y) of E gives a solution by
#     a : b : c = (8(N+3) - x + y) : (8(N+3) - x - y) : (-8(N+3) - 2(N+2)x).
# The rational points of E are the sums @KSUM@ + (a torsion point), where @GENWORDS@.
# The point used here is @KP@ (Diophantine Analyzer, affinemess.com;
# A. Bremner and A. Macleod, An unusual cubic representation problem, Annales Math. Inform. 43 (2014) 29-41).
# This script adds the points up with exact fractions, reads off (a, b, c), and checks that the triple is positive,
# has no common factor, and satisfies the equation.
# @MINIMAL@
import sys, time
try: from gmpy2 import mpz as big, gcd     # optional, much faster
except ImportError:
    from math import gcd
    big = int
if hasattr(sys, 'set_int_max_str_digits'): sys.set_int_max_str_digits(0)   # allow printing very long integers

N = @N@
A2, A4 = big(@A2@), big(@A4@)                 # E: y^2 = x^3 + A2 x^2 + A4 x
GENERATORS = @GENS@   # the points P of infinite order, as (x, y)
MULTIPLES = @KS@      # how many times each generator is taken
TORSION = @TOR@       # the torsion point T that is added, or None

# A point is (xn, xd, yn, yd) for x = xn/xd, y = yn/yd in lowest terms; None is the point at infinity.
def frac(n, d):
    g = gcd(n, d)
    if d < 0: g = -g
    return n // g, d // g
def point(x, y):                                                     # coordinates are written as 'n' or 'n/d'
    xn, xd = (x.split('/') + ['1'])[:2]; yn, yd = (y.split('/') + ['1'])[:2]
    return (big(xn), big(xd), big(yn), big(yd))
def add(P, Q):
    if P is None: return Q
    if Q is None: return P
    x1n, x1d, y1n, y1d = P; x2n, x2d, y2n, y2d = Q
    if x1n == x2n and x1d == x2d:
        if y1n != y2n or y1n == 0: return None                      # P + (-P)
        # slope of the tangent: (3x^2 + 2 A2 x + A4) / (2y)
        ln, ld = frac((3 * x1n * x1n + 2 * A2 * x1n * x1d + A4 * x1d * x1d) * y1d, 2 * y1n * x1d * x1d)
    else:                                                           # slope of the chord
        ln, ld = frac((y2n * y1d - y1n * y2d) * x1d * x2d, (x2n * x1d - x1n * x2d) * y1d * y2d)
    # x3 = slope^2 - A2 - x1 - x2,   y3 = -(slope (x3 - x1) + y1)
    x3n, x3d = frac(ln * ln * x1d * x2d - (A2 * x1d * x2d + x1n * x2d + x2n * x1d) * ld * ld, ld * ld * x1d * x2d)
    y3n, y3d = frac(-(ln * (x3n * x1d - x1n * x3d) * y1d + y1n * ld * x3d * x1d), ld * x3d * x1d * y1d)
    return (x3n, x3d, y3n, y3d)
def multiple(P, k):                                                  # k P by doubling and adding
    if k < 0: P, k = (P[0], P[1], -P[2], P[3]), -k
    R = None
    for bit in bin(k)[2:]:
        R = add(R, R)
        if bit == '1': R = add(R, P)
    return R

def on_curve(P):                                                     # y^2 = x^3 + A2 x^2 + A4 x, with denominators cleared
    xn, xd, yn, yd = P
    return xd > 0 and yd > 0 and yn * yn * xd ** 3 == (xn ** 3 + A2 * xn * xn * xd + A4 * xn * xd * xd) * yd * yd
def fail(why): raise ArithmeticError(why)                            # a real error, also under python3 -O

# Check the input before using it.
if len(GENERATORS) != len(MULTIPLES) or not any(MULTIPLES): fail("one multiple is needed for each generator, not all zero")
points = [point(*g) for g in GENERATORS] + ([point(*TORSION)] if TORSION else [])
if not all(on_curve(P) for P in points): fail("a listed point is not on the curve")

t0 = time.time()
print(f"Adding up the point @KP@ on E: y^2 = x^3 + {A2}x^2 + {A4}x ...", flush=True)
Q = point(*TORSION) if TORSION else None
for g, k in zip(GENERATORS, MULTIPLES):
    if k: Q = add(Q, multiple(point(*g), k))
if Q is None: fail("the points add up to the point at infinity, which gives no solution")
if not on_curve(Q): fail("the sum is not on the curve")
xn, xd, yn, yd = Q
# a : b : c = (K - x + y) : (K - x - y) : (-K - 2(N+2)x) with K = 8(N+3); multiply through by xd * yd
K = 8 * (N + 3)
a = (K * xd - xn) * yd + yn * xd
b = (K * xd - xn) * yd - yn * xd
c = (-K * xd - 2 * (N + 2) * xn) * yd
g = gcd(gcd(a, b), c); a, b, c = a // g, b // g, c // g
if a < 0: a, b, c = -a, -b, -c
print(f"Done in {time.time() - t0:.1f} seconds. Checking the equation with exact integers ...", flush=True)
if min(a, b, c) <= 0: fail("the triple is not positive")
if gcd(gcd(a, b), c) != 1: fail("the triple has a common factor")
# a/(b+c) + b/(a+c) + c/(a+b) = N, multiplied by (a+b)(b+c)(c+a):
if a * (a + b) * (a + c) + b * (b + a) * (b + c) + c * (c + a) * (c + b) != N * (a + b) * (b + c) * (c + a): fail("the equation does not hold")
print(f"Checked: a/(b+c) + b/(a+c) + c/(a+b) = {N} exactly, and a, b, c are positive with no common factor.")
print("@MINIMALSHORT@")
digits = [str(v) for v in (a, b, c)]
for name, s in zip('abc', digits):
    print(f"{name} has {len(s):,} digits: {s if len(s) <= 100 else s[:30] + ' ... ' + s[-30:]}")
out = f"bremner-macleod-N{N}.txt"
with open(out, 'w') as f:
    f.write(f"# @WHAT@ of a/(b+c) + b/(a+c) + c/(a+b) = {N}\n")
    f.write("# Checked by the script that wrote this file: positive, no common factor, satisfies the equation.\n")
    f.write("# @MINIMALSHORT@\n\n")
    for name, s in zip('abc', digits): f.write(f"{name} = {s}\n\n")
print(f"Every digit is in the file {out}.")
`;
function bmPyTime(d) {
  const say = s => s < 5 ? 'a second or two' : s < 90 ? `about ${Math.round(s / 5) * 5 || 5} seconds` : s < 5400 ? `about ${Math.round(s / 60)} minutes` : s < 172800 ? `about ${Math.round(s / 3600)} hours` : `about ${Math.round(s / 86400)} days`;
  const plain = 15 * (d / 259000) ** 2, fast = 13 * (d / 1584000) ** 1.2;
  if (plain < 5) return 'It takes a second or two.';
  return `The numbers have about ${d.toLocaleString('en-US')} digits. Rough times: ${say(plain)} in plain Python${plain > 86400 ? ' (so install gmpy2)' : ''}, ${say(fast)} with gmpy2${d > 2e7 ? ' (an estimate, not timed; it also needs several GB of memory)' : ''}.`;
}
function bmPython(b) {
  const r = b.row, sm = b.sm, multi = r.gens.length > 1, q = p => `('${p[0]}', '${p[1]}')`;
  const kP = sm.k.map((k, i) => k ? `${k === 1 ? '' : k === -1 ? '-' : k}P${multi ? i + 1 : ''}` : '').filter(Boolean).join(' + ').replace(/\+ -/g, '- ') + (sm.T ? ' + T' : '');
  // what the script may claim: "smallest" only with a certificate bound to this row of the table
  const WHAT = b.certd ? 'The positive integer solution with the least largest entry (the smallest one; reorderings count once)' : 'A positive integer solution';
  const MINIMAL = b.certd ? `That this triple is the smallest is not checked here. It is proved by the certificate of the Analyzer's table\n# (a bound on the size of a solution in terms of the height of its point, and an exhaustive check below that bound):\n# ${REFS.bmcert.u}`
    : 'Whether this triple is the smallest positive solution is not checked here, and it is not certified: treat it as a candidate.';
  const MINIMALSHORT = b.certd ? `That it is the smallest is proved separately: ${REFS.bmcert.u}` : 'Whether it is the smallest positive solution is not certified.';
  const sub = { WHAT, MINIMAL, MINIMALSHORT, N: b.N, FILE: `bremner-macleod-N${b.N}.py`, A2: r.a2, A4: r.a4, KSUM: multi ? 'k1 P1 + k2 P2' : 'k P', TIME: bmPyTime(b.digits),
    GENWORDS: r.gens.map((g, i) => `P${multi ? i + 1 : ''} = (${g[0]}, ${g[1]})`).join(', '), KP: kP + (sm.T ? ` with T = (${sm.T[0]}, ${sm.T[1]})` : ''),
    GENS: '[' + r.gens.map(q).join(', ') + ']', KS: '[' + sm.k.join(', ') + ']', TOR: sm.T ? q(sm.T) : 'None' };
  return BM_PY.replace(/@([A-Z0-9]+)@/g, (m, k) => k in sub ? String(sub[k]) : m);
}
const bmPyBtn = b => b && b.sm && b.kTex ? fullBtn('bmpy', `bremner-macleod-N${b.N}.py`, () => bmPython(b), 'Python script (.py)') : '';
function bmFileLink(b) { // a link to the text file with every digit of the smallest positive solution, when the site hosts one
  const d = b && b.sm && Array.isArray(b.sm.digits) ? b.sm.digits : null; if (!BM_FILES || !d || b.exact) return '';
  const mx = Math.max(...d); if (mx < BM_FILE_LO || mx > BM_FILE_HI) return '';
  return `<a class="am-btn fullnum" href="${esc(BM_FILES)}N${b.N}.txt" download="bremner-macleod-N${b.N}.txt" target="_blank" rel="noopener" title="A text file with every digit; the numbers in it were checked by substitution">Full numbers (.txt, ${Math.round((d[0] + d[1] + d[2]) / 1024)} KB)</a>`;
}
// the line above the solution on the Solutions card. Over Q every positive multiple is a solution, so there the triple is named
// as what it is: the smallest primitive integer representative. Without a certificate nothing is called smallest.
function bmLead(b) {
  const Qd = S.P && S.P.domain === 'Q', also = Qd ? 'every reordering and every positive rational multiple is also a solution' : 'every reordering is also a solution';
  return b.certd ? `The ${Qd ? 'smallest primitive integer representative' : 'smallest positive solution'}, from $${b.kTex}$: its largest entry is the least possible (${also})`
    : `A ${Qd ? 'primitive integer representative' : 'positive solution'}, from $${b.kTex}$; a candidate for the smallest, not certified (${also})`;
}
function bmCard() {
  const b = S.bm; if (!b) return ''; const r = b.row;
  const pt = (p, i) => { const [x, y] = p; const short = s => s.length > 40 ? s.slice(0, 18) + '…' + s.slice(-12) + ` (${s.length} chars)` : s; return `$P${r.gens.length > 1 ? `_{${i + 1}}` : ''} = (${short(x)},\\ ${short(y)})$`; };
  const lines = [`<p>Clearing denominators gives a cubic curve; the substitution of Bremner–Macleod turns it into $${b.E}$, with the inverse map $a : b : c = \\bigl(8(N+3) - x + y\\bigr) : \\bigl(8(N+3) - x - y\\bigr) : \\bigl(-8(N+3) - 2(N+2)x\\bigr)$.</p>`,
    `<p>Rank ${r.rank} (${b.rankWhy}); torsion of order ${r.torsion_order}${r.rank ? `; generator${r.gens.length > 1 ? 's' : ''} ${r.gens.map(pt).join(', ')}` : ''}.${b.satWhy ? ' ' + b.satWhy : ''}</p>`];
  // Alon, 2026-12-10: the verdict stays "Proven by the Analyzer"; the card says that the curve's data is a precomputed table
  lines.push(`<p>The rank${r.rank ? `, the generator${r.gens.length > 1 ? 's' : ''}` : ''} and the torsion${r.smallest ? (r.cert ? ', and the point that gives the smallest solution,' : ', and the listed point,') : ''} are not computed on the spot: they come from a table that the Analyzer precomputed for these equations, $1 \\le N \\le ${BREMNER.length}$ (with Sage and PARI)${r.rankProof ? ', and the certificate in the last reference rechecks the table' : ''}.</p>`);
  if (r.rank) lines.push(`<p>The real points form two components; the positive solutions lie on the bounded one (the "egg", $x < 0$). ${b.egg ? 'Some rational point lies on it, so rational points are dense in it and there are infinitely many positive solutions.' : 'No rational point lies on it, so there are no positive solutions.'}</p>`);
  if (r.rank && b.zeroNote) lines.push(`<p>${b.zeroNote.trim()}</p>`);
  if (b.sm && b.kTex) {
    const sm = b.sm; let tail = '';
    if (b.exact) tail = `<p>The Analyzer computed $${b.kTex}$ exactly and checked the resulting triple by substitution (${b.exact.map(s => s.length).join(', ')} digits).</p>`;
    else if (sm.digitsLit) tail = `<p>The size is the one in the corrected Table 2 of Bremner–Macleod (2025)${r.cert ? ', and the certificate confirms it without writing the numbers out' : ''}; the point is too large to write out here.</p>`;
    else if (sm.head) tail = `<p>Its coordinates, computed exactly with Sage when the table was built: ${sm.head.map((h, i) => `$${h}\\ldots${sm.tail[i]}$ (${sm.digits[i].toLocaleString('en-US')} digits)`).join(', ')}. ${bmFileLink(b) ? '@@BMFILE@@' : ''}</p>`;
    const ct = r.cert, Qd = S.P && S.P.domain === 'Q', hgt = sm.hhat.toFixed(1), n = x => Number(x).toLocaleString('en-US');
    const the = `$${b.kTex}$${sm.T ? ` with $T = (${sm.T[0]}, ${sm.T[1]})$` : ''} (height ${hgt})`;
    lines.push(`<p>Every rational point is $${r.rank === 1 ? 'kP' : 'k_1P_1 + k_2P_2'} + T$ with $T$ torsion, and the canonical height is ${r.rank === 1 ? '$\\hat h(kP + T) = k^2\\hat h(P)$' : 'a positive definite quadratic form in $(k_1, k_2)$'}. ` + (ct
      ? `**The smallest ${Qd ? 'primitive integer representative' : 'positive solution'}** comes from ${the}: among all positive integer solutions its largest entry is the least possible, and it is the only one with that largest entry, up to reordering. It has ${b.about || ''}${n(b.digits)} digits.${Qd ? ' (Over $\\mathbb{Q}$ every positive rational multiple of a solution is a solution, so there is no smallest rational one; each is a multiple of exactly one primitive positive integer triple.)' : ''}</p>`
      : `Scanning points in order of height, the first one that gives a positive triple is ${the}, with ${b.about || ''}${n(b.digits)} digits. It is a candidate for the smallest positive solution: there is no certificate for this row.</p>`));
    if (ct) lines.push(`<p>**Why it is the smallest.** The height only orders the search; a point of larger height can give a smaller triple${b.N === 34 ? ' (on this very curve, $1008P_1 + 917P_2 + T$ is higher than $1497P_1 - 604P_2$, yet its triple is smaller)' : ' (this happens on $E_{34}$)'}. The proof is a bound on size in terms of height: if a point $Q$ gives the primitive positive triple $(a, b, c)$, then $\\ln\\max(a, b, c)$ and $\\ln(a + b + c)$ both lie within explicit constants of $\\tfrac32\\hat h(Q)$. For this curve it follows that every positive point of height above $${hgt} + ${(Math.ceil((Number(ct.buffer) + 0.05) * 10) / 10).toFixed(1)}$ has a largest entry bigger than the sum $a + b + c$ of the triple above. Below that, each of the ${n(ct.vectors)} points $${r.rank === 1 ? 'kP' : 'k_1P_1 + k_2P_2'}$ (up to sign) of height at most $${hgt} + ${ct.window}$ was tested with $T = O$ and $T = (0, 0)$, in interval arithmetic (the sign and the other torsion points only reorder the triple): ${ct.orbits === 1 ? 'only this one gives a positive triple' : `${ct.orbits} give positive triples, and the other${ct.orbits > 2 ? 's have' : ' has'} a largest entry of ${ct.rivals.map(n).join(', ')} digits`}. So this triple also has the least sum and the fewest digits. The certificate is computed for the whole table and rechecked by a short Python program (see the last reference).</p>`);
    if (tail) lines.push(tail); lines.push(`<p>${b.exact || bmFileLink(b) ? 'To compute it yourself' : 'To get every digit'}, run this self-contained Python script: @@BMPY@@ ${bmPyTime(b.digits).replace(/^The numbers have[^.]*\. /, '')}</p>`);
  }
  return `<div class="card rich"><h4>The elliptic curve ${badge('complete', 'settled')}</h4>${lines.map(l => rich(l.replace(/^<p>|<\/p>$/g, ''))).join('').replace('@@BMFILE@@', bmFileLink(b)).replace('@@BMPY@@', bmPyBtn(b))}<ul class="refs"><li>${esc(REFS.bremnermacleod.c)} ${httpsLink(REFS.bremnermacleod.u)}</li><li>${esc(REFS.bmcorr.c)} ${httpsLink(REFS.bmcorr.u)}</li>${r.rankProof || r.cert ? `<li>${esc(REFS.bmcert.c)} ${httpsLink(REFS.bmcert.u)}</li>` : ''}</ul></div>`;
}
function idPointer(w = 'such') { // the equal-sums card names families; say where they are written out
  const ids = (S.idents || []).filter(m => !m.trivial); if (!ids.length) return '';
  return ` ${ids.length === 1 ? `One ${w} family` : ids.length === 2 ? `Two ${w} families` : `${ids.length} ${w} families`} (${ids.map(m => m.name.replace(/^The /, '').replace(/ \(\d{4}\).*$/, '')).join(', ')}) ${ids.length === 1 ? 'is' : 'are'} written out under How it was obtained, proved, and evaluated at several parameter values.`;
}
function instances(m) { // a few members of a family, each with its parameter values; every one re-verified by substitution
  if (!m.members.length) return '';
  const ed = eslpFam(); const V = S.P.vars.map(DE.varTex);
  const show = v => { if (ed) { try { return DE.eslpKey(ed, v) && eslpTex({ ek: DE.eslpKey(ed, v) }, ed.k); } catch (e) { /* fall through */ } } return `(${V.join(', ')}) = ${DE.solTex(v)}`; };
  const par = (pv, i) => pv ? `${m.params.length === 1 ? m.params[0] : '(' + m.params.join(', ') + ')'} = ${m.params.length === 1 ? pv[0] : '(' + pv.join(', ') + ')'}` : '';
  const cons = Object.keys(S.cons).filter(k => S.cons[k]); const hom = S.P.domain === 'Z' && ed;
  return `<p class="note">Instances${cons.length ? ' meeting the constraints' : ''}${hom ? ' (divided by the gcd of the values)' : ''}, each checked by exact substitution:</p><ul class="steps">${m.members.slice(0, 6).map((v, i) => `<li>${tex(show(v))}${m.memberParams && m.memberParams[i] ? ` <span class="note">at ${tex(par(m.memberParams[i], i))}</span>` : ''}</li>`).join('')}</ul>`;
}
function consNote(m) { // does the family say anything under the chosen constraints?
  if (!Object.values(S.cons).some(Boolean)) return '';
  if (m.consInf) return m.consWhy ? `<p class="note">${rich('With the constraints: ' + m.consWhy + '.')}</p>` : '';
  return `<p class="note">With the constraints, the Analyzer could not show that infinitely many members of this family qualify${m.members.length ? '' : ' (no member it tried does)'}, so the family does not settle the question here.</p>`;
}
function identityCard() {
  const ids = S.idents || []; if (!ids.length) return '';
  const V = S.P.vars.map(DE.varTex);
  const one = m => { const ps = m.params.join(', '); const dom = S.P.domain === 'Q' ? '\\mathbb{Q}' : '\\mathbb{Z}';
    const check = m.params.length === 1 ? `Proof: substituting gives a polynomial identity in ${m.params[0]} of degree at most ${m.deg}${m.dval ? ' (after clearing denominators)' : ''}; it was checked at ${m.checked} values of ${m.params[0]}, so it holds for all ${m.params[0]}.` : `Proof: substituting gives a polynomial in ${ps} of degree at most ${m.deg} in each; it was checked on a ${m.deg + 1} × ${m.deg + 1} grid, so it holds identically.`;
    return `<li><b>${mathText(m.name)}</b>${m.mu !== '1' ? ` (scaled by ${esc(m.mu)})` : ''}<div class="idcoords">${m.coordsTex.map((c, i) => `<div>${tex(V[i] + ' = ' + c)}</div>`).join('')}</div>${m.dval ? `<p class="note">with ${tex('d = ' + m.dval)}, for every ${tex(ps + ' \\in ' + dom)} away from the poles.</p>` : `<p class="note">for every ${tex(ps + ' \\in ' + dom)}${m.renamed ? ` (the parameters ${m.renamed.join(', ')} of the source are called ${m.params.join(', ')} here, to keep them apart from the unknowns)` : ''}.</p>`}<p>${proseHtml(m.text)}</p>${consNote(m)}${instances(m)}<p class="note">${esc(check)}</p>${m.refs.length ? `<ul class="refs">${m.refs.map(id => `<li>${mathText(REFS[id].c)} ${httpsLink(REFS[id].u)}</li>`).join('')}</ul>` : ''}</li>`; };
  return `<div class="card" data-x="identities"><h4>Polynomial identities ${badge('complete', ids.length === 1 ? '1 family' : ids.length + ' families')}</h4><p>Known parametric families of solutions, matched to this equation (up to renaming, signs${ids.some(m => m.mu !== '1') ? ' and scaling' : ''}):</p><ul class="idents">${ids.map(one).join('')}</ul></div>`;
}
// unit fractions: complete list in positive integers, or an infinite family with signs
function egyptSolver(P, C, r) {
  const V = P.vars.map(DE.varTex), n = P.vars.length; const show = (k, word) => `${k} ${word}${k === 1 ? '' : 's'}`;
  const sum = `${r.a.map((c, i) => `\\tfrac{${c}}{${V[i]}}`).join(' + ')} = ${r.q === 1n ? r.p : `\\tfrac{${r.p}}{${r.q}}`}`;
  if (r.infinite) { const f = r.infinite; const ai = r.a[f.i], aj = r.a[f.j]; const mem = t => { const v = new Array(n).fill(0n); v[f.i] = ai * t; v[f.j] = -aj * t; f.rest.forEach((k, m) => { v[k] = f.vals[m]; }); return v.map(String); };
    const sols = []; for (const t of [1n, -1n, 2n, -2n, 3n, -3n, 5n]) { const v = mem(t); try { if (DE.verify(P, rationalTuple(v)).ok) sols.push(v); } catch (e) { /* skip */ } }
    if (sols.length < 3) return;
    const famTex = '(' + P.vars.map((_, k) => k === f.i ? (ai === 1n ? 't' : ai + 't') : k === f.j ? (aj === 1n ? '-t' : '-' + aj + 't') : String(f.vals[f.rest.indexOf(k)])).join(',\\ ') + ')';
    Object.assign(C, { verdict: 'infinite', familyOnly: true, solutions: sols, order: 'sample', vtext: 'Infinitely many integer solutions (signs allowed); an explicit family is below.',
      param: [`P:Two terms cancel: $\\tfrac{${ai}}{${ai === 1n ? '' : ai}t} + \\tfrac{${aj}}{-${aj === 1n ? '' : aj}t} = 0$, so for every nonzero integer $t$:`, `${famTex}`, 'P:This is one family, not the general solution. Choose the positive constraint for the finite count.'],
      cert: 'Two of the terms cancel for every t, and the remaining terms already add up to the target.' });
    return;
  }
  if (r.signed && r.complete) { Object.assign(C, { final: true, verdict: r.sols.length ? 'complete' : 'none', solutions: r.sols.map(v => v.map(String)), cert: `Certificate: with two terms, $${sum}$ is equivalent to $(px - qa)(py - qb) = q^2ab$, so every solution comes from a divisor of $q^2ab$ (both signs); all were checked.` }); return; }
  if (!('count' in r)) return;
  const sols = r.sols.map(v => v.map(String));
  if (r.timeout) { Object.assign(C, { solutions: sols }); S.res.bqTimeout = r.greedy ? 'the exhaustive count (the solution shown comes from the greedy expansion)' : `the exhaustive count (${show(r.count, 'solution')} found so far)`; return; }
  const ordered = r.ordered, upTo = r.count;
  const extra = ['distinct', 'primitive'].filter(k => S.cons[k]); // the search counts positive solutions only; other constraints filter its list
  if (extra.length) {
    const okv = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
    if (r.capped || n > 7) { Object.assign(C, { solutions: sols.filter(okv) }); return; } // the list is cut short (or too many orders): no count under the constraints
    const perms = a => a.length <= 1 ? [a] : a.flatMap((x, i) => perms(a.slice(0, i).concat(a.slice(i + 1))).map(q => [x, ...q]));
    const seen = new Set(), kept = []; for (const v of sols) for (const q of perms(v)) { const k = q.join(','); if (!seen.has(k)) { seen.add(k); if (okv(q)) kept.push(q); } }
    Object.assign(C, { final: true, verdict: kept.length ? 'complete' : 'none', solutions: kept, src: 'complete', egypt: { ordered: kept.length, upTo: null, listed: kept.length },
      vtext: kept.length ? `Complete: ${kept.length.toLocaleString('en-US')} solution${kept.length === 1 ? '' : 's'} in positive integers that are ${extra.map(k => k === 'distinct' ? 'distinct' : 'coprime (gcd 1)').join(' and ')}.` : `No solutions in positive integers that are ${extra.map(k => k === 'distinct' ? 'distinct' : 'coprime (gcd 1)').join(' and ')}.`,
      cert: `Certificate: the exhaustive search below lists all ${ordered.toLocaleString('en-US')} positive solutions; the Analyzer kept the ${kept.length.toLocaleString('en-US')} that meet the constraints (each checked by substitution).` });
    return;
  }
  const cert = `Certificate: exhaustive search, ordered so each term is at least as large as the next among equal weights. The largest of the remaining $m$ terms is at least $1/m$ of what is left, which bounds its denominator from above, and the terms before it bound it from below; the last two terms come from the divisors of $q^2ab$ in $(px - qa)(py - qb) = q^2ab$. The search visited ${r.nodes.toLocaleString('en-US')} branches; the largest denominator is ${r.maxDen}.`;
  Object.assign(C, { final: true, verdict: upTo ? 'complete' : 'none', solutions: sols, src: 'complete', egypt: { ordered, upTo, listed: sols.length },
    vtext: upTo ? `Complete: ${ordered.toLocaleString('en-US')} solution${ordered === 1 ? '' : 's'} in positive integers (${upTo.toLocaleString('en-US')} up to order${r.capped ? `; the first ${sols.length.toLocaleString('en-US')} are listed` : ''}).` : 'No solutions in positive integers.', cert });
}
// a quadric surface over Z with an infinite plane slice: infinitely many solutions, with an explicit family (not all of them)
function qsurfSolver(P, C, fam) {
  const V = P.vars.map(DE.varTex), ok = v => { try { return DE.verify(P, rationalTuple(v.map(String))).ok; } catch (e) { return false; } };
  const far = [20, -20, 60, -60].some(k => ok(DE.qsFamilyAt(fam, k)));
  const members = []; for (let k = -8; k <= 8; k++) { const v = DE.qsFamilyAt(fam, k); if (ok(v)) members.push(v.map(String)); }
  const seen = new Set(); const sols = members.filter(v => { const k = v.join(); if (seen.has(k)) return false; seen.add(k); return true; });
  if (!sols.length) return;
  const nTex = (() => { let s = ''; fam.normal.forEach((c, i) => { if (!c) return; const a1 = c < 0n ? -c : c; s += (s ? (c < 0n ? ' - ' : ' + ') : (c < 0n ? '-' : '')) + (a1 === 1n ? '' : a1) + V[i]; }); return `${s} = ${fam.c}`; })();
  const pT = p => { const g0 = [p.c[0], p.c[1], p.c[2], p.dn].reduce((g, x) => DE.bgcd(g, x), 0n) || 1n; let [A, B, Cc] = p.c.map(x => x / g0), dn = p.dn / g0; if (dn < 0n) { A = -A; B = -B; Cc = -Cc; dn = -dn; }
    let s = ''; for (const [co, v] of [[A, 't^2'], [B, 't'], [Cc, '']]) { if (co === 0n) continue; const a1 = co < 0n ? -co : co; s += (s ? (co < 0n ? ' - ' : ' + ') : (co < 0n ? '-' : '')) + (a1 === 1n && v ? '' : a1) + v; } s = s || '0'; return dn === 1n ? s : `\\frac{${s}}{${dn}}`; };
  const param = [];
  if (fam.type === 'poly' || fam.type === 'plane') { const ps = DE.qsFamilyPolys(fam);
    // under constraints, say exactly which t give members that meet them
    const R = ps && Object.values(S.cons).some(Boolean) && P.domain === 'Z' ? consSetUni(ps.map(p => ({ num: [p.c[2], p.c[1], p.c[0]], den: p.dn })), t => ps.every(p => (p.c[0] * t * t + p.c[1] * t + p.c[2]) % p.dn === 0n) && ok(DE.qsFamilyAt(fam, Number(t))), ps.reduce((l, p) => { const g = DE.bgcd(l, p.dn); return l / g * p.dn; }, 1n)) : null;
    param.push(R && !R.finite ? `P:For example, on the plane $${nTex}$ ${consSetTex(R, 't')} gives a solution meeting the constraints, and no other $t$ does:` : `P:For example, on the plane $${nTex}$ every integer $t$ gives a solution:`); if (ps) param.push(`(${V.join(', ')}) = \\left(${ps.map(pT).join(',\\ ')}\\right)`); param.push('P:This is one family, not the general solution.'); }
  else param.push(`P:For example, on the plane $${nTex}$ the equation becomes a Pell-type binary quadratic with infinitely many solutions, such as ${sols.slice(0, 3).map(v => '$(' + v.join(', ') + ')$').join(', ')}, …; this is one family, not the general solution.`);
  if (!far) { Object.assign(C, { solutions: sols }); return; }
  Object.assign(C, { verdict: 'infinite', familyOnly: true, solutions: sols, order: 'sample', param, vtext: 'Infinitely many integer solutions; an explicit infinite family is below (not all solutions).',
    cert: `On the plane $${nTex}$ the integer points form a lattice in two parameters, and the equation becomes a binary quadratic equation in them, which the binary quadratic solver solves completely; it has infinitely many solutions, so the surface does too.` });
}
/* ---------------- curves of genus 1 on a surface (engine: fibrationFinder) ----------------
   Runs last, when nothing has settled the problem. The card is shown whenever the method was considered: with what
   was tried and found, or with the reason it does not apply (Alon, 2026-12-10: tell the user either way). */
const fibDigits = v => Math.max(...v.flatMap(x => x.replace('-', '').split('/')).map(x => x.length));
const fibShort = v => v.join('').length <= 90;
const fibPt = v => fibShort(v) ? `$${DE.solTex(v)}$` : `a point whose coordinates have up to ${fibDigits(v)} digits`;
async function fibJob(id) {
  if (id !== S.runId || !S.fibPending) return;
  const P = S.P, C = S.res.complete, v = verdict();
  const settled = (C && C.final) || (S.res.box && S.res.box.res) || (v && (v.b === 'none' || (v.b === 'complete' && !/nfinitely many/.test(v.t || '')))); // a complete answer needs no more points
  if (settled) { S.fibPending = false; renderAll(); return; }
  const already = !!(C && C.verdict === 'infinite') || !!(v && v.b === 'complete');
  let out = null; try { out = await jobs.run('fibration', P, { seeds: allSolutions().slice(0, 60).map(s => s.vals), timeMs: already ? 2500 : Math.min(12000, 2000 + S.searchSec * 300) }); } catch (e) { if (e.message === 'cancelled') return; console.warn('fibration', e); }
  if (id !== S.runId) return;
  S.fibPending = false; S.fib = out || { applicable: false, why: 'error' };
  try { fibApply(P, S.fib); } catch (e) { console.warn('fibration verdict', e); }
  renderAll(); plotFit();
}
// the argument for one fibre, as prose with $...$ math
function fibWhy(o, f) {
  const bare = !f.strict; // no witness meets the conditions: say only that the curve has infinitely many rational points
  const cut = `${o.slice ? `With $${o.slice}$, the` : 'The'} plane $${f.fibre}$ cuts the surface in`;
  const baseT = f.base && !f.baseInf ? ' (apart from the line common to all planes of the pencil, which lies on the surface)' : '';
  // Which of the infinitely many rational points of the curve are solutions (audit of 2026-12-10, EF-02 and EF-04). "All but
  // finitely many" is only true without sign constraints and without excluded denominators; otherwise the argument is a
  // verified witness plus density of rational points on a real arc around it, and primitive tuples are arithmetic, not openness.
  const admit = kind => {
    if (bare) return '';
    const C = S.cons || {}; const openC = !!(C.positive || C.nonneg || C.nonzero || C.distinct);
    const excl = (S.P && S.P.exclusions) || []; const proj = o.shape === 'proj';
    const hom = ex => { const ds = ex.map(t => t.e.reduce((x, y) => x + y, 0)); return ds.every(x => x === ds[0]); };
    const nonHom = proj && excl.some(ex => !hom(ex));
    const prim = proj ? ' Each rational point of the curve is written as an integer tuple with gcd 1 (clear denominators in the whole tuple, then divide it by its gcd); this is arithmetic, and different points give tuples that differ by more than a sign.' : '';
    if (!openC && !nonHom) return ` The map back to the surface is defined outside finitely many of these points and is not constant${excl.length ? ', and each excluded denominator vanishes at only finitely many points of the curve (it is nonzero at the verified solutions on it)' : ''}, so all but finitely many of them give solutions.${prim}`;
    const zero = f.zeroVars && f.zeroVars.length ? ` Here ${f.zeroVars.map(v => `$${DE.varTex ? DE.varTex(v) : v}$`).join(', ')} ${f.zeroVars.length === 1 ? 'is' : 'are'} 0 on this whole plane, which Nonnegative allows; the other unknowns are positive at the witnesses.` : '';
    const dense = kind === 'elliptic' ? 'For any rational point $Q$ of the curve, the points $Q + 2nB$ are rational and dense in the real component through $Q$: the even multiples of $B$ lie in the identity component, which is a circle, and are dense there because $B$ has infinite order.'
      : 'Rational points of the curve are dense around every point of the parametrization, because rational slopes are dense among real slopes.';
    const conds = [openC ? 'the constraints' : '', excl.length ? 'the excluded denominators being nonzero' : ''].filter(Boolean).join(' and ');
    return ` Not every one of these points has to be a solution, so the conditions are checked at witnesses: ${f.strict} of the ${f.generated} points generated on the curve are verified solutions that meet every condition strictly.${zero} ${dense} The conditions that matter here (${conds}) hold at a witness, hence on a small arc around it, by continuity of the map back to the surface. So infinitely many rational points of the curve are solutions; infinitely many others may fail a condition.` +
      (nonHom ? ' A denominator that is not homogeneous needs one more step, because it is evaluated at the tuple with gcd 1, which does not vary continuously with the point: its part of highest degree that does not vanish on the whole curve is nonzero on a smaller arc, so there the denominator is nonzero at every such tuple of large enough size, and only finitely many integer tuples are small.' : '') + prim;
  };
  if (f.infinite) {
    const pts = f.O && f.Pt ? `It passes through $A = ${DE.solTex(f.O)}$ and $B = ${DE.solTex(f.Pt)}$` : f.Pt ? `It passes through $B = ${DE.solTex(f.Pt)}$; let $A$ be one of its rational points at infinity` : f.O ? `It passes through $A = ${DE.solTex(f.O)}$; let $B$ be one of its rational points at infinity` : 'Let $A$ and $B$ be two of its rational points at infinity (points of the curve that are not solutions themselves)';
    return `${cut} a curve of genus 1${baseT}${f.route === 'quartic' ? ': it is quadratic in one coordinate, and its discriminant is a square times a squarefree quartic' : ''}${f.model ? `. It is an elliptic curve with minimal model $${f.model}$` : ''}. ${pts}. With $A$ as origin of the group law, none of the first 12 multiples of $B$ is the origin, and a rational point of finite order has order at most 12 (Mazur), so $B$ has infinite order: its multiples are infinitely many rational points of this one curve.` + admit('elliptic');
  }
  const kind = f.route === 'singular' ? `a cubic curve with a singular point${baseT}. Each line through the singular point with rational slope meets the curve in one more point, which is rational` : f.route === 'conic' ? `a conic${baseT} with a rational point${f.from ? ` $${DE.solTex(f.from)}$` : ''}. Each line through that point with rational slope meets the conic in one more rational point`
    : f.route === 'conicbundle' ? `a curve that is quadratic in one coordinate, with discriminant a square times a quadratic polynomial: a conic in disguise, with a rational point${f.from ? ` $${DE.solTex(f.from)}$` : ''}. Lines through that point parametrize it`
    : 'a curve that is quadratic in one coordinate with a perfect-square discriminant, so it splits into two graphs, each with a point for every rational value of the other coordinate';
  return `${cut} ${kind}. So this one curve has infinitely many rational points.` + admit('rational');
}
function fibApply(P, o) {
  if (!o || !o.applicable || o.status !== 'infinite' || !o.found.length) return;
  const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return; // already answered another way; the card still reports
  const f = o.found[0], anyCons = Object.values(S.cons).some(Boolean);
  const what = o.shape === 'proj' ? (P.domain === 'Q' ? 'rational solutions, no two proportional' : 'primitive integer solutions') : 'rational solutions';
  const short = f.sols.filter(fibShort); const sols = (short.length ? short : f.sols.slice(0, 1)).slice(0, 12);
  Object.assign(C, { verdict: 'infinite', familyOnly: true, order: 'sample', solutions: sols, fib: true,
    vtext: `Infinitely many ${what}${anyCons ? ' meeting the constraints' : ''}: ${f.infinite ? 'a curve of genus 1 on the surface has a rational point of infinite order' : 'a rational curve on the surface has infinitely many rational points'}. This is not a complete list.`,
    cert: fibWhy(o, f) + ' This proves that there are infinitely many solutions; it does not describe all of them. More in the fibration card.' });
}
function fibCard() {
  const o = S.fib; if (!S.fibPending && !o) return '';
  const P = S.P, anyCons = Object.values(S.cons).some(Boolean);
  const head = (b, label) => `<div class="card" data-x="fibration"><h4>Plane sections of the surface ${badge(b, label)}</h4>`;
  const intro = `<p>${richInline('A surface can be swept by a family of curves: one in each plane of a pencil such as $z = t$. If those curves have genus 1 (an elliptic fibration) and one of them has a rational point of infinite order, that single curve carries infinitely many rational points of the surface. This can prove that there are infinitely many solutions. It cannot prove that a list is complete.')}</p>`;
  const refs = `<ul class="refs">${['mazur77', 'mazur78', 'silverman'].map(refItem).join('')}</ul>`;
  if (S.fibPending) return head('partial', 'working') + intro + '<p class="note">Looking for such curves…</p></div>';
  if (!o.applicable) {
    const why = o.why === 'integers' ? `Not used for this problem: it asks for integer solutions of an equation that is not homogeneous, and a curve of genus 1 has only finitely many integer points (Siegel), so no single fibre can give infinitely many. Over $\\mathbb{Q}$ the method applies: choose $\\mathbb{Q}$ as the domain to run it.`
      : o.why === 'dimension' ? `Not attempted: the Analyzer does this for surfaces, and for threefolds after cutting them by a hyperplane. This equation defines a variety of dimension ${o.dim}${o.dim === 4 && o.d === 6 ? '. The known infinite families for equal sums of sixth powers do come from elliptic curves, on surfaces inside this variety cut out by further equations (see the equal-sums card)' : ''}.`
      : o.why === 'size' ? `Not attempted: the equation is too large for this search (degree ${o.d}).`
      : o.why === 'noslice' ? 'Not attempted: the equation defines a threefold, and none of the hyperplane sections tried (one unknown set to a small constant, or two unknowns made equal up to sign) is a surface that meets the constraints.'
      : 'The search for curves of genus 1 failed to run.';
    return head('partial', 'not attempted') + intro + `<p>${richInline(why)}</p></div>`;
  }
  const affine = o.shape !== 'proj';
  const types = o.counts || {}; const nHigh = (types.other || 0) + (types.double || 0);
  const tried = `${o.slice ? `The equation defines a threefold, so it was first cut by a hyperplane (${o.slicesTried} tried); what follows is for $${o.slice}$. ` : ''}Screened ${o.nPencils} pencils of planes $L_1 = t\\,L_2$, where $L_1, L_2$ are unknowns or sums and differences of two${affine ? ' (or the constant 1)' : ''}. The screen only looks at the shape of the section in two sample planes; it proves nothing about genus. ` +
    (o.nEll ? `By that screen ${o.nEll} pencils are candidates for sections of genus 1 (a cubic, or a double cover branched at four points, has genus 1 only if it is smooth)${o.ellPencils.length ? `, for example ${o.ellPencils.slice(0, 3).map(p => `$${p.tex}$`).join(', ')}` : ''}${o.ellPencils.some(p => p.base) ? ' (after removing a line that lies on the surface and in every plane of the pencil)' : ''}. ` : 'By that screen no pencil is a candidate for sections of genus 1. ') +
    (o.nRat ? `${o.nRat} ${o.nRat === 1 ? 'has' : 'have'} sections of genus 0. ` : '') + (nHigh ? `${o.nEll || o.nRat ? 'The other ' : 'All '}${nHigh} have sections of higher degree, and in general higher genus. ` : '') +
    (o.stats.fibres ? `Examined ${o.stats.fibres} planes individually; certified ${o.stats.genus1} ${o.stats.genus1 === 1 ? 'section' : 'sections'} of genus 1${o.stats.genus1 ? ` (${o.stats.withPoint} with a rational point found${o.stats.torsionOnly ? `; on ${o.stats.torsionOnly} every point found was tested and has finite order` : ''}${o.stats.uncertified ? `; on ${o.stats.uncertified} some points were too large to test or the time ran out, so no point of infinite order was certified` : ''})` : ''}` +
      `${o.stats.genus0 ? `; ${o.stats.genus0} ${o.stats.genus0 === 1 ? 'was a rational or reducible curve' : 'were rational or reducible curves'}${o.stats.rational ? ` (${o.stats.rational} giving a family of solutions)` : ''}` : ''}${o.stats.unknown ? `; for ${o.stats.unknown} smoothness could not be certified, which does not show that they are singular` : ''}${o.stats.other ? `; ${o.stats.other} had another shape or higher genus` : ''}${o.stats.errors ? `; ${o.stats.errors} could not be analyzed` : ''}.` : 'No plane was examined individually.');
  const late = o.timedOut ? ' The search stopped at its time limit; a longer Time limit gives it more time.' : '';
  const ex = (list, n = 4) => { const s = list.filter(fibShort).slice(0, n); return s.length ? s.map(v => `$${DE.solTex(v)}$`).join(', ') : list.length ? fibPt(list[0]) : ''; };
  let b = 'partial', label = 'nothing found', body = '';
  if (o.status === 'infinite') { b = 'infinite'; label = 'infinitely many';
    const good = o.found.filter(f => f.strict), f = good[0], more = good.slice(1, 3);
    body = `<p>${richInline(`**Found.** ${fibWhy(o, f)}`)}</p><p class="note">${richInline(`${f.nSols} of the points generated on this curve are solutions${anyCons ? ' meeting the constraints' : ''}, for example ${ex(f.sols)}${f.sols.some(v => !fibShort(v)) ? `; the largest has numbers of ${Math.max(...f.sols.map(fibDigits))} digits` : ''}.`)}</p>` +
      (more.length ? `<p class="note">${richInline(`The same holds on ${more.map(g => `the plane $${g.fibre}$${g.model ? ` (the curve $${g.model}$)` : ''}`).join(' and on ')}.`)}</p>` : '') +
      `<p class="note">${richInline('This proves that there are infinitely many solutions. It says nothing about solutions off these curves.')}</p>`; }
  else if (o.status === 'unconstrained') { label = 'constraints not met'; const f = o.found[0];
    body = `<p>${richInline(`**Found, but not under the constraints.** ${fibWhy(o, f)} None of the ${f.generated} points generated on it meets the constraints${f.free && f.free.length ? `; without them, for example ${ex(f.free, 3)}` : ''}. This settles nothing under the constraints: other curves, or larger points on this one, may meet them.`)}</p>`; }
  else if (o.status === 'torsion') { label = 'no point of infinite order';
    body = `<p>${richInline('**Nothing proven.** Curves of genus 1 with rational points were found, but every rational point found on them was tested and has finite order. That does not mean the curves have finitely many points, and it says nothing about their rank: a point of infinite order may be too large for this search.')}</p>`; }
  else if (o.status === 'uncertified') { label = 'no point of infinite order certified';
    body = `<p>${richInline('**Nothing proven.** Curves of genus 1 with rational points were found, but no point of infinite order was certified on them: some of the points found were too large to test, or the time ran out before all were tested. The points that were tested have finite order; the others may or may not. A longer Time limit gives the test more time.')}</p>`; }
  else if (o.status === 'nopoint' || o.status === 'unscanned') { label = 'no rational point found';
    body = `<p>${richInline(o.status === 'unscanned' ? '**Nothing proven.** The time ran out before the curves of genus 1 could be examined.' : '**Nothing proven.** No rational point of small height was found on the curves of genus 1 examined, so there was nothing to start from.')}</p>`; }
  else if (o.status === 'noconfirmed') { label = 'no section of genus 1';
    body = `<p>${richInline('**Nothing proven.** The screen suggested pencils whose sections could have genus 1, but no section of genus 1 was certified in the planes examined, and none of the sections examined gave a family of solutions. That is not a proof that those sections are singular: the counts below separate the sections found to be rational or reducible from those whose smoothness could not be certified. Other planes of these pencils were not examined.')}</p>`; }
  else { label = 'no fibration found';
    body = `<p>${richInline(`**Nothing found.** ${o.status === 'rational-nopoint' ? 'No rational point was found on the curves of genus 0 examined, and the screen found no pencil whose sections could have genus 1.' : 'The screen found no pencil whose sections could have genus 0 or 1.'} The surface may still have elliptic fibrations of another kind (by curves that are not plane sections of this sort); those are not tried.`)}</p>`; }
  return head(b, label) + intro + body + `<p class="note">${richInline(tried + late)}</p>` + (o.status === 'infinite' || o.status === 'unconstrained' ? refs : '') + '</div>';
}
// rational points on one quadratic equation (any number of variables), via the engine's quadricSolve
/* An affine quadric over Q under constraints that are open conditions (positive, nonzero, distinct, nonzero denominators):
   a solution p that meets them strictly, a rational point O != p, and Q(p - O) != 0 for the quadratic part Q. Then the
   second intersection of the line through O in direction d, O - (L(d)/Q(d)) d, is continuous in d near p - O and equals p
   there, so rational directions near p - O give infinitely many solutions meeting the constraints. Returns the witness and
   a few such solutions (each verified), or null. */
function quadricNear(P, r, got, Ov) {
  const c = S.cons; if (r.homog || !r.param || !Ov || c.primitive || P.eqs.length !== 1 || P.domain !== 'Q') return null;
  const eq = P.eqs[0]; if (eq.deg !== 2) return null;
  const tdeg = t => t.e.reduce((a, b) => a + b, 0); const quad = eq.terms.filter(t => tdeg(t) === 2);
  const O = Ov.map(DE.rParse); const n = O.length; const zero = DE.R(0n);
  const second = d => { const A = DE.evalTermsRat(quad, d); if (A.n === 0n) return null; const B = DE.rsub(DE.evalTermsRat(eq.terms, O.map((o, i) => DE.radd(o, d[i]))), A); const k = DE.rneg(DE.rdiv(B, A)); return O.map((o, i) => DE.radd(o, DE.rmul(k, d[i]))); };
  for (const v of got) {
    const p = v.map(DE.rParse); if (p.every((x, i) => DE.rstr(x) === DE.rstr(O[i]))) continue;
    if ((c.nonneg || c.positive) && p.some(x => x.n <= 0n)) continue; // strictly inside the region
    const d0 = p.map((x, i) => DE.rsub(x, O[i])); const q2 = DE.evalTermsRat(quad, d0); if (q2.n === 0n) continue;
    const back = second(d0); if (!back || back.some((x, i) => DE.rstr(x) !== DE.rstr(p[i]))) continue;
    const inst = [];
    for (let j = 0; j < n && inst.length < 3; j++) for (const m of [1000n, -1000n, 100000n]) {
      const d = d0.map((x, i) => i === j ? DE.radd(x, DE.R(1n, m)) : x); const w = second(d); if (!w) continue; const ws = w.map(DE.rstr);
      if (ws.join() === v.join() || inst.some(u => u.join() === ws.join())) continue;
      try { if (DE.verify(P, rationalTuple(ws)).ok) inst.push(ws); } catch (e) { /* skip */ }
      if (inst.length >= 3) break;
    }
    if (inst.length < 2) continue;
    const open = [c.positive && 'positivity', c.nonneg && !c.positive && 'here all coordinates of $p$ are positive', c.nonzero && 'nonzero values', c.distinct && 'distinct values', P.exclusions.length && 'nonzero denominators'].filter(Boolean).join(', ');
    return { p: v, O: Ov, q2: DE.rstr(q2), inst, open: open + ': each holds on a whole neighbourhood of $p$' };
  }
  return null;
}
/* A plane cubic over Q with a rational singular point S (unconstrained): in coordinates centred at S the equation is
   G2(u, v) + G3(u, v) = 0 with G2 a nonzero quadratic form and G3 the cubic form. On the line (u, v) = s (1, t) it reads
   s^2 (A(t) + s B(t)) = 0 with A(t) = G2(1, t), B(t) = G3(1, t), both nonzero polynomials, so every rational t with
   A(t) B(t) != 0 gives the rational point s = -A(t)/B(t), different from S, and different t give different points. */
function singularCubicQ(P, C) {
  if (P.domain !== 'Q' || P.eqs.length !== 1 || P.vars.length !== 2 || P.eqs[0].deg !== 3 || P.exclusions.length || Object.values(S.cons).some(Boolean)) return;
  const cf = DE.curveForm(P); if (!cf || cf.homog) return; const sm = DE.smoothCheck(cf.F, 3); if (sm.smooth !== false || !sm.point || sm.point[2] === 0n) return;
  const [X, Y, Z] = sm.point; const G = new Map(); // G(u, v) = Z^3 F((X + u)/Z, (Y + v)/Z), integer coefficients
  const binom = (n, k) => { let r = 1n; for (let i = 0; i < k; i++) r = r * BigInt(n - i) / BigInt(i + 1); return r; };
  for (const t of P.eqs[0].terms) { const [i, j] = t.e; for (let a = 0; a <= i; a++) for (let b = 0; b <= j; b++) { const k = a + ',' + b; const c = t.c * binom(i, a) * X ** BigInt(i - a) * binom(j, b) * Y ** BigInt(j - b) * Z ** BigInt(3 - i - j); const w = (G.get(k) || 0n) + c; if (w) G.set(k, w); else G.delete(k); } }
  const A = [0n, 0n, 0n], B = [0n, 0n, 0n, 0n];
  for (const [k, c] of G) { const [a, b] = k.split(',').map(Number); if (a + b < 2) return; if (a + b === 2) A[b] += c; else B[b] += c; } // constant and linear parts vanish: S is singular
  if (A.every(c => !c) || B.every(c => !c)) return;
  const ev = (c, t) => c.reduce((acc, co, k) => DE.radd(acc, DE.rmul(DE.R(co), k ? Array(k).fill(t).reduce((x, y) => DE.rmul(x, y)) : DE.R(1n))), DE.R(0n));
  const at = t => { const a = ev(A, t), b = ev(B, t); if (a.n === 0n || b.n === 0n) return null; const sv = DE.rneg(DE.rdiv(a, b)); return [DE.rdiv(DE.radd(DE.R(X), sv), DE.R(Z)), DE.rdiv(DE.radd(DE.R(Y), DE.rmul(t, sv)), DE.R(Z))].map(DE.rstr); };
  const sols = [], seen = new Set(); const S0 = [DE.rstr(DE.R(X, Z)), DE.rstr(DE.R(Y, Z))];
  for (let den = 1n; den <= 4n && sols.length < 24; den++) for (let num = -8n; num <= 8n && sols.length < 24; num++) { const t = DE.R(num, den); const k0 = DE.rstr(t); if (seen.has(k0)) continue; seen.add(k0); const v = at(t); if (!v) continue;
    try { if (DE.verify(P, rationalTuple(v)).ok && !sols.some(w => w.join() === v.join())) sols.push(v); } catch (e) { /* skip */ } }
  if (sols.length < 6) return;
  const ptex = (c) => { const parts = []; c.forEach((co, k) => { if (!co) return; const m = co < 0n ? -co : co; parts.push((co < 0n ? '-' : '+') + ' ' + (k && m === 1n ? '' : m) + (k === 0 ? '' : k === 1 ? 't' : `t^{${k}}`)); }); let str = parts.join(' '); return str.startsWith('+ ') ? str.slice(2) : '-' + str.slice(2); };
  const V = P.vars.map(DE.varTex); const x0 = DE.solTex([S0[0]]).replace(/^\(|\)$/g, ''), y0 = DE.solTex([S0[1]]).replace(/^\(|\)$/g, ''); const zs = Z === 1n ? '' : String(Z);
  const frac = `\\dfrac{${ptex(A)}}{${zs ? zs + '(' + ptex(B) + ')' : ptex(B)}}`;
  const param = [`P:For every rational $t$ with nonzero numerator and denominator,`, `${V[0]} = ${S0[0] === '0' ? '' : x0} - ${frac}, \\qquad ${V[1]} = ${S0[1] === '0' ? '' : y0} - t \\cdot ${frac}`, `P:is a rational solution, and different $t$ give different solutions. ($t$ is the slope of the line joining the solution to the singular point.)`];
  Object.assign(C, { verdict: 'infinite', final: true, noSearch: true, certAlways: true, familyOnly: true, order: 'sample', solutions: sols.slice(0, 16), param,
    vtext: `Infinitely many rational solutions: the cubic has the singular point $${DE.solTex(S0)}$, and every line through it with rational slope meets the curve in one more rational point.`,
    cert: `At $S = ${DE.solTex(S0)}$ the equation and both partial derivatives vanish (checked exactly). Writing $(${V.join(', ')}) = S + s\\,(1, t)$${zs ? ` (scaled by ${zs} to clear denominators)` : ''}, the equation becomes $s^2\\,(A(t) + s\\,B(t)) = 0$ with $A(t) = ${ptex(A)}$ and $B(t) = ${ptex(B)}$, nonzero polynomials. So for each rational $t$ with $A(t)B(t) \\ne 0$ the value $s = -A(t)/B(t)$ gives a rational solution other than $S$, on the line of slope $t$ through $S$; different slopes give different solutions, and only finitely many $t$ are excluded. The listed solutions were each checked by substitution.` });
}
function quadricSolver(P, C, r) {
  const nv = P.vars.length, names = r.param ? (r.param.m <= 3 ? ['r', 's', 't'].slice(3 - r.param.m) : Array.from({ length: r.param.m }, (_, i) => `s_{${i + 1}}`)) : [];
  const cons = S.cons, anyCons = Object.values(cons).some(Boolean);
  const zero = P.vars.map(() => '0'); const zeroOK = r.homog && (() => { try { return DE.verify(P, rationalTuple(zero)).ok; } catch (e) { return false; } })();
  const hm = 'Hasse–Minkowski: a quadratic form has a nontrivial rational zero exactly when it has one over the reals and over every p-adic field.';
  const diagTex = r.diag ? r.diag.filter(x => x !== 0n).map(x => DE.rstr(DE.R(x, 2n))).join(', ') : '';
  if (r.status === 'none') {
    const where = r.where === 'R' ? 'over the real numbers' : `over the ${r.where}-adic numbers $\\mathbb{Q}_{${r.where}}$`;
    const what = r.homog ? 'nontrivial rational zero' : 'rational solution';
    Object.assign(C, { final: true, verdict: zeroOK ? 'complete' : 'none', solutions: zeroOK ? [zero] : [], vtext: zeroOK ? `Only the trivial solution (${zero.join(', ')}).` : undefined,
      cert: `After diagonalizing, the form is $\\langle ${diagTex} \\rangle$${r.homog ? '' : ' (with the homogenizing variable)'}. It has no ${what} because it has none ${where}. ${hm}` });
    return;
  }
  const lead = r.homog ? 'primitive integer solutions' : 'rational solutions';
  if (r.status === 'unknown') { Object.assign(C, { verdict: 'infinite', noSearch: false, vtext: `Infinitely many ${lead}: the form is solvable over the reals and every $p$-adic field, so by Hasse–Minkowski a rational point exists; none was found within the time limit.`, cert: hm }); return; }
  // samples from the parametrization
  const toVals = X => { if (r.homog) { const g = X.reduce((g, x) => DE.bgcd(g, x), 0n) || 1n; return X.map(x => (x / g).toString()); } const w = X[nv]; if (w === 0n) return null; return X.slice(0, nv).map(x => DE.rstr(DE.R(x, w))); };
  const ht = v => v.reduce((m, s) => { const q = DE.rParse(s); const a = (q.n < 0n ? -q.n : q.n) > q.d ? (q.n < 0n ? -q.n : q.n) : q.d; return a > m ? a : m; }, 0n);
  const seen = new Set(), got = [];
  const push = v => { if (!v) return; const k = v.join(); if (seen.has(k)) return; seen.add(k); try { if (DE.verify(P, rationalTuple(v)).ok) got.push(v); } catch (e) { /* excluded */ } };
  push(toVals(r.point));
  if (r.param) { const m = r.param.m, Bd = m <= 2 ? 12 : m === 3 ? 5 : 3; const idx = new Array(m).fill(-Bd);
    for (let guard = 0; guard < 20000; guard++) { const s = idx.map(BigInt); if (s.some(x => x !== 0n)) push(toVals(DE.quadricEval(r, s))); let j = 0; while (j < m && ++idx[j] > Bd) { idx[j] = -Bd; j++; } if (j === m) break; } }
  got.sort((p, q) => { const a1 = ht(p), b1 = ht(q); return a1 < b1 ? -1 : a1 > b1 ? 1 : 0; });
  const sols = got.slice(0, 16);
  if (!r.param) { Object.assign(C, { solutions: sols, cert: `The quadric is singular, and the point (${r.point.join(', ')}) lies in the radical of the form, so rational solutions exist; the search continues for more.` }); return; }
  const polyT = ts => { let s = ''; for (const t of ts) { const a1 = t.c < 0n ? -t.c : t.c; let mon = t.e.map((k, i) => k ? names[i] + (k > 1 ? '^' + k : '') : '').join(''); s += (s ? (t.c < 0n ? ' - ' : ' + ') : (t.c < 0n ? '-' : '')) + (a1 === 1n && mon ? '' : a1) + mon; } return s || '0'; };
  const Xs = r.param.polys.map(polyT), V = P.vars.map(DE.varTex);
  const param = [];
  if (r.homog) { param.push(`P:Every solution is a rational multiple of`); param.push(`(${V.join(', ')}) = \\left(${Xs.join(',\\ ')}\\right)`); param.push(`P:for integers $${names.join(', ')}$ (not all 0)${r.n >= 4 ? `, apart from points on the lines of the quadric through $(${r.point.join(', ')})$` : ''}. The integer solutions are the integer points on these lines through the origin.`); }
  else { param.push(`P:Every rational solution other than $(${toVals(r.point) ? toVals(r.point).join(', ') : r.point.join(', ')})$${r.n >= 4 ? ' (and the points on the lines of the quadric through it)' : ''} is`); V.forEach((v, i) => param.push(`${v} = \\dfrac{${Xs[i]}}{${Xs[nv]}}`)); param.push(`P:for integers $${names.join(', ')}$ with nonzero denominator.`); }
  const near = anyCons ? quadricNear(P, r, got, toVals(r.point)) : null;
  if (near) { // constraints that are open conditions: rational solutions accumulate at one that meets them strictly
    const cw = S.cons.positive ? 'positive ' : '';
    const sh = [near.p, ...near.inst].concat(sols.filter(v => !near.inst.some(w => w.join() === v.join()) && v.join() !== near.p.join())).slice(0, 16);
    Object.assign(C, { verdict: 'infinite', final: true, noSearch: true, certAlways: true, order: 'sample', solutions: sh, param,
      vtext: `Infinitely many ${cw}rational solutions${cw ? '' : ' meeting the constraints'}: the members of the general solution below that meet the constraints.`,
      cert: `Diagonalizing gives $\\langle ${diagTex} \\rangle$; a rational point is $O = (${near.O.join(', ')})$, and every line through $O$ with rational direction $d$ meets the quadric in one more rational point, $O - \\dfrac{L(d)}{Q(d)}\\,d$, where $Q$ is the quadratic part of the equation and $L(d)$ its linear term along the line. The solution $p = ${DE.solTex(near.p)}$ meets the constraints with strict inequalities, and $Q(p - O) = ${near.q2} \\ne 0$, so that second point depends continuously on $d$ near $d = p - O$ and equals $p$ there. Rational directions close to $p - O$ therefore give rational solutions as close to $p$ as we like, all meeting the constraints (${near.open}), and different directions give different solutions. For instance ${near.inst.slice(0, 3).map(v => '$' + DE.solTex(v) + '$').join(', ')}, each checked exactly.` });
    return;
  }
  Object.assign(C, { verdict: anyCons ? 'param' : 'infinite', final: !anyCons, noSearch: !anyCons, order: 'sample', solutions: sols, param,
    vtext: `Infinitely many ${lead}; the general solution is below.`,
    cert: `Diagonalizing gives $\\langle ${diagTex} \\rangle$; ${r.n === 3 ? "Legendre's descent" : r.n === 4 ? 'splitting it into two binary forms that represent a common value t, each solved by Legendre’s descent,' : 'reducing to four variables'} finds the point $(${r.point.join(', ')})$${r.homog ? '' : ' (last coordinate: the homogenizing variable)'}. Lines through it meet the quadric in exactly one more point, which gives the parametrization. (Legendre; Hasse–Minkowski; Cremona–Rusin.)${anyCons ? ' The constraints are applied to the listed solutions only.' : ''}` });
}
function binQuadSolver(P, d, C, r) {
  const shortNums = s => String(s).replace(/\d{29,}/g, m => `${m.slice(0, 10)}\\ldots${m.slice(-6)}`);
  const X = DE.varTex(P.vars[d.i]), Y = DE.varTex(P.vars[d.j]); if (!r) return;
  const toV = pt => { const v = P.vars.map(() => '0'); v[d.i] = pt[0].toString(); v[d.j] = pt[1].toString(); return v; };
  const ok = pt => { try { return DE.verify(P, rationalTuple(toV(pt))).ok; } catch (e) { return false; } };
  const big = pt => { const p = pt[0] < 0n ? -pt[0] : pt[0], q = pt[1] < 0n ? -pt[1] : pt[1]; return p > q ? p : q; };
  const cons = S.cons, signCons = cons.positive || cons.nonneg || cons.nonzero, otherCons = cons.distinct || cons.primitive;
  const refs = r.kind === 'pell' ? "Lagrange; Matthews; Robertson's LMM algorithm; Conrad's Pell notes; Alpern's solver" : "Lagrange; Alpern's solver";
  const steps = shortNums(r.steps.join(' ')); if (r.how) r.how = shortNums(r.how);
  if (!r.infinite) {
    const lf = liftFree(P, r.points.map(toV)); if (lf && lf.free.length) { Object.assign(C, lf.C, { cert: `${lf.C.cert} The values of ${lf.usedList} come from the binary quadratic: ${steps} Then ${r.how}; this gives every integer solution.` }); return; }
    const sols = r.points.filter(ok).map(toV);
    Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'complete', cert: `${steps} Then ${r.how}; this gives every integer solution${signCons || otherCons ? ', and the constraints are applied to that list' : ''}. (${refs}.)` });
    return;
  }
  // lower bound for max(|x|, |y|) on a polynomial family at parameter t (to know when to stop scanning)
  const lb = (fm, t) => { let best = 0n; for (const p of [fm.fx, fm.fy]) { const [A, B, Cc] = p.c.map(z => z < 0n ? -z : z); const at = t < 0n ? -t : t; const v = (A * at * at - B * at - Cc) / (p.dn < 0n ? -p.dn : p.dn); if (v > best) best = v; } return best; };
  const scan = (fm, cut, keep) => { // all members with size <= cut that satisfy keep()
    const got = [];
    if (fm.type === 'orbit') { for (const dir of [1, -1]) { let over = 0; for (let k = dir === 1 ? 0 : -1; Math.abs(k) < 400; k += dir) { const pt = DE.bqAt(r, fm, k); if (big(pt) <= cut) { over = 0; if (keep(pt)) got.push(pt); } else if (++over >= 3) break; } } }
    else { for (const dir of [1n, -1n]) for (let t = dir === 1n ? 0n : -1n, n = 0; n < 200000; t += dir, n++) { if (lb(fm, t) > cut) break; const pt = DE.bqAt(r, fm, t); if (big(pt) <= cut && keep(pt)) got.push(pt); } }
    return got;
  };
  const famOK = fm => { // does the family contain infinitely many members meeting the sign constraints?
    if (!signCons) return true;
    const far = fm.type === 'orbit' ? [25, -25] : [10n ** 30n, -(10n ** 30n)];
    return far.some(k => ok(DE.bqAt(r, fm, k)));
  };
  const infinite = r.families.some(famOK);
  // collect the smallest solutions (all members up to a cutoff, so the list is an initial segment)
  let cut = 10n, got = [];
  const finiteAll = signCons && !infinite;
  for (let it = 0; it < 40; it++, cut *= 10n) {
    got = []; for (const fm of r.families) got.push(...scan(fm, cut, ok)); got.push(...r.points.filter(ok));
    if (!finiteAll && got.length >= 14) break;
    if (finiteAll && it >= 8) break;
  }
  if (finiteAll) { // every family eventually violates the sign constraints: enumerate up to where the signs settle
    const seen = new Set(), sols = [];
    for (const fm of r.families) { const pts = fm.type === 'orbit' ? Array.from({ length: 81 }, (_, i) => DE.bqAt(r, fm, i - 40)) : (() => { const R = [fm.fx, fm.fy].reduce((m, p) => { const lead = p.c[0] !== 0n ? p.c[0] : p.c[1]; if (lead === 0n) return m; const L = lead < 0n ? -lead : lead; const mx = p.c.reduce((q, z) => { const w = z < 0n ? -z : z; return w > q ? w : q; }, 0n); const v = 2n + mx / L; return v > m ? v : m; }, 2n); const lim = R > 200000n ? 200000n : R; const arr = []; for (let t = -lim; t <= lim; t++) arr.push(DE.bqAt(r, fm, t)); return arr; })();
      for (const pt of pts) if (ok(pt)) { const k = pt.join(); if (!seen.has(k)) { seen.add(k); sols.push(toV(pt)); } } }
    for (const pt of r.points) if (ok(pt)) { const k = pt.join(); if (!seen.has(k)) { seen.add(k); sols.push(toV(pt)); } }
    Object.assign(C, { final: true, noSearch: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'complete', cert: `${steps} Then ${r.how}. Every family eventually leaves the region allowed by the constraints, so only finitely many solutions qualify; all of them are listed. (${refs}.)` });
    return;
  }
  got.sort((p, q) => { const a1 = big(p), b1 = big(q); return a1 < b1 ? -1 : a1 > b1 ? 1 : 0; });
  const seen = new Set(); const sols = []; for (const pt of got) { const k = pt.join(); if (!seen.has(k)) { seen.add(k); sols.push(toV(pt)); } }
  // keep an initial segment: everything up to the size of the 14th smallest
  if (sols.length > 14) { const lim = big(got[13]); while (sols.length && big([BigInt(sols[sols.length - 1][d.i]), BigInt(sols[sols.length - 1][d.j])]) > lim) sols.pop(); }
  const param = [];
  const orbits = r.families.filter(f => f.type === 'orbit'), polys = r.families.filter(f => f.type !== 'orbit');
  if (polys.length) { param.push(`P:${polys.length === 1 ? 'All solutions' : `The solutions form ${polys.length} families`}, with $t \\in \\mathbb{Z}$:`); polys.forEach(f => param.push(f.tex)); }
  if (orbits.length) {
    const nb = z => { const t = z.toString(); return t.length <= 28 ? t : `${t.slice(0, t[0] === '-' ? 11 : 10)}\\ldots${t.slice(-6)}\\,{\\scriptstyle(${t.replace('-', '').length}\\text{ digits})}`; };
    const keyB = b => b[0] + ',' + b[1]; const all = new Set(orbits.map(f => keyB(f.base))); const shown = []; const used = new Set();
    for (const f of orbits) { const k = keyB(f.base); if (used.has(k)) continue; const neg = [-f.base[0], -f.base[1]], kn = keyB(neg); used.add(k);
      if (all.has(kn) && !used.has(kn)) { used.add(kn); const b = f.base[0] < 0n || (f.base[0] === 0n && f.base[1] < 0n) ? neg : f.base; shown.push(`\\pm(${nb(b[0])}, ${nb(b[1])})`); } else shown.push(`(${nb(f.base[0])}, ${nb(f.base[1])})`); }
    param.push(`P:Every solution is reached from one of ${orbits.length === 1 ? 'the solution' : `these ${orbits.length} solutions`}${shown.length < orbits.length ? ' (± pairs written once)' : ''} ${shown.map(x => '$' + x + '$').join(', ')} by applying the map`);
    param.push(`(${X}, ${Y}) \\mapsto \\left(${shortNums(r.mapF[0])},\\ ${shortNums(r.mapF[1])}\\right)`);
    param.push('P:or its inverse');
    param.push(`(${X}, ${Y}) \\mapsto \\left(${shortNums(r.mapB[0])},\\ ${shortNums(r.mapB[1])}\\right)`);
    param.push(`P:any number of times. The map comes from multiplying $v + u\\sqrt{${r.D}}$ by $${shortNums(r.stepTex)}$, a unit of norm 1${/\\d{29,}/.test(r.mapF.join('') + r.stepTex) ? '; long numbers are abbreviated here, and the listed solutions are exact' : ''}.`);
  }
  const note = otherCons ? ' The constraints are applied to the listed solutions only.' : signCons ? ' Only solutions meeting the constraints are listed.' : '';
  Object.assign(C, { verdict: otherCons ? 'param' : 'infinite', final: !otherCons, noSearch: true, order: 'ordered', orderKey: 'max', solutions: sols, src: 'complete', param,
    vtext: `Infinitely many solutions, in ${r.families.length} famil${r.families.length === 1 ? 'y' : 'ies'}; the general solution is below.`,
    cert: `${steps} Then ${r.how}.${note} (${refs}.)` });
}
const cubicCert = cs => `The cubic has one real point at infinity, so put $m = ${cs.lineTex}$: each line $m = \\text{const}$ is parallel to the asymptote, and on it the equation becomes a quadratic in the remaining coordinate, with discriminant $\\Delta(m) = ${cs.discTex}$. Its leading coefficient is negative and all its real roots satisfy $|m| \\le ${cs.M}$ (Fujiwara's bound), so real points need $\\Delta(m) \\ge 0$, which happens only for ${cs.lo === null ? 'no integer $m$' : `$${cs.lo} \\le m \\le ${cs.hi}$`}. Each of these lines was solved exactly.`;
/* Variables that occur in no equation, only in denominators ("free"): a solution of the equations in the other
   variables extends exactly when some value of the free ones keeps every denominator nonzero and meets the
   constraints, and then infinitely many values do (a nonzero polynomial has finitely many zeros). raw: tuples
   whose free coordinates are ignored. Returns null when there is nothing free, or it is too much to decide. */
function freeVarsOf(P) { const u = new Set(); P.eqs.forEach(e => DE.usedVars(e).forEach(i => u.add(i))); return P.vars.map((_, i) => i).filter(i => !u.has(i)); }
function freeDemote() { const C = S.res.complete; if (C && (C.final || C.noSearch) && !C.freeOK && S.P && freeVarsOf(S.P).length) { C.final = false; C.noSearch = false; } } // a verdict that ignores a denominator-only variable: keep searching
function liftFree(P, raw) {
  const free = freeVarsOf(P); if (!free.length) return { free };
  if (free.length > 2 || P.vars.length === free.length) return null;
  const V = P.vars.map(DE.varTex), F = free.map(i => V[i]), U = P.vars.map((_, i) => i).filter(i => !free.includes(i));
  const dom = P.domain === 'Q' ? '\\mathbb{Q}' : '\\mathbb{Z}';
  // a tuple with no good value among the tries: the product of the denominators is a polynomial of degree maxDeg in the free
  // variables, so with more than maxDeg + (number of variables) tries of each sign per free variable some try succeeds unless the
  // product vanishes identically there or the sign constraints rule out every value. "distinct" excludes fewer values than the
  // number of variables. Primitivity: if the other coordinates are all 0, one free variable must be ±1 (finitely many);
  // otherwise the values coprime to their gcd are not covered by this count, so a miss is not a proof.
  const exF = P.exclusions.filter(ex => ex.some(t => free.some(i => t.e[i])));
  const maxDeg = P.exclusions.reduce((a, ex) => a + Math.max(0, ...ex.map(t => free.reduce((b, i) => b + t.e[i], 0))), 0);
  const room = maxDeg + P.vars.length + 1; if (room > (free.length === 1 ? 60 : 12)) return null;
  const tries = []; for (let a = 1; a <= room; a++) tries.push(a, -a);
  const grid = free.length === 1 ? tries.map(a => [a]) : tries.flatMap(a => tries.map(b => [a, b]));
  const good = [], samples = [], finite = []; let unsure = false;
  const zeroRest = v => U.every(i => { try { return rationalTuple(v)[i].n === 0n; } catch (e) { return false; } });
  for (const v of raw) {
    const fin = S.cons.primitive && P.domain === 'Z' && free.length === 1 && zeroRest(v);
    const ok = []; for (const g of (fin ? [[1], [-1]] : grid)) { const w = v.slice(); free.forEach((i, j) => { w[i] = String(g[j]); }); try { if (DE.verify(P, rationalTuple(w)).ok) ok.push(w); } catch (e) { /* skip */ } if (!fin && ok.length >= 3) break; }
    if (fin) { finite.push(...ok); continue; }
    if (ok.length) { good.push(v); samples.push(...ok); } else if (S.cons.primitive && P.domain === 'Z') unsure = true;
  }
  if (unsure) return null;
  const usedList = U.length === 1 ? `$${V[U[0]]}$` : `$(${U.map(i => V[i]).join(', ')})$`;
  const freeList = F.length === 1 ? `$${F[0]}$` : `$${F.join('$ and $')}$`;
  const implied = ex => (S.cons.positive || S.cons.nonzero) && ex.length === 1 && ex[0].e.filter(Boolean).length === 1 && free.some(i => ex[0].e[i]); // z ≠ 0 already follows
  const exS = exF.filter(ex => !implied(ex)); const conds = exS.map(ex => `$${DE.termsTex(ex, P.vars)} \\ne 0$`);
  const plainF = free.map(i => P.vars[i]).join(' and '), plainU = U.length === 1 ? P.vars[U[0]] : `(${U.map(i => P.vars[i]).join(', ')})`;
  const adj = ['positive', 'nonneg', 'nonzero'].filter(k => S.cons[k]).map(k => ({ positive: 'positive', nonneg: 'nonnegative', nonzero: 'nonzero' })[k]);
  const plainAny = `${plainF} can be any ${adj.join(' ')}${adj.length ? ' ' : ''}${P.domain === 'Q' ? 'rational' : 'integer'}${free.length > 1 ? 's' : ''}${exS.length ? ' with ' + exS.map(ex => DE.termsText(ex, P.vars).replace(/\*\*/g, '^') + ' ≠ 0').join(' and ') : ''}${S.cons.distinct || S.cons.primitive ? ' (meeting the other constraints)' : ''}`;
  const consW = Object.keys(S.cons).filter(k => S.cons[k] && !(P.domain === 'Q' && k === 'primitive')).map(k => ({ positive: 'positive', nonneg: 'nonnegative', nonzero: 'nonzero', distinct: 'distinct from the other values', primitive: 'keeping the gcd 1' })[k]);
  const anyVal = `${F.length === 1 ? 'any value of' : 'any values of'} ${freeList} in $${dom}$${consW.length ? ' (' + consW.join(', ') + ')' : ''}${conds.length ? ' with ' + conds.join(' and ') : ''}`;
  const show = good.map(v => U.map(i => v[i]));
  // primitivity: for a tuple whose other coordinates have gcd g, the free values must keep gcd(g, free values) = 1
  const prim = S.cons.primitive && P.domain === 'Z';
  const absInt = x => { try { const r = DE.rParse(x); return r.n < 0n ? -r.n : r.n; } catch (e) { return 0n; } };
  const gOf = t => t.reduce((a, x) => { let u = a, w = absInt(x); while (w) [u, w] = [w, u % w]; return u; }, 0n);
  const copr = (t, tex) => { const g = gOf(t); if (!prim || g === 1n) return ''; return F.length === 1 ? (tex ? `, with $${F[0]}$ coprime to ${g}` : `, with ${plainF} coprime to ${g}`) : (tex ? `, with $\\gcd(${g}, ${F.join(', ')}) = 1$` : `, with gcd(${g}, ${free.map(i => P.vars[i]).join(', ')}) = 1`); };
  const tupT = t => t.length === 1 ? t[0] : '(' + t.join(', ') + ')';
  const list = show.map(t => `$${tupT(t)}$${copr(t, true)}`);
  const finT = finite.map(w => '(' + w.join(', ') + ')');
  const finPlain = finT.length ? `; also ${finT.join(' and ')}, where the other coordinates are all 0 and primitivity forces ${plainF} = ±1` : '';
  if (!good.length && finite.length) return { free, usedList, C: { final: true, freeOK: true, verdict: 'complete', noSearch: true, solutions: finite,
    cert: `${freeList} ${F.length === 1 ? 'occurs' : 'occurs'} only in a denominator. The other coordinates are all 0, so a primitive solution needs ${freeList} $= \\pm 1$; each such value was checked.` } };
  const plainAnyP = plainAny.replace(' (meeting the other constraints)', S.cons.distinct ? ' (distinct from the other values)' : '');
  const anyValP = anyVal.replace(', keeping the gcd 1', '').replace('keeping the gcd 1, ', '').replace(' (keeping the gcd 1)', '');
  const C = good.length ? { final: true, freeOK: true, verdict: 'infinite', noSearch: true, order: 'sample', solutions: [...finite, ...samples],
      vtext: `Infinitely many solutions: ${show.map(t => `${plainU} = ${tupT(t)}${copr(t, false)}`).join('; or ')}; and ${plainAnyP}${finPlain}.`,
      param: [`P:${usedList} ${good.length === 1 ? 'is' : 'is one of'} ${list.join('; ')}, and ${anyValP}.${finT.length ? '' : ' Every solution has this form.'}`]
        .concat(finT.length ? [`P:Also ${finT.map(t => `$${t}$`).join(' and ')}: there the other coordinates are all 0, so primitivity forces ${freeList} $= \\pm 1$. Every solution is of one of these forms.`] : []),
      cert: `${freeList} ${F.length === 1 ? 'occurs' : 'occur'} only in a denominator, so ${F.length === 1 ? 'it' : 'they'} can take any value that keeps the denominators nonzero and meets the constraints; for each listed value of ${usedList} such values were found. ${prim ? `Then every value with the right signs that keeps the gcd of the whole solution equal to 1 works (coprime to the gcd of ${usedList} where that gcd exceeds 1), except the finitely many zeros of the denominators.` : 'Then all but finitely many values of the same kind work.'}` }
    : { final: true, freeOK: true, verdict: 'none', vtext: 'No solutions.', cert: `${freeList} ${F.length === 1 ? 'occurs' : 'occur'} only in a denominator; no solution of the equation in ${usedList} extends to one meeting the denominators and constraints.` };
  return { free, C, usedList };
}
// the even quartic W^2 = a X^4 + b X^2 Y^2 + c Y^4 when its elliptic curve has rank 0: eqq = { shape, points (M : e : N), torsion, descent }
function q4Rank0(P, C, eqq, why, withData) {
  const Q = eqq.shape, sQ = BigInt(Q.s), n = P.vars.length; const okV = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
      const pts = eqq.points.map(p => p.map(BigInt)); const V = P.vars.map(DE.varTex);
      const Ftex = `${Q.a}X^4 ${BigInt(Q.b) < 0n ? '- ' + (-BigInt(Q.b)) + 'X^2Y^2' : BigInt(Q.b) ? '+ ' + Q.b + 'X^2Y^2' : ''} ${BigInt(Q.c) < 0n ? '-' : '+'} ${BigInt(Q.c) < 0n ? -BigInt(Q.c) : Q.c}Y^4`;
      const D = eqq.descent; D.quartic = { x: P.vars[Q.xi], y: n === 3 ? P.vars[Q.yi] : null, z: P.vars[Q.zi], s: String(Q.s), a: String(Q.a), b: String(Q.b), c: String(Q.c), torsion: eqq.torsion, points: eqq.points }; const pre = `With $W = ${sQ === 1n ? '' : sQ === -1n ? '-' : sQ}${V[Q.zi]}$ the equation reads $W^2 = ${Ftex.replace(/X/g, V[Q.xi]).replace(/Y/g, n === 3 ? V[Q.yi] : '1')}$. Its rational points $(X : Y : W)$ map to the elliptic curve $E: v^2 = u^3 ${BigInt(D.A) ? (BigInt(D.A) < 0n ? '- ' + (-BigInt(D.A)) : '+ ' + D.A) + 'u^2' : ''} ${BigInt(D.B) < 0n ? '-' : '+'} ${BigInt(D.B) < 0n ? -BigInt(D.B) : D.B}u$ by $u = ${Q.a}X^2/Y^2$, $v = ${Q.a}XW/Y^3$. ${why}, so every point of $E$ is one of its ${eqq.torsion.length + 1} torsion points (Nagell–Lutz), and pulling them back gives ${pts.length} points $(X : Y : W)$ up to scaling`;
      if (n === 2 && P.domain === 'Q') { const sols = []; for (const [M, e, N] of pts) { if (!e) continue; const den = sQ * e * e; const v = P.vars.map(() => '0'); v[Q.xi] = DE.rstr(DE.R ? DE.R(M, e) : { n: M, d: e }); v[Q.zi] = DE.rstr(DE.R ? DE.R(N, den) : { n: N, d: den }); if (okV(v) && !sols.some(w => w.join() === v.join())) sols.push(v); }
        Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, descentData: withData ? D : undefined, cert: `${pre}; the rational solutions are $${V[Q.xi]} = X/Y$, $${V[Q.zi]} = W/(${sQ === 1n ? '' : sQ}Y^2)$ for the points with $Y \\ne 0$.` }); }
      else if (n === 3 && S.cons.primitive && (sQ < 0n ? -sQ : sQ) < 16n) { const sols = []; for (const p of pts) for (const sg of [1n, -1n]) for (const sz of [1n, -1n]) { const [M, e, N] = [sg * p[0], p[1], sz * p[2]]; if (N % sQ) continue; const v = P.vars.map(() => '0'); v[Q.xi] = String(M); v[Q.yi] = String(e); v[Q.zi] = String(N / sQ); if (okV(v) && !sols.some(w => w.join() === v.join())) sols.push(v); }
        Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, descentData: withData ? D : undefined, cert: `${pre}. With gcd 1, $(${V[Q.xi]}, ${V[Q.yi]})$ is one of these primitive points itself (a common factor $g$ of $${V[Q.xi]}, ${V[Q.yi]}$ would divide $${V[Q.zi]}$ too), so checking them and their signs gives every solution.` }); }
      else if (n === 2) { const sols = []; for (const [M, e, N] of pts) { if (e !== 1n && e !== -1n) continue; if (N % sQ) continue; const v = P.vars.map(() => '0'); v[Q.xi] = String(M * e); v[Q.zi] = String(N / sQ); if (okV(v) && !sols.some(w => w.join() === v.join())) sols.push(v); }
        Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, descentData: withData ? D : undefined, cert: `${pre}; the integer solutions are those with $Y = \\pm 1$.` }); }
      else { const mk = (p, g) => { const [M, e, N] = p; const v = P.vars.map(() => '0'); v[Q.xi] = String(g * M); v[Q.yi] = String(g * e); const w = g * g * N; if (w % sQ) return null; v[Q.zi] = String(w / sQ); return v; };
        const inf = []; for (const p of pts) for (const sg of [1n, -1n]) { const q = [sg * p[0], sg * p[1], p[2]]; const g0 = 10n ** 6n * (sQ < 0n ? -sQ : sQ); const a1 = mk(q, g0), a2 = mk(q, g0 + (sQ < 0n ? -sQ : sQ)); if (a1 && a2 && okV(a1) && okV(a2)) inf.push(q); }
        const zero = P.vars.map(() => '0');
        if (inf.length) { const smp = []; for (const q of inf) for (let g = 1n; g <= 6n; g++) { const v = mk(q, g); if (v && okV(v) && !smp.some(w => w.join() === v.join())) smp.push(v); }
          Object.assign(C, { verdict: 'infinite', order: 'sample', solutions: smp, descentData: withData ? D : undefined, vtext: `Infinitely many solutions${Object.values(S.cons).some(Boolean) ? ' meeting the constraints' : ''}, all of the form $(gX, gY, g^2 Z)$ with $g \\ge 1$ and $(X, Y, Z)$ one of ${inf.length} primitive points${inf.length <= 8 ? ': ' + inf.map(q => { const zq = q[2] % sQ === 0n ? String(q[2] / sQ) : (sQ < 0n ? '-' : '') + '\\tfrac{' + q[2] + '}{' + (sQ < 0n ? -sQ : sQ) + '}'; return '$(' + q[0] + ', ' + q[1] + ', ' + zq + ')$'; }).join(', ') : ''}.`, cert: `${pre}. Every integer solution is $g$ times one of them (with $${V[Q.zi]}$ scaled by $g^2$), and these meet the constraints for every large $g$.` }); }
        else Object.assign(C, { final: true, verdict: okV(zero) ? 'complete' : 'none', solutions: okV(zero) ? [zero] : [], descentData: withData ? D : undefined, vtext: okV(zero) ? 'Complete: only the zero solution.' : 'No solutions.', cert: `${pre}; every integer solution is a multiple of one of these, scaled by $g$ (and $${V[Q.zi]}$ by $g^2$), and none of them meets the constraints for any $g$ (the constraints do not depend on $g \\ge 1$).` }); }
}
function quickSolvers() {
  const P = S.P, cls = S.cls, fam = id => cls.fam.find(f => f.id === id); const C = {}; S.rules = null;
  const eq = P.eqs[0];
  if (fam('contradiction')) { Object.assign(C, { final: true, verdict: 'none', text: 'No solutions: the equation simplifies to a nonzero constant.' }); }
  if (P.eqs.length === 1 && eq && DE.noRealSolutions(eq)) Object.assign(C, { final: true, verdict: 'none', cert: 'No real solutions: a sum of even powers with the same sign as the constant term cannot vanish.' });
  // Every equation simplifies to 0 = 0: every tuple that meets the constraints and keeps the denominators nonzero is a solution.
  if (!C.final && P.vars.length && P.eqs.length && P.eqs.every(e => !e.terms.length)) {
    const n = P.vars.length, Q = P.domain === 'Q', prim = S.cons.primitive && !Q, V = P.vars.map(DE.varTex);
    const okV = w => { try { return DE.verify(P, rationalTuple(w)).ok; } catch (e) { return false; } };
    const what = n === 1 ? `$${V[0]}$` : `$(${V.join(', ')})$`;
    const lead = `${P.eqs.length > 1 ? 'Every equation' : 'The equation'} simplifies to $0 = 0$${P.exclusions.length ? ' once the denominators are cleared' : ''}, so it holds for every ${what} that meets the constraints${P.exclusions.length ? ' and keeps the denominators nonzero' : ''}.`;
    if (prim && n === 1) { // one integer with gcd 1: it is 1 or -1
      const sols = [['1'], ['-1']].filter(okV);
      Object.assign(C, { final: true, freeOK: true, noSearch: true, denExact: true, verdict: sols.length ? 'complete' : 'none', solutions: sols,
        cert: `${lead} With a single unknown, gcd 1 means $${V[0]} = \\pm 1$; both values were checked against the constraints and the denominators.` });
    } else {
      const cand = []; for (let a = 1; a <= 12; a++) cand.push(String(a), String(-a)); cand.push('0');
      const sols = []; const idx = P.vars.map(() => 0); let tries = 0;
      for (let sum = 0; sum <= (cand.length - 1) * n && sols.length < 8 && tries < 20000; sum++) { // small tuples first
        const walk = (j, left) => { if (sols.length >= 8 || tries >= 20000) return;
          if (j === n - 1) { if (left >= cand.length) return; idx[j] = left; tries++; const w = idx.map(k => cand[k]); if (okV(w)) sols.push(w); return; }
          for (let k = 0; k <= Math.min(left, cand.length - 1); k++) { idx[j] = k; walk(j + 1, left - k); } };
        walk(0, sum);
      }
      if (sols.length) { // a witness was substituted; then infinitely many exist
        const adj = ['positive', 'nonneg', 'nonzero'].filter(k => S.cons[k]).map(k => ({ positive: 'positive', nonneg: 'nonnegative', nonzero: 'nonzero' })[k]).join(' ');
        const implied = ex => (S.cons.positive || S.cons.nonzero) && ex.length === 1 && ex[0].e.filter(Boolean).length === 1;
        const exT = P.exclusions.filter(ex => !implied(ex)).map(ex => `$${DE.termsTex(ex, P.vars)} \\ne 0$`);
        const extra = [S.cons.distinct && n > 1 ? 'all distinct' : '', prim ? `with $\\gcd(${V.join(', ')}) = 1$` : '', exT.length ? 'with ' + exT.join(' and ') : ''].filter(Boolean).join(', ');
        const noun = n === 1 ? `${adj ? adj + ' ' : ''}${Q ? 'rational number' : 'integer'} $${V[0]}$` : `${n === 2 ? 'pair' : n === 3 ? 'triple' : 'tuple'} $(${V.join(', ')})$ of ${adj ? adj + ' ' : ''}${Q ? 'rational numbers' : 'integers'}`;
        Object.assign(C, { final: true, freeOK: true, noSearch: true, denExact: true, verdict: 'infinite', order: 'sample', certAlways: true, solutions: sols,
          vtext: 'Infinitely many solutions: the equation holds for every value allowed.',
          param: [`P:Every ${noun}${extra ? (/^with/.test(extra) ? ' ' : ', ') + extra + (/^with/.test(extra) ? '' : ',') : ''} is a solution, and these are all the solutions.`],
          cert: `${lead} There are infinitely many: ${P.exclusions.length || S.cons.distinct ? 'the denominators and "distinct" exclude only the zeros of a nonzero polynomial, ' : ''}${prim ? 'and tuples with gcd 1 (for instance with one coordinate equal to 1) are not confined to such a set.' : 'and the allowed values are not confined to such a set.'}`.replace('many: and ', 'many: ') });
      }
    }
  }
  S.gg = null;
  if (!C.final && P.eqs.length === 1 && P.vars.length === 2 && P.domain === 'Z') { // a quadratic certificate from the catalog, verified by the Analyzer
    try { S.gg = DE.grechukMatch(P); } catch (e) { console.warn('certificate', e); }
    if (S.gg && S.gg.ok) Object.assign(C, { final: true, verdict: 'none', cert: S.gg.kind === 'hilbert' ? `Proof by a reciprocity certificate (Grechuk–Go): on an integer solution the Hilbert symbols of ${S.gg.pairs.length === 1 ? 'a pair' : S.gg.pairs.length + ' pairs'} of polynomial values would violate the product formula. Each step is checked under How it was obtained.` : `Proof by a quadratic certificate (Grechuk–Go): every integer solution would force an odd prime that does not exist. Each step is checked under How it was obtained.` });
  }
  if (C.final) C.freeOK = true; // these hold whatever the other variables are
  if (!C.final && (S.cons.positive || S.cons.nonneg)) { // sign obstruction: every term has the same sign on positive (nonnegative) values
    const k = P.eqs.findIndex(e => { const nc = e.terms.filter(t => DE.tdeg(t) > 0), c = e.terms.find(t => DE.tdeg(t) === 0); if (!nc.length) return false;
      const sg = nc[0].c > 0n ? 1n : -1n; if (!nc.every(t => t.c * sg > 0n)) return false; return S.cons.positive ? !c || c.c * sg > 0n : !!c && c.c * sg > 0n; });
    if (k >= 0) Object.assign(C, { final: true, verdict: 'none', freeOK: true, vtext: `No ${S.cons.positive ? 'positive' : 'nonnegative'} solutions.`, cert: `In ${P.eqs.length > 1 ? 'equation ' + (k + 1) : 'the equation'}, written as $${DE.termsTex(P.eqs[k].terms, P.vars)} = 0$, every coefficient has the same sign${P.eqs[k].terms.some(t => DE.tdeg(t) === 0) ? ', the constant term included' : ''}. With all variables ${S.cons.positive ? 'positive' : 'nonnegative'}, every term ${S.cons.positive ? 'is nonzero and has that sign' : 'has that sign or is 0, and the constant term is not 0'}, so the left side cannot be 0.` });
  }
  const used = eq ? DE.usedVars(eq) : [];
  const mo = fam('mordell'); const anyCons = Object.values(S.cons).some(Boolean);
  if (!C.final && mo && MT && mtGet(String(mo.data.k)) && P.eqs.length === 1) {
    const [r, t, meth, flat, gens, tors] = mtGet(String(mo.data.k)); const how = methodText(meth);
    if (P.domain === 'Z') {
      const sols = [];
      for (let q = 0; q < flat.length; q += 2) { const X = BigInt(flat[q]), Y = BigInt(flat[q + 1]); for (const y of (Y ? [Y, -Y] : [Y])) { const v = P.vars.map(() => '0'); v[mo.data.xi] = (mo.data.flipX ? -X : X).toString(); v[mo.data.yi] = y.toString(); if (DE.verify(P, rationalTuple(v)).ok) sols.push(v); } }
      Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'Sage table', cert: `Proven complete list: Sage found a Mordell–Weil basis (rank ${r}, via ${how}), then every integral point by elliptic logarithms (precomputed: the table holds this curve, as it does most with $0 < |k| \\le ${mtN()}$). Independently, Bennett–Ghadermarzi solved $y^2 = x^3 + k$ for every $0 < |k| \\le 10^7$ through Thue equations${mo.data.k === -10000n ? ' (their published file skips $k = -10000$, so this one list has no outside check)' : ', and their list for this $k$ is the same'}.` });
    } else if (!anyCons) {
      const toUser = pt => { const v = P.vars.map(() => '0'); v[mo.data.xi] = DE.rstr(mo.data.flipX ? DE.rneg(pt.x) : pt.x); v[mo.data.yi] = DE.rstr(pt.y); return v; };
      const G = (gens || []).map(g => ({ x: DE.rParse(g[0]), y: DE.rParse(g[1]) }));
      // Torsion points: from the row when it has them. A row without them (the artifact's extension shards) must not read as
      // "no torsion" (Dot, 2026-12-09): at rank 0 every rational point is torsion, and by Nagell–Lutz every affine torsion point
      // of y^2 = x^3 + k is integral, so they are exactly the row's integral points; t - 1 of them must be there, else no verdict.
      let Tp = tors ? tors.map(g => ({ x: DE.rParse(g[0]), y: DE.rParse(g[1]) })) : null, torsHow = '';
      if (!Tp && r === 0) { const seen = new Set(), L = [];
        for (let q = 0; q < flat.length; q += 2) { const X = BigInt(flat[q]), Y = BigInt(flat[q + 1]); if (Y * Y !== X * X * X + mo.data.k) continue; for (const y of (Y ? [Y, -Y] : [Y])) { const key = X + ',' + y; if (!seen.has(key)) { seen.add(key); L.push({ x: DE.rParse(X.toString()), y: DE.rParse(y.toString()) }); } } }
        if (L.length === t - 1) { Tp = L; torsHow = ' They have integer coordinates (Nagell–Lutz), so they are the integral points of the table.'; } }
      const TpKnown = !!Tp; if (!Tp) Tp = [];
      if (r > 0 && G.length === r && TpKnown) {
        const sample = ecSample(G, Tp).map(toUser).filter(v => DE.verify(P, rationalTuple(v)).ok);
        const X = DE.varTex(P.vars[mo.data.xi]), Y = DE.varTex(P.vars[mo.data.yi]);
        const gtex = G.map((g, i) => `G_{${i + 1}} = ${DE.solTex(toUser(g))}`).join(',\\ ');
        const ttex = Tp.length ? `T \\in \\{O,\\ ${Tp.map(q => DE.solTex(toUser(q))).join(',\\ ')}\\}` : 'T = O';
        Object.assign(C, { verdict: 'infinite', order: 'sample', solutions: sample, vtext: `Infinitely many rational solutions: the Mordell–Weil rank is ${r}.`,
          param: [`P = ${G.map((_, i) => `n_{${i + 1}} G_{${i + 1}}`).join(' + ')} + T,\\quad n_i \\in \\mathbb{Z}`, gtex, ttex],
          cert: `Every rational point is such a combination, uniquely (Mordell–Weil; rank ${r} and a basis proven via ${how}). The sum is the chord-and-tangent law on $Y^2 = X^3 ${mo.data.k < 0n ? '-' : '+'} ${mo.data.k < 0n ? -mo.data.k : mo.data.k}$${mo.data.flipX ? ` (here $X = -${X}$, $Y = ${Y}$)` : ''}: for $P \\ne \\pm Q$ take $\\lambda = (Y_2 - Y_1)/(X_2 - X_1)$, for $P = Q$ take $\\lambda = 3X_1^2/(2Y_1)$; then $X_3 = \\lambda^2 - X_1 - X_2$ and $Y_3 = \\lambda(X_1 - X_3) - Y_1$. $O$ is the point at infinity.` });
      } else if (r > 0) Object.assign(C, { verdict: 'infinite', src: 'Sage table', vtext: `Infinitely many rational solutions: the Mordell–Weil rank is ${r}.`, cert: `Rank ${r} (proven, via ${how}; from the Analyzer's precomputed table, which holds no generators for this curve).` });
      else if (TpKnown && Tp.length === t - 1) { const sols = Tp.map(toUser).filter(v => DE.verify(P, rationalTuple(v)).ok);
        if (sols.length === t - 1) Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'Sage table', cert: `Rank 0 (proven, via ${how}): the rational points are exactly the torsion points, ${t - 1} of them besides the point at infinity.${torsHow}` }); }
    }
  }
  if (!C.final && !C.verdict && MT && P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 2) { // a x^2 + b x + c = d y^3: a Mordell curve after completing the square
    const ts = P.eqs[0].terms; let mr = null;
    for (const [xi, yi] of [[0, 1], [1, 0]]) {
      if (!ts.every(t => (t.e[yi] === 0 && t.e[xi] <= 2) || (t.e[xi] === 0 && t.e[yi] === 3))) continue;
      const co = (ex, ey) => { const t = ts.find(t => t.e[xi] === ex && t.e[yi] === ey); return t ? t.c : 0n; };
      const a = co(2, 0), b = co(1, 0), c = co(0, 0), d = -co(0, 3); if (!a || !d) continue; // a x^2 + b x + c - d y^3 = 0
      const s0 = 4n * a * d, D = b * b - 4n * a * c; let m = 1n; for (let q = 2n; q * q * q <= (s0 < 0n ? -s0 : s0); q++) if (s0 % (q * q * q) === 0n) m = q;
      const sX = s0 / (m * m), sY = s0 / (m * m * m), k = D * s0 * s0 / (m ** 6n);
      mr = { xi, yi, a, b, c, d, sX, sY, k, m }; break; }
    if (mr && mr.k !== 0n && mtGet(String(mr.k))) {
      const [r, t, meth, flat] = mtGet(String(mr.k)); const how = methodText(meth); const sols = [];
      for (let q = 0; q < flat.length; q += 2) { const X = BigInt(flat[q]), Y = BigInt(flat[q + 1]);
        if (X % mr.sX) continue; const y = X / mr.sX;
        for (const Yy of (Y ? [Y, -Y] : [Y])) { if (Yy % mr.sY) continue; const u = Yy / mr.sY; if ((u - mr.b) % (2n * mr.a)) continue; const x = (u - mr.b) / (2n * mr.a);
          const v = P.vars.map(() => '0'); v[mr.xi] = x.toString(); v[mr.yi] = y.toString(); if (DE.verify(P, rationalTuple(v)).ok && !sols.some(w => w.join() === v.join())) sols.push(v); } }
      const Xv = DE.varTex(P.vars[mr.xi]), Yv = DE.varTex(P.vars[mr.yi]);
      const lin = (cf, body) => cf === 1n ? body : `${cf}${body}`;
      Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'Sage table',
        cert: `Completing the square: with $u = ${lin(2n * mr.a, Xv)}${mr.b ? (mr.b > 0n ? ' + ' : ' - ') + (mr.b < 0n ? -mr.b : mr.b) : ''}$ the equation becomes $u^2 = ${4n * mr.a * mr.d}${Yv}^3 ${mr.b * mr.b - 4n * mr.a * mr.c < 0n ? '-' : '+'} ${(mr.b * mr.b - 4n * mr.a * mr.c) < 0n ? -(mr.b * mr.b - 4n * mr.a * mr.c) : mr.b * mr.b - 4n * mr.a * mr.c}$, and $X = ${mr.sX}${Yv}$, $Y = ${mr.sY}u$ turn it into the Mordell curve $Y^2 = X^3 ${mr.k < 0n ? '-' : '+'} ${mr.k < 0n ? -mr.k : mr.k}$. Every integer solution gives an integral point there, and those are known completely: Sage found a Mordell–Weil basis (rank ${r}, via ${how}), then every integral point by elliptic logarithms (precomputed: the table holds this curve, as it does most with $0 < |k| \\le ${mtN()}$; Bennett–Ghadermarzi solved $|k| \\le 10^7$). Mapping the ${flat.length / 2} integral points back and keeping the integer ones gives the list.` });
    }
  }
  if (!C.final && S.split) {
    const res = S.split.branches.map(b => ({ b, m: branchMordell(b) })); const splitEq = DE.varTex(S.split.vars[0]) + ',\\ ' + DE.varTex(S.split.vars[1]);
    if (res.every(x => x.m) && P.domain === 'Z') {
      const seen = new Set(), sols = []; for (const x of res) for (const u of x.m.pts) { const key = u.join(','); if (!seen.has(key)) { seen.add(key); sols.push(u); } }
      Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'Sage table',
        cert: `Case split: equation ${S.split.eqIndex + 1} factors into linear factors in $${splitEq}$, so every solution lies in one of ${res.length} cases. ${res.map(x => `Case $${x.b.rel}$: $${x.m.tex}$, a Mordell equation with ${x.m.pts.length ? x.m.pts.length + ' integer solution' + (x.m.pts.length > 1 ? 's' : '') : 'no integer solutions'}`).join('. ')}. Each Mordell equation is solved completely in the precomputed Sage table (Mordell–Weil basis, then all integral points by elliptic logarithms; $0 < |k| \\le ${mtN()}$); independently, Gebel–Pethő–Zimmer solved every $|k| \\le 10^4$ and Bennett–Ghadermarzi every $|k| \\le 10^7$.` });
    } else if (res.every(x => x.m) && P.domain === 'Q' && res.some(x => x.m.r > 0)) {
      const x = res.find(x => x.m.r > 0);
      Object.assign(C, { verdict: 'infinite', vtext: `Infinitely many rational solutions: one case is a Mordell curve of rank ${x.m.r}.`, cert: `Case split on equation ${S.split.eqIndex + 1}: in the case $${x.b.rel}$ the system becomes $${x.m.tex}$, whose Mordell–Weil rank is ${x.m.r} (precomputed Sage table), so it has infinitely many rational points.` });
    }
  }
  if (!C.final && fam('univariate') && P.eqs.length === 1) {
    const i = used[0]; const c = []; for (const t of eq.terms) c[t.e[i]] = (c[t.e[i]] || 0n) + t.c; for (let k = 0; k < c.length; k++) c[k] = c[k] || 0n;
    const rr = DE.uRatRoots(c); const roots = rr && (P.domain === 'Q' ? rr : rr.filter(r => r.d === 1n));
    if (roots) { const sols = roots.map(r => { const v = P.vars.map(() => DE.R(0n)); v[i] = r; return v; }).filter(v => DE.verify(P, v).ok && P.vars.length === 1).map(v => v.map(DE.rstr)); C.final = true; C.solutions = sols; C.verdict = sols.length ? 'complete' : 'none'; C.cert = 'Rational root theorem: every candidate p/q (p | constant term, q | leading coefficient) was tested exactly.'; }
  }
  if (!C.final && (fam('linear') || fam('linsys')) && P.domain === 'Z' && P.eqs.every(e => e.deg <= 1)) {
    const A = P.eqs.map(e => P.vars.map((_, i) => { const t = e.terms.find(t => t.e[i] === 1); return t ? t.c : 0n; }));
    const b = P.eqs.map(e => { const t = e.terms.find(t => DE.tdeg(t) === 0); return t ? -t.c : 0n; });
    const L = DE.solveLinearZ(A, b);
    if (!L) Object.assign(C, { final: true, verdict: 'none', cert: 'No integer solutions: the system is inconsistent over Z (Hermite normal form; for one equation, the gcd of the coefficients does not divide the constant).' });
    else {
      const params = L.basis.map((_, k) => `t_{${k + 1}}`);
      const rows = P.vars.map((v, i) => `${DE.varTex(v)} &= ${linRow(L.particular[i], L.basis.map(vec => vec[i]), params)}`);
      const anyCons = Object.values(S.cons).some(Boolean);
      const lsample = []; if (L.basis.length) { const ts = L.basis.length === 1 ? [[0], [1], [-1], [2], [-2]] : [[0, 0], [1, 0], [0, 1], [-1, 0], [0, -1], [1, 1], [1, -1]].map(t => t.concat(new Array(L.basis.length - 2).fill(0))); for (const tt of ts) { const v = L.particular.map((p, i) => (p + L.basis.reduce((s, vec, k) => s + BigInt(tt[k] || 0) * vec[i], 0n)).toString()); if (DE.verify(P, rationalTuple(v)).ok) lsample.push(v); } }
      Object.assign(C, { final: !anyCons, order: 'sample', verdict: L.basis.length ? (anyCons ? 'param' : 'infinite') : 'complete', solutions: L.basis.length ? lsample : [L.particular.map(String)], param: `\\begin{aligned}${rows.join('\\\\')}\\end{aligned}`, cert: L.basis.length ? `All integer solutions, with ${params.map(p => '$' + p + '$').join(', ')} ranging over the integers (unimodular column reduction).` + (anyCons ? ' The constraints cut this lattice down; the search below lists what survives.' : '') : 'Unique integer solution.' });
      if (L.basis.length && anyCons && (S.cons.positive || S.cons.nonneg)) linearBox(P, A, b, C);
      if (!C.final && L.basis.length && anyCons) { try { linearPoly(P, C, { a: L.particular.map(x => DE.R(x)), M: P.vars.map((_, i) => L.basis.map(vec => DE.R(vec[i]))), names: params, Z: true }); } catch (e) { console.warn('linear inequalities', e); } }
    }
  }
  if (!C.final && (fam('linear') || fam('linsys')) && P.domain === 'Q' && P.eqs.every(e => e.deg <= 1)) { try { linearQSolver(P, C); } catch (e) { console.warn('linear over Q', e); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && eq.deg === 3) { try { // cubic with one real point at infinity: slice along the asymptote
    const cs = DE.cubicSlices(P); const lf = cs && cs.solutions && liftFree(P, cs.solutions); if (lf && lf.free.length) Object.assign(C, lf.C, { cert: `${lf.C.cert} The values of ${lf.usedList} come from the cubic: ${cubicCert(cs)}` });
    else if (cs && cs.solutions) { const sols = cs.solutions.filter(v => DE.verify(P, rationalTuple(v)).ok);
      Object.assign(C, { final: true, slices: true, freeOK: !freeVarsOf(P).length, verdict: sols.length ? 'complete' : 'none', solutions: sols,
        cert: `Proven complete. ${cubicCert(cs)}` }); } } catch (e) { console.warn('slices', e); } }
  if (!C.final && !C.verdict) { try { theoremSolver(P, C); } catch (e) { console.warn('theorem', e); } }
  if (!C.final && !C.verdict) { try { lebesgueNagellSolver(P, C); } catch (e) { console.warn('Lebesgue-Nagell', e); } }
  if (!C.final && !C.verdict) { try { bremnerSolver(P, C); } catch (e) { console.warn('bremner', e); } }
  if (!C.final && !C.verdict) { try { linElimSolver(P, C); } catch (e) { console.warn('linear elimination', e); } }
  const bq = fam('binquad');
  if (!C.final && bq && P.domain === 'Z') {
    const d = bq.data;
    if (d.D < 0n && P.eqs.length === 1) S.bqPending = d;
    const pellish = d.b === 0n && d.d === 0n && d.e === 0n && d.a === 1n && d.c < 0n && (d.f === -1n || d.f === 1n) && !DE.isSquare(-d.c);
    if (!C.final && pellish) {
      const D = -d.c, N = -d.f; let pf = null, big = null;
      // x^2 - D y^2 = 1 with a square factor in D: describe the unit as a power of D0's (computed fast, mod f); a unit with
      // hundreds of digits is shown abbreviated, never printed in full
      if (N === 1n) { try { const pb = DE.pellBySquare(D, Date.now() + 4000, 300000); if (pb && pb.x != null) { if (pb.digitsX > BIG_DIGITS) big = pb; else pf = { x: pb.x, y: pb.y, minusOne: null }; } } catch (e) { /* fall back below */ } }
      if (!pf && !big) { try { pf = DE.pellFundamental(D, Date.now() + 4000); } catch (e) { pf = null; } }
      if (pf && N === 1n && pf.x.toString().length > BIG_DIGITS) { big = { x: pf.x, y: pf.y, digitsX: pf.x.toString().length, digitsY: pf.y.toString().length }; big.R = (DE.log10Big(pf.x) + Math.log10(2)) * Math.LN10; pf = null; }
      if (big) {
        const X = DE.varTex(P.vars[d.i]), Y = DE.varTex(P.vars[d.j]); const ok = big.x * big.x - D * big.y * big.y === 1n;
        const toV = (a, b) => { const v = P.vars.map(() => '0'); v[d.i] = String(a); v[d.j] = String(b); return v; };
        const pw = big.k ? [`P:Since $${D} = ${big.f}^2 \\cdot ${big.D0}$, $(${X}, ${big.f}${Y})$ solves $X^2 - ${big.D0}Y^2 = 1$ with $Y$ divisible by $${big.f}$. So $\\varepsilon = \\varepsilon_0^{${big.k}}$, where $\\varepsilon_0 = x_0 + y_0\\sqrt{${big.D0}}$ is the fundamental solution of $X^2 - ${big.D0}Y^2 = 1$ (from the continued fraction of $\\sqrt{${big.D0}}$), with $x_0 = ${abbrevTex(big.x0)}$ and $y_0 = ${abbrevTex(big.y0)}$, and ${big.k} is the smallest power whose $Y$ is divisible by $${big.f}$ (found by computing modulo $${big.f}$).`] : [];
        Object.assign(C, { verdict: 'infinite', order: 'sample', solutions: [toV(1, 0), toV(-1, 0)].filter(v => DE.verify(P, rationalTuple(v)).ok),
          vtext: `Infinitely many solutions; the general solution is below. The fundamental solution is shown abbreviated: its ${P.vars[d.i]} has ${big.digitsX.toLocaleString('en-US')} digits.`,
          param: [`${X} + ${Y}\\sqrt{${D}} = \\pm\\,\\varepsilon^{k},\\quad k \\in \\mathbb{Z},`, `P:where $\\varepsilon = ${X}_1 + ${Y}_1\\sqrt{${D}}$ is the fundamental solution: $${X}_1 = ${abbrevTex(big.x)}$ (${big.digitsX.toLocaleString('en-US')} digits) and $${Y}_1 = ${abbrevTex(big.y)}$ (${big.digitsY.toLocaleString('en-US')} digits). Its regulator is $\\log\\varepsilon \\approx ${big.R.toFixed(3)}$.${ok ? ` The Analyzer checked $${X}_1^2 - ${D}\\,${Y}_1^2 = 1$ exactly.` : ''}`,
            { full: 'pell:' + D, filename: `pell-${D}-fundamental-solution.txt`, textFn: () => fullText([`The fundamental solution of ${P.vars[d.i]}^2 - ${D} ${P.vars[d.j]}^2 = 1, every digit (${big.digitsX} and ${big.digitsY} digits).`, FULL_BY], [[P.vars[d.i], String(big.x)], [P.vars[d.j], String(big.y)]]) }, ...pw],
          cert: `Pell's equation: every solution is ± a power of the fundamental solution (Lagrange). Its digits are computed exactly but only the first and last 20 are shown.` });
      }
      if (pf) {
        const X = DE.varTex(P.vars[d.i]), Y = DE.varTex(P.vars[d.j]);
        const toV = s => { const v = P.vars.map(() => '0'); v[d.i] = s[0].toString(); v[d.j] = s[1].toString(); return v; };
        const unit = N === 1n ? [pf.x, pf.y] : pf.minusOne ? [pf.minusOne.x, pf.minusOne.y] : null;
        if (unit) {
          const [a1, b1] = unit; const seq = []; let [xk, yk] = N === 1n ? [1n, 0n] : [a1, b1];
          const step = N === 1n ? [a1, b1] : [pf.x, pf.y]; // +1: multiply by the unit; -1: by its square
          while (seq.length < 6 && xk.toString().length <= 160) { seq.push([xk, yk]); [xk, yk] = [step[0] * xk + D * step[1] * yk, step[1] * xk + step[0] * yk]; }
          const sols = []; for (const [x, y] of seq) for (const sx of [1n, -1n]) for (const sy of [1n, -1n]) { const v = toV([sx * x, sy * y]); if (!sols.some(w => w.join() === v.join()) && DE.verify(P, rationalTuple(v)).ok) sols.push(v); }
          const [s0, s1] = step;
          Object.assign(C, { verdict: 'infinite', order: 'ordered', orderKey: d.i, solutions: sols,
            param: [`${X} + ${Y}\\sqrt{${D}} = \\pm\\left(${a1} + ${b1 === 1n ? '' : b1}\\sqrt{${D}}\\right)^{${N === 1n ? 'k' : '2k+1'}},\\quad k \\in \\mathbb{Z}`, `P:or step by step, from $(${X}_0, ${Y}_0) = (${N === 1n ? '1, 0' : a1 + ', ' + b1})$:`, `${X}_{k+1} = ${s0}\\,${X}_k + ${s1 * D}\\,${Y}_k,`, `${Y}_{k+1} = ${s1}\\,${X}_k + ${s0}\\,${Y}_k`],
            cert: N === 1n ? `Pell's equation: the fundamental solution comes from the continued fraction of √${D}, and every solution is ± a power of it (Lagrange). Negative powers give the sign changes of ${'$' + Y + '$'}. The recurrence lists the solutions with ${'$' + X + ', ' + Y + ' \\ge 0$'} in increasing order.` : `Negative Pell equation: solvable because the continued fraction of √${D} has odd period; the solutions are ± the odd powers of the fundamental unit of norm −1, listed in increasing order by the recurrence.` });
        }
        else Object.assign(C, { final: true, verdict: 'none', cert: `x² − ${D}y² = −1 has no solutions: the continued fraction of √${D} has even period, so no unit of norm −1 exists.` });
      }
    }
  }
  if (!C.final && !C.verdict && bq && P.domain === 'Z' && P.eqs.length === 1 && bq.data.D >= 0n) S.bqPending = bq.data;
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && P.eqs[0].deg === 2 && P.vars.length === 3 && !DE.isHomog(P.eqs[0])) S.qsPending = true;
  if (!C.final && !C.verdict && !S.bqPending && P.eqs.length === 1 && P.eqs[0].deg === 2 && P.vars.length >= 2 && (P.domain === 'Q' || (DE.isHomog(P.eqs[0]) && P.vars.length >= 3))) S.qdPending = true;
  const mk = fam('markov');
  if (!C.final && mk && P.domain === 'Z' && P.eqs.length === 1) hurwitzSolver(P, mk.data, C);
  const ts = fam('twosquares');
  if (!C.final && ts && P.domain === 'Z') {
    const N = DE.formPlusConst(eq).m; const pairs = DE.sumTwoSquares(N);
    if (pairs) { const [i, j] = used; const out = new Set(); for (const [a, b] of pairs) for (const [u, v] of [[a, b], [b, a]]) for (const su of [1n, -1n]) for (const sv of [1n, -1n]) { const val = P.vars.map(() => '0'); val[i] = (su * u).toString(); val[j] = (sv * v).toString(); if (DE.verify(P, rationalTuple(val)).ok) out.add(val.join('|')); } const sols = [...out].map(s => s.split('|')); Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, cert: `Checked every ${DE.varTex(P.vars[i])} with ${DE.varTex(P.vars[i])}² ≤ ${N}.` }); }
  }
  const s34 = fam('threesquares') || fam('foursquares');
  if (!C.final && s34 && P.domain === 'Z' && P.eqs.length === 1) sumSquaresSolver(P, eq, C);
  if (!C.final && !C.verdict && P.domain === 'Z') { let ps = null, el = null; try { ps = DE.prodSplit(P);
      if (!ps && P.eqs.length > 1) { const L = DE.linearElim(P); // linear unknowns first: x + y + z = 3 and a cubic
        if (L && L.d.every(x => x === 1n) && !L.kern && L.residual.length === 1) { const P2 = DE.buildProblem([DE.termsText(L.residual[0], P.vars).replace(/\*\*/g, '^') + ' = 0'], { domain: 'Z' });
          if (P2.ok && L.free.every(j => P2.vars.includes(P.vars[j])) && P2.vars.length === L.free.length) { const p2 = DE.prodSplit(P2);
            if (p2 && p2.solutions && !p2.zero) { const lift = v => L.at(L.free.map(j => BigInt(v[P2.vars.indexOf(P.vars[j])])), []).map(DE.rstr);
              const all = []; for (const v of p2.solutions) { const w = lift(v); try { if (DE.verify(P, rationalTuple(w)).ok) all.push(w); } catch (e) { /* no */ } }
              const V0 = P.vars.map(DE.varTex); el = { P2, pre: `$${L.pure.map(p => V0[p]).join(', ')}$ occur${L.pure.length === 1 ? 's' : ''} only linearly: $${L.pure.map((p, j) => `${V0[p]} = ${L.ell[j].num.length ? DE.termsTex(L.ell[j].num, P.vars) : '0'}`).join(',\\ ')}$, which leaves $${DE.termsTex(L.residual[0], P.vars)} = 0$. ` };
              ps = Object.assign({}, p2, { solutions: all }); } } } }
    } catch (e) { console.warn('product split', e); }
    if (ps && ps.solutions) { const PP = el ? el.P2 : P; const uT = (cs, v) => { const parts = []; for (let k = cs.length - 1; k >= 0; k--) { const a = BigInt(cs[k]); if (!a) continue; const m = k === 0 ? '' : k === 1 ? v : v + '^{' + k + '}'; const mag = a < 0n ? -a : a; parts.push((a < 0n ? '-' : '+') + (m && mag === 1n ? '' : String(mag)) + m); } let t = parts.join(' '); if (t[0] === '+') t = t.slice(1); return t.replace(/^-/, '-').replace(/ ([+-])/g, ' $1 '); };
      const fac = ps.factors.map((cs, q) => cs.length === 2 && BigInt(cs[1]) === 1n && !BigInt(cs[0]) ? DE.varTex(PP.vars[q]) : '(' + uT(cs, DE.varTex(PP.vars[q])) + ')').join('');
      const anyC = Object.values(S.cons).some(Boolean);
      const how = ps.zero ? `none of the factors has an integer root, so the product is never $0$` : ps.indivisible ? `the factors have integer coefficients with a common content that does not divide the right side, so there are no integer solutions` : `each factor is an integer dividing $${ps.N}$, so running through the divisors of $${ps.N}$ (and the integer roots of each factor minus a divisor) gives all ${ps.all} integer solution${ps.all === 1 ? '' : 's'}${anyC || el ? `, of which ${ps.solutions.length} meet${ps.solutions.length === 1 ? 's' : ''} the constraints` : ''}`;
      Object.assign(C, { final: true, verdict: ps.solutions.length ? 'complete' : 'none', solutions: ps.solutions, prodSplit: el ? null : { vars: P.vars.slice(), factors: ps.factors, N: ps.N, shift: ps.shift },
        cert: `${el ? el.pre : ''}Factor and split: adding $${ps.shift}$ to both sides${BigInt(ps.C) ** BigInt(PP.vars.length - 1) === 1n ? '' : ' and rescaling'}, the equation becomes $${fac} = ${ps.N}$, a product of one-variable factors. Then ${how}.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1) { let ds = null; try { ds = DE.divSplit(P); } catch (e) { console.warn('divisor split', e); }
    if (ds) { const v = DE.varTex(ds.v); const HOW = { binquad: 'a binary quadratic, solved completely', product: 'a product of one-variable factors equal to a constant', box: 'bounded, searched exhaustively', form: 'a binary form with a linear factor', order: 'bounded by ordering the variables', roots: 'an equation in one variable', constant: 'impossible', divides: 'split again the same way' };
      const cs = ds.cases.map(c => `$${v} = ${c.v}$: ${HOW[c.how] || c.how}${c.how === 'constant' ? '' : ` (${c.count} solution${c.count === 1 ? '' : 's'})`}`).join('; ');
      Object.assign(C, { final: true, verdict: ds.solutions.length ? 'complete' : 'none', solutions: ds.solutions,
        cert: `Every term except the constant contains $${v}$, so $${v}$ divides $${ds.N}$. ${ds.cases.length ? `The allowed values give these cases: ${cs}.` : 'No allowed value is left.'}` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z') { let bt = null; try { bt = DE.binomialThue(P); } catch (e) { console.warn('binomial Thue', e); }
    if (bt) { const V = P.vars.map(DE.varTex), nn = bt.n; const F = `${bt.A === '1' ? '' : bt.A === '-1' ? '-' : bt.A}${V[0]}^{${nn}} ${bt.B.startsWith('-') ? '-' : '+'} ${bt.B.replace('-', '') === '1' ? '' : bt.B.replace('-', '')}${V[1]}^{${nn}} = ${bt.m}`;
      const cnt = bt.solutions.length;
      if (bt.indivisible) Object.assign(C, { final: true, verdict: 'none', solutions: [], cert: `The coefficients of $${V[0]}^{${nn}}$ and $${V[1]}^{${nn}}$ have a common factor that does not divide the right side.` });
      else Object.assign(C, { final: true, verdict: cnt ? 'complete' : 'none', solutions: bt.solutions, basis: bt.trivialAB ? undefined : 'cited', relies: bt.trivialAB ? undefined : ['Bennett\'s theorem (2001): $|aX^n - bY^n| = 1$ has at most one solution in positive integers'],
        cert: `${bt.g !== '1' ? `Dividing by $${bt.g}$, the` : 'The'} equation is $${F}$. A solution with ${V[0]} and ${V[1]} both nonzero gives positive integers $X = |${V[0]}|$, $Y = |${V[1]}|$ with $|${bt.A.replace('-', '')}X^{${nn}} - ${bt.B.replace('-', '')}Y^{${nn}}| = 1$ (if the two terms had the same sign, the left side would be at least 2). ` +
          (bt.trivialAB ? `Two different positive $${nn}$th powers differ by more than $1$, so there is no such solution.` : `By Bennett's theorem this has at most one solution in positive integers, and the Analyzer found it: $(X, Y) = (${bt.positive.join(', ')})$. So the solutions are the sign choices of $(${bt.positive.join(', ')})$ that satisfy the equation, together with those having a zero coordinate.`) });
    } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1) { let bs = null; try { bs = DE.bennettSkinner(P); } catch (e) { console.warn('Bennett–Skinner', e); }
    if (bs) { const cnt = bs.solutions.length, dm = bs.C === '1'; const cT = bs.C === '1' ? '' : bs.C;
      const thm = dm ? `By the theorem of Darmon–Merel (1997), for $n \\ge 4$ the equation $X^n + Y^n = Z^2$ has no solution in nonzero pairwise coprime integers` : `By Bennett–Skinner (2004), Theorem 1.1, for $n \\ge 4$ and $C \\in \\{2, 3, 5, 6, 10, 11, 13, 17\\}$ the equation $X^n + Y^n = CZ^2$ has no solution in nonzero pairwise coprime integers with $|XY| > 1$, apart from $(n, C) = (4, 17)$ and $(n, C, X, Y, Z) = (5, 2, 3, -1, \\pm 11)$, $(5, 11, 3, 2, \\pm 5)$ with $X$ and $Y$ in either order`;
      const pre = bs.kind === 3 ? `${bs.sub ? `With $X = ${bs.X}$, $Y = ${bs.Y}$, $Z = ${bs.Z}$ the` : 'The'} equation is $X^{${bs.d}} + Y^{${bs.d}} = ${cT}Z^2$. Since $${bs.C}$ is squarefree and the exponent is at least $4$, a prime dividing two of $X, Y, Z$ divides the third, so a primitive solution is pairwise coprime. `
        : `With $X = ${bs.X}$, $Y = ${bs.Y}$, $Z = ${bs.Z}$ the equation is $X^{${bs.d}} + Y^{${bs.d}} = ${cT}Z^2$, and $X, Y, Z$ are pairwise coprime because $Y = \\pm 1$. `;
      const post = bs.kind === 3 ? ` So every primitive solution has $|XY| \\le 1$${bs.exc ? ' or is one of the listed exceptions' : ''}; the Analyzer checked each of these candidates exactly.`
        : ` So $|X| \\le 1$${bs.exc ? ' or $X = 3$' : ''}, which leaves finitely many values of $${bs.xv}$; the Analyzer checked each exactly.`;
      Object.assign(C, { final: true, verdict: cnt ? 'complete' : 'none', solutions: bs.solutions, basis: 'cited', relies: [dm ? 'Darmon–Merel (1997): $X^n + Y^n = Z^2$ has no nontrivial primitive solutions for $n \\ge 4$' : 'Bennett–Skinner (2004), Theorem 1.1, on $X^n + Y^n = CZ^2$'], cert: pre + thm + '.' + post }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 2) { let sp = null; try { sp = DE.coprimeSplit(P, Date.now() + 4000); } catch (e) { console.warn('coprime split', e); }
    if (sp) { const nn = sp.n, cnt = sp.solutions.length; const co = (c, v, first) => { const neg = c.startsWith('-'), mag = c.replace('-', ''); return `${neg ? (first ? '-' : '- ') : first ? '' : '+ '}${mag === '1' ? '' : mag}${v}^{${nn}}`; };
      const mg = c => c.replace('-', '') === '1' ? '' : c.replace('-', '');
      const HOW = cs => cs.how === 'bennett' ? `Bennett: $(|u|, |v|) = (${cs.pos.join(', ')})$ is the only pair of positive integers with $|${mg(cs.ca)}u^{${nn}} - ${mg(cs.cb)}v^{${nn}}| = 1$` : cs.how === 'powers' ? `two positive $${nn}$th powers never differ by $1$, so $uv = 0$` : cs.how === 'sign' ? 'both terms have the same sign, so $uv = 0$' : cs.how === 'local' ? `no solution modulo $${cs.m}$` : 'the coefficients have a common factor';
      const list = sp.cases.map(cs => `$(A, B) = (${cs.A}, ${cs.B})$: $${co(cs.ca, 'u', true)} ${co(cs.cb, 'v', false)} = ${cs.rhs}$ (${HOW(cs)})`).join('; ');
      const Mt = sp.M === '1' ? '' : sp.M === '-1' ? '-' : sp.M;
      Object.assign(C, { final: true, verdict: cnt ? 'complete' : 'none', solutions: sp.solutions, ...(sp.cited ? { basis: 'cited', relies: ['Bennett\'s theorem (2001): $|aX^n - bY^n| = 1$ has at most one solution in positive integers'] } : {}),
        cert: `Coprime factors. The equation is $(${sp.L1})(${sp.L2}) = ${Mt}${sp.y}^{${nn}}$. An integer combination of the two factors equals $1$, so they are coprime for every integer $${sp.x}$. If $${sp.y} \\ne 0$, each prime power in the right side therefore lies in one factor: $${sp.L1} = Au^{${nn}}$ and $${sp.L2} = Bv^{${nn}}$, where $|AB|$ is ${sp.primes.length ? `built from the prime powers of $${sp.M.replace('-', '')}$` : '$1$'}${nn % 2 ? '' : ' and the signs of $A$, $B$ are free'}. Eliminating $${sp.x}$ leaves a two-term equation in $u, v$ for each choice. ${list}. Each solution $(u, v)$ gives back $${sp.x}$ and then $${sp.y}$; together with the solutions having $${sp.y} = 0$ this is the complete list, and the Analyzer verified every member.${sp.cited ? ' Bennett\'s theorem (2001) says that $|aX^n - bY^n| = 1$ has at most one solution in positive integers when $n \\ge 3$.' : ''}` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && S.cons.positive && P.eqs.length === 1 && P.vars.length === 3) { let vd = null; try { vd = DE.vietaDescent(P); } catch (e) { console.warn('Vieta', e); }
    if (vd && !vd.fundamental.length) { const V = P.vars.map(DE.varTex);
      Object.assign(C, { final: true, verdict: 'none', solutions: [], vieta: vd,
        cert: `Vieta jumping. The equation is symmetric and quadratic in each variable with leading coefficient $${vd.a}$. Take a positive solution with $${V[0]} \\ge ${V[1]} \\ge ${V[2]}$ and $${V[0]}$ largest; the other root $${V[0]}'$ of the quadratic in $${V[0]}$ is an integer (the sum of the roots is an integer) and positive (their product is a positive polynomial in $${V[1]}, ${V[2]}$ divided by $${vd.a}$). If $${V[0]}' < ${V[0]}$, replacing $${V[0]}$ by $${V[0]}'$ gives a positive solution with a smaller sum, so descending ends at a fundamental solution, where $${V[1]} \\le ${V[0]} \\le ${V[0]}'$. There, putting $${V[0]} = ${V[1]}$ into the equation gives a value $\\ge 0$ ($${V[1]}$ is not between the roots) and $${V[1]}$ lies left of the vertex. Substituting $${V[2]} = Z + t$, $${V[1]} = ${V[2]} + s$ shows by coefficient signs that one of these fails for every $${V[2]} \\ge ${vd.Z}$${vd.bounds.length ? `, and for each smaller $${V[2]}$ the same test bounds $${V[1]}$ (${vd.bounds.map(b => `$${V[2]} = ${b[0]}$: $${V[1]} < ${b[1]}$`).join(', ')}); every remaining case was solved exactly, and none is a fundamental solution` : ''}. So there is no fundamental solution, hence no positive solution at all.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 2) { let rg = null; try { rg = DE.rungeSquares(P); } catch (e) { console.warn('Runge', e); }
    if (rg) { const V = P.vars.map(DE.varTex), x = V[rg.ix], y = V[rg.iy]; const Yt = rg.k === 1 ? y : `${y}^{${rg.k}}`;
      const poly = cs => DE.termsTex(cs.map((c, i) => ({ c: BigInt(c), e: P.vars.map((_, j) => j === rg.ix ? i : 0) })).filter(t => t.c).reverse(), P.vars);
      const Tt = rg.T.map((c, i) => ({ c, i })).filter(z => z.c !== '0').reverse().map((z, j) => { const neg = z.c.startsWith('-'); const a = neg ? z.c.slice(1) : z.c; const fr = a.includes('/') ? `\\tfrac{${a.split('/')[0]}}{${a.split('/')[1]}}` : a; const body = z.i === 0 ? fr : (a === '1' ? '' : fr) + (z.i === 1 ? x : `${x}^{${z.i}}`); return (j ? (neg ? ' - ' : ' + ') : neg ? '-' : '') + body; }).join('');
      const a = BigInt(rg.a), b = BigInt(rg.b); const W = (a === 1n && !b ? Yt : `${2n * a === 1n ? '' : 2n * a}${Yt}${b ? (b > 0n ? ' + ' + b : ' - ' + -b) : ''}`);
      const n = rg.solutions.length;
      Object.assign(C, { final: true, verdict: n ? 'complete' : 'none', solutions: rg.solutions, runge: rg,
        cert: `Runge's method (squeezing between consecutive squares). With $W = ${W}$ the equation reads $W^2 = ${poly(rg.Q)}$. The polynomial part of its square root is $T = ${Tt}$, and with $d = ${rg.d}$ the difference $d^2(${poly(rg.Q)}) - (dT)^2 = ${poly(rg.Rm)}$ has lower degree than $T$. Both $dW$ and $dT$ are integers, so if $|dW| \\ne |dT|$ then $|${poly(rg.Rm)}| = |(dW)^2 - (dT)^2| \\ge |dW| + |dT| \\ge |dT|$, which fails once $|${x}| > ${rg.X0}$ (a root bound for $(dT)^2 - (${poly(rg.Rm)})^2$); and $|dW| = |dT|$ would make $(dW)^2 - (dT)^2 = ${poly(rg.Rm)}$ vanish. So $|${x}| \\le ${rg.X0}$${rg.Rm.length > 1 ? ` or $${x}$ is a root of $${poly(rg.Rm)}$` : ''}; every such $${x}$ was checked exactly${n ? `, giving the ${n} solution${n === 1 ? '' : 's'} listed` : ', and none gives a solution'}.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 2 && P.vars.length === 4 && S.cons.positive) { let sg = null; try { sg = DE.squareGapSystem(P); } catch (e) { console.warn('square gaps', e); }
    if (sg) { const V = x => DE.varTex(x); const Lt = g => g.L.map(t => (t.c === '1' ? '' : t.c) + V(t.v)).join(' + '); const nS = sg.solutions.length;
      const g1 = sg.gaps[0], g2 = sg.gaps[1];
      Object.assign(C, { final: true, verdict: nS ? 'complete' : 'none', solutions: sg.solutions,
        cert: `Squeeze between consecutive squares. $${V(g1.w)}^2 = ${V(g1.s)}^2 + ${Lt(g1)} > ${V(g1.s)}^2$, so $${V(g1.w)} = ${V(g1.s)} + d$ with $d \\ge 1$ and $${Lt(g1)} = d(2${V(g1.s)} + d)$; likewise $${V(g2.w)} = ${V(g2.s)} + e$ with $${Lt(g2)} = e(2${V(g2.s)} + e)$. If $d, e \\ge 2$, then $${Lt(g1)} \\ge 4${V(g1.s)} + 4$ and $${Lt(g2)} \\ge 4${V(g2.s)} + 4$, which no positive values satisfy (Fourier–Motzkin elimination). So $d = 1$ or $e = 1$: then $${Lt(g1)} = 2${V(g1.s)} + 1$ (or $${Lt(g2)} = 2${V(g2.s)} + 1$), and the system that is left was solved completely by eliminating an unknown (${sg.branches.map(b => `${b.count} solution${b.count === 1 ? '' : 's'} with ${b.k ? 'e' : 'd'} = 1`).join(', ')}).` }); } }
  if (!C.final && !C.verdict) { try { singularCubicQ(P, C); } catch (e) { console.warn('singular cubic', e); } }
  if (!C.final && !C.verdict && P.eqs.length >= 2) { let zd = null; try { zd = DE.zeroDimSolve(P); } catch (e) { console.warn('finite system', e); }
    if (zd) { const what = P.domain === 'Q' ? 'rational' : 'integer';
      Object.assign(C, { final: true, verdict: zd.solutions.length ? 'complete' : 'none', solutions: zd.solutions,
        cert: `The system has finitely many solutions, found by elimination. Each step is a necessary condition, and every rational value it allows is followed up: ${zd.steps.join('; ')}. Each value found is substituted and the smaller system is treated the same way, until every unknown is determined. The candidates were then checked in the original equations: ${zd.solutions.length ? `the ${what} solutions${Object.values(S.cons).some(Boolean) ? ' meeting the constraints' : ''} are exactly the ones listed` : `none is ${P.domain === 'Q' ? 'a' : 'an'} ${what} solution${Object.values(S.cons).some(Boolean) ? ' meeting the constraints' : ''}`}.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length >= 2 && (S.cons.positive || S.cons.nonneg) && !P.exclusions.length) { let ob = null; try { ob = DE.sysOrderBound(P, { timeMs: 1500 }); } catch (e) { console.warn('system bound', e); }
    if (ob) Object.assign(C, { final: true, verdict: ob.solutions.length ? 'complete' : 'none', solutions: ob.solutions, cert: `Complete: ${ob.reason}.` }); }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 2 && P.vars.length === 3) { let el = null; try { el = DE.elimSolve(P); } catch (e) { console.warn('eliminate', e); }
    if (el) { const u = DE.varTex(el.u); const T = DE.termsTex(el.reduced.map(t => ({ c: BigInt(t.c), e: t.e })), el.vars2); const nS = el.solutions.length;
      const HOW = { disc: 'as a quadratic in one unknown whose discriminant must be a square', binquad: 'as a binary quadratic', product: 'as a product of one-variable factors', box: 'in a bounded box', order: 'by ordering the unknowns', divides: 'by a divisor split', form: 'by a linear factor of its form', roots: 'in one unknown' };
      Object.assign(C, { final: true, verdict: nS ? 'complete' : 'none', solutions: el.solutions,
        cert: `Equation ${el.eq + 1} is linear in $${u}$ with a constant coefficient. Substituting it into the other equation (and clearing the denominator) leaves $${T} = 0$ in two unknowns, solved completely ${HOW[el.how] || ''}. Each of its solutions gives $${u}$; those where $${u}$ is an integer meeting the constraints are the solutions.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 3 && (S.cons.positive || S.cons.nonzero)) { let dq = null; try { dq = DE.discQuartic(P); } catch (e) { console.warn('discriminant quartic', e); }
    if (dq) { const v = DE.varTex(dq.v), x = DE.varTex(dq.x), y = DE.varTex(dq.y), V = dq.k === 2 ? `${v}^2` : v; const cf = (c, m) => { const b = BigInt(c); return (b < 0n ? ' - ' : ' + ') + ((b < 0n ? -b : b) === 1n ? '' : String(b < 0n ? -b : b)) + m; };
      const D = `${dq.a === '1' ? '' : dq.a}${x}^4${dq.b !== '0' ? cf(dq.b, `${x}^2${y}^2`) : ''}${cf(dq.c, `${y}^4`)}`;
      Object.assign(C, { final: true, verdict: 'none', solutions: [],
        cert: `As an equation in $${V}$ it is quadratic with constant leading coefficient $${dq.A}$, so its discriminant $${D}$ must be a perfect square $w^2$. The curve $w^2 = ${D}$ maps to an elliptic curve of rank 0 (2-isogeny descent; see the even-quartic method), so its rational points are the torsion pullbacks, and every one has $${x} = 0$ or $${y} = 0$. The constraints rule out a zero, so there are no solutions.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 2) { let sqz = null; try { sqz = DE.squareSqueeze(P); } catch (e) { console.warn('square squeeze', e); }
    if (sqz) { const lin = L => DE.termsTex([{ c: BigInt(L[0]), e: [1, 0] }, { c: BigInt(L[1]), e: [0, 1] }].filter(t => t.c), P.vars);
      const H = DE.termsTex([{ c: BigInt(sqz.H[0]), e: [1, 0] }, { c: BigInt(sqz.H[1]), e: [0, 1] }, { c: BigInt(sqz.H[2]), e: [0, 0] }].filter(t => t.c), P.vars) || '0';
      const G = DE.termsTex([{ c: BigInt(sqz.G[0]), e: [2, 0] }, { c: BigInt(sqz.G[1]), e: [1, 1] }, { c: BigInt(sqz.G[2]), e: [0, 2] }].filter(t => t.c), P.vars);
      const k = sqz.k === '1' ? '' : sqz.k === '-1' ? '-' : sqz.k; const a = lin(sqz.L1), b = lin(sqz.L2); const nS = sqz.solutions.length;
      Object.assign(C, { final: true, verdict: nS ? 'complete' : 'none', solutions: sqz.solutions,
        cert: `The equation reads $${k}\\left(${G}\\right)^2 = ${H}$, and $${G} = ${sqz.sgn === '-1' ? '-' : ''}(${a})(${b})$. On the lines $${a} = 0$ and $${b} = 0$ it becomes an equation in one variable, solved exactly. Elsewhere both factors are nonzero integers, so $|${G}| \\ge m = \\max(|${a}|, |${b}|)$, while the right side is at most a constant times $m$ (write $${DE.varTex(P.vars[0])}, ${DE.varTex(P.vars[1])}$ in terms of the two factors). The square of the left side outgrows the right side once $m > ${sqz.M}$, and every pair of factor values with $m \\le ${sqz.M}$ was checked.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 2) { let d2 = null; try { d2 = DE.discSquare2(P); } catch (e) { console.warn('discriminant 2', e); }
    if (d2) { const v = DE.varTex(d2.v), w = DE.varTex(d2.w); const ut = cs => { const t = []; for (let k = cs.length - 1; k >= 0; k--) { const a = BigInt(cs[k]); if (!a) continue; const m = k === 0 ? '' : k === 1 ? w : `${w}^{${k}}`; const g = a < 0n ? -a : a; t.push((a < 0n ? '-' : t.length ? '+' : '') + (g === 1n && m ? '' : String(g)) + m); } return t.join(' ') || '0'; };
      const par = cs => cs.filter(x => x !== '0').length > 1 ? `(${ut(cs)})` : ut(cs);
      const Ssq = d2.S.length > 1 ? `${par(d2.S)}^2` : ''; const nS = d2.solutions.length;
      const howT = d2.how === 'bounded' ? `it is negative once $|${w}| > ${d2.bound}$, and every value up to there was checked` : d2.how === 'factor' ? `its leading coefficient is a square, so $${ut(d2.G)} = s^2$ factors as a difference of squares` :
        `its leading coefficient is a square, so it lies strictly between the squares of two consecutive integer polynomials in $${w}$ once $|${w}| > ${d2.bound}$ (Runge's argument), and every value up to there was checked`;
      Object.assign(C, { final: true, verdict: nS ? 'complete' : 'none', solutions: d2.solutions,
        cert: (d2.divided ? `Since no variable is $0$, divide out the common factor $${DE.termsTex([{ c: 1n, e: d2.divided }], P.vars)}$. ` : '') +
          `As an equation in $${v}$ it reads $${par(d2.A)}${v}^2 ${d2.B.some(x => x !== '0') ? '+ ' + par(d2.B) + v : ''} + ${par(d2.C)} = 0$. Where the leading coefficient is nonzero, the discriminant ${Ssq ? `$${Ssq}\\,(${ut(d2.G)})$` : `$${ut(d2.G)}$`} must be a perfect square, so${Ssq ? ` (away from the roots of $${ut(d2.S)}$)` : ''} $${ut(d2.G)}$ must be a square: ${howT}. Those values of $${w}$, and those where the leading coefficient${Ssq ? ' or the square factor' : ''} vanishes, were each solved exactly for $${v}$.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && (S.cons.positive || S.cons.nonzero)) { let ds = null; try { ds = DE.discSquare(P); } catch (e) { console.warn('discriminant', e); }
    if (ds) { const V = P.vars.map(DE.varTex), v = V[ds.v], w = V[ds.w];
      const Dtex = DE.termsTex(ds.D.map(t => ({ c: BigInt(t.c), e: t.e })), P.vars);
      const mono = ds.mono.map((k, i) => k ? (k === 2 ? V[i] : `${V[i]}^{${k / 2}}`) : '').join('');
      const Gtex = DE.termsTex(ds.G.map((c, k) => ({ c: BigInt(c), e: P.vars.map((_, i) => i === ds.w ? k : 0) })).filter(t => t.c).reverse(), P.vars);
      const sq = DE.isqrt(BigInt(ds.c)); const pre = (sq === 1n ? '' : String(sq)) + mono;
      const excl = ds.W.filter(t => S.cons.positive ? BigInt(t) <= 0n : BigInt(t) === 0n), keep = ds.W.filter(t => !excl.includes(t));
      const nS = ds.solutions.length; const u = ds.elim ? V[ds.elim.u] : null;
      Object.assign(C, { final: true, verdict: nS ? 'complete' : 'none', solutions: ds.solutions, discSquare: ds,
        cert: (u ? `Equation ${ds.elim.eq + 1} gives $${u}$ in terms of the other variables; substituting it into the other equation leaves one equation. ` : '') +
          `As an equation in $${v}$ it is quadratic with a leading coefficient that cannot vanish (the variables are nonzero), so its discriminant $${Dtex}$ must be a perfect square. ` +
          (pre ? `That discriminant is $(${pre})^2 (${Gtex})$${mono ? `, and $${mono} \\ne 0$` : ''}, so $${Gtex}$ must be a square. ` : '') +
          `That happens only for $${w} \\in \\{${ds.W.join(', ')}\\}$ (found exactly: ${ds.how === 'bounded' ? `$${Gtex}$ is negative once $|${w}|$ exceeds Cauchy's root bound, and every value in between was checked` : `with a square leading coefficient, $${Gtex} = s^2$ factors as a difference of squares`}). ` +
          (excl.length ? `The constraints rule out $${w} = ${excl.join(', ')}$. ` : '') +
          (keep.length ? `For $${w} = ${keep.join(', ')}$ the equation becomes a polynomial in $${v}$ alone, whose integer roots were found exactly${u ? `, and $${u}$ follows` : ''}; every candidate was checked by substitution. ` : '') +
          (nS ? `That leaves the ${nS} solution${nS === 1 ? '' : 's'} listed.` : 'No solution survives.') }); } }
  if (!C.final && !C.verdict && P.domain === 'Z') { let pd = null; try { pd = DE.padicDescent(P); } catch (e) { console.warn('p-adic descent', e); }
    if (pd) { const zero = P.vars.map(() => '0'); const z = DE.verify(P, zero.map(v => DE.rParse(v))).ok; const p = pd.p, M = p ** pd.K;
      Object.assign(C, { final: true, verdict: z ? 'complete' : 'none', solutions: z ? [zero] : [], padic: pd,
        vtext: z ? 'Complete: only the zero solution.' : 'No solutions meeting the constraints (only the zero solution exists).',
        cert: `Infinite descent at $${p}$. No term is constant; multiply each term of degree $d$ by $${p}^{t(d - d_{\\min})}$ to get the equation $F_t$ (so $F_0$ is the given one). Substituting $${p}\\mathbf{x}$ into $F_t$ gives $${p}^{d_{\\min}}$ times $F_{t+1}$, so if $\\mathbf{x}$ solves $F_t$ and every coordinate is divisible by $${p}$, then $\\mathbf{x}/${p}$ solves $F_{t+1}$. The Analyzer checked every residue class modulo $${M}$ for $t = 0, \\dots, ${pd.T}$ (from $t = ${pd.T}$ on, $F_t$ is the same modulo $${M}$): every solution of $F_t \\equiv 0 \\pmod{${M}}$ has all coordinates divisible by $${p}$. So a solution of $F_0$ is divisible by $${p}$, then by $${p}^2$, and so on: only the zero solution exists${z ? '' : ', and the constraints rule it out'}.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && S.cons.positive) { let qo = null; try { qo = DE.qrProductObstruction(P); } catch (e) { console.warn('qr obstruction', e); }
    if (qo) { const [x, y, z] = [qo.x, qo.y, qo.z].map(DE.varTex), A = qo.A;
      Object.assign(C, { final: true, verdict: 'none', solutions: [], qrObstruction: qo,
        cert: `Multiply by $${A}$: $(${A}${x} - 1)(${A}${y} - 1) = ${A}${z}^2 + 1$. A prime $p$ dividing $${A}${z}^2 + 1$ does not divide $${A}${z}$, and $-${A}${z}^2 \\equiv 1 \\pmod p$, so $-${A} \\equiv (${z}^{-1})^2$ is a square modulo $p$: the Legendre symbol $(-${A}/p)$ is $1$. Hence the Jacobi symbol $(-${A}/m)$ is $1$ for every divisor $m$ of $${A}${z}^2 + 1$, in particular for $m = ${A}${x} - 1 \\ge ${BigInt(A) - 1n}$. But $m \\equiv -1 \\pmod{${A}}$, and the Jacobi symbol $(-${A}/m)$ depends only on $m$ modulo $${4n * BigInt(A)}$: for $m \\equiv ${qo.residues.join(', ')} \\pmod{${4n * BigInt(A)}}$ it is $-1$ (computed exactly). So there are no solutions in positive integers.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z') { let ls = null; try { ls = DE.linSplit(P); } catch (e) { console.warn('linear factor', e); }
    if (ls) { const V = P.vars.map(DE.varTex); const Lt = DE.termsTex(ls.L.map((c, q) => ({ c: BigInt(c), e: [0, 1, 2].map(r => r === q ? 1 : 0) })).filter(t => t.c), P.vars);
      Object.assign(C, { final: true, verdict: ls.solutions.length ? 'complete' : 'none', solutions: ls.solutions, linSplit: ls,
        cert: `The left side has the linear factor $${Lt}$ (substituting $${Lt} = 0$ makes it vanish identically), and the right side is $${ls.c} \\ne 0$. So $${Lt}$ is a divisor of $${ls.c}$: one of ${ls.divisors.map(d => '$' + d + '$').join(', ')}. For each, solving $${Lt} = d$ for $${V[ls.k]}$ and substituting leaves a quadratic equation in the other two variables, whose integer points are found completely (by bounding when it is definite, otherwise by the binary-quadratic algorithm). Every solution found was checked by substitution.` }); } }
  if (!C.final && !C.verdict && P.domain === 'Z' && (S.cons.positive || S.cons.primitive || S.cons.distinct)) { let tq = null, eq4 = null;
    try { tq = DE.twoQuadricShape(P); if (tq) { const g1 = BigInt(tq.A.g), g2 = BigInt(tq.B.g); // g1 u^2 = a1 X^2 + b1 Y^2 etc.
        const P4 = DE.buildProblem([`w^2 = ${g1 * g2}*(${tq.A.a}*p^2 + ${tq.A.b}*q^2)*(${tq.B.a}*p^2 + ${tq.B.b}*q^2)`], { domain: 'Z' }); if (P4.ok) eq4 = DE.evenQuartic(P4); if (eq4) eq4.P4 = P4; } } catch (e) { console.warn('two quadrics', e); }
    if (tq && eq4 && eq4.rank === 0) { const V = P.vars.map(DE.varTex); const Q = eq4.shape, P4 = eq4.P4; const okV = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
      const g1 = BigInt(tq.A.g), g2 = BigInt(tq.B.g), a1 = BigInt(tq.A.a), b1 = BigInt(tq.A.b), a2 = BigInt(tq.B.a), b2 = BigInt(tq.B.b);
      const rsq = (num, den) => { if (den < 0n) { num = -num; den = -den; } if (num < 0n) return null; if (num === 0n) return [0n, 1n]; const g = DE.bgcd ? DE.bgcd(num, den) : 1n; const nn = num / g, dd = den / g; const sn = DE.isqrt ? DE.isqrt(nn) : BigInt(Math.round(Math.sqrt(Number(nn)))), sd = DE.isqrt ? DE.isqrt(dd) : BigInt(Math.round(Math.sqrt(Number(dd)))); return sn * sn === nn && sd * sd === dd ? [sn, sd] : null; };
      const pq = eq4.points.map(p => p.map(BigInt)).map(([M, e]) => P4.vars.indexOf('p') === Q.xi ? [M, e] : [e, M]);
      const sols = [], inf = []; const lcm = (a, b) => a / (DE.bgcd ? DE.bgcd(a, b) : 1n) * b;
      for (const [X, Y] of pq) for (const [sx, sy] of [[1n, 1n], [1n, -1n], [-1n, 1n], [-1n, -1n]]) { const x0 = sx * X, y0 = sy * Y;
        const r1 = rsq(-(a1 * x0 * x0 + b1 * y0 * y0), g1 === 0n ? 1n : -g1), r2 = rsq(-(a2 * x0 * x0 + b2 * y0 * y0), -g2); if (!r1 || !r2) continue;
        const dn = lcm(r1[1], r2[1]); const mk = (g, su, sv) => { const v = ['0', '0', '0', '0']; v[tq.x] = String(g * x0); v[tq.y] = String(g * y0); v[tq.u] = String(su * g * r1[0] / r1[1]); v[tq.v] = String(sv * g * r2[0] / r2[1]); return v; };
        for (const su of [1n, -1n]) for (const sv of [1n, -1n]) { if (S.cons.primitive) { const v = mk(dn, su, sv); if (okV(v) && !sols.some(w => w.join() === v.join())) sols.push(v); }
          else { const big = dn * 1000003n; if (okV(mk(big, su, sv)) && okV(mk(big + dn, su, sv))) inf.push([x0, y0]); } } }
      const pre = `Multiplying the equations, $(${g1 * g2 === 1n ? '' : g1 * g2 === -1n ? '-' : g1 * g2}${V[tq.u]}${V[tq.v]})^2$ is a quartic in $${V[tq.x]}, ${V[tq.y]}$: with $W = ${g1 * g2}${V[tq.u]}${V[tq.v]}$, $W^2 = ${g1 * g2}(${DE.termsTex([{ c: a1, e: [2, 0] }, { c: b1, e: [0, 2] }], [P.vars[tq.x], P.vars[tq.y]])})(${DE.termsTex([{ c: a2, e: [2, 0] }, { c: b2, e: [0, 2] }], [P.vars[tq.x], P.vars[tq.y]])})$. Its rational points map to an elliptic curve whose rank a 2-isogeny descent proves to be 0, so they are finitely many: up to scaling, $(${V[tq.x]} : ${V[tq.y]}) $ is one of ${pq.map(([X, Y]) => `$(${X} : ${Y})$`).join(', ')}`;
      if (!S.cons.primitive && inf.length) { /* infinitely many: leave it to the other methods */ }
      else Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, 
        cert: `${pre}. Every solution has $(${V[tq.x]}, ${V[tq.y]})$ a multiple of one of these; ${S.cons.primitive ? 'with gcd 1 the multiple is fixed by the denominators, and checking each candidate leaves the solutions listed' : 'for none of them do the remaining variables give a solution meeting the constraints, for any multiple'}.` }); } }
  if (!C.final && !C.verdict && (P.domain === 'Z' || P.vars.length === 2)) { let eqq = null; try { eqq = DE.evenQuartic(P.domain === 'Q' ? Object.assign({}, P, { domain: 'Z' }) : P); } catch (e) { console.warn('even quartic', e); }
    const isSq = t => { t = BigInt(t); if (t < 0n) return false; const r = DE.isqrt(t); return r * r === t; };
    if (eqq && eqq.rank > 0 && P.vars.length === 3 && P.domain === 'Z' && (isSq(eqq.shape.a) || isSq(eqq.shape.c))) { const Q = eqq.shape, V = P.vars.map(DE.varTex);
      const sq = isSq(Q.a) ? 'a' : 'c'; const pt = sq === 'a' ? `(1 : 0 : ${DE.isqrt(BigInt(Q.a))})` : `(0 : 1 : ${DE.isqrt(BigInt(Q.c))})`;
      Object.assign(C, { verdict: 'infinite', order: 'sample', solutions: [], vtext: `Infinitely many ${S.cons.primitive ? 'primitive ' : ''}solutions${Object.values(S.cons).some(Boolean) ? ' meeting the constraints' : ''}: the quartic curve has a rational point and positive rank.`,
        cert: `With $W = ${Q.s === '1' ? '' : Q.s === '-1' ? '-' : Q.s}${V[Q.zi]}$ the equation reads $W^2 = ${Q.a}X^4 ${BigInt(Q.b) < 0n ? '-' : '+'} ${BigInt(Q.b) < 0n ? -BigInt(Q.b) : Q.b}X^2Y^2 ${BigInt(Q.c) < 0n ? '-' : '+'} ${BigInt(Q.c) < 0n ? -BigInt(Q.c) : Q.c}Y^4$ with $X = ${V[Q.xi]}$, $Y = ${V[Q.yi]}$. This curve has the rational point $${pt}$, so it is an elliptic curve, isogenous to $v^2 = u^3 + ${Q.b}u^2 + ${BigInt(Q.a) * BigInt(Q.c)}u$; a 2-isogeny descent (with explicit points for the image) proves the rank is ${eqq.rank} > 0. So there are infinitely many rational points $(X : Y : W)$, each giving a primitive integer solution, and only finitely many have a zero coordinate or two equal ones; the signs of $X, Y, W$ are free, so the constraints hold for all but finitely many.` }); }
    if (eqq && eqq.rank === 0) q4Rank0(P, C, eqq, 'A 2-isogeny descent proves $E$ has rank 0 (see the proof card)', true);
  }
  if (!C.final && P.eqs.length > 1 && ['Z', 'Q'].includes(P.domain)) { try { ruleApply(P, C); } catch (e) { console.warn('proof rules', e); } } // one equation: after the cubic job (run)
  if (!C.final && !C.verdict && P.eqs.every(e => e.deg >= 1)) { let lf = null; try { lf = DE.lineFamily(P); } catch (e) { console.warn('line family', e); }
    if (lf) { const anyC = Object.values(S.cons).some(Boolean); const fr = lf.free.map(v => '$' + DE.varTex(v) + '$');
      Object.assign(C, { verdict: 'infinite', lineFam: lf.rel, order: 'sample', solutions: lf.sample,
        vtext: `Infinitely many solutions: $${lf.rel}$ satisfies the equation${P.eqs.length > 1 ? 's' : ''} identically, for every value of ${fr.length === 1 ? fr[0] : fr.slice(0, -1).join(', ') + ' and ' + fr[fr.length - 1]}${anyC ? ' large enough to meet the constraints' : ''}${P.exclusions.length ? ' (except where a denominator vanishes)' : ''}.`,
        cert: `Substituting $${lf.rel}$ makes every equation vanish identically${anyC ? '; the constraints are linear conditions (and the denominators polynomials) in the free variables, so they hold for all large values, checked at three of them' : ''}. Other solutions may exist; the search below lists some.` }); } }
  S.res.complete = Object.keys(C).length ? C : null;
}
/* ---------------- proof rules (engine: ruleFind, ruleVerify, ruleSolve; NOTES "Proof rules") ---------------- */
const RULE_RELIES = d => d === '1' ? "Fermat's right-triangle theorem: no right triangle with rational sides has square area (Fermat's infinite descent), so $1$ is not a congruent number"
  : `Tunnell's theorem (1983) together with Coates–Wiles (1977): if $${d}$ were congruent, Tunnell's counts would satisfy $A = 2B$`;
const ruleQTex = (ts, vars) => { if (!ts.length) return '0'; return ts.map((t, i) => { const r = DE.rParse(t.c); const neg = r.n < 0n; const a = neg ? -r.n : r.n; const m = DE.termsTex([{ c: 1n, e: t.e }], vars); const mono = m === '1' ? '' : m;
  const cf = r.d === 1n ? (a === 1n && mono ? '' : String(a)) : `\\tfrac{${a}}{${r.d}}`; return (neg ? (i ? ' - ' : '-') : (i ? ' + ' : '')) + cf + (cf && mono && /^\d/.test(mono) ? ' \\cdot ' : '') + mono; }).join(''); };
const ruleComb = (L, vars) => { const parts = L.map((ts, r) => ts.length ? [ts, r] : null).filter(Boolean); if (!parts.length) return '0';
  return parts.map(([ts, r], i) => { const one = ts.length === 1 && ts[0].e.every(k => !k); const t = ruleQTex(ts, vars); const neg = one && t.startsWith('-'); const body = one ? (t.replace(/^-/, '') === '1' ? '' : t.replace(/^-/, '')) : `(${t})`; return (i ? (neg ? ' - ' : ' + ') : (neg ? '-' : '')) + body + `E_{${r + 1}}`; }).join(''); };
function ruleNcTex(C) { const T = C.noncongruent; return `$${C.d}$ is not a congruent number: Tunnell's counts are $A = ${T.A}$ and $2B = ${2 * T.B}$ (the solutions of ${T.even ? `$x^2 + 4y^2 + 8z^2 = ${T.N}$ and $x^2 + 4y^2 + 32z^2 = ${T.N}$, with $${T.N} = ${C.d}/2$` : `$x^2 + 2y^2 + 8z^2 = ${T.N}$ and $x^2 + 2y^2 + 32z^2 = ${T.N}$`}, counted by the Analyzer), and they differ${C.d === '1' ? '; this is also Fermat\'s right-triangle theorem' : ''}`; }
function ruleZeroTex(C) { const z = C.zero_one_of.map(DE.varTex); return z.length === 1 ? `$${z[0]} = 0$` : `$${z.join('')} = 0$, so one of ${z.map(v => '$' + v + '$').join(z.length === 2 ? ' and ' : ', ')} is $0$`; }
function ruleProofTex(P, C) {
  const V = P.vars; const T = x => ruleQTex(x, V);
  const tri = `$a = ${T(C.a)}$, $b = ${T(C.b)}$, $c = ${T(C.c)}$ and $q = ${T(C.q)}$`;
  const eqs = P.eqs.map((e, r) => `$E_{${r + 1}} = ${DE.termsTex(e.terms, V)}$`).join(', ');
  const dl = DE.rParse(C.delta); const dTex = s => { const r = DE.rParse(s); return r.d === 1n ? String(r.n) : `${r.n < 0n ? '-' : ''}\\tfrac{${r.n < 0n ? -r.n : r.n}}{${r.d}}`; };
  const rOne = C.r === '1', rq = rOne ? 'q' : `${dTex(C.r)}q`, dq = C.d === '1' ? '' : C.d; const absD = dl.n < 0n ? `\\left|${dTex(C.delta)}\\right|` : dTex(C.delta);
  const areaTex = (absD === C.d ? '' : `${absD === '1' ? '' : absD}q^2 = `) + (rOne ? `${dq}q^2` : `${dq}\\,(${rq})^2`);
  const twoD = dTex(C.delta) === '1' ? '2' : `2 \\cdot ${dTex(C.delta)} \\,`;
  return `Take ${tri}, and write ${eqs} for the equations (each $= 0$). Then $a^2 + b^2 - c^2 = ${ruleComb(C.pyth, V)}$ and $ab - ${twoD}q^2 = ${ruleComb(C.area, V)}$ as polynomials, so on every solution $a^2 + b^2 = c^2$ and $ab = ${twoD}q^2$. If $q \\ne 0$, then $ab \\ne 0$, and $|a|, |b|, |c|$ are the sides of a right triangle with rational sides and area $${areaTex}$; scaling it by $1/|${rq}|$ gives one with area $${C.d}$. But ${ruleNcTex(C)}. So $q = 0$: ${ruleZeroTex(C).replace(/^\$/, '$')}.`;
}
function ruleApply(P, C) {
  const certs = DE.ruleFind(P); S.rules = null;
  if (!certs.length) { if (C.verdict) return; const bs = DE.binomialSystem(P); if (bs) ruleFinish(P, C, null, bs.constrained, bs.fam); return; }
  let best = null; for (const cert of certs) { const s = DE.ruleSolve(P, cert); if (s.solved) { best = s; break; } if (!best) best = s; }
  S.rules = best; if (!best.solved) return;
  ruleFinish(P, C, best.cert, best.constrained, null, best);
}
function ruleMergePats(P, fam, pats) { // the sign patterns as tuples, merging two that differ only in the sign of one coordinate
  const head = `(${P.vars.map(DE.varTex).join(', ')}) = `;
  let rows = [...new Set(pats.map(pt => DE.famTex(P, fam, pt)))].map(t => t.slice(head.length + 1, -1).split(', '));
  for (let ch = true; ch;) { ch = false; outer: for (let i = 0; i < rows.length; i++) for (let j = i + 1; j < rows.length; j++) { const a = rows[i], b = rows[j];
    const diff = a.map((x, k) => x !== b[k] ? k : -1).filter(k => k >= 0); if (diff.length !== 1) continue; const k = diff[0]; const x = a[k].replace(/^-/, ''), y = b[k].replace(/^-/, ''); if (x !== y || x.startsWith('\\pm')) continue;
    const parts = a.slice(); parts[k] = '\\pm ' + x; rows.splice(j, 1); rows[i] = parts; ch = true; break outer; } }
  return rows.map(r => head + '(' + r.join(', ') + ')');
}
function ruleFinish(P, C, cert, cc, fam, sol) {
  for (const k in C) delete C[k];
  const V = P.vars.map(DE.varTex); const dom = P.domain === 'Z' ? 'integer' : 'rational'; const anyC = Object.values(S.cons).some(Boolean);
  const rel = cert ? { basis: 'cited', relies: [RULE_RELIES(cert.d)] } : { basis: 'verified' };
  const lead = cert ? `By the triangle-area rule (see the proof-rule card), ${ruleZeroTex(cert)}.` : 'Row reduction over $\\mathbb{Q}$ turns the system into relations between two powers each, which are solved exactly.';
  if (sol && sol.verdict === 'none' && sol.why === 'constraints') { Object.assign(C, rel, { final: true, verdict: 'none', solutions: [], vtext: 'No solutions meeting the constraints.', cert: `${lead} The constraints rule out a zero coordinate.`, rule: sol }); return; }
  const parts = []; const sample = [];
  const okV = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
  for (const it of cc.infinite) { const np = it.fam.params.length; const names = np === 1 ? ['t'] : it.fam.params.map((_, q) => `t_{${q + 1}}`);
    const every = (cond) => np ? ` for every ${dom} ${names.map(x => '$' + x + cond + '$').join(', ')}` : '';
    if (!anyC) { if (!it.sub) parts.push(`$${DE.famTex(P, it.fam)}$` + every('')); }
    else { const all = 1 << np, pmN = it.fam.coords.filter(c => c.pm).length; const full = it.pats.length === all * (1 << pmN);
      if (full) parts.push(`$${DE.famTex(P, it.fam)}$` + every(' \\ne 0'));
      else { const shown = ruleMergePats(P, it.fam, it.pats); for (const t of shown) parts.push(`$${t}$` + every(P.domain === 'Z' ? ' \\ge 1' : ' > 0')); } }
    for (let k = 1n; k <= 3n && sample.length < 24; k++) for (const pt of it.pats.slice(0, 4)) { const us = it.fam.params.map((_, q) => DE.R((pt.ps >> q & 1 ? -1n : 1n) * (k + BigInt(q)))); const v = DE.famMember(it.fam, us, pt.sg); if (okV(v) && !sample.some(w => w.join() === v.join())) sample.push(v); } }
  const fin = cc.finite.filter(okV);
  if (cc.infinite.length) {
    const txt = `Infinitely many solutions${anyC ? ' meeting the constraints' : ''}; all of them are ${parts.join('; ')}${fin.length && !(fin.length === 1 && fin[0].every(x => x === '0') && !anyC) ? `, and $${fin.map(DE.solTex).join(',\\ ')}$` : ''}${anyC ? '' : ' (independent signs where $\\pm$ appears)'}.`;
    Object.assign(C, rel, { final: true, verdict: 'complete', solutions: [...fin, ...sample.filter(v => !fin.some(w => w.join() === v.join()))], vtext: txt, cert: `${lead} ${cert ? 'Substituting it and solving what is left exactly' : 'This'} gives the families listed; every member was checked symbolically (each family is an identity in its parameter) and the constraints were applied to the signs.`, rule: sol || null, binomial: fam || null });
  } else Object.assign(C, rel, { final: true, verdict: fin.length ? 'complete' : 'none', solutions: fin, vtext: fin.length ? '' : 'No solutions meeting the constraints.', cert: `${lead} ${cert ? 'Substituting it and solving what is left exactly' : 'Solving the relations'} leaves only the solution${fin.length === 1 ? '' : 's'} listed${anyC ? ', after the constraints' : ''}.`, rule: sol || null, binomial: fam || null });
  if (!C.vtext) delete C.vtext;
}
function ruleCard() {
  const R0 = S.rules; if (!R0 || !R0.cert) return ''; const P = S.P, C = R0.cert; const v = DE.ruleVerify(P, C);
  const head = C.d === '1' ? "Fermat's right-triangle theorem" : `Congruent numbers: $${C.d}$ is not congruent`;
  const variant = { diagonal: 'Two of the derived equations have the shape $X^2 + dY^2 = Z^2$, $X^2 - dY^2 = W^2$ (found by exact row reduction over $\\mathbb{Q}$, whatever combination of the given equations they are).', 'right-triangle': 'The equations contain a Pythagorean relation and a product relation: the legs of a right triangle and its area.', curve: 'The equation is the curve $y^2 = x^3 - d^2x$ up to a change of scale, whose points with $y \\ne 0$ give right triangles of area $d$.', 'quartic-sum': 'The equation says that a fourth power plus a fourth power (or a constant) is a square, which gives a right triangle with legs $su^2$ and $kv^2$.', 'quartic-difference': 'The equation says that a difference of fourth powers is a square, which gives a right triangle by Euclid\'s formula.' }[C.variant] || '';
  const tail = R0.solved ? (R0.verdict === 'none' && R0.why === 'constraints' ? 'The constraints exclude a zero coordinate, so there are no solutions.' : 'Substituting the zero and solving the rest exactly settles the problem: see the Answer.') : 'What is left after substituting the zero is not of a shape the rule solves; it is a proven necessary condition, and the other methods continue.';
  return `<div class="card" data-x="proofrule"><h4>Proof rule: ${richInline(head)} ${badge(v.ok ? 'complete' : 'partial', v.ok ? 'certificate verified' : 'certificate failed')}</h4>
    <p>${richInline('**Theorem.** If $d$ is not a congruent number, no right triangle with rational sides has area $d$ times a nonzero rational square. So rationals $a, b, c, q$ with $a^2 + b^2 = c^2$ and $ab = 2\\delta q^2$, where $|\\delta| = d r^2$ with $r \\ne 0$ rational, must have $q = 0$.')}</p>
    <p>${richInline(variant)}</p><p>${richInline('**Certificate.** ' + ruleProofTex(P, C))}</p><p>${richInline(tail)}</p>
    <p class="muted">${richInline(`The Analyzer's verifier rechecked this from the certificate alone: both identities by exact polynomial arithmetic, $|\\delta| = ${C.d} \\cdot r^2$, and Tunnell's counts. ${v.ok ? '' : 'It failed: ' + v.why.join('; ') + '.'}`)}</p>
    <ul class="refs">${[...(C.d === '1' ? ['niven'] : []), 'tunnell', 'coateswiles'].map(refItem).join('')}</ul></div>`;
}
// x1² + … + xn² = a·x1⋯xn: Vieta jumping (engine hurwitzData: the fundamental solutions, from a proven finite search)
function hurwitzSolver(P, hz, C) {
  const cons = S.cons; const known = ['positive', 'nonneg', 'nonzero', 'primitive'];
  if (Object.keys(cons).some(k => cons[k] && !known.includes(k)) || P.exclusions.length) return; // other constraints: not settled here
  const n = hz.n, a = hz.a, A = a < 0n ? -a : a, used = hz.used, X = used.map(i => DE.varTex(P.vars[i]));
  const odd = a < 0n; // with a < 0 a nonzero solution has an odd number of negative coordinates
  const gcd = t => t.reduce((g, v) => DE.bgcd(g, v), 0n);
  const fund = hz.fund.filter(t => !cons.primitive || gcd(t) === 1n); // the gcd is the same along a whole tree
  const zeroOK = !cons.positive && !cons.nonzero && !cons.primitive;
  const signsOK = !cons.positive && !cons.nonneg; // nonzero solutions need negative coordinates when a < 0
  const exists = fund.length && (!odd || signsOK);
  const put = t => { const v = P.vars.map(() => '0'); used.forEach((i, j) => { v[i] = t[j].toString(); }); return v; };
  const fundTxt = hz.fund.length ? `the fundamental solutions are ${hz.fund.map(t => '$(' + t.join(', ') + ')$').join(', ')}` : 'there are no fundamental solutions';
  const proof = `Vieta jumping (Hurwitz 1907): replacing one coordinate by the other root of the quadratic in it, $x_j \\mapsto ${A === 1n ? '' : A}\\prod_{i \\ne j} x_i - x_j$, gives another solution. A positive solution with $x_1 \\le \\dots \\le x_n$ whose largest coordinate can be lowered this way descends; one where it cannot is fundamental, and then $(aQ - 2)\\,x_{n-1}^2 \\le x_1^2 + \\dots + x_{n-2}^2$ and $3 \\le aQ \\le n$ with $Q = x_1 \\cdots x_{n-2}$ (here $a = ${A}$, $n = ${n}$), a finite search: ${fundTxt}.`;
  const zeroNote = zeroOK ? ' A coordinate equal to 0 forces all of them to be 0.' : '';
  if (!exists) {
    const sols = zeroOK ? [put(used.map(() => 0n))] : [];
    Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols,
      cert: proof + (hz.fund.length && cons.primitive && !fund.length ? ' Every fundamental solution has a common factor, and a move keeps the gcd, so no solution is primitive.' : '') + (hz.fund.length && odd && !signsOK ? ` With $a = ${a} < 0$ a nonzero solution needs a negative coordinate.` : '') + zeroNote });
    return;
  }
  const tree = DE.hurwitzTree({ n, a, fund }, 300);
  const perms = arr => arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms(arr.slice(0, i).concat(arr.slice(i + 1))).map(q => [x, ...q]));
  const sols = [], seen = new Set();
  const signMasks = []; for (let m = 0; m < (signsOK ? 1 << n : 1); m++) { let k = 0; for (let j = 0; j < n; j++) if (m >> j & 1) k++; if (k % 2 === (odd ? 1 : 0)) signMasks.push(m); }
  for (const t of tree.slice(0, 12)) { const ps = n <= 5 ? perms(t) : [t];
    for (const q of ps) for (const m of signMasks.slice(0, signsOK ? 4 : 1)) { const v = q.map((x, j) => (m >> j & 1 ? -x : x)); const key = v.join(); if (seen.has(key)) continue; seen.add(key);
      const val = put(v); if (DE.verify(P, rationalTuple(val)).ok) sols.push(val); if (sols.length >= 80) break; }
    if (sols.length >= 80) break; }
  if (zeroOK) sols.unshift(put(used.map(() => 0n)));
  if (!sols.length) return; // nothing verified: leave it unsettled
  const mv = `$${X[n - 1]} \\mapsto ${A === 1n ? '' : A}${X.slice(0, n - 1).join('')} - ${X[n - 1]}$`;
  Object.assign(C, { verdict: 'infinite', order: cons.positive ? 'ordered' : 'sample', orderKey: 'max', solutions: sols, vtext: 'Infinitely many solutions; the general solution is below.',
    param: [`P:Start at ${fund.map(t => '$(' + t.join(', ') + ')$').join(' or ')} and repeat ${mv}, or the same move on another coordinate; then permute the coordinates${signsOK ? (odd ? ' and change the sign of an odd number of them' : ' and change the sign of an even number of them') : ''}.`],
    cert: proof + ' From a fundamental solution, the move on its smallest coordinate gives a larger solution, so each tree is infinite.' + (cons.primitive ? ' A move keeps the gcd of the coordinates, so the primitive solutions are the trees of the primitive fundamental ones.' : '') + (signsOK ? ` Signs: the product must have the sign of $a$, so ${odd ? 'an odd' : 'an even'} number of coordinates are negative.` : '') + zeroNote });
}
// x1² + ... + xk² = n (k = 3, 4): every representation up to signs and order, from two squares in Z[i] (Gauss–Legendre for k = 3)
function sumSquaresSolver(P, eq, C) {
  const fp = DE.formPlusConst(eq); if (!fp) return; const k = fp.form.length, N = fp.m, used = DE.usedVars(eq);
  if ((k !== 3 && k !== 4) || used.length !== k || N < 0n) return;
  const cons = S.cons; if (cons.distinct) return;
  const V = used.map(i => DE.varTex(P.vars[i])); const lhs = V.map(v => v + '^2').join(' + ');
  const gf = k === 3 ? DE.gaussForm(N) : null;
  if (gf) { Object.assign(C, { final: true, verdict: 'none', freeOK: true, cert: `Gauss–Legendre three-square theorem: $n$ is a sum of three squares unless $n = 4^a(8b + 7)$. Here $${N} = 4^{${gf.a}}\\cdot(8\\cdot ${gf.b} + 7)$.` }); return; }
  const r = DE.sumSquaresReps(N, k, { deadline: Date.now() + 1500 }); if (r.timeout) return;
  const fact = m => { let f = 1n; for (let i = 2n; i <= BigInt(m); i++) f *= i; return f; };
  const signsOn = !(cons.positive || cons.nonneg);
  const keep = r.reps.filter(t => !((cons.positive || cons.nonzero) && t.some(x => x === 0n)) && !(cons.primitive && t.reduce((g, x) => DE.bgcd(g, x), 0n) !== 1n));
  const count = t => { const m = new Map(); t.forEach(x => m.set(x, (m.get(x) || 0) + 1)); let c = fact(k); for (const v of m.values()) c /= fact(v); return c * (signsOn ? 2n ** BigInt(t.filter(x => x !== 0n).length) : 1n); };
  let total = keep.reduce((s, t) => s + count(t), 0n);
  if (total > 3000n && P.exclusions.length) return; // too many to verify one by one against the excluded denominators
  const put = t => { const v = P.vars.map(() => '0'); used.forEach((i, j) => { v[i] = t[j].toString(); }); return v; };
  let sols = [];
  if (total <= 3000n) { const seen = new Set(); const perms = arr => arr.length <= 1 ? [arr] : arr.flatMap((x, i) => perms(arr.slice(0, i).concat(arr.slice(i + 1))).map(p => [x, ...p]));
    for (const t of keep) for (const p of perms(t)) for (let mask = 0; mask < (signsOn ? 1 << k : 1); mask++) { const q = p.map((x, j) => (mask >> j & 1) ? -x : x); if (q.some((x, j) => (mask >> j & 1) && x === 0n)) continue; const key = q.join(); if (seen.has(key)) continue; seen.add(key); const v = put(q); if (DE.verify(P, rationalTuple(v)).ok) sols.push(v); } }
  else sols = keep.map(put).filter(v => DE.verify(P, rationalTuple(v)).ok);
  if (total <= 3000n) total = BigInt(sols.length); // every listed solution passed the verifier: constraints and excluded denominators
  const orbits = total <= 3000n ? new Set(sols.map(v => used.map(i => BigInt(v[i].replace('-', ''))).sort((x, y) => (x < y ? 1 : x > y ? -1 : 0)).join())).size : keep.length;
  const r4 = k === 4 && signsOn && !cons.nonzero && !cons.primitive && !P.exclusions.length ? DE.jacobiR4(N) : null;
  const jac = r4 != null ? (r4 === total ? ` Jacobi's four-square theorem gives the same count: $r_4(${N}) = 8\\sum_{d \\mid ${N},\\ 4 \\nmid d} d = ${r4}$.` : null) : '';
  if (jac === null) { console.warn('four squares: count disagrees with Jacobi', N, total, r4); return; }
  const how = `Every solution, up to signs and order, has $${V[0]} \\ge \\dots \\ge ${V[k - 1]} \\ge 0$ with $${V[0]}^2 \\ge ${N}/${k}$; for each choice of the larger coordinates, the last two squares come from factoring what remains in the Gaussian integers $\\mathbb{Z}[i]$ (Fermat–Euler).`;
  const big = total > 3000n;
  Object.assign(C, { final: true, verdict: total ? 'complete' : 'none', solutions: sols,
    vtext: total ? `Complete: ${total.toLocaleString('en-US')} solution${total === 1n ? '' : 's'} (${orbits} up to ${signsOn ? 'signs and ' : ''}order)${big ? '; one of each is listed' : ''}.` : 'No solutions satisfying the constraints.',
    cert: (k === 4 ? `Lagrange: every $n \\ge 0$ is a sum of four squares. ` : `Gauss–Legendre: $${N}$ is not of the form $4^a(8b + 7)$, so it is a sum of three squares. `) + how + jac });
}
// a linear system over Q: Gauss-Jordan elimination with exact rationals. Every solution: the pivot unknowns in terms of
// the free ones, which range over Q; no solution when a row reduces to 0 = c with c != 0.
function qTex(r) { const a = r.n < 0n ? -r.n : r.n; return (r.n < 0n ? '-' : '') + (r.d === 1n ? a.toString() : `\\tfrac{${a}}{${r.d}}`); }
function linRowQ(c0, cs, names) {
  const parts = []; const zero = r => r.n === 0n; if (!zero(c0)) parts.push(qTex(c0));
  cs.forEach((c, k) => { if (zero(c)) return; const neg = c.n < 0n, a = DE.R(neg ? -c.n : c.n, c.d); const coef = a.n === 1n && a.d === 1n ? '' : qTex(a) + '\\,'; const body = coef + names[k];
    parts.push(parts.length ? (neg ? '- ' : '+ ') + body : (neg ? '-' : '') + body); });
  return parts.length ? parts.join(' ') : '0';
}
/* Linear systems under sign constraints. The equations give x = a + M t (t rational, or integer for a lattice over Z);
   Positive / >= 0 turn into linear inequalities in t. Fourier-Motzkin elimination with exact rationals decides them:
   - over Q: none, exactly one point (every coordinate of t pinned), or infinitely many (a convex set with two rational
     points contains the segment between them);
   - over Z: if the rational relaxation is bounded, every integer t in the box of its projections is checked; if it is
     unbounded, an integer direction r with M r >= 0 (from the recession cone) and one integer solution t0 give the
     infinitely many solutions t0 + n r, n >= 0. Nonzero and Distinct remove only finitely many points of such a ray
     unless an unknown, or the difference of two, is constant along it, which is checked exactly.
   Returns true when it settled the question. Inequalities are {a: [rationals], c, s} meaning a.t + c > 0 (s) or >= 0. */
const FM_CAP = 4000;
function fmNorm(q) { const i = q.a.findIndex(x => x.n !== 0n); if (i < 0) return q; const f = DE.R(q.a[i].n < 0n ? -q.a[i].n : q.a[i].n, q.a[i].d); return { a: q.a.map(x => DE.rdiv(x, f)), c: DE.rdiv(q.c, f), s: q.s }; }
function fmKey(q) { return q.a.map(DE.rstr).join(',') + '|' + DE.rstr(q.c) + '|' + (q.s ? 1 : 0); }
function fmElim(Q, j) { // eliminate t_j; returns { Q } or { bad: true } when a constant inequality fails
  const pos = [], neg = [], out = new Map(); const keep = q => { if (q.a.every(x => x.n === 0n)) { if (q.c.n < 0n || (q.c.n === 0n && q.s)) return false; return true; } const nq = fmNorm(q); out.set(fmKey(nq), nq); return true; };
  for (const q of Q) { if (q.a[j].n > 0n) pos.push(q); else if (q.a[j].n < 0n) neg.push(q); else if (!keep(q)) return { bad: true }; }
  for (const p of pos) for (const q of neg) { const fp = DE.rneg(q.a[j]), fq = p.a[j];
    if (!keep({ a: p.a.map((x, k) => k === j ? DE.R(0n) : DE.radd(DE.rmul(fp, x), DE.rmul(fq, q.a[k]))), c: DE.radd(DE.rmul(fp, p.c), DE.rmul(fq, q.c)), s: p.s || q.s })) return { bad: true };
    if (out.size > FM_CAP) throw new Error('too many inequalities'); }
  return { Q: [...out.values()] };
}
function fmBounds(Q, j) { // interval of t_j from inequalities in t_j alone
  let lo = null, loS = false, hi = null, hiS = false; const cmp = (x, y) => { const d = DE.rsub(x, y); return d.n === 0n ? 0 : d.n > 0n ? 1 : -1; };
  for (const q of Q) { const aj = q.a[j]; if (aj.n === 0n) continue; const t0 = DE.rdiv(DE.rneg(q.c), aj);
    if (aj.n > 0n) { if (lo === null || cmp(t0, lo) > 0 || (cmp(t0, lo) === 0 && q.s)) { lo = t0; loS = q.s; } }
    else if (hi === null || cmp(t0, hi) < 0 || (cmp(t0, hi) === 0 && q.s)) { hi = t0; hiS = q.s; } }
  return { lo, loS, hi, hiS };
}
function fmProject(Q, j, k) { let cur = Q; for (let i = 0; i < k; i++) { if (i === j) continue; const r = fmElim(cur, i); if (r.bad) return null; cur = r.Q; } return fmBounds(cur, j); }
function fmPoint(Q, k) { // a rational point satisfying Q, or null
  const stages = [Q]; for (let i = 0; i < k; i++) { const r = fmElim(stages[i], i); if (r.bad) return null; stages.push(r.Q); }
  const t = new Array(k).fill(null);
  for (let i = k - 1; i >= 0; i--) { // stage i has t_i .. t_{k-1}; substitute the chosen later values
    const Qi = stages[i].map(q => { let c = q.c; for (let m = i + 1; m < k; m++) c = DE.radd(c, DE.rmul(q.a[m], t[m])); return { a: q.a.map((x, m) => m === i ? x : DE.R(0n)), c, s: q.s }; });
    for (const q of Qi) if (q.a[i].n === 0n && (q.c.n < 0n || (q.c.n === 0n && q.s))) return null;
    const { lo, loS, hi, hiS } = fmBounds(Qi, i);
    let v; if (lo && hi) v = DE.rdiv(DE.radd(lo, hi), DE.R(2n)); else if (lo) v = DE.radd(lo, DE.R(1n)); else if (hi) v = DE.rsub(hi, DE.R(1n)); else v = DE.R(0n);
    if (lo && !loS && !hi) v = lo; if (hi && !hiS && !lo) v = hi; if (lo && hi && DE.rsub(lo, hi).n === 0n) v = lo;
    t[i] = v;
  }
  return t;
}
function linearPoly(P, C, o) {
  const cons = Object.keys(S.cons).filter(k => S.cons[k]);
  if (!(S.cons.positive || S.cons.nonneg) || !cons.every(k => ['positive', 'nonneg', 'nonzero', 'distinct'].includes(k))) return false;
  const n = P.vars.length, k = o.names.length, strict = !!S.cons.positive, word = strict ? 'positive' : 'nonnegative';
  const xAt = t => o.a.map((ai, i) => o.M[i].reduce((acc, m, j) => DE.radd(acc, DE.rmul(m, t[j])), ai));
  const Q = []; for (let i = 0; i < n; i++) { if (o.M[i].every(x => x.n === 0n)) { if (o.a[i].n < 0n || (o.a[i].n === 0n && strict)) Q.push({ a: o.M[i], c: o.a[i], s: strict }); continue; } Q.push({ a: o.M[i], c: o.a[i], s: strict }); }
  const V = P.vars.map(DE.varTex), dom = o.Z ? 'integer' : 'rational';
  const ineqTex = (() => { const seen = new Set(), out = []; for (let i = 0; i < n; i++) { if (o.M[i].every(x => x.n === 0n)) continue; const e = linRowQ(o.a[i], o.M[i], o.names); if (seen.has(e)) continue; seen.add(e); out.push(`${e === V[i] ? V[i] : `${V[i]} = ${e}`} ${strict ? '>' : '\\ge'} 0`); } return out; })();
  const condLine = `P:The constraints say ${ineqTex.length ? `$${ineqTex.slice(0, 8).join(',\\ ')}$${ineqTex.length > 8 ? ', …' : ''}` : 'nothing new'}.`;
  const okV = v => { try { return DE.verify(P, v).ok; } catch (e) { return false; } };
  // an unknown that is identically 0 (Nonzero), or two that are identically equal (Distinct): no solutions at all
  const same = (i, j) => DE.rsub(o.a[i], o.a[j]).n === 0n && o.M[i].every((m, q) => DE.rsub(m, o.M[j][q]).n === 0n);
  let clash = null; if (S.cons.nonzero) for (let i = 0; i < n && !clash; i++) if (o.a[i].n === 0n && o.M[i].every(m => m.n === 0n)) clash = `$${V[i]} = 0$ for every solution`;
  if (S.cons.distinct) for (let i = 0; i < n && !clash; i++) for (let j = i + 1; j < n && !clash; j++) if (same(i, j)) clash = `$${V[i]} = ${V[j]}$ for every solution`;
  if (clash) { Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'none', solutions: [], vtext: 'No solutions satisfying the constraints.', cert: `The equations force ${clash}, which the constraints exclude.` }); return true; }
  const t0q = fmPoint(Q, k);
  if (!t0q) { Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'none', solutions: [], vtext: `No ${word} ${dom} solutions.`,
    cert: `With the general solution in terms of $${o.names.join(', ')}$, the ${word} constraints are linear inequalities in ${k} unknowns. Fourier–Motzkin elimination with exact rational arithmetic shows they have no common solution${o.Z ? ' even in rational numbers' : ''}.` }); return true; }
  const bnd = o.names.map((_, j) => fmProject(Q, j, k));
  const fmtB = (b, nm) => `${b.lo ? `${qTex(b.lo)} ${b.loS ? '<' : '\\le'} ` : ''}${nm}${b.hi ? ` ${b.hiS ? '<' : '\\le'} ${qTex(b.hi)}` : ''}`;
  const bounded = bnd.every(b => b && b.lo && b.hi);
  // which unknowns (or pairs) are constant along a direction r: needed for Nonzero / Distinct on an infinite family
  const constBad = (x0, r) => { const Mr = o.M.map(row => row.reduce((acc, m, j) => DE.radd(acc, DE.rmul(m, r[j])), DE.R(0n)));
    if (S.cons.nonzero) for (let i = 0; i < n; i++) if (Mr[i].n === 0n && x0[i].n === 0n) return true;
    if (S.cons.distinct) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (DE.rsub(Mr[i], Mr[j]).n === 0n && DE.rsub(x0[i], x0[j]).n === 0n) return true;
    return false; };
  if (!o.Z) {
    const point = bnd.every(b => b && b.lo && b.hi && DE.rsub(b.lo, b.hi).n === 0n);
    if (point) { const v = xAt(bnd.map(b => b.lo)); const good = okV(v); Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: good ? 'complete' : 'none', solutions: good ? [v.map(DE.rstr)] : [], vtext: good ? 'Complete: exactly one solution.' : `No ${word} rational solutions.`,
      cert: `Fourier–Motzkin elimination (exact) pins every parameter: ${bnd.map((b, j) => `$${o.names[j]} = ${qTex(b.lo)}$`).join(', ')}.` }); return true; }
    // two rational points: t0q and another feasible point along a free direction
    const sols = [], seen = new Set(); const add = t => { const v = xAt(t); const key = v.map(DE.rstr).join(); if (!seen.has(key) && okV(v)) { seen.add(key); sols.push(v.map(DE.rstr)); } };
    add(t0q); for (let j = 0; j < k && sols.length < 8; j++) { const b = bnd[j]; for (const f of [DE.R(1n, 3n), DE.R(2n, 3n), DE.R(1n, 4n)]) { const t = t0q.slice(); if (b.lo && b.hi) t[j] = DE.radd(b.lo, DE.rmul(f, DE.rsub(b.hi, b.lo))); else if (b.lo) t[j] = DE.radd(t0q[j], f); else if (b.hi) t[j] = DE.rsub(t0q[j], f); else t[j] = DE.radd(t0q[j], f); add(t); } }
    if (sols.length < 2 && (S.cons.nonzero || S.cons.distinct)) return false;
    Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'infinite', order: 'sample', solutions: sols, src: 'complete',
      param: [o.rows && o.rows.length ? `\\begin{aligned}${o.rows.join('\\\\')}\\end{aligned}` : `${o.names.join(', ')} \\in \\mathbb{Q}`, condLine, `P:Projected onto each parameter (exact Fourier–Motzkin): ${bnd.map((b, j) => `$${fmtB(b, o.names[j])}$`).join(', ')}.`],
      vtext: `Infinitely many ${word} rational solutions; the general solution is below.`,
      cert: `The ${word} constraints are linear inequalities in $${o.names.join(', ')}$. Exact Fourier–Motzkin elimination finds a solution, and they do not pin every parameter, so they hold on a convex set with more than one rational point: infinitely many solutions.` });
    return true;
  }
  // over Z
  if (bounded) {
    const lo = bnd.map(b => { const f = b.lo.n / b.lo.d + ((b.lo.n % b.lo.d !== 0n && b.lo.n > 0n) ? 1n : 0n); return f; }), hi = bnd.map(b => { const f = b.hi.n / b.hi.d - ((b.hi.n % b.hi.d !== 0n && b.hi.n < 0n) ? 1n : 0n); return f; });
    let size = 1n; for (let j = 0; j < k; j++) size *= hi[j] >= lo[j] ? hi[j] - lo[j] + 1n : 0n; if (size > 2000000n) return false;
    const sols = []; const t = lo.slice();
    const rec = j => { if (j === k) { const v = xAt(t.map(x => DE.R(x))); if (okV(v)) sols.push(v.map(DE.rstr)); return; } for (let x = lo[j]; x <= hi[j]; x++) { t[j] = x; rec(j + 1); } };
    if (size > 0n) rec(0);
    Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, vtext: sols.length ? undefined : `No ${word} integer solutions.`,
      cert: `Proven complete. The ${word} constraints are linear inequalities in the lattice parameters $${o.names.join(', ')}$; exact Fourier–Motzkin elimination bounds each of them (${bnd.map((b, j) => `$${fmtB(b, o.names[j])}$`).join(', ')}), and all ${size.toLocaleString('en-US')} integer points of that box were checked.` });
    return true;
  }
  // unbounded: an integer direction r with M r >= 0, nonzero, from the recession cone
  const j0 = bnd.findIndex(b => b && (!b.lo || !b.hi)); if (j0 < 0) return false;
  const up = !bnd[j0].hi; const cone = o.M.map(row => ({ a: row, c: DE.R(0n), s: false }));
  cone.push({ a: o.names.map((_, j) => DE.R(j === j0 ? (up ? 1n : -1n) : 0n)), c: DE.R(-1n), s: false });
  const rq = fmPoint(cone, k); if (!rq) return false;
  const L = rq.reduce((acc, x) => acc / bgcdN(acc, x.d) * x.d, 1n); const r = rq.map(x => x.n * (L / x.d));
  // one integer solution: search a small box around the rational point, and along the ray
  let t0 = null; const tryT = t => { const v = xAt(t.map(x => DE.R(x))); return okV(v) ? t : null; };
  const base = t0q.map(x => x.n / x.d);
  for (let nn = 0n; nn <= 200n && !t0; nn++) { const c = base.map((x, j) => x + nn * r[j]); const rad = k <= 2 ? 3n : k <= 4 ? 1n : 0n;
    const rec = (j, t) => { if (t0) return; if (j === k) { t0 = tryT(t); return; } for (let d = -rad; d <= rad && !t0; d++) rec(j + 1, [...t, c[j] + d]); }; rec(0, []); }
  if (!t0) return false;
  const x0 = xAt(t0.map(x => DE.R(x))); if (constBad(x0, r.map(x => DE.R(x)))) return false;
  const sols = []; for (let nn = 0n; nn < 8n; nn++) { const v = xAt(t0.map((x, j) => DE.R(x + nn * r[j]))); if (okV(v)) sols.push(v.map(DE.rstr)); }
  const vec = xs => '(' + xs.join(', ') + ')';
  Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'infinite', order: 'sample', solutions: sols,
    param: [...[].concat(C.param || []), condLine, `P:For example $(${o.names.join(', ')}) = ${vec(t0)} + m\\,${vec(r)}$ gives a solution for every integer $m \\ge 0$${S.cons.nonzero || S.cons.distinct ? ' (all but finitely many of them also meet ≠ 0 / Distinct)' : ''}.`],
    vtext: `Infinitely many ${word} integer solutions.`,
    cert: `The direction ${vec(r)} keeps every unknown from decreasing (it lies in the recession cone, found by exact Fourier–Motzkin elimination), and ${vec(t0)} is a solution, so adding any nonnegative multiple of the direction gives another.` });
  return true;
}
const bgcdN = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a || 1n; };
function linearQSolver(P, C) {
  const n = P.vars.length, R0 = DE.R(0n), isZ = r => r.n === 0n;
  const M = P.eqs.map(e => [...P.vars.map((_, i) => { const t = e.terms.find(t => t.e[i] === 1 && DE.tdeg(t) === 1); return DE.R(t ? t.c : 0n); }), DE.R(-((e.terms.find(t => DE.tdeg(t) === 0) || { c: 0n }).c))]);
  const piv = []; let row = 0;
  for (let col = 0; col < n && row < M.length; col++) {
    const k = M.findIndex((r, i) => i >= row && !isZ(r[col])); if (k < 0) continue;
    [M[row], M[k]] = [M[k], M[row]]; const pv = M[row][col]; M[row] = M[row].map(x => DE.rdiv(x, pv));
    for (let i = 0; i < M.length; i++) if (i !== row && !isZ(M[i][col])) { const f = M[i][col]; M[i] = M[i].map((x, j) => DE.rsub(x, DE.rmul(f, M[row][j]))); }
    piv.push(col); row++;
  }
  const V = P.vars.map(DE.varTex);
  const bad = M.findIndex(r => r.slice(0, n).every(isZ) && !isZ(r[n]));
  if (bad >= 0) { Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'none', vtext: 'No rational solutions.', cert: `The system is inconsistent: Gauss–Jordan elimination over $\\mathbb{Q}$ (exact arithmetic) leaves the equation $0 = ${qTex(M[bad][n])}$.` }); return; }
  const freeC = [...Array(n).keys()].filter(i => !piv.includes(i));
  const exprs = new Array(n); piv.forEach((c, r) => { exprs[c] = { c0: M[r][n], cs: freeC.map(f => DE.rneg(M[r][f])) }; });
  const at = fv => { const v = new Array(n); freeC.forEach((f, k) => { v[f] = fv[k]; }); piv.forEach(c => { v[c] = exprs[c].cs.reduce((acc, a, k) => DE.radd(acc, DE.rmul(a, fv[k])), exprs[c].c0); }); return v; };
  const anyCons = Object.values(S.cons).some(Boolean);
  const okV = v => { try { return DE.verify(P, v).ok; } catch (e) { return false; } };
  if (!freeC.length) {
    const v = at([]), good = okV(v);
    Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: good ? 'complete' : 'none', solutions: good ? [v.map(DE.rstr)] : [], vtext: good ? 'Complete: exactly one rational solution.' : 'No rational solutions satisfying the constraints.',
      cert: `The coefficient matrix has rank ${n}, equal to the number of unknowns, so Gauss–Jordan elimination over $\\mathbb{Q}$ (exact arithmetic) gives exactly one solution: $${P.vars.map((_, i) => V[i] + ' = ' + qTex(v[i])).join(',\\ ')}$.${good ? '' : ' It does not satisfy the constraints.'}` });
    return;
  }
  const F = freeC.map(i => V[i]);
  const rows = piv.map(c => `${V[c]} &= ${linRowQ(exprs[c].c0, exprs[c].cs, F)}`);
  if (freeC.length >= 2 && anyCons) { const a = new Array(n), Mq = new Array(n);
    for (let i = 0; i < n; i++) { const k = freeC.indexOf(i); if (k >= 0) { a[i] = R0; Mq[i] = freeC.map((_, j) => DE.R(j === k ? 1n : 0n)); } else { a[i] = exprs[i].c0; Mq[i] = exprs[i].cs; } }
    try { if (linearPoly(P, C, { a, M: Mq, names: F, Z: false, rows })) return; } catch (e) { console.warn('linear inequalities', e); } }
  // one free unknown t under sign constraints: every unknown is a + b t, so the constraints cut out an interval of t, exactly
  const consOn = Object.keys(S.cons).filter(k => S.cons[k]);
  if (freeC.length === 1 && consOn.length && consOn.every(k => ['positive', 'nonneg', 'nonzero', 'distinct'].includes(k)) && (S.cons.positive || S.cons.nonneg)) {
    const strict = !!S.cons.positive, cmp = (a, b) => { const d = DE.rsub(a, b); return d.n === 0n ? 0 : d.n > 0n ? 1 : -1; };
    let lo = null, loS = false, hi = null, hiS = false, empty = false; // lo < t (loS strict) ...
    const lin = i => i === freeC[0] ? [R0, DE.R(1n)] : [exprs[i].c0, exprs[i].cs[0]];
    for (let i = 0; i < n; i++) { const [a, b] = lin(i);
      if (isZ(b)) { const sg = cmp(a, R0); if (sg < 0 || (sg === 0 && strict)) empty = true; continue; }
      const t0 = DE.rdiv(DE.rneg(a), b); // a + b t > 0 (or >= 0): t > t0 if b > 0, t < t0 if b < 0
      if (b.n > 0n) { if (lo === null || cmp(t0, lo) > 0 || (cmp(t0, lo) === 0 && strict)) { lo = t0; loS = strict; } }
      else if (hi === null || cmp(t0, hi) < 0 || (cmp(t0, hi) === 0 && strict)) { hi = t0; hiS = strict; } }
    if (!empty && lo && hi) { const c = cmp(lo, hi); if (c > 0 || (c === 0 && (loS || hiS))) empty = true; }
    const tN = F[0], fr = x => qTex(x);
    const range = `${lo ? `${fr(lo)} ${loS ? '<' : '\\le'} ` : ''}${tN}${hi ? ` ${hiS ? '<' : '\\le'} ${fr(hi)}` : ''}`;
    const word = strict ? 'positive' : 'nonnegative';
    if (empty) { Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'none', vtext: `No ${word} rational solutions.`, cert: `Every unknown is an affine function of $${tN}$: ${rows.length ? `$${piv.map(c => `${V[c]} = ${linRowQ(exprs[c].c0, exprs[c].cs, F)}`).join(',\\ ')}$` : ''}. Requiring them all to be ${word} gives conditions on $${tN}$ that no rational number satisfies.` }); return; }
    if (lo && hi && cmp(lo, hi) === 0) { const v = at([lo]); const good = okV(v); Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: good ? 'complete' : 'none', solutions: good ? [v.map(DE.rstr)] : [], vtext: good ? 'Complete: exactly one solution.' : `No ${word} rational solutions.`, cert: `Every unknown is an affine function of $${tN}$, and the sign conditions force $${tN} = ${fr(lo)}$.` }); return; }
    // a nonempty interval with interior: infinitely many, even after removing the finitely many t where two unknowns coincide or one vanishes
    const sols = []; const mid = lo && hi ? DE.rdiv(DE.radd(lo, hi), DE.R(2n)) : lo ? DE.radd(lo, DE.R(1n)) : hi ? DE.rsub(hi, DE.R(1n)) : R0;
    const step = lo && hi ? DE.rdiv(DE.rsub(hi, lo), DE.R(16n)) : DE.R(1n);
    for (let k = 0; k < 40 && sols.length < 8; k++) { const t = DE.radd(mid, DE.rmul(step, DE.R(BigInt(k % 2 ? -((k + 1) >> 1) : k >> 1), 1n))); if (lo && cmp(t, lo) < 0) continue; if (hi && cmp(t, hi) > 0) continue; const v = at([t]); if (okV(v)) { const key = v.map(DE.rstr).join(); if (!sols.some(w => w.join() === key)) sols.push(v.map(DE.rstr)); } }
    Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'infinite', order: 'sample', solutions: sols, src: 'complete',
      param: [`\\begin{aligned}${rows.join('\\\\')}\\end{aligned}`, `P:for every rational $${range}$${S.cons.nonzero || S.cons.distinct ? ' (except the finitely many values where an unknown vanishes or two coincide)' : ''}.`],
      vtext: `Infinitely many ${word} rational solutions; the general solution is below.`,
      cert: `Every unknown is an affine function of $${tN}$ (Gauss–Jordan elimination over $\\mathbb{Q}$), and the sign conditions hold exactly for $${range}$, an interval with interior.` });
    return;
  }
  const vals = [0n, 1n, -1n, 2n, -2n, 3n].map(x => DE.R(x)).concat([DE.R(1n, 2n), DE.R(-1n, 2n)]);
  const sols = [], seen = new Set();
  for (let s0 = 0; s0 < 400 && sols.length < 12; s0++) { const fv = []; let q = s0; for (let k = 0; k < freeC.length; k++) { fv.push(vals[q % vals.length]); q = Math.floor(q / vals.length); } if (q) break;
    const v = at(fv); const key = v.map(DE.rstr).join(','); if (seen.has(key)) continue; seen.add(key); if (okV(v)) sols.push(v.map(DE.rstr)); }
  const list = xs => xs.length === 1 ? '$' + xs[0] + '$' : xs.slice(0, -1).map(x => '$' + x + '$').join(', ') + ' and $' + xs[xs.length - 1] + '$';
  Object.assign(C, { final: !anyCons, noSearch: !anyCons, freeOK: true, verdict: anyCons ? 'param' : 'infinite', order: 'sample', solutions: sols, src: 'complete',
    param: [rows.length ? `\\begin{aligned}${rows.join('\\\\')}\\end{aligned}` : `${F.join(', ')} \\in \\mathbb{Q}`, `P:for every rational ${list(F)}${anyCons ? '; the constraints cut this down, and the search below lists what survives' : ''}.`],
    vtext: `Infinitely many rational solutions: ${freeC.length === 1 ? 'a line' : freeC.length === 2 ? 'a plane' : `a ${freeC.length}-dimensional family`}; the general solution is below.`,
    cert: `Gauss–Jordan elimination over $\\mathbb{Q}$ (exact arithmetic): the coefficient matrix has rank ${piv.length}, so ${list(F)} can be chosen freely and determine the rest. Every solution arises exactly once.` });
}
// linear system over Z with x >= 0 (or > 0): an equation whose coefficients all have one sign bounds each of its unknowns
// by |constant| / |coefficient|. If every unknown is bounded, the box is finite: list every point, exactly.
function linearBox(P, A, b, C) {
  const n = P.vars.length, lo = S.cons.positive ? 1n : 0n, hi = new Array(n).fill(null);
  A.forEach((row, j) => { const nz = row.filter(c => c !== 0n); if (!nz.length) return; const sg = nz[0] > 0n ? 1n : -1n; if (!nz.every(c => c * sg > 0n)) return;
    const rhs = b[j] * sg; row.forEach((c, i) => { if (c === 0n) return; const others = row.reduce((acc, c2, k) => k === i ? acc : acc + c2 * sg * lo, 0n); const h = rhs - others < 0n ? -1n : (rhs - others) / (c * sg); if (hi[i] === null || h < hi[i]) hi[i] = h; }); });
  if (hi.some(h => h === null)) return;
  if (hi.some(h => h < lo)) { Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: 'none', solutions: [], vtext: `No ${S.cons.positive ? 'positive' : 'nonnegative'} solutions.`, cert: `Some equation has all coefficients of one sign, and its constant term is too small for ${S.cons.positive ? 'positive' : 'nonnegative'} values.` }); return; }
  let size = 1n; for (const h of hi) size *= h - lo + 1n; if (size > 3000000n) return;
  const An = A.map(r => r.map(Number)), bn = b.map(Number), H = hi.map(Number), L0 = Number(lo); const x = new Array(n).fill(L0); const sols = [];
  const rec = i => { if (i === n) { if (An.every((r, j) => r.reduce((acc, c, k) => acc + c * x[k], 0) === bn[j])) { const v = x.map(String); if (DE.verify(P, rationalTuple(v)).ok) sols.push(v); } return; } for (let t = L0; t <= H[i]; t++) { x[i] = t; rec(i + 1); } x[i] = L0; };
  rec(0);
  const word = S.cons.positive ? 'positive' : 'nonnegative';
  Object.assign(C, { final: true, noSearch: true, freeOK: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, vtext: sols.length ? undefined : `No ${word} solutions.`,
    cert: `Proven complete: with ${word} unknowns, an equation whose coefficients all have one sign bounds each unknown (${P.vars.map((v, i) => `$${DE.varTex(v)} \\le ${hi[i]}$`).join(', ')}), and all ${size.toLocaleString('en-US')} points of that box were checked exactly.` });
}
function linRow(p0, cs, params) {
  const parts = []; if (p0 !== 0n) parts.push(p0.toString());
  cs.forEach((c, k) => { if (c === 0n) return; const a = c < 0n ? -c : c; const body = (a === 1n ? '' : a.toString()) + params[k]; parts.push(parts.length ? (c < 0n ? '- ' : '+ ') + body : (c < 0n ? '-' : '') + body); });
  return parts.length ? parts.join(' ') : '0';
}
function ecAdd(p, q) { // chord-and-tangent on Y^2 = X^3 + k (a = 0); null is the point at infinity
  if (!p) return q; if (!q) return p; const eqR = (u, v) => u.n === v.n && u.d === v.d;
  let lam; if (eqR(p.x, q.x)) { if (!eqR(p.y, q.y) || p.y.n === 0n) return null; lam = DE.rdiv(DE.rmul(DE.R(3n), DE.rmul(p.x, p.x)), DE.rmul(DE.R(2n), p.y)); }
  else lam = DE.rdiv(DE.rsub(q.y, p.y), DE.rsub(q.x, p.x));
  const x3 = DE.rsub(DE.rsub(DE.rmul(lam, lam), p.x), q.x); return { x: x3, y: DE.rsub(DE.rmul(lam, DE.rsub(p.x, x3)), p.y) };
}
const ecNeg = p => p && { x: p.x, y: DE.rneg(p.y) };
function ecSample(G, T) { // a handful of points: small combinations of the generators, plus torsion
  const mul = (p, n) => { let r = null; const b = n < 0 ? ecNeg(p) : p; for (let i = 0; i < Math.abs(n); i++) r = ecAdd(r, b); return r; };
  const coeffs = G.length === 1 ? [[1], [-1], [2], [-2], [3], [-3]] : [[1, 0], [0, 1], [1, 1], [1, -1], [-1, 0], [0, -1], [-1, -1], [-1, 1], [2, 0], [0, 2]].map(c => c.concat(new Array(G.length - 2).fill(0)));
  const pts = []; const add = p => { if (p && !pts.some(q => q.x.n === p.x.n && q.x.d === p.x.d && q.y.n === p.y.n && q.y.d === p.y.d)) pts.push(p); };
  T.forEach(add);
  for (const c of coeffs) { let p = null; c.forEach((n, i) => { p = ecAdd(p, mul(G[i], n)); }); for (const t of [null, ...T]) add(ecAdd(p, t)); }
  const h = p => { const b = v => (v.n < 0n ? -v.n : v.n) > v.d ? (v.n < 0n ? -v.n : v.n) : v.d; return b(p.x).toString().length; };
  return pts.filter(p => h(p) < 60).sort((a, b) => h(a) - h(b)).slice(0, 14);
}
function knownData() {
  const P = S.P, cls = S.cls, out = { sols: [], notes: [] };
  for (const m of S.idents || []) m.members.forEach(v => out.sols.push({ vals: v, by: m.name.replace(/ \(\d{4}\).*$/, '') }));
  for (const m of S.famous || []) (m.f.sols || []).forEach((v, i) => { try { const u = m.toUser(v); if (DE.verify(P, rationalTuple(u)).ok) out.sols.push({ vals: u, by: (m.f.solBy && m.f.solBy[i]) || m.f.name, ref: m.f.refs[0] }); } catch (e) { /* skip */ } });
  { const gf = cls.fam.find(f => f.id === 'genfermat' && f.data && f.data.status); const G = gf ? DE.gfShape(P) : null;
    if (G) for (const v of DE.gfCandidates(P, G)) if (v.filter(x => x !== '0').some(x => x !== '1' && x !== '-1')) out.sols.push({ vals: v, by: 'known primitive solution (Ratcliffe–Grechuk, Table 1.2)', ref: 'ratcliffegrechuk' }); }
  const g1 = cls.fam.find(f => f.id === 'genus1');
  if (g1 && g1.data.fx.length === 4 && !S.cong) { const f = g1.data.fx.map(c => c * g1.data.alpha); if (f[0] === 0n && f[2] === 0n && f[3] === 1n && f[1] < 0n && DE.isSquare(-f[1])) { const nn = DE.isqrt(-f[1]); out.notes.push({ html: `This is the congruent number curve for n = ${nn}: ${nn} is a congruent number (the area of a right triangle with rational sides) exactly when the curve has a rational point with y ≠ 0, i.e. positive rank. Tunnell's theorem gives a criterion that decides it, one direction assuming the Birch–Swinnerton-Dyer conjecture.`, refs: ['tunnell'] }); } }
  const moK = cls.fam.find(f => f.id === 'mordell');
  const uf = P.domain === 'Z' ? DE.unitFractionForm(P) : null;
  if (uf && uf.a.every(x => x === uf.a[0])) { const g = DE.bgcd(uf.r[0], uf.a[0]) || 1n; let num = uf.r[0] / g, den = uf.a[0] / g; if (den < 0n) { num = -num; den = -den; } const nT = P.vars.length;
    if (nT === 3 && num === 4n && den >= 2n) out.notes.push({ html: `The Erdős–Straus conjecture (1948) says 4/n = 1/x + 1/y + 1/z has a solution in positive integers for every n ≥ 2. It is open; Mordell's identities settle every n outside six residue classes mod 840, and computer checks have reached 10¹⁸ (Salez (2014) to 10¹⁷, Mihnea–Dumitru (2025) beyond). Elsholtz–Tao studied how many solutions there are: few, for a typical prime.`, refs: ['salez14', 'mihneadumitru25', 'elsholtztao'] });
    if (nT === 3 && num === 5n && den >= 2n) out.notes.push({ html: `Sierpiński's conjecture (1956) is the analogue for 5/n = 1/x + 1/y + 1/z; it is also open.`, refs: ['eppsteinegypt'] });
    if (num === 1n && den === 1n) out.notes.push({ html: `The number of solutions of 1 = 1/x₁ + … + 1/xₙ with x₁ ≤ … ≤ xₙ is OEIS A002966: 1, 1, 3, 14, 147, 3462, 294314, …; counting every order, A002967: 1, 1, 10, 215, 12231, 2025462, … The largest denominators come from Sylvester's sequence 2, 3, 7, 43, 1807, …`, refs: ['oeisA002966', 'oeisA002967'] });
    if (nT === 4 && num === 4n && den >= 2n) out.notes.push({ html: `With four terms, 4/n always has a solution (split one term of a 3-term or 2-term expansion with 1/m = 1/(m+1) + 1/(m(m+1))); the open question, Erdős–Straus, is about three terms.`, refs: ['eppsteinegypt'] });
  }
  if (moK && P.domain === 'Z' && moK.data.k === -2n) out.notes.push({ html: "Fermat's sandwich: the solutions (3, ±5) say 25 < 26 < 27, and Fermat claimed 26 is the only number squeezed between a square and a cube. Euler's proof uses unique factorization in ℤ[√−2].", refs: ['conrad1'] });
  if (moK && P.domain === 'Z' && moK.data.k === 1n) out.notes.push({ html: "The solutions (2, ±3) give 3² − 2³ = 1. By Mihăilescu's theorem (Catalan's conjecture, 2002) this is the only pair of consecutive perfect powers.", refs: ['mihailescu', 'metsankyla'] });
  const fam = id => cls.fam.find(f => f.id === id);
  if (fam('threecubes')) {
    const k = DE.formPlusConst(P.eqs[0]).m; const kn = Number(k); const K = DE.KNOWN.threecubes;
    const mod9 = ((kn % 9) + 9) % 9;
    for (const r of K.reps) if (BigInt(r.k) === k) { const v = r.x; if (DE.verify(P, rationalTuple(v)).ok) out.sols.push({ vals: v, by: r.by, ref: r.ref }); }
    if (K.open.includes(kn)) out.notes.push({ html: `${kn} is one of the seven k ≤ 1000 for which no representation is known (Booker–Sutherland 2021).` + (kn === 114 ? ' Epoch AI lists 114 as open as of July 2026.' : ''), refs: ['boosuth', 'epoch114'], status: 'open' });
    if (K.noPrimitive.includes(kn)) out.notes.push({ html: `${kn} has representations, but no primitive one (gcd 1) is known.`, refs: ['boosuth'] });
    if (mod9 === 4 || mod9 === 5) out.notes.push({ html: `k ≡ ${mod9} (mod 9): impossible, since cubes are 0 or ±1 mod 9.`, status: 'none' });
  }
  const nl = fam('nagell');
  if (nl) for (const s of DE.KNOWN.nagell) if (s.n === nl.data.n && s.q === nl.data.q) { const v = P.vars.map(() => '0'); v[nl.data.xi] = s.x; v[nl.data.yi] = s.y; const vv = DE.verify(P, rationalTuple(v)); if (vv.ok) out.sols.push({ vals: v, by: 'Nagell–Ljunggren (classical)', ref: 'bugeaudmignotte' }); const v2 = v.slice(); v2[nl.data.yi] = '-' + s.y; if (s.q % 2 === 0 && DE.verify(P, rationalTuple(v2)).ok) out.sols.push({ vals: v2, by: 'Nagell–Ljunggren (classical)', ref: 'bugeaudmignotte' }); }
  const mo = fam('mordell');
  if (mo && P.domain === 'Z' && !(MT && mtGet(String(mo.data.k)))) { const k = mo.data.k; const ak = k < 0n ? -k : k; out.notes.push({ html: (MT && (ak <= BigInt(MT.N) || mtState(k) === 'ok') ? `This k is in the range of the Analyzer's table (|k| ≤ ${mtN()}), but Sage could not settle the rank of this curve within its time limit, so it is missing there. ` : '') + (ak <= 10000000n ? `|k| = ${ak} ≤ 10⁷: the complete list of integer solutions is in the Bennett–Ghadermarzi tables.` : `|k| > 10⁷: beyond the Bennett–Ghadermarzi tables.`), refs: ['bennettghad'] }); }
  return out;
}

/* ---------------- collect solutions from every source ---------------- */
function allSolutions() {
  if (S.X) return expoSolutions();
  const C0 = S.res && S.res.complete, sig = [S.P, S.res, C0, C0 && C0.solutions, C0 && C0.solutions && C0.solutions.length, S.res && S.res.box, S.res && S.res.search, S.res && S.res.search && S.res.search.solutions.length, S.res && S.res.known, S.res && S.res.known && S.res.known.sols.length, S.kb, S.kb.length, S.claude, S.claude && S.claude.sols && S.claude.sols.filter(s => s.ok).length, S.showTrivial, S.sessionCerts && S.sessionCerts.length];
  if (allSolutions.memo && allSolutions.memo.sig.every((x, i) => x === sig[i])) return allSolutions.memo.out;
  const out = allSolutions0(); allSolutions.memo = { sig, out }; return out;
}
/* Every solution that is shown is first substituted into the problem as it was entered (S.P0: before any renaming of
   the variables), exactly. A tuple that fails is not shown, and the Analyzer says so (Alon, 2026-12-11, after x^2 + 19 = y^5
   was answered with x and y exchanged: each solver had checked its tuples, but against the renamed problem). */
function enteredTuple(vals) { const P = S.P, P0 = S.P0; if (!S.back || !P0) return vals; return P0.vars.map(v => vals[P.vars.indexOf(S.back[v] || v)]); }
function satisfiesEntered(vals) { const P0 = S.P0 || S.P; try { return !!DE.verify(P0, rationalTuple(enteredTuple(vals))).ok; } catch (e) { return false; } }
/* A problem with free variables (S.P.lifted): S.P is the problem in the other variables, and a tuple of S.P is a solution
   only together with values of the free ones. liftOf gives those values (DE.liftTuple: none, finitely many, or infinitely
   many, with witnesses that were substituted into the full problem as entered). */
function liftOf(vals) {
  const P0 = S.P0; if (!P0 || !P0.lifted || S.X) return null;
  if (!S.liftMemo || S.liftMemo.P !== P0) S.liftMemo = { P: P0, m: new Map() };
  const key = vals.join(','), m = S.liftMemo.m;
  if (!m.has(key)) { let out; try { out = DE.liftTuple(P0, rationalTuple(enteredTuple(vals))); } catch (e) { console.warn('lift', e); out = { kind: 'unsure', witnesses: [] }; } m.set(key, out); }
  return m.get(key);
}
function liftWords() { // the free variables in words, for the verdict, the solution list and the exports
  const P = S.P, L = P.lifted, PF = L.full, UC = userCons(), Q = PF.domain === 'Q', prim = !!UC.primitive && !Q;
  const fN = L.names, uN = (S.P0 || P).vars, many = fN.length > 1;
  const texF = fN.map(n => '$' + DE.varTex(n) + '$').join(' and '), texU = uN.length === 1 ? '$' + DE.varTex(uN[0]) + '$' : '$(' + uN.map(DE.varTex).join(', ') + ')$';
  const plainF = fN.join(' and '), plainU = uN.length === 1 ? uN[0] : '(' + uN.join(', ') + ')', plainAll = '(' + PF.vars.join(', ') + ')';
  const adj = ['positive', 'nonneg', 'nonzero'].filter(k => UC[k]).map(k => ({ positive: 'positive', nonneg: 'nonnegative', nonzero: 'nonzero' })[k]);
  const implied = ex => (UC.positive || UC.nonzero) && ex.length === 1 && ex[0].e.filter(Boolean).length === 1; // z ≠ 0 already follows
  const exS = L.exFree.filter(ex => !implied(ex));
  const other = (withPrim) => [UC.distinct ? (uN.length + fN.length > 2 ? 'all values distinct' : 'distinct from the other value') : '', prim && withPrim ? 'keeping the gcd of the whole solution equal to 1' : ''].filter(Boolean);
  const any = (withPrim) => `${plainF} can be any ${adj.join(' ')}${adj.length ? ' ' : ''}${Q ? 'rational number' : 'integer'}${many ? 's' : ''}${exS.length ? ' with ' + exS.map(ex => DE.termsText(ex, PF.vars).replace(/\*\*/g, '^') + ' ≠ 0').join(' and ') : ''}${other(withPrim).length ? ' (' + other(withPrim).join(', ') + ')' : ''}`;
  const how = L.cancelled.length === fN.length ? `${many ? 'cancel' : 'cancels'} when the ${PF.src.length > 1 ? 'equations are' : 'equation is'} simplified` : L.cancelled.length ? `${many ? 'are' : 'is'} in no equation after simplification` : `${many ? 'occur' : 'occurs'} only in a denominator`;
  return { L, PF, UC, Q, prim, fN, uN, many, texF, texU, plainF, plainU, plainAll, any, how, exS };
}
/* The verdict for the full tuple, from the verdict v for the other variables (graded: v.g).
   - No solution in the other variables: none at all.
   - A solution t that extends in infinitely many ways (DE.liftTuple) gives infinitely many solutions, whatever is known about
     the other t. So "finitely many" is never inherited from the curve in the other variables.
   - The description is complete exactly when the one for the other variables is: every solution is such a t together with
     free values meeting the constraints and the denominators, which is what the sentence says.
   - A finite answer needs every t to extend in finitely many ways: only t = 0 with one free variable and gcd = 1. */
function liftVerdict(v) {
  const P = S.P; if (!v || !v.b || !P || !P.lifted) return v;
  const W = liftWords(), { L, fN, uN, prim } = W, sols = allSolutions();
  const inf = sols.filter(x => x.lift && x.lift.kind === 'infinite'), unsure = sols.some(x => !x.lift || x.lift.kind === 'unsure');
  const finW = sols.filter(x => x.lift && x.lift.kind === 'finite').flatMap(x => x.lift.witnesses);
  const tupT = t => t.length === 1 ? t[0] : '(' + t.join(', ') + ')';
  const gOf = t => t.reduce((a, x) => { let u = a, w = (() => { try { const r = DE.rParse(x); return r.n < 0n ? -r.n : r.n; } catch (e) { return 0n; } })(); while (w) [u, w] = [w, u % w]; return u; }, 0n);
  const copr = t => { if (!prim) return ''; const g = gOf(t); return g === 1n ? '' : g === 0n ? `, with gcd(${fN.join(', ')}) = 1` : fN.length === 1 ? `, with ${fN[0]} coprime to ${g}` : `, with gcd(${g}, ${fN.join(', ')}) = 1`; };
  const intro = `${W.texF} ${W.how}, so ${W.many ? 'they are' : 'it is'} free: the ${P.eqs.length > 1 ? 'equations were' : 'equation was'} solved in ${W.texU}, and a solution there is completed by every value of ${W.texF} that meets the constraints${L.exFree.length ? ' and keeps the denominators nonzero' : ''}.`;
  const rest = v.cert ? ` For ${W.texU}: ${v.cert}` : '';
  const out = o => Object.assign({ basis: v.basis, relies: v.relies, reliesOn: v.reliesOn, table: v.table, basisHow: v.basisHow, domainNote: v.domainNote, open: false, lifted: true }, o);
  const zeroAlso = finW.length ? `; also ${W.plainAll} = ${finW.map(tupT).join(' and ')}, where the other coordinates are all 0 and gcd 1 forces ${W.plainF} = ±1` : '';
  const infWhy = ` ${prim ? `Infinitely many values do: the denominators and "distinct" exclude only the zeros of a nonzero polynomial, and the values that keep the gcd equal to 1 (those congruent to 1 modulo the gcd of ${W.texU}) are not confined to such a set.` : 'Infinitely many values do, since the constraints and the denominators exclude only the zeros of a nonzero polynomial.'}`;
  if (v.g === 'none') return Object.assign({}, v, { lifted: true, cert: `${intro} ${S.unlifted ? `None of the ${S.unlifted} solution${S.unlifted === 1 ? '' : 's'} in ${W.texU} can be completed: no value of ${W.texF} meets the constraints and the denominators there.` : 'There is no solution there to complete.'}${S.unlifted ? '' : rest}` });
  const settled = (v.g === 'list' || v.g === 'general') && !unsure;
  if (inf.length) {
    if (settled && v.g === 'list') { const show = inf.map(x => enteredTuple(x.vals));
      return out({ b: 'complete', g: 'general', liftKind: 'exact', cert: intro + infWhy + rest,
        t: show.length <= 12 ? (() => { const notes = show.map(copr), same = notes.every(x => x === notes[0]); // one condition for all, or one per tuple
            const tail = same && notes[0] ? (fN.length === 1 ? notes[0].replace(/^, with \S+ coprime to /, ', coprime to ') : notes[0]) : '';
            return `Infinitely many solutions: every solution has ${same ? `${W.plainU} = ${show.map(tupT).join(' or ')}` : show.map((t, i) => `${W.plainU} = ${tupT(t)}${notes[i]}`).join('; or ')}; and ${W.any(false)}${tail}${zeroAlso}.`; })()
          : `Infinitely many solutions: every solution has ${W.plainU} among the ${show.length} listed below, and ${W.any(true)}${zeroAlso}.` }); }
    if (settled) {       return out({ b: 'complete', g: 'general', liftKind: 'exact', cert: intro + infWhy + rest,
        t: `Infinitely many solutions: ${W.any(true)}, and ${W.plainU} is any solution of the equation${P.eqs.length > 1 ? 's' : ''} in ${uN.join(', ')}${zeroAlso}. For ${W.plainU}: ${v.t}` }); }
    return out({ b: 'complete', g: 'inf', liftKind: 'some', basis: 'verified', relies: undefined, reliesOn: [], table: false, basisHow: '', cert: intro + infWhy + rest,
      t: `Infinitely many solutions: ${W.any(true)}, with each ${W.plainU} that solves the equation${P.eqs.length > 1 ? 's' : ''} in ${uN.join(', ')}. For ${W.plainU}: ${String(v.t || '').replace(/^Complete: /, '')}` });
  }
  if (settled && v.g === 'list') return finW.length
    ? out({ b: 'complete', g: 'list', liftKind: 'list', t: `Complete: ${finW.length} solution${finW.length === 1 ? '' : 's'}, ${W.plainAll} = ${finW.map(tupT).join(' and ')}.`, cert: `${intro} Here the other coordinates are all 0, so gcd 1 forces ${W.texF} $= \\pm 1$; each was checked.${rest}` })
    : out({ b: 'none', g: 'none', liftKind: 'list', t: 'No solutions.', cert: `${intro} None of the solutions in ${W.texU} can be completed.${rest}` });
  // nothing found that extends in infinitely many ways, and no complete answer in the other variables
  if ((v.g === 'inf' || v.g === 'inf0') && !L.exFree.length && !sols.length) return Object.assign({}, v, { lifted: true, liftKind: 'some', cert: intro + rest });
  return out({ b: v.b === 'open' ? 'open' : 'partial', g: finW.length ? 'unksome' : 'unk0', open: !!v.open, liftKind: 'list', basis: v.basis === 'cited' && v.b === 'open' ? 'cited' : 'searched',
    t: finW.length ? `${finW.length} solution${finW.length === 1 ? '' : 's'} found, ${W.plainAll} = ${finW.map(tupT).join(' and ')}; completeness not established.` : v.b === 'open' ? v.t : 'No solutions found; completeness not established.', cert: intro + rest });
}
function allSolutions0() {
  const P = S.P; if (!P || !P.ok) return [];
  S.rejected = 0; S.unlifted = 0; const bad = new Set();
  const seen = new Map(); const add = (vals, src, extra = {}) => { const key = vals.join(','); if (seen.has(key)) { seen.get(key).src.add(src); return; } if (bad.has(key)) return;
    if (!satisfiesEntered(vals)) { bad.add(key); S.rejected++; console.error('A tuple failed the check against the equation as entered and is not shown:', key, src); return; }
    const lift = liftOf(vals); if (lift && lift.kind === 'none') { bad.add(key); S.unlifted++; return; } // no value of the free variables completes it: not a solution
    seen.set(key, Object.assign({ vals, src: new Set([src]) }, extra, lift ? { lift } : {})); };
  const C = S.res.complete; if (C && C.solutions) C.solutions.forEach(v => add(v.map(String), C.src || (C.final ? 'complete' : 'engine')));
  { const o = S.res.local && S.res.local.obstruction; if (o && o.primitive && P.eqs.every(e => DE.isHomog(e))) { const z = P.vars.map(() => '0'); try { if (DE.verify(P, rationalTuple(z)).ok) add(z, 'complete'); } catch (e) { /* no */ } } } // "only the trivial solution": list it
  { const ek = DE.eqKey(P); const lists = (S.sessionCerts || []).concat(kbView().filter(k => k.kind === 'certificate' && Array.isArray(k.values))).filter(c => c.eqKey === ek).map(c => c.values).concat((S.sessionSols || []).filter(x => x.eqKey === ek).map(x => [x.values]));
    for (const vs of lists) vs.forEach(v => { try { if (DE.verify(P, rationalTuple(v)).ok) add(v.map(String), 'Sage'); } catch (e) { /* skip */ } }); }
  if (S.res.box && S.res.box.res) S.res.box.res.solutions.forEach(v => add(v, 'complete'));
  if (S.res.search) S.res.search.solutions.forEach(v => add(v, 'search'));
  if (S.res.known) S.res.known.sols.forEach(s => add(s.vals, /^group law/.test(s.by || '') ? 'engine' : 'literature', { by: s.by, ref: s.ref })); // a point the Analyzer built with the chord-and-tangent law is its own, not the literature's
  if (S.cong) { const zag = S.cong.tri && S.cong.tri.how === 'Zagier'; for (const v of congruentSolutions(S.cong)) { try { if (DE.verify(P, rationalTuple(v)).ok) add(v, zag ? 'literature' : 'complete', zag ? { by: 'Zagier' } : {}); } catch (e) { /* skip */ } } }
  if (S.ggc && S.ggc.w) { const [a, b] = S.ggc.w; for (const [u, v] of [[a, b], [b, a]]) for (const su of ['', '-']) for (const sv of ['', '-']) { const vals = [su + u, sv + v].map(x => x.replace(/^--/, '')); try { if (DE.verify(P, rationalTuple(vals)).ok) add(vals, 'literature', { by: 'Grechuk–Go', ref: S.ggc.id }); } catch (e) { /* skip */ } } }
  const key = DE.eqKey(P);
  for (const k of kbView()) if (k.eqKey === key && k.kind === 'solution' && k.status === 'verified' && Array.isArray(k.values)) { try { if (DE.verify(P, rationalTuple(k.values)).ok) add(k.values, 'log', { by: k.by }); } catch (e) { /* stale */ } }
  if (S.claude && S.claude.sols) S.claude.sols.filter(s => s.ok).forEach(s => add(s.vals, 'Claude'));
  const ed = eslpFam();
  if (ed) { const all = [...seen.values()]; const triv = all.filter(s => DE.eslpKey(ed, s.vals).trivial); S.trivialCount = triv.length; return S.showTrivial ? all : all.filter(s => !DE.eslpKey(ed, s.vals).trivial); }
  S.trivialCount = 0;
  const pg = permGroupOn(); let list = [...seen.values()];
  if (pg && list.length * pg.perms.length <= 30000) for (const s of list) for (const p of pg.perms) { const w = DE.applyPerm(s.vals, p); const k = w.join(','); if (!seen.has(k) && satisfiesEntered(w)) { const lw = liftOf(w); if (lw && lw.kind === 'none') continue; seen.set(k, Object.assign({}, s, { vals: w, src: new Set(s.src) }, lw ? { lift: lw } : {})); } }
  return [...seen.values()];
}
function eslpFam() { const f = S.cls && S.cls.fam.find(f => f.id === 'eslp'); return f ? f.data : null; }

/* A Sage certificate proves completeness only for the exact problem whose code produced it (Dot, 2026-12-07: a list
   certified under Positive was reused after Positive was turned off). The key binds the equation, domain, constraints,
   denominator exclusions and the generated Sage code; the code prints it, so pasted output carries it too. */
const bigJSON = x => JSON.stringify(x, (k, v) => typeof v === 'bigint' ? v.toString() + 'n' : v);
function sageCodeBody(code) { return String(code || '').replace(/\n(?:if not UNPROVEN: )?print\("PROBLEM [a-z0-9]+"\)[^\n]*$/, '').replace(/\nif \(proven, print\("PROBLEM [a-z0-9]+"\)\);[^\n]*$/, ''); }
function problemKey(P, code) {
  if (!P || !P.ok) return null;
  const cons = Object.keys(P.constraints || {}).filter(k => P.constraints[k]).sort().join(',');
  return DE.hashKey([DE.eqKey(P), P.domain, cons, bigJSON(P.exclusions || []), DE.hashKey(sageCodeBody(code))].join('|'));
}
function stampSage(P, code) { // append the problem key to Sage code that prints a SOLUTIONS line
  if (!code || !/SOLUTIONS/.test(code)) return code;
  const body = sageCodeBody(code);
  // code with the Mordell-Weil helper prints the key only when the rank and basis were proven
  return body + `\n${/\bUNPROVEN = False\b/.test(body) ? 'if not UNPROVEN: ' : ''}print("PROBLEM ${problemKey(P, body)}")   # ties this output to the exact problem (equation, domain, constraints) and this code`;
}
function stampGp(P, code) { // the same for PARI/GP code: the key is printed only when the code has set proven = 1
  if (!code || !/SOLUTIONS/.test(code)) return code;
  const body = sageCodeBody(code);
  return body + `\nif (proven, print("PROBLEM ${problemKey(P, body)}"));   \\\\ ties this output to the exact problem (equation, domain, constraints) and this code`;
}
function certFor(P) { // a certificate of completeness for exactly this problem and this code (the Sage code or the PARI/GP code)
  if (!P || !P.ok || P.domain !== 'Z' || !S.code) return null; const keys = [S.code.sage, S.code.gp].filter(Boolean).map(c => problemKey(P, c));
  return (S.sessionCerts || []).find(c => keys.includes(c.problemKey) && c.complete) || kbView().find(k => k.kind === 'certificate' && keys.includes(k.problemKey) && k.complete && Array.isArray(k.values)) || null;
}
/* ± symmetry: variables that occur only to even powers, and a joint sign flip of the rest */
const liftSkew = () => !!(S.P && S.P.lifted && S.P.lifted.exFree.length); // a denominator with a free variable can remove one tuple of a symmetric pair
function symmetry() { if (!S.P || !S.P.ok || S.cons.positive || S.cons.nonneg || liftSkew()) return null; const s = DE.signSymmetry(S.P); return (s.even.length || s.joint) ? s : null; }
function symBlocks() { return S.pg && S.pg.blocks.length ? S.pg.blocks : undefined; }
function permGroupOn() { return S.pg && S.pg.perms.length > 1 && !eslpFam() && !liftSkew() ? S.pg : null; }
const rcmp = (x, y) => { const l = x.n * y.d, r = y.n * x.d; return l < r ? -1 : l > r ? 1 : 0; };
function groupInfo(sols) {
  const ed = eslpFam();
  if (ed) { const groups = new Map(); for (const s of sols) { const ek = DE.eslpKey(ed, s.vals); if (!groups.has(ek.key)) groups.set(ek.key, { rep: s.vals, ek, mult: 1, src: new Set(s.src), by: s.by, ref: s.ref }); else s.src.forEach(x => groups.get(ek.key).src.add(x)); } return { sym: null, eslp: ed, groups: [...groups.values()], total: groups.size }; }
  if (groupInfo.memo && groupInfo.memo.sols === sols) return groupInfo.memo.out;
  const sym = symmetry(), pg = permGroupOn(); const groups = new Map(); const memberOf = new Map(); let total = 0;
  const norm = v0 => { const v = v0.slice(); let mult = 1;
    if (sym) {
      for (const i of sym.even) if (v[i].n !== 0n) { mult *= 2; if (v[i].n < 0n) v[i] = DE.R(-v[i].n, v[i].d); }
      if (sym.joint) { const f = sym.rest.find(i => v[i].n !== 0n); if (f !== undefined) { mult *= 2; if (v[f].n < 0n) for (const i of sym.rest) v[i] = DE.R(-v[i].n, v[i].d); } }
    }
    return [v, mult]; };
  for (const s of sols) {
    const raw = s.vals.map(x => DE.rParse(x)); let [v, mult] = norm(raw); let k0 = v.map(DE.rstr).join(','), key = k0, pc = 1;
    if (pg) {
      if (memberOf.has(k0)) key = memberOf.get(k0);
      else { const orb = new Map(); for (const p of pg.perms) { const [w] = norm(DE.applyPerm(raw, p)); orb.set(w.map(DE.rstr).join(','), w); }
        let best = null; for (const w of orb.values()) { if (!best) { best = w; continue; } for (let i = 0; i < w.length; i++) { const c = rcmp(w[i], best[i]); if (c) { if (c < 0) best = w; break; } } }
        key = best.map(DE.rstr).join(','); for (const k of orb.keys()) memberOf.set(k, key); v = best; pc = orb.size; mult *= pc; }
    }
    if (!groups.has(key)) { groups.set(key, { rep: v.map(DE.rstr), mult, pc, src: new Set(s.src), by: s.by, ref: s.ref }); total += mult; }
    else { const g = groups.get(key); s.src.forEach(x => g.src.add(x)); g.by = g.by || s.by; g.ref = g.ref || s.ref; }
  }
  const out = { sym, pg, groups: [...groups.values()], total }; groupInfo.memo = { sols, out }; return out;
}
function permText(pg) {
  const P = S.P, nm = i => P.vars[i], list = b => b.length === 2 ? `${nm(b[0])} and ${nm(b[1])}` : b.slice(0, -1).map(nm).join(', ') + ' and ' + nm(b[b.length - 1]);
  const fact = k => k <= 1 ? 1 : k * fact(k - 1); const prod = pg.blocks.reduce((t, b) => t * fact(b.length), 1);
  if (prod === pg.perms.length) { if (pg.blocks.length === 1 && pg.blocks[0].length === P.vars.length) return 'order'; return pg.blocks.map(b => b.length === 2 ? 'swapping ' + list(b) : 'the order of ' + list(b)).join(' and '); }
  if (pg.perms.length === 3 && P.vars.length === 3) return `cyclic shifts of (${P.vars.join(', ')})`;
  return `the ${pg.perms.length} permutations of the variables that preserve the equation`;
}
function symText(sym) {
  const P = S.P; const parts = [];
  const names = sym.even.map(i => P.vars[i]); const list = names.length > 1 ? names.slice(0, -1).join(', ') + ' and ' + names[names.length - 1] : names[0];
  if (sym.even.length) parts.push((sym.even.length === 1 ? 'the sign of ' : 'the signs of ') + list);
  if (sym.joint) parts.push(`a joint sign change of (${sym.rest.map(i => P.vars[i]).join(', ')})`);
  return parts.join(' and ');
}
function countText(g) {
  if (g.eslp) { const n = g.groups.length; return `${n} nontrivial primitive solution${n === 1 ? '' : 's'}, up to order${g.eslp.k % 2 === 0 ? ', signs' : ''} and swapping sides`; }
  const n = g.total; const base = `${n} solution${n === 1 ? '' : 's'}`;
  if ((!g.sym && !g.pg) || g.groups.length === n) return base;
  return `${base} (${g.groups.length} up to ${[g.sym && symText(g.sym), g.pg && permText(g.pg)].filter(Boolean).join(' and ')})`;
}
function groupTex(g, sym) {
  const P = S.P; const v = g.rep.map(x => DE.rParse(x));
  const bg = v => { const t = v.toString(); return t.length <= 40 ? t : `${t.slice(0, 12)}\\ldots${t.slice(-12)}`; };
  const cell = (r, i) => { const t = r.d === 1n ? bg(r.n) : (r.n < 0n ? '-' : '') + '\\tfrac{' + bg(r.n < 0n ? -r.n : r.n) + '}{' + bg(r.d) + '}'; return sym && sym.even.includes(i) && r.n !== 0n ? '\\pm ' + t : t; };
  // \bigl( \bigr) instead of \left( \right) so the tuple can break after a comma (KaTeX never breaks inside \left...\right)
  const fr = v.some(r => r.d !== 1n), inner = (fr ? '\\bigl(' : '(') + v.map(cell).join(',\\allowbreak\\ ') + (fr ? '\\bigr)' : ')');
  return sym && sym.joint && sym.rest.some(i => v[i].n !== 0n) ? '\\pm' + inner : inner;
}
/* ---------------- congruent numbers ----------------
   n is congruent when it is the area of a right triangle with rational sides, i.e. when y^2 = x^3 - n^2 x has a rational
   point with y != 0 (positive rank). Recognized forms (over Q): the triangle system a^2 + b^2 = c^2, ab = 2n; the curve
   y^2 = x^3 - n^2 x; three squares in arithmetic progression, x^2 - n = y^2, x^2 + n = z^2. What the Analyzer does:
   - a triangle search (primitive Pythagorean triples), verified exactly; a point with y != 0 has infinite order because
     the torsion of E_n has order 4 (reduction mod primes p = 3 mod 4, where #E_n(F_p) = p + 1, computed here);
   - Tunnell's counts (Tunnell 1983): unequal counts prove n is not congruent (unconditionally, via Coates-Wiles);
     equal counts make n congruent if BSD holds;
   - Monsky's matrix: the 2-Selmer rank s(n); s(n) = 0 proves rank 0, so n is not congruent (unconditionally);
   - Heegner / Monsky: primes p = 5, 7 (mod 8) and 2p with p = 3 (mod 4) are congruent (unconditionally);
   - Zagier's triangle for n = 157, verified exactly here. */
const CN_ZAGIER = { n: 157n, // Zagier's triangle with area 157 (sides as given in Koblitz's book); checked exactly before use
  a: [411340519227716149383203n, 21666555693714761309610n], b: [6803298487826435051217540n, 411340519227716149383203n],
  c: [224403517704336969924557513090674863160948472041n, 8912332268928859588025535178967163570016480830n] };
function cnSqfree(N) { // squarefree kernel of a positive integer (factored) -> { m, primes }
  const { f, complete } = DE.factor(N);
  let m = 1n; const primes = [];
  for (const [p, e] of f) if (e % 2) { m *= BigInt(p); primes.push(BigInt(p)); }
  return { m, primes, complete };
}
function cnLegendre(a, p) { // a mod odd prime p
  a = ((a % p) + p) % p; if (a === 0n) return 0; let r = 1n, b = a, e = (p - 1n) / 2n, mod = p;
  while (e > 0n) { if (e & 1n) r = r * b % mod; b = b * b % mod; e >>= 1n; }
  return r === 1n ? 1 : -1;
}
function cnMonsky(m, primes) { // 2-Selmer rank s(m) of y^2 = x^3 - m^2 x (Monsky, appendix to Heath-Brown 1994)
  const odd = primes.filter(p => p !== 2n), k = odd.length, even = m % 2n === 0n;
  if (!k) return 0;
  const bit = (a, p) => cnLegendre(a, p) === -1 ? 1 : 0;
  const E = odd.map((pi, i) => odd.map((pj, j) => i === j ? 0 : bit(pj, pi)));
  odd.forEach((_, i) => { E[i][i] = E[i].reduce((s, v, j) => j === i ? s : s ^ v, 0); });
  const D = l => odd.map(p => bit(l, p));
  const D2 = D(2n), Dm1 = D(-1n), Dm2 = D(-2n);
  const M = Array.from({ length: 2 * k }, () => new Array(2 * k).fill(0));
  for (let i = 0; i < k; i++) for (let j = 0; j < k; j++) {
    const d = i === j;
    M[i][j] = d ? D2[i] : 0;
    M[i][k + j] = E[i][j] ^ (d ? D2[i] : 0);
    M[k + i][j] = (even ? E[j][i] : E[i][j]) ^ (d ? (even ? D2[i] : Dm2[i]) : 0);
    M[k + i][k + j] = d ? (even ? Dm1[i] : D2[i]) : 0;
  }
  let rank = 0; const A = M.map(r => r.slice());
  for (let c = 0; c < 2 * k && rank < 2 * k; c++) {
    let piv = -1; for (let r = rank; r < 2 * k; r++) if (A[r][c]) { piv = r; break; }
    if (piv < 0) continue; [A[rank], A[piv]] = [A[piv], A[rank]];
    for (let r = 0; r < 2 * k; r++) if (r !== rank && A[r][c]) for (let q = 0; q < 2 * k; q++) A[r][q] ^= A[rank][q];
    rank++;
  }
  return 2 * k - rank;
}
function cnTunnell(m, maxN = 2e8) { // Tunnell's counts; null when m is too large to count here
  const even = m % 2n === 0n, N = Number(even ? m / 2n : m); if (N > maxN) return null;
  const a = even ? 4 : 2; let A = 0, B = 0; // #{x^2 + a y^2 + 8 z^2 = N}, #{x^2 + a y^2 + 32 z^2 = N}
  const isq = v => { if (v < 0) return -1; const r = Math.round(Math.sqrt(v)); return r * r === v ? r : -1; };
  for (let z = 0; 8 * z * z <= N; z++) for (let y = 0; a * y * y + 8 * z * z <= N; y++) {
    const r = N - a * y * y - 8 * z * z, x = isq(r); if (x < 0) continue;
    const w = (x ? 2 : 1) * (y ? 2 : 1) * (z ? 2 : 1); A += w; if (z % 2 === 0) B += w; // 32 z'^2 = 8 (2z')^2
  }
  return { even, N, form1: even ? 'x^2 + 4y^2 + 8z^2' : 'x^2 + 2y^2 + 8z^2', form2: even ? 'x^2 + 4y^2 + 32z^2' : 'x^2 + 2y^2 + 32z^2', A, B, equal: A === 2 * B };
}
function cnTriangle(m, R = 1800, ms = 400) { // a rational right triangle with area m (squarefree), from r > s > 0 coprime, opposite parity
  const t0 = Date.now(), M = Number(m); if (!Number.isSafeInteger(M)) return null;
  for (let r = 2; r <= R; r++) { if (r % 64 === 0 && Date.now() - t0 > ms) return null;
    for (let s = (r % 2) ? 2 : 1; s < r; s += 2) {
      const v = r * s * (r - s) * (r + s); if (v % M) continue; if (!Number.isSafeInteger(v)) break;
      const q = v / M, t = Math.round(Math.sqrt(q)); if (t * t !== q) continue;
      let g = r, h = s; while (h) [g, h] = [h, g % h]; if (g !== 1) continue;
      // legs r^2 - s^2, 2rs, hypotenuse r^2 + s^2 have area m t^2: divide by t
      const T = BigInt(t), rr = BigInt(r), ss = BigInt(s);
      return { a: [rr * rr - ss * ss, T], b: [2n * rr * ss, T], c: [rr * rr + ss * ss, T], how: `r = ${r}, s = ${s}` };
    }
  }
  return null;
}
const cnRed = ([p, q]) => { let g = p < 0n ? -p : p, h = q < 0n ? -q : q; while (h) [g, h] = [h, g % h]; if (q < 0n) { p = -p; q = -q; } return g > 1n ? [p / g, q / g] : [p, q]; };
const cnMul = (x, y) => cnRed([x[0] * y[0], x[1] * y[1]]);
function cnCheck(T, n) { // a^2 + b^2 = c^2 and ab/2 = n, exactly; n = [num, den]
  const [a, b, c] = [T.a, T.b, T.c].map(cnRed);
  const lhs = a[0] * a[0] * b[1] * b[1] + b[0] * b[0] * a[1] * a[1], d2 = a[1] * a[1] * b[1] * b[1];
  const pyth = lhs * c[1] * c[1] === c[0] * c[0] * d2;
  const area = a[0] * b[0] * n[1] === 2n * n[0] * a[1] * b[1];
  return pyth && area;
}
function cnTorsionBound(m) { // gcd of #E(F_p) = p + 1 over primes p = 3 mod 4 not dividing 2m: the torsion order divides it
  let g = 0n; const ps = [];
  for (let p = 3n; ps.length < 4 && p < 400n; p += 4n) { if ([...Array(Number(p) > 3 ? 20 : 0)].some((_, i) => i > 1 && BigInt(i) < p && p % BigInt(i) === 0n) || m % p === 0n) continue; ps.push(p); let a = g, b = p + 1n; while (b) [a, b] = [b, a % b]; g = a; }
  return { g, ps };
}
/* recognize: returns { n: [num, den], form, map } or null; map(tri) gives the user's solution(s) from a triangle */
function congruentForm(P) {
  if (!P || !P.ok || P.domain !== 'Q') return null;
  const sq = e => e.terms.every(t => t.e.filter(k => k).length === 1 && t.e.some(k => k === 2) && t.e.every(k => k === 0 || k === 2));
  const T = e => e.terms.filter(t => t.c !== 0n);
  if (P.eqs.length === 2 && P.vars.length === 3) {
    // a^2 + b^2 = c^2 together with a*b = 2n
    for (const [i, j] of [[0, 1], [1, 0]]) {
      const E1 = T(P.eqs[i]), E2 = T(P.eqs[j]);
      if (E1.length !== 3 || !sq({ terms: E1 })) continue;
      const pos = E1.filter(t => t.c > 0n), neg = E1.filter(t => t.c < 0n);
      const [legs, hyp] = pos.length === 2 && neg.length === 1 ? [pos, neg[0]] : neg.length === 2 && pos.length === 1 ? [neg, pos[0]] : [null, null];
      if (!legs || legs.some(t => t.c !== -hyp.c)) continue;
      const li = legs.map(t => t.e.findIndex(k => k)), hi = hyp.e.findIndex(k => k);
      const prod = E2.find(t => t.e[li[0]] === 1 && t.e[li[1]] === 1 && t.e[hi] === 0), cst = E2.find(t => t.e.every(k => !k));
      if (E2.length !== 2 || !prod || !cst) continue;
      let num = -cst.c, den = 2n * prod.c; if (den < 0n) { num = -num; den = -den; } if (num === 0n) return null;
      return { n: cnRed([num, den]), form: 'triangle', li, hi };
    }
    // x^2 - n = y^2, x^2 + n = z^2 (three squares in arithmetic progression with difference n)
    const E1 = T(P.eqs[0]), E2 = T(P.eqs[1]);
    if (E1.length === 3 && E2.length === 3) {
      const shape = Es => { const c = Es.find(t => t.e.every(k => !k)); const s = Es.filter(t => t !== c); if (!c || s.length !== 2 || !sq({ terms: s }) || s[0].c !== -s[1].c) return null;
        return s.map(t => ({ v: t.e.findIndex(k => k), c: t.c })).concat([{ k: c.c }]); };
      const a = shape(E1), b = shape(E2);
      if (a && b) {
        const common = [a[0].v, a[1].v].find(v => v === b[0].v || v === b[1].v);
        if (common !== undefined) {
          // normalize each to x^2 - w^2 = d, i.e. w^2 = x^2 - d
          const d1 = (eq => { const x = eq.find(t => t.v === common), w = eq.find(t => t.v !== undefined && t.v !== common); return { w: w.v, d: -eq[2].k / x.c, ok: eq[2].k % x.c === 0n }; }); // x.c X^2 - x.c W^2 + k = 0, i.e. W^2 = X^2 - d
          const u = d1(a), v = d1(b);
          if (u.ok && v.ok && u.d === -v.d && u.d !== 0n && u.w !== v.w) { const nn = u.d > 0n ? u.d : -u.d; return { n: [nn, 1n], form: 'ap', x: common, minus: u.d > 0n ? u.w : v.w, plus: u.d > 0n ? v.w : u.w }; }
        }
      }
    }
  }
  if (P.eqs.length === 1 && P.vars.length === 2) {
    // y^2 = x^3 - n^2 x
    const E1 = T(P.eqs[0]); if (E1.length !== 3) return null;
    for (const [yi, xi] of [[0, 1], [1, 0]]) {
      const y2 = E1.find(t => t.e[yi] === 2 && t.e[xi] === 0), x3 = E1.find(t => t.e[xi] === 3 && t.e[yi] === 0), x1 = E1.find(t => t.e[xi] === 1 && t.e[yi] === 0);
      if (!y2 || !x3 || !x1 || y2.c !== -x3.c || x1.c % x3.c !== 0n) continue;
      const k = x1.c / x3.c; // c(y^2 - x^3 - k x) = 0
      if (k >= 0n || !DE.isSquare(-k)) continue;
      return { n: [DE.isqrt(-k), 1n], form: 'curve', x: xi, y: yi };
    }
  }
  return null;
}
const babsN = x => x < 0n ? -x : x;
function congruentInfo(P) {
  const F = congruentForm(P); if (!F) return null;
  const [num, den] = F.n; const N = num * den; // n = num/den = (num*den)/den^2: same class as num*den
  const K = cnSqfree(N); const m = K.m;
  const r8 = Number(m % 8n), primeM = K.primes.length === 1 && K.primes[0] === m, twoP = K.primes.length === 2 && m % 2n === 0n;
  const p = primeM ? m : twoP ? m / 2n : null;
  const info = { F, n: F.n, m, primes: K.primes, factored: K.complete, r8, rootOdd: [5, 6, 7].includes(r8) };
  info.tunnell = cnTunnell(m);
  info.selmer = K.complete ? cnMonsky(m, K.primes) : null;
  info.heegner = primeM && [5, 7].includes(Number(p % 8n)) ? 'prime' : twoP && [3, 7].includes(Number(p % 8n)) ? 'twice' : null;
  // a triangle with area n: found here, or Zagier's for the class of 157
  let tri = cnTriangle(m);
  if (!tri && m === CN_ZAGIER.n && cnCheck(CN_ZAGIER, [157n, 1n])) tri = { a: CN_ZAGIER.a, b: CN_ZAGIER.b, c: CN_ZAGIER.c, how: 'Zagier' };
  info.tri = tri ? cnScale(tri, info) : null;
  info.torsion = cnTorsionBound(m);
  info.verdict = info.tri ? 'congruent' : info.selmer === 0 ? 'not-selmer' : info.tunnell && !info.tunnell.equal ? 'not-tunnell' : info.heegner ? 'congruent-heegner' : info.tunnell ? 'bsd' : info.rootOdd ? 'bsd-parity' : 'unknown';
  return info;
}
function cnScale(tri, info) { // a triangle with area m (squarefree part) -> area n = num/den: n = N/den^2, N/m a square
  const [num, den] = info.n, k = [DE.isqrt(num * den / info.m), den];
  const t = { ...tri, a: cnMul(tri.a, k), b: cnMul(tri.b, k), c: cnMul(tri.c, k) };
  return cnCheck(t, info.n) ? t : null;
}
function congruentSolutions(info) { // the user's variables, from the triangle
  const F = info.F, t = info.tri;
  const fr = x => x[1] === 1n ? String(x[0]) : `${x[0]}/${x[1]}`, neg = x => [-x[0], x[1]];
  const out = [];
  if (F.form === 'curve') for (const x0 of [[0n, 1n], F.n, neg(F.n)]) { const v = []; v[F.x] = x0; v[F.y] = [0n, 1n]; out.push(v.map(fr)); } // the points of order 2
  if (!t) return out;
  if (F.form === 'triangle') {
    for (const [A, B] of [[t.a, t.b], [t.b, t.a]]) for (const s of [1, -1]) for (const h of [t.c, neg(t.c)]) {
      const v = []; v[F.li[0]] = s > 0 ? A : neg(A); v[F.li[1]] = s > 0 ? B : neg(B); v[F.hi] = h; out.push(v.map(fr)); }
  } else if (F.form === 'curve') { // x = (c/2)^2, y = (a^2 - b^2) c / 8
    const x = cnMul(cnMul(t.c, t.c), [1n, 4n]), aa = cnMul(t.a, t.a), bb = cnMul(t.b, t.b);
    const diff = cnRed([aa[0] * bb[1] - bb[0] * aa[1], aa[1] * bb[1]]), y = cnMul(cnMul(diff, t.c), [1n, 8n]);
    for (const yy of [y, neg(y)]) { const v = []; v[F.x] = x; v[F.y] = yy; out.push(v.map(fr)); }
  } else { // x = c/2, x^2 - n = ((a - b)/2)^2, x^2 + n = ((a + b)/2)^2
    const x = cnMul(t.c, [1n, 2n]), s = cnRed([t.a[0] * t.b[1] + t.b[0] * t.a[1], t.a[1] * t.b[1]]), d = cnRed([t.a[0] * t.b[1] - t.b[0] * t.a[1], t.a[1] * t.b[1]]);
    for (const sx of [1, -1]) for (const sm of [1, -1]) for (const sp of [1, -1]) { const v = [], g = (q, k) => k > 0 ? q : neg(q); v[F.x] = g(x, sx); v[F.minus] = g(cnMul(d, [1n, 2n]), sm); v[F.plus] = g(cnMul(s, [1n, 2n]), sp); out.push(v.map(fr)); }
  }
  return out;
}

/* ---------------- congruent numbers: verdict, solutions and card ---------------- */
const cnFrac = x => x[1] === 1n ? String(x[0]) : `${x[0]}/${x[1]}`;
const cnBigTex = v => { const s = (v < 0n ? -v : v).toString(); return (v < 0n ? '-' : '') + (s.length <= 30 ? s : `${s.slice(0, 12)}\\ldots${s.slice(-12)}`); };
const cnFracTex = x => x[1] === 1n ? cnBigTex(x[0]) : `\\tfrac{${cnBigTex(x[0])}}{${cnBigTex(x[1])}}`;
const cnDigits = x => Math.max(...x.map(v => (v < 0n ? -v : v).toString().length));
const cnNTex = info => cnFracTex(info.n);
const CN_RELIES = {
  tunnell: "Tunnell's theorem (1983) together with Coates–Wiles (1977): if $n$ is congruent, Tunnell's counts satisfy $A = 2B$",
  selmer: "Monsky's formula for the 2-Selmer rank of $y^2 = x^3 - n^2x$ (appendix to Heath-Brown 1994): Selmer rank 0 forces rank 0",
  heegner: 'the theorems of Heegner (1952) and Monsky (1990): primes $p \\equiv 5, 7 \\pmod 8$ and $2p$ with $p \\equiv 3 \\pmod 4$ are congruent',
  bsd: 'the Birch–Swinnerton-Dyer conjecture for $y^2 = x^3 - n^2x$ (open)',
  sage: 'a Sage computation (run on SageMathCell from the Analyzer): the rank of $y^2 = x^3 - n^2x$ is 0',
};
function cnVerdict() {
  const I = S.cong; if (!I || I.verdict === 'unknown') return null;
  const N = cnNTex(I), F = I.F, curve = F.form === 'curve';
  const tors = () => { const g = groupInfo(allSolutions()); return `Complete: ${countText(g)}, the points of order 2.`; };
  const none = (rel, why) => curve ? { b: 'complete', t: tors(), basis: 'cited', relies: [rel], cert: `$${N}$ is not a congruent number: ${why}` }
    : { b: 'none', t: `No solutions: $${N}$ is not a congruent number.`, basis: 'cited', relies: [rel], cert: why };
  const inf = curve ? 'Infinitely many rational solutions' : 'Infinitely many solutions';
  switch (I.verdict) {
    case 'congruent': return { b: 'complete', t: `${inf}: $${N}$ is a congruent number.`, basis: 'verified', cert: `A right triangle with rational sides and area $${N}$ was ${I.tri.how === 'Zagier' ? "taken from Zagier's computation" : I.tri.how === 'Sage' ? 'returned by Sage (from a generator of $E(\\mathbb{Q})$)' : I.tri.how === 'PARI' ? `computed by the Analyzer with PARI/GP (from a point of infinite order of $E(\\mathbb{Q})$${I.pari && I.pari.heegner ? ', a Heegner point' : ''})` : 'found by the Analyzer'} and checked exactly by the Analyzer. It gives a point of infinite order on $y^2 = x^3 - n^2x$ with $n = ${N}$, so there are infinitely many; see the congruent number card.` };
    case 'not-sage': return none(CN_RELIES.sage, `Sage computed the rank of $y^2 = x^3 - ${I.m}^2x$ to be 0 (${I.sage.how === 'proven' ? "mwrank's 2-descent, a proof" : "the L-function: $L(E, 1) \\ne 0$, which makes the rank 0 by Coates–Wiles"}), so the curve has only its four torsion points.`);
    case 'not-pari': { const R = I.pari, why = `the Analyzer computed the rank of $y^2 = x^3 - ${I.m}^2x$ with PARI/GP: ${R.lf ? erNotes(R) : 'a 2-descent with the Cassels pairing (ellrank) proves that it is 0'}, so the curve has only its four torsion points.`;
      const v = none(cvLfRelies, why); if (!R.lf) { v.basis = 'verified'; v.relies = undefined; v.basisHow = 'rank of an elliptic curve, PARI/GP ellrank'; } return v; }
    case 'congruent-lf': return { b: 'complete', t: `${inf}: $${N}$ is a congruent number.`, basis: 'cited', relies: [cvLfRelies], cert: `The Analyzer computed with PARI/GP that the $L$-function of $y^2 = x^3 - ${I.m}^2x$ has a simple zero at $s = 1$, so the curve has rank 1 and $${N}$ is congruent; no point of infinite order was computed, so there is no triangle to show (its sides can be enormous).` };
    case 'not-selmer': return none(CN_RELIES.selmer, `the 2-Selmer rank of $y^2 = x^3 - ${I.m}^2x$ is 0 (computed by the Analyzer with Monsky's formula), so the curve has rank 0.`);
    case 'not-tunnell': return none(CN_RELIES.tunnell, `Tunnell's criterion fails ($A_{${I.m}} = ${I.tunnell.A}$, $2B_{${I.m}} = ${2 * I.tunnell.B}$), which rules it out unconditionally.`);
    case 'congruent-heegner': return { b: 'complete', t: `${inf}: $${N}$ is a congruent number.`, basis: 'cited', relies: [CN_RELIES.heegner], cert: `${I.heegner === 'prime' ? `$${I.m}$ is a prime $\\equiv ${I.r8} \\pmod 8$` : `$${I.m} = 2 \\cdot ${I.m / 2n}$ with $${I.m / 2n} \\equiv 3 \\pmod 4$`}, so it is congruent by a theorem; the Analyzer did not find a triangle (its sides can be enormous).` };
    case 'bsd': case 'bsd-parity': {
      const sols = curve ? `${countText(groupInfo(allSolutions()))} known (the points of order 2)` : 'No solution found';
      return { b: 'partial', basis: 'conditional', relies: [CN_RELIES.bsd], t: `${sols}; $${N}$ is congruent, with infinitely many solutions, if the Birch–Swinnerton-Dyer conjecture holds.`, cert: I.verdict === 'bsd' ? `Tunnell's criterion holds ($A_m = 2B_m = ${I.tunnell.A}$), which makes $${N}$ congruent under BSD. The Analyzer's search found no triangle.` : `$${I.m} \\equiv ${I.r8} \\pmod 8$, so the curve's root number is $-1$ and its rank is odd under BSD, hence positive. The Analyzer's search found no triangle.` };
    }
  }
  return null;
}
function cnGpCode(I) { // the congruent number question in PARI/GP (pari/am.gp): rank by 2-descent, else by the L-function
  const m = I.m;
  return [
    `\\\\ Is n = ${m} a congruent number, i.e. the area of a right triangle with rational sides a, b, c?   (PARI/GP with the Analyzer's library am.gp, version ${DE.GP_LIB_VERSION})`,
    `\\\\ A triangle gives the point ((c/2)^2, (a^2 - b^2) c/8) on the curve E: y^2 = x^3 - n^2 x, and the points that arise`,
    `\\\\ are the doubles of the points of infinite order. So n is congruent exactly when E has positive rank.`,
    `n = ${m}; E = ellinit([0, 0, 0, -n^2, 0]);`,
    `print("Step 1. The congruent number curve E: y^2 = x^3 - n^2 x with n = ", n, " (conductor ", ellglobalred(E)[1], "); its torsion is always Z/2 x Z/2: O, (0,0), (n,0), (-n,0).");`,
    `print("Step 2. The rank of E(Q): a 2-descent (ellrank) bounds it from above, points of infinite order bound it from below;");`,
    `print("        if they do not meet, the L-function is tried: L(E,1) != 0 proves rank 0 (Coates-Wiles), a simple zero proves rank 1 (Gross-Zagier, Kolyvagin).");`,
    `m = am_rank(E); V = m[4];`,
    `{ if (m[2] == m[3] || m[1] >= 1, print("RANK ", m[3], if (m[6], " lfunction", " proven")), print("RANK_BOUNDS ", m[2], " ", m[3])); }`,
    `{ if (m[3] == 0, print("Step 3. Rank 0: E(Q) is just the 4 torsion points, so there is no triangle with area ", n, ": ", n, " is NOT congruent."),`,
    `    #V == 0, print("Step 3. ", if (m[2] == m[3], "The rank is positive, so n is congruent, but no point of infinite order was found: the triangle is too large for this search.", "No conclusion: the rank is not proven.")),`,
    `    my(x = V[1][1], y = V[1][2], a = abs((x^2 - n^2)/y), b = abs(2*n*x/y), c = abs((x^2 + n^2)/y));`,
    `    print("Step 3. A point of infinite order: P = ", V[1], ", so ", n, " is congruent. The triangle from P (a, b legs, c hypotenuse):");`,
    `    print("  1. a = ", a); print("  2. b = ", b); print("  3. c = ", c);`,
    `    print("Check: a^2 + b^2 == c^2 is ", a^2 + b^2 == c^2, "; area a*b/2 == ", n, " is ", a*b/2 == n);`,
    `    print("TRIANGLE ", a, " ", b, " ", c);`,
    `    print("Every multiple k*P (k = 2, 3, ...) gives another triangle, so there are infinitely many.")); }`,
  ].join('\n');
}
function cnSageCode(I) {
  const m = I.m;
  return [
    `# Is n = ${m} a congruent number, i.e. the area of a right triangle with rational sides a, b, c?`,
    `# A triangle gives the point ((c/2)^2, (a^2 - b^2) c/8) on the curve E: y^2 = x^3 - n^2 x, and the points that arise`,
    `# are the doubles of the points of infinite order. So n is congruent exactly when E has positive rank.`,
    `n = ${m}`,
    `E = EllipticCurve(QQ, [-n^2, 0])`,
    `print("Step 1. The congruent number curve E:", E)`,
    `print("        conductor", E.conductor(), "; torsion subgroup", E.torsion_subgroup().invariants(), "(always Z/2 x Z/2: O, (0,0), (n,0), (-n,0))")`,
    `print("Step 2. The rank of E(Q). E.rank() runs mwrank's 2-descent and stops with 'rank not provably correct' when the descent is inconclusive.")`,
    `print("        Then E.rank(only_use_mwrank=False) tries the L-function: L(E,1) != 0 proves rank 0 (Coates-Wiles), and L'(E,1) != 0 with root number -1 proves rank 1 (Gross-Zagier, Kolyvagin).")`,
    `r = None`,
    `try:`,
    `    r = E.rank()`,
    `    how = "proven"`,
    `    print("        rank =", r, "(proven by mwrank's 2-descent)")`,
    `except (RuntimeError, ValueError, ArithmeticError) as err:`,
    `    print("        mwrank could not settle the rank:", err)`,
    `    try:`,
    `        r = E.rank(only_use_mwrank=False)`,
    `        how = "lfunction" if r <= 1 else "proven"`,
    `        print("        rank =", r, "(proven, with only_use_mwrank=False)")`,
    `    except (RuntimeError, ValueError, ArithmeticError) as err2:`,
    `        try:`,
    `            lo, hi = E.rank_bounds()`,
    `        except Exception:`,
    `            lo, hi = '?', '?'`,
    `        print("        The rank is NOT proven (%s): Sage shows only %s <= rank <= %s." % (err2, lo, hi))`,
    `        print("RANK_BOUNDS", lo, hi)   # one line for the Analyzer to read back`,
    `if r is not None:`,
    `    print("RANK", r, how)   # one line for the Analyzer to read back`,
    `if r is None:`,
    `    print("Step 3. No conclusion: with the rank unproven, Sage cannot say whether", n, "is congruent.")`,
    `elif r == 0:`,
    `    print("Step 3. Rank 0: E(Q) is just the 4 torsion points, so there is no triangle with area", n, "and", n, "is NOT congruent.")`,
    `else:`,
    `    G = E.gens(proof=False)   # generators of E(Q) modulo torsion`,
    `    P = G[0]`,
    `    print("Step 3. Rank", r, "> 0, so", n, "is congruent. A generator of infinite order: P =", P)`,
    `    x, y = P[0], P[1]`,
    `    # Legs and hypotenuse from any point with y != 0 (the standard map back from E to triangles):`,
    `    a = abs((x^2 - n^2) / y)`,
    `    b = abs(2*n*x / y)`,
    `    c = abs((x^2 + n^2) / y)`,
    `    print("Step 4. The triangle from P (a, b legs, c hypotenuse):")`,
    `    print("  1. a =", a)`,
    `    print("  2. b =", b)`,
    `    print("  3. c =", c)`,
    `    print("Check: a^2 + b^2 == c^2 is", a^2 + b^2 == c^2, "; area a*b/2 ==", n, "is", a*b/2 == n)`,
    `    print("TRIANGLE", a, b, c)   # one line for the Analyzer to read back and recheck`,
    `    print("Every multiple k*P (k = 2, 3, ...) gives another triangle, so there are infinitely many.")`,
    `    print("Canonical height of P (bigger means bigger numbers):", P.height())`,
  ].join('\n');
}
function cnMagmaCode(I) {
  const m = I.m;
  return [
    `// Is n = ${m} a congruent number? Exactly when E: y^2 = x^3 - n^2 x has positive rank.`,
    `n := ${m};`,
    `E := EllipticCurve([-n^2, 0]);`,
    `printf "E: %o\\n", E;`,
    `r, exact := Rank(E);   // exact is true when Magma proved the rank`,
    `printf "rank %o (proven: %o)\\n", r, exact;`,
    `if r eq 0 then`,
    `  printf "rank 0: only the 4 torsion points, so %o is not congruent\\n", n;`,
    `else`,
    `  P := Generators(E)[1];`,
    `  if Order(P) ne 0 then P := [Q : Q in Generators(E) | Order(Q) eq 0][1]; end if;`,
    `  x := P[1]/P[3]; y := P[2]/P[3];`,
    `  a := Abs((x^2 - n^2)/y); b := Abs(2*n*x/y); c := Abs((x^2 + n^2)/y);`,
    `  printf "triangle: a = %o, b = %o, c = %o\\n", a, b, c;`,
    `  printf "check: %o and %o\\n", a^2 + b^2 eq c^2, a*b/2 eq n;`,
    `end if;`,
  ].join('\n');
}
const CN_ABOUT = 'The congruent number curve. The Sage code computes the rank of $y^2 = x^3 - n^2x$ (mwrank\'s descent; if that is inconclusive, the L-function via only_use_mwrank=False, also a proof; if neither settles it, only rank bounds and no conclusion), and when it is positive maps a generator back to a triangle with area $n$ and checks it. Magma does the same with Rank and Generators. Rank 0 proves there is no triangle.';
function congruentCard() {
  const I = S.cong; if (!I) return '';
  const N = cnNTex(I), F = I.F, m = I.m, sameM = I.n[1] === 1n && I.n[0] === m;
  const red = F.form === 'triangle' ? `The system asks for a right triangle with rational sides and area $${N}$; a number that is such an area is called congruent. With $n = ${m}$${sameM ? '' : ` (the squarefree part of $${N}$: multiplying a triangle's sides by $k$ multiplies its area by $k^2$, so $${N}$ has the same answer as $${m}$)`} and $E: y^2 = x^3 - n^2x$, a triangle with legs $a, b$ and hypotenuse $c$ (all positive) gives the point $(x, y) = ((c/2)^2, (a^2 - b^2)c/8)$, and then $x$, $x - n$ and $x + n$ are the squares of $c/2$, $(a - b)/2$ and $(a + b)/2$. Conversely, a rational point with $y \\ne 0$ whose $x$, $x - n$, $x + n$ are all squares gives back the legs $\\sqrt{x + n} \\pm \\sqrt{x - n}$ and $c = 2\\sqrt{x}$; swapping the legs changes the sign of $y$. Those points are exactly the doubles $2Q$ of rational points other than the torsion points $O$, $(0, 0)$, $(\\pm n, 0)$, so they are the non-torsion points of $2E(\\mathbb{Q})$. Hence triangles exist exactly when $E$ has a point of infinite order (positive rank), and then there are infinitely many. Rank 0 means that $E(\\mathbb{Q})$ consists of those four torsion points only, so there is no triangle.`
    : F.form === 'ap' ? `This asks for three rational squares $x^2 - ${N}$, $x^2$, $x^2 + ${N}$ in arithmetic progression with common difference $${N}$. They exist exactly when $${N}$ is a congruent number (the area of a right triangle with rational sides $a, b, c$: take $x = c/2$), and then there are infinitely many.`
    : `This is the congruent number curve. Besides its points of order 2, $(0, 0)$ and $(\\pm ${N}, 0)$, it has rational points exactly when $${N}$ is a congruent number (the area of a right triangle with rational sides), and then infinitely many.`;
  const scale = sameM || F.form === 'triangle' ? '' : `Multiplying a triangle's sides by $k$ multiplies its area by $k^2$, so $${N}$ has the same answer as its squarefree part $n = ${m}$; below, $E$ is $y^2 = x^3 - n^2x$ with $n = ${m}$.`;
  const P = [red, scale];
  if (I.tri) {
    const t = I.tri, big = [t.a, t.b, t.c].some(x => cnDigits(x) > 30);
    P.push(`**A triangle.** $a = ${cnFracTex(t.a)}$, $b = ${cnFracTex(t.b)}$, $c = ${cnFracTex(t.c)}$${big ? ` (numbers of up to ${cnDigits(t.c)} digits, shown abbreviated)` : ''}. ${t.how === 'Zagier' ? "This is Zagier's triangle for $157$, as given in Koblitz's book; the Analyzer" : t.how === 'Sage' ? 'Returned by Sage (the triangle of a generator of $E(\\mathbb{Q})$), and the Analyzer' : `Found by the Analyzer from $${t.how.replace(/ /g, '\\ ')}$ (legs $r^2 - s^2$, $2rs$, scaled), and the Analyzer`} checked $a^2 + b^2 = c^2$ and $ab/2 = ${N}$ exactly. The point it gives has $y \\ne 0$, so it has infinite order: the torsion subgroup's order divides $\\#E(\\mathbb{F}_p) = p + 1$ for each prime $p \\equiv 3 \\pmod 4$ not dividing $2n$ (here $p = ${I.torsion.ps.join(', ')}$, with gcd $${I.torsion.g}$), and the four points with $y = 0$ already account for it.`);
  }
  const T = I.tunnell;
  if (T) P.push(`**Tunnell's test.** For squarefree ${T.even ? 'even' : 'odd'} $n$, let $A_n$ and $B_n$ count the integer solutions of $${T.form1} = ${T.even ? 'n/2' : 'n'}$ and $${T.form2} = ${T.even ? 'n/2' : 'n'}$. Here $n = ${m}$, and $A_{${m}} = ${T.A}$, $B_{${m}} = ${T.B}$. If $n$ is congruent then $A_n = 2B_n$: this direction is a theorem (Tunnell, using Coates–Wiles). The converse, $A_n = 2B_n \\Rightarrow n$ congruent, holds if the Birch–Swinnerton-Dyer conjecture holds for $E$. ${T.equal ? (I.tri || I.heegner ? 'So $A_n = 2B_n$, as it must be.' : 'So $A_n = 2B_n$, and $n$ is congruent if BSD holds.') : 'So $A_n \\ne 2B_n$, and $n$ is <i>not</i> congruent; no conjecture needed.'}`);
  else P.push(`**Tunnell's test.** Counting representations of $${m}$ by Tunnell's ternary forms is too large for the Analyzer.`);
  if (I.selmer != null) P.push(`**2-Selmer rank.** $s(n) = ${I.selmer}$, computed by the Analyzer from Monsky's matrix of Legendre symbols. The rank of $E$ is at most $s(n)$, and has the same parity if BSD holds. ${I.selmer === 0 ? 'Since $s(n) = 0$, the rank is 0 and $n$ is not congruent; this is unconditional.' : `$n \\equiv ${I.r8} \\pmod 8$, so the root number of $E$ is $${I.rootOdd ? '-1' : '+1'}$${I.rootOdd ? ': under BSD the rank is odd, so positive, and every squarefree $n \\equiv 5, 6, 7 \\pmod 8$ would be congruent' : ''}.`}`);
  P.push(`**What is known unconditionally.** Primes $p \\equiv 3 \\pmod 8$ are not congruent (Genocchi, 1855). Primes $p \\equiv 5, 7 \\pmod 8$ and $2p$ for $p \\equiv 3 \\pmod 4$ are congruent (Heegner 1952, Monsky 1990), by Heegner points. Tian (2014) proved that every residue class $5, 6, 7 \\pmod 8$ contains infinitely many squarefree congruent numbers with any given number of prime factors. That every $n \\equiv 5, 6, 7 \\pmod 8$ is congruent is a consequence of BSD and is open in general. Triangles can be enormous: for $157$ the simplest one (Zagier) has a hypotenuse whose numerator has $48$ digits.${I.heegner ? ` For $n = ${m}$, the Heegner/Monsky theorem applies, so $n$ is congruent.` : ''}`);
  { const R = I.pari; if (R && R.state === 'done') P.push(`**PARI/GP.** The Analyzer computed the rank of $E$ on your device: ${R.lo === R.hi ? `$${R.hi}$ (${R.lf ? erNotes(R) : R.hi ? `at most ${R.hi} by a 2-descent with the Cassels pairing, at least ${R.hi} by independent points of infinite order` : 'a 2-descent with the Cassels pairing proves it'})` : `between ${R.lo} and ${R.hi}, not determined`}.${R.hi === 0 ? ` So $E(\\mathbb{Q})$ is the four torsion points and $n = ${m}$ is not congruent.` : R.bad ? ' Its point did not give a triangle that checks, so it was ignored.' : R.point && I.tri && I.tri.how === 'PARI' ? ` The triangle above comes from the point $P = (${R.point.map(fracTex).map(t => t.length > 90 ? '\\ldots' : t).join(', ')})$${R.heegner ? ', a Heegner point' : ''}: $a = |x^2 - n^2|/|y|$, $b = 2n|x|/|y|$, $c = (x^2 + n^2)/|y|$.` : R.lo === R.hi ? ' No point of infinite order was computed, so there is no triangle to show.' : ''}`);
    else if (R && R.state === 'timeout') P.push(`**PARI/GP.** The rank of $E$ was not computed within the ${rtSec(R.budget)} allowed.`); }
  const G = I.sage || {};
  if (G.state === 'done' && G.rank != null) P.push(`**Sage.** SageMathCell computed the rank of $E$: $${G.rank}$ (${G.how === 'proven' ? "mwrank's 2-descent, a proof" : "with only_use_mwrank=False, from the L-function: $L(E, 1) \\ne 0$ proves rank 0 and $L'(E, 1) \\ne 0$ proves rank 1 (Coates–Wiles, Gross–Zagier, Kolyvagin), a proof"}).${G.rank === 0 ? ` So $E(\\mathbb{Q})$ is the four torsion points and $n = ${m}$ is not congruent.` : G.bad ? ' Its triangle did not check, so the Analyzer ignored it.' : I.tri && I.tri.how === 'Sage' ? ' The triangle above came from its generator.' : ''}`);
  const sageMsg = G.state === 'running' ? 'Running in SageMathCell (this can take a minute)…' : G.state === 'error' ? G.msg : '';
  P.push(`${G.state === 'done' ? 'The' : 'Run in Sage computes the rank of $E$ and, when it is positive, a triangle from a generator, on the public SageMathCell server (only when you click); the Analyzer rechecks the triangle exactly. The'} Sage code is under What you can do next.`);
  const btn = G.state === 'done' ? '' : `<div class="row"><button class="am-btn" id="runCnSage"${G.state === 'running' ? ' disabled' : ''}>Run in Sage</button><span class="msg${G.state === 'error' ? ' bad' : ''}">${esc(sageMsg)}</span></div>`;
  const refs = (`<ul class="refs">${['tunnell', 'coateswiles', 'heathbrown94', 'heegner52', 'monsky90', 'tian14', 'koblitz'].map(refItem).join('')}</ul>`);
  const lab = { 'not-sage': ['none', 'not congruent'], 'not-pari': ['none', 'not congruent'], 'congruent-lf': ['complete', 'congruent'], congruent: ['complete', 'congruent'], 'congruent-heegner': ['complete', 'congruent'], 'not-selmer': ['none', 'not congruent'], 'not-tunnell': ['none', 'not congruent'], bsd: ['partial', 'congruent under BSD'], 'bsd-parity': ['partial', 'congruent under BSD'], unknown: ['partial', 'undecided'] }[I.verdict];
  return `<div class="card" data-x="congruent"><h4>Congruent number problem${tipBtn('congruent')} ${badge(lab[0], lab[1])}</h4>${P.filter(Boolean).map(t => `<p>${richInline(t)}</p>`).join('')}${btn}${refs}</div>`;
}

/* ---------------- verdict ---------------- */
function verdict() { const v = verdictA(); if (v) Object.assign(v, gradeOf(v)); return v && S.P && S.P.lifted && !S.X ? liftVerdict(v) : v; }
function verdictA() { let v = verdict1(); const C0 = S.res && S.res.complete;
  if (v && S.nf && S.nf.state === 'conflict') v = { b: 'partial', t: 'Two of the Analyzer\'s methods disagree about this equation, so no complete list is claimed.', cert: '', basis: 'searched' };
  if (v && !v.basis && C0 && C0.final && C0.basis && ['none', 'complete'].includes(v.b)) { v.basis = C0.basis; if (!v.relies) v.relies = C0.relies; } // a solver that rests on a cited theorem says so
  if (v && !v.basis) v.basis = basisOf(v);
  // the Analyzer's own table of Mordell curves is part of the Analyzer (Alon, 2026-12-10): proven by it, with the outside table as an extra check
  if (v && v.basis === 'verified' && settledB(v.b) && ((S.X && S.X.mres && S.X.mres.solutions) || (!S.X && C0 && (C0.final || C0.verdict === 'infinite') && /Sage table/.test(C0.src || '')))) { v.table = true; v.basisHow = 'its table of Mordell curves, computed in Sage'; }
  if (v && v.basis === 'verified' && C0 && C0.final && (C0.rt || C0.lnDescent || C0.qd || C0.cv || C0.er) && C0.basisHow && ['none', 'complete'].includes(v.b)) v.basisHow = C0.basisHow; if (v) v.reliesOn = v.basis === 'cited' || v.basis === 'conditional' ? reliesOf(v) : [];
  if (v && S.X && S.ran && S.ran.d === 'Q' && v.t && !/…$/.test(v.t)) { // variables in exponents are analyzed over Z: say so next to the verdict, and claim nothing more about Q
    const settled = v.b === 'complete' || v.b === 'none';
    if (settled && S.X.cop && S.X.cop.done && S.X.cop.qNote) { v.domainNote = S.X.cop.qNote; return v; } // coprime factors: the proof covers rational values of the variable
    if (settled && /^Infinitely many/.test(v.t)) v.domainNote = 'Answered over $\\mathbb{Z}$, although $\\mathbb{Q}$ was selected: with variables in exponents the Analyzer works with integers only. The integer solutions are rational solutions too, so there are infinitely many rational ones; rational solutions that are not integers are not looked for or described.';
    else { if (settled) { v.t = 'Over the integers: ' + v.t.replace(/^Complete: /, '').replace(/^No solutions/, 'no solutions') + (/[.!]$/.test(v.t) ? '' : '.') + ' The rational problem is not settled by this.'; v.b = 'partial'; }
      v.domainNote = 'Answered over $\\mathbb{Z}$, although $\\mathbb{Q}$ was selected: with variables in exponents the Analyzer works with integers only. What it finds or proves about integer solutions does not settle the rational problem, which can have solutions that are not integers.'; }
    { const X = S.X.X, T = X.terms; // x^y = y^x: the rational answer is classical, so show what the integers miss
      if (X.vars.length === 2 && T.length === 2 && T[0].c === -T[1].c && T.every(t => t.p.every(e => !e) && t.f.length === 1 && t.f[0].m === 1 && !t.f[0].fact && t.f[0].v !== undefined) && T[0].f[0].v === T[1].f[0].n && T[0].f[0].n === T[1].f[0].v && T[0].f[0].v !== T[0].f[0].n) {
        const [a, b] = X.vars.map(DE.varTex); v.domainNote += ` For this equation the positive rational solutions with $${a} \\ne ${b}$ are known (Euler; Sved 1990): $${a} = \\left(1 + \\frac{1}{n}\\right)^{n},\\ ${b} = \\left(1 + \\frac{1}{n}\\right)^{n+1}$ for $n = 1, 2, 3, \\dots$, and the same with $${a}$ and $${b}$ exchanged. Only $n = 1$ gives integers, $(2, 4)$; $n = 2$ gives $\\left(\\frac{9}{4}, \\frac{27}{8}\\right)$.`; } }
  }
  return v; }
/* what a verdict rests on: 'verified' (proved by the Analyzer's own computation), 'cited' (a published proof or an outside
   computation), 'searched' (no proof: a search up to a bound) */
const MORDELL_RELIES = 'the table of integral points on Mordell curves $y^2 = x^3 + k$, computed in Sage (rank by descent or a certified L-value, a saturated Mordell–Weil basis, integral points by elliptic logarithms) and checked against the independent table of Bennett and Ghadermarzi (2015)';
const EC_RELIES_LMFDB = "cited data: the LMFDB's tables of elliptic curves over $\\mathbb{Q}$ of conductor 500000 and more (curves of prime conductor up to 300 million and of conductor divisible only by 2, 3, 5, 7; ranks, generators and integral points as computed for the LMFDB)";
// which table the current curve came from, as a phrase after "the curve <label> of"
const ecSrc = () => S.ec && S.ec.lmfdb ? "the LMFDB's tables for conductors of 500000 and more" : "Cremona's database (the source of the LMFDB's page for it)";
const EC_RELIES = "cited data: J. E. Cremona's database of elliptic curves over $\\mathbb{Q}$ of conductor below 500000, the source of the LMFDB's pages (ranks by modular symbols and descent, generators by mwrank or Heegner points, integral points by elliptic logarithms, computed there with two independent programs)";
const famRelies = f => `the published results on ${f.name.replace(/\s+/g, ' ').trim().replace(/^The /, 'the ')} (references in the classification card)`;
function reliesOf(v) {
  if (v.relies) return v.relies;
  const C = S.res && S.res.complete;
  if (v.basis === 'cited' && C && /Sage table/.test(C.src || '')) return [MORDELL_RELIES];
  if (v.basis === 'cited' && C && /curve database/.test(C.src || '')) return [S.ec && S.ec.lmfdb ? EC_RELIES_LMFDB : EC_RELIES];
  return [];
}
// the headline: proven by the Analyzer (every step computed by it), proven relying on cited results, or not proven
function basisLabel(v) {
  if (!v || !v.basis) return '';
  if (v.basis === 'verified') return 'proven by the Analyzer' + (v.basisHow ? ' (' + v.basisHow + ')' : '');
  if (v.basis === 'searched') return 'not proven: searched up to a bound';
  if (v.basis === 'conditional') return /GRH/.test((v.relies || []).join(' ')) ? 'conditional on GRH' : 'conditional on BSD';
  return ['none', 'complete', 'finite', 'infinite'].includes(v.b) ? 'proven, relies on cited results' : 'status from a cited source';
}
function basisOf(v) {
  if (v.b === 'partial') return 'searched';
  if (v.b === 'open') return 'cited';
  if (v.b === 'none' || v.b === 'complete' || v.b === 'finite' || v.b === 'infinite') { const C = S.res && S.res.complete; return C && (C.final || C.verdict === 'infinite') && /curve database/.test(C.src || '') ? 'cited' : 'verified'; }
  return '';
}
/* The status shown in the Answer box (Alon, 2026-12-15): a head word and a phrase saying exactly what is known.
   "Settled" only for a complete description of every solution, with proof. "Partial" when the number of solutions is
   proven (finitely or infinitely many) but they are not all described. "Unknown" when nothing is proven about the rest;
   "Open problem" replaces Unknown only when the literature records the question as open. A result that depends on an
   unproven hypothesis (BSD, GRH) is graded by what is proven without it. v.b stays the class of the claim. */
const GRADES = {
  none: ['settled', 'Settled', 'no solutions, proven'],
  list: ['settled', 'Settled', 'complete list of solutions, proven'],
  general: ['settled', 'Settled', 'general solution giving every solution, proven'],
  fin0: ['partial', 'Partial', 'finitely many solutions, proven; none found'],
  finsome: ['partial', 'Partial', 'finitely many solutions, proven; some found, list not proven complete'],
  inf: ['partial', 'Partial', 'infinitely many solutions, proven; no description of all of them'],
  inf0: ['partial', 'Partial', 'infinitely many solutions, proven; none found yet'],
  unk0: ['open', 'Unknown', 'no solutions found; not known whether any exist'],
  unksome: ['open', 'Unknown', 'some solutions found; not known whether there are others, or infinitely many'],
};
// an answer with infinitely many solutions: 'general' (a general solution gives every one), 'exact' (described exactly in words), 'some' (families only), '' (not infinite)
const EXACT_RE = /all of them are|every solution is|exactly the multiples|, all of the form /i; // sentences that describe every solution in words
function infKind(v) {
  const X = !!S.X, C = S.res && S.res.complete;
  if (v.liftKind) return v.liftKind === 'list' ? '' : v.liftKind; // a verdict lifted over free variables says which it is
  if (!(/^Infinitely many/.test(v.t || '') || v.b === 'infinite' || (C && C.verdict === 'infinite'))) return '';
  if ((C && C.param && !C.familyOnly) || (X && S.X.cat && S.X.cat.settles) || /the general solution is below/.test(v.t || '')) return 'general';
  return EXACT_RE.test(v.t || '') ? 'exact' : 'some';
}
function gradeOf(v) {
  if (!v || !v.b) return { g: '', open: false };
  const X = !!S.X, r = S.res || {}, n = (X ? expoSolutions() : allSolutions()).length, proven = v.basis !== 'conditional';
  let g;
  if (proven && v.b === 'none') g = 'none';
  else if (proven && (v.b === 'complete' || v.b === 'infinite')) { const k = infKind(v); g = !k ? 'list' : k === 'some' ? (!n && /none was found/.test(v.t || '') ? 'inf0' : 'inf') : 'general'; } // a solution too large to list is still a solution found
  else { const fin = v.b === 'finite' || /^(Finitely many|Exactly \d+ rational solution)/.test(v.t || '') || (!X && S.cls && S.cls.fam.some(f => f.status === 'finite')); g = fin ? (n ? 'finsome' : 'fin0') : n ? 'unksome' : 'unk0'; }
  const notes = X ? (S.X.notes || []) : ((r.known && r.known.notes) || []);
  return { g, open: v.b === 'open' || ((g === 'unk0' || g === 'unksome') && notes.some(x => x.status === 'open')) };
}
const BASIS_LABEL = { verified: GLOSSARY['basis-verified'].tag, cited: GLOSSARY['basis-cited'].tag, searched: GLOSSARY['basis-searched'].tag, conditional: GLOSSARY['basis-conditional'].tag };
function verdict1() { // a variable that occurs only in a denominator: only solvers that account for it may claim completeness
  if (S.X) return expoVerdict();
  const v = verdict0(); if (!v || !S.P || !S.P.ok) return v;
  const C = S.res.complete, free = freeVarsOf(S.P); if (!free.length || (C && C.freeOK) || !['complete', 'none'].includes(v.b)) return v;
  if (v.b === 'none' && S.res.local && S.res.local.obstruction && !(C && C.final)) return v; // a congruence obstruction holds for any value of the free variables
  const F = free.map(i => '$' + DE.varTex(S.P.vars[i]) + '$').join(' and ');
  const n = allSolutions().length;
  return { b: 'partial', t: n ? `${countText(groupInfo(allSolutions()))} found; completeness not established.` : 'No solutions found; completeness not established.', cert: `${F} ${free.length === 1 ? 'occurs' : 'occur'} only in a denominator, and the method used here does not account for ${free.length === 1 ? 'it' : 'them'}, so its verdict is withheld.` };
}
function verdict0() {
  const P = S.P, r = S.res, C = r.complete;
  if (!P || !P.ok) return null;
  const n = allSolutions().length;
  const known = r.known || { notes: [] };
  { const cv = cnVerdict(); if (cv) return cv; }
  { const gv = gfVerdict(); if (gv) return gv; }
  if (C && C.final && C.verdict === 'none') return { b: 'none', t: C.vtext || 'No solutions.', cert: C.cert || C.text };
  if (C && C.final && C.egypt) return { b: 'complete', t: C.vtext, cert: C.cert };
  if (C && C.final && (C.rt || C.qd) && C.verdict === 'complete') return { b: 'complete', t: `Complete: ${countText(groupInfo(allSolutions()))}.`, cert: C.cert }; // solved at run time (rtRun): ahead of a cited verdict
  // A family or general solution is described before the denominators are applied: unless the solver worked out exactly which
  // members a denominator removes (C.denExact), say so (Dot, 2026-12-11: no description may claim an excluded member).
  const denHedge = t => P.exclusions.length && !C.denExact && !/denominator/i.test(t) ? t.replace(/\.\s*$/, '') + ' (except where a denominator vanishes).' : t;
  if (C && C.final && C.vtext && C.verdict === 'complete') return { b: 'complete', t: /^Infinitely many/.test(C.vtext) ? denHedge(C.vtext) : C.vtext, cert: C.cert };
  if (r.local && r.local.obstruction && r.local.obstruction.primitive && P.eqs.every(e => DE.isHomog(e)) && (() => { try { return DE.verify(P, rationalTuple(P.vars.map(() => '0'))).ok; } catch (e) { return false; } })()) { const o = r.local.obstruction; return { b: 'complete', t: `Only the trivial solution (${P.vars.map(() => '0').join(', ')}).`, cert: `Certificate: there is no primitive solution modulo ${o.m}${o.homogenized ? ' (after homogenizing)' : ''}, so every solution is divisible by every power of each prime involved: only 0 remains.` }; }
  if (r.local && r.local.obstruction) { const o = r.local.obstruction; return { b: 'none', t: 'No solutions.', cert: `Certificate: ${o.homogenized ? 'after clearing denominators (homogenizing), ' : ''}there is no ${o.primitive ? 'primitive ' : ''}solution modulo ${o.m}.` }; }
  const cert = certFor(P);
  if (cert) { const g = groupInfo(allSolutions()); return { b: n ? 'complete' : 'none', t: n ? `Complete: ${countText(g)}.` : 'No solutions.', relies: [cert.by === 'PARI' ? 'a PARI/GP computation, run in the browser by the Analyzer' : 'a Sage computation whose output was pasted into the Analyzer'], cert: cert.by === 'PARI' ? `Complete list certified by PARI/GP, run in the browser (${cert.created}); the Analyzer re-verified every solution.` : `Complete list certified by Sage (output pasted ${cert.created}); the Analyzer re-verified every solution.`, basis: 'cited' }; }
  const fm = (S.famous || []).find(m => m.f.verdict && m.f.verdict[P.domain] && !(m.f.zeroFam && ((S.rules && S.rules.solved) || (S.res.complete && S.res.complete.final))));
  if (fm) { const [b, t] = fm.f.verdict[P.domain]; const listed = (fm.f.sols || []).filter(v => { try { return DE.verify(P, rationalTuple(fm.toUser(v))).ok; } catch (e) { return false; } });
    if (b === 'complete' && fm.f.zeroFam && (S.cons.positive || S.cons.nonzero)) return { b: 'none', t: 'No solutions: every solution has a zero coordinate, and the constraints rule those out.', cert: fm.f.name + ': ' + fm.f.text, basis: 'cited', relies: [famRelies(fm.f)] };
    if (b === 'complete' && fm.f.sols.length && !listed.length) return { b: 'none', t: 'No solutions satisfying the constraints.', cert: fm.f.name + ': ' + fm.f.text, basis: 'cited', relies: [famRelies(fm.f)] };
    const tt = b === 'complete' && fm.f.id === 'cannonball' ? `Complete: ${countText(groupInfo(allSolutions()))}.` : t;
    return { b, t: tt, cert: `${fm.f.name}. ${fm.f.text}`, basis: 'cited', relies: [famRelies(fm.f)] }; }
  const gc = S.ggc, t3 = !n && !S.noCite ? GG_TABLE3[ggClassKey(P)] : null;
  if (t3) return { b: 'none', basis: 'cited', relies: ['Grechuk–Go, arXiv:2610.18916, §5 (a cubic-reciprocity argument)'], t: 'No integer solutions (cited proof; not checked by the Analyzer).', cert: `Grechuk–Go prove this by cubic reciprocity (arXiv:2610.18916, §5, Table 3: $${t3}$); the Analyzer does not replay that argument.${gc ? ' Also in the ' + ggcCite(gc) : ''}` };
  if (gc && gc.m === 'OPEN' && !n) return { b: 'open', basis: 'cited', relies: [`the Grechuk–Go classification reports, class ${gc.id}`], t: 'Open problem: no solution is known.', cert: `The only equation of length at most 12 that the Grechuk–Go classification leaves open. They found no integer solution with $\\min(|x|, |y|) \\le 10^7$. ${ggcCite(gc)}` };
  if (gc && gc.m !== 'OPEN' && gc.m !== 'YES') { if (!n) return { b: 'none', basis: 'cited', relies: [`the Grechuk–Go classification reports, class ${gc.id}`], t: 'No integer solutions (cited proof; not checked by the Analyzer).', cert: `Proved in the literature, not re-checked by the Analyzer: ${ggcCite(gc)}` }; console.error('classification says NO, but solutions were found', gc); }
  if (C && C.verdict === 'infinite') return { b: 'complete', t: denHedge(C.vtext || 'Infinitely many solutions; the general solution is below.'), cert: C.param && !C.certAlways ? '' : C.cert };
  if (C && C.verdict === 'rank0') return n === C.expected ? { b: 'complete', t: `Complete: ${n} rational solution${n === 1 ? '' : 's'}.`, cert: C.cert } : { b: 'partial', t: `Exactly ${C.expected} rational solution${C.expected === 1 ? '' : 's'}; ${n} found so far.`, cert: C.cert };
  if (C && C.final) return { b: 'complete', t: `Complete: ${countText(groupInfo(allSolutions()))}.`, cert: C.cert };
  if (r.box && r.box.res) return { b: n ? 'complete' : 'none', t: n ? `Complete: ${countText(groupInfo(allSolutions()))}.` : 'No solutions.', cert: r.box.box.kind === 'sub' ? `Equation ${r.box.box.sub + 1} alone has finitely many solutions meeting the constraints (${r.box.box.subKind === 'order' ? '' : 'bounded region: '}${r.box.box.reason}): all ${r.box.box.subCount} of them were found, and those that also satisfy the other equation${P.eqs.length > 2 ? 's' : ''} are the solutions.` : r.box.box.kind === 'split' ? `Complete by splitting: ${r.box.box.reason}.` : r.box.box.kind === 'order' ? `Complete: ${r.box.box.reason}.` : `The region is bounded (${r.box.box.reason}); every point was checked exactly.` };
  if (known.notes.some(x => x.status === 'open') && !n) return { b: 'open', t: 'Open problem: no solution is known.', cert: '' };
  if (r.solving) return { b: '', t: 'Solving exactly…' + (S.rt && S.rt.state === 'run' && S.rt.step ? ' ' + S.rt.step : S.nf && S.nf.state === 'run' && S.nf.step ? ' ' + S.nf.step : S.cv && S.cv.state === 'run' && S.cv.step ? ' ' + S.cv.step : S.er && S.er.state === 'run' && S.er.step ? ' ' + S.er.step : S.pq && S.pq.state === 'run' && S.pq.step ? ' ' + S.pq.step : S.cnStep ? ' ' + S.cnStep : ''), cert: '' };
  if (r.searching) return { b: '', t: 'Searching…', cert: '' };
  { const sc = scaleFamily(n); if (sc) return sc; }
  { const fc = fourCubesVerdict(n); if (fc) return fc; }
  { const dn = delaunayNagell(); if (dn) return dn; }
  const s = r.search;
  const ed = eslpFam();
  if (s && s.kind === 'eslp' && ed && ed.infinite) { const g = groupInfo(allSolutions()); const proved = (S.idents || []).some(m => !m.trivial); return { b: 'complete', ...(proved ? {} : { basis: 'cited', relies: [`the parametric families in the literature on equal sums of like powers (type ${ed.k}.${ed.L.length}.${ed.R.length}; see the classification card)`] }), t: `Infinitely many nontrivial solutions are known; ${g.groups.length} ${g.groups.length === 1 ? 'is' : 'are'} listed below.`, cert: coverText(s) + (proved ? idPointer('parametric') : ' See the classification card for the parametric families.') }; }
  if (s) {
    const h = s.radius; const fin = S.cls.fam.find(f => f.status === 'finite');
    const cover = coverText(s);
    if (n) return { b: 'partial', t: `${countText(groupInfo(allSolutions()))} found; completeness not established.`, cert: cover + (fin ? ' The theory says there are finitely many.' : '') };
    return { b: 'partial', t: `No solutions found (search ${s.stopped === 'time' ? 'reached' : 'to'} height ${h}).`, cert: cover + (r.local ? ` No local obstruction modulo ${r.local.checked.slice(0, 14).join(', ')}${r.local.checked.length > 14 ? ', …' : ''}.` : '') };
  }
  return { b: '', t: 'Analyzing…', cert: '' };
}

/* x^p + y^q = z^r (coefficients 1) with gcd(x, y, z) = 1: in a solved hyperbolic signature the primitive solutions are the
   known ones (Ratcliffe–Grechuk, Tables 1.1 and 1.2), plus those with a zero coordinate. */
function gfVerdict() {
  const P = S.P; if (!P || P.domain !== 'Z' || !S.cons.primitive) return null;
  const gf = (S.cls.fam || []).find(f => f.id === 'genfermat' && f.data && f.data.status); if (!gf) return null;
  const st = gf.data.status; if (st.kind !== 'hyperbolic') return null;
  const G = DE.gfShape(P); const cand = DE.gfCandidates(P, G);
  const sig = `(${gf.data.sig.join(', ')})`;
  if (!st.solved) {
    const n = allSolutions().length;
    return { b: 'partial', basis: 'cited', relies: ['Darmon–Granville (1995): finitely many primitive solutions'], t: `Finitely many primitive solutions (Darmon–Granville); ${n ? countText(groupInfo(allSolutions())) + ' known' : 'none known with xyz ≠ 0'}; the signature ${sig} is open.`,
      cert: `For 1/p + 1/q + 1/r < 1 Darmon and Granville proved there are finitely many primitive solutions. The signature ${sig} is not among the solved cases listed by Ratcliffe–Grechuk.${st.beal ? ' All exponents are at least 3, so the Beal conjecture predicts that every primitive solution has a zero coordinate.' : ''}` };
  }
  const n = cand.length;
  return { b: n ? 'complete' : 'none', basis: st.grh ? 'conditional' : 'cited', relies: [`the solution of signature ${st.row} (as surveyed by Ratcliffe–Grechuk, Table 1.1)${st.grh ? ', which assumes GRH' : ''}`],
    t: n ? `Complete: ${countText(groupInfo(allSolutions().filter(x => cand.some(c => c.join(',') === x.vals.join(',')))))}.` : 'No primitive solutions.',
    cert: `A generalized Fermat equation of signature ${sig}, hyperbolic since 1/p + 1/q + 1/r < 1. This signature is solved (${st.row}${st.grh ? '; the proof assumes the generalized Riemann hypothesis' : ''}), so its primitive solutions are the ones with a zero coordinate and the known ones with xyz ≠ 0 (Ratcliffe–Grechuk, Table 1.2, with signs and sides rearranged where an odd exponent allows); the Analyzer checked each exactly.` };
}
/* x^3 + d y^3 = 1 (d != 0, either variable first): by Delaunay (1916) and Nagell (1925) there is at most one solution
   besides the trivial one; once the search has found it, the list is complete. */
function delaunayNagell() {
  const P = S.P, r = S.res; if (!P || P.domain !== 'Z' || P.vars.length !== 2 || P.eqs.length !== 1 || !r.search || r.searching || Object.values(S.cons).some(Boolean)) return null;
  const ts = P.eqs[0].terms; if (ts.length !== 3) return null;
  const c0 = ts.find(t => t.e[0] === 0 && t.e[1] === 0), cx = ts.find(t => t.e[0] === 3 && t.e[1] === 0), cy = ts.find(t => t.e[0] === 0 && t.e[1] === 3);
  if (!c0 || !cx || !cy) return null;
  const i = cx.c === -c0.c ? 0 : cy.c === -c0.c ? 1 : -1; if (i < 0 || (i === 0 ? cy.c : cx.c) % c0.c !== 0n) return null; // this variable's cube has coefficient 1 after dividing
  const sols = allSolutions().map(s => s.vals); const triv = sols.filter(v => v[1 - i] === '0'), non = sols.filter(v => v[1 - i] !== '0');
  if (non.length !== 1) return null;
  const a = DE.varTex(P.vars[i]), b = DE.varTex(P.vars[1 - i]); const dd = (i === 0 ? cy.c : cx.c) / -c0.c, ad = dd < 0n ? -dd : dd;
  return { b: 'complete', basis: 'cited', relies: ['the Delaunay–Nagell theorem (Delaunay 1916, Nagell 1925)'], t: `Complete: ${countText(groupInfo(allSolutions()))}.`,
    cert: `Dividing by the constant, this is $${a}^3 ${dd < 0n ? '-' : '+'} ${ad === 1n ? '' : ad}${b}^3 = 1$. By the Delaunay–Nagell theorem such an equation has at most one integer solution besides $(${a}, ${b}) = (1, 0)$ (Conrad's note gives a modern proof, via units of $\\mathbb{Z}[\\sqrt[3]{d}]$). The search found ${triv.length ? 'the trivial solution and ' : ''}one other, so the list is complete.` };
}
/* homogeneous equations: if v is a solution so is k·v (k >= 1), denominators and the constraints positive, >= 0, != 0,
   distinct included. One solution with a nonzero coordinate then gives infinitely many (not the primitive ones). */
function scaleFamily(n) {
  const P = S.P, r = S.res; if (!n || !r.search || r.searching || S.cons.primitive) return null;
  const tdeg = t => t.e.reduce((a, b) => a + b, 0);
  const homog = ts => ts.length > 0 && ts.every(t => tdeg(t) === tdeg(ts[0]));
  if (!P.eqs.every(e => DE.isHomog(e) && e.deg > 0) || !P.exclusions.every(homog)) return null;
  const sols = allSolutions(); const v = prefSeeds(sols.map(s => s.vals))[0] || sols.map(s => s.vals).find(w => w.some(x => x !== '0')); if (!v || v.every(x => x === '0')) return null;
  const k2 = v.map(x => { const q = DE.rParse(x); return DE.R(2n * q.n, q.d); });
  let ok = false; try { ok = DE.verify(P, k2).ok; } catch (e) { /* no */ } if (!ok) return null; // the scaling argument, checked on one multiple
  const any = Object.values(S.cons).some(Boolean);
  return { b: 'complete', basis: 'verified', t: `Infinitely many solutions${any ? ' meeting the constraints' : ''}: the equation is homogeneous, so every multiple of a solution is one (${countText(groupInfo(sols))} listed; not all solutions).`,
    cert: `After clearing denominators every equation is homogeneous of positive degree, and so is every denominator, so if $v$ is a solution then so is $k \\cdot v$ for each integer $k \\ge 1$${any ? ', and the constraints in force still hold' : ''}. For example $k \\cdot ${DE.solTex(v)}$.` };
}
/* x^3 + y^3 + z^3 + t^3 = N: one solution with a suitable pairing gives infinitely many through a Pell equation
   (DE.fourCubesFamily; Andreescu–Andrica, Quadratic Diophantine Equations, 5.6). Not a complete description. */
function fourCubesVerdict(n) {
  const P = S.P, r = S.res; if (!n || !P || P.domain !== 'Z' || P.vars.length !== 4 || P.eqs.length !== 1 || !r.search || r.searching || Object.values(S.cons).some(Boolean) || P.exclusions.length) return null;
  const sols = allSolutions(); const key = S.runId + '|' + sols.length;
  if (!S.fc || S.fc.key !== key) { let f = null; try { f = DE.fourCubesFamily(P, sols.map(s => s.vals).filter(v => v.every(x => /^-?\d+$/.test(x))), Date.now() + 1500); } catch (e) { console.warn('four cubes', e); } S.fc = { key, f }; }
  const f = S.fc.f; if (!f) return null;
  const V = P.vars.map(DE.varTex), [i, j, k, l] = f.idx; const sub = (ix, T, flip) => { const s0 = BigInt(f.sg[ix]) * (flip ? -1n : 1n); return `${V[ix]} = ${f.seed[ix]} ${s0 > 0n ? '+' : '-'} ${T}`; };
  const U0 = BigInt(f.a) - BigInt(f.b), V0 = BigInt(f.c) - BigInt(f.d); const sh = (T, c) => `2${T}${c === 0n ? '' : (c < 0n ? ' - ' : ' + ') + (c < 0n ? -c : c)}`;
  const p = BigInt(f.p), q = BigInt(f.q); const cf = (c, first) => `${c < 0n ? (first ? '-' : '- ') : first ? '' : '+ '}${c === 1n || c === -1n ? '' : (c < 0n ? -c : c)}`;
  const pU = `${p === 1n ? '' : p === -1n ? '-' : p}U`;
  return { b: 'complete', basis: 'verified', t: `Infinitely many solutions: a Pell equation carries one solution to infinitely many others (${countText(groupInfo(sols))} listed; not all solutions).`,
    cert: `From one solution to infinitely many. Start from $${DE.solTex(f.seed)}$ and put $${sub(i, 'X', false)}$, $${sub(j, 'X', true)}$, $${sub(k, 'Y', false)}$, $${sub(l, 'Y', true)}$. The cubes of $X$ and of $Y$ cancel, and with $U = ${sh('X', U0)}$, $V = ${sh('Y', V0)}$ the equation becomes $${cf(p, true)}U^2 ${cf(q, false)}V^2 = ${f.K}$, that is $(${pU})^2 - ${f.D}V^2 = ${p * BigInt(f.K)}$. Here $${f.D}$ is not a square, and $${f.unit[0]}^2 - ${f.D} \\cdot ${f.unit[1]}^2 = 1$ with $${f.unit[1]}$ divisible by $${2n * (p < 0n ? -p : p)}$. Multiplying $${pU} + V\\sqrt{${f.D}}$ by $${f.unit[0]} + ${f.unit[1]}\\sqrt{${f.D}}$ gives a new pair $(U, V)$ with the same parities and the same divisibility, hence a new integer solution, and this can be repeated without end. The next two are $${DE.solTex(f.members[0])}$ and $${DE.solTex(f.members[1])}$; the Analyzer verified both. This is the method of Andreescu–Andrica (Quadratic Diophantine Equations, §5.6); it does not describe all solutions.` };
}
function coverText(s) {
  if (s.kind === 'eslp') return s.radius == null ? 'The search found too many solutions to list completely; these are some of them.' : `Every primitive solution with all values at most ${s.radius}${s.nonnegOnly ? ' (nonnegative values)' : ' in absolute value'} has been found, by matching the sums on the two sides (meet in the middle).`;
  const o = (s.others || []).map(v => v === 'denominator' ? 'the denominator' : '$' + DE.varTex(v) + '$');
  const lst = o.length === 1 ? o[0] : o.slice(0, -1).join(', ') + ' and ' + o[o.length - 1];
  if (!o.length) return '';
  return `Every solution with ${o.length > 1 ? 'all of ' : ''}${lst} at most ${s.radius} in absolute value${s.rational ? ' (rational points in lowest terms, by numerators and denominator)' : ''} has been found; $${DE.varTex(s.solvedFor === 'the denominator' ? 'd' : s.solvedFor)}$ was solved for exactly.`
}
/* ---------------- rendering ---------------- */
/* Cross-references: phrases in the report that name another card or section ("see the congruent number card",
   "under How it was obtained") become links that scroll to that card and flash it. Targets carry data-x keys;
   a phrase is linked only while its target is shown. tests/xref_test.py checks that every link resolves. */
const XREF = [['the congruent number card', 'congruent'], ['the proof-rule card', 'proofrule'], ['the classification card', 'classification'], ['the equal-sums card', 'equal-sums'],
  ['the elliptic-curve card', 'elliptic'], ['the fibration card', 'fibration'], ['the identity card below', 'identities'], ['the identity card', 'identities'], ['the proof card', 'proofcard'],
  ['How it was obtained', 'checks'], ['About this kind of equation', 'classes'], ['What this rests on', 'rests'], ['What you can do next', 'next']];
const XREF_RE = new RegExp(XREF.map(([p]) => p.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|'), 'gi');
const xrefKey = s => (XREF.find(([p]) => p.toLowerCase() === s.toLowerCase()) || [])[1];
const xrefTarget = k => document.querySelector(`#report [data-x~="${k}"], #rail [data-x~="${k}"]`);
// Scroll only the Analyzer's own scrolling pane (the report, or the stage on phones), never the window: scrollIntoView would also
// scroll the site that frames the Analyzer (affinemess.com, claude.ai) and boxes with overflow:hidden.
function xrefScroll(t) {
  let p = t.parentElement; while (p && p !== document.body && p !== document.documentElement) { const oy = getComputedStyle(p).overflowY; if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight + 1) break; p = p.parentElement; }
  if (!p || p === document.body || p === document.documentElement) return;
  const pr = p.getBoundingClientRect(), tr = t.getBoundingClientRect(); const tall = tr.height > pr.height * 0.6 || t.classList.contains('sec');
  const top = p.scrollTop + (tr.top - pr.top) - (tall ? 12 : (pr.height - tr.height) / 2);
  p.scrollTo({ top: Math.max(0, Math.min(top, p.scrollHeight - p.clientHeight)), behavior: 'smooth' });
}
function xrefPass() { for (const id of ['report', 'rail']) xrefPass1(document.getElementById(id)); }
function xrefPass1(root) {
  if (!root) return;
  root.querySelectorAll('a.xref').forEach(a => { if (!xrefTarget(a.dataset.xref)) a.replaceWith(document.createTextNode(a.textContent)); });
  const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => n.parentElement.closest('.katex, a, button, .sec, textarea, script, style, h4, input') ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
  const todo = []; for (let n; (n = w.nextNode());) { XREF_RE.lastIndex = 0; if (XREF_RE.test(n.data)) todo.push(n); }
  for (const n of todo) { const frag = document.createDocumentFragment(); let last = 0; XREF_RE.lastIndex = 0;
    for (let m; (m = XREF_RE.exec(n.data));) { const k = xrefKey(m[0]); if (!k || !xrefTarget(k)) continue;
      frag.append(n.data.slice(last, m.index)); const a = document.createElement('a'); a.className = 'xref'; a.href = '#'; a.dataset.xref = k; a.textContent = m[0]; frag.append(a); last = m.index + m[0].length; }
    if (last) { frag.append(n.data.slice(last)); n.replaceWith(frag); } }
}
{ let queued = false; const ob = new MutationObserver(() => { if (queued) return; queued = true; requestAnimationFrame(() => { queued = false; xrefPass(); ob.takeRecords(); }); });
  for (const id of ['report', 'rail']) { const rep = document.getElementById(id); if (rep) ob.observe(rep, { childList: true, subtree: true, characterData: true }); } }
document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a.xref'); if (!a) return; e.preventDefault();
  const t = xrefTarget(a.dataset.xref); if (!t) return; const d = t.closest('details'); if (d) d.open = true;
  xrefScroll(t); t.classList.remove('xflash'); void t.offsetWidth; t.classList.add('xflash');
  if (t.tagName === 'BUTTON') t.focus({ preventScroll: true }); });
function renderAll() { if (S.X) { renderExpo(); placeClasses(); return; } renderVerdict(); renderClasses(); renderChecks(); renderSolutions(); renderNext(); placeClasses(); }
function renderNext() { renderOffers(); renderClaudePanel(); renderElsewhere(); renderKeep(); renderContribute(); }
/* 3 What you can do next. Every offer says what you get and why it is offered now. Groups, in this order:
   Verify (settled answers: the code offer), Discover (unsettled: more search, more time for a complete method, the
   code offer; always: the other domain), Understand (Claude), Keep and contribute (the proof card, a solution or comment). */
function renderOffers() {
  const P = S.P, X = S.X; if (!X && !(P && P.ok)) { for (const id of ['nextHead', 'offersA', 'offersB']) $('#' + id).innerHTML = ''; return; }
  const v = verdict() || {}, settled = settledB(v.b), done = v.b === 'complete' || v.b === 'none', r = S.res, d = [], after = [];
  const s = !X && r.search;
  if (s && s.kind !== 'eslp' && s.stopped === 'time' && !done) d.push(offer({ title: 'Search further for solutions', get: `Another ${S.searchSec} seconds of search, starting where this one stopped${s.radius != null ? ` (beyond ${s.radius})` : ''}. Any new solution joins the list, and the range covered grows.`,
    why: 'The search stopped at its time limit, not because it ran out of candidates.', body: `<div class="btns">${r.searchingMore ? '<span class="note">Searching further…</span>' : `<button class="am-btn" id="moreSearch">Keep searching (${S.searchSec} s)</button>`}</div>` }));
  if (!X && r.bqTimeout && S.searchSec < 60) d.push(offer({ title: 'Give the exact solver more time', get: 'The complete answer, if the method finishes within 60 seconds.', why: `This equation has a complete method, but it stopped after ${S.searchSec} seconds while computing ${r.bqTimeout}.`, body: '<div class="btns"><button class="am-btn" id="bqMore">Try again with 60 s</button></div>' }));
  const R = !X && S.rt;
  if (R && ['timeout', 'toobig', 'nopari'].includes(R.state) && !done) {
    const h = S.ran && siteUrl(S.ran);
    if (R.state === 'nopari') d.push(offer({ title: 'Solve it completely on affinemess.com', get: 'A proven, complete list of solutions, when the method finishes: there the Analyzer runs PARI/GP on its own.', why: 'A complete method exists for this equation, but PARI/GP cannot run inside claude.ai.',
      body: `<div class="btns"><a class="am-btn" href="${h ? esc(h) : 'https://affinemess.com/#applets/diophantine-analyzer'}" target="_blank" rel="noopener">${h ? 'Open this equation on affinemess.com' : 'Open the Analyzer on affinemess.com'} &#8599;</a></div>` }));
    else if (!S.rtLong) d.push(offer({ title: 'Let the complete method run longer', get: 'A proven, complete list of solutions, if PARI/GP finishes within 5 minutes on your device.', why: R.state === 'toobig' ? 'A complete method exists for this equation, but it was too large to start within the time limit.' : `A complete method exists for this equation, but PARI/GP did not finish it in ${rtSec(R.budget)}.`, body: '<div class="btns"><button class="am-btn" id="rtMore">Keep going (up to 5 minutes)</button></div>' }));
  }
  if (!X && !(S.cls.fam || []).some(f => f.id === 'homog')) { const to = S.domain === 'Z' ? 'Q' : 'Z';
    after.push(offer({ title: to === 'Q' ? 'Ask for the rational solutions instead' : 'Ask for the integer solutions instead', get: `The same equation analyzed over ${to === 'Q' ? 'the rationals' : 'the integers'}, as a new answer.`,
      why: to === 'Q' ? 'Everything above is about integer solutions. Over the rationals the question is a different one, often with a different answer and different methods.' : 'Everything above is about rational solutions. Which of them are integers is a different question, often a harder one.',
      body: `<div class="btns"><button class="am-btn" id="switchDom" data-dom="${to}">Analyze over ${tex(to === 'Q' ? '\\mathbb{Q}' : '\\mathbb{Z}')}</button></div>` })); }
  $('#nextHead').innerHTML = secHead(3, 'What you can do next', '', 'next');
  setHtml($('#offersA'), settled ? (S.code ? goalHead('verify') : '') : goalHead('discover') + d.join(''));
  setHtml($('#offersB'), settled ? (after.length ? goalHead('discover') + after.join('') : '') : after.join(''));
}
function renderKeep() {
  const el = $('#keep'); if (!S.X && !(S.P && S.P.ok)) { el.innerHTML = ''; return; }
  const v = verdict() || {};
  el.innerHTML = goalHead('keep') + (v.b && !S.X ? offer({ x: 'proofcard', title: 'Download a proof card', get: 'A JSON file that records this answer: the problem as analyzed, the solutions, and every claim with what it rests on.',
    why: 'To cite, archive or re-check the answer without the Analyzer: a short Python script replays it and says how much of the verdict its recheck covers.',
    body: `<div class="btns"><button class="am-btn" id="cardBtn">Download proof card</button><a class="am-btn" href="${esc(REFS.replaynb.u)}" target="_blank" rel="noopener" title="A Google Colab notebook that rechecks a proof card in your browser: download the card first, then upload it there">Check it in Colab ↗</a>${tipBtn('proof-card', 'What is a proof card?')}</div><div id="cardOut" hidden><p class="note">Downloads are unavailable here; copy the card (selected) and save it as a .json file.</p><textarea readonly rows="8" style="width:100%;font-family:var(--mono);font-size:11px"></textarea></div>` }) : '') + linkOffer();
}
function linkOffer() { // a link that reopens this problem; built from the analyzed snapshot, like the proof card
  if (!S.ran || !S.ran.l.length) return '';
  const u = shareUrl(S.ran), where = IN_CLAUDE ? 'the Analyzer in Claude' : 'the Analyzer on affinemess.com';
  return offer({ x: 'link', title: 'Copy a link to this answer', get: `A web address that opens ${where} with this problem filled in (the equations, the domain and the constraints) and analyzes it again, so whoever opens it sees this answer.`,
    why: 'To share the answer, cite it, or come back to it.',
    body: u ? `<div class="btns"><button class="am-btn" id="copyLink">Copy link</button></div><p class="note sharelink" id="shareLink" data-raw-ok>${esc(u)}</p>`
      : '<p class="note">This problem is too long to fit in a web address, so there is no link for it. The proof card above records it in full.</p>' });
}
document.addEventListener('click', e => {
  const b = e.target.closest && e.target.closest('#copyLink'); if (!b) return;
  const el = $('#shareLink'), done = t => { b.textContent = t; setTimeout(() => { b.textContent = 'Copy link'; }, 1600); };
  const pick = () => { const r = document.createRange(); r.selectNodeContents(el); const s = getSelection(); s.removeAllRanges(); s.addRange(r); done('Selected: copy it'); };
  try { navigator.clipboard.writeText(el.textContent).then(() => done('Copied'), pick); } catch (_) { pick(); }
});
document.addEventListener('click', e => { const b = e.target.closest && e.target.closest('#switchDom'); if (b) setDomain(b.dataset.dom); });
const badge = (b, label) => b ? `<span class="badge ${b}">${mathText(label || ({ complete: 'settled', none: 'no solutions', partial: 'partial', open: 'open', finite: 'finitely many', infinite: 'infinitely many' }[b] || b))}</span>` : '';
const squash = s => String(s).replace(/\\cdot|\s+/g, '');
function normSame(P) { return P.src.length === P.eqs.length && P.eqs.every((e, i) => squash(DE.eqTex(e, P.vars)) === squash(P.src[i])) && !P.steps.length; }
/* ---------------- the report's frame ----------------
   One order for every result (Alon, 2026-12-10): the problem as read; 1 Answer (status, one sentence, the solutions,
   then "What this rests on": one claim per row, marked proven / cited / searched / not known); 2 How it was obtained
   (numbered steps in the order they happened, then "Not used" with the reason for each method that was skipped);
   3 What you can do next (offers grouped Verify / Discover / Understand / Keep and contribute, each saying what you get
   and why). Background on the class of equation is kept apart: in the side column on wide windows, at the end otherwise.
   Rules: a fact appears once; filled means on, so no action is filled; a named work is a link. */
const secHead = (n, title, scope, x) => `<div class="sec"${x ? ` data-x="${x}"` : ''}>${n ? `<span class="n">${n}</span>` : ''}<h2>${title}</h2>${scope === 'eq' ? '<span class="scope">This equation</span>' : scope === 'cls' ? '<span class="scope cls">The class, not your equation</span>' : ''}</div>`;
const GOALS = { verify: ['Verify', 'confirm what is claimed above, independently'], discover: ['Discover', 'find something the Analyzer does not have yet'], understand: ['Understand', 'learn why'], keep: ['Keep and contribute', ''] };
const goalHead = g => `<h3 class="goal">${GOALS[g][0]}${GOALS[g][1] ? `<span>${GOALS[g][1]}</span>` : ''}</h3>`;
const offer = o => `<div class="act"${o.x ? ` data-x="${o.x}"` : ''}><h3>${richInline(o.title)}</h3><dl class="gw"><dt>You get</dt><dd>${richInline(o.get)}</dd><dt>Why</dt><dd>${richInline(o.why)}</dd></dl>${o.body || ''}</div>`;
// replace a pane's HTML without closing the folds the visitor opened (a job finishing re-renders the report)
function setHtml(el, html) { const open = [...el.querySelectorAll('details[open][data-fold]')].map(d => d.dataset.fold); el.innerHTML = html; for (const k of open) { const d = el.querySelector(`details[data-fold="${k}"]`); if (d) d.open = true; } }
const settledB = b => b === 'complete' || b === 'none' || b === 'infinite';
const WIDE = window.matchMedia('(min-width:1400px)');
function placeClasses() { const c = $('#classes'), to = WIDE.matches ? $('#rail') : $('#report'); if (c && to && c.parentElement !== to) to.appendChild(c); }
WIDE.addEventListener('change', placeClasses);
function problemHtml(o) { // o: { dom, eqTex, unknowns, domain, cons, kind }
  return `<span class="am-label dom">${o.dom}</span><div class="bigeq">${tex(o.eqTex, true)}</div>
    <ul class="readas"><li><b>Unknowns</b>${o.unknowns}</li><li><b>Domain</b>${o.domain}</li><li><b>Constraints</b>${o.cons}</li><li><b>Kind</b>${o.kind}</li>${o.as ? `<li class="analyzedas"><b>Analyzed as</b>${o.as}</li>` : ''}</ul>`;
}
const stripP = h => String(h).replace(/^<p>|<\/p>$/g, '');
function headHtml(v) { // the status (head word and phrase) and the one-sentence answer; the sentence keeps only what the status does not say
  if (!v) return '';
  const G = GRADES[v.g];
  let t = String(v.t || '').replace(/^Complete: (.)/, (m, c) => c.toUpperCase());
  if (G) t = t.replace(/^No solutions found; completeness not established\.$/, '').replace(/; completeness not established\.$/, '.').replace(/^Open problem: no solution is known\.$/, '').replace(/^No solutions\.$/, '')
    .replace(/; not all solutions\)/, ')').replace(/ \(not all solutions\)/, '').replace(/; the general solution is below\.$/, '.');
  return `${G ? `<span class="status ${v.open ? 'open' : G[0]}" data-grade="${v.g}"${v.open ? ' data-open="1"' : ''}><b>${v.open ? 'Open problem' : G[1]}</b><span class="ph">${G[2]}</span></span>` : ''}<span class="say vline">${richInline(t)}</span>${v.domainNote ? `<div class="note domnote"><b>Domain.</b> ${stripP(rich(v.domainNote))}</div>` : ''}`;
}
const BG_ALSO = `Also checked against the independent table of <a href="${'https://arxiv.org/abs/1311.7077'}" target="_blank" rel="noopener">Bennett and Ghadermarzi (2015)</a>.`;
/* "What this rests on": one claim per row. tag: proven (by the Analyzer's own computation, its Sage tables included),
   cited (a published proof, or a status taken from the literature), conditional, searched, unknown. */
function restsRows(v) {
  const X = !!S.X, r = S.res, C = r.complete, rows = [];
  const n = (X ? expoSolutions() : allSolutions()).length;
  const eqw = !X && S.P.eqs.length > 1 ? 'equations' : 'equation', anyCons = Object.values(userCons()).some(Boolean);
  if (n) rows.push(['proven', 'Proven', n === 1 ? `The solution shown satisfies the ${eqw}${anyCons ? ' and the constraints' : ''}.` : `Every solution shown satisfies the ${eqw}${anyCons ? ' and the constraints' : ''}.`, S.P && S.P.lifted && !X ? `By the Analyzer: exact substitution into the equation as entered, with a value of ${stripP(rich(liftWords().texF))} chosen for each.` : 'By the Analyzer: exact substitution into the equation as entered.']);
  if (!v || !v.b) return rows;
  const notes = !X && r.known ? r.known.notes.slice() : [], noteHtml = nt => proseHtml(nt.html) + ((nt.refs || []).length ? `<ul class="refs">${nt.refs.map(refItem).join('')}</ul>` : '');
  const relies = (v.reliesOn || []).map(x => stripP(rich(x))).join('; ');
  const table = !!v.table;
  const s = X ? S.X.search : r.search;
  const cover = s ? (X ? expoCover(s) : coverText(s)) : '';
  const fin = !X && !(S.P && S.P.lifted) && S.cls && S.cls.fam.find(f => f.status === 'finite'); // with a free variable, finiteness in the other variables says nothing about the whole
  if (settledB(v.b)) {
    const inf = /^Infinitely many/.test(v.t || '') || v.b === 'infinite' || (C && C.verdict === 'infinite');
    const gen = infKind(v) === 'general' && !v.liftKind;
    const claim = v.b === 'none' ? 'There are no solutions.' : inf ? (gen ? 'The general solution above gives every solution.' : EXACT_RE.test(v.t || '') || v.liftKind === 'exact' ? 'The solutions are exactly the ones described above.' : 'There are infinitely many solutions.') : n ? 'There are no other solutions.' : stripP(rich(v.t));
    const hasArg = !!(v.cert || (C && C.cert));
    if (v.basis === 'cited') rows.push(['cited', 'Proven, cited', claim, `Relies on ${relies || 'a cited result'}.${hasArg ? ' The argument is under How it was obtained.' : ''}`, 'basis-cited']);
    else if (v.basis === 'conditional') rows.push(['conditional', 'Conditional', claim, `${/GRH/.test(relies) ? 'This assumes the generalized Riemann hypothesis' : 'This follows from the Birch–Swinnerton-Dyer conjecture'}; it is not proven.${relies ? ' Relies on ' + relies + '.' : ''}`, 'basis-conditional']);
    else rows.push(['proven', 'Proven', claim, `By the Analyzer${table ? ': its table of Mordell curves $y^2 = x^3 + k$, computed in Sage (the rank, a Mordell–Weil basis, then every integral point by elliptic logarithms)'.replace(/\$(.+?)\$/, (m, t) => tex(t)) : v.basisHow ? ' (' + esc(v.basisHow) + ')' : ''}.${hasArg ? ' The argument is under How it was obtained.' : ''}${table ? ' ' + BG_ALSO : ''}`, 'basis-verified']);
    if (v.g === 'inf' || v.g === 'inf0') rows.push(['unknown', 'Not known', 'A description of all the solutions.', 'What is proven is that there are infinitely many. Nothing here describes every one of them.']);
  } else {
    if (v.basis === 'cited' || v.basis === 'conditional') { const nt = !relies && notes.length ? notes.shift() : null; rows.push([v.basis, v.basis === 'cited' ? 'Cited' : 'Conditional', v.b === 'open' ? 'No solution is known to anyone.' : stripP(rich(v.t)), relies ? `Relies on ${relies}.` : nt ? noteHtml(nt) : 'The source is under How it was obtained.']); }
    if (cover) rows.push(['searched', 'Searched', n ? 'There is no other solution in the range searched.' : 'There is no solution in the range searched.', `By the Analyzer: ${stripP(rich(cover.replace(/^[A-Z]/, c => c.toLowerCase())))} This says nothing beyond that range.`, v.basis === 'searched' ? 'basis-searched' : '']);
    if (r.local && !r.local.obstruction && r.local.checked && r.local.checked.length && !n) rows.push(['proven', 'Proven', 'No congruence rules a solution out.', `By the Analyzer: solvable modulo each of the ${new Set(r.local.checked).size} moduli tried (up to ${Math.max(...r.local.checked)}). This does not show that a solution exists.`]);
    if (!r.searching && !r.solving) rows.push(['unknown', 'Not known', v.b === 'finite' ? 'The complete list of solutions.' : n ? 'Whether these are all the solutions.' : 'Whether a solution exists.', fin ? 'The theory says there are finitely many, but it gives no list.' : v.b === 'open' ? 'This is an open problem.' : 'Neither a proof nor a complete method is in hand here.']);
  }
  if (!X && S.nf && S.nf.state === 'done' && S.nf.role === 'second' && settledB(v.b)) rows.push(['proven', 'Proven', 'A second proof gives the same list.', `By the Analyzer: ${S.nf.out[0] === 'split' ? 'factoring over the integers' : 'descent in the ring of integers of ' + tex(`\\mathbb{Q}(${nfSq(S.nf.out[4])})`)} (class group, units and Thue equations in PARI/GP, unconditional). Both arguments are under How it was obtained.`]);
  if (!X && S.nf && S.nf.state === 'done' && S.nf.role === 'upgrade' && S.nf.other.relies.length && settledB(v.b)) rows.push(['cited', 'Cited', 'The literature has the same answer.', S.nf.other.relies.map(x => stripP(rich(x))).join('; ') + '.']);
  for (const nt of notes) rows.push(['cited', 'Cited', 'From the literature on this equation', noteHtml(nt)]);
  return rows;
}
function restsHtml(v) { const rows = restsRows(v); return rows.length ? `<h3 class="sub">What this rests on</h3><ul class="ledger" data-x="rests">${rows.map(([t, label, claim, how, tip]) => `<li${tip ? ` class="main" data-label="${esc(basisLabel(v))}"` : ''}><span class="tag ${t}">${label}${tip ? tipBtn(tip, 'What does ' + label + ' mean?') : ''}</span><span><span class="claim">${claim}</span>${how ? `<span class="how">${how}</span>` : ''}</span></li>`).join('')}</ul>` : ''; }
function renderVerdict() {
  const P = S.P; const off = !P || !P.ok; $('#answer').classList.toggle('off', off);
  if (off) { $('#problem').innerHTML = `<div class="verdict"><div class="vline">${P && P.error ? `<i>${esc(P.error)}</i>` : 'Type an equation on the left.'}</div></div>`; for (const id of ['answerHead', 'vhead', 'general', 'rests', 'nextHead', 'offersA', 'offersB', 'keep']) $('#' + id).innerHTML = ''; return; }
  const v = verdict();
  const cons = Object.entries(userCons()).filter(([k, on]) => on && !(S.domain === 'Q' && k === 'primitive')).map(([k]) => CONS.find(c => c.k === k).l.toLowerCase());
  const fm = (S.famous || [])[0], f0 = (S.cls.fam || [])[0];
  $('#problem').innerHTML = problemHtml({ dom: `${S.domain === 'Z' ? 'Integer' : 'Rational'} solutions of`, eqTex: P.src.length > 1 ? `\\left\\{\\begin{array}{l}${P.src.join('\\\\')}\\end{array}\\right.` : P.src[0],
    unknowns: tex((P.lifted ? P.lifted.full : S.back && S.P0 ? S.P0 : P).vars.map(DE.varTex).join(', ')), domain: S.domain === 'Z' ? `integers ${tex('\\mathbb{Z}')}` : `rationals ${tex('\\mathbb{Q}')}`, cons: cons.length ? mathText(cons.join(', ')) : 'none',
    kind: fm ? mathText(fm.f.name) : f0 ? mathText(f0.title) : 'no special structure recognized',
    as: [P.lifted ? (() => { const W = liftWords(); return `${tex(S.P0.eqs.map(e => DE.eqTex(e, S.P0.vars)).join(',\\ '))} in ${stripP(rich(W.texU))} alone. ${stripP(rich(W.texF))} ${W.how}, so ${W.many ? 'they are' : 'it is'} free: any value allowed by the constraints${W.L.exFree.length ? ' and the denominators' : ''} completes a solution. The answer below is for the full ${stripP(rich('$(' + W.PF.vars.map(DE.varTex).join(', ') + ')$'))}.`; })() : '', S.back && S.P0 ? `${tex(P.eqs.map(e => DE.eqTex(e, P.vars)).join(',\\ '))}, with ${tex(S.P0.vars.filter(v => S.back[v] && S.back[v] !== v).map(v => `${DE.varTex(S.back[v])} = ${DE.varTex(v)}`).join(',\\ '))}. Everything below uses ${tex(P.vars.map(DE.varTex).join(', '))}.` : ''].filter(Boolean).join(' ') });
  $('#answerHead').innerHTML = secHead(1, 'Answer', 'eq');
  $('#vhead').innerHTML = headHtml(v);
  const C = S.res.complete;
  $('#general').innerHTML = C && C.param ? (Array.isArray(C.param) ? C.param.map(paramLine) : [`<div class="bigeq param">${tex(C.param, true)}</div>`]).join('') : '';
  $('#rests').innerHTML = restsHtml(v);
}
/* ---------------- proof cards: a downloadable, replayable record of the verdict ----------------
   Every claim says what it rests on: 'verified' (computed by the Analyzer; the replay script rechecks it independently
   where it can), 'cited' (a published proof or an outside computation; the card gives the reference), 'searched' (a
   search up to a bound, not a proof). tools/diophantine-analyzer/replay/replay_card.py replays a card (Python 3, SymPy). */
const CARD_REPLAY = 'https://affinemess.com/tools/diophantine-analyzer/replay/replay_card.py';
const CARD_SCHEMA = 'https://affinemess.com/tools/diophantine-analyzer/replay/proof-card.schema.json', CARD_SCHEMA_VERSION = '1.9'; // replay/SPEC.md
const plainCert = s => String(s || '').replace(/<[^>]+>/g, '').replace(/\$\$?([^$]+)\$\$?/g, '$1').replace(/\\text\{([^}]*)\}/g, '$1').replace(/\\pm\b/g, '±').replace(/\\le(q)?\b/g, '≤').replace(/\\ge(q)?\b/g, '≥').replace(/\\cdot\b/g, '·').replace(/\\sqrt\{([^}]*)\}/g, '√($1)').replace(/\\langle\b/g, '⟨').replace(/\\rangle\b/g, '⟩').replace(/\\(mathbb|mathrm)\{([^}]*)\}/g, '$2').replace(/\\[,;! ]/g, ' ').replace(/\s+/g, ' ').trim();
function proofCard() { // built from the analyzed snapshot (S.ran), never from settings or text edited since
  if (!S.ran) return null;
  const keep = { cons: S.cons, domain: S.domain };
  const uc = S.ucons; // a problem with a free variable was solved without gcd = 1 (userCons): the card is built the same way
  S.cons = Object.fromEntries(Object.keys(S.cons).map(k => [k, S.ran.c.includes(k) && !(k === 'primitive' && S.P && S.P.lifted)])); S.domain = S.ran.d;
  if (S.P && S.P.lifted) S.ucons = Object.fromEntries(Object.keys(S.cons).map(k => [k, S.ran.c.includes(k)]));
  try { return proofCard0(); } finally { S.cons = keep.cons; S.domain = keep.domain; S.ucons = uc; }
}
// what the verdict asserts, in the grades of the status label (GRADES): the replay script needs it to tell "infinitely many" from "every solution"
const cardStatus = v => (v.g && GRADES[v.g] ? { status: v.g, status_meaning: (v.open ? 'Open problem' : GRADES[v.g][1]) + ': ' + GRADES[v.g][2] } : {});
function cnClaim(v) { // the congruent-number claim on the proof card: the numbers the replay script recomputes
  const I = S.cong, c = { basis: v.basis || 'verified', kind: 'congruent-number', statement: plainCert(v.t + ' ' + (v.cert || '')), n: cnFrac(I.n), m: Number(I.m) };
  if (I.tri) c.triangle = { a: cnFrac(I.tri.a), b: cnFrac(I.tri.b), c: cnFrac(I.tri.c), source: I.tri.how === 'Zagier' ? "Zagier (in Koblitz's book), checked exactly" : I.tri.how === 'Sage' ? 'returned by Sage from a generator, checked exactly by the Analyzer' : `found by the Analyzer (${I.tri.how})` };
  if (I.tunnell) c.tunnell = { A: I.tunnell.A, B: I.tunnell.B, forms: [I.tunnell.form1, I.tunnell.form2], N: I.tunnell.N };
  if (I.selmer != null) c.selmer_rank = I.selmer;
  c.relies_on = (v.reliesOn || []).map(plainCert);
  c.replayed = 'the squarefree class, the triangle (exact), Tunnell\'s counts and the 2-Selmer rank are recomputed; the theorems relating them to the verdict are cited';
  return c;
}
function expoCard() { // variables in exponents: the solutions are replayed; the argument is recorded with its basis
  const E = S.X, X = E.X, v = verdict(); if (!v || !v.b) return null;
  const cons = Object.keys(S.cons).filter(k => S.cons[k] && k !== 'primitive');
  const sols = expoSolutions().map(s => ({ values: s.vals.map(String), sources: [...s.src] }));
  const claims = [];
  if (sols.length) claims.push({ basis: 'verified', kind: 'solutions', statement: `Each of the ${sols.length} listed solution${sols.length === 1 ? '' : 's'} satisfies the equation, with the exponents nonnegative.` });
  const o = S.res.local && S.res.local.obstruction;
  if (v.basis === 'cited') claims.push({ basis: 'cited', kind: 'reference', statement: plainCert(v.cert || v.t), refs: (v.reliesOn || []).map(plainCert), replayed: 'the cited results are named, not rechecked' });
  else if (v.basis === 'searched' && E.search) claims.push({ basis: 'searched', kind: 'computation', statement: plainCert(v.cert || v.t), replayed: 'not replayed: rerun the search in the Analyzer' });
  else claims.push({ basis: v.basis || 'verified', kind: 'computation', statement: plainCert(v.cert || v.t), replayed: o ? `the obstruction modulo ${o.m} is rechecked by the Analyzer only` : 'the argument is rechecked by the Analyzer only' });
  return {
    schema_version: CARD_SCHEMA_VERSION, schema: CARD_SCHEMA,
    format: 'Diophantine Analyzer proof card',
    created: new Date().toISOString(), page: 'https://affinemess.com/diophantine-analyzer.html',
    replay: `python3 replay_card.py card.json   (script: ${CARD_REPLAY}; needs Python 3 and SymPy)`,
    bases: { verified: 'computed on the Analyzer page; the replay script rechecks what it can independently', cited: 'proved in a cited source or by an outside computation; not rechecked', searched: 'searched up to a bound; not a proof' },
    problem: { input: S.ran.l, domain: S.ran.d === 'Q' && E.cop && E.cop.done && E.cop.qNote ? 'Q' : 'Z', constraints: cons, variables: X.vars, exponent_variables: X.vars.filter((_, i) => X.ev[i]), equations: [DE.xText(X) + ' = 0'] },
    verdict: { kind: v.b, ...cardStatus(v), text: v.t, basis: v.basis || '', basis_meaning: basisLabel(v), relies_on: (v.reliesOn || []).map(plainCert), argument: plainCert(v.cert) },
    solutions: sols, claims };
}
function proofCard0() {
  if (S.X) return expoCard();
  const P = S.P; if (!P || !P.ok) return null;
  const v = verdict(); if (!v) return null;
  const T = ts => DE.termsText(ts, P.vars);
  const cons = Object.keys(S.cons).filter(k => S.cons[k] && !(P.domain === 'Q' && k === 'primitive'));
  const sols = allSolutions().map(s => ({ values: s.vals.map(String), sources: [...s.src] }));
  const claims = [];
  if (sols.length) claims.push({ basis: 'verified', kind: 'solutions', statement: `Each of the ${sols.length} listed solution${sols.length === 1 ? '' : 's'} satisfies the equations, the constraints and the denominators.` });
  const C = S.res.complete, r = S.res, gc = S.ggc;
  if (S.cong && S.cong.verdict !== 'unknown') claims.push(cnClaim(v));
  else if (v.basis === 'cited' && gc && (v.b === 'none' || v.b === 'open')) claims.push({ basis: 'cited', kind: 'classification', statement: v.b === 'none' ? 'The equation has no integer solutions.' : 'Open: no integer solution is known.',
    source: plainCert(ggcCite(gc)), class: gc.id, method: gc.m, key: ggClassKey(P), url: GG_REPO, lean: gc.lean ? `${GG_REPO}/tree/main/${gc.lean.dir}` : null });
  else if (v.b === 'none' && S.gg && S.gg.ok && S.gg.kind === 'hilbert' && C && C.final && /reciprocity certificate/.test(C.cert || '')) claims.push({ basis: 'verified', kind: 'reciprocity-certificate', statement: 'No integer solutions: the Hilbert symbols of the certificate pairs would violate the product formula; every step was checked by the Analyzer.',
    source: S.gg.cert.src, variables: S.gg.ren, signs: S.gg.sg, certificate: { eq: S.gg.cert.eq, pairs: S.gg.cert.pairs }, primes: S.gg.S, at_infinity: S.gg.inf, local: S.gg.local,
    replayed: 'the polynomial identities (A·TA ≡ UA² − B·VA², B·TB ≡ UB² − A·VB², the Bézout and cross identities, modulo the equation); the signs and the local Hilbert symbols are rechecked only by the Analyzer' });
  else if (v.b === 'none' && S.gg && S.gg.ok && C && C.final && /quadratic certificate/.test(C.cert || '')) claims.push({ basis: 'verified', kind: 'quadratic-certificate', statement: 'No integer solutions: a quadratic certificate (Grechuk–Go) whose every step was checked by the Analyzer.',
    source: S.gg.cert.src || 'Grechuk–Go, arXiv:2610.18916', variables: S.gg.ren, certificate: Object.fromEntries(Object.entries(S.gg.cert).filter(([k]) => k !== 'src')),
    replayed: 'the polynomial identities (H·T ≡ U² + dV², the Bézout identity and any nonvanishing identity, modulo the equation); the sign of H and the residue checks are rechecked only by the Analyzer' });
  else if (v.b === 'none' && r.local && r.local.obstruction && !(C && C.final)) { const o = r.local.obstruction; claims.push({ basis: 'verified', kind: 'congruence', statement: `No ${o.primitive ? 'primitive ' : ''}solution modulo ${o.m}${o.homogenized ? ' after homogenizing' : ''}.`, modulus: o.m, prime: o.p, primitive: !!o.primitive, homogenized: !!o.homogenized }); }
  else if (C && (C.descentData || (C.descent && r.cubic && r.cubic.descent))) { const D = C.descentData || r.cubic.descent; claims.push({ basis: 'verified', kind: 'two-isogeny-descent', statement: plainCert(v.cert), model: { A: D.A, B: D.B }, isogenous: { A: D.A2, B: D.B2 }, image: D.rows1, image_isogenous: D.rows2, rank: D.rank,
    ...(C.descentData ? { quartic: C.descentData.quartic } : { weierstrass: r.cubic.min.a, torsion: r.cubic.tors.struct, torsion_points: r.cubic.tors.pts.map(t => t.user).filter(Boolean) }),
    replayed: C.descentData ? 'the link from the equation to the curve, the points on the quartics, the local obstructions, the rank formula, the torsion points and their pullbacks' : 'the points on the quartics, the local obstructions and the rank formula; not the change of model or the torsion computation' }); }
  else if (r.box && r.box.res && r.box.box.kind === 'definite') claims.push({ basis: 'verified', kind: 'bounded-region', statement: plainCert(v.cert), bounds: r.box.box.bounds, method: 'definite top form; the extremes of each coordinate are real roots of a resultant, bounded by a Sturm count' });
  else if (C && C.family && v.b === 'complete') { const f = C.family; const shape = f.nodal ? 'nodal' : f.twosq ? 'two-squares' : f.divide ? 'divide' : f.method;
    const cl = { basis: 'verified', kind: 'family', statement: plainCert(v.t + ' ' + (C.cert || '')), method: shape };
    if (f.U) Object.assign(cl, { coordinates: f.U, t0: String(f.t0), step: String(f.step), replayed: 'substituting the coordinates (polynomials in t, with t = t0 + step*s) makes every equation vanish identically; the constraints hold for all large s (leading coefficients, nonzero differences, and for gcd = 1 a resultant check modulo each of its primes)' });
    else if (f.method === 'pell') Object.assign(cl, { quadratic: f.pell.dat, unit: f.pell.unit, seed: f.pell.seed, fixed: f.coord.map((m, i) => m && i !== f.pell.i && i !== f.pell.j ? P.vars[i] + ' = ' + DE.termsText(DE.fpToTerms(m), P.vars) : null).filter(Boolean), divide: f.divide ? { v: P.vars[f.divide.v], w: P.vars[f.divide.w] } : null, replayed: 'the unit has norm 1 and the listed solutions satisfy the equation; the reduction to the binary quadratic is rechecked only by the Analyzer' });
    else if (f.method === 'cnorm') Object.assign(cl, { m: f.cnorm.m, order: f.cnorm.order.map(i => P.vars[i]), unit: f.cnorm.unit, seed: f.cnorm.seed, replayed: 'the equation is a norm form, the unit has norm 1 (and is not a root of unity), the norm is multiplicative, and the seed is a solution' });
    else if (f.method === 'quadric') Object.assign(cl, { determinant: String(f.quadric.det), seed: f.quadric.seed, replayed: 'the quadratic form is nonsingular and the seed is a solution; the density of rational points on a smooth quadric with a point is a theorem, not rechecked' });
    claims.push(cl); }
  else if (C && C.runge) claims.push({ basis: 'verified', kind: 'runge', statement: plainCert(v.cert), x: P.vars[C.runge.ix], y: P.vars[C.runge.iy], k: C.runge.k, a: C.runge.a, b: C.runge.b, T: C.runge.T, d: C.runge.d, X0: C.runge.X0 });
  else if (C && C.rule && C.rule.cert) { const R1 = C.rule.cert; claims.push({ basis: 'cited', kind: 'proof-rule', statement: plainCert(v.cert), rule: R1.rule, theorem: 'If d is not a congruent number, rationals a, b, c, q with a^2 + b^2 = c^2 and ab = 2*delta*q^2, |delta| = d*r^2 (r != 0), have q = 0.',
    certificate: { variant: R1.variant, a: R1.a, b: R1.b, c: R1.c, q: R1.q, delta: R1.delta, d: R1.d, r: R1.r, pyth: R1.pyth, area: R1.area, tunnell: { A: R1.noncongruent.A, B: R1.noncongruent.B } }, zero_one_of: R1.zero_one_of,
    relies_on: [plainCert(RULE_RELIES(R1.d))], replayed: 'the identities a^2 + b^2 - c^2 = sum pyth_r E_r and ab - 2 delta q^2 = sum area_r E_r, |delta| = d r^2, Tunnell\'s counts, and that q is a monomial in the listed variables; the theorem is cited (Fermat for d = 1, Tunnell with Coates-Wiles otherwise); the solving of what is left is rechecked through the listed solutions only' }); }
  else if (C && C.padic) claims.push({ basis: 'verified', kind: 'padic-descent', statement: plainCert(v.cert), p: C.padic.p, K: C.padic.K, T: C.padic.T });
  else if (C && C.prodSplit) claims.push({ basis: 'verified', kind: 'product-split', statement: plainCert(v.cert), vars: C.prodSplit.vars, factors: C.prodSplit.factors, N: C.prodSplit.N });
  else if (r.box && r.box.res && r.box.box.kind === 'order') claims.push({ basis: 'verified', kind: 'order-bound', statement: plainCert(v.cert), order: r.box.box.order, blocks: r.box.box.blocks, lower: r.box.box.lo, cases: r.box.box.nodes });
  else if (r.box && r.box.res && r.box.box.kind === 'split') claims.push({ basis: 'verified', kind: 'form-split', statement: plainCert(v.cert), factor: r.box.box.factor, m: r.box.box.m, lines: r.box.box.lines });
  else if (v.basis === 'searched' && r.search && r.search.kind !== 'eslp') { const s = r.search; claims.push({ basis: 'searched', kind: 'search', statement: plainCert(v.cert) || 'A search up to a bound.', bound: s.radius, bounded: s.others, solvedFor: s.solvedFor, rational: !!s.rational, projective: !!s.projective, theory: (S.cls.fam || []).filter(f => f.status === 'finite').map(f => f.title) }); }
  else if (v.cert || (C && C.cert)) claims.push({ basis: v.basis || 'verified', kind: v.basis === 'cited' ? 'reference' : 'computation', statement: plainCert(v.cert || C.cert), replayed: v.basis === 'cited' ? 'the reference is given; the proof is not rechecked' : v.table ? "the Analyzer's own table of Mordell curves (precomputed in Sage) gives the list; this card records the argument, not a replay" : 'rerun the Analyzer on the problem; this card records the argument, not a replay' });
  // Free variables: the problem below is the one in the other variables; this claim records the step back to the full tuple.
  const Lf = P.lifted, free = Lf ? { names: Lf.names, all_variables: Lf.full.vars, constraints: S.ran.c.filter(k => !(P.domain === 'Q' && k === 'primitive')), denominators_nonzero: Lf.exFree.map(ex => DE.termsText(ex, Lf.full.vars)),
    note: 'These variables are in no equation after simplification. The equations, variables, constraints and solutions of this card are those of the other variables; the verdict is about the full tuple.' } : null;
  if (Lf) claims.push({ basis: 'verified', kind: 'free-variables', statement: plainCert((W => `${W.texF} ${W.how}. Every solution is a solution in ${W.texU} of this card's problem, completed by values of the free variables: ${W.any(true)}.`)(liftWords())), free: Lf.names, all_variables: Lf.full.vars,
    completions: allSolutions().slice(0, 200).map(x => ({ values: enteredTuple(x.vals).map(String), kind: x.lift ? x.lift.kind : 'unsure', witnesses: x.lift ? x.lift.witnesses : [] })),
    replayed: 'not replayed: the step from the other variables to the full tuple (which values of the free variables complete each solution) is checked by the Analyzer only' });
  (r.known ? r.known.notes : []).filter(x => x.text).slice(0, 6).forEach(x => claims.push({ basis: 'cited', kind: 'literature', statement: plainCert(x.title + ': ' + x.text), refs: (x.refs || []).map(id => REFS[id] ? REFS[id].c : id) }));
  return {
    schema_version: CARD_SCHEMA_VERSION, schema: CARD_SCHEMA,
    format: 'Diophantine Analyzer proof card',
    created: new Date().toISOString(), page: 'https://affinemess.com/diophantine-analyzer.html',
    replay: `python3 replay_card.py card.json   (script: ${CARD_REPLAY}; needs Python 3 and SymPy)`,
    bases: { verified: 'computed on the Analyzer page; the replay script rechecks what it can independently', cited: 'proved in a cited source or by an outside computation; not rechecked', searched: 'searched up to a bound; not a proof', conditional: 'follows from a named conjecture (the Birch–Swinnerton-Dyer conjecture); not proven' },
    problem: { input: S.ran.l, domain: P.domain, constraints: cons, variables: P.vars, equations: P.eqs.map(e => T(e.terms) + ' = 0'), denominators_nonzero: P.exclusions.map(T), ...(free ? { free_variables: free } : {}) },
    verdict: { kind: v.b, ...cardStatus(v), text: v.t, basis: v.basis || '', basis_meaning: basisLabel(v), relies_on: (v.reliesOn || []).map(plainCert), argument: plainCert(v.cert) },
    solutions: sols, claims };
}
async function downloadCard() {
  const card = proofCard(); if (!card) return;
  const data = JSON.stringify(card, null, 1), name = 'proof-card-' + (S.P.vars.join('') || 'eq') + '-' + card.created.slice(0, 10) + '.json';
  const box = $('#cardOut');
  if (IN_CLAUDE) { try { const dl = await claude.use('downloads'); if (dl) { await dl.save({ filename: name, data }); return; } } catch (e) { /* declined or unavailable: show it */ } }
  else { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' })); a.download = name; document.body.appendChild(a); a.click(); a.remove(); return; }
  if (box) { box.hidden = false; box.querySelector('textarea').value = data; box.querySelector('textarea').select(); }
}
/* ---------------- smooth plane cubics: the elliptic-curve card ---------------- */
function cubicEligible(P) {
  if (P.eqs.length !== 1 || P.eqs[0].deg !== 3) return false;
  const cl = S.cls; if (!cl) return false;
  { const mo = cl.fam.find(f => f.id === 'mordell'); if (mo && MT && (mtGet(String(mo.data.k)) || !EC_URLS)) return false; } // the Mordell table already has the whole story; a k outside it may be in the curve database
  const cf = DE.curveForm(P); if (!cf) return false;
  const pc = cl.fam.find(f => (f.id === 'planecurve' || f.id === 'homog') && f.data);
  return pc ? !!pc.data.cubic : !!DE.smoothCheck(cf.F, 3).smooth;
}
function mordellKOf(c) { // j = 0: the Mordell curve y^2 = x^3 + k (k free of sixth powers) isomorphic over Q to the cubic's model, else null
  if (!c || !c.min) return null; const [a1, a2, a3, a4, a6] = c.min.a.map(BigInt);
  const b2 = a1 * a1 + 4n * a2, b4 = 2n * a4 + a1 * a3, b6 = a3 * a3 + 4n * a6;
  if (b2 * b2 - 24n * b4 !== 0n) return null;
  let k = -54n * (-b2 * b2 * b2 + 36n * b2 * b4 - 216n * b6); if (k === 0n) return null;
  for (let p = 2n; p <= 97n; p++) { const p6 = p ** 6n; while (k % p6 === 0n) k /= p6; }
  return k;
}
// the Mordell table row for y^2 = x^3 + k, or for its 3-isogenous curve y^2 = x^3 - 27k (same rank) when k is not in the table
function mtRowFor(k) {
  if (k === null || !MT) return { row: null };
  if (mtGet(String(k))) return { row: mtGet(String(k)), k };
  let k3 = -27n * k; for (let p = 2n; p <= 97n; p++) { const p6 = p ** 6n; while (k3 % p6 === 0n) k3 /= p6; }
  return mtGet(String(k3)) ? { row: mtGet(String(k3)), k, k3 } : { row: null };
}
const mtIsoText = (L, k) => L.k3 !== undefined ? `, which is 3-isogenous to $y^2 = x^3 ${L.k3 < 0n ? '-' : '+'} ${L.k3 < 0n ? -L.k3 : L.k3}$ (the isogeny $y^2 = x^3 + k \\to y^2 = x^3 - 27k$); isogenous curves have the same rank, and that curve's rank is 0 by the Analyzer's Sage table` : `, whose rank is 0 by the Analyzer's Sage table`;
function powCubicApply(P, P2, g, c) { // the reduced equation (u = x^g) is a ternary cubic form of rank 0
  if (!c || !c.homog || c.rankLB || !c.tors || !c.tors.pts) return; const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
  const mtK = mordellKOf(c); const mtL = mtRowFor(mtK), mtRow = mtL.row; const viaDesc = !!(c.descent && c.descent.rank === 0);
  if (!viaDesc && !(mtRow && mtRow[0] === 0)) return;
  const neg = v => v.map(x => (x.startsWith('-') ? x.slice(1) : x === '0' ? '0' : '-' + x));
  const pts = [c.O.user, ...c.tors.pts.map(t => t.user)].filter(u => u && u.some(x => x !== '0'));
  const fine = v => v.every(x => S.cons.positive ? !x.startsWith('-') && x !== '0' : x !== '0');
  if (pts.some(q => fine(q) || fine(neg(q)))) return;
  const V = P.vars.map(DE.varTex); const subs = g.map((k, i) => k >= 2 ? `$${V[i]}^{${k}}$` : null).filter(Boolean);
  const T2 = DE.eqTex(P2.eqs[0], P2.vars);
  Object.assign(C, { final: true, verdict: 'none', solutions: [], src: viaDesc ? undefined : 'Sage table',
    cert: `The equation involves ${subs.length === 1 ? 'its variable' : 'these variables'} only through ${subs.join(', ')}; calling ${subs.length === 1 ? 'that power' : 'each power'} by its variable's name turns it into the cubic form $${T2}$, and a solution of the equation gives a solution of it with every coordinate ${S.cons.positive ? 'positive' : 'nonzero'}. That cubic defines a smooth curve with a rational point, an elliptic curve whose rank is 0 (${viaDesc ? 'by a 2-isogeny descent' : `isomorphic over $\\mathbb{Q}$ to $y^2 = x^3 ${mtK < 0n ? '-' : '+'} ${mtK < 0n ? -mtK : mtK}$${mtIsoText(mtL)}`}), so its rational points are the torsion points: up to sign ${pts.map(q => '$(' + q.join(', ') + ')$').join(', ')}. Every integer solution of the cubic is a multiple of one of them, and ${S.cons.positive ? 'no multiple has all coordinates positive' : 'each has a zero coordinate'}. So there are no solutions.` });
}
// the database row for this curve, when it can back a verdict: the rank is marked proven there, its points checked out here,
// and it does not contradict what the Analyzer computed itself (a point of infinite order on a "rank 0" curve, another torsion order)
function ecUsable(c) {
  const d = c && c.db; if (!d || !d.rankProven || !d.gensOk || d.conflict) return null;
  if (d.rank === 0 && c.rankLB) { d.conflict = 'the Analyzer found a point of infinite order, the database says rank 0'; return null; }
  if (c.tors && c.tors.pts) { const n = d.tors.reduce((a, x) => a * Number(x), 1); if (n !== c.tors.pts.length + 1) { d.conflict = 'the torsion orders differ'; return null; } }
  return d;
}
function cubicApply(P) { // verdicts and extra solutions from the group law
  const c = S.res.cubic; if (!c || !c.points) return;
  const anyCons = Object.values(S.cons).some(Boolean);
  const ok = v => { try { return DE.verify(P, rationalTuple(v)).ok; } catch (e) { return false; } };
  const mtK = mordellKOf(c); const mtL = mtRowFor(mtK), mtRow = mtL.row;
  const tabRank0 = !!(mtRow && mtRow[0] === 0);
  const db = ecUsable(c); const dbRank0 = !!(db && db.rank === 0);
  const pr = erUsable(c), prm = pr && pr.meta, prRank0 = !!(prm && prm.hi === 0);
  if (!c.rankLB && c.homog && c.tors && c.tors.pts && ((c.descent && c.descent.rank === 0) || tabRank0 || dbRank0 || prRank0)) { // ternary cubic form, rank 0: finitely many projective points
    const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
    const prim = v => { const b = v.map(x => BigInt(x)); const gg = (a, x) => { a = a < 0n ? -a : a; x = x < 0n ? -x : x; while (x) [a, x] = [x, a % x]; return a; }; const g = b.reduce(gg, 0n) || 1n; return b.map(x => (x / g).toString()); };
    const neg = v => v.map(x => (x.startsWith('-') ? x.slice(1) : x === '0' ? '0' : '-' + x));
    const pts = []; for (const u of [c.O.user, ...c.tors.pts.map(t => t.user)]) { if (!u || u.every(x => x === '0')) continue; const q = prim(u); if (!pts.some(r => r.join() === q.join() || r.join() === neg(q).join())) pts.push(q); }
    const viaPr = !(c.descent && c.descent.rank === 0) && !tabRank0 && !dbRank0, viaDb = !(c.descent && c.descent.rank === 0) && !tabRank0 && !viaPr, viaTab = !(c.descent && c.descent.rank === 0) && tabRank0;
    const rankWhy = viaPr ? `For its minimal Weierstrass model (see the elliptic-curve card) ${erRankTex(prm)}` : viaDb ? `Its minimal Weierstrass model is the curve ${db.label} of ${ecSrc()}, where its rank is 0, marked proven there (cited, not rechecked by the Analyzer)` : viaTab ? `Its Weierstrass model is isomorphic over $\\mathbb{Q}$ to the Mordell curve $y^2 = x^3 ${mtK < 0n ? '-' : '+'} ${mtK < 0n ? -mtK : mtK}$ (it has $j = 0$)${mtIsoText(mtL)} (Mordell–Weil bases by mwrank)` : 'A 2-isogeny descent (see the elliptic-curve card) proves its rank is 0';
    const ptsTex = pts.map(q => '$(' + q.join(', ') + ')$').join(', ');
    const head = `The equation is a homogeneous cubic in three variables and the projective curve it defines is smooth with a rational point, so it is an elliptic curve. ${rankWhy}, so every rational point has finite order: up to sign, the curve has exactly ${pts.length} rational point${pts.length === 1 ? '' : 's'}: ${ptsTex} (torsion group $${c.tors.struct.replace(/×/g, '\\times').replace(/Z\//g, '\\mathbb{Z}/')}$, found by Nagell–Lutz). Every integer solution is an integer multiple of one of them.`;
    const base = Object.assign({ final: true, descent: !viaTab && !viaDb && !viaPr, src: viaDb ? 'curve database' : viaTab ? 'Sage table' : undefined }, viaPr ? erBase(prm) : {});
    const zero = P.vars.map(() => '0');
    if (S.cons.primitive) {
      const sols = []; for (const q of pts) for (const v of [q, neg(q)]) if (ok(v) && !sols.some(w => w.join() === v.join())) sols.push(v);
      Object.assign(C, base, { verdict: sols.length ? 'complete' : 'none', solutions: sols, vtext: sols.length ? `Complete: ${sols.length} primitive solution${sols.length === 1 ? '' : 's'}.` : 'No primitive solutions meeting the constraints.', cert: head + ' The primitive solutions are these points and their negatives' + (anyCons ? ', kept when they meet the constraints.' : '.') });
      return;
    }
    // The constraints are unchanged by positive scaling, but a denominator is not: lambda*P is excluded exactly when lambda
    // is a root of the denominator restricted to the line through P (Dot, 2026-12-09: (x^3+y^3-3xyz-4z^3)/(x^2-4) = 0 has
    // (2k, 2k, k) for k >= 2 although (2, 2, 1) is excluded). So test P against the constraints alone and list the bad scales.
    const P0 = P.exclusions.length ? Object.assign({}, P, { exclusions: [] }) : P;
    const ok0 = v => { try { return DE.verify(P0, rationalTuple(v)).ok; } catch (e) { return false; } };
    const overQ = P.domain === 'Q';
    const badScales = v => lineBadScales(P, v);
    const scale = (v, g) => v.map(x => DE.rstr(DE.rParse(`${BigInt(x) * g.n}/${g.d}`)));
    const fams = []; let dead = 0, unknown = false;
    for (const q of pts) {
      const v = ok0(q) ? q : ok0(neg(q)) ? neg(q) : null; if (!v) continue;
      const bad = badScales(v); if (bad === null) { unknown = true; break; } if (bad === 'all') { dead++; continue; }
      const both = !anyCons || (ok0(q) && ok0(neg(q))); // are negative multiples allowed too?
      const badHere = bad.filter(g => both || g.n > 0n);
      let rep = null; for (let k = 1n; k <= BigInt(badHere.length) + 1n && !rep; k++) if (!badHere.some(g => g.d === 1n && g.n === k)) rep = scale(v, { n: k, d: 1n });
      if (!rep || !ok(rep)) { unknown = true; break; }
      fams.push({ v, bad: badHere, rep, both });
    }
    if (unknown) return; // could not decide which multiples a denominator excludes: no verdict from here
    const lamSet = overQ ? 'rational' : 'integer';
    if (!fams.length) {
      const z = ok(zero);
      Object.assign(C, base, { verdict: z ? 'complete' : 'none', solutions: z ? [zero] : [], vtext: z ? 'Complete: only the zero solution.' : 'No solutions meeting the constraints.', cert: head + ` A multiple $\\lambda P$ meets the constraints only if $P$ or $-P$ does (they are unchanged by positive scaling), and ${dead ? (dead === pts.length ? 'on each of these lines a denominator vanishes identically' : 'each of these points fails them or lies on a line where a denominator vanishes identically') : 'none of these points does'}${z ? ', so only the zero solution remains' : ''}.` });
      return;
    }
    const anyBad = fams.some(f => f.bad.length);
    const exTex = anyBad ? ' Except: ' + fams.filter(f => f.bad.length).map(f => `for $P = (${f.v.join(', ')})$ the scale${f.bad.length === 1 ? '' : 's'} $\\lambda = ${f.bad.map(g => DE.rstr(g)).join(', ')}$`).join('; ') + ', where a denominator vanishes.' : '';
    Object.assign(C, base, { final: false, verdict: 'infinite', denExact: true, order: 'sample', solutions: fams.map(f => f.rep), sampleNote: anyBad ? `every solution is ${overQ ? 'a rational' : 'an integer'} multiple of one of the points $P$ named in the Answer.` : `every solution is ${overQ ? 'a rational' : 'an integer'} multiple of one of these.`,
      vtext: anyBad ? `Infinitely many: exactly the multiples $\\lambda P$ (${lamSet} $\\lambda \\ne 0$${anyCons ? ' of the right sign' : ''}) of ${fams.map(f => `$P = (${f.v.join(', ')})$`).join(' and ')}, except where a denominator vanishes.`
        : `Infinitely many: exactly the multiples $\\lambda P$ (${lamSet} $\\lambda$${anyCons ? ' of the right sign' : ''}) of ${fams.length} primitive solution${fams.length === 1 ? '' : 's'} $P$.`,
      cert: head + (overQ ? ' Over $\\mathbb{Q}$ every rational multiple of a solution is a solution.' : '') + (anyCons ? ' The constraints are unchanged by positive scaling, so the solutions meeting them are the positive multiples of the points listed.' : '') + (P.exclusions.length ? ` A denominator is not unchanged by scaling: on the line $\\lambda P$ it is a polynomial in $\\lambda$, and exactly its ${lamSet} roots are excluded.${exTex}` : '') });
    return;
  }
  if (!c.rankLB && (tabRank0 || (c.descent && c.descent.rank === 0)) && c.tors && c.tors.pts && !c.homog && !(c.descent && c.descent.rank === 0)) { // rank 0 from the Mordell table (j = 0)
    const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
    const pts = [c.O.user, ...c.tors.pts.map(t => t.user)].filter(Boolean); const sols = pts.filter(ok);
    const what = P.domain === 'Q' ? 'rational' : 'integer';
    Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'Sage table',
      vtext: sols.length ? `Complete: ${sols.length} ${what} solution${sols.length === 1 ? '' : 's'}.` : `No ${what} solutions${anyCons ? ' meeting the constraints' : ''}.`,
      cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve with $j = 0$, isomorphic over $\\mathbb{Q}$ to the Mordell curve $y^2 = x^3 ${mtK < 0n ? '-' : '+'} ${mtK < 0n ? -mtK : mtK}$${mtIsoText(mtL)}. So every rational point has finite order: the rational points are the ${c.tors.pts.length + 1} torsion points, ${pts.length} of them affine. ${P.domain === 'Z' ? 'The integer solutions are those with integer coordinates' : 'They are the solutions'}${anyCons ? ' meeting the constraints' : ''}.` });
    return;
  }
  if (!c.rankLB && c.descent && c.descent.rank === 0 && c.tors && c.tors.pts && !c.homog) { // rank 0: every rational point is torsion
    const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
    const pts = [c.O.user, ...c.tors.pts.map(t => t.user)].filter(Boolean); const sols = pts.filter(ok);
    const what = P.domain === 'Q' ? 'rational' : 'integer';
    Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, descent: true,
      vtext: sols.length ? `Complete: ${sols.length} ${what} solution${sols.length === 1 ? '' : 's'}.` : `No ${what} solutions${Object.values(S.cons).some(Boolean) ? ' meeting the constraints' : ''}.`,
      cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve. A 2-isogeny descent (see the elliptic-curve card) proves its rank is 0, so every rational point has finite order: the rational points are the ${c.tors.pts.length + 1} torsion points (torsion group $${c.tors.struct.replace(/×/g, '\\times').replace(/Z\//g, '\\mathbb{Z}/')}$, found by Nagell–Lutz), ${pts.length} of them affine. ${P.domain === 'Z' ? 'The integer solutions are those with integer coordinates' : 'They are the solutions'}${Object.values(S.cons).some(Boolean) ? ' meeting the constraints' : ''}.` });
    return;
  }
  if (!c.rankLB && dbRank0 && c.tors && c.tors.pts && !c.homog) { // rank 0 by the curve database: every rational point is torsion
    const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
    const pts = [c.O.user, ...c.tors.pts.map(t => t.user)].filter(Boolean); const sols = pts.filter(ok);
    const what = P.domain === 'Q' ? 'rational' : 'integer';
    Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'curve database',
      vtext: sols.length ? `Complete: ${sols.length} ${what} solution${sols.length === 1 ? '' : 's'}.` : `No ${what} solutions${anyCons ? ' meeting the constraints' : ''}.`,
      cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve. Its minimal Weierstrass model is the curve ${db.label} of ${ecSrc()}, where its rank is 0, marked proven there (cited, not rechecked by the Analyzer). So every rational point has finite order: the rational points are the ${c.tors.pts.length + 1} torsion points (torsion group $${c.tors.struct.replace(/×/g, '\\times').replace(/Z\//g, '\\mathbb{Z}/')}$, found by the Analyzer with Nagell–Lutz and equal to the database's), ${pts.length} of them affine. ${P.domain === 'Z' ? 'The integer solutions are those with integer coordinates' : 'They are the solutions'}${anyCons ? ' meeting the constraints' : ''}.` });
    return;
  }
  if (db && P.domain === 'Z' && !c.homog && db.intMap && db.intOk) { // integer solutions from the database's integral points
    const C = S.res.complete || (S.res.complete = {});
    if (!(C.final || C.verdict)) {
      const list = db.intpts.filter(q => q.integral).map(q => q.user); const inList = v => list.some(w => w.join() === v.join());
      const seen = [...c.points.map(q => q.user), ...c.gens.filter(g => g.integral).map(g => g.user), ...((S.res.search && S.res.search.solutions) || [])].filter(v => v && v.every(x => !String(x).includes('/')) && v.length === P.vars.length);
      if (seen.every(v => inList(v.map(String)))) { // a solution found here but missing there would mean the two disagree: then claim nothing
        const sols = list.filter(ok); const xs = [...new Set(db.intpts.map(q => q.min[0]))];
        Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols, src: 'curve database',
          vtext: sols.length ? `Complete: ${sols.length} integer solution${sols.length === 1 ? '' : 's'}.` : `No integer solutions${anyCons ? ' meeting the constraints' : ''}.`,
          cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve, and ${c.mapTex && c.mapTex.join() === 'X = x,Y = y' ? 'the equation is already its minimal Weierstrass model' : `the change of coordinates to its minimal Weierstrass model ($${(c.mapTex || []).join(',\\ ')}$) has integer coefficients, so every integer solution gives a point of the model with integer coordinates`}. The model is the curve ${db.label} of ${ecSrc()}, of rank ${db.rank}, which lists all its integral points: ${db.intpts.length} of them, with $X \\in \\{${xs.slice(0, 40).join(', ')}${xs.length > 40 ? ', \\ldots' : ''}\\}$. That the list is complete is cited, not rechecked by the Analyzer ${S.ec && S.ec.lmfdb ? '(it was computed for the LMFDB from the Mordell–Weil generators)' : '(it was computed there from the Mordell–Weil generators by elliptic logarithms, with two independent programs)'}; the Analyzer checked that each listed point lies on the curve and carried it back to the equation${anyCons ? ', keeping those that meet the constraints' : ''}.` });
        return;
      } else { c.db.conflict = 'a solution the Analyzer found is missing from the database\'s list of integral points'; console.warn('curve database: integral points disagree'); }
    }
  }
  if (!c.rankLB && prRank0 && c.tors && c.tors.pts && !c.homog) { // rank 0 by PARI/GP at run time: every rational point is torsion
    const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
    const pts = [c.O.user, ...c.tors.pts.map(t => t.user)].filter(Boolean); const sols = pts.filter(ok);
    const what = P.domain === 'Q' ? 'rational' : 'integer';
    Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols }, erBase(prm), {
      vtext: sols.length ? `Complete: ${sols.length} ${what} solution${sols.length === 1 ? '' : 's'}.` : `No ${what} solutions${anyCons ? ' meeting the constraints' : ''}.`,
      cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve. For its minimal Weierstrass model (see the elliptic-curve card) ${erRankTex(prm)}. So every rational point has finite order: the rational points are the ${c.tors.pts.length + 1} torsion points (torsion group $${c.tors.struct.replace(/×/g, '\\times').replace(/Z\//g, '\\mathbb{Z}/')}$, found by Nagell–Lutz), ${pts.length} of them affine. ${P.domain === 'Z' ? 'The integer solutions are those with integer coordinates' : 'They are the solutions'}${anyCons ? ' meeting the constraints' : ''}.` });
    return;
  }
  if (pr && prm.ints && prm.st === 2 && prm.lo === prm.hi && pr.intOk && pr.intMap && P.domain === 'Z' && !c.homog) { // integer solutions from all integral points of the model (elliptic logarithms, PARI/GP at run time)
    const C = S.res.complete || (S.res.complete = {});
    if (!(C.final || C.verdict)) {
      const list = pr.intpts.filter(q => q.integral).map(q => q.user); const inList = v => list.some(w => w.join() === v.join());
      const seen = [...c.points.map(q => q.user), ...c.gens.filter(g => g.integral).map(g => g.user), ...((S.res.search && S.res.search.solutions) || []), ...allSolutions().map(s2 => s2.vals)].filter(v => v && v.every(x => !String(x).includes('/')) && v.length === P.vars.length);
      const P0 = Object.assign({}, P, { constraints: {}, exclusions: [] });
      if (seen.every(v => { try { return !DE.verify(P0, rationalTuple(v.map(String))).ok || inList(v.map(String)); } catch (e) { return false; } })) { // a solution found here but missing there would mean the two disagree: then claim nothing
        const sols = list.filter(ok); const xs = [...new Set(pr.intpts.map(q => q.min[0]))];
        const same = c.mapTex && c.mapTex.join() === 'X = x,Y = y';
        Object.assign(C, { final: true, verdict: sols.length ? 'complete' : 'none', solutions: sols }, erBase(prm), {
          vtext: sols.length ? `Complete: ${sols.length} integer solution${sols.length === 1 ? '' : 's'}.` : `No integer solutions${anyCons ? ' meeting the constraints' : ''}.`,
          cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve, and ${same ? 'the equation is already its minimal Weierstrass model' : `the change of coordinates to its minimal Weierstrass model ($${(c.mapTex || []).join(',\\ ')}$) has integer coefficients, so every integer solution gives a point of the model with integer coordinates`}. For that model ${erRankTex(prm)}${prm.hi ? `; the ${prm.hi === 1 ? 'point generates' : 'points generate'} the group modulo torsion (a lower bound for the height of a point of infinite order bounds the index, and the group is saturated up to that bound)` : ''}. Then the Analyzer computed every point of the model with integer coordinates${prm.hi ? ' by the method of elliptic logarithms (David\'s lower bound for linear forms in elliptic logarithms bounds the coefficients of an integral point on the generators, lattice reduction brings the bound down, and the small combinations are checked one by one; Stroeker–Tzanakis, Gebel–Pethő–Zimmer)' : ' (with rank 0 they are among the torsion points)'}: ${pr.intpts.length} point${pr.intpts.length === 1 ? '' : 's'}${xs.length ? `, with $X \\in \\{${xs.slice(0, 40).join(', ')}${xs.length > 40 ? ', \\ldots' : ''}\\}$` : ''}. Each was carried back to the equation and verified${anyCons ? ', keeping those that meet the constraints' : ''}.` });
        return;
      } else { pr.conflict = 'a solution the Analyzer found is missing from the list of integral points'; console.error('elliptic rank: integral points disagree'); }
    }
  }
  if (!c.rankLB) return;
  const infinite = P.domain === 'Q' || c.homog;
  // with constraints: a found point meeting their strict (open) form has a neighbourhood of rational points meeting them
  const strictOK = v => v.every(x => x !== '0' || !(S.cons.nonzero || S.cons.positive || S.cons.nonneg)) && v.every(x => !x.startsWith('-') || !(S.cons.positive || S.cons.nonneg)) && (!S.cons.distinct || new Set(v).size === v.length);
  const openPt = anyCons ? [...c.points.map(q => q.user), ...c.gens.map(g => g.user)].find(v => v && ok(v) && strictOK(v)) : null;
  if (infinite && (!anyCons || openPt)) {
    const C = S.res.complete || (S.res.complete = {}); if (C.final || C.verdict) return;
    const sample = [...(openPt ? [openPt] : []), ...c.gens.map(g => g.user)].filter(ok).filter((v, i, a) => a.findIndex(w => w.join() === v.join()) === i).slice(0, 60);
    const gen = c.points.find(q => q.label); const what = c.homog ? 'primitive integer solutions' : 'rational solutions';
    Object.assign(C, { verdict: 'infinite', order: 'sample', solutions: sample, sampleNote: 'these are small combinations of the points found under the chord-and-tangent law (see the elliptic-curve card).',
      vtext: `Infinitely many ${what}: ${gen && gen.user ? '(' + gen.user.join(', ') + ')' : 'a point'} has infinite order on the elliptic curve.`,
      cert: `The curve is a smooth cubic with a rational point, so it is an elliptic curve; the point $${gen ? DE.solTex(gen.user) : 'P'}$ has infinite order (none of its first 12 multiples is the origin, and torsion points have order at most 12 by Mazur's theorem), so its multiples are infinitely many distinct ${c.homog ? 'rational points, i.e. primitive solutions' : 'rational points'}. The solutions listed are small combinations from the chord-and-tangent law (see the elliptic-curve card).` +
        (openPt ? ` For the constraints: the solution $${DE.solTex(openPt)}$ meets them with room to spare (they are open conditions there), and the multiples of a point of infinite order are dense in the identity component of the real curve, so translating by them puts infinitely many rational points in any neighbourhood of it${c.homog ? '; each gives a primitive integer solution meeting the constraints' : ''}.` : '') });
  } else if (P.domain === 'Z' && !c.homog) {
    const K = S.res.known || (S.res.known = { sols: [], notes: [] });
    for (const g of c.gens) if (g.integral && ok(g.user) && !K.sols.some(s => s.vals.join(',') === g.user.join(','))) K.sols.push({ vals: g.user, by: 'group law: ' + g.how.replace(/[{}_]/g, '') });
  }
}
const fracTex = v => { const m = String(v).match(/^(-?)(\d+)\/(\d+)$/); return m ? `${m[1]}\\tfrac{${m[2]}}{${m[3]}}` : String(v); };
function descentTex(D) {
  const T = x => tex(x);
  const ins = rows => rows.filter(w => w.in).map(w => w.d), outs = rows => rows.filter(w => !w.in);
  const obs = w => w.obstruction.p === 'inf' ? '\\infty' : w.obstruction.k > 1 ? `${w.obstruction.p}^{${w.obstruction.k}}` : String(w.obstruction.p);
  const side = (rows, A, B, nm) => { const o = outs(rows); return `${T(nm + ': ' + 'd \\in \\{' + ins(rows).join(', ') + '\\}')}${o.length ? ` (each with a point); the other ${o.length} fail locally (${o.slice(0, 8).map(w => T(`d = ${w.d}`) + ' at ' + T(obs(w))).join(', ')}${o.length > 8 ? ', …' : ''})` : ' (each with a point)'}`; };
  return `<p><b>Rank ${D.rank}, by 2-isogeny descent.</b> The curve has a rational point of order 2. Moving it to ${T('(0,0)')} gives ${T(`Y^2 = X^3 ${D.A === '0' ? '' : (D.A.startsWith('-') ? '- ' + D.A.slice(1) : '+ ' + D.A) + 'X^2'} ${D.B.startsWith('-') ? '- ' + D.B.slice(1) : '+ ' + D.B}X`)}, which is 2-isogenous to ${T(`Y^2 = X^3 ${D.A2 === '0' ? '' : (D.A2.startsWith('-') ? '- ' + D.A2.slice(1) : '+ ' + D.A2) + 'X^2'} ${D.B2.startsWith('-') ? '- ' + D.B2.slice(1) : '+ ' + D.B2}X`)}. For each, the descent map sends a point to a squarefree ${T('d \\mid B')}, and ${T('d')} is in the image exactly when ${T('N^2 = dM^4 + AM^2e^2 + (B/d)e^4')} has a rational point. The images are ${side(D.rows1, D.A, D.B, '\\alpha')} and ${side(D.rows2, D.A2, D.B2, "\\alpha'")}. A local failure means: no real point, or no ${T('M, e')} (not both divisible by ${T('p')}) making the quartic a square modulo ${T('p^k')}. So the images have ${D.n1} and ${D.n2} elements, and ${T(`2^{r+2} = ${D.n1} \\cdot ${D.n2}`)} gives ${T('r = ' + D.rank)}.</p>`;
}
// what the curve database says about this curve: everything here is cited; the points were rechecked by the engine
function ecBlock(c, db, usable) {
  const T = x => tex(x); const m = db.label.match(/^(\d+)\.([a-z]+)(\d+)$/);
  const url = m ? `https://www.lmfdb.org/EllipticCurve/Q/${m[1]}/${m[2]}/${m[3]}` : 'https://www.lmfdb.org/EllipticCurve/Q/';
  const tors = db.tors.length ? T(db.tors.map(n => `\\mathbb{Z}/${n}`).join(' \\times ')) : 'trivial';
  const pt = q => T(`(${q.map(fracTex).join(', ')})`);
  let h = `<div class="note"><p><b>In the database</b> ${badge('complete', 'cited data')}: this is the curve <a href="${url}" target="_blank" rel="noopener">${esc(db.label)}</a> (its LMFDB label; the link opens its page there), with conductor ${T(db.conductor)}, rank ${T(String(db.rank))}${db.rankProven ? '' : ' (not marked proven)'}, analytic rank ${T(String(db.arank))}, torsion ${tors} and analytic order of Ш ${db.rank ? T('\\approx ' + db.sha) + ' (rounded)' : T(String(db.sha))}.</p>`;
  if (db.gens.length) h += `<p>Generators of the Mordell–Weil group modulo torsion, on the minimal model: ${db.gens.map(g => g.min ? pt(g.min) + (g.user && g.user.join() !== g.min.join() ? ', which is ' + T(DE.solTex(g.user)) + ' on the equation' : !g.user && g.proj ? ', which is ' + T(g.proj.replace(/ : /g, ':')) + ' on the equation' : '') + (g.label ? ` (${T(g.label)} below)` : '') : 'a point that failed the check').join('; ')}.</p>`;
  if (db.intpts.length || db.intOk) { const xs = [...new Set(db.intpts.map(q => q.min[0]))];
    h += `<p>Integral points of the minimal model: ${db.intpts.length ? `${db.intpts.length}, with ${T('X \\in \\{' + xs.slice(0, 30).join(', ') + (xs.length > 30 ? ', \\ldots' : '') + '\\}')}` : 'none'}.</p>`; }
  h += `<p>${S.ec && S.ec.lmfdb ? 'The data comes from the Analyzer\'s copy of the LMFDB\'s tables for conductors of 500000 and more (exported from its database mirror in December 2026, CC BY-SA 4.0); nothing was sent to the LMFDB.' : 'The data comes from the Analyzer\'s copy of J. E. Cremona\'s tables, which are what the LMFDB shows for conductors below 500000; nothing was sent to the LMFDB.'} Rechecked by the Analyzer, exactly: ${db.gensOk && db.intOk ? 'every generator and integral point lies on the curve' : 'some listed points did NOT pass the check, so the data is not used'}${c.tors && c.tors.pts ? ', and the torsion order agrees with the Analyzer\'s own computation' : ''}. Not rechecked: the rank, that the generators generate, that the list of integral points is complete.${db.conflict ? ` <b>The database and the Analyzer disagree (${esc(db.conflict)}), so no verdict rests on it.</b>` : ''}</p></div>`;
  return h;
}
function cubicCard() {
  const P = S.P, c = S.res && S.res.cubic;
  if (!c) return S.cubicPending ? `<div class="card" data-x="elliptic"><h4>Elliptic curve ${badge('partial', 'computing')}</h4><p class="note">Looking for rational points, a Weierstrass model and the group structure…</p></div>` : '';
  if (!c.smooth) return '';
  if (c.noPoint) return `<div class="card" data-x="elliptic"><h4>Genus 1, no rational point found ${badge('partial', 'no point yet')}</h4><p>No rational point with projective coordinates up to 12 in absolute value. Without one the curve is a genus-1 curve but not (yet) an elliptic curve, and it may have no rational points at all: Selmer's cubic $3x^3 + 4y^3 + 5z^3 = 0$ has points over the reals and every p-adic field, yet none over ℚ. A descent decides it; the Sage code below tries.</p><ul class="refs">${['selmer51', 'cassels'].map(refItem).join('')}</ul></div>`.replace(/\$([^$]+)\$/g, (_, t) => tex(t));
  if (c.fail || !c.min) return '';
  const T = x => tex(x), D = x => `<div class="bigeq param">${tex(x, true)}</div>`;
  const others = c.points.filter(q => q.order !== 1);
  const Otex = c.O.user ? DE.solTex(c.O.user) : c.O.proj.replace(/\[/, '[\\,').replace(/\]/, '\\,]').replace(/ : /g, ' : ');
  const lm = `https://www.lmfdb.org/EllipticCurve/Q/?jump=%5B${c.min.a.join('%2C')}%5D`;
  let h = `<p>Origin ${T('O = ' + Otex)}${c.O.user ? '' : ' (at infinity)'}${c.O.flex ? ', a flex: the tangent there meets the curve only at O' : ''}. Sending O to the point at infinity gives the minimal Weierstrass model</p>${D(c.min.tex)}`;
  if (c.mapTex && c.mapTex.join() === 'X = x,Y = y') h += `<p>(the equation is already in this form).</p>`; else if (c.mapTex) h += `<p>by the change of coordinates${c.mapTex.some(m => m.includes('frac')) ? ' (linear over the tangent at O)' : ''}</p>${D(c.mapTex.join(',\\qquad '))}`;
  else h += `<div class="note">${rich(`The map is $x = \\ell/T$, $y = G/T^2$ with $T$ the tangent at $O$, $\\ell$ a line and $G$ a conic chosen by Riemann–Roch ($O$ is not a flex, so it is not a projective change of coordinates).`)}</div>`;
  const db = c.db || null, dbu = ecUsable(c), ec = S.ec || null;
  h += `<p>${T('\\Delta = ' + c.min.discTex)}, ${T('j = ' + fracTex(c.min.j))}.${db ? '' : ec && (ec.status === 'pending' || ec.busy) ? ' Looking the curve up…' : ec && ec.status === 'miss' ? (c.min.cond ? ` The conductor is ${T(c.min.cond)}${c.min.condPrime ? ', a prime' : ''} (${T('\\Delta')} is squarefree, so the conductor is ${T('|\\Delta|')}), beyond the Analyzer's copy of Cremona's tables, which holds every curve of conductor below ${ec.below}.` : ` Not among the curves of conductor below ${ec.below} (the Analyzer's copy of Cremona's tables holds all of those), so its conductor is at least ${ec.below}.`) + (ec.more ? ` It is not among the LMFDB's further curves either (the Analyzer's copy of those: prime conductors up to 300 million, and conductors divisible only by 2, 3, 5, 7). <a href="${lm}" target="_blank" rel="noopener">Search the LMFDB for this model</a> to see whether it has been added since.` : ` The LMFDB goes further for some curves (${c.min.condPrime ? 'it lists the curves of prime conductor up to 300 million, so this one should be there' : 'prime conductors up to 300 million, and conductors divisible only by 2, 3, 5, 7'}), but it cannot be read from another site: <a href="${lm}" target="_blank" rel="noopener">open this curve in the LMFDB</a> (the link searches for exactly this model).`) : ` <a href="${lm}" target="_blank" rel="noopener">Look it up in the LMFDB</a> (conductor, rank, generators).`}</p>`;
  if (db) h += ecBlock(c, db, dbu);
  const pru = erUsable(c), prm = pru && pru.meta, er = S.er || null;
  if (pru) { const gl = pru.gens.filter(g => g.min).map(g => T(`(${g.min.map(fracTex).join(', ')})` + (g.user ? ` \\mapsto ${DE.solTex(g.user)}` : '')));
    h += `<p><b>Rank, computed by the Analyzer</b> (PARI/GP on your device${er && er.ms ? ', ' + (er.ms < 950 ? Math.round(er.ms) + ' ms' : (er.ms / 1000).toFixed(1) + ' s') : ''}): ${prm.lo === prm.hi ? `${prm.hi}. ${prm.lf ? richInline(erNotes(prm)) + '.' : prm.hi ? `A 2-descent with the Cassels pairing (ellrank) proves that the rank is at most ${prm.hi}, and ${prm.hi === 1 ? 'the point below has' : `the ${prm.hi} independent points below show it is at least ${prm.hi}; they have`} infinite order.` : 'A 2-descent with the Cassels pairing (ellrank) proves it, so every rational point is a torsion point.'}` : `not determined: between ${prm.lo} and ${prm.hi}. The 2-descent leaves room for ${prm.hi - prm.lo} more independent point${prm.hi - prm.lo === 1 ? '' : 's'}, which were not found (they may be large, or the Tate–Shafarevich group may account for the difference).`}</p>`;
    if (gl.length) h += `<p>${prm.basis ? `A basis of the group modulo torsion (proven: the index of the subgroup these points generate is bounded through a lower bound for the height of a point of infinite order, and the group was saturated up to that bound)` : prm.lo === prm.hi ? 'Independent points of infinite order (generating a subgroup of finite index, saturated at 2 and 3)' : 'Independent points of infinite order found'}, on the model and on the equation: ${gl.join(', ')}.</p>`;
    if (prm.ints) h += `<p>${richInline(`Points of the model with integer coordinates, all of them (${prm.hi ? 'elliptic logarithms' : 'torsion points'}): ${pru.intpts.length ? '$X \\in \\{' + [...new Set(pru.intpts.map(q => q.min[0]))].slice(0, 60).join(', ') + '\\}$' : 'none'}.${pru.intMap ? '' : ' The change of coordinates from the equation has denominators, so these do not bound its integer solutions.'}`)}</p>`;
  } else if (c.pr && c.pr.conflict) h += `<p class="note">PARI/GP's computation and the Analyzer's own disagree (${esc(c.pr.conflict)}), so nothing is claimed from it.</p>`;
  else if (er && er.state === 'timeout') h += `<p class="note">PARI/GP did not finish computing the rank within the ${rtSec(er.budget)} allowed, so nothing is claimed from it.</p>`;
  if (c.tors) { const t = c.tors; const ps = t.primes.slice(0, 6).join(', ');
    h += `<p><b>Torsion:</b> ${t.struct === 'trivial' ? 'trivial' : T(t.struct.replace(/Z\//g, '\\mathbb{Z}/').replace('×', '\\times'))}. ${t.pts === null ? `Its order divides ${t.bound} (the gcd of ${T('\\#E(\\mathbb{F}_p)')} for ${T(`p = ${ps}, \\ldots`)}).` : t.bound === '1' ? `The counts ${T('\\#E(\\mathbb{F}_p)')} for ${T(`p = ${ps}, \\ldots`)} have gcd 1, and the torsion injects into each.` : `The counts ${T('\\#E(\\mathbb{F}_p)')} for ${T(`p = ${ps}, \\ldots`)} have gcd ${t.bound}; by Nagell–Lutz a torsion point has integer coordinates on the short model with ${T('y = 0')} or ${T('y^2')} dividing the discriminant, and checking all of those leaves ${t.pts.length ? t.pts.length + ' point' + (t.pts.length > 1 ? 's' : '') + ' besides O' + (t.pts.some(q => q.user) ? ': ' + t.pts.filter(q => q.user).map(q => T(DE.solTex(q.user))).join(', ') : '') : 'none besides O'}.`}</p>`; }
  if (others.length) {
    h += `<p><b>Points found</b> (search${c.npts < c.points.length ? ' and the solutions list' : ''}), on the model and in the group:</p><ul class="steps">` + others.slice(0, 12).map(q => `<li>${T((q.user ? DE.solTex(q.user) : q.proj.replace(/ : /g, ':')) + (q.min ? ` \\mapsto (${q.min.map(fracTex).join(', ')})` : ''))}: ${q.order ? `order ${q.order}` : 'infinite order'}${q.label ? `, call it ${T(q.label)}` : q.rel ? (q.relN > 1 ? `; ${q.relN} times it equals ${T(q.rel.replace(/^\d+\\,Q = /, ''))}` : `, equal to ${T(q.rel)}`) : q.unsure ? '; not resolved' : q.skipped ? '; not compared (time limit)' : ''}</li>`).join('') + (others.length > 12 ? `<li>… and ${others.length - 12} more</li>` : '') + '</ul>';
    h += `<p class="note">A point has infinite order when none of its first 12 multiples is O (Mazur: rational torsion points have order at most 12). Every relation above was checked exactly with the chord-and-tangent law${c.points.some(q => q.rel && q.rel.includes('T')) ? '; T is a torsion point' : ''}.</p>`;
  }
  const r = c.rankEst, hs = (c.heights || []).map(x => (x * 2 / 3).toFixed(4));
  if (dbu && c.rankLB) {
    h += `<p><b>Rank:</b> ${dbu.rank}, from the database (cited). ${dbu.basisIsDb ? `${T(c.points.filter(q => q.label).map(q => q.label).join(', '))} above ${dbu.rank === 1 ? 'is the database\'s generator' : 'are the database\'s generators'}, and every other point found is an exact combination of ${dbu.rank === 1 ? 'it' : 'them'}${c.points.some(q => q.rel && q.rel.includes('T')) ? ' and torsion' : ''}` : 'The points found were not all expressed through the database\'s generators in the time allowed'}. Checked by the Analyzer: ${T(c.points.find(q => q.label).label)} has infinite order, so the rank is at least 1${c.rankEst > 1 ? `; the height pairing of the ${c.rankEst} basis points has determinant ${T('\\approx ' + (c.regulator * Math.pow(2 / 3, c.rankEst)).toFixed(4))}, far from 0` : ''}.</p>`;
    const big = c.gens.filter(g => g.digits >= 6 && !g.how.startsWith('-')).sort((a, b) => b.digits - a.digits).slice(0, 1);
    if (big.length) h += `<p>Combinations reach points no search would find, for example ${big.map(g => `${T(g.how.replace(/^\+/, ''))} with ${g.digits}-digit coordinates`).join(' and ')}${P.domain === 'Q' || c.homog ? '; the solutions list shows the small ones' : ''}.</p>`;
    if (P.domain === 'Z' && !c.homog) h += `<p class="note">Integer solutions: finitely many (Siegel). ${S.res.complete && S.res.complete.final && S.res.complete.src === 'curve database' ? 'The list above is complete: see the certificate under the verdict.' : S.res.complete && S.res.complete.slices ? 'The list above is complete: see the certificate under the verdict (slicing along the asymptote).' : dbu.intMap ? 'Every integer solution is one of the database\'s integral points, carried back to the equation.' : 'The database\'s integral points are those of the minimal model; the change of coordinates from this equation has denominators, so they do not bound its integer solutions.'}</p>`;
  } else if (dbu && dbu.rank === 0 && !(c.descent && c.descent.rank === 0)) {
    h += `<p><b>Rank:</b> 0, from the database (cited): every rational point is a torsion point.</p>`;
  } else if (pru && prm.lo === prm.hi && c.rankLB) {
    const big = c.gens.filter(g => g.digits >= 6 && !g.how.startsWith('-')).sort((a, b) => b.digits - a.digits).slice(0, 1);
    if (big.length) h += `<p>Combinations reach points no search would find, for example ${big.map(g => `${T(g.how.replace(/^\+/, ''))} with ${g.digits}-digit coordinates`).join(' and ')}${P.domain === 'Q' || c.homog ? '; the solutions list shows the small ones' : ''}.</p>`;
    if (P.domain === 'Z' && !c.homog) h += `<p class="note">Integer solutions: finitely many (Siegel). ${S.res.complete && S.res.complete.final && S.res.complete.er ? 'The list in the Answer is complete: see the argument.' : pru.intMap ? '' : 'Integral points of the cubic are not integral points of the Weierstrass model (the map has denominators), so the model\'s integral points do not settle it.'}</p>`;
  } else if (c.rankLB) {
    h += `<p><b>Rank:</b> at least 1 (proven: ${T(c.points.find(q => q.label).label)} has infinite order). ` + (r === 1 ? `Every other point found is an exact multiple of ${T('P')}${c.points.some(q => q.rel && q.rel.includes('T')) ? ' (up to torsion)' : ''}, which is what rank 1 looks like; ${T('\\hat{h}(P) \\approx ' + hs[0])}.`
      : `${T(c.points.filter(q => q.label).map(q => q.label).join(', '))} look independent: their canonical height pairing has determinant (regulator) ${T('\\approx ' + (c.regulator * Math.pow(2 / 3, r)).toFixed(4))}, far from 0 (heights ${hs.join(', ')}), so the rank is apparently at least ${r}.`) + ` This is an estimate from the points in hand: the rank can be larger (independent points may lie beyond the search), and an upper bound needs a 2-descent (${T('\\texttt{E.rank()}')} in Sage, below).</p>`;
    const big = c.gens.filter(g => g.digits >= 6 && !g.how.startsWith('-')).sort((a, b) => b.digits - a.digits).slice(0, 1);
    if (big.length) h += `<p>Combinations reach points no search would find, for example ${big.map(g => `${T(g.how.replace(/^\+/, ''))} with ${g.digits}-digit coordinates`).join(' and ')}${P.domain === 'Q' || c.homog ? '; the solutions list shows the small ones' : ''}.</p>`;
    if (P.domain === 'Z' && !c.homog) { const ig = c.gens.filter(g => g.integral); h += `<p class="note">Integer solutions: finitely many (Siegel). ${ig.length ? `Integral combinations: ${ig.slice(0, 6).map(g => T(DE.solTex(g.user)) + ' = ' + T(g.how)).join(', ')}.` : ''} ${S.res.complete && S.res.complete.slices ? 'The list above is complete: see the certificate under the verdict (slicing along the asymptote).' : (c.mapTex && c.mapTex.join() === 'X = x,Y = y' ? 'Proving the list complete needs every integral point of the curve, which the Analyzer did not compute here.' : 'Proving the list complete needs more: integral points of the cubic are not integral points of the Weierstrass model (the map has denominators), so Sage’s E.integral_points() does not settle it.')}</p>`; }
  } else if (others.length && !(c.descent && c.descent.rank === 0) && !(dbu && dbu.rank > 0) && !(pru && prm.lo === prm.hi)) h += `<p><b>Rank:</b> every point found has finite order. That does not show the rank is 0: generators can be large (on ${T('x^3 + y^3 = 6')} the smallest is ${T('(\\tfrac{17}{21}, \\tfrac{37}{21})')}). A descent decides it (Sage code below).</p>`;
  const dsc = c.descent && c.descent.rank != null ? c.descent : null;
  if (dsc) h += descentTex(dsc);
  else if (c.descent && c.descent.undecided) h += `<p class="note">A 2-isogeny descent was tried (the curve has a point of order 2) but did not settle the rank: for ${T('d = ' + c.descent.undecided)} the quartic ${T('N^2 = dM^4 + \\dots')} has neither a small point nor a local obstruction (an element of the Selmer group that may come from Sha). Sage's ${T('\\texttt{E.rank()}')} below goes further.</p>`;
  return `<div class="card" data-x="elliptic"><h4>Elliptic curve ${dsc ? badge(dsc.rank ? 'infinite' : 'complete', `rank ${dsc.rank}`) : dbu ? badge(dbu.rank ? 'infinite' : 'complete', `rank ${dbu.rank} (cited)`) : pru && prm.lo === prm.hi ? badge(prm.hi ? 'infinite' : 'complete', `rank ${prm.hi}`) : c.rankLB ? `<span class="badge infinite">rank ${tex('\\ge ' + (r > 1 ? r : 1))}${r > 1 ? '?' : ''}</span>` : badge('partial', 'elliptic curve')}</h4>${h}<ul class="refs">${['silverman', 'mazur77', 'cremona', 'lmfdb'].map(refItem).join('')}</ul></div>`;
}
// what is known about this very equation (a split into cases, a famous equation), as cards for How it was obtained
function eqCards() {
  const splitCard = S.split ? `<div class="card"><h4>Splits into cases ${badge('complete', 'reduction')}</h4><p>Equation ${S.split.eqIndex + 1} is a product of linear factors in ${tex(DE.varTex(S.split.vars[0]))} and ${tex(DE.varTex(S.split.vars[1]))}, so each solution satisfies one of:</p><ul class="steps">${S.split.branches.map(b => { const mo = b.cls.fam.find(f => f.id === 'mordell'); return `<li>${tex(b.rel)}: ${mo ? tex(mordellTexFor(b.sub, mo)) + ', a Mordell equation' : tex(b.sub.eqs.map(e => DE.eqTex(e, b.sub.vars)).join(',\\ ')) + (b.cls.fam[0] ? ' (' + esc(b.cls.fam[0].title.split('  ')[0]) + ')' : '')}</li>`; }).join('')}</ul></div>` : '';
  const famCards = (S.famous || []).map(m => `<div class="card"><h4>${mathText(m.f.name)} ${badge('complete', 'famous equation')}</h4><p>${proseHtml(m.f.text)}</p>${m.f.param ? m.f.param.map(paramLine).join('') : ''}${m.f.live === 'cattle' ? cattleLines(m) : ''}<ul class="refs">${m.f.refs.map(refItem).join('')}</ul></div>`).join('');
  return [splitCard, famCards].filter(Boolean);
}
function renderClasses() {
  const P = S.P; const el = $('#classes'); if (!P || !P.ok) { el.innerHTML = ''; return; }
  const fam = S.cls.fam;
  const famShown = fam.some(f => f.settles) ? fam.filter(f => f.id !== 'homog') : fam;
  el.innerHTML = secHead('', 'About this kind of equation', 'cls', 'classes') + `<p class="clsnote">Background on the family. What is known about your equation itself is under Answer.</p>` + (famShown.length ? famShown.map(f => `<div class="card" data-x="classification${f.id === 'eslp' ? ' equal-sums' : ''}"><h4>${mathText(f.title)} ${badge(f.status === 'complete' || f.status === 'theorem' ? 'complete' : f.status === 'none' ? 'none' : f.status === 'open' ? 'open' : f.status === 'finite' ? 'finite' : f.status === 'infinite' ? 'infinite' : 'partial', { complete: 'algorithm exists', theorem: 'settled', none: 'no solutions', open: 'no general method', finite: 'finitely many', infinite: 'infinitely many', partial: 'partial theory' }[f.status] || f.status)}</h4><p>${proseHtml(f.text)}${f.id === 'eslp' ? idPointer() : ''}</p>${(f.refs || []).length ? `<ul class="refs">${f.refs.map(refItem).join('')}</ul>` : ''}</div>`).join('') : '<p class="empty">No special structure recognized.</p>');
}
function renderChecks() {
  const P = S.P, el = $('#checks'); if (!P || !P.ok) { el.innerHTML = ''; return; }
  const r = S.res; const items = [...eqCards()]; { const cc = cubicCard(); if (cc) items.push(cc); }
  const C = r.complete;
  const knownSol = (() => { const sols = allSolutions().filter(s => !s.vals.every(v => v === '0')); if (!sols.length) return null; const v = sols.slice().sort((p, q) => p.vals.join('').length - q.vals.join('').length)[0].vals; return v.length === 1 ? `${DE.varTex(P.vars[0])} = ${v[0].includes('/') ? `\\tfrac{${v[0].split('/')[0]}}{${v[0].split('/')[1]}}` : v[0]}` : `(${v.map(x => x.includes('/') ? `\\tfrac{${x.split('/')[0]}}{${x.split('/')[1]}}` : x).join(', ')})`; })();
  const solvedElse = !!((C && (C.final || C.verdict === 'infinite')) || (r.box && r.box.res) || certFor(P) || (S.famous || []).some(m => m.f.verdict && m.f.verdict[P.domain]));
  { const bc = bmCard(); if (bc) items.push(bc); }
  { const ic = identityCard(); if (ic) items.push(ic); }
  { const gc = ggCard(); if (gc) items.push(gc); }
  { const cc = congruentCard(); if (cc) items.push(cc); }
  { const rc = ruleCard(); if (rc) items.push(rc); }
  { const tc = rtCard(); if (tc) items.push(tc); }
  { const nc = nfCard(); if (nc) items.push(nc); }
  { const vc = cvCard(); if (vc) items.push(vc); }
  { let fc = ''; try { fc = fibCard(); } catch (e) { console.warn('fibration card', e); } if (fc) items.push(fc); }
  if (r.bqTimeout) items.push(`<div class="card"><h4>Exact solver: out of time ${badge('partial', S.searchSec + ' s')}</h4><p>This equation has a complete method, but it stopped after ${S.searchSec} seconds while computing ${esc(r.bqTimeout)}. ${S.searchSec < 60 ? 'More time is offered under What you can do next.' : 'Larger time limits are not offered; the search still looks for solutions.'}</p></div>`);
  const settled = !!(C && C.final && S.cls.fam.some(f => f.settles)); // a theorem settles it: congruences add nothing
  if (r.local && !(settled && !r.local.obstruction)) {
    if (r.local.obstruction) { const o = r.local.obstruction; items.push(`<div class="card"><h4>Local obstruction ${badge('none', 'certificate')}</h4><p>No ${o.primitive ? 'primitive ' : ''}solution modulo ${o.m}${o.homogenized ? ' (for the homogenized equation, which captures rational solutions)' : ''}. Every ${S.domain === 'Z' ? 'integer' : 'rational'} solution would give one, so there are none.</p></div>`); }
    else if (knownSol) items.push(`<div class="card"><h4>Congruences${tipBtn('congruences')}</h4><p class="note">Not needed: ${tex(knownSol)} is a solution, so the ${P.eqs.length > 1 ? 'system' : 'equation'} is solvable modulo every <i>m</i>.</p></div>`);
    else if (solvedElse) items.push(`<details class="card fold"><summary><h4>Congruences</h4><span class="note">not needed here; expand for the local checks</span></summary><p>Solvable modulo ${[...new Set(r.local.checked)].sort((a, b) => a - b).join(', ')}${r.local.primitive ? ' (primitive solutions)' : ''}. No obstruction from these moduli.</p></details>`);
    else items.push(`<div class="card"><h4>Congruences${tipBtn('congruences')}</h4><p>Solvable modulo ${[...new Set(r.local.checked)].sort((a, b) => a - b).join(', ')}${r.local.primitive ? ' (primitive solutions)' : ''}. No obstruction from these moduli${r.local.skipped.length ? `; ${r.local.skipped.length} larger moduli skipped for time` : ''}.</p><p class="note">${(S.famous || []).some(m => m.f.id === 'selmer' || m.f.id.startsWith('lind')) ? 'This is exactly the famous case where solvability modulo every m (and over the reals) does not give a global solution.' : "Local solvability everywhere does not imply a global solution (e.g. Selmer's " + tex('3x^3 + 4y^3 + 5z^3 = 0') + ').'}</p></div>`);
  } else if (knownSol && !settled) items.push(`<div class="card"><h4>Congruences${tipBtn('congruences')}</h4><p class="note">Not needed: ${tex(knownSol)} is a solution, so the ${P.eqs.length > 1 ? 'system' : 'equation'} is solvable modulo every <i>m</i>.</p></div>`);
  else if (!solvedElse) items.push(`<div class="card"><h4>Congruences${tipBtn('congruences')}</h4><p class="note">Checking small moduli…</p></div>`);
  if (r.jobError) items.push(`<div class="card"><p class="msg bad">${esc(r.jobError)}</p></div>`);
  const v = verdict() || {}, n = allSolutions().length, settledV = settledB(v.b);
  // the argument behind the verdict, unless a card already carries it (a famous equation, a congruence obstruction)
  const arg = v.cert || (C && C.param && C.cert) || '';
  const o = r.local && r.local.obstruction, famArg = (S.famous || []).some(m => arg.startsWith(m.f.name));
  const argStep = arg && !famArg && !(!settledV && r.search && coverText(r.search) && arg.startsWith(coverText(r.search))) ? [{ title: settledV ? 'The argument' : 'Where this stands', out: settledV ? (v.basis === 'cited' ? 'cited proof' : v.basis === 'conditional' ? 'conditional' : 'proof') : '', body: rich(arg) }] : [];
  { const N = S.nf; // the descent in a quadratic field: the argument itself, or one of two proofs shown as tabs
    if (N && N.state === 'done' && N.role === 'main') argStep.splice(0, argStep.length, { title: 'The argument', out: 'proof', body: nfProofHtml(N) });
    else if (N && (N.state === 'done' || N.state === 'run') && N.role !== 'main') {
      const first = N.role === 'upgrade' ? { name: 'From the literature', out: 'cited', body: rich(N.other.cert || 'The answer is in the literature.') + (N.other.relies.length ? `<p class="note">Relies on ${N.other.relies.map(x => stripP(rich(x))).join('; ')}.</p>` : '') } : { name: v.table ? 'Elliptic curve: rank and integral points' : C && C.rt ? 'Binary cubic forms' : S.ec && S.ec.status === 'hit' ? 'Elliptic curve' : 'First proof', body: arg ? rich(arg) : '<p>See the steps below.</p>' };
      const second = N.state === 'done' ? { name: nfTabName(N), body: nfProofHtml(N) } : { name: 'Ring of integers', body: `<p class="note">A second proof, by factoring in a quadratic field, is being computed: ${esc(N.step)}.</p>`, wait: true };
      const tabs = N.role === 'upgrade' && N.state === 'done' ? [second, first] : [first, second], at = Math.min(S.proofTab || 0, 1);
      argStep.splice(0, argStep.length, { title: N.state === 'done' ? (N.role === 'upgrade' ? 'The argument: a proof and a citation' : 'The argument: two proofs') : 'The argument', out: N.state === 'done' ? (N.role === 'upgrade' ? 'proof, and a citation' : 'two proofs agree') : 'proof', x: 'proofs',
        body: `<p>${N.state === 'done' ? (N.role === 'upgrade' ? 'The Analyzer proved the answer itself; the literature has it too.' : 'Two independent proofs give the same list of solutions. Choose which to read.') : 'A second proof is on its way.'}</p><div class="ptabs"><span class="am-seg" role="tablist">${tabs.map((t, i) => `<button class="am-btn${i === at ? ' is-on' : ''}" role="tab" aria-selected="${i === at}" data-ptab="${i}">${t.name}${t.wait ? ' …' : ''}</button>`).join('')}</span></div><div class="ptab" role="tabpanel">${tabs[at].body}</div>` }); } }
  const cards = (o && arg && new RegExp('modulo ' + o.m + '\\b').test(arg) ? items.filter(h => !/<h4>Local obstruction/.test(h)) : items).map(cardToStep);
  const steps = [readStep(P), kindStep(), ...argStep, ...cards.filter(c => !c.unused)], unused = cards.filter(c => c.unused);
  if (r.known && r.known.notes.length) steps.push({ title: 'Looked in the catalog of known results', out: r.known.notes.some(x => x.status === 'open') ? 'listed as open' : nOf(r.known.notes.length, 'note'), body: '<p>What it says is under What this rests on.</p>' });
  const s = r.search;
  if (r.searching) steps.push({ title: 'Searching for solutions', out: 'running', body: '<p class="note">A bounded search is under way.</p>' });
  else if (s) { const k = allSolutions().filter(x => x.src.has('search')).length; steps.push({ title: 'Searched for solutions', out: k ? 'found ' + k : 'found nothing', body: `<p>${settledV || !coverText(s) ? richInline(coverText(s) || 'A bounded search.') : `A bounded search${s.stopped === 'time' ? ', stopped by the time limit' : ''}. The range it covered is stated under What this rests on.`}</p>` }); }
  else if (settledV) unused.push({ title: 'Search', why: 'not needed: the answer is proven.' });
  if (!settledV && v.basis === 'searched' && !r.solving && !r.searching && !S.cubicPending && !r.bqTimeout && !(S.rt && ['timeout', 'toobig', 'nopari'].includes(S.rt.state))) unused.push({ title: 'Exact solver', why: 'the Analyzer has no complete method for this equation.' });
  if (n) steps.push({ title: n === 1 ? 'Verified the solution' : 'Verified every solution', out: `${n} of ${n}`, body: `<p>Exact substitution into the ${P.eqs.length > 1 ? 'equations' : 'equation'} as typed${Object.values(userCons()).some(Boolean) ? ', with the constraints' : ''}${P.exclusions.length ? ' and the denominators' : ''}.</p>` });
  setHtml(el, howHtml(steps, unused));
}
const nOf = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
function howHtml(steps, unused) {
  return secHead(2, 'How it was obtained', 'eq', 'checks') + `<div class="card"><ol class="hsteps">${steps.map(st => `<li${st.x ? ` data-x="${st.x}"` : ''}><div class="hstep"><h4>${st.title}${st.out ? ` <span class="out">${st.outHtml || esc(st.out)}</span>` : ''}</h4>${st.body || ''}</div></li>`).join('')}</ol>
    ${unused.length ? `<h3 class="sub">Not used</h3><ul class="unused">${unused.map(u => `<li${u.x ? ` data-x="${u.x}"` : ''}><b>${u.title}</b>${u.out ? ` <span class="out">${u.outHtml || esc(u.out)}</span>` : ''}${u.why ? ': ' + u.why : ''}${u.more ? `<details data-fold="unused-${esc(u.key || u.title)}"><summary>Why</summary>${u.more}</details>` : ''}</li>`).join('')}</ul>` : ''}</div>`;
}
function readStep(P) {
  const eqs = P.eqs.map(e => DE.eqTex(e, P.vars)).join('\\\\');
  const facts = (S.cls.facts || []).map(f => `<span>${f.link ? esc(f.k).replace(esc(f.link.text), `<a href="${esc(f.link.u)}" target="_blank" rel="noopener" title="${esc(f.link.title)}">${esc(f.link.text)}</a>`) : esc(f.k)} <b>${esc(f.v)}</b></span>`).join('');
  const excl = P.exclusions.length ? `<li>Excluded: ${P.exclusions.map(x => tex(DE.termsTex(x, P.vars) + ' = 0')).join(', ')} (zeros of denominators).</li>` : '';
  const lis = `${normSame(P) ? '' : `<li>Normal form: ${tex(P.eqs.length > 1 ? `\\left\\{\\begin{array}{l}${eqs}\\end{array}\\right.` : eqs)}</li>`}${P.steps.map(st => `<li>${st.includes('$') ? stripP(rich(st)) : proseHtml(st)}</li>`).join('')}${excl}`;
  return { title: 'Read the equation', body: `<p>${nOf((P.lifted ? P.lifted.full : P).vars.length, 'unknown')}, ${S.domain === 'Z' ? 'integer' : 'rational'} solutions wanted${Object.values(userCons()).some(Boolean) ? ', with the constraints shown above' : ', no constraints'}.</p>${lis ? `<ul class="steps">${lis}</ul>` : ''}<div class="facts">${facts}</div>` };
}
function kindStep() {
  const fam = S.cls.fam || [], names = [...(S.famous || []).map(m => mathText(m.f.name)), ...fam.map(f => mathText(f.title))];
  return { title: 'Recognized the kind', body: names.length ? `<p>${names.slice(0, 4).join('; ')}. The general theory, which is not about your equation in particular, is under About this kind of equation.</p>` : '<p>No special structure recognized, so only the general tools apply: congruences and a bounded search.</p>' };
}
// an existing card (<div class="card"><h4>Title <badge></h4>body</div>, or a folded <details class="card fold">) as a step, or as a "Not used" line
const NOT_USED = /^(not attempted|not run|not used|not needed)$/i;
function cardToStep(html) {
  const t = document.createElement('template'); t.innerHTML = String(html).trim(); const root = t.content.firstElementChild; if (!root) return { title: 'Note', body: String(html) };
  const x = root.getAttribute('data-x') || '';
  if (root.tagName === 'DETAILS') { const h = root.querySelector('summary h4'), nt = root.querySelector('summary .note'); const sm = root.querySelector('summary'); if (sm) sm.remove();
    return { unused: true, x, title: h ? h.innerHTML : 'Check', why: nt ? esc(nt.textContent.replace(/;.*$/, '').replace(/ here$/, '')) + '.' : '', more: root.innerHTML, key: h ? h.textContent : '' }; }
  const h4 = root.querySelector(':scope > h4'); let out = '', outHtml = '', title = 'Note';
  if (h4) { const b = h4.querySelector('.badge'); if (b) { out = b.textContent.trim(); outHtml = b.innerHTML.trim(); b.remove(); } title = h4.innerHTML.trim(); h4.remove(); }
  const body = root.innerHTML, text = root.textContent.trim();
  if (/^Not needed: /.test(text) && text.length < 260) return { unused: true, x, title, why: stripP(body.replace(/<p class="note">/, '<p>')).replace(/^Not needed: /, 'not needed: ') };
  if (/^Not (available|applicable): /.test(text)) return { unused: true, x, title, why: stripP(body).replace(/^Not (available|applicable): /, (m, w) => 'not ' + w + ': ') };
  if (NOT_USED.test(out)) return { unused: true, x, title, out, outHtml, more: body, key: title.replace(/<[^>]+>/g, '') };
  return { x, title, out, outHtml, body };
}
// Source tags on the chips are shown only when the solutions do not all come from the same place; that every one
// was verified is said once, under What this rests on.
let SOL_SRC = true;
const chipSmall = (...parts) => { const t = parts.filter(Boolean).join(' · '); return t ? `<small>${t}</small>` : ''; };
const chipSrc = x => [SOL_SRC ? esc([...x.src].join(' + ')) : '', x.by ? esc(x.by) : ''].filter(Boolean).join(' · ');
function solChip(s) { return `<span class="sol${s.src.has('literature') ? ' lit' : ''}">${tex(DE.solTex(s.vals))}${chipSmall(chipSrc(s))}</span>`; }
function eslpTex(g, k) { const side = arr => arr.length ? arr.map(x => `{${x}}^{${k}}`).join(' + ') : '0'; return side(g.ek.a) + ' = ' + side(g.ek.b); }
function groupChip(g, sym) {
  const ed = eslpFam();
  if (ed) {
    const srcs = [...g.src]; let extra = '';
    if (ed.k >= 4 && ed.k % 2 === 0 && ed.L.length === ed.R.length) { const sq = arr => arr.reduce((s, x) => { const r = DE.rParse(x); return s + r.n * r.n; }, 0n); extra = sq(g.ek.a) === sq(g.ek.b) ? ' · squares agree too' : ' · squares differ'; }
    return `<span class="sol${srcs.includes('literature') ? ' lit' : ''}">${tex(eslpTex(g, ed.k))}${chipSmall(chipSrc(g), extra.replace(/^ · /, ''))}</span>`;
  }
  const srcs = [...g.src]; const lit = g.by ? ` · ${g.by}` : '';
  if (g.rep.some(v => v.length > 30)) { const cut = g.rep.some(v => v.replace('-', '').length > 120); let btn = '';
    if (cut) { const P = S.P, bm = S.bm && S.bm.exact && S.bm.exact.slice().sort().join() === S.bm.used.map(i => g.rep[i]).sort().join() ? S.bm : null; const eqText = S.ran.l.join('; ');
      btn = ' ' + fullBtn('sol:' + g.rep.map(v => v.slice(0, 16) + v.length).join(), bm ? `bremner-macleod-N${bm.N}.txt` : 'solution.txt', () => fullText([...(bm ? [bm.certd ? `The smallest positive integer solution of ${eqText}: the one with the least largest entry (reorderings count once).` : `A positive integer solution of ${eqText} (a candidate for the smallest, not certified).`, `It comes from the point ${bm.kTex.replace(/[{}_]/g, '')} on the elliptic curve ${bm.E.replace(/[{}]/g, '')}.`] : [`A solution of ${eqText} (${P.domain === 'Q' ? 'rationals' : 'integers'}).`]), 'Checked by substitution (exact arithmetic).', FULL_BY], P.vars.map((n, i) => [n, g.rep[i]]))); }
    return `<span class="sol longsol"><span class="longnums">(${g.rep.map(v => esc(longNum(v))).join(', ')})</span>${chipSmall(chipSrc(g), g.pc > 1 ? `${g.pc} orderings` : '', g.rep.map(v => v.replace('-', '').split('/').map(t => t.length.toLocaleString('en-US')).join('/')).join(', ') + ' digits')}${btn}</span>`; }
  return `<span class="sol${srcs.includes('literature') ? ' lit' : ''}">${tex(groupTex(g, sym))}${chipSmall(chipSrc(g), g.pc > 1 ? `${g.pc} orderings` : '')}</span>`;
}
function renderSolutions() {
  const P = S.P, el = $('#solutions'); if (!P || !P.ok) { el.innerHTML = ''; return; }
  const sols = allSolutions(); const r = S.res;
  const label = `<h3 class="sub" data-vars="${esc(P.vars.join(','))}">Solutions ${tex('(' + P.vars.map(DE.varTex).join(', ') + ')')}</h3>`;
  const s = r.search; const proj = s && s.projective;
  const C = r.complete;
  const G = groupInfo(sols); const inf = C && (C.verdict === 'infinite' || C.verdict === 'param');
  SOL_SRC = new Set(G.groups.map(g => [...g.src].sort().join('+'))).size > 1;
  if (inf && C.order === 'ordered') { const key = C.orderKey === 'max' ? (g => g.rep.reduce((m, x) => { const v = DE.rParse(x); const a = v.n < 0n ? -v.n : v.n; return a > m ? a : m; }, 0n)) : (g => { const v = DE.rParse(g.rep[C.orderKey]); return v.n < 0n ? -v.n : v.n; }); G.groups.sort((a, b) => { const p = key(a), q = key(b); return p < q ? -1 : p > q ? 1 : 0; }); }
  const pm = G.sym && G.groups.length < G.total ? ' Each ± stands for both signs.' : '';
  const ed = eslpFam(); let sqNote = '';
  if (ed && ed.k >= 4 && ed.k % 2 === 0 && ed.L.length === ed.R.length && G.groups.length) { const sq = arr => arr.reduce((t, x) => { const q = DE.rParse(x); return t + q.n * q.n; }, 0n); const agree = G.groups.filter(g => sq(g.ek.a) === sq(g.ek.b)).length; sqNote = ` In ${agree} of these ${G.groups.length} the sums of squares agree as well.`; }
  const lead = !sols.length ? '' : S.bm && S.bm.exact && (S.cons.positive || S.cons.nonneg) ? `${bmLead(S.bm)}${S.bm.extra && S.bm.extra.length ? ', and the zero solution' : ''}:` : ed && ed.infinite && r.search && r.search.kind === 'eslp' ? (r.search.radius == null ? `Infinitely many solutions are known. Here are some, not necessarily the smallest.` : (() => { const R = BigInt(r.search.radius); const mx = g => g.rep.reduce((m, x) => { const v = DE.rParse(x); const t = v.n < 0n ? -v.n : v.n; return t > m ? t : m; }, 0n); const within = G.groups.filter(g => mx(g) <= R).length, beyond = G.groups.length - within; return beyond ? `Infinitely many solutions are known. ${within ? `All ${within} with every value at most ${r.search.radius} are listed first` : `None has every value at most ${r.search.radius}`}; the ${beyond === 1 ? 'one' : beyond} beyond that ${beyond === 1 ? 'comes' : 'come'} from the literature.` : `Infinitely many solutions are known. Here are all ${G.groups.length} with every value at most ${r.search.radius}, smallest first.`; })()) + sqNote : inf ? (C.order === 'ordered' ? `Infinitely many solutions. Here are the first ${G.groups.length}${G.sym ? ' up to sign' : ''}, by ${C.orderKey === 'max' ? 'the largest coordinate' : 'the size of $' + DE.varTex(P.vars[C.orderKey]) + '$'}; ${C && C.sampleNote ? C.sampleNote : C && C.familyOnly ? 'the family under How it was obtained gives infinitely many more.' : 'the general solution above produces them all.'}` : `Infinitely many solutions. Here are a few, not necessarily the smallest; ${C && C.sampleNote ? C.sampleNote : C && C.familyOnly ? 'the family under How it was obtained gives infinitely many more.' : 'the general solution above produces them all.'}`) + pm : ((G.groups.length < G.total || sqNote) && !String((verdict() || {}).t || '').includes(countText(G)) ? countText(G) + '.' : '') + pm + sqNote;
  const lead1 = /^Infinitely many/.test(String((verdict() || {}).t || '')) ? lead.replace(/^Infinitely many solutions(?: are known)?\. Here/, 'Here') : lead;
  let bmHuge = ''; // the smallest positive solution of a/(b+c) + b/(a+c) + c/(a+b) = N when it is too large to compute in the browser: from the table
  if (S.bm && S.bm.sm && S.bm.kTex && !S.bm.exact && !S.bmJob && (S.cons.positive || S.cons.nonneg)) { const sm = S.bm.sm, b = S.bm;
    bmHuge = `<div class="note rich">${rich(`${bmLead(b)}${sols.length ? '' : ':'}`)}</div>` + (sm.head
      ? `<div class="sols"><span class="sol longsol"><span class="longnums">(${sm.head.map((h, i) => `${h}…${sm.tail[i]}`).join(', ')})</span><small>table (Sage) · 6 orderings · ${sm.digits.map(x => x.toLocaleString('en-US')).join(', ')} digits</small> ${bmFileLink(b)} ${bmPyBtn(b)}</span></div>`
      : `<p class="note">It has ${b.about || ''}${b.digits.toLocaleString('en-US')} digits, too many to write out here. ${bmPyBtn(b)}</p>`); }
  let body = bmHuge && !sols.length ? bmHuge : sols.length ? `${bmHuge}${lead1 ? `<div class="note rich">${rich(lead1)}</div>` : ''}<div class="sols">${G.groups.slice(0, 160).map(g => groupChip(g, G.sym)).join('')}</div>` + (G.groups.length > 160 ? `<p class="note">…and ${G.groups.length - 160} more.</p>` : '') : r.searching ? '<p class="note">Searching…</p>' : '';
  if (eslpFam()) body += S.trivialCount || S.showTrivial ? `<p class="note">${S.showTrivial ? 'Trivial solutions are shown.' : `${S.trivialCount} trivial solution${S.trivialCount === 1 ? '' : 's'} hidden (the two sides are the same numbers rearranged).`} <button class="am-btn am-sw" id="toggleTrivial" aria-pressed="${!!S.showTrivial}">Trivial solutions</button></p>` : `<p class="note">Trivial solutions, where the two sides are the same numbers rearranged, are left out.</p>`;
  if (proj && S.domain === 'Z' && !eslpFam()) body += `<p class="note">Homogeneous equation: listed up to sign are the primitive solutions (gcd 1); every solution is an integer multiple of one of these, and (0, …, 0) is trivial.</p>`;
  if (s && s.rational) body += `<p class="note">Rational points are found by searching integer points on the homogenized equation; a point is listed once, in lowest terms.</p>`;
  if (s && s.families && s.families.length) body += `<p class="note">On these fibers the remaining variable is free: ${esc(s.families.join('; '))}.</p>`;
  if (sols.some(x => x.by)) body += `<ul class="refs">${[...new Set(sols.filter(x => x.ref).map(x => x.ref))].map(refItem).join('')}</ul>`;
  if (S.back && S.P0 && sols.length) body = `<div class="note rich entered" data-map="${esc(S.P0.vars.filter(v => S.back[v] && S.back[v] !== v).map(v => v + '=' + S.back[v]).join(','))}">${rich(`In the letters you entered, $${S.P0.vars.filter(v => S.back[v] && S.back[v] !== v).map(v => `${DE.varTex(v)} = ${DE.varTex(S.back[v])}`).join(',\\ ')}$.`)}</div>` + body;
  if (P.lifted && sols.length) { const W = liftWords(), zero = sols.filter(x => x.lift && x.lift.kind === 'finite'), tupT = t => t.length === 1 ? t[0] : '(' + t.join(', ') + ')';
    body = `<div class="note rich freevar" data-free="${esc(W.fN.join(','))}">${rich(`Listed are the values of ${W.texU}. ${W.texF} ${W.many ? 'are' : 'is'} free: with each of them, ${W.any(true)}.${zero.length ? ` With ${W.plainU} = ${zero.map(x => tupT(enteredTuple(x.vals))).join(', ')} the other coordinates are all 0, so gcd 1 forces ${W.plainF} = ±1.` : ''}`)}</div>` + body; }
  body += rejectedNote();
  el.innerHTML = body ? (sols.length || bmHuge ? label : '') + body : '';
}
function rejectedNote() { return S.rejected ? `<p class="note warn"><b>Check failed.</b> ${S.rejected} candidate solution${S.rejected === 1 ? '' : 's'} did not satisfy the equation as entered and ${S.rejected === 1 ? 'is' : 'are'} not shown. This is a fault in the Analyzer; please report it with the Submit button below.</p>` : ''; }

/* ---------------- exponential equations (variables in exponents) ---------------- */
// S.X = { X (the engine's problem), cat, mplan, mres, pshape, pillai, notes, search }. The polynomial pipeline is off
// (S.P.ok is false); renderAll, verdict and allSolutions hand over to the functions below.
function runExpo(X) {
  if (X.hasFact) { runFact(X); return; }
  const E = S.X = { X, cat: DE.xCatalan(X), mplan: DE.xMordellPlan(X), pshape: DE.xPillaiShape(X), ln: DE.xLebesgueNagell(X) };
  try { E.sqs = DE.xSquareSplit(X, { timeMs: 1500 }); } catch (e) { E.sqs = null; console.warn('square split', e); }
  try { E.lte = DE.xLteFamily(X); } catch (e) { E.lte = null; console.warn('LTE family', e); }
  try { E.onevar = DE.xOneVar(X); } catch (e) { E.onevar = null; console.warn('one variable', e); }
  try { E.known = DE.xKnown(X); } catch (e) { E.known = null; console.warn('known exponential', e); }
  try { E.stormer = DE.xStormer(X); } catch (e) { E.stormer = null; console.warn('Stormer', e); }
  try { E.pf = E.stormer ? null : DE.xParityFactor(X); } catch (e) { E.pf = null; console.warn('parity factor', e); }
  try { E.cop = DE.xCoprime(X, { timeMs: 2000 }); } catch (e) { E.cop = null; console.warn('coprime factors', e); }
  E.mres = expoMordell(E);
  E.notes = DE.xNotes(X, { mordell: E.mplan, catalan: !!E.cat, pillai: E.pshape ? { shape: E.pshape } : null });
  S.code = DE.xCodeFor(X, { mordell: E.mplan });
  S.cls = null;
  renderAll(); plotSetup();
  const id = S.runId;
  (async () => {
    try {
      S.res.local = await jobs.run('xlocal', X, { timeMs: 2500 }); if (id !== S.runId) return; renderAll();
      if (E.pshape && !S.res.local.obstruction) {
        S.res.solving = true; renderAll();
        E.pillai = await jobs.run('xpillai', X, { timeMs: Math.max(3000, S.searchSec * 1000) }); if (id !== S.runId) return;
        S.res.solving = false; renderAll();
      }
      if (expoSettled()) return;
      S.res.searching = true; renderAll();
      E.search = await jobs.run('xsearch', X, { timeMs: S.searchSec * 1000 }); if (id !== S.runId) return;
      S.res.searching = false; renderAll();
      if (!expoSettled()) { E.fam = await jobs.run('xfamily', X, { seeds: (E.search && E.search.solutions || []).slice(0, 40) }); if (id !== S.runId) return; renderAll(); }
    } catch (e) { if (e.message !== 'cancelled') { S.res.jobError = e.message; S.res.searching = S.res.solving = false; renderAll(); } }
  })();
}
/* factorials: n! with n >= 0. A congruence modulo m with n! = 0 (mod m) for n >= K(m) bounds n; x! + y! = z! by growth */
function runFact(X) {
  const E = S.X = { X, fact: true, cat: null, mplan: null, pshape: null, mres: null, notes: DE.xFactNotes(X), fsum: DE.xFactSum(X) };
  S.code = factCode(X); S.cls = null;
  renderAll(); plotSetup();
  const id = S.runId;
  (async () => {
    try {
      S.res.local = await jobs.run('xlocal', X, { timeMs: 2500 }); if (id !== S.runId) return; renderAll();
      if (!S.res.local.obstruction) {
        S.res.solving = true; renderAll();
        E.fbound = await jobs.run('xfact', X, { timeMs: Math.max(3000, S.searchSec * 1000) }); if (id !== S.runId) return;
        S.res.solving = false; renderAll();
      }
      if (expoSettled()) return;
      S.res.searching = true; renderAll();
      E.search = await jobs.run('xsearch', X, { timeMs: S.searchSec * 1000, maxExp: 120 }); if (id !== S.runId) return;
      S.res.searching = false; renderAll();
    } catch (e) { if (e.message !== 'cancelled') { S.res.jobError = e.message; S.res.searching = S.res.solving = false; renderAll(); } }
  })();
}
function factCode(X) {
  const V = X.vars, ev = V.filter((_, i) => X.fv[i]), Q = V.filter((_, i) => !X.fv[i]);
  if (ev.length !== 1 || Q.length > 1 || X.ev.some((e, i) => e && !X.fv[i])) return null;
  const n = ev[0], y = Q[0], eq = DE.xText(X), eqS = eq.replace(/\*\*/g, '^');
  const sage = y ? `# Integer solutions of ${eqS} = 0 with ${n} >= 0: for each ${n}, solve exactly for ${y}.
N = 60   # how far to look; the Analyzer's congruence argument (if any) says where to stop
R.<${y}> = ZZ[]
print("Equation: ${eqS} = 0, ${n} >= 0")
count = 0
for ${n} in range(0, N + 1):
    f = R(${eqS})          # a polynomial in ${y} once ${n} is fixed
    for r in f.roots(ZZ, multiplicities=False):
        count += 1
        print("%d. ${n} = %d, ${y} = %d   (check: %s)" % (count, ${n}, r, f(r) == 0))
print("Solutions with ${n} <= %d: %d" % (N, count))` : `# Solutions of ${eqS} = 0 with ${n} >= 0
N = 200
sols = [${n} for ${n} in range(0, N + 1) if ${eqS} == 0]
print("Values of ${n} <= %d that solve it:" % N)
for i, s in enumerate(sols, 1):
    print("%d. ${n} = %d" % (i, s))`;
  const sympy = y ? `from sympy import symbols, factorial, Poly, roots
${y} = symbols('${y}')
N = 60
print("Equation: ${eqS} = 0, ${n} >= 0; for each ${n} up to", N, "solve exactly for ${y}")
count = 0
for ${n} in range(0, N + 1):
    p = Poly(${eq}, ${y})
    for r in roots(p, filter='Z'):
        count += 1
        print(f"{count}. ${n} = {${n}}, ${y} = {r}")
print("Solutions found:", count)` : `from sympy import factorial
N = 200
sols = [${n} for ${n} in range(0, N + 1) if ${eq} == 0]
print("Values of ${n} <= %d that solve it:" % N, sols)`;
  const magma = y ? `// Integer solutions of ${eqS} = 0 with ${n} >= 0
R<${y}> := PolynomialRing(Integers());
N := 60;
for ${n} in [0..N] do
  f := ${eqS.replace(/factorial\((\w+)\)/g, 'Factorial($1)')};
  for r in Roots(f) do printf "${n} = %o, ${y} = %o\\n", ${n}, r[1]; end for;
end for;` : `// ${eqS} = 0 with ${n} >= 0
print [${n} : ${n} in [0..200] | ${eqS.replace(/factorial\((\w+)\)/g, 'Factorial($1)')} eq 0];`;
  return { about: `Factorials grow too fast for most general methods; these scripts search ${n} up to a bound and solve exactly for the rest.`, sage, magma, sympy };
}
function factBoundText(E) {
  const b = E.fbound, X = E.X;
  if (b.kind === 'exp') { const n = DE.varTex(b.n), k = DE.varTex(b.k);
    const Sx = b.S.length ? `$${k} \\in \\{${b.S.join(', ')}\\}$` : 'impossible';
    return `If $${n} \\ge ${b.K}$ then $${b.m} \\mid ${n}!$ (${b.K} is the least $N$ with $${b.m} \\mid N!$), so every factorial term vanishes modulo ${b.m}. The powers in $${k}$ modulo ${b.m} repeat with period ${b.T} from $${k} = ${b.pre}$ on, and the rest of the equation vanishes modulo ${b.m} only for ${b.S.length ? `$${k} \\in \\{${b.S.join(', ')}\\}$` : 'no $' + k + '$'}${b.S.length ? `; each of those values leaves an equation in $${n}!$ alone, solved exactly` : ''}. For each $${n} < ${b.K}$ the equation is in $${k}$ alone, and a power of the largest base dominates the other terms from an explicit point on, so it was solved exactly too.`; }
  const ys = b.y ? `$${DE.varTex(b.y)}$` : '';
  return `If $${b.n} \\ge ${b.K}$ then $${b.m} \\mid ${b.n}!$ (${b.K} is the least $N$ with $${b.m} \\mid N!$), so every factorial term vanishes modulo ${b.m}, and the rest of the equation has no solution modulo ${b.m}${ys ? ' for any ' + ys : ''}. So $${b.n} \\le ${b.K - 1}$, and for each such $${b.n}$ the Analyzer solved ${ys ? 'exactly for ' + ys : 'the equation directly'}.`;
}
function expoMordell(E) {
  if (!E.mplan || !MT) return null; const rows = {};
  for (const c of E.mplan.cases) { const k = BigInt(c.K), a = k < 0n ? -k : k; if (a > 0n && a <= BigInt(mtN()) && mtGet(c.K)) rows[c.K] = mtGet(c.K)[3]; }
  const killed = {}; // a case whose curve is not in the table may still be impossible modulo some m
  for (const c of E.mplan.cases) if (!rows[c.K]) { let ob = null; try { ob = DE.xClassLocal(E.X, E.mplan.n, E.mplan.period, c.r, 800); } catch (e) { ob = null; } if (ob) { killed[c.K] = ob.m; rows[c.K] = []; } }
  const res = DE.xMordellSolve(E.X, E.mplan, rows); if (res) res.killed = killed; return res;
}
const expoSettled = () => { const E = S.X; return !!(E && ((E.cat && E.cat.settles) || (S.res.local && S.res.local.obstruction) || (E.mres && E.mres.solutions) || E.ln || (E.pillai && E.pillai.done) || (E.fbound && E.fbound.done) || E.onevar || E.sqs || E.lte || E.known || (E.cop && E.cop.done))); };
function expoSolutions() {
  const E = S.X; if (!E) return [];
  S.rejected = 0; const bad = new Set();
  const seen = new Map(); const add = (v, src) => { const k = v.join(','); if (seen.has(k)) { seen.get(k).src.add(src); return; } if (bad.has(k)) return; if (DE.xVerify(E.X, v).ok) seen.set(k, { vals: v.map(String), src: new Set([src]) }); else { bad.add(k); S.rejected++; console.error('A tuple failed the check against the equation as entered and is not shown:', k, src); } };
  if (E.cat) E.cat.sample.forEach(v => add(v, 'theorem'));
  if (E.mres && E.mres.solutions) E.mres.solutions.forEach(v => add(v, 'complete'));
  if (E.ln) E.ln.solutions.forEach(v => add(v, 'complete'));
  if (E.stormer) E.stormer.solutions.forEach(v => add(v, 'complete'));
  if (E.cop && E.cop.done) { E.cop.solutions.forEach(v => add(v, 'complete')); if (S.ran && S.ran.d === 'Q') E.cop.qExtra.forEach(v => { if (!seen.has(v.join(','))) seen.set(v.join(','), { vals: v.slice(), src: new Set(['complete']) }); }); } // qExtra: rational, checked exactly by the engine
  if (E.pf) E.pf.solutions.forEach(v => add(v, 'complete'));
  if (E.pillai && E.pillai.sols) E.pillai.sols.forEach(v => add(v, 'complete'));
  if (E.fbound && E.fbound.done) E.fbound.sols.forEach(v => add(v, 'complete'));
  if (E.onevar) E.onevar.solutions.forEach(v => add(v, 'complete'));
  if (E.sqs) E.sqs.solutions.forEach(v => add(v, 'complete'));
  if (E.lte) E.lte.sample.forEach(v => add(v, 'theorem'));
  if (E.known) E.known.solutions.forEach(v => add(v, 'theorem'));
  if (E.search) E.search.solutions.forEach(v => add(v, 'search'));
  if (E.user) E.user.forEach(v => add(v, 'you'));
  if (E.fam && E.fam.sample) E.fam.sample.forEach(v => add(v, 'complete'));
  return [...seen.values()];
}
const nSol = n => `${n} solution${n === 1 ? '' : 's'}`;
function expoPillaiText(E) {
  const p = E.pillai, sh = p.shape, X = E.X, V = X.vars.map(DE.varTex);
  const eq = `${sh.c1}\\cdot ${sh.A}^{${V[sh.i]}} ${sh.c2 < 0n ? '-' : '+'} ${sh.c2 < 0n ? -sh.c2 : sh.c2}\\cdot ${sh.B}^{${V[sh.j]}} ${sh.c0 < 0n ? '-' : '+'} ${sh.c0 < 0n ? -sh.c0 : sh.c0} = 0`.replace(/(^|[ (])1\\cdot /g, '$1').replace(/^-1\\cdot /, '-');
  if (p.how === 'signs') return `All three terms of $${eq}$ have the same sign, so their sum is never 0.`;
  if (p.how === 'bounded') return `In $${eq}$ the two variable terms have the same sign, so each is at most the constant term in size: $${V[sh.i]} \\le ${p.xmax}$. Every such value was checked exactly.`;
  const big = V[p.big], oth = V[p.other], cb = p.big === sh.i ? sh.c2 : sh.c1;
  const cls = p.cls.length ? `${oth} \\equiv ${p.cls.join(', ')} \\pmod{${p.T}}` : null;
  const pr = p.primes.map(u => `$\\ell = ${u.l}$ (where $${p.b}$ has order ${u.tl} and $${p.a}$ has order ${u.ul})`);
  return `Suppose $${big} \\ge ${p.N}$. Then $${p.a}^{${p.N}} = ${p.M}$ divides the term in $${big}$, so $${cb === 1n ? '' : cb === -1n ? '-' : cb + '\\cdot '}${p.b}^{${oth}} \\equiv ${-sh.c0} \\pmod{${p.M}}$. ` +
    (cls ? `Since $${p.b}$ has order ${p.T} modulo ${p.M}, this forces $${cls}$. For ${p.cls.length === 1 ? 'that class' : 'those classes'}, the equation modulo ${pr.join(' and ') || 'the primes used'} has no solution in $${big}$ (the order of $${p.b}$ divides ${p.T}, so $${p.b}^{${oth}}$ is fixed there). ` : `No value of $${oth}$ satisfies that congruence. `) +
    `So $${big} < ${p.N}$, and each value $${big} = 0, \\dots, ${p.N - 1}$ was checked exactly.`;
}
const richInline = t => rich(t).replace(/^<p>|<\/p>$/g, '');
const cfTex = (k, sym) => { k = BigInt(k); return k === 1n ? sym : k === -1n ? '-' + sym : k + '\\,' + sym; };
function sqSplitText(E) { // y^2 = G(x): even/odd x; a difference of squares bounds one class, a congruence closes the other
  const Q = E.sqs, x = DE.varTex(Q.x), y = DE.varTex(Q.y);
  const parts = Q.classes.map(c => {
    const cls = `${c.r ? 'Odd' : 'Even'} $${x}$, say $${x} = 2m${c.r ? ' + 1' : ''}$: `;
    if (c.kind === 'local') return cls + `there is no solution modulo ${c.m}, whatever $m$ is (powers modulo ${c.m} repeat, and every case was checked).`;
    const B = `${c.s === '1' ? '' : c.s + '\\cdot '}${c.b}^m`;
    return cls + `the top term is the square $(${B})^2$, so $(${y} - ${B})(${y} + ${B}) = R(m)$, where $R$ collects the other terms. If $R(m) \\ne 0$ the first factor is a nonzero integer, so $${B} \\le |${y}| + ${B} \\le |R(m)|$ (taking $${y} \\ge 0$; the sign of $${y}$ is free). But $|R(m)| \\le ${c.C}${c.K ? `\\,(2m + ${c.r})^{${c.K}}` : ''}${c.a !== '1' ? `\\cdot ${c.a}^m` : ''} < ${B}$ for $m \\ge ${c.M}$ (checked there; the ratio only decreases after). ${c.zeros.length ? `$R(m) = 0$ only for $m \\in \\{${c.zeros.join(', ')}\\}$, checked too.` : `$R(m) = 0$ ${c.C === '0' ? 'never happens' : 'has no solution $m \\ge 0$'}${c.C === '0' ? '' : ' that matters'}.`} So $m < ${c.M}$, and each such $m$ was checked exactly.`;
  });
  return parts.join(' ');
}
function oneVarText(E) { // growth: in each parity class one power of the largest base dominates from N on
  const O = E.onevar, n = DE.varTex(E.X.vars[0]);
  const poly = P => { const t = []; for (let k = P.length - 1; k >= 0; k--) { const c = BigInt(P[k]); if (!c) continue; const m = k === 0 ? '' : k === 1 ? n : `${n}^{${k}}`;
    const a = c < 0n ? -c : c; t.push((c < 0n ? '-' : t.length ? '+' : '') + (a === 1n && m ? '' : String(a)) + m); } return t.join(' ') || '0'; };
  const parts = O.classes.map(c => {
    const cls = c.r === null ? '' : `For ${c.r ? 'odd' : 'even'} $${n}$: `;
    const many = c.Pt.filter(x => x !== '0').length > 1, pt = many ? `(${poly(c.Pt)})` : poly(c.Pt);
    const lead = c.top === '1' ? `the equation is the polynomial equation $${poly(c.Pt)} = 0$, which has no root $${n} \\ge ${c.N}$` :
      c.why ? `the term $${pt}\\cdot ${c.top}^{${n}}$ has absolute value at least $${c.top}^{${n}}$ for $${n} \\ge ${c.N}$, while the other terms together are at most $${c.why.C}${c.why.K ? `\\,${n}^{${c.why.K}}` : ''}\\cdot ${c.why.b2}^{${n}} < ${c.top}^{${n}}$ there (checked at $${n} = ${c.N}$; the ratio only decreases after that)` :
      `only the term $${pt}\\cdot ${c.top}^{${n}}$ is left, which is nonzero for $${n} \\ge ${c.N}$`;
    return cls + lead + '.';
  });
  return `$${n}$ is the only unknown. ${parts.join(' ')} So every solution has $${n} < ${O.N}$, and each of those values was checked exactly.`;
}
function expoMordellText(E) {
  const mp = E.mplan, V = E.X.vars.map(DE.varTex), n = V[mp.n], y = V[mp.y];
  const al = BigInt(mp.al);
  const lines = mp.cases.map(cs => {
    const row = E.mres && E.mres.per ? E.mres.per.find(q => q.K === cs.K) : null;
    const map = mp.k === 2 ? `X = ${cfTex(cs.u, mp.A + '^m')},\\ Y = ${cfTex(BigInt(cs.u) * al, y)}` : `X = ${cfTex(BigInt(cs.u) * al, y)},\\ Y = ${cfTex(BigInt(cs.u) ** 2n, mp.A + '^m')}`;
    const kill = E.mres && E.mres.killed && E.mres.killed[cs.K];
    if (kill) return '<li>' + richInline(`$${n} = ${mp.period}m${cs.r ? ' + ' + cs.r : ''}$: no solution at all modulo ${kill}, whatever $m$ is (so the curve $Y^2 = X^3 ${BigInt(cs.K) < 0n ? '-' : '+'} ${BigInt(cs.K) < 0n ? -BigInt(cs.K) : cs.K}$ is not needed).`) + '</li>';
    return '<li>' + richInline(`$${n} = ${mp.period}m${cs.r ? ' + ' + cs.r : ''}$: $Y^2 = X^3 ${BigInt(cs.K) < 0n ? '-' : '+'} ${BigInt(cs.K) < 0n ? -BigInt(cs.K) : cs.K}$ with $${map}$. ` +
      (row ? `${row.npts} integral point${row.npts === 1 ? '' : 's'} with $Y \\ge 0$${row.hits.length ? `; ${row.hits.length} of the right shape: ${row.hits.map(h => `$(${h[0]}, ${h[1]})$`).join(', ')}` : '; none of the right shape'}.` : (E.mres && E.mres.missing && E.mres.missing.includes(cs.K) ? `Not in the table${Math.abs(Number(cs.K)) > (mtN() || 10000) ? ` (|k| > ${mtN() || 10000})` : ''}: the Sage code below finishes this case.` : ''))) + '</li>';
  });
  return rich(`Write $${n} = ${mp.period}m + r$. Then $${mp.A}^{${n}} = ${mp.A}^r\\,(${mp.A}^m)^{${mp.period === 3 ? 3 : 2}}$, and after scaling each case is a Mordell curve whose integral points are known exactly (Sage, from the Analyzer's table):`) + `<ul class="steps">${lines.join('')}</ul>`;
}
function expoVerdict() {
  const E = S.X, r = S.res; const n = expoSolutions().length;
  if (E.cat && E.cat.settles) return { b: 'complete', basis: 'cited', relies: ["Mihăilescu's theorem (Catalan's conjecture, 2002)"], t: `Infinitely many solutions: the families below and the sporadic 3² − 2³ = 1 (Mihăilescu's theorem).`, cert: '' };
  const copV = () => ({ b: n ? 'complete' : 'none', basis: E.cop.lehmer ? 'cited' : 'verified', relies: E.cop.lehmer ? ["Lehmer's theorem (1964) on Størmer's problem: a solution of $x^2 - Dy^2 = 1$ whose $y$ has only prime factors $\\le P$ is among the first $\\max(3, (P+1)/2)$ powers of the fundamental solution"] : undefined, t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: 'Proof: ' + E.cop.text });
  if (E.cop && E.cop.done && E.cop.qNote && S.ran && S.ran.d === 'Q') return copV(); // the rational answer comes from this proof, not from a congruence for integers
  if (r.local && r.local.obstruction) { const o = r.local.obstruction; return { b: 'none', t: 'No solutions.', cert: `Certificate: there is no solution modulo ${o.m}, whatever the exponents (powers modulo ${o.m} repeat with period dividing ${o.lam} once the exponent is at least ${o.pre}, and every case was checked).` }; }
  if (E.cop && E.cop.done) return copV();
  if (E.mres && E.mres.solutions) return { b: n ? 'complete' : 'none', t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: `Proof: writing $${DE.varTex(E.X.vars[E.mplan.n])} = ${E.mplan.period}m + r$ turns the equation into ${E.mplan.period} Mordell curves, whose integral points are known exactly; see How it was obtained.` };
  if (E.ln && E.ln.lebesgue && !(r.local && r.local.obstruction)) { const L = E.ln, V = E.X.vars.map(DE.varTex), f = L.lebesgue; const e = `${V[L.n]} + ${L.c}`;
    const fams = [f.plus && `$${V[L.x]} = 0,\\ ${V[L.y]} = 1$ with any $${V[L.n]} \\ge 0$`, f.minus && `$${V[L.x]} = 0,\\ ${V[L.y]} = -1$ with $${e}$ even`].filter(Boolean);
    return { b: fams.length ? 'complete' : 'none', basis: 'cited', relies: ['Lebesgue (1850): $x^2 + 1 = y^k$ with $k \\ge 2$ has no solution with $x \\ne 0$'],
      t: fams.length ? `Infinitely many solutions, exactly these: ${fams.join('; and ')}.` : 'No solutions.',
      cert: `This is $${V[L.x]}^2 + 1 = ${V[L.y]}^k$ with $k = ${e} \\ge ${L.c}$. Lebesgue (1850) proved that $x^2 + 1 = y^k$ with $k \\ge 2$ forces $x = 0$ (in $\\mathbb{Z}[i]$, $x + i$ and $x - i$ are coprime, so $x + i$ is a unit times a $k$-th power, and comparing imaginary parts leaves only $x = 0$). Then $${V[L.y]}^k = 1$: $${V[L.y]} = 1$ for every $k$, or $${V[L.y]} = -1$ for even $k$${fams.length < 2 ? ', kept where the constraints allow' : ''}.` }; }
  if (E.ln && !(r.local && r.local.obstruction)) { const L = E.ln, V = E.X.vars.map(DE.varTex); const e = L.c ? `${V[L.n]} + ${L.c}` : V[L.n];
    return { b: n ? 'complete' : 'none', basis: 'cited', relies: lnRelies(L.D), t: n ? `Complete: ${nSol(n)}.` : 'No solutions.',
      cert: `This is the Lebesgue–Nagell equation $${V[L.x]}^2 + ${L.D} = ${V[L.y]}^k$ with $k = ${e}$. For $k \\ge 3$: ${lnCreditText(L.D)}${L.c === 2 ? `. For $k = 2$, $(${V[L.y]} - ${V[L.x]})(${V[L.y]} + ${V[L.x]}) = ${L.D}$ leaves finitely many cases, all checked` : ''}. Each listed solution was checked by substitution.` }; }
  if (E.lte && !(r.local && r.local.obstruction)) { const L = E.lte, x = DE.varTex(L.x), y = DE.varTex(L.y), sg = L.e === '1' ? '+' : '-';
    return { b: 'complete', basis: 'verified', t: `Infinitely many solutions: $${x} = ${L.p}^j$, $${y} = (${L.A}^{${x}} ${sg} 1)/${L.k === '-1' ? '(-' + x + ')' : x}$ for every $j \\ge ${L.sample.some(v => v[E.X.vars.indexOf(L.x)] === '1') ? 0 : 1}$.`,
      cert: `Lifting the exponent: $${L.p}$ is an odd prime dividing $${L.A} ${sg} 1$ exactly ${L.vpA === 1 ? 'once' : L.vpA + ' times'}, so for odd $n$, $v_{${L.p}}(${L.A}^n ${sg} 1) = v_{${L.p}}(${L.A} ${sg} 1) + v_{${L.p}}(n) = ${L.vpA} + v_{${L.p}}(n)$. With $${x} = ${L.p}^j$ this is at least $j$, so $${x}$ divides $${L.A}^{${x}} ${sg} 1$ and $${y}$ is an integer. Members were checked against the constraints.` }; }
  if (E.known && !(r.local && r.local.obstruction)) return { b: n ? 'complete' : 'none', basis: 'cited', relies: [E.known.relies], t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: E.known.text };
  if (E.sqs && !(r.local && r.local.obstruction)) return { b: n ? 'complete' : 'none', basis: 'verified', t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: 'Proof: ' + sqSplitText(E) };
  if (E.onevar && !(r.local && r.local.obstruction)) return { b: n ? 'complete' : 'none', basis: 'verified', t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: 'Proof: ' + oneVarText(E) };
  if (E.pillai && E.pillai.done) return { b: n ? 'complete' : 'none', basis: 'verified', t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: 'Proof: ' + expoPillaiText(E) };
  if (E.fbound && E.fbound.done) return { b: n ? 'complete' : 'none', basis: 'verified', t: n ? `Complete: ${nSol(n)}.` : 'No solutions.', cert: 'Proof: ' + factBoundText(E) };
  if (E.stormer && !(r.local && r.local.obstruction)) { const St = E.stormer; const dd = St.d;
    return { b: n ? 'complete' : 'none', basis: 'cited', relies: ["Lehmer's theorem (1964) on Størmer's problem: a solution of $x^2 - Dy^2 = 1$ whose $y$ has only prime factors $\\le P$ is among the first $\\max(3, (P+1)/2)$ powers of the fundamental solution"], t: n ? `Complete: ${nSol(n)}.` : 'No solutions.',
      cert: `Both sides are built from the primes ${St.primes.join(', ')} only, and they differ by $${dd}$: so they are a pair $(B, B + ${dd})$ of numbers with no prime factor above $${St.primes[St.primes.length - 1]}$. Writing $B(B + ${dd}) = Dz^2$ with $D$ squarefree, $(x, y) = ${dd === '1' ? '(2B + 1, 2z)' : '(B + 1, z)'}$ solves the Pell equation $x^2 - Dy^2 = 1$, with $D > 1$ a product of these primes and $y$ built from them too. Størmer (1897) showed there are finitely many such pairs, and Lehmer (1964) that each is among the first $${St.J}$ powers of the fundamental solution. The Analyzer solved all ${St.pellCount} Pell equations and found every such pair (${St.pairs.length} of them: $B = ${St.pairs.slice(0, 30).join(', ')}${St.pairs.length > 30 ? ', \\dots' : ''}$), then matched each against the two sides${n ? '' : '; none fits'}.` }; }
  if (E.pf && !(r.local && r.local.obstruction)) { const F = E.pf, V = E.X.vars.map(DE.varTex); const [a, b, c] = [V[F.A], V[F.B], V[F.C]];
    const sqB = F.bHalf === 1 ? `$${F.b}^{${b}}$ is a square` : `$${b}$ is even (an odd $${b}$ leaves no solution modulo $${F.bWhy}$)`;
    const sqC = F.cHalf === 1 ? `$${F.c}^{${c}}$ is a square` : `$${c}$ is even (an odd $${c}$ leaves no solution modulo $${F.cWhy}$)`;
    const wv = (x, h) => h === 2 ? `${x}/2` : x;
    return { b: n ? 'complete' : 'none', basis: 'cited', relies: ["Lehmer's theorem (1964) on Størmer's problem, for the equation $c^w - b^v = 1$"], t: n ? `Complete: ${nSol(n)}.` : 'No solutions.',
      cert: `With positive exponents, ${sqC}, and ${sqB}. Put $w = ${wv(c, F.cHalf)}$, $v = ${wv(b, F.bHalf)}$: then $${F.p}^{${a}} = (${F.c}^w - ${F.b}^v)(${F.c}^w + ${F.b}^v)$. Both factors are powers of $${F.p}$, and their greatest common divisor divides $2 \\cdot ${F.b}^v$, which $${F.p}$ does not divide, so the smaller factor is $1$: $${F.c}^w - ${F.b}^v = 1$. That equation's solutions with $w, v \\ge 1$ are ${F.sub.length ? F.sub.map(q => `$(w, v) = (${q[0]}, ${q[1]})$`).join(', ') : 'none'} (Størmer's problem, solved by Lehmer's Pell method), and then $${F.p}^{${a}} = ${F.c}^w + ${F.b}^v$ fixes $${a}$.` }; }
  if (E.fsum && E.search) { const f = E.fsum; return { b: 'complete', basis: 'verified', t: `Complete: ${nSol(n)}.`, cert: `Proof: say $${f.x} \\le ${f.y}$. Since $${f.z}! > ${f.y}!$, $${f.z} \\ge ${f.y} + 1$, so $${f.z}! \\ge (${f.y} + 1)\\,${f.y}!$, while $${f.x}! + ${f.y}! \\le 2 \\cdot ${f.y}!$. Hence $${f.y} \\le 1$, so $${f.z}! = ${f.x}! + ${f.y}! = 2$ and $${f.z} = 2$; the search covered these values.` }; }
  if (E.notes && E.notes.some(x => x.id === 'factsq') && E.search) return { b: 'complete', basis: 'cited', relies: ["Bertrand's postulate (a prime between n/2 and n)"], t: `Complete: ${nSol(n)}.`, cert: 'For $n \\ge 2$ a prime $p$ with $n/2 < p \\le n$ divides $n!$ exactly once, so $n!$ is not a square; the solutions with $n \\le 1$ are listed.' };
  if (E.fam) return { b: 'complete', basis: 'verified', t: 'Infinitely many solutions: ' + xFamilyText(E), cert: '' };
  if (r.solving) return { b: '', t: 'Solving exactly…', cert: '' };
  if (r.searching) return { b: '', t: 'Searching…', cert: '' };
  const s = E.search;
  if (s) { const cover = expoCover(s); return { b: 'partial', t: n ? `${nSol(n)} found${s.stopped === 'many' ? ' (there may be infinitely many)' : ''}; completeness not established.` : `No solutions found (exponents up to ${s.H}).`, cert: cover + (r.local ? ` No obstruction modulo ${r.local.checked.slice(0, 12).join(', ')}${r.local.checked.length > 12 ? ', …' : ''}.` : '') }; }
  return { b: '', t: 'Analyzing…', cert: '' };
}
function expoCover(s) {
  const V = S.X.X.vars; const ex = s.expIdx.map(i => '$' + DE.varTex(V[i]) + '$'), q = s.polyIdx.map(i => '$' + DE.varTex(V[i]) + '$');
  const free = q.slice(0, -1);
  return `Searched every ${ex.join(', ')} up to ${s.H}${free.length ? `, with ${free.join(', ')} up to ${s.box} in absolute value` : ''}${q.length ? `, solving exactly for ${q[q.length - 1]}` : ''}.`;
}
function renderExpo() {
  const E = S.X, X = E.X, r = S.res, v = verdict(), V = X.vars.map(DE.varTex);
  const evs = X.vars.filter((_, i) => X.ev[i]).map(DE.varTex), others = X.vars.filter((_, i) => !X.ev[i]).map(DE.varTex);
  const cons = Object.entries(userCons()).filter(([k, on]) => on).map(([k]) => CONS.find(c => c.k === k).l.toLowerCase());
  const same = squash(X.tex) === squash(X.src[0]) && !X.steps.length;
  const overQ = !!(S.ran && S.ran.d === 'Q' && E.cop && E.cop.done && E.cop.qNote); // the coprime-factors proof covers rational values of the variable
  $('#answer').classList.remove('off');
  $('#problem').innerHTML = problemHtml({ dom: overQ ? 'Rational solutions of' : 'Integer solutions of', eqTex: X.src[0], unknowns: tex(V.join(', ')), domain: overQ ? `rationals ${tex('\\mathbb{Q}')}, with ${tex(evs.join(', '))} ${evs.length === 1 ? 'a nonnegative integer' : 'nonnegative integers'}` : `integers ${tex('\\mathbb{Z}')}, with ${tex(evs.join(', ') + ' \\ge 0')}`, cons: cons.length ? mathText(cons.join(', ')) : 'none',
    kind: E.notes.length ? mathText(E.notes[0].title) : E.fact ? 'factorial Diophantine equation' : 'exponential Diophantine equation' });
  $('#answerHead').innerHTML = secHead(1, 'Answer', 'eq');
  $('#vhead').innerHTML = headHtml(v);
  $('#general').innerHTML = E.cat ? E.cat.lines.map(paramLine).join('') + (E.cat.settles ? '' : '<p class="note">With these constraints the Analyzer does not filter the families; the description is for the stated domain.</p>') : '';
  $('#rests').innerHTML = restsHtml(v);
  const card = (title, b, label, body, refs) => `<div class="card"><h4>${mathText(title)} ${badge(b, label)}</h4>${body}${(refs || []).length ? `<ul class="refs">${refs.map(refItem).join('')}</ul>` : ''}</div>`;
  const stat = { complete: ['complete', 'algorithm exists'], theorem: ['complete', 'settled'], finite: ['finite', 'finitely many'], partial: ['partial', 'partial theory'], open: ['open', 'open'] };
  $('#classes').innerHTML = secHead('', 'About this kind of equation', 'cls', 'classes') + `<p class="clsnote">Background on the family. What is known about your equation itself is under Answer.</p>` +
    (E.fact ? card('Factorial Diophantine equation', 'partial', 'no general method', `<p>Some variables occur in factorials (they range over ${tex('n \\ge 0')}). No general method is known. The Analyzer tries: congruences, using that ${tex('m \\mid n!')} once ${tex('n')} reaches the least ${tex('N')} with ${tex('m \\mid N!')}, so the factorial terms vanish modulo ${tex('m')} and, if the rest has no root modulo ${tex('m')}, ${tex('n < N')}; a growth argument for ${tex('x! + y! = z!')}; and a bounded search, solving exactly for the remaining variable.</p>`, ['dabrowski96']) :
    card('Exponential Diophantine equation', 'partial', 'no general method', `<p>Some variables are exponents. No algorithm is known that solves every exponential Diophantine equation; families are settled by special methods. The Analyzer tries: congruences over a full period of the exponents; for a square or cube equal to ${tex('c \\cdot A^n + d')}, the reduction of ${tex('n')} modulo 3 or 2 to Mordell curves; a modular sieve for two-term equations ${tex('c_1A^x + c_2B^y = c')}; Mihăilescu's theorem for Catalan's equation; and a bounded search.</p>`, ['bugeaudexp'])) +
    E.notes.map(nt => card(nt.title, (stat[nt.status] || stat.partial)[0], (stat[nt.status] || stat.partial)[1], `<p>${proseHtml(nt.text)}</p>`, nt.refs)).join('');
  const items = [];
  if (r.local && r.local.obstruction) { const o = r.local.obstruction; items.push(card('Local obstruction', 'none', 'certificate', `<p>No solution modulo ${o.m}. Modulo ${o.m}, each power repeats with period dividing ${o.lam} once its exponent is at least ${o.pre}, so finitely many cases cover every exponent; none of them works.</p>`)); }
  else if (r.local) items.push(expoSettled() ? `<details class="card fold"><summary><h4>Congruences</h4><span class="note">not needed here; expand for the local checks</span></summary><p>Solvable modulo ${r.local.checked.join(', ')}.</p></details>` : card('Congruences', '', '', `<p>Solvable modulo ${r.local.checked.join(', ')} (${E.fact ? 'every factorial value checked up to where it vanishes modulo m' : 'every exponent checked over a full period'}). No obstruction from these moduli.</p>`));
  else items.push(card('Congruences', '', '', '<p class="note">Checking small moduli…</p>'));
  if (E.mplan) items.push(card('Reduction to Mordell curves', E.mres && E.mres.solutions ? 'complete' : 'partial', E.mres && E.mres.solutions ? 'proof' : MT ? 'incomplete' : 'loading table', expoMordellText(E), ['gpz', 'bennettghad']));
  if (E.pillai && E.pillai.done) items.push(card('Modular sieve', 'complete', 'proof', rich(expoPillaiText(E))));
  if (E.fbound && E.fbound.done) items.push(card('Factorials vanish modulo ' + E.fbound.m, 'complete', 'proof', rich(factBoundText(E))));
  else if (E.fbound && !E.fbound.done) items.push(card('Factorial bound', 'partial', 'no proof', `<p>${esc('Not available: ' + E.fbound.why + '.')}</p>`));
  else if (E.pillai && !E.pillai.done) items.push(card('Modular sieve', 'partial', 'no proof yet', `<p>${E.pillai.fail ? esc('Not applicable: ' + E.pillai.fail + '.') : 'The sieve found no combination of moduli that closes within the time limit. Linear forms in logarithms (Baker) bound the exponents in principle; the search below looks for solutions.'}</p>`));
  if (r.jobError) items.push(`<div class="card"><p class="msg bad">${esc(r.jobError)}</p></div>`);
  const sols = expoSolutions(), n = sols.length, settledV = settledB(v.b);
  const kind = X.hasFact ? (evs.length === 1 ? 'occurs in a factorial or an exponent, so it ranges' : 'occur in factorials or exponents, so they range') : evs.length === 1 ? 'is an exponent, so it ranges' : 'are exponents, so they range';
  const read = { title: 'Read the equation', body: `<ul class="steps">${same ? '' : `<li>Normal form: ${tex(X.tex)}</li>`}<li>${tex(evs.join(', '))} ${kind} over the nonnegative integers${others.length ? `; ${tex(others.join(', '))} over the ${overQ ? 'rationals' : 'integers'}` : ''}.</li>${X.steps.map(st => `<li>${esc(st)}</li>`).join('')}</ul><div class="facts"><span>${X.hasFact ? 'factorial' : 'exponent'} variables <b>${esc(X.vars.filter((_, i) => X.ev[i]).join(', '))}</b></span><span>terms <b>${X.terms.length}</b></span></div>` };
  const names = E.notes.map(nt => mathText(nt.title));
  const kindSt = { title: 'Recognized the kind', body: `<p>${names.length ? names.slice(0, 4).join('; ') + '. ' : ''}${E.fact ? 'Variables in factorials' : 'Variables in exponents'}: no general method exists, so the Analyzer tries the special ones. What is known in general is under About this kind of equation.</p>` };
  const cards = items.map(cardToStep);
  const argStep = v.cert && settledV && !cards.some(c => !c.unused && c.out === 'proof') ? [{ title: settledV ? 'The argument' : 'Where this stands', out: settledV ? (v.basis === 'cited' ? 'cited proof' : 'proof') : '', body: rich(v.cert) }] : [];
  const steps = [read, kindSt, ...argStep, ...cards.filter(c => !c.unused)], unused = cards.filter(c => c.unused);
  if (r.searching) steps.push({ title: 'Searching for solutions', out: 'running', body: '<p class="note">A bounded search is under way.</p>' });
  else if (E.search) { const k = sols.filter(x => x.src.has('search')).length; steps.push({ title: 'Searched for solutions', out: k ? 'found ' + k : 'found nothing', body: `<p>${richInline(expoCover(E.search))}${E.search.families.length ? ` For some exponents every value of the last variable works, e.g. at (${esc(E.search.families[0].map((z, i) => z === null ? X.vars[i] : X.vars[i] + ' = ' + z).join(', '))}).` : ''}</p>` }); }
  else if (settledV) unused.push({ title: 'Search', why: 'not needed: the answer is proven.' });
  if (n) steps.push({ title: n === 1 ? 'Verified the solution' : 'Verified every solution', out: `${n} of ${n}`, body: `<p>Exact substitution into the equation as typed${cons.length ? ', with the constraints' : ''}.</p>` });
  setHtml($('#checks'), howHtml(steps, unused));
  SOL_SRC = new Set(sols.map(x => [...x.src].sort().join('+'))).size > 1;
  const lead = E.cat && E.cat.settles ? 'Here are some from each family; the general solution above gives them all.' : '';
  $('#solutions').innerHTML = n ? `<h3 class="sub">Solutions ${tex('(' + V.join(', ') + ')')}</h3>${lead ? `<div class="note rich">${rich(lead)}</div>` : ''}<div class="sols">${sols.slice(0, 160).map(solChip).join('')}</div>${n > 160 ? `<p class="note">…and ${n - 160} more.</p>` : ''}${rejectedNote()}` : r.searching ? '<p class="note">Searching…</p>' : '';
  renderOffers(); expoElsewhere(); $('#claude').innerHTML = ''; renderKeep(); renderContribute();
}
function expoElsewhere() { const c = S.code, el = $('#elsewhere'); if (!c) { el.innerHTML = ''; return; } setHtml(el, codeOffer(null, c, true)); }

/* ---------------- compute elsewhere ---------------- */
// SageMathCell, spoken to the way its own embedded cells do. Its one-shot /service endpoint sends no CORS header, so a
// page on another site can post to it but never read the answer (Alon's first live try, 2026-12-09). POST /kernel
// (which does allow other sites) starts a kernel; one SockJS websocket then carries Jupyter messages, each prefixed
// "<kernel id>/channels,". Resolves { success, stdout, stderr }; rejects when the server cannot be reached
// (err.name === 'AbortError' when it ran out of time). On click only, one computation at a time.
// SageMathCell answers from several machines, and the websocket does not always land on the one that holds the new
// kernel: then nothing at all comes back (measured 2026-12-09: about 4 tries in 10, and Alon's second live try waited
// three minutes for nothing). A live connection greets within a quarter second, so a try that stays silent for
// 2.5 seconds is dropped and a fresh kernel is tried, up to 8 times; a run that has begun is never repeated.
const SAGECELL = 'https://sagecell.sagemath.org/';
async function sageCell(code, ms = 180000) {
  let last = null;
  for (let attempt = 0; attempt < 8; attempt++) {
    try { return await sageCellOnce(code, ms); } catch (err) { last = err; if (!err || !err.silent) throw err; }
  }
  throw last;
}
function sageCellOnce(code, ms) {
  return new Promise((resolve, reject) => {
    let ws = null, over = false, opened = false, heard = false, out = '', errText = '', failed = false, timer = null;
    const end = (f, v) => { if (over) return; over = true; clearTimeout(timer); try { if (ws) ws.close(); } catch (_) {} f(v); };
    const wait = (t, err) => { clearTimeout(timer); timer = setTimeout(() => end(reject, err), t); };
    const silent = () => Object.assign(new Error('no answer from the kernel'), { silent: true }), late = () => Object.assign(new Error('timed out'), { name: 'AbortError' });
    const stopped = 'SageMathCell stopped before the computation finished (it may have hit its time limit).';
    const word = n => Array.from(crypto.getRandomValues(new Uint8Array(n)), b => 'abcdefghijklmnopqrstuvwxyz012345'[b & 31]).join('');
    wait(15000, new Error('no kernel'));
    fetch(SAGECELL + 'kernel', { method: 'POST', body: new URLSearchParams({ accepted_tos: 'true' }) }).then(r => r.json()).then(k => {
      if (over) return; if (!k || !k.id) throw new Error('no kernel');
      const id = 'run-' + word(8), pre = k.id + '/channels,';
      ws = new WebSocket(SAGECELL.replace(/^http/, 'ws') + 'sockjs/' + (100 + Math.floor(Math.random() * 900)) + '/' + word(8) + '/websocket');
      wait(8000, silent());
      ws.onerror = () => end(reject, opened ? silent() : new Error('websocket'));
      ws.onclose = () => { if (!heard) end(reject, opened ? silent() : new Error('websocket')); else end(resolve, { success: false, stdout: out, stderr: errText + (errText && !errText.endsWith('\n') ? '\n' : '') + stopped }); };
      ws.onmessage = e => {
        const d = String(e.data);
        if (d === 'o') { // SockJS: the connection is open
          opened = true; wait(2500, silent());
          ws.send(JSON.stringify([pre + JSON.stringify({ header: { msg_id: id, username: '', session: word(8), msg_type: 'execute_request', version: '5.0' }, parent_header: {}, metadata: {}, channel: 'shell', content: { code, silent: false, store_history: false, user_expressions: {}, allow_stdin: false } })]));
          return;
        }
        if (d[0] !== 'a') return; // 'h' is a heartbeat, 'c' a close notice (onclose follows)
        let frames; try { frames = JSON.parse(d.slice(1)); } catch (_) { return; }
        if (!heard) { heard = true; wait(ms, late()); } // the kernel is there: from here on only the time limit ends the wait
        for (const f of frames) {
          let m; try { m = JSON.parse(String(f).slice(String(f).indexOf(',') + 1)); } catch (_) { continue; }
          const t = m && m.header && m.header.msg_type, c = (m && m.content) || {};
          if (!t || !m.parent_header || m.parent_header.msg_id !== id) continue;
          if (t === 'stream') { if (c.name === 'stdout') out += c.text || ''; else errText += c.text || ''; }
          else if (t === 'error') { failed = true; errText += (errText && !errText.endsWith('\n') ? '\n' : '') + (c.ename || 'Error') + ': ' + (c.evalue || '') + '\n'; }
          else if (t === 'execute_reply' && c.status && c.status !== 'ok') failed = true;
          else if (t === 'status' && c.execution_state === 'idle') end(resolve, { success: !failed, stdout: out, stderr: errText });
          else if (t === 'status' && c.execution_state === 'dead') end(resolve, { success: false, stdout: out, stderr: errText + stopped });
        }
      };
    }).catch(err => end(reject, err));
  });
}
// What to say when SageMathCell could not be reached. On claude.ai the artifact's sandbox blocks every outside connection.
function sageUnreachable(err) {
  if (err && err.name === 'AbortError') return 'Sage was still computing after three minutes, so the Analyzer stopped waiting.';
  if (err && err.silent) return 'SageMathCell accepted the connection but did not start the computation, eight times in a row; it may be overloaded. Try again in a moment.';
  const h = location.hostname;
  return /(^|\.)affinemess\.com$/.test(h) || h === 'localhost' || h === '127.0.0.1' ? 'Could not reach SageMathCell (the server may be down, or your network blocks it).' : 'This copy of the Analyzer runs inside claude.ai, which does not let it connect to SageMathCell; Run in Sage works on affinemess.com.';
}
function sagecellUrl(code) { return 'https://sagecell.sagemath.org/?lang=sage&c=' + encodeURIComponent(code); }
function certDoneHtml(c) {
  const n = Array.isArray(c.values) ? c.values.length : 0;
  return `<div class="certdone" id="certDone"><div>${badge('complete', 'certified')} <b>Complete list certified${c.created ? ' on ' + esc(c.created) : ''}.</b></div><div class="note">${c.by === 'PARI' ? "PARI's" : "Sage's"} output lists ${n} integer solution${n === 1 ? '' : 's'}. The Analyzer re-checked each by exact substitution, and the list includes every solution the Analyzer had found, so the answer now reads Settled.</div></div>`;
}
// the code behind an offer: folded, since the offer says what it does; Copy reads it folded or not
const codeFold = (id, name, code) => `<details class="codefold" data-fold="${id}"><summary>Show the ${name} code</summary><pre id="${id}">${esc(code)}</pre></details>`;
function codeBlock(id, title, code, extra, what) { return code ? `<div class="tool"><span class="am-label">${esc(title)}</span><div class="btns">${extra || ''}<button class="am-btn" data-copy="${id}">Copy the code</button></div>${what ? `<p class="note">${what}</p>` : ''}${codeFold(id, title.replace(/ \(.*$/, ''), code)}</div>` : ''; }
/* The code offer (Alon, 2026-12-10): never a bare "compute elsewhere". The title says what running the code is for
   (to confirm the answer, to settle it, or to look further), "You get" is what the code computes for this equation
   (the engine's `about`), "Why" is the reason it is offered in this state. Each tool then has its actions in view
   and its code folded. */
function codeOffer(P, c, noCert) {
  const v = verdict() || {}, settled = settledB(v.b);
  const canCert = !noCert && !settled && S.domain === 'Z' && (/SOLUTIONS/.test(c.sage || '') || /SOLUTIONS/.test(c.gp || ''));
  const cong = !!S.cong && !S.X;
  const title = settled ? 'Run code that confirms this answer independently' : canCert ? 'Run code that can settle this equation' : cong ? 'Run code that computes the rank of the curve' : 'Run code that searches further';
  const why = settled ? 'The answer above was computed by the Analyzer. Sage, PARI/GP, Magma and SymPy are separate implementations: when they agree, that is a second, independent check.'
    : canCert ? 'A complete method exists for this equation in these systems, but the Analyzer did not finish it on its own here. Run it, and the Analyzer checks the output: each solution by exact substitution, and when the code proves its list complete the answer becomes Settled.'
    : cong ? 'The rank decides the question, and Sage and Magma compute it with methods the Analyzer does not have in the browser.'
    : 'The Analyzer searched only as far as its time limit allows in a browser. The same search can run as long as you like on your own machine, and these systems have stronger methods for some equations.';
  const pyBtn = PY.state === 'ready' ? '<button class="am-btn" id="runPy">Run SymPy here</button>' : PY.state === 'loading' ? '<span class="note">Loading Python…</span>' : PY.state === 'failed' ? `<span class="note">Python could not load here${PY.err ? ': ' + esc(PY.err) : ''}.</span>` : '<button class="am-btn" id="loadPy">Load Python (≈15 MB)</button>';
  return offer({ x: 'elsewhere', title, get: c.about || 'Code for Sage, PARI/GP, Magma and SymPy that works on this equation and prints what it finds, step by step.', why,
    body: `${sageBlock(P, c.sage, noCert)}${gpBlock(P, c.gp)}
    ${codeBlock('codeMagma', 'Magma', c.magma, `<a class="am-btn" href="http://magma.maths.usyd.edu.au/calc/" target="_blank" rel="noopener">Open the Magma calculator &#8599;</a>`, 'Copy the code and paste it into the online Magma calculator (free, with a time limit).')}
    ${codeBlock('codePy', 'SymPy (runs in your browser)', c.sympy, pyBtn, 'Python with SymPy, on your own device; nothing is sent anywhere.')}<pre id="pyOut" hidden></pre>` });
}
function renderElsewhere() {
  if (S.X) { expoElsewhere(); return; }
  const P = S.P, el = $('#elsewhere'); if (!P || !P.ok || !S.code) { el.innerHTML = ''; return; }
  setHtml(el, codeOffer(P, S.code));
}
document.addEventListener('click', async e => {
  const cp = e.target.closest('[data-copy]'); if (cp) { const t = $('#' + cp.dataset.copy); try { await navigator.clipboard.writeText(t.textContent); const was = cp.textContent; cp.textContent = 'Copied'; setTimeout(() => { cp.textContent = was; }, 1200); } catch (_) { cp.textContent = 'Select & copy'; } return; }
  if (e.target.id === 'loadPy') { loadPython(); return; }
  if (e.target.id === 'moreSearch') { keepSearching(); return; }
  if (e.target.id === 'cardBtn') { downloadCard(); return; }
  if (e.target.id === 'toggleTrivial') { S.showTrivial = !S.showTrivial; renderSolutions(); renderVerdict(); $('#toggleTrivial')?.focus({ preventScroll: true }); return; }
  if (e.target.id === 'certify') { certifyFromSage(); return; }
  if (e.target.id === 'runSage') { runInSage(); return; }
  if (e.target.id === 'runSagePlain') { runSagePlain(); return; }
  if (e.target.id === 'runCnSage') { runCnSage(); return; }
  if (e.target.id === 'runGp') { runGp(); return; }
  if (e.target.id === 'runPy') { const out = $('#pyOut'); out.hidden = false; out.textContent = 'Running…'; try { out.textContent = await py(S.code.sympy, 60000) || '(no output)'; } catch (err) { out.textContent = String(err.message); } }
});

async function runCnSage() { // the congruent number card: rank and a triangle from SageMathCell, triangle rechecked exactly
  const I = S.cong; if (!I || (I.sage && I.sage.state === 'running')) return; const runId = S.runId;
  const fail = msg => { I.sage = { state: 'error', msg }; };
  I.sage = { state: 'running' }; renderAll();
  try {
    const j = await sageCell(cnSageCode(I)); if (runId !== S.runId || S.cong !== I) return;
    const out = String(j.stdout || ''), rk = out.match(/^RANK (\d+) (proven|lfunction)/m), rb = out.match(/^RANK_BOUNDS (\d+) (\d+)/m), tr = out.match(/^TRIANGLE (\S+) (\S+) (\S+)/m);
    if (!j.success && !rk) fail('Sage reported an error: ' + String((j.stderr || j.stdout || '').split('\n').filter(Boolean).slice(-1)[0] || 'unknown').slice(0, 200));
    else if (!rk && rb) fail(`Sage could not prove the rank: mwrank's descent was inconclusive and the L-function did not settle it either. It shows only ${rb[1]} ≤ rank ≤ ${rb[2]}.`);
    else if (!rk) fail('Sage ran, but did not report the rank (it may have hit its time limit).');
    else {
      I.sage = { state: 'done', rank: Number(rk[1]), how: rk[2] };
      const q = x => { const [a, b = '1'] = x.split('/'); return cnRed([BigInt(a), BigInt(b)]); };
      if (tr) { let t = null; try { t = { a: q(tr[1]), b: q(tr[2]), c: q(tr[3]), how: 'Sage' }; } catch (e) { t = null; }
        const ok = t && cnCheck(t, [I.m, 1n]) && cnScale(t, I);
        if (ok) { if (!I.tri) { I.tri = ok; I.verdict = 'congruent'; } } else I.sage.bad = true; }
      else if (I.sage.rank === 0 && !I.tri) I.verdict = 'not-sage'; // both ways of computing the rank are proofs
    }
  } catch (err) { if (runId !== S.runId) return; fail(sageUnreachable(err) + ' Open in SageMathCell, under What you can do next, still works.'); }
  allSolutions.memo = null; renderAll(); plotFit();
}
function sageBlock(P, code, noCert) { // Sage code with all its actions in one row, each explained in a line under it
  const certify = !noCert && /SOLUTIONS/.test(code) && S.domain === 'Z', done = certify && certFor(P);
  const R = !certify && S.sageRun && S.sageRun.code === code ? S.sageRun : null;
  const run = done ? '' : `<button class="am-btn" id="${certify ? 'runSage' : 'runSagePlain'}"${R && R.state === 'running' ? ' disabled' : ''}>Run in Sage</button>`;
  const msg = certify ? '<span class="msg" id="certMsg"></span>' : R ? `<span class="msg${R.state === 'error' ? ' bad' : ''}">${esc(R.state === 'running' ? 'Running in SageMathCell (this can take a minute)…' : R.state === 'error' ? R.msg : 'Output from SageMathCell:')}</span>` : '';
  const what = [
    run && `<li><b>Run in Sage</b> sends the code to the public SageMathCell server (sagecell.sagemath.org), only when you click, and ${certify ? 'checks the solutions Sage prints: each is verified by exact substitution, and since this code proves its list complete, the answer becomes Settled.' : 'shows its output here.'}</li>`,
    `<li><b>Open in SageMathCell</b> opens the code there in a new tab, to read, edit or run it (press <em>Evaluate</em>).</li>`,
    `<li><b>Copy the code</b> to run it in your own Sage.</li>`].filter(Boolean).join('');
  const paste = certify && !done ? `<details class="pastecheck"><summary>Ran it elsewhere? Paste Sage's output for the Analyzer to check</summary><p class="note">Paste the lines that start with <code>SOLUTIONS</code> and <code>PROBLEM</code>. The Analyzer verifies every solution by exact substitution and, if the output was made for this exact problem, certifies the list as complete.</p><textarea class="am-input" id="sageOut" placeholder="SOLUTIONS [(...), ...]" style="font-family:var(--mono);font-size:13px;min-height:60px"></textarea><div class="row"><button class="am-btn" id="certify">Check pasted output</button></div></details>` : '';
  if (!code) return '';
  return `<div class="tool"><span class="am-label">Sage</span>${done ? certDoneHtml(done) : ''}
    <div class="btns sageacts">${run}<a class="am-btn" href="${esc(sagecellUrl(code))}" target="_blank" rel="noopener">Open in SageMathCell &#8599;</a><button class="am-btn" data-copy="codeSage">Copy the code</button>${msg}</div>
    <ul class="note actlist">${what}</ul>${R && R.out ? `<pre id="sagePlainOut">${esc(R.out)}</pre>` : ''}${paste}${codeFold('codeSage', 'Sage', code)}</div>`;
}
function gpBlock(P, code) { // PARI/GP code that runs in the Analyzer's own PARI (WebAssembly)
  if (!code) return '';
  const certify = !!P && /SOLUTIONS/.test(code) && S.domain === 'Z', R = S.gpRun && S.gpRun.code === code ? S.gpRun : null;
  const run = PARI_BASE ? `<button class="am-btn" id="runGp"${R && R.state === 'running' ? ' disabled' : ''}>Run PARI here</button>` : '';
  const msg = R ? `<span class="msg${R.bad ? ' bad' : ''}" id="gpMsg">${esc(R.msg || '')}</span>` : '';
  const what = [
    run && `<li><b>Run PARI here</b> loads PARI/GP (about 2.5 MB, once) and runs the code on your own device; nothing is sent anywhere. ${certify ? 'When the code proves its list complete, the Analyzer verifies each solution by exact substitution and the answer becomes Settled.' : 'Its output appears here.'}</li>`,
    `<li>The functions whose names start with <code>am_</code> come from the Analyzer's GP library <a href="https://affinemess.com/tools/diophantine-analyzer/pari/am.gp" target="_blank" rel="noopener">am.gp</a>: to run this code in your own gp, read that file first (<code>\\r am.gp</code>).</li>`].filter(Boolean).join('');
  return `<div class="tool"><span class="am-label">PARI/GP${PARI_BASE ? ' (runs in your browser)' : ''}</span>
    <div class="btns sageacts">${run}<button class="am-btn" data-copy="codeGp">Copy the code</button>${msg}</div>
    <ul class="note actlist">${what}</ul>${R && R.out ? `<pre id="gpOut">${esc(R.out)}</pre>` : ''}${codeFold('codeGp', 'PARI/GP', code)}</div>`;
}
async function runGp() { // run the PARI/GP code in the Analyzer's PARI worker; a SOLUTIONS line is checked and may certify the list
  const code = S.code && S.code.gp; if (!code || (S.gpRun && S.gpRun.code === code && S.gpRun.state === 'running')) return; const runId = S.runId;
  const R = S.gpRun = { code, state: 'running', msg: PARI.state === 'ready' ? 'Running PARI…' : 'Loading PARI/GP (about 2.5 MB), then running…' }; renderElsewhere();
  try {
    const res = await pari(code, 120000), out = res.text; R.out = out.trim(); R.state = 'done'; R.msg = 'Output from PARI/GP:';
    if (runId !== S.runId) return;
    if (res.error || !R.out) Object.assign(R, { bad: true, msg: 'PARI reported an error; its output is below.' });
    else if (/^SOLUTIONS/m.test(out) && S.P && S.P.ok && S.domain === 'Z') { const [msg, bad] = await certifyFromPari(out, code); Object.assign(R, { msg, bad }); renderAll(); plotFit(); return; }
  } catch (err) { Object.assign(R, { state: 'error', bad: true, msg: err.message === 'timeout' ? 'PARI did not finish within 2 minutes and was stopped.' : 'PARI could not run here (' + String(err.message).slice(0, 160) + ').' }); }
  if (runId === S.runId && S.gpRun === R) renderElsewhere();
}
async function certifyFromPari(txt, code) { // as certifyFromSage, for output the Analyzer's own PARI just produced; returns [message, bad]
  const P = S.P, n = P.vars.length; const at = txt.indexOf('SOLUTIONS');
  const body0 = txt.slice(at + 9).split('\n')[0].replace(/\[\s*\[/g, '[(').replace(/\]\s*,\s*\[/g, '), (').replace(/\]\s*\]/g, ')]');
  const tuples = [...body0.matchAll(/\(([^()]*)\)/g)].map(m => m[1].split(',').map(x => x.trim()).filter(Boolean)).filter(t => t.length === n && t.every(x => /^-?\d+$/.test(x)));
  if (!/SOLUTIONS\s*\[\s*\]/.test(txt) && !tuples.length) return ['Could not read any solutions in that output.', true];
  const bad = tuples.filter(t => !DE.verify(Object.assign({}, P, { constraints: {} }), rationalTuple(t)).ok);
  if (bad.length) return [`(${bad[0].join(', ')}) is not a solution, so this output was not used.`, true];
  const set = new Set(tuples.map(t => t.join(',')));
  const missing = allSolutions().filter(s => !set.has(s.vals.join(',')));
  const key = problemKey(P, code), pk = (txt.match(/^PROBLEM ([a-z0-9]+)/m) || [])[1];
  if (missing.length || pk !== key) { // no completeness claim (or a list that misses a known solution): its solutions are kept, nothing more
    S.sessionSols = (S.sessionSols || []).concat(tuples.map(t => ({ eqKey: DE.eqKey(P), values: t }))); allSolutions.memo = null;
    return [missing.length ? `PARI's list misses (${missing[0].vals.join(', ')}), a verified solution, so it is not complete; nothing was certified.` : `PARI could not prove its list complete (see its output below). ${tuples.length ? `The ${tuples.length} solution${tuples.length === 1 ? '' : 's'} it found ${tuples.length === 1 ? 'was' : 'were'} verified by substitution.` : ''}`, true];
  }
  const cons = Object.keys(P.constraints || {}).filter(k => P.constraints[k]);
  const entry = { kind: 'certificate', eqKey: DE.eqKey(P), problemKey: key, complete: true, constraints: cons, eqTex: P.src.join(',\\ '), domain: 'Z', values: tuples, status: 'verified', by: 'PARI', source: 'PARI/GP, run in the browser (the Analyzer\'s generated code for this exact problem)', text: `${today()}: PARI/GP certified the complete list of ${tuples.length} integer solution${tuples.length === 1 ? '' : 's'}${cons.length ? ' (constraints: ' + cons.join(', ') + ')' : ''}; each re-verified by exact substitution.` };
  S.sessionCerts = (S.sessionCerts || []).concat([Object.assign({ created: today() }, entry)]);
  try { const r = (db || !IN_CLAUDE) ? await addKB(entry) : null; return [IN_CLAUDE ? 'Certified and ' + savedWord(r) + '.' : 'Certified for this visit. PARI\'s output:', false]; } catch (err) { return ['Certified for this session; not logged: ' + err.message, true]; }
}
async function runSagePlain() {
  const code = S.code && S.code.sage; if (!code || (S.sageRun && S.sageRun.code === code && S.sageRun.state === 'running')) return; const runId = S.runId;
  const R = S.sageRun = { code, state: 'running' }; renderElsewhere();
  try {
    const j = await sageCell(code);
    R.out = String(j.stdout || '') + (j.success ? '' : String(j.stderr || ''));
    if (j.success) R.state = 'done'; else Object.assign(R, { state: 'error', msg: 'Sage reported an error; its output is below.' });
  } catch (err) { Object.assign(R, { state: 'error', msg: sageUnreachable(err) + ' Open in SageMathCell still works.' }); }
  if (runId === S.runId && S.sageRun === R) renderElsewhere();
}
async function runInSage() { // SageMathCell's stateless service: POST the code, read stdout (on click only)
  const msg = $('#certMsg'), btn = $('#runSage'); const say = (t, bad) => { msg.textContent = t; msg.className = 'msg' + (bad ? ' bad' : ''); };
  const code = S.code && S.code.sage; if (!code) return; const runId = S.runId;
  btn.disabled = true; say('Running in SageMathCell (this can take a minute)…');
  try {
    const j = await sageCell(code); if (runId !== S.runId) return;
    if (!j.success) { say('Sage reported an error: ' + String((j.stderr || j.stdout || '').split('\n').filter(Boolean).slice(-1)[0] || 'unknown').slice(0, 200), true); btn.disabled = false; return; }
    const out = String(j.stdout || ''); const line = out.split('\n').find(l => l.startsWith('SOLUTIONS'));
    if (!line) { say('Sage ran, but printed no SOLUTIONS line (it may have hit its time limit).', true); btn.disabled = false; return; }
    const pl = out.split('\n').find(l => l.startsWith('PROBLEM')); $('#sageOut').value = line + (pl ? '\n' + pl : ''); await certifyFromSage();
  } catch (err) { if (runId !== S.runId) return; say(sageUnreachable(err) + ' Open in SageMathCell still works: run the code there and paste its SOLUTIONS line.', true); }
  const b2 = $('#runSage'); if (b2) b2.disabled = false;
}
async function certifyFromSage() {
  const P = S.P, msg = $('#certMsg'), txt = $('#sageOut').value; const say = (t, bad) => { msg.textContent = t; msg.className = 'msg' + (bad ? ' bad' : ''); };
  const at = txt.indexOf('SOLUTIONS'); if (at < 0) { say('Paste the line that starts with SOLUTIONS.', true); return; }
  const n = P.vars.length; const body0 = txt.slice(at + 9).replace(/\[\s*\[/g, '[(').replace(/\]\s*,\s*\[/g, '), (').replace(/\]\s*\]/g, ')]'); const tuples = [...body0.matchAll(/\(([^()]*)\)/g)].map(m => m[1].split(',').map(x => x.trim()).filter(Boolean)).filter(t => t.length === n && t.every(x => /^-?\d+$/.test(x)));
  if (!/SOLUTIONS\s*\[\s*\]/.test(txt) && !tuples.length) { say('Could not read any solutions in that output.', true); return; }
  const bad = tuples.filter(t => !DE.verify(Object.assign({}, P, { constraints: {} }), rationalTuple(t)).ok);
  if (bad.length) { say(`(${bad[0].join(', ')}) is not a solution: this output is for a different equation.`, true); return; }
  const set = new Set(tuples.map(t => t.join(',')));
  const missing = allSolutions().filter(s => !set.has(s.vals.join(',')));
  if (missing.length) { say(`The pasted list misses (${missing[0].vals.join(', ')}), which is a verified solution, so it cannot be the complete list for this equation.`, true); return; }
  const key = problemKey(P, S.code && S.code.sage), pk = (txt.match(/PROBLEM ([a-z0-9]+)/) || [])[1];
  if (pk !== key) { // a list that does not name this exact problem: its solutions are checked, but it proves nothing about completeness
    S.sessionSols = (S.sessionSols || []).concat(tuples.map(t => ({ eqKey: DE.eqKey(P), values: t })));
    allSolutions.memo = null; renderAll(); plotFit();
    const m2 = $('#certMsg'); if (m2) { m2.textContent = `All ${tuples.length} listed solution${tuples.length === 1 ? '' : 's'} verified by substitution, but ${pk ? 'this output was produced for a different problem (the equation, domain, constraints or code differ)' : 'the output has no PROBLEM line naming this problem'}, so it does not show the list is complete. Run the code shown here and paste both the SOLUTIONS and PROBLEM lines.`; m2.className = 'msg bad'; }
    return;
  }
  const cons = Object.keys(P.constraints || {}).filter(k => P.constraints[k]);
  const entry = { kind: 'certificate', eqKey: DE.eqKey(P), problemKey: key, complete: true, constraints: cons, eqTex: P.src.join(',\\ '), domain: 'Z', values: tuples, status: 'verified', by: 'Sage', source: 'Sage (the Analyzer\'s generated code for this exact problem)', text: `${today()}: Sage certified the complete list of ${tuples.length} integer solution${tuples.length === 1 ? '' : 's'}${cons.length ? ' (constraints: ' + cons.join(', ') + ')' : ''}; each re-verified by exact substitution.` };
  S.sessionCerts = (S.sessionCerts || []).concat([Object.assign({ created: today() }, entry)]);
  try { const r = (db || !IN_CLAUDE) ? await addKB(entry) : null; say(IN_CLAUDE ? 'Certified and ' + savedWord(r) + '.' : 'Certified for this visit.'); } catch (err) { say('Certified for this session; not logged: ' + err.message, true); }
  renderAll(); plotFit();
  const done = $('#certDone'); if (done) done.scrollIntoView({ block: 'nearest' });
}
async function keepSearching() {
  const prev = S.res.search; if (!prev || S.res.searchingMore) return; const id = S.runId;
  S.res.searchingMore = true; renderOffers();
  try {
    const r = await jobs.run('search', S.P, { timeMs: S.searchSec * 1000, max: 150, start: prev.radius + 1, blocks: symBlocks() }); if (id !== S.runId) return;
    const seen = new Set(prev.solutions.map(v => v.join(',')));
    S.res.search = Object.assign({}, r, { solutions: prev.solutions.concat(r.solutions.filter(v => !seen.has(v.join(',')))), families: [...new Set([...(prev.families || []), ...(r.families || [])])] });
  } catch (e) { if (e.message !== 'cancelled') S.res.jobError = e.message; }
  S.res.searchingMore = false; renderAll(); plotDraw();
}
/* ---------------- Claude ---------------- */
let sample = null, db = null, user = null;
const hasClaude = typeof window.claude === 'object' && window.claude && typeof window.claude.use === 'function';
if (hasClaude) {
  claude.use('sample').then(s => { sample = s; renderClaudePanel(); }).catch(() => {});
  claude.use('db').then(d => { db = d; S.dbChecked = true; if (db) { subscribeLog(); subscribePending(); loadCachedReport(); } else renderLog(); }).catch(() => { S.dbChecked = true; renderLog(); });
  claude.use('user').then(u => { user = u; subscribePending(); }).catch(() => {});
}
const TIERS = [['quick', 'Quick'], ['default', 'Standard'], ['complex', 'Deep']];
S.tier = 'complex';
let claudeCtl = null; const activity = [];
function renderClaudePanel() {
  const el = $('#claude'); const P = S.P; if (!P || !P.ok) { el.innerHTML = ''; return; }
  const v = verdict() || {}; const settled = v.b === 'complete' || v.b === 'none';
  const title = settled ? 'Ask Claude to explain this answer' : 'Ask Claude to find out more about this equation';
  const get = settled ? 'A written explanation: why the method works, a proof you can follow, the history and the literature, and related equations worth trying.' : 'A report on what Claude could add: a transformation or a proof if it finds one, more solutions (found with the Analyzer\'s exact tools, each verified), the literature, and an honest account of what is known.';
  const why = settled ? 'The Analyzer gives the answer and what it rests on, not an exposition.' : 'The Analyzer has not settled this equation, and Claude can try ideas that are not built into it.';
  const head = goalHead('understand');
  if (!IN_CLAUDE) { // affinemess.com: Claude runs in the Claude version of the Analyzer, on the visitor's own account
    const h = S.ran && encodeProblem(S.ran);
    el.innerHTML = head + offer({ x: 'claude', title, get, why, body: h ? `<div class="btns claude-actions"><a class="am-btn" href="${esc(CLAUDE_URL + '#' + h)}" target="_blank" rel="noopener">${settled ? 'Ask Claude to explain' : 'Ask Claude to dig deeper'} &#8599;</a></div>
      <p class="note">This opens the same Analyzer inside Claude, with this equation filled in. Ask Claude runs there, on your own Claude account, so you need to be signed in to Claude; you approve it the first time.</p>`
      : `<div class="btns claude-actions"><button class="am-btn" id="copyProblem">Copy the problem</button><a class="am-btn" href="${esc(CLAUDE_URL)}" target="_blank" rel="noopener">Open the Analyzer in Claude &#8599;</a></div>
      <p class="note">This problem is too long to send in a link, so it is not filled in for you: copy it, open the Analyzer in Claude, and paste it into the first equation box (each line becomes its own equation)${S.ran && (S.ran.d === 'Q' || S.ran.c.length) ? ', then set ' + esc([S.ran.d === 'Q' ? 'rational solutions' : ''].concat(S.ran.c.map(k => (CONS.find(c => c.k === k) || { l: k }).l)).filter(Boolean).join(', ')) + ' again' : ''}. Ask Claude runs there, on your own Claude account.</p>` });
    return;
  }
  const state = S.claudeBusy ? '' : S.claude ? `<p class="note">Claude's report for this equation is below (${esc(TIERS.find(t => t[0] === S.claude.tier)?.[1] || S.claude.tier)}${S.claude.fromCache ? ', saved' : ''}).</p>` : `<p class="note">Not run yet for this equation. It runs only when you click, on your own Claude usage.</p>`;
  const tierHelp = `<p class="note">Quick: a short take in seconds. Standard: about a minute. Deep: the most capable model, a few minutes, best for unsettled equations.</p>`;
  if (!sample) { el.innerHTML = head + offer({ x: 'claude', title, get, why, body: `<p class="note">${hasClaude ? 'Connecting to Claude…' : 'Open the Analyzer inside Claude to let Claude analyze the equation with the Analyzer\'s tools.'}</p>` }) + (S.claude ? claudeReportHtml(S.claude) : ''); return; }
  const cached = S.cachedReport && !S.claude ? `<p class="note">A saved report from ${esc(S.cachedReport.created)} (${esc(S.cachedReport.tier)}) exists for this equation. <button class="am-btn" id="showCached">Show it</button></p>` : '';
  const tiers = `<span class="am-seg">${TIERS.map(([k, l]) => `<button class="am-btn${S.tier === k ? ' is-on' : ''}" data-tier="${k}" aria-pressed="${S.tier === k}">${l}</button>`).join('')}</span>`;
  const pyNote = PY.state === 'ready' ? '<span class="note">SymPy available to Claude.</span>' : '';
  const ctrl = S.claudeBusy ? `<button class="am-btn" id="stopClaude">Stop</button><span class="note">${esc(S.claudeStatus || 'Thinking…')}</span>` : `<button class="am-btn" id="askClaude">${S.claude ? 'Ask again' : settled ? 'Ask Claude to explain' : 'Ask Claude to dig deeper'}</button>${tiers}${pyNote}`;
  const acts = activity.length ? `<ul class="activity">${activity.map(a => `<li>${esc(a)}</li>`).join('')}</ul>` : '';
  const stream = S.claudeBusy && S.stream ? `<div class="stream">${esc(S.stream.slice(-700))}</div>` : '';
  el.innerHTML = head + offer({ x: 'claude', title, get, why, body: `${state}<div class="btns claude-actions">${ctrl}</div>${S.claudeBusy ? '' : tierHelp}${cached}${acts}${stream}${S.claudeErr ? `<p class="msg bad">${esc(S.claudeErr)}</p>` : ''}` }) + (S.claude ? claudeReportHtml(S.claude) : '');
}
document.addEventListener('click', e => {
  const t = e.target.closest('[data-tier]'); if (t) { S.tier = t.dataset.tier; renderClaudePanel(); return; }
  if (e.target.id === 'askClaude') askClaude();
  if (e.target.id === 'copyProblem' && S.ran) { const b = e.target; const txt = S.ran.l.join('\n'); navigator.clipboard.writeText(txt).then(() => { b.textContent = 'Copied'; }, () => { b.textContent = 'Copy failed: select the equations above'; }); }
  if (e.target.id === 'stopClaude' && claudeCtl) claudeCtl.abort();
  if (e.target.id === 'showCached' && S.cachedReport) { try { S.claude = processClaude(JSON.parse(S.cachedReport.json), true); renderAll(); plotDraw(); } catch (_) { /* bad cache */ } }
});
function engineSummary() {
  const P = S.P, r = S.res, lines = [];
  if (P.steps.length) lines.push('Normalization: ' + P.steps.join(' '));
  lines.push('Classification: ' + (S.cls.fam.map(f => `${f.title} [${f.status}]`).join('; ') || 'none'));
  if (S.split) lines.push('CASE SPLIT: ' + S.split.branches.map(b => `${b.rel} gives ${b.lines.join(' & ')} [${b.cls.fam.map(f => f.title).join('; ')}]`).join(' | '));
  lines.push('Invariants: ' + S.cls.facts.map(f => `${f.k}=${f.v}`).join(', '));
  if (r.local) lines.push(r.local.obstruction ? `LOCAL OBSTRUCTION: no ${r.local.obstruction.primitive ? 'primitive ' : ''}solution mod ${r.local.obstruction.m}` : `Solvable modulo ${r.local.checked.join(',')}`);
  const C = r.complete; if (C) lines.push(`Complete solver: verdict=${C.verdict}${C.cert ? '; ' + C.cert : ''}`);
  const cu = r.cubic; if (cu && cu.min) lines.push(`ELLIPTIC CURVE (smooth plane cubic, origin ${cu.O.proj}): minimal model ${cu.min.tex} (a-invariants [${cu.min.a.join(',')}], disc ${cu.min.disc}); ${cu.mapTex ? 'map ' + cu.mapTex.join(', ') + '; ' : ''}torsion ${cu.tors ? cu.tors.struct : '?'}; points: ${cu.points.filter(q => q.order !== 1).slice(0, 12).map(q => `${q.user ? '(' + q.user.join(', ') + ')' : q.proj} -> (${q.min ? q.min.join(', ') : 'O'}) ${q.order ? 'order ' + q.order : 'infinite order'}${q.label ? ' =: ' + q.label : q.rel ? ' = ' + q.rel : ''}`).join('; ')}; rank >= ${cu.rankLB}, apparent rank of the points found ${cu.rankEst}${cu.regulator ? ', regulator ~ ' + (cu.regulator * Math.pow(2 / 3, cu.rankEst)).toFixed(4) : ''}.`);
  if (cu && cu.db) lines.push(`CURVE DATABASE (cited data, ${S.ec && S.ec.lmfdb ? "the LMFDB's tables for conductors of 500000 and more" : "Cremona's tables as in the LMFDB"}; points rechecked by the Analyzer): LMFDB label ${cu.db.label}, conductor ${cu.db.conductor}, rank ${cu.db.rank}${cu.db.rankProven ? ' (proven there)' : ''}, analytic rank ${cu.db.arank}, torsion [${cu.db.tors.join(',')}], analytic Sha ${cu.db.sha}; generators on the minimal model ${cu.db.gens.map(g => g.min ? '(' + g.min.join(', ') + ')' : '?').join(', ') || 'none'}; integral points of the minimal model: ${cu.db.intpts.length} (x in {${[...new Set(cu.db.intpts.map(q => q.min[0]))].slice(0, 40).join(', ')}})${cu.db.conflict ? '; CONFLICT with the Analyzer: ' + cu.db.conflict : ''}`);
  if (r.box && r.box.res) lines.push('Bounded region enumerated completely.');
  if (r.search) lines.push(`Search: radius ${r.search.radius} completed (solved for ${r.search.solvedFor}); ${r.search.solutions.length} solutions.`);
  if ((S.idents || []).length) lines.push('Polynomial identity families matched and proved by the Analyzer: ' + S.idents.map(m => `${m.name}: (${S.P.vars.join(', ')}) = (${m.coordsTex.join('; ')})${m.dval ? ' with d = ' + m.dval : ''}`).join(' | '));
  const sols = allSolutions(); if (sols.length) lines.push('Verified solutions so far: ' + sols.slice(0, 40).map(s => '(' + s.vals.join(', ') + ')' + (s.by ? ' [' + s.by + ']' : '')).join(' '));
  if (r.known && r.known.notes.length) lines.push('Known: ' + r.known.notes.map(n => n.html).join(' '));
  const key = DE.eqKey(P); const kb = S.kb.filter(k => k.eqKey === key);
  if (kb.length) lines.push('Log entries for this equation: ' + kb.slice(0, 12).map(k => `[${k.created}, ${k.kind}, ${k.status}] ${k.text || ''} ${k.source ? '(source: ' + k.source + ')' : ''}`).join(' | '));
  return lines.join('\n');
}
function buildPrompt() {
  const P = S.P;
  const cons = Object.entries(userCons()).filter(([k, on]) => on && !(S.domain === 'Q' && k === 'primitive')).map(([k]) => k).join(', ') || 'none';
  return `You are the research assistant inside "Diophantine Analyzer", an educational tool by a mathematician (strong in number theory and combinatorics). A deterministic engine has already analyzed the problem. Your job: go deeper. Classify it precisely, look for transformations that simplify it (factoring, substitutions, completing squares, reduction to a known family), connect it to the literature, find solutions, and give an honest account of what is proved.

PROBLEM
Domain: ${S.domain === 'Z' ? 'integers' : 'rational numbers'}
Constraints: ${cons}
As typed: ${S.ran.l.join(' ; ')}
Normalized (each line = 0):
${DE.problemText(P)}
Variables: ${P.vars.join(', ')}${P.lifted ? `
Free variables: ${P.lifted.names.join(', ')} (in no equation after simplification; each solution of the normalized problem is completed by any value of them that meets the constraints as selected${P.lifted.exFree.length ? ' and keeps these nonzero: ' + P.lifted.exFree.map(x => DE.termsText(x, P.lifted.full.vars)).join(' ; ') : ''}. The normalized problem is solved without gcd = 1; that constraint is on the full tuple.)` : ''}
${P.exclusions.length ? 'Denominators that must not vanish: ' + P.exclusions.map(x => DE.termsText(x, P.vars)).join(' ; ') : ''}

ENGINE FINDINGS
${engineSummary()}

CURATED BIBLIOGRAPHY (cite by id when relevant; you may cite other works only if you are sure they exist; they will be flagged as unverified)
${Object.entries(REFS).map(([id, r]) => `${id}: ${r.c}`).join('\n')}

TOOLS (the Analyzer's own exact arithmetic, running in the user's browser)
- verify_solution: exact substitution, also checks constraints and denominators.
- search_solutions: bounded exact search to a given height.
- check_modulus: is the system solvable modulo m (primitive solutions for homogeneous/rational problems)?
- check_identity: does lhs - rhs expand to 0? Use it to confirm every algebraic rewrite you present.
- lookup_mordell: the Analyzer's complete, proven table for y^2 = x^3 + k, 0 < |k| <= ${mtN()} (rank, generators, all integral points).
- analyze_equations: classify a reduced equation or system with the Analyzer's engine (families, famous-equation catalog, case splits).
${PY.state === 'ready' ? '- run_sympy: run Python with SymPy loaded (print results).\n' : ''}Rules:
1. Report a solution only if verify_solution confirmed it in this session.
2. Confirm algebraic transformations with check_identity before presenting them as correct. In the final JSON, list under transformations only identities a reader would want checked (factorizations, completed squares, changes of variables written as polynomial identities); describe substitutions such as z = y in words, and never list trivial ones like yy = y^2.
3. Say precisely whether a claim is proved here, a known theorem (cite), conditional (e.g. on GRH/BSD), conjectural, or unknown. Never claim completeness without a proof or a citation.
4. Use LaTeX between $...$ for mathematics. Write for a strong undergraduate.
5. You have only a few tool rounds; spend them on what matters.
6. Refer to this tool as the Analyzer (never "the page"), and describe what its tools did in words ("the Analyzer checked this identity by expansion"), not by tool names.
7. When you reduce the problem to a standard family, check the reduced equation with analyze_equations, and for a Mordell equation call lookup_mordell: its result is a complete, proven answer, so report the solutions (verified) and status complete, citing the table and the bibliography ids it names. Never write "as I recall" about anything a tool here can check; if no tool covers it, cite a bibliography id or say plainly that the Analyzer did not verify it.

FINAL MESSAGE: only this JSON object (no other text):
{"summary": "2-4 sentences", "classification": "one line", "status": "complete|infinite|none|partial|open|unknown", "status_note": "what exactly is proved and how", "transformations": [{"description": "...", "lhs": "expression", "rhs": "expression"}], "methods": [{"name": "...", "how": "..."}], "argument": "the proof or proof sketch, or the best partial argument", "solutions": [{"values": {"${P.vars[0]}": "..."}, "note": "..."}], "families": [{"description": "... ($...$ allowed)", "latex": "bare LaTeX, no $ delimiters", "members": [{"${P.vars[0]}": "..."}, "at least 4 explicit members, which the Analyzer verifies"], "param": {"${P.vars[0]}": "polynomial in t"}, "map": {"${P.vars[0]}": "expression in the unknowns"}}], "references": [{"id": "curated id or null", "cite": "full citation", "why": "..."}], "sage": "Sage code worth running, or empty", "magma": "Magma code worth running, or empty", "next_steps": ["..."]}`;
}
function claudeTools() {
  const P = S.P; const tools = [
    { name: 'verify_solution', description: 'Exactly substitute values into the equations. Returns {ok, why}. Values may be integers or fractions like "3/5".', inputSchema: { type: 'object', properties: { values: { type: 'object', description: 'map variable -> value as a string' } }, required: ['values'] },
      execute: (inp) => { const vals = DE.parseAssignment(P, inp.values || {}); const v = DE.verify(P, vals); const tup = vals.map(DE.rstr); activity.push(`verify (${tup.join(', ')}): ${v.ok ? 'ok' : v.why.join('; ')}`); renderClaudePanel(); if (v.ok) S.claudeVerified.add(tup.join(',')); return { ok: v.ok, why: v.why, tuple: tup }; } },
    { name: 'search_solutions', description: 'Exact bounded search for solutions with all coordinates (numerators/denominator for rationals) up to `height` in absolute value, for up to `seconds` seconds (max 30). Returns solutions found and the height fully covered.', inputSchema: { type: 'object', properties: { height: { type: 'integer' }, seconds: { type: 'number' } }, required: ['height'] },
      execute: async (inp, ctx) => { const h = Math.max(1, Math.min(5000, Number(inp.height) || 50)); const sec = Math.max(1, Math.min(30, Number(inp.seconds) || 8)); activity.push(`search to height ${h} (${sec}s)…`); renderClaudePanel(); const onAbort = () => toolJobs.cancel(); ctx.signal.addEventListener('abort', onAbort); try { const r = await toolJobs.run('search', P, { bound: h, timeMs: sec * 1000, max: 60 }); activity.push(`searched to height ${r.radius}: ${r.solutions.length} solution(s)`); renderClaudePanel(); r.solutions.forEach(s => S.claudeVerified.add(s.join(','))); return { solutions: r.solutions.slice(0, 40), fully_covered_height: r.radius, stopped: r.stopped, families: r.families }; } finally { ctx.signal.removeEventListener('abort', onAbort); } } },
    { name: 'check_modulus', description: 'Is the system solvable modulo m (2 <= m <= 100000, limited by m^variables)? Returns {solvable, example_residues}.', inputSchema: { type: 'object', properties: { m: { type: 'integer' } }, required: ['m'] },
      execute: (inp) => { const r = DE.checkMod(P, inp.m); activity.push(`mod ${r.modulus}: ${r.solvable ? 'solvable' : 'NO solutions'}`); renderClaudePanel(); return r; } },
    { name: 'check_identity', description: 'Check that lhs - rhs expands to zero (polynomials or rational functions, syntax like 2x^3 - (y+1)^2). Returns {identical, difference_numerator}.', inputSchema: { type: 'object', properties: { lhs: { type: 'string' }, rhs: { type: 'string' } }, required: ['lhs', 'rhs'] },
      execute: (inp) => { const r = DE.identityCheck(inp.lhs, inp.rhs); S.idLog.push({ lhs: String(inp.lhs), rhs: String(inp.rhs), ok: r.identical }); activity.push(`identity ${String(inp.lhs).slice(0, 40)} = ${String(inp.rhs).slice(0, 40)}: ${r.identical ? 'holds' : 'fails'}`); renderClaudePanel(); return r; } },
    { name: 'lookup_mordell', description: `Look up y^2 = x^3 + k in the Analyzer's precomputed Sage table (0 < |k| <= ${mtN()}). Returns rank, torsion order, generators, and the complete list of integral points, with the method and citations. Use it whenever an equation reduces to a Mordell equation.`, inputSchema: { type: 'object', properties: { k: { type: 'integer' } }, required: ['k'] },
      execute: async (inp) => { const k = String(Math.trunc(Number(inp.k))); const e = MT && await mtGetWait(k); activity.push(`Mordell table k = ${k}: ${e ? 'found' : 'not in table'}`); renderClaudePanel();
        if (!e) return { k, in_table: false, note: `Outside the Analyzer's table (0 < |k| <= ${mtN()}). Complete integral-point lists exist for all 0 < |k| <= 10^7 (Bennett–Ghadermarzi, ref id bennettghad) but are not loaded here; say so rather than giving a list from memory.` };
        const [r, t, meth, flat, gens] = e; const pts = []; for (let q = 0; q < flat.length; q += 2) pts.push([flat[q], flat[q + 1]]);
        return { k, in_table: true, rank: r, torsion_order: t, generators: gens, integral_points_with_y_ge_0: pts, count_with_signs: pts.reduce((s, p) => s + (String(p[1]) === '0' ? 1 : 2), 0), complete: true, method: methodText(meth) + ", then Sage integral_points (elliptic logarithms), computed for the Analyzer", cite: ['gpz (|k| <= 10^4)', 'bennettghad (|k| <= 10^7)'] }; } },
    { name: 'analyze_equations', description: 'Run the Analyzer\'s engine on a different (e.g. reduced) equation or system: returns its classification (families such as mordell with k, pell, thue, genus1, ...), any famous-equation match, and any complete answer the Analyzer has (e.g. from the Mordell table). Same domain as the current problem.', inputSchema: { type: 'object', properties: { equations: { type: 'array', items: { type: 'string' } } }, required: ['equations'] },
      execute: (inp) => { const lines = (inp.equations || []).map(String).slice(0, 6); const Q = DE.buildProblem(lines, { domain: S.domain }); activity.push(`analyze ${lines.join(' ; ').slice(0, 60)}`); renderClaudePanel();
        if (!Q.ok) return { ok: false, error: Q.expo ? 'Equations with variables in exponents are analyzed by the Analyzer itself, not by this tool yet.' : Q.error }; const cl = DE.classify(Q); const out = { ok: true, variables: Q.vars, normal_form: DE.problemText(Q), families: cl.fam.map(f => ({ id: f.id, title: f.title, status: f.status, k: f.data && f.data.k != null ? String(f.data.k) : undefined, refs: f.refs })), famous: DE.matchFamous(Q).map(m => m.f.name) };
        const mo = cl.fam.find(f => f.id === 'mordell'); if (mo && MT && mtGet(String(mo.data.k))) out.mordell_table = `k = ${mo.data.k} is in the table: call lookup_mordell for the complete answer.`;
        const sp = Q.eqs.length > 1 && DE.splitBranches(Q); if (sp) out.case_split = sp.branches.map(b => ({ case: b.rel, becomes: b.lines, families: DE.classify(b.sub).fam.map(f => f.title) }));
        return out; } },
  ];
  if (PY.state === 'ready') tools.push({ name: 'run_sympy', description: 'Run Python 3 code with SymPy already imported (from sympy import *). Print what you need; returns stdout (truncated).', inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] },
    execute: async (inp) => { activity.push('running SymPy…'); renderClaudePanel(); const out = await py(String(inp.code), 100000); activity.push('SymPy done'); renderClaudePanel(); return String(out).slice(-6000); } });
  return tools;
}
const ERRCOPY = { not_granted: 'Claude access was declined for the Analyzer.', sampling_disabled: 'Claude is not available for this account.', rate_limited: 'Too many requests or usage limit reached; try again later.', session_expired: 'Please sign in to Claude again.', refused: 'Claude declined this request.', empty_completion: 'Claude returned nothing; try a different tier.', invalid_json: 'Claude\'s answer could not be parsed; try again.', tools_unavailable: 'Page tools are not available in this view.', prompt_too_large: 'The problem description is too large.', upstream_error: 'Connection problem; try again.' };
async function askClaude() {
  if (!sample || S.claudeBusy) return;
  S.claudeBusy = true; S.claudeErr = ''; S.stream = ''; S.claudeStatus = 'Thinking… (deep analyses can take a minute or two)'; activity.length = 0; S.claudeVerified = new Set(); S.idLog = [];
  claudeCtl = new AbortController(); const runAt = S.runId; renderClaudePanel();
  try {
    let tools = claudeTools();
    try { const lim = await sample.limits(); if (!lim.tools) tools = undefined; } catch (_) { /* assume tools */ }
    const out = await sample.json(buildPrompt(), { tools, modelTier: S.tier, signal: claudeCtl.signal, onText: ({ text }) => { S.stream = text; S.claudeStatus = 'Writing…'; renderClaudePanel(); } });
    if (runAt !== S.runId) return;
    S.claude = processClaude(out, false); S.cachedReport = null;
    saveReport(out); autoLog();
  } catch (e) {
    if (e && e.code === 'cancelled') S.claudeErr = 'Stopped.'; else S.claudeErr = (e && ERRCOPY[e.code]) || (e && e.message) || String(e);
    if (e && (e.code === 'not_granted' || e.code === 'sampling_disabled' || e.code === 'capability_disabled')) sample = null;
  } finally { S.claudeBusy = false; claudeCtl = null; renderAll(); plotDraw(); }
}
// a single monomial on each side (yy = y^2): true but not worth displaying
function trivialIdentity(l, r) { const mono = s => { s = String(s).replace(/\s+/g, '').replace(/^[+-]/, ''); return !/[()+\-\/]/.test(s); }; return mono(l) && mono(r); }
function processClaude(o, fromCache) {
  const P = S.P; o = o && typeof o === 'object' ? o : {};
  const sols = (Array.isArray(o.solutions) ? o.solutions : []).slice(0, 60).map(s => { try { const vals = DE.parseAssignment(P, s.values || s); const v = DE.verify(P, vals); return { vals: vals.map(DE.rstr), ok: v.ok, why: v.why, note: s.note || '' }; } catch (err) { return { bad: String(err.message), raw: JSON.stringify(s.values || s), ok: false, note: s.note || '' }; } });
  const refs = (Array.isArray(o.references) ? o.references : []).slice(0, 20).map(r => ({ r, id: matchRef(r) }));
  const trans = (Array.isArray(o.transformations) ? o.transformations : []).slice(0, 12).map(t => { let ok = null; try { if (t.lhs && t.rhs) ok = DE.identityCheck(t.lhs, t.rhs).identical; } catch (_) { ok = null; } return { t, ok }; });
  const fams = (Array.isArray(o.families) ? o.families : []).slice(0, 8).map(f => checkFamily(P, f));
  return { o, sols, refs, trans, fams, fromCache, tier: S.tier };
}
// a family from Claude: verify its listed members, its parametrization (by expansion) and its map (applied to the members)
function checkFamily(P, f) {
  const out = { f, members: 0, membersOk: 0, param: null, map: null };
  const okV = vals => { try { return DE.verify(P, vals).ok; } catch (e) { return false; } };
  const mem = []; for (const m of (Array.isArray(f.members) ? f.members : []).filter(m => m && typeof m === 'object').slice(0, 20)) { out.members++; try { const v = DE.parseAssignment(P, m); if (okV(v)) { out.membersOk++; mem.push(v); } } catch (e) { /* unreadable */ } }
  const one = P.vars.every(v => /^[a-z]$/i.test(v));
  if (f.param && typeof f.param === 'object' && P.vars.every(v => f.param[v] != null)) {
    try { const sub = s => s.replace(/\*\*/g, '^').replace(/\b([A-Za-z_]\w*)\b/g, (w) => P.vars.includes(w) ? `(${f.param[w]})` : w);
      out.param = P.eqs.every(e => DE.identityCheck(sub(DE.termsText(e.terms, P.vars)), '0').identical); } catch (e) { out.param = null; }
  }
  if (f.map && typeof f.map === 'object' && one && mem.length && P.vars.every(v => f.map[v] != null)) {
    try { let ok = 0, tried = 0; for (const v0 of mem.slice(0, 4)) { let v = v0; for (let k = 0; k < 2; k++) { const env = {}; P.vars.forEach((n, i) => { env[n] = v[i]; }); v = P.vars.map(n => DE.exprEval(String(f.map[n]), env)); tried++; if (okV(v)) ok++; } }
      out.map = { ok, tried }; } catch (e) { out.map = null; }
  }
  return out;
}
// a long formula: break after a top-level '=' (MathML cannot line-break), one line each side
function longTex(s) {
  if (s.length < 48) return tex(s, true);
  let depth = 0, cut = -1; for (let i = 0; i < s.length; i++) { const ch = s[i]; if (ch === '{' || ch === '(' || ch === '[') depth++; else if (ch === '}' || ch === ')' || ch === ']') depth--; else if (ch === '=' && depth === 0 && s[i - 1] !== '\\') { cut = i; break; } }
  if (cut < 0) return tex(s, true);
  return `<div>${tex(s.slice(0, cut).trim() + ' \\;=', true)}</div><div style="padding-left:1.2em">${tex(s.slice(cut + 1).trim(), true)}</div>`;
}
const bareTex = s => String(s || '').trim().replace(/^\$\$?|\$\$?$/g, '').replace(/^\\\[|\\\]$/g, '').trim();
function familyStatus(c) {
  const bits = [];
  if (c.members) bits.push(c.membersOk === c.members ? `${c.members} listed member${c.members === 1 ? '' : 's'} verified` : `${c.membersOk} of ${c.members} listed members verified`);
  if (c.param === true) bits.push('the parametrization satisfies the equations identically (checked by expansion)'); else if (c.param === false) bits.push('the parametrization does not satisfy the equations identically');
  if (c.map) bits.push(c.map.ok === c.map.tried ? `the map sends members to solutions (${c.map.tried} checks)` : `the map failed ${c.map.tried - c.map.ok} of ${c.map.tried} checks`);
  const good = (c.members ? c.membersOk === c.members : true) && c.param !== false && (!c.map || c.map.ok === c.map.tried) && (c.members || c.param);
  if (!bits.length) return `<p class="note">${badge('open', 'not checked')} No explicit members or parametrization were given, so the Analyzer could not check this family.</p>`;
  return `<p class="note">${badge(good ? 'ok' : 'bad', good ? 'checked' : 'problem')} Checked by the Analyzer: ${bits.join('; ')}.</p>`;
}
function claudeReportHtml(c) {
  const o = c.o; const st = { complete: 'complete', infinite: 'complete', none: 'none', partial: 'partial', open: 'open' }[o.status] || 'partial';
  const parts = []; const sec = (t, body) => body ? `<h5 class="sub">${t}</h5>${body}` : '';
  const steps = c.trans.filter(({ t, ok }) => t.lhs && t.rhs && !(ok === true && trivialIdentity(t.lhs, t.rhs)) || (t.description && !(t.lhs && t.rhs)));
  const body = [
    `<h4>Claude's analysis ${badge(st, o.status || 'unknown')} ${c.fromCache ? '<span class="badge">saved</span>' : ''}</h4>${o.classification ? `<p><i>${esc(o.classification)}</i></p>` : ''}${rich(o.summary)}${o.status_note ? `<p class="note">${rich(o.status_note)}</p>` : ''}`,
    sec('Argument', o.argument ? rich(o.argument) : ''),
    sec('Steps checked by the Analyzer', steps.map(({ t, ok }) => `<div class="step">${rich(t.description || '')}${t.lhs && t.rhs ? `<div class="bigeq" style="font-size:18px">${safeExprTex(t.lhs)} ${tex('=')} ${safeExprTex(t.rhs)} ${ok === true ? '<span class="badge ok" title="The Analyzer expanded both sides with exact arithmetic and found them equal.">checked by expansion</span>' : ok === false ? badge('bad', 'not an identity') : badge('open', 'not checkable')}</div>` : ''}</div>`).join('')),
    sec('Families', (c.fams || []).map(fc => `<div class="step">${rich(fc.f.description || '')}${fc.f.latex ? `<div class="bigeq fam">${longTex(bareTex(fc.f.latex))}</div>` : ''}${familyStatus(fc)}</div>`).join('')),
    sec('Solutions Claude proposed', c.sols.length ? `<div class="sols">${c.sols.map(s => s.vals ? `<span class="sol">${tex(DE.solTex(s.vals))}<small>${s.ok ? 'verified' : 'FAILS: ' + esc(s.why.join('; '))}</small></span>` : `<span class="sol"><small>unreadable: ${esc(s.raw)}</small></span>`).join('')}</div>` : ''),
    sec('References', c.refs.length ? `<ul class="refs">${c.refs.map(({ r, id }) => `<li>${id ? `${mathText(REFS[id].c)} ${httpsLink(REFS[id].u)} ${badge('ok', 'in library')}` : `${esc(r.cite || '')} ${badge('open', 'not in the library: check before citing')}`}${r.why ? `<br><span class="note">${esc(r.why)}</span>` : ''}</li>`).join('')}</ul>` : ''),
    (Array.isArray(o.methods) && o.methods.length) || (Array.isArray(o.next_steps) && o.next_steps.length) ? `<details class="sub"><summary>Methods${Array.isArray(o.next_steps) && o.next_steps.length ? ' and next steps' : ''}</summary>${(o.methods || []).map(m => `<p><b>${esc(m.name || '')}</b>: ${rich(m.how || '').replace(/^<p>|<\/p>$/g, '')}</p>`).join('')}${Array.isArray(o.next_steps) && o.next_steps.length ? `<ul class="refs">${o.next_steps.map(s => `<li>${rich(s).replace(/^<p>|<\/p>$/g, '')}</li>`).join('')}</ul>` : ''}</details>` : ''
  ];
  parts.push(`<div class="card rich claude">${body.join('')}</div>`);
  const code = [o.sage ? codeBlock('cSage', 'Sage (from Claude)', String(o.sage), `<a class="am-btn" href="${esc(sagecellUrl(String(o.sage)))}" target="_blank" rel="noopener">Open in SageMathCell</a>`) : '', o.magma ? codeBlock('cMagma', 'Magma (from Claude)', String(o.magma)) : ''].join('');
  if (code) parts.push(`<div class="card">${code}</div>`);
  return parts.join('');
}
function hbCard() { // a coupled reciprocity (Hilbert-symbol) certificate, verified by DE.hilbertVerify
  const g = S.gg, c = g.cert, ren = g.ren, sg = g.sg || { x: 1, y: 1 }; const nm = v => DE.varTex(ren[v] || v);
  const pt = s => safeExprTex(String(s).replace(/\*\*/g, '^')); // already in the equation's own variables (DE.hilbertVerify)
  if (!g.ok) return `<div class="card"><h4>Reciprocity certificate${tipBtn('reciprocity-certificate')} ${badge('partial', 'not verified')}</h4><p>The catalog has a certificate for this equation (${esc(c.src)}), but it did not pass the checks here: ${esc(g.why)}.</p></div>`;
  const many = c.pairs.length > 1;
  const parts = g.pairs.map((pr, k) => {
    const r = pr, s = many ? `_${k + 1}` : '', A = 'A' + s, B = 'B' + s;
    const li = (n, v) => `<li>${tex(n)} = ${pt(v)}</li>`;
    const idA = pr.ta ? `<p>${richInline(`$${A}\\,T_{${A}} = U_{${A}}^2 - ${B}\\,V_{${A}}^2$ on the curve, with`)}</p><ul class="steps" style="overflow-x:auto">${li(`T_{${A}}`, pr.ta.T)}${li(`U_{${A}}`, pr.ta.U)}${li(`V_{${A}}`, pr.ta.V)}</ul>` : '';
    const idB = pr.tb ? `<p>${richInline(`$${B}\\,T_{${B}} = U_{${B}}^2 - ${A}\\,V_{${B}}^2$ on the curve, with`)}</p><ul class="steps" style="overflow-x:auto">${li(`T_{${B}}`, pr.tb.T)}${li(`U_{${B}}`, pr.tb.U)}${li(`V_{${B}}`, pr.tb.V)}</ul>` : '';
    const cr = pr.cross ? `<p>${richInline(`And $L\\,${A} + M\\,${B} = ${pr.cross.c}$ on the curve, so a prime outside $S$ divides at most one of $${A}$, $${B}$.`)}</p>` : '';
    return `<p>${many ? `<b>Pair ${k + 1}.</b> ` : ''}${richInline(`$${A} = $`)} ${pt(pr.A)}, ${richInline(`$${B} = $`)} ${pt(pr.B)}${richInline(`; on every integer solution $${A} ${r.sA > 0 ? '>' : '<'} 0$ and $${B} ${r.sB > 0 ? '>' : '<'} 0$.`)}</p>` + idA + idB + cr;
  });
  const loc = g.local.map(L => `<li>${richInline(`$p = ${L.p}$ (solutions modulo $${L.p}^{${L.k}}$, lifted further where needed): ${L.vecs.join(', ')}`)}</li>`).join('');
  return `<div class="card"><h4>Reciprocity certificate${tipBtn('reciprocity-certificate')} ${badge('none', 'proof')}</h4>` + parts.join('') +
    '<p><b>Hilbert symbols.</b></p>' + rich(`On an integer solution all these values are nonzero, and $\\prod_v (A, B)_v = 1$ over the primes and $\\infty$ (Hilbert reciprocity). At $\\infty$ the vector of symbols is ${g.inf}. For an odd prime outside $S = \\{${g.S.join(', ')}\\}$ every symbol is 1: if $p \\mid A$ then $p \\nmid B$, $p$ does not divide both $U_A$ and $V_A$ (Bézout or a constant $V_A$), and $A\\,T_A = U_A^2 - B\\,V_A^2$ makes $B$ a square modulo $p$; the same with $A$ and $B$ exchanged. At the primes of $S$ the symbols are read from the solutions modulo powers of $p$, also as $(T_A, B)_p$ or $(A, T_B)_p$; the possible vectors are:`) +
    `<ul class="steps" style="overflow-x:auto">${loc}</ul>` + rich(`No choice of one vector per prime multiplies to ${g.inf}, so there is no integer solution.`) +
    `<p class="note">Source: ${esc(c.src)}. The Analyzer re-checks every step.</p><ul class="refs">${refItem('grechukgo26')}${refItem('ggreports')}</ul></div>`;
}
function ggCard() {
  const g = S.gg; if (!g) return '';
  if (g.cert && g.cert.pairs) return hbCard();
  const c = g.cert, ren = g.ren; const nm = v => DE.varTex(ren[v] || v);
  const pt = s => { const t = String(s).replace(/\*\*/g, '^').replace(/\b([xy])\b/g, (m, v) => '\u0000' + v + '\u0000').replace(/\u0000([xy])\u0000/g, (m, v) => ren[v] || v); return safeExprTex(t); };
  if (!g.ok) return `<div class="card"><h4>Quadratic certificate${tipBtn('quadratic-certificate')} ${badge('partial', 'not verified')}</h4><p>The catalog has a certificate for this equation (${esc(c.src)}), but it did not pass the checks here: ${esc(g.why)}.</p></div>`;
  const ids = c.ids || [c], many = ids.length > 1;
  const dTerm = (d, V) => (d === 1 ? `+ ${V}^2` : d > 0 ? `+ ${d}${V}^2` : `- ${-d}${V}^2`);
  const parts = ids.map((I, k) => {
    const r = g.ids[k], sub = many ? `_${k + 1}` : '';
    const sb = s => s.replace(/\b([HTUVEG])\b/g, `$1${sub}`);
    const sign = r.sign === 0 ? `The sign of $${sb('H')}$ is not needed: the check below covers both signs.`
      : r.signHow === 'definite' ? `$${sb('H')} > 0$ everywhere: as a quadratic in $${nm('y')}$ its discriminant is negative.`
      : `$${sb('H')} ${r.sign > 0 ? '>' : '<'} 0$ on every integer solution: for $|${nm('x')}| \\ge ${r.X0}$ the equation has a single real root in $${nm('y')}$, on that side of $${sb('H')} = 0$; for smaller $|${nm('x')}|$ every integer solution was found and checked (there are none).`;
    const p = r.primes;
    return `<p>${many ? `<b>Identity ${k + 1}.</b> ` : ''}${richInline(`On every integer solution, $${sb('H')}\\cdot ${sb('T')} = ${sb('U')}^2 ${dTerm(I.d, sb('V'))}$, where`)}</p>` +
      `<ul class="steps" style="overflow-x:auto"><li>${tex(sb('H'))} = ${pt(I.H)}</li><li>${tex(sb('T'))} = ${pt(I.T)}</li><li>${tex(sb('U'))} = ${pt(I.U)}</li><li>${tex(sb('V'))} = ${pt(I.V)}</li></ul>` +
      rich(`(Checked: $${sb('H')}${sb('T')} - ${sb('U')}^2 ${I.d < 0 ? '+ ' + (-I.d) : '- ' + (I.d === 1 ? '' : I.d)}${sb('V')}^2$ is a multiple of the equation.) ${sign}`) +
      `<p>${richInline(`Bézout: $${sb('E')}\\,${sb('U')} + ${sb('G')}\\,${sb('V')}${I.J || I.N ? ` + ${sb('J')}\\,${sb('H')} + ${sb('N')}\\,${sb('T')}` : ''} = ${I.c}${(I.Rf || []).map(f => '\\cdot(' + f.replace(/\*/g, '').replace(/\b([xy])\b/g, (m, v) => nm(v)) + ')').join('')}$ on every solution, with`)}</p><ul class="steps" style="overflow-x:auto"><li>${tex(sb('E'))} = ${pt(I.E)}</li><li>${tex(sb('G'))} = ${pt(I.G)}</li>${I.J ? `<li>${tex(sb('J'))} = ${pt(I.J)}</li>` : ''}${I.N ? `<li>${tex(sb('N'))} = ${pt(I.N)}</li>` : ''}</ul>` +
      (I.nz ? `<p>${richInline(`Nonvanishing: $${sb('K')}\\,${sb('U')} + ${sb('L')}\\,${sb('V')} = ${sb('S')}$ on every solution, where`)}</p><ul class="steps" style="overflow-x:auto"><li>${tex(sb('K'))} = ${pt(I.nz.K)}</li><li>${tex(sb('L'))} = ${pt(I.nz.L)}</li><li>${tex(sb('S'))} = ${pt(I.nz.S)}</li></ul>` + rich(`$${sb('S')}$ has no integer zero, so $${sb('U')}$ and $${sb('V')}$ never vanish together and $${sb('H')}${sb('T')} = ${sb('U')}^2 ${dTerm(I.d, sb('V'))} \\ne 0$.`) : '') +
      rich(`So a prime $p$ with $\\left(\\tfrac{${-I.d}}{p}\\right) = -1$ dividing ${I.J || I.N ? `all of $${sb('H')}$, $${sb('T')}$, $${sb('U')}$, $${sb('V')}$` : `$${sb('U')}$ and $${sb('V')}$`} divides $${I.c}$${(I.Rf || []).length ? ' (a prime dividing the common factor has $\\left(\\tfrac{' + (-I.d) + '}{p}\\right) = 1$, apart from a few small ones, included below)' : ''}: ${p.length ? `the only candidate${p.length > 1 ? 's are' : ' is'} $p = ${p.join(', ')}$, and modulo ${p.length > 1 ? 'each' : 'it'} the equation, $${sb('H')}$, $${sb('T')}$, $${sb('U')}$ and $${sb('V')}$ have no common zero.` : 'no prime qualifies.'}`);
  });
  const hz = many ? 'one of the identities has' : 'the identity has';
  return `<div class="card"><h4>Quadratic certificate${tipBtn('quadratic-certificate')} ${badge('none', 'proof')}</h4>` + parts.join('') +
    '<p><b>Reciprocity.</b></p>' + rich(`Let $H_0$ be the part of $|H|$ prime to $2d$. Running over every solution modulo $${g.mods.join(',\\ ')}$, ${hz} $\\left(\\tfrac{-d}{H_0}\\right) = -1$. By quadratic reciprocity (Grechuk–Go, Proposition 2) some odd prime $p$ with $\\left(\\tfrac{-d}{p}\\right) = -1$ then divides $H$, $T$, $U$ and $V$ (and $HT = U^2 + dV^2 \\ne 0$: $U = V = 0$ would make the right side of the Bézout identity vanish, or contradict the nonvanishing identity). That is impossible by the above, so there are no integer solutions.`) +
    `<p class="note">Source: ${esc(c.src)}. The Analyzer re-checks every step.</p><ul class="refs">${refItem('grechukgo26')}</ul></div>`;
}
function safeExprTex(s) { const p = DE.parseEquation(String(s)); if (p.ok) return tex(p.latex.replace(/ = 0$/, '')); return `<code>${esc(s)}</code>`; }

/* ---------------- knowledge log (db) ---------------- */
let unsubLog = null, logTimer = null;
function subscribeLog() {
  if (!db || unsubLog) return;
  logTimer = setTimeout(() => { if (!S.kbLoaded) { $('#logList').innerHTML = '<p class="empty">The log can\'t be reached yet.</p>'; } }, 10000);
  try {
    unsubLog = db.collection('kb').orderBy('created', 'desc').limit(500).onSnapshot(snap => {
      if (!snap.metadata.fromCache) clearTimeout(logTimer); S.kbLoaded = true;
      S.kb = snap.docs.map(d => Object.assign({ id: d.id }, d.data())); renderLog(); renderSolutions(); plotDraw();
    }, err => { clearTimeout(logTimer); $('#logList').innerHTML = `<p class="empty">Log unavailable (${esc(err.code)}).</p>`; });
  } catch (e) { $('#logList').innerHTML = '<p class="empty">Log unavailable.</p>'; }
}
function renderLog() {
  const el = $('#logList'); if (!el) return;
  if (!db) { el.innerHTML = `<p class="empty">${hasClaude ? (S.dbChecked ? 'The log needs Claude\'s storage, which is not available in this view.' : 'Loading…') : 'Open the Analyzer inside Claude to keep a shared log.'}</p>`; return; }
  const entryBody = k => `<span class="d">${esc(k.created || '')}</span> ${badge(k.proposedStatus === 'verified' || k.status === 'verified' ? 'ok' : 'open', k.proposedStatus || k.status || 'note')}<br>${esc(k.text || '')}${k.eqTex ? `<div style="font-size:16px">${tex(k.eqTex)}</div>` : ''}${k.source ? `<div class="note">Source: ${/^https:\/\//.test(k.source) ? httpsLink(k.source, k.source) : esc(k.source)}</div>` : ''}${k.assessment ? `<div class="note rich">${rich(k.assessment)}</div>` : ''}`;
  const queue = S.isOwner ? S.pendingAll.filter(i => i.status === 'pending') : [];
  const mine = S.isOwner ? [] : (S.myPending || []).slice().reverse();
  const head = (queue.length ? `<h3>Waiting for approval (${queue.length})</h3>` + queue.map(i => `<div class="logentry"><span class="note">From visitor ${esc(String(i.uid).slice(0, 8))}, ${esc(i.submitted || '')}</span><br>${entryBody(i)}<div class="row"><button class="am-btn" data-pend="${esc(i.pid)}" data-uid="${esc(i.uid)}" data-ok="1">Approve</button><button class="am-btn" data-pend="${esc(i.pid)}" data-uid="${esc(i.uid)}" data-ok="0">Reject</button></div></div>`).join('') : '')
    + (mine.length ? `<h3>Your submissions</h3>` + mine.map(i => `<div class="logentry">${badge(i.status === 'approved' ? 'complete' : i.status === 'rejected' ? 'none' : 'open', i.status)} ${entryBody(i)}</div>`).join('') : '')
    + ((queue.length || mine.length) ? '<h3>Entries</h3>' : '');
  if (!S.kb.length) { el.innerHTML = head + '<p class="empty">Nothing yet. Verified solutions, references and notes will appear here, dated.</p>'; return; }
  el.innerHTML = head + S.kb.map(k => `<div class="logentry">${S.isOwner ? `<button class="am-btn x" data-kbdel="${esc(k.id)}" aria-label="Remove entry">Remove</button>` : ''}<span class="d">${esc(k.created || '')}</span> ${badge(k.status === 'verified' ? 'ok' : k.status === 'refuted' ? 'bad' : 'open', k.status || 'note')}<br>${esc(k.text || '')}${k.eqTex ? `<div style="font-size:16px">${tex(k.eqTex)}</div>` : ''}${k.source ? `<div class="note">Source: ${/^https:\/\//.test(k.source) ? httpsLink(k.source, k.source) : esc(k.source)}</div>` : ''}${k.assessment ? `<div class="note rich">${rich(k.assessment)}</div>` : ''}</div>`).join('');
}
/* Visitors' entries wait in pending/<their user id> (an array of items) until the owner, or Claude acting for the
   owner through the db tools, approves them into kb. Rules: pending: read admin, write owner; pending/{self}: read
   and write by its author. See NOTES.md, "Pending log entries". */
S.myPending = []; S.pendingAll = []; S.isOwner = false;
const kbView = () => S.kb.concat((S.myPending || []).filter(i => i.status === 'pending').map(i => Object.assign({}, i, { status: i.proposedStatus || 'note' })));
let unsubPending = null, unsubMine = null;
async function subscribePending() {
  if (!db) return;
  if (!unsubPending) try { // only the owner (or an Editor) can read the whole queue; anyone else gets an error and stays a visitor
    unsubPending = db.collection('pending').onSnapshot(snap => {
      S.isOwner = true; S.ownerChecked = true; S.pendingAll = [];
      snap.docs.forEach(d => { const items = (d.data() || {}).items; if (Array.isArray(items)) items.forEach(i => S.pendingAll.push(Object.assign({ uid: d.id }, i))); });
      renderLog();
    }, () => { S.isOwner = false; S.ownerChecked = true; renderLog(); });
  } catch (e) { /* visitor */ }
  if (!user || unsubMine) return;
  try { const id = await user.id(); if (!id) return; S.myId = id;
    unsubMine = db.doc('pending/' + id).onSnapshot(d => { S.myPending = (d.exists && Array.isArray((d.data() || {}).items)) ? d.data().items : []; renderLog(); renderSolutions(); plotDraw(); }, () => {});
  } catch (e) { /* signed out */ }
}
async function pendingWrite(mutate) { // read-modify-write of the visitor's own pending doc
  if (!user) throw new Error('Sign in to Claude to send entries to the log.');
  const id = S.myId || await user.id(); S.myId = id; const ref = db.doc('pending/' + id);
  const snap = await ref.get(); const items = snap.exists && Array.isArray((snap.data() || {}).items) ? snap.data().items.slice() : [];
  const out = mutate(items);
  try { await ref.set({ items: out }); } catch (e) { // people who can only view the Analyzer cannot write any data (a Claude rule, whatever the page allows)
    throw new Error(/permission|denied|not.?found|forbidden|refus/i.test(String(e && (e.code || e.message))) ? 'only people the owner has added as contributors can send entries to the log.' : (e && e.message) || 'the log could not be reached.'); }
  S.myPending = out; return out;
}
async function addKB(entry) {
  if (!db && IN_CLAUDE) throw new Error('The log is not available in this view.');
  if (entry.kind === 'solution' && kbView().some(k => k.kind === 'solution' && k.eqKey === entry.eqKey && Array.isArray(k.values) && k.values.join(',') === entry.values.join(','))) return null;
  const body = Object.assign({ created: today(), by: 'user', status: 'note' }, entry);
  if (S.ran && body.eqKey && !body.lines) { body.lines = S.ran.l.slice(); body.cons = S.ran.c.slice(); } // lets a reviewer rebuild the problem
  if (!IN_CLAUDE) { S.kb = [Object.assign({ id: 'local' + S.kb.length }, body)].concat(S.kb); return null; }
  const clean = JSON.parse(JSON.stringify(body));
  if (S.isOwner) return db.collection('kb').add(clean);
  if (!S.ownerChecked) { try { return await db.collection('kb').add(clean); } catch (e) { /* not the owner: queue it */ } }
  const pid = 'p' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  await pendingWrite(items => items.concat([Object.assign({}, clean, { pid, proposedStatus: clean.status, status: 'pending', submitted: today() })]).slice(-200));
  renderLog();
  return { pending: true, update: f => pendingWrite(items => items.map(i => i.pid === pid ? Object.assign({}, i, f.status ? { proposedStatus: f.status } : {}, f.assessment ? { assessment: f.assessment } : {}) : i)) };
}
const savedWord = r => r && r.pending ? 'sent to the log for approval' : 'logged';
async function decidePending(uid, pid, approve) { // owner only
  const ref = db.doc('pending/' + uid); const snap = await ref.get(); if (!snap.exists) return;
  const items = Array.isArray(snap.data().items) ? snap.data().items : []; const it = items.find(i => i.pid === pid); if (!it || it.status !== 'pending') return;
  if (approve) {
    const k = Object.assign({}, it, { status: it.proposedStatus || 'note', approved: today(), submittedBy: uid });
    delete k.pid; delete k.proposedStatus; delete k.uid;
    await db.collection('kb').add(JSON.parse(JSON.stringify(k)));
  }
  await ref.set({ items: items.map(i => i.pid === pid ? Object.assign({}, i, { status: approve ? 'approved' : 'rejected', decided: today() }) : i) });
}
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-pend]'); if (!b || !db || !S.isOwner) return;
  b.disabled = true; try { await decidePending(b.dataset.uid, b.dataset.pend, b.dataset.ok === '1'); } catch (err) { b.disabled = false; b.textContent = 'Failed: ' + err.message; }
});
document.addEventListener('click', async e => {
  const d = e.target.closest('[data-kbdel]'); if (d && db) { try { await db.doc('kb/' + d.dataset.kbdel).delete(); } catch (err) { /* ignore */ } }
});
$('#noteAdd').addEventListener('click', async () => {
  const text = $('#noteText').value.trim(); if (!text) return; const msg = $('#noteMsg');
  try { const r = await addKB({ kind: 'note', text: `${today()}: ${text}`, source: $('#noteSrc').value.trim(), status: 'note' }); $('#noteText').value = ''; $('#noteSrc').value = ''; msg.textContent = r && r.pending ? 'Sent for approval.' : 'Added.'; msg.className = 'msg'; }
  catch (err) { msg.textContent = 'Not saved: ' + err.message; msg.className = 'msg bad'; }
});
const eqLabel = P => P.src.join(',\\ ');
function autoLog() { // store Claude's verified solutions that nothing else had found
  if (!db || !S.claude) return; const P = S.P; const key = DE.eqKey(P);
  const known = new Set(allSolutions().filter(s => [...s.src].some(x => x !== 'Claude')).map(s => s.vals.join(',')));
  for (const s of S.claude.sols) if (s.ok && !known.has(s.vals.join(','))) {
    addKB({ kind: 'solution', eqKey: key, eqTex: eqLabel(P), domain: S.domain, values: s.vals, status: 'verified', by: 'Claude', text: `${today()}: Claude found ${S.domain === 'Z' ? 'an integer' : 'a rational'} solution (${s.vals.join(', ')}), verified by exact substitution.`, source: 'Claude (' + S.tier + ' tier)' }).catch(() => {});
  }
}
async function saveReport(o) { if (!db) return; try { await db.doc('reports/' + DE.hashKey(DE.eqKey(S.P) + '|' + S.domain + '|' + JSON.stringify(userCons()))).set({ created: today(), tier: S.tier, eq: DE.problemText(S.P), json: JSON.stringify(o).slice(0, 200000) }); } catch (e) { /* non-fatal */ } }
async function loadCachedReport() { S.cachedReport = null; if (!db || !S.P || !S.P.ok) return; const id = S.runId; try { const snap = await db.doc('reports/' + DE.hashKey(DE.eqKey(S.P) + '|' + S.domain + '|' + JSON.stringify(userCons()))).get(); if (id === S.runId && snap.exists) { S.cachedReport = snap.data(); renderClaudePanel(); } } catch (e) { /* ignore */ } }

/* ---------------- disagree / contribute ---------------- */
function renderContribute() { // keeps what the visitor is typing across re-renders (a search finishing re-renders the report)
  const keep = ['cKind', 'cText', 'cSrc'].map(id => { const x = $('#' + id); return x && x.type !== 'hidden' ? [id, x.value] : null; }).filter(Boolean);
  const key0 = S.contribKey; S.contribKey = S.X ? 'x:' + S.X.X.tex : S.P && S.P.ok ? DE.eqKey(S.P) : null;
  const m0 = $('#cMsg'), msg = m0 ? [m0.className, m0.innerHTML] : null; // and the answer to what they last submitted
  renderContribute0();
  if (key0 === S.contribKey) { for (const [id, v] of keep) { const x = $('#' + id); if (x) x.value = v; } const m1 = $('#cMsg'); if (m1 && msg) { m1.className = msg[0]; m1.innerHTML = msg[1]; } }
}
// "Submit a solution or a comment": on every result, settled ones too (Alon, 2026-12-10)
// The visitor types the variable names and order shown under Unknowns.
// The solver can store a permutation under standard names.
function submittedTuple(text) {
  const P = S.P, entered = S.P0 || P;
  let v;
  if (P.lifted) { const PF = P.lifted.full, w = DE.parseAssignment(PF, text), chk = DE.verify(PF, w); // typed for every unknown, free ones included
    if (!chk.ok) { const e = new Error(chk.why.join('; ')); e.fails = true; throw e; }
    v = P.lifted.keep.map(i => w[i]); S.lastSubmitted = w.map(DE.rstr); }
  else v = DE.parseAssignment(entered, text);
  if (!S.back) return v;
  const names = entered.vars.map(n => S.back[n] || n);
  return P.vars.map(n => v[names.indexOf(n)]);
}
function renderContribute0() {
  const P = S.P, el = $('#contribute'); if (!S.X && !(P && P.ok)) { el.innerHTML = ''; return; }
  const vars = (S.X ? S.X.X : P.lifted ? P.lifted.full : S.P0 || P).vars;
  const hint = 'Values in order (' + vars.join(', ') + ') or ' + vars.map((v, i) => v + '=' + (2*i+3)).join(', ');
  if (!IN_CLAUDE || S.X) { // no shared log here (affinemess.com), or variables in exponents: a solution is checked on the spot
    el.innerHTML = offer({ x: 'contribute', title: 'Submit a solution', get: 'An exact check of your solution by substitution. A verified solution joins the list for this visit.',
      why: `The Analyzer may have missed a solution, and a list it did not prove complete can always grow.${IN_CLAUDE ? '' : ' Comments and references can be sent from the Analyzer inside Claude, which keeps a shared log.'}`,
      body: `<div class="form"><input type="hidden" id="cKind" value="solution"><input type="hidden" id="cSrc" value="">
    <label for="cText">Values in order (${esc(vars.join(', '))}) or named assignments</label>
    <textarea class="am-input" id="cText" placeholder="${esc(hint)}"></textarea>
    <div class="btns"><button class="am-btn" id="cSubmit">Check my solution</button><span class="msg" id="cMsg"></span></div></div>` });
    return;
  }
  const key = DE.eqKey(P); const mine = kbView().filter(k => k.eqKey === key && k.kind !== 'solution');
  el.innerHTML = offer({ x: 'contribute', title: 'Submit a solution or a comment', get: 'A solution is checked on the spot by exact substitution and joins the list. A reference, an argument or any other comment is logged for this equation and can be sent to Claude for an assessment.',
    why: 'You may know something the Analyzer does not: a solution it missed, a paper, a proof that there are no more.',
    body: `<div class="form"><div class="row"><select class="am-input" id="cKind"><option value="solution">A solution</option><option value="reference">A reference</option><option value="argument">An argument / proof</option><option value="other">Something else</option></select></div>
    <textarea class="am-input" id="cText" aria-label="Solution or comment" placeholder="${esc(hint)}, or a comment"></textarea>
    <input class="am-input wide" id="cSrc" placeholder="Source (optional): a link or citation">
    <div class="btns"><button class="am-btn" id="cSubmit">Check &amp; save</button>${sample ? '<button class="am-btn" id="cAsk">Ask Claude to assess</button>' : ''}<span class="msg" id="cMsg"></span></div></div>
    ${mine.length ? `<span class="am-label lab">Logged for this equation</span>${mine.map(k => `<div class="logentry"><span class="d">${esc(k.created)}</span> ${badge(k.status === 'supported' ? 'ok' : k.status === 'refuted' ? 'bad' : 'open', k.status)}<br>${esc(k.text)}${k.assessment ? `<div class="note rich">Claude: ${rich(k.assessment)}</div>` : ''}</div>`).join('')}` : ''}` });
}
document.addEventListener('click', async e => {
  if (e.target.id !== 'cSubmit' && e.target.id !== 'cAsk') return;
  const P = S.P; const kind = $('#cKind').value, text = $('#cText').value.trim(), src = $('#cSrc').value.trim(), msg = $('#cMsg');
  if (!text) return;
  const say = (t, bad) => { msg.textContent = t; msg.className = 'msg' + (bad ? ' bad' : ''); };
  if (S.dirty && kind === 'solution') { say('Analyze your edited equation before checking a solution.', true); return; }
  if (S.X) { // variables in exponents: checked against the equation as analyzed, kept for this visit
    const X = S.X.X; let vals;
    try {
      const tuple = DE.parseAssignment(X, text);
      if (!tuple.every(DE.rIsInt)) throw new Error('expected integers');
      vals = tuple.map(DE.rstr);
    } catch (err) { say('Could not read the values: ' + err.message + '.', true); return; }
    const res = DE.xVerify(X, vals.map(BigInt));
    if (!res.ok) { say(`That does not check out: ${res.why.join('; ') || 'the two sides differ'}.`, true); return; }
    (S.X.user = S.X.user || []).push(vals.map(x => BigInt(x).toString())); const shown = vals.map(x => BigInt(x).toString()).join(', ');
    renderAll(); plotDraw(); const m2 = $('#cMsg'); if (m2) m2.textContent = `Verified: (${shown}) is a solution. Added to the list for this visit.`; return;
  }
  const key = DE.eqKey(P);
  if (kind === 'solution' && e.target.id === 'cSubmit') {
    let vals; try { vals = submittedTuple(text); } catch (err) { say(err.fails ? `That does not check out: ${err.message}.` : 'Could not read the values: ' + err.message + '. Try (3, 5) or x=3, y=5.', true); return; }
    const v = DE.verify(P, vals); const tup = vals.map(DE.rstr);
    if (!v.ok) { say(`That does not check out: ${v.why.join('; ')}.`, true); return; }
    say(`Verified: (${(P.lifted ? S.lastSubmitted : enteredTuple(tup)).join(', ')}) is a solution.${IN_CLAUDE ? '' : ' Added to the list for this visit.'}`);
    try { const r = await addKB({ kind: 'solution', eqKey: key, eqTex: eqLabel(P), domain: S.domain, values: tup, status: 'verified', by: 'user', text: `${today()}: added ${S.domain === 'Z' ? 'an integer' : 'a rational'} solution (${tup.join(', ')}), verified by exact substitution.`, source: src }); if (r && r.pending) say(`Verified: (${tup.join(', ')}) is a solution, and it was sent to the log for approval.`); } catch (err) { say('Verified, but not saved: ' + err.message, true); }
    renderSolutions(); plotDraw(); return;
  }
  let ref = null;
  try { ref = await addKB({ kind, eqKey: key, eqTex: eqLabel(P), domain: S.domain, status: 'pending', by: 'user', text: `${today()}: ${kind}: ${text}`, source: src }); say(ref && ref.pending ? 'Sent to the log for approval.' : 'Logged.'); } catch (err) { say('Not saved: ' + err.message, true); }
  if (e.target.id === 'cAsk' && sample) {
    say('Asking Claude…');
    try {
      const prompt = `A user of the Diophantine Analyzer disagrees with or adds to the analysis. Assess the claim carefully and honestly.\n\nPROBLEM (${S.domain === 'Z' ? 'integers' : 'rationals'}; constraints: ${Object.keys(userCons()).filter(k => userCons()[k]).join(', ') || 'none'}):\n${DE.problemText(P)}\n\nENGINE FINDINGS:\n${engineSummary()}\n\nCLAIM (${kind}): ${text}\nSOURCE: ${src || 'none given'}\n\nUse verify_solution for any concrete solution and check_identity for algebra. Reply with only JSON: {"verdict": "supported|refuted|uncertain", "reasoning": "2-6 sentences, LaTeX in $...$", "verified_solutions": [{"values": {}}]}`;
      const out = await sample.json(prompt, { tools: claudeTools(), modelTier: S.tier });
      const vd = ['supported', 'refuted', 'uncertain'].includes(out.verdict) ? out.verdict : 'uncertain';
      msg.className = 'msg rich' + (vd === 'refuted' ? ' bad' : ''); msg.innerHTML = `<b>Claude: ${esc(vd)}.</b> ` + rich(out.reasoning || '').replace(/^<p>|<\/p>$/g, '');
      if (ref) await ref.update({ status: vd, assessment: String(out.reasoning || '').slice(0, 4000) });
      if (Array.isArray(out.verified_solutions)) for (const s of out.verified_solutions) { try { const vals = DE.parseAssignment(P, s.values || s); if (DE.verify(P, vals).ok) await addKB({ kind: 'solution', eqKey: key, eqTex: eqLabel(P), domain: S.domain, values: vals.map(DE.rstr), status: 'verified', by: 'Claude', text: `${today()}: solution (${vals.map(DE.rstr).join(', ')}) from assessing a user's claim, verified by exact substitution.`, source: src }); } catch (_) { /* skip */ } }
    } catch (err) { say((err && ERRCOPY[err.code]) || (err && err.message) || 'Claude could not assess this.', true); }
  }
});

/* ---------------- log drawer ---------------- */
(function () {
  const btn = $('#logBtn'), pane = $('#logpane');
  if (!IN_CLAUDE) { btn.hidden = true; pane.remove(); return; }
  const set = open => { pane.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); pane.setAttribute('aria-hidden', !open); if (open) { const a = $('#am-about'); a.classList.remove('open'); a.setAttribute('aria-hidden', 'true'); } };
  btn.addEventListener('click', () => set(!pane.classList.contains('open')));
  $('#logClose').addEventListener('click', () => set(false));
  addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  document.querySelector('[data-am-about]').addEventListener('click', () => set(false));
})();

/* ---------------- examples drawer ---------------- */
(function examplesDrawer() {
  const btn = $('#exBtn'), pane = $('#expane'), list = $('#exList'), q = $('#exSearch');
  const label = Object.fromEntries(EX_SECTIONS.concat(EX_EXTRA).map(t => [t.k, t.l]));
  const CONTEX = { positive: () => 'positive', nonneg: () => tex('\\ge 0'), nonzero: () => tex('\\ne 0'), distinct: () => 'distinct', primitive: () => tex('\\gcd = 1') };
  let tag = '', drawn = '';
  const eqTex = s => { const p = DE.parseEquation(s); return p.ok ? tex(p.latex) : `<span class="mono">${esc(s)}</span>`; };
  const hay = x => (x.t + ' ' + x.n + ' ' + x.e.join(' ') + ' ' + x.g.map(g => label[g]).join(' ')).toLowerCase().replace(/[$\\{}]/g, '');
  function cardHtml(x, i, sec) {
    const eqs = x.e.slice(0, 3).map(s => `<span class="ex-eq">${eqTex(s)}</span>`).join('') + (x.e.length > 3 ? `<span class="ex-more">and ${x.e.length - 3} more equations</span>` : '');
    const setting = [x.d === 'Q' ? 'over ' + tex('\\mathbb{Q}') : ''].concat(Object.keys(x.c || {}).filter(k => x.c[k]).map(k => CONTEX[k]())).filter(Boolean);
    const tags = x.g.filter(g => g !== sec && g !== tag).map(g => label[g]);
    return `<button type="button" class="ex" data-ex="${i}"><span class="ex-t">${richInline(x.t)}</span>${eqs}<span class="ex-n">${richInline(x.n)}</span>` +
      (setting.length || tags.length ? `<span class="ex-m">${setting.length ? `<span class="ex-set">${setting.join(' · ')}</span>` : ''}${tags.map(t => `<span>${esc(t)}</span>`).join('')}</span>` : '') + '</button>';
  }
  function draw() {
    const words = q.value.toLowerCase().split(/\s+/).filter(Boolean);
    const key = tag + '|' + words.join(' ') + '|' + (window.katex ? 1 : 0) + (window.__katexCss ? 1 : 0); if (key === drawn) return; drawn = key;
    const hit = EXAMPLES.map((x, i) => [x, i]).filter(([x]) => (!tag || x.g.includes(tag)) && words.every(w => hay(x).includes(w)));
    const count = k => EXAMPLES.filter(x => x.g.includes(k)).length;
    const chip = (k, l, n) => `<button type="button" class="am-btn${tag === k ? ' is-on' : ''}" data-tag="${k}" aria-pressed="${tag === k}">${esc(l)} <span class="ex-c">${n}</span></button>`;
    $('#exKinds').innerHTML = chip('', 'All', EXAMPLES.length) + EX_SECTIONS.map(t => chip(t.k, t.l, count(t.k))).join('');
    $('#exExtra').innerHTML = EX_EXTRA.map(t => chip(t.k, t.l, count(t.k))).join('');
    // grouped by section; under a section's own tag, that section's examples come first and the rest follow as "Related"
    const groups = [];
    const own = EX_SECTIONS.find(t => t.k === tag);
    if (own) {
      const mine = hit.filter(([x]) => x.g[0] === tag), rest = hit.filter(([x]) => x.g[0] !== tag);
      if (mine.length) groups.push({ h: own.l, b: own.b, sec: tag, rows: mine });
      if (rest.length) groups.push({ h: 'Related, from other sections', sec: '', rows: rest });
    } else for (const t of EX_SECTIONS) { const rows = hit.filter(([x]) => x.g[0] === t.k); if (rows.length) groups.push({ h: t.l, b: tag || words.length ? '' : t.b, sec: t.k, rows }); }
    $('#exCount').textContent = hit.length === EXAMPLES.length ? `${hit.length} examples` : `${hit.length} of ${EXAMPLES.length} examples`;
    list.innerHTML = groups.length ? groups.map(g => `<h3>${esc(g.h)}</h3>${g.b ? `<p class="ex-b">${richInline(g.b)}</p>` : ''}<div class="ex-grid">${g.rows.map(([x, i]) => cardHtml(x, i, g.sec)).join('')}</div>`).join('')
      : '<p class="empty">No example matches. Clear the search or choose another tag.</p>';
  }
  const set = open => {
    pane.classList.toggle('open', open); btn.setAttribute('aria-expanded', open); pane.setAttribute('aria-hidden', !open);
    if (open) { for (const id of ['#am-about', '#logpane']) { const a = $(id); if (a) { a.classList.remove('open'); a.setAttribute('aria-hidden', 'true'); } }
      for (const b of [document.querySelector('[data-am-about]'), $('#logBtn')]) if (b) b.setAttribute('aria-expanded', 'false');
      draw(); pane.scrollTop = 0; }
  };
  btn.addEventListener('click', () => set(!pane.classList.contains('open')));
  $('#exClose').addEventListener('click', () => set(false));
  addEventListener('keydown', e => { if (e.key === 'Escape') set(false); });
  for (const b of [document.querySelector('[data-am-about]'), $('#logBtn')]) if (b) b.addEventListener('click', () => set(false));
  addEventListener('katex-ready', () => { if (pane.classList.contains('open')) draw(); });
  q.addEventListener('input', draw);
  pane.addEventListener('click', e => {
    const t = e.target.closest('[data-tag]'); if (t) { tag = t.dataset.tag; draw(); const f = pane.querySelector(`[data-tag="${tag}"]`); if (f) f.focus(); return; }
    const x = e.target.closest('[data-ex]'); if (x) { set(false); loadExample(+x.dataset.ex); btn.focus(); }
  });
  if (location.hash === '#examples') set(true);
})();

/* ---------------- picture: real locus + solutions ---------------- */
/* Two views. "Shape": equal scales, framed on the curve's landmarks (points with horizontal or vertical
   tangents, singular points, axis crossings) plus the small solutions near them. "All points": a signed-log
   (asinh) scale on each axis, scaled independently, so huge and tiny solutions share one picture. */
const cv = $('#plot'), ctx2 = cv.getContext('2d');
const V = { mode: 'shape', cx: 0, cy: 0, sx: 24, sy: 24, ok: false, ax: 0, ay: 1, z: -1, feats: [] };
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const Tf = v => V.mode === 'all' ? Math.asinh(v) : v, Ti = u => V.mode === 'all' ? Math.sinh(u) : u;
// Excluded points on the curve (a denominator vanishes there), computed once per problem and chart from the equations
// themselves, not from the pixel grid, so the hollow circles do not depend on the zoom. For a denominator G linear in one
// coordinate, G = g1 u + g0 with u that coordinate: substitute u = -g0/g1 into F (times g1^deg) and take the real roots of
// the resulting polynomial in the other coordinate. Returns null when some pair cannot be done this way.
const upMul = (A, B) => { const r = Array(A.length + B.length - 1).fill(0); A.forEach((a, i) => B.forEach((b, j) => { r[i + j] += a * b; })); return r; };
const upAdd = (A, B) => { const r = Array(Math.max(A.length, B.length)).fill(0); A.forEach((a, i) => { r[i] += a; }); B.forEach((b, i) => { r[i] += b; }); return r; };
const upPow = (A, k) => { let r = [1]; for (let i = 0; i < k; i++) r = upMul(r, A); return r; };
function upRealRoots(c) { // real roots of sum c[i] t^i (Durand–Kerner, then Newton polish)
  c = c.slice(); while (c.length && Math.abs(c[c.length - 1]) < 1e-12 * Math.max(1, ...c.map(Math.abs))) c.pop();
  const n = c.length - 1; if (n < 1) return []; const lead = c[n]; const a = c.map(x => x / lead);
  let z = Array.from({ length: n }, (_, k) => [Math.cos(2 * Math.PI * k / n + 0.4) * (1 + Math.max(...a.map(Math.abs))), Math.sin(2 * Math.PI * k / n + 0.4) * (1 + Math.max(...a.map(Math.abs)))]);
  const mul = (p, q) => [p[0] * q[0] - p[1] * q[1], p[0] * q[1] + p[1] * q[0]], div = (p, q) => { const d = q[0] * q[0] + q[1] * q[1] || 1e-300; return [(p[0] * q[0] + p[1] * q[1]) / d, (p[1] * q[0] - p[0] * q[1]) / d]; };
  const ev = w => { let r = [1, 0]; for (let i = n - 1; i >= 0; i--) { r = mul(r, w); r[0] += a[i]; } return r; };
  for (let it = 0; it < 500; it++) { let mv = 0; z = z.map((w, i) => { let den = [1, 0]; z.forEach((v, j) => { if (j !== i) den = mul(den, [w[0] - v[0], w[1] - v[1]]); }); const d = div(ev(w), den); mv = Math.max(mv, Math.hypot(d[0], d[1])); return [w[0] - d[0], w[1] - d[1]]; }); if (mv < 1e-14) break; }
  const f = t => c.reduceRight((s, x) => s * t + x, 0), df = t => c.reduceRight((s, x, i) => i ? s * t + i * x : s, 0) / t || c.slice(1).reduceRight((s, x, i) => s * t + (i + 1) * x, 0);
  const out = [];
  for (const [re, im] of z) { if (Math.abs(im) > 1e-6 * (1 + Math.abs(re))) continue; let t = re; for (let k = 0; k < 30; k++) { const d1 = c.slice(1).reduceRight((s, x, i) => s * t + (i + 1) * x, 0); if (!d1) break; const st = f(t) / d1; t -= st; if (Math.abs(st) < 1e-15 * (1 + Math.abs(t))) break; } if (!out.some(u => Math.abs(u - t) < 1e-9 * (1 + Math.abs(t)))) out.push(t); }
  return out;
}
let HOLES_CACHE = { key: null, pts: null };
function exactHoles(P) {
  const key = (S.ranLines || '') + '|' + V.ax + ',' + V.ay + ',' + V.z + (V.sum ? 's' : ''); if (HOLES_CACHE.key === key) return HOLES_CACHE.pts;
  let pts = [];
  try {
    for (const ex of P.exclusions) { const G = plotTerms({ terms: ex }); if (!G.length) continue;
      const dA = Math.max(...G.map(t => t.a)), dB = Math.max(...G.map(t => t.b)); const lin = dA === 1 ? 'a' : dB === 1 ? 'b' : null; if (!lin) { pts = null; break; }
      const oth = lin === 'a' ? 'b' : 'a';
      let g1 = [0], g0 = [0]; for (const t of G) { const mono = Array(t[oth] + 1).fill(0); mono[t[oth]] = t.c; if (t[lin]) g1 = upAdd(g1, mono); else g0 = upAdd(g0, mono); }
      for (const eq of P.eqs) { const F = plotTerms(eq); if (!F.length) continue; const d = Math.max(...F.map(t => t[lin]));
        let H = [0]; for (const t of F) { const mono = Array(t[oth] + 1).fill(0); mono[t[oth]] = t.c; H = upAdd(H, upMul(mono, upMul(upPow(g0.map(x => -x), t[lin]), upPow(g1, d - t[lin])))); }
        const sc = Math.max(1, ...H.map(Math.abs)); if (H.every(x => Math.abs(x) < 1e-9 * sc)) { pts = null; break; }
        for (const r of upRealRoots(H)) { const v1 = g1.reduceRight((s, x) => s * r + x, 0), v0 = g0.reduceRight((s, x) => s * r + x, 0); if (Math.abs(v1) < 1e-12) continue;
          const u = -v0 / v1; const pt = lin === 'a' ? [u, r] : [r, u]; if (!pts.some(q => Math.hypot(q[0] - pt[0], q[1] - pt[1]) < 1e-7 * (1 + Math.hypot(...pt)))) pts.push(pt); } }
      if (pts === null) break; }
  } catch (e) { pts = null; }
  HOLES_CACHE = { key, pts }; return pts;
}
function plotTerms(eq) { // numeric terms in the two plotted coordinates (chart z = 1 for projective curves)
  if (V.sum) { // chart x + y + z = 1: substitute z = 1 - x - y and expand
    const M = new Map(); const put = (a, b, c) => { const k = a + ',' + b; M.set(k, (M.get(k) || 0) + c); };
    const binom = (n, k) => { let r = 1; for (let i = 0; i < k; i++) r = r * (n - i) / (i + 1); return r; };
    for (const t of eq.terms) { if (t.e.some((k, i) => k && i !== V.ax && i !== V.ay && i !== V.z)) continue; const a = t.e[V.ax] || 0, b = t.e[V.ay] || 0, k = t.e[V.z] || 0, c = Number(t.c);
      for (let i = 0; i <= k; i++) for (let j = 0; i + j <= k; j++) put(a + i, b + j, c * binom(k, i) * binom(k - i, j) * ((i + j) % 2 ? -1 : 1)); } // (1 - x - y)^k
    return [...M].filter(([, c]) => c).map(([key, c]) => { const [a, b] = key.split(',').map(Number); return { c, a, b, rest: false }; });
  }
  return eq.terms.map(t => ({ c: Number(t.c), a: t.e[V.ax] || 0, b: t.e[V.ay] || 0, rest: t.e.some((k, i) => k && i !== V.ax && i !== V.ay && i !== V.z) })).filter(t => !t.rest);
}
function evalD(ts, x, y) { // F, Fx, Fy, Fxx, Fxy, Fyy and a magnitude scale
  let F = 0, Fx = 0, Fy = 0, Fxx = 0, Fxy = 0, Fyy = 0, M = 0;
  for (const { c, a, b } of ts) {
    const xa = Math.pow(x, a), yb = Math.pow(y, b), v = c * xa * yb; F += v; M += Math.abs(v);
    if (a) Fx += c * a * Math.pow(x, a - 1) * yb;
    if (b) Fy += c * b * xa * Math.pow(y, b - 1);
    if (a > 1) Fxx += c * a * (a - 1) * Math.pow(x, a - 2) * yb;
    if (a && b) Fxy += c * a * b * Math.pow(x, a - 1) * Math.pow(y, b - 1);
    if (b > 1) Fyy += c * b * (b - 1) * xa * Math.pow(y, b - 2);
  }
  return { F, Fx, Fy, Fxx, Fxy, Fyy, M };
}
function landmarks(ts) {
  const out = []; const add = (x, y, kind) => { if (!isFinite(x) || !isFinite(y) || Math.abs(x) > 1e7 || Math.abs(y) > 1e7) return; if (out.some(p => Math.hypot(p.x - x, p.y - y) < 1e-6 * (1 + Math.hypot(x, y)))) return; out.push({ x, y, kind }); };
  // axis crossings: real roots of F(x, 0) and F(0, y)
  const uni = (pick) => { const c = []; for (const t of ts) { const k = pick(t); if (k === null) continue; c[k] = (c[k] || 0) + t.c; } for (let i = 0; i < c.length; i++) c[i] = c[i] || 0; return c; };
  const rr = c => { try { return realRootsNum(c); } catch (_) { return []; } };
  rr(uni(t => t.b ? null : t.a)).forEach(x => add(x, 0, 'axis'));
  rr(uni(t => t.a ? null : t.b)).forEach(y => add(0, y, 'axis'));
  // tangency / singular points: Newton on (F, Fx) and (F, Fy) from seeds at many scales
  const seeds = [[0, 0]]; for (let r = 0.25; r <= 3e4; r *= 2) for (let k = 0; k < 12; k++) seeds.push([r * Math.cos(k * Math.PI / 6 + 0.3), r * Math.sin(k * Math.PI / 6 + 0.3)]);
  for (const which of ['x', 'y']) for (const [x0, y0] of seeds) {
    let x = x0, y = y0, ok = false;
    for (let it = 0; it < 60; it++) {
      const d = evalD(ts, x, y); const G = which === 'x' ? d.Fx : d.Fy, Gx = which === 'x' ? d.Fxx : d.Fxy, Gy = which === 'x' ? d.Fxy : d.Fyy;
      const det = d.Fx * Gy - d.Fy * Gx; if (!isFinite(det) || Math.abs(det) < 1e-300) break;
      const dx = (d.F * Gy - d.Fy * G) / det, dy = (d.Fx * G - d.F * Gx) / det;
      x -= dx; y -= dy; if (!isFinite(x) || !isFinite(y)) break;
      if (Math.abs(dx) + Math.abs(dy) < 1e-10 * (1 + Math.abs(x) + Math.abs(y))) { const e = evalD(ts, x, y); ok = Math.abs(e.F) <= 1e-7 * (1 + e.M); break; }
    }
    if (ok) add(x, y, which === 'x' ? 'horizontal tangent' : 'vertical tangent');
  }
  return out;
}
function realRootsNum(c) { // real roots of a numeric polynomial (low -> high)
  while (c.length && c[c.length - 1] === 0) c.pop(); const n = c.length - 1; if (n < 1) return [];
  if (n === 1) return [-c[0] / c[1]];
  const crit = realRootsNum(c.slice(1).map((v, i) => v * (i + 1)));
  const M = 1 + Math.max(...c.slice(0, n).map(v => Math.abs(v / c[n])));
  const pts = [-M, ...crit.filter(x => x > -M && x < M), M]; const f = x => { let s = 0; for (let i = n; i >= 0; i--) s = s * x + c[i]; return s; };
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) { let a = pts[i], b = pts[i + 1], fa = f(a), fb = f(b); if (fa === 0) { out.push(a); continue; } if (fa * fb > 0) continue; for (let k = 0; k < 200; k++) { const m = (a + b) / 2, fm = f(m); if (fa * fm <= 0) { b = m; fb = fm; } else { a = m; fa = fm; } } out.push((a + b) / 2); }
  return out;
}
function plotAvailable(on, cap) { $('#plotwrap').classList.toggle('noplot', !on); for (const id of ['viewShape', 'viewAll']) { $('#' + id).disabled = !on; $('#' + id).title = on ? $('#' + id).dataset.tip || $('#' + id).title : 'No picture for this equation'; } if (!on) { $('#plotcap').textContent = cap || 'picture'; $('#plotnote').textContent = ''; } }
function plotSetup() {
  const P = S.P; const msg = $('#plotmsg'); V.ok = false; V.feats = []; V.sum = false;
  for (const id of ['viewShape', 'viewAll']) { const b = $('#' + id); if (!b.dataset.tip) b.dataset.tip = b.title; }
  if (!P || !P.ok) { v3Off(); plotAvailable(false); msg.hidden = false; msg.textContent = S.X ? 'No picture for equations with variables in exponents yet.' : 'The picture appears once the equation parses.'; plotDraw(); return; }
  const ch3 = surfaceEligible(P);
  if (ch3 > -2) { plotAvailable(true); msg.hidden = true; $('#plotnote').textContent = ''; v3Setup(P, ch3); return; }
  v3Off();
  const homog = DE.isHomog(P.eqs[0]) && P.vars.length === 3;
  if (P.vars.length === 2) { V.ax = 0; V.ay = 1; V.z = -1; V.ok = true; }
  else if (homog) { V.ax = 0; V.ay = 1; V.z = 2; V.ok = true; }
  if (!V.ok) { plotAvailable(false, 'no picture'); msg.hidden = false; const what = P.eqs.length > 1 ? `a system in ${P.vars.length} unknowns` : P.vars.length === 1 ? 'an equation in one unknown' : `a non-homogeneous equation in ${P.vars.length} unknowns`;
    msg.textContent = `No picture for ${what}. The picture draws plane curves: one equation in two unknowns, or a homogeneous equation in three (drawn in the chart ${P.vars[2] || 'z'} = 1).`; plotDraw(); return; }
  plotAvailable(true); msg.hidden = true;
  // a/(b+c) + b/(a+c) + c/(a+b) = N: in the chart c = 1 the bounded component (the "egg") runs off to infinity along the axes.
  // The line a + b + c = 0 misses the egg, so the chart a + b + c = 1 shows it whole; positive solutions lie inside the triangle.
  const bmf = homog && P.eqs.length === 1 && S.cls && S.cls.fam && S.cls.fam.find(f => f.id === 'bremnermacleod');
  if (bmf && Number(bmf.data.N) >= 1) { const u = bmf.data.vars || [0, 1, 2]; V.ax = u[0]; V.ay = u[1]; V.z = u[2]; V.sum = true; }
  $('#plotcap').textContent = capJoin([V.sum ? `chart ${P.vars[V.ax]} + ${P.vars[V.ay]} + ${P.vars[V.z]} = 1` : homog ? `chart ${P.vars[2]} = 1` : '', V.mode === 'all' ? 'log scale' : 'real locus', V.sum ? 'positive inside the triangle' : '']);
  try { V.feats = V.sum ? [{ x: -1.25, y: -1.25 }, { x: 1.25, y: 1.25 }] : landmarks(plotTerms(P.eqs[0])); } catch (e) { V.feats = []; }
  plotFit();
}
function plotPoints() {
  if (!V.ok) return [];
  return allSolutions().map(s => { const v = s.vals.map(x => { const r = DE.rParse(x); return Number(r.n) / Number(r.d); }); if (V.sum) { const t = v[V.ax] + v[V.ay] + v[V.z]; return t ? { x: v[V.ax] / t, y: v[V.ay] / t, lit: s.src.has('literature') } : null; } if (V.z >= 0) { if (v[V.z] === 0) return null; return { x: v[V.ax] / v[V.z], y: v[V.ay] / v[V.z], lit: s.src.has('literature') }; } return { x: v[V.ax], y: v[V.ay], lit: s.src.has('literature') }; }).filter(p => p && isFinite(p.x) && isFinite(p.y));
}
function fitBox(pts, equal) {
  const W = cv.clientWidth || 400, H = cv.clientHeight || 300;
  let x0 = Infinity, x1 = -Infinity, y0 = Infinity, y1 = -Infinity;
  for (const p of pts) { const X = Tf(p.x), Y = Tf(p.y); x0 = Math.min(x0, X); x1 = Math.max(x1, X); y0 = Math.min(y0, Y); y1 = Math.max(y1, Y); }
  const minSpan = V.mode === 'all' ? 2 : 6;
  const grow = (a, b) => { const span = Math.max(b - a, minSpan); const m = (a + b) / 2; return [m - span * 0.62, m + span * 0.62]; };
  [x0, x1] = grow(x0, x1); [y0, y1] = grow(y0, y1);
  V.cx = (x0 + x1) / 2; V.cy = (y0 + y1) / 2;
  V.sx = W / (x1 - x0); V.sy = H / (y1 - y0);
  if (equal) V.sx = V.sy = Math.min(V.sx, V.sy);
}
function plotFit() {
  if (!V.ok) { plotDraw(); return; }
  const sols = plotPoints();
  if (V.mode === 'all') {
    const pts = sols.length ? sols.concat(V.feats) : V.feats.concat([{ x: -10, y: -10 }, { x: 10, y: 10 }]);
    fitBox(pts.length ? pts.concat([{ x: 0, y: 0 }]) : [{ x: 0, y: 0 }], false);
  } else {
    const F = V.feats.length ? V.feats : [{ x: 0, y: 0 }];
    const ext = Math.max(1, ...F.map(p => Math.max(Math.abs(p.x), Math.abs(p.y))));
    const near = sols.filter(p => Math.max(Math.abs(p.x), Math.abs(p.y)) <= Math.max(12, 3 * ext)).sort((a, b) => Math.max(Math.abs(a.x), Math.abs(a.y)) - Math.max(Math.abs(b.x), Math.abs(b.y))).slice(0, 12);
    fitBox(F.concat(near, [{ x: 0, y: 0 }]), true);
  }
  plotDraw();
}
function plotDraw() {
  if (V3.on) { v3Build(false); return; }
  const dpr = Math.min(2.5, window.devicePixelRatio || 1); const W = cv.clientWidth, H = cv.clientHeight; if (!W || !H) return;
  cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); ctx2.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx2.fillStyle = css('--paper-card'); ctx2.fillRect(0, 0, W, H);
  if (!V.ok || !S.P || !S.P.ok) { const note = $('#plotnote'); if (note) note.textContent = ''; return; }
  const toX = x => W / 2 + (Tf(x) - V.cx) * V.sx, toY = y => H / 2 - (Tf(y) - V.cy) * V.sy;
  const fromX = px => Ti(V.cx + (px - W / 2) / V.sx), fromY = py => Ti(V.cy - (py - H / 2) / V.sy);
  const log = V.mode === 'all';
  // lattice dots (linear view, when they are far enough apart)
  if (!log && V.sx >= 9) { ctx2.fillStyle = css('--grid'); const xa = Math.ceil(fromX(0)), xb = Math.floor(fromX(W)), ya = Math.ceil(fromY(H)), yb = Math.floor(fromY(0)); if ((xb - xa) * (yb - ya) < 40000) for (let x = xa; x <= xb; x++) for (let y = ya; y <= yb; y++) { ctx2.beginPath(); ctx2.arc(toX(x), toY(y), 1.3, 0, 7); ctx2.fill(); } }
  ctx2.strokeStyle = css('--line'); ctx2.lineWidth = 1; ctx2.beginPath(); ctx2.moveTo(0, toY(0)); ctx2.lineTo(W, toY(0)); ctx2.moveTo(toX(0), 0); ctx2.lineTo(toX(0), H); ctx2.stroke();
  // ticks
  ctx2.fillStyle = css('--ink-faint'); ctx2.font = '10px "JetBrains Mono", monospace';
  const ticks = (lo, hi, s) => { // values in data space
    if (!log) { const st = niceStep(70 / s); const out = []; for (let v = Math.ceil(lo / st) * st; v <= hi; v += st) if (Math.abs(v) > st * 1e-9) out.push(v); return out; }
    const out = []; let last = -Infinity;
    const cands = []; for (let e = 0; e <= 15; e++) for (const m of [1, 2, 5]) { cands.push(m * 10 ** e, -m * 10 ** e); }
    cands.sort((a, b) => a - b);
    for (const v of cands) { if (v < lo || v > hi) continue; const px = Math.asinh(v) * s; if (px - last >= 46) { out.push(v); last = px; } }
    return out;
  };
  if (W > 240) {
    const yAxisX = Math.min(W - 36, Math.max(3, toX(0) + 4)), xAxisY = Math.min(H - 4, Math.max(12, toY(0) + 12));
    for (const x of ticks(fromX(0), fromX(W), V.sx)) ctx2.fillText(fmt(x), toX(x) + 3, xAxisY);
    for (const y of ticks(fromY(H), fromY(0), V.sy)) ctx2.fillText(fmt(y), yAxisX, toY(y) - 3);
  }
  if (V.sum) { ctx2.save(); ctx2.strokeStyle = css('--ink-faint'); ctx2.lineWidth = 1; ctx2.setLineDash([4, 4]); ctx2.beginPath(); ctx2.moveTo(toX(0), toY(0)); ctx2.lineTo(toX(1), toY(0)); ctx2.lineTo(toX(0), toY(1)); ctx2.closePath(); ctx2.stroke(); ctx2.restore(); }
  // curves via marching squares on the pixel grid (works in either scale)
  const P = S.P; const g = 3; const nx = Math.ceil(W / g) + 1, ny = Math.ceil(H / g) + 1;
  const xs = Array.from({ length: nx }, (_, i) => fromX(i * g)), ys = Array.from({ length: ny }, (_, j) => fromY(j * g));
  // zeros of denominators are excluded: skip curve segments that run along them (spurious components from clearing
  // denominators), and mark the isolated points where the curve crosses them with hollow circles
  const exTs = P.exclusions.map(ex => plotTerms({ terms: ex }));
  const D = new Int8Array(nx * ny); if (exTs.length) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let s = 1; for (const ts of exTs) { let v = 0; for (const t of ts) v += t.c * Math.pow(xs[i], t.a) * Math.pow(ys[j], t.b); s *= v > 0 ? 1 : v < 0 ? -1 : 0; } D[j * nx + i] = s; }
  const exAt = (k, px, py) => { const x = fromX(px), y = fromY(py); let v = 0; for (const t of exTs[k]) v += t.c * Math.pow(x, t.a) * Math.pow(y, t.b); return v; };
  const holes = [];
  P.eqs.forEach((eq, k) => {
    const ts = plotTerms(eq);
    const F = new Float64Array(nx * ny); for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { let s = 0; const x = xs[i], y = ys[j]; for (const t of ts) s += t.c * Math.pow(x, t.a) * Math.pow(y, t.b); F[j * nx + i] = s; }
    ctx2.strokeStyle = k ? css('--ink-soft') : css('--ink'); ctx2.lineWidth = 1.7; ctx2.lineCap = 'round'; ctx2.beginPath();
    const lerp = (a, b) => { const t = (isFinite(a) && isFinite(b) && a !== b) ? a / (a - b) : 0.5; return Math.max(0, Math.min(1, t)); };
    for (let j = 0; j + 1 < ny; j++) for (let i = 0; i + 1 < nx; i++) {
      const a = F[j * nx + i], b = F[j * nx + i + 1], c = F[(j + 1) * nx + i + 1], d = F[(j + 1) * nx + i];
      const d0 = D[j * nx + i], cut = exTs.length > 0 && (!d0 || D[j * nx + i + 1] !== d0 || D[(j + 1) * nx + i + 1] !== d0 || D[(j + 1) * nx + i] !== d0);
      const pts = []; const X = i * g, Y = j * g;
      if ((a > 0) !== (b > 0)) pts.push([X + g * lerp(a, b), Y]);
      if ((b > 0) !== (c > 0)) pts.push([X + g, Y + g * lerp(b, c)]);
      if ((d > 0) !== (c > 0)) pts.push([X + g * lerp(d, c), Y + g]);
      if ((a > 0) !== (d > 0)) pts.push([X, Y + g * lerp(a, d)]);
      let segs = pts.length >= 2 ? (pts.length === 4 ? [[pts[0], pts[1]], [pts[2], pts[3]]] : [[pts[0], pts[1]]]) : [];
      if (cut && pts.length === 4 && !V.sum) { // the curve crosses a spurious excluded component here: join the two crossings that are off it
        const off = pts.filter(p => exTs.every((_, e) => { const sc = Math.max(Math.abs(exAt(e, X, Y)), Math.abs(exAt(e, X + g, Y)), Math.abs(exAt(e, X, Y + g)), Math.abs(exAt(e, X + g, Y + g))) || 1; return Math.abs(exAt(e, p[0], p[1])) >= 0.12 * sc; }));
        if (off.length === 2) segs = [[off[0], off[1]]]; }
      for (const [p, q] of segs) {
        if (cut) { let skip = false;
          for (let e = 0; e < exTs.length; e++) {
            const sc = Math.max(Math.abs(exAt(e, X, Y)), Math.abs(exAt(e, X + g, Y)), Math.abs(exAt(e, X, Y + g)), Math.abs(exAt(e, X + g, Y + g))) || 1;
            const vp = exAt(e, p[0], p[1]), vq = exAt(e, q[0], q[1]);
            if (!V.sum && Math.abs(vp) < 0.12 * sc && Math.abs(vq) < 0.12 * sc) { skip = true; break; } // runs along the excluded set (not for Bremner–Macleod: that cubic is irreducible, and for large N it hugs the three excluded lines)
            if ((vp > 0) !== (vq > 0)) { const t = vp / (vp - vq); holes.push([p[0] + t * (q[0] - p[0]), p[1] + t * (q[1] - p[1])]); }
          }
          if (skip) continue; }
        ctx2.moveTo(p[0], p[1]); ctx2.lineTo(q[0], q[1]);
      }
    }
    ctx2.stroke();
  });
  // excluded points on the curve (a denominator vanishes there): hollow circles
  const exact = P.exclusions.length ? exactHoles(P) : []; if (exact) { holes.length = 0; for (const [hx, hy] of exact) { const X = toX(hx), Y = toY(hy); if (X > -10 && X < W + 10 && Y > -10 && Y < H + 10) holes.push([X, Y]); } }
  S.drawnHoles = []; S.lastView = [fromX(0), fromX(W), fromY(H), fromY(0)]; const shown = []; for (const [hx, hy] of holes) { if (shown.some(([sx, sy]) => Math.hypot(sx - hx, sy - hy) < 7)) continue; shown.push([hx, hy]);
    S.drawnHoles = shown.map(([X, Y]) => [fromX(X), fromY(Y)]);
    ctx2.beginPath(); ctx2.arc(hx, hy, 3.4, 0, 7); ctx2.fillStyle = css('--paper-card'); ctx2.fill(); ctx2.lineWidth = 1.4; ctx2.strokeStyle = css('--ink'); ctx2.stroke(); }
  // solutions
  for (const p of plotPoints()) { const X = toX(p.x), Y = toY(p.y); if (X < -10 || X > W + 10 || Y < -10 || Y > H + 10) continue; ctx2.beginPath(); ctx2.arc(X, Y, 4.6, 0, 7); ctx2.fillStyle = p.lit ? css('--accent-deep') : css('--accent'); ctx2.fill(); ctx2.lineWidth = 1.5; ctx2.strokeStyle = css('--paper-card'); ctx2.stroke(); }
  // off-screen solutions: say how many, so nothing is silently hidden
  const all = plotPoints(); const off = all.filter(p => { const X = toX(p.x), Y = toY(p.y); return X < 0 || X > W || Y < 0 || Y > H; }).length;
  const note = $('#plotnote'); if (note) note.textContent = off ? `${off} solution${off === 1 ? '' : 's'} outside the view${V.mode === 'shape' ? ' · All points shows them' : ''}` : '';
  if (hover) { ctx2.font = '11px "JetBrains Mono", monospace'; const t = hover.t; const w = ctx2.measureText(t).width + 10; const X = Math.min(W - w - 4, hover.X + 10), Y = Math.max(16, hover.Y - 10); ctx2.fillStyle = css('--paper-card'); ctx2.fillRect(X - 2, Y - 13, w, 18); ctx2.strokeStyle = css('--line'); ctx2.strokeRect(X - 2, Y - 13, w, 18); ctx2.fillStyle = css('--ink'); ctx2.fillText(t, X + 3, Y); }
}
function niceStep(raw) { const p = Math.pow(10, Math.floor(Math.log10(raw))); for (const m of [1, 2, 5, 10]) if (m * p >= raw) return m * p; return 10 * p; }
function fmt(v) {
  const a = Math.abs(v);
  if (a >= 1e3 && V.mode === 'all') { const units = [[1e12, 'T'], [1e9, 'G'], [1e6, 'M'], [1e3, 'k']]; for (const [u, s] of units) if (a >= u) return (v < 0 ? '−' : '') + +(a / u).toFixed(1) + s; }
  if (a >= 1e5 || (a < 1e-3 && v)) return v.toExponential(0);
  return String(+v.toFixed(6)).replace('-', '−');
}
/* ---------------- 3D view: one equation in three unknowns (or homogeneous in four, chart w = 1) ---------------- */
const V3 = { on: false, chart: -1, B: 1, mode: '', key: '', rotX: -0.42, rotY: 0.75, dist: 6.9, auto: true, raf: 0, dirty: true, pts: [], hoverI: -1 };
window.__V3 = V3; // for tests
window.__dio = { cert: () => !!certFor(S.P), view: () => S.lastView || null, holes: () => (S.drawnHoles || []).map(p => p.map(v => Math.round(v * 1e6) / 1e6)), debug: () => ({ complete: S.res && S.res.complete ? Object.fromEntries(Object.entries(S.res.complete).filter(([k]) => typeof S.res.complete[k] !== 'object' || k === 'solutions').map(([k, v]) => [k, k === 'solutions' ? (v || []).length : v])) : null, sub: !!S.sub, box: !!(S.res && S.res.box) }), card: () => proofCard(), general: () => ((S.res && S.res.complete && S.res.complete.param) || []).map(String), noCite: on => { S.noCite = !!on; }, rtBudget: ms => { S.rtTest = ms || 0; }, handoff: { encodeProblem, decodeProblem, HANDOFF_MAX }, link: { linkHash, parseLink, readLink, shareUrl, siteUrl, LINK_MAX, parse: s => DE.parseEquation(s) }, examples: () => EXAMPLES.map(x => ({ t: x.t, e: x.e, d: x.d || 'Z', c: Object.keys(x.c || {}).filter(k => x.c[k]), g: x.g })), example: loadExample, load: (lines, d, cons) => { S.lines = lines.slice(); loadSettings(d || 'Z', Object.fromEntries((cons || []).map(k => [k, true]))); buildRows(); syncControls(); schedule(0); }, claude: o => { S.claude = processClaude(o, false); renderAll(); renderClaudePanel(); }, state: () => { const v = verdict(); return { b: v && v.b, g: v && v.g, open: !!(v && v.open), t: v && v.t, basis: v && v.basis, relies: v && v.reliesOn, n: S.P && S.P.lifted && !S.X ? allSolutions().reduce((k, s) => k + ((s.lift && s.lift.witnesses.length) || 0), 0) : allSolutions().length, sols: S.P && S.P.lifted && !S.X ? allSolutions().flatMap(s => (s.lift && s.lift.witnesses) || []).slice(0, 400) : allSolutions().slice(0, 400).map(s => s.vals), vars: S.P && S.P.ok ? (S.P.lifted ? S.P.lifted.full.vars : (S.P0 || S.P).vars) : [], free: S.P && S.P.lifted ? S.P.lifted.names : [], reduced: S.P && S.P.lifted ? allSolutions().slice(0, 400).map(s => enteredTuple(s.vals)) : null, busy: !!(S.res && (S.res.searching || S.res.solving)) || !!S.fibPending || !S.res || !S.res.local || !!(S.ec && (S.ec.status === 'pending' || S.ec.busy)) || MTX.pending > 0 || !!S.rtWait || !!S.nfWait || !!S.cvWait || !!S.erWait || !!S.pqWait || !!S.cnWait, pq: S.pq ? S.pq.state : null, pqResult: S.pq ? S.pq.result || null : null, cn: S.cong && S.cong.pari ? S.cong.pari.state : null, er: S.er ? S.er.state : null, cv: S.cv ? S.cv.state : null, cvResult: S.cv ? S.cv.result || null : null, nf: S.nf ? S.nf.state : null, nfRole: S.nf ? S.nf.role : null, timeout: S.res && S.res.bqTimeout, rt: S.rt ? S.rt.state : null }; } }; // for the benchmark
const THREE_URL = 'https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js';
function loadThree() {
  if (window.THREE) return Promise.resolve(window.THREE);
  if (!V3.loading) V3.loading = new Promise((res, rej) => { const s = document.createElement('script'); s.src = THREE_URL; s.onload = () => window.THREE ? res(window.THREE) : rej(new Error('three.js did not load')); s.onerror = () => { V3.loading = null; rej(new Error('three.js could not be loaded')); }; document.head.appendChild(s); });
  return V3.loading;
}
function surfaceEligible(P) {
  if (!P || !P.ok || P.eqs.length !== 1) return -2;
  if (P.vars.length === 3 && !DE.isHomog(P.eqs[0])) return -1;           // affine surface
  if (P.vars.length === 4 && DE.isHomog(P.eqs[0])) return 3;              // projective surface, chart (4th var) = 1
  return -2;
}
function surfaceFns(eq) { // f and its gradient in x-space (the chart variable, if any, is set to 1)
  const ts = eq.terms.map(t => ({ c: Number(t.c), e: t.e.slice(0, 3) }));
  const pw = (x, k) => k === 0 ? 1 : k === 1 ? x : k === 2 ? x * x : Math.pow(x, k);
  const f = (x, y, z) => { let s = 0; for (const t of ts) s += t.c * pw(x, t.e[0]) * pw(y, t.e[1]) * pw(z, t.e[2]); return s; };
  const grad = (x, y, z) => { let a = 0, b = 0, c = 0; for (const t of ts) { const [i, j, k] = t.e; const X = pw(x, i), Y = pw(y, j), Z = pw(z, k);
    if (i) a += t.c * i * pw(x, i - 1) * Y * Z; if (j) b += t.c * j * X * pw(y, j - 1) * Z; if (k) c += t.c * k * X * Y * pw(z, k - 1); } return [a, b, c]; };
  return { f, grad };
}
function surfacePoints() { // solutions in chart coordinates
  return allSolutions().map(s => { const v = s.vals.map(x => { const r = DE.rParse(x); return Number(r.n) / Number(r.d); }); if (V3.chart >= 0) { const w = v[V3.chart]; if (!w) return null; return { p: [v[0] / w, v[1] / w, v[2] / w], s, lit: s.src.has('literature') }; } return { p: v.slice(0, 3), s, lit: s.src.has('literature') }; }).filter(Boolean);
}
function surfaceBox(F) { // half-width of the cube, in display units
  const pts = surfacePoints(), nrm = p => Math.max(...p.map(Math.abs));
  if (V.mode === 'all') { const m = Math.max(10, ...pts.map(q => nrm(q.p))); return Math.asinh(m) * 1.08; }
  let R0 = 0; for (let R = 1; R <= 4096 && !R0; R *= 2) { let pos = false, neg = false; const n = 8; for (let i = 0; i <= n; i++) for (let j = 0; j <= n; j++) for (let k = 0; k <= n; k++) { const v = F.f(-R + 2 * R * i / n, -R + 2 * R * j / n, -R + 2 * R * k / n); if (v > 0) pos = true; else if (v < 0) neg = true; } if (pos && neg) R0 = R; }
  if (!R0) R0 = 8;
  // a bounded piece (sphere, ellipsoid): grow the box until its boundary misses the surface
  const faceSign = R => { let pos = false, neg = false; const n = 10; for (let a = 0; a <= n; a++) for (let b = 0; b <= n; b++) { const s = -R + 2 * R * a / n, t = -R + 2 * R * b / n; for (const v of [F.f(R, s, t), F.f(-R, s, t), F.f(s, R, t), F.f(s, -R, t), F.f(s, t, R), F.f(s, t, -R)]) { if (v > 0) pos = true; else if (v < 0) neg = true; } } return pos && neg; };
  for (const m of [1.2, 1.5, 2, 2.5, 3]) if (!faceSign(R0 * m)) { R0 = R0 * m * 1.04 / 1.2; break; }
  const near = pts.map(q => nrm(q.p)).filter(m => m <= Math.max(12, 4 * R0)).sort((a, b) => a - b).slice(0, 24);
  return Math.max(R0 < 2 ? 3 : 1.5, 1.15 * Math.max(0, ...near), 1.2 * R0);
}
function surfaceMesh(F, B, N) { // marching tetrahedra on an N^3 grid over [-B, B]^3 in display space
  const T = V.mode === 'all'; const toX = u => T ? Math.sinh(u) : u; const dx = u => T ? Math.cosh(u) : 1;
  const h = 2 * B / N, M = N + 1, val = new Float64Array(M * M * M), X = new Float64Array(M);
  for (let i = 0; i < M; i++) X[i] = toX(-B + i * h);
  for (let i = 0; i < M; i++) for (let j = 0; j < M; j++) for (let k = 0; k < M; k++) { let v = F.f(X[i], X[j], X[k]); if (!isFinite(v)) v = v > 0 ? 1e300 : -1e300; val[(i * M + j) * M + k] = v; }
  const pos = [], nor = [];
  const TETS = [[0, 1, 3, 7], [0, 1, 5, 7], [0, 2, 3, 7], [0, 2, 6, 7], [0, 4, 5, 7], [0, 4, 6, 7]];
  const cp = new Array(8), cv = new Float64Array(8);
  const cut = (a, b) => { const t = cv[a] / (cv[a] - cv[b]); return [cp[a][0] + t * (cp[b][0] - cp[a][0]), cp[a][1] + t * (cp[b][1] - cp[a][1]), cp[a][2] + t * (cp[b][2] - cp[a][2])]; };
  const emit = (p, q, r) => {
    const ns = [p, q, r].map(u => { const g = F.grad(toX(u[0]), toX(u[1]), toX(u[2])); let a = g[0] * dx(u[0]), b = g[1] * dx(u[1]), c = g[2] * dx(u[2]); const l = Math.hypot(a, b, c) || 1; return [a / l, b / l, c / l]; });
    const e1 = [q[0] - p[0], q[1] - p[1], q[2] - p[2]], e2 = [r[0] - p[0], r[1] - p[1], r[2] - p[2]];
    const cr = [e1[1] * e2[2] - e1[2] * e2[1], e1[2] * e2[0] - e1[0] * e2[2], e1[0] * e2[1] - e1[1] * e2[0]];
    const avg = [ns[0][0] + ns[1][0] + ns[2][0], ns[0][1] + ns[1][1] + ns[2][1], ns[0][2] + ns[1][2] + ns[2][2]];
    const tri = cr[0] * avg[0] + cr[1] * avg[1] + cr[2] * avg[2] < 0 ? [[p, ns[0]], [r, ns[2]], [q, ns[1]]] : [[p, ns[0]], [q, ns[1]], [r, ns[2]]];
    for (const [u, n] of tri) { pos.push(u[0] / B, u[1] / B, u[2] / B); nor.push(n[0], n[1], n[2]); }
  };
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    let any = 0, all = 0;
    for (let c = 0; c < 8; c++) { const a = i + (c & 1), b = j + ((c >> 1) & 1), d = k + ((c >> 2) & 1); cv[c] = val[(a * M + b) * M + d]; cp[c] = [-B + a * h, -B + b * h, -B + d * h]; if (cv[c] < 0) any++; }
    if (any === 0 || any === 8) continue;
    for (const t of TETS) {
      const ins = t.filter(c => cv[c] < 0), out = t.filter(c => cv[c] >= 0);
      if (ins.length === 0 || ins.length === 4) continue;
      if (ins.length === 1) emit(cut(ins[0], out[0]), cut(ins[0], out[1]), cut(ins[0], out[2]));
      else if (ins.length === 3) emit(cut(out[0], ins[0]), cut(out[0], ins[1]), cut(out[0], ins[2]));
      else { const a = cut(ins[0], out[0]), b = cut(ins[0], out[1]), c = cut(ins[1], out[1]), d = cut(ins[1], out[0]); emit(a, b, c); emit(a, c, d); }
    }
  }
  return { pos: new Float32Array(pos), nor: new Float32Array(nor) };
}
function v3Init(THREE) {
  if (V3.renderer) return true;
  try { V3.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true }); } catch (e) { return false; }
  V3.renderer.setPixelRatio(Math.min(2.5, window.devicePixelRatio || 1));
  const el = V3.renderer.domElement; el.id = 'plot3d'; el.setAttribute('aria-label', 'Real surface with solutions marked; drag to rotate'); $('#plotwrap').insertBefore(el, $('#plot').nextSibling);
  V3.scene = new THREE.Scene(); V3.camera = new THREE.PerspectiveCamera(32, 1, 0.1, 100);
  V3.scene.add(new THREE.AmbientLight(0xffffff, 0.55)); const key = new THREE.DirectionalLight(0xffffff, 0.7); key.position.set(0.4, 0.8, 1); V3.camera.add(key); V3.scene.add(V3.camera);
  V3.group = new THREE.Group(); V3.scene.add(V3.group);
  V3.labels = ['x', 'y', 'z'].map(() => { const s = document.createElement('span'); s.className = 'axlab'; $('#plotwrap').appendChild(s); return s; });
  V3.tip = document.createElement('span'); V3.tip.className = 'tip3d'; V3.tip.hidden = true; $('#plotwrap').appendChild(V3.tip);
  let drag = null;
  el.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, rx: V3.rotX, ry: V3.rotY }; V3.auto = false; el.setPointerCapture(e.pointerId); el.style.cursor = 'grabbing'; });
  el.addEventListener('pointermove', e => {
    if (drag) { V3.rotY = drag.ry + (e.clientX - drag.x) * 0.01; V3.rotX = Math.max(-1.5, Math.min(1.5, drag.rx + (e.clientY - drag.y) * 0.01)); v3Kick(); return; }
    const r = el.getBoundingClientRect(); v3Hover(e.clientX - r.left, e.clientY - r.top);
  });
  el.addEventListener('pointerup', () => { drag = null; el.style.cursor = 'grab'; });
  el.addEventListener('pointerleave', () => { if (V3.hoverI >= 0) { V3.hoverI = -1; V3.tip.hidden = true; } });
  el.addEventListener('wheel', e => { e.preventDefault(); V3.dist = Math.max(2.2, Math.min(20, V3.dist * Math.exp(e.deltaY * 0.0012))); v3Kick(); }, { passive: false });
  el.addEventListener('dblclick', () => { V3.rotX = -0.42; V3.rotY = 0.75; V3.dist = 6.9; v3Kick(); });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) v3Kick(); });
  return true;
}
function v3Hover(px, py) {
  const THREE = window.THREE; if (!THREE || !V3.pts.length) return; const W = V3.renderer.domElement.clientWidth, H = V3.renderer.domElement.clientHeight;
  let best = -1, bd = 12; const v = new THREE.Vector3();
  V3.pts.forEach((q, i) => { v.set(q.u[0], q.u[1], q.u[2]).applyMatrix4(V3.group.matrixWorld).project(V3.camera); const X = (v.x + 1) / 2 * W, Y = (1 - v.y) / 2 * H; const d = Math.hypot(X - px, Y - py); if (d < bd) { bd = d; best = i; } });
  V3.hoverI = best;
  if (best < 0) { V3.tip.hidden = true; return; }
  V3.tip.hidden = false; V3.tip.textContent = '(' + V3.pts[best].s.vals.join(', ') + ')'; V3.tip.style.left = Math.min(W - 10 - V3.tip.offsetWidth, px + 12) + 'px'; V3.tip.style.top = Math.max(4, py - 26) + 'px';
}
function v3Kick() { V3.dirty = true; if (!V3.raf && V3.on) V3.raf = requestAnimationFrame(v3Frame); }
function v3Frame(ts) {
  V3.raf = 0; if (!V3.on || document.hidden) return;
  const el = V3.renderer.domElement, wrap = $('#plotwrap'); const W = wrap.clientWidth, H = wrap.clientHeight; if (!W || !H) return;
  if (el.width !== Math.round(W * V3.renderer.getPixelRatio()) || el.height !== Math.round(H * V3.renderer.getPixelRatio())) { V3.renderer.setSize(W, H, false); V3.camera.aspect = W / H; V3.camera.updateProjectionMatrix(); }
  if (V3.auto) { const t = ts || performance.now(); if (V3.last) V3.rotY += Math.min(50, t - V3.last) * 0.00018; V3.last = t; }
  const fit = W / H < 1 ? 1 / (W / H) : 1; V3.camera.position.set(0, 0, V3.dist * fit); V3.camera.lookAt(0, 0, 0);
  V3.group.rotation.set(V3.rotX, V3.rotY, 0, 'XYZ'); V3.group.updateMatrixWorld(true);
  V3.renderer.render(V3.scene, V3.camera);
  const THREE = window.THREE, v = new THREE.Vector3();
  [[1.12, 0, 0], [0, 1.12, 0], [0, 0, 1.12]].forEach((p, i) => { v.set(p[0], p[1], p[2]).applyMatrix4(V3.group.matrixWorld).project(V3.camera); const s = V3.labels[i]; s.style.left = ((v.x + 1) / 2 * W - 5) + 'px'; s.style.top = ((1 - v.y) / 2 * H - 9) + 'px'; });
  if (V3.auto) V3.raf = requestAnimationFrame(v3Frame);
}
function v3Off() { V3.on = false; $('#plotwrap').classList.remove('is3d'); if (V3.raf) cancelAnimationFrame(V3.raf); V3.raf = 0; if (V3.tip) V3.tip.hidden = true; }
async function v3Setup(P, chart) {
  V3.chart = chart; V3.F = surfaceFns(P.eqs[0]); V3.on = true; V3.key = ''; V3.auto = true; V3.last = 0; V3.rotX = -0.42; V3.rotY = 0.75; V3.dist = 6.9;
  $('#plotwrap').classList.add('is3d'); const msg = $('#plotmsg');
  $('#plotcap').textContent = capJoin([chart >= 0 ? `chart ${P.vars[chart]} = 1` : 'surface', 'drag to rotate']);
  let THREE; try { THREE = await loadThree(); } catch (e) { msg.hidden = false; msg.textContent = 'The 3D view needs three.js, which could not be loaded.'; return; }
  if (S.P !== P) return;
  if (!v3Init(THREE)) { msg.hidden = false; msg.textContent = 'The 3D view needs WebGL, which this browser did not provide.'; return; }
  V3.labels.forEach((s, i) => { s.innerHTML = tex(DE.varTex(P.vars[i])); });
  v3Build(true);
}
function v3Build(force) {
  if (!V3.on || !window.THREE || !V3.renderer) return;
  const THREE = window.THREE, P = S.P; const B = surfaceBox(V3.F);
  const key = V.mode + ':' + B.toPrecision(3);
  if (force || V3.mode !== V.mode || Math.abs(B - V3.B) / V3.B > 0.08 || !V3.mesh) {
    V3.B = B; V3.mode = V.mode;
    if (V3.mesh) { V3.group.remove(V3.mesh); V3.mesh.geometry.dispose(); }
    const { pos, nor } = surfaceMesh(V3.F, B, window.innerWidth < 600 ? 36 : 48);
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.BufferAttribute(pos, 3)); g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    V3.mesh = new THREE.Mesh(g, new THREE.MeshLambertMaterial({ color: new THREE.Color(css('--surface') || '#8FA6BF'), side: THREE.DoubleSide }));
    V3.group.add(V3.mesh);
    if (!V3.frame) { const box = new THREE.LineSegments(new THREE.EdgesGeometry(new THREE.BoxGeometry(2, 2, 2)), new THREE.LineBasicMaterial({ color: new THREE.Color(css('--line-soft')) }));
      const ax = new THREE.BufferGeometry(); ax.setAttribute('position', new THREE.BufferAttribute(new Float32Array([-1, 0, 0, 1.06, 0, 0, 0, -1, 0, 0, 1.06, 0, 0, 0, -1, 0, 0, 1.06]), 3));
      V3.frame = new THREE.Group(); V3.frame.add(box, new THREE.LineSegments(ax, new THREE.LineBasicMaterial({ color: new THREE.Color(css('--ink-faint')) }))); V3.group.add(V3.frame); }
    $('#plotmsg').hidden = pos.length > 0; if (!pos.length) $('#plotmsg').textContent = 'No real points in this box.';
    $('#plotcap').textContent = capJoin([V3.chart >= 0 ? `chart ${P.vars[V3.chart]} = 1` : 'surface', V.mode === 'all' ? 'log scale' : '', 'drag to rotate']);
  }
  v3Points(); v3Kick();
}
function v3Points() {
  const THREE = window.THREE; if (!THREE || !V3.group) return;
  if (V3.dots) { V3.group.remove(V3.dots); V3.dots.geometry.dispose(); V3.dots = null; }
  const T = V.mode === 'all', B = V3.B; let off = 0; V3.pts = [];
  for (const q of surfacePoints()) { const u = q.p.map(x => (T ? Math.asinh(x) : x) / B); if (u.some(c => Math.abs(c) > 1.001)) { off++; continue; } V3.pts.push({ u, s: q.s, lit: q.lit }); }
  if (V3.pts.length) {
    const geo = new THREE.SphereGeometry(0.03, 12, 8); const mat = new THREE.MeshLambertMaterial({ color: 0xffffff });
    const m = new THREE.InstancedMesh(geo, mat, V3.pts.length); const M4 = new THREE.Matrix4(), c1 = new THREE.Color(css('--accent')), c2 = new THREE.Color(css('--accent-deep'));
    V3.pts.forEach((q, i) => { M4.makeTranslation(q.u[0], q.u[1], q.u[2]); m.setMatrixAt(i, M4); m.setColorAt(i, q.lit ? c2 : c1); });
    V3.dots = m; V3.group.add(m);
  }
  const note = $('#plotnote'); if (note) note.textContent = off ? `${off} solution${off === 1 ? '' : 's'} outside the box${V.mode === 'shape' ? ' · All points shows them' : ''}` : '';
  v3Kick();
}
let drag = null, hover = null;
cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, cx: V.cx, cy: V.cy }; cv.setPointerCapture(e.pointerId); cv.style.cursor = 'grabbing'; });
cv.addEventListener('pointermove', e => {
  const r = cv.getBoundingClientRect(); const px = e.clientX - r.left, py = e.clientY - r.top;
  if (drag) { V.cx = drag.cx - (e.clientX - drag.x) / V.sx; V.cy = drag.cy + (e.clientY - drag.y) / V.sy; hover = null; plotDraw(); return; }
  const W = cv.clientWidth, H = cv.clientHeight; let best = null;
  for (const s of allSolutions()) { const v = s.vals.map(x => { const q = DE.rParse(x); return Number(q.n) / Number(q.d); }); const x = V.z >= 0 ? v[V.ax] / v[V.z] : v[V.ax], y = V.z >= 0 ? v[V.ay] / v[V.z] : v[V.ay]; const X = W / 2 + (Tf(x) - V.cx) * V.sx, Y = H / 2 - (Tf(y) - V.cy) * V.sy; const d = Math.hypot(X - px, Y - py); if (d < 9 && (!best || d < best.d)) best = { d, X, Y, t: '(' + s.vals.join(', ') + ')' }; }
  const changed = (best && best.t) !== (hover && hover.t); hover = best; if (changed) plotDraw();
});
cv.addEventListener('pointerup', () => { drag = null; cv.style.cursor = 'grab'; });
cv.addEventListener('wheel', e => { e.preventDefault(); const r = cv.getBoundingClientRect(); const W = cv.clientWidth, H = cv.clientHeight; const px = e.clientX - r.left, py = e.clientY - r.top; const ux = V.cx + (px - W / 2) / V.sx, uy = V.cy - (py - H / 2) / V.sy; const k = Math.exp(-e.deltaY * 0.0015); V.sx = Math.max(1e-6, Math.min(4000, V.sx * k)); V.sy = Math.max(1e-6, Math.min(4000, V.sy * k)); V.cx = ux - (px - W / 2) / V.sx; V.cy = uy + (py - H / 2) / V.sy; plotDraw(); }, { passive: false });
cv.addEventListener('dblclick', plotFit);
function capJoin(xs) { return xs.filter(Boolean).map(s => s.replace(/ /g, '\u00a0')).join(' · '); }
function fitPlotCap() { const w = $('#plotwrap'), b = w && w.querySelector('.plotbtns'); if (!b) return; w.style.setProperty('--capright', (b.offsetWidth + 18) + 'px'); }
addEventListener('resize', fitPlotCap); setTimeout(fitPlotCap, 0);
function setView(m) { V.mode = m; for (const [id, k] of [['viewShape', 'shape'], ['viewAll', 'all']]) { const b = $('#' + id); b.classList.toggle('is-on', m === k); b.setAttribute('aria-pressed', m === k); } if (S.P && S.P.ok && V.ok) { const homog = V.z >= 0; $('#plotcap').textContent = capJoin([homog ? `chart ${S.P.vars[2]} = 1` : '', m === 'all' ? 'log scale' : 'real locus']); } plotFit(); }
$('#viewShape').addEventListener('click', () => setView('shape'));
$('#viewAll').addEventListener('click', () => setView('all'));
const plotRO = new ResizeObserver(() => plotDraw()); plotRO.observe($('#plotwrap'));

/* ---------------- start ---------------- */
addEventListener('katex-ready', () => { renderStaticTex(); S.lines.forEach((_, i) => preview(i)); renderAll(); });
document.querySelectorAll(IN_CLAUDE ? '[data-site-only]' : '[data-claude-only]').forEach(e => e.remove());
renderStaticTex(); buildRows(); syncControls(); run(); if (IN_CLAUDE) renderLog();
ggcLoad().then(() => { if (S.P && S.P.ok && ggcLookup(S.P) && !S.dirty) run(); }).catch(e => console.warn('classification table', e));
if (!MT && MT_URL && typeof DecompressionStream === 'function') { // site build: fetch the Mordell table, then redo a Mordell analysis
  fetch(MT_URL).then(r => { if (!r.ok) throw new Error(r.status); return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json(); }).then(raw => {
    MT = { N: raw.N, d: mtRowsOf(raw) };
    if (((S.cls && S.cls.fam.some(f => f.id === 'mordell')) || (S.X && S.X.mplan)) && !S.dirty) run();
  }).catch(() => { /* no table: Mordell curves fall back to the search */ });
}
}
