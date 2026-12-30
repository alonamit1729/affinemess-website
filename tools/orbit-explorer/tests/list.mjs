// Writes CASES.md, a readable list of the regression cases: node tools/orbit-explorer/tests/list.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CASES } from './cases.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const SPACE = { I: '[a,b]', R: 'ℝ', Z: 'ℤ', ZN: 'ℤ/n', Q: 'ℚ', C: 'ℂ' };
function where(i) {
  const par = i.params ? ', ' + Object.entries(i.params).map(([k, v]) => `${k} = ${v[0]}`).join(', ') : '';
  if (i.space === 'I') return `[${i.lo}, ${i.hi}]${par}`;
  if (i.space === 'R') return `ℝ, search [${i.lo}, ${i.hi}]${par}`;
  if (i.space === 'Z') return `ℤ, starts |x| ≤ ${i.zM}${par}`;
  if (i.space === 'ZN') return `ℤ/${i.mod}${par}`;
  if (i.space === 'Q') return `ℚ, q ≤ ${i.qDen}, |x| ≤ ${i.qW}${par}`;
  return `ℂ, window ±${i.view.span / 2}${par}`;
}
function expText(e) {
  const out = [];
  const cyc = Object.entries(e.cycles || {}).map(([p, v]) => `${p}: ${Array.isArray(v) ? v.join('–') : v}`);
  if (e.cycles) out.push('cycles ' + (cyc.length ? cyc.join(', ') : 'none') + (e.only ? ' (no others)' : ''));
  if (e.continuum) out.push(Object.entries(e.continuum).map(([p, v]) => `period ${p}: ${v === 'continuum' ? '∞' : v === 'none' ? '0 (lower iterate is id)' : v === 'notid' ? '? (proved not exactly id)' : v === null ? 'no ∞ or ?' : '?'}`).join(', '));
  if (e.status) out.push(Object.entries(e.status).map(([p, v]) => `period ${p} ${v}`).join(', '));
  if ('sharkBest' in e) out.push(`Sharkovsky: strongest proved ${e.sharkBest ?? 'none'}`);
  if ('sharkCond' in e) out.push(`conditional ${e.sharkCond}`);
  if (e.cont) out.push(`continuity ${e.cont}`);
  if (e.inv) out.push(`maps into itself: ${e.inv}`);
  if (e.has) for (const [p, cs] of Object.entries(e.has)) for (const c of cs) out.push(`has {${c.map(v => typeof v === 'number' ? +v.toFixed(4) : v).join(', ')}}`);
  if (e.kinds) out.push(Object.entries(e.kinds).map(([p, k]) => `period ${p}: ${k.join(', ')}`).join('; '));
  if (e.stats) out.push('stats ' + Object.entries(e.stats).map(([k, v]) => `${k} ${v}`).join(', '));
  if (e.samples) out.push('samples: ' + Object.entries(e.samples).map(([d, n]) => `${n} → ${d}`).join(', '));
  if (e.escape) out.push('escape proved' + (e.escWhy ? ` (${e.escWhy})` : ''));
  if (e.attracting) out.push('attracting ' + Object.entries(e.attracting).map(([p, v]) => `${p}: ${v}`).join(', '));
  if (e.absorbed) out.push('absorbed at ' + Object.keys(e.absorbed).join(', '));
  if (e.julia) {
    const J = e.julia, b = Object.values(J.bounded || {}).map(z => z.join('+') + 'i'), s = Object.values(J.escapes || {}).map(z => z.join('+') + 'i');
    out.push(`Julia: bounded ${b.join(', ') || '–'}; escape ${s.join(', ') || '–'}` + (J.areaFraction ? `; area ${J.areaFraction.join('–')} of the box` : ''));
  }
  if (e.drawn) out.push('diagram draws period ' + e.drawn.join(', '));
  if (e.state) out.push('state ' + e.state);
  if ('seq' in e) out.push('answers ' + JSON.stringify(e.seq) + ', in order');
  if (e.ids) { const k = e.ids.map((b, i) => b ? i + 1 : 0).filter(Boolean); out.push(k.length ? `f^k = id exactly for k = ${k.join(', ')} (k ≤ ${e.ids.length})` : `no f^k = id for k ≤ ${e.ids.length}`); }
  if (e.text) out.push('panel says ' + e.text.map(t => `"${t}"`).join(', '));
  if (e.notText) out.push('panel does not say ' + e.notText.map(t => `"${t}"`).join(', '));
  if (e.error) out.push(`refuses: "${e.error}…"`);
  return out.join('; ');
}
let md = '# Orbit Explorer regression cases\n\nGenerated from `cases.mjs` by `list.mjs`; run them with `node tools/orbit-explorer/tests/run.mjs`.\n' +
  'Basis: **proved** = theorem, exact computation or brute force; **numerical** = established numerically. ' +
  '“Gap” = true mathematically but beyond what the tool is designed to show yet.\n';
const groups = [...new Set(CASES.map(c => c.group))];
for (const g of groups) {
  const L = CASES.filter(c => c.group === g);
  md += `\n## ${g} (${L.length})\n\n| # | case | map | where | expected | basis | diagram |\n|---|---|---|---|---|---|---|\n`;
  L.forEach(c => {
    const exp = expText(c.expect) + (c.gap ? `. Gap: ${expText(c.gap)}` : '') + (c.knownBug ? `. **Known bug:** ${c.knownBug}` : '');
    md += `| ${CASES.indexOf(c) + 1} | ${c.id} | \`${(c.input || c.unit).src}\` | ${c.unit ? `\`DynEngine.${c.unit.fn}\`, n = ${JSON.stringify(c.unit.n)}` : where(c.input)} | ${exp.replace(/\|/g, '\\|')}<br><sub>${c.math.replace(/\|/g, '\\|')}</sub> | ${c.basis} | ${c.diagram} |\n`;
  });
}
fs.writeFileSync(path.join(here, 'CASES.md'), md);
console.log(`wrote CASES.md (${CASES.length} cases)`);
