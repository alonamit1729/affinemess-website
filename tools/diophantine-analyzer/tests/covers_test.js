// Descent on genus-1 covers (pari/am.gp: am_q4, am_dc, am_fq), in the WebAssembly PARI the page uses: node tests/covers_test.js
// Checked against Cohen, Number Theory I: the table of Fermat quartics (p. 410), Corollary 6.4.11(1), the examples of
// 6.4.4 and 6.5.3; and against brute force for small coefficients (a claimed "no solution" must never meet a solution).
(async () => {
  const run = await require('./pari_node.js')(); let fail = 0, n = 0;
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, String(info).slice(0, 300)); } };
  const call = code => { const out = run(`print(am_js(${code}))`).trim().split('\n').pop(); try { return JSON.parse(out); } catch (e) { return { err: out }; } };
  const gcd = (a, b) => { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) [a, b] = [b, a % b]; return a; };
  const isSq = v => { if (v < 0n) return false; let r = BigInt(Math.floor(Math.sqrt(Number(v)))); while (r * r > v) r--; while ((r + 1n) * (r + 1n) <= v) r++; return r * r === v; };

  // ---- Fermat quartics x^4 + y^4 = c, c <= 10000 locally soluble and free of fourth powers ----
  const els = c => { let m = c; if (c % 16 !== 1 && c % 16 !== 2) return false; if ([3, 4].includes(c % 5) || [7, 8, 11].includes(c % 13) || [4, 5, 6, 9, 13, 22, 28].includes(c % 29)) return false;
    for (let p = 2; p * p <= m; p++) { let e = 0; while (m % p === 0) { m /= p; e++; } if (e >= 4 || (e && p > 2 && p % 8 !== 1)) return false; } return !(m > 2 && m % 8 !== 1); };
  const soluble = [17, 82, 97, 257, 337, 626, 641, 706, 881, 1297, 1921, 2402, 2417, 2482, 2657, 3026, 3697, 4097, 4177, 4721, 5906, 6497, 6562, 6577, 6817, 7186, 8962]; // Cohen's table: c with a rational point
  const open = [], by = {};
  for (let c = 1; c <= 10000; c++) if (els(c)) { const o = call(`am_fq(${c})`); if (o.err) { check(`fq ${c}`, false, o.err); continue; } by[o[2]] = (by[o[2]] || 0) + 1;
    if (o[2] === 'open') open.push(c); else if (soluble.includes(c)) check(`fq ${c}: has a rational point but method ${o[2]}`, false);
    for (const [x, y] of o[3]) { const [xn, xd] = (x + '/1').split('/').map(BigInt), [yn, yd] = (y + '/1').split('/').map(BigInt); check(`fq ${c}: point`, xn ** 4n * yd ** 4n + yn ** 4n * xd ** 4n === BigInt(c) * xd ** 4n * yd ** 4n); } }
  check('fq: undecided c are the soluble ones and 4481, 7537, 8882', open.join() === [...soluble, 4481, 7537, 8882].sort((a, b) => a - b).join(), open.join());
  check('fq: 77 of the 80 insoluble c decided', (by.E0 || 0) + (by.F0 || 0) + (by.bm || 0) + (by.dem || 0) + (by.E0L || 0) + (by.F0L || 0) === 79, JSON.stringify(by)); // 77 and c = 1, 2
  { const o1 = call('am_fq(1)'), o2 = call('am_fq(2)'); check('fq 1: four points', o1[3].length === 4); check('fq 2: four points', o2[3].length === 4 && o2[3].every(p => p.every(v => v === '1' || v === '-1'))); }
  { const o = call('am_fq2(17, 16)'); check('fq 17/16 reduces to 17 with m = 8, q = 16', o[1] === '17' && o[9] === '8' && o[10] === '16'); }
  // the descent in Z[zeta_8] never excludes a c with a rational point
  { let bad = 0, tested = 0; for (let x = 0; x <= 14; x++) for (let y = Math.max(x, 1); y <= 14; y++) { if (gcd(BigInt(x), BigInt(y)) !== 1n) continue; const c = x ** 4 + y ** 4; if (c < 3 || !els(c)) continue; tested++; const o = call(`am_bm(${c})`); if (o === 0 || o[0] !== '0') bad++; }
    check(`bm: ${tested} soluble c pass`, tested > 40 && bad === 0, bad); }

  // ---- diagonal cubics ----
  { const o = call('am_dc(1, 55, 66)'); check('x^3 + 55y^3 + 66z^3: rank 1, no solution', o[6] === '1' && o[12] === '0' && o[15] === '1', JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_dc(1, 17, 41)'); check('x^3 + 17y^3 + 41z^3: the solution of the book', o[12] === '1' && o[13][0].join() === '149105,-140161,101988', JSON.stringify(o[13]).slice(0, 200)); }
  { const o = call('am_dc(1, 41, 59)'); check('x^3 + 41y^3 + 59z^3: the solution of the book', o[12] === '1' && o[13][0].join() === '147267,-6040,-37793', JSON.stringify(o[13]).slice(0, 200)); }
  { const o = call('am_dc(3, 4, 5)'); check('Selmer: rank 0, no solution', o[6] === '0' && o[12] === '0' && o[15] === '1'); }
  { let wrong = 0, cases = 0; for (let a = 1; a <= 3; a++) for (let b = 1; b <= 12; b++) for (let c = b; c <= 14; c++) { const o = call(`am_dc(${a}, ${b}, ${c})`); if (o.err) { check(`dc ${a} ${b} ${c}`, false, o.err); continue; } cases++;
      let found = false; for (let x = -40; x <= 40 && !found; x++) for (let y = -40; y <= 40 && !found; y++) { if (!x && !y) continue; const t = -(a * x ** 3 + b * y ** 3); if (t % c) continue; const z = Math.round(Math.cbrt(t / c)); if (c * z ** 3 === t) found = true; }
      if (found && o[12] !== '1') { wrong++; console.log('dc misses a solution', a, b, c); }
      for (const s of o[13]) { const [x, y, z] = s.map(BigInt); if (BigInt(a) * x ** 3n + BigInt(b) * y ** 3n + BigInt(c) * z ** 3n !== 0n) wrong++; } }
    check(`dc: ${cases} small cubics against a search`, wrong === 0, wrong); }

  // ---- even quartics w^2 = a x^4 + b x^2 y^2 + c y^4 ----
  { const o = call('am_q4(17, 0, 17)'); check('17(x^4 + y^4): rank 2, soluble, (1, 2) and (2, 13)', o[6] === '2' && o[12] === '1' && o[13].some(s => s.join() === '1,2,17') && o[13].some(s => s.join() === '2,13,697')); }
  for (const c of [3, 7, 41, 1513, 2993, 4658]) { const o = call(`am_q4(${c}, 0, ${c})`); check(`x^4 + y^4 = ${c} z^2: no solution`, o[12] === '0' && o[15] === '1', JSON.stringify(o).slice(0, 160)); }
  for (const c of [34, 73, 89, 137, 233]) { const o = call(`am_q4(${c}, 0, ${c})`); check(`x^4 + y^4 = ${c} z^2`, o[15] === '1' || o[12] === '1', JSON.stringify(o).slice(0, 160)); }
  { const o = call('am_q4(1, 0, -2)'); check('x^4 - 2y^4 = z^2: (3, 2, 7)', o[12] === '1' && o[13].some(s => s.join() === '3,2,7')); }
  { let wrong = 0, cases = 0; for (let a = -5; a <= 7; a++) for (let b = -3; b <= 3; b++) for (let c = -5; c <= 7; c++) { if (!a || !c || b * b === 4 * a * c) continue; const o = call(`am_q4(${a}, ${b}, ${c})`); if (o.err) { check(`q4 ${a} ${b} ${c}`, false, o.err); continue; } cases++;
      let found = false; for (let M = 0; M <= 30 && !found; M++) for (let e = 0; e <= 30 && !found; e++) { if ((!M && !e) || gcd(BigInt(M), BigInt(e)) !== 1n) continue; if (isSq(BigInt(a * M ** 4 + b * M * M * e * e + c * e ** 4))) found = true; }
      if (found && o[12] !== '1') { wrong++; console.log('q4 misses a solution', a, b, c); }
      for (const s of o[13]) { const [M, e, N] = s.map(BigInt); if (N * N !== BigInt(a) * M ** 4n + BigInt(b) * M * M * e * e + BigInt(c) * e ** 4n) wrong++; } }
    check(`q4: ${cases} small quartics against a search`, wrong === 0, wrong); }
  // ---- rank, generators, integral points (am_er); congruent numbers (am_cn); Heegner points (am_mwph) ----
  { const o = call('am_er([0,0,0,315844,0], 0)'); check('y^2 = x^3 + 315844x: rank 0', o[2] === '0' && o[3] === '0' && o[9] === '2'); }
  { const o = call('am_er([1,2,3,4,500], 1)'); check('[1,2,3,4,500]: rank 1, a proven basis, integral x = -8, 86', o[1] === '2' && o[3] === '1' && o[7] === '1' && o[8].join() === '-8,86', JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_er([0,0,0,-7,10], 1)'); check('y^2 = x^3 - 7x + 10: rank 2, 13 integral x (26 points)', o[3] === '2' && o[7] === '1' && o[8].length === 13 && o[8].includes('302'), JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_er([0,0,0,0,1000000001], 1)'); check('y^2 = x^3 + 10^9 + 1: rank 2, integral x = -1000, 2250000002000', o[3] === '2' && o[7] === '1' && o[8].join() === '-1000,2250000002000', JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_er([0,0,0,17,5], 1)'); check('y^2 = x^3 + 17x + 5: rank 1, no integral point', o[3] === '1' && o[7] === '1' && o[8].length === 0, JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_cn(137)'); check('137: rank 2 with two points', o[4] === '2' && o[5].length === 2, JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_cn(157)'); check('157: rank 1 from the L-function, a Heegner point', o[3] === '1' && o[4] === '1' && o[7] === '1' && o[5].length === 1 && o[6].some(t => /Heegner/.test(t)), JSON.stringify(o).slice(0, 200)); }
  { const o = call('am_cn(1)'); check('1 is not congruent: rank 0', o[4] === '0'); }
  { const o = call('am_dc(313, 313, -1)'); const pos = o[13].filter(s => s.every(v => !v.startsWith('-') && v !== '0'));
    check('313(x^3 + y^3) = t^3: a positive solution from 9P + T', o[12] === '1' && pos.length === 1 && pos[0].every(v => v.length > 6000) && 313n * (BigInt(pos[0][0]) ** 3n + BigInt(pos[0][1]) ** 3n) === BigInt(pos[0][2]) ** 3n, JSON.stringify(o).slice(0, 120)); }
  console.log(fail ? `${fail} FAILED of ${n}` : `all ${n} passed`); process.exit(fail ? 1 : 0);
})();
