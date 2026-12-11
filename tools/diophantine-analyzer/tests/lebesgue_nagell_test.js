// node tests/lebesgue_nagell_test.js src/engine.js : x^2 + D = y^n by descent (engine lnDescent), against the
// Bugeaud–Mignotte–Siksek table for D <= 100 and against a brute-force search beyond it.
const path = require('path');
const E = require(path.resolve(process.argv[2] || 'src/engine.js'))();
let fails = 0; const ok = (c, m) => { if (!c) { console.log('FAIL ' + m); fails++; } else if (process.env.V) console.log('ok   ' + m); };
// 1. integer roots
ok(E.polyIntRoots([-6n, 11n, -6n, 1n]).join() === '1,2,3', 'roots of (t-1)(t-2)(t-3)');
ok(E.polyIntRoots([4n, -4n, 1n]).join() === '2', 'double root (t-2)^2');
ok(E.polyIntRoots([36n, 0n, -13n, 0n, 1n]).join() === '-3,-2,2,3', 'roots of (t^2-4)(t^2-9)');
ok(E.polyIntRoots([1n, 0n, 1n]).length === 0, 't^2 + 1 has none');
ok(E.polyIntRoots([-2n, 0n, 1n]).length === 0, 't^2 - 2 has none');
ok(E.polyIntRoots([0n, 0n, -1000000007n, 1n]).join() === '0,1000000007', 't^2 (t - 1000000007)');
// 2. class numbers of Q(sqrt(-D)) (known values)
const H = { 3: 1, 4: 1, 7: 1, 8: 1, 11: 1, 15: 2, 19: 1, 20: 2, 23: 3, 24: 2, 31: 3, 35: 2, 39: 4, 40: 2, 43: 1, 47: 5, 67: 1, 71: 7, 84: 4, 163: 1, 164: 8, 296: 10, 344: 10, 1364: 28, 5923: 7 };
for (const [d, h] of Object.entries(H)) ok(E.classNumberNeg(-BigInt(d)) === h, `h(-${d}) = ${h}, got ${E.classNumberNeg(-BigInt(d))}`);
// 3. the descent agrees with the table wherever it applies (D <= 100, 3 <= n <= 30)
let applied = 0, blocked = 0, na = 0;
for (let D = 2; D <= 100; D++) for (let n = 3; n <= 30; n++) {
  const r = E.lnDescent(D, n); if (!r) { na++; continue; } if (r.kind === 'blocked') { blocked++; continue; } applied++;
  const want = E.lnTable(D).filter(t => Number(t[2]) === n).map(t => `${t[0]},${t[1]}`).sort().join(' ');
  const got = r.sols.map(s => s.join(',')).sort().join(' ');
  ok(want === got, `D = ${D}, n = ${n} (${r.kind}): table [${want}] descent [${got}]`);
}
console.log(`table comparison: descent applied to ${applied} (D, n), blocked by the class number in ${blocked}, not applicable in ${na}`);
// 4. beyond the table: every solution found by brute force (|x| <= 3*10^6) is found by the descent
let bf = 0;
for (const n of [3, 5, 7]) { const pw = new Map(); for (let y = 1n; y ** BigInt(n) <= 9000000n ** 2n + 4000n; y++) pw.set(y ** BigInt(n), y);
  const byD = new Map(); for (const [v, y] of pw) { let x = BigInt(Math.floor(Math.sqrt(Number(v)))); while (x * x > v) x--; while ((x + 1n) * (x + 1n) <= v) x++;
    for (let k = 0n; k < 3n && x - k >= 1n; k++) { const D = v - (x - k) * (x - k); if (D >= 101n && D <= 3000n) { if (!byD.has(D)) byD.set(D, []); byD.get(D).push(`${x - k},${y}`); } } }
  // complete brute force for small x as well
  for (let D = 101n; D <= 3000n; D++) { const r = E.lnDescent(D, n); if (!r || r.kind !== 'descent') continue; const got = new Set(r.sols.map(s => s.join(',')));
    const small = []; for (let x = 1n; x <= 3000n; x++) { const y = pw.get(x * x + D); if (y) small.push(`${x},${y}`); }
    for (const s of small.concat(byD.get(D) || [])) { bf++; ok(got.has(s), `D = ${D}, n = ${n}: brute force found ${s}, descent has [${[...got].join(' ')}]`); } } }
console.log(`brute force beyond the table: ${bf} solutions, all in the descent's lists`);
// 5. the cases Alon asked for (2026-12-11)
{ const r = E.lnDescent(163, 5); ok(r && r.kind === 'descent' && r.h === 1 && r.sols.length === 0, 'x^2 + 163 = y^5: none');
  const s = E.lnDescent(341, 5); ok(s && s.kind === 'descent' && s.h === 28 && s.sols.join() === '2759646,377', 'x^2 + 341 = y^5: (2759646, 377)');
  ok(2759646n ** 2n + 341n === 377n ** 5n, '2759646^2 + 341 = 377^5');
  const t = E.lnDescent(19, 5); ok(t && t.sols.join() === '22434,55', 'x^2 + 19 = y^5: (22434, 55)');
  ok(E.lnDescent(74, 5).kind === 'blocked', 'x^2 + 74 = y^5: 5 divides h(-296) = 10 (the case of Mignotte and de Weger)'); ok(E.lnDescent(7, 5) === null, 'D = 7 (mod 8): not applicable');
  const e = E.lnDescent(17, 4); ok(e.kind === 'even' && e.sols.join() === '8,3', 'x^2 + 17 = y^4: (8, 3)'); }
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
