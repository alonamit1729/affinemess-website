// Descent in a quadratic field (pari/am.gp: am_qd; engine: qdShape), in the WebAssembly PARI.
//   node tests/qdescent_test.js [quick|full] [parts, e.g. 13]
// 1. fixed cases from the literature; 2. x^2 + D = y^p against the Bugeaud-Mignotte-Siksek table (D <= 100, p = 5, 7,
// every D, including those with a square factor, D = 7 mod 8 and p | h); 3. random A x^2 + B x + C = m y^n against a
// brute-force search: every solution found by brute force must be in the list, and every listed solution must hold.
const path = require('path'), DE = require(path.join(__dirname, '..', 'src', 'engine.js'))();
const quick = process.argv[2] === 'quick', part = process.argv[3] || '123';
const root = (W, k) => { if (k === 1) return W; if (W < 0n && k % 2 === 0) return null; const neg = W < 0n, a = neg ? -W : W; let lo = 0n, hi = 1n; while (hi ** BigInt(k) <= a) hi *= 2n; while (hi - lo > 1n) { const m = (lo + hi) / 2n; if (m ** BigInt(k) <= a) lo = m; else hi = m; } return lo ** BigInt(k) === a ? (neg ? -lo : lo) : null; };
(async () => {
  const run = await require(path.join(__dirname, 'pari_node.js'))(); let fail = 0, n = 0;
  const qd = (D, M, p) => { const out = run(`print(am_js(am_qd(${D}, ${M}, ${p})))`).trim().split('\n').pop(); if (!/^\[.*\]$/.test(out)) throw new Error(`am_qd(${D},${M},${p}): ${out.slice(0, 200)}`); const r = JSON.parse(out); return { r, sols: r[r[0] === 'split' ? 7 : 10] }; };
  const solve = eq => { const P = DE.buildProblem([eq], { domain: 'Z', constraints: {} }), sh = DE.qdShape(P); if (!sh) return null; const { sols } = qd(sh.D, sh.M, sh.p), out = new Set();
    for (const [X, W] of sols) { const num = BigInt(X) - sh.off; if (num % sh.den) continue; const x = num / sh.den, r = root(BigInt(W), sh.q); if (r === null) continue;
      for (const y of sh.q % 2 === 0 && r ? [r, -r] : [r]) { const t = ['0', '0']; t[sh.xi] = String(x); t[sh.yi] = String(y); if (!DE.verify(P, t.map(v => DE.rParse(v))).ok) throw new Error(`${eq}: (${t}) fails`); out.add(t.join(',')); } }
    return { P, sh, set: out }; };
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, info); } };
  // 1. fixed cases: [equation, solutions as "x,y" in the order of the letters]
  const fixed = [['y^2=x^3-2', ['3,5', '3,-5']], ['y^2=x^3-1', ['1,0']], ['y^2=x^3-4', ['2,2', '2,-2', '5,11', '5,-11']], ['y^2=x^3+16', ['0,4', '0,-4']], ['y^2=x^3+1', ['-1,0', '0,1', '0,-1', '2,3', '2,-3']],
    ['y^2=x^3-26', ['3,1', '3,-1', '35,207', '35,-207']], ['y^2=x^3-51', []], ['y^2=x^3+7', []], ['x^2+7=y^3', ['1,2', '-1,2', '181,32', '-181,32']],
    ['x^2+19=y^5', ['22434,55', '-22434,55']], ['x^2+341=y^5', ['2759646,377', '-2759646,377']], ['x^2+163=y^5', []], ['x^2+47=y^5', ['14,3', '-14,3']], ['x^2+200=y^5', []],
    ['x^2-2=y^5', ['1,-1', '-1,-1']], ['y^2=x^5+2', ['-1,1', '-1,-1']], ['2x^2+1=y^5', ['0,1', '11,3', '-11,3']], ['x^2+x+2=y^5', ['5,2', '-6,2']], ['x^2+1=2y^5', ['1,1', '-1,1']], ['x^2+7=2y^5', []],
    ['x^2+2=3y^5', ['1,1', '-1,1']], ['x^2+7=y^9', []], ['x^2+7=y^15', ['181,2', '-181,2']], ['x^2-5=y^7', ['2,-1', '-2,-1']], ['x^3=y^2+y+1', ['1,-1', '1,0', '7,-19', '7,18']], ['x^2+1=3y^5', []],
    ['y^2=x^3+17', ['-2,3', '-2,-3', '-1,4', '-1,-4', '2,5', '2,-5', '4,9', '4,-9', '8,23', '8,-23', '43,282', '43,-282', '52,375', '52,-375', '5234,378661', '5234,-378661']]];
  if (part.includes('1')) for (const [eq, want] of fixed) { let got; try { got = [...solve(eq).set].sort().join(' '); } catch (e) { got = 'ERROR ' + e.message; } check(eq, got === want.slice().sort().join(' '), got); }
  console.log('fixed cases:', fixed.length, 'failures so far', fail);
  // 2. the BMS table
  let cmp = 0; if (part.includes('2')) for (let D = 2; D <= (quick ? 30 : 100); D++) for (const p of [5, 7]) { const want = DE.lnTable(D).filter(r => Number(r[2]) === p).map(r => `${r[0]},${r[1]}`).sort().join(' ');
    let got; try { got = [...new Set(qd(D, 1, p).sols.map(([X, W]) => `${BigInt(X) < 0n ? -BigInt(X) : BigInt(X)},${W}`))].sort().join(' '); } catch (e) { got = 'ERROR ' + e.message; } cmp++; check(`x^2+${D}=y^${p}`, got === want, `${got} | table ${want}`); }
  console.log('table comparisons:', cmp, 'failures so far', fail);
  // 3. random equations against brute force
  let seed = 12345; const rnd = k => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % k; }, ri = k => rnd(2 * k + 1) - k;
  let tried = 0, withSol = 0; const N = quick ? 40 : 400, t0 = Date.now();
  while (part.includes('3') && tried < N) { const A = 1 + rnd(3), B = ri(4), C = ri(30), m = [1, 1, 1, -1, 2, 3, 5, 6][rnd(8)], nn = [3, 3, 5, 5, 3, 6, 9][rnd(7)]; if (B * B === 4 * A * C) continue;
    const eq = `${A}x^2+(${B})x+(${C})=${m}y^${nn}`; let res; const t1 = Date.now(); try { res = solve(eq); if (process.env.SLOW && Date.now() - t1 > +process.env.SLOW) console.log('slow', eq, Date.now() - t1, 'ms'); } catch (e) { check(eq, false, e.message); tried++; continue; } if (!res) continue; tried++;
    const brute = []; for (let y = -60n; y <= 60n; y++) { const rhs = BigInt(m) * y ** BigInt(nn) - BigInt(C); // A x^2 + B x = rhs
      const disc = BigInt(B * B) + 4n * BigInt(A) * rhs; if (disc < 0n) continue; const sq = root(disc, 2); if (sq === null) continue;
      for (const s of sq ? [sq, -sq] : [sq]) { const num = -BigInt(B) + s; if (num % BigInt(2 * A) === 0n) brute.push(`${num / BigInt(2 * A)},${y}`); } }
    if (brute.length) withSol++; const miss = brute.filter(b => !res.set.has(b)); check(eq, !miss.length, 'missing ' + miss.join(' ') + ' got ' + [...res.set].join(' ')); }
  console.log('random equations:', tried, 'with solutions', withSol, 'in', ((Date.now() - t0) / 1000).toFixed(0), 's');
  console.log(fail ? `${fail} FAILED of ${n}` : `all ${n} passed`); process.exit(fail ? 1 : 0);
})();
