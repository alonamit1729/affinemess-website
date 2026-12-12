// Squares in Pell sequences and even quartics of positive rank (pari/am.gp: am_eq4; engine: pellSquareShape, pellSquareSolve),
// in the WebAssembly PARI the page uses: node tests/pellsq_test.js
// Checked against Andreescu–Andrica, Quadratic Diophantine Equations, 5.1–5.2 (Ljunggren, Cohn, Bennett–Walsh results quoted
// there) and against brute force: a list claimed complete must contain every solution a search finds.
(async () => {
  const path = require('path');
  const E = require(path.join(__dirname, '../src/engine.js'))();
  const run = await require('./pari_node.js')(); let fail = 0, n = 0;
  const check = (name, ok, info = '') => { n++; if (!ok) { fail++; console.log('FAIL', name, String(info).slice(0, 400)); } };
  const call = code => { const out = run(`print(am_js(${code}))`).trim().split('\n').pop(); try { return JSON.parse(out); } catch (e) { return { err: out }; } };
  const prob = s => E.buildProblem([s], { domain: 'Z' });
  const solve = eq => { const P = prob(eq), sh = E.pellSquareShape(P); if (!sh) return { P, sh: null }; const o = call(`am_eq4(${sh.a}, ${sh.b}, ${sh.c})`); if (o.err || o[7] !== '1') return { P, sh, o, open: true };
    return { P, sh, o, sols: E.pellSquareSolve(P, sh, o[8]).solutions }; };
  const has = (r, v) => r.sols && r.sols.some(s => s.join() === v.map(String).join());

  // ---- the book's equations: [equation, number of integer solutions, solutions that must be there] ----
  const book = [
    ['x^2 - 4*x*y^2 + y^4 = 1', 10, [[15, 2], [4, 1], [1, 2]]], ['x^2 - 6*x*y^2 + y^4 = 1', 6, [[6, 1]]], ['x^2 - 16*x*y^2 + y^4 = 1', 10, [[255, 4], [1, 4]]],
    ['x^2 - 338*x*y^2 + y^4 = 1', 10, [[114243, 6214], ['13051348805', 6214]]], ['x^2 - 6*x*y^2 + y^4 = 4', 2, [[2, 0]]], ['x^2 - 8*x*y^2 + y^4 = 4', 6, [[126, 4], [2, 4]]],
    ['x^2 - 3*x*y^2 + y^4 = 1', 10, [[377, 12], [55, 12]]], ['x^2 - 7*x*y^2 + y^4 = 4', 2, [[2, 0]]],
    ['x^2 - 3*y^4 = 1', 10, [[7, 2], [2, 1]]], ['x^2 - 8*y^4 = 1', 6, [[3, 1]]], ['x^2 - 28560*y^4 = 1', 10, [[169, 1], ['6525617281', 6214]]], ['x^2 - 15*y^4 = 4', 6, [[62, 4]]],
    ['x^2 - 2*y^4 = -1', 8, [[239, 13], [1, 1]]], ['3*x^4 - 2*y^2 = 1', 8, [[3, 11], [1, 1]]], ['x^4 - 1785*y^2 = 1', 10, [[13, 4], [239, 1352]]], ['x^4 - 7140*y^2 = 1', 10, [[13, 2], [239, 676]]],
    ['x^4 - 5*y^2 = 1', 6, [[3, 4]]], ['x^4 - 6*y^2 = 1', 6, [[7, 20]]], ['x^8 - 13*y^2 = 1', 2, [[1, 0]]], ['n*(n-1) = 2*y^4', 6, [[2, 1]]],
    ['(x*(x-1)/2)^2 = y*(y-1)/2', 12, [[4, 9], [-3, -8]]], ['x^4 + 1 = 2*y^2', 4, [[1, 1]]], ['x^2 - 2*y^4 = 1', 2, [[1, 0]]], ['y^2 = x^4 - 2*x^3 + 3*x^2 - 2*x + 5', null, []],
    ['x^2 + x = 2*y^4 + 2*y^2', null, []], ['2*x^2 = y^8 + 1', 4, [[1, 1]]], ['x^2 = 2*y^4 - 1', 8, [[239, 13]]],
  ];
  for (const [eq, cnt, must] of book) { const r = solve(eq);
    check(`${eq}: shape read and decided`, r.sh && r.sols, r.sh ? JSON.stringify(r.o).slice(0, 200) : 'no shape');
    if (!r.sols) continue;
    if (cnt !== null) check(`${eq}: ${cnt} solutions`, r.sols.length === cnt, r.sols.length + ': ' + r.sols.join(' | '));
    for (const m of must) check(`${eq}: lists (${m.join(', ')})`, has(r, m), r.sols.join(' | '));
    // brute force in the box |y| <= 3000 (y = the unknown that is not the quadratic one)
    const ev = (p, y) => { let s = 0n; for (let i = p.length - 1; i >= 0; i--) s = s * y + p[i]; return s; }; let miss = null, cntB = 0;
    for (let y = -3000n; y <= 3000n && !miss; y++) { const D = ev(r.sh.D, y); if (D < 0n) continue; const w = E.isqrt(D); if (w * w !== D) continue;
      for (const ww of w ? [w, -w] : [0n]) { const num = -ev(r.sh.B, y) + ww; if (num % (2n * r.sh.A)) continue; const v = num / (2n * r.sh.A); const t = [0n, 0n]; t[r.sh.vi] = v; t[r.sh.yi] = y; cntB++; if (!has(r, t)) miss = t; } }
    check(`${eq}: every solution of a search is listed`, !miss, miss && miss.join(', ')); check(`${eq}: the search finds at least one solution or the list is empty`, cntB > 0 || r.sols.length === 0);
  }
  // ---- random even quartics w^2 = a u^4 + b u^2 + c, through the whole chain, against brute force ----
  let seed = 12345; const rnd = m => { seed = (seed * 1103515245 + 12345) % 2147483648; return seed % m; };
  let decided = 0, tried = 0;
  for (let it = 0; it < 160; it++) { const a = rnd(41) - 20, b = it % 2 ? 0 : rnd(21) - 10, c = rnd(61) - 30; if (!a || !c || b * b - 4 * a * c === 0) continue; tried++;
    const eq = `w^2 = ${a}*u^4 + ${b}*u^2 + ${c}`.replace(/\+ -/g, '- '); const r = solve(eq); if (!r.sh) { check(eq + ': shape', false); continue; } if (!r.sols) continue; decided++;
    let miss = null; for (let u = -400n; u <= 400n && !miss; u++) { const q = BigInt(a) * u ** 4n + BigInt(b) * u * u + BigInt(c); if (q < 0n) continue; const w = E.isqrt(q); if (w * w !== q) continue; const t = [0n, 0n]; t[r.P.vars.indexOf('u')] = u; t[r.P.vars.indexOf('w')] = w; if (!has(r, t)) miss = t; }
    check(`${eq}: complete`, !miss, miss && miss.join(', ')); }
  check(`random even quartics: most are decided (${decided} of ${tried})`, decided >= tried * 0.9);
  // ---- shapes that must not be read ----
  for (const eq of ['x^2 + y^2 = 5', 'y^2 = x^4 + x + 1', 'x^2 - 2*y^2 = 1', 'y^2 = x^3 + 1', 'x^2 = y^4', 'x^2 = y^4 + 2*y^2 + 1', 'x^2*y + y^4 = 3', 'x^2 = 4*y^4 + 4*y^2']) check(`${eq}: not this shape`, E.pellSquareShape(prob(eq)) === null);
  console.log(fail ? `${fail} of ${n} checks FAILED` : `all ${n} checks passed`);
  process.exit(fail ? 1 : 0);
})();
