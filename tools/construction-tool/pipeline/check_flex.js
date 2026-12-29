/* The page's rigid / flexible verdict (flexVerdict) against the catalog: every rigid card and every family.
   node check_flex.js [cell ...]      prints, per kind of card, how many sets got each verdict, and the disagreements */
const fs = require('fs'), path = require('path'), core = require('./core');
const R = path.join(__dirname, '..', 'recipes'), cells = process.argv.slice(2).length ? process.argv.slice(2) : fs.readdirSync(R).filter(c => /^\d+_\d+$/.test(c));
const tally = {}, odd = []; let slow = [0, ''], skipped = 0;
for (const cell of cells) for (const f of fs.readdirSync(path.join(R, cell))) {
  const o = JSON.parse(fs.readFileSync(path.join(R, cell, f)));
  for (const [num, it] of Object.entries(o.items || {})) {
    const kind = it[0], rec = it[6]; if (!rec) { skipped++; continue; }
    const V = core.evaluate(core.decodeRecipe(rec)), P = rec.m.map(id => V.get(id));
    if (P.length < 3 || P.some(p => !p || p.x === undefined)) { skipped++; continue; }
    const dc = core.distClasses(P), d = +cell.split('_')[1];
    if (dc.cls.length !== d) { skipped++; continue; }
    const t0 = process.hrtime.bigint(), v = core.flexVerdict(P, dc), ms = Number(process.hrtime.bigint() - t0) / 1e6;
    if (ms > slow[0]) slow = [ms, cell + ' ' + num];
    const key = `${kind}: ${v.k === 0 ? 'rigid' : v.how === 'open' ? 'undecided' : 'flexible'} (${v.how})`;
    tally[key] = (tally[key] || 0) + 1;
    if (v.how === 'open' || (kind === 'rigid') !== (v.k === 0) || (kind !== 'rigid' && v.k !== it[1])) odd.push(`${cell} no. ${num}: ${kind} dim ${it[1]}, verdict k=${v.k} ${v.how}`);
  }
}
console.log(tally, 'skipped', skipped, 'slowest', slow); console.log(odd.length, 'disagreements'); odd.slice(0, 60).forEach(s => console.log(s));
