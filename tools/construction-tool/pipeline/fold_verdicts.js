'use strict';
/* node fold_verdicts.js [<n>_<d> ...]   — fold ../verdicts.json into the finished ../recipes/ (all cells, or the ones
   named) without the search results that write_recipes.js needs: item[7] of each card and character 5 of its code in
   index.json. Only fills cards that have no verdict there yet, and touches nothing else; it stops if a file would not
   survive the round trip byte for byte. */
const fs = require('fs'), path = require('path');
const DEST = path.join(__dirname, '..', 'recipes');
const VCODE = v => !v ? '-' : v === 'rc' ? 'r' : v[0] === 'p' ? 'p' : v === 'tri' ? 't' : v === 's4' ? 'q' : v === 'cbrt' ? 'c' : v === 'nrc' ? 'b' : v === '?' ? '?' : 'u';   // as in write_recipes.js
const V = new Map();
for (const [cell, num, v] of JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'verdicts.json')))) if (v) V.set(cell + '#' + num, v);
const only = process.argv.slice(2);
for (const c of fs.readdirSync(DEST).sort()) {
  if (only.length && !only.includes(c)) continue;
  const dir = path.join(DEST, c), cell = c.replace('_', ','), filled = [];
  for (const f of fs.readdirSync(dir).filter(f => /^\d+\.json$/.test(f))) {
    const fn = path.join(dir, f), src = fs.readFileSync(fn, 'utf8'), C = JSON.parse(src);
    if (JSON.stringify(C) !== src) throw new Error('not byte-stable: ' + fn);
    let k = 0;
    for (const [num, item] of Object.entries(C.items)) {
      const v = V.get(cell + '#' + num);
      if (v && !item[7] && item[0] === 'rigid') { item[7] = v; filled.push([+num, v]); k++; }
    }
    if (k) fs.writeFileSync(fn, JSON.stringify(C));
  }
  if (!filled.length) continue;
  const fi = path.join(dir, 'index.json'), src = fs.readFileSync(fi, 'utf8'), I = JSON.parse(src);
  if (JSON.stringify(I) !== src) throw new Error('not byte-stable: ' + fi);
  const s = [...I.s];
  for (const [num, v] of filled) s[10 * (num - 1) + 5] = VCODE(v);
  I.s = s.join(''); fs.writeFileSync(fi, JSON.stringify(I));
  console.log(cell, filled.length, 'verdicts folded in');
}
