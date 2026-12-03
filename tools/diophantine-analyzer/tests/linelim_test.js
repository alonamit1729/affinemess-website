// node tests/linelim_test.js : elimination of linear variables; compare with brute force in a box
const path = require('path'); const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
let bad = 0; const ok = (c, m) => { if (!c) bad++; console.log(c ? 'ok  ' : 'FAIL', m); };
function brute(P, B) { const n = P.vars.length, out = new Set(); const x = new Array(n).fill(-B); for (;;) { if (E.verify(P, x.map(v => E.R(BigInt(v)))).ok) out.add(x.join()); let j = 0; while (j < n && x[j] === B) { x[j] = -B; j++; } if (j === n) break; x[j]++; } return out; }
function fromElim(L, P, B) { // all family points with free vars and kernel params in a generous range, kept if inside the box
  const out = new Set(); const k = L.free.length; const f = new Array(k).fill(-B); const T = 3 * B + 10;
  for (;;) { const tl = L.kern ? [...Array(2 * T + 1).keys()].map(i => i - T) : [0];
    const ts = L.kern === 0 ? [[]] : L.kern === 1 ? tl.map(t => [BigInt(t)]) : tl.flatMap(a => tl.map(b => [BigInt(a), BigInt(b)]));
    for (const t of ts) { const v = L.at(f.map(BigInt), t); if (v.every(q => q.d === 1n && q.n >= BigInt(-B) && q.n <= BigInt(B))) { if (!E.verify(P, v).ok) return null; out.add(v.map(q => q.n).join()); } }
    let j = 0; while (j < k && f[j] === B) { f[j] = -B; j++; } if (j === k) break; f[j]++; }
  return out; }
for (const [sys, B] of [[['x^2+y-z=0', '2x+5y-4z=0'], 12], [['3z = x^2 + y^2 + 1'], 10], [['2y = x^3 + x'], 30], [['x^2 = y - z'], 8], [['x*w + 2y + 4z = 3', 'x^2 + y - z = 1'], 6], [['5y = x^2 + 2'], 40], [['y + 2z = x^2', '3y + 4z = x^3'], 15], [['6z = x^2 + y^2'], 12]]) {
  const P = E.buildProblem(sys, { domain: 'Z' }); const L = E.linearElim(P);
  if (!L || L.reduced || L.tooMany) { ok(false, sys.join(' ; ') + ': not eliminated ' + JSON.stringify(L && { reduced: L.reduced, tooMany: L.tooMany })); continue; }
  const b = brute(P, B), f = fromElim(L, P, B); const same = f && b.size === f.size && [...b].every(x => f.has(x));
  ok(same, `${sys.join(' ; ')}: d = [${L.d}], D = ${L.D}, good classes ${L.good ? L.good.length + '/' + L.classes : 'all'}, kernel ${L.kern}; box ${B}: brute ${b.size}, family ${f ? f.size : 'BAD POINT'}`);
}
console.log(bad ? bad + ' FAILURES' : 'ALL OK');
