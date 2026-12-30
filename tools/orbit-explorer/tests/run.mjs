// Orbit Explorer regression suite: node tools/orbit-explorer/tests/run.mjs [--only <id-substring>] [--json <file>] [--verbose]
// Runs every case of cases.mjs in headless Chromium against the real orbit-explorer.html and prints
// PASS / FAIL / XFAIL (fails, known bug) / XPASS (a known bug that now passes), plus GAP notes.
// Exit code 1 if any case FAILs or XPASSes (so a fixed bug prompts removing its knownBug note).
import fs from 'node:fs';
import { openApplet, runCase, runUnit } from './harness.mjs';
import { CASES } from './cases.mjs';

const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf(k); return i >= 0 ? args[i + 1] : null; };
const only = opt('--only'), jsonOut = opt('--json'), verbose = args.includes('--verbose');

const near = (a, b) => Math.abs(a - b) <= 1e-6 * (1 + Math.abs(b));
function countOK(n, want) {
  if (typeof want === 'number') return n === want;
  if (Array.isArray(want)) return n >= want[0] && n <= want[1];
  const m = /^>=(\d+)$/.exec(want); if (m) return n >= +m[1];
  throw new Error('bad count spec ' + want);
}
const sameSet = (a, b, eq) => a.length === b.length && a.every(x => b.some(y => eq(x, y))) && b.every(y => a.some(x => eq(x, y)));
const multiset = a => a.slice().sort().join(',');

