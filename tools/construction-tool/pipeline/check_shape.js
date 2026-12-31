'use strict';
/* The editor's count of the parameters of a free drawing (shapeFreedom in the template).
     node check_shape.js          (a few seconds)
   Constructions with a known count, most of them where a first-order count at one position is wrong or the equalities are
   dependent; then every family card of the catalog, whose count must be the catalog's dimension. */
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'construction-tool.template.html'), 'utf8');
const fn = name => { const a = src.indexOf('\nfunction ' + name + '('); if (a < 0) throw new Error(name + ' not found in the template'); const e = src.indexOf('\n}', a), l = src.indexOf('\n', a + 1); return src.slice(a, /\}\s*$/.test(src.slice(a, l)) && src.slice(a, l).includes('{') ? l : e + 2); };
const load = new Function(`"use strict"; const EPS = 1e-9, DTOL = 1e-9; let S, V, byId;
  ${['deps', 'latVec', 'polyGeom', 'curveVal', 'meet', 'evaluate', 'decodeRecipe', 'distClasses', 'varLayout', 'getX', 'overrideFor', 'consEqs', 'eqCount', 'gauss', 'shapeFreedom'].map(fn).join('\n')}
  return r => { S = { nodes: decodeRecipe(r), marked: r.m, cons: r.q || [] }; byId = new Map(S.nodes.map(n => [n.id, n])); V = evaluate(S.nodes);
    const ids = S.marked.filter(id => V.get(id)), P = ids.map(id => V.get(id)); return shapeFreedom({ ids, P, dc: distClasses(P) }); };`)();
const A = ['b', 0, 0], B = ['b', 1, 0], Y = ['b', 0, 1], free = p => p.map(([x, y]) => ['f', x, y]);
const hex = [[0, 0], ...[0, 1, 2, 3, 4, 5].map(k => [Math.cos(k * Math.PI / 3), Math.sin(k * Math.PI / 3)])];
const wheel = [[...[1, 2, 3, 4, 5, 6].map(k => [0, k]), ...[1, 2, 3, 4, 5, 6].map(k => [k, k % 6 + 1])]];
const cos = t => ({ n: [A, Y, ['c', 0, 1], ['g', 2, t], ['par', 0, 1, 3], ['perp', 0, 1, 1], ['x', 4, 5, 0]], m: [0, 1, 6] });
const axis = [A, Y, ['s', 0, 1, 0, -1], ['l', 0, 2], ['g', 3, 0]];
const card = (() => { const r = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'recipes', '6_6', '43.json'))).items[43166][6]; r.q[0].pop(); return r; })();
const CASES = [
  ['|cos t| at t = 0', cos(0), 1], ['|cos t| at t = 0.1', cos(0.1), 1], ['|cos t| at t = π', cos(Math.PI), 1],
  ['the same by a free point and an equality', { n: [A, Y, ['c', 0, 1], ['f', 1, 0], ...cos(0).n.slice(4)], m: [0, 1, 6], q: [[[0, 3], [0, 1]]] }, 1],
  ['equilateral triangle carried by a slider', { n: [A, B, ['c', 0, 1], ['g', 2, 0.7], ['t', 0, 3, 0, 1]], m: [0, 3, 4] }, 0],
  ['equality of lengths that are equal anyway', { n: [A, B, ['f', 0.6, 1.1], ['t', 0, 2, 0, 1]], m: [0, 1, 2, 3], q: [[[0, 2], [0, 3]]] }, 2],
  ['rhombus', { n: free([[0, 0], [1, 0], [1.6, 0.8], [0.6, 0.8]]), m: [0, 1, 2, 3], q: [[[0, 1], [1, 2], [2, 3], [3, 0]]] }, 1],
  ['hexagonal wheel, 12 equal edges', { n: free(hex), m: [0, 1, 2, 3, 4, 5, 6], q: wheel }, 0],
  ['hexagonal wheel and a free point', { n: free([...hex, [2.3, 0.4]]), m: [0, 1, 2, 3, 4, 5, 6, 7], q: wheel }, 2],
  ['crossing u² = v²', { n: [...axis, ['l', 0, 1], ['g', 5, 0], ['par', 0, 1, 4], ['par', 0, 2, 6], ['x', 7, 8, 0]], m: [1, 2, 9], q: [[[4, 1], [6, 2]]] }, 1],
  ['t² = 0 (0 parameters, not decided)', { n: axis, m: [4, 1, 2], q: [[[4, 1], [0, 1]]] }, null],
  ['(6,6) no. 43166 with one equality removed', card, 1],
  ['three free points', { n: free([[0, 0], [1, 0], [0.4, 0.9]]), m: [0, 1, 2] }, 2],
];
let bad = 0;
for (const [name, r, want] of CASES) { const k = load(r); if (k !== want) { bad++; console.log('FAIL', name + ':', k, 'instead of', want); } }
const R = path.join(__dirname, '..', 'recipes'); let n = 0;
for (const c of fs.readdirSync(R).filter(c => /^\d+_\d+$/.test(c))) for (const f of fs.readdirSync(path.join(R, c)).filter(f => /^\d+\.json$/.test(f)))
  for (const [num, v] of Object.entries(JSON.parse(fs.readFileSync(path.join(R, c, f), 'utf8')).items)) {
    if (v[0] !== 'family' || !v[6]) continue;
    n++; const k = load(v[6]); if (k !== v[1]) { bad++; console.log('FAIL', `(${c}) no. ${num}:`, k, 'instead of', v[1]); }
  }
console.log(`${CASES.length} constructions and ${n} family cards, ${bad} wrong`);
process.exitCode = bad ? 1 : 0;
