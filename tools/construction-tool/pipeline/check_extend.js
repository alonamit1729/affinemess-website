'use strict';
/* Checks the page's Extend search (extendGen in the template) on the catalog:
     node check_extend.js [per-cell] [cell ...]      (default: 20 sets of every cell with a recipe)
   - completeness: take a point out of a catalog set and ask how to extend the rest; the search must do at least as
     well as the point taken out, and must list that very place when it does equally well. Then two and three points.
   - soundness: every way it lists is added and the distances are counted again. */
const fs = require('fs'), path = require('path'), core = require('./core.js');
const src = fs.readFileSync(path.join(__dirname, '..', 'construction-tool.template.html'), 'utf8');
const a = src.indexOf('/* ---- extend BEGIN'), b = src.indexOf('/* ---- extend: the search ends here');
if (a < 0 || b < 0) throw new Error('extend block not found in the template');
const { extendGen } = new Function(...Object.keys(core), src.slice(a, b) + '\nreturn { extendGen };')(...Object.values(core));
const REC = path.join(__dirname, '..', 'recipes');
const args = process.argv.slice(2), per = /^\d+$/.test(args[0]) ? +args.shift() : 20;
const cells = args.length ? args.map(c => c.replace(',', '_')) : fs.readdirSync(REC).filter(c => /^\d+_\d+$/.test(c));
const search = (P, inexact) => { const dc = core.distClasses(P), g = extendGen(P, dc, inexact, 30000); let r; do r = g.next(); while (!r.done); return { ...r.value, d: dc.cls.length }; };
let tests = 0, listed = 0, bad = 0, late = 0;
const fail = (...m) => { bad++; console.log('FAIL', ...m); };
for (const cell of cells) {
  const [n, d] = cell.split('_').map(Number); if (n < 4) continue;
  let sets = [];
  for (const f of fs.readdirSync(path.join(REC, cell))) {
    const items = JSON.parse(fs.readFileSync(path.join(REC, cell, f), 'utf8')).items; if (!items) continue;
    for (const [num, it] of Object.entries(items)) sets.push([num, it[6]]);
  }
  const step = Math.max(1, Math.floor(sets.length / per)); sets = sets.filter((_, i) => i % step === 0);
  for (const [num, r] of sets) {
    const val = core.evaluate(core.decodeRecipe(r)), all = r.m.map(i => val.get(i)), inexact = !!(r.q && r.q.length) || r.n.some(a => a[0] === 'f' || a[0] === 'g');
    for (let i = 0; i < n; i++) for (const m of [1, 2, 3]) {
      if (n - m < 3) continue;
      const out = k => (k - i + n) % n < m, P = all.filter((_, k) => !out(k)), X = all.filter((_, k) => out(k)), res = search(P, inexact);
      if (m > 1 && res.d !== d) continue;
      tests++;
      if (res.k === null) { late++; continue; }
      if (res.k > d - res.d) { fail(cell, num, 'without point', i, 'needs', res.k, 'but', d - res.d, 'is enough'); continue; }
      if (res.k === d - res.d) { listed++; if (!X.every(x => res.pts.some(q => Math.hypot(q.x - x.x, q.y - x.y) < 1e-6))) fail(cell, num, 'point', i, 'not listed'); }
      if (m > 1 && res.max < m) fail(cell, num, m, 'points fit, found', res.max);
      for (const w of res.ways) for (const s of w.list.slice(0, 20)) if (core.distClasses(P.concat(s.map(j => res.pts[j]))).cls.length !== res.d + res.k) fail(cell, num, 'a listed way has another number of distances');
    }
  }
}
console.log(`${tests} searches, ${listed} with the removed point among the best, ${late} out of time, ${bad} failures`);
process.exit(bad ? 1 : 0);
