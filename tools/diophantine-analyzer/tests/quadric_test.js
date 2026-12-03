// node tests/quadric_test.js : quadric solver on known cases, plus random diagonal ternary/quaternary forms vs brute force
const path = require('path'); const E = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const cases = [['x^2 + y^2 = 2', 'Q', 'point'], ['x^2 + y^2 = 3', 'Q', 'none'], ['x^2 + y^2 = 21', 'Q', 'none'], ['3x^2 + 5y^2 = 7', 'Q', 'none'], ['x^2 - 2y^2 = 7', 'Q', 'point'],
  ['x^2 + y^2 + z^2 = 7', 'Q', 'none'], ['x^2 + y^2 + z^2 = 3', 'Q', 'point'], ['x^2 + y^2 = 3z^2', 'Z', 'none'], ['x^2 + 2y^2 + 3z^2 = 0', 'Q', 'none'], ['x^2 + y^2 + z^2 = w^2', 'Z', 'point'],
  ['x^2 + y^2 + z^2 + w^2 = 7', 'Q', 'point'], ['3x^2 + 4y^2 = 5z^2', 'Z', '?'], ['x^2 + y^2 = z^2 + 1', 'Q', 'point'], ['xy = z^2', 'Z', 'point'], ['x^2 - 3y^2 - 5z^2 + 15w^2 = 0', 'Z', 'none'],
  ['5x^2 + 7y^2 = 13z^2', 'Z', '?'], ['x^2 + xy + y^2 = 3', 'Q', 'point'], ['x^2 + y^2 + z^2 + w^2 = 0', 'Q', 'none'], ['2x^2 + 3y^2 - 5z^2 - 7w^2 + 11v^2 = 0', 'Z', 'point']];
let bad = 0;
for (const [s, d, want] of cases) {
  const P = E.buildProblem([s], { domain: d }); const r = E.quadricSolve(P);
  let ok = true, info = r.status;
  if (r.status === 'point') { const v = r.point.map(x => E.R(x)); const n = P.vars.length; const vals = r.homog ? v : (r.point[n] === 0n ? null : r.point.slice(0, n).map(x => E.rdiv(E.R(x), E.R(r.point[n])))); info += ' ' + r.point.join(',');
    if (vals && !E.verify(P, vals).ok && !r.point.every(x => x === 0n)) { ok = false; info += ' (point fails!)'; }
    if (r.param) { for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) { const sv = r.param.m === 1 ? [BigInt(a)] : [BigInt(a), BigInt(b), ...new Array(Math.max(0, r.param.m - 2)).fill(1n)]; const X = E.quadricEval(r, sv); if (X.every(x => x === 0n)) continue;
      const Qv = P.eqs[0].terms.reduce((acc, t) => { let v = t.c; const e = r.homog ? t.e : [...t.e, 2 - t.e.reduce((p, q) => p + q, 0)]; e.forEach((k, i) => { v *= X[i] ** BigInt(k); }); return acc + v; }, 0n); if (Qv !== 0n) { ok = false; info += ' (param fails)'; break; } } }
  }
  if (want !== '?' && (want === 'none') !== (r.status === 'none')) ok = false;
  if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', d, s.padEnd(36), info.slice(0, 80));
}
// random diagonal ternary forms: compare existence with brute force over |x|,|y|,|z| <= 40 (brute can only confirm existence)
let seed = 7; const rnd = (lo, hi) => { seed = (seed * 1103515245 + 12345) % 2147483648; return lo + seed % (hi - lo + 1); };
let cnt = 0;
for (let it = 0; it < 300; it++) {
  const a = [rnd(-30, 30), rnd(-30, 30), rnd(-30, 30)].map(BigInt); if (a.some(x => x === 0n)) continue;
  const z = E.diagZero(a); let brute = false;
  outer: for (let x = 0n; x <= 40n; x++) for (let y = -40n; y <= 40n; y++) for (let w = -40n; w <= 40n; w++) { if (x === 0n && y === 0n && w === 0n) continue; if (a[0] * x * x + a[1] * y * y + a[2] * w * w === 0n) { brute = true; break outer; } }
  if (z && a[0] * z[0] ** 2n + a[1] * z[1] ** 2n + a[2] * z[2] ** 2n !== 0n) { bad++; console.log('BAD ZERO', a.join(' '), z.join(' ')); }
  if (brute && !z) { bad++; console.log('MISSED', a.join(' ')); }
  cnt++;
}
console.log('random ternary tested', cnt); console.log(bad ? `${bad} FAILURES` : 'ALL OK');
// random diagonal quaternary forms: the zero found must be a zero; brute force (|v| <= 9) must not find one when we say none
let bad4 = 0, c4 = 0, none4 = 0;
for (let it = 0; it < 150; it++) {
  const a = [rnd(-12, 12), rnd(-12, 12), rnd(-12, 12), rnd(-12, 12)].map(BigInt); if (a.some(x => x === 0n)) continue; c4++;
  const z = E.diagZero(a);
  if (z) { if (a.reduce((s, x, i) => s + x * z[i] * z[i], 0n) !== 0n || z.every(x => x === 0n)) { bad4++; console.log('BAD4', a.join(' '), z.join(' ')); } continue; }
  none4++; const sq = x => x * x;
  outer: for (let p = -9n; p <= 9n; p++) for (let q = -9n; q <= 9n; q++) for (let r = -9n; r <= 9n; r++) for (let s = 0n; s <= 9n; s++) { if (!p && !q && !r && !s) continue; if (a[0] * sq(p) + a[1] * sq(q) + a[2] * sq(r) + a[3] * sq(s) === 0n) { bad4++; console.log('MISSED4', a.join(' '), [p, q, r, s].join(' ')); break outer; } }
}
console.log('random quaternary tested', c4, 'of which none', none4, bad4 ? `${bad4} FAILURES` : 'ALL OK');
