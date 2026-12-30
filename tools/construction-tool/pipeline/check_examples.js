'use strict';
/* The examples of the Open dialog (EXAMPLES in the template).
     node check_examples.js
   An example that is a construction of its own must evaluate, keep its marked points apart, and open with its
   equalities holding: the tool only ever adds an equality by solving it, and takes for granted that they hold.
   (Until 2026-12-30 the equalizer example opened with AC = 0.966 and BD = 0.875, and the panel called them equal.)
   An example that is a catalog card must have a recipe. */
const fs = require('fs'), path = require('path'), core = require('./core');
const src = fs.readFileSync(path.join(__dirname, '..', 'construction-tool.template.html'), 'utf8');
const a = src.indexOf('const EXAMPLES = ['), b = src.indexOf('\n];', a);
if (a < 0 || b < 0) throw new Error('EXAMPLES not found in the template');
const EXAMPLES = new Function('FILE_FORMAT', src.slice(a, b + 3) + '\nreturn EXAMPLES;')('affinemess-construction');
const REC = path.join(__dirname, '..', 'recipes');
let bad = 0;
const fail = (e, why) => { bad++; console.log('FAIL', JSON.stringify(e.name) + ':', why); };
for (const e of EXAMPLES) {
  if (e.cat) {
    const [cell, num] = e.cat, f = path.join(REC, cell.replace(',', '_'), Math.floor(num / 1000) + '.json');
    if (!fs.existsSync(f) || !(JSON.parse(fs.readFileSync(f, 'utf8')).items || {})[num]) fail(e, `no recipe for card ${num} of (${cell})`);
    else console.log('ok  ', JSON.stringify(e.name) + ':', `catalog card ${num} of (${cell})`);
    continue;
  }
  const d = e.doc, V = core.evaluate(d.nodes), at = id => V.get(id), ok = p => p && p.x !== undefined;
  const P = d.marked.map(at);
  if (!P.every(ok)) { fail(e, 'a marked point does not exist'); continue; }
  const dc = core.distClasses(P);
  if (dc.cls[0].d < 1e-5 * dc.cls[dc.cls.length - 1].d) { fail(e, 'two marked points coincide'); continue; }
  let worst = 0, broken = false;
  for (const g of d.equalities || []) {
    const len = g.map(([i, j]) => ok(at(i)) && ok(at(j)) ? Math.hypot(at(i).x - at(j).x, at(i).y - at(j).y) : NaN);
    if (len.some(Number.isNaN)) { fail(e, 'an equality names a point that does not exist'); broken = true; break; }
    const hi = Math.max(...len), lo = Math.min(...len); worst = Math.max(worst, (hi - lo) / hi);
    if (hi - lo > core.DTOL * hi) { fail(e, `an equality does not hold: lengths ${len.map(v => v.toFixed(5)).join(', ')}`); broken = true; break; }
  }
  if (!broken) console.log('ok  ', JSON.stringify(e.name) + ':', `${P.length} points, ${dc.cls.length} distances` +
    ((d.equalities || []).length ? `, ${d.equalities.length} equalit${d.equalities.length > 1 ? 'ies' : 'y'} (off by ${worst.toExponential(1)} at most)` : ''));
}
console.log(bad ? bad + ' FAILED' : 'all ' + EXAMPLES.length + ' examples are sound');
process.exit(bad ? 1 : 0);