/* every check returns a list of failure messages */
function check(c, out, ex) {
  const F = [];
  const fail = m => F.push(m);
  if (out.kind === 'error') {
    if (ex.error) { if (!out.error.includes(ex.error)) fail(`error "${out.error}" lacks "${ex.error}"`); }
    else fail('the tool refused: ' + out.error);
    return F;
  }
  if (ex.error) { fail(`expected an error containing "${ex.error}", got a ${out.kind} result`); return F; }
  if (ex.refute) {
    if (out.kind !== 'unit' || out.state !== ex.refute) fail(`refuteCycle: state ${out.state}${out.reason ? ' (' + out.reason + ')' : ''}, expected ${ex.refute}`);
    return F;
  }
  if (ex.state) {
    if (out.kind !== 'unit' || out.state !== ex.state) fail(`${c.unit.fn}: state ${out.state}${out.reason ? ' (' + out.reason + ')' : ''}, expected ${ex.state}`);
    return F;
  }
  if ('seq' in ex) {
    if (out.kind !== 'unit' || JSON.stringify(out.seq) !== JSON.stringify(ex.seq)) fail(`${c.unit.fn}: ${JSON.stringify(out.seq)}, expected ${JSON.stringify(ex.seq)}`);
    return F;
  }
  if (ex.ids) {
    if (out.kind !== 'unit' || out.state !== 'proved') fail(`certifyIterateIdentity: state ${out.state}${out.reason ? ' (' + out.reason + ')' : ''}, expected proved`);
    else if (JSON.stringify(out.ids) !== JSON.stringify(ex.ids)) fail(`f^k = id for k = [${out.ids.map((b, i) => b ? i + 1 : 0).filter(Boolean)}], expected [${ex.ids.map((b, i) => b ? i + 1 : 0).filter(Boolean)}]`);
    return F;
  }
  for (const t of ex.text || []) if (!out.text.includes(t)) fail(`the panel does not say "${t}"`);
  for (const t of ex.notText || []) if (out.text.includes(t)) fail(`the panel says "${t}"`);
  const P = p => out.periods.find(q => q.p === +p) || { p: +p, n: 0, proved: 0, kinds: [] };
  for (const [p, want] of Object.entries(ex.cycles || {})) {
    const q = P(p);
    if (!countOK(q.n, want)) fail(`period ${p}: ${q.n} cycles${q.continuum ? ' (' + q.continuum + ')' : ''}, expected ${want}`);
  }
  if (ex.only) {
    for (const q of out.periods) if (!(q.p in (ex.cycles || {})) && !(q.p in (ex.continuum || {})) && (q.n > 0 || q.continuum))
      fail(`period ${q.p}: ${q.n || q.continuum} unexpected`);
  }
  for (const [p, want] of Object.entries(ex.continuum || {})) {
    const got = P(p).continuum || null;
    if (got !== want) fail(`period ${p}: shows ${got === 'continuum' ? '∞' : got === 'none' ? '0 (lower iterate is id)' : got === 'near' || got === 'notid' ? '?' : 'no continuum'}, expected ${want === 'continuum' ? '∞' : want === 'none' ? '0 (lower iterate is id)' : want === 'near' ? '?' : 'no continuum'}`);
  }
  for (const [p, want] of Object.entries(ex.status || {})) {
    const q = P(p), tag = (out.table[p] || {}).tag || '';
    if (want === 'proved') { if (!(q.proved > 0)) fail(`period ${p}: no cycle proved (table says "${tag}")`); }
    else if (!tag.includes(want)) fail(`period ${p}: table says "${tag}", expected "${want}"`);
  }
  for (const k of ['sharkBest', 'sharkCond', 'cont', 'inv', 'escWhy'])
    if (k in ex && out[k] !== ex[k]) fail(`${k} = ${JSON.stringify(out[k])}, expected ${JSON.stringify(ex[k])}`);
  for (const [p, cycles] of Object.entries(ex.has || {})) {
    const got = P(p).pts || [];
    for (const want of cycles) {
      const ok = typeof want[0] === 'number'
        ? got.some(g => sameSet(g, want, near))
        : got.some(g => sameSet(g, want, (a, b) => a === b));
      if (!ok) fail(`period ${p}: cycle {${want.map(v => typeof v === 'number' ? +v.toFixed(6) : v).join(', ')}} not found`);
    }
  }
  for (const [p, want] of Object.entries(ex.kinds || {})) {
    const got = P(p).kinds || [];
    if (multiset(got) !== multiset(want)) fail(`period ${p}: kinds [${got}], expected [${want}]`);
  }
  for (const [p, want] of Object.entries(ex.exDeg || {})) {
    const got = (out.exDeg || {})[p] || [];
    if (multiset(got) !== multiset(want)) fail(`period ${p}: exact values of degree [${got}], expected [${want}]`);
  }
  for (const [p, want] of Object.entries(ex.method || {})) {
    const got = (out.methods || {})[p] || [];
    if (!got.includes(want)) fail(`period ${p}: proved by [${got}], expected a proof by ${want}`);
  }
  for (const p of ex.drawn || []) {
    if (out.kind === 'real' && !out.drawn.includes(p)) fail(`the diagram draws no ${p}-cycle (drawn: ${out.drawn.join(', ') || 'none'})`);
  }
  // every diagram is drawn without crossings: a functional graph is planar (cycles with trees hanging on them), and
  // the dashed arrows out of repelling cycles are laid out as a forest of components (crossings: n to override)
  if (ex.fitted) {
    const v = out.view;
    if (!v) fail('no view on the diagram');
    else if (!(v.inside && v.fill >= 0.8 && Math.abs(v.offX) < 0.05 && Math.abs(v.offY) < 0.05))
      fail(`the view is not fitted to the diagram: it fills ${(100 * v.fill).toFixed(0)}% of the canvas, centre off by (${(100 * v.offX).toFixed(0)}%, ${(100 * v.offY).toFixed(0)}%)${v.inside ? '' : ', part of it outside'}`);
  }
  if (out.crossings != null && out.crossings !== (ex.crossings || 0)) fail(`the diagram has ${out.crossings} edge crossings, expected ${ex.crossings || 0}`);
  for (const [k, want] of Object.entries(ex.stats || {})) if (!out.stats || out.stats[k] !== want) fail(`stats.${k} = ${out.stats && out.stats[k]}, expected ${want}`);
  for (const [d, want] of Object.entries(ex.samples || {})) {
    const got = (out.samples || {})[d] || 0;
    if (!countOK(got, want)) fail(`${got} sample starts go to ${d}, expected ${want} (all: ${JSON.stringify(out.samples)})`);
  }
  if (ex.escape && !(out.counts && out.counts.esc > 0)) fail('no orbit proved to escape');
  for (const [p, want] of Object.entries(ex.formal || {})) if (P(p).expected !== want) fail(`period ${p}: formal count ${P(p).expected}, expected ${want}`);
  for (const [p, want] of Object.entries(ex.attracting || {})) if ((P(p).attracting || 0) !== want) fail(`period ${p}: ${P(p).attracting || 0} attracting, expected ${want}`);
  for (const [p, want] of Object.entries(ex.absorbed || {})) if (!(P(p).absorbed > 0) === (want === '>0')) fail(`period ${p}: absorbed ${P(p).absorbed}, expected ${want}`);
  if (ex.julia) {
    const J = out.julia;
    for (const k of Object.keys(ex.julia.bounded || {})) if (J[k] !== true) fail(`Julia: ${k} ${JSON.stringify(ex.julia.bounded[k])} should stay bounded`);
    for (const k of Object.keys(ex.julia.escapes || {})) if (J[k] !== false) fail(`Julia: ${k} ${JSON.stringify(ex.julia.escapes[k])} should escape`);
    if (ex.julia.areaFraction) { const [lo, hi] = ex.julia.areaFraction; if (!(J.areaFraction >= lo && J.areaFraction <= hi)) fail(`Julia: filled area fraction ${J.areaFraction.toFixed(3)}, expected ${lo}–${hi}`); }
  }
  return F;
}

