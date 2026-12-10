// node tests/examples_test.js : the Examples browser's list (EXAMPLES in src/app.js)
// 1. Every example is a benchmark case with the same equations, domain and constraints (Alon, 2026-12-09).
// 2. Every equation parses, every tag is declared, the first tag is a section, titles are unique.
const fs = require('fs'), path = require('path');
const src = fs.readFileSync(path.join(__dirname, '..', 'src', 'app.js'), 'utf8');
const a = src.indexOf('const EX_SECTIONS = ['), b = src.indexOf('const CONS = [');
const { EX_SECTIONS, EX_EXTRA, EXAMPLES } = new Function(src.slice(a, b) + '; return { EX_SECTIONS, EX_EXTRA, EXAMPLES };')();
const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const bench = JSON.parse(fs.readFileSync(path.join(__dirname, 'benchmark.json'), 'utf8')).cases;
let fails = 0; const bad = m => { console.log('FAIL ' + m); fails++; };
const key = (eq, d, cons) => { const P = E.buildProblem(eq, { domain: d }); return (P.ok ? E.eqKey(P) : eq.join(' ; ')) + '|' + d + '|' + cons.slice().sort().join(','); };
const have = new Set(bench.map(c => key(c.eq, c.d || 'Z', c.cons || [])));
const secs = new Set(EX_SECTIONS.map(t => t.k)), tags = new Set([...secs, ...EX_EXTRA.map(t => t.k)]), seen = new Set(), used = new Set();
for (const x of EXAMPLES) {
  const cons = Object.keys(x.c || {}).filter(k => x.c[k]);
  if (!x.t || !x.n || !Array.isArray(x.e) || !x.e.length) bad('incomplete entry: ' + JSON.stringify(x).slice(0, 80));
  if (seen.has(x.t)) bad('duplicate title: ' + x.t); seen.add(x.t);
  for (const s of x.e) if (!E.parseEquation(s).ok) bad(`${x.t}: does not parse: ${s}`);
  if (!x.g || !x.g.length || !secs.has(x.g[0])) bad(`${x.t}: the first tag must be a section`);
  for (const g of x.g || []) { if (!tags.has(g)) bad(`${x.t}: unknown tag ${g}`); used.add(g); }
  if (new Set(x.g).size !== x.g.length) bad(`${x.t}: repeated tag`);
  if (!have.has(key(x.e, x.d || 'Z', cons))) bad(`${x.t}: not a benchmark case (${x.e.join(' ; ')} over ${x.d || 'Z'}${cons.length ? ', ' + cons.join(', ') : ''})`);
}
for (const t of tags) if (!used.has(t)) bad('tag without examples: ' + t);
console.log(`${EXAMPLES.length} examples, ${tags.size} tags, ${fails} failures`);
process.exit(fails ? 1 : 0);
