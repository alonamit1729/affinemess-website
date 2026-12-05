// Re-check pending log entries before approving them (for the owner or a Claude session acting for the owner).
// Input: the JSON lines that db_list returns for collection "pending" (one {"id","data":{"items":[...]}} per line),
// saved to a file. Usage: node review/check_pending.js pending.jsonl
// For each item still "pending" it prints a verdict:
//   solution     -> re-verified by exact substitution into the problem rebuilt from item.lines (domain, constraints)
//   certificate  -> every listed tuple re-verified (completeness itself comes from Sage, as on the page)
//   other kinds  -> "needs judgment": references, arguments and notes are read, not computed
// Approve only what prints OK; bring anything else to Alon. See NOTES.md, "Pending log entries".
const fs = require('fs'), path = require('path');
const DE = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const lines = fs.readFileSync(process.argv[2], 'utf8').split('\n').map(l => l.trim()).filter(l => l.startsWith('{'));
for (const l of lines) {
  const doc = JSON.parse(l); const items = (doc.data && doc.data.items) || [];
  for (const it of items) {
    if (it.status !== 'pending') continue;
    const tag = `${doc.id}/${it.pid} ${it.kind}`;
    if (!Array.isArray(it.lines) || !it.lines.length) { console.log(`${tag}: NEEDS JUDGMENT (no equation lines stored)`); continue; }
    const cons = {}; for (const k of it.cons || []) cons[k] = true;
    const P = DE.buildProblem(it.lines, { domain: it.domain === 'Q' ? 'Q' : 'Z', constraints: cons });
    if (!P.ok) { console.log(`${tag}: REJECT? equation does not parse: ${it.lines.join('; ')}`); continue; }
    if (DE.eqKey(P) !== it.eqKey) { console.log(`${tag}: NEEDS JUDGMENT (stored eqKey does not match the lines)`); continue; }
    const check = vals => { try { return DE.verify(it.kind === 'certificate' ? Object.assign({}, P, { constraints: {} }) : P, vals.map(v => DE.rParse(String(v)))).ok; } catch (e) { return false; } };
    if (it.kind === 'solution') console.log(`${tag}: ${check(it.values || []) ? 'OK' : 'REJECT (does not satisfy the equation)'} (${(it.values || []).join(', ')}) for ${it.lines.join('; ')}`);
    else if (it.kind === 'certificate') { const bad = (it.values || []).filter(t => !check(t)); console.log(`${tag}: ${bad.length ? 'REJECT (' + bad.length + ' tuples fail)' : 'OK (all ' + (it.values || []).length + ' tuples verify)'} for ${it.lines.join('; ')}`); }
    else console.log(`${tag}: NEEDS JUDGMENT: ${it.text || ''} ${it.source ? '[source: ' + it.source + ']' : ''}`);
  }
}