const list = CASES.filter(c => !only || c.id.includes(only) || c.group === only);
const A = await openApplet();
const results = [];
// every entry of the Examples menu has a case, and each such case loads exactly that entry
const EX = await A.page.evaluate(() => window.OrbitExplorerTest.examples.map((g, gi) => g.items.map((it, ii) => ({ key: gi + ':' + ii, it }))).flat());
for (const { key, it } of EX) {
  const c = CASES.find(c => c.example === key);
  if (!c) { console.log(`FAIL  example ${key} "${it.label}" has no case`); process.exitCode = 1; continue; }
  const strip = o => JSON.stringify(Object.fromEntries(Object.entries(o).filter(([k]) => k !== 'label').sort()));
  if (strip(it) !== strip(c.input)) { console.log(`FAIL  ${c.id}: input differs from the menu entry ${key}: ${strip(it)}`); process.exitCode = 1; }
}
const tally = { PASS: 0, FAIL: 0, XFAIL: 0, XPASS: 0 };
for (const c of list) {
  const julia = c.expect.julia ? { points: { ...c.expect.julia.bounded, ...c.expect.julia.escapes }, area: c.expect.julia.area } : null;
  const errBefore = A.errors.length;
  let out, F, G = [];
  try {
    out = c.unit ? await runUnit(A.page, c.unit) : await runCase(A.page, { input: c.input, julia, then: c.then });
    F = check(c, out, c.expect);
    if (c.gap) G = check(c, out, c.gap);
  } catch (e) { out = { kind: 'crash' }; F = ['harness: ' + e.message]; }
  const pageErr = A.errors.slice(errBefore);
  if (pageErr.length) F.push('page errors: ' + pageErr.join(' | '));
  const verdict = F.length ? (c.knownBug ? 'XFAIL' : 'FAIL') : (c.knownBug ? 'XPASS' : 'PASS');
  tally[verdict]++;
  console.log(`${verdict.padEnd(5)} ${c.id.padEnd(28)} ${c.group.padEnd(9)} ${String(out.ms ?? '').padStart(5)} ms${F.length ? '\n        ' + F.join('\n        ') : ''}${verdict === 'XFAIL' ? '\n        known bug: ' + c.knownBug : ''}${G.length ? '\n   GAP  ' + G.join('\n        ') : ''}`);
  if (verbose) console.log(JSON.stringify(out, (k, v) => (k === 'text' ? undefined : v)));
  results.push({ id: c.id, group: c.group, basis: c.basis, verdict, failures: F, gaps: G, knownBug: c.knownBug || null });
}
await A.close();
console.log(`\n${list.length} cases: ${tally.PASS} pass, ${tally.FAIL} fail, ${tally.XFAIL} known bugs still failing, ${tally.XPASS} known bugs now passing; ${results.filter(r => r.gaps.length).length} with gaps`);
if (jsonOut) fs.writeFileSync(jsonOut, JSON.stringify(results, null, 1));
process.exit(tally.FAIL || tally.XPASS || process.exitCode ? 1 : 0);
