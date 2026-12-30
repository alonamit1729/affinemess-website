/* Diophantine engine — exact BigInt arithmetic, parsing, normalization,
   classification, local checks and bounded search. No DOM. Works in the
   page, in a Web Worker (via makeEngine.toString()) and in Node. */
function makeEngine() {
'use strict';

/* ================= The shared exact-arithmetic engine: lib/algebraic.js =================
   Rationals, integer polynomials, exact integer and rational roots, factoring over Q and real algebraic numbers come
   from the site's one shared engine, lib/algebraic.js (see lib/README.md); new exact arithmetic goes there, not here.
   build.py pastes that file in place of the loader between the two markers, so the built page and its Web Workers
   (which run makeEngine.toString()) are self-contained. Unbuilt (Node: tests, certificates) the loader finds the file
   in the repo. */
const ALG = /*__ALGEBRAIC__*/(function () {
  if (typeof Algebraic !== 'undefined') return Algebraic;
  const tryReq = (rq, f) => { try { return rq(f); } catch (_) { return null; } };
  let A = typeof require === 'function' ? tryReq(require, '../../../lib/algebraic.js') : null;
  if (!A && typeof process !== 'undefined') {  // source run through eval / new Function: search upward for lib/algebraic.js
    const rq = typeof require === 'function' ? require : process.getBuiltinModule ? process.getBuiltinModule('module').createRequire(process.cwd() + '/') : process.mainModule.require.bind(process.mainModule);
    const path = rq('path'), fs = rq('fs');
    for (let d of [process.cwd(), process.argv[1] ? path.dirname(path.resolve(process.argv[1])) : null]) {
      for (; d && !A; d = path.dirname(d) === d ? null : path.dirname(d)) { const f = path.join(d, 'lib', 'algebraic.js'); if (fs.existsSync(f)) A = tryReq(rq, f); }
    }
  }
  if (!A) throw new Error('lib/algebraic.js not found (the Analyzer needs the shared engine)');
  return A;
})()/*__END_ALGEBRAIC__*/;

/* ================= BigInt arithmetic ================= */
const babs = a => a < 0n ? -a : a;
function bgcd(a, b) { a = babs(a); b = babs(b); while (b) { const t = a % b; a = b; b = t; } return a; }
function blcm(a, b) { if (!a || !b) return 0n; return babs(a / bgcd(a, b) * b); }
const bitlen = n => n.toString(2).length;
function isqrt(n) {
  if (n < 0n) throw new Error('isqrt of negative');
  if (n < 2n) return n;
  let x = 1n << BigInt((bitlen(n) + 1) >> 1);
  for (;;) { const y = (x + n / x) >> 1n; if (y >= x) return x; x = y; }
}
function iroot(n, k) { // floor(n^(1/k)), n >= 0
  if (n < 2n) return n;
  if (k === 1) return n;
  const K = BigInt(k);
  let x = 1n << BigInt(Math.ceil(bitlen(n) / k));
  for (;;) { const y = ((K - 1n) * x + n / (x ** (K - 1n))) / K; if (y >= x) return x; x = y; }
}
function exactRoot(n, k) { // integer r with r^k = n, or null
  if (n < 0n) { if (k % 2 === 0) return null; const r = exactRoot(-n, k); return r === null ? null : -r; }
  const r = iroot(n, k); return r ** BigInt(k) === n ? r : null;
}
const isSquare = n => n >= 0n && isqrt(n) ** 2n === n;
function modpow(b, e, m) { let r = 1n; b %= m; if (b < 0n) b += m; while (e > 0n) { if (e & 1n) r = r * b % m; b = b * b % m; e >>= 1n; } return r; }
function isProbablePrime(n) {
  if (n < 2n) return false;
  for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) { if (n === p) return true; if (n % p === 0n) return false; }
  let d = n - 1n, s = 0; while (!(d & 1n)) { d >>= 1n; s++; }
  for (const a of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n, 37n]) {
    let x = modpow(a, d, n); if (x === 1n || x === n - 1n) continue;
    let ok = false; for (let i = 1; i < s; i++) { x = x * x % n; if (x === n - 1n) { ok = true; break; } }
    if (!ok) return false;
  }
  return true;
}
function rho(n) {
  if (n % 2n === 0n) return 2n;
  for (let c = 1n; c < 50n; c++) {
    let x = 2n, y = 2n, d = 1n, q = 1n, iter = 0;
    const f = v => (v * v + c) % n;
    while (d === 1n && iter < 2000000) {
      x = f(x); y = f(f(y)); q = q * babs(x - y) % n; iter++;
      if (iter % 64 === 0) { d = bgcd(q, n); if (d === n) { d = 1n; break; } }
    }
    if (d === 1n) d = bgcd(q, n);
    if (d !== 1n && d !== n) return d;
  }
  return null;
}
/* factor |n| into {prime: exponent}; returns {f: Map, complete: bool} */
function factor(n, budgetMs = 1500) {
  n = babs(n); const f = new Map(); const t0 = Date.now();
  const add = (p, k = 1) => f.set(p, (f.get(p) || 0) + k);
  if (n < 2n) return { f, complete: true };
  for (const p of [2n, 3n, 5n]) while (n % p === 0n) { add(p); n /= p; }
  let p = 7n; const inc = [4n, 2n, 4n, 2n, 4n, 6n, 2n, 6n]; let i = 0;
  while (p * p <= n && p < 20000n) { while (n % p === 0n) { add(p); n /= p; } p += inc[i++ & 7]; }
  if (n === 1n) return { f, complete: true };
  const stack = [n]; let complete = true;
  while (stack.length) {
    const m = stack.pop(); if (m === 1n) continue;
    if (isProbablePrime(m)) { add(m); continue; }
    const r = exactRoot(m, 2); if (r) { stack.push(r, r); continue; }
    if (Date.now() - t0 > budgetMs) { add(m); complete = false; continue; }
    const d = rho(m); if (!d) { add(m); complete = false; continue; }
    stack.push(d, m / d);
  }
  return { f: new Map([...f.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))), complete };
}
function divisors(n, cap = 200000) {
  const { f, complete } = factor(n); if (!complete) return null;
  let ds = [1n];
  for (const [p, k] of f) { const nd = []; for (const d of ds) { let q = d; for (let j = 0; j <= k; j++) { nd.push(q); q *= p; } } ds = nd; if (ds.length > cap) return null; }
  return ds.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}

/* ================= Rationals ================= */
// a rational is { n, d }: BigInt, d > 0, reduced. The arithmetic is the shared engine's (same representation).
const { R, radd, rsub, rmul, rdiv, rneg, rpow, rstr, rIsInt } = ALG;
function rParse(s) {
  s = String(s).trim().replace(/[−–]/g, '-').replace(/\s+/g, '');
  let m = s.match(/^([+-]?\d+)(?:\/(\d+))?$/); if (m) return R(BigInt(m[1]), m[2] ? BigInt(m[2]) : 1n);
  m = s.match(/^([+-]?)(\d*)\.(\d+)$/); if (m) { const den = 10n ** BigInt(m[3].length); const v = BigInt((m[2] || '0') + m[3]); return R(m[1] === '-' ? -v : v, den); }
  throw new Error('not a rational number: ' + s);
}

/* ================= Sparse polynomials over Q (parsing stage) ================= */
// key: "x^2*y^1" (vars sorted), constant ''
function keyToMono(k) { const o = {}; if (!k) return o; for (const part of k.split('*')) { const [v, e] = part.split('^'); o[v] = +e; } return o; }
function monoToKey(o) { return Object.keys(o).filter(v => o[v]).sort().map(v => v + '^' + o[v]).join('*'); }
function mulKeys(a, b) { const o = keyToMono(a); const p = keyToMono(b); for (const v in p) o[v] = (o[v] || 0) + p[v]; return monoToKey(o); }
const pconst = r => { const m = new Map(); if (r.n !== 0n) m.set('', r); return m; };
const pvar = v => new Map([[v + '^1', R(1n)]]);
function padd(p, q) { const m = new Map(p); for (const [k, c] of q) { const s = m.has(k) ? radd(m.get(k), c) : c; if (s.n === 0n) m.delete(k); else m.set(k, s); } return m; }
const pneg = p => new Map([...p].map(([k, c]) => [k, rneg(c)]));
const pscale = (p, r) => r.n === 0n ? new Map() : new Map([...p].map(([k, c]) => [k, rmul(c, r)]));
function pmul(p, q) { let m = new Map(); for (const [k1, c1] of p) for (const [k2, c2] of q) { const k = mulKeys(k1, k2); const s = m.has(k) ? radd(m.get(k), rmul(c1, c2)) : rmul(c1, c2); if (s.n === 0n) m.delete(k); else m.set(k, s); } return m; }
function ppow(p, e) { let r = pconst(R(1n)), b = p; while (e > 0) { if (e & 1) r = pmul(r, b); e >>= 1; if (e) b = pmul(b, b); } return r; }
const pIsConst = p => p.size === 0 || (p.size === 1 && p.has(''));
const pConstVal = p => p.get('') || R(0n);
const pEqual = (p, q) => p.size === q.size && [...p].every(([k, c]) => q.has(k) && q.get(k).n === c.n && q.get(k).d === c.d);
function pVars(p) { const s = new Set(); for (const k of p.keys()) for (const v of Object.keys(keyToMono(k))) s.add(v); return s; }

/* Rational functions num/den */
const RF = (n, d) => ({ n, d: d || pconst(R(1n)) });
function rfNorm(f) { if (pIsConst(f.d)) { const c = pConstVal(f.d); if (c.n === 0n) throw new Error('division by zero'); return RF(pscale(f.n, rdiv(R(1n), c))); } return f; }
function rfAdd(a, b) { if (pEqual(a.d, b.d)) return rfNorm(RF(padd(a.n, b.n), a.d)); return rfNorm(RF(padd(pmul(a.n, b.d), pmul(b.n, a.d)), pmul(a.d, b.d))); }
const rfNeg = a => RF(pneg(a.n), a.d);
const rfMul = (a, b) => rfNorm(RF(pmul(a.n, b.n), pmul(a.d, b.d)));
function rfDiv(a, b, dens) {
  if (b.n.size === 0) throw new Error('division by zero');
  if (!pIsConst(b.n)) dens.push(b.n);
  return rfNorm(RF(pmul(a.n, b.d), pmul(a.d, b.n)));
}

/* ================= Parser ================= */
class ScopeError extends Error {}
const SUP = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9' };
const FUNCS = /^(sqrt|abs|mod|log|ln|exp|sin|cos|tan|gcd|lcm|max|min|floor|ceil|sum|prod|binom|choose|phi|sigma)/;
function tokenize(s) {
  s = s.replace(/\*\*/g, '^').replace(/[−–—]/g, '-').replace(/[·×⋅]/g, '*').replace(/÷/g, '/')
       .replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹]+/g, m => '^' + [...m].map(c => SUP[c]).join(''));
  const toks = []; let i = 0;
  while (i < s.length) {
    const c = s[i];
    if (/\s/.test(c)) { i++; continue; }
    if (/[0-9.]/.test(c)) { let j = i; while (j < s.length && /[0-9.]/.test(s[j])) j++; toks.push({ t: 'num', v: s.slice(i, j), p: i }); i = j; continue; }
    if (/[A-Za-zα-ω]/.test(c)) {
      let j = i; while (j < s.length && /[A-Za-zα-ω]/.test(s[j])) j++;
      const word = s.slice(i, j);
      if (word.length > 1) { const m = word.match(FUNCS); if (m) throw new ScopeError(`Functions such as "${m[1]}" are outside the current scope: polynomials, variable exponents and factorials only.`); }
      // split letters into single-letter variables; trailing digits / _digits attach to the last one
      let q = j; if (s[q] === '_' && /[0-9]/.test(s[q + 1] || '')) q++;
      let r = q; while (r < s.length && /[0-9]/.test(s[r])) r++;
      const sub = r > q ? s.slice(q, r) : '';
      for (let k = i; k < j; k++) toks.push({ t: 'var', v: s[k] + (k === j - 1 ? sub : ''), p: k });
      i = sub ? r : j;
      continue;
    }
    if ('+-*/^()=[]{},;'.includes(c)) { toks.push({ t: c === '[' || c === '{' ? '(' : c === ']' || c === '}' ? ')' : c, p: i }); i++; continue; }
    if (c === '!') { toks.push({ t: '!', p: i }); i++; continue; } // postfix factorial (so n!=720 reads n! = 720)
    if (c === '<' || c === '>' || c === '≤' || c === '≥' || c === '≠') throw new ScopeError('Inequalities go in the constraint chips (positive, nonzero, distinct...), not in the equation.');
    throw new Error(`Unexpected character "${c}"`);
  }
  return toks;
}
function parseExpr(toks) {
  let i = 0;
  const peek = () => toks[i], next = () => toks[i++];
  const startsAtom = t => t && (t.t === 'num' || t.t === 'var' || t.t === '(');
  function expr() { let a = term(); while (peek() && (peek().t === '+' || peek().t === '-')) { const op = next().t; const b = term(); a = { t: op === '+' ? 'add' : 'sub', a, b }; } return a; }
  function term() {
    let a = unary();
    for (;;) {
      const t = peek();
      if (t && (t.t === '*' || t.t === '/')) { next(); const b = unary(); a = { t: t.t === '*' ? 'mul' : 'div', a, b }; }
      else if (startsAtom(t)) { const b = power(); a = { t: 'mul', a, b, implicit: true }; }
      else return a;
    }
  }
  function unary() { const t = peek(); if (t && (t.t === '-' || t.t === '+')) { next(); const a = unary(); return t.t === '-' ? { t: 'neg', a } : a; } return power(); }
  function power() { let a = atom(); while (peek() && peek().t === '!') { next(); a = { t: 'fact', a }; } if (peek() && peek().t === '^') { next(); const b = unary(); return { t: 'pow', a, b }; } return a; }
  function atom() {
    const t = next();
    if (!t) throw new Error('Unexpected end of input');
    if (t.t === 'num') { if ((t.v.match(/\./g) || []).length > 1) throw new Error('Bad number ' + t.v); return { t: 'num', v: rParse(t.v), raw: t.v }; }
    if (t.t === 'var') return { t: 'var', name: t.v };
    if (t.t === '(') { const e = expr(); const c = next(); if (!c || c.t !== ')') throw new Error('Missing ")"'); return { t: 'paren', a: e }; }
    throw new Error(`Unexpected "${t.t}"`);
  }
  const e = expr();
  if (i < toks.length) throw new Error(`Unexpected "${toks[i].t === 'num' || toks[i].t === 'var' ? toks[i].v : toks[i].t}"`);
  return e;
}
function parseEquation(src) {
  const s = String(src || '').trim();
  if (!s) return { ok: false, empty: true };
  let lhs, rhs;
  try {
    const toks = tokenize(s);
    const eqIdx = toks.map((t, k) => t.t === '=' ? k : -1).filter(k => k >= 0);
    if (toks.some(t => t.t === ',' || t.t === ';')) throw new Error('One equation per line: use "Add equation" for a system');
    if (eqIdx.length > 1) throw new Error('One "=" per line: use "Add equation" for a system');
    if (eqIdx.length === 1) {
      const L = toks.slice(0, eqIdx[0]), Rt = toks.slice(eqIdx[0] + 1);
      if (!L.length || !Rt.length) throw new Error('Something is missing on one side of "="');
      lhs = parseExpr(L); rhs = parseExpr(Rt);
    } else { lhs = parseExpr(toks); rhs = { t: 'num', v: R(0n), raw: '0' }; }
    // evaluate now to surface scope errors (exponents etc.)
    const dens = []; const L = evalAst(lhs, dens), Rr = evalAst(rhs, dens);
    return { ok: true, lhs, rhs, latex: astTex(lhs) + ' = ' + astTex(rhs), rf: rfAdd(L, rfNeg(Rr)), dens };
  } catch (e) {
    if (e instanceof ExpoSignal) { // variables in exponents: an exponential equation
      try { const X = xAdd(xEval(lhs), xNegate(xEval(rhs))); return { ok: true, expo: true, lhs, rhs, latex: astTex(lhs) + ' = ' + astTex(rhs), X }; }
      catch (e2) { return { ok: false, error: e2.message, scope: e2 instanceof ScopeError }; }
    }
    return { ok: false, error: e.message, scope: e instanceof ScopeError };
  }
}
function evalAst(n, dens) {
  switch (n.t) {
    case 'num': return RF(pconst(n.v));
    case 'var': return RF(pvar(n.name));
    case 'paren': return evalAst(n.a, dens);
    case 'neg': return rfNeg(evalAst(n.a, dens));
    case 'add': return rfAdd(evalAst(n.a, dens), evalAst(n.b, dens));
    case 'sub': return rfAdd(evalAst(n.a, dens), rfNeg(evalAst(n.b, dens)));
    case 'mul': return rfMul(evalAst(n.a, dens), evalAst(n.b, dens));
    case 'div': return rfDiv(evalAst(n.a, dens), evalAst(n.b, dens), dens);
    case 'fact': { // a constant factorial is a number; a variable one makes this an exponential-type equation
      const a = evalAst(n.a, dens);
      if (!pIsConst(a.n) || !pIsConst(a.d)) throw new ExpoSignal('factorial');
      const v = rdiv(pConstVal(a.n), pConstVal(a.d)); if (v.d !== 1n || v.n < 0n) throw new ScopeError('Factorials of negative or fractional numbers are undefined.');
      if (v.n > 1000n) throw new Error('Factorial too large (max 1000!)');
      return RF(pconst(R(factBig(Number(v.n)))));
    }
    case 'pow': {
      const ex = evalAst(n.b, dens);
      if (!pIsConst(ex.n) || !pIsConst(ex.d)) throw new ExpoSignal('variable exponent');
      const e = pConstVal(ex.n);
      if (e.d !== 1n) throw new ScopeError('Fractional exponents are outside the current scope.');
      if (babs(e.n) > 400n) throw new Error('Exponent too large (max 400)');
      const base = evalAst(n.a, dens); const k = Number(e.n);
      if (k >= 0) return rfNorm(RF(ppow(base.n, k), ppow(base.d, k)));
      if (base.n.size === 0) throw new Error('division by zero');
      if (!pIsConst(base.n)) dens.push(base.n);
      return rfNorm(RF(ppow(base.d, -k), ppow(base.n, -k)));
    }
  }
  throw new Error('bad node');
}
/* ---- LaTeX from AST ---- */
function varTex(v) { const m = v.match(/^([A-Za-zα-ω])(\d+)$/); return m ? `${m[1]}_{${m[2]}}` : v; }
const PREC = { add: 1, sub: 1, neg: 2, mul: 3, div: 3, pow: 5, num: 9, var: 9, paren: 9 };
function negHoist(n) { if (n.t === 'neg') return n.a; if (n.t !== 'mul') return null; const h = negHoist(n.a); return h && { t: 'mul', a: h, b: n.b }; }
function astTex(n, parentPrec = 0) {
  switch (n.t) {
    case 'num': return n.raw;
    case 'var': return varTex(n.name);
    case 'paren': return '\\left(' + astTex(n.a) + '\\right)';
    case 'neg': { const s = '-' + astTex(n.a, 2); return parentPrec > 2 ? '\\left(' + s + '\\right)' : s; }
    case 'add': case 'sub': { const s = astTex(n.a, 1) + (n.t === 'add' ? ' + ' : ' - ') + astTex(n.b, 1.5); return parentPrec > 1.5 ? '\\left(' + s + '\\right)' : s; }
    case 'mul': {
      { const h = negHoist(n); if (h) return astTex({ t: 'neg', a: h }, parentPrec); } // -14*x^3*y, not (-14)x^3 y
      const A = astTex(n.a, 3), Bt = astTex(n.b, 3);
      const needDot = /[0-9.]$/.test(A) && /^[0-9.]/.test(Bt) || /^-/.test(Bt);
      return A + (needDot ? ' \\cdot ' : (/[A-Za-z}]$/.test(A) && /^[A-Za-z]/.test(Bt) ? ' ' : '')) + Bt;
    }
    case 'div': return '\\frac{' + astTex(strip(n.a)) + '}{' + astTex(strip(n.b)) + '}';
    case 'fact': return (n.a.t === 'var' || n.a.t === 'num' ? astTex(n.a, 6) : '\\left(' + astTex(strip(n.a)) + '\\right)') + '!';
    case 'pow': { let base = astTex(n.a, 6); if (n.a.t === 'neg' || n.a.t === 'mul' || n.a.t === 'div' || n.a.t === 'add' || n.a.t === 'sub' || (n.a.t === 'num' && n.a.raw.includes('.'))) base = '\\left(' + astTex(strip(n.a)) + '\\right)'; return base + '^{' + astTex(strip(n.b)) + '}'; }
  }
  return '?';
}
const strip = n => n.t === 'paren' ? strip(n.a) : n;

/* ================= Normalized problems ================= */
/* An equation: {terms:[{c:BigInt, e:[int]}], deg} over problem.vars */
function polyToTerms(p, vars) {
  return [...p].map(([k, c]) => { const m = keyToMono(k); return { c: c.n, e: vars.map(v => m[v] || 0) }; });
}
const tdeg = t => t.e.reduce((s, x) => s + x, 0);
function sortTerms(ts) { return ts.sort((a, b) => tdeg(b) - tdeg(a) || cmpExp(b.e, a.e)); }
function cmpExp(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
function contentOf(ts) { return ts.reduce((g, t) => bgcd(g, t.c), 0n); }
function clearToInt(p) { // Map over Q -> Map over Z (scaled), returns scale
  let L = 1n; for (const c of p.values()) L = blcm(L, c.d);
  return new Map([...p].map(([k, c]) => [k, R(c.n * (L / c.d))]));
}
// exact division of integer polynomials (terms {c, e}): the quotient's terms, or null when b does not divide a over Z
function termsDivExact(a, b) {
  const cmp = (s, t) => { for (let i = 0; i < s.length; i++) if (s[i] !== t[i]) return s[i] - t[i]; return 0; };
  const lead = m => { let best = null; for (const v of m.values()) if (!best || cmp(v.e, best.e) > 0) best = v; return best; };
  const rem = new Map(a.map(t => [t.e.join(','), { c: t.c, e: t.e }])); const lb = b.reduce((x, t) => cmp(t.e, x.e) > 0 ? t : x); const q = [];
  for (let guard = 0; rem.size; guard++) {
    if (guard > 5000) return null; const lt = lead(rem);
    if (lt.c % lb.c !== 0n || lt.e.some((x, i) => x < lb.e[i])) return null;
    const c = lt.c / lb.c, e = lt.e.map((x, i) => x - lb.e[i]); q.push({ c, e });
    for (const t of b) { const ee = t.e.map((x, i) => x + e[i]), k = ee.join(','); const v = (rem.has(k) ? rem.get(k).c : 0n) - c * t.c; if (v === 0n) rem.delete(k); else rem.set(k, { c: v, e: ee }); }
  }
  return q;
}
function buildProblem(lines, opts = {}) {
  const domain = opts.domain || 'Z';
  const constraints = Object.assign({ positive: false, nonneg: false, nonzero: false, primitive: false, distinct: false }, opts.constraints || {});
  const parsed = lines.map(parseEquation).filter(p => !p.empty);
  const bad = parsed.find(p => !p.ok); if (bad) return { ok: false, error: bad.error, scope: bad.scope };
  if (!parsed.length) return { ok: false, empty: true };
  // Dropping y from x+y=2+y changes both the solution set and gcd(x,y)=1.
  const entered = new Set();
  function collect(n) {
    if (n.t === 'var') entered.add(n.name);
    if (n.a) collect(n.a);
    if (n.b) collect(n.b);
  }
  for (const p of parsed) { collect(p.lhs); collect(p.rhs); }
  if (parsed.some(p => p.expo)) {
    if (parsed.length > 1) return { ok: false, error: 'Equations with variables in exponents are analyzed one at a time.', scope: true };
    const X = buildExpo(parsed[0], { domain, constraints: opts.constraints });
    // A discarded exponent may carry a sign restriction.
    if (X.ok && [...entered].some(v => !X.vars.includes(v))) { const gone = [...entered].filter(v => !X.vars.includes(v));
      return { ok: false, scope: true, error: `${gone.join(', ')} ${gone.length === 1 ? 'cancels' : 'cancel'} when this equation is simplified. With a variable in an exponent the Analyzer does not carry a cancelled variable through (it may have been restricted by standing in an exponent): enter the equation without ${gone.length === 1 ? 'it' : 'them'}; ${gone.length === 1 ? 'that variable is' : 'those variables are'} then free, within any such restriction.` }; }
    return X.ok ? { ok: false, expo: X } : { ok: false, error: X.error }; // ok: false keeps the polynomial pipeline away
  }
  const varSet = new Set(); const steps = [];
  const rawPolys = parsed.map(pq => { let num = pq.rf.n; for (const v of pVars(num)) varSet.add(v); for (const d of pq.dens) for (const v of pVars(d)) varSet.add(v); return { num, dens: pq.dens, latex: pq.latex, hadDen: pq.dens.length > 0, denRF: pq.rf.d }; });
  const cancelled = [...entered].filter(v => !varSet.has(v)).sort((a, b) => a.length - b.length || a.localeCompare(b));
  for (const v of cancelled) varSet.add(v);
  if (cancelled.length) steps.push(`$${cancelled.map(varTex).join(', ')}$ ${cancelled.length === 1 ? 'cancels' : 'cancel'} when the equation${parsed.length > 1 ? 's are' : ' is'} simplified. ${cancelled.length === 1 ? 'It is' : 'They are'} still part of every solution: free to take any value, and counted in the constraints.`);
  const vars = [...varSet].sort((a, b) => a.length - b.length || a.localeCompare(b));
  const eqs = []; const exclusions = [];
  rawPolys.forEach((rp, idx) => {
    const num = clearToInt(rp.num);
    let ts = sortTerms(polyToTerms(num, vars));
    if (rp.hadDen) steps.push(`Cleared denominators in equation ${idx + 1}; the solutions must avoid zeros of the denominators.`);
    const g = contentOf(ts);
    if (g > 1n) { ts = ts.map(t => ({ c: t.c / g, e: t.e })); steps.push(`Divided equation ${idx + 1} by the common factor ${g}.`); }
    if (ts.length && ts[0].c < 0n) ts = ts.map(t => ({ c: -t.c, e: t.e }));
    eqs.push({ terms: ts, deg: ts.length ? Math.max(...ts.map(tdeg)) : -Infinity, src: rp.latex });
    for (const d of rp.dens) { const dd = clearToInt(d); const dt = sortTerms(polyToTerms(dd, vars)); if (!exclusions.some(x => sameTerms(x, dt))) exclusions.push(dt); }
  });
  // A denominator that still divides a cleared equation, as x - 1 divides x^7 - 1 in (x^7 - 1)/(x - 1) = ...: its zeros are
  // excluded anyway, so on the admissible domain the equation is equivalent to the quotient. The exclusion stays.
  eqs.forEach((eq, idx) => {
    for (const ex of exclusions) {
      if (ex.length < 2) continue; let n = 0;
      for (let q; n < 8 && eq.terms.length > 1 && (q = termsDivExact(eq.terms, ex)); n++) { let ts = sortTerms(q); if (ts[0].c < 0n) ts = ts.map(t => ({ c: -t.c, e: t.e })); eq.terms = ts; eq.deg = Math.max(...ts.map(tdeg)); }
      if (n) steps.push(`Equation ${idx + 1} still had the factor $${termsTex(ex, vars)}$ after clearing denominators; divided it out${n > 1 ? ` (${n} times)` : ''}. Its zeros stay excluded, since it is a denominator, so no solution is lost or gained.`);
    }
  });
  // An equation that simplifies to 0 = 0 says nothing next to the others: it is dropped (its denominators stay excluded).
  if (eqs.some(e => !e.terms.length) && eqs.some(e => e.terms.length)) {
    const gone = eqs.map((e, i) => e.terms.length ? 0 : i + 1).filter(Boolean);
    steps.push(`Equation${gone.length > 1 ? 's' : ''} ${gone.join(', ')} ${gone.length > 1 ? 'simplify' : 'simplifies'} to $0 = 0$ and ${gone.length > 1 ? 'are' : 'is'} left out${exclusions.length ? '; the denominators stay excluded' : ''}.`);
    for (let i = eqs.length - 1; i >= 0; i--) if (!eqs[i].terms.length) eqs.splice(i, 1);
  }
  return { ok: true, vars, eqs, exclusions, steps, domain, constraints, cancelled, src: rawPolys.map(r => r.latex) };
}
/* ---- Free variables: in no equation after simplification (they cancelled, or occur only in a denominator) ----
   The equations are solved in the other variables, and each solution is then lifted to the full tuple (Alon, 2026-12-30,
   after x + y = y + 2 with gcd 1 was answered "no solutions": y had been forgotten, and gcd(2) is not 1).
   reduceProblem(P): the problem in the variables that the equations use. Sign constraints and "distinct" stay (they are
   necessary for those coordinates); gcd = 1 and the denominators that involve a free variable are left to the lift.
   liftTuple(R, t): the values of the free variables that extend a solution t of the reduced problem:
     kind 'none'      no value does (a denominator vanishes at t whatever they are, or the constraints rule every value out);
     kind 'finite'    exactly the listed witnesses (all other coordinates are 0, there is one free variable, and gcd = 1
                      forces it to be 1 or -1);
     kind 'infinite'  infinitely many: every denominator is a nonzero polynomial in the free variables at t, so it vanishes on a
                      proper closed set, while the integer points allowed by the signs, by "distinct" and by gcd = 1 (free
                      values congruent to 1 modulo the gcd g of t, or coprime to each other when t = 0) are Zariski dense;
     kind 'unsure'    infinitely many by that argument, but no witness was found in the tries (not expected). */
function freeVarIdx(P) { const u = new Set(); P.eqs.forEach(e => usedVars(e).forEach(i => u.add(i))); return P.vars.map((_, i) => i).filter(i => !u.has(i)); }
function reduceProblem(P) {
  const free = freeVarIdx(P); if (!free.length || free.length === P.vars.length) return null;
  const keep = P.vars.map((_, i) => i).filter(i => !free.includes(i));
  const cut = ts => ts.map(t => ({ c: t.c, e: keep.map(i => t.e[i]) }));
  const exFree = P.exclusions.filter(ex => ex.some(t => free.some(i => t.e[i])));
  const names = free.map(i => P.vars[i]), denOnly = names.filter(v => !(P.cancelled || []).includes(v)), steps = P.steps.slice();
  if (denOnly.length) steps.push(`$${denOnly.map(varTex).join(', ')}$ ${denOnly.length === 1 ? 'occurs' : 'occur'} only in a denominator: no equation restricts ${denOnly.length === 1 ? 'it' : 'them'}, beyond keeping that denominator nonzero.`);
  steps.push(`Solved in $${keep.map(i => varTex(P.vars[i])).join(', ')}$; every solution found there is then completed by the free variable${free.length > 1 ? 's' : ''} $${names.map(varTex).join(', ')}$, with the constraints applied to the whole solution.`);
  return Object.assign({}, P, { vars: keep.map(i => P.vars[i]), eqs: P.eqs.map(eq => Object.assign({}, eq, { terms: cut(eq.terms) })),
    exclusions: P.exclusions.filter(ex => !exFree.includes(ex)).map(cut), steps,
    constraints: Object.assign({}, P.constraints, { primitive: false }),
    lifted: { full: P, free, keep, names, exFree, cancelled: (P.cancelled || []).slice() } });
}
function liftTuple(Rp, t, want = 3) {
  const L = Rp.lifted, P = L.full, f = L.free.length, c = P.constraints;
  if (t.length !== L.keep.length || !verify(Rp, t).ok) return { kind: 'none', why: 'reduced', witnesses: [] };
  const full = P.vars.map(() => R(0n)); L.keep.forEach((i, j) => { full[i] = t[j]; });
  let maxDeg = 0;
  for (const ex of L.exFree) { // the denominator at t, as a polynomial in the free variables
    const m = new Map(); let deg = 0;
    for (const term of ex) { let v = R(term.c); for (const i of L.keep) if (term.e[i]) v = rmul(v, rpow(full[i], term.e[i])); const k = L.free.map(i => term.e[i]).join(','); m.set(k, radd(m.get(k) || R(0n), v)); }
    for (const [k, v] of m) if (v.n !== 0n) deg = Math.max(deg, k.split(',').reduce((a, x) => a + (+x), 0));
    if ([...m.values()].every(v => v.n === 0n)) return { kind: 'none', why: 'denominator', witnesses: [] };
    maxDeg += deg;
  }
  const prim = c.primitive && P.domain === 'Z';
  const g = prim ? t.reduce((a, v) => bgcd(a, v.n), 0n) : 1n;
  const at = w => { const x = full.slice(); L.free.forEach((i, j) => { x[i] = R(w[j]); }); return x; };
  const witnesses = [];
  if (prim && g === 0n && f === 1) { // (0, ..., 0, z): gcd = |z|
    for (const w of [[1n], [-1n]]) if (verify(P, at(w)).ok) witnesses.push(at(w).map(rstr));
    return { kind: witnesses.length ? 'finite' : 'none', why: 'gcd', g: '0', witnesses };
  }
  // candidates per free variable: small values, and with gcd g > 1 the values 1 + k g (coprime to g)
  const room = maxDeg + P.vars.length + 2, cand = [];
  for (let a = 1n; a <= BigInt(room); a++) cand.push(a, -a);
  if (prim && g > 1n) for (let k = 1n; k <= BigInt(room); k++) cand.push(1n + k * g, -1n - k * g);
  const idx = L.free.map(() => 0); let tries = 0;
  // by increasing index sum, so that small values come first
  for (let sum = 0; sum <= (cand.length - 1) * f && witnesses.length < want && tries < 20000; sum++) {
    const walk = (j, left) => {
      if (witnesses.length >= want || tries >= 20000) return;
      if (j === f - 1) { if (left >= cand.length) return; idx[j] = left; tries++; const x = at(idx.map(k => cand[k])); if (verify(P, x).ok) witnesses.push(x.map(rstr)); return; }
      for (let k = 0; k <= Math.min(left, cand.length - 1); k++) { idx[j] = k; walk(j + 1, left - k); }
    };
    walk(0, sum);
  }
  return { kind: witnesses.length ? 'infinite' : 'unsure', g: g.toString(), witnesses };
}
function sameTerms(a, b) { if (a.length !== b.length) return false; const s = new Set(a.map(t => t.c + ':' + t.e.join(','))); return b.every(t => s.has(t.c + ':' + t.e.join(','))) || b.every(t => s.has(-t.c + ':' + t.e.join(','))); }

/* ---- LaTeX for term lists ---- */
function monoTex(e, vars) { return e.map((k, i) => k ? varTex(vars[i]) + (k > 1 ? '^{' + k + '}' : '') : '').filter(Boolean).join(' '); }
function termsTex(ts, vars) {
  if (!ts.length) return '0';
  let s = '';
  ts.forEach((t, i) => {
    const m = monoTex(t.e, vars); const a = babs(t.c);
    const coef = (a === 1n && m) ? '' : a.toString();
    const sign = t.c < 0n ? (i ? ' - ' : '-') : (i ? ' + ' : '');
    s += sign + coef + (coef && m && /^\d/.test(m) ? ' \\cdot ' : '') + m;
  });
  return s;
}
function eqTex(eq, vars) {
  const nc = eq.terms.filter(t => tdeg(t) > 0), c = eq.terms.find(t => tdeg(t) === 0);
  if (!nc.length) return termsTex(eq.terms, vars) + ' = 0';
  return termsTex(nc, vars) + ' = ' + (c ? (-c.c).toString() : '0');
}
function termsText(ts, vars) { // plain text, for code generation (python-ish with **)
  if (!ts.length) return '0';
  return ts.map((t, i) => {
    const mono = t.e.map((k, j) => k ? vars[j] + (k > 1 ? '**' + k : '') : '').filter(Boolean).join('*');
    const a = babs(t.c); const body = mono ? (a === 1n ? mono : a + '*' + mono) : a.toString();
    return (t.c < 0n ? (i ? ' - ' : '-') : (i ? ' + ' : '')) + body;
  }).join('');
}

/* ================= Evaluation ================= */
function evalTermsInt(ts, x) { let s = 0n; for (const t of ts) { let v = t.c; for (let i = 0; i < x.length; i++) if (t.e[i]) v *= x[i] ** BigInt(t.e[i]); s += v; } return s; }
function evalTermsRat(ts, x) { let s = R(0n); for (const t of ts) { let v = R(t.c); for (let i = 0; i < x.length; i++) if (t.e[i]) v = rmul(v, rpow(x[i], t.e[i])); s = radd(s, v); } return s; }

/* ================= Verification ================= */
function checkConstraints(P, x) { // x: array of R
  const c = P.constraints; const why = [];
  if (P.domain === 'Z' && x.some(v => !rIsInt(v))) why.push('not all integers');
  if (c.positive && x.some(v => v.n <= 0n)) why.push('not all positive');
  if (c.nonneg && x.some(v => v.n < 0n)) why.push('not all nonnegative');
  if (c.nonzero && x.some(v => v.n === 0n)) why.push('some variable is 0');
  if (c.distinct && new Set(x.map(rstr)).size !== x.length) why.push('values are not distinct');
  if (c.primitive && P.domain === 'Z') { const g = x.reduce((g, v) => bgcd(g, v.n), 0n); if (g !== 1n) why.push('gcd is ' + g + ', not 1'); }
  return why;
}
function verify(P, x) {
  if (x.length !== P.vars.length) return { ok: false, why: ['wrong number of values'] };
  const why = checkConstraints(P, x);
  for (const ex of P.exclusions) if (evalTermsRat(ex, x).n === 0n) why.push('a denominator vanishes');
  P.eqs.forEach((eq, i) => { const v = evalTermsRat(eq.terms, x); if (v.n !== 0n) why.push(`equation ${i + 1} is off by ${rstr(v)}`); });
  return { ok: !why.length, why };
}
function parseAssignment(P, input) {
  // Accept a tuple, named assignments or the labelled tuple in the UI.
  // Each token must be consumed whole. A numeric prefix is not a value.
  if (typeof input === 'string') {
    const name = /^[A-Za-zα-ω](?:_?\d+)?$/;
    const number = /^[+\-−–]?(?:\d+(?:\s*\/\s*\d+)?|\d*\.\d+)$/;
    const fail = () => { throw new Error('use one number per variable, with no expressions or extra text'); };
    const value = s => { if (!number.test(s)) fail(); return s; };
    const stripList = s => {
      s = s.trim();
      if ((s.startsWith('(') && s.endsWith(')')) || (s.startsWith('[') && s.endsWith(']'))) s = s.slice(1, -1).trim();
      return s;
    };
    const list = s => stripList(s).replace(/\s*\/\s*/g, '/').split(/\s*,\s*|\s+/);
    const raw = input.trim(), labelled = raw.match(/^(\([^()]*\)|\[[^\[\]]*\])\s*=\s*(\([^()]*\)|\[[^\[\]]*\])$/);
    if (!raw.includes('=')) input = list(raw).map(value);
    else {
      const out = Object.create(null);
      function put(k, v) {
        if (!name.test(k)) fail();
        const n = k.replace('_', '');
        if (!P.vars.includes(n)) throw new Error('unexpected variable ' + k);
        if (n in out) throw new Error('duplicate variable ' + k);
        out[n] = value(v);
      }
      if (labelled) {
        const keys = list(labelled[1]), values = list(labelled[2]);
        if (keys.length !== values.length) fail();
        keys.forEach((k, i) => put(k, values[i]));
      } else {
        const parts = stripList(raw).split(/\s*[,;]\s*|\s+(?=[A-Za-zα-ω](?:_?\d+)?\s*=)/);
        for (const part of parts) {
          const pair = part.split(/\s*=\s*/);
          if (pair.length !== 2) fail();
          put(...pair);
        }
      }
      input = out;
    }
  }
  if (Array.isArray(input)) { if (input.length !== P.vars.length) throw new Error(`expected ${P.vars.length} values (${P.vars.join(', ')})`); return input.map(rParse); }
  return P.vars.map(v => { if (!(v in input)) throw new Error('missing value for ' + v); return rParse(input[v]); });
}

/* ================= Univariate helpers (integer coefficient arrays, c[i] for x^i) ================= */
function uTrim(c) { c = c.slice(); while (c.length && c[c.length - 1] === 0n) c.pop(); return c; }
function uEval(c, x) { let s = 0n; for (let i = c.length - 1; i >= 0; i--) s = s * x + c[i]; return s; }
function realRoots(cn) { // cn: Number coeffs, low->high, returns sorted real roots (approx)
  let c = cn.slice(); while (c.length && c[c.length - 1] === 0) c.pop();
  const n = c.length - 1; if (n < 1) return [];
  if (n === 1) return [-c[0] / c[1]];
  if (n === 2) { const [C, Bq, A] = c; const D = Bq * Bq - 4 * A * C; if (D < 0) return []; const s = Math.sqrt(D); const q = -0.5 * (Bq + Math.sign(Bq || 1) * s); const r = [q / A, q !== 0 ? C / q : 0].sort((a, b) => a - b); return r; }
  const d = c.slice(1).map((v, i) => v * (i + 1));
  const crit = realRoots(d);
  const M = 1 + Math.max(...c.slice(0, n).map(v => Math.abs(v / c[n])));
  const pts = [-M, ...crit.filter(x => x > -M && x < M), M];
  const f = x => { let s = 0; for (let i = n; i >= 0; i--) s = s * x + c[i]; return s; };
  const out = [];
  for (let i = 0; i + 1 < pts.length; i++) {
    let a = pts[i], b = pts[i + 1], fa = f(a), fb = f(b);
    if (fa === 0) { out.push(a); continue; }
    if (fa * fb > 0) { if (Math.abs(fb) < 1e-9 * (1 + Math.abs(b))) out.push(b); continue; }
    for (let k = 0; k < 200; k++) { const m = (a + b) / 2; const fm = f(m); if (fa * fm <= 0) { b = m; fb = fm; } else { a = m; fa = fm; } if (b - a <= 1e-12 * Math.max(1, Math.abs(a))) break; }
    out.push((a + b) / 2);
  }
  if (Math.abs(f(M)) < 1e-12) out.push(M);
  return out;
}
/* integer roots of a univariate integer polynomial; returns {roots:[BigInt], all:bool, exact:bool}.
   all: the zero polynomial (every integer is a root). exact: the list is proven complete. Degree <= 2 is done in closed
   form. Above that, candidates come from a fast floating-point root finder and are tested exactly; then the roots found
   are divided out and the rest must be shown to have no integer root: either it has no root modulo some small prime,
   or the shared engine's exact root finder (p-adic lifting, lib/algebraic.js) settles it and supplies any root the
   floating-point pass missed (roots beyond 2^53, roots close together). Before 2026-12-13 a missed root went unnoticed.
   exact = true (callers that claim a complete list) runs that proof, or, when the constant term is small, simply tries
   its divisors. exact = false (the search's inner loops, which only look for solutions) returns the tested candidates
   and says exact: false. */
const SMALL_PRIMES = [2, 3, 5, 7, 11, 13];
function noRootModSmallPrime(c) { // true: c has no root modulo some small prime, so no integer root
  for (const p of SMALL_PRIMES) {
    const P = BigInt(p), m = c.map(v => Number(((v % P) + P) % P)); let any = false;
    for (let x = 0; x < p && !any; x++) { let v = 0; for (let i = m.length - 1; i >= 0; i--) v = (v * x + m[i]) % p; if (!v) any = true; }
    if (!any) return true;
  }
  return false;
}
function algIntRoots(c, ms = 3000) { // exact integer roots by the shared engine; null if it runs out of time
  try { return ALG.withLimits({ timeMs: ms }, () => ALG.integerRoots(c)); } catch (e) { if (e instanceof ALG.LimitError) return null; throw e; }
}
function uIntRoots(c, exact = false) {
  c = uTrim(c);
  if (!c.length) return { all: true, roots: [] };
  if (c.length === 1) return { all: false, roots: [] };
  const roots = new Set();
  let k = 0; while (c[k] === 0n) k++;
  if (k > 0) { roots.add(0n); c = c.slice(k); }
  if (c.length === 1) return { all: false, roots: [...roots], exact: true };
  if (c.length === 2) { if (c[0] % c[1] === 0n) roots.add(-c[0] / c[1]); return { all: false, roots: [...roots], exact: true }; }
  if (c.length === 3) { const [C, Bq, A] = c; const D = Bq * Bq - 4n * A * C; if (D >= 0n) { const s = isqrt(D); if (s * s === D) for (const num of [-Bq + s, -Bq - s]) if (num % (2n * A) === 0n) roots.add(num / (2n * A)); } return { all: false, roots: [...roots], exact: true }; }
  if (exact && bitlen(babs(c[0])) <= 64) { // a small constant term: every integer root divides it
    const ds = divisors(c[0]);
    if (ds) { for (const d of ds) for (const r of [d, -d]) if (uEval(c, r) === 0n) roots.add(r); return { all: false, roots: [...roots], exact: true }; }
  }
  // candidates in floating point (scaled to avoid overflow in Number), each tested exactly
  const mx = c.reduce((m, v) => { const b = bitlen(babs(v)); return b > m ? b : m; }, 0);
  const shift = mx > 900 ? BigInt(mx - 900) : 0n;
  const cn = c.map(v => Number(shift ? v >> shift : v));
  const found = new Set();
  for (const r of realRoots(cn)) {
    if (!isFinite(r) || Math.abs(r) > 1e300) continue;
    const base = BigInt(Math.round(r));
    for (const dlt of [-1n, 0n, 1n]) { const x = base + dlt; if (uEval(c, x) === 0n) found.add(x); }
  }
  if (!exact) { for (const r of [...found].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) roots.add(r); return { all: false, roots: [...roots], exact: false }; }
  // divide the found roots out (with multiplicity); what is left must have no integer root
  let g = c;
  for (const r of found) for (;;) { const q = new Array(g.length - 1); let carry = 0n; for (let i = g.length - 1; i >= 1; i--) { carry = g[i] + carry * r; q[i - 1] = carry; } if (g[0] + carry * r !== 0n) break; g = q; if (g.length === 1) break; }
  let proven = g.length === 1 || (g.length === 2 && g[0] % g[1] !== 0n) || noRootModSmallPrime(g);
  if (!proven && g.length === 3) { const D = g[1] * g[1] - 4n * g[0] * g[2]; proven = D < 0n || isqrt(D) ** 2n !== D; }
  if (!proven && exact) { const more = algIntRoots(g); if (more) { for (const r of more) found.add(r); proven = true; } }
  for (const r of [...found].sort((a, b) => (babs(a) < babs(b) ? -1 : babs(a) > babs(b) ? 1 : a > b ? -1 : a < b ? 1 : 0))) roots.add(r);
  return { all: false, roots: [...roots], exact: proven };
}
/* rational roots, exactly (the shared engine: p-adic lifting, no factoring of the constant term); null if it runs out of
   time. Order: 0 first, then by |numerator|, denominator, positive before negative. */
function uRatRoots(c) {
  c = uTrim(c); if (c.length < 2) return c.length ? [] : null;
  let rs; try { rs = ALG.withLimits({ timeMs: 3000 }, () => ALG.rationalRoots(c)); } catch (e) { if (e instanceof ALG.LimitError) return null; throw e; }
  const key = r => [r.n === 0n ? 0 : 1, babs(r.n), r.d, r.n > 0n ? 0 : 1];
  return rs.sort((a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 4; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; });
}
/* polynomial gcd over Q for squarefree checks (coefficients as R) */
function qpolyDivmod(a, b) { a = a.slice(); const q = []; const db = b.length - 1; const lb = b[db];
  while (a.length - 1 >= db && a.some(v => v.n !== 0n)) { const k = a.length - 1 - db; const f = rdiv(a[a.length - 1], lb); q[k] = f; for (let i = 0; i <= db; i++) a[k + i] = rsub(a[k + i], rmul(f, b[i])); a.pop(); while (a.length && a[a.length - 1].n === 0n) a.pop(); }
  return a; }
function qgcdDeg(f, g) { let a = f.map(v => R(v)), b = g.map(v => R(v)); while (b.length && b.some(v => v.n !== 0n)) { const r = qpolyDivmod(a, b); a = b; b = r; } return a.length - 1; }
function isSquarefree(c) { c = uTrim(c); return c.length < 3 || ALG.zGcd(c, ALG.zDeriv(c)).length < 2; }

/* ================= Problem structure helpers ================= */
const isHomog = eq => eq.terms.length > 0 && eq.terms.every(t => tdeg(t) === eq.deg);
function formPlusConst(eq) { const nc = eq.terms.filter(t => tdeg(t) > 0); const c = eq.terms.find(t => tdeg(t) === 0); if (!c || !nc.length) return null; const d = tdeg(nc[0]); return nc.every(t => tdeg(t) === d) ? { form: nc, m: -c.c, d } : null; }
function grechukSize(eq) { return eq.terms.reduce((s, t) => s + babs(t.c) * (1n << BigInt(tdeg(t))), 0n); }
function usedVars(eq) { const n = eq.terms[0] ? eq.terms[0].e.length : 0; const u = []; for (let i = 0; i < n; i++) if (eq.terms.some(t => t.e[i])) u.push(i); return u; }
function degIn(eq, i) { return eq.terms.reduce((m, t) => Math.max(m, t.e[i]), 0); }
/* coefficient of each power of var i, as term lists in remaining vars */
function collectIn(eq, i) { const out = []; for (const t of eq.terms) { const k = t.e[i]; (out[k] = out[k] || []).push({ c: t.c, e: t.e.map((x, j) => j === i ? 0 : x) }); } return out; }
function termsKey(ts) { return ts.map(t => t.c + ':' + t.e.join(',')).sort().join('|'); }
function termsEqualUpToSign(a, b) { return termsKey(a) === termsKey(b) || termsKey(a) === termsKey(b.map(t => ({ c: -t.c, e: t.e }))); }

/* ================= Local (p-adic / mod m) checks ================= */
const PRIMES = [2, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97];
function homogenize(P) { // add variable z; returns {vars, eqs}
  const vars = [...P.vars, 'z_0'];
  const eqs = P.eqs.map(eq => ({ terms: eq.terms.map(t => ({ c: t.c, e: [...t.e, eq.deg - tdeg(t)] })), deg: eq.deg }));
  return { vars, eqs };
}
function localCheck(P, opts = {}) {
  const limit = opts.limit || 2.5e6, t0 = Date.now(), budget = opts.timeMs || 2500;
  const rational = P.domain === 'Q';
  const homogAll = P.eqs.every(isHomog);
  let sys = rational && !homogAll ? homogenize(P) : { vars: P.vars, eqs: P.eqs };
  const primitive = rational || (P.constraints.primitive) || (homogAll && P.eqs.every(e => e.deg > 0));
  const n = sys.vars.length;
  // candidate moduli: prime powers
  const coefPrimes = new Set();
  for (const eq of P.eqs) for (const t of eq.terms) { const a = babs(t.c); if (a > 1n && a < 10n ** 12n) { const { f } = factor(a, 50); for (const p of f.keys()) if (p < 200n) coefPrimes.add(Number(p)); } }
  const ms = [];
  const maxDeg = Math.max(...P.eqs.map(e => e.deg));
  for (const p of [...new Set([...PRIMES, ...coefPrimes])].sort((a, b) => a - b)) {
    let pk = p; for (let k = 1; k <= 6; k++) { if (Math.pow(pk, n) * P.eqs.length > limit) break; ms.push({ m: pk, p, k }); if (k >= 2 && pk > 64 && p > maxDeg + 2) break; pk *= p; }
  }
  ms.sort((a, b) => a.m - b.m);
  const checked = [], skipped = [];
  // a separable equation (every term in at most one variable): the residues of the sum mod m are a convolution of
  // per-variable residue sets, so moduli far beyond the brute-force limit are cheap (14 fourth powers mod 16, ...)
  if (!primitive && !rational && P.eqs.length === 1 && P.eqs[0].terms.every(t => t.e.filter(Boolean).length <= 1)) {
    const eq = P.eqs[0]; const pks = [];
    for (const p of PRIMES.slice(0, 12)) for (let pk = p, k = 1; pk <= 4096; pk *= p, k++) pks.push({ pk, p, k });
    pks.sort((a, b) => a.pk - b.pk);   // smallest obstructing modulus first
    for (const { pk, p, k } of pks) {
      const M = BigInt(pk); let reach = new Uint8Array(pk); let c0 = 0n;
      for (const t of eq.terms) if (!t.e.some(Boolean)) c0 += t.c;
      reach[Number(((c0 % M) + M) % M)] = 1;
      for (let i = 0; i < n; i++) { const ts = eq.terms.filter(t => t.e[i]); if (!ts.length) continue;
        const vals = new Set(); for (let x = 0n; x < M; x++) { let v = 0n; for (const t of ts) v += t.c * x ** BigInt(t.e[i]); vals.add(Number(((v % M) + M) % M)); }
        const nx = new Uint8Array(pk); for (let r = 0; r < pk; r++) if (reach[r]) for (const v of vals) nx[(r + v) % pk] = 1; reach = nx; }
      if (!reach[0]) return { obstruction: { m: pk, p, k, primitive: false, homogenized: false, separable: true }, checked: [...checked, pk], skipped };
      checked.push(pk); }
  }
  for (const { m, p, k } of ms) {
    if (Date.now() - t0 > budget) { skipped.push(m); continue; }
    const r = solvableMod(sys, m, primitive ? p : 0);
    checked.push(m);
    if (!r) {
      return { obstruction: { m, p, k, primitive, homogenized: rational && !homogAll }, checked, skipped };
    }
  }
  if (primitive) { // primitive solutions by lifting: classes mod p^k that survive, each lifted p^n ways (moduli far past brute force)
    const pr = [...new Set([...coefPrimes, 2, 3, 5, 7])].sort((a, b) => a - b);
    for (const p of pr) { if (Date.now() - t0 > budget * 2) break; const r = primLift(sys, p, 6, 1e6); if (r && !r.ok) { if (checked.includes(r.m)) continue; checked.push(r.m); return { obstruction: { m: r.m, p, k: r.k, primitive, homogenized: rational && !homogAll, lifted: true }, checked, skipped }; } }
  }
  return { obstruction: null, checked, skipped, primitive, homogenized: rational && !homogAll };
}
// do primitive solutions (not all coordinates divisible by p) exist modulo p^k, k <= K? Lifts the surviving classes level by level.
function primLift(sys, p, K, limit) {
  const n = sys.vars.length; if (Math.pow(p, n) > limit) return null;
  let work = 0, M = p, cls = [];
  const val = (x, m) => sys.eqs.every(eq => { let v = 0n; const mb = BigInt(m); for (const t of eq.terms) { let w = t.c; for (let j = 0; j < n; j++) if (t.e[j]) w = w * BigInt(x[j]) ** BigInt(t.e[j]) % mb; v += w; } return v % mb === 0n; });
  const tot = Math.pow(p, n);
  for (let idx = 0; idx < tot; idx++) { const x = []; let r = idx; for (let i = 0; i < n; i++) { x.push(r % p); r = Math.floor(r / p); } if (x.every(v => v === 0)) continue; if (val(x, p)) cls.push(x); }
  work += tot; if (!cls.length) return { ok: false, m: p, k: 1 };
  for (let k = 2; k <= K; k++) {
    const prev = M; M *= p; const next = [];
    if (work + cls.length * tot > limit || M > 1e9) return null;
    for (const c of cls) for (let idx = 0; idx < tot; idx++) { const x = c.slice(); let r = idx; for (let i = 0; i < n; i++) { x[i] += prev * (r % p); r = Math.floor(r / p); } if (val(x, M)) next.push(x); }
    work += cls.length * tot; if (!next.length) return { ok: false, m: M, k };
    cls = next;
  }
  return { ok: true };
}
function solvableMod(sys, m, primP) {
  const n = sys.vars.length;
  const eqs = sys.eqs.map(eq => eq.terms.map(t => ({ c: Number(((t.c % BigInt(m)) + BigInt(m)) % BigInt(m)), e: t.e })));
  const pw = []; for (let x = 0; x < m; x++) { const row = [1]; for (let k = 1; k <= 64; k++) row.push((row[k - 1] * x) % m); pw.push(row); }
  const x = new Array(n).fill(0);
  const total = Math.pow(m, n);
  for (let idx = 0; idx < total; idx++) {
    let r = idx; for (let i = 0; i < n; i++) { x[i] = r % m; r = Math.floor(r / m); }
    if (primP && x.every(v => v % primP === 0)) continue;
    let ok = true;
    for (const ts of eqs) {
      let s = 0;
      for (const t of ts) { if (!t.c) continue; let v = t.c; for (let i = 0; i < n; i++) { const e = t.e[i]; if (e) { v = (v * (e <= 64 ? pw[x[i]][e] : Number(modpow(BigInt(x[i]), BigInt(e), BigInt(m))))) % m; if (!v) break; } } s = (s + v) % m; }
      if (s) { ok = false; break; }
    }
    if (ok) return x.slice();
  }
  return null;
}
/* trivially no real solutions: P = sum of even monomials (all same sign) + constant of that sign */
function noRealSolutions(eq) {
  const c = eq.terms.find(t => tdeg(t) === 0); if (!c) return false;
  const s = c.c > 0n ? 1 : -1;
  return eq.terms.every(t => tdeg(t) === 0 || (t.e.every(k => k % 2 === 0) && (t.c > 0n ? 1 : -1) === s));
}

/* ================= Bounded search ================= */
function* shell(k, r, lo) { // tuples in [lo..r] (lo = -r or 1 or 0) with max |x| = r
  if (k === 0) { if (r === 0) yield []; return; }
  if (k === 1) { if (lo === -Infinity) { if (r === 0) yield [0]; else { yield [-r]; yield [r]; } } else if (r >= lo) yield [r]; return; }
  const vals = []; for (let v = lo === -Infinity ? -r : lo; v <= r; v++) vals.push(v);
  const inner = vals.filter(v => Math.abs(v) < r);
  const edge = vals.filter(v => Math.abs(v) === r);
  // first index attaining |r|
  for (let i = 0; i < k; i++) {
    for (const e of edge) {
      const ranges = []; for (let j = 0; j < k; j++) ranges.push(j < i ? inner : j === i ? [e] : vals);
      if (ranges.some(a => !a.length)) continue;
      const idx = new Array(k).fill(0);
      for (;;) { yield idx.map((q, j) => ranges[j][q]); let j = k - 1; while (j >= 0 && ++idx[j] === ranges[j].length) { idx[j] = 0; j--; } if (j < 0) break; }
    }
  }
}
function search(P, opts = {}) {
  let bound = opts.bound || Infinity; const budget = opts.timeMs || 2000, maxSol = opts.max || 120, t0 = Date.now();
  const rational = P.domain === 'Q';
  const homogAll = P.eqs.every(isHomog) && P.eqs.every(e => e.deg > 0);
  let vars = P.vars, eqs = P.eqs, zIndex = -1;
  if (rational && !homogAll) { const h = homogenize(P); vars = h.vars; eqs = h.eqs; zIndex = vars.length - 1; }
  const n = vars.length; const cons = P.constraints;
  const lo = (cons.positive) ? 1 : cons.nonneg ? 0 : -Infinity;
  const projective = homogAll; // report primitive points up to sign/scaling
  // choose variable to solve for: smallest positive degree in eq 0, prefer non-z
  const e0 = eqs[0]; let best = -1, bestKey = null;
  for (let i = 0; i < n; i++) { const d = degIn(e0, i); if (!d) continue; const lead = collectIn(e0, i)[d]; const monic = lead.length === 1 && lead[0].e.every(x => !x) ? 0 : 1; const key = [i === zIndex ? 1 : 0, d, monic]; if (!bestKey || cmpArr(key, bestKey) < 0) { best = i; bestKey = key; } }
  if (best < 0) return { solutions: [], radius: 0, complete: false, note: 'nothing to search' };
  const sv = best; const others = []; for (let i = 0; i < n; i++) if (i !== sv) others.push(i);
  // one free variable: each step is cheap, so keep going while time allows
  const coeffs = collectIn(e0, sv);
  const sols = []; const seen = new Set(); const families = [];
  const start = Math.max(0, opts.start || 0); let radius = start - 1, stopped = null, evals = 0;
  const loFor = i => (i === zIndex ? 1 : lo);
  outer:
  for (let r = start; r <= bound; r++) {
    // shell over "others": need per-variable lower bounds; generate with lo of non-z vars, then filter z>=1
    for (const tup of shell(others.length, r, lo === -Infinity ? -Infinity : lo)) {
      if (zIndex >= 0) { const zi = others.indexOf(zIndex); if (zi >= 0 && tup[zi] < 1) continue; }
      if ((++evals & 255) === 0 && Date.now() - t0 > budget) { stopped = 'time'; break outer; }
      const x = new Array(n); others.forEach((i, j) => { x[i] = BigInt(tup[j]); });
      if (opts.blocks && !blocksSorted(opts.blocks, x, sv)) continue;
      const c = Array.from({ length: coeffs.length }, (_, k) => coeffs[k] ? evalTermsIntPartial(coeffs[k], x, sv) : 0n);
      const rr = uIntRoots(c);
      let cand = rr.roots; const fiberFree = rr.all;
      if (rr.all) cand = [0n, 1n, -1n, 2n, -2n, 3n].filter(v => lo === -Infinity || v >= BigInt(lo));
      for (const v of cand) {
        if (lo !== -Infinity && v < BigInt(lo)) continue;
        if (sv === zIndex && v < 1n) continue;
        x[sv] = v;
        if (!eqs.every(eq => evalTermsInt(eq.terms, x) === 0n)) continue;
        // primitive / projective normalization
        let pt = x.slice();
        if (projective || zIndex >= 0) { const g = pt.reduce((g, v) => bgcd(g, v), 0n); if (g !== 1n) continue; }
        if (projective && lo === -Infinity) { const f = pt.find(v => v !== 0n); if (f < 0n) pt = pt.map(v => -v); }
        let val; if (zIndex >= 0) { const z = pt[zIndex]; val = pt.slice(0, zIndex).map(v => R(v, z)); } else val = pt.map(v => R(v));
        const key = val.map(rstr).join(','); if (seen.has(key)) continue;
        if (!verify(P, val).ok) continue;
        if (fiberFree) { const desc = others.filter(i => i !== zIndex).map(i => vars[i] + ' = ' + (zIndex >= 0 ? rstr(R(x[i], x[zIndex])) : x[i])).join(', '); if (families.length < 10 && !families.includes(desc)) families.push(desc); }
        seen.add(key); sols.push(val.map(rstr));
        if (sols.length >= maxSol) { stopped = 'max'; break outer; }
      }
    }
    radius = r;
  }
  return { solutions: sols, radius, bound, stopped, complete: false, families, solvedFor: vars[sv] === 'z_0' ? 'the denominator' : vars[sv], others: others.map(i => vars[i] === 'z_0' ? 'denominator' : vars[i]), projective, rational, evals, ms: Date.now() - t0 };
}
function cmpArr(a, b) { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; }
function evalTermsIntPartial(ts, x, skip) { let s = 0n; for (const t of ts) { let v = t.c; for (let i = 0; i < x.length; i++) if (i !== skip && t.e[i]) v *= x[i] ** BigInt(t.e[i]); s += v; } return s; }

/* Complete enumeration when the region is provably bounded */
/* Solve one equation completely by the quick complete methods (used on the cases of a split). Returns
   { solutions: [[string]], how } over P.vars, or null when no method settles it. Constraints: only the sign ones. */
function subSolve(P, depth = 0, deadline = Date.now() + 3000) {
  if (!P || !P.ok || P.domain !== 'Z' || P.eqs.length !== 1 || Date.now() > deadline) return null;
  const eq = P.eqs[0], n = P.vars.length;
  const keep = sols => sols.filter(v => verify(P, v.map(x => R(BigInt(x)))).ok);
  if (!eq.terms.length) return null; // 0 = 0: everything solves it
  if (n === 1) { const c = []; for (const t of eq.terms) c[t.e[0]] = (c[t.e[0]] || 0n) + t.c; for (let k = 0; k < c.length; k++) c[k] = c[k] || 0n; const rr = uIntRoots(c, true); if (!rr || !rr.roots) return null; return { solutions: keep(rr.roots.map(r => [String(r)])), how: 'roots' }; }
  if (eq.terms.every(t => tdeg(t) === 0)) return { solutions: [], how: 'constant' };
  try { const b = boundedBox(P); if (b) { const r = enumerateBox(P, b, { timeMs: 1500 }); if (r && r.solutions) return { solutions: r.solutions, how: 'box' }; } } catch (e) { /* next */ }
  try { const ps = prodSplit(P); if (ps && ps.solutions) return { solutions: keep(ps.solutions), how: 'product' }; } catch (e) { /* next */ }
  try { const fs = formSplit(P); if (fs && fs.solutions) return { solutions: keep(fs.solutions), how: 'form' }; } catch (e) { /* next */ }
  if (n === 2 && eq.deg === 2) { try { const cl = classify(P); const bq = cl.fam.find(f => f.id === 'binquad');
    if (bq) { const r = solveBinQuad(bq.data, {}); if (r && r.kind === 'finite' && !(r.families || []).length && !r.infinite) {
      const sols = r.points.map(pt => { const v = ['0', '0']; v[bq.data.i] = String(pt[0]); v[bq.data.j] = String(pt[1]); return v; }); return { solutions: keep(sols), how: 'binquad' }; } } } catch (e) { /* next */ } }
  if (P.constraints.positive || P.constraints.nonneg) { try { const ob = orderBound(P, { timeMs: 1500 }); if (ob && ob.solutions) return { solutions: ob.solutions, how: 'order' }; } catch (e) { /* next */ } }
  if (depth < 3) { const ds = divSplit(P, depth + 1, deadline); if (ds) return { solutions: ds.solutions, how: 'divides' }; }
  return null;
}
/* a variable v that divides every nonconstant term divides the constant N: v runs over the divisors of N, and each
   case is an equation in the other variables, solved by subSolve. */
function divSplit(P, depth = 0, deadline = Date.now() + 4000) {
  if (!P || !P.ok || P.domain !== 'Z' || P.eqs.length !== 1) return null;
  const eq = P.eqs[0], n = P.vars.length; if (n < 2 || n > 6) return null;
  const c0 = eq.terms.find(t => tdeg(t) === 0); if (!c0) return null; const N = babs(c0.c);
  const nc = eq.terms.filter(t => tdeg(t) > 0);
  const cons = P.constraints || {};
  for (let v = 0; v < n; v++) {
    if (!nc.every(t => t.e[v] > 0)) continue;
    const ds = divisors(N); if (!ds || ds.length > 200) continue;
    const vals = []; for (const d of ds) for (const s of [d, -d]) { if ((cons.positive && s <= 0n) || (cons.nonneg && s < 0n)) continue; vals.push(s); }
    const others = P.vars.filter((_, i) => i !== v); const cases = []; const sols = []; let ok = true;
    for (const val of vals) {
      if (Date.now() > deadline) { ok = false; break; }
      const m = new Map();
      for (const t of eq.terms) { const e = t.e.filter((_, i) => i !== v); const k = e.join(','); m.set(k, (m.get(k) || 0n) + t.c * val ** BigInt(t.e[v])); }
      const terms = [...m].filter(([, c]) => c).map(([k, c]) => ({ c, e: k.split(',').map(Number) }));
      let res;
      if (!terms.length) { ok = false; break; } // every value of the others works
      if (terms.every(t => tdeg(t) === 0)) res = { solutions: [], how: 'constant' };
      else {
        const P2 = buildProblem([termsText(terms, others) + ' = 0'], { domain: 'Z', constraints: { positive: !!cons.positive, nonneg: !!cons.nonneg, nonzero: !!cons.nonzero } });
        if (!P2.ok || P2.vars.some(x => !others.includes(x))) { ok = false; break; }
        res = subSolve(P2, depth, deadline); if (!res) { ok = false; break; }
        res = { how: res.how, solutions: res.solutions.map(w => others.map(x => { const j = P2.vars.indexOf(x); return j < 0 ? null : w[j]; })) };
        if (res.solutions.some(w => w.includes(null))) { ok = false; break; } // a variable that dropped out is free
      }
      cases.push({ v: String(val), how: res.how, count: res.solutions.length });
      for (const w of res.solutions) { const full = []; let j = 0; for (let i = 0; i < n; i++) full.push(i === v ? String(val) : w[j++]); if (verify(P, full.map(x => R(BigInt(x)))).ok && !sols.some(u => u.join() === full.join())) sols.push(full); }
    }
    if (ok) return { v: P.vars[v], N: String(N), cases, solutions: sols };
  }
  return null;
}
function boundedBox(P) {
  if (P.eqs.length !== 1 || P.domain !== 'Z') return null;
  const eq = P.eqs[0]; const c0 = eq.terms.find(t => tdeg(t) === 0); const nc = eq.terms.filter(t => tdeg(t) > 0);
  const n = P.vars.length; if (!c0 || !nc.length) return null;
  const pos = P.constraints.positive;
  // Case A: positive variables, all nonconstant coefficients have sign opposite to c0
  if (pos && nc.every(t => (t.c > 0n) !== (c0.c > 0n))) {
    const B = []; for (let i = 0; i < n; i++) { let b = null; for (const t of nc) if (t.e[i]) { const v = iroot(babs(c0.c) / babs(t.c), t.e[i]); b = b === null ? v : (v < b ? v : b); } if (b === null) return null; B.push(b); }
    return { lo: B.map(() => 1n), hi: B, reason: 'all variables are positive and every term pulls the same way, so each variable is bounded' };
  }
  // Case B: sum of even powers (all exponents even in each monomial, single variable monomials), coefficients same sign, opposite to c0
  if (nc.every(t => t.e.filter(k => k).length === 1 && t.e.every(k => k % 2 === 0) && (t.c > 0n) !== (c0.c > 0n))) {
    const B = []; for (let i = 0; i < n; i++) { const t = nc.find(t => t.e[i]); if (!t) return null; B.push(iroot(babs(c0.c) / babs(t.c), t.e[i])); }
    return { lo: B.map(b => -b), hi: B, reason: 'a positive combination of even powers equals a constant, so every variable is bounded' };
  }
  return definiteBox(P);
}
function enumerateBox(P, box, opts = {}) {
  const budget = opts.timeMs || 3000, t0 = Date.now(); const n = P.vars.length;
  let size = 1n; for (let i = 0; i < n; i++) size *= box.hi[i] - box.lo[i] + 1n;
  if (size > 4000000n) return null;
  const eq = P.eqs[0];
  // solve for last variable with quadratic/linear/any via uIntRoots, iterate the others
  const sv = n - 1; const coeffs = collectIn(eq, sv); const sols = [];
  const x = box.lo.slice(); const idxN = n - 1;
  if (idxN === 0) { const c = Array.from({ length: coeffs.length }, (_, k) => coeffs[k] ? evalTermsIntPartial(coeffs[k], [0n], 0) : 0n); for (const v of uIntRoots(c, true).roots) if (v >= box.lo[0] && v <= box.hi[0]) { const val = [R(v)]; if (verify(P, val).ok) sols.push(val.map(rstr)); } return { solutions: sols, complete: true }; }
  for (;;) {
    if (Date.now() - t0 > budget) return null;
    if (!opts.blocks || blocksSorted(opts.blocks, x, sv)) {
    const c = Array.from({ length: coeffs.length }, (_, k) => coeffs[k] ? evalTermsIntPartial(coeffs[k], x, sv) : 0n);
    for (const v of uIntRoots(c, true).roots) { if (v < box.lo[sv] || v > box.hi[sv]) continue; const xx = x.slice(); xx[sv] = v; const val = xx.map(q => R(q)); if (verify(P, val).ok) sols.push(val.map(rstr)); }
    }
    let j = idxN - 1; while (j >= 0 && ++x[j] > box.hi[j]) { x[j] = box.lo[j]; j--; } if (j < 0) break;
  }
  return { solutions: sols, complete: true };
}

/* A binary form F of degree d with no rational linear factor that is still reducible over Q (factoring over Q: the shared
   engine, lib/algebraic.js): F = G H with integer forms G, H of positive degree, G irreducible. In F(x, y) = m (m != 0)
   the integer G(x, y) is a divisor k of m and H(x, y) = m / k. When the curves G = k and H = m / k share no component,
   eliminating x leaves a nonzero polynomial in y (the resultant), whose integer roots are found exactly; each root
   gives finitely many x. F[i] is the coefficient of x^i y^(d-i). Returns null when F is irreducible, a power of one form
   (a Thue equation in disguise), or too large. */
function formFactorSplit(P, fp, F) {
  let fac; try { fac = ALG.withLimits({ timeMs: 2000 }, () => ALG.factor(F)); } catch (e) { if (e instanceof ALG.LimitError) return null; throw e; }
  if (fac.factors.length < 2) return null; // irreducible, or c G^e
  const G = fac.factors[0].f, H = ALG.zDivExact(F, G); if (!H || H.length < 2) return null;
  const g = G.length - 1, h = H.length - 1, m = fp.m;
  const fm = factor(m); if (!fm.complete) return null;
  const ds = divisorsOf(fm); if (ds.length > 1000) return null;
  const at = (A, deg, y, k) => { const c = A.map((v, i) => v * y ** BigInt(deg - i)); c[0] -= k; return c; }; // A(x, y) - k as a polynomial in x
  const D = g * h, ys = Array.from({ length: D + 1 }, (_, j) => BigInt(j - (D >> 1)));
  const sols = [], seen = new Set(); let lines = 0;
  for (const q of ds) for (const k of [q, -q]) {
    lines++; const k2 = m / k;
    // Res_x(G(x, y) - k, H(x, y) - k2): degree at most g h in y; evaluate at g h + 1 integers and interpolate (Newton)
    const vals = ys.map(y => R(ALG.zResultant(at(G, g, y, k), at(H, h, y, k2))));
    const dd = vals.slice(); for (let j = 1; j <= D; j++) for (let i = D; i >= j; i--) dd[i] = rdiv(rsub(dd[i], dd[i - 1]), R(ys[i] - ys[i - j]));
    let poly = [R(0n)]; for (let i = D; i >= 0; i--) { const nx = new Array(poly.length + 1).fill(R(0n)); poly.forEach((v, t) => { nx[t + 1] = radd(nx[t + 1], v); nx[t] = rsub(nx[t], rmul(v, R(ys[i]))); }); nx[0] = radd(nx[0], dd[i]); poly = nx; }
    if (!poly.every(rIsInt)) return null;
    const res = uTrim(poly.map(v => v.n)); if (!res.length) return null; // a common component
    const ry = uIntRoots(res, true); if (!ry.exact) return null;
    for (const y of ry.roots) {
      const rx = uIntRoots(at(G, g, y, k), true); if (rx.all || !rx.exact) return null;
      for (const x of rx.roots) { const v = [x, y], key = v.join(','); if (seen.has(key)) continue; const val = v.map(z => R(z)); if (verify(P, val).ok) { seen.add(key); sols.push(val.map(rstr)); } }
    }
  }
  const form = (A, deg) => termsTex(A.map((c, i) => ({ c, e: [i, deg - i] })).filter(t => t.c).reverse(), P.vars), Gs = form(G, g), Hs = form(H, h);
  return { solutions: sols, complete: true, lines, factor: [G.map(String), H.map(String)], m: String(m), kind: 'factors',
    reason: `the form has no rational linear factor but factors over the rationals as $(${Gs})(${Hs})$, so $${Gs}$ is a divisor $k$ of $${m}$ and $${Hs} = ${m}/k$; for each of the ${lines} divisors $k$ (both signs) the two curves share no component, so eliminating $${varTex(P.vars[0])}$ leaves a nonzero polynomial in $${varTex(P.vars[1])}$ (a resultant) whose integer roots were found exactly, and each root allows finitely many $${varTex(P.vars[0])}$` };
}
/* ================= Harder curves: definite forms and split binary forms (family 6) ================= */
/* Sturm sequence over Q: number of distinct real roots of c (BigInt, low -> high) in (a, +inf), a a BigInt that is not a root. */
function sturmAbove(c, a) { // a === null: -infinity
  let p0 = qTrim(c.map(v => R(v))); if (p0.length < 2) return 0;
  let p1 = qTrim(p0.slice(1).map((v, i) => rmul(v, R(BigInt(i + 1)))));
  const seq = [p0, p1];
  while (p1.length > 1) { const r = qTrim(qpolyDivmod(p0, p1)).map(rneg); if (!r.length) break; seq.push(r); p0 = p1; p1 = r; if (r.length === 1) break; }
  const sgn = v => v.n > 0n ? 1 : v.n < 0n ? -1 : 0;
  const at = p => { if (a === null) return sgn(p[p.length - 1]) * ((p.length - 1) % 2 ? -1 : 1); let s = R(0n); for (let i = p.length - 1; i >= 0; i--) s = radd(rmul(s, R(a)), p[i]); return sgn(s); };
  const vars = ss => { let v = 0, last = 0; for (const s of ss) { if (!s) continue; if (last && s !== last) v++; last = s; } return v; };
  return vars(seq.map(at)) - vars(seq.map(p => sgn(p[p.length - 1])));
}
/* the largest |root| of an integer polynomial, as a BigInt B with no real root of absolute value >= B (rigorous via Sturm) */
function realRootBound(c) {
  c = uTrim(c); if (c.length < 2) return 0n;
  const ev = (x) => uEval(c, x);
  const mx = c.reduce((m, v) => { const b = bitlen(babs(v)); return b > m ? b : m; }, 0); const sh = mx > 900 ? BigInt(mx - 900) : 0n;
  const rr = realRoots(c.map(v => Number(sh ? v >> sh : v))).filter(isFinite);
  let B = BigInt(Math.floor(rr.length ? Math.max(...rr.map(Math.abs)) : 0)) + 1n;
  const neg = c.map((v, i) => i % 2 ? -v : v);
  for (let k = 0; k < 40; k++, B = B * 2n + 1n) {
    if (ev(B) === 0n || uEval(neg, B) === 0n) continue;
    if (sturmAbove(c, B) === 0 && sturmAbove(neg, B) === 0) return B;
  }
  return null;
}
/* resultant in y of P(x, y) and dP/dx, x eliminated: integer coefficients (low -> high), or null. xi: eliminated variable index */
function critResultant(eq, xi, yi, d) {
  const co = collectIn(eq, xi); if ((co.length - 1) !== d) return null;
  const at = v => { const pt = [0n, 0n]; pt[yi] = v; return Array.from({ length: co.length }, (_, k) => co[k] ? evalTermsIntPartial(co[k], pt, -1) : 0n); };
  const N = d * (d - 1); const xs = [], ys = [];
  for (let v = 0; v <= N + 1; v++) { const f = at(BigInt(v)); if (f[d] === 0n) return null; const g = f.slice(1).map((c, i) => c * BigInt(i + 1)); xs.push(v); ys.push(resZ(f, g)); }
  const p = interpQ(xs.slice(0, N + 1), ys.slice(0, N + 1)); if (p.some(q => q.d !== 1n)) return null;
  const pc = p.map(q => q.n); if (uEval(pc, BigInt(N + 1)) !== ys[N + 1]) return null; // degree check at an extra point
  return pc.length ? pc : null;
}
/* P(x, y) = 0 with a definite top form of even degree d >= 4: the real curve is compact. On it each coordinate takes its
   extreme values where the other partial derivative vanishes, i.e. at real roots of a resultant; bound those. */
function definiteBox(P) {
  if (P.eqs.length !== 1 || P.domain !== 'Z' || P.vars.length !== 2) return null;
  const eq = P.eqs[0], d = eq.deg; if (!(d >= 4) || d % 2 || d > 8) return null;
  const top = eq.terms.filter(t => tdeg(t) === d); const F = new Array(d + 1).fill(0n); for (const t of top) F[t.e[0]] += t.c; // F(t, 1)
  if (F[d] === 0n || F[0] === 0n || sturmAbove(F, null) !== 0) return null;
  const B = [];
  for (const [xi, yi] of [[1, 0], [0, 1]]) { const rc = critResultant(eq, xi, yi, d); if (!rc) return null; const b = realRootBound(rc); if (b === null) return null; B[yi] = b; }
  if ((2n * B[0] + 1n) * (2n * B[1] + 1n) > 4000000n) return null;
  const Fs = termsTex(top, P.vars);
  return { lo: B.map(b => -b), hi: B, kind: 'definite',
    reason: `the top-degree part $${Fs}$ is a definite form (it has no real linear factor, checked by a Sturm sequence), so the real curve is bounded; on it $${varTex(P.vars[0])}$ is extreme only where $\\partial/\\partial ${varTex(P.vars[1])}$ of the equation vanishes, so the extremes are real roots of a resultant, and a Sturm count shows they lie in $|${varTex(P.vars[0])}| < ${B[0]}$; likewise $|${varTex(P.vars[1])}| < ${B[1]}$`,
    bounds: B.map(String) };
}
/* F(x, y) = m with F a binary form of degree >= 3 that has a rational linear factor L = a x + b y: L divides m, and on each
   line L = k the cofactor is a polynomial in one parameter. */
function formSplit(P) {
  if (P.eqs.length !== 1 || P.domain !== 'Z' || P.vars.length !== 2) return null;
  const fp = formPlusConst(P.eqs[0]); if (!fp || fp.d < 3 || fp.m === 0n) return null;
  const d = fp.d, F = new Array(d + 1).fill(0n); for (const t of fp.form) F[t.e[0]] += t.c; // F(t,1) = sum F[k] t^k
  let al, be; // L = al x + be y
  if (F[d] === 0n) { al = 0n; be = 1n; } else if (F[0] === 0n) { al = 1n; be = 0n; }
  else { const rr = uRatRoots(F); if (!rr) return null; if (!rr.length) return formFactorSplit(P, fp, F); const r = rr[0]; al = r.d; be = -r.n; } // x/y = r  ->  d x - n y
  const fm = factor(fp.m); if (!fm.complete) return null;
  const ds = divisorsOf(fm); if (ds.length > 20000) return null;
  // extended gcd for al x + be y = 1
  const eg = (a, b) => { if (b === 0n) return [a < 0n ? -1n : 1n, 0n]; const [s, t] = eg(b, a % b); return [t, s - (a / b) * t]; };
  const [u0, v0] = eg(al, be); // al u0 + be v0 = +-1 (gcd 1)
  const g = al * u0 + be * v0;
  const Ft = (x0, y0) => { // F(x0 + be t, y0 - al t) - m as BigInt coefficients in t
    let acc = new Array(d + 1).fill(0n);
    for (let k = 0; k <= d; k++) { if (!F[k]) continue; // F[k] x^k y^(d-k)
      let p = [F[k]]; const mulLin = (p, c0, c1) => { const q = new Array(p.length + 1).fill(0n); p.forEach((v, i) => { q[i] += v * c0; q[i + 1] += v * c1; }); return q; };
      for (let i = 0; i < k; i++) p = mulLin(p, x0, be); for (let i = 0; i < d - k; i++) p = mulLin(p, y0, -al);
      p.forEach((v, i) => { acc[i] += v; }); }
    acc[0] -= fp.m; return acc; };
  const sols = [], seen = new Set(); let lines = 0;
  for (const q of ds) for (const k of [q, -q]) {
    lines++; const x0 = u0 * k * g, y0 = v0 * k * g; // al x0 + be y0 = k
    const c = Ft(x0, y0); if (c.every(v => v === 0n)) return null; // the whole line: infinitely many (only if F = L^d)
    const rr = uIntRoots(c, true); if (uTrim(c).length > 3 && !rr.exact) return null;
    for (const t of rr.roots) { const v = [x0 + be * t, y0 - al * t]; const key = v.join(','); if (seen.has(key)) continue; const val = v.map(z => R(z)); if (verify(P, val).ok) { seen.add(key); sols.push(val.map(rstr)); } }
  }
  const L = termsTex([{ c: al, e: [1, 0] }, { c: be, e: [0, 1] }].filter(t => t.c), P.vars);
  return { solutions: sols, complete: true, lines, factor: [String(al), String(be)], m: String(fp.m),
    reason: `the form has the rational linear factor $${L}$, so $${L}$ divides $${fp.m}$; for each of the ${lines} divisors $k$ (both signs) the line $${L} = k$ is parametrized by one integer $t$, and the equation becomes a polynomial in $t$ of degree at most ${d}, whose integer roots were found exactly` };
}

/* ================= Rank by 2-isogeny descent (curves with a rational point of order 2) =================
   Model y^2 = x^3 + A x^2 + B x, isogenous curve y^2 = x^3 - 2A x^2 + (A^2 - 4B) x. For each squarefree d | B, d is in the
   image of alpha iff N^2 = d M^4 + A M^2 e^2 + (B/d) e^4 has a rational point. The images have sizes n, n' with
   n n' = 2^(r+2). A d is put in the image only with an explicit point, and left out only with a proven local obstruction
   (at the real place, or modulo p^k: no p-primitive (M, e) makes the quartic a square mod p^k); if any d stays undecided
   (in the 2-Selmer group but no point found), we give up rather than guess. */
function quarticLocalObstruction(d, A, e4) { // returns {p, k} | {p: 'inf'} | null
  if (d < 0n && e4 < 0n && !(A > 0n && A * A - 4n * d * e4 > 0n)) return { p: 'inf' };
  const N = d * e4 * (A * A - 4n * d * e4); const fu = factor(babs(N) * 2n, 800); if (!fu.complete) return null;
  for (const [p] of [...fu.f].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (p > 1000000n) continue; const pn = Number(p);
    let k = 1, q = pn; while (q * pn <= 200000 && k < 14) { q *= pn; k++; }
    const sq = new Uint8Array(q); for (let y = 0; y < q; y++) sq[(y * y) % q] = 1;
    const mod = v => { const r = Number(((v % BigInt(q)) + BigInt(q)) % BigInt(q)); return r; };
    const dq = mod(d), Aq = mod(A), eq = mod(e4);
    const mm = (a, b) => Number((BigInt(a) * BigInt(b)) % BigInt(q));
    const Q = (M, e) => { const M2 = mm(M, M), e2 = mm(e, e); return (mm(dq, mm(M2, M2)) + mm(Aq, mm(M2, e2)) + mm(eq, mm(e2, e2))) % q; };
    let found = false;
    for (let M = 0; M < q && !found; M++) if (sq[Q(M, 1)]) found = true;
    for (let e = 0; e < q && !found; e += pn) if (sq[Q(1, e)]) found = true;
    if (!found) return { p: pn, k };
  }
  return null;
}
function quarticPoint(d, A, e4, H = 40) {
  for (let s = 1; s <= H; s++) for (let M = 0; M <= s; M++) for (const [m, e] of [[M, s], [s, M]]) { if (bgcd(BigInt(m), BigInt(e)) !== 1n) continue;
    const M2 = BigInt(m * m), E2 = BigInt(e * e); const v = d * M2 * M2 + A * M2 * E2 + e4 * E2 * E2; if (v >= 0n && isSquare(v)) return [String(m), String(e), String(isqrt(v))]; }
  return null;
}
function descentImage(A, B) {
  const fu = factor(babs(B), 1500); if (!fu.complete) return null;
  const ps = [...fu.f.keys()]; let ds = [1n]; for (const p of ps) ds = ds.concat(ds.map(x => x * p)); ds = ds.concat(ds.map(x => -x));
  const rows = []; let n = 0;
  for (const d of ds) {
    const e4 = B / d; let pt = d === 1n ? ['1', '0', '1'] : null;
    if (!pt) pt = quarticPoint(d, A, e4);
    if (pt) { rows.push({ d: String(d), in: true, point: pt }); n++; continue; }
    const ob = quarticLocalObstruction(d, A, e4);
    if (!ob) return { undecided: String(d) };
    rows.push({ d: String(d), in: false, obstruction: ob });
  }
  return { n, rows };
}
function twoIsogenyDescent(a1, a2, a3, a4, a6) {
  const b2 = a1 * a1 + 4n * a2, b4 = 2n * a4 + a1 * a3, b6 = a3 * a3 + 4n * a6;
  const g = [16n * b6, 8n * b4, b2, 1n]; // X^3 + b2 X^2 + 8 b4 X + 16 b6, X = 4x, Y = 8y + 4 a1 x + 4 a3
  const rr = uIntRoots(g, true).roots; if (!rr.length) return null;
  const e = rr.sort((u, v) => (u < v ? -1 : 1))[0];
  const A = 3n * e + b2, B = 3n * e * e + 2n * b2 * e + 8n * b4;
  if (B === 0n || A * A - 4n * B === 0n) return null;
  const I1 = descentImage(A, B); if (!I1 || I1.undecided) return I1 && { undecided: I1.undecided, curve: 1, A: String(A), B: String(B) };
  const A2 = -2n * A, B2 = A * A - 4n * B;
  const I2 = descentImage(A2, B2); if (!I2 || I2.undecided) return I2 && { undecided: I2.undecided, curve: 2, A: String(A), B: String(B) };
  const t = I1.n * I2.n; let r = -2; for (let x = t; x > 1; x /= 2) r++;
  return { rank: r, A: String(A), B: String(B), A2: String(A2), B2: String(B2), e: String(e), n1: I1.n, n2: I2.n, rows1: I1.rows, rows2: I2.rows };
}

/* ================= Bounding by size (positive or nonnegative variables) =================
   The olympiad argument "assume x <= y <= z; then x is small": for the variable being bounded, substitute x = B + s and
   every later variable as (its lower bound) + t, where a variable in the same symmetry block as x gets lower bound x
   itself (ordering inside a block is free). If the expanded polynomial in s, t has all coefficients of one sign and a
   nonzero constant term, it cannot vanish for s, t >= 0, so x < B. Fix x, recurse; the last variable is solved exactly. */
function obExpand(terms, subs, n) { // subs[k]: { c: BigInt const, v: [indices of new vars with coefficient 1] }; returns Map key -> BigInt
  let out = new Map();
  const mulLin = (P, sub) => { const R2 = new Map(); for (const [k, c] of P) { const e = k ? k.split(',').map(Number) : new Array(n).fill(0);
      if (sub.c) { const kk = e.join(','); R2.set(kk, (R2.get(kk) || 0n) + c * sub.c); }
      for (const j of sub.v) { const e2 = e.slice(); e2[j]++; const kk = e2.join(','); R2.set(kk, (R2.get(kk) || 0n) + c); } }
    return R2; };
  for (const t of terms) {
    let P = new Map([[new Array(n).fill(0).join(','), t.c]]);
    for (let k = 0; k < n; k++) for (let r = 0; r < t.e[k]; r++) P = mulLin(P, subs[k]);
    for (const [k, c] of P) out.set(k, (out.get(k) || 0n) + c);
  }
  return out;
}
function obDefinite(M, n) { // all coefficients one sign, constant term nonzero
  const z = new Array(n).fill(0).join(','); const c0 = M.get(z) || 0n; if (c0 === 0n) return false;
  const pos = c0 > 0n; for (const c of M.values()) if (c !== 0n && (c > 0n) !== pos) return false; return true;
}
function orderBound(P, opts = {}) {
  if (P.domain !== 'Z' || P.eqs.length !== 1) return null;
  const C = P.constraints || {}; if (!C.positive && !C.nonneg) return null;
  const n = P.vars.length; if (n < 2 || n > 5) return null;
  const eq = P.eqs[0]; if (eq.deg < 2) return null;
  const lo = C.positive ? 1n : 0n;
  const G = permGroup(P); const blockOf = new Array(n).fill(-1); G.blocks.forEach((b, i) => b.forEach(v => { blockOf[v] = i; }));
  // order: block members consecutive; within a block x_first <= x_next <= ...
  const order = []; const seenB = new Set(); for (let v = 0; v < n; v++) { if (blockOf[v] < 0) order.push(v); else if (!seenB.has(blockOf[v])) { seenB.add(blockOf[v]); order.push(...G.blocks[blockOf[v]]); } }
  const deadline = Date.now() + (opts.timeMs || 4000); let nodes = 0, maxB = 0n;
  const sols = []; let fail = null;
  const prevInBlock = (pos) => { const v = order[pos]; for (let q = pos - 1; q >= 0; q--) if (blockOf[order[q]] >= 0 && blockOf[order[q]] === blockOf[v]) return order[q]; return -1; };
  const lowerOf = (pos, val) => { const pv = prevInBlock(pos); return pv >= 0 ? val[pv] : lo; };
  const testB = (pos, val, B) => { // no solution with x_order[pos] >= B, given fixed val for order[0..pos-1]
    const subs = new Array(n); const v0 = order[pos];
    for (let q = 0; q < n; q++) { const v = order[q];
      if (q < pos) subs[v] = { c: val[v], v: [] };
      else if (q === pos) subs[v] = { c: B, v: [v] };
      else { const sameBlock = blockOf[v] >= 0 && blockOf[v] === blockOf[v0]; const pv = prevInBlock(q); const fixedPrev = pv >= 0 && order.indexOf(pv) < pos; subs[v] = sameBlock ? { c: B, v: [v0, v] } : { c: fixedPrev ? val[pv] : lo, v: [v] }; } }
    return obDefinite(obExpand(eq.terms, subs, n), n); };
  const rec = (pos, val) => {
    if (fail) return; if (Date.now() > deadline) { fail = 'time'; return; } if (++nodes > 200000) { fail = 'size'; return; }
    const v = order[pos], L = lowerOf(pos, val);
    if (pos === n - 1) { // solve exactly
      const co = collectIn(eq, v); const xs = new Array(n).fill(0n); for (let q = 0; q < pos; q++) xs[order[q]] = val[order[q]];
      const c = Array.from({ length: co.length }, (_, k) => co[k] ? evalTermsIntPartial(co[k], xs, v) : 0n);
      if (uTrim(c).length === 0) { fail = 'free'; return; }
      const rr = uIntRoots(c, true); if (uTrim(c).length > 3 && !rr.exact) { fail = 'roots'; return; }
      for (const r of rr.roots) if (r >= L) { const w = xs.slice(); w[v] = r; sols.push(w); }
      return; }
    let B = null; for (let b = L; b <= L + 400n; b++) { if (testB(pos, val, b)) { B = b; break; } if (Date.now() > deadline) { fail = 'time'; return; } }
    if (B === null) { fail = 'unbounded'; return; }
    if (B - L > maxB) maxB = B - L;
    for (let x = L; x < B; x++) { const w = val.slice(); w[v] = x; rec(pos + 1, w); if (fail) return; }
  };
  rec(0, new Array(n).fill(0n));
  if (fail) return null;
  const out = [], seen = new Set();
  for (const w of sols) for (const g of G.perms) { const u = applyPerm(w, g); const k = u.join(','); if (seen.has(k)) continue; seen.add(k); const val = u.map(z => R(z)); if (verify(P, val).ok) out.push(val.map(rstr)); }
  const names = order.map(v => varTex(P.vars[v]));
  const ordTex = G.blocks.length ? G.blocks.map(b => b.map(v => varTex(P.vars[v])).join(' \\le ')).join(',\\ ') : '';
  return { solutions: out, complete: true, nodes, order: order.map(v => P.vars[v]), blocks: G.blocks.map(b => b.map(v => P.vars[v])), lo: String(lo),
    reason: `the variables are ${C.positive ? 'positive' : 'nonnegative'}${ordTex ? ` and the equation is symmetric, so we may assume $${ordTex}$` : ''}. Bounding by size: for each variable in turn ($${names.join(', ')}$), with the earlier ones fixed, substituting $x = B + s$ for it and (lower bound) $+ t$ for each later variable gives a polynomial in $s, t \\ge 0$ whose coefficients all have one sign and whose constant term is nonzero, so it never vanishes and the variable is below $B$; the last variable is solved exactly. ${nodes} cases were checked` };
}

/* An obvious one-parameter family: a substitution x_j = c x_i + b (c = +-1, |b| <= 2) or x_i = k (|k| <= 2) that makes every
   equation vanish identically. The remaining variables are free; returns the substitution and sample members that meet the
   constraints for large parameter values (linear forms keep their sign, denominators have finitely many roots). */
/* ================= Families: proofs of "infinitely many" ================= */
// sparse polynomials in the problem's n variables: Map 'e1,e2,..' -> BigInt
const fpKey = e => e.join(',');
const fpExp = k => k.split(',').map(Number);
function fpFromTerms(ts) { const m = new Map(); for (const t of ts) { const k = fpKey(t.e); const v = (m.get(k) || 0n) + t.c; if (v) m.set(k, v); else m.delete(k); } return m; }
function fpToTerms(A) { return [...A].map(([k, c]) => ({ c, e: fpExp(k) })); }
function fpAddTo(m, k, v) { const w = (m.get(k) || 0n) + v; if (w) m.set(k, w); else m.delete(k); }
function fpAdd(A, B, s = 1n) { const m = new Map(A); for (const [k, v] of B) fpAddTo(m, k, s * v); return m; }
function fpScale(A, s) { const m = new Map(); if (s) for (const [k, v] of A) m.set(k, v * s); return m; }
function fpMul(A, B) { const m = new Map(); for (const [ka, va] of A) { const ea = fpExp(ka); for (const [kb, vb] of B) { const eb = fpExp(kb); fpAddTo(m, fpKey(ea.map((x, i) => x + eb[i])), va * vb); } } return m; }
const fpConst = (n, c) => c ? new Map([[fpKey(Array(n).fill(0)), c]]) : new Map();
const fpVar = (n, i, c = 1n) => { const e = Array(n).fill(0); e[i] = 1; return new Map([[fpKey(e), c]]); };
const fpAff = (n, i, a, b) => fpAdd(fpVar(n, i, a), fpConst(n, b)); // a x_i + b
function fpSubst(A, n, sub) { // simultaneous substitution x_i -> sub[i] (null keeps x_i)
  const out = new Map(); const pc = new Map();
  const pw = (i, k) => { const key = i * 1000 + k; if (!pc.has(key)) pc.set(key, k === 0 ? fpConst(n, 1n) : fpMul(pw(i, k - 1), sub[i])); return pc.get(key); };
  for (const [k, v] of A) { const e = fpExp(k); let term = new Map([[fpKey(e.map((x, i) => sub[i] ? 0 : x)), v]]);
    for (let i = 0; i < n; i++) if (sub[i] && e[i]) term = fpMul(term, pw(i, e[i]));
    for (const [kk, vv] of term) fpAddTo(out, kk, vv); }
  return out;
}
function fpUsed(A, n) { const s = new Set(); for (const k of A.keys()) fpExp(k).forEach((x, i) => { if (x) s.add(i); }); return [...s].sort((a, b) => a - b); }
function fpDeg(A) { let d = -1; for (const k of A.keys()) { const s = fpExp(k).reduce((a, b) => a + b, 0); if (s > d) d = s; } return d; }
function fpIsConst(A) { return [...A.keys()].every(k => fpExp(k).every(x => !x)); }
function fpEval(A, x) { let s = 0n; for (const [k, v] of A) { let t = v; fpExp(k).forEach((e, i) => { if (e) t *= x[i] ** BigInt(e); }); s += t; } return s; }
function fpSqrt(S, n) { // exact square root over Z (graded lex), or null
  if (!S.size) return new Map();
  const cmp = (a, b) => { const ea = fpExp(a), eb = fpExp(b); const da = ea.reduce((p, q) => p + q, 0), db = eb.reduce((p, q) => p + q, 0); if (da !== db) return db - da; for (let i = 0; i < n; i++) if (ea[i] !== eb[i]) return eb[i] - ea[i]; return 0; };
  const lead = A => [...A.keys()].sort(cmp)[0];
  const k0 = lead(S), e0 = fpExp(k0), c0 = S.get(k0); if (c0 < 0n || e0.some(x => x % 2) || !isSquare(c0)) return null;
  const g0 = new Map([[fpKey(e0.map(x => x / 2)), isqrt(c0)]]);
  let G = g0, rem = fpAdd(S, fpMul(G, G), -1n);
  const two = fpScale(g0, 2n), [kL] = [...two.keys()], eL = fpExp(kL), cL = two.get(kL);
  for (let it = 0; it < 200 && rem.size; it++) {
    const kr = lead(rem), er = fpExp(kr), cr = rem.get(kr);
    if (er.some((x, i) => x < eL[i]) || cr % cL) return null;
    const q = new Map([[fpKey(er.map((x, i) => x - eL[i])), cr / cL]]);
    if (cmp(fpKey(er.map((x, i) => x - eL[i])), fpKey(e0.map(x => x / 2))) <= 0) return null; // would not decrease
    G = fpAdd(G, q); rem = fpAdd(S, fpMul(G, G), -1n);
  }
  return rem.size ? null : G;
}
// univariate helpers (coefficient arrays, constant first)
function upTrim(c) { c = c.slice(); while (c.length && !c[c.length - 1]) c.pop(); return c; }
function upEval(c, t) { let s = 0n; for (let k = c.length - 1; k >= 0; k--) s = s * t + c[k]; return s; }
function upCompose(c, a, b) { // c(a s + b)
  let out = [], pw = [1n]; const lin = [b, a];
  for (let k = 0; k < c.length; k++) { for (let j = 0; j < pw.length; j++) out[j] = (out[j] || 0n) + c[k] * pw[j]; const nx = []; for (let j = 0; j < pw.length; j++) { nx[j] = (nx[j] || 0n) + pw[j] * lin[0]; nx[j + 1] = (nx[j + 1] || 0n) + pw[j] * lin[1]; } pw = nx; }
  return upTrim(out.map(x => x || 0n));
}
const upResultant = ALG.zResultant; // Sylvester determinant, fraction-free (Bareiss): the shared engine's
function fpToUni(A, i) { const c = []; for (const [k, v] of A) { const e = fpExp(k); c[e[i]] = (c[e[i]] || 0n) + v; } for (let j = 0; j < c.length; j++) c[j] = c[j] || 0n; return upTrim(c); }
// one-parameter family x_i = u_i(t): do the constraints hold for every large t?  primitive: along t = t0 + step*s
function famCheckUni(P, U, opts = {}) {
  const n = P.vars.length, cons = P.constraints || {};
  if (!U.some(u => u.length > 1)) return null; // not a family
  const lc = u => u.length ? u[u.length - 1] : 0n;
  if (cons.positive && U.some(u => !(lc(u) > 0n))) return null;
  if (cons.nonneg && U.some(u => u.length && lc(u) < 0n)) return null;
  if (cons.nonzero && U.some(u => !u.length)) return null;
  if (cons.distinct) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (!upTrim(U[i].map((x, q) => x - (U[j][q] || 0n)).concat((U[j].slice(U[i].length)).map(x => -x))).length) return null;
  let t0 = 0n, step = 1n, pr = null;
  if (cons.primitive) { // gcd(u_i(t), u_j(t)) divides Res(u_i, u_j); pick t0 with gcd 1 and step |Res|
    for (let i = 0; i < n && !pr; i++) for (let j = 0; j < n && !pr; j++) { if (i === j) continue; const r = upResultant(U[i], U[j]); if (!r) continue;
      for (let t = 0n; t < 60n; t++) if (bgcd(upEval(U[i], t), upEval(U[j], t)) === 1n) { pr = { i, j, R: babs(r), t0: t }; break; } }
    if (!pr) { // a constant +-1 coordinate makes every member primitive
      if (!U.some(u => u.length === 1 && babs(u[0]) === 1n)) return null; }
    else { t0 = pr.t0; step = pr.R; }
  }
  return { t0, step, primitive: pr };
}
function famMembers(U, t0, step, ks) { return ks.map(s => U.map(u => upEval(u, t0 + step * s))); }
// close a system under "solve for a variable": unit-linear, square of a polynomial, single-variable monomial = 0
function famClose(eqs, n, assign) {
  assign = assign.slice(); eqs = eqs.filter(e => e.size);
  const apply = (v, val) => { const sub = Array(n).fill(null); sub[v] = val; assign = assign.map(a => a ? fpSubst(a, n, sub) : a); assign[v] = val; eqs = eqs.map(e => fpSubst(e, n, sub)).filter(e => e.size); };
  for (let guard = 0; guard < 4 * n + 6; guard++) {
    if (eqs.some(e => fpIsConst(e))) return null;
    if (!eqs.length) return { assign, eqs };
    let done = false;
    for (let q = 0; q < eqs.length && !done; q++) { const E = eqs[q];
      if (E.size === 1) { const e = fpExp([...E.keys()][0]); const vs = e.map((x, i) => x ? i : -1).filter(i => i >= 0); if (vs.length) { apply(vs[0], fpConst(n, 0n)); done = true; break; } }
      for (const v of fpUsed(E, n)) { if (assign[v]) continue;
        let ok = true, c1 = 0n, c2 = 0n; const rest = new Map();
        for (const [k, val] of E) { const e = fpExp(k); if (!e[v]) { rest.set(k, val); continue; }
          if (e.every((x, i) => i === v || !x) && (e[v] === 1 || e[v] === 2)) { if (e[v] === 1) c1 += val; else c2 += val; continue; } ok = false; break; }
        if (!ok) continue;
        if (c1 && !c2 && (c1 === 1n || c1 === -1n)) { apply(v, fpScale(rest, -c1)); done = true; break; }
        if (c2 && !c1) { const S = fpScale(rest, -1n); let okd = true; for (const x of S.values()) if (x % c2) okd = false; if (!okd) continue;
          const G = fpSqrt(new Map([...S].map(([k, x]) => [k, x / c2])), n); if (G && G.size && !fpIsConst(G)) { apply(v, G); done = true; break; } }
      }
    }
    if (!done) return { assign, eqs };
  }
  return { assign, eqs };
}
// a single leftover equation c*v + R(free) = 0 with |c| > 1: take the free variables in a residue class mod c
function famCongruence(cl, n) {
  if (cl.eqs.length !== 1) return null; const E = cl.eqs[0];
  for (const v of fpUsed(E, n)) { if (cl.assign[v]) continue; let ok = true, c = 0n; const rest = new Map();
    for (const [k, val] of E) { const e = fpExp(k); if (!e[v]) { rest.set(k, val); continue; } if (e[v] === 1 && e.every((x, i) => i === v || !x)) { c += val; continue; } ok = false; break; }
    if (!ok || !c) continue; const C = babs(c); if (C > 60n) continue;
    const fr = fpUsed(rest, n).filter(i => i !== v); if (fr.length > 2) continue;
    const vals = Array(n).fill(0n);
    const tryR = (q) => { if (q === fr.length) return fpEval(rest, vals) % C === 0n; for (let r = 0n; r < C; r++) { vals[fr[q]] = r; if (tryR(q + 1)) return true; } return false; };
    if (!tryR(0)) continue;
    const sub = Array(n).fill(null); for (const i of fr) sub[i] = fpAff(n, i, C, vals[i]);
    const R2 = fpSubst(rest, n, sub); for (const x of R2.values()) if (x % c) return null;
    const val = new Map([...R2].map(([k, x]) => [k, -x / c]));
    const assign = cl.assign.map(a => a ? fpSubst(a, n, sub) : a); for (const i of fr) assign[i] = null; // free variables renamed in place: x_i -> C x_i + r
    assign[v] = val; return { assign, eqs: [], reparam: fr.map(i => ({ i, C, r: vals[i] })) };
  }
  return null;
}
function famFromClosure(P, cl, opts) { // eqs empty: free variables are parameters; restrict to a ray, check the constraints
  const n = P.vars.length; const free = [...Array(n).keys()].filter(i => !cl.assign[i] || (cl.param || []).includes(i));
  const coord = [...Array(n).keys()].map(i => cl.assign[i] || fpVar(n, i));
  if (!free.length) return null;
  const f0 = free[0], m = Math.min(free.length, 4);
  for (let mask = 0; mask < (1 << m); mask++) {
    const ray = Array(n).fill(null); free.forEach((i, k) => { const sg = k < m && (mask >> k) & 1 ? -1n : 1n; ray[i] = fpAff(n, f0, sg * BigInt(k + 1), BigInt(k) * 7n); });
    const U = coord.map(p => fpToUni(fpSubst(p, n, ray), f0));
    const exOK = (P.exclusions || []).every(ex => fpToUni(fpSubst(fpSubst(fpFromTerms(ex), n, cl.assign.map(a => a || null)), n, ray), f0).length);
    if (!exOK) continue;
    const ck = famCheckUni(P, U); if (!ck) continue;
    const mem = famMembers(U, ck.t0, ck.step, [1000000n, 1000001n, 1000002n]);
    if (!mem.every(v => verify(P, v.map(x => R(x))).ok)) continue;
    return { coord, free, ray: free.map((i, k) => ({ v: P.vars[i], a: String((k < m && (mask >> k) & 1 ? -1 : 1) * (k + 1)), b: String(k * 7) })), U: U.map(u => u.map(String)), t0: String(ck.t0), step: String(ck.step) };
  }
  return null;
}
// substitution candidates: x_j = k, x_j = a x_i + b
function famSubs(n, wide) {
  const out = [];
  for (let j = 0; j < n; j++) for (const k of [0n, 1n, -1n, 2n, -2n, 3n, -3n, 4n, 5n, 6n, -4n, -5n, -6n]) out.push({ j, k });
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) if (i !== j) for (const a of [1n, -1n, 2n, -2n]) for (const b of [0n, 1n, -1n, 2n, -2n, 3n, -3n]) out.push({ j, i, a, b });
  return out;
}
function famApplySub(eqs, assign, n, s) {
  if (assign[s.j] || (s.i !== undefined && assign[s.i])) return null;
  const val = s.i === undefined ? fpConst(n, s.k) : fpAff(n, s.i, s.a, s.b); const sub = Array(n).fill(null); sub[s.j] = val;
  const a2 = assign.map(a => a ? fpSubst(a, n, sub) : a); a2[s.j] = val; return { eqs: eqs.map(e => fpSubst(e, n, sub)), assign: a2 };
}
// Pell / binary quadratic leftovers: one equation of degree 2 in exactly two free variables
function famPell(P, cl, deadline) {
  const n = P.vars.length; if (cl.eqs.length !== 1) return null; const E = cl.eqs[0]; const us = fpUsed(E, n); if (us.length !== 2 || fpDeg(E) !== 2) return null;
  let [i, j] = us; { const sq = v => { const e = Array(n).fill(0); e[v] = 2; const c = E.get(fpKey(e)) || 0n; return c < 0n ? -c : c; }; if (sq(i) > sq(j)) [i, j] = [j, i]; } // the smaller square coefficient first: the solver's integrality step is then much cheaper
  const co = (a, b) => { const e = Array(n).fill(0); e[i] = a; e[j] = b; return E.get(fpKey(e)) || 0n; };
  const dat = { a: co(2, 0), b: co(1, 1), c: co(0, 2), d: co(1, 0), e: co(0, 1), f: co(0, 0) }; dat.D = dat.b * dat.b - 4n * dat.a * dat.c;
  if (dat.D < 0n || (dat.D > 0n && isSquare(dat.D))) return null;
  const res = solveBinQuad(dat, { deadline, X: varTex(P.vars[i]), Y: varTex(P.vars[j]) }); if (!res || res.timeout || !res.families || !res.families.length) return null;
  const others = [...Array(n).keys()].filter(q => q !== i && q !== j && !cl.assign[q]);
  const lift = (xy, extra) => { const x = Array(n).fill(0n); x[i] = xy[0]; x[j] = xy[1]; others.forEach((q, k) => { x[q] = extra + BigInt(k); }); return [...Array(n).keys()].map(q => cl.assign[q] ? fpEval(cl.assign[q], x) : x[q]); };
  for (const fm of res.families) { const orb = fm.type === 'orbit';
    for (const dir of [1, -1]) for (const extra of [0n, 1n, 5n, 1000n]) {
      const far = orb ? [25, 26, 27].map(k => dir * k) : [1000000n, 1000001n, 1000002n].map(k => BigInt(dir) * k);
      let vs; try { vs = far.map(k => lift(bqAt(res, fm, k), extra)); } catch (e) { continue; } if (!vs.every(v => verify(P, v.map(x => R(x))).ok)) continue;
      const smp = []; for (let k = 0; k <= 30 && smp.length < 7; k++) { try { const v = lift(bqAt(res, fm, orb ? dir * k : BigInt(dir * k)), extra); if (verify(P, v.map(x => R(x))).ok && !smp.some(w => w.join() === v.join())) smp.push(v); } catch (e) { /* skip */ } }
      return { pell: { orbit: orb, tex: fm.tex || '', i, j, dat: Object.fromEntries(Object.entries(dat).map(([k, v]) => [k, String(v)])), unit: orb && res.EL ? res.EL.map(String) : null, seed: bqAt(res, fm, orb ? 0 : 0n).map(String), dir, extra: String(extra), others }, sample: smp.map(v => v.map(String)), coord: [...Array(n).keys()].map(q => cl.assign[q] || null) };
    }
  }
  return null;
}
// scaling: all monomials of equal weighted degree -> x_i -> l^{w_i} x_i
function famScale(P, seeds) {
  if (P.eqs.length !== 1 || (P.constraints || {}).primitive) return null; const n = P.vars.length; const ts = P.eqs[0].terms; if (ts.length < 2 || n > 6) return null;
  let W = null; const w = Array(n).fill(1);
  const rec = q => { if (W) return; if (q === n) { const d0 = ts[0].e.reduce((s, e, i) => s + e * w[i], 0); if (ts.every(t => t.e.reduce((s, e, i) => s + e * w[i], 0) === d0) && d0 > 0) W = w.slice(); return; } for (let x = 1; x <= 30; x++) { w[q] = x; rec(q + 1); } };
  const maxW = Math.max(2, Math.min(30, Math.floor(Math.pow(3e6, 1 / n))));
  const rec2 = q => { if (W) return; if (q === n) { const d0 = ts[0].e.reduce((s, e, i) => s + e * w[i], 0); if (ts.every(t => t.e.reduce((s, e, i) => s + e * w[i], 0) === d0) && d0 > 0) W = w.slice(); return; } for (let x = 1; x <= maxW; x++) { w[q] = x; rec2(q + 1); } };
  rec2(0); if (!W) return null;
  for (const s of seeds) { const sv = s.map(BigInt); if (sv.every(x => !x)) continue; const U = sv.map((x, i) => { const c = Array(W[i] + 1).fill(0n); c[W[i]] = x; return upTrim(c); });
    const ck = famCheckUni(P, U); if (!ck) continue; const mem = famMembers(U, 0n, 1n, [2n, 3n, 1000001n]); if (!mem.every(v => verify(P, v.map(x => R(x))).ok)) continue;
    return { scale: { w: W, seed: s.map(String) }, U: U.map(u => u.map(String)), t0: '0', step: '1' }; }
  return null;
}
// x^2 + d y^2 = z^k: (t + sqrt(-d))^k
function famNormPower(P) {
  if (P.eqs.length !== 1 || P.vars.length !== 3) return null; const ts = P.eqs[0].terms; if (ts.length !== 3) return null; const n = 3;
  for (let zi = 0; zi < 3; zi++) { const zt = ts.find(t => t.e[zi]); if (!zt || zt.e.some((x, q) => q !== zi && x)) continue; const k = zt.e[zi]; if (k < 2 || k > 9) continue;
    const rest = ts.filter(t => t !== zt); const sq = rest.map(t => t.e.findIndex(x => x === 2)); if (rest.some((t, q) => sq[q] < 0 || t.e.some((x, r) => r !== sq[q] && x) || sq[q] === zi) || sq[0] === sq[1]) continue;
    const s = -zt.c; const [A, Bq] = rest.map(t => t.c); // A x^2 + B y^2 = s z^k
    for (const [xi, yi, a, d] of [[sq[0], sq[1], A, Bq], [sq[1], sq[0], Bq, A]]) { if (a !== s || d % a) continue; const dd = d / a; if (dd <= 0n) continue; // x^2 + dd y^2 = z^k
      let re = [1n], im = [0n]; // (t + sqrt(-dd))^k as re(t) + im(t) sqrt(-dd)
      for (let q = 0; q < k; q++) { const nr = [], ni = []; for (let j = 0; j < re.length; j++) { nr[j + 1] = (nr[j + 1] || 0n) + re[j]; ni[j] = (ni[j] || 0n) + re[j]; ni[j + 1] = (ni[j + 1] || 0n) + im[j]; nr[j] = (nr[j] || 0n) - dd * im[j]; } re = nr.map(x => x || 0n); im = ni.map(x => x || 0n); }
      const U = Array(3); U[xi] = upTrim(re); U[yi] = upTrim(im); U[zi] = [dd, 0n, 1n];
      for (const sg of [[1n, 1n], [-1n, 1n], [1n, -1n], [-1n, -1n]]) { const V = U.map((u, q) => q === xi ? u.map(x => x * sg[0]) : q === yi ? u.map(x => x * sg[1]) : u);
        const ck = famCheckUni(P, V); if (!ck) continue; const mem = famMembers(V, ck.t0, ck.step, [1000000n, 1000001n]); if (!mem.every(v => verify(P, v.map(x => R(x))).ok)) continue;
        return { norm: { d: String(dd), k, xi, yi, zi }, U: V.map(u => u.map(String)), t0: String(ck.t0), step: String(ck.step) }; }
    }
  }
  return null;
}
// a nonsingular quadratic form in >= 3 variables with a zero: infinitely many (rational points are dense near a smooth one)
function famQuadric(P, seeds) {
  if (P.eqs.length !== 1 || P.domain !== 'Z') return null; const n = P.vars.length; if (n < 3) return null; const ts = P.eqs[0].terms;
  if (!ts.every(t => t.e.reduce((a, b) => a + b, 0) === 2)) return null;
  const M = [...Array(n)].map(() => Array(n).fill(0n)); for (const t of ts) { const v = t.e.map((x, i) => x ? i : -1).filter(i => i >= 0); if (v.length === 1) M[v[0]][v[0]] += 2n * t.c; else { M[v[0]][v[1]] += t.c; M[v[1]][v[0]] += t.c; } }
  const det = (() => { const A = M.map(r => r.slice()); let sign = 1n, prev = 1n; for (let p = 0; p < n - 1; p++) { if (!A[p][p]) { const s = A.findIndex((r, i) => i > p && r[p]); if (s < 0) return 0n; [A[p], A[s]] = [A[s], A[p]]; sign = -sign; } for (let i = p + 1; i < n; i++) { for (let j = p + 1; j < n; j++) A[i][j] = (A[i][j] * A[p][p] - A[i][p] * A[p][j]) / prev; A[i][p] = 0n; } prev = A[p][p]; } return sign * A[n - 1][n - 1]; })();
  if (!det) return null; const cons = P.constraints || {};
  for (const s of seeds) { const v = s.map(BigInt); if (v.every(x => !x)) continue; if (!verify(P, v.map(x => R(x))).ok) continue;
    if ((cons.positive || cons.nonneg) && v.some(x => x <= 0n)) continue; if (cons.nonzero && v.some(x => !x)) continue;
    const g = v.reduce((a, b) => bgcd(a, b), 0n); const pv = v.map(x => x / g);
    // smooth: the gradient M v is not zero (det != 0 and v != 0)
    return { quadric: { det: String(det), seed: pv.map(String) } };
  }
  return null;
}
// N(x + y t + z t^2) = x^3 + m y^3 + m^2 z^3 - 3m xyz (t^3 = m, m not a cube) = c: multiplying by a unit of norm 1 maps solutions to solutions
function famCubicNorm(P, seeds) {
  if (P.eqs.length !== 1 || P.vars.length !== 3) return null; const n = 3; const E = fpFromTerms(P.eqs[0].terms);
  const g = e => E.get(fpKey(e)) || 0n; const c3 = g([3, 0, 0]); if (c3 !== 1n && c3 !== -1n) return null; const sg = c3;
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]]) {
    const e = (a, b, c) => { const v = [0, 0, 0]; v[i] = a; v[j] = b; v[k] = c; return v; };
    if (g(e(3, 0, 0)) !== sg) continue; const m = g(e(0, 3, 0)) * sg; if (!m || g(e(0, 0, 3)) * sg !== m * m || g(e(1, 1, 1)) * sg !== -3n * m) continue;
    if (E.size !== 5 || !fpIsConst(new Map([...E].filter(([kk]) => ![e(3, 0, 0), e(0, 3, 0), e(0, 0, 3), e(1, 1, 1)].some(v => fpKey(v) === kk))))) continue;
    const r = iroot(m < 0n ? -m : m, 3); if (r * r * r === (m < 0n ? -m : m)) continue; // m a cube: the form factors
    const N = (a, b, c) => a ** 3n + m * b ** 3n + m * m * c ** 3n - 3n * m * a * b * c;
    let unit = null; for (let a = -6n; a <= 6n && !unit; a++) for (let b = -6n; b <= 6n && !unit; b++) for (let c = -6n; c <= 6n && !unit; c++) if ((b || c) && N(a, b, c) === 1n) unit = [a, b, c];
    if (!unit) continue;
    const mul = ([a, b, c], [d, f, h]) => [a * d + m * (b * h + c * f), a * f + b * d + m * c * h, a * h + b * f + c * d];
    const toV = ([a, b, c]) => { const v = [0n, 0n, 0n]; v[i] = a; v[j] = b; v[k] = c; return v; };
    for (const s of seeds) { const sv = s.map(BigInt); const q = [sv[i], sv[j], sv[k]]; if (!verify(P, sv.map(x => R(x))).ok) continue;
      const out = []; let cur = q; for (let t = 0; t < 8; t++) { out.push(toV(cur).map(String)); cur = mul(cur, unit); }
      if (!out.every(v => verify(P, v.map(x => R(BigInt(x)))).ok)) continue;
      if (new Set(out.map(v => v.join())).size < out.length) continue;
      return { cnorm: { m: String(m), order: [i, j, k], unit: unit.map(String), seed: s.map(String) }, sample: out };
    }
  }
  return null;
}
// x^2 + y^2 = F(z): put z = g(s) so that every factor of F(g(s)) is a polynomial sum of two squares, then multiply (Brahmagupta–Fibonacci)
function famTwoSq(P) {
  if (P.eqs.length !== 1 || P.vars.length !== 3) return null; const n = 3; const E = fpFromTerms(P.eqs[0].terms);
  const ex = v => { const e = [0, 0, 0]; v.forEach(([i, d]) => { e[i] = d; }); return fpKey(e); };
  for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) {
    const c = E.get(ex([[i, 2]])); if (c !== 1n && c !== -1n || E.get(ex([[j, 2]])) !== c) continue;
    const F = new Map(); let ok = true; for (const [kk, v] of E) { if (kk === ex([[i, 2]]) || kk === ex([[j, 2]])) continue; const e = fpExp(kk); if (e[i] || e[j]) { ok = false; break; } F.set(kk, -v * c); }
    if (!ok || !F.size || fpIsConst(F)) continue;
    const Fu = fpToUni(F, k); let a = 0; while (a < Fu.length && !Fu[a]) a++; const Qu = Fu.slice(a);
    const uni = u => { const m = new Map(); u.forEach((x, d) => { if (x) { const e = [0, 0, 0]; e[k] = d; m.set(fpKey(e), x); } }); return m; };
    const rep = f => { for (let b = 0n; b <= 6n; b++) { const r = fpAdd(f, fpConst(n, -b * b)); if (!r.size) return [fpConst(n, 0n), fpConst(n, b)]; const A = fpSqrt(r, n); if (A && A.size) return [A, fpConst(n, b)]; } return null; };
    const gauss = ([A, B], [C, D]) => [fpAdd(fpMul(A, C), fpMul(B, D), -1n), fpAdd(fpMul(A, D), fpMul(B, C))];
    for (const [gname, g] of [['s', fpVar(n, k)], ['s^2+1', fpAdd(fpMul(fpVar(n, k), fpVar(n, k)), fpConst(n, 1n))], ['s^2+4', fpAdd(fpMul(fpVar(n, k), fpVar(n, k)), fpConst(n, 4n))]]) {
      const sub = [null, null, null]; sub[k] = g; const Q = fpSubst(uni(Qu), n, sub);
      const rq = rep(Q); if (!rq) continue; let cur = rq;
      if (a) { const rg = rep(g); if (!rg) continue; for (let q = 0; q < a; q++) cur = gauss(cur, rg); }
      const assign = [null, null, null]; assign[i] = cur[0]; assign[j] = cur[1]; assign[k] = g;
      const chk = fpAdd(fpAdd(fpMul(cur[0], cur[0]), fpMul(cur[1], cur[1])), fpSubst(F, n, sub), -1n); if (chk.size) continue;
      return { assign, eqs: [], param: [k], twosq: { x: P.vars[i], y: P.vars[j], z: P.vars[k], g: gname, a } };
    }
  }
  return null;
}
// A v^2 + w^2 G(w) = 0: with v = u w the equation becomes A u^2 + G(w) = 0 (a Pell equation when G is quadratic)
function famDivide(P, cl) {
  const n = P.vars.length; if (cl.eqs.length !== 1) return null; const E = cl.eqs[0]; const us = fpUsed(E, n); if (us.length !== 2) return null;
  for (const [v, w] of [[us[0], us[1]], [us[1], us[0]]]) { if (cl.assign[v] || cl.assign[w]) continue;
    let A = 0n, ok = true, hi = false; const G = new Map();
    for (const [kk, c] of E) { const e = fpExp(kk); if (e[v]) { if (e[v] === 2 && !e[w]) { A += c; continue; } ok = false; break; }
      if (e[w] < 2) { ok = false; break; } if (e[w] > 2) hi = true; const e2 = e.slice(); e2[w] -= 2; G.set(fpKey(e2), c); }
    if (!ok || !A || !hi) continue;
    const E2 = fpAdd(G, new Map([[fpKey(Array(n).fill(0).map((x, q) => q === v ? 2 : 0)), A]]));
    const sub = Array(n).fill(null); sub[v] = fpMul(fpVar(n, v), fpVar(n, w)); const assign = cl.assign.map(a => a ? fpSubst(a, n, sub) : a); assign[v] = sub[v];
    return { assign, eqs: [E2], divide: { v, w } };
  }
  return null;
}
// A v^2 + B w^3 + C w^2 = 0 with B = +-1: a nodal cubic, v = s w, w = -(A s^2 + C)/B
function famNodal(P, cl) {
  const n = P.vars.length; if (cl.eqs.length !== 1) return null; const E = cl.eqs[0]; const us = fpUsed(E, n); if (us.length !== 2) return null;
  for (const [v, w] of [[us[0], us[1]], [us[1], us[0]]]) { if (cl.assign[v] || cl.assign[w]) continue;
    const g = (a, b) => { const e = Array(n).fill(0); e[v] = a; e[w] = b; return E.get(fpKey(e)) || 0n; };
    const A = g(2, 0), B = g(0, 3), C = g(0, 2); if (!A || (B !== 1n && B !== -1n) || E.size !== (C ? 3 : 2)) continue;
    const W = fpAdd(fpScale(new Map([[fpKey(Array(n).fill(0).map((x, q) => q === v ? 2 : 0)), A]]), -B), fpConst(n, -B * C)); // -(A s^2 + C)/B with s in v's slot
    const assign = cl.assign.slice(); const sub = Array(n).fill(null); sub[w] = W; sub[v] = fpMul(fpVar(n, v), W); for (let q = 0; q < n; q++) if (assign[q]) assign[q] = fpSubst(assign[q], n, sub);
    assign[w] = W; assign[v] = sub[v]; return { assign, eqs: [], param: [v], nodal: { v: P.vars[v], w: P.vars[w] } };
  }
  return null;
}
// E / (x_i - r) for a polynomial r free of x_i (exact division assumed: E vanishes at x_i = r): synthetic division in x_i
function fpDivLin(E, n, i, r) {
  const cs = []; for (const [k, v] of E) { const e = fpExp(k); const d = e[i]; e[i] = 0; cs[d] = fpAdd(cs[d] || new Map(), new Map([[fpKey(e), v]])); }
  const m = cs.length - 1; if (m < 1) return null; let b = cs[m] || new Map(); const xi = Array(n).fill(0); xi[i] = 1;
  let Q = fpMul(b, new Map([[fpKey(xi.map((x, q) => q === i ? m - 1 : 0)), 1n]]));
  for (let k = m - 1; k >= 1; k--) { b = fpAdd(cs[k] || new Map(), fpMul(r, b)); Q = fpAdd(Q, fpMul(b, new Map([[fpKey(xi.map((x, q) => q === i ? k - 1 : 0)), 1n]]))); }
  return Q;
}
// one leftover equation with a linear factor x_i - a x_j (or x_i): continue with the other factor
/* E = a (G^2 + b G + c) with G a polynomial of degree >= 1 (approximate square root): E = 0 splits into G = r for the
   rational roots r of t^2 + b t + c. Returns [{G, r: [num, den]}] branch polynomials den*G - num, or null. */
function fpQuadraticIn(E, n) {
  if (E.size < 2) return null; const d = fpDeg(E); if (d < 2 || d % 2) return null;
  const cmp = (a, b) => { const ea = fpExp(a), eb = fpExp(b); const da = ea.reduce((p, q) => p + q, 0), db = eb.reduce((p, q) => p + q, 0); if (da !== db) return db - da; for (let i = 0; i < n; i++) if (ea[i] !== eb[i]) return eb[i] - ea[i]; return 0; };
  const lead = A => [...A.keys()].sort(cmp)[0]; const degK = k => fpExp(k).reduce((p, q) => p + q, 0);
  let g = 0n; for (const v of E.values()) g = bgcd(g, v < 0n ? -v : v); const k0 = lead(E); if (E.get(k0) < 0n) g = -g;
  const S = fpScale(E, 1n); for (const [k, v] of S) S.set(k, v / g);
  const e0 = fpExp(k0), c0 = S.get(k0); if (e0.some(x => x % 2) || !isSquare(c0)) return null;
  const dG = d / 2; const gl = new Map([[fpKey(e0.map(x => x / 2)), isqrt(c0)]]);
  let G = gl, rem = fpAdd(S, fpMul(G, G), -1n); const two = fpScale(gl, 2n), [kL] = [...two.keys()], eL = fpExp(kL), cL = two.get(kL);
  for (let it = 0; it < 400 && rem.size; it++) {
    const kr = lead(rem); if (degK(kr) <= dG) break;
    const er = fpExp(kr), cr = rem.get(kr); if (er.some((x, i) => x < eL[i]) || cr % cL) return null;
    const q = new Map([[fpKey(er.map((x, i) => x - eL[i])), cr / cL]]);
    G = fpAdd(G, q); rem = fpAdd(S, fpMul(G, G), -1n);
  }
  if (rem.size && degK(lead(rem)) > dG) return null;
  // rem = b G + c
  const cG = G.get(lead(G)); const bnum = rem.get(lead(G)) || 0n;
  // b = bnum / cG must make rem - b G constant
  const R2 = fpAdd(fpScale(rem, cG), fpScale(G, bnum), -1n); if (!fpIsConst(R2)) return null;
  const cnum = R2.size ? [...R2.values()][0] : 0n; // cG * c
  // t^2 + (bnum/cG) t + cnum/cG = 0  <=>  cG t^2 + bnum t + cnum = 0
  const roots = uRatRoots([cnum, bnum, cG]); if (!roots) return null;
  if (fpIsConst(G)) return null;
  return { G, roots: roots.map(r => [r.n, r.d]) };
}
function famLinFactor(cl, n) {
  if (cl.eqs.length !== 1) return []; const E = cl.eqs[0]; if (fpDeg(E) < 2) return []; const us = fpUsed(E, n); const out = [];
  for (const i of us) for (const j of [-1, ...us]) { if (j === i) continue;
    for (const a of j < 0 ? [0n] : [1n, -1n, 2n, -2n]) { const r = j < 0 ? new Map() : fpVar(n, j, a); const sub = Array(n).fill(null); sub[i] = r;
      if (fpSubst(E, n, sub).size) continue; const Q = fpDivLin(E, n, i, r); if (Q && Q.size && !fpIsConst(Q)) out.push(Q); } }
  return out;
}
/* diagonal cubic a(x_i^3 + x_j^3) + a_k x_k^3 [+ a_l x_l^3] + N0 = 0: with x_i + x_j = b (even) the pair is
   3ab (x_i - b/2)^2 + a b^3/4; if a b^3/4 + a_l c^3 + N0 = 0 for a constant x_l = c, what is left is the cuspidal
   cubic 3ab U^2 + a_k x_k^3 = 0, parametrized by U = alpha beta^2 t^3, x_k = -alpha beta t^2 (alpha = 3ab, beta = a_k). */
function famCuspCubes(P) {
  if (P.eqs.length !== 1) return null; const n = P.vars.length; if (n !== 3 && n !== 4) return null;
  const ts = P.eqs[0].terms; let N0 = 0n; const a = Array(n).fill(0n);
  for (const t of ts) { const d = t.e.reduce((x, y) => x + y, 0); if (d === 0) { N0 += t.c; continue; } const i = t.e.findIndex(Boolean); if (t.e[i] !== 3 || d !== 3) return null; a[i] += t.c; }
  if (a.some(c => !c) || !N0) return null;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) { if (a[i] !== a[j]) continue; const rest = [...Array(n).keys()].filter(q => q !== i && q !== j);
    for (const k of rest) { const l = rest.find(q => q !== k);
      for (let b = -60n; b <= 60n; b += 2n) { if (!b) continue; const pairC = a[i] * b * b * b / 4n;
        const cs = l === undefined ? [null] : Array.from({ length: 81 }, (_, q) => BigInt(q - 40));
        for (const c of cs) { if (pairC + (c === null ? 0n : a[l] * c * c * c) + N0 !== 0n) continue;
          const al = 3n * a[i] * b, be = a[k]; const U = al * be * be, Z = -al * be; // x_i = b/2 + U t^3, x_k = Z t^2
          const at = t => { const v = Array(n).fill(0n); v[i] = b / 2n + U * t ** 3n; v[j] = b / 2n - U * t ** 3n; v[k] = Z * t * t; if (l !== undefined) v[l] = c; return v; };
          const okAll = [1n, 2n, 3n, -1n].every(t => evalTermsInt(ts, at(t)) === 0n);
          if (!okAll) continue;
          const sample = []; for (const t of [1n, -1n, 2n, -2n, 3n, 4n, 5n, 6n]) { const v = at(t); if (verify(P, v.map(q => R(q))).ok) sample.push(v.map(String)); }
          if (sample.length < 3) continue;
          const coord = Array(n).fill(null); coord[i] = [String(b / 2n), String(U), 3]; coord[j] = [String(b / 2n), String(-U), 3]; coord[k] = ['0', String(Z), 2]; if (l !== undefined) coord[l] = [String(c), '0', 0];
          return { method: 'cusp', cusp: { i, j, k, l: l === undefined ? null : l, b: String(b), c: c === null ? null : String(c), alpha: String(al), beta: String(be) }, coord, sample };
        } } } }
  return null;
}
function familyFinder(P, opts = {}) {
  if (!P || !P.ok || P.domain !== 'Z' || P.expo) return null; const n = P.vars.length; if (n < 2 || n > 6) return null;
  const deadline = Date.now() + (opts.timeMs || 4000); const seeds = (opts.seeds || []).slice(0, 60);
  // scaling: lead with the least degenerate seed (most distinct absolute values, no zero, then smallest), so that the
  // family shown is not the diagonal one when a better one is at hand
  const nontriv = s => { const a = s.map(x => { const v = BigInt(x); return v < 0n ? -v : v; }); return [-new Set(a.map(String)).size, a.some(v => !v) ? 1 : 0, Number(a.reduce((m, v) => v > m ? v : m, 0n))]; };
  const byNontriv = (opts.pref || []).concat(seeds).map(s => [nontriv(s), s]).sort((x, y) => x[0][0] - y[0][0] || x[0][1] - y[0][1] || x[0][2] - y[0][2]).map(x => x[1]);
  const sc = famScale(P, byNontriv); if (sc) return Object.assign({ method: 'scale' }, sc);
  const cu = famCuspCubes(P); if (cu) return cu;
  const np = famNormPower(P); if (np) return Object.assign({ method: 'norm' }, np);
  const qd0 = famQuadric(P, seeds); if (qd0) return Object.assign({ method: 'quadric' }, qd0);
  const cn = famCubicNorm(P, seeds); if (cn) return Object.assign({ method: 'cnorm' }, cn);
  const ts = famTwoSq(P); if (ts) { const f = famFromClosure(P, ts, opts); if (f) return Object.assign({ method: 'affine', depth: 0, twosq: ts.twosq }, f); }
  const eqs0 = P.eqs.map(e => fpFromTerms(e.terms)); const as0 = Array(n).fill(null);
  const tryCl = (cl, depth) => { if (!cl) return null;
    if (!cl.eqs.length) { const f = famFromClosure(P, cl, opts); if (f) return Object.assign({ method: 'affine', depth }, f); }
    const cg = famCongruence(cl, n); if (cg) { const f = famFromClosure(P, cg, opts); if (f) return Object.assign({ method: 'affine', depth, reparam: cg.reparam.map(r => ({ v: P.vars[r.i], C: String(r.C), r: String(r.r) })) }, f); }
    const pl = famPell(P, cl, Math.min(deadline, Date.now() + 400)); if (pl) return Object.assign({ method: 'pell', depth }, pl);
    const nd = famNodal(P, cl); if (nd) { const f = famFromClosure(P, nd, opts); if (f) return Object.assign({ method: 'affine', depth, nodal: nd.nodal }, f); }
    if (depth < 3 && !cl.lf) for (const Q of famLinFactor(cl, n).slice(0, 4)) { const c2 = famClose([Q], n, cl.assign); if (c2) { c2.lf = true; const h = tryCl(c2, depth); if (h) return Object.assign(h, { factored: true }); } }
    const dv = famDivide(P, cl); if (dv) { const pd = famPell(P, dv, Math.min(deadline, Date.now() + 400)); if (pd) return Object.assign({ method: 'pell', depth, divide: dv.divide }, pd); }
    return null; };
  let hit = tryCl(famClose(eqs0, n, as0), 0); if (hit) return hit;
  if (eqs0.length === 1) { const qi = fpQuadraticIn(eqs0[0], n); // E = a(G - r1)(G - r2): try each branch G = r
    if (qi) for (const [rn, rd] of qi.roots) { const B = fpAdd(fpScale(qi.G, rd), fpConst(n, rn), -1n); const h = tryCl(famClose([B], n, as0), 0);
      if (h) return Object.assign(h, { branch: { G: fpToTerms(qi.G), r: rd === 1n ? String(rn) : rn + '/' + rd } }); } }
  const subs = famSubs(n);
  for (const s1 of subs) { if (Date.now() > deadline) break; const a1 = famApplySub(eqs0, as0, n, s1); if (!a1) continue; const c1 = famClose(a1.eqs, n, a1.assign); hit = tryCl(c1, 1); if (hit) return Object.assign(hit, { subs: [s1] }); }
  { // x_i^d + x_j^d with equal coefficients (d odd): x_j = b - x_i lowers the degree; two such pairs can leave a Pell equation
    const E0 = eqs0.length === 1 ? eqs0[0] : null; const dmax = E0 ? fpDeg(E0) : 0;
    if (E0 && dmax === 3) { const pc = i => { const e = Array(n).fill(0); e[i] = 3; return E0.get(fpKey(e)) || 0n; }; const pairs = [];
      for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (pc(i) && pc(i) === pc(j)) pairs.push([i, j]);
      for (let p = 0; p < pairs.length; p++) for (let q = p + 1; q < pairs.length; q++) { const [i, j] = pairs[p], [k, l] = pairs[q]; if (new Set([i, j, k, l]).size < 4) continue;
        for (let b1 = -20n; b1 <= 20n; b1++) for (let b2 = -20n; b2 <= 20n; b2++) { if (Date.now() > deadline + 3000) break; const sub = Array(n).fill(null); sub[j] = fpAff(n, i, -1n, b1); sub[l] = fpAff(n, k, -1n, b2);
          const as = as0.slice(); as[j] = sub[j]; as[l] = sub[l]; const cl = famClose([fpSubst(E0, n, sub)], n, as); if (!cl || cl.eqs.length !== 1 || fpDeg(cl.eqs[0]) !== 2) continue;
          const pl = famPell(P, cl, Date.now() + 150); if (pl) return Object.assign({ method: 'pell', depth: 2, subs: [{ j, i, a: -1n, b: b1 }, { j: l, i: k, a: -1n, b: b2 }] }, pl); } } }
  }
  for (const s1 of subs) { if (Date.now() > deadline) break; const a1 = famApplySub(eqs0, as0, n, s1); if (!a1) continue;
    for (const s2 of subs) { if (Date.now() > deadline) break; if (s2.j === s1.j) continue; const a2 = famApplySub(a1.eqs, a1.assign, n, s2); if (!a2) continue; hit = tryCl(famClose(a2.eqs, n, a2.assign), 2); if (hit) return Object.assign(hit, { subs: [s1, s2] }); } }
  const qd = famQuadric(P, seeds); if (qd) return Object.assign({ method: 'quadric' }, qd);
  // Pell slices: fix one variable at more values than the substitutions above try (|k| up to 60), keeping those that leave
  // a binary quadratic with positive nonsquare discriminant. A slice with a solution proves infinitely many; a slice
  // without one says nothing about the others.
  if (eqs0.length === 1 && n === 3) { const end = deadline + 2500;
    for (let a = 1n; a <= 60n && Date.now() < end; a++) for (const k of [a, -a]) for (let j = 0; j < n && Date.now() < end; j++) {
      const s1 = { j, k }; const a1 = famApplySub(eqs0, as0, n, s1); if (!a1) continue; const cl = famClose(a1.eqs, n, a1.assign); if (!cl || cl.eqs.length !== 1 || fpDeg(cl.eqs[0]) !== 2 || fpUsed(cl.eqs[0], n).length !== 2) continue;
      const pl = famPell(P, cl, Math.min(end, Date.now() + 1200)); if (pl) return Object.assign({ method: 'pell', depth: 1, subs: [s1], slice: true }, pl); } }
  return null;
}
// equations with variable exponents: families by scaling with the base, or by a substitution that leaves an identity,
// a variable solved for, or a polynomial equation with a family
function xSubstTerms(X, j, how) { // how: {i} (x_j := x_i) or {k} (x_j := k); returns merged terms or null when unsupported
  const out = new Map();
  for (const t of X.terms) {
    let c = t.c; const p = t.p.slice(); const f = [];
    if (how.i !== undefined) { p[how.i] += p[j]; p[j] = 0; }
    else { if (p[j]) c *= how.k ** BigInt(p[j]); p[j] = 0; }
    for (const g0 of t.f) { const g = Object.assign({}, g0);
      if (how.i !== undefined) { if (g.v === j) g.v = how.i; if (g.n === j) g.n = how.i; f.push(g); continue; }
      if (g.n === j) { const e = how.k * BigInt(g.m); if (e < 0n) return null;
        if (g.fact) { let F = 1n; for (let q = 2n; q <= how.k; q++) F *= q; c *= F ** BigInt(g.m); continue; }
        if (g.v !== undefined) { if (g.v === j) { c *= how.k ** e; continue; } p[g.v] += Number(e); continue; }
        c *= g.b ** e; continue; }
      if (g.v === j) { if (how.k === 1n) continue; if (how.k === 0n) return null; delete g.v; g.b = how.k; }
      if (g.b === 1n) continue; f.push(g); }
    if (!c) continue;
    const key = p.join(',') + '|' + f.map(g => (g.fact ? 'F' : g.v !== undefined ? 'v' + g.v : 'b' + g.b) + '^' + g.n + '*' + g.m).sort().join(';');
    const prev = out.get(key); if (prev) { prev.c += c; if (!prev.c) out.delete(key); } else out.set(key, { c, p, f });
  }
  return [...out.values()];
}
function xFamily(X, opts = {}) {
  const n = X.vars.length, cons = X.constraints || {}; const seeds = (opts.seeds || []).map(s => s.map(v => BigInt(v)));
  const okv = v => { try { return xVerify(X, v).ok; } catch (e) { return false; } };
  // (1) c * b^(m z) + (weighted-homogeneous polynomial) = 0: x_i -> b^(m w_i s) x_i, z -> z + d s
  const ex = X.terms.filter(t => t.f.length);
  if (!cons.primitive && ex.length === 1 && ex[0].f.length >= 1 && ex[0].p.every(x => !x) && ex[0].f.every(g => g.b !== undefined && !g.fact && g.b > 1n && g.n === ex[0].f[0].n)) {
    const z = ex[0].f[0].n, m = 1, b = ex[0].f.reduce((a, g) => a * g.b ** BigInt(g.m), 1n); const poly = X.terms.filter(t => !t.f.length);
    if (poly.length && poly.every(t => !t.p[z])) { const vs = [...Array(n).keys()].filter(i => i !== z); let W = null; const w = Array(n).fill(0);
      const rec = q => { if (W) return; if (q === vs.length) { const d0 = poly[0].p.reduce((s, e, i) => s + e * w[i], 0); if (d0 > 0 && poly.every(t => t.p.reduce((s, e, i) => s + e * w[i], 0) === d0)) W = { w: w.slice(), d: d0 }; return; } for (let x = 1; x <= 12; x++) { w[vs[q]] = x; rec(q + 1); } };
      if (Math.pow(12, vs.length) < 3e6) rec(0);
      if (W) for (const s0 of seeds) { if (!okv(s0)) continue; if (vs.every(i => !s0[i])) continue;
        const at = s => s0.map((x, i) => i === z ? x + BigInt(W.d) * s : x * b ** (BigInt(m * W.w[i]) * s));
        if (![1n, 2n, 3n].every(s => okv(at(s)))) continue;
        return { kind: 'scale', z, b: String(b), m, w: W.w, d: W.d, seed: s0.map(String), sample: [0n, 1n, 2n].map(s => at(s).map(String)) };
      }
    }
  }
  // (2) substitutions x_j := x_i or x_j := k
  const subs = []; for (let j = 0; j < n; j++) { for (let i = 0; i < n; i++) if (i !== j) subs.push({ j, i }); for (const k of [1n, 0n, 2n, 3n]) subs.push({ j, k }); }
  for (const s of subs) {
    if (s.i !== undefined && cons.distinct) continue; if (s.k !== undefined && ((cons.positive && s.k <= 0n) || (cons.nonzero && !s.k))) continue;
    const ts = xSubstTerms(X, s.j, s); if (!ts) continue;
    const rest = [...Array(n).keys()].filter(q => q !== s.j);
    const full = vals => { const v = Array(n).fill(0n); rest.forEach((q, k) => { v[q] = vals[k]; }); v[s.j] = s.i !== undefined ? v[s.i] : s.k; return v; };
    const sample = (gen) => { const out = []; for (let t = 2n; t <= 12n && out.length < 6; t++) { const v = gen(t); if (v && okv(v)) out.push(v.map(String)); } return out; };
    if (!ts.length && !rest.length) continue; // one variable: a single solution, not a family
    if (!ts.length) { // identity: every value of the other variables
      const gen = t => full(rest.map((q, k) => t + BigInt(k))); if (![5n, 6n, 7n].every(t => okv(gen(t)))) continue;
      return { kind: 'identity', sub: { v: X.vars[s.j], to: s.i !== undefined ? X.vars[s.i] : String(s.k) }, sample: sample(gen) }; }
    // a variable that occurs once, to the first power with coefficient +-1 and nowhere in an exponent or base: solve for it
    for (const v of rest) { const tv = ts.filter(t => t.p[v] || t.f.some(g => g.v === v || g.n === v)); if (tv.length !== 1) continue; const t1 = tv[0];
      if (t1.p[v] !== 1 || t1.f.length || t1.p.some((x, q) => q !== v && x) || babs(t1.c) !== 1n) continue;
      const others = rest.filter(q => q !== v);
      const gen = t => { const v0 = Array(n).fill(0n); others.forEach((q, k) => { v0[q] = t + BigInt(k); }); v0[s.j] = s.i !== undefined ? v0[s.i] : s.k; v0[v] = 0n;
        let r = 0n; try { r = ts.filter(u => u !== t1).reduce((a, u) => a + xTermVal(u, v0), 0n); } catch (e) { return null; } v0[v] = -r * t1.c; return v0; };
      if (!others.length || ![5n, 6n, 7n].every(t => { const g = gen(t); return g && okv(g); })) continue;
      return { kind: 'solve', sub: { v: X.vars[s.j], to: s.i !== undefined ? X.vars[s.i] : String(s.k) }, solved: X.vars[v], sample: sample(gen) }; }
    // no exponential left: a polynomial equation; look for a family there (with x_j fixed by a second equation)
    if (ts.every(t => !t.f.length) && typeof familyFinder === 'function') {
      const P = { ok: true, domain: 'Z', vars: X.vars.slice(), constraints: Object.assign({}, cons), exclusions: [],
        eqs: [{ terms: ts.map(t => ({ c: t.c, e: t.p.slice() })) }, { terms: s.i !== undefined ? [{ c: 1n, e: X.vars.map((_, q) => q === s.j ? 1 : 0) }, { c: -1n, e: X.vars.map((_, q) => q === s.i ? 1 : 0) }] : [{ c: 1n, e: X.vars.map((_, q) => q === s.j ? 1 : 0) }, ...(s.k ? [{ c: -s.k, e: X.vars.map(() => 0) }] : [])] }] };
      if (X.ev.some(e => e) && !cons.positive) P.constraints.nonneg = P.constraints.nonneg || false;
      let fm = null; try { fm = familyFinder(P, { seeds: [], timeMs: 800 }); } catch (e) { fm = null; }
      if (fm && fm.U) { const U = fm.U.map(u => u.map(BigInt)); const t0 = BigInt(fm.t0), st = BigInt(fm.step);
        const lc = u => u.length ? u[u.length - 1] : 0n; if (X.ev.some((e, i) => e && (U[i].length > 1 ? lc(U[i]) < 0n : (U[i][0] || 0n) < 0n))) continue;
        const gen = t => U.map(u => upEval(u, t0 + st * t)); if (![3n, 4n, 5n].every(t => okv(gen(t)))) continue;
        return { kind: 'poly', sub: { v: X.vars[s.j], to: s.i !== undefined ? X.vars[s.i] : String(s.k) }, fam: fm, sample: sample(gen) }; }
    }
  }
  return null;
}
// A x^n + B y^n = m with |m| = 1 after dividing by gcd(A, B), n >= 3. Bennett (2001): |a X^n - b Y^n| = 1 has at most one
// solution in positive integers, so once a search finds it, the list is complete. With a = b = 1 there is none (consecutive n-th powers).
function binomialThue(P, maxY = 200000) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  let A = 0n, B = 0n, m = 0n, n = 0;
  for (const t of P.eqs[0].terms) { const [p, q] = t.e; if (!p && !q) { m -= t.c; continue; } if (p && q) return null;
    const d = p || q; if (n && d !== n) return null; n = d; if (p) { if (A) return null; A = t.c; } else { if (B) return null; B = t.c; } }
  if (n < 3 || !A || !B) return null;
  const ab = x => x < 0n ? -x : x; const g = bgcd(A, B);
  if (m % g) return { solutions: [], indivisible: true, n, A: String(A), B: String(B), m: String(m) };
  A /= g; B /= g; m /= g; if (m !== 1n && m !== -1n) return null;
  const a = ab(A), b = ab(B), N = BigInt(n);
  const pos = []; // positive X, Y with |a X^n - b Y^n| = 1
  // Bennett: at most one positive solution, so once one is found the search only double-checks a little further (it used to run on to maxY, seconds for n = 46)
  let stopY = BigInt(maxY); if (!(a === 1n && b === 1n)) for (let Y = 1n; Y <= stopY && pos.length < 2; Y++) { const bY = b * Y ** N; if (pos.length === 1 && stopY > pos[0][1] + 1000n) stopY = pos[0][1] + 1000n;
    for (const r of [bY + 1n, bY - 1n]) { if (r <= 0n || r % a) continue; const X = iroot(r / a, n); if (X > 0n && X ** N === r / a) pos.push([X, Y]); } }
  if (pos.length > 1) return null; // cannot happen by Bennett's theorem; refuse rather than guess
  if (!pos.length && !(a === 1n && b === 1n)) return null; // none found: the one allowed solution could lie beyond the search
  const cand = [[1n, 0n], [-1n, 0n], [0n, 1n], [0n, -1n]]; if (pos.length) { const [X, Y] = pos[0]; for (const sx of [1n, -1n]) for (const sy of [1n, -1n]) cand.push([sx * X, sy * Y]); }
  const sols = []; for (const [x, y] of cand) if (A * x ** N + B * y ** N === m && verify(P, [R(x), R(y)]).ok && !sols.some(v => v[0] === String(x) && v[1] === String(y))) sols.push([String(x), String(y)]);
  return { solutions: sols, n, A: String(A), B: String(B), m: String(m), g: String(g), positive: pos.length ? pos[0].map(String) : null, trivialAB: a === 1n && b === 1n, maxY };
}
// F(x, y, z) = c with a linear factor L of F (coefficients 0, +-1, +-2, one of them +-1) and c != 0: L divides c, and for each
// divisor d, L = d leaves a quadratic in two variables, solved completely (bounded when definite, else the binary-quadratic solver).
function quadPoints2(g, n, i, j, deadline) { // all integer points of a degree-2 polynomial in variables i, j; null if infinitely many or unknown
  const co = (a, b) => { const e = Array(n).fill(0); e[i] = a; e[j] = b; return g.get(fpKey(e)) || 0n; };
  if (fpUsed(g, n).some(q => q !== i && q !== j) || fpDeg(g) > 2) return null;
  const a = co(2, 0), b = co(1, 1), c = co(0, 2), d = co(1, 0), e = co(0, 1), f = co(0, 0); const Dd = b * b - 4n * a * c;
  const pts = [];
  if (Dd < 0n && a && c) { // bounded: the discriminant in y, a quadratic in x with leading coefficient Dd < 0, must be >= 0
    const A2 = Dd, B2 = 2n * b * e - 4n * c * d, C2 = e * e - 4n * c * f; const disc = B2 * B2 - 4n * A2 * C2; if (disc < 0n) return [];
    const r = iroot(disc, 2) + 1n; const lo = (-B2 - r) / (2n * A2) - 1n, hi = (-B2 + r) / (2n * A2) + 1n; const [L, H] = lo < hi ? [lo, hi] : [hi, lo];
    if (H - L > 2000000n) return null;
    for (let x = L - 1n; x <= H + 1n; x++) { const qa = c, qb = b * x + e, qc = a * x * x + d * x + f; const dd = qb * qb - 4n * qa * qc; if (dd < 0n) continue; const s = iroot(dd, 2); if (s * s !== dd) continue;
      for (const sg of [1n, -1n]) { const num = -qb + sg * s; if (num % (2n * qa) === 0n) { const y = num / (2n * qa); if (!pts.some(p => p[0] === x && p[1] === y)) pts.push([x, y]); } } }
    return pts;
  }
  const res = solveBinQuad({ a, b, c, d, e, f }, { deadline });
  if (!res || res.timeout || (res.families && res.families.length)) return null;
  return (res.points || []).map(p => [BigInt(p[0]), BigInt(p[1])]);
}
function linSplit(P, timeMs = 3000) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 3) return null; const n = 3; const deadline = Date.now() + timeMs;
  const f = fpFromTerms(P.eqs[0].terms); const k0 = fpKey([0, 0, 0]); const c = -(f.get(k0) || 0n); if (!c) return null;
  const F = new Map(f); F.delete(k0); if (fpDeg(F) < 3) return null;
  const RG = [-2n, -1n, 0n, 1n, 2n];
  for (const e0 of RG) for (const e1 of RG) for (const e2 of RG) { const e = [e0, e1, e2]; const fst = e.find(x => x); if (!fst || fst < 0n) continue;
    const k = e.findIndex(x => x === 1n || x === -1n); if (k < 0) continue;
    const rest = (dv) => { let m = fpConst(n, dv); for (let q = 0; q < n; q++) if (q !== k && e[q]) m = fpAdd(m, fpVar(n, q, -e[q])); return fpScale(m, e[k]); }; // x_k = e_k (d - sum)
    const sub0 = [null, null, null]; sub0[k] = rest(0n); if (fpSubst(F, n, sub0).size) continue;
    const fc = factor(c < 0n ? -c : c); if (!fc.complete) return null;
    const [i, j] = [0, 1, 2].filter(q => q !== k); const sols = []; const divs = [];
    for (const p of divisorsOf(fc)) for (const dv of [p, -p]) { if (Date.now() > deadline) return null;
      const sub = [null, null, null]; sub[k] = rest(dv); const g = fpSubst(f, n, sub); const pts = quadPoints2(g, n, i, j, deadline); if (pts === null) return null;
      divs.push(String(dv)); for (const [x, y] of pts) { const v = [0n, 0n, 0n]; v[i] = x; v[j] = y; v[k] = fpEval(sub[k], v); if (verify(P, v.map(t => R(t))).ok && !sols.some(w => w.join() === v.join())) sols.push(v); } }
    return { L: e.map(String), k, c: String(c), divisors: divs, solutions: sols.map(v => v.map(String)) };
  }
  return null;
}
// Runge (squeeze between consecutive squares): a Y^2 + b Y + G(x) = 0 with Y = y^k; then W = 2aY + b has W^2 = Q(x) = b^2 - 4aG(x).
// If deg Q = 2m and its leading coefficient is a square, the polynomial part T of sqrt(Q) has d^2 Q - (dT)^2 = Rm of degree < m
// (d clears denominators). If (dW)^2 != (dT)^2 then |Rm(x)| >= |dT(x)|, false for |x| > X0; if equal, Rm(x) = 0. So x is in
// [-X0, X0] or a root of Rm, all checked exactly.
function rungeSquares(P, maxRange = 400000) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  let Fm = fpFromTerms(P.eqs[0].terms);
  for (const ex of P.exclusions || []) { // divide out a denominator x_i - r (its zeros are excluded anyway)
    if (ex.length > 2) continue; const lin = ex.find(t => t.e.reduce((a, b) => a + b, 0) === 1); const cst = ex.find(t => t.e.every(z => !z));
    if (!lin || (lin.c !== 1n && lin.c !== -1n) || ex.length !== (cst ? 2 : 1)) continue; const i = lin.e.indexOf(1); const r0 = cst ? -cst.c * lin.c : 0n;
    const Qd = fpDivLin(Fm, 2, i, fpConst(2, r0)); if (!Qd) continue; const back = fpAdd(fpMul(Qd, fpAff(2, i, 1n, -r0)), Fm, -1n); if (!back.size) Fm = Qd; }
  const F = fpToTerms(Fm);
  for (const [iy, ix] of [[0, 1], [1, 0]]) {
    // y-terms: only pure powers of y; x-terms: pure powers of x; no mixed terms
    if (F.some(t => t.e[ix] && t.e[iy])) return null;
    const ye = F.filter(t => t.e[iy]).map(t => t.e[iy]); if (!ye.length) continue;
    const top = Math.max(...ye); if (top % 2) continue; const k = top / 2;
    if (ye.some(e => e !== top && e !== k)) continue;
    let a = 0n, b = 0n; const G = []; for (const t of F) { if (t.e[iy] === top) a += t.c; else if (t.e[iy] === k) b += t.c; else G[t.e[ix]] = (G[t.e[ix]] || 0n) + t.c; }
    if (!a) continue; for (let i = 0; i < G.length; i++) G[i] = G[i] || 0n;
    const Q = upTrim(G.map(c => -4n * a * c)); Q[0] = (Q[0] || 0n) + b * b; const Qt = upTrim(Q);
    const deg = Qt.length - 1; if (deg < 2 || deg % 2) continue; const lead = Qt[deg]; if (lead <= 0n || isqrt(lead) ** 2n !== lead) continue;
    const m = deg / 2;
    // T = sum t_i x^i, i = m..0, matching the top m + 1 coefficients of Q (rationals)
    const t = new Array(m + 1).fill(null); t[m] = R(isqrt(lead));
    for (let i = m - 1; i >= 0; i--) { // coefficient of x^(m + i) in T^2: 2 t_m t_i + sum_{j + l = m + i, i < j, l < m} t_j t_l
      let acc = R(Qt[m + i]); for (let j = i + 1; j < m; j++) { const l = m + i - j; if (l > i && l < m + 1 && l !== m && t[l]) acc = rsub(acc, rmul(t[j], t[l])); }
      t[i] = rdiv(acc, rmul(R(2n), t[m])); }
    let d = 1n; for (const c of t) d = blcm(d, c.d); const dT = t.map(c => c.n * (d / c.d));
    // Rm = d^2 Q - (dT)^2
    const sq = new Array(2 * m + 1).fill(0n); for (let i = 0; i <= m; i++) for (let j = 0; j <= m; j++) sq[i + j] += dT[i] * dT[j];
    const Rm = upTrim(Qt.map((c, i) => d * d * c - sq[i]).concat(sq.slice(Qt.length).map(c => -c)));
    if (!Rm.length) return null; // Q is a square: infinitely many (another method)
    if (Rm.length - 1 >= m) continue;
    // X0: |dT(x)| > |Rm(x)| for |x| > X0, via the polynomial dT^2 - Rm^2 (positive leading coefficient, degree 2m)
    const P2 = sq.slice(); const r2 = new Array(2 * Rm.length).fill(0n); for (let i = 0; i < Rm.length; i++) for (let j = 0; j < Rm.length; j++) r2[i + j] += Rm[i] * Rm[j];
    for (let i = 0; i < r2.length; i++) P2[i] -= r2[i];
    const L = P2[2 * m]; let mx = 0n; for (let i = 0; i < 2 * m; i++) { const c = P2[i] < 0n ? -P2[i] : P2[i]; const q = (c + L - 1n) / L; if (q > mx) mx = q; }
    const X0 = mx + 1n; if (X0 > BigInt(maxRange)) return null;
    const xs = new Set(); for (let x = -X0; x <= X0; x++) xs.add(x);
    for (const r of uIntRoots(Rm, true).roots) xs.add(r);
    const sols = [];
    for (const x of [...xs].sort((u, v) => (u < v ? -1 : u > v ? 1 : 0))) { const q = upEval(Qt, x); if (q < 0n) continue; const w = isqrt(q); if (w * w !== q) continue;
      for (const W of w ? [w, -w] : [0n]) { const num = W - b; if (num % (2n * a)) continue; const Y = num / (2n * a);
        for (const y of kthRoots(Y, k)) { const v = [0n, 0n]; v[ix] = x; v[iy] = y; if (verify(P, v.map(z => R(z))).ok && !sols.some(s2 => s2[0] === v[0] && s2[1] === v[1])) sols.push(v); } } }
    return { ix, iy, k, a: String(a), b: String(b), Q: Qt.map(String), T: t.map(rstr), d: String(d), Rm: Rm.map(String), X0: String(X0), solutions: sols.map(v => v.map(String)) };
  }
  return null;
}
function kthRoots(Y, k) { // integers y with y^k = Y
  if (k === 1) return [Y]; if (Y === 0n) return [0n];
  if (Y < 0n && k % 2 === 0) return []; const A = Y < 0n ? -Y : Y;
  let lo = 0n, hi = 1n; while (hi ** BigInt(k) < A) hi *= 2n; while (lo < hi) { const mid = (lo + hi) / 2n; if (mid ** BigInt(k) < A) lo = mid + 1n; else hi = mid; }
  if (lo ** BigInt(k) !== A) return []; return k % 2 === 0 ? [lo, -lo] : [Y < 0n ? -lo : lo];
}
// Discriminant: the equation is A v^2 + B v + C = 0 with A a nonzero monomial (all variables nonzero), so B^2 - 4AC must be a
// square. When it is c X^2 G(w) with X a monomial and G a quadratic in one variable w whose square values are finitely many,
// w lies in a finite set; if the constraints exclude every value there are no solutions.
/* integer w with G(w) a perfect square, when that set is provably finite: { values, how, B } or null.
   Bounded (negative leading coefficient, even degree), a difference of squares (degree 2, square leading coefficient),
   or Runge (even degree >= 4, square leading coefficient): G = T^2 + R with deg R < deg T, so W = +-T unless |R| is
   at least about 2|T|, which bounds w. */
function squareValues(G, maxB = 200000n) {
  G = upTrim(G); const d = G.length - 1; if (d < 2) return null; const lead = G[d];
  const isSq = t => t >= 0n && isqrt(t) ** 2n === t;
  const scan = B => { if (B > maxB) return null; const W = []; for (let t = -B; t <= B; t++) if (isSq(upEval(G, t))) W.push(t); return W; };
  if (lead < 0n && d % 2 === 0) { let mx = 0n; for (let k = 0; k < d; k++) { const a = G[k] < 0n ? -G[k] : G[k]; const q = (a + (-lead) - 1n) / (-lead); if (q > mx) mx = q; } const B = mx + 1n; const W = scan(B); return W && { values: W, how: 'bounded', B: String(B) }; }
  if (d % 2 || !isSq(lead)) return null;
  // T with rational coefficients (denominator D a power of 2 times stuff): solve T^2 = G in the top d/2 + 1 coefficients
  const e = d / 2; const s = isqrt(lead); // T = s w^e + t_{e-1} w^{e-1} + ... ; work with DT, D = (2s)^e
  const Dd = (2n * s) ** BigInt(e); const T = new Array(e + 1).fill(0n); T[e] = s * Dd; // scaled by Dd
  const G2 = G.map(c => c * Dd * Dd);
  for (let k = e - 1; k >= 0; k--) { // coefficient of w^(e + k) in (DT)^2 must equal D^2 G
    let acc = 0n; for (let i = k + 1; i <= e; i++) { const j = e + k - i; if (j >= 0 && j <= e && j > k) acc += T[i] * T[j]; }
    // 2 T[e] T[k] + acc = G2[e + k]
    const num = G2[e + k] - acc; if (num % (2n * T[e])) return null; T[k] = num / (2n * T[e]);
  }
  const T2 = new Array(2 * e + 1).fill(0n); for (let i = 0; i <= e; i++) for (let j = 0; j <= e; j++) T2[i + j] += T[i] * T[j];
  const Rm = upTrim(G2.map((c, k) => c - T2[k])); // D^2 G - (DT)^2, degree < e
  if (!Rm.length) return null; // G = T^2: every w gives a square
  if (Rm.length - 1 >= e) return null;
  // |2 DT(w)| - 1 > |Rm(w)| for |w| > B: |2DT| >= |L| w^e - S1 w^(e-1), |Rm| + 1 <= S2 w^(e-1) for |w| >= 1
  const L = 2n * T[e]; let S1 = 0n, S2 = 1n; for (let k = 0; k < e; k++) S1 += 2n * (T[k] < 0n ? -T[k] : T[k]); for (const c of Rm) S2 += c < 0n ? -c : c;
  const B = (S1 + S2) / (L < 0n ? -L : L) + 2n; const W = scan(B); if (!W) return null;
  // beyond B only W = +-T is possible, i.e. Rm(w) = 0: its integer roots
  const rr = uIntRoots(Rm, true); for (const r of rr.roots) if ((r > B || r < -B) && isSq(upEval(G, r))) W.push(r);
  return { values: W, how: e === 1 ? 'factor' : 'runge', B: String(B), T: T.map(String), D: String(Dd) };
}
/* F(v, w) = A(w) v^2 + B(w) v + C(w) = 0 in two unknowns: the discriminant B^2 - 4AC = S(w)^2 G(w) (S from repeated
   rational roots) must make G(w) a square; squareValues finds those w; also w with A(w) = 0 or S(w) = 0. Each w is
   then solved exactly for v. Under Nonzero/Positive a common monomial factor is divided out first. */
/* square squeeze: F(x, y) = e k G(x, y)^2 - H(x, y) with G a binary quadratic form that splits over Q into two
   distinct linear factors, G = +-L1 L2 (L1, L2 primitive), and H of degree <= 1. On L1 = 0 or L2 = 0 the equation is
   one-variable; off those lines |G| >= max(|L1|, |L2|) = m while |H| grows only linearly in m, so m is bounded. */
function squareSqueeze(P, maxM = 3000) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  const F = fpFromTerms(P.eqs[0].terms); const top = [0n, 0n, 0n, 0n, 0n]; const low = [0n, 0n, 0n]; // top[i]: x^(4-i) y^i; low: x, y, 1
  for (const [k, c] of F) { const [a, b] = fpExp(k); const d = a + b; if (d === 4) top[b] += c; else if (d === 1) low[a ? 0 : 1] += c; else if (d === 0) low[2] += c; else return null; }
  if (top.every(c => !c)) return null;
  const eps = (top.find(c => c) > 0n) ? 1n : -1n; let k = 0n; for (const c of top) k = bgcd(k, c); const q = top.map(c => c * eps / k);
  // q = Gp^2, Gp = a x^2 + b x y + c y^2 primitive
  let G = null; const sq = n => { if (n < 0n) return null; const r = isqrt(n); return r * r === n ? r : null; };
  const tryG = (a, b, c) => { const e = [a * a, 2n * a * b, b * b + 2n * a * c, 2n * b * c, c * c]; return e.every((v, i) => v === q[i]) ? [a, b, c] : null; };
  if (q[0]) { const a = sq(q[0]); if (a !== null && q[1] % (2n * a) === 0n) { const b = q[1] / (2n * a); if ((q[2] - b * b) % (2n * a) === 0n) G = tryG(a, b, (q[2] - b * b) / (2n * a)); } }
  else if (q[2]) { const b = sq(q[2]); if (b !== null && q[3] % (2n * b) === 0n) G = tryG(0n, b, q[3] / (2n * b)); }
  if (!G) return null; const [a, b, c] = G; const disc = b * b - 4n * a * c; const rd = sq(disc); if (rd === null || rd === 0n) return null;
  // linear factors p x + r y
  const prim = (u, v) => { const g = bgcd(u, v); u /= g; v /= g; if (u < 0n || (u === 0n && v < 0n)) { u = -u; v = -v; } return [u, v]; };
  let L1, L2; if (a) { L1 = prim(2n * a, b + rd); L2 = prim(2n * a, b - rd); } else { L1 = [0n, 1n]; L2 = prim(b, c); } // a = 0: G = y (b x + c y)
  const prod = [L1[0] * L2[0], L1[0] * L2[1] + L1[1] * L2[0], L1[1] * L2[1]]; const sgn = prod[0] === a && prod[1] === b && prod[2] === c ? 1n : (prod[0] === -a && prod[1] === -b && prod[2] === -c ? -1n : 0n); if (!sgn) return null;
  // H = e k G^2 - F = -(low part); G^2 = H / (e k)
  const h = low.map(v => -v); // e k G^2 = h0 x + h1 y + h2
  const sols = []; const push = (x, y) => { const v = [R(x), R(y)]; if (verify(P, v).ok && !sols.some(t => t[0] === x && t[1] === y)) sols.push([x, y]); };
  const lines = [];
  for (const L of [L1, L2]) { const [p, r] = L; const dx = r, dy = -p; // (x, y) = t (r, -p)
    const uni = [0n, 0n, 0n, 0n, 0n]; for (const [kk, cc] of F) { const [ex, ey] = fpExp(kk); uni[ex + ey] += cc * dx ** BigInt(ex) * dy ** BigInt(ey); }
    const ur = uIntRoots(uni, true); if (ur.all) return null; for (const t of ur.roots) push(t * dx, t * dy); lines.push({ L: L.map(String), roots: ur.roots.map(String) }); }
  // off the lines: m^2 <= |G|^2 = |H| / k <= (A m + |h2|) / k
  const D = L1[0] * L2[1] - L1[1] * L2[0]; const ab = v => (v < 0n ? -v : v);
  // x = (L2[1] u1 - L1[1] u2) / D, y = (-L2[0] u1 + L1[0] u2) / D with u1 = L1(x, y), u2 = L2(x, y)
  const Kx = ab(L2[1]) + ab(L1[1]), Ky = ab(L2[0]) + ab(L1[0]);
  const A = (ab(h[0]) * Kx + ab(h[1]) * Ky); // |H| <= (A m) / |D| + |h2|
  // k m^2 |D| <= A m + |h2| |D|
  let M = 0n; while (k * (M + 1n) * (M + 1n) * ab(D) <= A * (M + 1n) + ab(h[2]) * ab(D)) { M++; if (M > BigInt(maxM)) return null; }
  for (let u1 = -M; u1 <= M; u1++) for (let u2 = -M; u2 <= M; u2++) { if (!u1 || !u2) continue; const nx = L2[1] * u1 - L1[1] * u2, ny = -L2[0] * u1 + L1[0] * u2; if (nx % D || ny % D) continue; push(nx / D, ny / D); }
  sols.sort((s1, s2) => (s1[0] < s2[0] ? -1 : s1[0] > s2[0] ? 1 : s1[1] < s2[1] ? -1 : s1[1] > s2[1] ? 1 : 0));
  return { G: G.map(String), k: String(k * eps), L1: L1.map(String), L2: L2.map(String), sgn: String(sgn), H: h.map(String), M: String(M), lines, solutions: sols.map(t => t.map(String)) };
}
function discSquare2(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  let F = fpFromTerms(P.eqs[0].terms); const n = 2; if (F.size < 2) return null;
  const lo = [0, 1].map(i => Math.min(...[...F.keys()].map(k => fpExp(k)[i])));
  let divided = null;
  if (lo.some(Boolean)) { if (!(P.constraints.nonzero || P.constraints.positive)) return null; const G = new Map(); for (const [k, c] of F) G.set(fpKey(fpExp(k).map((x, i) => x - lo[i])), c); F = G; divided = lo.slice(); }
  for (const v of [0, 1]) { const w = 1 - v;
    const parts = [[], [], []]; let bad = false;
    for (const [k, c] of F) { const e = fpExp(k); if (e[v] > 2) { bad = true; break; } const a = parts[e[v]]; while (a.length <= e[w]) a.push(0n); a[e[w]] += c; }
    if (bad) continue; const [Cc, Bc, Ac] = parts.map(upTrim); if (!Ac.length) continue;
    const mul = (a, b) => { const r = new Array(Math.max(0, a.length + b.length - 1)).fill(0n); a.forEach((x, i) => b.forEach((y, j) => { r[i + j] += x * y; })); return r; };
    const sub = (a, b) => { const r = new Array(Math.max(a.length, b.length)).fill(0n); a.forEach((x, i) => { r[i] += x; }); b.forEach((y, i) => { r[i] -= y; }); return upTrim(r); };
    let D = sub(mul(Bc, Bc), mul([4n], mul(Ac, Cc))); if (!D.length) continue;
    // square factors from repeated rational roots
    const special = new Set(); let S = [1n];
    const rr = uRatRoots(D) || []; for (const r of rr) { let m = 0; const lin = [-r.n, r.d]; let q = D; for (;;) { const dv = upDivZ(q, lin); if (!dv) break; q = dv; m++; } if (m >= 2) { for (let j = 0; j < Math.floor(m / 2); j++) { D = upDivZ(D, mul(lin, lin)); S = mul(S, lin); } if (r.d === 1n) special.add(r.n); } }
    if (!D) continue;
    const sv = squareValues(D); if (!sv) continue;
    for (const t of sv.values) special.add(t);
    for (const r of uRatRoots(Ac) || []) if (r.d === 1n) special.add(r.n);
    const sols = []; let fail = false;
    for (const t of special) {
      const x = [0n, 0n]; x[w] = t; const c = [upEval(Cc, t), upEval(Bc, t), upEval(Ac, t)]; if (c.every(z => !z)) { if (!divided) { fail = true; break; } continue; }
      for (const r of uIntRoots(upTrim(c), true).roots) { x[v] = r; if (verify(P, x.map(q => R(q))).ok && !sols.some(y => y.join() === x.join())) sols.push(x.slice()); }
    }
    if (fail) continue;
    if (divided) { // the divided-out monomial vanishes only with a zero coordinate, excluded by the constraints
    }
    return { v: P.vars[v], w: P.vars[w], A: Ac.map(String), B: Bc.map(String), C: Cc.map(String), S: S.map(String), G: D.map(String), how: sv.how, bound: sv.B, divided, solutions: sols.map(x => x.map(String)) };
  }
  return null;
}
/* Systems with finitely many solutions, by elimination. Every step derives a necessary condition and branches over all of
   its rational solutions, so the list is complete when the procedure finishes; it gives up (null) otherwise.
   - an equation in one unknown: its rational roots (rational root theorem);
   - an equation c v + R = 0 with c a nonzero constant and v not in R: v = -R/c is substituted into the others;
   - two equations in the same two unknowns v, w: Res_w(f, g) is a polynomial in v alone that vanishes at every common
     zero (computed by evaluating the formal Sylvester determinant at integers and interpolating); its rational roots.
   A value that leaves an unknown undetermined (a positive-dimensional piece) makes it give up. Each solution is verified. */
function zeroDimSolve(P, opts = {}) {
  const n = P.vars.length, m = P.eqs.length; if (!P.ok || m < 2 || n < 2 || n > 6) return null;
  let eqs0 = P.eqs.map(e => fpFromTerms(e.terms)); if (new Set(eqs0.flatMap(E => fpUsed(E, n))).size < n) return null; // a variable in no equation
  const val0 = opts.val ? opts.val.slice() : new Array(n).fill(null);
  const deadline = opts.deadline || Date.now() + (opts.timeMs || 1500); const GIVEUP = { giveup: true }; const sols = []; const log = []; let nodes = 0;
  const degIn = (A, v) => { let d = 0; for (const k of A.keys()) { const e = fpExp(k)[v]; if (e > d) d = e; } return d; };
  const setRat = (A, v, r) => { // A at x_v = r.n/r.d, times r.d^deg (still an integer polynomial, same zeros)
    const d = degIn(A, v); if (!d) return A; const out = new Map();
    for (const [k, c] of A) { const e = fpExp(k); const j = e[v]; e[v] = 0; fpAddTo(out, fpKey(e), c * r.n ** BigInt(j) * r.d ** BigInt(d - j)); }
    return out; };
  const setLin = (A, v, Rp, c) => { // A at x_v = -Rp/c, times c^deg
    const d = degIn(A, v); if (!d) return A; let out = new Map(); const pw = [fpConst(n, 1n)]; const mR = fpScale(Rp, -1n); for (let j = 1; j <= d; j++) pw.push(fpMul(pw[j - 1], mR));
    for (const [k, co] of A) { const e = fpExp(k); const j = e[v]; e[v] = 0; out = fpAdd(out, fpMul(new Map([[fpKey(e), co * c ** BigInt(d - j)]]), pw[j])); }
    return out; };
  const content = A => { let g = 0n; for (const c of A.values()) g = bgcd(g, c); return g > 1n ? new Map([...A].map(([k, c]) => [k, c / g])) : A; };
  const resultant = (f, g, v, w) => { // Res_w(f, g) as a polynomial in v (low -> high, integers), or null when it is identically 0
    const df = degIn(f, w), dg = degIn(g, w); const N = dg * degIn(f, v) + df * degIn(g, v); if (N > 60 || df + dg > 14) throw GIVEUP;
    const at = (A, d, t) => { const c = new Array(d + 1).fill(0n); const x = new Array(n).fill(0n); x[v] = t; for (const [k, co] of A) { const e = fpExp(k); c[e[w]] += co * t ** BigInt(e[v]); } return c; };
    const xs = [], ys = []; for (let t = 0; t <= N; t++) { const tt = BigInt(t % 2 ? (t + 1) / 2 : -t / 2); xs.push(Number(tt)); ys.push(resZ(at(f, df, tt), at(g, dg, tt))); if (Date.now() > deadline) throw GIVEUP; }
    const r = interpQ(xs, ys); if (!r.length) return null; const den = r.reduce((l, c) => blcm(l, c.d), 1n); return r.map(c => c.n * (den / c.d)); };
  const rec = (eqs, val, defs, trail) => {
    if (++nodes > 4000 || Date.now() > deadline) throw GIVEUP;
    eqs = eqs.filter(E => E.size).map(content); if (eqs.some(fpIsConst)) return; // a nonzero constant: no solution on this branch
    const used = [...new Set(eqs.flatMap(E => fpUsed(E, n)))]; const open = [...Array(n).keys()].filter(i => val[i] === null && !defs.some(d => d.v === i));
    if (open.some(i => !used.includes(i))) throw GIVEUP; // an unknown left undetermined: not finitely many on this branch
    if (!eqs.length) { const x = val.slice(); for (let q = defs.length - 1; q >= 0; q--) { const d = defs[q]; let acc = R(0n); for (const [k, c] of d.R) { let t = R(c); fpExp(k).forEach((e, i) => { for (let j = 0; j < e; j++) t = rmul(t, x[i]); }); acc = radd(acc, t); } x[d.v] = rdiv(rneg(acc), R(d.c)); }
      if (verify(P, x).ok && !sols.some(y => y.every((q, i) => rstr(q) === rstr(x[i])))) sols.push(x); return; }
    const uni = eqs.find(E => fpUsed(E, n).length === 1);
    if (uni) { const v = fpUsed(uni, n)[0]; const roots = uRatRoots(fpToUni(uni, v)); if (!roots) throw GIVEUP;
      if (trail.length < 3) log.push({ kind: 'uni', v, n: roots.length });
      for (const r of roots) { const w = val.slice(); w[v] = r; rec(eqs.map(E => setRat(E, v, r)), w, defs, trail.concat([v])); } return; }
    for (const E of eqs) for (const v of fpUsed(E, n)) { // c v + R = 0
      if (degIn(E, v) !== 1) continue; const e1 = new Array(n).fill(0); e1[v] = 1; const c = E.get(fpKey(e1)) || 0n; if (!c) continue;
      const Rp = new Map([...E].filter(([k]) => !fpExp(k)[v])); if (Rp.size + 1 !== E.size) continue;
      if (trail.length < 3) log.push({ kind: 'lin', v });
      rec(eqs.filter(F => F !== E).map(F => setLin(F, v, Rp, c)), val, defs.concat([{ v, R: Rp, c }]), trail); return; }
    for (let i = 0; i < eqs.length; i++) for (let j = i + 1; j < eqs.length; j++) { const u = [...new Set([...fpUsed(eqs[i], n), ...fpUsed(eqs[j], n)])]; if (u.length !== 2) continue;
      for (const [v, w] of [[u[0], u[1]], [u[1], u[0]]]) { if (!degIn(eqs[i], w) || !degIn(eqs[j], w)) continue;
        const g = resultant(eqs[i], eqs[j], v, w); if (!g) continue; const roots = uRatRoots(g); if (!roots) throw GIVEUP;
        if (trail.length < 3) log.push({ kind: 'res', v, w, deg: g.length - 1, n: roots.length });
        for (const r of roots) { const x = val.slice(); x[v] = r; rec(eqs.map(E => setRat(E, v, r)), x, defs, trail.concat([v])); } return; } }
    throw GIVEUP;
  };
  val0.forEach((r, v) => { if (r) eqs0 = eqs0.map(E => setRat(E, v, r)); });
  try { rec(eqs0, val0, [], []); } catch (e) { if (e === GIVEUP) return null; throw e; }
  const V = i => varTex(P.vars[i]); const steps = [];
  for (const l of log.slice(0, 6)) steps.push(l.kind === 'lin' ? `an equation of the form $c\\,${V(l.v)} + R = 0$ ($c$ a nonzero constant, $${V(l.v)}$ not in $R$) is solved for $${V(l.v)}$ and substituted into the others` : l.kind === 'uni' ? `an equation in $${V(l.v)}$ alone has ${l.n === 0 ? 'no rational root' : l.n === 1 ? 'one rational root' : l.n + ' rational roots'} (rational root theorem)` : `two equations in $${V(l.v)}, ${V(l.w)}$ have the resultant $\\operatorname{Res}_{${V(l.w)}}$, a nonzero polynomial of degree ${l.deg} in $${V(l.v)}$ that vanishes at every common solution; it has ${l.n === 0 ? 'no rational root' : l.n === 1 ? 'one rational root' : l.n + ' rational roots'}`);
  return { solutions: sols.map(x => x.map(rstr)), steps: [...new Set(steps)], nodes };
}
/* Bounding by size for a system in positive (or nonnegative) integers. Besides the equations themselves it uses their
   cross-products: writing each equation as p = q with p, q the parts with positive coefficients, p1 p2 = q1 q2 and
   p1 q2 = q1 p2 hold at every solution. Symmetric unknowns are ordered inside their block. Greedily, an unknown x is
   bounded when one of these polynomials, after x = B + s and every other open unknown = (its lower bound) + t, has all
   coefficients of one sign and a nonzero constant term: it cannot vanish, so x < B. When no further unknown can be
   bounded, the values fixed so far are substituted and the remaining system must have finitely many solutions
   (zeroDimSolve); otherwise the method gives up. */
function sysOrderBound(P, opts = {}) {
  if (P.domain !== 'Z' || P.eqs.length < 2 || P.eqs.length > 3) return null;
  const C = P.constraints || {}; if (!C.positive && !C.nonneg) return null;
  const n = P.vars.length; if (n < 2 || n > 5) return null; const lo = C.positive ? 1n : 0n;
  const G = permGroup(P); const blockOf = new Array(n).fill(-1); G.blocks.forEach((b, i) => b.forEach(v => { blockOf[v] = i; }));
  const split = e => [e.terms.filter(t => t.c > 0n), e.terms.filter(t => t.c < 0n).map(t => ({ c: -t.c, e: t.e }))];
  const tmul = (A, B) => fpToTerms(fpMul(fpFromTerms(A), fpFromTerms(B))), tsub = (A, B) => fpToTerms(fpAdd(fpFromTerms(A), fpFromTerms(B), -1n));
  const polys = P.eqs.map((e, i) => ({ terms: e.terms, name: `equation ${i + 1}` }));
  for (let i = 0; i < P.eqs.length; i++) for (let j = i + 1; j < P.eqs.length; j++) { const [p1, q1] = split(P.eqs[i]), [p2, q2] = split(P.eqs[j]); if (!p1.length || !q1.length || !p2.length || !q2.length) continue;
    const show = (a, b, c, d) => `$(${termsTex(a, P.vars)})(${termsTex(b, P.vars)}) = (${termsTex(c, P.vars)})(${termsTex(d, P.vars)})$`;
    polys.push({ terms: tsub(tmul(p1, p2), tmul(q1, q2)), name: `the product of equations ${i + 1} and ${j + 1}, ${show(p1, p2, q1, q2)}` });
    polys.push({ terms: tsub(tmul(p1, q2), tmul(q1, p2)), name: `the cross-product of equations ${i + 1} and ${j + 1}, ${show(p1, q2, q1, p2)}` }); }
  const deadline = Date.now() + (opts.timeMs || 2500); let nodes = 0, leaves = 0; const sols = []; const usedPoly = new Set(); const boundedVars = []; let fail = false;
  const testB = (val, v0, B, poly) => { // no solution with x_v0 >= B, given the fixed values
    const subs = new Array(n);
    for (let v = 0; v < n; v++) {
      if (val[v] !== null) subs[v] = { c: val[v], v: [] };
      else if (v === v0) subs[v] = { c: B, v: [v] };
      else if (blockOf[v] >= 0 && blockOf[v] === blockOf[v0] && v > v0) subs[v] = { c: B, v: [v0, v] };
      else { let L = lo; if (blockOf[v] >= 0) for (const u of G.blocks[blockOf[v]]) if (u < v && val[u] !== null && val[u] > L) L = val[u]; subs[v] = { c: L, v: [v] }; } }
    return obDefinite(obExpand(poly.terms, subs, n), n); };
  const rec = val => {
    if (fail) return; if (Date.now() > deadline || ++nodes > 20000) { fail = true; return; }
    const open = [...Array(n).keys()].filter(v => val[v] === null);
    if (!open.length) { leaves++; if (verify(P, val.map(x => R(x))).ok) sols.push(val.slice()); return; }
    if (open.length < n) { // once something is fixed: is the rest already a finite system?
      const zd = zeroDimSolve(P, { val: val.map(x => x === null ? null : R(x)), deadline: Math.min(deadline, Date.now() + 300) });
      if (zd) { leaves++; for (const sol of zd.solutions) { const x = sol.map(rParse); if (x.every(rIsInt)) sols.push(x.map(q => q.n)); } return; } }
    let best = null; // the unknown with the shortest range, among those whose predecessors in their block are fixed
    for (const v of open) {
      if (blockOf[v] >= 0 && G.blocks[blockOf[v]].some(u => u < v && val[u] === null)) continue;
      let L = lo; if (blockOf[v] >= 0) for (const u of G.blocks[blockOf[v]]) if (u < v && val[u] > L) L = val[u];
      for (let pi = 0; pi < polys.length; pi++) { let B = null; for (let b = L; b <= L + 120n && (!best || b - L < best.B - best.L); b++) if (testB(val, v, b, polys[pi])) { B = b; break; }
        if (B !== null && (!best || B - L < best.B - best.L)) best = { v, L, B, pi }; } }
    if (!best) { fail = true; return; }
    usedPoly.add(best.pi); if (!boundedVars.includes(best.v)) boundedVars.push(best.v);
    for (let x = best.L; x < best.B; x++) { const w = val.slice(); w[best.v] = x; rec(w); if (fail) return; }
  };
  rec(new Array(n).fill(null)); if (fail || !boundedVars.length) return null;
  const out = [], seen = new Set();
  for (const w of sols) for (const g of G.perms) { const u = applyPerm(w, g); const k = u.join(','); if (seen.has(k)) continue; seen.add(k); const val = u.map(z => R(z)); if (verify(P, val).ok) out.push(val.map(rstr)); }
  const ordTex = G.blocks.length ? G.blocks.map(b => b.map(v => varTex(P.vars[v])).join(' \\le ')).join(',\\ ') : '';
  return { solutions: out, complete: true, nodes, leaves,
    reason: `the variables are ${C.positive ? 'positive' : 'nonnegative'}${ordTex ? ` and the system is symmetric, so we may assume $${ordTex}$` : ''}. Bounding by size, using ${[...usedPoly].map(i => polys[i].name).join(' and ')} (which holds at every solution): for $${boundedVars.map(v => varTex(P.vars[v])).join(', ')}$ in turn, with the earlier ones fixed, substituting $B + s$ for the unknown and (lower bound) $+ t$ for each other open unknown gives a polynomial in $s, t \\ge 0$ whose coefficients all have one sign and whose constant term is nonzero, so it never vanishes and the unknown is below $B$. For each of the ${leaves} resulting choices, the unknowns still open are determined by a system with finitely many solutions, found by elimination (an equation linear in one unknown is solved for it; an equation in one unknown has its rational roots; two equations in two unknowns share a resultant), and every candidate was checked in the original system` };
}
/* two equations in three unknowns, one of them c u + R = 0 with u not in R: substitute u = -R/c into the other
   (times c^deg) and solve the resulting two-variable equation completely (discSquare2, else subSolve); u is then
   read off and each candidate verified. */
function elimSolve(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 2 || P.vars.length !== 3) return null; const n = 3;
  for (let j = 0; j < 2; j++) { const E0 = fpFromTerms(P.eqs[j].terms);
    for (let u = 0; u < n; u++) { const ku = fpKey([0, 1, 2].map(i => i === u ? 1 : 0)); const cu = E0.get(ku); if (!cu) continue;
      if ([...E0.keys()].some(k => k !== ku && fpExp(k)[u])) continue;
      const Rr = new Map(E0); Rr.delete(ku); // u = -Rr / cu
      const E1 = fpFromTerms(P.eqs[1 - j].terms); const d = Math.max(...[...E1.keys()].map(k => fpExp(k)[u]));
      // cu^d E1(u = -Rr/cu) = sum_k c_k (-Rr)^k cu^(d-k) (rest)
      let F = new Map(); for (const [k, c] of E1) { const e = fpExp(k); const ek = e[u]; const e2 = e.slice(); e2[u] = 0;
        let term = new Map([[fpKey(e2), c * cu ** BigInt(d - ek)]]); for (let q = 0; q < ek; q++) term = fpMul(term, fpScale(Rr, -1n)); F = fpAdd(F, term); }
      if (!F.size) return null;
      const others = [0, 1, 2].filter(i => i !== u); const used = fpUsed(F, n); if (used.some(i => i === u)) continue;
      const terms = fpToTerms(F).map(t => ({ c: t.c, e: others.map(i => t.e[i]) }));
      const cons = P.constraints || {}; const P2 = buildProblem([termsText(terms, others.map(i => P.vars[i])) + ' = 0'], { domain: 'Z', constraints: { positive: !!cons.positive, nonneg: !!cons.nonneg, nonzero: !!cons.nonzero } });
      if (!P2.ok || P2.vars.length !== 2 || P2.vars.some(v => !others.map(i => P.vars[i]).includes(v))) continue;
      let r = null, how = '';
      try { const d2 = discSquare2(P2); if (d2) { r = d2.solutions; how = 'disc'; } } catch (e) { /* next */ }
      if (!r) { const ss = subSolve(P2); if (ss) { r = ss.solutions; how = ss.how; } }
      if (!r) continue;
      const sols = [];
      for (const w of r) { const x = [0n, 0n, 0n]; P2.vars.forEach((v, q) => { x[P.vars.indexOf(v)] = BigInt(w[q]); }); const rv = fpEval(Rr, x); if (rv % cu) continue; x[u] = -rv / cu;
        if (verify(P, x.map(q => R(q))).ok && !sols.some(y => y.join() === x.join())) sols.push(x.map(String)); }
      return { u: P.vars[u], eq: j, reduced: terms.map(t => ({ c: String(t.c), e: t.e })), vars2: others.map(i => P.vars[i]), how, solutions: sols };
    } }
  return null;
}
/* Fourier–Motzkin: is { x : a.x + b >= 0 for every row } empty over the reals? rows [a (BigInt[]), b]. true = empty. */
function fmEmpty(rows, n) {
  let R0 = rows.map(([a, b]) => [a.slice(), b]);
  for (let v = 0; v < n; v++) {
    const pos = R0.filter(r => r[0][v] > 0n), neg = R0.filter(r => r[0][v] < 0n), zer = R0.filter(r => r[0][v] === 0n);
    const out = zer.slice();
    for (const p of pos) for (const q of neg) { const cp = -q[0][v], cq = p[0][v]; const a = p[0].map((x, i) => x * cp + q[0][i] * cq); const b = p[1] * cp + q[1] * cq;
      let g = b < 0n ? -b : b; for (const x of a) g = bgcd(g, x < 0n ? -x : x); if (g > 1n) { for (let i = 0; i < n; i++) a[i] /= g; } out.push([a, g > 1n ? b / g : b]); }
    if (out.length > 4000) return false;
    R0 = out;
  }
  return R0.some(r => r[1] < 0n);
}
/* two equations w1^2 = s1^2 + L1, w2^2 = s2^2 + L2 (positive unknowns, L1, L2 linear with positive coefficients and no
   w): w_k > s_k, so with d_k = w_k - s_k, L_k = d_k (2 s_k + d_k). Either some d_k = 1 (then L_k = 2 s_k + 1 and the
   rest is solved by elimSolve), or every d_k >= 2, i.e. L_k >= 4 s_k + 4, which a Fourier–Motzkin check refutes. */
function squareGapSystem(P) {
  if (P.domain !== 'Z' || !P.constraints.positive || P.eqs.length !== 2 || P.vars.length !== 4) return null; const n = 4;
  const gaps = [];
  for (const eq of P.eqs) { let found = null;
    for (let w = 0; w < n && !found; w++) for (let sv = 0; sv < n && !found; sv++) { if (w === sv) continue;
      const tw = eq.terms.find(t => t.e[w] === 2 && t.e.every((x, i) => i === w || !x)), ts = eq.terms.find(t => t.e[sv] === 2 && t.e.every((x, i) => i === sv || !x));
      if (!tw || !ts || tw.c * ts.c !== -1n) continue; const sg = tw.c; // sg (w^2 - s^2) + rest = 0 -> L = -sg * rest
      const rest = eq.terms.filter(t => t !== tw && t !== ts); if (!rest.length) continue;
      if (rest.some(t => t.e[w] || tdeg(t) !== 1 || -sg * t.c <= 0n)) continue;
      found = { w, s: sv, L: rest.map(t => ({ c: -sg * t.c, i: t.e.findIndex(Boolean) })) }; }
    if (!found) return null; gaps.push(found); }
  if (gaps[0].w === gaps[1].w || P.eqs[1 - 0].terms.some(t => t.e[gaps[0].w]) || P.eqs[0].terms.some(t => t.e[gaps[1].w])) return null;
  // every d_k >= 2: L_k - 4 s_k - 4 >= 0, and each unknown >= 1
  const rows = gaps.map(g => { const a = Array(n).fill(0n); for (const t of g.L) a[t.i] += t.c; a[g.s] -= 4n; return [a, -4n]; });
  for (let i = 0; i < n; i++) { const a = Array(n).fill(0n); a[i] = 1n; rows.push([a, -1n]); }
  if (!fmEmpty(rows, n)) return null;
  const sols = []; const branches = [];
  for (let k = 0; k < 2; k++) { const g = gaps[k]; const keep = [0, 1, 2, 3].filter(i => i !== g.w);
    const linT = g.L.map(t => ({ c: t.c, e: keep.map(i => i === t.i ? 1 : 0) })); const sIdx = keep.indexOf(g.s);
    linT.push({ c: -2n, e: keep.map((_, q) => q === sIdx ? 1 : 0) }, { c: -1n, e: keep.map(() => 0) });
    const other = P.eqs[1 - k].terms.map(t => ({ c: t.c, e: keep.map(i => t.e[i]) }));
    const P3 = buildProblem([termsText(linT, keep.map(i => P.vars[i])) + ' = 0', termsText(other, keep.map(i => P.vars[i])) + ' = 0'], { domain: 'Z', constraints: { positive: true } });
    if (!P3.ok || P3.vars.length !== 3) return null;
    const r = elimSolve(P3); if (!r) return null;
    branches.push({ k, count: r.solutions.length });
    for (const w3 of r.solutions) { const x = Array(n).fill(0n); P3.vars.forEach((v, q) => { x[P.vars.indexOf(v)] = BigInt(w3[q]); }); x[g.w] = x[g.s] + 1n;
      if (verify(P, x.map(q => R(q))).ok && !sols.some(y => y.join() === x.join())) sols.push(x.map(String)); }
  }
  return { gaps: gaps.map(g => ({ w: P.vars[g.w], s: P.vars[g.s], L: g.L.map(t => ({ c: String(t.c), v: P.vars[t.i] })) })), branches, solutions: sols };
}
/* one equation in three unknowns, quadratic in V = v^k (k = 1, 2) with a constant leading coefficient: the
   discriminant must be a square; when it is an even binary quartic a x^4 + b x^2 y^2 + c y^4 of rank 0 (evenQuartic),
   its only rational points have x y = 0, which Nonzero/Positive rule out. */
function discQuartic(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 3 || !(P.constraints.positive || P.constraints.nonzero)) return null;
  const F = fpFromTerms(P.eqs[0].terms); const n = 3;
  for (const v of [0, 1, 2]) for (const k of [2, 1]) {
    const parts = [new Map(), new Map(), new Map()]; let bad = false;
    for (const [key, c] of F) { const e = fpExp(key); if (e[v] % k || e[v] > 2 * k) { bad = true; break; } const e2 = e.slice(); e2[v] = 0; fpAddTo(parts[e[v] / k], fpKey(e2), c); }
    if (bad || parts[2].size !== 1 || !fpIsConst(parts[2])) continue;
    const D = fpAdd(fpMul(parts[1], parts[1]), fpScale(fpMul(parts[2], parts[0]), 4n), -1n); if (!D.size) continue;
    const [x, y] = [0, 1, 2].filter(i => i !== v);
    // D must be a x^4 + b x^2 y^2 + c y^4
    const co = (ex, ey) => { const e = [0, 0, 0]; e[x] = ex; e[y] = ey; return D.get(fpKey(e)) || 0n; };
    if ([...D.keys()].some(key => { const e = fpExp(key); return e[v] || !((e[x] === 4 && e[y] === 0) || (e[x] === 2 && e[y] === 2) || (e[x] === 0 && e[y] === 4)); })) continue;
    const a = co(4, 0), b = co(2, 2), c = co(0, 4); if (!a || !c) continue;
    const Q = buildProblem([`w^2 = ${a}*x^4 + ${b}*x^2*y^2 + ${c}*y^4`], { domain: 'Z', constraints: { positive: false } });
    let eq = null; try { eq = evenQuartic(Q); } catch (e) { eq = null; }
    if (!eq || eq.rank !== 0 || !eq.points) continue;
    if (eq.points.some(pt => BigInt(pt[0]) !== 0n && BigInt(pt[1]) !== 0n)) continue; // a point with x y != 0: not this argument
    return { v: P.vars[v], k, x: P.vars[x], y: P.vars[y], a: String(a), b: String(b), c: String(c), A: String([...parts[2].values()][0]), B: fpToTerms(parts[1]).map(t => ({ c: String(t.c), e: t.e })), C: fpToTerms(parts[0]).map(t => ({ c: String(t.c), e: t.e })), solutions: [] };
  }
  return null;
}
function upDivZ(a, b) { // exact division of integer polynomials, or null
  a = upTrim(a); b = upTrim(b); if (!b.length) return null; const q = new Array(Math.max(0, a.length - b.length + 1)).fill(0n); const r = a.slice();
  for (let k = a.length - b.length; k >= 0; k--) { const c = r[k + b.length - 1]; if (c % b[b.length - 1]) return null; const t = c / b[b.length - 1]; q[k] = t; for (let j = 0; j < b.length; j++) r[k + j] -= t * b[j]; }
  return upTrim(r).length ? null : q;
}
function discSquare(P) {
  if (P.domain !== 'Z' || !(P.constraints.positive || P.constraints.nonzero)) return null;
  const n = P.vars.length; let F = null, elim = null;
  if (P.eqs.length === 1) F = fpFromTerms(P.eqs[0].terms);
  else if (P.eqs.length === 2) { // one equation is +-u + R with u not in R: substitute u
    for (let j = 0; j < 2 && !F; j++) { const E0 = fpFromTerms(P.eqs[j].terms);
      for (let u = 0; u < n && !F; u++) { const ku = fpKey(Array(n).fill(0).map((_, i) => i === u ? 1 : 0)); const cu = E0.get(ku); if (cu !== 1n && cu !== -1n) continue;
        if ([...E0.keys()].some(k => k !== ku && fpExp(k)[u])) continue;
        const Rr = new Map(E0); Rr.delete(ku); const sub = fpScale(Rr, -cu); // u = -cu * R
        const subs = Array(n).fill(null); subs[u] = sub; F = fpSubst(fpFromTerms(P.eqs[1 - j].terms), n, subs); elim = { u, sub, eq: j }; } }
    if (!F) return null;
  } else return null;
  for (let v = 0; v < n; v++) {
    if (elim && v === elim.u) continue;
    const parts = [new Map(), new Map(), new Map()]; let bad = false;
    for (const [k, c] of F) { const e = fpExp(k); if (e[v] > 2) { bad = true; break; } const e2 = e.slice(); e2[v] = 0; fpAddTo(parts[e[v]], fpKey(e2), c); }
    if (bad || parts[2].size !== 1) continue;
    const [A, B, C] = [parts[2], parts[1], parts[0]];
    const D = fpAdd(fpMul(B, B), fpScale(fpMul(A, C), 4n), -1n); if (!D.size) continue;
    const ex = [...D.keys()].map(fpExp); const lo = Array(n).fill(0).map((_, i) => Math.min(...ex.map(e => e[i])));
    const half = lo.map(x => x - (x % 2)); let g = 0n; for (const c of D.values()) g = bgcd(g, c < 0n ? -c : c);
    let sq = 1n; { const { f } = factor(g, 300); for (const [q, k] of f) sq *= q ** BigInt(Math.floor(k / 2)); }
    const G = new Map(); for (const [k, c] of D) { const e = fpExp(k).map((x, i) => x - half[i]); G.set(fpKey(e), c / (sq * sq)); }
    const used = fpUsed(G, n); if (used.length !== 1 || used[0] === v) continue; const w = used[0];
    const uni = fpToUni(G, w); const dg = uni.length - 1; if (dg < 2) continue; const lead = uni[dg];
    const isSq = t => t >= 0n && isqrt(t) ** 2n === t;
    let W = null, how = '';
    if (lead < 0n && dg % 2 === 0) { // negative outside a bounded range (Cauchy's bound)
      let mx = 0n; for (let k = 0; k < dg; k++) { const a = uni[k] < 0n ? -uni[k] : uni[k]; const q = (a + (-lead) - 1n) / (-lead); if (q > mx) mx = q; }
      const Bd = mx + 1n; if (Bd > 200000n) continue; W = []; for (let t = -Bd; t <= Bd; t++) if (isSq(upEval(uni, t))) W.push(t); how = 'bounded';
    } else if (dg === 2 && lead > 0n && isSq(lead)) { // (2a w + b)^2 - 4a s^2 = b^2 - 4ac
      const [c0, b0, a0] = uni; const N = b0 * b0 - 4n * a0 * c0; if (N === 0n) continue; const aN = N < 0n ? -N : N; if (aN > 10n ** 14n) continue;
      W = []; for (let d = 1n; d * d <= aN; d++) { if (aN % d) continue; for (const [p1, p2] of [[d, N / d], [-d, -N / d], [N / d, d], [-N / d, -d]]) { if ((p1 + p2) % 2n) continue; const t = (p1 + p2) / 2n - b0; if (t % (2n * a0)) continue; const ww = t / (2n * a0); if (isSq(upEval(uni, ww)) && !W.includes(ww)) W.push(ww); } }
      how = 'factor';
    } else continue;
    const excluded = t => P.constraints.positive ? t <= 0n : t === 0n;
    // the values of w that survive: substitute; the rest must be one variable (v), whose integer roots are found exactly
    const sols = []; let fail = false;
    for (const t of W) { if (excluded(t)) continue;
      const subs = Array(n).fill(null); subs[w] = fpConst(n, t); const Fw = fpSubst(F, n, subs);
      const us = fpUsed(Fw, n); if (us.some(i => i !== v)) { fail = true; break; }
      const others = Array(n).fill(0).map((_, i) => i).filter(i => i !== v && i !== w && !(elim && i === elim.u)); if (others.length) { fail = true; break; }
      if (!Fw.size) { fail = true; break; } // identically zero: v free
      const rr = uIntRoots(fpToUni(Fw, v), true); if (!rr.exact && fpToUni(Fw, v).length > 3) { fail = true; break; }
      for (const r of rr.roots) { const x = Array(n).fill(0n); x[w] = t; x[v] = r; if (elim) x[elim.u] = fpEval(elim.sub, x);
        if (verify(P, x.map(q => R(q))).ok && !sols.some(y => y.join() === x.join())) sols.push(x); } }
    if (fail) continue;
    return { v, w, elim: elim ? { u: elim.u, eq: elim.eq } : null, D: fpToTerms(D).map(t => ({ c: String(t.c), e: t.e })), mono: half, c: String(sq * sq), G: uni.map(String), how, W: W.map(String), solutions: sols.map(x => x.map(String)) };
  }
  return null;
}
// Vieta jumping for a symmetric equation in three positive unknowns, quadratic in each with a constant leading
// coefficient a: with x the largest, the other root x' = -B/a - x = C/(a x) is a positive integer, so a solution with
// x' < x descends (smaller sum). A fundamental one (x' >= x) has y <= x <= vertex, so g(y, z) = F(y, y, z) >= 0 and
// h(y, z) = -B(y, z) - 2a y >= 0. Those regions are shown bounded by coefficient signs, and every point in them is checked.
function vietaDescent(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 3 || !P.constraints.positive) return null;
  const n = 3; let F = fpFromTerms(P.eqs[0].terms);
  const same = (A, B) => A.size === B.size && [...A].every(([k, v]) => B.get(k) === v);
  for (const pm of [[1, 0, 2], [0, 2, 1]]) { const G = new Map(); for (const [k, v] of F) { const e = fpExp(k); G.set(fpKey(pm.map(i => e[i])), v); } if (!same(F, G)) return null; }
  const parts = [new Map(), new Map(), new Map()];
  for (const [k, c] of F) { const e = fpExp(k); if (e[0] > 2) return null; const e2 = e.slice(); e2[0] = 0; fpAddTo(parts[e[0]], fpKey(e2), c); }
  if (parts[2].size !== 1 || !fpIsConst(parts[2])) return null; let a = [...parts[2].values()][0];
  let B = parts[1], C = parts[0]; if (a < 0n) { a = -a; B = fpScale(B, -1n); C = fpScale(C, -1n); F = fpScale(F, -1n); }
  if (!B.size || [...B.values()].some(c => c % a) || !C.size || [...C.values()].some(c => c < 0n)) return null;
  const g = fpSubst(F, n, [fpVar(n, 1), null, null]); // x := y
  const h = fpAdd(fpScale(B, -1n), fpVar(n, 1, -2n * a));
  const negDef = (Q, sub) => { const R2 = fpSubst(Q, n, sub); let cst = 0n; for (const [k, c] of R2) { if (fpExp(k).every(x => !x)) cst = c; else if (c > 0n) return false; } return cst < 0n; };
  // z bound: z = Z + t, y = Z + t + s (s, t >= 0); the variables 1 (y) and 2 (z) are rewritten through 0 (s) and 2 (t)
  let Z = null;
  for (let z0 = 1n; z0 <= 300n && Z === null; z0++) { const sub = [null, fpAdd(fpAdd(fpVar(n, 0), fpVar(n, 2)), fpConst(n, z0)), fpAff(n, 2, 1n, z0)]; if (negDef(g, sub) || negDef(h, sub)) Z = z0; }
  if (Z === null) return null;
  const fund = []; const bounds = []; let cells = 0;
  for (let z = 1n; z < Z; z++) {
    let Y = null; for (let y0 = z; y0 <= z + 20000n && Y === null; y0++) { const sub = [null, fpAff(n, 0, 1n, y0), fpConst(n, z)]; if (negDef(g, sub) || negDef(h, sub)) Y = y0; }
    if (Y === null) return null; bounds.push([String(z), String(Y)]);
    for (let y = z; y < Y; y++) { if (++cells > 200000) return null;
      const uni = fpToUni(fpSubst(F, n, [null, fpConst(n, y), fpConst(n, z)]), 0); const rr = uIntRoots(uni, true);
      for (const x of rr.roots) { if (x < y) continue; const xp = fpEval(fpScale(B, -1n), [0n, y, z]) / a - x; if (xp >= x) fund.push([x, y, z].map(String)); } }
  }
  return { a: String(a), Z: String(Z), bounds, fundamental: fund };
}
// p-adic infinite descent: no constant terms; F_t = sum c p^(t (deg - dmin)) m, so F_t(p x) = p^dmin F_(t+1)(x). If for every t
// each solution of F_t = 0 mod p^K has all coordinates divisible by p (F_t mod p^K is constant from t = T on), a nonzero integer
// solution would be divisible by every power of p: only the zero solution exists.
function padicDescent(P, maxCells = 300000) {
  if (P.domain !== 'Z') return null; const n = P.vars.length;
  const eqs = P.eqs.map(eq => { const ts = eq.terms.map(t => ({ c: t.c, e: t.e, d: t.e.reduce((a, b) => a + b, 0) })); return ts; });
  if (eqs.some(ts => !ts.length || ts.some(t => t.d === 0))) return null;
  const dmin = eqs.map(ts => Math.min(...ts.map(t => t.d)));
  let gap = Infinity; eqs.forEach((ts, i) => ts.forEach(t => { if (t.d > dmin[i]) gap = Math.min(gap, t.d - dmin[i]); }));
  if (gap === Infinity) return null; // homogeneous: the primitive local check covers it
  const coefPrimes = new Set([2, 3, 5, 7]);
  for (const ts of eqs) for (const t of ts) { const a = t.c < 0n ? -t.c : t.c; for (const q of [2, 3, 5, 7, 11, 13]) if (a % BigInt(q) === 0n) coefPrimes.add(q); }
  for (const p of [...coefPrimes].sort((a, b) => a - b)) {
    for (let K = 1; K <= 6; K++) {
      const M = p ** K; if (Math.pow(M, n) > maxCells) break;
      const T = Math.ceil(K / gap); let good = true;
      for (let t = 0; t <= T && good; t++) {
        const red = eqs.map((ts, i) => ts.map(tm => { const sc = BigInt(p) ** BigInt(t * (tm.d - dmin[i])); return { c: Number((((tm.c * sc) % BigInt(M)) + BigInt(M)) % BigInt(M)), e: tm.e }; }).filter(tm => tm.c));
        const pw = []; for (let r = 0; r < M; r++) { const row = [1]; for (let k = 1; k <= 12; k++) row.push((row[k - 1] * r) % M); pw.push(row); }
        const x = new Array(n).fill(0);
        const evalAll = () => red.every(ts => { let v = 0; for (const tm of ts) { let m = tm.c; for (let j = 0; j < n && m; j++) if (tm.e[j]) m = (m * (tm.e[j] <= 12 ? pw[x[j]][tm.e[j]] : Number((BigInt(x[j]) ** BigInt(tm.e[j])) % BigInt(M)))) % M; v = (v + m) % M; } return v === 0; });
        const rec = j => { if (!good) return; if (j === n) { if (x.some(v => v % p) && evalAll()) good = false; return; } for (let r = 0; r < M && good; r++) { x[j] = r; rec(j + 1); } };
        rec(0);
      }
      if (good) return { p, K, T, dmin, gap };
    }
  }
  return null;
}
// A xy - x - y = z^2 (A even, x, y >= 1): (Ax - 1)(Ay - 1) = A z^2 + 1, and every prime p | A z^2 + 1 has (-A/p) = 1, so the
// Jacobi symbol (-A/(Ax - 1)) would be 1; it depends only on Ax - 1 mod 4A, and when it is -1 on every class = -1 mod A there is no solution.
function qrProductObstruction(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 3) return null; const f = fpFromTerms(P.eqs[0].terms); if (f.size !== 4) return null;
  for (const [x, y, z] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) { const g = ex => f.get(fpKey(ex)) || 0n; const e = (a, b, c) => { const v = [0, 0, 0]; v[x] = a; v[y] = b; v[z] = c; return v; };
    for (const sg of [1n, -1n]) { const A = sg * g(e(1, 1, 0)); if (A < 2n || A % 2n || sg * g(e(1, 0, 0)) !== -1n || sg * g(e(0, 1, 0)) !== -1n || sg * g(e(0, 0, 2)) !== -1n) continue;
      const ms = [1n, 2n, 3n, 4n].map(t => A * t - 1n); if (!ms.every(m => jacobi(-A, m) === -1)) continue;
      return { A: String(A), x: P.vars[x], y: P.vars[y], z: P.vars[z], residues: ms.map(String) }; } }
  return null;
}
function prodSplit(P) { // f = 0 with C^(n-1) (f + s) = prod_v F_v(x_v): every F_v(x_v) divides N = s C^(n-1)
  if (P.domain !== 'Z' || P.eqs.length !== 1) return null; const n = P.vars.length; if (n < 2 || n > 6) return null;
  const ts = P.eqs[0].terms; const T = new Map(); for (const t of ts) { const k = t.e.join(','); T.set(k, (T.get(k) || 0n) + t.c); }
  const nz = e => e.reduce((m, x, q) => x ? m.concat(q) : m, []);
  const f0 = T.get(Array(n).fill(0).join(',')) || 0n;
  const pure = [...Array(n)].map(() => []); for (const t of ts) { const z = nz(t.e); if (z.length === 1) pure[z[0]][t.e[z[0]]] = (pure[z[0]][t.e[z[0]]] || 0n) + t.c; }
  const cands = new Set();
  for (const t of ts) { const z = nz(t.e); if (z.length !== 2 || !t.c) continue; const [u, v] = z; const a = pure[u][t.e[u]], b = pure[v][t.e[v]]; if (!a || !b) continue; if ((a * b) % t.c === 0n) cands.add(String((a * b) / t.c)); }
  for (const cs of cands) { const C = BigInt(cs); if (!C) continue; const shift = C - f0;
    const Fv = pure.map(p => { const c = [C]; for (let k = 1; k < p.length; k++) c[k] = p[k] || 0n; return c; });
    if (Fv.some(c => c.length < 2)) continue;
    const Cn = C ** BigInt(n - 1); let ok = true; let combos = 1; for (const c of Fv) combos *= c.length; if (combos > 20000) continue;
    const seen = new Set(); const rec = (q, e, prod) => { if (!ok) return; if (q === n) { const k = e.join(','); seen.add(k); const want = prod; const have = (k === Array(n).fill(0).join(',') ? C : (T.get(k) || 0n)) * Cn; if (want !== have) ok = false; return; }
      for (let k = 0; k < Fv[q].length; k++) { if (!Fv[q][k]) continue; rec(q + 1, e.concat(k), prod * Fv[q][k]); } };
    rec(0, [], 1n); if (!ok) continue;
    for (const [k, c] of T) if (c && !seen.has(k) && k !== Array(n).fill(0).join(',')) { ok = false; break; } if (!ok) continue;
    let N = shift * Cn; // normalize: F_v primitive with positive leading coefficient
    for (const c of Fv) { let g = c.reduce((a, b) => bgcd(a, b < 0n ? -b : b), 0n); if (c[c.length - 1] < 0n) g = -g; for (let k = 0; k < c.length; k++) c[k] /= g;
      if (N % g) return { shift: String(shift), C: String(C), N: String(N), factors: Fv.map(c => c.map(String)), all: 0, solutions: [], indivisible: true }; N /= g; }
    if (N === 0n) { const anyRoot = Fv.some(c => uIntRoots(c, true).roots.length); return { shift: String(shift), C: String(C), N: '0', factors: Fv.map(c => c.map(String)), solutions: anyRoot ? null : [], zero: true }; }
    const ds = divisors(N < 0n ? -N : N, 20000); if (!ds) return null;
    const opts = Fv.map(c => { const o = []; for (const d0 of ds) for (const d of [d0, -d0]) { const cc = c.slice(); cc[0] -= d; for (const r of uIntRoots(cc, true).roots) o.push([r, d]); } return o; });
    const sols = []; let nodes = 0;
    const dfs = (q, rem, vals) => { if (++nodes > 2e6) throw new Error('too many'); if (q === n - 1) { for (const [r, d] of opts[q]) if (d === rem) sols.push(vals.concat(r)); return; }
      for (const [r, d] of opts[q]) if (rem % d === 0n) dfs(q + 1, rem / d, vals.concat(r)); };
    try { dfs(0, N, []); } catch (e) { return null; }
    const out = sols.map(v => v.map(String)).filter(v => verify(P, v.map(x => R(BigInt(x)))).ok);
    return { shift: String(shift), C: String(C), N: String(N), factors: Fv.map(c => c.map(String)), all: sols.length, solutions: out };
  }
  return null;
}
function lineFamily(P) {
  if (P.domain !== 'Z' || P.constraints.primitive) return null;
  const n = P.vars.length; if (n < 2 || n > 6) return null;
  const subsTry = []; // [{ map: k -> {c, i, b} | {k} }]
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) if (i !== j) for (const c of [1n, -1n]) for (const b of [0n, 1n, -1n, 2n, -2n]) subsTry.push({ j, c, i, b });
  for (let j = 0; j < n; j++) for (const k of [0n, 1n, -1n, 2n, -2n]) subsTry.push({ j, k });
  const vanish = sb => P.eqs.every(eq => { // substitute into the terms and check identically zero
    const M = new Map();
    for (const t of eq.terms) { let poly = new Map([[t.e.map((x, q) => q === sb.j ? 0 : x).join(','), t.c]]);
      for (let r = 0; r < t.e[sb.j]; r++) { const nx = new Map(); for (const [k, c] of poly) { const e = k.split(',').map(Number);
          if (sb.k !== undefined) { if (sb.k) nx.set(k, (nx.get(k) || 0n) + c * sb.k); }
          else { const e2 = e.slice(); e2[sb.i]++; const k2 = e2.join(','); nx.set(k2, (nx.get(k2) || 0n) + c * sb.c); if (sb.b) nx.set(k, (nx.get(k) || 0n) + c * sb.b); } }
        poly = nx; }
      for (const [k, c] of poly) M.set(k, (M.get(k) || 0n) + c); }
    for (const c of M.values()) if (c !== 0n) return false; return true; });
  for (const sb of subsTry) {
    if (!vanish(sb)) continue;
    // members: the parameter (x_i, or every other variable) large; other free variables 1, 2, ...
    const member = (T, off) => { const v = new Array(n).fill(0n); let w = 0n; for (let q = 0; q < n; q++) { if (q === sb.j) continue; v[q] = (sb.k === undefined && q === sb.i) ? T : T + off * 7n + (w++) * 3n + 1n; }
      v[sb.j] = sb.k !== undefined ? sb.k : sb.c * v[sb.i] + sb.b; return v; };
    const okAt = (T, off) => { const v = member(T, off); return verify(P, v.map(z => R(z))).ok; };
    const ts = [10n ** 6n, 10n ** 6n + 1n, 10n ** 9n];
    if (!ts.every(T => okAt(T, 0n))) continue;
    const V = P.vars.map(varTex);
    const rel = sb.k !== undefined ? `${V[sb.j]} = ${sb.k}` : `${V[sb.j]} = ${sb.c < 0n ? '-' : ''}${V[sb.i]}${sb.b > 0n ? ' + ' + sb.b : sb.b < 0n ? ' - ' + (-sb.b) : ''}`;
    const sample = []; for (let T = 1n; T <= 40n && sample.length < 12; T++) { const v = member(T, 0n); if (verify(P, v.map(z => R(z))).ok) sample.push(v.map(String)); }
    return { rel, j: sb.j, sample, free: P.vars.filter((_, q) => q !== sb.j) };
  }
  return null;
}

/* ================= z^2 = a x^4 + b x^2 y^2 + c y^4 via 2-isogeny descent =================
   With d = a this is the quartic N^2 = d M^4 + A M^2 e^2 + (B/d) e^4 of the descent on E: Y^2 = X^3 + A X^2 + B X, A = b,
   B = a c, and (M : e : N) -> (a M^2/e^2, a M N/e^3) maps its rational points into E(Q). If E has rank 0 every point is
   torsion, so the quartic's rational points are the preimages of the finitely many torsion points. */
function a2Add(A, p, q) { // y^2 = x^3 + A x^2 + B x (B not needed for the chord), points {x, y} rational or null
  if (!p) return q; if (!q) return p;
  let lam;
  if (rsub(p.x, q.x).n === 0n) { if (radd(p.y, q.y).n === 0n) return null; lam = rdiv(radd(radd(rmul(R(3n), rmul(p.x, p.x)), rmul(R(2n * A), p.x)), q.B), rmul(R(2n), p.y)); }
  else lam = rdiv(rsub(q.y, p.y), rsub(q.x, p.x));
  const x3 = rsub(rsub(rsub(rmul(lam, lam), R(A)), p.x), q.x); const y3 = rneg(radd(p.y, rmul(lam, rsub(x3, p.x))));
  return { x: x3, y: y3, B: p.B };
}
function a2Torsion(A, B) { // all torsion points (affine) of y^2 = x^3 + A x^2 + B x, by Nagell-Lutz; null if factoring fails
  const f = x => x * x * x + A * x * x + B * x; const D = B * B * (A * A - 4n * B); const fu = factor(babs(D), 1500); if (!fu.complete) return null;
  let ys = [1n]; for (const [p, k] of fu.f) { const nx = []; for (const y of ys) { let pp = 1n; for (let i = 0; i <= Math.floor(k / 2); i++) { nx.push(y * pp); pp *= p; } } ys = nx; }
  const cand = []; for (const r of uIntRoots([0n, B, A, 1n], true).roots) cand.push([r, 0n]);
  for (const y of ys) for (const r of uIntRoots([-(y * y), B, A, 1n], true).roots) cand.push([r, y], [r, -y]);
  const out = [];
  for (const [x, y] of cand) { if (f(x) !== y * y) continue; const P0 = { x: R(x), y: R(y), B: R(B) }; let Q = P0, ord = 0; for (let k = 1; k <= 12; k++) { if (!Q) { ord = k; break; } Q = a2Add(A, Q, P0); } if (!Q && !ord) ord = 13; if (ord && !out.some(o => o[0] === x && o[1] === y)) out.push([x, y]); }
  return out;
}
function evenQuarticShape(P) { // z^2 = a x^4 + b x^2 y^2 + c y^4 (3 variables, weights 1, 1, 2) or z^2 = a x^4 + b x^2 + c (2 variables)
  if (P.domain !== 'Z' || P.eqs.length !== 1) return null; const n = P.vars.length; if (n !== 2 && n !== 3) return null;
  const ts = P.eqs[0].terms;
  for (let zi = 0; zi < n; zi++) { const zt = ts.filter(t => t.e[zi]); if (zt.length !== 1 || zt[0].e[zi] !== 2 || zt[0].e.some((k, q) => q !== zi && k)) continue;
    const s = zt[0].c; const others = [...Array(n).keys()].filter(q => q !== zi); const rest = ts.filter(t => !t.e[zi]);
    const F = { a: 0n, b: 0n, c: 0n }; let ok = true;
    for (const t of rest) { const ex = others.map(q => t.e[q]); const val = -t.c * s; // z^2 = -(rest)/s
      if (n === 3) { if (ex[0] === 4 && ex[1] === 0) F.a += val; else if (ex[0] === 2 && ex[1] === 2) F.b += val; else if (ex[0] === 0 && ex[1] === 4) F.c += val; else ok = false; }
      else { if (ex[0] === 4) F.a += val; else if (ex[0] === 2) F.b += val; else if (ex[0] === 0) F.c += val; else ok = false; } }
    if (!ok || !F.a || !F.c) continue;
    return { zi, xi: others[0], yi: n === 3 ? others[1] : -1, a: F.a, b: F.b, c: F.c, s }; // w = s z: w^2 = a x^4 + b x^2 y^2 + c y^4
  }
  return null;
}
// gamma1 u^2 = a1 x^2 + b1 y^2, gamma2 v^2 = a2 x^2 + b2 y^2 (four variables): (gamma1 gamma2 u v)^2 = gamma1 gamma2 Q1 Q2 is an even quartic
function twoQuadricShape(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 2 || P.vars.length !== 4) return null;
  const sq = (t, i) => t.e[i] === 2 && t.e.every((k, q) => q === i || !k);
  const one = eq => { const own = []; for (let i = 0; i < 4; i++) { const ts = eq.terms.filter(t => t.e[i]); if (ts.length === 1 && sq(ts[0], i)) own.push(i); } return own; };
  const o1 = one(P.eqs[0]), o2 = one(P.eqs[1]);
  for (const u of o1) for (const v of o2) { if (u === v) continue; const xy = [0, 1, 2, 3].filter(q => q !== u && q !== v); const [x, y] = xy;
    const coef = (eq, w) => { const g = -eq.terms.find(t => t.e[w]).c; let a = 0n, b = 0n, ok = true; for (const t of eq.terms) { if (t.e[w]) continue; if (sq(t, x)) a += t.c; else if (sq(t, y)) b += t.c; else ok = false; } return ok && a && b ? { g, a, b } : null; };
    const A = coef(P.eqs[0], u), B = coef(P.eqs[1], v); if (!A || !B) continue;
    if (P.eqs[0].terms.some(t => t.e[v]) || P.eqs[1].terms.some(t => t.e[u])) continue;
    return { x, y, u, v, A: { g: String(A.g), a: String(A.a), b: String(A.b) }, B: { g: String(B.g), a: String(B.a), b: String(B.b) } }; } // A.g u^2 + (A.a x^2 + A.b y^2) = 0 with g = -coef of u^2
  return null;
}
function evenQuartic(P) {
  const Q = evenQuarticShape(P); if (!Q) return null;
  const { a, b, c } = Q; const A = b, B = a * c; if (B === 0n || A * A - 4n * B === 0n) return null;
  const I1 = descentImage(A, B); if (!I1 || I1.undecided) return null; const I2 = descentImage(-2n * A, A * A - 4n * B); if (!I2 || I2.undecided) return null;
  let r = -2; for (let x = I1.n * I2.n; x > 1; x /= 2) r++; if (r !== 0) return { rank: r, shape: { xi: Q.xi, yi: Q.yi, zi: Q.zi, a: String(a), b: String(b), c: String(c), s: String(Q.s) } };
  const tors = a2Torsion(A, B); if (!tors) return null;
  // projective points (M : e : N), primitive in (M, e)
  const pts = []; const add = (M, e, N) => { if (!pts.some(p => p[0] === M && p[1] === e && p[2] === N)) pts.push([M, e, N]); };
  if (isSquare(a) && a > 0n) { const s = isqrt(a); add(1n, 0n, s); add(1n, 0n, -s); }
  for (const [x, y] of tors) {
    if (x === 0n) { if (c >= 0n && isSquare(c)) { const s = isqrt(c); add(0n, 1n, s); add(0n, 1n, -s); } continue; }
    const q = R(x, a); if (q.n < 0n || !isSquare(q.n) || !isSquare(q.d)) continue; // x/a = (M/e)^2
    for (const sg of [1n, -1n]) { const M = sg * isqrt(q.n), e = isqrt(q.d); // N/e^2 = y/(a t), t = M/e
      const Nq = rdiv(R(y * e * e * e), R(a * M)); if (Nq.d !== 1n) continue; add(M, e, Nq.n); }
  }
  const D = { A: String(A), B: String(B), A2: String(-2n * A), B2: String(A * A - 4n * B), n1: I1.n, n2: I2.n, rows1: I1.rows, rows2: I2.rows, rank: 0 };
  return { rank: 0, shape: Q, points: pts.map(p => p.map(String)), torsion: tors.map(t => t.map(String)), descent: D };
}

/* ================= Complete solvers for special classes ================= */
/* linear system over Z via unimodular column reduction: A x = b */
function solveLinearZ(A, b) { // A: m x n BigInt, b: m BigInt; returns {particular:[], basis:[[...]]} or null
  const m = A.length, n = A[0].length;
  let H = A.map(r => r.slice()); let U = []; for (let i = 0; i < n; i++) { U.push(new Array(n).fill(0n)); U[i][i] = 1n; }
  const colOp = (i, j, q) => { for (let r = 0; r < m; r++) H[r][i] -= q * H[r][j]; for (let r = 0; r < n; r++) U[r][i] -= q * U[r][j]; };
  const swap = (i, j) => { for (let r = 0; r < m; r++) [H[r][i], H[r][j]] = [H[r][j], H[r][i]]; for (let r = 0; r < n; r++) [U[r][i], U[r][j]] = [U[r][j], U[r][i]]; };
  let col = 0; const pivots = [];
  for (let row = 0; row < m && col < n; row++) {
    for (;;) { // reduce H[row][col..] to single nonzero at col
      let piv = -1; for (let j = col; j < n; j++) if (H[row][j] !== 0n && (piv < 0 || babs(H[row][j]) < babs(H[row][piv]))) piv = j;
      if (piv < 0) break;
      if (piv !== col) swap(piv, col);
      let done = true; for (let j = col + 1; j < n; j++) if (H[row][j] !== 0n) { const q = H[row][j] / H[row][col]; colOp(j, col, q); if (H[row][j] !== 0n) done = false; }
      if (done) break;
    }
    if (H[row][col] !== 0n) { pivots.push([row, col]); col++; }
  }
  // solve H y = b with y[col] for pivot columns (lower-triangular structure)
  const y = new Array(n).fill(0n);
  for (let row = 0; row < m; row++) {
    let s = b[row]; for (let j = 0; j < n; j++) s -= H[row][j] * y[j];
    const pv = pivots.find(p => p[0] === row);
    if (!pv) { if (s !== 0n) return null; continue; }
    const [, c] = pv; if (s % H[row][c] !== 0n) return null; y[c] = s / H[row][c];
    // verify later rows consistency handled as we go
  }
  const particular = U.map(r => r.reduce((s, u, j) => s + u * y[j], 0n));
  const basis = []; for (let j = col; j < n; j++) basis.push(U.map(r => r[j]));
  return { particular, basis };
}
/* Pell x^2 - D y^2 = 1 (and -1): fundamental solution via continued fractions */
function pellFundamental(D, deadline) {
  const a0 = isqrt(D); if (a0 * a0 === D) return null;
  let m = 0n, d = 1n, a = a0; let p0 = 1n, p1 = a0, q0 = 0n, q1 = 1n; let period = 0;
  for (let it = 0; deadline ? true : it < 200000; it++) {
    if (deadline && (it & 1023) === 1023 && Date.now() > deadline) throw new Error('TIMEOUT:the fundamental unit (continued fraction of √' + D + ')');
    if (p1 * p1 - D * q1 * q1 === 1n) return { x: p1, y: q1, minusOne: null, period };
    if (p1 * p1 - D * q1 * q1 === -1n) { const x = p1 * p1 + D * q1 * q1, yy = 2n * p1 * q1; return { x, y: yy, minusOne: { x: p1, y: q1 }, period }; }
    m = d * a - m; d = (D - m * m) / d; a = (a0 + m) / d; period++;
    [p0, p1] = [p1, a * p1 + p0]; [q0, q1] = [q1, a * q1 + q0];
  }
  return null;
}
/* x^2 - D y^2 = 1 with D = D0 f^2 (f > 1): (x, f y) solves X^2 - D0 Y^2 = 1 with f | Y, and those solutions are exactly the
   powers of eps0^k, where eps0 = x0 + y0 sqrt(D0) is D0's fundamental solution and k is the least power with f | y (the units
   of the order Z[f sqrt(D0)] form a subgroup). This finds k by arithmetic mod f, so a huge fundamental solution (the cattle
   problem's has 103273 digits) can be described by k, its digit count and its regulator without being computed. The full
   solution x, y is computed only when it has at most maxDigits digits. Returns null when D is squarefree or this does not apply. */
const log10Big = n => { const s = (n < 0n ? -n : n).toString(); return Math.log10(Number('0.' + s.slice(0, 17))) + s.length; };
function pellBySquare(D, deadline, maxDigits = 3000) {
  const fm = factor(D, 1500); if (!fm.complete) return null;
  let f = 1n; for (const [p, e] of fm.f) f *= p ** BigInt(Math.floor(e / 2));
  if (f === 1n) return null;
  const D0 = D / (f * f); if (isSquare(D0)) return null;
  const u0 = pellFundamental(D0, deadline); if (!u0) return null;
  const x0m = u0.x % f, y0m = u0.y % f, D0m = D0 % f; let X = x0m, Y = y0m, k = 1;
  while (Y !== 0n) {
    [X, Y] = [(X * x0m + D0m * Y * y0m) % f, (X * y0m + Y * x0m) % f]; k++;
    if (k > 4000000) return null;
    if (deadline && (k & 65535) === 0 && Date.now() > deadline) throw new Error('TIMEOUT:the order of the unit modulo ' + f);
  }
  const L0 = log10Big(u0.x) + Math.log10(2); // log10 of eps0 = x0 + y0 sqrt(D0), about 2 x0
  const log10eps = k * L0, digitsX = Math.floor(log10eps - Math.log10(2)) + 1, digitsY = Math.floor(log10eps - Math.log10(2) - 0.5 * Math.log10(Number(D))) + 1;
  const out = { D, D0, f, x0: u0.x, y0: u0.y, k, log10eps, R: log10eps * Math.LN10, digitsX, digitsY, x: null, y: null };
  if (digitsX <= maxDigits) { // binary powering in Z[sqrt D0]
    let rx = 1n, ry = 0n, bx = u0.x, by = u0.y, e = k;
    while (e > 0) { if (e & 1) [rx, ry] = [rx * bx + D0 * ry * by, rx * by + ry * bx]; [bx, by] = [bx * bx + D0 * by * by, 2n * bx * by]; e >>= 1; }
    out.x = rx; out.y = ry / f;
  }
  return out;
}
function sumTwoSquares(n, cap = 2000000n) { if (n < 0n) return []; const out = []; const r = isqrt(n); if (r > cap) return null; for (let x = 0n; x <= r; x++) { const y2 = n - x * x; if (y2 < x * x) break; const y = isqrt(y2); if (y * y === y2) out.push([x, y]); } return out; }

const GRECHUK_CERTS = [ // generated by certs/make_catalog.py
  {"eq": "y^3 - y = x^4 + 2*x - 2", "ids": [{"H": "y^2-(2*x+2)*y+4*x^2+3", "T": "2*x^5+x^4*y+18*x^4+8*x^3*y+8*x^2*y+32*x^2+8*x*y^2+8*x*y-8*x+4*y+8", "U": "x^4+8*x^3-2*x^2+12*x", "V": "2*x^3+2*x^2-4", "d": 1, "E": "28*x^2+18*x+18", "G": "-14*x^3-107*x^2+54*x-304", "c": "1216"}], "src": "Grechuk–Go, Proposition 6"},
  {"eq": "y^3 + y = x^4 + x + 4", "ids": [{"H": "y^2+y+2*x^2+4*x+5", "T": "4*x^4*y+12*x^4+64*x^3-8*x^2*y^2-8*x^2*y+128*x^2-16*x*y^2-12*x*y+124*x-12*y^2-4*y+52", "U": "2*x^4-x^2+5*x+7", "V": "2*x^3+11*x^2+15*x+7", "d": 3, "E": "-316*x^2-1304*x-445", "G": "316*x^3-434*x^2+304*x+615", "c": "1190"}], "src": "Grechuk–Go, Proposition 7"},
  {"eq": "2*x^4 + x - y^4 + 2*y + 1 = 0", "ids": [{"H": "2*y-3*x+2", "T": "2646*x^3+1764*x^2*y-5292*x^2+1176*x*y^2-2352*x*y+3528*x+784*y^3-784*y^2+784*y-2352", "U": "100*x-8", "V": "49*x^2-108*x+40", "d": -2, "E": "2602-1225*x", "G": "2500", "c": "79184"}], "src": "Grechuk–Go, Proposition 10"},
  {"eq": "y^3 + x*y = x^4 + 4", "ids": [{"H": "4*x^2+8*x+y^2+y+8", "T": "4*x^4*y+60*x^4+224*x^3-16*x^2*y^2-16*x^2*y+452*x^2-28*x*y^2-32*x*y+452*x-28*y^2-16*y+240", "U": "2*x^4-23*x^2-46*x-38", "V": "10*x^3+25*x^2+30*x+10", "d": 3, "E": "40*x^4*y+560*x^4+40*x^3*y+2640*x^3-160*x^2*y^2-400*x^2*y+5160*x^2-480*x*y^2-880*x*y+5360*x-320*y^2-480*y+2200", "G": "-8*x^5*y-112*x^5+12*x^4*y-248*x^4+32*x^3*y^2+100*x^3*y+288*x^3+16*x^2*y^2-24*x^2*y+1508*x^2-176*x*y^2-344*x*y+2240*x-160*y^2-240*y+1100", "J": "-660*x^3-660*x^2*y-1980*x^2-1980*x*y-1320*x-1320*y", "N": "165*x^2+495*x+330", "c": "1320", "nz": {"K": "-10", "L": "2*x-5", "S": "165*x^2+330*x+330"}}], "src": "Grechuk–Go, Proposition 8 (checkable certificate by Dot)"},
  {"eq": "y^3 + y^2 + x*y = x^4 + 1", "ids": [{"H": "x^2+2*x+2*y", "T": "x^4+4*x^3-2*x^2*y+2*x^2-4*x*y+4*y^2+4*y", "U": "x^3+3*x^2+2", "V": "2-3*x^2", "d": 1, "E": "54-9*x", "G": "-3*x^2+9*x+52", "c": "212"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + x*y = x^4 + x + 3", "ids": [{"H": "2*x^2+2*x*y-5*x+y^2-4*y+6", "T": "-2*x^5+x^4*y+8*x^4-4*x^3*y-20*x^3+2*x^2*y^2+18*x^2*y+42*x^2-10*x*y^2-31*x*y-58*x+10*y^2+27*y+48", "U": "x^4-2*x^3+2*x^2-3*x+11", "V": "2*x^3-6*x^2+14*x-8", "d": 2, "E": "260*x^2-388*x+1418", "G": "-130*x^3+64*x^2-255*x+463", "c": "11894"}, {"H": "4*x^2+4*x+4*y^2+5*y+3", "T": "256*x^4*y-64*x^4-256*x^2*y^2-320*x^2*y+384*x^2-64*x*y+80*x+208*y^2+528*y-816", "U": "32*x^4-44*x^2+8*x-40", "V": "52-64*x^2", "d": 2, "E": "-2048*x-13984", "G": "-1024*x^3-6992*x^2+576*x+3677", "c": "750564"}], "src": "Grechuk–Go, Table 2 (two identities)"},
  {"eq": "y^3 + x*y = x^4 - x - 3", "ids": [{"H": "x^2+4*x+2*y+1", "T": "x^4+8*x^3-2*x^2*y+18*x^2-8*x*y+12*x+4*y^2-2*y+1", "U": "x^3+6*x^2+25*x+22", "V": "3*x^2+14*x+13", "d": -3, "E": "-195*x-691", "G": "65*x^2+317*x+1246", "c": "996"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + x*y = x^4 + x - 3", "ids": [{"H": "8*x^2+2*x*y-2*x+y^2+4*y+11", "T": "-2*x^5+x^4*y+60*x^4-16*x^3*y-44*x^3-4*x^2*y^2-28*x^2*y+199*x^2+19*x*y^2-13*x*y-48*x+5*y^2-47*y+133", "U": "x^4-20*x^3+14*x^2-40*x+24", "V": "5*x^3+11*x^2+10*x+22", "d": 2, "E": "25", "G": "111-5*x", "c": "1521", "Rf": ["x^2+2"]}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + x*y + y = x^4 - x + 1", "ids": [{"H": "-4*x+2*y+5", "T": "16*x^2+8*x*y-36*x+4*y^2-10*y+29", "U": "8*x-11", "V": "2*x^2-8*x+4", "d": 2, "E": "8*x-21", "G": "-32", "c": "103"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + y^2 = x^4 + x + 4", "ids": [{"H": "2*x+y+3", "T": "16*x^2-8*x*y+40*x+4*y^2-8*y+24", "U": "2*x^2+8*x+9", "V": "2*x+1", "d": 7, "E": "2", "G": "-2*x-7", "c": "11"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 - y^2 = x^4 + 2*x + 2", "ids": [{"H": "x^2-2*x+2*y-3", "T": "x^4-4*x^3-2*x^2*y+4*x*y+8*x+4*y^2+2*y+3", "U": "x^3-3*x^2+11*x-5", "V": "3*x^2-8*x+3", "d": -2, "E": "123*x-265", "G": "-41*x^2+102*x-403", "c": "116"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + y^2 = x^4 + 2*x - 2", "ids": [{"H": "x^2-2*x-2*y+1", "T": "x^4-4*x^3+2*x^2*y+8*x^2-4*x*y-8*x+4*y^2+6*y+3", "U": "x^3-3*x^2+3*x-5", "V": "x^2+1", "d": -6, "E": "-x-1", "G": "x^2-2*x-1", "c": "4"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 - y^2 + x*y = x^4 + 2", "ids": [{"H": "x^2+5*x-2*y+5", "T": "4*x^4+40*x^3+8*x^2*y+132*x^2+40*x*y+176*x+16*y^2+24*y+60", "U": "2*x^3+15*x^2+35*x+19", "V": "3*x^2+3*x+5", "d": -5, "E": "-63*x-72", "G": "42*x^2+321*x+704", "c": "2152"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + y = x^4 + x + 6", "ids": [{"H": "3*x^2-x*y+6*x+2*y^2+2*y+8", "T": "8*x^5+16*x^4*y+20*x^4+12*x^3*y+144*x^3-20*x^2*y^2+300*x^2-64*x*y^2+304*x-32*y^2+32*y+64", "U": "5*x^4+11*x^3+13*x^2+8", "V": "x^4-3*x^3-13*x^2-20*x-8", "d": 7, "E": "1291*x^3-8713*x^2-543*x+43012", "G": "-6455*x^3+9999*x^2+27857*x-11360", "c": "434976"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + y = x^4 + x - 6", "ids": [{"H": "3*x^2+2*x*y-3*x+y^2+y+5", "T": "-8*x^5+4*x^4*y+32*x^4-24*x^3*y-72*x^3+4*x^2*y^2+12*x^2*y+140*x^2+28*x*y^2-24*x*y-36*x-12*y^2-44*y+92", "U": "2*x^4-10*x^3+11*x^2-19*x-11", "V": "4*x^3-3*x^2+9*x-15", "d": 3, "E": "-1028*x^2-4525*x-27889", "G": "514*x^3+78*x^2+4361*x-57139", "c": "1163864"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + y = x^4 + 2*x + 4", "ids": [{"H": "-2*x+y+2", "T": "4*x^2+2*x*y-8*x+y^2-2*y+5", "U": "x^2-4*x+8", "V": "2*x-5", "d": -2, "E": "4", "G": "3-2*x", "c": "17"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + x*y = x^4 + x + 4", "ids": [{"H": "y-1", "T": "x+y^2+y+1", "U": "x^2", "V": "1", "d": 3, "E": "0", "G": "1", "c": "1"}, {"H": "4*x+2*y+3", "T": "32*x^2-16*x*y+56*x+8*y^2-12*y+18", "U": "4*x^2+16*x+8", "V": "3", "d": 6, "E": "0", "G": "1", "c": "3"}], "src": "Grechuk–Go, Table 2 (two identities)"},
  {"eq": "y^3 + x*y = x^4 - x - 4", "ids": [{"H": "x^2+x*y+y^2-2*y+4", "T": "-4*x^5+4*x^4*y+12*x^4-4*x^3*y-4*x^3+8*x^2*y+24*x^2-12*x*y^2-20*x*y-8*x+16*y+32", "U": "2*x^4-2*x^3-2*x^2-7*x-4", "V": "2*x^3+5*x-4", "d": 3, "E": "-94*x^2-152*x-171", "G": "94*x^3+58*x^2-310*x-609", "c": "3120"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + x*y = x^4 + x^2 + 2", "ids": [{"H": "-4*x+2*y+1", "T": "32*x^2+16*x*y-8*x+8*y^2-4*y+2", "U": "4*x^2-16*x+14", "V": "12*x-9", "d": -2, "E": "12", "G": "13-4*x", "c": "51"}, {"H": "20*x+10*y-19", "T": "4000*x^2-2000*x*y-6600*x+1000*y^2+1900*y+3610", "U": "100*x^2+400*x-110", "V": "40*x-17", "d": -210, "E": "16", "G": "-40*x-177", "c": "1249"}], "src": "Grechuk–Go, Table 2 (two identities)"},
  {"eq": "y^3 + y^2 + y = x^4 + x + 2", "ids": [{"H": "2*x^2-x*y+7*x+y^2+7", "T": "4*x^5+4*x^4*y+20*x^4+8*x^3*y+120*x^3-4*x^2*y^2+32*x^2*y+336*x^2-24*x*y^2+36*x*y+408*x-24*y^2+12*y+180", "U": "2*x^4+5*x^3+31*x^2+57*x+39", "V": "x^3+x^2-x-3", "d": -21, "E": "x^2+28*x-35", "G": "-2*x^3-59*x^2-44*x-771", "c": "948"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 + y^2 - y = x^4 + x + 2", "ids": [{"H": "x+2*y+2", "T": "32*x^2-64*x*y+64*x+128*y^2-128", "U": "16*x^2+x+2", "V": "3*x+6", "d": 7, "E": "3", "G": "31-16*x", "c": "192"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 - y = x^4 - x^2 + x + 2", "ids": [{"H": "x^2+x+y", "T": "4*x^4+8*x^3-4*x^2*y+4*x^2-4*x*y+4*y^2-4", "U": "2*x^3+3*x^2+1", "V": "x^2-1", "d": 7, "E": "2-x", "G": "2*x^2-x-4", "c": "6"}, {"H": "3*x+8*y+2", "T": "36*x^2-96*x*y+48*x+256*y^2-64*y-240", "U": "5*x^2-13*x-58", "V": "17*x^2+x-6", "d": 7, "E": "1921*x-8013", "G": "3859-565*x", "c": "441600"}], "src": "Grechuk–Go, Table 2 (two identities)"},
  {"eq": "y^3 - y = x^4 - x^2 + x - 2", "ids": [{"H": "x^2+x-2*y-3", "T": "4*x^4+8*x^3+8*x^2*y-20*x^2+8*x*y-24*x+16*y^2-24*y+20", "U": "2*x^3+3*x^2-15*x-7", "V": "x^2-5*x-3", "d": -5, "E": "39-7*x", "G": "14*x^2+13*x-115", "c": "72"}], "src": "Grechuk–Go, Table 2"},
  {"eq": "y^3 - y = x^4 + 2*x - 2", "ids": [{"H": "4*x^2+y^2+y*(-2*x-2)+3", "T": "2*x^5+x^4*y+18*x^4+8*x^3*y+8*x^2*y+32*x^2+8*x*y^2+8*x*y-8*x+4*y+8", "U": "x^4+8*x^3-2*x^2+12*x", "V": "-2*x^3-2*x^2+4", "d": 1, "E": "28*x^2+18*x+18", "G": "14*x^3+107*x^2-54*x+304", "c": "1216"}], "src": "found by certs/grechuk_search.py"},
  {"eq": "y^3 + y = x^4 + x + 4", "ids": [{"H": "5*x^2+7*x+y^2+y+5", "T": "x^4*y+24*x^4+70*x^3-5*x^2*y^2-5*x^2*y+89*x^2-7*x*y^2-6*x*y+55*x-3*y^2-y+13", "U": "x^4+x^2+x-1", "V": "-6*x^3-14*x^2-13*x-4", "d": 3, "E": "-16230*x^2-25366*x-19633", "G": "-2705*x^3+2084*x^2-4979*x+1973", "c": "11741"}], "src": "found by certs/grechuk_search.py"},
  {"eq": "y^3 + x*y = x^4 + x - 3", "ids": [{"H": "2*x^2+2*x*y-2*x+y^2+4", "T": "-2*x^5+x^4*y+4*x^4-4*x^3*y-8*x^3+2*x^2*y^2+4*x^2*y+23*x^2+3*x*y^2-7*x*y-18*x-4*y^2-3*y+16", "U": "x^4-2*x^3-5*x-1", "V": "-3*x^3+3*x^2-3*x+6", "d": 2, "E": "-18*x^2+30*x-15", "G": "-6*x^3+16*x^2-3*x+9", "c": "69"}], "src": "found by certs/grechuk_search.py"},
  {"eq": "y^3 + x*y + y = x^4 - x + 1", "ids": [{"H": "4*x^2-6*x+y^2+y*(2*x-2)+3", "T": "-2*x^5+x^4*y+18*x^4-8*x^3*y-52*x^3+20*x^2*y+63*x^2-x*y^2-19*x*y-36*x+2*y^2+7*y+10", "U": "x^4-8*x^3+18*x^2-12*x+1", "V": "-x^3+6*x^2-10*x+4", "d": 2, "E": "-12*x^2+52*x-39", "G": "-12*x^3+76*x^2-95*x+14", "c": "17"}], "src": "found by certs/grechuk_search.py"},
  {"eq": "y^3 + y = x^4 + 2*x + 4", "ids": [{"H": "2*x^2-6*x+y^2+y*(2*x-3)+7", "T": "-2*x^5+x^4*y+7*x^4-4*x^3*y-24*x^3+2*x^2*y^2+18*x^2*y+60*x^2-6*x*y^2-30*x*y-86*x+3*y^2+25*y+57", "U": "x^4-2*x^3+15*x^2-12*x+39", "V": "-2*x^3-3*x^2-23", "d": -2, "E": "-5420*x^2-15268*x+2221", "G": "-2710*x^3+1851*x^2-27048*x-12474", "c": "373521"}], "src": "found by certs/grechuk_search.py"},
];
/* ================= Quadratic certificates (Grechuk–Go, arXiv:2610.18916) =================
   For F(x, y) = 0: polynomials H, T, U, V and d with H·T ≡ U² + d·V² (mod F). On an integer solution HT = U² + dV² ≠ 0;
   if the part H_0 of |H| prime to 2d always lies in the classes of Corollary 3 (Jacobi(−d, H_0) = −1), some odd prime p
   with Jacobi(−d, p) = −1 divides H, T, U and V (Proposition 2). A Bézout identity E·U + G·V ≡ c (mod F) leaves only the
   primes dividing c, and for each of them F ≡ H ≡ T ≡ U ≡ V ≡ 0 (mod p) has no solution. Every step is checked here.   */
const GG_COND = { '1': { M: 4, bad: [3], text: 'H₀ ≡ 3 (mod 4)' }, '2': { M: 8, bad: [5, 7], text: 'H₀ ≡ 5, 7 (mod 8)' }, '-2': { M: 8, bad: [3, 5], text: 'H₀ ≡ 3, 5 (mod 8)' }, '3': { M: 3, bad: [2], text: 'H₀ ≡ 2 (mod 3)' }, '-3': { M: 12, bad: [5, 7], text: 'H₀ ≡ 5, 7 (mod 12)' } };
function polyOf(s, ren) { // a polynomial string -> Map over Q, variables renamed by ren
  const p = parseEquation(String(s) + ' = 0'); if (!p.ok || p.expo || !pIsConst(p.rf.d)) throw new Error('bad certificate polynomial ' + s);
  const out = new Map(); for (const [k, c] of p.rf.n) { const m = keyToMono(k), o = {}; for (const v in m) o[ren[v] || v] = m[v]; out.set(monoToKey(o), c); } return out;
}
const degIn1 = (p, v) => { let d = -1; for (const k of p.keys()) d = Math.max(d, keyToMono(k)[v] || 0); return d; };
function reduceModF(A, F, yv) { // remainder of A on division by F as polynomials in yv (F's leading coefficient in yv a constant)
  const n = degIn1(F, yv); const lead = new Map(); for (const [k, c] of F) if ((keyToMono(k)[yv] || 0) === n) lead.set(k, c);
  if (lead.size !== 1 || keyToMono([...lead.keys()][0])[yv] !== n || Object.keys(keyToMono([...lead.keys()][0])).length !== 1) throw new Error('F must have a constant leading coefficient in ' + yv);
  const lc = [...lead.values()][0];
  let guard = 0;
  for (;;) {
    const k = degIn1(A, yv); if (k < n) return A;
    if (++guard > 400) throw new Error('reduction did not terminate');
    let top = new Map(); for (const [key, c] of A) { const m = keyToMono(key); if ((m[yv] || 0) === k) { const o = Object.assign({}, m); o[yv] = k - n; top.set(monoToKey(o), rdiv(c, lc)); } }
    A = padd(A, pneg(pmul(top, F)));
  }
}
const pEvalMod = (p, vals, m) => { let s = 0n; for (const [k, c] of p) { if (c.d !== 1n) throw new Error('certificate polynomials must have integer coefficients'); const mo = keyToMono(k); let t = c.n % m; for (const v in mo) t = t * modpow(vals[v], BigInt(mo[v]), m) % m; s += t; } return ((s % m) + m) % m; };
function jacobi(a, n) { // Jacobi symbol (a/n), n odd positive
  a = ((a % n) + n) % n; let t = 1;
  while (a !== 0n) { while (a % 2n === 0n) { a /= 2n; const r = n % 8n; if (r === 3n || r === 5n) t = -t; } [a, n] = [n, a]; if (a % 4n === 3n && n % 4n === 3n) t = -t; a %= n; }
  return n === 1n ? t : 0;
}
// H > 0 on R^2: H = q y^2 + B(x) y + C(x), q > 0, with B^2 - 4qC of degree <= 2 in x and negative everywhere
function ggPositive(H, xv, yv) {
  if (degIn1(H, yv) !== 2) return false;
  const co = k => { const m = new Map(); for (const [key, c] of H) { const mo = keyToMono(key); if ((mo[yv] || 0) === k) { delete mo[yv]; m.set(monoToKey(mo), c); } } return m; };
  const q = co(2), B = co(1), C = co(0); if (!pIsConst(q) || pConstVal(q).n <= 0n) return false;
  const D = padd(pmul(B, B), pneg(pscale(C, rmul(R(4n), pConstVal(q)))));
  const dg = degIn1(D, xv); if (dg > 2) return false;
  const a2 = D.get(xv + '^2') || R(0n), a1 = D.get(xv + '^1') || R(0n), a0 = D.get('') || R(0n);
  if (dg <= 0) return a0.n < 0n;
  if (dg === 1) return false;
  return a2.n < 0n && rsub(rmul(a1, a1), rmul(R(4n), rmul(a2, a0))).n < 0n;
}
// one identity H·T = U² + d·V² per entry of cert.ids (a single-identity certificate may give its fields at the top level)
const ggIds = cert => cert.ids || [cert];
function ggCompile(p, xv, yv) { // integer polynomial in xv, yv -> terms for fast evaluation modulo m < 2^26
  return [...p].map(([k, c]) => { if (c.d !== 1n) throw new Error('certificate polynomials must have integer coefficients'); const mo = keyToMono(k);
    for (const v in mo) if (v !== xv && v !== yv) throw new Error('certificate polynomial in another variable'); return { c: c.n, i: mo[xv] || 0, j: mo[yv] || 0, cm: new Map() }; });
}
function ggEv(cp, a, b, m) {
  let s = 0;
  for (const t of cp) { let c = t.cm.get(m); if (c === undefined) { const M = BigInt(m); c = Number(((t.c % M) + M) % M); t.cm.set(m, c); }
    let v = c; for (let k = 0; k < t.i; k++) v = v * a % m; for (let k = 0; k < t.j; k++) v = v * b % m; s = (s + v) % m; }
  return s;
}
function ggSolsMod(Fc, p, a, cap = 400000) { // every (x, y) mod p^a with F ≡ 0, lifted one power of p at a time
  let cur = []; for (let x = 0; x < p; x++) for (let y = 0; y < p; y++) if (ggEv(Fc, x, y, p) === 0) cur.push([x, y]);
  let m = p;
  for (let k = 1; k < a; k++) { const M = m * p, nx = [];
    for (const [x, y] of cur) for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) { const X = x + i * m, Y = y + j * m; if (ggEv(Fc, X, Y, M) === 0) { nx.push([X, Y]); if (nx.length > cap) return null; } }
    cur = nx; m = M; }
  return cur;
}
const ggSqf = n => { let s = n < 0n ? -1n : 1n; n = babs(n); for (let p = 2n; p * p <= n; p++) { let k = 0; while (n % p === 0n) { n /= p; k++; } if (k % 2) s *= p; } return s * n; };
const ggPrimes = n => { n = babs(n); const out = []; for (let p = 2n; p * p <= n; p++) if (n % p === 0n) { out.push(p); while (n % p === 0n) n /= p; } if (n > 1n) out.push(n); return out; };
const ggV = (n, p) => { let k = 0; n = babs(n); while (n !== 0n && n % p === 0n) { n /= p; k++; } return k; };
function ggInv(a, m) { a = ((a % m) + m) % m; let [r0, r1, s0, s1] = [m, a, 0, 1]; while (r1) { const q = Math.floor(r0 / r1); [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return ((s0 % m) + m) % m; }
// The sign of H = αy + β(x) on every integer solution, for F monic cubic in y: for |x| ≥ X0 the cubic in y has one real root
// (negative discriminant) and F(x, −β/α) has a fixed sign, which puts that root on one side of H = 0; for |x| < X0 every
// integer solution is found and checked. Returns { sign: ±1, X0 } or null.
function ggSignLinear(F, H, xv, yv) {
  if (degIn1(H, yv) !== 1 || degIn1(F, yv) !== 3) return null;
  const coIn = (p, v, k) => { const m = new Map(); for (const [key, c] of p) { const mo = keyToMono(key); if ((mo[v] || 0) === k) { delete mo[v]; m.set(monoToKey(mo), c); } } return m; };
  const xOnly = p => [...p.keys()].every(k => Object.keys(keyToMono(k)).every(v => v === xv));
  const al = coIn(H, yv, 1), be = coIn(H, yv, 0); if (!pIsConst(al) || !xOnly(be)) return null;
  const f = [0, 1, 2, 3].map(k => coIn(F, yv, k)); if (!f.every(xOnly) || !pIsConst(f[3])) return null;
  const l3 = pConstVal(f[3]); if (!(l3.d === 1n && (l3.n === 1n || l3.n === -1n))) return null;
  const fs = f.map(q => pscale(q, l3)); // monic
  const alpha = pConstVal(al); const Y0 = pscale(be, rneg(rdiv(R(1n), alpha)));
  let g = new Map(), pw = pconst(R(1n)); for (let k = 0; k <= 3; k++) { g = padd(g, pmul(fs[k], pw)); pw = pmul(pw, Y0); }
  const [c, b, a] = [fs[0], fs[1], fs[2]]; const sc = (p, n) => pscale(p, R(BigInt(n)));
  const disc = padd(padd(padd(sc(pmul(pmul(a, b), c), 18), sc(pmul(pmul(pmul(a, a), a), c), -4)), padd(pmul(pmul(a, a), pmul(b, b)), sc(pmul(pmul(b, b), b), -4))), sc(pmul(c, c), -27));
  const arr = p => { const n = degIn1(p, xv); const out = []; for (let i = 0; i <= Math.max(n, 0); i++) out.push(p.get(i === 0 ? '' : xv + '^' + i) || R(0n)); return out; };
  const ends = p => { const A = arr(p); const n = A.length - 1; const s = A[n].n > 0n ? 1 : A[n].n < 0n ? -1 : 0; return [s, n % 2 ? -s : s]; };
  const cauchy = p => { const A = arr(p); const n = A.length - 1; if (n <= 0) return 1n; let m = R(0n); for (let i = 0; i < n; i++) { const q = rdiv(A[i], A[n]); const aq = q.n < 0n ? rneg(q) : q; if (aq.n * m.d > m.n * aq.d) m = aq; } return 2n + m.n / m.d; };
  const [d1, d2] = ends(disc); if (d1 !== -1 || d2 !== -1) return null;
  const [g1, g2] = ends(g); if (!g1 || g1 !== g2) return null;
  const sign = (alpha.n > 0n ? 1 : -1) * (g1 < 0 ? 1 : -1); // monic: F(Y0) < 0 puts the root above Y0
  const X0 = cauchy(g) > cauchy(disc) ? cauchy(g) : cauchy(disc); if (X0 > 20000n) return null;
  const ev = (p, x) => { let s = R(0n); for (const [key, cf] of p) s = radd(s, rmul(cf, R(x ** BigInt(keyToMono(key)[xv] || 0)))); return s; };
  for (let x = -X0; x <= X0; x++) { // every integer root y of the monic cubic in y at this x
    const [C, B, A] = [0, 1, 2].map(k => ev(fs[k], x)); if (C.d !== 1n || B.d !== 1n || A.d !== 1n) return null;
    const fy = y => ((y + A.n) * y + B.n) * y + C.n;
    const roots = []; const cand = new Set();
    const D = Number(A.n) ** 2 - 3 * Number(B.n); const crit = D >= 0 ? [(-Number(A.n) - Math.sqrt(D)) / 3, (-Number(A.n) + Math.sqrt(D)) / 3] : [];
    const Ry = 2n + [A.n, B.n, C.n].reduce((m, v) => (v < 0n ? -v : v) > m ? (v < 0n ? -v : v) : m, 0n);
    const cuts = [-Ry]; for (const cp of crit) { const k = BigInt(Math.floor(cp)); for (let t = k - 3n; t <= k + 3n; t++) cand.add(t); cuts.push(k - 3n, k + 4n); } cuts.push(Ry);
    for (const t of cand) if (fy(t) === 0n) roots.push(t);
    for (let i = 0; i + 1 < cuts.length; i += 2) { let lo = cuts[i], hi = cuts[i + 1]; if (lo > hi) continue; // monotone here
      let flo = fy(lo), fhi = fy(hi); if (flo === 0n) roots.push(lo); if (fhi === 0n) roots.push(hi); if ((flo < 0n) === (fhi < 0n) || flo === 0n || fhi === 0n) continue;
      while (hi - lo > 1n) { const mid = (lo + hi) / 2n; const fm = fy(mid); if (fm === 0n) { roots.push(mid); break; } if ((fm < 0n) === (flo < 0n)) { lo = mid; flo = fm; } else hi = mid; } }
    for (const y of roots) { const h = radd(rmul(alpha, R(y)), ev(be, x)); if ((h.n > 0n ? 1 : h.n < 0n ? -1 : 0) !== sign) return null; }
  }
  return { sign, X0 };
}
function ggNoIntRoot(S, xv) { // a nonzero integer polynomial in xv with no integer root (rational root theorem)
  const deg = degIn1(S, xv); if (S.size === 0) return false; if (deg <= 0) return true;
  const co = i => { const r = S.get(i === 0 ? '' : xv + '^' + i); return r ? r.n : 0n; };
  let lo = 0; while (co(lo) === 0n) lo++; if (lo > 0) return false; // x = 0 is a root
  const c0 = babs(co(0)); if (c0 > 10n ** 12n) return false;
  const ev = x => { let v = 0n; for (let i = deg; i >= 0; i--) v = v * x + co(i); return v; };
  for (let a = 1n; a * a <= c0; a++) if (c0 % a === 0n) for (const r of [a, c0 / a]) if (ev(r) === 0n || ev(-r) === 0n) return false;
  return true;
}
function ggVerify(P, cert, ren) {
  const fail = why => ({ ok: false, why });
  if (P.eqs.length !== 1 || P.vars.length !== 2 || P.domain !== 'Z') return fail('needs one equation in two variables over Z');
  const xv = ren.x, yv = ren.y;
  const F = new Map(P.eqs[0].terms.map(t => [monoToKey(Object.fromEntries(P.vars.map((v, i) => [v, t.e[i]]))), R(t.c)]));
  const Fc = ggCompile(F, xv, yv);
  const ids = []; const tag = k => (ggIds(cert).length > 1 ? ' (identity ' + (k + 1) + ')' : '');
  // 1. each identity and its Bezout identity, modulo F; the common factor R of U and V
  for (const [k, c] of ggIds(cert).entries()) {
    const [H, T, U, V, E, G] = ['H', 'T', 'U', 'V', 'E', 'G'].map(key => polyOf(c[key], ren));
    const d = BigInt(c.d), cc = BigInt(c.c); if (d === 0n) return fail('d = 0');
    if (-d > 0n && isqrt(-d) ** 2n === -d) return fail('−d is a square' + tag(k));
    const Rf = (c.Rf || []).map(s => polyOf(s, ren)); let Rp = pconst(R(1n)); for (const f of Rf) Rp = pmul(Rp, f);
    if (reduceModF(padd(pmul(H, T), pneg(padd(pmul(U, U), pscale(pmul(V, V), R(d))))), F, yv).size) return fail('H·T − U² − dV² is not a multiple of the equation' + tag(k));
    // optional J·H + N·T in the prime-support identity: then U = V = 0 is excluded by a separate identity K·U + L·V ≡ S (mod F),
    // S a polynomial in x with no integer root
    const J = c.J ? polyOf(c.J, ren) : new Map(), N = c.N ? polyOf(c.N, ren) : new Map();
    for (const q of [E, G, J, N]) for (const c of q.values()) if (c.d !== 1n) return fail('E, G, J and N must have integer coefficients' + tag(k));
    if (cc === 0n || reduceModF(padd(padd(padd(pmul(E, U), pmul(G, V)), padd(pmul(J, H), pmul(N, T))), pneg(pscale(Rp, R(cc)))), F, yv).size) return fail('E·U + G·V' + (c.J || c.N ? ' + J·H + N·T' : '') + ' − c·R is not a multiple of the equation' + tag(k));
    if (c.J || c.N) {
      if (!c.nz) return fail('with J·H + N·T, a nonvanishing identity for U and V is required' + tag(k));
      const [K, Lq, Sq] = ['K', 'L', 'S'].map(key => polyOf(c.nz[key], ren));
      for (const q of [K, Lq, Sq]) for (const c of q.values()) if (c.d !== 1n) return fail('K, L and S must have integer coefficients' + tag(k));
      if (reduceModF(padd(padd(pmul(K, U), pmul(Lq, V)), pneg(Sq)), F, yv).size) return fail('K·U + L·V − S is not a multiple of the equation' + tag(k));
      if (degIn1(Sq, yv) > 0 || [...Sq.keys()].some(key => Object.keys(keyToMono(key)).some(v => v !== xv))) return fail('S must be a polynomial in ' + xv + tag(k));
      if (!ggNoIntRoot(Sq, xv)) return fail('S can vanish at an integer' + tag(k));
    }
    const extra = []; // primes that can divide a quadratic factor of R and still have Jacobi(−d, p) = −1
    for (const f of Rf) {
      if (degIn1(f, yv) > 0 || degIn1(f, xv) !== 2) return fail('a common factor of U and V must be a quadratic in ' + xv);
      const co = i => { const r = f.get(i === 0 ? '' : xv + '^' + i) || R(0n); if (r.d !== 1n) throw new Error('R'); return r.n; };
      const D = co(1) * co(1) - 4n * co(2) * co(0);
      if (ggSqf(D) !== ggSqf(-d)) return fail('a common factor of U and V can have prime divisors with (−d/p) = −1' + tag(k));
      extra.push(...ggPrimes(2n * co(2) * D));
    }
    const sg = ggPositive(H, xv, yv) ? { sign: 1, how: 'definite' } : ggSignLinear(F, H, xv, yv);
    ids.push({ k, c, H, T, U, V, d, cc, extra, Hc: ggCompile(H, xv, yv), sign: sg ? sg.sign : 0, signHow: sg ? (sg.how || 'curve') : null, X0: sg && sg.X0 });
  }
  // 2. on every solution, some identity has Jacobi(−d, H₀) = −1, H₀ the part of |H| prime to 2d: checked on all solutions
  //    modulo p^a for the primes p | 2d (solutions mod a product are exactly the tuples of solutions mod each factor)
  const pset = new Map(); // p -> exponent a
  for (const I of ids) { // the character n -> Jacobi(−d, n) has conductor f | 4|d|; H₀ mod f and the parity of v_q (q | 2d, q ∤ f, χ(q) = −1) decide it
    const M = 4 * Number(babs(I.d)), dn = Number(babs(I.d)), qs = ggPrimes(2n * I.d).map(Number);
    const ok = n => qs.every(q => n % q !== 0);
    const J = n => Number(jacobi(-I.d, BigInt(n)));
    let f = M; for (const g of [...Array(M).keys()].map(i => i + 1).filter(g => M % g === 0)) { let good = true;
      for (let n = 1; n <= 2 * M && good; n++) if (ok(n)) for (let m = n + g; m <= 2 * M + g; m += g) if (ok(m)) { if (J(m) !== J(n)) good = false; break; }
      if (good) { f = g; break; } }
    const fp = ggPrimes(BigInt(f)).map(Number);
    const lift = r => { let n = r; while (!ok(n)) n += f; return n; }; // n ≡ r (mod f), n coprime to 2d
    I.f = f; I.tab = new Map(); for (let r = 1; r <= f; r++) if (fp.every(p => r % p !== 0)) I.tab.set(r % f, J(lift(r)));
    I.loc = new Map();
    for (const q of qs) {
      if (fp.includes(q)) { let e = 0, t = f; while (t % q === 0) { t /= q; e++; } I.loc.set(BigInt(q), e); }
      else if (I.tab.get(q % f) === -1) I.loc.set(BigInt(q), 0); // only the parity of v_q matters
    }
    for (const [p, e] of I.loc) pset.set(p, Math.max(pset.get(p) || 0, e + (p === 2n ? 4 : 3)));
  }
  const perPrime = [];
  for (const [p, a] of pset) {
    const pn = Number(p); if (pn ** a >= 2 ** 26) return fail('modulus too large');
    const sols = ggSolsMod(Fc, pn, a); if (!sols) return fail('too many solutions modulo ' + pn + '^' + a);
    if (!sols.length) return fail('no solutions modulo ' + pn + '^' + a); // a congruence obstruction settles it elsewhere
    const seen = new Map(); let maxK = a, work = 0; const maxA = Math.min(a + 8, Math.floor(25 / Math.log2(pn)));
    const local = (x, y, k) => { // H's p-adic valuation and unit part, lifting further where H is too divisible to tell
      const m = pn ** k; let deep = false;
      const row = ids.map(I => { if (!I.loc.has(p)) return null; const e = I.loc.get(p); const h = ggEv(I.Hc, x, y, m); if (h === 0) { deep = true; return 'u'; }
        let v = 0, t = h; while (t % pn === 0) { t /= pn; v++; } if (v + e > k) { deep = true; return 'u'; } return e === 0 ? [v % 2, 0] : [v, t % pn ** e]; });
      if (deep && k < maxA && ++work < 200000) { maxK = Math.max(maxK, k + 1); const M = m * pn;
        for (let i = 0; i < pn; i++) for (let j = 0; j < pn; j++) { const X = x + i * m, Y = y + j * m; if (ggEv(Fc, X, Y, M) === 0) local(X, Y, k + 1); }
        return; }
      seen.set(JSON.stringify(row), row);
    };
    for (const [x, y] of sols) local(x, y, a);
    perPrime.push({ p: pn, a: maxK, rows: [...seen.values()] });
  }
  const total = perPrime.reduce((s, q) => s * q.rows.length, 1); if (total > 200000) return fail('too many local classes');
  const chi = (I, pick, s) => { // Jacobi(−d, H₀) from the local data (sign s of H), or 0 if not determined
    let n = 0, mod = 1, sg = 1;
    for (const [p, e] of I.loc) { const pn = Number(p); const r = pick.get(pn)[I.k]; if (r === 'u') return 0;
      if (e === 0) { if (r[0] % 2) sg = -sg; continue; }
      const pe = pn ** e; let val = ((s * r[1]) % pe + pe) % pe;
      for (const [q, eq] of I.loc) if (q !== p && eq > 0) { const qn = Number(q); const vq = pick.get(qn)[I.k]; if (vq === 'u') return 0; for (let k = 0; k < vq[0]; k++) val = val * ggInv(qn, pe) % pe; }
      while ((n % pe + pe) % pe !== val) n += mod; mod *= pe; }
    if (mod !== I.f) throw new Error('modulus');
    return sg * I.tab.get(n % I.f);
  };
  const used = new Set(); let combos = 0;
  const rec = (k, pick) => {
    if (k === perPrime.length) { combos++;
      const I = ids.find(I => (I.sign ? [I.sign] : [1, -1]).every(s => chi(I, pick, s) === -1)); if (!I) return false; used.add(I.k); return true; }
    for (const row of perPrime[k].rows) { pick.set(perPrime[k].p, row); if (!rec(k + 1, pick)) return false; }
    return true;
  };
  if (!rec(0, new Map())) return fail('on some solutions modulo ' + perPrime.map(q => q.p + '^' + q.a).join(', ') + ' no identity has Jacobi(−d, H₀) = −1');
  // 3. Proposition 2: an odd prime p with Jacobi(−d, p) = −1 divides H, T, U and V, hence c (or a factor of R, see above);
  //    for each candidate, F, H, T, U, V have no common zero modulo p
  for (const I of ids) {
    const fc = factor(babs(I.cc)); if (!fc.complete) return fail('could not factor c');
    const cand = [...new Set([...fc.f.keys(), ...I.extra].map(String))].map(BigInt);
    I.primes = cand.filter(p => p % 2n === 1n && I.d % p !== 0n && jacobi(-I.d, p) === -1).sort((a, b) => (a < b ? -1 : 1));
    const [Tc, Uc, Vc] = [I.T, I.U, I.V].map(q => ggCompile(q, xv, yv));
    for (const p of I.primes) {
      if (p > 5000n) return fail('prime ' + p + ' too large to check here');
      const pn = Number(p);
      for (let a = 0; a < pn; a++) for (let b = 0; b < pn; b++) if (ggEv(Fc, a, b, pn) === 0 && ggEv(I.Hc, a, b, pn) === 0 && ggEv(Uc, a, b, pn) === 0 && ggEv(Vc, a, b, pn) === 0 && ggEv(Tc, a, b, pn) === 0) return fail('common zero modulo ' + p + tag(I.k));
    }
  }
  const mods = perPrime.map(q => q.p + (q.a > 1 ? '^' + q.a : ''));
  return { ok: true, mods, combos, ids: ids.map(I => ({ d: Number(I.d), c: I.cc.toString(), primes: I.primes.map(String), sign: I.sign, signHow: I.signHow, X0: I.X0 != null ? I.X0.toString() : null, R: (I.c.Rf || []).length > 0, used: used.has(I.k) })) };
}
/* ================= Coupled reciprocity: Hilbert-symbol certificates =================
   For F(x, y) = 0 a certificate is a list of pairs (A, B) of integer polynomials (or nonzero constants) with
     A·TA ≡ UA² − B·VA² (mod F)   and, when B is not constant,   B·TB ≡ UB² − A·VB² (mod F),
   plus, when both are polynomials, L·A + M·B ≡ c (mod F), and for each identity either a constant V or a Bézout identity
   E·U + G·V ≡ c (mod F). On an integer solution with A, B ≠ 0 the Hilbert symbols (A, B)_v satisfy ∏_v (A, B)_v = 1.
   (1) Signs: A and B have a fixed sign on every integer solution (positive definite, or ggSignLinear), which gives
       (A, B)_∞. (2) An odd prime p outside S (2, and the primes of every constant, c and constant V) has (A, B)_p = 1:
       if p | A then p ∤ B (cross identity, or B constant), p does not divide both UA and VA, and A·TA = UA² − B·VA²
       makes B a square mod p (Lemma "good" of the Grechuk–Go proofs); the same with A and B exchanged.
   (3) At p in S, the solutions modulo p^k give the classes (valuation parity, unit mod p or mod 8) of A, B, TA, TB, hence
       (A, B)_p, also as (TA, B)_p or (A, TB)_p (A·TA = UA² − B·VA² ≠ 0 is a norm from Q(√B)), or 1 when one entry is a unit
       square; a solution where nothing can be read is lifted to p^(k+1). (4) No choice of the local vectors at the primes of
       S multiplies to the vector at ∞: a contradiction, so there is no integer solution.                                */
function hbClass(val, p, k) { // val = X mod p^k (Number, nonzero): { v, u } with u the unit mod p (odd) or mod 8, or null if unreadable
  if (val === 0) return null; let v = 0, t = val; while (t % p === 0) { t /= p; v++; }
  if (p === 2) { if (v > k - 3) return null; return { v, u: t % 8 }; }
  return { v, u: t % p };
}
function hbClassInt(n, p) { // exact class of a nonzero BigInt
  let v = 0; while (n % BigInt(p) === 0n) { n /= BigInt(p); v++; } const m = BigInt(p === 2 ? 8 : p); return { v, u: Number(((n % m) + m) % m) };
}
const hbLeg = (u, p) => Number(jacobi(BigInt(u), BigInt(p)));
const hbUnitSquare = (c, p) => c.v === 0 && (p === 2 ? c.u === 1 : hbLeg(c.u, p) === 1);
function hbSymbol(a, b, p) { // Hilbert symbol from the classes (Serre, Ch. III, Th. 1)
  if (p === 2) { const e = u => ((u - 1) / 2) % 2, w = u => ((u * u - 1) / 8) % 2; return ((e(a.u) * e(b.u) + a.v * w(b.u) + b.v * w(a.u)) % 2) ? -1 : 1; }
  let s = (a.v * b.v * ((p - 1) / 2)) % 2 ? -1 : 1; if (b.v % 2) s *= hbLeg(a.u, p); if (a.v % 2) s *= hbLeg(b.u, p); return s;
}
function hilbertVerify(P, cert, ren, sg = { x: 1, y: 1 }) {
  const fail = why => ({ ok: false, why });
  if (P.eqs.length !== 1 || P.vars.length !== 2 || P.domain !== 'Z') return fail('needs one equation in two variables over Z');
  const xv = ren.x, yv = ren.y;
  const F = new Map(P.eqs[0].terms.map(t => [monoToKey(Object.fromEntries(P.vars.map((v, i) => [v, t.e[i]]))), R(t.c)]));
  const Fc = ggCompile(F, xv, yv);
  const flip = p => { const o = new Map(); for (const [k, c] of p) { const m = keyToMono(k); const s = ((m[xv] || 0) % 2 && sg.x < 0 ? -1 : 1) * ((m[yv] || 0) % 2 && sg.y < 0 ? -1 : 1); o.set(k, s < 0 ? rneg(c) : c); } return o; };
  const Q = s => flip(polyOf(s, ren));
  const isC = p => pIsConst(p), cval = p => { const r = pConstVal(p); if (r.d !== 1n) throw new Error('constants must be integers'); return r.n; };
  const integral = p => [...p.values()].every(c => c.d === 1n);
  const zero = (p, what) => { if (reduceModF(p, F, yv).size) throw new Error(what + ' is not a multiple of the equation'); };
  const S = new Set([2n]); const addP = n => { for (const q of ggPrimes(n)) S.add(q); };
  const pairs = [];
  try {
    for (const [j, pr] of (cert.pairs || []).entries()) {
      const tag = cert.pairs.length > 1 ? ' (pair ' + (j + 1) + ')' : '';
      const A = Q(pr.A), B = Q(pr.B); if (![A, B].every(integral)) return fail('A and B must have integer coefficients' + tag);
      const side = (X, Y, id, nm) => { // X·T ≡ U² − Y·V² (mod F), and U, V never both divisible by a prime outside S
        if (!id) return null; const [T, U, V] = ['T', 'U', 'V'].map(k => Q(id[k])); if (![T, U, V].every(integral)) throw new Error('integer coefficients' + tag);
        zero(padd(padd(pmul(X, T), pneg(pmul(U, U))), pmul(Y, pmul(V, V))), nm + '·T' + nm + ' − U² + ' + (nm === 'A' ? 'B' : 'A') + '·V²' + tag);
        if (id.bez) { const [E, G] = ['E', 'G'].map(k => Q(id.bez[k])); const c = BigInt(id.bez.c); if (!c) throw new Error('c = 0');
          zero(padd(padd(pmul(E, U), pmul(G, V)), pneg(pconst(R(c)))), 'E·U + G·V − c' + tag); addP(c); }
        else if (isC(V) && cval(V) !== 0n) addP(cval(V)); else throw new Error('U and V need a Bézout identity' + tag);
        return { T, Tc: ggCompile(T, xv, yv) };
      };
      for (const [X, nm] of [[A, 'A'], [B, 'B']]) if (isC(X)) { if (cval(X) === 0n) return fail(nm + ' = 0' + tag); addP(cval(X)); }
      if (!isC(A) && !pr.ta) return fail('A is not constant: the identity for A is required' + tag);
      if (!isC(B) && !pr.tb) return fail('B is not constant: the identity for B is required' + tag);
      if (isC(A) && isC(B)) return fail('a pair of constants carries no information' + tag);
      const ta = side(A, B, pr.ta, 'A'), tb = side(B, A, pr.tb, 'B');
      if (!isC(A) && !isC(B)) { if (!pr.cross) return fail('A and B are both polynomials: a cross identity L·A + M·B ≡ c is required' + tag);
        const [L, M] = ['L', 'M'].map(k => Q(pr.cross[k])); const c = BigInt(pr.cross.c); if (!c) return fail('cross c = 0' + tag);
        zero(padd(padd(pmul(L, A), pmul(M, B)), pneg(pconst(R(c)))), 'L·A + M·B − c' + tag); addP(c); }
      const sign = X => { if (isC(X)) return cval(X) > 0n ? 1 : -1; if (ggPositive(X, xv, yv)) return 1; if (ggPositive(pneg(X), xv, yv)) return -1; const s = ggSignLinear(F, X, xv, yv); return s ? s.sign : 0; };
      const sA = sign(A), sB = sign(B); if (!sA || !sB) return fail('the sign of ' + (!sA ? 'A' : 'B') + ' on the curve is not determined' + tag);
      const txt = q => termsTextOf(Q(q), xv, yv), sideTxt = id => id && { T: txt(id.T), U: txt(id.U), V: txt(id.V) };
      const shown = { A: txt(pr.A), B: txt(pr.B), ta: sideTxt(pr.ta), tb: sideTxt(pr.tb), cross: pr.cross && { c: pr.cross.c } };
      pairs.push({ shown, j, A, B, Ac: isC(A) ? null : ggCompile(A, xv, yv), Bc: isC(B) ? null : ggCompile(B, xv, yv), Aint: isC(A) ? cval(A) : null, Bint: isC(B) ? cval(B) : null, ta, tb, sA, sB });
    }
  } catch (e) { return fail(e.message); }
  if (!pairs.length) return fail('no pairs');
  const inf = pairs.reduce((m, q, i) => m | (q.sA < 0 && q.sB < 0 ? 1 << i : 0), 0);
  const primes = [...S].sort((a, b) => (a < b ? -1 : 1)); if (primes.some(p => p > 2000n)) return fail('a prime of S is too large to check here');
  const local = [];
  for (const pb of primes) {
    const p = Number(pb), k0 = p === 2 ? 4 : 1, maxK = Math.max(k0 + 1, Math.floor(25 / Math.log2(p)));
    const sols = ggSolsMod(Fc, p, k0); if (!sols) return fail('too many solutions modulo ' + p);
    if (!sols.length) return fail('no solutions modulo ' + p + ' (a congruence obstruction settles it elsewhere)');
    const vecs = new Set(); let work = 0, deepest = k0;
    const symAt = (q, x, y, k, m) => { // (A, B)_p at a solution mod p^k, or 0 if it cannot be read there
      const cl = (int, cp) => int != null ? hbClassInt(int, p) : hbClass(ggEv(cp, x, y, m), p, k);
      const a = cl(q.Aint, q.Ac), b = cl(q.Bint, q.Bc);
      if ((a && hbUnitSquare(a, p)) || (b && hbUnitSquare(b, p))) return 1; // A, B ≠ 0 on the curve (signs)
      if (a && b) return hbSymbol(a, b, p);
      if (q.ta) { const t = hbClass(ggEv(q.ta.Tc, x, y, m), p, k); if (t && hbUnitSquare(t, p)) return 1; if (t && b) return hbSymbol(t, b, p); }
      if (q.tb) { const t = hbClass(ggEv(q.tb.Tc, x, y, m), p, k); if (t && hbUnitSquare(t, p)) return 1; if (t && a) return hbSymbol(a, t, p); }
      return 0;
    };
    const visit = (x, y, k) => {
      const m = p ** k; const s = pairs.map(q => symAt(q, x, y, k, m));
      if (s.some(v => v === 0)) {
        if (k >= maxK || ++work > 300000) throw new Error('a Hilbert symbol at ' + p + ' is not determined modulo ' + p + '^' + k);
        deepest = Math.max(deepest, k + 1); const M = m * p;
        for (let i = 0; i < p; i++) for (let j = 0; j < p; j++) { const X = x + i * m, Y = y + j * m; if (ggEv(Fc, X, Y, M) === 0) visit(X, Y, k + 1); }
        return;
      }
      vecs.add(s.reduce((acc, v, i) => acc | (v < 0 ? 1 << i : 0), 0));
    };
    try { for (const [x, y] of sols) visit(x, y, k0); } catch (e) { return fail(e.message); }
    local.push({ p, k: deepest, vecs: [...vecs].sort((a, b) => a - b) });
  }
  let reach = new Set([0]); for (const L of local) { const nx = new Set(); for (const r of reach) for (const v of L.vecs) nx.add(r ^ v); reach = nx; }
  if (reach.has(inf)) return fail('the product formula is consistent with the local symbols: no contradiction');
  const vec = m => '(' + pairs.map((_, i) => (m >> i) & 1 ? '−1' : '1').join(', ') + ')';
  return { ok: true, kind: 'hilbert', S: primes.map(String), inf: vec(inf), local: local.map(L => ({ p: L.p, k: L.k, vecs: L.vecs.map(vec) })),
    pairs: pairs.map(q => Object.assign({ sA: q.sA, sB: q.sB }, q.shown)) };
}
function termsTextOf(p, xv, yv) { const ts = [...p].map(([k, c]) => { const m = keyToMono(k); return { c: c.n, e: [m[xv] || 0, m[yv] || 0] }; }); return termsText(sortTerms(ts), [xv, yv]); }
const HILBERT_CERTS = [ // generated by certs/hilbert.py
  {"eq": "x^4 + x*y + x + y^3 + 2 = 0", "name": "E851604_1", "src": "Grechuk–Go, Proposition 9, equation (33) (three Hilbert symbols; repository proof h_le_34/E851604_1)", "pairs": [{"A": "-x + y", "B": "-x**2 - x + 3*y", "ta": {"T": "-5*x**2 - 2*x*y - 8*x - 2*y**2 - 3", "U": "x**2 + x + 2", "V": "x + 1", "bez": {"E": "1", "G": "-x", "c": "2"}}, "tb": {"T": "-9*x**4 - 28*x**3 - 2*x**2*y - 32*x**2 - 2*x*y - 22*x - 6*y**2 - 3", "U": "3*x**3 + 2*x**2 - x - 6", "V": "5*x**2 + 8*x + 3", "bez": {"E": "-35*x - 146", "G": "21*x**2 + 68*x - 70", "c": "666"}}, "cross": {"L": "60*x**3 + 15*x**2*y + 22*x**2 + 15*x*y**2 - 32*x*y - 5*x - 32*y**2 + 3", "M": "-15*x**3 - 13*x**2 - 9*x - 1", "c": "64"}}, {"A": "-y - 1", "B": "-1", "ta": {"T": "x + y**2 - y + 1", "U": "x**2", "V": "1"}}, {"A": "-y - 1", "B": "-2", "ta": {"T": "x + y**2 - y + 1", "U": "x**2 - 1", "V": "x", "bez": {"E": "-1", "G": "x", "c": "1"}}}]},
  {"eq": "x^4 + x + y^3 + 2*y + 4 = 0", "name": "E6550800_1", "src": "Grechuk–Go, §3.3, first coupled construction (two Hilbert symbols; repository proof h_le_34/E6550800_1)", "pairs": [{"A": "-4*x - y - 5", "B": "-15*y - 15", "ta": {"T": "256*x**4 - 64*x**3*y - 16512*x**3 + 16*x**2*y**2 + 4208*x**2*y - 54672*x**2 - 1072*x*y**2 + 8416*x*y - 59504*x - 764*y**2 + 3820*y - 23163", "U": "-4*x**3 + 262*x**2 + 580*x + 332", "V": "13"}, "tb": {"T": "60*y**2 - 60*y + 165", "U": "30*x**2", "V": "15"}, "cross": {"L": "15*x**3 - 15*x**2 - 240*x*y - 225*x + 60*y**2 - 300*y - 360", "M": "-x**3 + 65*x**2 + 175*x + 132", "c": "60"}}, {"A": "-x - y + 6", "B": "3*y + 6", "ta": {"T": "x**4 - x**3*y - 15*x**3 + x**2*y**2 + 9*x**2*y + 59*x**2 - 3*x*y**2 - 3*x*y + 66*x - 15*y**2 - 90*y + 513", "U": "-x**3 + 2*x**2 - x + 72", "V": "19"}, "tb": {"T": "-3*y**2 + 6*y - 15", "U": "3*x**2", "V": "3"}, "cross": {"L": "3*x**3 + 24*x**2 - 3*x*y + 186*x + 3*y**2 + 18*y + 1563", "M": "x**3 + 7*x**2 + 74*x + 483", "c": "12288"}}]},
  {"eq": "x^4 + 2*x + y^3 + y - 4 = 0", "name": "E245655_16", "src": "Grechuk–Go, §3.3, second coupled construction (one Hilbert symbol; repository proof h_le_34/E245655_16)", "pairs": [{"A": "6*x + 3*y - 12", "B": "3*x + 6*y - 15", "ta": {"T": "-108*x**4 + 54*x**3*y + 1296*x**3 - 27*x**2*y**2 - 540*x**2*y - 7371*x**2 + 216*x*y**2 + 2592*x*y + 17496*x - 864*y**2 - 3456*y - 19296", "U": "-9*x**3 + 72*x**2 - 360*x + 432", "V": "48"}, "tb": {"T": "-216*x**4 + 432*x**3*y + 6075*x**3 - 864*x**2*y**2 - 9990*x**2*y - 62937*x**2 + 15660*x*y**2 + 74196*x*y + 288765*x - 70092*y**2 - 175230*y - 1004175", "U": "-72*x**3 + 657*x**2 - 72*x + 1215", "V": "996"}, "cross": {"L": "-2*x**3 + 2*x**2 + 6*x*y - 34*x - 3*y**2 - 12*y + 59", "M": "x**3 - 7*x**2 + 41*x - 55", "c": "81"}}]},
];
let HB_P = null;
function hilbertMatch(P) { // a Hilbert-symbol certificate for this equation, up to swapping the variables and changing their signs
  if (P.eqs.length !== 1 || P.vars.length !== 2 || P.domain !== 'Z') return null;
  if (!HB_P) HB_P = HILBERT_CERTS.map(c => ({ c, P: buildProblem([c.eq], { domain: 'Z' }) }));
  let last = null;
  for (const { c, P: Q } of HB_P) {
    if (!Q.ok) continue;
    for (const [u, w] of [[0, 1], [1, 0]]) for (const sx of [1, -1]) for (const sy of [1, -1]) {
      const mapped = Q.eqs[0].terms.map(t => { const e = [0, 0]; e[u] = t.e[0]; e[w] = t.e[1]; const s = (t.e[0] % 2 && sx < 0 ? -1n : 1n) * (t.e[1] % 2 && sy < 0 ? -1n : 1n); return { c: t.c * s, e }; });
      if (!sameTerms(mapped, P.eqs[0].terms)) continue;
      const ren = { x: P.vars[u], y: P.vars[w] };
      let r; try { r = hilbertVerify(P, c, ren, { x: sx, y: sy }); } catch (e) { r = { ok: false, why: e.message }; }
      const out = Object.assign({ cert: c, ren, sg: { x: sx, y: sy } }, r);
      if (r.ok) return out; last = out;
    }
  }
  return last;
}
let GG_P = null;
function grechukMatch(P) { // a catalog certificate for this equation (variables matched in either order), verified
  if (P.eqs.length !== 1 || P.vars.length !== 2 || P.domain !== 'Z') return null;
  if (!GG_P) GG_P = GRECHUK_CERTS.map(c => ({ c, P: buildProblem([c.eq], { domain: 'Z' }) }));
  let last = null;
  for (const { c, P: Q } of GG_P) {
    if (!Q.ok) continue;
    for (const [u, w] of [[0, 1], [1, 0]]) {
      const ren = { x: P.vars[u], y: P.vars[w] };
      const mapped = Q.eqs[0].terms.map(t => { const e = [0, 0]; e[u] = t.e[0]; e[w] = t.e[1]; return { c: t.c, e }; });
      if (!sameTerms(mapped, P.eqs[0].terms)) continue;
      let r; try { r = ggVerify(P, c, ren); } catch (e) { r = { ok: false, why: e.message }; }
      const out = Object.assign({ cert: c, ren }, r);
      if (r.ok) return out; last = out;
    }
  }
  const hb = hilbertMatch(P); if (hb && (hb.ok || !last)) return hb;
  return last;
}

/* ================= Markov–Hurwitz equations x1² + … + xn² = a·x1⋯xn (Vieta jumping) =================
   A positive solution sorted x1 ≤ … ≤ xn is fundamental if xn ≤ xn' = a·x1⋯x(n−1) − xn (the other root; xn·xn' = S,
   S = x1² + … + x(n−1)²). Every positive solution descends to one by moves that lower the largest coordinate. For a
   fundamental one, xn ≤ √S and t + S/t decreases on [x(n−1), √S], so a·P = xn + S/xn ≤ x(n−1) + S/x(n−1) (P = x1⋯x(n−1));
   with Q = x1⋯x(n−2) and S' = x1² + … + x(n−2)²: (aQ − 2)·x(n−1)² ≤ S'; and a·P ≥ 2√S > 2x(n−1) gives aQ ≥ 3. So
   Q ≤ n/a and x(n−1)² ≤ S'/(aQ − 2): a finite search. With a < 0 the signs change (an odd number of negative coordinates). */
function hurwitzData(P) {
  if (P.eqs.length !== 1 || P.domain !== 'Z') return null;
  const eq = P.eqs[0], used = usedVars(eq), n = used.length; if (n < 3 || n > 8 || eq.terms.length !== n + 1) return null;
  const sq = eq.terms.filter(t => used.some(u => t.e[u] === 2) && tdeg(t) === 2), pr = eq.terms.find(t => used.every(u => t.e[u] === 1) && tdeg(t) === n);
  if (sq.length !== n || !pr || !sq.every(t => t.c === sq[0].c) || new Set(sq.map(t => used.find(u => t.e[u] === 2))).size !== n) return null;
  if (pr.c % sq[0].c !== 0n) return null;
  const a = -pr.c / sq[0].c; const A = a < 0n ? -a : a;
  const fund = [];
  const rec = (pre, Q, S1) => { // pre: x1 ≤ … ≤ x(n−2)
    if (pre.length === n - 2) {
      if (A * Q < 3n) return;
      const lo = pre.length ? pre[pre.length - 1] : 1n, hi = isqrt(S1 / (A * Q - 2n));
      for (let x = lo; x <= hi; x++) {
        const Pp = Q * x, S = S1 + x * x, D = (A * Pp) ** 2n - 4n * S; if (D < 0n) continue;
        const r = isqrt(D); if (r * r !== D || (A * Pp - r) % 2n !== 0n) continue;
        const t = (A * Pp - r) / 2n; if (t >= x) fund.push([...pre, x, t]);
      }
      return;
    }
    for (let x = pre.length ? pre[pre.length - 1] : 1n; Q * x * A <= BigInt(n); x++) rec([...pre, x], Q * x, S1 + x * x);
  };
  rec([], 1n, 0n);
  return { n, a, used, fund };
}
function hurwitzTree(hz, limit = 400, cap = 10n ** 40n) { // positive solutions (sorted) by breadth-first Vieta moves from the fundamental ones
  const A = hz.a < 0n ? -hz.a : hz.a; const seen = new Set(), out = [], queue = hz.fund.map(t => t.slice());
  while (queue.length && out.length < limit) {
    const t = queue.shift(); const s = t.slice().sort((x, y) => (x < y ? -1 : x > y ? 1 : 0)); const key = s.join(','); if (seen.has(key)) continue; seen.add(key); out.push(s);
    for (let j = 0; j < s.length; j++) { let Pj = A; s.forEach((v, q) => { if (q !== j) Pj *= v; }); const nv = Pj - s[j]; if (nv > s[j] && nv <= cap) { const u = s.slice(); u[j] = nv; queue.push(u); } }
  }
  const mx = t => t[t.length - 1]; out.sort((x, y) => (mx(x) < mx(y) ? -1 : mx(x) > mx(y) ? 1 : 0)); return out;
}
/* ================= Sums of k squares: every representation, up to signs and order =================
   Two squares from the factorization of m in Z[i] (Cornacchia for each prime p ≡ 1 mod 4); more squares by choosing
   the largest coordinate and recursing. Jacobi's formula r4(n) = 8·Σ_{d | n, 4 ∤ d} d is the cross-check for k = 4. */
const gmul = (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]];
function gpow(a, e) { let r = [1n, 0n]; for (let i = 0; i < e; i++) r = gmul(r, a); return r; }
function primeTwoSquares(p) { // p = 2 or p ≡ 1 (mod 4): p = a² + b² (Cornacchia)
  if (p === 2n) return [1n, 1n];
  let t = 0n; for (let a = 2n; ; a++) { t = modpow(a, (p - 1n) / 4n, p); if (t * t % p === p - 1n) break; }
  let r0 = p, r1 = t; const s = isqrt(p);
  while (r1 > s) { [r0, r1] = [r1, r0 % r1]; }
  const y = isqrt(p - r1 * r1); if (r1 * r1 + y * y !== p) throw new Error('internal: Cornacchia');
  return [r1, y];
}
function twoSquaresAll(M) { // all [a, b], a >= b >= 0, a² + b² = M; null if M cannot be factored
  if (M < 0n) return []; if (M === 0n) return [[0n, 0n]];
  const f = factor(M); if (!f.complete) return null;
  let base = 1n, gs = [[1n, 0n]];
  for (const [p, e] of f.f) {
    if (p % 4n === 3n) { if (e % 2) return []; base *= p ** BigInt(e / 2); continue; }
    if (p === 2n) { const g = gpow([1n, 1n], e); gs = gs.map(z => gmul(z, g)); continue; }
    const pi = primeTwoSquares(p), pc = [pi[0], -pi[1]]; const opts = [];
    for (let j = 0; j <= e; j++) opts.push(gmul(gpow(pi, j), gpow(pc, e - j)));
    const ng = []; for (const z of gs) for (const o of opts) ng.push(gmul(z, o)); gs = ng;
  }
  const seen = new Set(), out = [];
  for (const [x, y] of gs) { let a = babs(x) * base, b = babs(y) * base; if (a < b) [a, b] = [b, a]; const k = a + ',' + b; if (!seen.has(k)) { seen.add(k); out.push([a, b]); } }
  return out.sort((u, v) => (u[0] < v[0] ? 1 : -1));
}
const gaussForm = n => { if (n <= 0n) return null; let a = 0; while (n % 4n === 0n) { n /= 4n; a++; } return n % 8n === 7n ? { a, b: (n - 7n) / 8n } : null; };
function sumSquaresReps(N, k, opts = {}) { // nonincreasing tuples of k nonnegative integers with square sum N
  const deadline = opts.deadline || Infinity, cap = opts.cap || 300000; const out = [];
  const rec = (n, kk, mx, pre) => {
    if (Date.now() > deadline || out.length > cap) throw new Error('SSTIMEOUT');
    if (kk === 1) { const r = isqrt(n); if (r * r === n && r <= mx) out.push([...pre, r]); return; }
    if (kk === 2) { const t = twoSquaresAll(n); if (t === null) throw new Error('SSTIMEOUT'); for (const [a, b] of t) if (a <= mx) out.push([...pre, a, b]); return; }
    const K = BigInt(kk); let x = isqrt(n); if (x > mx) x = mx;
    for (; x >= 0n && x * x * K >= n; x--) rec(n - x * x, kk - 1, x, [...pre, x]);
  };
  try { rec(N, k, isqrt(N), []); } catch (e) { if (e.message === 'SSTIMEOUT') return { timeout: true }; throw e; }
  return { reps: out };
}
function jacobiR4(N) { const ds = divisors(N); if (!ds) return null; return 8n * ds.filter(d => d % 4n !== 0n).reduce((s, d) => s + d, 0n); }

/* ================= Classification ================= */
const REF = {
  grechuk: 'B. Grechuk, Polynomial Diophantine Equations: A Systematic Approach (Springer, 2024)',
};
// who proved Fermat's Last Theorem for exponent n, by the smallest case it reduces to
/* ================= Generalized Fermat equations x^p + y^q = z^r (roadmap family 7) =================
   Source for the status: A. Ratcliffe and B. Grechuk, Generalised Fermat equation: a survey of solved cases (arXiv:2412.11933 v2),
   Table 1.1 (solved signatures, a = b = c = 1) and Table 1.2 (the ten known primitive solutions with 1/p + 1/q + 1/r < 1). */
const GF_KNOWN = [ // X^P + Y^Q = Z^R; P = 0 means any exponent (the base is 1)
  [0, 3, 2, 1n, 2n, 3n], [5, 2, 4, 2n, 7n, 3n], [3, 2, 9, 7n, 13n, 2n], [3, 2, 7, 1414n, 2213459n, 65n], [3, 2, 7, 9262n, 15312283n, 113n],
  [7, 3, 2, 2n, 17n, 71n], [7, 3, 2, 17n, 76271n, 21063928n], [8, 2, 3, 33n, 1549034n, 15613n], [8, 3, 2, 43n, 96222n, 30042907n], [5, 4, 2, 3n, 11n, 122n]];
function gfShape(P) { // x^p + y^q = z^r up to order and overall sign: [{v, e, s}] with s the sign of the term
  if (P.eqs.length !== 1 || P.vars.length !== 3) return null;
  const ts = P.eqs[0].terms; if (ts.length !== 3) return null;
  const out = [];
  for (const t of ts) { const nz = t.e.map((k, i) => [k, i]).filter(([k]) => k); if (nz.length !== 1 || (t.c !== 1n && t.c !== -1n) || nz[0][0] < 2) return null; out.push({ v: nz[0][1], e: nz[0][0], s: t.c > 0n ? 1 : -1 }); }
  if (new Set(out.map(o => o.v)).size !== 3) return null;
  const neg = out.filter(o => o.s < 0).length; if (neg === 0 || neg === 3) return null;
  const rhs = neg === 1 ? out.find(o => o.s < 0) : out.find(o => o.s > 0); const lhs = out.filter(o => o !== rhs);
  return { lhs, rhs, sig: [lhs[0].e, lhs[1].e, rhs.e] };
}
const isPrimeN = n => { if (n < 2) return false; for (let k = 2; k * k <= n; k++) if (n % k === 0) return false; return true; };
function gfStatus(p, q, r) { // p, q on the left, r on the right
  const chi = 1 / p + 1 / q + 1 / r; const kind = Math.abs(chi - 1) < 1e-12 ? 'euclidean' : chi > 1 ? 'spherical' : 'hyperbolic';
  const ms = [p, q, r].sort((a, b) => a - b);
  const has = (...need) => { const rest = ms.slice(); for (const k of need) { const i = rest.indexOf(k); if (i < 0) return null; rest.splice(i, 1); } return rest; };
  const rows = [];
  let o;
  if ((o = has(2, 3)) && [7, 8, 9, 10, 11, 12, 15].includes(o[0])) rows.push({ row: '(2, 3, n), n = 7–12, 15', grh: o[0] === 11 });
  if ((o = has(2, 4)) && o[0] >= 5) rows.push({ row: '(2, 4, n), n ≥ 5' });
  if ((o = has(2, 6)) && o[0] >= 3) rows.push({ row: '(2, 6, n), n ≥ 3' });
  if (has(3, 4, 5)) rows.push({ row: '(3, 4, 5)' });
  if ((o = has(3, 3)) && o[0] >= 3 && o[0] <= 1e9) rows.push({ row: '(3, 3, n), 3 ≤ n ≤ 10⁹' });
  if ((o = has(3, 3)) && o[0] >= 4 && o[0] % 2 === 0) rows.push({ row: '(3, 3, 2n), n ≥ 2' });
  if ((o = has(3, 6)) && o[0] >= 3) rows.push({ row: '(3, 6, n), n ≥ 3' });
  if ((o = has(5, 5)) && [7, 19].includes(o[0])) rows.push({ row: '(5, 5, n), n = 7, 19' });
  if (has(5, 7, 7)) rows.push({ row: '(7, 7, 5)' });
  for (const [a, b, c] of [[p, q, r], [q, r, p], [r, p, q]]) {
    if (a === b && c === 2 && a >= 5) rows.push({ row: '(n, n, 2), n ≥ 5' });
    if (a === b && c === 3 && a >= 3) rows.push({ row: '(n, n, 3), n ≥ 3' });
  }
  if (p === q && q === r && p >= 3) rows.push({ row: '(n, n, n): Fermat' });
  // starred rows: this order only (x and y may be swapped)
  for (const [a, b] of [[p, q], [q, p]]) {
    if (a === 2 && b % 2 === 0 && b >= 6 && b <= 2e7 && r === 3) rows.push({ row: '(2, 2n, 3), 3 ≤ n ≤ 10⁷' });
    if (a === 2 && b % 2 === 0 && b >= 4 && [6, 9, 10, 15, 21].includes(r)) rows.push({ row: '(2, 2n, m), m ∈ {6, 9, 10, 15, 21}, n ≥ 2' });
    if (a === 4 && b % 2 === 0 && b >= 4 && r === 3) rows.push({ row: '(4, 2n, 3), n ≥ 2' });
    if (a % 2 === 0 && b % 2 === 0 && isPrimeN(a / 2) && isPrimeN(b / 2) && a / 2 >= 5 && b / 2 >= 5 && [3, 5, 7, 11, 13].includes(r)) rows.push({ row: '(2j, 2k, n), j, k ≥ 5 prime, n ∈ {3, 5, 7, 11, 13}' });
    if (a % 2 === 0 && b % 2 === 0 && isPrimeN(a / 2) && isPrimeN(b / 2) && a / 2 !== 5 && b / 2 !== 5 && r === 17) rows.push({ row: '(2j, 2k, 17), j, k ≠ 5 prime' });
    if (a === b && a % 2 === 0 && a >= 4 && (r === 5 || r === 17)) rows.push({ row: `(2n, 2n, ${r})` + (r === 5 ? ', n ≥ 2' : '') });
    if (a % 3 === 0 && b % 3 === 0 && a >= 6 && b >= 6 && r >= 3) rows.push({ row: '(3j, 3k, n), j, k ≥ 2, n ≥ 3' });
  }
  const best = rows.find(x => !x.grh) || rows[0] || null;
  return { kind, chi, solved: !!best, grh: !!(best && best.grh), row: best ? best.row : null, beal: p >= 3 && q >= 3 && r >= 3 };
}
/* every primitive solution of the user's equation that comes from Table 1.2 or has a zero or unit coordinate pattern */
function gfCandidates(P, G) {
  const n = 3, out = [], seen = new Set();
  const push = v => { const val = v.map(z => R(z)); const k = v.join(','); if (seen.has(k)) return; if (bgcd(bgcd(babs(v[0]), babs(v[1])), babs(v[2])) !== 1n) return; if (verify(P, val).ok) { seen.add(k); out.push(val.map(rstr)); } };
  for (const a of [-1n, 0n, 1n]) for (const b of [-1n, 0n, 1n]) for (const c of [-1n, 0n, 1n]) push([a, b, c]);
  const terms = [G.lhs[0], G.lhs[1], G.rhs];
  const perms = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
  for (const row of GF_KNOWN) {
    const ex = [row[0], row[1], row[2]], base = [row[3], row[4], row[5]];
    for (const pm of perms) { // user term i takes table term pm[i]
      if (!terms.every((t, i) => ex[pm[i]] === 0 ? base[pm[i]] === 1n : ex[pm[i]] === t.e)) continue;
      for (let sg = 0; sg < 8; sg++) { const v = new Array(n).fill(0n); terms.forEach((t, i) => { v[t.v] = (sg >> i) & 1 ? -base[pm[i]] : base[pm[i]]; }); push(v); }
    }
  }
  return out;
}
function fermatTheorem(n) {
  const red = b => n === b ? '' : ` Since ${n} is a multiple of ${b}, a solution with exponent ${n} would give one with exponent ${b} (raise each variable to the power ${n / b}).`;
  const end = ' So every solution has a zero coordinate. (Wiles, with Taylor–Wiles, proved the theorem for every exponent in 1995.)';
  if (n % 3 === 0) return { who: n === 3 ? "Euler's theorem" : "Euler's theorem for exponent 3", refs: ['irelandrosen', 'ribenboim13'], text: `Euler (1770) showed that x³ + y³ = z³ has no solutions with xyz ≠ 0; his argument had a gap, which the arithmetic of ℤ[ω] (ω a primitive cube root of unity) repairs.${red(3)}${end}` };
  if (n % 4 === 0) return { who: "Fermat's descent", refs: ['irelandrosen', 'ribenboim13'], text: `Fermat's infinite descent shows that x⁴ + y⁴ = z² has no solutions with xyz ≠ 0, which settles exponent 4.${red(4)}${end}` };
  if (n % 5 === 0) return { who: 'Dirichlet and Legendre (1825)', refs: ['ribenboim13'], text: `Dirichlet and Legendre settled exponent 5 in 1825.${red(5)}${end}` };
  if (n % 7 === 0) return { who: 'Lamé (1839)', refs: ['ribenboim13'], text: `Lamé settled exponent 7 in 1839.${red(7)}${end}` };
  let p = 0; for (let q = 3; q <= n; q += 2) { if (n % q) continue; let pr = true; for (let k = 3; k * k <= q; k += 2) if (q % k === 0) { pr = false; break; } if (pr) { p = q; break; } }
  if (p && p < 37) return { who: `Kummer's theorem for regular primes (exponent ${p})`, refs: ['edwardsflt', 'ribenboim13'], text: `Kummer (1847) proved the theorem for regular primes, which include every prime below 37, so in particular for ${p}.${red(p)}${end}` };
  return { who: "Wiles's theorem (with Taylor–Wiles)", refs: ['wiles', 'ribenboim13'], text: `Fermat's Last Theorem, proved by Wiles (with Taylor–Wiles) in 1995: no solutions with xyz ≠ 0 for any exponent n ≥ 3. So every solution has a zero coordinate.` };
}
function classify0(P) {
  const fam = []; const facts = [];
  const vars = P.vars, n = vars.length, E = P.eqs; const one = E.length === 1 ? E[0] : null;
  const add = (o) => fam.push(o);
  if (!E.length) return { fam, facts };
  if (E.some(e => !e.terms.length)) { add({ id: 'identity', title: 'An identity', status: 'complete', text: 'One of the equations reduces to 0 = 0, so it holds for every value (away from zeros of denominators).' }); }
  { const uf = unitFractionForm(P); if (uf) { const unit = uf.a.every(x => x === uf.a[0]);
    add({ id: 'egypt', title: unit ? 'Egyptian fractions: a sum of unit fractions' : 'A weighted sum of reciprocals', status: P.domain === 'Z' ? 'complete' : 'open', refs: ['stewart54', 'eppsteinegypt', 'elsholtztao'],
      text: P.domain === 'Z' ? `In positive integers there are only finitely many solutions for a fixed number of terms (Stewart 1954), and all of them can be listed: order the terms from largest to smallest; the largest of the remaining m terms is at least 1/m of what is left, which bounds its denominator, and the last two terms a/x + b/y = p/q satisfy (px − qa)(py − qb) = q²ab, so they come from the divisors of q²ab. With signs allowed, two terms can cancel (1/t − 1/t = 0), which usually gives infinitely many solutions.` : 'Over the rationals the reciprocals are arbitrary rationals, so this is a linear condition on 1/x_i with infinitely many solutions.' }); } }
  if (E.some(e => e.terms.length && e.deg === 0)) { add({ id: 'contradiction', title: 'No solutions', status: 'none', text: 'After simplification one equation reads c = 0 with c ≠ 0.' }); return { fam, facts }; }
  if (E.length > 1) {
    if (E.every(e => e.deg <= 1)) add({ id: 'linsys', title: 'System of linear equations', status: 'complete', refs: ['cohen1'], text: P.domain === 'Z' ? 'Solved completely by reducing the coefficient matrix with unimodular column operations (Hermite normal form); the integer solutions form a translate of a lattice.' : 'Gaussian elimination gives all rational solutions as an affine subspace.' });
    else add({ id: 'system', title: `System of ${E.length} equations in ${n} unknowns`, status: 'partial', text: `Expected dimension of the solution set: ${n - E.length} (if the equations are independent). Elimination with resultants can reduce the number of variables, but every candidate must be checked against the original system.` });
    return { fam, facts };
  }
  const eq = one; const d = eq.deg; const used = usedVars(eq); const nv = used.length;
  const fpc = formPlusConst(eq); const homog = isHomog(eq);
  facts.push({ k: 'Variables', v: n }, { k: 'Total degree', v: d }, { k: 'Monomials', v: eq.terms.length }, { k: 'Shape', v: homog ? 'homogeneous' : fpc ? `form of degree ${fpc.d} = constant` : 'mixed degrees' }, { k: 'Size H (Grechuk)', v: grechukSize(eq).toString(), link: { text: 'Grechuk', u: 'https://arxiv.org/abs/2108.08705', title: 'B. Grechuk, Diophantine equations: a systematic approach (arXiv:2108.08705), where the size H is defined' } });
  // univariate
  if (nv === 1) { add({ id: 'univariate', title: 'One variable', status: 'complete', text: 'By the rational root theorem, a rational root p/q in lowest terms has p dividing the constant term and q dividing the leading coefficient. Finite check.' }); return { fam, facts }; }
  if (d === 1) { add({ id: 'linear', title: 'Linear equation', status: 'complete', refs: ['cohen1'], text: P.domain === 'Z' ? 'Solvable iff the gcd of the coefficients divides the constant; then the solutions are one particular solution plus a lattice of rank n−1 (extended Euclid).' : 'Over the rationals any n−1 variables are free.' }); return { fam, facts }; }
  // Fermat / generalized Fermat (three monomials, each a pure power of a distinct variable)
  const pure = eq.terms.every(t => t.e.filter(k => k).length <= 1);
  if (pure && nv === 3 && eq.terms.length === 3 && eq.terms.every(t => tdeg(t) > 0)) {
    const ex = eq.terms.map(tdeg); const chi = ex.reduce((s, p) => s + 1 / p, 0);
    if (ex.every(p => p === ex[0]) && ex[0] >= 3 && eq.terms.every(t => babs(t.c) === 1n)) {
      const n = ex[0], c = new Array(nv).fill(0n); for (const t of eq.terms) c[t.e.findIndex(k => k)] = t.c;
      if (n % 2 === 0 && c.every(x => x === c[0])) add({ id: 'fermat', title: `A definite sum of ${n}th powers`, status: 'theorem', settles: true, data: { n, c, definite: true }, refs: [], text: `All three terms are even powers with the same sign, so they vanish together only at (0, 0, 0).` });
      else { const ft = fermatTheorem(n); add({ id: 'fermat', title: `Fermat's equation, exponent ${n}`, status: 'theorem', settles: true, data: { n, c, who: ft.who }, refs: ft.refs, text: ft.text }); }
    }
    else if (ex.every(p => p >= 2)) {
      const sig = `(${ex.join(', ')})`;
      const kind = chi > 1 + 1e-12 ? 'spherical' : Math.abs(chi - 1) < 1e-12 ? 'Euclidean' : 'hyperbolic';
      const G = P.domain === 'Z' ? gfShape(P) : null, st = G ? gfStatus(...G.sig) : null;
      const stText = !st ? '' : st.kind !== 'hyperbolic' ? '' : st.solved ? ` For coefficients 1 this signature is solved: the survey of Ratcliffe–Grechuk lists it under ${st.row}${st.grh ? ' (the proof assumes GRH)' : ''}, so the primitive solutions are exactly the known ones (their Table 1.2 lists the ten known primitive solutions with 1/p + 1/q + 1/r < 1).` : ` For coefficients 1 this signature is not among the solved cases in the survey of Ratcliffe–Grechuk.${st.beal ? ' All exponents are at least 3, so the Beal conjecture predicts no primitive solution with xyz ≠ 0.' : ''}`;
      add({ id: 'genfermat', title: `Generalized Fermat equation, signature ${sig}`, status: kind === 'hyperbolic' ? 'finite' : 'partial', data: G ? { sig: G.sig, status: st } : null, refs: ['darmongranville', 'bennettfermat', ...(st ? ['ratcliffegrechuk'] : []), ...(kind === 'spherical' ? ['beukers98'] : [])], text: `Ax^p + By^q = Cz^r with 1/p + 1/q + 1/r = ${(() => { const den = ex.reduce((m, e) => m * e, 1), num = ex.reduce((t, e) => t + den / e, 0); const g = (function gc(u, v) { return v ? gc(v, u % v) : u; })(num, den); return den / g === 1 ? String(num / g) : `${num / g}/${den / g}`; })()}: the ${kind} case. ` + (kind === 'hyperbolic' ? 'Darmon–Granville (1995): finitely many primitive solutions (gcd 1). Each signature needs its own proof — the modular method, descent, Chabauty.' : kind === 'Euclidean' ? 'Primitive solutions correspond to rational points on elliptic curves: (2,3,6), (2,4,4), (3,3,3).' : 'Primitive solutions come in finitely many polynomial parametric families (Beukers).') + stText });
    }
  }
  // equal sums of like powers
  { const P0 = { eqs: [eq], vars }; const ed = (() => { try { return eslpData(Object.assign({}, P0, { vars })); } catch (e) { return null; } })();
    if (ed && !(ed.L.length + ed.R.length === 3 && ed.k >= 3)) {
      const k = ed.k, m = ed.L.length, nn = ed.R.length; const tag = `${k}.${m}.${nn}`;
      const known = { '6.3.3': 'Smallest nontrivial solution: 3⁶ + 19⁶ + 22⁶ = 10⁶ + 15⁶ + 23⁶ (Subba Rao 1934). Brudno (1970, 1976) found infinitely many solutions; Bremner (1981) studied the surface geometrically. Empirically, most solutions also have equal sums of squares (OEIS A359314). Amit (2026) explains Brudno\'s and Brudno–Kaplansky\'s families through Bremner\'s K3 surface, an intersection of three quadrics in P⁵, and studies the threefold M6 ∩ M2 of solutions whose sums of squares also agree.', '4.2.2': 'Euler: 59⁴ + 158⁴ = 133⁴ + 134⁴, and Euler gave a parametric family.', '3.2.2': 'Taxicab numbers: 1³ + 12³ = 9³ + 10³ = 1729 (Ramanujan, Hardy); infinitely many, with parametric families going back to Euler.', '6.2.2': 'No solution is known (searched to very large sums).', '5.2.2': 'No solution is known.' }[tag];
      const infinite = ['6.3.3', '4.2.2', '3.2.2', '2.2.2', '3.3.3', '4.3.3', '5.3.3', '4.3.1', '3.3.1'].includes(tag) || (k === 2 && m + nn >= 3);
      add({ id: 'eslp', title: `Equal sums of like powers, type ${tag}`, status: infinite ? 'infinite' : m + nn <= 4 && k >= 5 ? 'open' : 'partial', data: Object.assign({ infinite }, ed), refs: ['lps', ...(tag === '6.3.3' ? ['subbarao', 'brudno70', 'brudno76', 'brudnokaplansky', 'bremner81', 'amit2610', 'oeis359314'] : [])],
        text: `A sum of ${m} ${ordPow(k)} equals a sum of ${nn} (Lander–Parkin–Selfridge notation k.m.n). Solutions where the two sides are the same numbers rearranged are trivial and are hidden. The equation is homogeneous, so only primitive solutions are listed.` + (known ? ' ' + known : '') });
    } }
  // sums of squares = n
  if (fpc && fpc.d === 2 && pure && eq.terms.filter(t => tdeg(t) === 2).every(t => babs(t.c) === 1n && t.c > 0n)) {
    const k = fpc.form.length; const N = fpc.m;
    if (k === 2) add({ id: 'twosquares', title: 'Sum of two squares', status: 'complete', refs: ['niven'], text: `n = ${N} is a sum of two squares iff every prime ≡ 3 (mod 4) divides n to an even power (Fermat–Euler). The representations come from factoring n in the Gaussian integers.` });
    else if (k === 3) add({ id: 'threesquares', title: 'Sum of three squares', status: 'complete', refs: ['niven'], text: `Legendre–Gauss: n is a sum of three squares iff n is not of the form 4^a(8b+7). Here n = ${N}.` });
    else if (k >= 4) add({ id: 'foursquares', title: `Sum of ${k} squares`, status: 'complete', refs: ['niven'], text: 'Lagrange: every nonnegative integer is a sum of four squares, so solutions exist for every n ≥ 0 (positivity constraints aside).' });
  }
  // sums of three cubes
  if (fpc && fpc.d === 3 && pure && nv === 3 && fpc.form.length === 3 && fpc.form.every(t => t.c === 1n)) add({ id: 'threecubes', title: 'Sum of three cubes', status: 'partial', refs: ['boosuth', 'elsenhans', 'huisman', 'epoch114'], text: 'x³ + y³ + z³ = k. Cubes are 0, ±1 mod 9, so k ≡ ±4 (mod 9) is impossible. For other k it is conjectured (Heath-Brown) that there are infinitely many solutions, but the smallest can be astronomically large.' });
  // binary quadratic
  if (nv === 2 && d === 2) {
    const [i, j] = used; const co = (a, b) => { const t = eq.terms.find(t => t.e[i] === a && t.e[j] === b); return t ? t.c : 0n; };
    const a = co(2, 0), b = co(1, 1), c = co(0, 2), dd = co(1, 0), e = co(0, 1), f = co(0, 0);
    const D = b * b - 4n * a * c;
    let kind = D < 0n ? 'elliptic (bounded: finitely many solutions)' : D === 0n ? 'parabolic' : isSquare(D) ? 'hyperbolic, square discriminant (factors over Q)' : 'hyperbolic (Pell-type: none or infinitely many, generically)';
    const pell = b === 0n && dd === 0n && e === 0n && ((a === 1n && c < 0n) || (c === 1n && a < 0n)) ;
    add({ id: 'binquad', title: pell ? 'Pell-type equation' : 'Binary quadratic equation', status: 'complete', data: { a, b, c, d: dd, e, f, D, i, j }, refs: ['alpern', 'matthews', 'robertson', 'conradpell2'], text: `ax² + bxy + cy² + dx + ey + f = 0 with discriminant b² − 4ac = ${D}: ${kind}. There is a complete algorithm for every such equation (Lagrange, Gauss; see Alpern's solver and K. R. Matthews' papers).` + (P.domain === 'Q' ? ' Over Q this is a conic: Legendre / Hasse–Minkowski decides whether it has a rational point, and one point parametrizes them all.' : '') });
  }
  // ternary homogeneous quadratic
  if (nv === 3 && d === 2 && homog) add({ id: 'ternquad', title: 'Homogeneous ternary quadratic (a conic)', status: 'complete', refs: ['legendre', 'cohen1', 'sympydio'], text: 'Nontrivial solutions exist iff they exist over R and over every Q_p (Hasse–Minkowski; for diagonal forms, Legendre\'s criterion). Once one is known, all are given by a quadratic parametrization.' });
  // Markov–Hurwitz: x1² + … + xn² = a·x1⋯xn (n ≥ 3, a a nonzero integer), solved by Vieta jumping (hurwitzData)
  { const hz = hurwitzData(P); if (hz) { const n = hz.n, A = hz.a < 0n ? -hz.a : hz.a;
    add({ id: 'markov', title: n === 3 && A === 3n ? "Markov's equation" : 'Markov–Hurwitz equation', status: hz.fund.length ? 'infinite' : 'complete', data: hz, refs: ['hurwitz', 'vieta'],
      text: `x₁² + … + x${n === 3 ? '₃' : 'ₙ'}² = ${hz.a}·x₁⋯x${n === 3 ? '₃' : 'ₙ'} with n = ${n}. Vieta jumping: replacing one coordinate by the other root of the quadratic in it gives another solution, and every positive solution descends to a fundamental one, of which there are finitely many (Hurwitz 1907). ` +
        (hz.fund.length ? `Fundamental solutions: ${hz.fund.map(t => '(' + t.join(', ') + ')').join(', ')}; each starts an infinite tree.` : 'There are no fundamental solutions, so the only integer solution is 0.') }); } }
  // Mordell, Weierstrass, hyperelliptic, superelliptic y^m = f(x)
  if (nv === 2 && !fpc) {
    const orient = [[used[0], used[1]], [used[1], used[0]]].sort((p, q) => degIn(eq, p[0]) - degIn(eq, q[0]));
    for (const [yi, xi] of orient) {
      const ycols = collectIn(eq, yi); const m = ycols.length - 1;
      if (m < 2) continue;
      // shape: alpha*y^m + f(x) with no mixed terms
      if (!ycols.slice(1, m).every(t => !t || !t.length)) continue;
      const lead = ycols[m]; if (lead.length !== 1 || lead[0].e.some(k => k)) continue;
      const alpha = lead[0].c; const f0 = (ycols[0] || []);
      if (f0.some(t => t.e.some((k, q) => q !== xi && k))) continue;
      const fx = []; for (const t of f0) fx[t.e[xi]] = (fx[t.e[xi]] || 0n) + (-t.c);
      for (let q = 0; q < fx.length; q++) fx[q] = fx[q] || 0n;
      const df = fx.length - 1; if (df < 1) continue;
      const Y = varTex(vars[yi]), X = varTex(vars[xi]);
      const info = { yi, xi, m, alpha, fx };
      if (m === 2 && df === 3 && babs(alpha) === 1n && fx[2] === 0n && fx[1] === 0n && babs(fx[3]) === 1n) {
        const s = alpha * fx[3]; const k = fx[0] * alpha; // alpha y^2 = fx  => y^2 = alpha*fx
        info.k = k; info.flipX = s < 0n;
        add({ id: 'mordell', title: `Mordell equation  ${Y}² = ${X}³ ${k < 0n ? '−' : '+'} ${babs(k)}${info.flipX ? '  (after x → −x)' : ''}`, status: 'finite', data: info, refs: ['conrad1', 'conrad2', 'bennettghad', 'gpz', 'matschke'], text: `Finitely many integer solutions for k ≠ 0 (Mordell 1922; effective by Baker). Complete lists are known for all 0 < |k| ≤ 10⁷ (Bennett–Ghadermarzi). Classical tricks: congruences mod 4 and 8 plus a prime ≡ 3 mod 4 dividing a factor (V. A. Lebesgue's method), and unique factorization in ℤ[√−k] or class-number arguments (Conrad I). Rational points: an elliptic curve; the Mordell–Weil rank decides finiteness.` });
        break;
      }
      const sqf = isSquarefree(fx);
      if (m === 2 && (df === 3 || df === 4)) { add({ id: 'genus1', title: `Genus 1 curve  ${Y}² = quartic/cubic in ${X}`, status: 'finite', data: info, refs: ['tzanakis', 'smart', 'cremona'], text: (sqf ? '' : 'The right side has a repeated factor, so the genus drops (singular curve). ') + 'Integer points: finitely many (Siegel); found in practice with linear forms in elliptic logarithms (Stroeker–Tzanakis, Gebel–Pethő–Zimmer, Smart). Rational points: Mordell–Weil group via 2-descent; infinitely many iff the rank is positive.' }); break; }
      if (m === 2 && df >= 5) { const g = Math.floor((df - 1) / 2); add({ id: 'hyperelliptic', title: `Hyperelliptic curve of genus ${sqf ? g : '≤ ' + g}`, status: 'finite', data: info, refs: ['faltings', 'stoll', 'bruinstoll'], text: `Finitely many rational points (Faltings) — but no general algorithm is proven. In practice: two-cover descent, Chabauty–Coleman when rank < genus, and the Mordell–Weil sieve (Bruin–Stoll).` }); break; }
      if (m === 2 && df === 2) break; // conic handled
      if (m >= 3) { add({ id: 'superelliptic', title: `Superelliptic equation  ${Y}^${m} = f(${X}), deg f = ${df}`, status: 'finite', data: info, refs: ['schinzeltijdeman', 'baker'], text: `By Siegel and Baker, finitely many integer solutions when f has at least two simple roots and (m, deg f) ≠ (2,2) (Schinzel–Tijdeman, effective bounds). Typical tools: factor f over a number field and reduce to Thue / unit equations.` }); break; }
    }
  }
  if (nv === 2) {
    // Thue
    if (fpc && fpc.d >= 3) {
      add({ id: 'thue', title: `Thue equation of degree ${fpc.d}`, status: 'finite', data: { m: fpc.m }, refs: ['thue', 'baker', 'tzanakisdeweger', 'smart'], text: `F(x, y) = ${fpc.m} with F a binary form of degree ${fpc.d}. If F is irreducible over Q (or has at least three distinct linear factors over C), there are finitely many solutions (Thue 1909); Baker's bounds plus lattice reduction (Tzanakis–de Weger) solve it completely in practice. PARI's thue and Magma's Thue do this.` });
    }
  }
  // Nagell–Ljunggren with fixed exponents
  if (nv === 2) {
    for (const [xi, yi] of [[used[0], used[1]], [used[1], used[0]]]) {
      const ycols = collectIn(eq, yi); const q = ycols.length - 1; if (q < 2) continue;
      for (let nn = 3; nn <= 40; nn++) {
        const mk = (cs) => cs.map(([c, ex, ey]) => { const e = new Array(n).fill(0); e[xi] = ex; e[yi] = ey; return { c: BigInt(c), e }; });
        const A = mk([...Array(nn).keys()].map(k => [1, k, 0]).concat([[-1, 0, q]]));
        const Bc = mk([[1, nn, 0], [-1, 0, 0], [-1, 1, q], [1, 0, q]]);
        if (termsEqualUpToSign(eq.terms, A) || termsEqualUpToSign(eq.terms, Bc)) {
          add({ id: 'nagell', title: `Nagell–Ljunggren equation  (x^${nn} − 1)/(x − 1) = y^${q}`, status: 'finite', data: { n: nn, q, xi, yi }, refs: ['bugeaudmignotte', 'ljunggren'], text: `The only known solutions with |x| > 1 of (xⁿ − 1)/(x − 1) = y^q (n ≥ 3, q ≥ 2) are 11² = (3⁵−1)/2, 20² = (7⁴−1)/6 and 7³ = (18³−1)/17; they are conjectured to be the only ones. Proven in many sub-cases: q = 2 completely (Ljunggren 1943), 3 | n and 4 | n (Ljunggren / Nagell), and further cases by Bugeaud, Mignotte and others.` });
          break;
        }
      }
    }
  }
  // Bremner–Macleod a/(b+c)+b/(c+a)+c/(a+b)=N
  if (nv === 3 && d === 3 && homog) {
    const [a, b, c] = used; const mk = (spec) => { const t = new Map(); for (const [co, ea, eb, ec] of spec) { const e = new Array(n).fill(0); e[a] = ea; e[b] = eb; e[c] = ec; const k = e.join(','); t.set(k, (t.get(k) || 0n) + BigInt(co)); } return t; };
    // Q0 = a^3+b^3+c^3 + a^2b+a^2c+b^2a+b^2c+c^2a+c^2b + 3abc - ... compute a(a+b)(a+c)+b(b+a)(b+c)+c(c+a)(c+b)
    const Q0 = mk([[1, 3, 0, 0], [1, 0, 3, 0], [1, 0, 0, 3], [1, 2, 1, 0], [1, 2, 0, 1], [1, 1, 2, 0], [1, 0, 2, 1], [1, 1, 0, 2], [1, 0, 1, 2], [3, 1, 1, 1]]);
    const Rr = mk([[1, 2, 1, 0], [1, 2, 0, 1], [1, 1, 2, 0], [1, 0, 2, 1], [1, 1, 0, 2], [1, 0, 1, 2], [2, 1, 1, 1]]);
    const Pm = new Map(eq.terms.map(t => [t.e.join(','), t.c]));
    const ka = Pm.get((() => { const e = new Array(n).fill(0); e[a] = 3; return e.join(','); })()) || 0n;
    if (ka !== 0n) {
      // P = ka*(Q0 - N*R)  => coefficient of a^2 b: ka*(1 - N)
      const k21 = (() => { const e = new Array(n).fill(0); e[a] = 2; e[b] = 1; return Pm.get(e.join(',')) || 0n; })();
      if ((ka - k21) % ka === 0n) {
        const N = (ka - k21) / ka; let ok = true; const keys = new Set([...Q0.keys(), ...Rr.keys(), ...Pm.keys()]);
        for (const k of keys) { const want = ka * ((Q0.get(k) || 0n) - N * (Rr.get(k) || 0n)); if ((Pm.get(k) || 0n) !== want) { ok = false; break; } }
        if (ok) add({ id: 'bremnermacleod', title: `Bremner–Macleod: a/(b+c) + b/(c+a) + c/(a+b) = ${N}`, status: 'partial', data: { N, vars: [a, b, c] }, refs: ['bremnermacleod', 'bmcorr', 'bremnerguy', 'amitquora'], text: `The cubic is an elliptic curve (the point (1, −1, 0) is on it). Positive solutions exist iff the real locus has a bounded "egg" component that contains rational points; the smallest positive solutions can be enormous (N = 4: 80-digit numbers). Bremner–Macleod tabulate N ≤ 200 (Table 2 corrected in 2025).` });
      }
    }
  }
  // homogeneous / general geometry
  if (!fam.length || !fam.some(f => ['mordell', 'genus1', 'hyperelliptic', 'superelliptic', 'thue', 'binquad', 'nagell', 'markov', 'bremnermacleod', 'eslp'].includes(f.id))) {
    const cf = (nv === 2 || (homog && nv === 3)) && d >= 3 ? curveForm(P) : null; const sm = cf ? smoothCheck(cf.F, d) : { smooth: null };
    const g = (d - 1) * (d - 2) / 2; const proj = nv === 2 ? 'The projective closure' : 'The projective curve';
    const smText = sm.smooth ? `${proj} is smooth (checked exactly: after a change of coordinates, the resultants Res_y(F_x, F_y) and Res_y(F_x, F_z) have no common root, so the three partial derivatives never vanish together), so the genus is exactly ${g}.`
      : sm.smooth === false ? `${proj} is singular (at the rational point [${sm.point.join(' : ')}]), ${d === 3 ? 'so if the cubic is irreducible it has genus 0 (a rational curve); otherwise it splits into a line and a conic, or three lines' : `so the genus is less than ${g}`}.`
      : `Genus at most ${g} (equality iff the projective curve is smooth${d > 7 ? '' : sm.timedOut ? '; smoothness was not checked, because the exact check did not finish in the time allowed' : '; the exact check was inconclusive here'}).`;
    const smooth3 = sm.smooth && d === 3;
    if (nv === 2) add({ id: 'planecurve', title: smooth3 ? 'Smooth plane cubic: genus 1' : `Plane curve of degree ${d}${sm.smooth ? `, genus ${g}` : ''}`, status: d <= 2 ? 'complete' : sm.smooth && P.domain === 'Z' ? 'finite' : 'partial', data: { smooth: sm.smooth, genus: sm.smooth ? g : null, cubic: smooth3 }, refs: smooth3 ? ['silverman', 'cassels', 'grechuk'] : ['grechuk', 'poulakis', 'certify'],
      text: (d >= 3 ? smText + ' ' : '') + (smooth3 ? `With a rational point as origin, a smooth plane cubic is an elliptic curve: its rational points form a finitely generated abelian group under the chord-and-tangent law (Mordell–Weil), infinite iff the rank is positive, and it has only finitely many integer points (Siegel).`
        : `Genus 0: parametrizable, and the integer points are decidable (Poulakis–Voskresenskaya); genus 0 with at least three points at infinity, or genus ≥ 1: finitely many integer points (Siegel); genus ≥ 2: finitely many rational points (Faltings), no general algorithm.`) });
    else if (homog) add({ id: 'homog', title: smooth3 ? 'Homogeneous cubic in three variables: a smooth plane cubic (genus 1)' : `Homogeneous equation in ${nv} variables (degree ${d})`, status: 'partial', data: { smooth: sm.smooth, cubic: smooth3 }, refs: smooth3 ? ['silverman', 'cassels', 'poonen'] : ['poonen'], text: `Integer solutions are multiples of primitive ones, and these correspond to rational points on a projective ${nv === 3 ? 'curve' : 'hypersurface'} of degree ${d}.` + (nv === 3 ? (d >= 3 ? ' ' + smText : ` Genus at most ${g}.`) : '') + (smooth3 ? ' With a rational point as origin it is an elliptic curve, so the primitive solutions form a finitely generated group (Mordell–Weil): infinitely many iff the rank is positive.' : '') });
    else if (nv >= 3) add({ id: 'surface', title: `${nv - 1}-dimensional hypersurface`, status: 'open', refs: ['poonen', 'grechukopen'], text: 'No general method: Hilbert\'s tenth problem is undecidable over Z (Matiyasevich), and open over Q. Try: factoring, local obstructions (done below), parametric families, reduction to curves by fixing a variable, Vieta jumping for symmetric quadratics.' });
  }
  if (P.domain === 'Q' && homog) facts.push({ k: 'Note', v: 'Homogeneous: rational solutions are scalings of integer ones.' });
  return { fam, facts };
}

/* ================= Known data (with credits) ================= */
const KNOWN = {
  threecubes: {
    open: [114, 390, 627, 633, 732, 921, 975],
    noPrimitive: [192, 375, 600],
    reps: [
      { k: 3, x: ['569936821221962380720', '-569936821113563493509', '-472715493453327032'], by: 'Booker & Sutherland (2021)', ref: 'boosuth' },
      { k: 30, x: ['2220422932', '-2218888517', '-283059965'], by: 'Beck, Pine, Tarrant & Yarbrough Jensen (2007)', ref: 'beck3cubes' },
      { k: 52, x: ['60702901317', '23961292454', '-61922712865'], by: 'Beck, Pine, Tarrant & Yarbrough Jensen (2007)', ref: 'beck3cubes' },
      { k: 75, x: ['435203083', '-435203231', '4381159'], by: 'Bremner (1995)', ref: 'bernstein3cubes' },
      { k: 84, x: ['41639611', '-41531726', '-8241191'], by: 'Conn & Vaserstein (1994)', ref: 'bernstein3cubes' },
      { k: 165, x: ['-385495523231271884', '383344975542639445', '98422560467622814'], by: 'reported by Booker & Sutherland (2021)', ref: 'boosuth' },
      { k: 579, x: ['143075750505019222645', '-143070303858622169975', '-6941531883806363291'], by: 'reported by Booker & Sutherland (2021)', ref: 'boosuth' },
      { k: 795, x: ['-14219049725358227', '14197965759741571', '2337348783323923'], by: 'Booker (2019)', ref: 'booker33' },
      { k: 906, x: ['-74924259395610397', '72054089679353378', '35961979615356503'], by: 'Booker (2019); Booker & Sutherland (2021)', ref: 'boosuth' },
      { k: 33, x: ['8866128975287528', '-8778405442862239', '-2736111468807040'], by: 'Booker (2019)', ref: 'booker33' },
      { k: 42, x: ['-80538738812075974', '80435758145817515', '12602123297335631'], by: 'Booker & Sutherland (2019)', ref: 'boosuth' },
      { k: 74, x: ['-284650292555885', '66229832190556', '283450105697727'], by: 'Huisman (2016)', ref: 'huisman' },
    ],
  },
  nagell: [{ x: '3', n: 5, y: '11', q: 2 }, { x: '7', n: 4, y: '20', q: 2 }, { x: '18', n: 3, y: '7', q: 3 }],
};

/* ================= Code generation for Sage / Magma / SymPy ================= */
/* ---- "Compute elsewhere": code that solves the equation where a method exists, and says what it computes ----
   The output explains itself: each step is printed, every symbol is defined before it is used, and lists of
   solutions come one per line, numbered. say() writes one printed line in the language's own syntax. */
const sayPy = (t, ...ex) => `print("${t}"${ex.length ? ' % (' + ex.join(', ') + (ex.length === 1 ? ',' : '') + ')' : ''})`;
const sayMg = (t, ...ex) => `printf "${t.replace(/%s/g, '%o')}\\n"${ex.length ? ', ' + ex.join(', ') : ''};`;
// Pell-type X^2 - D*Y^2 = N (D > 0 not a square): continued fraction of sqrt(D), fundamental unit, Nagell's bounds.
// o.X, o.Y: names shown for the two unknowns; o.back: steps that map the solutions back to another equation.
function pellCode(D, N, o = {}) {
  const X = o.X || 'x', Y = o.Y || 'y', back = o.back, gen = N !== 1n || !!back;
  const eqT = `${X}^2 - ${D}*${Y}^2 = ${N}`;
  const intro = o.intro || [`We solve ${eqT} in integers (a Pell-type equation).`];
  const step3 = [`Step 3. Every solution has the form ${X} + ${Y}*sqrt(${D}) = +-(u + v*sqrt(${D}))*(x1 + y1*sqrt(${D}))^k, with k an integer`,
    `        and (u, v) one of finitely many fundamental solutions: solutions of ${eqT} itself.`];
  // ---- Sage ----
  const sg = [`# ${eqT}: continued fractions, then the fundamental solutions`, `D, N = ${D}, ${N}`, 'K.<s> = QuadraticField(D)       # s = sqrt(D), exactly', ...intro.map(t => sayPy(t)), 'print()',
    'cf = continued_fraction(s)', sayPy('Step 1. As a continued fraction, sqrt(%s) = %s (the block in parentheses repeats forever).', 'D', 'cf'),
    sayPy('Step 2. The convergents p/q of this continued fraction are the best rational approximations to sqrt(%s).', 'D'),
    sayPy('        The first one with p^2 - %s*q^2 = 1 gives the fundamental solution (x1, y1) = (p, q): the smallest', 'D'),
    sayPy('        solution of x^2 - %s*y^2 = 1 in positive integers (Lagrange).', 'D'),
    'k = 0', 'while cf.convergent(k).numerator()^2 - D*cf.convergent(k).denominator()^2 != 1:', '    k += 1',
    'x1, y1 = cf.convergent(k).numerator(), cf.convergent(k).denominator()', 'eps = x1 + y1*s', sayPy('        It is convergent number %s:  x1 = %s,  y1 = %s.', 'k', 'x1', 'y1')];
  if (!gen) sg.push(sayPy(`Step 3. Every solution is ${X} + ${Y}*sqrt(%s) = +-(x1 + y1*sqrt(%s))^k for an integer k (the sign and negative k`, 'D', 'D'),
    sayPy(`        give the solutions with negative ${X} or ${Y}). Expanding the powers, the solutions with ${X}, ${Y} >= 0 are:`),
    'for k in [0..5]:', '    a, b = (eps^k).list()', `    ${sayPy(`  k = %s:  ${X} = %s,  ${Y} = %s`, 'k', 'a', 'b')}`, sayPy('  ... and so on: each one is about %s times the previous.', 'eps.n(digits=6)'));
  else { sg.push(...step3.map(t => sayPy(t)),
    N > 0n ? 'vmax = isqrt(y1^2*N // (2*(x1 + 1)))     # Nagell: 0 <= v <= y1*sqrt(N/(2(x1 + 1)))' : 'vmax = isqrt(y1^2*(-N) // (2*(x1 - 1)))  # Nagell: 0 <= v <= y1*sqrt(|N|/(2(x1 - 1)))',
    sayPy("        By Nagell's theorem each class has one with 0 <= v <= %s; checking every such v:", 'vmax'),
    'if vmax > 10^7: raise ValueError("this bound is too large to search here")',
    'fund = sorted({(e*isqrt(N + D*v^2), v) for v in [0..vmax] if (N + D*v^2).is_square() for e in [1, -1]})',
    'if not fund:', `    ${sayPy(`        there are none, so ${eqT} has no integer solutions.`)}`,
    'for i, (u, v) in enumerate(fund):', `    ${sayPy('  %s.  u = %s,  v = %s', 'i + 1', 'u', 'v')}`);
    if (back) sg.push(...back.sg);
    else sg.push(`sols = {tuple((e*(u + v*s)*eps^k).list()) for (u, v) in fund for e in [1, -1] for k in [-6..6]}`, `pos = sorted(t for t in sols if min(t) >= 0)[:8]`,
      'if fund:', `    ${sayPy(`Step 4. Multiplying by powers of x1 + y1*sqrt(%s) gives all solutions. The smallest with ${X}, ${Y} >= 0:`, 'D')}`,
      'for i, (a, b) in enumerate(pos):', `    ${sayPy(`  %s.  ${X} = %s,  ${Y} = %s`, 'i + 1', 'a', 'b')}`); }
  // ---- SymPy (plain Python integers) ----
  const sp = [`# ${eqT}: continued fractions with SymPy, then SymPy's diop_DN for the fundamental solutions`,
    'from sympy import sqrt, continued_fraction_periodic, continued_fraction_iterator, continued_fraction_convergents',
    'from sympy.solvers.diophantine.diophantine import diop_DN', `D, N = ${D}, ${N}`, ...intro.map(t => sayPy(t)), 'print()',
    'a0, period = continued_fraction_periodic(0, 1, D)',
    sayPy('Step 1. As a continued fraction, sqrt(%s) = [%s; %s, ...] where the block %s repeats forever.', 'D', 'a0', "', '.join(map(str, period))", 'period'),
    sayPy('Step 2. The convergents p/q of this continued fraction are the best rational approximations to sqrt(%s).', 'D'),
    sayPy('        The first one with p^2 - %s*q^2 = 1 gives the fundamental solution (x1, y1) = (p, q): the smallest', 'D'),
    sayPy('        solution of x^2 - %s*y^2 = 1 in positive integers (Lagrange).', 'D'),
    'for k, c in enumerate(continued_fraction_convergents(continued_fraction_iterator(sqrt(D)))):', '    if c.p**2 - D*c.q**2 == 1: break',
    'x1, y1 = int(c.p), int(c.q)', sayPy('        It is convergent number %s:  x1 = %s,  y1 = %s.', 'k', 'x1', 'y1'),
    'def times_unit(x, y, k):   # (x + y*sqrt(D))*(x1 + y1*sqrt(D))^k, for any integer k', '    for _ in range(abs(k)):',
    '        x, y = (x1*x + D*y1*y, y1*x + x1*y) if k > 0 else (x1*x - D*y1*y, x1*y - y1*x)', '    return x, y'];
  if (!gen) sp.push(sayPy(`Step 3. Every solution is ${X} + ${Y}*sqrt(%s) = +-(x1 + y1*sqrt(%s))^k for an integer k (the sign and negative k`, 'D', 'D'),
    sayPy(`        give the solutions with negative ${X} or ${Y}). Expanding the powers, the solutions with ${X}, ${Y} >= 0 are:`),
    'for k in range(6):', `    ${sayPy(`  k = %s:  ${X} = %s,  ${Y} = %s`, 'k', '*times_unit(1, 0, k)')}`);
  else { sp.push(...step3.map(t => sayPy(t)), sayPy("        SymPy's diop_DN finds them (one per class, by the Lagrange-Matthews-Mollin method):"),
    'fund = sorted({(e*int(u), int(v)) for u, v in diop_DN(D, N) for e in (1, -1)})', 'if not fund:', `    ${sayPy(`        there are none, so ${eqT} has no integer solutions.`)}`,
    'for i, (u, v) in enumerate(fund):', `    ${sayPy('  %s.  u = %s,  v = %s', 'i + 1', 'u', 'v')}`);
    if (back) sp.push(...back.sp);
    else sp.push('sols = {times_unit(e*u, e*v, k) for u, v in fund for e in (1, -1) for k in range(-6, 7)}', 'pos = sorted(t for t in sols if min(t) >= 0)[:8]',
      'if fund:', `    ${sayPy(`Step 4. Multiplying by powers of x1 + y1*sqrt(%s) gives all solutions. The smallest with ${X}, ${Y} >= 0:`, 'D')}`,
      'for i, (a, b) in enumerate(pos):', `    ${sayPy(`  %s.  ${X} = %s,  ${Y} = %s`, 'i + 1', 'a', 'b')}`); }
  // ---- Magma ----
  const mg = [`// ${eqT}: continued fractions, then the fundamental solutions`, `D := ${D}; N := ${N};`, ...intro.map(t => sayMg(t)), 'print "";',
    '// the continued fraction of sqrt(D), exactly: a(i+1) = Floor((a0 + m)/d) with the usual recurrence for m, d',
    'a0 := Isqrt(D); m := 0; d := 1; a := a0; p0 := 1; p := a0; q0 := 0; q := 1; quotients := [a0];',
    'while p^2 - D*q^2 ne 1 do',
    '  m := d*a - m; d := (D - m^2) div d; a := (a0 + m) div d; Append(~quotients, a);', '  t := p; p := a*p + p0; p0 := t; t := q; q := a*q + q0; q0 := t;', 'end while;',
    'x1 := p; y1 := q;',
    sayMg('Step 1. The continued fraction of sqrt(%s) begins %s (it is periodic after the first term).', 'D', 'quotients'),
    sayMg('Step 2. Its convergents p/q are the best rational approximations to sqrt(%s); the first with p^2 - %s*q^2 = 1', 'D', 'D'),
    sayMg('        is the fundamental solution (x1, y1) = (p, q), the smallest positive solution of x^2 - %s*y^2 = 1:', 'D'),
    sayMg('        convergent number %s,  x1 = %s,  y1 = %s.', '#quotients - 1', 'x1', 'y1'),
    '// (x + y*sqrt(D))*(x1 + y1*sqrt(D))^k for any integer k', 'function TimesUnit(x0, y0, k, x1, y1, D)', '  a := x0; b := y0;', '  for i in [1..Abs(k)] do',
    '    if k gt 0 then t := x1*a + D*y1*b; b := y1*a + x1*b; else t := x1*a - D*y1*b; b := x1*b - y1*a; end if; a := t;', '  end for;', '  return <a, b>;', 'end function;'];
  if (!gen) mg.push(sayMg(`Step 3. Every solution is ${X} + ${Y}*sqrt(%s) = +-(x1 + y1*sqrt(%s))^k for an integer k (the sign and negative k`, 'D', 'D'),
    sayMg(`        give the solutions with negative ${X} or ${Y}). Expanding the powers, the solutions with ${X}, ${Y} >= 0 are:`),
    'for k in [0..5] do', `  w := TimesUnit(1, 0, k, x1, y1, D); ${sayMg(`  k = %s:  ${X} = %s,  ${Y} = %s`, 'k', 'w[1]', 'w[2]')}`, 'end for;');
  else { mg.push(...step3.map(t => sayMg(t)),
    N > 0n ? 'vmax := Isqrt(y1^2*N div (2*(x1 + 1)));   // Nagell' : 'vmax := Isqrt(y1^2*(-N) div (2*(x1 - 1)));   // Nagell',
    sayMg("        By Nagell's theorem each class has one with 0 <= v <= %s; checking every such v:", 'vmax'),
    'fund := [];', 'for v in [0..vmax] do', '  r := N + D*v^2;', '  if r ge 0 and IsSquare(r) then fund cat:= [<Isqrt(r), v>, <-Isqrt(r), v>]; end if;', 'end for;',
    `if #fund eq 0 then ${sayMg(`        there are none, so ${eqT} has no integer solutions.`)} end if;`,
    'for i in [1..#fund] do', `  ${sayMg('  %s.  u = %s,  v = %s', 'i', 'fund[i][1]', 'fund[i][2]')}`, 'end for;');
    if (back) mg.push(...back.mg);
    else mg.push('sols := {TimesUnit(e*f[1], e*f[2], k, x1, y1, D) : f in fund, e in [1, -1], k in [-6..6]};',
      'pos := Sort([t : t in sols | t[1] ge 0 and t[2] ge 0], func<a, b | a[1] - b[1]>);',
      `if #fund gt 0 then ${sayMg(`Step 4. Multiplying by powers of x1 + y1*sqrt(%s) gives all solutions. The smallest with ${X}, ${Y} >= 0:`, 'D')} end if;`,
      'for i in [1..Min(8, #pos)] do', `  ${sayMg(`  %s.  ${X} = %s,  ${Y} = %s`, 'i', 'pos[i][1]', 'pos[i][2]')}`, 'end for;'); }
  return { sage: sg.join('\n'), magma: mg.join('\n'), sympy: sp.join('\n') };
}
// a*x^2 + b*x*y + c*y^2 + d*x + e*y + f = 0 with D = b^2 - 4ac > 0 not a square, a != 0: with X = 2a*x + b*y + d,
// E = 2ae - bd, G = 4af - d^2 and Y = D*y - E, it becomes Y^2 - D*X^2 = E^2 + D*G; solve that, map back, keep integers
function binQuadPellCode(q, vars, idx, pretty) {
  let { a, b, c, d, e, f } = q; let [i, j] = idx;
  if (a === 0n) { [a, c] = [c, a]; [d, e] = [e, d]; [i, j] = [j, i]; }
  const D = b * b - 4n * a * c, E = 2n * a * e - b * d, G = 4n * a * f - d * d, N = E * E + D * G;
  const xs = vars[i], ys = vars[j];
  const orig = pretty;
  const sg = (c0, v) => c0 === 0n ? '' : `${c0 < 0n ? ' - ' : ' + '}${babs(c0) === 1n && v ? '' : babs(c0)}${v && babs(c0) !== 1n ? '*' : ''}${v}`; // ' + 3*y'
  const lin = (...ts) => { const t = ts.map(([c0, v]) => sg(c0, v)).join('').replace(/^ \+ /, '').replace(/^ - /, '-'); return t || '0'; };
  const intro = [`We solve ${orig} in integers.`, `Its discriminant b^2 - 4ac is ${D}, positive and not a square. Completing the square twice,`,
    `with X = ${lin([2n * a, xs], [b, ys], [d, ''])} and Y = ${lin([D, ys], [-E, ''])}, turns it into the Pell-type equation Y^2 - ${D}*X^2 = ${N}.`,
    `Below, x1, y1, u, v refer to that equation, with Y in the role of x and X in the role of y.`];
  const s4 = [`Step 4. Back to ${xs} and ${ys}: ${ys} = (${lin([1n, 'Y'], [E, ''])})/${D} and ${xs} = (${lin([1n, 'X'], [-b, ys], [-d, ''])})/${2n * a}. Every solution comes from some`,
    `        class and some k; keeping the integer ones from |k| <= 7, smallest first:`];
  const sgB = [`a, b, d, E = ${a}, ${b}, ${d}, ${E}`, ...s4.map(t => sayPy(t)), 'found = set()',
    'for (u, v) in fund:', '    for e in [1, -1]:', '        for k in [-7..7]:', '            Yv, Xv = (e*(u + v*s)*eps^k).list()',
    '            if (Yv + E) % D == 0 and (Xv - b*((Yv + E)//D) - d) % (2*a) == 0:', '                found.add(((Xv - b*((Yv + E)//D) - d)//(2*a), (Yv + E)//D))',
    'for i, (x, y) in enumerate(sorted(found, key=lambda t: max(abs(t[0]), abs(t[1])))[:12]):', `    ${sayPy(`  %s.  ${xs} = %s,  ${ys} = %s`, 'i + 1', 'x', 'y')}`];
  const spB = [`a, b, d, E = ${a}, ${b}, ${d}, ${E}`, ...s4.map(t => sayPy(t)), 'found = set()',
    'for u, v in fund:', '    for e in (1, -1):', '        for k in range(-7, 8):', '            Yv, Xv = times_unit(e*u, e*v, k)',
    '            if (Yv + E) % D == 0 and (Xv - b*((Yv + E)//D) - d) % (2*a) == 0:', '                found.add(((Xv - b*((Yv + E)//D) - d)//(2*a), (Yv + E)//D))',
    'for i, (x, y) in enumerate(sorted(found, key=lambda t: max(abs(t[0]), abs(t[1])))[:12]):', `    ${sayPy(`  %s.  ${xs} = %s,  ${ys} = %s`, 'i + 1', 'x', 'y')}`];
  const mgB = [`aa := ${a}; bb := ${b}; dd := ${d}; E := ${E};`, ...s4.map(t => sayMg(t)), 'found := {};',
    'for f in fund do for e in [1, -1] do for k in [-7..7] do', '  w := TimesUnit(e*f[1], e*f[2], k, x1, y1, D);',
    '  if (w[1] + E) mod D eq 0 then yy := (w[1] + E) div D;', '    if (w[2] - bb*yy - dd) mod (2*aa) eq 0 then Include(~found, <(w[2] - bb*yy - dd) div (2*aa), yy>); end if; end if;',
    'end for; end for; end for;', 'L := Sort(SetToSequence(found), func<s, t | Max(Abs(s[1]), Abs(s[2])) - Max(Abs(t[1]), Abs(t[2]))>);',
    'for i in [1..Min(12, #L)] do', `  ${sayMg(`  %s.  ${xs} = %s,  ${ys} = %s`, 'i', 'L[i][1]', 'L[i][2]')}`, 'end for;'];
  return pellCode(D, N, { X: 'Y', Y: 'X', intro, back: { sg: sgB, sp: spB, mg: mgB } });
}
// bounded conic (D < 0): the first variable lies between the roots of the discriminant in the second; check every value
function ellipseCode(q, vars, idx, pretty) {
  const { a, b, c, d, e, f } = q; const [i, j] = idx; const xs = vars[i], ys = vars[j];
  const orig = pretty;
  const tup = vars.map((v, k) => k === i ? 'x' : k === j ? 'y' : '0').join(', ');
  const t1 = [`We solve ${orig} in integers. Write it as a*${xs}^2 + b*${xs}*${ys} + c*${ys}^2 + d*${xs} + e*${ys} + f = 0, so`, `(a, b, c, d, e, f) = (${a}, ${b}, ${c}, ${d}, ${e}, ${f}). The discriminant b^2 - 4ac = ${b * b - 4n * a * c} is negative: the curve is an ellipse,`,
    `so there are finitely many solutions. As a quadratic in ${ys}, the equation has a real root only when its`,
    `discriminant Delta(${xs}) = (b*${xs} + e)^2 - 4c(a*${xs}^2 + d*${xs} + f) = A2*${xs}^2 + A1*${xs} + A0 is >= 0, and an integer root only when`, `Delta(${xs}) is a perfect square.`];
  const sage = [`# ${orig}: an ellipse, so a finite check is complete`, `a, b, c, d, e, f = ${a}, ${b}, ${c}, ${d}, ${e}, ${f}`, ...t1.map(t => sayPy(t)),
    'A2, A1, A0 = b^2 - 4*a*c, 2*b*e - 4*c*d, e^2 - 4*c*f',
    `M = (abs(A1) + isqrt(max(A1^2 - 4*A2*A0, 0)) + 1) // (-2*A2) + 1    # A2 < 0, so Delta < 0 outside [-M, M]`,
    sayPy(`Here A2 = %s, A1 = %s, A0 = %s, so Delta(${xs}) < 0 unless |${xs}| <= %s. Checking each such ${xs}:`, 'A2', 'A1', 'A0', 'M'),
    'sols = []', 'for x in [-M..M]:', '    t = A2*x^2 + A1*x + A0', '    if t >= 0 and t.is_square():', '        for r in {isqrt(t), -isqrt(t)}:',
    '            if (r - b*x - e) % (2*c) == 0:', `                y = (r - b*x - e) // (2*c); sols.append((${tup}))`, 'sols.sort()',
    sayPy(`There are %s solutions (${vars.join(', ')}):`, 'len(sols)'), 'for i, s in enumerate(sols):', `    ${sayPy('  %s.  %s', 'i + 1', 's')}`, 'print("SOLUTIONS", sols)'].join('\n');
  const magma = [`// ${orig}: an ellipse, so a finite check is complete`, `a := ${a}; b := ${b}; c := ${c}; d := ${d}; e := ${e}; f := ${f};`, ...t1.map(t => sayMg(t)),
    'A2 := b^2 - 4*a*c; A1 := 2*b*e - 4*c*d; A0 := e^2 - 4*c*f;', 'M := (Abs(A1) + Isqrt(Max(A1^2 - 4*A2*A0, 0)) + 1) div (-2*A2) + 1;',
    sayMg(`Here A2 = %s, A1 = %s, A0 = %s, so Delta(${xs}) < 0 unless |${xs}| <= %s. Checking each such ${xs}:`, 'A2', 'A1', 'A0', 'M'),
    'sols := {};', 'for x in [-M..M] do', '  t := A2*x^2 + A1*x + A0;', '  if t ge 0 and IsSquare(t) then', '    for r in {Isqrt(t), -Isqrt(t)} do',
    '      if (r - b*x - e) mod (2*c) eq 0 then Include(~sols, <x, (r - b*x - e) div (2*c)>); end if;', '    end for;', '  end if;', 'end for;',
    'L := Sort(SetToSequence(sols), func<s, t | s[1] ne t[1] select s[1] - t[1] else s[2] - t[2]>);', sayMg(`There are %s solutions (${xs}, ${ys}):`, '#L'), 'for i in [1..#L] do', `  ${sayMg('  %s.  %s', 'i', 'L[i]')}`, 'end for;'].join('\n');
  return { sage, magma };
}
/* x^2 - D y^2 = 1 when the fundamental solution is huge but D = D0 f^2 has a square factor: the code finds D0's fundamental
   solution, the least power j with f | Y (working mod f), and prints only the first and last digits, the digit count and the
   regulator. powerSteps(lang, D, X, Y, n) returns the lines that do this, with the step number n; they leave x1, y1 defined. */
function powerSteps(lang, Dn, X, Y, n) {
  if (lang === 'sage') return [
    `D0 = ${Dn}.squarefree_part(); f = isqrt(${Dn} // D0)      # ${Dn} = f^2 * D0`,
    `print("Step ${n}. Write %s = %s^2 * %s. Then (${X}, %s*${Y}) solves X^2 - %s*Y^2 = 1 with Y divisible by %s." % (${Dn}, f, D0, f, D0, f))`,
    'K.<s> = QuadraticField(D0)       # s = sqrt(D0), exactly', 'cf = continued_fraction(s)', 'i = 0',
    'while cf.convergent(i).numerator()^2 - D0*cf.convergent(i).denominator()^2 != 1:', '    i += 1',
    'x0, y0 = cf.convergent(i).numerator(), cf.convergent(i).denominator()',
    `print("        The fundamental solution of X^2 - %s*Y^2 = 1 comes from the continued fraction of sqrt(%s) (convergent number %s):" % (D0, D0, i))`,
    'print("          x0 = %s" % x0)', 'print("          y0 = %s" % y0)',
    'Zf = Zmod(f); a, c, j = Zf(x0), Zf(y0), 1     # (x0 + y0*s)^j modulo f',
    'while c != 0:', '    a, c, j = a*x0 + D0*c*y0, a*y0 + c*x0, j + 1',
    `print("        Every solution of X^2 - %s*Y^2 = 1 is +-(x0 + y0*sqrt(%s))^j. Computing modulo %s, the first power with %s | Y is j = %s." % (D0, D0, f, f, j))`,
    'X1, Y1 = [ZZ(t) for t in ((x0 + y0*s)^j).list()]', 'x1, y1 = X1, Y1 // f',
    'show = lambda t: "%s...%s  (%s digits)" % (str(t)[:20], str(t)[-20:], len(str(t))) if len(str(t)) > 60 else str(t)',
    `print("Step ${n + 1}. So the fundamental solution of ${X}^2 - %s*${Y}^2 = 1 is ${X}1 + ${Y}1*sqrt(%s) = (x0 + y0*sqrt(%s))^%s:" % (${Dn}, ${Dn}, D0, j))`,
    `print("          ${X}1 = %s" % show(x1))`, `print("          ${Y}1 = %s" % show(y1))`,
    `print("        Check: ${X}1^2 - %s*${Y}1^2 = %s.  Regulator: log(${X}1 + ${Y}1*sqrt(%s)) = %s." % (${Dn}, x1^2 - ${Dn}*y1^2, ${Dn}, j*log(RR(x0) + RR(y0)*sqrt(RR(D0)))))`];
  if (lang === 'py') return [
    `fac = factorint(${Dn}); f = 1`, 'for p, e in fac.items():', '    f *= p**(e // 2)', `D0 = ${Dn} // f**2`,
    `print("Step ${n}. Write %s = %s^2 * %s. Then (${X}, %s*${Y}) solves X^2 - %s*Y^2 = 1 with Y divisible by %s." % (${Dn}, f, D0, f, D0, f))`,
    'for i, cv in enumerate(continued_fraction_convergents(continued_fraction_iterator(sqrt(D0)))):', '    if cv.p**2 - D0*cv.q**2 == 1: break',
    'x0, y0 = int(cv.p), int(cv.q)',
    `print("        The fundamental solution of X^2 - %s*Y^2 = 1 comes from the continued fraction of sqrt(%s) (convergent number %s):" % (D0, D0, i))`,
    'print("          x0 = %s" % x0)', 'print("          y0 = %s" % y0)',
    'a, c, j = x0 % f, y0 % f, 1      # (x0 + y0*sqrt(D0))^j modulo f', 'while c % f:', '    a, c, j = (a*x0 + D0*c*y0) % f, (a*y0 + c*x0) % f, j + 1',
    `print("        Every solution of X^2 - %s*Y^2 = 1 is +-(x0 + y0*sqrt(%s))^j. Computing modulo %s, the first power with %s | Y is j = %s." % (D0, D0, f, f, j))`,
    'def unit_power(j):   # (x0 + y0*sqrt(D0))^j by repeated squaring', '    rx, ry, bx, by = 1, 0, x0, y0', '    while j:',
    '        if j & 1: rx, ry = rx*bx + D0*ry*by, rx*by + ry*bx', '        bx, by, j = bx*bx + D0*by*by, 2*bx*by, j >> 1', '    return rx, ry',
    'X1, Y1 = unit_power(j); x1, y1 = X1, Y1 // f',
    'show = lambda t: "%s...%s  (%s digits)" % (str(t)[:20], str(t)[-20:], len(str(t))) if len(str(t)) > 60 else str(t)',
    `print("Step ${n + 1}. So the fundamental solution of ${X}^2 - %s*${Y}^2 = 1 is ${X}1 + ${Y}1*sqrt(%s) = (x0 + y0*sqrt(%s))^%s:" % (${Dn}, ${Dn}, D0, j))`,
    `print("          ${X}1 = %s" % show(x1))`, `print("          ${Y}1 = %s" % show(y1))`,
    `print("        Check: ${X}1^2 - %s*${Y}1^2 = %s.  Regulator: log(${X}1 + ${Y}1*sqrt(%s)) = %.3f." % (${Dn}, x1**2 - ${Dn}*y1**2, ${Dn}, j*log(x0 + y0*D0**0.5)))`];
  return [ // Magma
    `D0, f := SquarefreeFactorization(${Dn});      // ${Dn} = D0 * f^2`,
    `printf "Step ${n}. Write %o = %o^2 * %o. Then (${X}, %o*${Y}) solves X^2 - %o*Y^2 = 1 with Y divisible by %o.\\n", ${Dn}, f, D0, f, D0, f;`,
    'a0 := Isqrt(D0); m := 0; dd := 1; a := a0; p0 := 1; p := a0; q0 := 0; q := 1; i := 0;',
    'while p^2 - D0*q^2 ne 1 do', '  m := dd*a - m; dd := (D0 - m^2) div dd; a := (a0 + m) div dd; i +:= 1;', '  t := p; p := a*p + p0; p0 := t; t := q; q := a*q + q0; q0 := t;', 'end while;',
    'x0 := p; y0 := q;',
    'printf "        The fundamental solution of X^2 - %o*Y^2 = 1 comes from the continued fraction of sqrt(%o) (convergent number %o):\\n", D0, D0, i;',
    'printf "          x0 = %o\\n          y0 = %o\\n", x0, y0;',
    'u := x0 mod f; v := y0 mod f; j := 1;', 'while v ne 0 do', '  u, v := Explode([(u*x0 + D0*v*y0) mod f, (u*y0 + v*x0) mod f]); j +:= 1;', 'end while;',
    'printf "        Every solution of X^2 - %o*Y^2 = 1 is +-(x0 + y0*sqrt(%o))^j. Computing modulo %o, the first power with %o | Y is j = %o.\\n", D0, D0, f, f, j;',
    'K<s> := QuadraticField(D0); e := Eltseq((x0 + y0*s)^j);', 'x1 := Integers()!e[1]; y1 := (Integers()!e[2]) div f;',
    'function Show(t) str := IntegerToString(t); if #str le 60 then return str; end if; return Substring(str, 1, 20) cat "..." cat Substring(str, #str - 19, 20) cat Sprintf("  (%o digits)", #str); end function;',
    `printf "Step ${n + 1}. So the fundamental solution of ${X}^2 - %o*${Y}^2 = 1 is ${X}1 + ${Y}1*sqrt(%o) = (x0 + y0*sqrt(%o))^%o:\\n", ${Dn}, ${Dn}, D0, j;`,
    `printf "          ${X}1 = %o\\n          ${Y}1 = %o\\n", Show(x1), Show(y1);`,
    `printf "        Check: ${X}1^2 - %o*${Y}1^2 = %o.  Regulator: log(${X}1 + ${Y}1*sqrt(%o)) = %o.\\n", ${Dn}, x1^2 - ${Dn}*y1^2, ${Dn}, j*Log(RealField(30)!x0 + RealField(30)!y0*Sqrt(RealField(30)!D0));`];
}
function pellPowerCode(D, X, Y) {
  const intro = `We solve ${X}^2 - ${D}*${Y}^2 = 1 in integers (a Pell equation). Its fundamental solution is huge, so we build it as a power and print only its ends.`;
  const sage = [`# ${X}^2 - ${D}*${Y}^2 = 1: the fundamental solution as a power of a smaller one`, `Dp = ${D}`, `print("${intro}")`, 'print()', ...powerSteps('sage', 'Dp', X, Y, 1),
    `print("Step 3. Every solution is ${X} + ${Y}*sqrt(%s) = +-(${X}1 + ${Y}1*sqrt(%s))^k for an integer k (Lagrange)." % (Dp, Dp))`].join('\n');
  const sympy = [`# ${X}^2 - ${D}*${Y}^2 = 1: the fundamental solution as a power of a smaller one`, 'import sys; sys.set_int_max_str_digits(0)   # allow printing huge integers',
    'from math import log', 'from sympy import factorint, sqrt, continued_fraction_iterator, continued_fraction_convergents', `Dp = ${D}`, `print("${intro}")`, 'print()',
    ...powerSteps('py', 'Dp', X, Y, 1), `print("Step 3. Every solution is ${X} + ${Y}*sqrt(%s) = +-(${X}1 + ${Y}1*sqrt(%s))^k for an integer k (Lagrange)." % (Dp, Dp))`].join('\n');
  const magma = [`// ${X}^2 - ${D}*${Y}^2 = 1: the fundamental solution as a power of a smaller one`, `Dp := ${D};`, `printf "${intro}\\n\\n";`, ...powerSteps('mg', 'Dp', X, Y, 1),
    `printf "Step 3. Every solution is ${X} + ${Y}*sqrt(%o) = +-(${X}1 + ${Y}1*sqrt(%o))^k for an integer k (Lagrange).\\n", Dp, Dp;`].join('\n');
  return { sage, sympy, magma };
}
// Archimedes' cattle problem in the poem's names: the linear relations, the square, the triangular number, then Pell
const CATTLE_ROWS = [[6, -5, 0, -6, 0, 0, 0, 0], [0, 20, -9, -20, 0, 0, 0, 0], [-13, 0, 42, -42, 0, 0, 0, 0], [0, -7, 0, 0, 12, -7, 0, 0], [0, 0, -9, 0, 0, 20, -9, 0], [0, 0, 0, -11, 0, 0, 30, -11], [-13, 0, 0, 0, -13, 0, 0, 42]];
function cattleCode() {
  const rows = '[' + CATTLE_ROWS.map(r => '[' + r.join(', ') + ']').join(', ') + ']';
  const head = ["Archimedes' cattle problem. W, B, D, Y = white, black, dappled, yellow bulls; w, b, d, y = cows of the same colours.",
    'The poem: W = (1/2 + 1/3)B + Y, B = (1/4 + 1/5)D + Y, D = (1/6 + 1/7)W + Y, w = (1/3 + 1/4)(B + b), b = (1/4 + 1/5)(D + d),',
    'd = (1/5 + 1/6)(Y + y), y = (1/6 + 1/7)(W + w); W + B is a square and D + Y is a triangular number n(n + 1)/2.'];
  const sage = ['# Archimedes\' cattle problem: seven linear relations, a square and a triangular number', ...head.map(t => `print("${t}")`), 'print()',
    'names = ["W", "B", "D", "Y", "w", "b", "d", "y"]', `A = matrix(ZZ, ${rows})   # the seven relations, cleared of fractions`,
    'v = A.right_kernel().basis()[0]', 'v = v if v[0] > 0 else -v',
    'print("Step 1. The seven linear relations leave one degree of freedom: every herd is k times")', 'for nm, c in zip(names, v):', '    print("          %s = %s" % (nm, c))',
    'print("        (%s cattle in all when k = 1)." % sum(v))',
    'sq = v[0] + v[1]; q = sq.squarefree_part()',
    'print("Step 2. W + B = %s*k = (%s)*k is a square exactly when k = %s*t^2; then W + B = (%s*t)^2." % (sq, factor(sq), q, isqrt(sq*q)))',
    'tri = v[2] + v[3]; Dp = 8*tri*q',
    'print("Step 3. D + Y = %s*k = %s*t^2 must equal n(n + 1)/2. Multiplying by 8 and adding 1: (2n + 1)^2 - %s*t^2 = 1," % (tri, tri*q, Dp))',
    'print("        a Pell equation in x = 2n + 1 and t.")', ...powerSteps('sage', 'Dp', 'x', 't', 4),
    'herd = [q*y1^2*c for c in v]; n = (x1 - 1) // 2',
    'print("Step 6. The smallest herd: t = t1, k = %s*t1^2. First and last 20 digits of each count:" % q)', 'for nm, c in zip(names, herd):', '    print("          %s = %s" % (nm, show(c)))',
    'print("        In all %s cattle, about %s." % (show(sum(herd)), RR(sum(herd)).str(digits=7)))',
    'W, B, D, Y, w, b, d, y = herd', 'ok = A*vector(herd) == 0 and (W + B).is_square() and 2*(D + Y) == n*(n + 1)',
    'print("        Check: the seven relations hold, W + B is a square and D + Y = n(n + 1)/2 with n = (x1 - 1)/2: %s." % ok)',
    'print("Step 7. Higher powers of x1 + t1*sqrt(%s) give the larger herds: infinitely many." % Dp)'].join('\n');
  const sympy = ['# Archimedes\' cattle problem: seven linear relations, a square and a triangular number', 'import sys; sys.set_int_max_str_digits(0)   # allow printing huge integers',
    'from math import log, isqrt, lcm, gcd', 'from functools import reduce', 'from sympy import Matrix, factorint, sqrt, continued_fraction_iterator, continued_fraction_convergents',
    ...head.map(t => `print("${t}")`), 'print()', 'names = ["W", "B", "D", "Y", "w", "b", "d", "y"]', `A = Matrix(${rows})   # the seven relations, cleared of fractions`,
    'v = A.nullspace()[0]; v = [int(c * reduce(lcm, [int(e.q) for e in v])) for c in v]; g = reduce(gcd, v); v = [c // g for c in v]', 'v = v if v[0] > 0 else [-c for c in v]',
    'print("Step 1. The seven linear relations leave one degree of freedom: every herd is k times")', 'for nm, c in zip(names, v):', '    print("          %s = %s" % (nm, c))',
    'print("        (%s cattle in all when k = 1)." % sum(v))',
    'sq = v[0] + v[1]; q = 1', 'for p, e in factorint(sq).items():', '    q *= p**(e % 2)',
    'print("Step 2. W + B = %s*k = (%s)*k is a square exactly when k = %s*t^2; then W + B = (%s*t)^2." % (sq, " * ".join("%s^%s" % pe if pe[1] > 1 else str(pe[0]) for pe in factorint(sq).items()), q, isqrt(sq*q)))',
    'tri = v[2] + v[3]; Dp = 8*tri*q',
    'print("Step 3. D + Y = %s*k = %s*t^2 must equal n(n + 1)/2. Multiplying by 8 and adding 1: (2n + 1)^2 - %s*t^2 = 1," % (tri, tri*q, Dp))',
    'print("        a Pell equation in x = 2n + 1 and t.")', ...powerSteps('py', 'Dp', 'x', 't', 4),
    'herd = [q*y1**2*c for c in v]; n = (x1 - 1) // 2',
    'print("Step 6. The smallest herd: t = t1, k = %s*t1^2. First and last 20 digits of each count:" % q)', 'for nm, c in zip(names, herd):', '    print("          %s = %s" % (nm, show(c)))',
    'tot = str(sum(herd)); print("        In all %s cattle, about %s.%se%s." % (show(sum(herd)), tot[0], tot[1:7], len(tot) - 1))',
    'W, B, D, Y, w, b, d, y = herd', 'ok = all(sum(r*c for r, c in zip(row, herd)) == 0 for row in A.tolist()) and isqrt(W + B)**2 == W + B and 2*(D + Y) == n*(n + 1)',
    'print("        Check: the seven relations hold, W + B is a square and D + Y = n(n + 1)/2 with n = (x1 - 1)/2: %s." % ok)',
    'print("Step 7. Higher powers of x1 + t1*sqrt(%s) give the larger herds: infinitely many." % Dp)'].join('\n');
  const magma = ['// Archimedes\' cattle problem: seven linear relations, a square and a triangular number', ...head.map(t => `printf "${t}\\n";`), 'printf "\\n";',
    'names := ["W", "B", "D", "Y", "w", "b", "d", "y"];', `A := Matrix(Integers(), ${rows});   // the seven relations, cleared of fractions`,
    'v := Eltseq(Basis(NullSpace(Transpose(A)))[1]); if v[1] lt 0 then v := [-c : c in v]; end if;',
    'printf "Step 1. The seven linear relations leave one degree of freedom: every herd is k times\\n";', 'for i in [1..8] do printf "          %o = %o\\n", names[i], v[i]; end for;',
    'printf "        (%o cattle in all when k = 1).\\n", &+v;',
    'sq := v[1] + v[2]; q := SquarefreeFactorization(sq);',
    'printf "Step 2. W + B = %o*k = (%o)*k is a square exactly when k = %o*t^2; then W + B = (%o*t)^2.\\n", sq, Factorization(sq), q, Isqrt(sq*q);',
    'tri := v[3] + v[4]; Dp := 8*tri*q;',
    'printf "Step 3. D + Y = %o*k = %o*t^2 must equal n(n + 1)/2. Multiplying by 8 and adding 1: (2n + 1)^2 - %o*t^2 = 1,\\n", tri, tri*q, Dp;',
    'printf "        a Pell equation in x = 2n + 1 and t.\\n";', ...powerSteps('mg', 'Dp', 'x', 't', 4),
    'herd := [q*y1^2*c : c in v]; n := (x1 - 1) div 2;',
    'printf "Step 6. The smallest herd: t = t1, k = %o*t1^2. First and last 20 digits of each count:\\n", q;', 'for i in [1..8] do printf "          %o = %o\\n", names[i], Show(herd[i]); end for;',
    'printf "        In all %o cattle.\\n", Show(&+herd);',
    'ok := IsZero(A*Matrix(Integers(), 8, 1, herd)) and IsSquare(herd[1] + herd[2]) and 2*(herd[3] + herd[4]) eq n*(n + 1);',
    'printf "        Check: the seven relations hold, W + B is a square and D + Y = n(n + 1)/2 with n = (x1 - 1)/2: %o.\\n", ok;',
    'printf "Step 7. Higher powers of x1 + t1*sqrt(%o) give the larger herds: infinitely many.\\n", Dp;'].join('\n');
  return { sage, sympy, magma, about: "Archimedes' cattle problem, solved: the code finds the one-parameter family from the seven linear relations, turns the square and triangular conditions into the Pell equation x² − 410286423278424t² = 1, builds its 103,273-digit fundamental solution as the 2329th power of the one for x² − 4729494y² = 1, and prints the smallest herd abbreviated, with an exact check of all nine conditions." };
}
// Family-specific Sage code for recognized families that the general code generator does not solve.
function familyCode(P, cls, poly) {
  const fam = id => cls.fam.find(f => f.id === id); const vars = P.vars, n = vars.length; const eq = P.eqs[0];
  const sq = poly.replace(/\*\*/g, '^');
  const tupleOf = names => n === 1 ? `(${names[0]},)` : `(${names.join(', ')})`;
  if (fam('univariate') && P.eqs.length === 1 && n === 1) {
    return { about: 'One unknown: the Sage code finds the integer roots of the polynomial exactly (the rational root theorem, done by factoring).',
      sage: `R.<${vars[0]}> = ZZ[]\nf = ${sq}\nprint("f =", f, "=", f.factor())\nroots = f.roots(ZZ, multiplicities=False)\nprint("Integer roots (every integer solution):", roots)\nprint("SOLUTIONS", [(r,) for r in roots])` };
  }
  // positive definite diagonal form = N: a finite box
  if (P.eqs.length === 1 && P.domain === 'Z' && eq.terms.every(t => { const d = t.e.reduce((a, b) => a + b, 0); return d === 0 || (d === 2 && t.e.some(e => e === 2) && t.c > 0n); })) {
    const N = -eq.terms.filter(t => t.e.every(e => !e)).reduce((a, t) => a + t.c, 0n);
    const co = vars.map((_, i) => { const t = eq.terms.find(u => u.e[i] === 2); return t ? t.c : 0n; });
    if (N > 0n && N < 10n ** 7n && co.every(c => c > 0n) && n <= 5) {
      const rs = co.map(c => isqrt(N / c));
      return { about: 'A positive definite form equal to a constant has finitely many solutions, all in a box. The Sage code checks every point of the box and lists them; its SOLUTIONS line can certify the list.',
        sage: `# ${sq} = 0 with every coefficient positive: |${vars[0]}| <= sqrt(N / coefficient), and so on\nN = ${N}\nsols = []\n` +
          vars.map((v, i) => `${'    '.repeat(i)}for ${v} in range(-${rs[i]}, ${rs[i]} + 1):`).join('\n') + `\n${'    '.repeat(n)}if ${sq} == 0:\n${'    '.repeat(n + 1)}sols.append(${tupleOf(vars)})\nprint("Every point of the box was checked;", len(sols), "solutions:")\nfor i, s in enumerate(sols):\n    print("  %s.  %s" % (i + 1, s))\nprint("SOLUTIONS", sols)` };
    }
  }
  if (fam('egypt') && P.constraints.positive) { const u = unitFractionForm(P);
    if (u && u.a.every(x => x === u.a[0])) { const a = u.a[0], r = u.r[1] === '1' || u.r[1] === 1n ? `${u.r[0]}` : `${u.r[0]}/${u.r[1]}`;
      return { about: 'Unit fractions in positive integers: ordering the unknowns, the smallest one is at most $k/t$ ($k$ terms left, $t$ the remaining sum), so the search is finite. The Sage code runs it, lists every ordered solution and all their rearrangements.',
        sage: `# sum of 1/x_i over ${n} unknowns equals ${r}/${a}\nfrom itertools import permutations\ntarget = QQ(${r}) / ${a}\ndef search(t, k, lo):\n    # all x_1 <= ... <= x_k with 1/x_1 + ... + 1/x_k = t, x_1 >= lo\n    if t <= 0: return\n    if k == 1:\n        if t.numerator() == 1 and t.denominator() >= lo: yield [t.denominator()]\n        return\n    for x in range(max(lo, ceil(1/t)), floor(k/t) + 1):\n        for rest in search(t - QQ(1)/x, k - 1, x):\n            yield [x] + rest\nsorted_sols = list(search(target, ${n}, 1))\nprint("Solutions with ${vars.join(' <= ')}:", len(sorted_sols))\nfor i, s in enumerate(sorted_sols):\n    print("  %s.  %s" % (i + 1, s))\nsols = sorted(set(p for s in sorted_sols for p in permutations(s)))\nprint("SOLUTIONS", sols)` }; } }
  const gf = fam('genfermat');
  if (P.eqs.length === 1 && n === 3 && eq.deg === 4) { // a X^4 + b X^2 Y^2 + c Y^4 = s Z^2
    const g = (e0, e1, e2) => eq.terms.filter(t => t.e[0] === e0 && t.e[1] === e1 && t.e[2] === e2).reduce((a, t) => a + t.c, 0n);
    const perms = [[0, 1, 2], [0, 2, 1], [1, 2, 0]];
    for (const [ix, iy, iz] of perms) { const ex = (a, b, c) => { const e = [0, 0, 0]; e[ix] = a; e[iy] = b; e[iz] = c; return e; };
      const A = g(...ex(4, 0, 0)), B = g(...ex(2, 2, 0)), C = g(...ex(0, 4, 0)), Sz = -g(...ex(0, 0, 2));
      if (!Sz || eq.terms.length !== [A, B, C, Sz].filter(Boolean).length) continue;
      const a2 = Sz * A, b2 = Sz * B, c2 = Sz * C; const X = vars[ix], Y = vars[iy], Z = vars[iz];
      const Wt = `${Sz === 1n ? '' : Sz === -1n ? '-' : Sz}${varTex(Z)}`, Qt = termsTex([{ c: a2, e: [4, 0] }, { c: b2, e: [2, 2] }, { c: c2, e: [0, 4] }].filter(t => t.c), ['X', 'Y']), Et = weierTex({ a1: 0n, a2: b2, a3: 0n, a4: a2 * c2, a6: 0n }, 'u', 'v');
      return { about: `A quartic of genus 1: with $W = ${Wt}$, $X = ${varTex(X)}$, $Y = ${varTex(Y)}$ it reads $W^2 = ${Qt}$, which maps to the elliptic curve $${Et}$. The Sage code computes its rank and torsion: rank 0 means finitely many rational points, which it lists.`,
        sage: `# ${sq} = 0. Put X = ${X}, Y = ${Y}, W = ${Sz}*${Z}: W^2 = (${a2}) X^4 + (${b2}) X^2 Y^2 + (${c2}) Y^4.\n# (X : Y : W) -> (u, v) = (a X^2 / Y^2, a X W / Y^3) with a = ${a2} maps it to E: v^2 = u^3 + b u^2 + a c u.\n${SAGE_MW}\nE = EllipticCurve([0, ${b2}, 0, ${a2 * c2}, 0])\nprint("E:", E)\nr, G = rank_and_basis(E)\nT = E.torsion_points()\nprint("torsion points:", T)\nif r is None:\n    print("No conclusion: the rank of E is not proven, so neither finiteness nor infinitude follows.")\nelif r == 0:\n    print("Rank 0: E(Q) is finite, so the quartic has finitely many rational points (X : Y : W),")\n    print("the pullbacks of these torsion points; every integer solution is a multiple of one of them.")\nelse:\n    print("Positive rank: if the quartic has one rational point it has infinitely many. Generators:", G if G is not None else E.gens(proof=False))` }; }
  }
  const mk = fam('markov');
  if (mk && mk.data) { const a = mk.data.a, fund = mk.data.fund || [];
    return { about: `A Markov–Hurwitz equation: every positive solution descends by Vieta jumping (replace one coordinate by $${a}$ times the product of the others, minus that coordinate) to a fundamental solution; the Analyzer found those. The Sage code grows the tree of solutions from them and prints the smallest.`,
      sage: `# ${sq} = 0. Vieta jumping: x_i -> ${a} * (product of the others) - x_i maps solutions to solutions.\nfund = [${fund.map(f => '(' + f.join(', ') + ')').join(', ')}]\nprint("Fundamental solutions (every positive solution descends to one of these):", fund)\nseen = set(tuple(sorted(f)) for f in fund); todo = list(seen)\nwhile todo and len(seen) < 60:\n    s = todo.pop(0)\n    for i in range(len(s)):\n        others = prod(s[j] for j in range(len(s)) if j != i)\n        t = list(s); t[i] = ${a} * others - s[i]\n        t = tuple(sorted(t))\n        if min(t) > 0 and t not in seen:\n            seen.add(t); todo.append(t)\nfor i, s in enumerate(sorted(seen, key=max)[:40]):\n    print("  %s.  %s" % (i + 1, s))\nprint("The tree is infinite when a fundamental solution has a coordinate that can jump upward.")` }; }
  if (fam('threecubes')) { const N = -eq.terms.filter(t => t.e.every(e => !e)).reduce((a, t) => a + t.c, 0n);
    return { about: 'Sums of three cubes: no algorithm is known. The Sage code searches $|x|, |y|$ up to a bound and tests whether $N - x^3 - y^3$ is a cube; Booker and Sutherland found $33$ and $42$ this way with bounds near $10^{16}$ using far better algorithms.',
      sage: `# x^3 + y^3 + z^3 = ${N}: for each x, y check whether N - x^3 - y^3 is a perfect cube\nN = ${N}\nB = 2000\nsols = set()\nfor x in range(-B, B + 1):\n    for y in range(x, B + 1):\n        r = N - x^3 - y^3\n        z = ZZ(r).nth_root(3, truncate_mode=True)[0] if r >= 0 else -ZZ(-r).nth_root(3, truncate_mode=True)[0]\n        if z^3 == r:\n            sols.add(tuple(sorted((x, y, z))))\nprint("Solutions with |x|, |y| <= %s (up to order):" % B, sorted(sols))\nprint("A search only: it proves nothing about larger solutions.")` }; }
  const es = fam('eslp');
  if (es && es.data) { const k = es.data.k;
    return { about: 'Equal sums of like powers: the Sage code searches small values and prints the solutions it finds (the nontrivial ones, where the two sides are not rearrangements of each other). It proves nothing about completeness; parametric families are listed in the classification card.',
      sage: `# ${sq} = 0, searched with all unknowns in [0, B]\nfrom itertools import combinations_with_replacement as cwr\nB = 60; k = ${k}; L = ${es.data.L.length}; Rn = ${es.data.R.length}\nsums = {}\nfor t in cwr(range(B + 1), L):\n    sums.setdefault(sum(v^k for v in t), []).append(t)\nfound = []\nfor t in cwr(range(B + 1), Rn):\n    for l in sums.get(sum(v^k for v in t), []):\n        if sorted(l) != sorted(t):\n            found.append((l, t))\nprint(len(found), "nontrivial solutions with entries up to", B, "; the first 20:")\nfor i, (l, t) in enumerate(found[:20]):\n    print("  %s.  %s and %s" % (i + 1, l, t))` }; }
  return null;
}
// Sage helper for every generated code that needs a Mordell-Weil group (Alon, 2026-12-08). E.rank() alone uses only
// mwrank's 2-descent and stops with "rank not provably correct" on curves such as y^2 = x^3 + 123, 174, 213;
// E.rank(only_use_mwrank=False) first tries the L-function (a proof when the rank is 0 or 1). If neither proves
// the rank, the code says so, sets UNPROVEN, and then prints no PROBLEM line (no completeness claim).
const SAGE_MW = `# --- a proven Mordell-Weil rank and basis, or an honest "not proven" ---
UNPROVEN = False
def rank_and_basis(E):
    """(r, basis) with both proven, or (r or None, None) after printing why not."""
    global UNPROVEN
    try:
        r = E.rank()   # mwrank's 2-descent; raises "rank not provably correct" when it is inconclusive
        how = "mwrank's 2-descent"
    except (RuntimeError, ValueError, ArithmeticError) as err:
        print("  mwrank could not settle the rank (%s); retrying with E.rank(only_use_mwrank=False)." % err)
        try:
            # only_use_mwrank=False tries the L-function first: L(E,1) != 0 proves rank 0, and root number -1 with
            # L'(E,1) != 0 proves rank 1 (Gross-Zagier and Kolyvagin); otherwise it falls back to mwrank.
            r = E.rank(only_use_mwrank=False)
            how = "the L-function (only_use_mwrank=False: Gross-Zagier and Kolyvagin)" if r <= 1 else "mwrank's 2-descent"
        except (RuntimeError, ValueError, ArithmeticError) as err2:
            try:
                lo, hi = E.rank_bounds()   # 2-descent bounds, when this Sage has them
            except Exception:
                lo, hi = '?', '?'
            print("  The rank is NOT proven (%s): Sage shows only %s <= rank <= %s." % (err2, lo, hi))
            UNPROVEN = True
            return None, None
    if r == 0:
        print("  rank 0, proven by %s: E(Q) is finite (torsion only)." % how)
        return 0, []
    G = E.gens(proof=False)[:r]
    if len(G) < r:
        print("  rank %s, proven by %s, but Sage found only %s independent points: no proven basis." % (r, how, len(G)))
        UNPROVEN = True
        return r, None
    G, index, reg = E.saturation(G)   # saturated: together with the torsion these generate E(Q)
    print("  rank %s, proven by %s; a basis modulo torsion (saturated): %s" % (r, how, G))
    return r, G
def proven_integral_points(E, both_signs=False):
    r, G = rank_and_basis(E)
    if G is None:
        print("  So the integral points below are only those built from the points Sage found: NOT proven complete.")
        try:
            return E.integral_points(mw_base=E.gens(proof=False), both_signs=both_signs)
        except Exception as err:
            print("  (no search was possible either: %s)" % err)
            return []
    return E.integral_points(mw_base=G, both_signs=both_signs)   # elliptic logarithms: complete for a proven basis
# --- end of helper ---`;
function codeFor(P, cls) {
  if (matchFamous(P).some(m => m.f.id === 'cattlesys')) return cattleCode();
  const vars = P.vars; const eq = P.eqs[0]; const poly = termsText(eq.terms, vars);
  const fam = (id) => cls.fam.find(f => f.id === id);
  let sage = '', magma = '', sympy = '', wz = null;
  const vlist = vars.join(',');
  sympy = `from sympy import symbols\nfrom sympy.solvers.diophantine.diophantine import diophantine, classify_diop\n${vlist.replace(/,/g, ', ')} = symbols('${vars.join(' ')}', integer=True)\neq = ${poly}\nprint(classify_diop(eq))\nprint(diophantine(eq))`;
  const mo = fam('mordell'), th = fam('thue'), g1 = fam('genus1'), he = fam('hyperelliptic'), bq = fam('binquad'), tq = fam('ternquad');
  let about = ''; // what the code below computes for this equation, in a sentence or two
  const spTry = (pre = '') => `from sympy import symbols\nfrom sympy.solvers.diophantine.diophantine import diophantine, classify_diop\n${vlist.replace(/,/g, ', ')} = symbols('${vars.join(' ')}', integer=True)\neq = ${poly}\nprint(classify_diop(eq)[2])\n${pre}try:\n    print(diophantine(eq))\nexcept NotImplementedError as err:\n    print("SymPy has no solver for this class:", err)`;
  sympy = spTry();
  const sympyOK = (() => { try { const k = P.eqs.length === 1 && P.domain === 'Z'; if (!k) return false; return !!(bq || fam('linear') || fam('univariate') || tq || fam('twosquares') || fam('threesquares') || fam('foursquares')); } catch (e) { return false; } })();
  const nv2 = vars.length === 2 && P.eqs.length === 1;
  const pretty = poly.replace(/\*\*/g, '^') + ' = 0';
  const symb = `from sympy import symbols\nfrom sympy.solvers.diophantine.diophantine import diophantine\n${vlist.replace(/,/g, ', ')} = symbols('${vars.join(' ')}', integer=True)`;
  const spList = (lead, permute = false) => `${symb}\n${sayPy(lead)}\nsols = sorted(diophantine(${poly}${permute ? ', permute=True' : ''}))   # SymPy's solver${permute ? '; permute=True adds all signs and orders' : ''}\nfor i, s in enumerate(sols):\n    ${sayPy('  %s.  %s', 'i + 1', 's')}\n${sayPy('%s solutions in all.', 'len(sols)')}`;
  if (P.eqs.length === 1 && P.domain === 'Z' && fam('univariate')) {
    const v = vars[usedVars(eq)[0]]; const fx = poly.replace(/\*\*/g, '^');
    sage = [`R.<${v}> = ZZ[]`, `f = ${fx}`, sayPy(`We look for the integers ${v} with f(${v}) = 0, where f = %s.`, 'f'), sayPy('Factored over the integers, f = %s.', 'f.factor()'),
      sayPy(`Every integer root is a root of a linear factor (it divides the constant term), so the integer solutions are:`),
      'roots = sorted(r for r, mult in f.roots(ZZ))', sayPy(`  ${v} = %s`, "', '.join(map(str, roots)) if roots else 'none'"), 'print("SOLUTIONS", [(r,) for r in roots])'].join('\n');
    magma = [`R<${v}> := PolynomialRing(Integers());`, `f := ${fx};`, sayMg(`We look for the integers ${v} with f(${v}) = 0, where f = %s.`, 'f'), sayMg('Factored over the integers, f = %s.', 'Factorization(f)'),
      'roots := [r[1] : r in Roots(f)];', sayMg(`The integer roots, that is all the solutions: ${v} in %s`, 'roots')].join('\n');
    sympy = [`from sympy import symbols, roots, Poly, factor`, `${v} = symbols('${v}')`, `f = Poly(${poly}, ${v})`, sayPy(`We look for the integers ${v} with f(${v}) = 0, where f = %s.`, 'f.as_expr()'),
      sayPy('Factored over the integers, f = %s.', 'factor(f.as_expr())'), `rts = sorted(r for r in roots(f, filter='Z'))`, sayPy(`The integer roots, that is all the solutions: ${v} = %s`, "', '.join(map(str, rts)) if rts else 'none'")].join('\n');
    about = 'One variable: the code factors the polynomial and lists its integer roots, which is the complete answer (Sage, Magma and SymPy alike).';
  } else if (bq && P.domain === 'Z' && nv2) {
    const q = bq.data; const D = q.D;
    if (D < 0n) { ({ sage, magma } = ellipseCode(q, vars, [q.i, q.j], pretty)); sympy = spList(`SymPy's diophantine() solves ${pretty} completely here (the curve is an ellipse). The solutions (${vars.join(', ')}):`); about = 'The equation is a bounded conic (an ellipse, discriminant ' + D + '), so it has finitely many integer points. The Sage and Magma code bound the first variable from the discriminant, check every value in the range, and print the complete list; SymPy\'s diophantine() returns the same list.'; }
    else if (D > 0n && !isSquare(D)) {
      const pellXY = q.b === 0n && q.d === 0n && q.e === 0n && ((q.a === 1n && q.c < 0n) || (q.c === 1n && q.a < 0n));
      if (pellXY) { const sw = q.a !== 1n; const Dp = sw ? -q.a : -q.c, N = -q.f; const X = vars[sw ? q.j : q.i], Y = vars[sw ? q.i : q.j];
        let pb = null; if (N === 1n) { try { pb = pellBySquare(Dp, Date.now() + 1500, 0); } catch (e) { pb = null; } }
        if (pb && pb.digitsX > 400) { ({ sage, magma, sympy } = pellPowerCode(Dp, X, Y));
          about = `A Pell equation whose fundamental solution has ${pb.digitsX} digits, too many to print. Since ${Dp} = ${pb.f}²·${pb.D0}, the code finds the fundamental solution for ${pb.D0} with continued fractions, finds the least power of it whose second coordinate is divisible by ${pb.f} (computing modulo ${pb.f}), raises it to that power exactly, and prints the first and last digits, the digit count, the regulator and an exact check. Every solution is ± a power of it, so this is the complete answer.`; }
        else {
        ({ sage, magma, sympy } = pellCode(Dp, N, { X, Y }));
        about = `A Pell-type equation. The code expands √${Dp} as a continued fraction, finds the fundamental solution of x² − ${Dp}y² = 1 among its convergents, ${N === 1n ? 'and generates more solutions by multiplying by that unit: every solution is ± a power of it, so this is the complete answer' : `finds the fundamental solutions of x² − ${Dp}y² = ${N} within Nagell's bounds, and generates more by multiplying by the unit: every solution arises this way, so this is the complete answer`}. The SymPy version uses SymPy's own continued fractions and diop_DN.`; } }
      else { ({ sage, magma, sympy } = binQuadPellCode(q, vars, [q.i, q.j], pretty)); about = `A binary quadratic with discriminant ${D} (positive, not a square). Completing the square twice turns it into a Pell-type equation; the code solves that with continued fractions and Nagell's bounds, maps the solutions back, and keeps the integer ones. Every solution arises from some class and some power of the unit, so this describes them all; the code prints those from small powers.`; }
    } else { sage = `# SymPy (included in Sage) solves this case completely\nfrom sympy import symbols\nfrom sympy.solvers.diophantine.diophantine import diophantine\n${vlist.replace(/,/g, ', ')} = symbols('${vars.join(' ')}', integer=True)\nprint(diophantine(${poly}))`;
      magma = `// the discriminant ${D} is ${D === 0n ? 'zero (a parabola)' : 'a square, so the form factors over Q'}\nR<${vlist}> := PolynomialRing(Rationals(), 2);\nFactorization(${poly.replace(/\*\*/g, '^')});`;
      about = `A binary quadratic with ${D === 0n ? 'zero discriminant (a parabola)' : `square discriminant ${D} (the quadratic part factors)`}. SymPy's diophantine() solves this case completely, also from inside Sage; the Magma code only factors the polynomial.`; }
  } else if (P.eqs.length === 1 && P.domain === 'Z' && fam('linear')) {
    const lin = vars.map((v, k) => { const t = eq.terms.find(t => t.e[k] === 1 && tdeg(t) === 1); return t ? t.c : 0n; }); const c0 = eq.terms.find(t => tdeg(t) === 0); const rhs = c0 ? -c0.c : 0n;
    const g = lin.reduce((g, c) => bgcd(g, c), 0n);
    sage = [`A = matrix(ZZ, [[${lin.join(', ')}]]); c = ${rhs}`, sayPy(`We solve ${pretty} in integers: A*(${vars.join(', ')}) = %s with A = %s.`, 'c', 'list(A[0])'),
      sayPy(`Solutions exist exactly when gcd(%s) = %s divides %s.`, "', '.join(map(str, A[0]))", 'gcd(A[0])', 'c'),
      'D, U, V = A.smith_form()   # D = U*A*V is diagonal; V is unimodular', 'g = D[0, 0]',
      'if g == 0 or c % g != 0:', `    ${sayPy('It does not, so there are no solutions.')}`, 'else:',
      '    p = V.column(0) * (U[0, 0]*c // g)      # a particular solution', '    basis = [V.column(j) for j in range(1, V.ncols())]   # the solutions of A*v = 0',
      `    ${sayPy('From the Smith normal form, one solution is %s,', 'tuple(p)')}`,
      `    ${sayPy('and every solution is that one plus t1, t2, ... times the vectors below, for any integers t1, t2, ...:')}`,
      '    for i, b in enumerate(basis):', `        ${sayPy('  t%s * %s', 'i + 1', 'tuple(b)')}`].join('\n');
    magma = [`A := Matrix(Integers(), ${vars.length}, 1, [${lin.join(', ')}]); c := ${rhs};`, sayMg(`We solve ${pretty} in integers, as v*A = c with A the column of coefficients.`),
      'ok, p, K := IsConsistent(A, Vector(Integers(), [c]));', `if not ok then ${sayMg('There are no solutions: the gcd of the coefficients does not divide the constant.')} else`,
      `  ${sayMg('One solution (' + vars.join(', ') + ') is %s; every solution is that one plus an integer combination of:', 'p')}`, `  for b in Basis(K) do ${sayMg('  %s', 'b')} end for;`, 'end if;'].join('\n');
    sympy = [symb, sayPy(`We solve ${pretty} in integers. SymPy's diophantine() gives the general solution, in which`),
      sayPy('each t_0, t_1, ... can be any integer:'), `for s in diophantine(${poly}):`, `    ${sayPy(`  (${vars.join(', ')}) = %s`, 's')}`].join('\n');
    about = 'A linear equation. The code gives the general integer solution: one particular solution plus every integer combination of a basis of the homogeneous solutions (gcd and Smith normal form). This is the complete answer.';
  } else if (P.eqs.length === 1 && P.domain === 'Z' && (fam('twosquares') || fam('threesquares') || fam('foursquares')) && vars.length <= 4) {
    const fpc = formPlusConst(eq); const n = fpc ? fpc.m : null;
    if (n !== null && n >= 0n) { const sq = vars.map(v => v + '^2').join(' + ');
      sage = [`n = ${n}`, sayPy(`We solve ${sq} = %s in integers. Each square is at most %s, so every variable lies in [-B, B] with B = %s.`, 'n', 'n', 'isqrt(n)'),
        'B = isqrt(n)', `sols = [(${vars.join(', ')}) ${vars.map(v => `for ${v} in [-B..B]`).join(' ')} if ${vars.map(v => v + '^2').join(' + ')} == n]`,
        sayPy('Checking all of them gives %s solutions:', 'len(sols)'), 'for i, s in enumerate(sols):', `    ${sayPy('  %s.  %s', 'i + 1', 's')}`, 'print("SOLUTIONS", sols)'].join('\n');
      magma = [`n := ${n}; B := Isqrt(n);`, sayMg(`We solve ${sq} = %s in integers; every variable lies in [-%s, %s].`, 'n', 'B', 'B'),
        `sols := [<${vars.join(', ')}> : ${vars.map(v => `${v} in [-B..B]`).join(', ')} | ${sq} eq n];`, sayMg('Checking all of them gives %s solutions:', '#sols'),
        'for i in [1..#sols] do', `  ${sayMg('  %s.  %s', 'i', 'sols[i]')}`, 'end for;'].join('\n');
      sympy = spList(`SymPy's diophantine() lists the solutions of ${sq} = ${n} (with every sign and order):`, true);
      about = 'A sum of squares equal to a constant: every variable is bounded, so the code checks every value in range and prints the complete list. SymPy finds the same list with diophantine(..., permute=True).'; }
  }
  if (sage) { /* set above */ } else if (mo) {
    const k = mo.data.k; const xi = mo.data.xi, yi = mo.data.yi;
    const tup = vars.map((v, i) => i === xi ? (mo.data.flipX ? '-P[0]' : 'P[0]') : i === yi ? 'Y' : '0').join(', ');
    sage = [SAGE_MW, `E = EllipticCurve([0, 0, 0, 0, ${k}])`, sayPy(`We solve ${pretty} in integers. In X = ${mo.data.flipX ? '-' : ''}${vars[xi]}, Y = ${vars[yi]} it is the elliptic curve E: Y^2 = X^3 + (${k}),`),
      sayPy('and its integer solutions are the integral points of E. Torsion of order %s.', 'E.torsion_order()'),
      'pts = proven_integral_points(E)    # rank and basis proven, then elliptic logarithms; one point of each pair (X, +-Y)', `sols = sorted({(${tup}) for P in pts for Y in (P[1], -P[1])})`,
      `print("%s; as solutions (${vars.join(', ')}) there are %s:" % ("NOT proven complete" if UNPROVEN else "Sage's integral_points() finds them all", len(sols)))`,
      'for i, s in enumerate(sols):', `    ${sayPy('  %s.  %s', 'i + 1', 's')}`, 'print("SOLUTIONS", sols)'].join('\n');
    magma = `E := EllipticCurve([0, 0, 0, 0, ${k}]);\nRank(E); Generators(E);\nIntegralPoints(E);`;
    about = `A Mordell equation. Sage and Magma compute the elliptic curve's rank and generators and then all its integral points (a proven method), so the output is the complete list of integer solutions. SymPy has no solver for this class.`;
  } else if (g1 && g1.data.fx.length === 4 && babs(g1.data.alpha) === 1n) {
    const f = g1.data.fx.map(c => c * g1.data.alpha); const [a6, a4, a2, a0] = [f[0], f[1], f[2], f[3]];
    if (a0 === 1n) { const xi = g1.data.xi, yi = g1.data.yi; const tup = vars.map((v, i) => i === xi ? 'P[0]' : i === yi ? 'Y' : '0').join(', '); sage = `${SAGE_MW}\nE = EllipticCurve([0, ${a2}, 0, ${a4}, ${a6}])\npts = proven_integral_points(E)\nif UNPROVEN: print("The list below is NOT proven complete.")\nprint("SOLUTIONS", sorted({(${tup}) for P in pts for Y in (P[1], -P[1])}))`; magma = `E := EllipticCurve([0, ${a2}, 0, ${a4}, ${a6}]);\nIntegralPoints(E); Rank(E);`; about = 'A genus 1 curve in Weierstrass form. Sage and Magma compute all integral points on the elliptic curve (a proven method), which gives the complete list of integer solutions.'; }
  } else if (th) {
    const [xi, yi] = usedVars(eq); const coeffs = [];
    for (const t of eq.terms) if (tdeg(t) > 0) coeffs[t.e[xi]] = t.c;
    const fstr = coeffs.map((c, k) => c ? `(${c})*x^${k}` : '').filter(Boolean).join(' + ');
    const tup = vars.map((v, i) => i === xi ? 's[0]' : i === yi ? 's[1]' : '0').join(', ');
    sage = [`R.<x> = QQ[]`, `f = ${fstr}`, sayPy(`We solve ${pretty} in integers: a Thue equation F(${vars[xi]}, ${vars[yi]}) = ${th.data.m}, with F(x, 1) = f = %s.`, 'f'),
      sayPy('f factors over Q as %s.', 'f.factor()'), sayPy("PARI's thue() finds every solution, using Baker's bounds and lattice reduction; thueinit(f, 1)"),
      sayPy('makes the result unconditional (no GRH).'), `sols = pari('thue(thueinit(${fstr}, 1), ${th.data.m})')`,
      `sols = sorted({(${tup}) for s in [[ZZ(c) for c in v] for v in sols]})`, sayPy(`It finds %s solutions (${vars.join(', ')}):`, 'len(sols)'),
      'for i, s in enumerate(sols):', `    ${sayPy('  %s.  %s', 'i + 1', 's')}`, 'print("SOLUTIONS", sols)'].join('\n');
    magma = `R<x> := PolynomialRing(Integers());\nf := ${fstr};\nT := Thue(f);\nSolutions(T, ${th.data.m});`;
    about = `A Thue equation. Sage (through PARI's thue, made unconditional by thueinit(f, 1)) and Magma solve it completely, using Baker's bounds and lattice reduction: the output is the full list of integer solutions.`;
  } else if (he) {
    const f = he.data.fx.map(c => c * he.data.alpha);
    const fs = f.map((c, k) => c ? `(${c})*x^${k}` : '').filter(Boolean).join(' + ');
    sage = `R.<x> = QQ[]\nC = HyperellipticCurve(${fs})\nprint(C.genus())\nprint(C.rational_points(bound=10^4))   # search only`;
    magma = `R<x> := PolynomialRing(Rationals());\nC := HyperellipticCurve(${fs});\nJ := Jacobian(C);\nRankBounds(J);\n// if rank < genus (genus 2):\n// Chabauty(C) or Chabauty0(J)`;
    about = 'A hyperelliptic curve. The Sage code computes the genus and searches for rational points of small height; that finds points but proves nothing. The Magma code bounds the rank of the Jacobian, the first step of Chabauty\'s method, which can prove the list complete when the rank is less than the genus.';
  } else if (tq || (bq && P.domain === 'Q')) {
    sage = `R.<${vlist}> = QQ[]\nf = ${poly.replace(/\*\*/g, '^')}\nC = Conic(f${tq ? '' : '.homogenize()'})\nprint(C.has_rational_point(point=True))\nprint(C.parametrization())`;
    magma = `P<${vlist}${tq ? '' : ',z'}> := ProjectiveSpace(Rationals(), 2);\n// homogenize if needed\nC := Conic(P, ${poly.replace(/\*\*/g, '^')});\nHasRationalPoint(C);`;
    about = `A conic. Sage decides whether it has a rational point (Legendre's theorem) and, if it does, parametrizes all rational points from one of them${tq && P.domain === 'Z' ? '; the integer solutions are the scaled rational points' : ''}. Magma decides solvability.${tq && P.domain === 'Z' ? ' SymPy\'s diophantine() returns a parametric family as well.' : ''}`;
  }
  const cub = !sage && (fam('planecurve') || fam('homog')); const cubD = cub && cub.data && cub.data.cubic;
  if (cubD) { const cf = curveForm(P); const pts = cubicPoints(cf.F, 8); const O = pts.find(p => isFlex(cf.F, p)) || pts[0];
    const names = cf.homog ? cf.idx.map(i => vars[i]) : [vars[cf.idx[0]], vars[cf.idx[1]], 'z'];
    const Ft = cf.F.map(t => `(${t.c})*${names.map((v, i) => `${v}^${t.e[i]}`).join('*')}`).join(' + ');
    sage = `R.<${names.join(',')}> = QQ[]\nF = ${Ft}\n` + (O ? `${SAGE_MW}\n` +  `P = [${O.join(', ')}]   # a rational point, used as the origin\nE = EllipticCurve_from_cubic(F, P, morphism=False).minimal_model()\nprint(E, E.conductor(), E.cremona_label())\nr, G = rank_and_basis(E)\nprint("rank", r, "torsion", E.torsion_subgroup().invariants())\nprint("generators", G)\nphi = EllipticCurve_from_cubic(F, P, morphism=True)   # map from the cubic to a Weierstrass model\n# E.integral_points() is not the answer for integer solutions of the cubic: phi has denominators, so integer points of the cubic need not be integral on E` : `C = Curve(F)\nprint(C.genus())\n# no small rational point: try C.rational_points(bound=50), or prove there is none by a descent`);
    magma = `P2<${names.join(',')}> := ProjectivePlane(Rationals());\nC := Curve(P2, ${Ft.replace(/\*\*/g, '^')});\n` + (O ? `E, phi := EllipticCurve(C, C![${O.join(', ')}]);\nE := MinimalModel(E);\nRank(E); TorsionSubgroup(E); Generators(E);` : `Genus(C);`); }
  if (cubD) about = 'A smooth plane cubic: an elliptic curve. The code maps it to Weierstrass form from a rational point and computes rank, torsion and generators, which describe every rational point. It does not list integer solutions by itself.';
  if (cubD && P.domain === 'Z' && P.eqs.length === 1) { // already a long Weierstrass equation in the user's variables: Sage's integral points are the answer
    const cf = curveForm(P); if (cf && !cf.homog) for (const [iY, iX] of [[cf.idx[1], cf.idx[0]], [cf.idx[0], cf.idx[1]]]) {
      const co = (ex, ey) => { let c = 0n; for (const t of eq.terms) if (t.e[iX] === ex && t.e[iY] === ey && t.e.every((e, k) => k === iX || k === iY || !e)) c += t.c; return c; };
      const sY = co(0, 2); if (!sY) continue;
      const okShape = eq.terms.every(t => { const ex = t.e[iX], ey = t.e[iY]; return [[0, 2], [1, 1], [0, 1], [3, 0], [2, 0], [1, 0], [0, 0]].some(([a, b]) => a === ex && b === ey); });
      if (!okShape || !co(3, 0)) continue;
      // A y^2 + a1' xy + a3' y = c3 x^3 + a2' x^2 + a4' x + a6'; X = A c3 x, Y = A^2 c3 y times A^3 c3^2 gives an integral Weierstrass model
      const A = sY, c3 = -co(3, 0), u = A * c3, w = A * A * c3;
      const a1 = co(1, 1), a3 = co(0, 1) * A * c3, a2 = -co(2, 0) * A, a4 = -co(1, 0) * A * A * c3, a6 = -co(0, 0) * A * A * A * c3 * c3;
      const scaled = u !== 1n || w !== 1n;
      const ord = vars.map((_, k) => (k === iX ? (scaled ? `P[0]/(${u})` : 'P[0]') : k === iY ? (scaled ? `P[1]/(${w})` : 'P[1]') : '0'));
      const intro = scaled ? `# With X = ${u}*${vars[iX]} and Y = ${w}*${vars[iY]} (multiplying the equation by ${A * A * A * c3 * c3}), the equation becomes the integral Weierstrass equation\n# Y^2 + a1 XY + a3 Y = X^3 + a2 X^2 + a4 X + a6. Every integer solution gives an integral point (X, Y), so the integer\n# solutions are the integral points with X divisible by ${u} and Y divisible by ${w}.` : `# The equation is already the Weierstrass equation y^2 + a1 xy + a3 y = x^3 + a2 x^2 + a4 x + a6 with x = ${vars[iX]}, y = ${vars[iY]},\n# so its integer solutions are exactly the integral points of this curve.`;
      const keep = scaled ? ` if P[0] % (${u}) == 0 and P[1] % (${w}) == 0` : '';
      sage += `\n${sage.includes('def rank_and_basis') ? '' : '\n' + SAGE_MW}\n${intro}\nE2 = EllipticCurve([${a1}, ${a2}, ${a3}, ${a4}, ${a6}])\nprint("Integral points by elliptic logarithms (Sage's integral_points), from a proven rank and basis:")\npts = proven_integral_points(E2, both_signs=True)\nif UNPROVEN: print("The list below is NOT proven complete.")\nprint("SOLUTIONS", [(${ord.join(', ')}) for P in pts${keep}])`;
      about = 'An elliptic curve already in Weierstrass form in your variables. The Sage code computes rank and generators, then every integral point by elliptic logarithms (integral_points), which are exactly the integer solutions; its SOLUTIONS line can certify the list here.';
      wz = { a: [a1, a2, a3, a4, a6], u, w, iX, iY, scaled };
      break;
    }
  }
  if (!sage) {
    const used = usedVars(eq).map(i => vars[i]);
    if (used.length === 2) { sage = `R.<${used.join(',')}> = QQ[]\nf = ${poly.replace(/\*\*/g, '^')}\nC = Curve(f)\nprint("genus:", C.genus())\nprint("singular points:", C.singular_points())`; magma = `A<${used.join(',')}> := AffineSpace(Rationals(), 2);\nC := Curve(A, ${poly.replace(/\*\*/g, '^')});\nGenus(C);\nSingularPoints(C);`; }
    else { sage = `R.<${vlist}> = QQ[]\nf = ${poly.replace(/\*\*/g, '^')}\nprint(f.factor())\nprint(f.is_homogeneous())`; magma = `R<${vlist}> := PolynomialRing(Rationals(), ${vars.length});\nf := ${poly.replace(/\*\*/g, '^')};\nFactorization(f);`; }
  }
  if (!about) { let fc = null; try { fc = familyCode(P, cls, poly); } catch (e) { fc = null; } if (fc) { if (!/SOLUTIONS/.test(sage)) { sage = fc.sage; magma = fc.magma || magma; } about = fc.about; } }
  if (!about) { const used = usedVars(eq);
    about = used.length === 2 && P.eqs.length === 1 ? 'Only geometry: the Sage and Magma code compute the genus and the singular points of the curve. That tells which theory applies (genus 0: parametrize; genus 1: elliptic curves; genus 2 or more: finitely many rational points, by Faltings), but the code does not solve the equation.'
      : 'Only structure: the Sage and Magma code factor the polynomial. This can split the problem, but the code does not solve the equation.';
    about += sympyOK ? ' SymPy\'s diophantine() solves this class.' : ' SymPy is run as a check: it classifies the equation and solves it only if the class is one it knows.'; }
  else if (sympyOK && !/SymPy/.test(about)) about += ' SymPy\'s diophantine() solves this class too.';
  let gp = '';
  try { gp = gpCode(P, cls, { poly, pretty, wz }) || ''; } catch (e) { gp = ''; }
  return { sage, magma, sympy, gp, about };
}
// PARI/GP code for the classes where the Analyzer hands the work to a computer algebra system. It runs in the Analyzer's
// own PARI (WebAssembly, loaded on request) together with the library pari/am.gp, whose functions start with am_.
// Code that prints a SOLUTIONS line sets `proven` (1 only when the list is proven complete); the Analyzer appends the
// PROBLEM line, printed only when proven is 1.
function gpCode(P, cls, o) {
  if (P.eqs.length !== 1) return '';
  const vars = P.vars, eq = P.eqs[0], fam = id => cls.fam.find(f => f.id === id);
  const q = t => JSON.stringify(String(t).replace(/[^\x20-\x7e]/g, '?'));
  const head = `\\\\ ${o.pretty}   (PARI/GP with the Analyzer's library am.gp, version ${GP_LIB_VERSION})`;
  const listing = lead => [`print(if (proven, ${q(lead + ' (' + vars.join(', ') + '), proven complete: ')}, ${q('NOT proven complete. Solutions found (' + vars.join(', ') + '): ')}), #sols);`,
    'for (i = 1, #sols, print("  ", i, ".  ", sols[i]));', 'print("SOLUTIONS ", sols);'];
  const mo = fam('mordell'), th = fam('thue'), g1 = fam('genus1'), he = fam('hyperelliptic'), tq = fam('ternquad'), bq = fam('binquad');
  if (P.domain === 'Z' && mo) { const k = mo.data.k, xi = mo.data.xi, yi = mo.data.yi;
    const tup = vars.map((v, i) => i === xi ? (mo.data.flipX ? '-pts[i][1]' : 'pts[i][1]') : i === yi ? 'pts[i][2]' : '0').join(', ');
    return [head, `E = ellinit([0, 0, 0, 0, ${k}]);`,
      `print(${q(`We solve ${o.pretty} in integers. With X = ${mo.data.flipX ? '-' : ''}${vars[xi]} and Y = ${vars[yi]} it is the elliptic curve E: Y^2 = X^3 + (${k}),`)});`,
      `print("and its integer solutions are the integral points of E.");`, `[proven, pts] = am_integral(E);`, `sols = Set(vector(#pts, i, [${tup}]));`, ...listing('The integer solutions')].join('\n'); }
  if (P.domain === 'Z' && g1 && g1.data.fx.length === 4 && babs(g1.data.alpha) === 1n) {
    const f = g1.data.fx.map(c => c * g1.data.alpha); const [a6, a4, a2, a0] = [f[0], f[1], f[2], f[3]];
    if (a0 === 1n) { const xi = g1.data.xi, yi = g1.data.yi; const tup = vars.map((v, i) => i === xi ? 'pts[i][1]' : i === yi ? 'pts[i][2]' : '0').join(', ');
      return [head, `E = ellinit([0, ${a2}, 0, ${a4}, ${a6}]);`, `print(${q(`We solve ${o.pretty} in integers: the integral points of the elliptic curve E: Y^2 = X^3 + (${a2}) X^2 + (${a4}) X + (${a6}), with X = ${vars[xi]}, Y = ${vars[yi]}.`)});`,
        `[proven, pts] = am_integral(E);`, `sols = Set(vector(#pts, i, [${tup}]));`, ...listing('The integer solutions')].join('\n'); } }
  if (P.domain === 'Z' && th) { const [xi, yi] = usedVars(eq); const coeffs = [];
    for (const t of eq.terms) if (tdeg(t) > 0) coeffs[t.e[xi]] = t.c;
    const fstr = coeffs.map((c, k) => c ? `(${c})*x^${k}` : '').filter(Boolean).join(' + ');
    const tup = vars.map((v, i) => i === xi ? 'v[i][1]' : i === yi ? 'v[i][2]' : '0').join(', ');
    return [head, `f = ${fstr};`, `print(${q(`We solve ${o.pretty} in integers: a Thue equation F(${vars[xi]}, ${vars[yi]}) = ${th.data.m}, where F(x, 1) = f = `)}, f, ".");`,
      `print("Over Q, f factors as ", factor(f), ".");`,
      `print("thue() finds every solution, from Baker's bounds for linear forms in logarithms and lattice reduction (Bilu-Hanrot);");`,
      `print("thueinit(f, 1) certifies the class group and units it uses, so the result does not assume GRH.");`,
      `v = thue(thueinit(f, 1), ${th.data.m});`, `sols = Set(vector(#v, i, [${tup}]));`, 'proven = 1;', ...listing('The integer solutions')].join('\n'); }
  if (P.domain === 'Z' && o.wz) { const z = o.wz;
    const tup = vars.map((v, k) => k === z.iX ? `pts[i][1]/(${z.u})` : k === z.iY ? `pts[i][2]/(${z.w})` : '0').join(', ');
    return [head, `E = ellinit([${z.a.join(', ')}]);`,
      `print(${q(z.scaled ? `We solve ${o.pretty} in integers. With X = ${z.u}*${vars[z.iX]} and Y = ${z.w}*${vars[z.iY]} it becomes the integral Weierstrass equation` : `We solve ${o.pretty} in integers. It is the Weierstrass equation`)});`,
      `print("E: Y^2 + a1 XY + a3 Y = X^3 + a2 X^2 + a4 X + a6 with [a1, a2, a3, a4, a6] = ", E[1..5], ${q(z.scaled ? `; the integer solutions are the integral points with X divisible by ${z.u} and Y divisible by ${z.w}.` : '; the integer solutions are its integral points.')});`,
      `[proven, pts] = am_integral(E);`, `pts = select(Q -> Q[1] % (${z.u}) == 0 && Q[2] % (${z.w}) == 0, pts);`, `sols = Set(vector(#pts, i, [${tup}]));`, ...listing('The integer solutions')].join('\n'); }
  if (he) { const f = he.data.fx.map(c => c * he.data.alpha); const fs = f.map((c, k) => c ? `(${c})*x^${k}` : '').filter(Boolean).join(' + ');
    return [head, `f = ${fs};`, `print("The curve y^2 = f(x) with f = ", f, " has genus ", (poldegree(f) - 1) \\ 2, ".");`,
      `pts = hyperellratpoints(f, 10000);`, `print("Rational points with numerator and denominator of x up to 10000 (a search: it proves nothing about completeness): ", #pts);`,
      'for (i = 1, #pts, print("  ", i, ".  ", pts[i]));'].join('\n'); }
  if (vars.length === 3 && eq.deg === 4) { // a X^4 + b X^2 Y^2 + c Y^4 = s Z^2: rank of v^2 = u^3 + b u^2 + a c u
    const g = (e0, e1, e2) => eq.terms.filter(t => t.e[0] === e0 && t.e[1] === e1 && t.e[2] === e2).reduce((a, t) => a + t.c, 0n);
    for (const [ix, iy, iz] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) { const ex = (a, b, c) => { const e = [0, 0, 0]; e[ix] = a; e[iy] = b; e[iz] = c; return e; };
      const A = g(...ex(4, 0, 0)), B = g(...ex(2, 2, 0)), C = g(...ex(0, 4, 0)), Sz = -g(...ex(0, 0, 2));
      if (!Sz || eq.terms.length !== [A, B, C, Sz].filter(Boolean).length) continue;
      const a2 = Sz * A, b2 = Sz * B, c2 = Sz * C;
      return [head, `print(${q(`With X = ${vars[ix]}, Y = ${vars[iy]}, W = ${Sz}*${vars[iz]} the equation reads W^2 = (${a2}) X^4 + (${b2}) X^2 Y^2 + (${c2}) Y^4,`)});`,
        `print(${q(`and (X : Y : W) -> (u, v) = (a X^2 / Y^2, a X W / Y^3) with a = ${a2} maps it to the elliptic curve E: v^2 = u^3 + (${b2}) u^2 + (${a2 * c2}) u.`)});`,
        `E = ellinit([0, ${b2}, 0, ${a2 * c2}, 0]);`, 'm = am_rank(E);',
        '{ if (m[3] == 0, print("Rank 0: E has finitely many rational points, so the quartic has finitely many rational points up to scaling; they map to these torsion points of E: ", am_torsion(E)),',
        '  m[1] == 0, print("No conclusion without the rank."),', '  print("Positive rank: the quartic has infinitely many rational points up to scaling if it has one.")); }'].join('\n'); } }
  const gpName = v => /^[a-zA-Z]$/.test(v) && !'fvsGmEijpqIO'.includes(v); // user variables that are safe to use as GP variables here
  if (tq || (bq && P.domain === 'Q')) { const used = usedVars(eq).map(i => vars[i]); if (used.length < 2 || used.length > 3) return ''; if (!used.every(gpName)) return '';
    const hv = used.length === 3 ? used : [...used, 'zz'];
    return [head, `f = ${o.poly.replace(/\*\*/g, '^')};`, used.length === 2 ? `f = zz^2 * subst(subst(f, ${used[0]}, ${used[0]}/zz), ${used[1]}, ${used[1]}/zz);   \\\\ homogenized with zz` : '',
      `v = [${hv.join(', ')}];`, 'G = matrix(3, 3, i, j, simplify(deriv(deriv(f, v[i]), v[j])));   \\\\ the symmetric integer matrix of twice the quadratic form',
      'print("Twice the conic is the quadratic form with matrix ", G, " in the variables ", v, ".");', 's = qfsolve(G);',
      '{ if (type(s) == "t_COL",', '  print("A rational point (Legendre\'s theorem, made effective by qfsolve): ", s~);',
      '  print("Every rational point, from the lines through it: ", v, " = ", (qfparam(G, s) * [\'p^2, \'p*\'q, \'q^2]~)~, " for coprime integers p, q, up to scaling."),',
      '  print("No rational point: the form has no nonzero solution ", if (s == -1, "over the real numbers", Str("modulo powers of ", s, " (it is not soluble in the ", s, "-adic numbers)")), ".")); }'].filter(Boolean).join('\n'); }
  const cub = fam('planecurve') || fam('homog');
  if (cub && cub.data && cub.data.cubic) { const cf = curveForm(P); if (!cf || cf.homog) return '';
    const names = [vars[cf.idx[0]], vars[cf.idx[1]]]; if (!names.every(gpName)) return '';
    return [head, `f = ${o.poly.replace(/\*\*/g, '^')};`, `E = ellinit(ellfromeqn(substvec(f, [${names.join(', ')}], [x, y])));`,
      'print("A smooth plane cubic. Its Jacobian is the elliptic curve E with [a1, a2, a3, a4, a6] = ", E[1..5], " (ellfromeqn);");',
      'print("when the cubic has a rational point it is isomorphic to E, so its rational points form a group of the same rank.");', 'm = am_rank(E);'].join('\n'); }
  return '';
}
const GP_LIB_VERSION = '4';

/* ================= Exponential equations: variables in exponents =================
   An equation such as 2^n - 7 = x^2 or 3^x - 2^y = 1. The exponent variables range over the nonnegative integers;
   the other variables over Z. Internally an exponential polynomial is a Map key -> {m, c}: c a rational, m = {p, x}
   with p = {var: degree} and x = {'base~var': multiplicity}, where base is a prime (decimal), '-1', or a variable.
   After buildExpo a term is {c: BigInt, p: [deg per var], f: [{b: BigInt prime | -1n} or {v: var index}, n: var index, m}]}:
   c · Π vars^p · Π base^(m·n). */
class ExpoSignal extends Error {}
const xkey = m => Object.keys(m.p).sort().map(v => v + '^' + m.p[v]).join('*') + '|' + Object.keys(m.x).sort().map(k => k + ':' + m.x[k]).join('*');
const xmono = (p = {}, x = {}) => ({ p, x });
function xFrom(m, c) { const M = new Map(); if (c.n !== 0n) M.set(xkey(m), { m, c }); return M; }
const xConst = r => xFrom(xmono(), r);
function xAdd(A, B) { const M = new Map(A); for (const [k, t] of B) { const o = M.get(k); const c = o ? radd(o.c, t.c) : t.c; if (c.n === 0n) M.delete(k); else M.set(k, { m: t.m, c }); } return M; }
const xNegate = A => new Map([...A].map(([k, t]) => [k, { m: t.m, c: rneg(t.c) }]));
function xMonoMul(a, b) {
  const p = Object.assign({}, a.p), x = Object.assign({}, a.x);
  for (const v in b.p) p[v] = (p[v] || 0) + b.p[v];
  for (const k in b.x) { let s = (x[k] || 0) + b.x[k]; if (k.startsWith('-1~')) s %= 2; if (s) x[k] = s; else delete x[k]; }
  return xmono(p, x);
}
function xMul(A, B) {
  let M = new Map(); for (const a of A.values()) for (const b of B.values()) M = xAdd(M, xFrom(xMonoMul(a.m, b.m), rmul(a.c, b.c)));
  if (M.size > 4000) throw new ScopeError('This exponential expression expands to too many terms.');
  return M;
}
const xIsConst = A => A.size === 0 || (A.size === 1 && (() => { const t = [...A.values()][0]; return !Object.keys(t.m.p).length && !Object.keys(t.m.x).length; })());
function xEval(n) {
  switch (n.t) {
    case 'num': return xConst(n.v);
    case 'var': return xFrom(xmono({ [n.name]: 1 }), R(1n));
    case 'paren': return xEval(n.a);
    case 'neg': return xNegate(xEval(n.a));
    case 'add': return xAdd(xEval(n.a), xEval(n.b));
    case 'sub': return xAdd(xEval(n.a), xNegate(xEval(n.b)));
    case 'mul': return xMul(xEval(n.a), xEval(n.b));
    case 'div': { const B = xEval(n.b); if (!xIsConst(B) || !B.size) throw new ScopeError('In an equation with variables in exponents, divide only by nonzero numbers.'); return xMul(xEval(n.a), xConst(rdiv(R(1n), [...B.values()][0].c))); }
    case 'pow': return xPow(n);
    case 'fact': {
      const A = xEval(n.a);
      if (xIsConst(A)) { const c = A.size ? [...A.values()][0].c : R(0n); if (c.d !== 1n || c.n < 0n) throw new ScopeError('Factorials of negative or fractional numbers are undefined.'); if (c.n > 1000n) throw new Error('Factorial too large (max 1000!)'); return xConst(R(factBig(Number(c.n)))); }
      const t = A.size === 1 ? [...A.values()][0] : null, vs = t ? Object.keys(t.m.p) : [];
      if (!t || vs.length !== 1 || t.m.p[vs[0]] !== 1 || Object.keys(t.m.x).length || t.c.n !== 1n || t.c.d !== 1n) throw new ScopeError('Factorials must be of a single variable, such as n!, or of a number.');
      return xFrom(xmono({}, { ['F~' + vs[0]]: 1 }), R(1n));
    }
  }
  throw new Error('bad node');
}
function xPow(n) {
  let ex; try { ex = evalAst(n.b, []); } catch (e) { if (e instanceof ExpoSignal) throw new ScopeError('Towers of exponents (a variable power inside an exponent) are outside the current scope.'); throw e; }
  if (!pIsConst(ex.d)) throw new ScopeError('Exponents must be polynomials in the variables.');
  const dd = pConstVal(ex.d);
  const eTerms = [...ex.n].map(([k, c]) => ({ mono: keyToMono(k), c: rdiv(c, dd) }));
  const varPart = eTerms.filter(t => Object.keys(t.mono).length), c0t = eTerms.find(t => !Object.keys(t.mono).length);
  const base = xEval(n.a);
  const constPow = (B, k) => { // B^k for an integer constant k
    if (!rIsInt(k)) throw new ScopeError('Fractional exponents are outside the current scope.');
    const e = Number(k.n); if (Math.abs(e) > 400) throw new Error('Exponent too large (max 400)');
    if (e < 0) { if (!xIsConst(B) || !B.size) throw new ScopeError('Negative powers of expressions with variables are outside the current scope here.'); return xConst(rpow([...B.values()][0].c, e)); }
    let M = xConst(R(1n)); for (let i = 0; i < e; i++) M = xMul(M, B); return M;
  };
  if (!varPart.length) return constPow(base, c0t ? c0t.c : R(0n));
  const lin = {};
  for (const t of varPart) {
    const vs = Object.keys(t.mono);
    if (vs.length !== 1 || t.mono[vs[0]] !== 1) throw new ScopeError('Exponents must be linear in the variables, such as n, 2n + 1 or m + n.');
    if (!rIsInt(t.c) || t.c.n < 0n) throw new ScopeError('Exponents with negative or fractional coefficients are outside the current scope.');
    lin[vs[0]] = t.c.n; // BigInt: exact
  }
  if (base.size !== 1) throw new ScopeError(base.size ? 'The base of a variable power must be a number or a product of variables (for example 2, 6 or x, raised to the power n).' : '0 raised to a variable power is outside the current scope.');
  const { m: bm, c: bc } = [...base.values()][0];
  if (Object.keys(bm.x).length) throw new ScopeError('Towers of exponents (a variable power raised to a variable power) are outside the current scope.');
  if (!rIsInt(bc)) throw new ScopeError('Fractional bases are outside the current scope.');
  const x = {}; const addx = (k, s) => { let v = (x[k] || 0) + s; if (k.startsWith('-1~')) v %= 2; if (v) x[k] = v; else delete x[k]; };
  let b = bc.n;
  for (const w in lin) {
    const aB = lin[w];
    if (b < 0n && aB % 2n === 1n) addx('-1~' + w, 1);
    if ((babs(b) > 1n || Object.keys(bm.p).length) && aB > 100000n) throw new ScopeError('Exponent coefficients above 100000 are outside the current scope.');
    const a = Number(aB);
    const ab = babs(b);
    if (ab > 1n) { const fa = factor(ab); if (!fa.complete) throw new ScopeError('The base ' + ab + ' could not be factored.'); for (const [q, e] of fa.f) addx(q + '~' + w, e * a); }
    for (const v in bm.p) addx(v + '~' + w, bm.p[v] * a);
  }
  const M = xFrom(xmono({}, x), R(1n));
  return c0t ? xMul(M, constPow(base, c0t.c)) : M;
}
function buildExpo(pq, opts = {}) {
  const X = pq.X; const steps = [];
  if (!X.size) return { ok: false, error: 'The two sides are identical: every value is a solution.' };
  let L = 1n; for (const t of X.values()) L = blcm(L, t.c.d);
  let raw = [...X.values()].map(t => ({ c: t.c.n * (L / t.c.d), p: t.m.p, x: t.m.x }));
  if (!raw.some(t => Object.keys(t.x).length)) return { ok: false, error: 'The variable powers cancel out: rewrite the equation without them.' };
  if (L > 1n) steps.push('Cleared denominators.');
  const g = raw.reduce((g, t) => bgcd(g, t.c), 0n); if (g > 1n) { raw.forEach(t => { t.c /= g; }); steps.push(`Divided by the common factor ${g}.`); }
  const expVars = new Set(), all = new Set(), factVars = new Set();
  for (const t of raw) { for (const v in t.p) all.add(v); for (const k in t.x) { const [b, n] = k.split('~'); expVars.add(n); all.add(n); if (b === 'F') factVars.add(n); else if (!/^-?\d+$/.test(b)) all.add(b); } }
  const vars = [...all].sort((a, b) => a.length - b.length || a.localeCompare(b));
  let terms = raw.map(t => ({ c: t.c, p: vars.map(v => t.p[v] || 0), f: Object.entries(t.x).map(([k, m]) => { const [b, n] = k.split('~'); return b === 'F' ? { fact: true, n: vars.indexOf(n), m } : /^-?\d+$/.test(b) ? { b: BigInt(b), n: vars.indexOf(n), m } : { v: vars.indexOf(b), n: vars.indexOf(n), m }; }) }));
  terms.sort((s, t) => (t.f.length - s.f.length) || (t.p.reduce((a, b) => a + b, 0) - s.p.reduce((a, b) => a + b, 0)));
  if (terms[0].c < 0n) terms.forEach(t => { t.c = -t.c; });
  if (opts.domain === 'Q') steps.push('Variables in exponents: the Analyzer treats these equations over the integers, except where the Domain note says that its proof covers rational values too.');
  const constraints = Object.assign({ positive: false, nonneg: false, nonzero: false, primitive: false, distinct: false }, opts.constraints || {});
  const X2 = { ok: true, expo: true, domainAsked: opts.domain === 'Q' ? 'Q' : 'Z', vars, ev: vars.map(v => expVars.has(v)), fv: vars.map(v => factVars.has(v)), hasFact: factVars.size > 0, terms, steps, domain: 'Z', constraints, src: [pq.latex] };
  X2.tex = xTex(X2);
  return X2;
}
// display: group the prime bases of each exponent variable back into one number, e.g. 2^n 3^n -> 6^n
function xFactorsTex(t, vars) {
  const by = new Map(); const parts = [];
  for (const f of t.f) {
    if (f.fact) { parts.push(f.m > 1 ? `\\left(${varTex(vars[f.n])}!\\right)^{${f.m}}` : `${varTex(vars[f.n])}!`); continue; }
    if (f.v !== undefined) { parts.push(`${varTex(vars[f.v])}^{${f.m > 1 ? f.m : ''}${varTex(vars[f.n])}}`); continue; }
    const k = f.n + ':' + f.m; by.set(k, (by.get(k) || 1n) * f.b);
  }
  for (const [k, B] of by) { const [n, m] = k.split(':'); const bt = B < 0n ? `(${B})` : String(B); parts.unshift(`${bt}^{${+m > 1 ? m : ''}${varTex(vars[+n])}}`); }
  return parts;
}
function xTermTex(t, vars, first) {
  const mono = [...xFactorsTex(t, vars), monoTex(t.p, vars)].filter(Boolean).join(' \\cdot ');
  const a = babs(t.c); const coef = a === 1n && mono ? '' : a.toString();
  return (t.c < 0n ? (first ? '-' : ' - ') : (first ? '' : ' + ')) + coef + (coef && mono ? ' \\cdot ' : '') + mono;
}
function xTex(X) {
  const nc = X.terms.filter(t => t.f.length || t.p.some(Boolean)), c = X.terms.find(t => !t.f.length && !t.p.some(Boolean));
  return nc.map((t, i) => xTermTex(t, X.vars, !i)).join('') + ' = ' + (c ? (-c.c).toString() : '0');
}
function xText(X, pow = '**') { // plain text for code
  return X.terms.map((t, i) => {
    const parts = [];
    for (const f of t.f) { if (f.fact) { parts.push(`factorial(${X.vars[f.n]})` + (f.m > 1 ? pow + f.m : '')); continue; } const b = f.v !== undefined ? X.vars[f.v] : f.b < 0n ? '(' + f.b + ')' : String(f.b); parts.push(`${b}${pow}${f.m > 1 ? '(' + f.m + '*' + X.vars[f.n] + ')' : X.vars[f.n]}`); }
    t.p.forEach((k, j) => { if (k) parts.push(X.vars[j] + (k > 1 ? pow + k : '')); });
    const a = babs(t.c); const body = parts.length ? (a === 1n ? parts.join('*') : a + '*' + parts.join('*')) : a.toString();
    return (t.c < 0n ? (i ? ' - ' : '-') : (i ? ' + ' : '')) + body;
  }).join('');
}
const X_BITS = 60000;
function xTermVal(t, vals) {
  let v = t.c; if (v === 0n) return 0n;
  for (let i = 0; i < vals.length; i++) if (t.p[i]) v *= vals[i] ** BigInt(t.p[i]);
  for (const f of t.f) {
    if (f.fact) { const n = vals[f.n]; if (n < 0n) throw new Error('negative factorial'); if (n > 3000n) throw new Error('number too large'); v *= factBig(Number(n)) ** BigInt(f.m); continue; }
    const e = vals[f.n] * BigInt(f.m); if (e < 0n) throw new Error('negative exponent');
    const b = f.v !== undefined ? vals[f.v] : f.b;
    if (babs(b) > 1n && Number(e) * bitlen(babs(b)) > X_BITS) throw new Error('number too large');
    v *= b ** e;
  }
  return v;
}
const xVal = (X, vals) => X.terms.reduce((s, t) => s + xTermVal(t, vals), 0n);
function xVerify(X, vals) { // vals: BigInt[] or strings
  const why = [];
  if (vals.length !== X.vars.length) return { ok: false, why: ['wrong number of values'] };
  let v; try { v = vals.map(s => typeof s === 'bigint' ? s : rParse(String(s))); if (v.some(q => typeof q !== 'bigint' && q.d !== 1n)) return { ok: false, why: ['not all integers'] }; v = v.map(q => typeof q === 'bigint' ? q : q.n); } catch (e) { return { ok: false, why: ['not a number'] }; }
  X.ev.forEach((e, i) => { if (e && v[i] < 0n) why.push(`the exponent ${X.vars[i]} is negative`); });
  const c = X.constraints;
  if (c.positive && v.some(q => q <= 0n)) why.push('not all positive');
  if (c.nonneg && v.some(q => q < 0n)) why.push('not all nonnegative');
  if (c.nonzero && v.some(q => q === 0n)) why.push('some variable is 0');
  if (c.distinct && new Set(v.map(String)).size !== v.length) why.push('values are not distinct');
  if (c.primitive && v.reduce((g, q) => bgcd(g, q), 0n) !== 1n) why.push('gcd is not 1');
  if (why.length) return { ok: false, why };
  try { const s = xVal(X, v); if (s !== 0n) why.push('the equation is off by ' + s); } catch (e) { why.push(e.message); }
  return { ok: !why.length, why };
}
// polynomial in variable j (coefficient array, low -> high) after fixing every other variable; null if the degree is huge
function xUnivariate(X, vals, j) {
  const c = [];
  for (const t of X.terms) {
    let deg = t.p[j], v = t.c;
    for (let i = 0; i < vals.length; i++) if (i !== j && t.p[i]) v *= vals[i] ** BigInt(t.p[i]);
    for (const f of t.f) {
      if (f.fact) { const n = vals[f.n]; if (n < 0n || n > 3000n) return null; v *= factBig(Number(n)) ** BigInt(f.m); continue; }
      const e = vals[f.n] * BigInt(f.m);
      if (f.v === j) { deg += Number(e); continue; }
      const b = f.v !== undefined ? vals[f.v] : f.b;
      if (babs(b) > 1n && Number(e) * bitlen(babs(b)) > X_BITS) return null;
      v *= b ** e;
    }
    if (deg > 400) return null;
    while (c.length <= deg) c.push(0n);
    c[deg] += v;
  }
  return c;
}
function xSearch(X, opts = {}) {
  const deadline = Date.now() + (opts.timeMs || 3000), maxExp = opts.maxExp || 200;
  const E = [], Q = []; X.ev.forEach((e, i) => (e ? E : Q).push(i));
  const lo = X.constraints.positive ? 1 : 0;
  const sols = new Map(), fams = [];
  const add = v => { const r = xVerify(X, v); if (r.ok) sols.set(v.join(','), v.map(String)); };
  const B = Q.length <= 1 ? 0 : Q.length === 2 ? (opts.box || 60) : Q.length === 3 ? 12 : 5;
  let H = lo - 1, stopped = null;
  const solveAt = vals => {
    if (!Q.length) { try { if (xVal(X, vals) === 0n) add(vals.slice()); } catch (e) { /* too large */ } return; }
    const last = Q[Q.length - 1], free = Q.slice(0, -1);
    const idx = free.map(() => -B);
    for (;;) {
      free.forEach((i, k) => { vals[i] = BigInt(idx[k]); });
      const c = xUnivariate(X, vals, last);
      if (c) {
        if (c.every(z => z === 0n)) { if (fams.length < 12) fams.push(vals.map((z, i) => i === last ? null : z.toString())); for (const t of [0n, 1n, -1n, 2n]) { vals[last] = t; add(vals.slice()); } }
        else for (const r of uIntRoots(c).roots) { vals[last] = r; add(vals.slice()); }
      }
      let k = 0; while (k < idx.length && idx[k] === B) { idx[k] = -B; k++; }
      if (k === idx.length) break; idx[k]++;
    }
  };
  outer: for (let h = lo; h <= maxExp; h++) {
    if (!E.length && h > lo) break;
    const t = E.map(() => lo);
    for (;;) {
      if (Math.max(...t, lo) === h || !E.length) {
        if (Date.now() > deadline) { stopped = 'time'; break outer; }
        const vals = new Array(X.vars.length).fill(0n); E.forEach((i, k) => { vals[i] = BigInt(t[k]); });
        solveAt(vals);
      }
      let k = 0; while (k < t.length && t[k] === h) { t[k] = lo; k++; }
      if (k >= t.length) break; t[k]++;
    }
    H = h;
    if (sols.size > 400) { stopped = 'many'; break; }
  }
  return { solutions: [...sols.values()], H, box: B, stopped, families: fams, expIdx: E, polyIdx: Q };
}
/* congruences: exponents run over a full preperiod + period modulo m */
function nModpow(b, e, m) { let r = 1 % m; b = ((b % m) + m) % m; while (e > 0) { if (e & 1) r = r * b % m; b = b * b % m; e = Math.floor(e / 2); } return r; }
function carmichael(m) { // lambda(m) for small m
  const fa = factor(BigInt(m)).f; let L = 1n;
  for (const [p, k] of fa) { const l = p === 2n ? (k <= 2 ? (k === 1 ? 1n : 2n) : 2n ** BigInt(k - 2)) : (p - 1n) * p ** BigInt(k - 1); L = blcm(L, l); }
  return Number(L);
}
const X_MODS = [2, 3, 4, 5, 7, 8, 9, 11, 13, 16, 17, 19, 23, 25, 27, 29, 31, 32, 37, 41, 43, 47, 49, 53, 59, 61, 64, 67, 71, 73, 79, 81, 97, 101, 103, 109, 113, 127, 128, 137, 163, 193, 241, 257];
function xLocal(X, opts = {}) {
  const deadline = Date.now() + (opts.timeMs || 2000); const checked = [], skipped = [];
  const lo = X.constraints.positive ? 1 : 0;
  const polyUse = X.vars.map((_, i) => X.terms.some(t => t.p[i] || t.f.some(f => f.v === i)));
  for (const m of X_MODS) {
    if (Date.now() > deadline) { skipped.push(m); continue; }
    const fa = factor(BigInt(m)).f; const pre = Math.max(...[...fa.values()]); const lam = carmichael(m);
    const factOnly = i => X.fv && X.fv[i] && !polyUse[i] && !X.terms.some(t => t.f.some(f => !f.fact && f.n === i));
    if (X.fv && X.fv.some((f, i) => f && !factOnly(i))) { skipped.push(m); continue; } // a factorial variable used elsewhere too: not handled here
    const ranges = X.vars.map((_, i) => X.fv && X.fv[i] ? { from: lo, len: Math.max(1, kempner(m) - lo + 1) } : X.ev[i] ? { from: lo, len: pre + (polyUse[i] ? Number(blcm(BigInt(lam), BigInt(m))) : lam) } : { from: 0, len: m });
    const total = ranges.reduce((s, r) => s * r.len, 1);
    if (total > 400000) { skipped.push(m); continue; }
    const cs = X.terms.map(t => Number(((t.c % BigInt(m)) + BigInt(m)) % BigInt(m)));
    const bs = X.terms.map(t => t.f.map(f => f.fact ? 0 : f.v === undefined ? Number(((f.b % BigInt(m)) + BigInt(m)) % BigInt(m)) : -1));
    const v = ranges.map(r => r.from); let found = false;
    for (;;) {
      let s = 0;
      for (let ti = 0; ti < X.terms.length; ti++) {
        const t = X.terms[ti]; let w = cs[ti]; if (!w) continue;
        for (let i = 0; i < v.length; i++) if (t.p[i]) w = w * nModpow(v[i], t.p[i], m) % m;
        t.f.forEach((f, k) => { w = f.fact ? w * nModpow(factMod(v[f.n], m), f.m, m) % m : w * nModpow(f.v === undefined ? bs[ti][k] : v[f.v], v[f.n] * f.m, m) % m; });
        s = (s + w) % m;
      }
      if (s === 0) { found = true; break; }
      let k = 0; while (k < v.length && v[k] === ranges[k].from + ranges[k].len - 1) { v[k] = ranges[k].from; k++; }
      if (k === v.length) break; v[k]++;
    }
    checked.push(m);
    if (!found) return { obstruction: { m, pre, lam }, checked, skipped };
  }
  return { obstruction: null, checked, skipped };
}
const FACT_MEMO = [1n];
function factBig(n) { for (let k = FACT_MEMO.length; k <= n; k++) FACT_MEMO.push(FACT_MEMO[k - 1] * BigInt(k)); return FACT_MEMO[n]; }
function factMod(n, m) { let r = 1 % m; for (let k = 2; k <= n && r; k++) r = r * k % m; return r; }
function kempner(m) { let r = 1 % m, k = 0; while (r !== 0) { k++; r = r * k % m; } return k; } // least N with m | N!
/* one factorial variable n (only under !) and at most one other variable y: for n >= K(m) every n! term vanishes
   modulo m. If the rest has no root modulo m, then n < K(m), and each smaller n is solved exactly in y. */
function xFactBound(X, opts = {}) {
  const deadline = Date.now() + (opts.timeMs || 3000);
  const F = X.vars.map((_, i) => i).filter(i => X.fv && X.fv[i]);
  if (F.length !== 1) return { done: false, why: F.length ? 'more than one factorial variable' : 'no factorial' };
  const n = F[0];
  if (X.terms.some(t => t.p[n] || t.f.some(f => !f.fact || f.n !== n))) { const r = xFactExp(X, n, deadline); if (r) return r; return { done: false, why: 'the factorial variable also occurs outside its factorial' }; }
  const Q = X.vars.map((_, i) => i).filter(i => i !== n); if (Q.length > 1) return { done: false, why: 'more than one other variable' };
  const y = Q[0], rest = X.terms.filter(t => !t.f.length);
  const g = (yy, m) => { let s = 0n; for (const t of rest) s += t.c * (y === undefined ? 1n : BigInt(yy) ** BigInt(t.p[y])); return ((s % BigInt(m)) + BigInt(m)) % BigInt(m); };
  let best = null;
  for (let m = 2; m <= 3000; m++) {
    const K = kempner(m); if (best && K >= best.K) continue;
    let root = false; for (let r = 0; r < (y === undefined ? 1 : m) && !root; r++) if (g(r, m) === 0n) root = true;
    if (!root) best = { m, K };
    if (best && best.K <= 3) break;
  }
  if (!best) return { done: false, why: 'no modulus up to 3000 removes the factorial' };
  const lo = X.constraints.positive ? 1 : 0, sols = [];
  for (let k = lo; k < best.K; k++) {
    if (Date.now() > deadline) return { done: false, why: 'out of time', bound: best };
    const vals = X.vars.map(() => 0n); vals[n] = BigInt(k);
    if (y === undefined) { try { if (xVerify(X, vals).ok) sols.push(vals.map(String)); } catch (e) { /* skip */ } continue; }
    const c = xUnivariate(X, vals, y); if (!c) return { done: false, why: 'a value too large', bound: best };
    if (c.every(z => z === 0n)) return { done: false, why: `every ${X.vars[y]} works when ${X.vars[n]} = ${k}`, bound: best };
    const rr = uIntRoots(c, true); if (!rr.exact) return { done: false, why: 'the roots of a polynomial could not be settled', bound: best };
    for (const r of rr.roots) { vals[y] = r; if (xVerify(X, vals).ok) sols.push(vals.map(String)); }
  }
  return { done: true, m: best.m, K: best.K, n: X.vars[n], y: y === undefined ? null : X.vars[y], lo, sols };
}
/* n! together with one exponent variable k (b^k terms, no other unknown): for n >= K(m) the factorial terms vanish mod m,
   and if the rest has roots mod m only at exponents k before the powers mod m start repeating, k is one of finitely many
   values; each then leaves an equation in n! alone. Each n < K(m) leaves a one-variable exponential equation (xOneVar). */
function xFactExp(X, n, deadline) {
  const Q = X.vars.map((_, i) => i).filter(i => i !== n); if (Q.length !== 1) return null; const k = Q[0];
  if (!X.ev[k] || X.fv[k]) return null;
  if (X.terms.some(t => t.p.some(Boolean) || t.f.some(f => !f.fact && (f.v !== undefined || f.n !== k)) || t.f.some(f => f.fact && f.n !== n))) return null;
  if (X.terms.some(t => t.f.some(f => f.fact) && t.f.some(f => !f.fact))) return null; // a product n!·b^k: not this method
  const rest = X.terms.filter(t => !t.f.some(f => f.fact));
  const restMod = (kk, m) => { let s = 0n; const M = BigInt(m); for (const t of rest) { let v = t.c % M; for (const f of t.f) v = v * modpow(f.b, BigInt(f.m) * BigInt(kk), M) % M; s += v; } return ((s % M) + M) % M; };
  const bases = [...new Set(rest.flatMap(t => t.f.map(f => f.b)))];
  let best = null;
  for (let m = 2; m <= 400; m++) {
    const K = kempner(m); if (best && K >= best.K) continue;
    const M = BigInt(m), seen = new Map(); let pre = -1, T = 0;
    for (let j = 0; j < 4 * m + 4; j++) { const key = bases.map(b => modpow(b, BigInt(j), M)).join(','); if (seen.has(key)) { pre = seen.get(key); T = j - pre; break; } seen.set(key, j); }
    if (pre < 0) continue;
    const roots = []; for (let j = 0; j < pre + T; j++) if (restMod(j, m) === 0n) roots.push(j);
    if (roots.some(j => j >= pre)) continue;
    best = { m, K, pre, T, S: roots };
    if (K <= 4) break;
  }
  if (!best) return null;
  const sols = []; const lo = X.constraints.positive ? 1 : 0;
  const add = v => { const w = v.map(BigInt); if (xVerify(X, w).ok && !sols.some(u => u.join() === v.join())) sols.push(v.map(String)); };
  // n < K: one-variable exponential equations in k
  for (let nn = lo; nn < best.K; nn++) {
    if (Date.now() > deadline) return { done: false, why: 'out of time' };
    const F = factBig(nn); const terms = X.terms.map(t => { let c = t.c; const f = []; for (const q of t.f) { if (q.fact) c *= F ** BigInt(q.m); else f.push({ b: q.b, n: 0, m: q.m }); } return { c, p: [0], f }; });
    const merged = new Map(); for (const t of terms) { const key = t.f.map(q => q.b + '^' + q.m).sort().join('*'); const o = merged.get(key); if (o) o.c += t.c; else merged.set(key, t); }
    const T1 = [...merged.values()].filter(t => t.c !== 0n);
    if (!T1.length) return null; // every k works for this n
    const X1 = { vars: [X.vars[k]], ev: [true], fv: [false], terms: T1, constraints: Object.assign({}, X.constraints) };
    if (!T1.some(t => t.f.length)) continue; // a nonzero constant: no k
    const r = xOneVar(X1); if (!r) return null;
    for (const [kk] of r.solutions) { const v = []; v[n] = nn; v[k] = kk; add(v); }
  }
  // n >= K: k in S, then a polynomial in u = n!
  for (const kk of best.S) {
    const c = []; for (const t of X.terms) { let co = t.c, e = 0; for (const q of t.f) { if (q.fact) e += q.m; else co *= q.b ** (BigInt(q.m) * BigInt(kk)); } c[e] = (c[e] || 0n) + co; }
    for (let j = 0; j < c.length; j++) c[j] = c[j] || 0n;
    if (c.every(z => z === 0n)) return null;
    const rr = uIntRoots(c, true); if (!rr.exact) return null;
    for (const u of rr.roots) { if (u < 1n) continue; let f = 1n, nn = 0; while (f < u) { nn++; f *= BigInt(nn); } if (f === u) for (const n2 of nn <= 1 ? [0, 1] : [nn]) if (n2 >= best.K) { const v = []; v[n] = n2; v[k] = kk; add(v); } }
  }
  return { done: true, kind: 'exp', m: best.m, K: best.K, pre: best.pre, T: best.T, S: best.S, n: X.vars[n], k: X.vars[k], y: null, lo, sols };
}
/* what is known about factorial equations of a recognized shape */
function xFactNotes(X) {
  const out = []; const F = X.vars.map((_, i) => i).filter(i => X.fv && X.fv[i]); if (F.length !== 1) return out;
  const n = F[0], others = X.vars.map((_, i) => i).filter(i => i !== n);
  const ft = X.terms.filter(t => t.f.length), rest = X.terms.filter(t => !t.f.length);
  if (others.length === 1 && ft.length === 1 && ft[0].f.length === 1 && ft[0].f[0].m === 1 && !ft[0].p.some(Boolean) && (ft[0].c === 1n || ft[0].c === -1n)) {
    const y = others[0], sq = rest.find(t => t.p[y] === 2 && t.c === -ft[0].c), cst = rest.find(t => !t.p.some(Boolean));
    if (sq && rest.length <= 2 && rest.every(t => t === sq || t === cst)) {
      const A = cst ? cst.c * ft[0].c : 0n; // n! + A = y^2
      if (A === 1n) out.push({ id: 'brocard', status: 'open', title: "Brocard's problem", text: "n! + 1 = m² has the solutions n = 4, 5, 7 (m = 5, 11, 71), and no others are known. Whether there are more is open (Brocard 1876, Ramanujan 1913); computer searches found none up to n = 10⁹ (Berndt–Galway 2000) and far beyond since (Matson 2017, Epstein–Glickman 2020). The abc conjecture would imply there are only finitely many (Overholt 1993).", refs: ['berndtgalway', 'overholt93'] });
      else if (A !== 0n) out.push({ id: 'brocardA', status: null, title: 'n! + A = y²', text: `Here A = ${A}. When A is not a square, some prime p has A as a non-residue, and then n! + A ≡ A (mod p) is not a square for n ≥ p: finitely many solutions, which the Analyzer finds. When A is a square, finiteness is open; it follows from the abc conjecture (Dąbrowski 1996, after Overholt 1993).`, refs: ['dabrowski96', 'overholt93'] });
      else out.push({ id: 'factsq', status: null, title: 'n! is a square only for n ≤ 1', text: 'For n ≥ 2 there is a prime p with n/2 < p ≤ n (Bertrand\'s postulate); it divides n! exactly once, so n! is not a square. More generally, a product of consecutive integers is never a perfect power (Erdős–Selfridge 1975).', refs: ['erdosselfridge'] });
    }
  }
  return out;
}
function xFactSum(X) { // x! + y! = z! (any names): the growth argument settles it
  if (X.vars.length !== 3 || !X.vars.every((_, i) => X.fv[i]) || X.terms.length !== 3) return null;
  if (!X.terms.every(t => !t.p.some(Boolean) && t.f.length === 1 && t.f[0].fact && t.f[0].m === 1)) return null;
  const neg = X.terms.filter(t => t.c === -1n), pos = X.terms.filter(t => t.c === 1n);
  const [one, two] = neg.length === 1 && pos.length === 2 ? [neg, pos] : pos.length === 1 && neg.length === 2 ? [pos, neg] : [null, null];
  if (!one) return null;
  return { z: X.vars[one[0].f[0].n], x: X.vars[two[0].f[0].n], y: X.vars[two[1].f[0].n] };
}
/* multiplicative order of b modulo m (gcd(b, m) = 1), m a BigInt */
function ordModBig(b, m) {
  if (m === 1n) return 1n;
  const fm = factor(m).f; let L = 1n;
  for (const [p, k] of fm) { const l = p === 2n ? (k <= 2 ? (k === 1 ? 1n : 2n) : 2n ** BigInt(k - 2)) : (p - 1n) * p ** BigInt(k - 1); L = blcm(L, l); }
  let o = L; const fl = factor(L).f;
  for (const [q] of fl) while (o % q === 0n && modpow(b, o / q, m) === 1n) o /= q;
  return o;
}
function ordModSmall(b, p, fpm1) { // p prime (Number), fpm1: prime factors of p-1
  let o = p - 1; for (const q of fpm1) while (o % q === 0 && nModpow(b, o / q, p) === 1) o /= q; return o;
}
function smallPrimes(n) { const s = new Uint8Array(n + 1), out = []; for (let i = 2; i <= n; i++) { if (s[i]) continue; out.push(i); for (let j = i * i; j <= n; j += i) s[j] = 1; } return out; }
const smallFactors = n => { const out = []; for (let p = 2; p * p <= n; p++) if (n % p === 0) { out.push(p); while (n % p === 0) n /= p; } if (n > 1) out.push(n); return out; };
/* Pillai-type: c1 A^x + c2 B^y + c0 = 0 with constants A, B > 1 coprime. Complete solution with a proof:
   small x checked directly; for x >= N, modulo A^N fixes y modulo T = ord(B mod A^N), and primes l with ord_l(B) | T
   leave no residue for x (a "modular sieve"). Tries both roles (x large, or y large). */
function xPillaiShape(X) {
  if (X.vars.some((_, i) => !X.ev[i])) return null;
  if (X.terms.length !== 3 || X.terms.some(t => t.p.some(Boolean) || t.f.some(f => f.v !== undefined || f.b < 0n))) return null;
  const T0 = X.terms.filter(t => !t.f.length), Te = X.terms.filter(t => t.f.length);
  if (T0.length !== 1 || Te.length !== 2) return null;
  const nv = t => new Set(t.f.map(f => f.n));
  const [s1, s2] = Te.map(nv); if (s1.size !== 1 || s2.size !== 1) return null;
  const i = [...s1][0], j = [...s2][0]; if (i === j) return null;
  const base = t => t.f.reduce((a, f) => a * f.b ** BigInt(f.m), 1n);
  return { i, j, c1: Te[0].c, A: base(Te[0]), c2: Te[1].c, B: base(Te[1]), c0: T0[0].c };
}
// Stormer / Lehmer: c1 U1 - c2 U2 = d with d = 1 or 2, U1, U2 products of fixed positive bases to (disjoint) exponent
// variables. Both sides are S-smooth (S = the primes of the bases and coefficients), so (B, B + d) is a pair of S-smooth
// numbers. Then B(B + d) = D z^2 with D > 1 squarefree and S-smooth, and (x, y) = (2B + 1, 2z) (d = 1) or (B + 1, z) (d = 2)
// solves x^2 - D y^2 = 1 with y S-smooth; by Lehmer (1964) such a solution is the j-th power of the fundamental one with
// j <= max(3, (P + 1)/2), P the largest prime of S. So every pair comes from finitely many Pell solutions, all computed.
function xStormer(X, opts = {}) {
  if (X.vars.some((_, i) => !X.ev[i])) return null;
  if (X.terms.length !== 3 || X.terms.some(t => t.p.some(Boolean) || t.f.some(f => f.v !== undefined || f.fact || f.b === undefined || f.b < 2n))) return null;
  const T0 = X.terms.filter(t => !t.f.length), Te = X.terms.filter(t => t.f.length); if (T0.length !== 1 || Te.length !== 2) return null;
  const vs = Te.map(t => new Set(t.f.map(f => f.n))); if ([...vs[0]].some(v => vs[1].has(v))) return null;
  if (!((Te[0].c > 0n) !== (Te[1].c > 0n))) return null;
  const pos = Te[0].c > 0n ? Te[0] : Te[1], neg = Te[0].c > 0n ? Te[1] : Te[0];
  const diff = -T0[0].c; // pos.c U_pos - |neg.c| U_neg = diff
  const d = diff < 0n ? -diff : diff; if (d !== 1n && d !== 2n) return null;
  const primes = new Set(); const addP = n => { const { f } = factor(n < 0n ? -n : n, 300); for (const q of f.keys()) primes.add(q); };
  for (const t of Te) { addP(t.c); for (const f of t.f) addP(f.b); }
  const S0 = [...primes].sort((a, b) => (a < b ? -1 : 1)); if (!S0.length || S0.length > 8 || S0[S0.length - 1] > 200n) return null;
  const Pm = S0[S0.length - 1]; const J = Math.max(3, Number((Pm + 1n) / 2n));
  const smooth = n => { if (n < 1n) return false; for (const q of S0) while (n % q === 0n) n /= q; return n === 1n; };
  const deadline = Date.now() + (opts.timeMs || 6000);
  const pairs = new Set(); let maxDigits = 0;
  for (let mask = 1; mask < (1 << S0.length); mask++) {
    let D = 1n; S0.forEach((q, i) => { if (mask >> i & 1) D *= q; });
    const fu = pellFundamental(D, deadline); if (!fu) continue;
    let x = fu.x, y = fu.y;
    for (let j = 1; j <= J; j++) {
      if (smooth(y)) {
        if (d === 1n && x % 2n === 1n) { const B = (x - 1n) / 2n; if (B >= 1n && smooth(B) && smooth(B + 1n)) pairs.add(B); }
        if (d === 2n) { const B = x - 1n; if (B >= 1n && smooth(B) && smooth(B + 2n)) pairs.add(B); }
      }
      maxDigits = Math.max(maxDigits, x.toString().length);
      [x, y] = [x * fu.x + D * y * fu.y, x * fu.y + y * fu.x];
    }
  }
  // match each pair against the two sides
  const groups = t => { const m = new Map(); for (const f of t.f) m.set(f.n, (m.get(f.n) || 1n) * f.b ** BigInt(f.m)); return [...m]; };
  const decompose = (U, gs) => { // all exponent assignments with prod beta^x = U
    const out = []; const rec = (k, u, acc) => { if (k === gs.length) { if (u === 1n) out.push(new Map(acc)); return; } const [v, beta] = gs[k];
      for (let e = 0, q = u; ; e++) { acc.set(v, BigInt(e)); rec(k + 1, q, acc); if (beta === 1n || q % beta) break; q /= beta; if (e > 400) break; } acc.delete(v); };
    rec(0, U, new Map()); return out; };
  const sols = []; const n = X.vars.length; const allV = new Set([...vs[0], ...vs[1]]); if (allV.size !== n) return null;
  const negc = -neg.c;
  for (const B of pairs) {
    const lo = B, hi = B + d; const [A, Bn] = diff > 0n ? [hi, lo] : [lo, hi]; // A = pos side, Bn = neg side
    if (A % pos.c || Bn % negc) continue;
    for (const a of decompose(A / pos.c, groups(pos))) for (const b of decompose(Bn / negc, groups(neg))) {
      const v = Array(n).fill(0n); for (const [k, e] of a) v[k] = e; for (const [k, e] of b) v[k] = e;
      if (xVerify(X, v).ok && !sols.some(w => w.join() === v.join())) sols.push(v); }
  }
  // the pair search needs B >= 1; also try the zero-exponent cases where a side is a bare coefficient (already in pairs) -- done
  return { d: String(d), primes: S0.map(String), J, pellCount: (1 << S0.length) - 1, pairs: [...pairs].sort((a, b) => (a < b ? -1 : 1)).map(String), maxDigits, solutions: sols.map(v => v.map(String)) };
}
// A + B = C with A = p^x (p an odd prime not dividing B C), B = b^y, C = c^z, positive exponents. If congruences force
// B and C to be squares (an exponent even, or an even multiplier m), then p^x = (c^w - b^v)(c^w + b^v); the factors are
// coprime powers of p, so c^w - b^v = 1 (solved by Stormer/Lehmer) and p^x = c^w + b^v.
function xParityFactor(X) {
  if (!X.constraints.positive || X.vars.length !== 3 || X.vars.some((_, i) => !X.ev[i])) return null;
  if (X.terms.length !== 3 || X.terms.some(t => t.p.some(Boolean) || t.f.length !== 1 || t.f[0].v !== undefined || t.f[0].fact || !(t.f[0].b >= 2n) || (t.c !== 1n && t.c !== -1n))) return null;
  if (new Set(X.terms.map(t => t.f[0].n)).size !== 3) return null;
  const negs = X.terms.filter(t => t.c < 0n), poss = X.terms.filter(t => t.c > 0n);
  const [Cs, ABs] = negs.length === 1 ? [negs[0], poss] : poss.length === 1 ? [poss[0], negs] : [null, null]; if (!Cs) return null;
  const val = (t, e) => t.f[0].b ** (BigInt(t.f[0].m) * e);
  // can the exponent of term t be odd? brute force over residues: sum of the A, B sides = C side mod M, exponents >= 1
  const oddPossible = (tOdd) => {
    for (const M of [3n, 4n, 5n, 7n, 8n, 9n, 11n, 13n, 16n, 17n, 19n, 27n, 32n, 37n, 64n]) {
      const L = Number(M) * 2 + 12; const sets = X.terms.map(t => { const S = new Set(); for (let e = 1; e <= L; e++) { if (t === tOdd && e % 2 === 0) continue; S.add(modpow(t.f[0].b, BigInt(t.f[0].m * e), M)); } return [...S]; });
      const [i0, i1, i2] = [X.terms.indexOf(ABs[0]), X.terms.indexOf(ABs[1]), X.terms.indexOf(Cs)];
      let ok = false; for (const a of sets[i0]) { for (const b of sets[i1]) { if (sets[i2].includes((a + b) % M)) { ok = true; break; } } if (ok) break; }
      if (!ok) return { M: String(M) };
    }
    return null;
  };
  const sqInfo = t => { if (t.f[0].m % 2 === 0) return { base: t.f[0].b ** BigInt(t.f[0].m / 2), half: 1, why: null }; const o = oddPossible(t); return o ? { base: t.f[0].b ** BigInt(t.f[0].m), half: 2, why: o.M } : null; };
  const Cq = sqInfo(Cs); if (!Cq) return null;
  for (const [Ap, Bs] of [[ABs[0], ABs[1]], [ABs[1], ABs[0]]]) {
    const p = Ap.f[0].b; if (Ap.f[0].m !== 1 || p === 2n || !isProbablePrime(p)) continue;
    if ((Bs.f[0].b % p) === 0n || (Cs.f[0].b % p) === 0n) continue;
    const Bq = sqInfo(Bs); if (!Bq) continue;
    // c^w - b^v = 1 with w, v >= 1
    const sb = buildProblem([`${Cq.base}^w - ${Bq.base}^v = 1`], { domain: 'Z', constraints: { positive: true } }); const sub = sb && sb.expo; if (!sub || !sub.ok) continue;
    const st = xStormer(sub); if (!st) continue;
    const iv = sub.vars.indexOf('v'), iw = sub.vars.indexOf('w');
    const sols = [];
    for (const s0 of st.solutions) { const v = BigInt(s0[iv]), w = BigInt(s0[iw]); const x = xLogExact(Cq.base ** w + Bq.base ** v, p); if (x < 1) continue;
      const out = Array(3).fill(0n); out[Ap.f[0].n] = BigInt(x); out[Bs.f[0].n] = v * BigInt(Bq.half); out[Cs.f[0].n] = w * BigInt(Cq.half);
      if (xVerify(X, out).ok) sols.push(out.map(String)); }
    return { p: String(p), A: Ap.f[0].n, B: Bs.f[0].n, C: Cs.f[0].n, b: String(Bq.base), c: String(Cq.base), bHalf: Bq.half, cHalf: Cq.half, bWhy: Bq.why, cWhy: Cq.why, sub: st.solutions.map(s0 => [s0[iw], s0[iv]]), solutions: sols };
  }
  return null;
}
/* A polynomial in one variable equal to a constant times powers of fixed primes with exponent variables:
   F(x) = c p_1^(e_1) ... p_k^(e_k), for instance x(x + 1) = 2^a, x(x + 1)(x + 2) = 2^a 3^b, n(n + k) = p^a, x^2 + 1 = 2^a.
   Write F = (content) f_1^(k_1) ... f_m^(k_m): the linear factors from the rational roots, plus the rest as one factor.
   Each f_j(x) divides the right side, so it is +-(a divisor of the prime-free part of c) times powers of the p_i. Two
   factors have a bounded common divisor: gcd(f_i(x), f_j(x)) divides Res(f_i, f_j). And f_j(x) is never divisible by
   p^(k+1) when f_j has no root modulo p^(k+1). So for each prime p, the factor in which p occurs to the highest power (its
   "owner") is the only one where the exponent of p is not bounded. Every way of choosing the owners is a case:
   - a factor that owns no prime is one of finitely many numbers: solve f_j(x) = value exactly;
   - if every factor owns a prime, two linear factors a_1 x - b_1 = c_1 U_1, a_2 x - b_2 = c_2 U_2 (U_i products of powers of
     disjoint sets of primes) give a_2 c_1 U_1 - a_1 c_2 U_2 = a_1 b_2 - a_2 b_1, a two-term S-unit equation, solved by
     copTwoUnit (bounded when the signs agree, xPillai's sieve for one prime a side, Stormer-Lehmer for a difference of
     1 or 2, after splitting off primes that divide the constant). If one of them is not settled, the method gives up (null).
   The candidates x are then put back into the equation and the exponents solved exactly. Over Q (domainAsked): a rational
   x with F(x) an integer has denominator dividing the leading coefficient L, so y = L x is an integer and
   L^(d-1) F(y / L) is a polynomial with integer coefficients in y: the same problem. */
const copVal = (n, p) => { let k = 0; n = babs(n); if (n === 0n) return Infinity; while (n % p === 0n) { n /= p; k++; } return k; };
function copPolyTex(c, v) {
  const parts = [];
  for (let k = c.length - 1; k >= 0; k--) { const a = c[k]; if (!a) continue; const m = k === 0 ? '' : k === 1 ? v : `${v}^{${k}}`; const u = babs(a);
    parts.push((a < 0n ? (parts.length ? ' - ' : '-') : (parts.length ? ' + ' : '')) + (u === 1n && m ? '' : u.toString()) + m); }
  return parts.join('') || '0';
}
function copDivLinear(g, a, b) { // g / (a x - b) over Z, or null when not exact
  const n = g.length - 1; if (n < 1) return null; const q = new Array(n);
  if (g[n] % a) return null; q[n - 1] = g[n] / a;
  for (let k = n - 1; k >= 1; k--) { const t = g[k] + b * q[k]; if (t % a) return null; q[k - 1] = t / a; }
  return g[0] + b * q[0] === 0n ? q : null;
}
function copVmax(c, p) { // sup of v_p(f(x)) over the integers x: a finite k is proved (no root modulo p^(k+1)); Infinity = not bounded here
  if (c.length === 2) return c[1] % p === 0n ? 0 : Infinity; // primitive linear: p | a forces p not dividing b
  if (p > 2000n) return Infinity;
  let roots = []; for (let r = 0n; r < p; r++) if (uEval(c, r) % p === 0n) roots.push(r);
  let k = 0, pk = p;
  while (roots.length) {
    k++; if (pk > (1n << 60n) || k > 60) return Infinity;
    const next = []; const q = pk * p;
    for (const r of roots) for (let t = 0n; t < p; t++) { const r2 = r + t * pk; if (uEval(c, r2) % q === 0n) { next.push(r2); if (next.length > 300) return Infinity; } }
    roots = next; pk = q;
  }
  return k;
}
const copIsUnit = (U, S) => { if (U < 1n) return false; for (const p of S) while (U % p === 0n) U /= p; return U === 1n; };
function copUnitsUpTo(S, B, cap = 20000) { // all products of powers of the primes S that are <= B
  let out = [1n]; if (B < 1n) return [];
  for (const p of S) { const nx = []; for (const u of out) { let q = u; while (q <= B) { nx.push(q); q *= p; if (nx.length > cap) return null; } } out = nx; }
  return out;
}
// all (U1, U2) with c1 U1 + c2 U2 + c0 = 0, U_i >= 1 a product of powers of the primes S_i (S1, S2 disjoint, c's nonzero); null = not settled
function copTwoUnit(c1, S1, c2, S2, c0, ctx, depth = 0) {
  if (Date.now() > ctx.deadline || depth > 24) return null;
  if (S1.length && S2.length && S2[0] < S1[0]) { const r = copTwoUnit(c2, S2, c1, S1, c0, ctx, depth); return r && r.map(([a, b]) => [b, a]); } // one order per equation
  let g = bgcd(bgcd(c1, c2), c0); if (g > 1n) { c1 /= g; c2 /= g; c0 /= g; }
  if (c1 < 0n) { c1 = -c1; c2 = -c2; c0 = -c0; }
  const key = [c1, S1.join('.'), c2, S2.join('.'), c0].join('|'); if (ctx.memo.has(key)) return ctx.memo.get(key);
  const done = (sols, how) => { if (how && sols) ctx.leaves.push({ c1, S1, c2, S2, c0, how, sols }); ctx.memo.set(key, sols); return sols; };
  for (const p of S1) if (c1 % p === 0n && c0 % p === 0n && c2 % p !== 0n) return done([], null);
  for (const p of S2) if (c2 % p === 0n && c0 % p === 0n && c1 % p !== 0n) return done([], null);
  if (!S1.length || !S2.length) { // one side is a bare coefficient: the other is determined
    if (!S1.length && !S2.length) return done(c1 + c2 + c0 === 0n ? [[1n, 1n]] : [], null);
    const [cf, cu, Su] = S1.length ? [c2, c1, S1] : [c1, c2, S2]; const V = -(c0 + cf);
    if (V % cu !== 0n || !copIsUnit(V / cu, Su)) return done([], null);
    return done([S1.length ? [V / cu, 1n] : [1n, V / cu]], null);
  }
  const sg = v => v < 0n ? -1 : 1;
  if (sg(c1) === sg(c2)) { // same sign: both terms are at most |c0|
    if (sg(c0) === sg(c1)) return done([], 'signs');
    const us = copUnitsUpTo(S1, babs(c0) / babs(c1)); if (!us) return done(null, null);
    const sols = []; for (const U1 of us) { const V = -(c0 + c1 * U1); if (V % c2 === 0n && copIsUnit(V / c2, S2)) sols.push([U1, V / c2]); }
    return done(sols, 'bounded');
  }
  const str = v => v < 0n ? `(0 - ${-v})` : String(v);
  if (S1.length === 1 && S2.length === 1) { // c1 p^u + c2 q^v + c0 = 0: the modular sieve
    let sub = null; try { const P = buildProblem([`${str(c1)}*${S1[0]}^u + ${str(c2)}*${S2[0]}^v + ${str(c0)} = 0`], { domain: 'Z' }); sub = P && P.expo; } catch (e) { sub = null; }
    if (sub && sub.ok) { let r = null; try { r = xPillai(sub, { timeMs: Math.max(50, Math.min(1500, ctx.deadline - Date.now())) }); } catch (e) { r = null; }
      if (r && r.done) { const iu = sub.vars.indexOf('u'), iv = sub.vars.indexOf('v');
        const sols = r.sols.map(s => [S1[0] ** BigInt(s[iu]), S2[0] ** BigInt(s[iv])]).filter(([U1, U2]) => c1 * U1 + c2 * U2 + c0 === 0n);
        return done(sols, r.how === 'sieve' ? 'sieve' : 'bounded'); } }
  }
  if (babs(c0) <= 2n && S1.length + S2.length <= 8) { // Stormer-Lehmer: two smooth numbers that differ by 1 or 2
    const t0 = Date.now(), budget = Math.max(50, Math.min(4000, ctx.deadline - t0));
    let sub = null; try { const P = buildProblem([`${str(c1)}*${S1.map((p, i) => `${p}^u${i + 1}`).join('*')} + ${str(c2)}*${S2.map((p, i) => `${p}^v${i + 1}`).join('*')} + ${str(c0)} = 0`], { domain: 'Z' }); sub = P && P.expo; } catch (e) { sub = null; }
    if (sub && sub.ok) { let r = null; try { r = xStormer(sub, { timeMs: budget }); } catch (e) { r = null; }
      if (r && Date.now() - t0 < budget) { const sols = [];
        for (const s of r.solutions) { let U1 = 1n, U2 = 1n; S1.forEach((p, i) => { U1 *= p ** BigInt(s[sub.vars.indexOf('u' + (i + 1))]); }); S2.forEach((p, i) => { U2 *= p ** BigInt(s[sub.vars.indexOf('v' + (i + 1))]); });
          if (c1 * U1 + c2 * U2 + c0 === 0n && !sols.some(q => q[0] === U1 && q[1] === U2)) sols.push([U1, U2]); }
        ctx.lehmer = true; return done(sols, 'lehmer'); } }
  }
  // a prime of S1 or S2 that divides the constant: its exponent is 0, or the prime moves into the coefficient
  for (const [S, first] of [[S1, true], [S2, false]]) for (const p of S) {
    if (c0 % p !== 0n) continue;
    const rest = S.filter(q => q !== p);
    const A = first ? copTwoUnit(c1, rest, c2, S2, c0, ctx, depth + 1) : copTwoUnit(c1, S1, c2, rest, c0, ctx, depth + 1); if (!A) return done(null, null);
    const B = first ? copTwoUnit(c1 * p, S1, c2, S2, c0, ctx, depth + 1) : copTwoUnit(c1, S1, c2 * p, S2, c0, ctx, depth + 1); if (!B) return done(null, null);
    const sols = A.slice(); for (const [U1, U2] of B) { const s = first ? [U1 * p, U2] : [U1, U2 * p]; if (!sols.some(q => q[0] === s[0] && q[1] === s[1])) sols.push(s); }
    return done(sols, null);
  }
  return done(null, null);
}
// every integer y for which each factor of G(y) is +-(a divisor of K's prime-to-S part)(a product of powers of the primes S); null = not settled
function copCore(G, K, S, deadline) {
  let g = uTrim(G); const cont = g.reduce((a, v) => bgcd(a, v), 0n); g = g.map(v => v / cont); if (g[g.length - 1] < 0n) g = g.map(v => -v);
  const roots = uRatRoots(g); if (!roots) return null;
  const fac = [];
  for (const r of roots) { let k = 0; for (;;) { const q = copDivLinear(g, r.d, r.n); if (!q) break; g = q; k++; } if (k) fac.push({ c: [-r.n, r.d], k, lin: true }); }
  if (g.length > 1) fac.push({ c: g, k: 1, lin: false });
  const m = fac.length; if (!m || m > 8) return null;
  let Kp = babs(K); for (const p of S) while (Kp % p === 0n) Kp /= p;
  const divs = divisors(Kp, 64); if (!divs) return null;
  const vmax = fac.map(f => S.map(p => copVmax(f.c, p)));
  const res = fac.map(() => new Array(m).fill(0n));
  for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) { const r = babs(resZ(fac[i].c, fac[j].c)); if (r === 0n) return null; res[i][j] = res[j][i] = r; }
  if (Math.pow(m, S.length) > 5000) return null;
  const ctx = { deadline, memo: new Map(), leaves: [], lehmer: false };
  const cands = new Set(), seenFin = new Set(), seenPair = new Set(), finVals = new Set();
  let allFinite = true, nCases = 0, nPair = 0;
  const values = (j, bnd) => { // +-(divisor of Kp)(bounded powers): every value factor j can take apart from its own free primes
    let vs = divs.slice();
    S.forEach((p, t) => { if (bnd[t] === Infinity || bnd[t] === 0) return; const nx = []; for (const v of vs) { let q = v; for (let e = 0; e <= bnd[t]; e++) { nx.push(q); q *= p; } } vs = nx; });
    return vs; };
  const count = bnd => bnd.reduce((a, b) => a * (b === Infinity ? 1 : b + 1), divs.length);
  const owner = new Array(S.length).fill(0);
  for (;;) {
    if (Date.now() > deadline) return null;
    nCases++;
    const bnd = fac.map((f, j) => S.map((p, t) => owner[t] === j ? vmax[j][t] : Math.min(vmax[j][t], copVal(res[j][owner[t]], p))));
    const free = bnd.map(b => S.filter((p, t) => b[t] === Infinity));
    let jf = -1; for (let j = 0; j < m; j++) if (!free[j].length && (jf < 0 || count(bnd[j]) < count(bnd[jf]))) jf = j;
    if (jf >= 0) {
      const key = jf + ':' + bnd[jf].join(',');
      if (!seenFin.has(key)) { seenFin.add(key);
        if (count(bnd[jf]) > 20000) return null;
        const f = fac[jf];
        for (const v0 of values(jf, bnd[jf])) for (const v of [v0, -v0]) {
          finVals.add(v0);
          if (f.lin) { const num = v - f.c[0]; if (num % f.c[1] === 0n) cands.add(num / f.c[1]); } // a y - b = v, with c = [-b, a]
          else { let c = f.c.slice(); c[0] -= v; while (c.length > 1 && c[0] === 0n) { cands.add(0n); c = c.slice(1); } // integer roots of f_j = v: 0, or a divisor of the constant term
            if (c.length > 1) { const ds = divisors(c[0]); if (!ds) return null; for (const q of ds) for (const r of [q, -q]) if (uEval(c, r) === 0n) cands.add(r); } }
        } }
    } else {
      allFinite = false;
      // a linear factor f_i = a1 y - b1 and a factor f_j of degree d with a1^d f_j = h_d f_i^d + h_0 (always so for d = 1)
      let best = null;
      for (let i = 0; i < m; i++) { if (!fac[i].lin) continue; const [nb1, a1] = fac[i].c, b1 = -nb1;
        for (let j = 0; j < m; j++) { if (j === i || (fac[j].lin && j < i)) continue; const fj = fac[j].c, d = fj.length - 1;
          // H(t) = a1^d f_j((t + b1) / a1) = sum_k fj[k] a1^(d-k) (t + b1)^k, by Horner
          let H = [0n]; for (let k = d; k >= 0; k--) { const nx = new Array(H.length + 1).fill(0n); H.forEach((h, q) => { nx[q + 1] += h; nx[q] += h * b1; }); H = nx; H[0] += fj[k] * a1 ** BigInt(d - k); }
          H = uTrim(H); if (H.length !== d + 1 || H[0] === 0n || H.slice(1, d).some(h => h !== 0n)) continue;
          const cost = (free[i].length === 1 && free[j].length === 1 ? 0 : 100) + free[i].length + free[j].length + d + count(bnd[i]) * count(bnd[j]) / 1000;
          if (!best || cost < best.cost) best = { i, j, cost, d, hd: H[d], h0: H[0], a1, b1 }; } }
      if (!best) return null;
      const { i, j, d, hd, h0, a1, b1 } = best; const key = i + ',' + j + ':' + bnd[i].join(',') + ':' + bnd[j].join(',');
      if (!seenPair.has(key)) { seenPair.add(key); nPair++;
        if (count(bnd[i]) * count(bnd[j]) > 4000) return null;
        // f_i = c1 U1, f_j = c2 U2: hd c1^d U1^d - a1^d c2 U2 + h0 = 0, and U1^d is again a product of powers of the primes of U1
        for (const w1 of values(i, bnd[i])) for (const w2 of values(j, bnd[j])) for (const s1 of [1n, -1n]) for (const s2 of [1n, -1n]) {
          const c1 = s1 * w1, c2 = s2 * w2;
          const sols = copTwoUnit(hd * c1 ** BigInt(d), free[i], -(a1 ** BigInt(d)) * c2, free[j], h0, ctx); if (!sols) return null;
          for (const [V1] of sols) { const U1 = d === 1 ? V1 : exactRoot(V1, d); if (U1 === null) continue; const num = c1 * U1 + b1; if (num % a1 === 0n) cands.add(num / a1); }
        } }
    }
    let t = 0; while (t < S.length && ++owner[t] === m) owner[t++] = 0;
    if (t === S.length) break;
  }
  return { fac, cont, Kp, vmax, res, cands: [...cands].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), allFinite, nCases, nPair, finVals: [...finVals].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0)), leaves: ctx.leaves, lehmer: ctx.lehmer };
}
function copShape(X) { // F(x) + c (primes to exponent variables) = 0 with one polynomial variable x: { xi, T, S, F } or null
  if (X.hasFact) return null;
  const Q = []; X.ev.forEach((e, i) => { if (!e) Q.push(i); }); if (Q.length !== 1) return null; const xi = Q[0];
  const Te = X.terms.filter(t => t.f.length); if (Te.length !== 1) return null; const T = Te[0];
  if (T.p.some(Boolean) || T.f.some(f => f.v !== undefined || f.fact || f.b === undefined)) return null;
  const S = [...new Set(T.f.filter(f => f.b >= 2n).map(f => f.b.toString()))].map(BigInt).sort((a, b) => (a < b ? -1 : 1));
  if (!S.length || S.length > 6 || S.some(p => !isProbablePrime(p))) return null;
  for (let i = 0; i < X.vars.length; i++) if (X.ev[i] && !T.f.some(f => f.n === i && f.b >= 2n)) return null;
  const F = [];
  for (const t of X.terms) { if (t === T) continue; if (t.p.some((e, i) => e && i !== xi)) return null; const d = t.p[xi]; if (d > 12) return null; while (F.length <= d) F.push(0n); F[d] += t.c; }
  const Ft = uTrim(F); if (Ft.length < 2) return null;
  return { xi, T, S, F: Ft };
}
function xCoprime(X, opts = {}) {
  const sh = copShape(X); if (!sh) return null; const { xi, T, S, F: Ft } = sh; const d = Ft.length - 1;
  const deadline = Date.now() + (opts.timeMs || 2500);
  const askedQ = X.domainAsked === 'Q' && !X.constraints.primitive;
  const L = babs(Ft[d]); const scaled = askedQ && L > 1n;
  // F(x) + T.c U = 0. Over Q with L > 1: y = L x, G(y) = L^(d-1) F(y / L), G(y) + L^(d-1) T.c U = 0
  const G = scaled ? Ft.map((c, k) => k === d ? c / L : c * L ** BigInt(d - 1 - k)) : Ft;
  const K = scaled ? T.c * L ** BigInt(d - 1) : T.c;
  let core = null; try { core = copCore(G, K, S, deadline); } catch (e) { core = null; }
  if (!core) return null;
  // put each candidate back: -K prod b^(m n) = G(y), exponents bounded by the valuations of G(y)
  const E = []; X.ev.forEach((e, i) => { if (e) E.push(i); });
  const solutions = [], qExtra = []; const c = X.constraints;
  for (const y of core.cands) {
    const V = uEval(G, y); if (V === 0n) continue;
    const hi = E.map(i => { let b = Infinity; for (const f of T.f) if (f.n === i && f.b >= 2n) b = Math.min(b, Math.floor((copVal(V, f.b) - copVal(K, f.b)) / f.m)); return b; });
    if (hi.some(h => h < 0)) continue;
    if (hi.reduce((a, h) => a * (h + 1), 1) > 50000) return null;
    const ex = new Array(E.length).fill(0);
    for (;;) {
      let val = -K; for (const f of T.f) val *= f.b ** BigInt(f.m * ex[E.indexOf(f.n)]);
      if (val === V) {
        const v = new Array(X.vars.length).fill(0n); E.forEach((i, t) => { v[i] = BigInt(ex[t]); });
        if (!scaled || y % L === 0n) { v[xi] = scaled ? y / L : y; if (xVerify(X, v).ok) solutions.push(v.map(String)); }
        else { const xr = R(y, L);
          const ok = !checkConstraints({ constraints: c, domain: 'Q' }, v.map((q, i) => i === xi ? xr : R(q))).length; // the exact checker, on the whole rational tuple (Dot, 2026-12-11: Distinct was skipped here)
          if (ok) { const out = v.map(String); out[xi] = rstr(xr); qExtra.push(out); } }
      }
      let t = 0; while (t < E.length && ++ex[t] > hi[t]) ex[t++] = 0;
      if (t === E.length) break;
    }
  }
  const out = { done: true, x: xi, S: S.map(String), L: L.toString(), scaled, askedQ, lehmer: core.lehmer, allFinite: core.allFinite, cands: core.cands.map(String), solutions, qExtra,
    factors: core.fac.map(f => ({ c: f.c.map(String), k: f.k })), leaves: core.leaves.map(l => ({ c1: String(l.c1), S1: l.S1.map(String), c2: String(l.c2), S2: l.S2.map(String), c0: String(l.c0), how: l.how, sols: l.sols.map(s => s.map(String)) })) };
  out.text = copText(X, out, core, G, K);
  if (askedQ) out.qNote = copQNote(X, out);
  return out;
}
function copText(X, o, core, G, K) {
  const v = o.scaled ? (X.vars.includes('y') ? 'Y' : 'y') : varTex(X.vars[o.x]), x = varTex(X.vars[o.x]);
  const ft = f => f.lin && f.c[0] === 0n && f.c[1] === 1n ? v : copPolyTex(f.c, v);
  const fp = f => { const t = ft(f); return (t === v ? t : `(${t})`) + (f.k > 1 ? `^{${f.k}}` : ''); };
  const S = o.S, m = core.fac.length; const andList = a => a.length < 2 ? a.join('') : a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1]; const primesTex = andList(S.map(p => `$${p}$`));
  const prod = m === 1 && core.fac[0].k === 1 ? (core.cont > 1n ? `${core.cont}\\,(${ft(core.fac[0])})` : ft(core.fac[0])) : (core.cont > 1n ? core.cont + '\\,' : '') + core.fac.map(fp).join('');
  const pw = S.length === 1 ? `a power of $${S[0]}$` : `a product of powers of ${primesTex}`;
  const parts = [];
  if (o.scaled) parts.push(`A rational $${x}$ that makes the polynomial side an integer has a denominator dividing its leading coefficient $${o.L}$, so $${v} = ${o.L}${x}$ is an integer; multiplying the equation by $${o.L}^{${G.length - 2}}$ turns it into an equation in $${v}$ with integer coefficients.`.replace(/\^\{1\}/, ''));
  parts.push(`The polynomial side ${m > 1 || core.fac[0].k > 1 || core.cont > 1n ? 'factors as' : 'is'} $${prod}$, and the other side is $\\pm$ ${core.Kp > 1n || babs(K) > 1n ? `$${babs(K)}$ times ` : ''}${pw}. So ${m > 1 ? 'each factor' : 'it'} is $\\pm$ ${core.Kp > 1n ? `a divisor of $${core.Kp}$ times ` : ''}${pw}.`);
  if (m > 1) {
    const pairs = []; for (let i = 0; i < m; i++) for (let j = i + 1; j < m; j++) pairs.push(`$\\gcd(${ft(core.fac[i])},\\ ${ft(core.fac[j])})$ divides $${core.res[i][j]}$`);
    parts.push(`A common divisor of two factors divides their resultant: ${pairs.length > 6 ? pairs.slice(0, 6).join(', ') + ', and so on' : andList(pairs)}.`);
  }
  const never = []; core.fac.forEach((f, j) => S.forEach((p, t) => { const k = core.vmax[j][t]; if (k !== Infinity) never.push(`$${ft(f)}$ is never divisible by $${k ? `${p}^{${k + 1}}` : p}$`); }));
  if (never.length) parts.push(`Also, ${andList(never.slice(0, 8))}${never.length > 8 ? ', and so on' : ''} (${never.length > 1 ? 'they have' : 'it has'} no root modulo that number).`.replace(/\^\{1\}/g, ''));
  if (m > 1) parts.push(S.length === 1 ? `So only one factor can contain a high power of $${S[0]}$; in the others its exponent is bounded by the numbers above.` : `So each prime can occur to a high power in only one factor (the one where its exponent is largest); in the others its exponent is bounded by the numbers above.`);
  const fv = core.finVals; const fvTex = fv.length && fv.length <= 12 ? ` ($\\pm ${fv.join(', \\pm ')}$)` : '';
  const letters = ['i', 'j', 'k', 'l', 'r', 's', 't', 'u', 'w', 'h'].filter(q => !X.vars.includes(q)); const lt = new Map(); S.forEach((p, t) => lt.set(p, letters[t] || 'e_{' + (t + 1) + '}'));
  const side = (cf, Sx, first) => { const a = BigInt(cf), u = babs(a); const body = Sx.map(p => `${p}^{${lt.get(p)}}`).join(' \\cdot '); return (a < 0n ? (first ? '-' : ' - ') : (first ? '' : ' + ')) + (u === 1n ? '' : u + ' \\cdot ') + body; };
  const leafTex = l => { const eq = `${side(l.c1, l.S1, true)}${side(l.c2, l.S2, false)} = ${-BigInt(l.c0)}`;
    const ex = s => '(' + [...l.S1.map(p => copVal(BigInt(s[0]), BigInt(p))), ...l.S2.map(p => copVal(BigInt(s[1]), BigInt(p)))].join(', ') + ')';
    const names = '(' + [...l.S1, ...l.S2].map(p => lt.get(p)).join(', ') + ')';
    const how = l.how === 'sieve' ? 'by a modular sieve' : l.how === 'lehmer' ? "by Størmer's method with Lehmer's bound" : l.how === 'signs' ? 'by signs' : 'by size';
    return `$${eq}$: ${l.sols.length ? `$${names} = ${l.sols.slice(0, 8).map(ex).join(', ')}${l.sols.length > 8 ? ', \\dots' : ''}$` : 'no solution'} (${how})`; };
  if (core.allFinite) parts.push(m === 1 ? `So it takes one of finitely many values${fvTex}.` : `${S.length === 1 ? 'Whichever factor that is' : 'Whichever factors those are'}, another factor is left without a prime of its own${m > S.length && S.length > 1 ? ` (there are ${m} factors and only ${S.length} primes)` : ''}, so it takes one of finitely many values${fvTex}.`);
  else {
    const shown = o.leaves.filter(l => l.how !== 'signs'); const withSol = shown.filter(l => l.sols.length), without = shown.filter(l => !l.sols.length);
    const list = [...withSol, ...without].slice(0, 6);
    parts.push(`${fv.length ? `If some factor is left without a prime of its own, it takes one of finitely many values${fvTex}. Otherwise` : 'Then'} every factor is a bounded number times powers of its own primes. Eliminating $${v}$ between two of the factors then gives an equation between two such products with a fixed difference, and each of these has finitely many solutions, all found: ${list.map(leafTex).join('; ')}${shown.length > list.length ? `; and ${shown.length - list.length} more of the same kind, ${withSol.length > 6 ? 'treated the same way' : 'none with a solution'}` : ''}.`);
  }
  const cs = o.cands; const n = o.solutions.length + o.qExtra.length;
  parts.push(`That leaves ${cs.length ? `$${v} \\in \\{${cs.length > 40 ? cs.slice(0, 40).join(', ') + ', \\dots' : cs.join(', ')}\\}$` : `no value of $${v}$ at all`}${cs.length ? `. Each candidate was put back into the equation and the exponents solved exactly: ${n ? (n === 1 ? 'one works' : n + ' solutions come out') : 'none works'}${Object.values(X.constraints).some(Boolean) ? ' under the constraints' : ''}` : ''}.`);
  return parts.join(' ');
}
function copQNote(X, o) {
  const x = varTex(X.vars[o.x]);
  if (o.L === '1') return `Over $\\mathbb{Q}$ the answer is the same: the polynomial side has integer coefficients and leading coefficient $\\pm 1$, and the other side is an integer (the exponents are nonnegative integers), so a rational $${x}$ that solves the equation is an integer (rational root theorem).`;
  const names = '(' + X.vars.map(varTex).join(', ') + ')';
  const ex = o.qExtra.map(s => '$(' + s.map(q => { const mm = /^(-?)(\d+)\/(\d+)$/.exec(q); return mm ? `${mm[1]}\\tfrac{${mm[2]}}{${mm[3]}}` : q; }).join(', ') + ')$');
  return `Over $\\mathbb{Q}$ (the exponents stay nonnegative integers): a rational $${x}$ that solves the equation has a denominator dividing the leading coefficient $${o.L}$, and the proof was run for the integer $${o.L}${x}$. ` + (ex.length ? `Besides the integer solutions there ${ex.length === 1 ? 'is one rational solution that is not an integer' : 'are ' + ex.length + ' rational solutions that are not integers'}, $${names} = $ ${ex.join(', ')}.` : 'Every rational solution turns out to be an integer.');
}
function xLogExact(q, B) { if (q < 1n) return -1; let k = 0; while (q % B === 0n) { q /= B; k++; } return q === 1n ? k : -1; }
function xPillai(X, opts = {}) {
  const sh = xPillaiShape(X); if (!sh) return null;
  const deadline = Date.now() + (opts.timeMs || 4000);
  const { i, j, c1, A, c2, B, c0 } = sh;
  if (bgcd(A, B) !== 1n) return { shape: sh, fail: 'the bases share a factor' };
  const lo = X.constraints.positive ? 1 : 0;
  const sols = [];
  const pushSol = (x, y) => { const v = new Array(X.vars.length).fill(0n); v[i] = BigInt(x); v[j] = BigInt(y); if (xVerify(X, v).ok) sols.push(v.map(String)); };
  const yFor = x => { const val = -(c0 + c1 * A ** BigInt(x)); if (val % c2 !== 0n) return -1; return xLogExact(val / c2, B); };
  const xFor = y => { const val = -(c0 + c2 * B ** BigInt(y)); if (val % c1 !== 0n) return -1; return xLogExact(val / c1, A); };
  // every term the same sign: none; c1, c2 the same sign: bounded
  const sg = v => v < 0n ? -1 : 1;
  if (sg(c1) === sg(c2) && sg(c2) === sg(c0)) return { shape: sh, done: true, how: 'signs', sols: [] };
  if (sg(c1) === sg(c2)) {
    let x = 0; while (babs(c1) * A ** BigInt(x) <= babs(c0)) { const y = yFor(x); if (y >= 0) pushSol(x, y); x++; }
    return { shape: sh, done: true, how: 'bounded', xmax: x - 1, sols };
  }
  // unbounded case: try x large (modulo A^N), then y large (modulo B^N)
  const P = smallPrimes(opts.pmax || 60000).filter(p => p > 2 || true);
  const roles = [{ big: i, a: A, ca: c1, b: B, cb: c2, other: j, solveOther: yFor, isX: true }, { big: j, a: B, ca: c2, b: A, cb: c1, other: i, solveOther: xFor, isX: false }];
  let best = null;
  for (const R0 of roles) {
    // smallest N beyond every small solution
    for (let N = 1; N <= 64; N++) {
      if (Date.now() > deadline) break;
      const M = R0.a ** BigInt(N);
      if (M > 1n << 120n) break;
      const T = ordModBig(((R0.b % M) + M) % M, M); if (T > 3000000n) break;
      const Tn = Number(T);
      // allowed classes of the other exponent modulo T
      const cls = []; let pw = 1n % M; const target = ((-c0) % M + M) % M; const cbm = ((R0.cb % M) + M) % M;
      for (let r = 0; r < Tn; r++) { if ((cbm * pw) % M === target) cls.push(r); pw = pw * R0.b % M; if (cls.length > 64) break; }
      if (cls.length > 64) continue;
      const used = [];
      const live = new Map(cls.map(r => [r, { U: 1, S: [0] }]));
      const elim = new Map();
      if (cls.length) {
        for (const l of P) {
          if (!live.size || Date.now() > deadline) break;
          const L = BigInt(l); if (R0.a % L === 0n || R0.b % L === 0n) continue;
          const fl = smallFactors(l - 1);
          const tl = ordModSmall(Number(R0.b % L), l, fl); if (Tn % tl) continue;
          const ul = ordModSmall(Number(R0.a % L), l, fl);
          const ca = Number(((R0.ca % L) + L) % L), cb = Number(((R0.cb % L) + L) % L), cc = Number((((-c0) % L) + L) % L);
          // discrete-log table of a modulo l
          const dl = new Map(); let q = 1; for (let e = 0; e < ul; e++) { if (!dl.has(q)) dl.set(q, e); q = q * Number(R0.a % L) % l; }
          let usedHere = false;
          for (const [r, st] of [...live]) {
            const rhs = ((cc - cb * nModpow(Number(R0.b % L), r % tl, l)) % l + l) % l;
            let S;
            if (ca === 0) S = rhs === 0 ? null : [];
            else { const t = rhs * nModpow(ca, l - 2, l) % l; S = dl.has(t) ? [dl.get(t)] : []; }
            if (S === null) continue;
            const U2 = Number(blcm(BigInt(st.U), BigInt(ul)));
            if (U2 > 200000 && S.length) continue;
            const nx = [];
            if (S.length) for (const a0 of st.S) for (let z = a0; z < U2; z += st.U) if (z % ul === S[0]) nx.push(z);
            usedHere = true;
            if (!nx.length) { live.delete(r); elim.set(r, l); } else live.set(r, { U: U2, S: nx });
          }
          if (usedHere) used.push({ l, tl, ul });
        }
      }
      if (!live.size) {
        // the big exponent is < N: enumerate it
        const s2 = [];
        for (let e = 0; e < N; e++) { const o = R0.solveOther(e); if (o >= 0) { const v = new Array(X.vars.length).fill(0n); v[R0.big] = BigInt(e); v[R0.other] = BigInt(o); if (xVerify(X, v).ok) s2.push(v.map(String)); } }
        best = { shape: sh, done: true, how: 'sieve', N, M: M.toString(), T: Tn, cls, big: R0.big, other: R0.other, a: R0.a.toString(), b: R0.b.toString(), primes: used.filter(u => [...elim.values()].includes(u.l)).slice(0, 12), elim: [...elim].map(([r, l]) => [r, l]), sols: s2 };
        break;
      }
    }
    if (best) break;
  }
  if (best) return best;
  return { shape: sh, done: false };
}
/* y^2 = c A^n + d and y^3 = c A^n + d (Ramanujan–Nagell type): n mod 3 (resp. mod 2) turns each case into a
   Mordell curve Y^2 = X^3 + k; the Analyzer's Mordell table (proven integral points) then gives every solution. */
// x^2 + D = y^(n + c), 2 <= D <= 100, n >= 0 an exponent variable, c >= 2: every solution with exponent >= 3 is in the table of
// Bugeaud–Mignotte–Siksek (2006, Theorem 1; |x|, |y|, exponent); exponent 2 is (y - x)(y + x) = D.
const LN_TABLE = (() => { const m = new Map(); for (const part of '2:5.3.3;4:2.2.3,11.5.3;7:1.2.3,181.32.3,3.2.4,5.2.5,181.8.5,11.2.7,181.2.15;8:0.2.3;11:4.3.3,58.15.3;12:2.2.4;13:70.17.3;15:7.4.3,1.2.4,7.2.6;16:0.2.4,4.2.5;17:8.3.4;18:3.3.3,15.3.5;19:18.7.3,22434.55.5;20:14.6.3;23:2.3.3,3.2.5,45.2.11;25:10.5.3;26:1.3.3,207.35.3;27:0.3.3;28:6.4.3,22.8.3,225.37.3,2.2.5,6.2.6,10.2.7,22.2.9,362.2.17;31:15.4.4,1.2.5,15.2.8;32:7.3.4,0.2.5,88.6.5;35:36.11.3;39:5.4.3,31.10.3,103.22.3,5.2.6;40:52.14.3;44:9.5.3;45:96.21.3,6.3.4;47:13.6.3,41.12.3,500.63.3,14.3.5,9.2.7;48:4.4.3,148.28.3,4.2.6;49:524.65.3,24.5.4;53:26.9.3,156.29.3,26.3.6;54:17.7.3;55:3.4.3,419.56.3,3.2.6;56:76.18.3,5.3.4;60:2.4.3,1586.136.3,14.4.4,50354.76.5,2.2.6,14.2.8;61:8.5.3;63:1.4.3,13537.568.3,31.4.5,1.2.6,31.2.10;64:0.4.3,0.2.6,8.2.7;65:4.3.4;67:110.23.3;71:21.8.3,35.6.4,46.3.7,21.2.9;72:12.6.3,3.3.4;74:985.99.3,13.3.5;76:7.5.3,1015.101.3;77:2.3.4;79:89.20.3,7.2.7;80:1.3.4;81:46.13.3,0.3.4;83:140.27.3;87:16.7.3,13.4.4,13.2.8;89:6.5.3;92:6.2.7,90.2.13;95:11.6.3,529.6.7;96:23.5.4;97:48.7.4;99:12.3.5;100:5.5.3,30.10.3,198.34.3,55.5.5'.split(';')) { const [d, rs] = part.split(':'); m.set(BigInt(d), rs.split(',').map(r => r.split('.').map(BigInt))); } return m; })();
/* one exponent variable and nothing else: f(n) = sum_j c_j n^k_j (-1)^(e_j n) beta_j^n. In each parity class of n the
   largest beta with a nonzero polynomial coefficient dominates from an explicit N on, so every solution has n < N. */
/* known exponential equations, matched by value: X agrees with a constant multiple of the catalog expression at sample
   points, for some ordering of the variables (so renaming, swapping sides and scaling are recognized). */
/* known exponential equations, matched exactly: the normalized terms of X equal a constant multiple of the catalog
   equation's terms under some renaming of the variables (so renaming, swapping sides and scaling are recognized, and
   nothing else: an extra term, even one that vanishes at many points, breaks the match). Soundness report from Dot,
   2026-12-09: the first version compared values at sample points, and an added multiple of (n-1)(n-4)(n-5)(n-6) fooled it. */
const X_KNOWN = [
  { id: 'imo1990', eq: '2^n + 1 = n^2*y', vars: ['n', 'y'], sols: [['1', '3'], ['3', '1']],
    ref: 'imo1990', relies: 'IMO 1990 Problem 3: $n^2 \\mid 2^n + 1$ only for $n = 1, 3$',
    text: v => `This is $${v[0]}^2 \\mid 2^{${v[0]}} + 1$ with quotient $${v[1]}$. By IMO 1990 Problem 3 the only such $${v[0]} \\ge 1$ are $1$ and $3$ (the least prime $p$ dividing $${v[0]}$ has $2^{2${v[0]}} \\equiv 1 \\pmod p$, so the order of $2$ divides $\\gcd(2${v[0]}, p - 1) = 2$ and $p = 3$; lifting the exponent then gives $v_3(2^{${v[0]}} + 1) = 1 + v_3(${v[0]}) \\ge 2 v_3(${v[0]})$, so $3 \\| ${v[0]}$; the harder half of the solution rules out any further prime factor), and $${v[0]} = 0$ fails.` },
];
let X_KNOWN_P = null;
function xTermKey(t, map) { // canonical key of a term's monomial part, variables renamed by map (X index -> catalog index)
  const n = t.p.length; const p = new Array(n).fill(0); t.p.forEach((e, i) => { if (e) p[map[i]] = e; });
  const num = new Map(), other = [];
  for (const f of t.f) {
    if (f.fact) { other.push(`!${map[f.n]}^${f.m}`); continue; }
    if (f.v !== undefined) { other.push(`v${map[f.v]}^${map[f.n]}*${f.m}`); continue; }
    const k = map[f.n]; num.set(k, (num.get(k) || 1n) * f.b ** BigInt(f.m)); }
  const nums = [...num.entries()].filter(([, b]) => b !== 1n).sort((a, b) => a[0] - b[0]).map(([k, b]) => `${b}^${k}`);
  return p.join('.') + '|' + nums.join('*') + '|' + other.sort().join('*');
}
function xTermMap(terms, map) { const M = new Map(); for (const t of terms) { const k = xTermKey(t, map); M.set(k, (M.get(k) || 0n) + t.c); } for (const [k, c] of M) if (!c) M.delete(k); return M; }
function xPermsOf(n) { if (n === 1) return [[0]]; const out = []; for (const q of xPermsOf(n - 1)) for (let i = 0; i <= q.length; i++) { const r = q.slice(); r.splice(i, 0, n - 1); out.push(r); } return out; }
function xKnown(X) {
  if (X.vars.length > 4) return null;
  if (!X_KNOWN_P) X_KNOWN_P = X_KNOWN.map(K => { const P = buildProblem([K.eq]); return { K, KX: P && P.expo }; });
  for (const { K, KX } of X_KNOWN_P) { if (!KX || KX.vars.length !== X.vars.length) continue;
    const n = X.vars.length; const want = xTermMap(KX.terms, [...Array(n).keys()]);
    for (const pm of xPermsOf(n)) { // X variable i plays catalog variable pm[i]
      if (X.ev.some((e, i) => !!e !== !!KX.ev[pm[i]]) || (X.fv || []).some((e, i) => !!e !== !!(KX.fv || [])[pm[i]])) continue;
      const got = xTermMap(X.terms, pm); if (got.size !== want.size) continue;
      let lam = null, ok = true;
      for (const [k, c] of got) { const w = want.get(k); if (w === undefined) { ok = false; break; } const r = R(c, w); if (!lam) lam = r; else if (r.n !== lam.n || r.d !== lam.d) { ok = false; break; } }
      if (!ok || !lam) continue;
      const inv = new Array(n); pm.forEach((ci, xi) => { inv[ci] = xi; }); // catalog index -> X index
      const kIdx = K.vars.map(v => KX.vars.indexOf(v)); // K.vars order -> catalog index
      const solutions = K.sols.map(sv => { const xv = new Array(n); kIdx.forEach((ci, q) => { xv[inv[ci]] = sv[q]; }); return xv; }).filter(xv => xVerify(X, xv).ok);
      return { id: K.id, perm: kIdx.map(ci => inv[ci]), ref: K.ref, relies: K.relies, solutions, text: K.text(kIdx.map(ci => varTex(X.vars[inv[ci]]))) }; } }
  return null;
}
function xOneVar(X) {
  if (X.vars.length !== 1 || !X.ev[0]) return null;
  if (X.terms.some(t => t.f.some(f => f.v !== undefined || f.fact))) return null;
  const neg = X.terms.some(t => t.f.some(f => f.b < 0n && f.m % 2));
  const classes = [];
  for (const r of neg ? [0, 1] : [null]) {
    const by = new Map(); // beta -> poly coefficients in n (index = power)
    for (const t of X.terms) {
      let beta = 1n, sg = 1n;
      for (const f of t.f) { const ab = f.b < 0n ? -f.b : f.b; beta *= ab ** BigInt(f.m); if (f.b < 0n && f.m % 2 && r === 1) sg = -sg; }
      const k = t.p[0] || 0; const P = by.get(beta) || []; while (P.length <= k) P.push(0n); P[k] += sg * t.c; by.set(beta, P);
    }
    for (const [b, P] of by) { while (P.length && P[P.length - 1] === 0n) P.pop(); if (!P.length) by.delete(b); }
    const bs = [...by.keys()].sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
    if (!bs.length) return null; // identically zero on a class: every n there solves it (not this method)
    const top = bs[0], Pt = by.get(top);
    if (top === 0n) return null;
    // n0: beyond it the top polynomial has no root and |Pt(n)| >= 1 (an integer)
    let n0 = 1n; { const cb = Pt.slice(0, -1).reduce((a, c) => a + (c < 0n ? -c : c), 0n); const lc = Pt[Pt.length - 1]; n0 = cb / (lc < 0n ? -lc : lc) + 2n; }
    let N = n0, why = '';
    if (bs.length > 1) {
      const b2 = bs[1]; let C = 0n, K = 0;
      for (const b of bs.slice(1)) by.get(b).forEach((c, k) => { C += c < 0n ? -c : c; if (c && k > K) K = k; });
      // for n >= N: C n^K b2^n < top^n, and n^K (b2/top)^n decreases once n > K / ln(top/b2)
      const mono = Math.ceil(K / Math.log(Number(top) / Number(b2))) + 1;
      if (BigInt(mono) > N) N = BigInt(mono);
      let guard = 0; while (!(C * N ** BigInt(K) * b2 ** N < top ** N)) { N++; if (++guard > 5000) return null; }
      why = { C: String(C), K, b2: String(b2) };
    } else if (top === 1n) { /* a polynomial in n: n0 bounds its roots */ }
    classes.push({ r, top: String(top), N: Number(N), Pt: Pt.map(String), why });
  }
  const Nmax = Math.max(...classes.map(c => c.N)); if (Nmax > 5000) return null;
  const sols = []; const lo = X.constraints.positive ? 1 : 0;
  for (let n = lo; n < Nmax; n++) { const v = [BigInt(n)]; if (xVerify(X, v).ok) sols.push([String(n)]); }
  return { classes, N: Nmax, solutions: sols };
}
/* x_i = L*m + r: the same equation in m (same variable slot). Exponent bases b become b^L times a constant b^r;
   polynomial powers of x_i expand. Returns null for variable bases raised to x_i. Constraints are dropped (a check on the
   result covers every m >= 0, a superset). */
function xSubstClass(X, i, L, r) {
  const Lb = BigInt(L), rb = BigInt(r); const out = new Map();
  const binom = (n, k) => { let b = 1n; for (let j = 0; j < k; j++) b = b * BigInt(n - j) / BigInt(j + 1); return b; };
  for (const t of X.terms) {
    if (t.f.some(f => f.n === i && (f.v !== undefined || f.fact))) return null;
    let c = t.c; const f2 = [];
    for (const f of t.f) {
      if (f.n !== i) { f2.push(Object.assign({}, f)); continue; }
      c *= f.b ** (BigInt(f.m) * rb); const nb = f.b ** Lb; if (nb !== 1n) f2.push({ b: nb, n: i, m: f.m });
    }
    const k = t.p[i] || 0;
    for (let j = 0; j <= k; j++) { // (L m + r)^k = sum binom(k, j) L^j r^(k-j) m^j
      const cj = c * binom(k, j) * Lb ** BigInt(j) * rb ** BigInt(k - j); if (!cj) continue;
      const p = t.p.slice(); p[i] = j; const key = p.join(',') + '|' + f2.map(f => (f.b !== undefined ? f.b : 'v' + f.v) + '^' + f.n + '^' + f.m).sort().join('*');
      const o = out.get(key); if (o) o.c += cj; else out.set(key, { c: cj, p, f: f2.map(f => Object.assign({}, f)) });
    }
  }
  const terms = [...out.values()].filter(t => t.c !== 0n);
  return Object.assign({}, X, { terms, constraints: { positive: false, nonneg: false, nonzero: false, primitive: false, distinct: false } });
}
/* is the class x_i = r (mod L) impossible modulo some m? */
function xClassLocal(X, i, L, r, timeMs) {
  const X2 = xSubstClass(X, i, L, r); if (!X2) return null;
  if (!X2.terms.length) return null;
  const lc = xLocal(X2, { timeMs: timeMs || 600 });
  return lc.obstruction ? { L, r, m: lc.obstruction.m } : null;
}
/* y^2 = G(x) with one exponent variable x (and powers of x): for x = 2m + r where the top term c*b^x has c*b^r = s^2,
   (y - s b^m)(y + s b^m) = R(m) bounds m once s b^m outgrows R; the other class is closed by a congruence. */
function xSquareSplit(X, opts = {}) {
  const deadline = Date.now() + (opts.timeMs || 2000);
  if (X.vars.length !== 2) return null;
  const xi = X.ev.findIndex(Boolean); if (xi < 0 || X.ev.filter(Boolean).length !== 1) return null; const yi = 1 - xi;
  if (X.fv && X.fv.some(Boolean)) return null;
  const ty = X.terms.filter(t => t.p[yi]); if (ty.length !== 1 || ty[0].p[yi] !== 2 || ty[0].f.length || ty[0].p[xi]) return null;
  const sy = ty[0].c; if (sy !== 1n && sy !== -1n) return null;
  if (X.terms.some(t => t.f.some(f => f.v !== undefined || f.n !== xi))) return null;
  const G = X.terms.filter(t => t !== ty[0]).map(t => ({ c: -sy * t.c, k: t.p[xi] || 0, beta: t.f.reduce((a, f) => a * f.b ** BigInt(f.m), 1n), neg: t.f.some(f => f.b < 0n) }));
  if (G.some(g => g.neg || g.beta < 1n)) return null;
  const top = G.reduce((a, g) => g.beta > a ? g.beta : a, 1n); if (top < 2n) return null;
  const topT = G.filter(g => g.beta === top); if (topT.length !== 1 || topT[0].k) return null;
  const c0 = topT[0].c; if (c0 <= 0n) return null;
  const lo = X.constraints.positive ? 1 : 0;
  const classes = [], sols = [];
  const Gval = x => G.reduce((a, g) => a + g.c * BigInt(x) ** BigInt(g.k) * g.beta ** BigInt(x), 0n);
  const addX = x => { const v = Gval(x); if (v < 0n) return; const y = isqrt(v); if (y * y !== v) return; for (const yy of y ? [y, -y] : [y]) { const w = []; w[xi] = BigInt(x); w[yi] = yy; if (xVerify(X, w).ok && !sols.some(u => u[xi] === String(x) && u[yi] === String(yy))) sols.push(w.map(String)); } };
  for (const r of [0, 1]) {
    if (Date.now() > deadline) return null;
    const cr = c0 * top ** BigInt(r), sq = isqrt(cr);
    if (sq * sq === cr) { // (y - s b^m)(y + s b^m) = R(m), b = top
      // R(m) = sum of the other terms at x = 2m + r: bases beta^2 < top needed so that s*top^m dominates
      const others = G.filter(g => g !== topT[0]);
      if (others.some(g => g.beta * g.beta >= top)) return null;
      // |R(m)| <= C (2m + r)^K a^m for m >= 1, a = largest beta^2
      let C = 0n, K = 0, a = 1n; for (const g of others) { C += (g.c < 0n ? -g.c : g.c) * g.beta ** BigInt(r); if (g.k > K) K = g.k; if (g.beta * g.beta > a) a = g.beta * g.beta; }
      const ratio = Number(top) / Number(a);
      let M = Math.max(1, Math.ceil(K / Math.log(ratio)) + 1), guard = 0;
      while (!(sq * top ** BigInt(M) > C * BigInt(2 * M + r) ** BigInt(K) * a ** BigInt(M))) { M++; if (++guard > 3000) return null; }
      // R(m) = 0 gives y = +-s b^m: zeros of R for m >= M must be found exactly (a one-variable exponential equation)
      const Rt = others.map(g => ({ c: g.c * g.beta ** BigInt(r), p: [g.k], f: g.beta > 1n ? [{ b: g.beta * g.beta, n: 0, m: 1 }] : [] }));
      let zeros = [];
      if (!Rt.some(t => t.c)) return null; // R = 0: y = +-s b^m for every m, infinitely many
      { // in m, with the polynomial (2m + r)^k expanded
        const out = new Map(); const binom = (n, k) => { let b = 1n; for (let j = 0; j < k; j++) b = b * BigInt(n - j) / BigInt(j + 1); return b; };
        for (const t of Rt) for (let j = 0; j <= t.p[0]; j++) { const cj = t.c * binom(t.p[0], j) * 2n ** BigInt(j) * BigInt(r) ** BigInt(t.p[0] - j); if (!cj) continue; const key = j + '|' + (t.f.length ? t.f[0].b : 1); const o = out.get(key); if (o) o.c += cj; else out.set(key, { c: cj, p: [j], f: t.f }); }
        const terms = [...out.values()].filter(t => t.c);
        if (!terms.length) return null; // R vanishes identically: y = s b^m for every m
        if (terms.some(t => t.f.length)) { const z = xOneVar({ vars: ['m'], ev: [true], fv: [false], terms, constraints: { positive: false } }); if (!z) return null; zeros = z.solutions.map(q => Number(q[0])); }
        else { const c = []; for (const t of terms) c[t.p[0]] = (c[t.p[0]] || 0n) + t.c; for (let j = 0; j < c.length; j++) c[j] = c[j] || 0n; const rr = uIntRoots(c, true); if (!rr.exact) return null; zeros = rr.roots.filter(z => z >= 0n).map(Number); }
      }
      for (let m = 0; m < M; m++) if (2 * m + r >= lo) addX(2 * m + r);
      for (const z of zeros) if (2 * z + r >= lo) addX(2 * z + r);
      classes.push({ r, kind: 'square', s: String(sq), b: String(top), M, C: String(C), K, a: String(a), zeros });
    } else {
      const ob = xClassLocal(X, xi, 2, r, 800); if (!ob) return null;
      classes.push({ r, kind: 'local', m: ob.m });
    }
  }
  return { x: X.vars[xi], y: X.vars[yi], classes, solutions: sols };
}
/* A^x + e = k x y with e = +-1, k = +-1 (y free): lifting the exponent gives the family x = p^j for an odd prime p
   dividing A + 1 (e = 1) or A - 1 (e = -1): v_p(A^x + e) = v_p(A + e) + v_p(x) >= j for x = p^j (odd). */
function xLteFamily(X) {
  if (X.vars.length !== 2 || X.terms.length !== 3) return null;
  const xi = X.ev.findIndex(Boolean); if (xi < 0 || X.ev.filter(Boolean).length !== 1) return null; const yi = 1 - xi;
  const tA = X.terms.find(t => t.f.length), t0 = X.terms.find(t => !t.f.length && !t.p.some(Boolean)), tk = X.terms.find(t => !t.f.length && t.p[xi] === 1 && t.p[yi] === 1);
  if (!tA || !t0 || !tk || tA.p.some(Boolean) || tA.f.length !== 1 || tA.f[0].v !== undefined || tA.f[0].n !== xi || tA.f[0].m !== 1) return null;
  const A = tA.f[0].b; if (A < 2n) return null; const c1 = tA.c; if (c1 !== 1n && c1 !== -1n) return null;
  const e = t0.c * c1, k = -tk.c * c1; if ((e !== 1n && e !== -1n) || (k !== 1n && k !== -1n)) return null;
  const tgt = A + e; let p = null; for (let q = 3n; q <= 1000n && q <= tgt; q += 2n) if (tgt % q === 0n && isProbablePrime(q)) { p = q; break; }
  if (!p) return null;
  const sample = []; let bad = 0;
  for (let j = 0; j <= 5; j++) { const x = p ** BigInt(j); if (x > 400n) break; const num = A ** x + e; if (num % (k * x)) { bad++; continue; } const v = []; v[xi] = x; v[yi] = num / (k * x); if (xVerify(X, v).ok) sample.push(v.map(String)); else if (j >= 1) bad++; }
  if (bad || sample.length < 2) return null;
  return { A: String(A), e: String(e), k: String(k), p: String(p), x: X.vars[xi], y: X.vars[yi], sample, vpA: (() => { let c = 0, t = tgt; while (t % p === 0n) { t /= p; c++; } return c; })() };
}
/* ---- Lebesgue–Nagell by descent: x^2 + D = y^n with a fixed n >= 3, proved here ----
   Even n: (y^(n/2) - x)(y^(n/2) + x) = D, finitely many divisor pairs.
   Odd n, through an odd prime p | n with Y = y^(n/p): for squarefree D >= 2, D != 7 (mod 8), in the ring of integers O of
   K = Q(sqrt(-D)) the ideals (x + sqrt(-D)) and (x - sqrt(-D)) are coprime (Y is odd, and no prime of D divides Y), so
   (x + sqrt(-D)) = a^p for an ideal a; when p does not divide the class number h(K), a is principal, and since every unit
   is a p-th power ((D, p) != (3, 3)), x + sqrt(-D) = alpha^p with alpha in O. Comparing the coefficients of sqrt(-D):
   alpha = a + b sqrt(-D):       1   = b G(a, b),  so b = ±1 and G(a) = ±1;
   alpha = (a + b sqrt(-D))/2:   2^p = b G(a, b),  a, b odd (only when D = 3 mod 4), so b = ±1 and G(a) = ±2^p;
   with G(a) = sum_k C(p, 2k+1) (-D)^k a^(p-1-2k). Each is a polynomial equation in a, whose integer roots are found
   exactly. This is the classical method (Nagell; Cohn 1993 used it for most D <= 100). */
// the integer roots of an integer polynomial, increasing, exactly (the shared engine: p-adic lifting). Until 2026-12-13
// this was a bisection between integer critical points, which lost roots when two critical points shared a unit
// interval: it missed the root 1 of (x-1)(x-2)(x^2-2).
function polyIntRoots(c) { c = uTrim(c); return c.length < 2 ? [] : ALG.integerRoots(c); }
// class number of the quadratic field of discriminant disc < 0 (fundamental): the reduced forms (a, b, c), counted
function classNumberNeg(disc) {
  const d = Number(disc); if (!(d < 0) || d < -8e6) return null; let h = 0;
  for (let b = ((d % 2) + 2) % 2; 3 * b * b <= -d; b++) { const m = (b * b - d) / 4; if (!Number.isInteger(m)) continue;
    for (let a = Math.max(b, 1); a * a <= m; a++) if (m % a === 0) h += (b === 0 || a === b || a * a === m) ? 1 : 2; }
  return h;
}
// A x^2 + B x + C = m y^n with n >= 3 divisible by an odd prime p: the shape solved by descent in a quadratic field
// (PARI: am_qd). Completing the square gives X^2 + D = M W^p with X = (den x + off), W = y^(n/p); B^2 != 4AC.
/* Genus-1 covers (Cohen, Number Theory I, 6.4.4, 6.5.3, 6.6; app: cvRun). One equation, no denominators:
   kind 'dc': a x^3 + b y^3 + c z^3 = 0 (three unknowns), or a x^3 + b y^3 + c = 0 over Q (two unknowns, z = 1);
   kind 'fq': A x^4 + A y^4 = B z^4 (three unknowns), or A x^4 + A y^4 = B over Q, with B/A > 0;
   kind 'q4': (s z)^2 = a x^4 + b x^2 y^2 + c y^4 (three unknowns), or (s z)^2 = a x^4 + b x^2 + c over Q. */
function cvShape(P) {
  if (!P || !P.ok || P.eqs.length !== 1 || !['Z', 'Q'].includes(P.domain) || (P.exclusions && P.exclusions.length)) return null;
  const n = P.vars.length, ts = P.eqs[0].terms; if (n !== 2 && n !== 3) return null;
  const ps = ts.map(t => { const nz = []; t.e.forEach((k, i) => { if (k) nz.push(i); }); return nz.length === 1 ? { i: nz[0], k: t.e[nz[0]] } : nz.length === 0 ? { i: -1, k: 0 } : null; });
  if (ps.every(Boolean)) {
    const co = k => { const r = new Array(n).fill(0n); let c0 = 0n, ok = true; ts.forEach((t, j) => { const q = ps[j]; if (q.i < 0) c0 += t.c; else if (q.k === k) r[q.i] += t.c; else ok = false; }); return ok ? { r, c0 } : null; };
    const c3 = co(3);
    if (c3 && c3.r.every(v => v !== 0n)) {
      if (n === 3 && c3.c0 === 0n) return { kind: 'dc', n, a: c3.r[0], b: c3.r[1], c: c3.r[2] };
      if (n === 2 && c3.c0 !== 0n && P.domain === 'Q') return { kind: 'dc', n, a: c3.r[0], b: c3.r[1], c: c3.c0 };
    }
    const c4 = co(4);
    if (c4 && c4.r.every(v => v !== 0n)) {
      if (n === 2 && P.domain === 'Q' && c4.r[0] === c4.r[1] && c4.c0 !== 0n && (c4.c0 < 0n) === (c4.r[0] > 0n)) return { kind: 'fq', n, A: c4.r[0], B: -c4.c0, xi: 0, yi: 1, zi: -1 };
      if (n === 3 && c4.c0 === 0n) for (const [i, j, k] of [[0, 1, 2], [0, 2, 1], [1, 2, 0]]) if (c4.r[i] === c4.r[j] && (c4.r[k] < 0n) === (c4.r[i] > 0n)) return { kind: 'fq', n, A: c4.r[i], B: -c4.r[k], xi: i, yi: j, zi: k };
    }
  }
  const Q = evenQuarticShape(P.domain === 'Q' ? Object.assign({}, P, { domain: 'Z' }) : P);
  if (Q && (n === 3 || P.domain === 'Q') && Q.b * Q.b - 4n * Q.a * Q.c !== 0n) return Object.assign({ kind: 'q4', n }, Q);
  return null;
}
function qdShape(P) {
  if (!P || !P.ok || P.expo || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  for (const [xi, yi] of [[0, 1], [1, 0]]) {
    let A = 0n, B = 0n, C = 0n, m = 0n, n = 0, ok = true;
    for (const t of P.eqs[0].terms) { const ex = t.e[xi], ey = t.e[yi];
      if (ey === 0 && ex <= 2) { if (ex === 2) A += t.c; else if (ex === 1) B += t.c; else C += t.c; }
      else if (ex === 0 && ey >= 3 && (n === 0 || n === ey)) { n = ey; m -= t.c; }
      else { ok = false; break; } }
    if (!ok || !A || !m || n < 3) continue;
    if (A < 0n) { A = -A; B = -B; C = -C; m = -m; }
    let p = 0; for (let q = 3; q <= n && q <= 19; q += 2) if (n % q === 0) { p = q; break; }
    if (!p || B * B === 4n * A * C) continue;
    const even = B % 2n === 0n, D = even ? A * C - (B / 2n) * (B / 2n) : 4n * A * C - B * B, M = even ? A * m : 4n * A * m, den = even ? A : 2n * A, off = even ? B / 2n : B;
    const big = v => (v < 0n ? -v : v) > 10n ** 40n; if (big(D) || big(M)) return null;
    return { xi, yi, A, B, C, m, n, p, q: n / p, D, M, den, off };
  }
  return null;
}
function lnDescent(D, n) {
  D = BigInt(D); n = Number(n); if (D < 1n || n < 3 || n > 400 || D > 1000000n) return null;
  if (n % 2 === 0) { // difference of two squares
    const rows = [], sols = [];
    for (let d1 = 1n; d1 * d1 <= D; d1++) { if (D % d1) continue; const d2 = D / d1; if ((d1 + d2) % 2n) { rows.push({ d1: String(d1), d2: String(d2), why: 'parity' }); continue; }
      const Y = (d1 + d2) / 2n, x = (d2 - d1) / 2n, ys = kthRoots(Y, n / 2).filter(y => y >= 0n);
      rows.push({ d1: String(d1), d2: String(d2), Y: String(Y), x: String(x), y: ys.length ? String(ys[0]) : null });
      if (ys.length && x * x + D === ys[0] ** BigInt(n)) sols.push([x, ys[0]]); }
    return { kind: 'even', D: String(D), n, rows, sols: sols.map(s => s.map(String)) };
  }
  if (D < 2n) return null;
  const fD = factor(D, 800); if (!fD.complete || [...fD.f.values()].some(k => k > 1)) return null; // squarefree only
  if (D % 8n === 7n) return null;
  const half = D % 4n === 3n, disc = half ? -D : -4n * D, h = classNumberNeg(disc); if (!h) return null;
  const ps = []; for (let q = 3; q <= n; q += 2) if (n % q === 0 && !ps.some(r => q % r === 0)) ps.push(q);
  const p = ps.find(q => h % q !== 0 && !(D === 3n && q === 3)); if (!p) return { kind: 'blocked', D: String(D), n, h, disc: String(disc), primes: ps };
  const m = (p - 1) / 2, G = new Array(p).fill(0n); let bin = BigInt(p); // C(p, 2k+1)
  for (let k = 0; k <= m; k++) { G[p - 1 - 2 * k] = bin * (-D) ** BigInt(k); bin = bin * BigInt(p - 2 * k - 1) * BigInt(p - 2 * k - 2) / (BigInt(2 * k + 2) * BigInt(2 * k + 3)); }
  const pow = (a, b) => { let X = 1n, V = 0n; for (let i = 0; i < p; i++) [X, V] = [X * a - D * V * b, X * b + V * a]; return [X, V]; };
  const cases = [], found = new Map();
  for (const R of half ? [1n, 2n ** BigInt(p)] : [1n]) for (const rhs of [R, -R]) {
    const c = G.slice(); c[0] -= rhs; const roots = polyIntRoots(c).filter(a => R === 1n || a % 2n !== 0n), pts = [];
    for (const a of roots) { const b = rhs > 0n ? 1n : -1n, [X, V] = pow(a, b); if (V !== R || X % R) continue; const x = X / R, Y = (a * a + D) / (R === 1n ? 1n : 4n);
      if (x * x + D !== Y ** BigInt(p)) continue; pts.push({ a: String(a), b: String(b), x: String(x), Y: String(Y) }); const ax = babs(x); if (!found.has(String(ax))) found.set(String(ax), [ax, Y]); }
    cases.push({ R: String(R), rhs: String(rhs), roots: roots.map(String), pts });
  }
  const sols = [], dropped = [];
  for (const [x, Y] of found.values()) { const ys = kthRoots(Y, n / p).filter(y => y > 0n); if (ys.length && x * x + D === ys[0] ** BigInt(n)) sols.push([x, ys[0]]); else dropped.push([x, Y]); }
  sols.sort((u, v) => u[0] < v[0] ? -1 : 1);
  return { kind: 'descent', D: String(D), n, p, h, disc: String(disc), half, G: G.map(String), cases, sols: sols.map(s => s.map(String)), dropped: dropped.map(s => s.map(String)) };
}
function xLebesgueNagell(X) {
  if (X.vars.length !== 3 || X.ev.filter(Boolean).length !== 1) return null; const n = X.ev.findIndex(Boolean);
  let ty = null, tx = null, K = 0n, xi = -1, yi = -1;
  for (const t of X.terms) {
    if (t.f.length) { if (ty || t.f.length !== 1 || t.f[0].v === undefined || t.f[0].n !== n || t.f[0].m !== 1 || t.p[n]) return null; ty = t; yi = t.f[0].v; }
    else if (t.p.some(Boolean)) { if (tx) return null; tx = t; }
    else K += t.c;
  }
  if (!ty || !tx) return null; const c = ty.p[yi]; if (ty.p.some((e, i) => i !== yi && e)) return null;
  xi = tx.p.findIndex(Boolean); if (xi === yi || xi === n || tx.p[xi] !== 2 || tx.p.some((e, i) => i !== xi && e)) return null;
  const s = ty.c; if ((s !== 1n && s !== -1n) || tx.c !== -s) return null;
  const Dv = -K * s; if (Dv < 1n || Dv > 100n || c < 2) return null;
  const sols = []; const push = v => { if (xVerify(X, v).ok && !sols.some(w => w.join() === v.join())) sols.push(v); };
  const mk = (x, y, e) => { const v = [0n, 0n, 0n]; v[n] = BigInt(e - c); v[xi] = x; v[yi] = y; return v; };
  if (Dv === 1n) { // Lebesgue: x^2 + 1 = y^k with k >= 2 forces x = 0, so y^k = 1: y = 1 (any k) or y = -1 (k even)
    if (X.constraints && X.constraints.distinct) return null; // the family's members are not uniform under Distinct (n = 0, 1)
    const fam = { plus: false, minus: false };
    for (let e = c; e < c + 6; e++) { const a = mk(0n, 1n, e), b = mk(0n, -1n, e); if (xVerify(X, a).ok) { fam.plus = true; push(a); } if (e % 2 === 0 && xVerify(X, b).ok) { fam.minus = true; push(b); } }
    return { D: '1', c, n, x: xi, y: yi, lebesgue: fam, solutions: sols.map(v => v.map(String)) };
  }
  if (c === 2) for (let d1 = 1n; d1 * d1 <= Dv; d1++) { if (Dv % d1) continue; const d2 = Dv / d1; if ((d1 + d2) % 2n) continue; const y = (d1 + d2) / 2n, x = (d2 - d1) / 2n; for (const sx of [1n, -1n]) for (const sy of [1n, -1n]) push(mk(sx * x, sy * y, 2)); }
  for (const [x, y, e] of LN_TABLE.get(Dv) || []) { if (Number(e) < c) continue; for (const sx of [1n, -1n]) for (const sy of (e % 2n ? [1n] : [1n, -1n])) push(mk(sx * x, sy * y, Number(e))); }
  return { D: String(Dv), c, n, x: xi, y: yi, solutions: sols.map(v => v.map(String)) };
}
function xMordellPlan(X) {
  if (X.vars.length !== 2) return null;
  const n = X.ev.findIndex(Boolean), y = X.ev.findIndex(e => !e); if (n < 0 || y < 0 || X.ev.filter(Boolean).length !== 1) return null;
  let ty = null, te = null, d = 0n;
  for (const t of X.terms) {
    if (t.f.length) { if (te || t.p.some(Boolean) || t.f.some(f => f.v !== undefined || f.b < 0n || f.n !== n)) return null; te = t; }
    else if (t.p[y]) { if (ty || t.p[n]) return null; ty = t; }
    else if (t.p.some(Boolean)) return null; else d = t.c;
  }
  if (!ty || !te || d === 0n) return null;
  const k = ty.p[y]; if (k !== 2 && k !== 3) return null;
  const al = ty.c, c = te.c, A = te.f.reduce((a, f) => a * f.b ** BigInt(f.m), 1n);
  const cases = [];
  if (k === 2) { // (al y)^2 = -c al A^n - d al; n = 3m + r; Y = al y, X = A^m, u = -c al A^r, e = -d al: (uY)^2 = (uX)^3 + e u^2
    const e = -d * al;
    for (let r = 0; r < 3; r++) { const u = -c * al * A ** BigInt(r); cases.push({ r, u: u.toString(), K: (e * u * u).toString() }); }
  } else { // (al y)^3 = -c al^2 A^n - d al^2; n = 2m + r; Z = al y, W = A^m, u = -c al^2 A^r, e = -d al^2: (u^2 W)^2 = (uZ)^3 - e u^3
    const e = -d * al * al;
    for (let r = 0; r < 2; r++) { const u = -c * al * al * A ** BigInt(r); cases.push({ r, u: u.toString(), K: (-e * u * u * u).toString() }); }
  }
  return { n, y, k, al: al.toString(), c: c.toString(), A: A.toString(), d: d.toString(), cases, period: k === 2 ? 3 : 2 };
}
// rows: {K: [x0, y0, x1, y1, ...] (Y >= 0) or undefined}. Returns solutions or {missing}
function xMordellSolve(X, plan, rows) {
  const missing = plan.cases.filter(cs => !rows[cs.K]).map(cs => cs.K); if (missing.length) return { missing };
  const sols = new Map(); const per = [];
  const A = BigInt(plan.A), al = BigInt(plan.al);
  for (const cs of plan.cases) {
    const u = BigInt(cs.u), flat = rows[cs.K]; const hits = [];
    for (let q = 0; q < flat.length; q += 2) {
      const XP = BigInt(flat[q]), YP = BigInt(flat[q + 1]);
      for (const Ys of YP ? [YP, -YP] : [YP]) {
        let m, yv;
        if (plan.k === 2) { if (XP % u) continue; m = xLogExact(XP / u, A); if (m < 0) continue; if (Ys % (u * al)) continue; yv = Ys / (u * al); }
        else { if (Ys % (u * u)) continue; m = xLogExact(Ys / (u * u), A); if (m < 0) continue; if (XP % (u * al)) continue; yv = XP / (u * al); }
        const nv = BigInt(plan.period * m + cs.r);
        const v = new Array(2); v[plan.n] = nv; v[plan.y] = yv;
        if (xVerify(X, v).ok) { sols.set(v.join(','), v.map(String)); hits.push([XP.toString(), Ys.toString()]); }
      }
    }
    per.push({ r: cs.r, K: cs.K, u: cs.u, npts: flat.length / 2, hits });
  }
  return { solutions: [...sols.values()], per };
}
/* Catalan: x^a - y^b = 1 (two variable powers and the constant 1, in any arrangement) */
function xCatalanShape(X) {
  if (X.terms.length !== 3) return null;
  const c = X.terms.find(t => !t.f.length && !t.p.some(Boolean)); if (!c) return null;
  const pw = X.terms.filter(t => t !== c); if (pw.length !== 2) return null;
  for (const t of pw) if (t.p.some(Boolean) || t.f.length !== 1 || t.f[0].v === undefined || t.f[0].m !== 1 || babs(t.c) !== 1n) return null;
  if (babs(c.c) !== 1n || pw[0].c !== -pw[1].c) return null;
  const plus = pw.find(t => t.c === -c.c), minus = pw.find(t => t.c === c.c); // plus - minus = 1
  const x = plus.f[0].v, a = plus.f[0].n, y = minus.f[0].v, b = minus.f[0].n;
  if (new Set([x, a, y, b]).size !== 4 || X.vars.length !== 4 || X.ev[x] || X.ev[y]) return null;
  return { x, a, y, b };
}
function xCatalan(X) {
  const sh = xCatalanShape(X); if (!sh) return null;
  const c = X.constraints; const anyOther = c.nonneg || c.nonzero || c.distinct || c.primitive;
  const V = X.vars.map(varTex); const [x, a, y, b] = [V[sh.x], V[sh.a], V[sh.y], V[sh.b]];
  const mk = (xv, av, yv, bv) => { const v = new Array(4); v[sh.x] = BigInt(xv); v[sh.a] = BigInt(av); v[sh.y] = BigInt(yv); v[sh.b] = BigInt(bv); return v; };
  const sample = [], push = v => { if (xVerify(X, v).ok && !sample.some(w => w.join() === v.join())) sample.push(v.map(String)); };
  push(mk(3, 2, 2, 3)); push(mk(-3, 2, 2, 3));
  for (const [yv, bv] of [[1, 1], [2, 1], [2, 2], [3, 2], [2, 3], [5, 1]]) push(mk(yv ** bv + 1, 1, yv, bv));
  for (const [xv, av] of [[2, 1], [2, 2], [3, 2], [2, 3]]) push(mk(xv, av, xv ** av - 1, 1));
  if (!c.positive) { push(mk(5, 0, 0, 1)); push(mk(0, 3, -1, 3)); push(mk(1, 4, 0, 2)); push(mk(-1, 2, 0, 1)); }
  const lines = c.positive ? [
    `P:With every variable positive, Mihăilescu's theorem leaves only the cases where an exponent is 1. The solutions are exactly:`,
    `${a} = 1:\\quad ${x} = ${y}^{${b}} + 1,\\quad ${y}, ${b} \\ge 1`,
    `${b} = 1:\\quad ${y} = ${x}^{${a}} - 1,\\quad ${x} \\ge 2,\\ ${a} \\ge 1`,
    `(${x}, ${a}, ${y}, ${b}) = (3, 2, 2, 3)\\quad (3^2 - 2^3 = 1)`,
  ] : [
    `P:The exponents are nonnegative integers. Mihăilescu's theorem settles the case where both exponents are at least 2 and both bases are at least 2 in absolute value; the remaining cases are elementary. The integer solutions are exactly:`,
    `${a} = 1:\\quad ${x} = ${y}^{${b}} + 1\\quad (${y} \\in \\mathbb{Z},\\ ${b} \\ge 0)`,
    `${b} = 1:\\quad ${y} = ${x}^{${a}} - 1\\quad (${x} \\in \\mathbb{Z},\\ ${a} \\ge 0)`,
    `${a} = 0,\\ ${y} = 0:\\quad ${x} \\in \\mathbb{Z},\\ ${b} \\ge 1`,
    `${y} = 0:\\quad ${x}^{${a}} = 1,\\ \\text{i.e. } ${x} = 1, \\text{ or } ${x} = -1 \\text{ with } ${a} \\text{ even};\\ ${b} \\ge 1`,
    `${x} = 0,\\ ${y} = -1:\\quad ${a} \\ge 1,\\ ${b} \\text{ odd}`,
    `(${x}, ${a}, ${y}, ${b}) = (\\pm 3, 2, 2, 3)`,
  ];
  return { shape: sh, settles: !anyOther, lines, sample };
}
/* literature notes for exponential shapes */
function xNotes(X, extra = {}) {
  const notes = []; const V = X.vars.map(varTex);
  const mp = extra.mordell;
  if (mp && mp.k === 2 && mp.A === '2' && BigInt(mp.al) * BigInt(mp.c) < 0n && BigInt(mp.d) * BigInt(mp.al) === 7n)
    notes.push({ id: 'rn', title: 'The Ramanujan–Nagell equation', status: 'theorem', refs: ['ramanujan13', 'nagell48'], text: `Ramanujan (1913) asked whether 2ⁿ − 7 is a square only for n = 3, 4, 5, 7, 15; Nagell proved it in 1948. The Analyzer proves it again below, by reducing n modulo 3 to three Mordell curves.` });
  else if (mp) notes.push({ id: 'rntype', title: `Ramanujan–Nagell type: ${mp.k === 2 ? 'square' : 'cube'} = c·A^n + d`, status: 'complete', refs: ['nagell48', 'cohn93', 'beukers81'], text: `Writing n = ${mp.period}m + r turns the equation into ${mp.period} Mordell curves Y² = X³ + k, whose integral points are known (from the Analyzer's table of proven points, |k| ≤ 10⁴); the solutions are the points with X (or Y) of the right shape. This is the classical reduction (Nagell; Cohn).` });
  if (extra.catalan) notes.push({ id: 'catalan', title: "Catalan's equation", status: 'theorem', refs: ['mihailescu', 'metsankyla'], text: `Catalan (1844) conjectured that 8 and 9 are the only consecutive perfect powers. Mihăilescu proved it in 2002: x^a − y^b = 1 with x, y, a, b ≥ 2 has only 3² − 2³ = 1.` });
  if (extra.pillai) {
    const sh = extra.pillai.shape;
    notes.push({ id: 'pillai', title: `Two-term exponential equation (Pillai type)`, status: 'complete', refs: ['pillai31', 'bennett01', 'scottstyer'], text: `For fixed bases A = ${sh.A}, B = ${sh.B} the equation c₁A^${X.vars[sh.i]} + c₂B^${X.vars[sh.j]} = c has finitely many solutions (Pillai 1931, effectively by Baker's method). In practice a modular sieve usually proves the list complete. When the bases vary too, Pillai's conjecture (finitely many solutions of a^x − b^y = c for each c) is open.` });
  }
  // a^x + b^y = c^z with three constant bases
  const pure = X.vars.every((_, i) => X.ev[i]) && X.terms.every(t => !t.p.some(Boolean) && t.f.every(f => f.v === undefined));
  if (pure && X.terms.length === 3 && X.terms.every(t => t.f.length)) {
    const bases = X.terms.map(t => t.f.reduce((a, f) => a * f.b ** BigInt(f.m), 1n)).map(Number).sort((p, q) => p - q);
    const pyth = bases[0] ** 2 + bases[1] ** 2 === bases[2] ** 2;
    notes.push({ id: 'sunit', title: 'Three exponential terms (S-unit equation)', status: 'finite', refs: pyth ? ['sierpinski55', 'jesmanowicz'] : ['mahler33', 'evertse'], text: `An equation a^x + b^y = c^z with fixed bases has finitely many solutions (Mahler 1933; the S-unit theorem), and Baker's method makes the bound effective.` + (pyth ? ` Here the bases form a Pythagorean triple: Jeśmanowicz conjectured (1956) that x = y = z = 2 is then the only solution in positive integers. Sierpiński proved it for 3, 4, 5 (1955); the conjecture is still open in general.` : ' The Analyzer does not yet prove completeness for three exponential terms; it searches.') });
  }
  { const sh = copShape(X); // a polynomial with two different roots equal to a product of prime powers
    if (sh && qgcdDeg(sh.F, sh.F.slice(1).map((c, i) => c * BigInt(i + 1))) < sh.F.length - 2) notes.push({ id: 'coprime', title: 'A polynomial whose values are products of fixed primes', status: 'finite', refs: ['mahler33', 'evertse'],
      text: `A polynomial with at least two different roots takes values built only from a fixed set of primes finitely often (Pólya 1918 for quadratics; Siegel and Mahler in general; Baker's method makes it effective). When the polynomial factors there is an elementary route: two factors have a bounded common divisor, so each prime sits almost entirely in one factor. That leaves finitely many values for a factor, or a two-term equation between products of prime powers. The Analyzer follows this route and proves the list complete whenever those two-term equations are within reach of its modular sieve or of Størmer's method.` }); }
  // Lebesgue–Nagell: x^2 + D = y^n (a variable base)
  const lnShape = X.terms.length === 3 && X.terms.some(t => t.f.length === 1 && t.f[0].v !== undefined && !t.p.some(Boolean)) && X.terms.some(t => !t.f.length && t.p.filter(Boolean).length === 1 && t.p.includes(2)) && X.terms.some(t => !t.f.length && !t.p.some(Boolean));
  if (lnShape) notes.push({ id: 'ln', title: 'Lebesgue–Nagell type: x² + D = yⁿ', status: 'partial', refs: ['lebesgue1850', 'cohn92', 'cohn93', 'mdw96', 'bennettskinner04', 'bms06'], text: `Lebesgue (1850) showed x² + 1 = yⁿ has no solutions with n ≥ 2 and x ≠ 0. For 1 ≤ D ≤ 100 the equation is solved completely: Cohn (1993) settled 77 of these values by elementary arguments in ℚ(√−D) (D = 19 in his 1992 paper), Mignotte and de Weger (1996) D = 74 and 86, Bennett and Skinner (2004) D = 55 and 95, and Bugeaud, Mignotte and Siksek (2006) the remaining 19 by combining linear forms in logarithms with the modular method; their paper tabulates every solution. For a fixed exponent the Analyzer carries out the classical descent itself, for any squarefree D ≢ 7 (mod 8) when an odd prime factor of the exponent does not divide the class number of ℚ(√−D). With the exponent unknown and D > 100 it only searches.` });
  return notes;
}
/* code for Sage / Magma / SymPy */
function xCodeFor(X, extra = {}) {
  const V = X.vars, eq = xText(X), eqM = xText(X, '^');
  const E = V.filter((_, i) => X.ev[i]), Q = V.filter((_, i) => !X.ev[i]);
  const mp = extra.mordell;
  if (mp) {
    const nV = V[mp.n], yV = V[mp.y];
    const sage = `# Integer solutions of ${eq.replace(/\*\*/g, '^')} = 0, with ${nV} >= 0.
# Write ${nV} = ${mp.period}*m + r. Then each r gives a Mordell curve Y^2 = X^3 + K, whose integral points Sage finds
# provably (E.integral_points()); the solutions come from the points whose coordinates have the right shape.
al, c, A, d = ${mp.al}, ${mp.c}, ${mp.A}, ${mp.d}      # the equation is al*${yV}^${mp.k} + c*A^${nV} + d = 0
print("Equation: %s*${yV}^${mp.k} + %s*%s^${nV} + %s = 0, ${nV} >= 0" % (al, c, A, d))
def power_of(q, A):
    """the m >= 0 with A^m == q, or None"""
    if q < 1: return None
    m = 0
    while q % A == 0: q //= A; m += 1
    return m if q == 1 else None
${SAGE_MW}
SOLUTIONS = []
for r in range(${mp.period}):
    u = ${mp.k === 2 ? '-c*al*A^r' : '-c*al^2*A^r'}
    K = ${mp.k === 2 ? '(-d*al)*u^2' : '(d*al^2)*u^3'}
    E = EllipticCurve([0, 0, 0, 0, K])
    pts = proven_integral_points(E, both_signs=True)
    print("r = %d: with ${nV} = ${mp.period}m + %d, the equation becomes Y^2 = X^3 + (%d)  [%s]" % (r, r, K, ${mp.k === 2 ? `"Y = u*al*${yV}, X = u*A^m, u = %d" % u` : `"X = u*al*${yV}, Y = u^2*A^m, u = %d" % u`}))
    print("   integral points (both signs of Y): %s" % [(P[0], P[1]) for P in pts])
    for P in pts:
        X0, Y0 = ZZ(P[0]), ZZ(P[1])
        ${mp.k === 2 ? `if X0 % u or Y0 % (u*al): continue
        m = power_of(X0 // u, A); y = Y0 // (u*al)` : `if Y0 % (u^2) or X0 % (u*al): continue
        m = power_of(Y0 // u^2, A); y = X0 // (u*al)`}
        if m is None: continue
        n = ${mp.period}*m + r
        print("   point (%d, %d) gives ${nV} = %d, ${yV} = %d" % (X0, Y0, n, y))
        SOLUTIONS.append(${mp.n === 0 ? '(n, y)' : '(y, n)'})
SOLUTIONS = sorted(set(SOLUTIONS))
print("SOLUTIONS", SOLUTIONS, " # as (${V.join(', ')})")`;
    const magma = `// ${eqM} = 0, ${nV} >= 0: ${nV} = ${mp.period}m + r turns it into Mordell curves Y^2 = X^3 + K.
al := ${mp.al}; c := ${mp.c}; A := ${mp.A}; d := ${mp.d};
for r in [0..${mp.period - 1}] do
  u := ${mp.k === 2 ? '-c*al*A^r' : '-c*al^2*A^r'}; K := ${mp.k === 2 ? '(-d*al)*u^2' : '(d*al^2)*u^3'};
  print "r =", r, " curve Y^2 = X^3 +", K;
  print "  integral points:", IntegralPoints(EllipticCurve([0, K]));
end for;`;
    return { sage, magma, sympy: xSympySearch(X), about: `Sage and Magma prove the integral points on each Mordell curve, which settles the equation; the SymPy code is a bounded search.` };
  }
  return { sage: xSageSearch(X), magma: `// ${eqM} = 0 with ${E.join(', ')} >= 0: a bounded search.\nfor ${E.map(v => v + ' in [0..40]').join(', ')} do\n  ${Q.length ? `// solve for ${Q.join(', ')} by brute force in a box\n  ` : ''}${Q.length ? Q.map(v => `for ${v} in [-200..200] do`).join(' ') + ' ' : ''}if ${eqM} eq 0 then print <${V.join(', ')}>; end if;${Q.length ? ' end for;'.repeat(Q.length) : ''}\nend for;`, sympy: xSympySearch(X), about: 'No general algorithm solves exponential equations; this code is a bounded search, so it can find solutions but cannot prove the list is complete.' };
}
function xSageSearch(X) {
  const V = X.vars, eq = xText(X); const E = V.filter((_, i) => X.ev[i]), Q = V.filter((_, i) => !X.ev[i]);
  const last = Q[Q.length - 1], free = Q.slice(0, -1);
  return `# Integer solutions of ${eq.replace(/\*\*/g, '^')} = 0, exponents ${E.join(', ')} >= 0: a bounded search (not a proof of completeness).
H = 40   # exponents up to H${free.length ? `\nB = 60   # |${free.join('|, |')}| up to B` : ''}
print("Searching ${E.join(', ')} in [0, %d]${free.length ? `, ${free.join(', ')} in [-%d, %d]` : ''}${last ? `, solving exactly for ${last}` : ''}" % (H${free.length ? ', B, B' : ''}))
${last ? `R.<${last}> = ZZ[]\n` : ''}found = []
import itertools
for (${E.join(', ')}${E.length === 1 ? ',' : ''}) in itertools.product(range(H + 1), repeat=${E.length}):
${free.length ? `    for (${free.join(', ')}${free.length === 1 ? ',' : ''}) in itertools.product(range(-B, B + 1), repeat=${free.length}):\n` : ''}${(free.length ? '    ' : '')}    ${last ? `f = R(${eq})\n${free.length ? '        ' : '    '}if f == 0: print("  every ${last} works when", (${V.filter(v => v !== last).join(', ')}${V.length === 2 ? ',' : ''})); continue\n${free.length ? '        ' : '    '}for ${last}0, mult in f.roots():\n${free.length ? '            ' : '        '}found.append((${V.map(v => v === last ? last + '0' : v).join(', ')}))` : `if ${eq} == 0: found.append((${V.join(', ')}))`}
for s in found: print("  solution (${V.join(', ')}) =", s)
print("%d solutions found in this range" % len(found))`;
}
function xSympySearch(X) {
  const V = X.vars, eq = xText(X); const E = V.filter((_, i) => X.ev[i]), Q = V.filter((_, i) => !X.ev[i]);
  const last = Q[Q.length - 1], free = Q.slice(0, -1);
  return `# Bounded search for ${eq.replace(/\*\*/g, '^')} = 0 with ${E.join(', ')} >= 0 (finds solutions; does not prove completeness)
import itertools
${Q.length ? `${Q.join(', ')} = symbols('${Q.join(' ')}', integer=True)\n` : ''}H = 30
found = []
for (${E.join(', ')}${E.length === 1 ? ',' : ''}) in itertools.product(range(H + 1), repeat=${E.length}):
${free.length ? `    for (${free.join(', ')}${free.length === 1 ? ',' : ''}) in itertools.product(range(-30, 31), repeat=${free.length}):\n` : ''}${free.length ? '    ' : ''}    ${last ? `p = Poly(${eq}, ${last})\n${free.length ? '        ' : '    '}for r in roots(p, filter='Z'):\n${free.length ? '            ' : '        '}found.append((${V.map(v => v === last ? 'r' : v).join(', ')}))` : `if ${eq} == 0: found.append((${V.join(', ')}))`}
print("(${V.join(', ')}) found:", found)`;
}

/* ================= Extra helpers used by the Analyzer and by Claude's tools ================= */
function identityCheck(lhs, rhs) {
  const p = parseEquation(String(lhs) + ' = ' + String(rhs));
  if (!p.ok) throw new Error(p.error);
  if (p.expo) throw new Error('identity checks need fixed exponents');
  const num = clearToInt(p.rf.n); const vs = [...pVars(num)].sort();
  const ts = sortTerms(polyToTerms(num, vs));
  return { identical: ts.length === 0, difference_numerator: ts.length ? termsText(ts, vs) : '0' };
}
function checkMod(P, m) {
  m = Number(m); if (!(m >= 2 && m <= 100000)) throw new Error('modulus out of range');
  const rational = P.domain === 'Q'; const homogAll = P.eqs.every(isHomog);
  const sys = rational && !homogAll ? homogenize(P) : { vars: P.vars, eqs: P.eqs };
  if (Math.pow(m, sys.vars.length) * P.eqs.length > 6e6) throw new Error(`too many residues (${m}^${sys.vars.length})`);
  const { f } = factor(BigInt(m)); const primP = (rational || P.constraints.primitive || homogAll) && f.size === 1 ? Number([...f.keys()][0]) : 0;
  const x = solvableMod(sys, m, primP);
  return { modulus: m, solvable: !!x, example_residues: x ? Object.fromEntries(sys.vars.map((v, i) => [v === 'z_0' ? 'denominator' : v, x[i]])) : null, primitive_only: !!primP, homogenized: rational && !homogAll };
}
function ellipticQuadratic(P, dat, cap = 4000000) {
  const { a, b, c, d, e, f, i, j } = dat; const n = P.vars.length;
  if (c === 0n) return null;
  const A2 = b * b - 4n * a * c, A1 = 2n * b * e - 4n * c * d, A0 = e * e - 4n * c * f; // disc in y as function of x
  if (A2 >= 0n) return null;
  const nA2 = Number(A2), nA1 = Number(A1), nA0 = Number(A0);
  const disc = nA1 * nA1 - 4 * nA2 * nA0;
  if (disc < 0) return { complete: true, solutions: [], raw: [], empty: true, range: null };
  const s = Math.sqrt(disc); let r1 = (-nA1 + s) / (2 * nA2), r2 = (-nA1 - s) / (2 * nA2); if (r1 > r2) [r1, r2] = [r2, r1];
  const lo = BigInt(Math.floor(r1)) - 2n, hi = BigInt(Math.ceil(r2)) + 2n;
  if (hi - lo > BigInt(cap)) return null;
  const sols = [], raw = []; // raw: every integer point of the conic, before the constraints and denominators
  for (let x = lo; x <= hi; x++) {
    const D = A2 * x * x + A1 * x + A0; if (D < 0n) continue; const r = isqrt(D); if (r * r !== D) continue;
    for (const sg of r ? [r, -r] : [0n]) { const num = -(b * x + e) + sg; if (num % (2n * c) !== 0n) continue; const y = num / (2n * c); const val = new Array(n).fill(R(0n)); val[i] = R(x); val[j] = R(y); raw.push(val.map(rstr)); if (verify(P, val).ok) sols.push(val.map(rstr)); }
  }
  return { complete: true, solutions: sols, raw, range: [lo.toString(), hi.toString()] };
}
function eqKey(P) { return P.vars.join(',') + '|' + P.eqs.map(e => e.terms.map(t => t.c + ':' + t.e.join('.')).sort().join(';')).sort().join('#') + (P.lifted ? '|free:' + P.lifted.names.join(',') + (P.lifted.exFree.length ? ':' + P.lifted.exFree.map(ex => termsText(ex, P.lifted.full.vars)).join(';') : '') : ''); } // a problem with free variables is not the problem without them
function hashKey(s) { let h1 = 0xdeadbeef ^ s.length, h2 = 0x41c6ce57 ^ s.length; for (let i = 0; i < s.length; i++) { const ch = s.charCodeAt(i); h1 = Math.imul(h1 ^ ch, 2654435761); h2 = Math.imul(h2 ^ ch, 1597334677); } h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909); h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909); return (h2 >>> 0).toString(36) + (h1 >>> 0).toString(36); }
function solTex(vals) { // breakable after each comma: \bigl( \bigr), not \left( \right), around fractions
  const fr = vals.some(v => rParse(v).d !== 1n);
  return (fr ? '\\bigl(' : '(') + vals.map(v => { const r = rParse(v); return r.d === 1n ? r.n.toString() : (r.n < 0n ? '-' : '') + '\\tfrac{' + babs(r.n) + '}{' + r.d + '}'; }).join(',\\allowbreak\\ ') + (fr ? '\\bigr)' : ')'); }
function problemText(P) { return P.eqs.map(e => termsText(e.terms, P.vars).replace(/\*\*/g, '^') + ' = 0').join('\n'); }
function evalNumber(eq, xs) { let s = 0; for (const t of eq.terms) { let v = Number(t.c); for (let i = 0; i < xs.length; i++) if (t.e[i]) v *= Math.pow(xs[i], t.e[i]); s += v; } return s; }

const ordPow = k => ({ 2: 'squares', 3: 'cubes', 4: 'fourth powers', 5: 'fifth powers', 6: 'sixth powers', 7: 'seventh powers', 8: 'eighth powers', 9: 'ninth powers', 10: 'tenth powers' }[k] || k + 'th powers');
/* ================= Famous equations: matched up to permuting and negating variables ================= */
const FAMOUS = [
  { id: 'serre17', name: "Serre's challenge: x⁴ + y⁴ = 17", eqs: ['x^4 + y^4 = 17'], refs: ['flynnwetherell'], sols: [['1', '2'], ['1', '-2'], ['-1', '2'], ['-1', '-2'], ['2', '1'], ['2', '-1'], ['-2', '1'], ['-2', '-1']],
    verdict: { Z: ['complete', 'Complete: 8 solutions.'], Q: ['complete', 'Exactly 8 rational solutions, by Flynn–Wetherell (2001).'] },
    text: 'Serre asked for the rational points of x⁴ + y⁴ = 17, a curve of genus 3. Flynn and Wetherell (2001) proved that the only ones are (±1, ±2) and (±2, ±1): the curve covers genus-2 curves whose Jacobians have rank 2, and a covering collection of elliptic curves over a number field, with Chabauty\'s method on each, finishes it.' },
  { id: 'casselsguy', name: 'The Cassels–Guy cubic surface', eqs: ['5x^3 + 9y^3 + 10z^3 + 12w^3 = 0'], refs: ['casselsguy'], sols: [['0', '0', '0', '0']],
    verdict: { Z: ['complete', 'Only the trivial solution (0, 0, 0, 0).'], Q: ['complete', 'Only the trivial solution (0, 0, 0, 0).'] },
    text: 'Cassels and Guy (1966) showed that 5x³ + 9y³ + 10z³ + 12w³ = 0 has no nontrivial rational solution although it has nontrivial solutions over the reals and over every p-adic field: the first cubic surface known to violate the Hasse principle. In modern terms the obstruction is a Brauer–Manin obstruction.' },
  { id: 'selmer', name: "Selmer's cubic", eqs: ['3x^3 + 4y^3 + 5z^3 = 0'], refs: ['selmer51', 'cassels', 'selmerconrad', 'mo2779'], sols: [['0', '0', '0']],
    verdict: { Z: ['complete', 'Only the trivial solution (0, 0, 0).'], Q: ['complete', 'Only the trivial solution (0, 0, 0).'] },
    text: "Selmer (1951) proved that 3x³ + 4y³ + 5z³ = 0 has no nontrivial solution, although it has nontrivial solutions over the reals and over every p-adic field. It is the most famous counterexample to the Hasse principle for cubic curves; in modern terms the curve is a nontrivial element of the Tate–Shafarevich group of its Jacobian. Readable proofs: Cassels, Lectures on Elliptic Curves §18 (by descent), and Conrad's note Selmer's example; the MathOverflow discussion collects more." },
  { id: 'lind', name: 'The Lind–Reichardt quartic', eqs: ['x^4 - 17 = 2y^2'], refs: ['lind', 'reichardt', 'aitkenlemm'], sols: [],
    verdict: { Z: ['none', 'No solutions.'], Q: ['none', 'No solutions.'] },
    text: 'x⁴ − 17 = 2y² has no rational solutions, yet it has solutions over the reals and over every p-adic field (Lind 1940, Reichardt 1942): the classical counterexample to the Hasse principle for curves of genus 1.' },
  { id: 'lindproj', name: 'The Lind–Reichardt quartic (projective form)', eqs: ['x^4 - 17z^4 = 2y^2'], refs: ['lind', 'reichardt', 'aitkenlemm'], sols: [['0', '0', '0']],
    verdict: { Z: ['complete', 'Only the trivial solution (0, 0, 0).'], Q: ['complete', 'Only the trivial solution (0, 0, 0).'] },
    text: 'x⁴ − 17z⁴ = 2y² has only the trivial rational solution, though it is solvable over the reals and over every p-adic field (Lind 1940, Reichardt 1942).' },
  { id: 'fermatright', name: "Fermat's right-triangle equation", eqs: ['x^4 + y^4 = z^2'], refs: ['niven'], sols: [], zeroFam: true,
    verdict: { Z: ['complete', 'No solutions with x and y both nonzero; the rest are (0, t, ±t²) and (t, 0, ±t²).'], Q: ['complete', 'No solutions with x and y both nonzero; the rest are (0, t, ±t²) and (t, 0, ±t²).'] },
    text: "Fermat's infinite descent shows x⁴ + y⁴ = z² has no solutions with xy ≠ 0 (equivalently, no right triangle with rational sides has square area). This gives Fermat's Last Theorem for n = 4." },
  { id: 'fermatright2', name: "Fermat's right-triangle equation (difference form)", eqs: ['x^4 - y^4 = z^2'], refs: ['niven'], sols: [], zeroFam: true, // every solution has a zero coordinate
    verdict: { Z: ['complete', 'No solutions with y and z both nonzero; the rest are (t, 0, ±t²) and (±t, ±t, 0).'], Q: ['complete', 'No solutions with y and z both nonzero; the rest are (t, 0, ±t²) and (±t, ±t, 0).'] },
    text: "By Fermat's descent, x⁴ − y⁴ = z² has no solutions with yz ≠ 0: no right triangle with integer sides has square area." },
  { id: 'cannonball', name: "Lucas's cannonball problem", eqs: ['6y^2 = 2x^3 + 3x^2 + x'], refs: ['watson', 'anglin'], sols: [['0', '0'], ['-1', '0'], ['1', '1'], ['1', '-1'], ['24', '70'], ['24', '-70']],
    verdict: { Z: ['complete', 'Complete: 6 solutions.'] },
    text: '1² + 2² + ⋯ + x² = y², i.e. x(x + 1)(2x + 1)/6 = y². Lucas (1875) asked for the solutions; Watson (1918) proved the only positive one besides x = 1 is x = 24, y = 70 (a square pyramid of 4900 cannonballs). Anglin (1990) gave an elementary proof. Negative x gives only x = −1, y = 0.' },
  { id: 'elkies', name: "Euler's quartic conjecture (Elkies)", eqs: ['a^4 + b^4 + c^4 = d^4'], refs: ['elkies88'], sols: [['95800', '217519', '414560', '422481'], ['2682440', '15365639', '18796760', '20615673']], solBy: ['Frye (1988)', 'Elkies (1988)'],
    text: 'Euler conjectured that a fourth power is never a sum of three fourth powers. Elkies (1988) disproved it with 2682440⁴ + 15365639⁴ + 18796760⁴ = 20615673⁴ and showed there are infinitely many primitive solutions; Frye then found the smallest, 95800⁴ + 217519⁴ + 414560⁴ = 422481⁴.' },
  { id: 'lp5', name: "Euler's sum of powers conjecture (Lander–Parkin)", eqs: ['a^5 + b^5 + c^5 + d^5 = e^5'], refs: ['lp66'], sols: [['27', '84', '110', '133', '144']], solBy: ['Lander & Parkin (1966)'],
    text: "27⁵ + 84⁵ + 110⁵ + 133⁵ = 144⁵ (Lander and Parkin, 1966, by computer search) was the first counterexample to Euler's conjecture that at least k k-th powers are needed to sum to a k-th power." },
  { id: 'eulerbrick', name: 'Euler bricks', eqs: ['a^2 + b^2 = d^2', 'a^2 + c^2 = e^2', 'b^2 + c^2 = f^2'], refs: ['guyupint'], sols: [['44', '117', '240', '125', '244', '267']], solBy: ['Halcke (1719)'],
    verdict: { Z: ['complete', 'Infinitely many: Saunderson\'s parametric family alone gives infinitely many primitive Euler bricks.'], Q: ['complete', 'Infinitely many: Saunderson\'s parametric family alone gives infinitely many primitive Euler bricks.'] },
    text: 'A box with integer edges a, b, c and integer face diagonals d, e, f. The smallest, (44, 117, 240), was found by Halcke (1719); Saunderson and Euler gave infinite parametric families. Adding an integer space diagonal gives the perfect cuboid, which remains open.' },
  { id: 'cuboid', name: 'The perfect cuboid problem', eqs: ['a^2 + b^2 = d^2', 'a^2 + c^2 = e^2', 'b^2 + c^2 = f^2', 'a^2 + b^2 + c^2 = g^2'], refs: ['guyupint'], sols: [],
    verdict: { Z: ['open', 'Open problem: no perfect cuboid (with positive edges) is known.'] },
    text: 'An Euler brick whose space diagonal is also an integer. Whether one exists is a famous open problem; extensive computer searches have found none.' },
  { id: 'erdosstraus', name: 'The Erdős–Straus conjecture', eqs: ['4/n = 1/x + 1/y + 1/z'], refs: ['guyupint'], sols: [],
    text: 'Erdős and Straus conjectured that for every n ≥ 2 the equation has a solution in positive integers. It is proved for n in many residue classes (Mordell) and checked by computer to very large n, but open in general.' },
  { id: 'cattle', name: "Archimedes' cattle problem (the Pell equation)", eqs: ['x^2 - 4729494y^2 = 1'], refs: ['cattlewiki', 'amthor1880', 'wgz65', 'nelson81', 'lenstrapell', 'vardi98'], sols: [],
    text: "This is the Pell equation behind Archimedes' cattle problem (Lessing 1773; Amthor 1880). The herd itself needs one more condition: y must be divisible by 2·4657 = 9314, which is the equation x² − 410286423278424z² = 1 with y = 9314z, since 410286423278424 = 9314²·4729494. The fundamental solution of x² − 4729494y² = 1 has 45 digits; the first power of it with 9314 | y is the 2329th, which has 103,273 digits, and it gives the smallest herd, about 7.76·10²⁰⁶⁵⁴⁴ cattle. Amthor (1880) found that it has 206,545 digits; Williams, German and Zarnke (1965) computed every digit, Nelson (1981) printed them, and Lenstra (2002) wrote the answer compactly as a power of the fundamental unit." },
  { id: 'cattle9314', name: "Archimedes' cattle problem (the herd's Pell equation)", eqs: ['x^2 - 410286423278424z^2 = 1'], refs: ['cattlewiki', 'amthor1880', 'wgz65', 'nelson81', 'lenstrapell', 'vardi98'], sols: [],
    text: "This is the Pell equation that Archimedes' cattle problem reduces to: 410286423278424 = 9314²·4729494, so its solutions are those of x² − 4729494y² = 1 with 9314 | y. Its fundamental solution is the 2329th power of the fundamental solution for 4729494 and has 103,273 digits; the smallest herd has about 7.76·10²⁰⁶⁵⁴⁴ cattle. Amthor (1880) found that it has 206,545 digits; Williams, German and Zarnke (1965) computed every digit, Nelson (1981) printed them, and Lenstra (2002) wrote the answer compactly as a power of the fundamental unit." },
  { id: 'cattlesys', name: "Archimedes' cattle problem", live: 'cattle',
    eqs: ['W = 5/6 B + Y', 'B = 9/20 D + Y', 'D = 13/42 W + Y', 'w = 7/12 (B + b)', 'b = 9/20 (D + d)', 'd = 11/30 (Y + y)', 'y = 13/42 (W + w)', 'W + B = m^2', 'D + Y = n(n+1)/2'],
    refs: ['cattlewiki', 'amthor1880', 'wgz65', 'nelson81', 'lenstrapell', 'vardi98'], sols: [],
    verdict: { Z: ['complete', 'Infinitely many herds; the smallest has about 7.76·10²⁰⁶⁵⁴⁴ cattle (shown below, abbreviated).'] },
    text: "The cattle of the Sun: W, B, D, Y are the white, black, dappled and yellow bulls, w, b, d, y the cows of the same colours. The poem (published by Lessing in 1773, generally credited to Archimedes) gives the seven linear relations; then the white and black bulls together make a square, and the dappled and yellow bulls a triangular number. Amthor (1880) reduced it to a Pell equation and found the size of the smallest herd; Williams, German and Zarnke (1965) computed every digit, Nelson (1981) printed them, and Lenstra (2002) gave the compact form below; Vardi (1998) has a closed formula." },
  { id: 'pythag', name: 'Pythagorean triples', eqs: ['x^2 + y^2 = z^2'], refs: ['niven'], sols: [],
    param: ['(x, y, z) = k\\,(m^2 - n^2,\\ 2mn,\\ m^2 + n^2)', 'P:or with $x, y$ swapped, where $m > n > 0$ are coprime of opposite parity and $k \\ne 0$ (Euclid); plus sign changes and the trivial $(t, 0, \\pm t)$, $(0, t, \\pm t)$.'],
    text: 'Every primitive triple comes from Euclid\'s formula, which you can derive from the rational parametrization of the unit circle.' },
];
let FAMOUS_P = null;
function famousProblems() { if (!FAMOUS_P) FAMOUS_P = FAMOUS.map(f => ({ f, P: buildProblem(f.eqs) })); return FAMOUS_P; }
function normKey(ts) { const g = contentOf(ts) || 1n; let r = sortTerms(ts.map(t => ({ c: t.c / g, e: t.e.slice() }))); if (r.length && r[0].c < 0n) r = r.map(t => ({ c: -t.c, e: t.e })); return r.map(t => t.c + ':' + t.e.join('.')).join('|'); }
function* perms(n) { const a = [...Array(n).keys()]; const c = new Array(n).fill(0); yield a.slice(); let i = 0; while (i < n) { if (c[i] < i) { const k = i % 2 ? c[i] : 0; [a[k], a[i]] = [a[i], a[k]]; yield a.slice(); c[i]++; i = 0; } else { c[i] = 0; i++; } } }
const popc = m => { let c = 0; while (m) { c += m & 1; m >>= 1; } return c; };
function fingerprintPerms(F, P, cap = 5000) {
  const fp = (Q, i) => Q.eqs.map(eq => { const g = contentOf(eq.terms) || 1n; return eq.terms.filter(t => t.e[i]).map(t => babs(t.c / g) + '^' + t.e[i] + '/' + t.e.reduce((a, b) => a + b, 0)).sort().join(','); }).sort().join('|');
  const n = F.vars.length, fF = [...Array(n).keys()].map(i => fp(F, i)), fU = [...Array(n).keys()].map(i => fp(P, i));
  const opts = fF.map(k => fU.map((k2, j) => k2 === k ? j : -1).filter(j => j >= 0));
  if (opts.some(o => !o.length) || opts.reduce((a, o) => a * o.length, 1) > cap * n) return null;
  const out = [], cur = [], used = new Set();
  (function rec(i) { if (out.length > cap) return; if (i === n) { out.push(cur.slice()); return; } for (const j of opts[i]) { if (used.has(j)) continue; used.add(j); cur.push(j); rec(i + 1); cur.pop(); used.delete(j); } })(0);
  return out.length && out.length <= cap ? out : null;
}
/* Archimedes' cattle problem, computed: the herd from the fundamental solution of x^2 - 410286423278424 s^2 = 1 (see the
   FAMOUS entry 'cattlesys'). Seven linear relations force (W, B, D, Y, w, b, d, y) = k * CATTLE_V; W + B = 17826996 k is a
   square iff k = 4456749 s^2 (17826996 = 4 * 4456749, 4456749 squarefree); then D + Y = 11507447 k = n(n+1)/2 iff
   (2n+1)^2 - 8 * 11507447 * 4456749 s^2 = 1, and 8 * 11507447 * 4456749 = 410286423278424 = 9314^2 * 4729494. */
const CATTLE_V = [10366482n, 7460514n, 7358060n, 4149387n, 7206360n, 4893246n, 3515820n, 5439213n];
function cattleHerd() {
  const pb = pellBySquare(410286423278424n, 0, 300000); if (!pb || pb.x == null) return null;
  const s = pb.y, k = 4456749n * s * s, herd = CATTLE_V.map(c => c * k), m = 8913498n * s, n = (pb.x - 1n) / 2n;
  const [W, B, D, Y, w, b, d, y] = herd;
  const ok = 6n * W === 5n * B + 6n * Y && 20n * B === 9n * D + 20n * Y && 42n * D === 13n * W + 42n * Y && 12n * w === 7n * (B + b) && 20n * b === 9n * (D + d)
    && 30n * d === 11n * (Y + y) && 42n * y === 13n * (W + w) && W + B === m * m && 2n * (D + Y) === n * (n + 1n) && herd.every(c => c > 0n);
  return { pb, s, k, herd, m, n, ok, total: herd.reduce((a, b) => a + b, 0n) };
}
function matchFamous(P) {
  const out = [];
  for (const { f, P: F } of famousProblems()) {
    if (!F.ok || F.vars.length !== P.vars.length || F.eqs.length !== P.eqs.length) continue;
    const n = F.vars.length; const want = F.eqs.map(e => normKey(e.terms)).sort().join('#');
    const odd = [...Array(n).keys()].filter(i => P.eqs.some(eq => eq.terms.some(t => t.e[i] % 2 === 1)));
    let hit = null;
    const masks = [...Array(1 << odd.length).keys()].sort((a, b) => popc(a) - popc(b));
    // up to 6 unknowns: every permutation; more: only those that respect a fingerprint of each variable (its coefficients
    // up to sign and its exponents, equation by equation), which both permuting and negating variables preserve
    const permList = n <= 6 ? null : fingerprintPerms(F, P); if (n > 6 && !permList) continue;
    outer: for (const mask of masks) for (const perm of (permList || perms(n))) { // famous var i <-> user var perm[i]
      {
        const sgn = new Array(n).fill(1n); odd.forEach((ui, b) => { if (mask >> b & 1) { const fi = perm.indexOf(ui); sgn[fi] = -1n; } });
        const keys = P.eqs.map(eq => normKey(eq.terms.map(t => { const e = perm.map(ui => t.e[ui]); let c = t.c; e.forEach((k, i) => { if (k % 2 && sgn[i] < 0n) c = -c; }); return { c, e }; }))).sort().join('#');
        if (keys === want) { hit = { perm, sgn }; break outer; }
      }
    }
    if (hit) out.push({ f, perm: hit.perm, sgn: hit.sgn, toUser: vals => { const u = new Array(n); hit.perm.forEach((ui, i) => { const r = rParse(vals[i]); u[ui] = rstr(hit.sgn[i] < 0n ? R(-r.n, r.d) : r); }); return u; } });
  }
  return out;
}
/* ================= Bremner–Macleod: a/(b+c) + b/(c+a) + c/(a+b) = N via E_N: y^2 = x^3 + (4N^2+12N-3)x^2 + 32(N+3)x =================
   Exact arithmetic in Jacobian coordinates on the integral short model v^2 = u^3 + A u + B (u = 9x + 3a2, v = 27y), so huge
   multiples never need a gcd until the end. Points: [X, Y, Z] with u = X/Z^2, v = Y/Z^3; Z = 0 is the point at infinity.       */
function bmCurve(N) { N = BigInt(N); const a2 = 4n * N * N + 12n * N - 3n, a4 = 32n * (N + 3n); return { N, a2, a4, A: 81n * a4 - 27n * a2 * a2, B: 54n * a2 ** 3n - 243n * a2 * a4 }; }
function bmPoint(cv, x, y) { // rational affine (x, y) on y^2 = x^3 + a2 x^2 + a4 x -> Jacobian on the short model
  if (x == null) return [1n, 1n, 0n];
  const X = rParse(String(x)), Y = rParse(String(y)); const e = isqrt(X.d); if (e * e !== X.d || e ** 3n !== Y.d) throw new Error('not an integral-model point');
  return [9n * X.n + 3n * cv.a2 * e * e, 27n * Y.n, e];
}
function jDbl(cv, P) { const [X, Y, Z] = P; if (Z === 0n || Y === 0n) return [1n, 1n, 0n]; const YY = Y * Y, S = 4n * X * YY, Z2 = Z * Z, M = 3n * X * X + cv.A * Z2 * Z2, X3 = M * M - 2n * S; return [X3, M * (S - X3) - 8n * YY * YY, 2n * Y * Z]; }
function jAdd(cv, P, Q) {
  if (P[2] === 0n) return Q; if (Q[2] === 0n) return P;
  const Z1s = P[2] * P[2], Z2s = Q[2] * Q[2], U1 = P[0] * Z2s, U2 = Q[0] * Z1s, S1 = P[1] * Z2s * Q[2], S2 = Q[1] * Z1s * P[2];
  if (U1 === U2) return S1 === S2 ? jDbl(cv, P) : [1n, 1n, 0n];
  const H = U2 - U1, R = S2 - S1, H2 = H * H, H3 = H2 * H, X3 = R * R - H3 - 2n * U1 * H2;
  return [X3, R * (U1 * H2 - X3) - S1 * H3, H * P[2] * Q[2]];
}
function jNeg(P) { return [P[0], -P[1], P[2]]; }
function jMul(cv, P, k) { k = BigInt(k); if (k < 0n) { P = jNeg(P); k = -k; } let R = [1n, 1n, 0n]; for (const bit of k.toString(2)) { R = jDbl(cv, R); if (bit === '1') R = jAdd(cv, R, P); } return R; }
function bmTriple(cv, P) { // point -> primitive (a, b, c), or null at the poles (O and x = 4)
  const [X, Y, Z] = P; if (Z === 0n) return null; const Z2 = Z * Z, Z3 = Z2 * Z, K = cv.N + 3n, W = X - 3n * cv.a2 * Z2; // 9 Z^2 x = W, 27 Z^3 y = Y
  if (W === 36n * Z2) return null;
  let a = 216n * K * Z3 - 3n * Z * W + Y, b = 216n * K * Z3 - 3n * Z * W - Y, c = -216n * K * Z3 - 6n * (cv.N + 2n) * Z * W;
  const g = bgcd(bgcd(a, b), c) || 1n; a /= g; b /= g; c /= g; if (a < 0n || (a === 0n && (b < 0n || (b === 0n && c < 0n)))) { a = -a; b = -b; c = -c; }
  return [a, b, c];
}
// affine arithmetic with reduced rationals on y^2 = x^3 + a2 x^2 + a4 x: exact, fine up to a few thousand digits
function eaAdd(cv, P, Q) {
  if (!P) return Q; if (!Q) return P; const a2 = R(cv.a2), a4 = R(cv.a4); let lam;
  if (P.x.n === Q.x.n && P.x.d === Q.x.d) { if (P.y.n !== Q.y.n || P.y.n === 0n) return null; lam = rdiv(radd(radd(rmul(R(3n), rmul(P.x, P.x)), rmul(R(2n), rmul(a2, P.x))), a4), rmul(R(2n), P.y)); }
  else lam = rdiv(rsub(Q.y, P.y), rsub(Q.x, P.x));
  const x = rsub(rsub(rsub(rmul(lam, lam), a2), P.x), Q.x); return { x, y: rneg(radd(rmul(lam, rsub(x, P.x)), P.y)) };
}
function eaMul(cv, P, k) { k = BigInt(k); if (k < 0n) { P = { x: P.x, y: rneg(P.y) }; k = -k; } let Rr = null; for (const bit of k.toString(2)) { Rr = eaAdd(cv, Rr, Rr); if (bit === '1') Rr = eaAdd(cv, Rr, P); } return Rr; }
function bmTripleA(cv, Q) { if (!Q) return null; const K = R(cv.N + 3n), four = R(4n); if (Q.x.n === 4n * Q.x.d) return null;
  const a = rdiv(radd(rsub(rmul(R(8n), K), Q.x), Q.y), R(2n)), b = rdiv(rsub(rsub(rmul(R(8n), K), Q.x), Q.y), R(2n)), c = rsub(rneg(rmul(R(4n), K)), rmul(R(cv.N + 2n), Q.x)); // all times (4 - x)(N + 3)
  const L = [a, b, c].reduce((l, t) => l / bgcd(l, t.d) * t.d, 1n); let v = [a, b, c].map(t => t.n * (L / t.d)); const g = v.reduce((g, t) => bgcd(g, t), 0n) || 1n; v = v.map(t => t / g);
  if (v[0] < 0n || (v[0] === 0n && v[1] < 0n)) v = v.map(t => -t); return v; }
function bmEvalA(N, row, ks, T) { const cv = bmCurve(N); let Q = T ? { x: rParse(String(T[0])), y: rParse(String(T[1])) } : null;
  ks.forEach((k, i) => { if (k) Q = eaAdd(cv, Q, eaMul(cv, { x: rParse(String(row.gens[i][0])), y: rParse(String(row.gens[i][1])) }, k)); }); return bmTripleA(cv, Q); }
function bmOnEgg(x) { return rParse(String(x)).n < 0n; } // the bounded real component of E_N is exactly x < 0 (a2, a4 > 0)
// the point sum k_i P_i + T from table data, and its triple
function bmEval(N, row, ks, T) { const cv = bmCurve(N); let Q = T ? bmPoint(cv, T[0], T[1]) : [1n, 1n, 0n]; ks.forEach((k, i) => { if (k) Q = jAdd(cv, Q, jMul(cv, bmPoint(cv, row.gens[i][0], row.gens[i][1]), k)); }); return bmTriple(cv, Q); }
function bmTorsion(N, row) { // all torsion points, from the generators
  const cv = bmCurve(N); let pts = [[1n, 1n, 0n]]; const key = P => { if (P[2] === 0n) return 'O'; const Z2 = P[2] * P[2]; const g1 = bgcd(P[0], Z2), g2 = bgcd(P[1], Z2 * P[2]); return `${P[0] / g1}/${Z2 / g1},${P[1] / g2}/${Z2 * P[2] / g2}`; };
  for (const t of row.torsion || []) { const G = bmPoint(cv, t[0], t[1]); const seen = new Map(pts.map(p => [key(p), p])); for (const p of [...seen.values()]) { let q = p; for (let i = 0; i < 16; i++) { q = jAdd(cv, q, G); if (seen.has(key(q))) break; seen.set(key(q), q); } } pts = [...seen.values()]; }
  return { cv, pts };
}

/* ================= Elimination of variables that occur only linearly =================
   If every term containing a variable of L is (constant)·(that variable), the system reads A·ℓ = b(f) with A constant.
   Smith form U A V = diag(d_1, …, d_r): with ℓ = V w, d_i w_i = (U b)_i for i ≤ r, w_i free for i > r, and (U b)_i = 0 for i > r.
   When rank A = number of equations, every solution is: f with d_i | (U b)_i(f) (a congruence condition on f mod d_i), and
   w_i = (U b)_i(f)/d_i; over Q, every f.                                                                                       */
function smithForm(A0) {
  const m = A0.length, n = A0[0].length; const A = A0.map(r => r.slice());
  const U = [...Array(m).keys()].map(i => [...Array(m).keys()].map(j => i === j ? 1n : 0n)), V = [...Array(n).keys()].map(i => [...Array(n).keys()].map(j => i === j ? 1n : 0n));
  const swapR = (M, i, j) => { [M[i], M[j]] = [M[j], M[i]]; }, swapC = (M, i, j) => { for (const r of M) [r[i], r[j]] = [r[j], r[i]]; };
  const addR = (M, src, dst, q) => { for (let k = 0; k < M[0].length; k++) M[dst][k] -= q * M[src][k]; }, addC = (M, src, dst, q) => { for (const r of M) r[dst] -= q * r[src]; };
  const d = []; let t = 0;
  for (; t < Math.min(m, n); t++) {
    for (;;) {
      let best = null; for (let i = t; i < m; i++) for (let j = t; j < n; j++) if (A[i][j] !== 0n && (!best || babs(A[i][j]) < babs(A[best[0]][best[1]]))) best = [i, j];
      if (!best) return { U, V, d, r: t };
      swapR(A, t, best[0]); swapR(U, t, best[0]); swapC(A, t, best[1]); swapC(V, t, best[1]);
      let done = true; const p = A[t][t];
      for (let i = t + 1; i < m; i++) { const q = A[i][t] / p; if (q) { addR(A, t, i, q); addR(U, t, i, q); } if (A[i][t] !== 0n) done = false; }
      for (let j = t + 1; j < n; j++) { const q = A[t][j] / p; if (q) { addC(A, t, j, q); addC(V, t, j, q); } if (A[t][j] !== 0n) done = false; }
      if (done) break;
    }
    if (A[t][t] < 0n) { for (let k = 0; k < m; k++) U[t][k] = -U[t][k]; A[t][t] = -A[t][t]; }
    d.push(A[t][t]);
  }
  return { U, V, d, r: t };
}
function linearElim(P, opts = {}) {
  const n = P.vars.length, m = P.eqs.length; if (!P.ok || P.exclusions.length) return null;
  if (P.eqs.every(e => e.deg <= 1)) return null; // fully linear systems have their own solver
  const pure = [...Array(n).keys()].filter(i => P.eqs.every(e => e.terms.every(t => !t.e[i] || (t.e[i] === 1 && t.e.every((x, k) => k === i || !x)))) && P.eqs.some(e => e.terms.some(t => t.e[i])));
  if (!pure.length || pure.length === n) return null;
  const free = [...Array(n).keys()].filter(i => !pure.includes(i));
  const A = P.eqs.map(e => pure.map(i => { const t = e.terms.find(t => t.e[i] === 1); return t ? t.c : 0n; }));
  const key = e => e.join('.');
  const b = P.eqs.map(e => { const M = new Map(); for (const t of e.terms) if (!pure.some(i => t.e[i])) M.set(key(t.e), (M.get(key(t.e)) || 0n) - t.c); return M; }); // A ℓ = b(f)
  const { U, V, d, r } = smithForm(A);
  const c = U.map(row => { const M = new Map(); row.forEach((u, j) => { if (!u) return; for (const [k, v] of b[j]) M.set(k, (M.get(k) || 0n) + u * v); }); for (const [k, v] of M) if (!v) M.delete(k); return M; });
  const toTerms = M => [...M].map(([k, v]) => ({ c: v, e: k.split('.').map(Number) }));
  const cT = c.map(toTerms);
  const residual = []; for (let i = r; i < m; i++) if (c[i].size) residual.push(cT[i]); // equations left in the free variables alone
  const Dl = d.reduce((L, x) => x === 1n ? L : L / bgcd(L, x) * x, 1n);
  let good = null, classes = 1;
  if (P.domain === 'Z' && Dl > 1n && !residual.length) {
    const k = free.length; const total = Number(Dl) ** k; if (!(total <= (opts.maxClasses || 200000))) return { tooMany: true, pure, free, D: Dl };
    classes = total; good = [];
    const f = new Array(k).fill(0n); const x = new Array(n).fill(0n);
    for (let idx = 0; idx < total; idx++) {
      let q = idx; for (let j = 0; j < k; j++) { f[j] = BigInt(q % Number(Dl)); q = Math.floor(q / Number(Dl)); x[free[j]] = f[j]; }
      let ok = true; for (let i = 0; i < r; i++) if (d[i] !== 1n && evalTermsInt(cT[i], x) % d[i] !== 0n) { ok = false; break; }
      if (ok) good.push(f.slice());
    }
  }
  // ℓ_j = Σ_k V[j][k] w_k : w_k = c_k(f)/d_k (k < r), t_k (k ≥ r)
  const kern = pure.length - r;
  const ell = pure.map((_, j) => { const M = new Map(); let den = 1n; for (let k = 0; k < r; k++) den = den / bgcd(den, d[k]) * d[k];
    for (let k = 0; k < r; k++) { const s = V[j][k]; if (!s) continue; for (const [kk, v] of c[k]) M.set(kk, (M.get(kk) || 0n) + s * v * (den / d[k])); }
    for (const [kk, v] of M) if (!v) M.delete(kk);
    return { num: toTerms(M), den, t: [...Array(kern).keys()].map(k => V[j][r + k]) }; });
  const at = (fv, tv) => { const x = new Array(n).fill(0n); free.forEach((i, j) => { x[i] = fv[j]; }); const out = x.map(v => R(v));
    pure.forEach((i, j) => { let v = R(evalTermsInt(ell[j].num, x), ell[j].den); ell[j].t.forEach((s, k) => { v = radd(v, R(s * tv[k])); }); out[i] = v; }); return out; };
  return { pure, free, A, d, r, D: Dl, good, classes, kern, ell, at, residual, reduced: residual.length > 0, none: !!(good && !good.length) };
}

/* ================= Polynomial identities: parametric families from the literature =================
   Each family is proved on the spot: substituting it gives a polynomial in the parameters of degree at most `deg`,
   and it vanishes at (deg + 1) values of each parameter, so it vanishes identically.                              */
const IDENTITIES = [
  { id: 'trivcube', name: 'The trivial family', eq: 'x^3 + y^3 + z^3 = 1', params: ['t'], deg: 3, fam: { x: '1', y: 't', z: '-t' }, trivial: true, refs: [],
    text: 't³ + (−t)³ = 0, so one cube can carry the whole sum.' },
  { id: 'mahler', name: "Mahler's identity (1936)", eq: 'x^3 + y^3 + z^3 = 1', params: ['t'], deg: 12, fam: { x: '9t^4', y: '3t - 9t^4', z: '1 - 9t^3' }, refs: ['mahler36', 'mordell42', 'rowland05'],
    text: 'The first nontrivial polynomial family of solutions of x³ + y³ + z³ = 1. By scaling it also solves x³ + y³ + z³ = m³. Mordell (1942) showed that families of degree at most four like this one exist only when the right-hand side is a cube or twice a cube.' },
  { id: 'lehmer', name: "Lehmer's next family (1956)", eq: 'x^3 + y^3 + z^3 = 1', params: ['t'], deg: 30, fam: { x: '3888t^10 - 135t^4', y: '-3888t^10 - 1296t^7 - 81t^4 + 3t', z: '3888t^9 + 648t^6 - 9t^3 + 1' }, refs: ['lehmer56', 'paynevaserstein92', 'rowland05'],
    text: "Lehmer (1956) showed that there are infinitely many polynomial families. His recursion (with a = 2(216t⁶ − 1): xₖ₊₁ = a xₖ − xₖ₋₁ − 108t⁴, the same for y, and zₖ₊₁ = a zₖ − zₖ₋₁ + 216t⁶ + 4), started from Mahler's family at −t and at t, gives a new family at every step, the degree growing by 6; this is the next one, of degree 10. All of them lie in the plane z = 1 − 3t²(x + y). That plane meets the surface in the line x + y = 0, z = 1 (the trivial family) and in a conic, and the recursion moves along the conic as the solutions of a Pell equation do, here u² − 3(108t⁶ − 1)v² = 1 with solution (216t⁶ − 1, 12t³). The families do not give every solution: of the 33 solutions with |x| ≤ |y| ≤ |z| ≤ 10000, they give 13 (Rowland). Payne and Vaserstein (1992) found further polynomial families, and proved that no finite set of polynomial families gives all integer solutions. Whether every solution lies in some polynomial family is not known." },
  { id: 'werebrusow', name: "Werebrusow's identity (1908)", eq: 'x^3 + y^3 + z^3 = 2', params: ['t'], deg: 9, fam: { x: '1 + 6t^3', y: '1 - 6t^3', z: '-6t^2' }, refs: ['verebrusov08', 'mordell42', 'hblt93', 'rowland05'],
    text: 'A polynomial family for x³ + y³ + z³ = 2; by scaling it also solves x³ + y³ + z³ = 2m³. No second polynomial family is known for 2, but there are solutions outside this one: the first found was 1214928³ + 3480205³ + (−3528875)³ = 2 (Heath-Brown, Lioen and te Riele, 1993). Mordell (1942) showed that families of degree at most four exist only when the right-hand side is a cube or twice a cube, and Rowland’s search over n ≤ 1000 found no polynomial families for non-cubes other than 2 and 128 = 2·4³.' },
  { id: 'ryley', name: "Ryley's theorem (1825): every rational is a sum of three rational cubes", eq: 'x^3 + y^3 + z^3 = 0', anyConst: true, domain: 'Q', params: ['k'], deg: 27,
    fam: { x: '((9k^6 - 30d^2k^3 + d^4)(3k^3 + d^2) + 72d^4k^3)/(6kd(3k^3 + d^2)^2)', y: '(30d^2k^3 - 9k^6 - d^4)/(6kd(3k^3 + d^2))', z: '(18dk^5 - 6d^3k^2)/(3k^3 + d^2)^2' }, refs: ['ryley1825', 'richmond30', 'rowland05'],
    text: 'Here d is the right-hand side. Ryley, a Leeds schoolmaster, published the first proof in The Ladies’ Diary (1825), parametrizing rational solutions for every d rational solutions for every d; Richmond (1930) discusses the known formulas. The form shown is a one-parameter family in k.' },
  { id: 'ramanujan3', name: "Ramanujan's identity", eq: 'x^3 + y^3 + z^3 = w^3', params: ['s', 't'], deg: 6, fam: { x: '3s^2 + 5st - 5t^2', y: '4s^2 - 4st + 6t^2', z: '5s^2 - 5st - 3t^2', w: '6s^2 - 4st + 4t^2' }, refs: ['mathpages071'],
    text: 'A two-parameter family; with s = 1, t = 0 it gives 3³ + 4³ + 5³ = 6³. Moving one cube across gives families of equal sums of two cubes as well, 1729 = 1³ + 12³ = 9³ + 10³ among them.' },
  { id: 'eulerbinet', name: 'The Euler–Binet parametrization', eq: 'x^3 + y^3 + z^3 = w^3', params: ['s', 't'], deg: 12, fam: { x: '1 - (s - 3t)(s^2 + 3t^2)', y: '(s + 3t)(s^2 + 3t^2) - 1', z: '(s^2 + 3t^2)^2 - (s + 3t)', w: '(s^2 + 3t^2)^2 - (s - 3t)' }, refs: ['mathpages071'],
    text: 'Euler and Binet found the complete rational solution of x³ + y³ + z³ = w³; up to a common factor it takes this two-parameter form (as given by MathPages).' },
  { id: 'euler4', name: "Euler's family (1772), degree 7", eq: 'a^4 + b^4 = c^4 + d^4', params: ['t'], deg: 28,
    fam: { a: '2t(t^6 + 10t^4 + t^2 + 4) + (t^2 + 1)(18t^2 - t^4 - 1)', b: 't(t^2 + 1)(18t^2 - t^4 - 1) - 2(4t^6 + t^4 + 10t^2 + 1)', c: 't(t^2 + 1)(18t^2 - t^4 - 1) + 2(4t^6 + t^4 + 10t^2 + 1)', d: '2t(t^6 + 10t^4 + t^2 + 4) - (t^2 + 1)(18t^2 - t^4 - 1)' }, refs: ['euler1772', 'piezas1510'],
    text: 'Euler solved a⁴ + b⁴ = c⁴ + d⁴ in 1772, with parametric solutions of degrees 7 and 13; t = 3 gives, after removing a common factor, 158⁴ + 59⁴ = 133⁴ + 134⁴.' },
  { id: 'quartic433', name: 'A two-parameter identity for three fourth powers', eq: 'a^4 + b^4 + c^4 = d^4 + e^4 + f^4', params: ['x', 'y'], deg: 4, fam: { a: '17x - 63y', b: '23x + 57y', c: '40x - 6y', d: '17x + 63y', e: '23x - 57y', f: '40x + 6y' }, refs: ['simul2206'],
    text: 'Here a + b = c and d + e = f; a classical family (quoted in the reference).' },
  { id: 'gaussian', name: 'Cubes of Gaussian integers', eq: 'x^2 + y^2 = z^3', params: ['a', 'b'], deg: 6, fam: { x: 'a(a^2 - 3b^2)', y: 'b(3a^2 - b^2)', z: 'a^2 + b^2' }, refs: [],
    text: '(a + bi)³ = a(a² − 3b²) + b(3a² − b²)i; taking norms gives x² + y² = (a² + b²)³.' },
  { id: 'quart2', name: 'An identity for three fourth powers summing to twice a square', eq: 'x^4 + y^4 + z^4 = 2w^2', params: ['a', 'b'], deg: 4, fam: { x: 'a', y: 'b', z: 'a + b', w: 'a^2 + ab + b^2' }, refs: [],
    text: 'A classical identity: both sides equal 2(a⁴ + 2a³b + 3a²b² + 2ab³ + b⁴).' },
  { id: 'harmonic', name: 'The harmonic equation 1/x + 1/y = 1/z', eq: '1/x + 1/y = 1/z', params: ['a', 'b'], deg: 4, fam: { x: 'a(a + b)', y: 'b(a + b)', z: 'ab' }, refs: ['dickson2'],
    text: 'Every positive solution is k·(a(a + b), b(a + b), ab) with a, b coprime and k ≥ 1: write g = gcd(x, y), x = g·a′, y = g·b′; then z(a′ + b′) = g·a′b′ and a′ + b′ is prime to a′b′, so a′ + b′ divides g. The same family, with signs, gives all nonzero integer solutions.' },
  { id: 'invpyth', name: 'The inverse Pythagorean equation', eq: '1/x^2 + 1/y^2 = 1/z^2', params: ['a', 'b'], deg: 16, fam: { x: '2ab(a^2 + b^2)', y: '(a^2 - b^2)(a^2 + b^2)', z: '2ab(a^2 - b^2)' }, refs: ['dickson2'],
    text: 'From a Pythagorean triple: 1/x² + 1/y² = 1/z² means x² + y² = (xy/z)². With a = 2, b = 1: 1/20² + 1/15² = 1/12².' },
  { id: 'erdosstraus3', name: 'An Erdős–Straus identity', eq: '4/n = 1/x + 1/y + 1/z', params: ['m'], deg: 6, fam: { n: '4m + 3', x: 'm + 1', y: '2(m + 1)(4m + 3)', z: '2(m + 1)(4m + 3)' }, refs: ['elsholtztao'],
    text: '4/(4m + 3) = 1/(m + 1) + 1/((m + 1)(4m + 3)), and the last term splits as two halves. Families like this cover every n outside a few residue classes modulo 840; whether every n ≥ 2 has a solution is the open Erdős–Straus conjecture (checked to 10¹⁸).' },
  { id: 'cubesq', name: 'Scaling a sum of two cubes', eq: 'x^3 + y^3 = z^2', params: ['a', 'b'], deg: 12, fam: { x: 'a(a^3 + b^3)', y: 'b(a^3 + b^3)', z: '(a^3 + b^3)^2' }, refs: [],
    text: 'With s = a³ + b³: (as)³ + (bs)³ = s⁴ = (s²)².' }
];
function exprEval(src, env) { // + - * / ^ ( ), numbers, one-letter names, implicit products; exact rationals
  const tk = src.replace(/\s+/g, '').match(/\d+|[a-z]|[-+*/^()]/gi) || []; let i = 0;
  const peek = () => tk[i], next = () => tk[i++];
  function atom() { const s = next(); if (s === '(') { const v = expr(); next(); return v; } if (/^\d+$/.test(s)) return R(BigInt(s)); if (s in env) return env[s]; throw new Error('unknown ' + s); }
  function power() { let v = atom(); if (peek() === '^') { next(); const e = +next(); v = rpow(v, e); } return v; }
  function unary() { if (peek() === '-') { next(); return rneg(unary()); } if (peek() === '+') { next(); return unary(); } return power(); }
  function term() { let v = unary(); for (;;) { const s = peek(); if (s === '*') { next(); v = rmul(v, unary()); } else if (s === '/') { next(); v = rdiv(v, unary()); } else if (s !== undefined && (s === '(' || /^[a-z0-9]/i.test(s))) v = rmul(v, unary()); else return v; } }
  function expr() { let v = term(); for (;;) { const s = peek(); if (s === '+') { next(); v = radd(v, term()); } else if (s === '-') { next(); v = rsub(v, term()); } else return v; } }
  return expr();
}
const identityProblems = (() => { let c = null; return () => c || (c = IDENTITIES.map(f => ({ f, P: buildProblem([f.eq], { domain: 'Z' }) }))); })();
function rationalRoot(q, d) { const s = q.n < 0n ? -1n : 1n; if (s < 0n && d % 2 === 0) return null; const a = exactRoot(s * q.n, d), b = exactRoot(q.d, d); return a === null || b === null ? null : R(s * a, b); }
/* Do infinitely many members of a parametric family meet the problem's constraints (positive, nonneg, nonzero,
   distinct, primitive)? Proved along a ray of the parameters, where every coordinate is a polynomial in one integer T:
   Newton differences at T = 0..N give each coordinate exactly (one extra point confirms the degree), and the top
   nonzero difference gives the sign of its leading term, hence the sign for all large T in that direction. */
function consInfinite(P, f, at, homZ, names) {
  const C = P.constraints, n = P.vars.length;
  if (!(C.positive || C.nonneg || C.nonzero || C.distinct || C.primitive)) return { ok: true, why: '' };
  if (C.primitive && P.domain === 'Z' && !homZ) return { ok: false, why: '' }; // gcd conditions along a ray: not attempted
  const rays = f.params.length === 1 ? [[[1, 0]]] : [[[1, 0], [0, 1]], [[0, 1], [1, 0]], [[1, 0], [0, -1]], [[0, 1], [-1, 0]], [[1, 0], [1, 1]], [[1, 0], [1, -1]], [[1, 0], [0, 2]], [[0, 1], [2, 0]]];
  const N = f.deg + 2;
  for (const ray of rays) {
    const par = T => ray.map(([a, b]) => a * T + b); // parameter j = a_j T + b_j
    let vals; try { vals = []; for (let T = 0; T <= N; T++) vals.push(at(par(T))); } catch (e) { continue; } // a pole on the ray
    if (P.domain === 'Z' && !homZ && !vals.every(u => u.every(x => x.d === 1n))) continue; // integer-valued at N+1 consecutive T: integer for all T
    const polys = []; let bad = false; // for each coordinate (and each difference), its top Newton difference
    const lead = col => { let d = col, top = null, k = -1; // top nonzero Newton difference
      for (let j = 0; d.length && d.some(x => x.n !== 0n); j++) { top = d[0]; k = j; const p = d; d = p.slice(1).map((x, i) => rsub(x, p[i])); }
      if (k >= N) bad = true; // not a polynomial of degree < N along this ray
      return top === null ? { zero: true } : { zero: false, k, s: top.n > 0n ? 1 : -1, cst: k === 0 }; };
    for (let i = 0; i < n; i++) polys.push(lead(vals.map(u => u[i])));
    const diffs = []; if (C.distinct) for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) diffs.push(lead(vals.map(u => rsub(u[i], u[j]))));
    if (bad) continue;
    if (polys.every(q => q.zero || q.cst)) continue; // constant along the ray: one member only
    if (C.primitive || homZ) { // proportional tuples give the same primitive solution: need a non-constant ratio
      const ref = vals.find(u => u.some(x => x.n !== 0n)); let varies = false; // some 2x2 minor against a reference tuple is not identically zero
      if (ref) for (const u of vals) for (let i = 0; i < n && !varies; i++) for (let j = i + 1; j < n && !varies; j++) if (rsub(rmul(u[i], ref[j]), rmul(u[j], ref[i])).n !== 0n) varies = true;
      if (!varies) continue; }
    for (const dir of [1, -1]) {
      const sg = q => q.zero ? 0 : q.s * (dir < 0 && q.k % 2 ? -1 : 1);
      if (C.positive && !polys.every(q => sg(q) > 0)) continue;
      if (C.nonneg && !polys.every(q => sg(q) >= 0)) continue;
      if (C.nonzero && polys.some(q => q.zero)) continue;
      if (C.distinct && diffs.some(q => q.zero)) continue;
      const pv = f.params.length === 1 ? `${names[0]} \\to ${dir > 0 ? '+' : '-'}\\infty` : `(${names.join(', ')}) = (${par(0).map((b, j) => { const a = ray[j][0] * dir; return a === 0 ? String(b) : `${a === 1 ? '' : a === -1 ? '-' : a}T${b ? (b > 0 ? ' + ' + b : ' - ' + -b) : ''}`; }).join(', ')})$ with $T \\to +\\infty`;
      return { ok: true, why: `along $${pv}$, every coordinate is a polynomial in the parameter, and the leading terms show that all but finitely many of these members meet the constraints` };
    }
  }
  return { ok: false, why: '' };
}
function matchIdentities(P, opts = {}) {
  if (!P.ok || P.eqs.length !== 1) return [];
  const out = []; const n = P.vars.length; const ue = P.eqs[0];
  const uConst = ue.terms.find(t => t.e.every(x => !x)); const cu = uConst ? uConst.c : 0n; const uNon = ue.terms.filter(t => t !== uConst);
  const odd = [...Array(n).keys()].filter(i => uNon.some(t => t.e[i] % 2 === 1));
  for (const { f, P: F } of identityProblems()) {
    if (f.domain && f.domain !== P.domain) continue;
    if (!F.ok || F.vars.length !== n) continue;
    const fe = F.eqs[0]; const fConst = fe.terms.find(t => t.e.every(x => !x)); const cc = fConst ? fConst.c : 0n; const fNon = fe.terms.filter(t => t !== fConst);
    if (fNon.length !== uNon.length || fe.deg !== ue.deg) continue;
    const fMap = new Map(fNon.map(t => [t.e.join('.'), t.c]));
    const homDeg = fNon.every(t => tdeg(t) === fe.deg) ? fe.deg : 0;
    let hit = null;
    search: for (let mask = 0; mask < (1 << odd.length); mask++) for (const perm of perms(n)) { // catalog var i <-> user var perm[i]
      let lam = null; let ok = true;
      for (const t of uNon) { const e = perm.map(ui => t.e[ui]); let c = t.c; odd.forEach((ui, b) => { if ((mask >> b & 1) && t.e[ui] % 2) c = -c; });
        const fc = fMap.get(e.join('.')); if (fc === undefined) { ok = false; break; }
        const l = R(c, fc); if (!lam) lam = l; else if (l.n !== lam.n || l.d !== lam.d) { ok = false; break; } }
      if (!ok) continue;
      // constants: user G_u + cu = 0 with G_u = lam·G_c(perm, signs); catalog G_c + cc = 0 (or G_c = d for anyConst)
      let mu = R(1n), dval = null;
      if (f.anyConst) { if (cu === 0n) continue; dval = rdiv(R(-cu), lam); }
      else if (cc === 0n) { if (cu !== 0n) continue; }
      else { if (cu === 0n) continue; const ratio = rdiv(R(cu), rmul(lam, R(cc))); if (ratio.n === ratio.d) mu = R(1n); else { if (!homDeg) continue; const m = rationalRoot(ratio, homDeg); if (!m) continue; if (P.domain === 'Z' && m.d !== 1n) continue; mu = m; } }
      const sgn = new Array(n).fill(1n); odd.forEach((ui, b) => { if (mask >> b & 1) sgn[perm.indexOf(ui)] = -1n; });
      hit = { perm, sgn, mu, dval }; break search;
    }
    if (!hit) continue;
    const catVars = F.vars;
    const at = vals => { const env = {}; f.params.forEach((p, i) => { env[p] = R(BigInt(vals[i])); }); if (hit.dval) env.d = hit.dval; const u = new Array(n);
      catVars.forEach((v, i) => { const x = exprEval(f.fam[v], env); u[hit.perm[i]] = rmul(R(hit.sgn[i]), rmul(hit.mu, x)); }); return u; };
    // proof: deg+1 values per parameter (a grid for two parameters)
    const pts = []; const N = f.deg + 1;
    if (f.params.length === 1) for (let t = 1; pts.length < N && t < 4 * N + 10; t++) pts.push([t]);
    else for (let a = 1; a <= N; a++) for (let b = 1; b <= N; b++) pts.push([a, b]);
    let proved = true, used = 0;
    for (const v of pts) { let u; try { u = at(v); } catch (e) { continue; } // a pole
      used++; if (!P.eqs.every(e => evalTermsRat(e.terms, u).n === 0n)) { proved = false; break; } } // the identity itself; constraints only filter members
    if (!proved || (f.params.length === 1 && used < N)) continue;
    const mem = [], memPar = []; const seen = new Set(); const cand = f.params.length === 1 ? [[1], [2], [-1], [3], [-2], [4], [5], [-3]] : [[1, 0], [1, 1], [2, 1], [1, 2], [3, 1], [1, -1], [3, 2], [2, -1], [1, 3]];
    const homZ = P.domain === 'Z' && P.eqs.every(e => isHomog(e)); let ed = null; try { ed = eslpData(P); } catch (e) { ed = null; }
    const addMem = v => { let u; try { u = at(v); } catch (e) { return; } if (homZ && u.every(x => x.d === 1n)) { const g = u.reduce((g, x) => bgcd(g, x.n), 0n); if (g > 1n) u = u.map(x => R(x.n / g)); }
      const us = u.map(rstr); let k = us.join(','); if (ed) { const ek = eslpKey(ed, us); if (ek.trivial) return; k = ek.key; } // equal sums: skip trivial ones and rearrangements
      if (seen.has(k) || !verify(P, u).ok) return; seen.add(k); mem.push(us); memPar.push(v.slice()); };
    for (const v of cand) addMem(v);
    if (mem.length < 4) { // constraints (e.g. positive) can exclude the small parameters: scan a little further
      const grid = []; if (f.params.length === 1) for (let t = -40; t <= 40; t++) grid.push([t]); else for (let a = -12; a <= 12; a++) for (let b = -12; b <= 12; b++) if (bgcd(BigInt(a), BigInt(b)) === 1n) grid.push([a, b]);
      grid.sort((x, y) => x.reduce((m, v) => Math.max(m, Math.abs(v)), 0) - y.reduce((m, v) => Math.max(m, Math.abs(v)), 0));
      for (const v of grid) { if (mem.length >= 6) break; addMem(v); } }
    // display: each user variable as ± mu · (expression)
    const fresh = ['s', 't', 'u', 'v', 'm', 'n', 'k', 'p', 'q'].filter(c => !P.vars.includes(c) && c !== 'd'); // parameters must not look like the user's variables
    const pmap = {}; f.params.forEach(p => { pmap[p] = P.vars.includes(p) ? fresh.find(c => !f.params.includes(c) && !Object.values(pmap).includes(c)) : p; });
    const cinf = consInfinite(P, f, at, homZ, f.params.map(p => pmap[p]));
    const texOf = s => s.replace(/[a-z]/g, c => pmap[c] || c).replace(/\*/g, '').replace(/\^(\d+)/g, '^{$1}').replace(/\//g, ' / ');
    const coords = new Array(n); catVars.forEach((v, i) => { let s = texOf(f.fam[v]); let m = rmul(hit.mu, R(hit.sgn[i]));
      if (s.startsWith('-') && /^-[a-z0-9^{}]+$/i.test(s)) { s = s.slice(1); m = rneg(m); }
      const one = m.n === m.d, mone = m.n === -m.d, ms = rstr(m.n < 0n ? rneg(m) : m), neg = m.n < 0n;
      if (/^\d+$/.test(s)) s = rstr(rmul(m, R(BigInt(s))));
      else { const simple = /^[a-z0-9^{}]+$/i.test(s); const body = simple ? s : `(${s})`;
        s = one ? s : mone ? '-' + body : (neg ? '-' : '') + ms + (/^\d/.test(body) ? '\\cdot ' : '') + body; }
      coords[hit.perm[i]] = s; });
    out.push({ id: f.id, name: f.name, text: f.text, refs: f.refs, trivial: !!f.trivial, params: f.params.map(p => pmap[p]), renamed: f.params.some(p => pmap[p] !== p) ? f.params.slice() : null, deg: f.deg, mu: rstr(hit.mu), dval: hit.dval ? rstr(hit.dval) : null, coordsTex: coords, members: mem, memberParams: memPar, checked: used, consInf: cinf.ok, consWhy: cinf.why });
  }
  return out;
}

/* ================= Binary quadratic equations: complete solution (after Lagrange, Gauss, Matthews, Alpern) =================
   a x^2 + b xy + c y^2 + d x + e y + f = 0 over Z, D = b^2 - 4ac >= 0.
   With u = 2ax + by + d, v = Dy + g, g = bd - 2ae, K = d^2 - 4af:  4aF = u^2 - (Dy^2 + 2gy + K),
   and for D != 0:  4aD F = D u^2 - v^2 + N,  N = g^2 - D K.  So F = 0  <=>  v^2 - D u^2 = N.        */
function sqrtUnitPP(Du, p, k) { // z^2 = Du mod p^k with p not dividing Du
  const m = p ** BigInt(k); Du = ((Du % m) + m) % m; const out = [];
  if (m <= 300000n) { for (let z = 0n; z < m; z++) if (z * z % m === Du) out.push(z); return out; }
  if (p === 2n) { if (Du % 8n !== 1n) return []; let z = 1n; for (let j = 3; j < k; j++) if ((z * z - Du) % (2n ** BigInt(j + 1)) !== 0n) z += 2n ** BigInt(j - 1);
    const h = 2n ** BigInt(k - 1); return [...new Set([z, m - z, (z + h) % m, (m - z + h) % m].map(String))].map(BigInt); }
  if (modpow(Du % p, (p - 1n) / 2n, p) !== 1n) return [];
  let Q = p - 1n, Sx = 0n; while (Q % 2n === 0n) { Q /= 2n; Sx++; }
  let zq = 2n; while (modpow(zq, (p - 1n) / 2n, p) !== p - 1n) zq++;
  let M = Sx, c = modpow(zq, Q, p), t = modpow(Du % p, Q, p), R = modpow(Du % p, (Q + 1n) / 2n, p);
  while (t !== 1n) { let i = 0n, t2 = t; while (t2 !== 1n) { t2 = t2 * t2 % p; i++; } const bb = modpow(c, 2n ** (M - i - 1n), p); M = i; c = bb * bb % p; t = t * c % p; R = R * bb % p; }
  let z = R, pk = p; for (let j = 1; j < k; j++) { pk *= p; const inv = modInv(2n * z % pk, pk); z = ((z - (z * z - Du) % pk * inv) % pk + pk) % pk; }
  return [z, (m - z) % m];
}
function sqrtModPP(D, p, k) { // all z mod p^k with z^2 = D
  const m = p ** BigInt(k); const Dm = ((D % m) + m) % m;
  if (m <= 300000n) { const out = []; for (let z = 0n; z < m; z++) if (z * z % m === Dm) out.push(z); return out; }
  if (Dm === 0n) { const c = Math.ceil(k / 2), pc = p ** BigInt(c), cnt = p ** BigInt(k - c); if (cnt > 200000n) throw new Error('TIMEOUT:too many square roots modulo ' + m); const out = []; for (let j = 0n; j < cnt; j++) out.push(j * pc); return out; }
  const e = vp(Dm, p); if (e % 2) return [];
  const h = e / 2, ph = p ** BigInt(h), kk = k - e, pkk = p ** BigInt(kk);
  const ws = sqrtUnitPP(Dm / p ** BigInt(e), p, kk); if (BigInt(ws.length) * ph > 200000n) throw new Error('TIMEOUT:too many square roots modulo ' + m);
  const out = []; for (const w0 of ws) for (let t = 0n; t < ph; t++) out.push(ph * (w0 + t * pkk) % m); return out;
}
function sqrtModAll(D, fac) { // z mod m (m = prod of fac) with z^2 = D; fac: Map p -> k
  let res = [[0n, 1n]];
  for (const [p, k] of fac) {
    const pk = p ** BigInt(k); const roots = sqrtModPP(D, p, k); if (!roots.length) return [];
    const nxt = [];
    for (const [r, m] of res) for (const s of roots) { // CRT
      const inv = modpow(m % pk, pk / p * (p - 1n) - 1n, pk); const t = ((s - r) % pk + pk) % pk * inv % pk; nxt.push([r + m * t, m * pk]);
      if (nxt.length > 200000) throw new Error('too many square roots');
    }
    res = nxt;
  }
  return res.map(x => x[0]);
}
function floorDivQ(P, s, Q) { // floor((P + sqrt D)/Q), s = isqrt(D), D not a square
  if (Q > 0n) { const n = P + s; return n >= 0n ? n / Q : -((-n + Q - 1n) / Q); }
  const n = -P - s - 1n, q = -Q; return n >= 0n ? n / q : -((-n + q - 1n) / q);
}
function genPellFundamentals(D, N, unit, deadline) { // LMM algorithm (Robertson's PQa formulation): one solution per class of v^2 - D u^2 = N
  const fN = factor(N, deadline ? Math.max(200, deadline - Date.now()) : 1500); if (!fN.complete) throw new Error(deadline && Date.now() > deadline ? 'TIMEOUT:factoring N = ' + N : 'could not factor N');
  const s = isqrt(D); const out = [];
  const exps = [...fN.f.entries()];
  const fs = [[1n, new Map()]]; // f with f^2 | N
  for (const [p, k] of exps) { const cur = fs.slice(); for (const [f0, mp] of cur) for (let j = 1; 2 * j <= k; j++) { const m2 = new Map(mp); m2.set(p, j); fs.push([f0 * p ** BigInt(j), m2]); } }
  for (const [f, used] of fs) {
    const m = N / (f * f), am = babs(m);
    const mf = new Map(); for (const [p, k] of exps) { const kk = k - 2 * (used.get(p) || 0); if (kk > 0) mf.set(p, kk); }
    const zs = am === 1n ? [0n] : sqrtModAll(D, mf).map(z => (z > am / 2n ? z - am : z));
    for (const z of zs) {
      let P = z, Q = am; let G2 = -P, G1 = Q, B2 = 1n, B1 = 0n; const seen = new Set(); let found = null;
      for (let i = 0; deadline ? true : i < 100000; i++) {
        if (deadline && (i & 1023) === 1023 && Date.now() > deadline) throw new Error('TIMEOUT:the continued fractions of the LMM algorithm');
        if (i >= 1) { if (Q === 1n || Q === -1n) { found = [G1, B1]; break; } const key = P + ',' + Q; if (seen.has(key)) break; seen.add(key); }
        const a = floorDivQ(P, s, Q);
        const G = a * G1 + G2, B = a * B1 + B2; G2 = G1; G1 = G; B2 = B1; B1 = B;
        const P1 = a * Q - P; const Q1 = (D - P1 * P1) / Q; P = P1; Q = Q1;
      }
      if (!found) continue;
      let [r, t] = found; const nrm = r * r - D * t * t;
      if (nrm === m) out.push([f * r, f * t]);
      else if (nrm === -m && unit.minusOne) { const { x: T, y: U } = unit.minusOne; out.push([f * (r * T + t * U * D), f * (r * U + t * T)]); }
    }
  }
  return out;
}
function lfTex(terms, k = 0n) { let s = ''; for (const [co, v] of terms) { if (co === 0n) continue; const a1 = babs(co); s += (s ? (co < 0n ? ' - ' : ' + ') : (co < 0n ? '-' : '')) + (a1 === 1n ? '' : a1) + v; } if (k !== 0n) s += s ? (k < 0n ? ' - ' : ' + ') + babs(k) : String(k); return s || '0'; }
function solveBinQuad(dat, opts = {}) {
  try { return solveBinQuad0(dat, opts); } catch (err) { const m = String(err && err.message || err); if (m.startsWith('TIMEOUT:')) return { timeout: m.slice(8) }; throw err; }
}
function solveBinQuad0(dat, opts = {}) {
  let { a, b, c, d, e, f } = dat; let swap = false;
  if (a === 0n && c !== 0n) { swap = true; [a, c] = [c, a]; [d, e] = [e, d]; }
  const D = b * b - 4n * a * c; if (D < 0n) return null;
  const X = swap ? opts.Y || 'y' : opts.X || 'x', Y = swap ? opts.X || 'x' : opts.Y || 'y';
  const out = (pt) => swap ? [pt[1], pt[0]] : pt; // back to the caller's (var i, var j)
  const size = pt => { const p = babs(pt[0]), q = babs(pt[1]); return p > q ? p : q; };
  const res = { D, points: [], families: [], steps: [], swap };
  { const g0 = b * d - 2n * a * e; res.ctx = { a, b, d, g: g0, D, swap }; }
  const lineFamilies = (lines) => { // A x + B y + C = 0 over Z
    for (const [A, B, C] of lines) {
      if (A === 0n && B === 0n) continue;
      const L = solveLinearZ([[A, B]], [-C]); if (!L) continue;
      const [x0, y0] = L.particular, [p, q] = L.basis[0];
      res.families.push({ type: 'line', fx: { c: [0n, p, x0], dn: 1n }, fy: { c: [0n, q, y0], dn: 1n }, tex: `(${X}, ${Y}) = (${linTex(x0, p)},\\ ${linTex(y0, q)})` });
    }
  };
  const linTex = (c0, c1) => { const t = c1 === 0n ? '' : (c1 === 1n ? 't' : c1 === -1n ? '-t' : c1 + 't'); if (c0 === 0n) return t || '0'; return c0 + (t ? (t.startsWith('-') ? ' - ' + t.slice(1) : ' + ' + t) : ''); };
  if (a === 0n) { // c = 0 too: b xy + d x + e y + f = 0  <=>  (bx + e)(by + d) = de - bf
    const M = d * e - b * f;
    res.steps.push(`${b === 1n ? 'Rewrite it as' : `Multiplying by $${b}$ gives`} $(${lfTex([[b, X]], e)})(${lfTex([[b, Y]], d)}) = ${M}$.`);
    if (M === 0n) { res.kind = 'lines'; lineFamilies([[b, 0n, e], [0n, b, d]]); res.how = 'the equation factors into two lines'; }
    else { const fm = factor(M); if (!fm.complete) return null; res.kind = 'finite'; for (const p of divisorsOf(fm)) for (const sg of [1n, -1n]) { const p1 = sg * p, q1 = M / p1; if ((p1 - e) % b === 0n && (q1 - d) % b === 0n) res.points.push(out([(p1 - e) / b, (q1 - d) / b])); } res.how = `a product of two linear factors equals ${M}, so each factor divides ${M}`; }
    return finishBQ(res);
  }
  const g = b * d - 2n * a * e, K = d * d - 4n * a * f;
  if (D === 0n) { // parabolic: u^2 = 2g y + K, u = 2ax + by + d
    res.steps.push(`With $u = ${lfTex([[2n * a, X], [b, Y]], d)}$, multiplying by $${4n * a}$ gives $u^2 = ${lfTex([[2n * g, Y]], K)}$.`);
    if (g === 0n) { res.kind = 'lines'; if (K < 0n || !isSquare(K)) { res.how = `u² = ${K} has no integer solutions`; return finishBQ(res); } const r = isqrt(K); lineFamilies(r === 0n ? [[2n * a, b, d]] : [[2n * a, b, d - r], [2n * a, b, d + r]]); res.how = `the equation is ${r === 0n ? 'a double line' : 'two parallel lines'} u = ${r === 0n ? '0' : '±' + r}`; return finishBQ(res); }
    const M = babs(4n * a * g); if (M > 4000000n) return null;
    res.kind = 'parabolic';
    const good = r => { const yn = r * r - K; if (yn % (2n * g) !== 0n) return false; const y = yn / (2n * g); return (r - b * y - d) % (2n * a) === 0n; };
    const pat = []; for (let r = 0n; r < M; r++) pat.push(good(r));
    let Mq = M; for (let k = 1n; k <= M; k++) if (M % k === 0n && pat.every((v, n) => v === pat[Number(BigInt(n) % k)])) { Mq = k; break; }
    const Mfull = M; { const M = Mq; void Mfull;
    for (let r = 0n; r < M; r++) {
      if (!pat[Number(r)]) continue;
      // u = r + M t:  y = (M^2 t^2 + 2rM t + r^2 - K)/(2g),  x = (u - b y - d)/(2a)
      const den = 2n * g; const yc = [M * M, 2n * r * M, r * r - K]; // over den
      const xc = [-b * yc[0], M * den - b * yc[1], (r - d) * den - b * yc[2]]; const xden = 2n * a * den; // x = xc/xden
      const ev = (cs, dn, t) => (cs[0] * t * t + cs[1] * t + cs[2]) / dn;
      let fx = { c: xc, dn: xden }, fy = { c: yc, dn: den };
      // if one coordinate is +-t + const, use that coordinate itself as the parameter
      const asParam = (p, q) => { if (p.c[0] !== 0n || babs(p.c[1]) !== babs(p.dn) || p.c[2] % p.dn !== 0n) return null; const sg = p.c[1] / p.dn, c0 = p.c[2] / p.dn; // p = sg t + c0, t = sg (p - c0)
        const [A, B, C] = q.c; return { c: [A, -2n * A * c0 + B * sg, A * c0 * c0 - B * sg * c0 + C], dn: q.dn }; };
      let tex;
      const ny = asParam(fx, fy), nx = ny ? null : asParam(fy, fx);
      if (ny) { tex = `${X} = t,\\quad ${Y} = ${polyTex(ny.c, ny.dn)}`; fx = { c: [0n, 1n, 0n], dn: 1n }; fy = ny; }
      else if (nx) { tex = `${X} = ${polyTex(nx.c, nx.dn)},\\quad ${Y} = t`; fx = nx; fy = { c: [0n, 1n, 0n], dn: 1n }; }
      else { tex = `${X} = ${polyTex(xc, xden)},\\quad ${Y} = ${polyTex(yc, den)}`; }
      res.families.push({ type: 'poly', fx, fy, tex });
    } }
    res.how = res.families.length ? `$u$ must satisfy $u^2 \\equiv ${K} \\pmod{${babs(2n * g)}}$, and whether $${X}, ${Y}$ are integers depends only on $u \\bmod ${Mq}$, so each good residue class of $u$ gives a family` : `no residue of $u$ modulo ${Mq} gives integers $${X}, ${Y}$`;
    return finishBQ(res);
  }
  const N = g * g - D * K;
  res.steps.push(`Put $u = ${lfTex([[2n * a, X], [b, Y]], d)}$ and $v = ${lfTex([[D, Y]], g)}$. Multiplying the equation by $${4n * a * D}$ turns it into $v^2 - ${D}u^2 = ${N}$.`);
  const toXY = ([v, u]) => { const yn = v - g; if (yn % D !== 0n) return null; const y = yn / D; const xn = u - b * y - d; if (xn % (2n * a) !== 0n) return null; return [xn / (2n * a), y]; };
  if (isSquare(D)) {
    const s = isqrt(D);
    if (N === 0n) { res.kind = 'lines'; lineFamilies([[2n * a * s, b * s - D, d * s - g], [-2n * a * s, -b * s - D, -d * s - g]]); res.how = `v² = ${D}u² splits into the two lines v = ±${s}u`; return finishBQ(res); }
    const fm = factor(N); if (!fm.complete) return null; res.kind = 'finite';
    const seen = new Set();
    for (const p of divisorsOf(fm)) for (const sg of [1n, -1n]) { const p1 = sg * p, q1 = N / p1; if ((p1 + q1) % 2n !== 0n || (q1 - p1) % (2n * s) !== 0n) continue; const v = (p1 + q1) / 2n, u = (q1 - p1) / (2n * s); const xy = toXY([v, u]); if (xy) { const k = xy.join(); if (!seen.has(k)) { seen.add(k); res.points.push(out(xy)); } } }
    res.how = `$D = ${D}$ is a square, so $(v - ${s}u)(v + ${s}u) = ${N}$ and both factors divide ${N}`;
    return finishBQ(res);
  }
  if (N === 0n) { res.kind = 'finite'; const xy = toXY([0n, 0n]); if (xy) res.points.push(out(xy)); res.how = `v² = ${D}u² forces u = v = 0 since ${D} is not a square`; return finishBQ(res); }
  const DL = opts.deadline; const tick = (what) => { if (DL && Date.now() > DL) throw new Error('TIMEOUT:' + what); };
  const unit = pellFundamental(D, DL); if (!unit) return null;
  const E = [unit.x, unit.y]; const mul = ([v, u], [T, U]) => [v * T + D * u * U, v * U + u * T];
  const fund = genPellFundamentals(D, N, unit, DL);
  res.kind = 'pell'; res.N = N; res.unit = E; res.fund = fund;
  // Work in doubled coordinates (V, U) = (2v, 2u) so that half-units (t + w sqrt D)/2 with t^2 - D w^2 = 4 act integrally.
  const mulH = ([V, W], [t, w]) => [(V * t + D * W * w) / 2n, (V * w + W * t) / 2n];
  const toXYd = ([V, W]) => (V % 2n !== 0n || W % 2n !== 0n) ? null : toXY([V / 2n, W / 2n]);
  // period of the unit modulo |2aD| (x, y integral depends on (v, u) mod |2aD|)
  const Mod = babs(2n * a * D); const fMod = factor(Mod, DL ? Math.max(200, DL - Date.now()) : 1500); if (!fMod.complete) throw new Error('TIMEOUT:factoring ' + Mod);
  const L = unitOrder(E, D, fMod, DL); // exact order of E in (Z[sqrt D]/Mod)^x
  // the smallest automorph: eta = (t + w sqrt D)/2 of norm 1; either eta = E or eta^3 = E
  let eta = [2n * E[0], 2n * E[1]], per = 1;
  tick('the smallest automorph');
  if (D % 4n === 1n) { const c0 = icbrt(2n * E[0]); for (let t = c0 - 2n; t <= c0 + 2n; t++) { if (t <= 2n || t % 2n === 0n) continue; const w2 = t * t - 4n; if (w2 % D !== 0n || !isSquare(w2 / D)) continue; const wq = isqrt(w2 / D); let z = [2n, 0n]; for (let k = 0; k < 3; k++) z = mulH(z, [t, wq]); if (z[0] === 2n * E[0] && z[1] === 2n * E[1]) { eta = [t, wq]; per = 3; break; } } }
  else if (D % 4n === 0n) { const p4 = pellFundamental(D / 4n, DL); if (p4 && p4.x < E[0]) { const cand = [2n * p4.x, p4.y]; let z = [2n, 0n], k = 0; while (k < 64 && z[0] < 2n * E[0]) { z = mulH(z, cand); k++; } if (z[0] === 2n * E[0] && z[1] === 2n * E[1]) { eta = cand; per = k; } } }
  const PnB = L * BigInt(per), Pn = PnB <= 3000n ? Number(PnB) : Infinity; const pats = [];
  for (const [r0, s0] of fund) for (const sg of [1n, -1n]) pats.push({ z0: [2n * sg * r0, 2n * sg * s0], pat: [] });
  let step = null;
  if (Pn <= 3000 && !opts.forceLocal) { // exact pattern over powers of eta
    for (const p of pats) { let z = p.z0; for (let n = 0; n < Pn; n++) { p.pat.push(!!toXYd(z)); z = mulH(z, eta); } }
    step = eta;
  } else { // large period: whether x, y are integers is a condition prime by prime (CRT); find each prime's own period
    const locals = [];
    for (const [p] of fMod.f) {
      const eD = vp(D, p), e2 = vp(2n * a, p), mp = p ** BigInt(eD + e2), pD = p ** BigInt(eD), p2 = p ** BigInt(e2);
      const Dp = D / pD; const inv = e2 ? modInv(((Dp % p2) + p2) % p2, p2) : 0n;
      const okp = ([v, u]) => { if (((v - g) % pD + pD) % pD !== 0n) return false; if (!e2) return true; const y = (v - g) / pD * inv; return (((u - b * y - d) % p2) + p2) % p2 === 0n; };
      // primes not dividing 2a: only v mod p^eD matters, and v_n = r T^n there with T^2 = 1, so period 2
      const Lp = e2 === 0 ? 2n : unitOrder(E, D, { f: new Map([[p, eD + e2]]), complete: true }, DL);
      if (Lp > 5000000n) throw new Error('TIMEOUT:the period modulo ' + mp + ' (' + Lp + ')');
      locals.push({ mp, Lp: Number(Lp), okp });
    }
    let Q = 1; const gcdN = (x, y) => { while (y) [x, y] = [y, x % y]; return x; }; for (const lo of locals) Q = Q / gcdN(Q, lo.Lp) * lo.Lp;
    if (Q > 5000000) throw new Error('TIMEOUT:the combined period (' + Q + ')');
    for (const p of pats) {
      const lp = locals.map(lo => { const arr = []; let bm = [((p.z0[0] / 2n) % lo.mp + lo.mp) % lo.mp, ((p.z0[1] / 2n) % lo.mp + lo.mp) % lo.mp]; const Er = [E[0] % lo.mp, E[1] % lo.mp]; for (let n = 0; n < lo.Lp; n++) { arr.push(lo.okp(bm)); bm = mul(bm, Er).map(z => z % lo.mp); } return arr; });
      for (let n = 0; n < Q; n++) { if ((n & 65535) === 65535) tick('the congruence pattern'); p.pat.push(lp.every((arr, k) => arr[n % locals[k].Lp])); }
    }
    step = [2n * E[0], 2n * E[1]]; res.localPath = true;
  }
  const PL = pats[0] ? pats[0].pat.length : 1;
  let q = PL; for (let k = 1; k <= PL; k++) if (PL % k === 0) { tick('the period of the solution pattern'); if (pats.every(p => p.pat.every((v, n) => v === p.pat[n % k]))) { q = k; break; } }
  var SH = [2n, 0n]; { let bse = step, e0 = q; while (e0 > 0) { if (e0 & 1) SH = mulH(SH, bse); bse = mulH(bse, bse); e0 >>= 1; tick('the automorph'); } } const SHi = [SH[0], -SH[1]];
  res.L = q; res.EL = SH; res.eta = eta;
  const keys = new Set();
  for (const p of pats) {
    let z = p.z0;
    for (let n0 = 0; n0 < q; n0++, z = mulH(z, step)) {
      if (!p.pat[n0]) continue;
      let cur = z, cs = size(toXYd(cur));
      for (const st of [SH, SHi]) { for (let it = 0; it < 60; it++) { const nx = mulH(cur, st), ns = size(toXYd(nx)); if (ns < cs) { cur = nx; cs = ns; } else break; } }
      let dup = false; { let y1 = cur, y2 = cur; for (let it = 0; it < 4 && !dup; it++) { if (keys.has(toXYd(y1).join()) || keys.has(toXYd(y2).join())) dup = true; y1 = mulH(y1, SH); y2 = mulH(y2, SHi); } }
      if (dup) continue; keys.add(toXYd(cur).join());
      const base = cur;
      res.families.push({ type: 'orbit', base: out(toXYd(base)), z: base });
      tick('the solution families');
    }
  }
  if (res.localPath && res.families.length > 1) { // regroup by the smallest power of eta that keeps x, y integral
    const total = q * per, conjH = ([t, w]) => [t, -w];
    const powH = (bse, e0) => { let r0 = [2n, 0n]; while (e0 > 0) { if (e0 & 1) r0 = mulH(r0, bse); bse = mulH(bse, bse); e0 >>= 1; } return r0; };
    for (let sx = 1; sx < total; sx++) {
      if (total % sx) continue; tick('regrouping the families');
      const Hs = powH(eta, sx), Hi = conjH(Hs);
      if (!res.families.every(fm => toXYd(mulH(fm.z, Hs)) && toXYd(mulH(fm.z, Hi)))) continue;
      const keys2 = new Set(), fams = [];
      for (const fm of res.families) {
        let cur = fm.z, cs = size(toXYd(cur));
        for (const st of [Hs, Hi]) { for (let it = 0; it < 200; it++) { const nx = mulH(cur, st), ns = size(toXYd(nx)); if (ns < cs) { cur = nx; cs = ns; } else break; } }
        let dup = false; { let y1 = cur, y2 = cur; for (let it = 0; it < 4 && !dup; it++) { if (keys2.has(toXYd(y1).join()) || keys2.has(toXYd(y2).join())) dup = true; y1 = mulH(y1, Hs); y2 = mulH(y2, Hi); } }
        if (dup) continue; keys2.add(toXYd(cur).join()); fams.push({ type: 'orbit', base: out(toXYd(cur)), z: cur });
      }
      res.families = fams; SH = Hs; q = sx; res.L = q; res.EL = SH; step = eta; break;
    }
  }
  // the affine map (x, y) -> (x', y') induced by multiplying v + u sqrt D by (T2 + U2 sqrt D)/2
  const [T2, U2] = SH;
  const rat = (n, dd) => { const qq = bgcd(n, dd) || 1n; let nn = n / qq, de = dd / qq; if (de < 0n) { nn = -nn; de = -de; } return de === 1n ? String(nn) : `\\tfrac{${nn}}{${de}}`; };
  const affTex = (sgn) => { const UU = sgn * U2;
    const k1 = (UU * g + (T2 - 2n) * d - b * UU * d) * D - b * g * (T2 - 2n), k2 = UU * d * D + g * (T2 - 2n);
    const lin = (terms, kn, kd) => { let s = ''; for (const [co, v] of terms) { if (co === 0n) continue; const a1 = babs(co); s += (s ? (co < 0n ? ' - ' : ' + ') : (co < 0n ? '-' : '')) + (a1 === 1n ? '' : a1) + v; } const kk = rat(kn, kd); if (kk !== '0') s += (kk.startsWith('-') ? ' - ' + kk.slice(1) : (s ? ' + ' : '') + kk); return s || '0'; };
    return [lin([[(T2 - b * UU) / 2n, X], [-c * UU, Y]], k1, 4n * a * D), lin([[a * UU, X], [(T2 + b * UU) / 2n, Y]], k2, 2n * D)]; };
  res.mapF = affTex(1n); res.mapB = affTex(-1n);
  let k2 = 1n, D0 = D; for (let p = 2n; p * p <= D0; p++) while (D0 % (p * p) === 0n) { D0 /= p * p; k2 *= p; }
  const sq = w => { const ww = w * k2; return `${ww === 1n ? '' : ww}\\sqrt{${D0}}`; };
  const unitTex = (t, w) => t % 2n === 0n && (w * k2) % 2n === 0n ? `${t / 2n} + ${(() => { const ww = w * k2 / 2n; return `${ww === 1n ? '' : ww}\\sqrt{${D0}}`; })()}` : `\\tfrac{${t} + ${sq(w)}}{2}`;
  res.unitTex = unitTex(eta[0], eta[1]); { const bt = step === eta ? res.unitTex : unitTex(step[0], step[1]); res.stepTex = q === 1 ? bt : `\\left(${bt}\\right)^{${q}}`; }
  res.how = !fund.length ? `the Lagrange–Matthews–Mollin algorithm (in Robertson's PQa form) finds no fundamental solution of $v^2 - ${D}u^2 = ${N}$, so there are none` : `the ${fund.length} fundamental solution${fund.length === 1 ? '' : 's'} of $v^2 - ${D}u^2 = ${N}$ (the Lagrange–Matthews–Mollin algorithm, in Robertson's PQa form), multiplied by $\\pm$ powers of the unit $${unitTex(eta[0], eta[1])}$, give every solution in $(v, u)$; $x$ and $y$ are integers exactly for the powers in certain classes modulo ${q}, which gives ${res.families.length} famil${res.families.length === 1 ? 'y' : 'ies'}`;
  return finishBQ(res);
}
function icbrt(n) { if (n < 2n) return n; let x = 1n << BigInt(Math.ceil(n.toString(2).length / 3) + 1); while (true) { const y = (2n * x + n / (x * x)) / 3n; if (y >= x) break; x = y; } while (x * x * x > n) x--; while ((x + 1n) ** 3n <= n) x++; return x; }
function vp(n, p) { n = babs(n); if (n === 0n) return 99; let k = 0; while (n % p === 0n) { n /= p; k++; } return k; }
function modInv(a, m) { if (m === 1n) return 0n; let [r0, r1, s0, s1] = [((a % m) + m) % m, m, 1n, 0n]; while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return ((s0 % m) + m) % m; }
function unitOrder(E, D, fac, DL) { // exact multiplicative order of E = T + U sqrt D modulo m = prod p^k
  let m = 1n; for (const [p, k] of fac.f) m *= p ** BigInt(k);
  if (m === 1n) return 1n;
  const mulM = ([a1, b1], [a2, b2]) => [((a1 * a2 + D * b1 * b2) % m + m) % m, ((a1 * b2 + b1 * a2) % m + m) % m];
  const pw = (x, e) => { let r = [1n, 0n]; while (e > 0n) { if (e & 1n) r = mulM(r, x); x = mulM(x, x); e >>= 1n; } return r; };
  const B = new Map(); const addf = (q, k) => B.set(q, (B.get(q) || 0) + k);
  for (const [p, k] of fac.f) { addf(p, 2 * (k - 1) + 1); for (const t of [p - 1n, p + 1n]) { const ft = factor(t, DL ? Math.max(200, DL - Date.now()) : 1500); if (!ft.complete) throw new Error('TIMEOUT:factoring ' + t); for (const [q, e] of ft.f) addf(q, e); } }
  let o = 1n; for (const [q, e] of B) o *= q ** BigInt(e);
  const Em = [((E[0] % m) + m) % m, ((E[1] % m) + m) % m]; const one = x => x[0] === 1n % m && x[1] === 0n;
  for (const [q, e] of B) for (let i = 0; i < e; i++) { if (o % q !== 0n) break; if (one(pw(Em, o / q))) o /= q; else break; if (DL && Date.now() > DL) throw new Error('TIMEOUT:the period of the unit'); }
  return o;
}
function bqAt(res, fm, k) { // the k-th member of a family returned by solveBinQuad, in the caller's variable order
  const cx = res.ctx, out = pt => cx.swap ? [pt[1], pt[0]] : pt;
  if (fm.type === 'orbit') {
    const D = cx.D, mulH = ([V, W], [t, w]) => [(V * t + D * W * w) / 2n, (V * w + W * t) / 2n];
    let z = fm.z; const st = k >= 0 ? res.EL : [res.EL[0], -res.EL[1]]; for (let i = 0; i < Math.abs(Number(k)); i++) z = mulH(z, st);
    const v = z[0] / 2n, u = z[1] / 2n, y = (v - cx.g) / D, x = (u - cx.b * y - cx.d) / (2n * cx.a); return out([x, y]);
  }
  const t = BigInt(k), ev = p => (p.c[0] * t * t + p.c[1] * t + p.c[2]) / p.dn;
  return out([ev(fm.fx), ev(fm.fy)]);
}
function divisorsOf(fm) { let ds = [1n]; for (const [p, k] of fm.f) { const nx = []; for (const d0 of ds) { let q = 1n; for (let i = 0; i <= k; i++) { nx.push(d0 * q); q *= p; } } ds = nx; } return ds; }
function polyTex(cs, den) { // (c0 t^2 + c1 t + c2)/den, reduced
  let g0 = bgcd(bgcd(cs[0], cs[1]), bgcd(cs[2], den)) || 1n; let [A, B, C] = cs.map(z => z / g0), dn = den / g0; if (dn < 0n) { A = -A; B = -B; C = -C; dn = -dn; }
  const parts = [[A, 't^2'], [B, 't'], [C, '']]; let s = '';
  for (const [co, v] of parts) { if (co === 0n) continue; const a1 = babs(co); s += (s ? (co < 0n ? ' - ' : ' + ') : (co < 0n ? '-' : '')) + (a1 === 1n && v ? '' : a1) + v; }
  s = s || '0'; return dn === 1n ? s : `\\frac{${s}}{${dn}}`;
}
function finishBQ(res) {
  const seen = new Set(); res.points = res.points.filter(pt => { const k = pt.join(); if (seen.has(k)) return false; seen.add(k); return true; });
  res.infinite = res.families.length > 0;
  return res;
}

/* ================= Quadrics over Q (Legendre, Hasse–Minkowski, parametrization) =================
   One equation of degree 2. Over Q: homogenize (extra variable w), find a rational point of the
   projective quadric, and parametrize by lines through it. Over Z, a homogeneous equation is the same
   problem (integer solutions are multiples of primitive ones).                                         */
function sqfPart(n) { // n = s^2 * m, m squarefree (sign kept in m); needs factoring
  const fn = factor(babs(n)); if (!fn.complete) throw new Error('TIMEOUT:factoring ' + n);
  let s = 1n, m = n < 0n ? -1n : 1n; for (const [p, k] of fn.f) { s *= p ** BigInt(k >> 1); if (k & 1) m *= p; } return { s, m };
}
function legSym(a, p) { a = ((a % p) + p) % p; if (a === 0n) return 0; return modpow(a, (p - 1n) / 2n, p) === 1n ? 1 : -1; }
function hilbert(a, b, p) { // (a, b)_p for nonzero integers
  let al = 0, be = 0; while (a % p === 0n) { a /= p; al++; } while (b % p === 0n) { b /= p; be++; }
  if (p !== 2n) { let s = ((al * be) % 2 && (p % 4n) === 3n) ? -1 : 1; if (be % 2) s *= legSym(a, p); if (al % 2) s *= legSym(b, p); return s; }
  const m8 = x => ((x % 8n) + 8n) % 8n, eps = u => ((m8(u) - 1n) / 2n) % 2n, om = u => ((m8(u) * m8(u) - 1n) / 8n) % 2n;
  const e = eps(a) * eps(b) + BigInt(al) * om(b) + BigInt(be) * om(a); return e % 2n === 0n ? 1 : -1;
}
function isSqQp(d, p) { let k = 0; while (d % p === 0n) { d /= p; k++; } if (k % 2) return false; if (p === 2n) return ((d % 8n) + 8n) % 8n === 1n; return legSym(d, p) === 1; }
function localIsotropic(a) { // diagonal form with nonzero integer coefficients: is there a nontrivial zero over R and every Q_p?
  const n = a.length; if (n < 2) return { ok: false, where: 'R' };
  if (a.every(x => x > 0n) || a.every(x => x < 0n)) return { ok: false, where: 'R' };
  if (n >= 5) return { ok: true };
  const ps = new Set([2n]); for (const x of a) { const f = factor(babs(x)); if (!f.complete) throw new Error('TIMEOUT:factoring ' + x); for (const [p] of f.f) ps.add(p); }
  const d = a.reduce((s, x) => s * x, 1n);
  for (const p of ps) {
    let eps = 1; for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) eps *= hilbert(a[i], a[j], p);
    let iso;
    if (n === 2) iso = isSqQp(-d, p);
    else if (n === 3) iso = hilbert(-1n, -d, p) === eps;
    else iso = !isSqQp(d, p) || eps === hilbert(-1n, -1n, p);
    if (!iso) return { ok: false, where: p };
  }
  return { ok: true };
}
function solveXAB(A, B, depth = 0) { // X^2 = A Y^2 + B Z^2, A, B squarefree nonzero: nontrivial integer solution or null (Legendre's descent)
  if (depth > 200) throw new Error('TIMEOUT:Legendre descent');
  if (A === 1n) return [1n, 1n, 0n]; if (B === 1n) return [1n, 0n, 1n]; if (A + B === 0n) return [0n, 1n, 1n];
  if (A < 0n && B < 0n) return null;
  if (babs(A) > babs(B)) { const r = solveXAB(B, A, depth + 1); return r && [r[0], r[2], r[1]]; }
  const aB = babs(B); const fB = factor(aB); if (!fB.complete) throw new Error('TIMEOUT:factoring ' + aB);
  const roots = sqrtModAll(A, fB.f); if (!roots.length) return null;
  let t = roots[0] % aB; if (t > aB / 2n) t -= aB;
  const kp = (t * t - A) / B; if (kp === 0n) return [t, 1n, 0n];
  const { s: m, m: k } = sqfPart(kp);
  const r = solveXAB(A, k, depth + 1); if (!r) return null;
  const [X, Y, Z] = r; const out = [t * X + A * Y, X + t * Y, k * m * Z];
  const g = bgcd(bgcd(out[0], out[1]), out[2]) || 1n; return out.map(v => v / g);
}
function diagZero(a) { // nontrivial integer zero of sum a_i y_i^2 (a_i nonzero integers), or null; local test first
  const n = a.length;
  if (n === 1) return null;
  const sq = a.map(sqfPart);
  if (n === 2) { const r = -sq[0].m * sq[1].m; if (!isSquare(r)) return null; // a0 y0^2 = -a1 y1^2
    // y0 / y1 = sqrt(-a1/a0): with squarefree parts, -m1/m0 is a square only if m0 = -m1
    if (sq[0].m !== -sq[1].m) return null; const y = [sq[1].s, sq[0].s]; return y; }
  if (!localIsotropic(sq.map(x => x.m)).ok) return null;
  if (n === 3) { // a x^2 + b y^2 + c z^2 = 0  ->  X^2 = A y^2 + B z^2 with X = a x, A = -ab, B = -ac (squarefree parts)
    const [a0, b0, c0] = sq.map(x => x.m); const A = sqfPart(-a0 * b0), B = sqfPart(-a0 * c0);
    const r = solveXAB(A.m, B.m); if (!r) return null;
    // X = a0 x, Y = A.s y, Z = B.s z  (rational), then undo the squarefree scalings y_i = Y_i / s_i
    let x = R(r[0], a0), y = R(r[1], A.s), z = R(r[2], B.s);
    const v = [rdiv(x, R(sq[0].s)), rdiv(y, R(sq[1].s)), rdiv(z, R(sq[2].s))];
    const L = v.reduce((l, q) => l / bgcd(l, q.d) * q.d, 1n); let w = v.map(q => q.n * (L / q.d)); const g = w.reduce((g, q) => bgcd(g, q), 0n) || 1n; return w.map(q => q / g);
  }
  if (n === 4) { // a0 x^2 + a1 y^2 = t = -(a2 z^2 + a3 w^2): search t
    const m = sq.map(x => x.m);
    const cand = []; for (let t = 1n; t <= 3000n; t++) { cand.push(t, -t); }
    for (const t of cand) {
      if (QD.deadline && Date.now() > QD.deadline) throw new Error('TIMEOUT:the search for a common value t of the two halves');
      if (!localIsotropic([m[0], m[1], -t]).ok || !localIsotropic([m[2], m[3], t]).ok) continue;
      const p1 = diagZero([m[0], m[1], -t]), p2 = diagZero([m[2], m[3], t]); if (!p1 || !p2) continue;
      if (p1[2] === 0n) return scaleBack([p1[0], p1[1], 0n, 0n]);
      if (p2[2] === 0n) return scaleBack([0n, 0n, p2[0], p2[1]]);
      return scaleBack([p1[0] * p2[2], p1[1] * p2[2], p2[0] * p1[2], p2[1] * p1[2]]);
    }
    return null;
    function scaleBack(z) { // zero of sum m_i z_i^2 -> zero of sum a_i y_i^2 with a_i = s_i^2 m_i: y_i = z_i / s_i
      const L = sq.reduce((l, x) => l / bgcd(l, x.s) * x.s, 1n); const y = z.map((v, i) => v * (L / sq[i].s)); const g = y.reduce((g, q) => bgcd(g, q), 0n) || 1n; return y.map(q => q / g); }
  }
  // n >= 5: indefinite (checked above); fold the tail into one coefficient and recurse to n = 4
  for (let tries = 0; tries < 400; tries++) {
    const v = a.slice(3).map((_, i) => BigInt(((tries * 7 + i * 3) % 5) - 2)); if (v.every(x => x === 0n)) continue;
    const c = a.slice(3).reduce((s, x, i) => s + x * v[i] * v[i], 0n); if (c === 0n) { const y = [0n, 0n, 0n, ...v]; return y; }
    const z = diagZero([a[0], a[1], a[2], c]); if (z) return [z[0], z[1], z[2], ...v.map(x => x * z[3])];
  }
  return null;
}
const QD = { deadline: 0 };
function quadricSolve(P, opts = {}) {
  QD.deadline = opts.deadline || 0;
  try { return quadricSolve0(P, opts); } catch (err) { const m = String(err && err.message || err); if (m.startsWith('TIMEOUT:')) return { timeout: m.slice(8) }; throw err; }
}
function quadricSolve0(P, opts) {
  const eq = P.eqs[0], nv = P.vars.length, homog = isHomog(eq) && eq.deg === 2;
  // symmetric integer matrix G with Q(v) = v^T G v / 2, on the variables plus w (if not homogeneous)
  const n = homog ? nv : nv + 1; const G = Array.from({ length: n }, () => new Array(n).fill(0n));
  for (const t of eq.terms) {
    const e = homog ? t.e.slice() : [...t.e, 2 - tdeg(t)]; const idx = []; e.forEach((k, i) => { for (let j = 0; j < k; j++) idx.push(i); });
    if (idx.length !== 2) return null; const [i, j] = idx; if (i === j) G[i][i] += 2n * t.c; else { G[i][j] += t.c; G[j][i] += t.c; }
  }
  const B = (u, v) => { let s = 0n; for (let i = 0; i < n; i++) if (u[i]) for (let j = 0; j < n; j++) s += u[i] * G[i][j] * v[j]; return s; };
  // diagonalize: integer basis b_1..b_n, pairwise orthogonal for G
  const basis = Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => i === j ? 1n : 0n));
  const diag = [];
  for (let i = 0; i < n; i++) {
    let k = basis.findIndex((b, j) => j >= i && B(b, b) !== 0n);
    if (k < 0) { // all remaining isotropic: try b_i + b_j
      let found = false; for (let j = i; j < n && !found; j++) for (let l = j + 1; l < n && !found; l++) if (B(basis[j], basis[l]) !== 0n) { basis[j] = basis[j].map((x, q) => x + basis[l][q]); k = j; found = true; }
      if (!found) { for (let j = i; j < n; j++) diag.push(0n); break; }
    }
    [basis[i], basis[k]] = [basis[k], basis[i]];
    const bi = basis[i], Nii = B(bi, bi); diag.push(Nii);
    for (let j = i + 1; j < n; j++) { const c = B(basis[j], bi); if (c === 0n) continue; let nb = basis[j].map((x, q) => Nii * x - c * bi[q]); const g = nb.reduce((g, x) => bgcd(g, x), 0n) || 1n; basis[j] = nb.map(x => x / g); }
  }
  const res = { homog, n, nv, steps: [], rank: diag.filter(x => x !== 0n).length };
  const nz = diag.map((x, i) => [x, i]).filter(([x]) => x !== 0n);
  const zeroIdx = diag.map((x, i) => x === 0n ? i : -1).filter(i => i >= 0);
  let y = null;
  if (zeroIdx.length) { y = new Array(n).fill(0n); y[zeroIdx[0]] = 1n; res.singular = true; } // a vector in the radical is a solution
  else {
    const lt = localIsotropic(nz.map(([x]) => sqfPart(x).m));
    if (!lt.ok) { res.status = 'none'; res.where = lt.where; res.diag = diag; return res; }
    const z = diagZero(nz.map(([x]) => x)); if (!z) { res.status = 'unknown'; res.diag = diag; return res; }
    y = new Array(n).fill(0n); nz.forEach(([, i], k) => { y[i] = z[k]; });
  }
  let Pt = new Array(n).fill(0n); for (let i = 0; i < n; i++) if (y[i]) for (let q = 0; q < n; q++) Pt[q] += y[i] * basis[i][q];
  { const g = Pt.reduce((g, x) => bgcd(g, x), 0n) || 1n; Pt = Pt.map(x => x / g); }
  if (B(Pt, Pt) !== 0n || Pt.every(x => x === 0n)) throw new Error('internal: point check failed');
  res.point = Pt; res.diag = diag; res.status = 'point';
  // parametrize by lines through Pt (pivot coordinate kk with Pt[kk] != 0; directions with d[kk] = 0)
  if (res.singular) return res;
  let kk = homog ? Pt.findIndex(x => x !== 0n) : (Pt[n - 1] !== 0n ? n - 1 : Pt.findIndex(x => x !== 0n));
  const free = []; for (let i = 0; i < n; i++) if (i !== kk) free.push(i);
  // X(s) = (d^T G d) Pt - 2 (Pt^T G d) d, d_i = s_{free.indexOf(i)}
  const m = free.length, PG = Array.from({ length: n }, (_, j) => { let s = 0n; for (let i = 0; i < n; i++) s += Pt[i] * G[i][j]; return s; });
  const polys = Array.from({ length: n }, () => new Map()); const add = (mp, a, b, c) => { const e = new Array(m).fill(0); e[a]++; e[b]++; const key = e.join(','); mp.set(key, (mp.get(key) || 0n) + c); };
  for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) { const gab = G[free[a]][free[b]]; if (gab) for (let i = 0; i < n; i++) if (Pt[i]) add(polys[i], a, b, gab * Pt[i]); }
  for (let a = 0; a < m; a++) for (let b = 0; b < m; b++) { const c = -2n * PG[free[b]]; if (c) add(polys[free[a]], a, b, c); }
  let gall = 0n; for (const mp of polys) for (const [k, c] of [...mp]) { if (c === 0n) mp.delete(k); else gall = bgcd(gall, c); }
  if (gall > 1n) for (const mp of polys) for (const [k, c] of mp) mp.set(k, c / gall);
  res.param = { pivot: kk, free, m, polys: polys.map(mp => [...mp].map(([k, c]) => ({ c, e: k.split(',').map(Number) }))) };
  return res;
}
function quadricEval(res, s) { // integer parameter vector s -> projective integer point X (length n)
  return res.param.polys.map(ts => ts.reduce((acc, t) => { let v = t.c; t.e.forEach((k, i) => { v *= s[i] ** BigInt(k); }); return acc + v; }, 0n));
}

/* ================= Quadric surfaces over Z: infinite families from plane slices =================
   F(x, y, z) = 0 of degree 2. On a plane n·v = c the integer points form a 2-dimensional lattice
   v = v0 + s u + t w, and F restricted to it is a binary quadratic in (s, t), which solveBinQuad solves
   completely. A slice with infinitely many solutions proves the surface has infinitely many and gives an
   explicit family (a polynomial family in t, or a Pell-type orbit).                                     */
function quadricSurfaceFamily(P, opts = {}) {
  const DL = opts.deadline || (Date.now() + 3000);
  const eq = P.eqs[0], n = P.vars.length; if (n !== 3) return null;
  const F = v => evalTermsInt(eq.terms, v);
  const normals = [];
  const R2 = [-2, -1, 0, 1, 2];
  for (const a of R2) for (const b of R2) for (const c of R2) {
    const nv = [a, b, c].map(BigInt); if (nv.every(x => x === 0n)) continue;
    const g = nv.reduce((g, x) => bgcd(g, x), 0n); if (g !== 1n) continue;
    const first = nv.find(x => x !== 0n); if (first < 0n) continue; // n and -n give the same planes
    normals.push(nv);
  }
  normals.sort((p, q) => p.reduce((s, x) => s + babs(x), 0n) < q.reduce((s, x) => s + babs(x), 0n) ? -1 : 1);
  const cs = [0n]; for (let k = 1n; k <= 12n; k++) cs.push(k, -k);
  let best = null;
  for (const nv of normals) for (const c of cs) {
    if (Date.now() > DL) return best ? Object.assign(best, { partialSearch: true }) : { timeout: 'the search for an infinite plane slice' };
    const L = solveLinearZ([nv], [c]); if (!L || L.basis.length !== 2) continue;
    const v0 = L.particular, [u, w] = L.basis;
    const at = (s, t) => v0.map((x, i) => x + s * u[i] + t * w[i]);
    const mk = x => Object.assign(x, { normal: nv, c, v0, u, w });
    const f00 = F(at(0n, 0n)), fp0 = F(at(1n, 0n)), fm0 = F(at(-1n, 0n)), f0p = F(at(0n, 1n)), f0m = F(at(0n, -1n)), fpp = F(at(1n, 1n));
    const A = (fp0 + fm0) / 2n - f00, d = (fp0 - fm0) / 2n, C = (f0p + f0m) / 2n - f00, e = (f0p - f0m) / 2n, f = f00, B = fpp - A - C - d - e - f;
    if (A === 0n && B === 0n && C === 0n) {
      if (d === 0n && e === 0n) { if (f === 0n) return mk({ type: 'plane' }); continue; }
      const Ls = solveLinearZ([[d, e]], [-f]); if (!Ls) continue;
      const [s0, t0] = Ls.particular, [p1, q1] = Ls.basis[0];
      return mk({ type: 'poly', S: { c: [0n, p1, s0], dn: 1n }, T: { c: [0n, q1, t0], dn: 1n } });
    }
    if (B * B - 4n * A * C < 0n) continue;
    let r; try { r = solveBinQuad({ a: A, b: B, c: C, d, e, f }, { deadline: Math.min(DL, Date.now() + 400) }); } catch (err) { r = null; }
    if (!r || r.timeout || !r.infinite) continue;
    const poly = r.families.find(fm => fm.type !== 'orbit');
    if (poly) { const sw = r.ctx.swap; return mk({ type: 'poly', S: sw ? poly.fy : poly.fx, T: sw ? poly.fx : poly.fy }); }
    if (!best) best = mk({ type: 'orbit', bq: r, fam: r.families[0], slice: { A, B, C, d, e, f } });
  }
  return best;
}
function qsFamilyAt(fam, k) { // member k of a family found by quadricSurfaceFamily: integer point, or null
  let s, t;
  if (fam.type === 'plane') { s = BigInt(k); t = 0n; }
  else if (fam.type === 'poly') { const kk = BigInt(k), ev = p => (p.c[0] * kk * kk + p.c[1] * kk + p.c[2]) / p.dn; s = ev(fam.S); t = ev(fam.T); }
  else { const pt = bqAt(fam.bq, fam.fam, k); s = pt[0]; t = pt[1]; }
  return fam.v0.map((x, i) => x + s * fam.u[i] + t * fam.w[i]);
}
function qsFamilyPolys(fam) { // for a polynomial family: each coordinate as {c: [t^2, t, 1], dn}
  if (fam.type !== 'poly') return null;
  const L = fam.S.dn / bgcd(fam.S.dn, fam.T.dn) * fam.T.dn;
  const S = fam.S.c.map(x => x * (L / fam.S.dn)), T = fam.T.c.map(x => x * (L / fam.T.dn));
  return fam.v0.map((x, i) => ({ c: [S[0] * fam.u[i] + T[0] * fam.w[i], S[1] * fam.u[i] + T[1] * fam.w[i], S[2] * fam.u[i] + T[2] * fam.w[i] + x * L], dn: L }));
}

/* ================= Symmetries: permutations of the variables that preserve the system ================= */
function polyKey(ts, perm) { // canonical text of a polynomial (up to sign) after renaming variable i -> perm[i]
  const n = perm.length;
  const m = ts.map(t => { const e = new Array(n).fill(0); for (let i = 0; i < n; i++) e[perm[i]] = t.e[i]; return [e.join('.'), t.c]; }).sort((a, b) => a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0);
  const s = m.length && m[0][1] < 0n ? -1n : 1n;
  return m.map(([e, c]) => e + ':' + (s * c)).join('|');
}
function permGroup(P) { // {perms, blocks}: perms = all permutations g with F(g x) = ±F'(x) for the system; blocks = classes where G contains every transposition
  const n = P.vars.length; const id = [...Array(n).keys()];
  if (n < 2 || n > 9) return { perms: [id], blocks: [] };
  const sysKey = perm => [P.eqs.map(e => polyKey(e.terms, perm)).sort().join('#'), P.exclusions.map(ts => polyKey(ts, perm)).sort().join('#')].join('##');
  const base = sysKey(id); const ok = perm => sysKey(perm) === base;
  const tr = (i, j) => { const p = id.slice(); p[i] = j; p[j] = i; return p; };
  const cls = id.slice(); const find = i => cls[i] === i ? i : (cls[i] = find(cls[i]));
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (find(i) !== find(j) && ok(tr(i, j))) cls[find(j)] = find(i);
  const bm = new Map(); for (let i = 0; i < n; i++) { const r = find(i); if (!bm.has(r)) bm.set(r, []); bm.get(r).push(i); }
  const blocks = [...bm.values()].filter(b => b.length > 1);
  let perms;
  if (n <= 7) { perms = []; for (const p of perms0(n)) if (ok(p)) perms.push(p); }
  else { perms = [id]; for (const b of blocks) { const next = []; for (const q of perms0(b.length)) for (const p of perms) { const r = p.slice(); b.forEach((i, k) => { r[i] = p[b[q[k]]]; }); next.push(r); } perms = next; if (perms.length > 50000) break; } }
  return { perms, blocks };
}
function* perms0(n) { const a = [...Array(n).keys()]; const c = new Array(n).fill(0); yield a.slice(); let i = 0; while (i < n) { if (c[i] < i) { const k = i % 2 ? c[i] : 0; [a[k], a[i]] = [a[i], a[k]]; yield a.slice(); c[i]++; i = 0; } else { c[i] = 0; i++; } } }
function applyPerm(v, perm) { const w = new Array(v.length); for (let i = 0; i < v.length; i++) w[perm[i]] = v[i]; return w; }
function blocksSorted(blocks, x, skip) { // within each block, the coordinates other than `skip` are non-decreasing
  for (const b of blocks) { let prev = null; for (const i of b) { if (i === skip) continue; if (prev !== null && x[i] < prev) return false; prev = x[i]; } }
  return true;
}

/* ================= Unit fractions: a_1/x_1 + ... + a_n/x_n = r with all a_i > 0, r > 0 =================
   Recognizes the cleared form A·x_1⋯x_n + Σ B_i ∏_{j≠i} x_j = 0 (with x_i ≠ 0).                         */
function unitFractionForm(P) {
  if (P.eqs.length !== 1) return null; const n = P.vars.length; if (n < 2) return null;
  const ts = P.eqs[0].terms; if (ts.length !== n + 1) return null;
  const ex = new Set(P.exclusions.filter(e => e.length === 1 && e[0].e.filter(Boolean).length === 1 && e[0].e.every(x => x <= 1)).map(e => e[0].e.indexOf(1)));
  if (ex.size !== n) return null;
  let A = null; const B = new Array(n).fill(null);
  for (const t of ts) {
    if (t.e.some(x => x > 1)) return null; const z = t.e.map((x, i) => x ? -1 : i).filter(i => i >= 0);
    if (z.length === 0) { if (A !== null) return null; A = t.c; } else if (z.length === 1) { if (B[z[0]] !== null) return null; B[z[0]] = t.c; } else return null;
  }
  if (A === null || B.some(b => b === null)) return null;
  return { a: B.map(b => -b), r: [A, 1n] }; // Σ a_i / x_i = A
}
function egyptianSolve(P, opts = {}) {
  const form = unitFractionForm(P); if (!form) return null;
  const DL = opts.deadline || (Date.now() + 4000), cap = opts.cap || 20000;
  const n = P.vars.length; let a = form.a.slice(); let [p, q] = form.r;
  const cons = P.constraints, positive = cons.positive || cons.nonneg;
  const out = { n, a, p, q, sign: 1 };
  const allPos = a.every(x => x > 0n), allNeg = a.every(x => x < 0n);
  if (!allPos && !allNeg) return Object.assign(out, { mixed: true });
  if (allNeg) { a = a.map(x => -x); p = -p; out.a = a; }
  // reduce: Σ a_i/x_i = p/q with a_i > 0; normalize gcd of a's into the target
  { const g = a.reduce((g, x) => bgcd(g, x), 0n); a = a.map(x => x / g); q *= g; const h = bgcd(p < 0n ? -p : p, q); p /= h; q /= h; out.a = a; out.p = p; out.q = q; }
  if (positive && p <= 0n) return Object.assign(out, { complete: true, sols: [], count: 0, reason: 'positive' });
  if (!positive) { // integers of any sign
    if (p === 0n) return Object.assign(out, { signed: true, unknown: true });
    if (n >= 3) { // two terms can cancel: a_i/(a_i t) + a_j/(-a_j t) = 0, so infinitely many if the other n-2 terms can make p/q (with signs) — try positive values
      const sgn = p < 0n ? -1n : 1n;
      const rest = [...Array(n).keys()].slice(2);
      const sub = egyptPositive(rest.map(i => a[i]), sgn * p, q, DL, 1);
      if (sub.sols.length) return Object.assign(out, { infinite: { i: 0, j: 1, rest, vals: sub.sols[0].map(v => sgn * v), sgn } });
      return Object.assign(out, { signed: true, unknown: true });
    }
    // n = 2 with signs: (p x − q a1)(p y − q a2) = q² a1 a2, all divisor signs
    const sols = twoTerm(a[0], a[1], p, q, null, null, true, DL); if (!sols) return Object.assign(out, { timeout: true });
    return Object.assign(out, { complete: true, signed: true, sols, count: sols.length, symmetricSorted: false });
  }
  const res = egyptPositive(a, p, q, DL, cap);
  if (res.timeout && !res.count && a.every(x => x === 1n)) { const w = egyptGreedy(p, q, n); if (w) { res.sols = [w]; res.greedy = true; } }
  return Object.assign(out, res);
}
// all solutions of Σ a_i/x_i = p/q (a_i, p, q > 0) in positive integers, one per ordering within blocks of equal a_i
function egyptPositive(a, p, q, DL, cap) {
  const n = a.length; const blockOf = a.map(x => x.toString());
  const sols = []; let count = 0, ordered = 0, nodes = 0, timeout = false, maxDen = 0n;
  const blockIdx = [...new Set(blockOf)].map(k => blockOf.map((b, i) => b === k ? i : -1).filter(i => i >= 0));
  const fact = k => { let f = 1; for (let i = 2; i <= k; i++) f *= i; return f; };
  const pool = new Set(); const addPrimes = x => { const f = factor(x < 0n ? -x : x, 50); for (const pr of f.f.keys()) pool.add(pr); return f.complete; };
  addPrimes(q); a.forEach(addPrimes);
  const facCache = new Map(); const facX = x => { if (facCache.has(x)) return; facCache.set(x, true); addPrimes(x); };
  const x = new Array(n).fill(0n);
  const record = () => { count++; ordered += blockIdx.reduce((t, b) => { const runs = new Map(); for (const i of b) runs.set(x[i], (runs.get(x[i]) || 0) + 1); let m = fact(b.length); for (const c of runs.values()) m /= fact(c); return t * m; }, 1); if (sols.length < cap) sols.push(x.slice()); for (const v of x) if (v > maxDen) maxDen = v; };
  function rec(rem, L, p, q) {
    if (timeout) return; if ((++nodes & 1023) === 0 && Date.now() > DL) { timeout = true; return; }
    const m = rem.length;
    if (m === 1) { const i = rem[0]; const num = a[i] * q; if (num % p === 0n) { const v = num / p; if (v >= L[i]) { x[i] = v; record(); } } return; }
    if (m === 2) {
      const [i, j] = rem; const same = blockOf[i] === blockOf[j];
      const r2 = twoTerm(a[i], a[j], p, q, L[i], L[j], false, DL, pool); if (!r2) { timeout = true; return; }
      for (const [u, v] of r2) { if (same && u > v) continue; x[i] = u; x[j] = v; record(); }
      return;
    }
    const seenBlock = new Set();
    for (const j of rem) {
      if (seenBlock.has(blockOf[j])) continue; seenBlock.add(blockOf[j]); // only the first remaining member of each block can carry the largest term
      let lo = a[j] * q / p + 1n; if (lo < L[j]) lo = L[j];
      const hi = BigInt(m) * a[j] * q / p;
      for (let v = lo; v <= hi; v++) {
        if (timeout) return;
        const nL = L.slice();
        for (const i of rem) { if (i === j) continue; const t = a[i] * v; let b = i < j ? t / a[j] + 1n : (t + a[j] - 1n) / a[j]; if (b > nL[i]) nL[i] = b; }
        // remaining target p/q − a_j/v
        let np = p * v - a[j] * q, nq = q * v; if (np <= 0n) continue; const g = bgcd(np, nq); np /= g; nq /= g;
        // prune: the remaining terms are at most Σ a_i / nL_i
        let sp = 0n, sq = 1n; for (const i of rem) if (i !== j) { sp = sp * nL[i] + a[i] * sq; sq *= nL[i]; }
        if (np * sq > sp * nq) break; // larger v only raises the target and the lower bounds
        facX(v); x[j] = v; rec(rem.filter(i => i !== j), nL, np, nq);
      }
    }
  }
  rec([...Array(n).keys()], new Array(n).fill(1n), p, q);
  return { complete: !timeout, sols, count, ordered, nodes, timeout, maxDen, capped: count > sols.length };
}
// greedy (Fibonacci–Sylvester) expansion of p/q, padded to exactly n terms with 1/x = 1/(x+1) + 1/(x(x+1)); null if it needs more than n terms
function egyptGreedy(p, q, n) {
  const t = []; while (p > 0n) { if (t.length >= n) return null; const x = (q + p - 1n) / p; t.push(x); p = p * x - q; q = q * x; const g = bgcd(p, q) || 1n; p /= g; q /= g; }
  while (t.length < n) { t.sort((a, b) => a < b ? -1 : a > b ? 1 : 0); const x = t.pop(); t.push(x + 1n, x * (x + 1n)); }
  return t.sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
}
// a1/x + a2/y = p/q: (p x − q a1)(p y − q a2) = q² a1 a2. Positive mode: x ≥ Lx, y ≥ Ly, both factors > 0. Signed: x, y ≠ 0 any sign.
function twoTerm(a1, a2, p, q, Lx, Ly, signed, DL, pool) {
  const N = q * q * a1 * a2; const out = [];
  if (N === 0n) return out;
  let fm;
  if (pool) { fm = new Map(); let rest = N < 0n ? -N : N; for (const pr of pool) { if (rest % pr) continue; let e = 0; while (rest % pr === 0n) { rest /= pr; e++; } fm.set(pr, e); } if (rest > 1n) { const f = factor(rest, 2000); if (!f.complete) return null; for (const [pr, e] of f.f) { fm.set(pr, (fm.get(pr) || 0) + e); pool.add(pr); } } }
  else { const f = factor(N < 0n ? -N : N, 3000); if (!f.complete) return null; fm = f.f; }
  let ds = [1n]; for (const [pr, e] of fm) { const nx = []; for (const d of ds) { let pk = 1n; for (let k = 0; k <= e; k++) { nx.push(d * pk); pk *= pr; } } ds = nx; if (ds.length > 3e6) return null; }
  const A = (N < 0n ? -N : N), sN = N < 0n ? -1n : 1n;
  for (const d0 of ds) for (const s of (signed ? [1n, -1n] : [1n])) {
    const u = s * d0, v = sN * A / u; // u v = N
    const xn = u + q * a1, yn = v + q * a2; if (xn % p || yn % p) continue;
    const X = xn / p, Y = yn / p; if (X === 0n || Y === 0n) continue;
    if (!signed && (X < Lx || Y < Ly || X <= 0n || Y <= 0n)) continue;
    out.push([X, Y]);
  }
  out.sort((s, t) => s[0] < t[0] ? -1 : s[0] > t[0] ? 1 : 0);
  return out;
}

/* ================= Case splits =================
   An equation that is a binary quadratic form in two variables and factors into rational linear
   factors (y^2 = z^2, yz = 0, 2a^2 - ab - b^2 = 0, ...) splits the system into cases. */
function linearFactors(A, B, C) { // A a^2 + B ab + C b^2  ->  [[alpha, beta], ...] with alpha a + beta b = 0, coprime
  const D = B * B - 4n * A * C; if (D < 0n || !isSquare(D)) return null;
  const r = isqrt(D), out = [];
  const norm = (al, be) => { const g = bgcd(al < 0n ? -al : al, be < 0n ? -be : be) || 1n; al /= g; be /= g; // (a, b) = (be, -al) t
    if (be < 0n || (be === 0n && al > 0n)) { al = -al; be = -be; } return [al, be]; };
  if (A === 0n && C === 0n) { if (B === 0n) return null; out.push(norm(1n, 0n), norm(0n, 1n)); }
  else if (A === 0n) out.push(norm(0n, 1n), norm(B, C));            // b (B a + C b)
  else for (const sg of D === 0n ? [1n] : [1n, -1n]) { const num = -B + sg * r, den = 2n * A; out.push(norm(den, -num)); } // a/b = num/den
  const seen = new Set(); return out.filter(f => { const k = f.join(','); if (seen.has(k)) return false; seen.add(k); return true; });
}
function splitBranches(P) {
  if (!P || P.eqs.length < 2) return null;
  for (let i = 0; i < P.eqs.length; i++) {
    const eq = P.eqs[i], u = usedVars(eq);
    if (u.length !== 2 || eq.terms.some(t => tdeg(t) !== 2)) continue;
    const [ai, bi] = u; const coef = (ea, eb) => { const t = eq.terms.find(t => t.e[ai] === ea && t.e[bi] === eb); return t ? t.c : 0n; };
    const fs = linearFactors(coef(2, 0), coef(1, 1), coef(0, 2)); if (!fs) continue;
    const others = P.eqs.filter((_, j) => j !== i);
    const branches = fs.map(([al, be]) => {
      const ca = be, cb = -al; // a = ca t, b = cb t
      const keep = ca === 1n ? ai : (cb === 1n ? bi : -1);
      const tName = keep >= 0 ? P.vars[keep] : (P.vars.includes('t') ? 't_1' : 't');
      const sv = [...P.vars.filter((_, k) => k !== ai && k !== bi), tName];
      const lines = others.map(e => {
        const m = new Map();
        for (const t of e.terms) { const ea = t.e[ai], eb = t.e[bi]; const c = t.c * ca ** BigInt(ea) * cb ** BigInt(eb); if (c === 0n) continue; const ex = [...t.e.filter((_, k) => k !== ai && k !== bi), ea + eb]; const k = ex.join(','); m.set(k, (m.get(k) || 0n) + c); }
        const tt = [...m].filter(([, c]) => c !== 0n).map(([k, c]) => ({ c, e: k.split(',').map(Number) }));
        return termsText(tt, sv).replace(/\*\*/g, '^') + ' = 0';
      });
      const subP = buildProblem(lines, { domain: P.domain });
      const lin = (c, name) => c === 1n ? name : c === -1n ? '-' + name : c + name;
      const A = P.vars[ai], B = P.vars[bi];
      const rel = ca === 0n ? `${A} = 0` : cb === 0n ? `${B} = 0` : keep === ai ? `${B} = ${lin(cb, A)}` : keep === bi ? `${A} = ${lin(ca, B)}` : `${A} = ${lin(ca, tName)},\\ ${B} = ${lin(cb, tName)}`;
      const back = vals => {
        const get = n => { const k = subP.vars.indexOf(n); return k < 0 ? R(0n) : rParse(vals[k]); };
        const tv = get(tName);
        return P.vars.map((v, k) => k === ai ? rstr(rmul(R(ca), tv)) : k === bi ? rstr(rmul(R(cb), tv)) : rstr(get(v)));
      };
      return { rel, sub: subP, back, lines };
    }).filter(b => b.sub && b.sub.ok);
    if (branches.length) return { eqIndex: i, vars: [P.vars[ai], P.vars[bi]], branches };
  }
  return null;
}

/* ================= Standard variable names ================= */
const STD_SETS = ['x,y', 'x,y,z', 'a,b', 'a,b,c', 'w,x,y,z', 'a,b,c,d'];
function standardNames(P, cls) {
  if (P.eqs.length !== 1) return null; const V = P.vars; const used = usedVars(P.eqs[0]); if (used.length !== V.length) return null;
  const f = id => cls.fam.find(x => x.id === id); const by = pairs => Object.fromEntries(pairs.map(([i, n]) => [V[i], n]));
  let m = null, fam, why = '';
  if ((fam = f('mordell') || f('genus1') || f('hyperelliptic') || f('superelliptic') || f('nagell'))) { m = by([[fam.data.xi, 'x'], [fam.data.yi, 'y']]); why = fam.id === 'mordell' ? 'y² = x³ + k' : fam.id === 'nagell' ? '(xⁿ − 1)/(x − 1) = y^q' : 'yᵐ = f(x)'; }
  else if ((fam = f('binquad'))) {
    const d = fam.data; const diag = d.b === 0n && d.d === 0n && d.e === 0n; const opp = (d.a > 0n) !== (d.c > 0n);
    const swap = diag && opp && babs(d.c) === 1n && babs(d.a) !== 1n;
    m = by(swap ? [[d.j, 'x'], [d.i, 'y']] : [[d.i, 'x'], [d.j, 'y']]); why = diag && opp ? 'x² − Dy² = N' : '';
  }
  else if (f('eslp') || f('bremnermacleod')) return null;
  else if ((V.length === 2 || V.length === 3) && !STD_SETS.includes([...V].sort().join(','))) { m = by(used.map((i, k) => [i, 'xyz'[k]])); why = ''; }
  else return null;
  if (Object.entries(m).every(([a, b]) => a === b)) return null;
  return { map: m, why };
}
function renameProblem(P, map) {
  const newNames = P.vars.map(v => map[v] || v); if (new Set(newNames).size !== newNames.length) return null;
  const order = newNames.map((nm, i) => [nm, i]).sort((a, b) => a[0].length - b[0].length || a[0].localeCompare(b[0])).map(p => p[1]);
  const rt = ts => { let r = sortTerms(ts.map(t => ({ c: t.c, e: order.map(i => t.e[i]) }))); if (r.length && r[0].c < 0n) r = r.map(t => ({ c: -t.c, e: t.e })); return r; };
  return Object.assign({}, P, { vars: order.map(i => newNames[i]), eqs: P.eqs.map(eq => Object.assign({}, eq, { terms: rt(eq.terms) })), exclusions: P.exclusions.map(rt), steps: P.steps.slice(), renamed: map });
}
/* ================= Equal sums of like powers: sum_L x^k = sum_R y^k ================= */
function eslpData(P) {
  if (P.eqs.length !== 1) return null; const eq = P.eqs[0]; const n = P.vars.length;
  if (!eq.terms.length || eq.terms.some(t => tdeg(t) === 0)) return null;
  const k = eq.deg; if (k < 2) return null; const L = [], Rr = [];
  for (const t of eq.terms) { const nz = t.e.map((x, i) => x ? i : -1).filter(i => i >= 0); if (nz.length !== 1 || t.e[nz[0]] !== k || babs(t.c) !== 1n) return null; (t.c > 0n ? L : Rr).push(nz[0]); }
  if (!L.length || !Rr.length || L.length + Rr.length !== n) return null;
  if (L.length < Rr.length) return { k, L: Rr, R: L };
  return { k, L, R: Rr };
}
function eslpKey(d, vals) { // canonical form: each side sorted (|.| for even k), zeros dropped, sides ordered when sizes agree
  const f = v => { const r = typeof v === 'string' ? rParse(v) : v; return d.k % 2 === 0 ? R(babs(r.n), r.d) : r; };
  const cmpR = (a, b) => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; };
  const side = idx => idx.map(i => f(vals[i])).filter(r => r.n !== 0n).sort(cmpR).map(rstr);
  let a = side(d.L), b = side(d.R);
  if (d.L.length === d.R.length && a.join(',') > b.join(',')) [a, b] = [b, a];
  return { a, b, trivial: a.join(',') === b.join(','), key: a.join(',') + '=' + b.join(',') };
}
function eslpSearch(P, d, opts = {}) {
  const t0 = Date.now(), budget = opts.timeMs || 4000, cap = opts.cap || 1500000; const K = d.k;
  const lo = P.constraints.positive || P.constraints.nonzero ? 1 : 0;
  const choose = (n, r) => { let c = 1; for (let i = 0; i < r; i++) c = c * (n - i) / (i + 1); return c; };
  const sizes = [...new Set([d.L.length, d.R.length])];
  let N = 4; while (N < 100000 && sizes.every(s => choose(N + 2 + s - lo, s) <= cap)) N++;
  const exactNum = Math.pow(N, K) * Math.max(...sizes) < 2 ** 53;
  const pw = []; for (let b = 0; b <= N; b++) pw.push(exactNum ? Math.pow(b, K) : (BigInt(b) ** BigInt(K)));
  const maps = {};
  for (const s of sizes) {
    const m = new Map(); const tup = new Array(s).fill(lo);
    const rec = (pos, start, sum) => {
      if (pos === s) { const key = exactNum ? sum : sum.toString(); const arr = m.get(key); if (arr) { if (arr.length < 12) arr.push(tup.slice()); } else m.set(key, [tup.slice()]); return; }
      for (let b = start; b <= N; b++) { tup[pos] = b; rec(pos + 1, b, exactNum ? sum + pw[b] : sum + pw[b]); }
    };
    rec(0, lo, exactNum ? 0 : 0n); maps[s] = m;
    if (Date.now() - t0 > budget) break;
  }
  const sols = []; const seen = new Set(); let overflow = false;
  const A = maps[d.L.length], B = maps[d.R.length];
  if (A && B) outer: for (const [key, la] of A) {
    const lb = B.get(key); if (!lb) continue;
    for (const x of la) for (const y of lb) {
      if (d.L.length === d.R.length && x.join() >= y.join()) continue;
      const vals = new Array(P.vars.length).fill(0n); d.L.forEach((i, j) => { vals[i] = BigInt(x[j]); }); d.R.forEach((i, j) => { vals[i] = BigInt(y[j]); });
      if (vals.reduce((g, v) => bgcd(g, v), 0n) !== 1n) continue;
      const rv = vals.map(v => R(v)); const ek = eslpKey(d, rv); if (ek.trivial || seen.has(ek.key)) continue;
      if (!verify(P, rv).ok) continue;
      seen.add(ek.key); sols.push(rv.map(rstr)); if (sols.length >= 20000) { overflow = true; break outer; }
    }
  }
  const big = v => v.reduce((m, x) => { const b = babs(rParse(x).n); return b > m ? b : m; }, 0n);
  sols.sort((u, v) => { const a = big(u), b = big(v); return a < b ? -1 : a > b ? 1 : 0; });
  // the list is complete up to N; if we show only the first 200, the honest bound is just below the 201st solution's size
  let radius = N, shown = sols;
  if (overflow) { radius = null; shown = sols.slice(0, 200); }
  else if (sols.length > 200) { shown = sols.slice(0, 200); const b201 = big(sols[200]); radius = Number(b201) - 1; shown = shown.filter(v => big(v) <= BigInt(radius)); }
  return { kind: 'eslp', solutions: shown, radius, totalFound: sols.length, projective: true, nonnegOnly: K % 2 === 1, capped: overflow, ms: Date.now() - t0 };
}
/* sign symmetries: variables occurring only to even powers, and a joint flip of the rest */
function signSymmetry(P) {
  const n = P.vars.length; const all = [...P.eqs.map(e => e.terms), ...P.exclusions];
  const even = []; for (let i = 0; i < n; i++) if (all.every(ts => ts.every(t => t.e[i] % 2 === 0))) even.push(i);
  const rest = []; for (let i = 0; i < n; i++) if (!even.includes(i)) rest.push(i);
  const joint = rest.length >= 2 && all.every(ts => { const par = ts.map(t => rest.reduce((s, i) => s + t.e[i], 0) % 2); return par.every(p => p === par[0]); });
  return { even, joint, rest };
}
/* ================= Plane curves: smoothness; smooth plane cubics as elliptic curves ================= */
// A ternary form is an array of terms {c: BigInt, e: [a, b, c]}; points are primitive integer triples [X, Y, Z].
function curveForm(P) { // projective closure of one equation in two unknowns, or a homogeneous one in three
  if (P.eqs.length !== 1) return null; const eq = P.eqs[0]; const used = usedVars(eq); const d = eq.deg;
  if (used.length === 2) return { F: eq.terms.map(t => ({ c: t.c, e: [t.e[used[0]], t.e[used[1]], d - tdeg(t)] })), idx: used, homog: false, d };
  if (used.length === 3 && isHomog(eq)) return { F: eq.terms.map(t => ({ c: t.c, e: used.map(i => t.e[i]) })), idx: used, homog: true, d };
  return null;
}
const fEval = (F, p) => { let s = 0n; for (const t of F) s += t.c * p[0] ** BigInt(t.e[0]) * p[1] ** BigInt(t.e[1]) * p[2] ** BigInt(t.e[2]); return s; };
const fDiff = (F, i) => F.filter(t => t.e[i]).map(t => ({ c: t.c * BigInt(t.e[i]), e: t.e.map((k, j) => j === i ? k - 1 : k) }));
const fGrad = (F, p) => [0, 1, 2].map(i => fEval(fDiff(F, i), p));
// sparse polynomials in three variables with BigInt or R coefficients: Map 'a,b,c' -> coefficient
function mAdd(p, q, add, isZero) { const m = new Map(p); for (const [k, c] of q) { const s = m.has(k) ? add(m.get(k), c) : c; if (isZero(s)) m.delete(k); else m.set(k, s); } return m; }
function mMul(p, q, mul, add, isZero) { let m = new Map(); for (const [k1, c1] of p) { const a = k1.split(',').map(Number); for (const [k2, c2] of q) { const b = k2.split(','); const k = (a[0] + +b[0]) + ',' + (a[1] + +b[1]) + ',' + (a[2] + +b[2]); const v = mul(c1, c2); const s = m.has(k) ? add(m.get(k), v) : v; if (isZero(s)) m.delete(k); else m.set(k, s); } } return m; }
const ZI = { add: (a, b) => a + b, mul: (a, b) => a * b, isZero: a => a === 0n, one: 1n };
const QI = { add: radd, mul: rmul, isZero: a => a.n === 0n, one: R(1n) };
const zm = (p, q) => mMul(p, q, ZI.mul, ZI.add, ZI.isZero), za = (p, q) => mAdd(p, q, ZI.add, ZI.isZero);
const qm = (p, q) => mMul(p, q, QI.mul, QI.add, QI.isZero), qa = (p, q) => mAdd(p, q, QI.add, QI.isZero);
const linZ = v => { const m = new Map(); v.forEach((c, i) => { if (c) m.set(['1,0,0', '0,1,0', '0,0,1'][i], c); }); return m; };
const linQ = v => { const m = new Map(); v.forEach((c, i) => { if (c.n) m.set(['1,0,0', '0,1,0', '0,0,1'][i], c); }); return m; };
function fSubst(F, M) { // F(M v): old variable i becomes the linear form M[i] in the new variables
  const L = M.map(linZ); const pw = [[new Map([['0,0,0', 1n]])], [new Map([['0,0,0', 1n]])], [new Map([['0,0,0', 1n]])]];
  const pow = (i, k) => { while (pw[i].length <= k) pw[i].push(zm(pw[i][pw[i].length - 1], L[i])); return pw[i][k]; };
  let out = new Map(); for (const t of F) out = za(out, zm(new Map([['0,0,0', t.c]]), zm(pow(0, t.e[0]), zm(pow(1, t.e[1]), pow(2, t.e[2])))));
  return [...out].map(([k, c]) => ({ c, e: k.split(',').map(Number) }));
}
// univariate polynomials over Q, coefficients low -> high as R
const qTrim = a => { a = a.slice(); while (a.length && a[a.length - 1].n === 0n) a.pop(); return a; };
function qGcd(f, g) { let a = qTrim(f), b = qTrim(g); while (b.length) { const r = qTrim(qpolyDivmod(a, b)); a = b; b = r; } return a; }
function detZ(M) { // Bareiss, exact integer determinant
  const n = M.length; if (!n) return 1n; const A = M.map(r => r.slice()); let sign = 1n, prev = 1n;
  for (let k = 0; k < n - 1; k++) {
    if (A[k][k] === 0n) { let s = k + 1; while (s < n && A[s][k] === 0n) s++; if (s === n) return 0n; [A[k], A[s]] = [A[s], A[k]]; sign = -sign; }
    for (let i = k + 1; i < n; i++) for (let j = k + 1; j < n; j++) A[i][j] = (A[i][j] * A[k][k] - A[i][k] * A[k][j]) / prev;
    prev = A[k][k];
  }
  return sign * A[n - 1][n - 1];
}
function resZ(f, g) { // resultant of integer polynomials (low -> high), both of full stated degree
  const m = f.length - 1, n = g.length - 1; const N = m + n; if (N === 0) return 1n; const S = [];
  for (let i = 0; i < n; i++) { const r = new Array(N).fill(0n); for (let j = 0; j <= m; j++) r[i + j] = f[m - j]; S.push(r); }
  for (let i = 0; i < m; i++) { const r = new Array(N).fill(0n); for (let j = 0; j <= n; j++) r[i + j] = g[n - j]; S.push(r); }
  return detZ(S);
}
function interpQ(xs, ys) { // Newton interpolation over Q -> coefficients low -> high
  const n = xs.length; const c = ys.map(y => R(y));
  for (let j = 1; j < n; j++) for (let i = n - 1; i >= j; i--) c[i] = rdiv(rsub(c[i], c[i - 1]), R(BigInt(xs[i] - xs[i - j])));
  let p = [c[n - 1]];
  for (let i = n - 2; i >= 0; i--) { const q = new Array(p.length + 1).fill(R(0n)); for (let k = 0; k < p.length; k++) { q[k + 1] = radd(q[k + 1], p[k]); q[k] = rsub(q[k], rmul(p[k], R(BigInt(xs[i])))); } q[0] = radd(q[0], c[i]); p = q; }
  return qTrim(p);
}
// in y, at (x, z) = (s, t): coefficient list of a form, low -> high in y
const inY = (F, s, t, deg) => { const c = new Array(deg + 1).fill(0n); for (const k of F) c[k.e[1]] += k.c * s ** BigInt(k.e[0]) * t ** BigInt(k.e[2]); return c; };
/* Is the projective curve F = 0 smooth? Proof: after a change of coordinates making y^(d-1) appear in F_x and y^d in F,
   Res_y(F_x, F_y) and Res_y(F_x, F_z) are binary forms in (x, z) of degree (d-1)^2 that vanish exactly where F_x and F_y
   (resp. F_z) share a root in y; if they have no common root on P^1, the three partials never vanish together. */
// Do two polynomials over Q (low -> high, R coefficients) have no common root? Decided modulo a large prime that divides
// neither leading coefficient: a common factor over Q survives the reduction, so a trivial gcd mod p proves a trivial gcd
// over Q, with no coefficient growth. A nontrivial gcd modulo all three primes is reported as "not shown coprime".
function qCoprime(f, g) {
  const toZ = a => { a = qTrim(a); const den = a.reduce((l, c) => blcm(l, c.d), 1n); return a.map(c => c.n * (den / c.d)); };
  const A = toZ(f), B = toZ(g); if (!A.length || !B.length) return false;
  for (const p of [2147483647n, 1000000007n, 998244353n]) {
    if (A[A.length - 1] % p === 0n || B[B.length - 1] % p === 0n) continue;
    let a = A.map(c => ((c % p) + p) % p), b = B.map(c => ((c % p) + p) % p);
    while (b.length) { const inv = modInv(b[b.length - 1], p); a = a.slice();
      while (a.length >= b.length) { const c = a[a.length - 1] * inv % p, sh = a.length - b.length; if (c) for (let i = 0; i < b.length; i++) a[i + sh] = (((a[i + sh] - c * b[i]) % p) + p) % p; a.pop(); }
      while (a.length && a[a.length - 1] === 0n) a.pop(); [a, b] = [b, a]; }
    if (a.length === 1) return true;
  }
  return false;
}
const det3 = M => M[0][0] * (M[1][1] * M[2][2] - M[1][2] * M[2][1]) - M[0][1] * (M[1][0] * M[2][2] - M[1][2] * M[2][0]) + M[0][2] * (M[1][0] * M[2][1] - M[1][1] * M[2][0]);
function smoothCheck(F, d, budgetMs = 1500) {
  if (d < 2 || d > 7) return { smooth: null };
  const t0 = Date.now(); const late = () => Date.now() - t0 > budgetMs;
  { // cheap first: a singular point with coordinates in {-1, 0, 1} (the coordinate points among them)
    const g0 = [0, 1, 2].map(i => fDiff(F, i));
    for (let a = -1n; a <= 1n; a++) for (let b = -1n; b <= 1n; b++) for (let c = 0n; c <= 1n; c++) {
      const p = primT([a, b, c]); if (!p.some(v => v)) continue;
      if (g0.every(h => fEval(h, p) === 0n)) return { smooth: false, point: p };
    }
  }
  const mats = [[[1n, 0n, 0n], [0n, 1n, 0n], [0n, 0n, 1n]], [[1n, 1n, 0n], [0n, 1n, 0n], [0n, 0n, 1n]], [[1n, 0n, 0n], [1n, 1n, 1n], [0n, 0n, 1n]], [[1n, 2n, 0n], [0n, 1n, 0n], [3n, -1n, 1n]], [[2n, 1n, 1n], [1n, 1n, 0n], [1n, 0n, 2n]], [[1n, 3n, 0n], [-2n, 1n, 1n], [0n, 1n, 1n]],
    [[1n, 1n, 0n], [1n, 2n, 1n], [0n, 1n, 2n]], [[2n, 1n, 0n], [1n, 1n, 1n], [1n, 0n, 3n]], [[1n, -1n, 0n], [2n, 1n, 1n], [1n, 1n, 2n]], [[3n, 1n, 1n], [1n, 2n, 0n], [0n, 1n, 1n]]].filter(M => det3(M) !== 0n); // every matrix must be invertible (audit EF-06)
  const N = (d - 1) * (d - 1);
  for (const M of mats) {
    const G = fSubst(F, M); const g = [0, 1, 2].map(i => fDiff(G, i));
    const lead = (h, k) => h.filter(t => t.e[1] === k).reduce((s, t) => s + (t.e[0] === 0 && t.e[2] === 0 ? t.c : 0n), 0n);
    if (!lead(g[0], d - 1) || !lead(g[1], d - 1) || !lead(g[2], d - 1)) continue;
    if (late()) return { smooth: null, timedOut: true };
    const xs = [...Array(N + 1).keys()];
    const r1 = interpQ(xs, xs.map(s => resZ(inY(g[0], BigInt(s), 1n, d - 1), inY(g[1], BigInt(s), 1n, d - 1))));
    const r2 = interpQ(xs, xs.map(s => resZ(inY(g[0], BigInt(s), 1n, d - 1), inY(g[2], BigInt(s), 1n, d - 1))));
    const inf1 = resZ(inY(g[0], 1n, 0n, d - 1), inY(g[1], 1n, 0n, d - 1)), inf2 = resZ(inY(g[0], 1n, 0n, d - 1), inY(g[2], 1n, 0n, d - 1));
    if (!r1.length || !r2.length) continue; // a resultant vanishes identically
    if (qCoprime(r1, r2) && (inf1 !== 0n || inf2 !== 0n)) return { smooth: true };
  }
  if (late()) return { smooth: null, timedOut: true };
  // look for a rational singular point (a common rational zero of the partials)
  const g = [0, 1, 2].map(i => fDiff(F, i));
  for (const s of rationalSingular(F, g, d)) return { smooth: false, point: s };
  return { smooth: null };
}
function rationalSingular(F, g, d) { // rational common zeros of the partials: on the line z = 0, and affine ones via Res_y(F, F_y)
  const out = [];
  const tryPt = p => { p = primT(p); if (p.some(v => v) && g.every(h => fEval(h, p) === 0n) && !out.some(q => peqT(q, p))) out.push(p); };
  tryPt([1n, 0n, 0n]);
  const top = new Array(d + 1).fill(0n); for (const t of F) if (t.e[2] === 0) top[t.e[0]] += t.c;
  const rr = uRatRoots(top); if (rr) for (const r of rr) tryPt([r.n, r.d, 0n]);
  const degy = Math.max(...F.map(t => t.e[1]));
  if (degy > 0 && F.filter(t => t.e[1] === degy).every(t => t.e[0] === 0)) {
    const fyF = fDiff(F, 1); const xs = [...Array(d * d + 1).keys()];
    const r = interpQ(xs, xs.map(s => resZ(inY(F, BigInt(s), 1n, degy), inY(fyF, BigInt(s), 1n, degy - 1))));
    if (r.length > 1) { const den = r.reduce((l, c) => blcm(l, c.d), 1n); const xr = uRatRoots(r.map(c => c.n * (den / c.d))) || [];
      for (const x0 of xr) { const Fx0 = F.map(t => ({ c: t.c * x0.n ** BigInt(t.e[0]) * x0.d ** BigInt(d - t.e[0]), e: [0, t.e[1], t.e[2]] }));
        const ys = uRatRoots(uTrim(inY(Fx0, 0n, 1n, degy))) || []; for (const y0 of ys) tryPt([x0.n * y0.d, y0.n * x0.d, x0.d * y0.d]); } }
  }
  return out;
}
function primT(p) { const g = p.reduce((g, x) => bgcd(g, x), 0n); if (!g) return p; p = p.map(x => x / g); const s = p[2] ? p[2] : p[1] ? p[1] : p[0]; return s < 0n ? p.map(x => -x) : p; }
const crossT = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const peqT = (p, q) => crossT(p, q).every(v => v === 0n);
const dotT = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const UNIT = [[1n, 0n, 0n], [0n, 1n, 0n], [0n, 0n, 1n]];
function tangentDir(F, p) { const gr = fGrad(F, p); for (const e of UNIT) { const v = crossT(gr, e); if (v.some(x => x) && !peqT(v, p)) return v; } return null; }
function cubicThird(F, p, q) { // third intersection of the line pq (the tangent if p = q) with the cubic
  const add = (a, b, s) => a.map((x, i) => x + s * b[i]);
  if (peqT(p, q)) { const V = tangentDir(F, p); const A = (fEval(F, add(p, V, 1n)) + fEval(F, add(p, V, -1n))) / 2n; const fv = fEval(F, V); return primT(p.map((x, i) => fv * x - A * V[i])); }
  const s = fEval(F, add(p, q, 1n)), d = fEval(F, add(p, q, -1n)); const al = (s - d) / 2n, be = (s + d) / 2n;
  return primT(p.map((x, i) => be * x - al * q[i]));
}
function cubicGroup(F, O) { // the chord-and-tangent group on the cubic with origin O
  const Q0 = cubicThird(F, O, O);
  const add = (p, q) => cubicThird(F, O, cubicThird(F, p, q));
  const neg = p => cubicThird(F, p, Q0);
  const isO = p => peqT(p, O);
  const mul = (p, n) => { n = BigInt(n); if (n < 0n) { p = neg(p); n = -n; } let r = O; for (const bit of n.toString(2)) { r = add(r, r); if (bit === '1') r = add(r, p); } return r; };
  const order = p => { let q = p; for (let n = 1; n <= 12; n++) { if (isO(q)) return n; if (n < 12) q = add(q, p); } return 0; }; // Mazur: torsion has order <= 12
  return { O, Q0, add, neg, isO, mul, order, flexO: peqT(Q0, O) };
}
const isFlex = (F, p) => peqT(cubicThird(F, p, p), p);
// exact nullspace over Q (rows of R), returns basis vectors
function nullspaceQ(A, n) {
  const M = A.map(r => r.slice()); const piv = []; let row = 0;
  for (let col = 0; col < n && row < M.length; col++) {
    let s = row; while (s < M.length && M[s][col].n === 0n) s++; if (s === M.length) continue;
    [M[row], M[s]] = [M[s], M[row]]; const inv = rdiv(R(1n), M[row][col]); M[row] = M[row].map(v => rmul(v, inv));
    for (let i = 0; i < M.length; i++) if (i !== row && M[i][col].n !== 0n) { const f = M[i][col]; M[i] = M[i].map((v, j) => rsub(v, rmul(f, M[row][j]))); }
    piv.push(col); row++;
  }
  const free = []; for (let c = 0; c < n; c++) if (!piv.includes(c)) free.push(c);
  return free.map(fc => { const v = new Array(n).fill(R(0n)); v[fc] = R(1n); piv.forEach((pc, i) => { v[pc] = rneg(M[i][fc]); }); return v; });
}
const MON2 = [[2, 0, 0], [0, 2, 0], [0, 0, 2], [1, 1, 0], [1, 0, 1], [0, 1, 1]];
const MON3 = []; for (let a = 3; a >= 0; a--) for (let b = 3 - a; b >= 0; b--) MON3.push([a, b, 3 - a - b]);
const evQ = (m, p) => { let s = R(0n); for (const [k, c] of m) { const e = k.split(',').map(Number); s = radd(s, rmul(c, R(p[0] ** BigInt(e[0]) * p[1] ** BigInt(e[1]) * p[2] ** BigInt(e[2])))); } return s; };
/* Weierstrass model of a smooth plane cubic with a rational point O (Riemann–Roch): T = tangent at O, Q = third point on T,
   x = l1/T with l1 a line through Q, y = G/T^2 with G a conic through O, tangent to the cubic at Q (G = l2*T if O is a flex).
   Then 1, x, y, x^2, xy, y^2, x^3 satisfy one linear relation modulo F, found by linear algebra on sextic forms. */
function cubicWeierstrass(F, O) {
  const Tv = fGrad(F, O); const Q = cubicThird(F, O, O); const flex = peqT(Q, O);
  let l1 = null; for (const e of UNIT) { const v = crossT(Q, e); if (v.some(x => x) && !peqT(v, Tv)) { l1 = v; break; } }
  const T = linQ(Tv.map(v => R(v))), L1 = linQ(l1.map(v => R(v)));
  let G;
  if (flex) { const l2 = UNIT.find(e => dotT(e, O) !== 0n); G = qm(linQ(l2.map(v => R(v))), T); }
  else {
    const W = tangentDir(F, Q); // a second point on the tangent at Q
    const rows = [MON2.map(m => R(O[0] ** BigInt(m[0]) * O[1] ** BigInt(m[1]) * O[2] ** BigInt(m[2]))), MON2.map(m => R(Q[0] ** BigInt(m[0]) * Q[1] ** BigInt(m[1]) * Q[2] ** BigInt(m[2])))];
    rows.push(MON2.map(m => { let s = 0n; for (let i = 0; i < 3; i++) if (m[i]) { const e = m.slice(); e[i]--; s += BigInt(m[i]) * W[i] * Q[0] ** BigInt(e[0]) * Q[1] ** BigInt(e[1]) * Q[2] ** BigInt(e[2]); } return R(s); }));
    const ns = nullspaceQ(rows, 6); const toMap = v => { const m = new Map(); MON2.forEach((e, i) => { if (v[i].n) m.set(e.join(','), v[i]); }); return m; };
    const la = crossT(Q, UNIT.find(e => crossT(Q, e).some(x => x))); const lb = crossT(Q, UNIT.filter(e => crossT(Q, e).some(x => x) && !peqT(crossT(Q, e), la))[0]);
    const span = [qm(T, linQ(la.map(v => R(v)))), qm(T, linQ(lb.map(v => R(v))))].map(m => MON2.map(e => m.get(e.join(',')) || R(0n)));
    G = null; for (const v of ns) { if (nullspaceQ([...span, v].map(r => r), 6).length === 3) { G = toMap(v); break; } } // rank 3: v is outside the span
    if (!G) return null;
  }
  const T2 = qm(T, T), T3 = qm(T2, T), T4 = qm(T3, T), T5 = qm(T4, T), T6 = qm(T5, T);
  const mons = [qm(qm(G, G), T2), qm(qm(L1, G), T3), qm(G, T4), qm(qm(qm(L1, L1), L1), T3), qm(qm(L1, L1), T4), qm(L1, T5), T6];
  const Fq = new Map(F.map(t => [t.e.join(','), R(t.c)]));
  const cols = [...mons, ...MON3.map(e => qm(Fq, new Map([[e.join(','), R(-1n)]])))];
  const keys = []; for (let a = 6; a >= 0; a--) for (let b = 6 - a; b >= 0; b--) keys.push([a, b, 6 - a - b].join(','));
  const A = keys.map(k => cols.map(m => m.get(k) || R(0n)));
  const ns = nullspaceQ(A, cols.length); if (ns.length !== 1) return null;
  const k = ns[0]; const [a, b, e, c, f, g, h] = k; if (a.n === 0n || c.n === 0n) return null;
  const al = rneg(rmul(a, c)), be = rmul(a, rmul(c, c)); const aB = rmul(a, be), aB2 = rmul(a, rmul(be, be));
  let ai = [rdiv(rmul(b, al), aB), rneg(rdiv(rmul(f, rmul(al, al)), aB2)), rdiv(e, aB), rneg(rdiv(rmul(g, al), aB2)), rneg(rdiv(h, aB2))]; // a1 a2 a3 a4 a6
  const wts = [1, 2, 3, 4, 6];
  let u = ai.reduce((l, v) => blcm(l, v.d), 1n);
  const intOK = uu => ai.every((v, i) => (v.n * uu ** BigInt(wts[i])) % v.d === 0n);
  { const fu = factor(u); for (const [p] of fu.f) while (u % p === 0n && intOK(u / p)) u /= p; }
  const aint = ai.map((v, i) => v.n * u ** BigInt(wts[i]) / v.d);
  const [a1, a2, a3, a4, a6] = aint;
  const b2 = a1 * a1 + 4n * a2, b4 = 2n * a4 + a1 * a3, b6 = a3 * a3 + 4n * a6, b8 = a1 * a1 * a6 + 4n * a2 * a6 - a1 * a3 * a4 + a2 * a3 * a3 - a4 * a4;
  const c4 = b2 * b2 - 24n * b4, c6 = -b2 * b2 * b2 + 36n * b2 * b4 - 216n * b6, disc = -b2 * b2 * b8 - 8n * b4 ** 3n - 27n * b6 * b6 + 9n * b2 * b4 * b6;
  let A4 = -27n * c4, B6 = -54n * c6, w = 1n;
  { const gg = A4 && B6 ? bgcd(A4, B6) : babs(A4 || B6); if (gg) { const fu = factor(gg, 800); for (const [p] of fu.f) while ((A4 % p ** 4n === 0n) && (B6 % p ** 6n === 0n)) { A4 /= p ** 4n; B6 /= p ** 6n; w *= p; } } }
  // point maps: cubic -> long model (X, Y) -> short model (x, y) = ((36X + 3 b2)/w^2, 108(2Y + a1 X + a3)/w^3)
  const toLong = p => { const t = evQ(T, p); if (t.n === 0n) return null; const x = rdiv(evQ(L1, p), t), y = rdiv(evQ(G, p), rmul(t, t)); return [rmul(rdiv(x, al), R(u * u)), rmul(rdiv(y, be), R(u * u * u))]; };
  const longToShort = ([X, Y]) => [rdiv(radd(rmul(R(36n), X), R(3n * b2)), R(w * w)), rdiv(rmul(R(108n), radd(radd(rmul(R(2n), Y), rmul(R(a1), X)), R(a3))), R(w * w * w))];
  const shortToLong = ([x, y]) => { const X = rdiv(rsub(rmul(x, R(w * w)), R(3n * b2)), R(36n)); const Y = rdiv(rsub(rsub(rdiv(rmul(y, R(w * w * w)), R(108n)), rmul(R(a1), X)), R(a3)), R(2n)); return [X, Y]; };
  // reduced minimal model (Laska–Kraus–Connell; Cremona's normalization a1, a3 in {0, 1}, a2 in {-1, 0, 1})
  const mm = minimalModel(-48n * A4, -864n * B6); if (!mm) return null;
  const shortToMin = ([x, y]) => { const xs = rdiv(rmul(x, R(36n)), R(mm.u * mm.u)), ys = rdiv(rmul(y, R(216n)), R(mm.u ** 3n)); const X = rdiv(rsub(xs, R(3n * mm.b2)), R(36n)); return [X, rdiv(rsub(rsub(rdiv(ys, R(108n)), rmul(R(mm.a1), X)), R(mm.a3)), R(2n))]; };
  const minToShort = ([X, Y]) => { const xs = radd(rmul(R(36n), X), R(3n * mm.b2)), ys = rmul(R(108n), radd(radd(rmul(R(2n), Y), rmul(R(mm.a1), X)), R(mm.a3))); return [rdiv(rmul(xs, R(mm.u * mm.u)), R(36n)), rdiv(rmul(ys, R(mm.u ** 3n)), R(216n))]; };
  const E = { a1, a2, a3, a4, a6, b2, c4, c6, disc, A: A4, B: B6, j: disc ? R(c4 ** 3n, disc) : null, min: mm };
  // inverse map (long model -> cubic): the line l1 = x T meets the cubic at Q and at the two points with this x; pick the one with G/T^2 = y
  const fromLong = ([X, Y]) => {
    const x = rmul(rdiv(X, R(u * u)), al), y = rmul(rdiv(Y, R(u * u * u)), be);
    const ln = [0, 1, 2].map(i => rsub(R(l1[i]), rmul(x, R(Tv[i])))); const den = ln.reduce((l, v) => blcm(l, v.d), 1n); const lz = ln.map(v => v.n * (den / v.d));
    let V = null; for (const e of UNIT) { const v = crossT(lz, e); if (v.some(z => z) && !peqT(v, Q)) { V = v; break; } }
    // F(Q + t V) = t (c1 + c2 t + c3 t^2)
    const f = tt => fEval(F, Q.map((q, i) => q + tt * V[i]));
    const f1 = f(1n), fm = f(-1n), f2 = f(2n); const c3 = fEval(F, V); const c1 = (f1 - fm) / 2n - c3; const c2 = (f1 + fm) / 2n; void f2;
    const cands = [];
    if (c3 === 0n) { cands.push(V); if (c2 !== 0n) cands.push(Q.map((q, i) => q * c2 - c1 * V[i])); }
    else { const D = c2 * c2 - 4n * c3 * c1; if (D < 0n) return null; const s = isqrt(D); if (s * s !== D) return null; for (const sg of [s, -s]) { const num = -c2 + sg, dd = 2n * c3; cands.push(Q.map((q, i) => q * dd + num * V[i])); } }
    for (const p0 of cands) { const p = primT(p0); if (fEval(F, p) !== 0n) continue; const im = toLong(p); if (im && im[0].n === X.n && im[0].d === X.d && im[1].n === Y.n && im[1].d === Y.d) return p; }
    return null;
  };
  const toMin = p => { const L = toLong(p); return L ? shortToMin(longToShort(L)) : null; };
  const fromMin = P2 => fromLong(shortToLong(minToShort(P2)));
  // with a flex origin the map is linear over T: X = (p1 l1 + q1 T)/T, Y = (p2 l2 + q2 l1 + r2 T)/T
  let lin = null;
  if (flex) { const st = (s0, t0) => shortToMin(longToShort([rmul(rdiv(R(s0), al), R(u * u)), rmul(rdiv(R(t0), be), R(u * u * u))]));
    const z0 = st(0n, 0n), s1 = st(1n, 0n), t1 = st(0n, 1n); const l2 = UNIT.find(e => dotT(e, O) !== 0n);
    lin = { T: Tv, l1, l2, X: [rsub(s1[0], z0[0]), rsub(t1[0], z0[0]), z0[0]], Y: [rsub(s1[1], z0[1]), rsub(t1[1], z0[1]), z0[1]] }; } // coefficients of l1/T, l2/T, 1
  return { E, toLong, longToShort, shortToLong, fromLong, toMin, fromMin, shortToMin, minToShort, flex, O, Q, u, w, lin };
}
function minimalModel(c4, c6) {
  const disc = c4 ** 3n - c6 * c6; if (disc === 0n || disc % 1728n !== 0n) return null;
  const tryModel = (c4, c6) => { let b2 = ((-c6 % 12n) + 12n) % 12n; if (b2 > 6n) b2 -= 12n;
    if ((b2 * b2 - c4) % 24n !== 0n) return null; const b4 = (b2 * b2 - c4) / 24n; const t = -(b2 ** 3n) + 36n * b2 * b4 - c6; if (t % 216n !== 0n) return null; const b6 = t / 216n;
    const a1 = ((b2 % 2n) + 2n) % 2n, a3 = ((b6 % 2n) + 2n) % 2n; if ((b2 - a1) % 4n || (b4 - a1 * a3) % 2n || (b6 - a3) % 4n) return null;
    const a2 = (b2 - a1) / 4n, a4 = (b4 - a1 * a3) / 2n, a6 = (b6 - a3) / 4n;
    const B2 = a1 * a1 + 4n * a2, B4 = 2n * a4 + a1 * a3, B6 = a3 * a3 + 4n * a6; if (B2 * B2 - 24n * B4 !== c4 || -(B2 ** 3n) + 36n * B2 * B4 - 216n * B6 !== c6) return null;
    const B8 = a1 * a1 * a6 + 4n * a2 * a6 - a1 * a3 * a4 + a2 * a3 * a3 - a4 * a4;
    return { a1, a2, a3, a4, a6, b2, c4, c6, disc: -B2 * B2 * B8 - 8n * B4 ** 3n - 27n * B6 * B6 + 9n * B2 * B4 * B6 }; };
  const g = c4 ? (c6 ? bgcd(c4, c6) : babs(c4)) : babs(c6); let base = 1n, k2 = 0, k3 = 0;
  const fu = factor(g, 1500);
  for (const [p] of fu.f) { let k = 0, pk = p; while ((c4 % (pk ** 4n) === 0n) && (c6 % (pk ** 6n) === 0n)) { k++; pk *= p; } if (p === 2n) k2 = k; else if (p === 3n) k3 = k; else base *= p ** BigInt(k); }
  const us = []; for (let i = 0; i <= k2; i++) for (let j = 0; j <= k3; j++) us.push(base * 2n ** BigInt(i) * 3n ** BigInt(j)); us.sort((a, b) => (a > b ? -1 : 1));
  for (const u of us) { const m = tryModel(c4 / u ** 4n, c6 / u ** 6n); if (m) return { ...m, u, j: R((c4 / u ** 4n) ** 3n, m.disc), complete: fu.complete }; }
  return null;
}
// short-model arithmetic y^2 = x^3 + A x + B (null is the point at infinity)
function shAdd(A, p, q) {
  if (!p) return q; if (!q) return p;
  let lam;
  if (p[0].n === q[0].n && p[0].d === q[0].d) { if (radd(p[1], q[1]).n === 0n) return null; lam = rdiv(radd(rmul(R(3n), rmul(p[0], p[0])), R(A)), rmul(R(2n), p[1])); }
  else lam = rdiv(rsub(q[1], p[1]), rsub(q[0], p[0]));
  const x3 = rsub(rsub(rmul(lam, lam), p[0]), q[0]); return [x3, rsub(rmul(lam, rsub(p[0], x3)), p[1])];
}
function shOrder(A, p) { let q = p; for (let n = 1; n <= 12; n++) { if (!q) return n; if (q[0].d !== 1n || q[1].d !== 1n) return 0; q = shAdd(A, q, p); } return 0; } // Nagell–Lutz + Mazur
function shTorsion(A, B) { // torsion subgroup of y^2 = x^3 + A x + B (A, B integers)
  const D = 4n * A ** 3n + 27n * B * B; let m = 0n; const used = [];
  for (let p = 3n; p < 400n && used.length < 14; p += 2n) { if (!isProbablePrime(p) || (D % p === 0n)) continue;
    const sq = new Array(Number(p)).fill(0); for (let y = 0n; y < p; y++) sq[Number(y * y % p)]++;
    let cnt = 1n; for (let x = 0n; x < p; x++) { let v = (x * x * x + A * x + B) % p; if (v < 0n) v += p; cnt += BigInt(sq[Number(v)]); }
    m = bgcd(m, cnt); used.push(Number(p)); if (m === 1n) break; }
  const pts = [];
  if (m > 1n) {
    const tw = uIntRoots([B, A, 0n, 1n], true); for (const r of tw.roots) pts.push([R(r), R(0n)]);
    if (m > 2n || !tw.roots.length) {
      const fu = factor(babs(D), 1500); if (!fu.complete) return { bound: m, primes: used, pts: null };
      let ys = [1n]; for (const [p, k] of fu.f) { const nx = []; for (const y of ys) { let pp = 1n; for (let i = 0; i <= Math.floor(k / 2); i++) { nx.push(y * pp); pp *= p; } } ys = nx; }
      for (const y of ys) { const ro = uIntRoots([B - y * y, A, 0n, 1n], true); for (const x of ro.roots) for (const yy of [y, -y]) { const pt = [R(x), R(yy)]; if (shOrder(A, pt)) pts.push(pt); } }
    }
  }
  const n2 = pts.filter(p => p[1].n === 0n).length; const N = pts.length + 1;
  return { bound: m, primes: used, pts, order: N, struct: N === 1 ? 'trivial' : n2 === 3 ? `Z/2 × Z/${N / 2}` : `Z/${N}` };
}
// heights on the cubic: naive height of the primitive triple; canonical height (up to a constant factor) by symmetric doubling
const logAbs = n => { n = babs(n); if (n === 0n) return 0; const b = bitlen(n); if (b <= 1000) return Math.log(Number(n)); return (b - 900) * Math.LN2 + Math.log(Number(n >> BigInt(b - 900))); };
const hT = p => Math.max(...p.map(logAbs));
function canonHeight(Gp, p, maxBits = 3000) {
  let a = p, b = Gp.neg(p), m = 1; let est = (hT(a) + hT(b)) / 2;
  for (let k = 0; k < 6; k++) { const a2 = Gp.add(a, a), b2 = Gp.add(b, b); if (bitlen(babs(a2.reduce((s, x) => babs(x) > s ? babs(x) : s, 0n)) || 1n) > maxBits) break; a = a2; b = b2; m *= 2; est = (hT(a) + hT(b)) / (2 * m * m); if (Gp.isO(a)) return 0; }
  return est;
}
/* Smooth plane cubic: rational points of small height, an origin, the Weierstrass model, orders of the points found,
   torsion subgroup, and (numerically) how many of the points are independent. */
function cubicPoints(F, B) {
  const out = []; const seen = new Set(); const push = p => { p = primT(p); const k = p.join(','); if (!seen.has(k) && p.some(v => v) && fEval(F, p) === 0n) { seen.add(k); out.push(p); } };
  const top = new Array(4).fill(0n); for (const t of F) if (t.e[2] === 0) top[t.e[0]] += t.c; // F(x, 1, 0)
  if (top[3] === 0n) push([1n, 0n, 0n]); const rr = uRatRoots(top.slice()); if (rr) for (const r of rr) push([r.n, r.d, 0n]);
  const small = F.every(t => babs(t.c) < 2n ** 30n); const Fn = F.map(t => ({ c: Number(t.c), e: t.e }));
  for (let z = 1; z <= B; z++) for (let x = -B; x <= B; x++) for (let y = -B; y <= B; y++) {
    if (small) { let s = 0; for (const t of Fn) s += t.c * x ** t.e[0] * y ** t.e[1] * z ** t.e[2]; if (s !== 0) continue; }
    push([BigInt(x), BigInt(y), BigInt(z)]);
  }
  const neg = p => p.filter(x => x < 0n).length;
  return out.sort((p, q) => hT(p) - hT(q) || neg(p) - neg(q));
}
function cubicAnalysis(F, opts = {}) {
  let pts = cubicPoints(F, opts.B || 14);
  for (const p of opts.extra || []) { const q = primT(p); if (fEval(F, q) === 0n && !pts.some(r => peqT(r, q))) pts.push(q); }
  if (opts.first && opts.first.length) { // points to consider first when choosing a basis (generators from the curve database)
    const fs = []; for (const p of opts.first) { const q = primT(p); if (fEval(F, q) === 0n && !fs.some(r => peqT(r, q))) fs.push(q); }
    pts = [...fs, ...pts.filter(p => !fs.some(r => peqT(r, p)))]; }
  if (!pts.length) return { pts: [] };
  // origin: a rational flex if one is known (a point at infinity first), else a point at infinity, else the smallest point
  const flexes = pts.filter(p => isFlex(F, p)); const atInf = pts.filter(p => p[2] === 0n);
  const O = opts.O || flexes.find(p => p[2] === 0n) || flexes[0] || atInf[0] || pts[0];
  const W = cubicWeierstrass(F, O); if (!W) return { pts, O, fail: 'weierstrass' };
  const Gp = cubicGroup(F, O);
  const tors = W.E.disc ? shTorsion(W.E.A, W.E.B) : null;
  // The order of a point. When the torsion subgroup is known completely and every torsion point was carried to the cubic,
  // a point outside that list has infinite order: no need for its first 12 multiples, which are enormous for a large point.
  let torsC = null; if (tors && tors.pts) { try { const m = tors.pts.map(t => W.fromMin(W.shortToMin(t))); torsC = m.every(Boolean) ? m.map(primT) : null; } catch (e) { torsC = null; } }
  const ordOf = p => Gp.isO(p) ? 1 : torsC && !torsC.some(t => peqT(t, p)) ? 0 : Gp.order(p);
  const info = pts.map(p => ({ p, order: ordOf(p) }));
  // independence: greedy, with exact relations where the height pairing suggests integer coefficients
  const inf = info.filter(i => i.order === 0);
  const basis = [], rel = [], hcache = new Map(); const hh = p => { const k = p.join(','); if (!hcache.has(k)) hcache.set(k, canonHeight(Gp, p)); return hcache.get(k); };
  const pair = (p, q) => (hh(Gp.add(p, q)) - hh(p) - hh(q)) / 2;
  const deadline = Date.now() + (opts.ms || 1500);
  for (const it of inf) {
    if (Date.now() > deadline) { it.skipped = true; continue; }
    const p = it.p; const hp = hh(p);
    if (!basis.length) { basis.push(p); it.basis = 1; continue; }
    const v = basis.map(b => pair(p, b)); const Gm = basis.map(b => basis.map(c => pair(b, c)));
    const co = solveSym(Gm, v); const resid = hp - v.reduce((s, x, i) => s + x * co[i], 0);
    let found = null;
    for (let n = 1; n <= 6 && !found; n++) { const ci = co.map(c => Math.round(c * n)); if (co.some((c, i) => Math.abs(c * n - ci[i]) > 0.2)) continue;
      let q = Gp.mul(p, n); basis.forEach((b, i) => { q = Gp.add(q, Gp.mul(b, -ci[i])); }); const o = ordOf(q);
      if (o) found = { n, c: ci, torsion: o > 1 ? q : null }; }
    if (found) { it.rel = found; rel.push({ p, ...found }); }
    else if (resid > 0.05 * Math.max(1, hp)) { basis.push(p); it.basis = basis.length; }
    else it.unsure = true;
  }
  return { pts, info, O, W, Gp, tors, basis, rel, heights: basis.map(hh), flexO: W.flex };
}
function solveSym(M, v) { // small dense solve (Gaussian elimination, floats)
  const n = v.length; const A = M.map((r, i) => [...r, v[i]]);
  for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; [A[c], A[p]] = [A[p], A[c]]; if (Math.abs(A[c][c]) < 1e-12) continue;
    for (let r = 0; r < n; r++) if (r !== c) { const f = A[r][c] / A[c][c]; for (let k = c; k <= n; k++) A[r][k] -= f * A[c][k]; } }
  return A.map((r, i) => Math.abs(r[i]) < 1e-12 ? 0 : r[n] / r[i]);
}
/* Serializable report on a smooth plane cubic (runs in the worker). extra: solutions in the user's variables (strings). */
function linTex(v, names) { // integer linear form in (x, y, z) or (x, y, 1)
  const terms = []; v.forEach((c, i) => { if (!c) return; terms.push({ c, v: names[i] }); });
  if (!terms.length) return '0';
  return terms.map((t, k) => { const a = babs(t.c), s = t.c < 0n ? '-' : '+'; const body = t.v ? (a === 1n ? '' : a.toString()) + t.v : a.toString(); return (k === 0 ? (s === '-' ? '-' : '') : ' ' + s + ' ') + body; }).join('');
}
function weierTex(m, X = 'X', Y = 'Y') {
  const mon = (c, s) => c ? (c < 0n ? ' - ' : ' + ') + (babs(c) === 1n && s ? '' : babs(c).toString()) + s : '';
  return `${Y}^2${mon(m.a1, X + Y)}${mon(m.a3, Y)} = ${X}^3${mon(m.a2, X + '^2')}${mon(m.a4, X)}${mon(m.a6, '')}`;
}
function factorTex(n) { if (n === 0n) return '0'; const fu = factor(babs(n), 600); const parts = [...fu.f].map(([p, k]) => p + (k > 1 ? `^{${k}}` : '')); let rest = babs(n); for (const [p, k] of fu.f) rest /= p ** BigInt(k); if (rest > 1n) parts.push(rest.toString()); return (n < 0n ? '-' : '') + parts.join(' \\cdot '); }
function cubicReport(P, opts = {}) {
  const cf = curveForm(P); if (!cf || cf.d !== 3) return null;
  const sm = smoothCheck(cf.F, 3); if (!sm.smooth) return { smooth: sm.smooth, point: sm.point && sm.point.map(String) };
  const nv = P.vars.length;
  const toUser = p => { // projective point -> the user's variables (strings), or null at infinity
    if (cf.homog) { const v = new Array(nv).fill('0'); cf.idx.forEach((i, j) => { v[i] = p[j].toString(); }); return v; }
    if (p[2] === 0n) return null; const v = new Array(nv).fill('0'); v[cf.idx[0]] = rstr(R(p[0], p[2])); v[cf.idx[1]] = rstr(R(p[1], p[2])); return v; };
  const fromUser = v => { const r = v.map(s => rParse(s)); if (cf.homog) { const den = cf.idx.reduce((l, i) => blcm(l, r[i].d), 1n); return cf.idx.map(i => r[i].n * (den / r[i].d)); } const a = r[cf.idx[0]], b = r[cf.idx[1]]; const den = blcm(a.d, b.d); return [a.n * (den / a.d), b.n * (den / b.d), den]; };
  const extra = []; for (const v of opts.extra || []) { try { extra.push(fromUser(v)); } catch (e) { /* skip */ } }
  let an = cubicAnalysis(cf.F, { extra, ms: opts.db ? 1 : opts.ms || 1500, B: opts.B || 12 }); // with a database row the analysis is redone below, generators first
  const out = { smooth: true, homog: cf.homog, idx: cf.idx, npts: an.pts.length };
  if (!an.pts.length) return Object.assign(out, { noPoint: true });
  if (!an.W) return Object.assign(out, { fail: true });
  /* opts.db: this curve's row in the curve database (Cremona's tables, as in the LMFDB), found by its minimal model.
     Nothing in it is trusted blindly: every generator and integral point is checked on the minimal model and carried
     back to the cubic, exactly. What cannot be rechecked here (the rank, that the generators generate, that the list of
     integral points is complete) is reported as cited. The generators go first when a basis is chosen. */
  let db = null;
  if (opts.db && Array.isArray(opts.db.row) && opts.db.key === [an.W.E.min.a1, an.W.E.min.a2, an.W.E.min.a3, an.W.E.min.a4, an.W.E.min.a6].join(',')) {
    const m0 = an.W.E.min, row = opts.db.row, W0 = an.W;
    const onMin = (X, Y) => { const L = radd(radd(rmul(Y, Y), rmul(rmul(R(m0.a1), X), Y)), rmul(R(m0.a3), Y)), Rr = radd(radd(radd(rmul(rmul(X, X), X), rmul(R(m0.a2), rmul(X, X))), rmul(R(m0.a4), X)), R(m0.a6)); return L.n === Rr.n && L.d === Rr.d; };
    db = { label: String(row[0]), conductor: String(row[0]).split('.')[0], rank: row[1], rankProven: !!row[2], arank: row[3], tors: (row[4] || []).map(String), sha: row[6], gens: [], intpts: [], gensOk: true, intOk: true };
    for (const g of row[5] || []) { let X, Y, c = null, okg = false;
      try { const z = BigInt(g[2]); X = R(BigInt(g[0]), z * z); Y = R(BigInt(g[1]), z * z * z); // the tables write a point as [x, y, z] meaning (x/z^2, y/z^3)
        okg = onMin(X, Y); if (okg) c = W0.fromMin([X, Y]); } catch (e) { okg = false; }
      if (!okg || !c) db.gensOk = false;
      db.gens.push({ min: okg ? [rstr(X), rstr(Y)] : null, c }); }
    if (db.gens.length !== db.rank) db.gensOk = false;
    for (const x0 of row[7] || []) { let x; try { x = BigInt(x0); } catch (e) { db.intOk = false; continue; }
      const b = m0.a1 * x + m0.a3, f = x * x * x + m0.a2 * x * x + m0.a4 * x + m0.a6, D = b * b + 4n * f;
      if (D < 0n) { db.intOk = false; continue; } const s = isqrt(D); if (s * s !== D || (s - b) % 2n !== 0n) { db.intOk = false; continue; }
      for (const y of s === 0n ? [-b / 2n] : [(-b + s) / 2n, (-b - s) / 2n]) { let c = null; try { c = W0.fromMin([R(x), R(y)]); } catch (e) { c = null; }
        if (!c) db.intOk = false; db.intpts.push({ min: [x.toString(), y.toString()], c }); } }
    const first = db.gensOk ? db.gens.map(g => g.c) : [];
    an = cubicAnalysis(cf.F, { extra, first, O: an.O, ms: opts.ms || 1500, B: opts.B || 12 });
  }
  /* opts.pr: what PARI/GP computed for the minimal model at run time (app.js erRun): generators [x, y] and, when the
     integral points were computed, their x-coordinates. As with the database, every point is checked on the model and
     carried back to the cubic; the generators go first when a basis is chosen. */
  let pr = null;
  if (!db && opts.pr && opts.pr.key === [an.W.E.min.a1, an.W.E.min.a2, an.W.E.min.a3, an.W.E.min.a4, an.W.E.min.a6].join(',')) {
    const m0 = an.W.E.min, W0 = an.W;
    const onMin = (X, Y) => { const L = radd(radd(rmul(Y, Y), rmul(rmul(R(m0.a1), X), Y)), rmul(R(m0.a3), Y)), Rr = radd(radd(radd(rmul(rmul(X, X), X), rmul(R(m0.a2), rmul(X, X))), rmul(R(m0.a4), X)), R(m0.a6)); return L.n === Rr.n && L.d === Rr.d; };
    pr = { gens: [], intpts: [], gensOk: true, intOk: true, ints: Array.isArray(opts.pr.ints) };
    for (const g of opts.pr.gens || []) { let X, Y, c = null, okg = false;
      try { X = rParse(String(g[0])); Y = rParse(String(g[1])); okg = onMin(X, Y); if (okg) c = W0.fromMin([X, Y]); } catch (e) { okg = false; }
      if (!okg || !c) pr.gensOk = false;
      pr.gens.push({ min: okg ? [rstr(X), rstr(Y)] : null, c }); }
    for (const x0 of opts.pr.ints || []) { let x; try { x = BigInt(x0); } catch (e) { pr.intOk = false; continue; }
      const b = m0.a1 * x + m0.a3, f = x * x * x + m0.a2 * x * x + m0.a4 * x + m0.a6, D = b * b + 4n * f;
      if (D < 0n) { pr.intOk = false; continue; } const s = isqrt(D); if (s * s !== D || (s - b) % 2n !== 0n) { pr.intOk = false; continue; }
      for (const y of s === 0n ? [-b / 2n] : [(-b + s) / 2n, (-b - s) / 2n]) { let c = null; try { c = W0.fromMin([R(x), R(y)]); } catch (e) { c = null; }
        pr.intpts.push({ min: [x.toString(), y.toString()], c }); } } // c === null: the point of the model that is the cubic's point at infinity
    if (pr.gensOk && pr.gens.length) an = cubicAnalysis(cf.F, { extra, first: pr.gens.map(g => g.c), O: an.O, ms: opts.ms || 1500, B: opts.B || 12 });
  }
  const W = an.W, Gp = an.Gp, m = W.E.min;
  const projStr = p => `[${p.join(' : ')}]`;
  const minStr = p => { const im = W.toMin(p); return im ? im.map(rstr) : null; };
  out.O = { proj: projStr(an.O), user: toUser(an.O), flex: W.flex };
  out.min = { a: [m.a1, m.a2, m.a3, m.a4, m.a6].map(String), tex: weierTex(m), disc: m.disc.toString(), discTex: factorTex(m.disc), j: rstr(m.j) };
  // a squarefree minimal discriminant: every bad prime divides it exactly once, so the reduction there is multiplicative
  // (additive reduction needs p^2 | disc) and the conductor is |disc|
  try { const fu = factor(babs(m.disc), 800); if (fu.complete && [...fu.f.values()].every(k => k === 1)) { out.min.cond = babs(m.disc).toString(); out.min.condPrime = fu.f.size === 1; } } catch (e) { /* unknown */ }
  if (W.lin) { const names = cf.homog ? cf.idx.map(i => varTex(P.vars[i])) : [varTex(P.vars[cf.idx[0]]), varTex(P.vars[cf.idx[1]]), ''];
    const comb = cs => { const v = [0, 1, 2].map(i => radd(radd(rmul(cs[0], R(W.lin.l1[i])), rmul(cs[1], R(W.lin.l2[i]))), rmul(cs[2], R(W.lin.T[i])))); const den = v.reduce((l, c) => blcm(l, c.d), 1n); return v.map(c => c.n * (den / c.d)); };
    const frac = cs => { const num = comb(cs); let den = W.lin.T.slice(); const g = [...num, ...den].reduce((a, b) => bgcd(a, b), 0n) || 1n; let nn = num.map(c => c / g), dd = den.map(c => c / g); if (dd.find(c => c) < 0n) { nn = nn.map(c => -c); dd = dd.map(c => -c); } const dc = dd.findIndex(c => c); if (dd.every((c, i) => !c || i === 2) && names[2] === '') { const coef = nn.map(c => R(c, dd[2])); const parts = []; coef.forEach((c, i) => { if (!c.n) return; const sg = c.n < 0n ? '-' : '+'; const a = R(babs(c.n), c.d); const as = a.d === 1n ? (a.n === 1n && names[i] ? '' : a.n.toString()) : `\\tfrac{${a.n}}{${a.d}}`; parts.push(sg + ' ' + as + names[i]); }); return parts.join(' ').replace(/^\+ /, '').replace(/^- /, '-') || '0'; } void dc; return `\\frac{${linTex(nn, names)}}{${linTex(dd, names)}}`; };
    out.mapTex = [`X = ${frac(W.lin.X)}`, `Y = ${frac(W.lin.Y)}`]; }
  if (an.tors) out.tors = { struct: an.tors.struct, bound: an.tors.bound.toString(), primes: an.tors.primes, pts: an.tors.pts && an.tors.pts.map(t => { const c = W.fromMin(W.shortToMin(t)); return { min: W.shortToMin(t).map(rstr), user: c ? toUser(c) : null, proj: c ? projStr(c) : null }; }) };
  // points found: orders, relations, basis
  const label = new Map(); an.basis.forEach((b, i) => label.set(b.join(','), an.basis.length === 1 ? 'P' : `P_{${i + 1}}`));
  const combTex = (n, c, tor) => { const parts = []; c.forEach((k, i) => { if (!k) return; const L = label.get(an.basis[i].join(',')); parts.push((k < 0 ? '-' : '+') + (Math.abs(k) === 1 ? '' : Math.abs(k)) + L); }); if (tor) parts.push('+T'); let s = parts.join('').replace(/^\+/, ''); return (n > 1 ? n + '\\,Q = ' : '') + (s || 'O'); };
  out.points = an.info.map(it => ({ user: toUser(it.p), proj: projStr(it.p), min: minStr(it.p), order: it.order, label: label.get(it.p.join(',')) || null, rel: it.rel ? combTex(it.rel.n, it.rel.c, it.rel.torsion) : null, relN: it.rel ? it.rel.n : 0, unsure: !!it.unsure, skipped: !!it.skipped, digits: Math.max(...it.p.map(x => babs(x).toString().length)) }));
  try { out.descent = twoIsogenyDescent(m.a1, m.a2, m.a3, m.a4, m.a6); } catch (e) { out.descent = null; }
  out.rankLB = an.basis.length ? 1 : 0; out.rankEst = an.basis.length; out.heights = an.heights;
  if (an.basis.length >= 2) { const n = an.basis.length; const hh = p => canonHeight(Gp, p); const M = an.basis.map(b => an.basis.map(c => (hh(Gp.add(b, c)) - hh(b) - hh(c)) / 2)); out.regulator = detF(M); }
  // more points from the group law: small combinations of the basis, plus torsion
  const gens = []; const r = an.basis.length;
  if (r) { const N = r === 1 ? 8 : r === 2 ? 3 : 2; const torsC = [an.O]; if (an.tors && an.tors.pts) for (const t of an.tors.pts) { const c = W.fromMin(W.shortToMin(t)); if (c) torsC.push(c); }
    const coeffs = []; const rec = (i, acc) => { if (i === r) { if (acc.some(x => x)) coeffs.push(acc.slice()); return; } for (let k = -N; k <= N; k++) { acc.push(k); rec(i + 1, acc); acc.pop(); } }; rec(0, []);
    const deadline = Date.now() + 800;
    const bdig = an.basis.map(b0 => Math.max(...b0.map(x => babs(x).toString().length))); // a combination has about sum k_i^2 * digits(P_i) digits: skip those that would be dropped anyway
    for (const c of coeffs) { if (Date.now() > deadline) break; if (c.reduce((a0, k, i) => a0 + k * k * bdig[i], 0) > 700) continue; let q = an.O; c.forEach((k, i) => { q = Gp.add(q, Gp.mul(an.basis[i], k)); });
      for (const t of torsC) { const s = Gp.add(q, t); const u = toUser(s); if (!u) continue; const dg = Math.max(...s.map(x => babs(x).toString().length)); if (dg > 400) continue;
        gens.push({ user: u, how: combTex(1, c, t !== an.O), digits: dg, integral: !cf.homog && s[2] !== 0n && babs(s[2]) === 1n }); } }
    gens.sort((a, b) => a.digits - b.digits); }
  out.gens = gens.slice(0, 400);
  let intMap = false;
  if (db || pr) {
    // is the change of coordinates to the minimal model a polynomial map with integer coefficients? Then every integer
    // point of the cubic lands on an integral point of the model, so the model's integral points bound the integer solutions.
    if (W.lin && !cf.homog && W.lin.T[0] === 0n && W.lin.T[1] === 0n && W.lin.T[2] !== 0n) {
      const co = cs => [0, 1, 2].map(i => rdiv(radd(radd(rmul(cs[0], R(W.lin.l1[i])), rmul(cs[1], R(W.lin.l2[i]))), rmul(cs[2], R(W.lin.T[i]))), R(W.lin.T[2])));
      intMap = [...co(W.lin.X), ...co(W.lin.Y)].every(v => v.d === 1n); }
  }
  const isInt = u => !!u && u.every(x => !x.includes('/'));
  if (pr) out.pr = { gensOk: pr.gensOk, intOk: pr.intOk, ints: pr.ints, intMap,
    gens: pr.gens.map(g => ({ min: g.min, user: g.c ? toUser(g.c) : null, proj: g.c ? projStr(g.c) : null, label: g.c ? label.get(primT(g.c).join(',')) || null : null })),
    intpts: pr.intpts.map(q => { const u = q.c ? toUser(q.c) : null; return { min: q.min, user: u, integral: isInt(u) }; }) };
  if (db) {
    const basisIsDb = db.gensOk && an.basis.length === db.rank && db.gens.every(g => an.basis.some(b => peqT(b, primT(g.c))));
    out.db = { label: db.label, conductor: db.conductor, rank: db.rank, rankProven: db.rankProven, arank: db.arank, tors: db.tors, sha: db.sha,
      gensOk: db.gensOk, intOk: db.intOk, intMap, basisIsDb,
      gens: db.gens.map(g => ({ min: g.min, user: g.c ? toUser(g.c) : null, proj: g.c ? projStr(g.c) : null, label: g.c ? label.get(primT(g.c).join(',')) || null : null })),
      intpts: db.intpts.map(q => { const u = q.c ? toUser(q.c) : null; return { min: q.min, user: u, integral: isInt(u) }; }) };
  }
  return out;
}
function detF(M) { const n = M.length; const A = M.map(r => r.slice()); let d = 1; for (let c = 0; c < n; c++) { let p = c; for (let r = c + 1; r < n; r++) if (Math.abs(A[r][c]) > Math.abs(A[p][c])) p = r; if (Math.abs(A[p][c]) < 1e-15) return 0; if (p !== c) { [A[p], A[c]] = [A[c], A[p]]; d = -d; } d *= A[c][c]; for (let r = c + 1; r < n; r++) { const f = A[r][c] / A[c][c]; for (let k = c; k < n; k++) A[r][k] -= f * A[c][k]; } } return d; }
/* Integer points on a plane cubic with exactly one real point at infinity, and that point rational: every integer point
   lies on a line b x - a y = m parallel to the asymptote; on it f = A(m) s^2 + B(m) s + C(m), whose discriminant is a
   quartic in m with negative leading coefficient, so only finitely many m carry real points. Each is checked exactly. */
function cubicSlices(P, opts = {}) {
  if (P.eqs.length !== 1) return null; const eq = P.eqs[0]; if (eq.deg !== 3) return null;
  const used = usedVars(eq); if (used.length !== 2) return null; const [ix, iy] = used;
  const T = eq.terms.map(t => ({ c: t.c, i: t.e[ix], j: t.e[iy] }));
  const top = [0n, 0n, 0n, 0n]; for (const t of T) if (t.i + t.j === 3) top[t.i] += t.c; // F3(x, 1) = sum top[i] x^i
  let dir = null; const roots = [];
  if (top[3] === 0n) roots.push([1n, 0n]); const rr = uRatRoots(top.slice()); if (rr) for (const r of rr) roots.push([r.n, r.d]);
  if (roots.length !== 1) return null; const [a, b] = roots[0];
  // the cofactor of (b x - a y) must have no real root: F3 = (b x - a y) q(x, y), q of negative discriminant
  // q(x, 1) = F3(x, 1)/(b x - a); synthetic division over Q
  const lin = [R(-a), R(b)]; const num = top.map(c => R(c)); const qd = [];
  { let rem = num.slice(); const dl = rem.length - 1; while (rem.length && rem[rem.length - 1].n === 0n) rem.pop(); const dg = rem.length - 1;
    if (b === 0n) { // direction [1:0]: F3 has no x^3 term; F3 = y * q with q(x,1) = sum top[i] x^i / ... handled via y-division
      dir = 'x'; } void dl; void dg; }
  let qx; // q as (c2, c1, c0) in q = c2 x^2 + c1 x y + c0 y^2
  if (b === 0n) { // F3 = y (top2 x^2 + top1 x y + top0 y^2) up to sign of a; here a = 1
    if (top[3] !== 0n) return null; qx = [top[2], top[1], top[0]]; }
  else { const n3 = num; // divide sum n_i x^i by (b x - a)
    const q2 = rdiv(n3[3], R(b)); const q1 = rdiv(radd(n3[2], rmul(q2, R(a))), R(b)); const q0 = rdiv(radd(n3[1], rmul(q1, R(a))), R(b));
    if (radd(n3[0], rmul(q0, R(a))).n !== 0n) return null; const den = blcm(blcm(q2.d, q1.d), q0.d); qx = [q2, q1, q0].map(v => v.n * (den / v.d)); }
  if (qx[1] * qx[1] - 4n * qx[0] * qx[2] >= 0n) return null; void lin; void qd; void dir;
  // integers p, q with b p - a q = 1
  const eg = (u, v) => { if (v === 0n) return [u < 0n ? -1n : 1n, 0n, babs(u)]; const [x1, y1, g] = eg(v, u % v); return [y1, x1 - (u / v) * y1, g]; };
  const [pp, qneg, g] = eg(b, -a); if (g !== 1n) return null; const p0 = pp, q0 = qneg; // b*p0 + (-a)*q0 = 1
  // g(m, s) = f(m p0 + a s, m q0 + b s) as a map 'i,j' -> BigInt (powers of m, s)
  const lx = new Map([['1,0', p0], ['0,1', a]]), ly = new Map([['1,0', q0], ['0,1', b]]);
  const mul2 = (P1, P2) => { const out = new Map(); for (const [k1, c1] of P1) { const [u1, v1] = k1.split(',').map(Number); for (const [k2, c2] of P2) { const [u2, v2] = k2.split(',').map(Number); const k = (u1 + u2) + ',' + (v1 + v2); out.set(k, (out.get(k) || 0n) + c1 * c2); } } return out; };
  const pw = (L, e) => { let r = new Map([['0,0', 1n]]); for (let i = 0; i < e; i++) r = mul2(r, L); return r; };
  const G = new Map(); for (const t of T) { for (const [k, c] of mul2(pw(lx, t.i), pw(ly, t.j))) G.set(k, (G.get(k) || 0n) + t.c * c); }
  const co = (i, j) => G.get(i + ',' + j) || 0n;
  if (co(0, 3) !== 0n) return null;
  const A = [co(0, 2), co(1, 2)], Bq = [co(0, 1), co(1, 1), co(2, 1)], C = [co(0, 0), co(1, 0), co(2, 0), co(3, 0)];
  const pmulU = (u, v) => { const r = new Array(u.length + v.length - 1).fill(0n); u.forEach((x, i) => v.forEach((y, j) => { r[i + j] += x * y; })); return r; };
  const B2 = pmulU(Bq, Bq), AC = pmulU(A, C); const D = [0, 1, 2, 3, 4].map(i => (B2[i] || 0n) - 4n * (AC[i] || 0n));
  if (D[4] >= 0n) return null;
  // Fujiwara bound on the real roots of D, padded
  const d4 = Math.abs(Number(D[4])); let Mf = 0; for (let i = 1; i <= 4; i++) { let v = Math.abs(Number(D[4 - i])) / d4; if (i === 4) v /= 2; Mf = Math.max(Mf, Math.pow(v, 1 / i)); }
  const M = BigInt(Math.ceil(2 * Mf * 1.001 + 2)); if (!isFinite(Mf) || M > BigInt(opts.cap || 4000000)) return { tooBig: true, M: M.toString() };
  const ev = (c, m) => { let s = 0n; for (let i = c.length - 1; i >= 0; i--) s = s * m + c[i]; return s; };
  const sols = []; let lo = null, hi = null; let infinite = false;
  for (let m = -M; m <= M; m++) {
    const dv = ev(D, m); if (dv < 0n) continue; if (lo === null) lo = m; hi = m;
    const Am = ev(A, m), Bm = ev(Bq, m), Cm = ev(C, m); const ss = [];
    if (Am !== 0n) { const r = isqrt(dv); if (r * r === dv) for (const sg of r ? [r, -r] : [r]) { const nn = -Bm + sg, dd = 2n * Am; if (nn % dd === 0n) ss.push(nn / dd); } }
    else if (Bm !== 0n) { if (Cm % Bm === 0n) ss.push(-Cm / Bm); }
    else if (Cm === 0n) { infinite = true; break; }
    for (const s of ss) { const v = new Array(P.vars.length).fill(0n); v[ix] = m * p0 + a * s; v[iy] = m * q0 + b * s; sols.push(v.map(String)); }
  }
  if (infinite) return null;
  const vx = varTex(P.vars[ix]), vy = varTex(P.vars[iy]);
  const lineTex = (b === 1n ? '' : b === -1n ? '-' : b.toString()) + vx + (a === 0n ? '' : (a > 0n ? ' - ' : ' + ') + (babs(a) === 1n ? '' : babs(a).toString()) + vy);
  const polyTex = (c, v) => { const parts = []; for (let i = c.length - 1; i >= 0; i--) { if (!c[i]) continue; const sg = c[i] < 0n ? '-' : '+'; const ab = babs(c[i]); parts.push(`${sg} ${i && ab === 1n ? '' : ab}${i ? v + (i > 1 ? '^{' + i + '}' : '') : ''}`); } return parts.join(' ').replace(/^\+ /, '').replace(/^- /, '-') || '0'; };
  return { solutions: sols, lineTex, a: a.toString(), b: b.toString(), discTex: polyTex(D, 'm'), M: M.toString(), lo: lo === null ? null : lo.toString(), hi: hi === null ? null : hi.toString() };
}
/* ================= Proof rules (2026-12-07, Dot's proposal; NOTES "Proof rules") =================
   A proof rule is a theorem plus a bounded recognizer, a machine-checkable certificate, an independent verifier, and the
   propagation of its conclusion. The recognizers only propose; `ruleVerify` re-derives everything from the certificate and
   the problem (exact polynomial identities, the non-congruence test) and knows nothing about how it was found. A rule that
   fires gives a necessary condition (a monomial must vanish); `ruleSolve` substitutes each zero, solves what is left when it
   is a system of binomial relations, and applies the constraints. A recognizer that does not fire proves nothing.

   Rule 'triangle-area' (the first): if d is a non-congruent number, there are no rationals a, b, c, q with
   a^2 + b^2 = c^2, ab = 2 delta q^2, |delta| = d r^2 (r rational) and q != 0. (If q != 0 then ab != 0, and |a|, |b|, |c| are the
   sides of a rational right triangle of area |delta| q^2 = d (rq)^2; dividing by |rq| gives area d.) The certificate gives
   a, b, c, q as polynomials in the problem's variables and the multipliers that make a^2 + b^2 - c^2 and ab - 2 delta q^2
   combinations of the equations; q is a monomial, so one of its variables is 0. d is certified non-congruent by Tunnell's
   counts A != 2B (Tunnell 1983 with Coates-Wiles 1977, unconditional), or for d = 1 by Fermat's right-triangle theorem. */
const qpKey = e => e.join(',');
function qpFrom(terms) { const m = new Map(); for (const t of terms) { const c = typeof t.c === 'bigint' ? R(t.c) : typeof t.c === 'string' ? rParse(t.c) : t.c; const k = qpKey(t.e); const s = radd(m.get(k) || R(0n), c); if (s.n === 0n) m.delete(k); else m.set(k, s); } return m; }
function qpAdd(a, b, sc) { const m = new Map(a); for (const [k, c] of b) { const s = radd(m.get(k) || R(0n), sc ? rmul(c, sc) : c); if (s.n === 0n) m.delete(k); else m.set(k, s); } return m; }
function qpMul(a, b) { const m = new Map(); for (const [k1, c1] of a) { const e1 = k1.split(',').map(Number); for (const [k2, c2] of b) { const k = qpKey(k2.split(',').map((x, i) => +x + e1[i])); const s = radd(m.get(k) || R(0n), rmul(c1, c2)); if (s.n === 0n) m.delete(k); else m.set(k, s); } } return m; }
const qpScale = (a, c) => qpAdd(new Map(), a, c);
const qpMono = (n, pows, c = R(1n)) => { const e = new Array(n).fill(0); for (const [i, k] of pows) e[i] += k; return c.n === 0n ? new Map() : new Map([[qpKey(e), c]]); };
const qpTerms = m => [...m].map(([k, c]) => ({ c: rstr(c), e: k.split(',').map(Number) }));
const qpIsZero = m => m.size === 0;
function qpDivExact(a, b) { // exact multivariate division a / b (lex order), or null
  if (!b.size) return null; const lexCmp = (x, y) => { for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] - y[i]; return 0; };
  const lead = m => { let best = null; for (const k of m.keys()) { const e = k.split(',').map(Number); if (!best || lexCmp(e, best) > 0) best = e; } return best; };
  const lb = lead(b), cb = b.get(qpKey(lb)); let r = new Map(a), q = new Map();
  for (let it = 0; r.size && it < 400; it++) { const lr = lead(r); const de = lr.map((x, i) => x - lb[i]); if (de.some(x => x < 0)) return null;
    const t = new Map([[qpKey(de), rdiv(r.get(qpKey(lr)), cb)]]); q = qpAdd(q, t); r = qpAdd(r, qpMul(t, b), R(-1n)); }
  return r.size ? null : q;
}
/* exact rational linear algebra: rref of the rows, with T recording each reduced row as a combination of the original rows */
function qRref(rows, ncol) {
  const m = rows.length; const A = rows.map(r => r.slice()); const T = rows.map((_, i) => rows.map((_, j) => R(i === j ? 1n : 0n))); const piv = []; let r = 0;
  for (let c = 0; c < ncol && r < m; c++) { let p = -1; for (let i = r; i < m; i++) if (A[i][c].n !== 0n) { p = i; break; } if (p < 0) continue;
    [A[r], A[p]] = [A[p], A[r]]; [T[r], T[p]] = [T[p], T[r]]; const inv = rdiv(R(1n), A[r][c]); A[r] = A[r].map(x => rmul(x, inv)); T[r] = T[r].map(x => rmul(x, inv));
    for (let i = 0; i < m; i++) if (i !== r && A[i][c].n !== 0n) { const f = A[i][c]; A[i] = A[i].map((x, j) => rsub(x, rmul(f, A[r][j]))); T[i] = T[i].map((x, j) => rsub(x, rmul(f, T[r][j]))); }
    piv.push(c); r++; }
  return { A: A.slice(0, r), T: T.slice(0, r), piv, rank: r };
}
/* the equations as vectors over their monomials */
function rowSpace(P) {
  const keys = []; const idx = new Map(); const add = k => { if (!idx.has(k)) { idx.set(k, keys.length); keys.push(k); } return idx.get(k); };
  for (const eq of P.eqs) for (const t of eq.terms) add(qpKey(t.e));
  const rows = P.eqs.map(eq => { const v = keys.map(() => R(0n)); for (const t of eq.terms) v[idx.get(qpKey(t.e))] = radd(v[idx.get(qpKey(t.e))], R(t.c)); return v; });
  return { keys, idx, rows, rr: qRref(rows, keys.length) };
}
function rsExpress(rs, poly) { // constants lambda with sum lambda_r E_r = poly, or null
  for (const k of poly.keys()) if (!rs.idx.has(k)) return null;
  const tau = rs.keys.map(k => poly.get(k) || R(0n)); let res = tau.slice(); let lam = rs.rows.map(() => R(0n));
  rs.rr.piv.forEach((c, i) => { const f = res[c]; if (f.n === 0n) return; res = res.map((x, j) => rsub(x, rmul(f, rs.rr.A[i][j]))); lam = lam.map((x, j) => radd(x, rmul(f, rs.rr.T[i][j]))); });
  return res.every(x => x.n === 0n) ? lam : null;
}
function rsSupported(rs, cols) { // the subspace of the row space supported on the given columns: basis as [{vec, lam}]
  const outside = rs.keys.map((_, j) => j).filter(j => !cols.includes(j)); const k = rs.rr.rank; if (!k) return [];
  const M = outside.map(j => rs.rr.A.map(row => row[j])); const red = qRref(M, k); const free = [...Array(k).keys()].filter(c => !red.piv.includes(c));
  return free.map(f => { const c = new Array(k).fill(R(0n)); c[f] = R(1n); red.piv.forEach((pc, i) => { c[pc] = rneg(red.A[i][f]); });
    const vec = rs.keys.map((_, j) => c.reduce((s, ci, i) => radd(s, rmul(ci, rs.rr.A[i][j])), R(0n)));
    const lam = rs.rows.map((_, j) => c.reduce((s, ci, i) => radd(s, rmul(ci, rs.rr.T[i][j])), R(0n))); return { vec, lam }; });
}
/* squarefree class of a positive rational: m squarefree and r with x = m r^2 */
function sqClass(x) { if (x.n <= 0n) return null; const N = x.n * x.d; const fm = factor(N, 400); if (!fm.complete) return null;
  let m = 1n; for (const [p, e] of fm.f) if (e % 2) m *= p; const r2 = rdiv(x, R(m)); const a = isqrt(r2.n), b = isqrt(r2.d); if (a * a !== r2.n || b * b !== r2.d) return null; return { m, r: R(a, b) }; }
const ratSqrt = x => { if (x.n < 0n) return null; const a = isqrt(x.n), b = isqrt(x.d); return a * a === x.n && b * b === x.d ? R(a, b) : null; };
/* Tunnell's counts for squarefree m: A = #{x^2 + a y^2 + 8 z^2 = N}, B = #{x^2 + a y^2 + 32 z^2 = N}, a = 2 (m odd, N = m) or 4 (m even, N = m/2).
   A != 2B proves m is not congruent (Tunnell 1983, the direction that rests on Coates-Wiles 1977). */
function tunnellCounts(m, maxN = 4e7) {
  m = BigInt(m); const even = m % 2n === 0n, N = Number(even ? m / 2n : m); if (N > maxN) return null;
  const a = even ? 4 : 2; let A = 0, B = 0; const isq = v => { const r = Math.round(Math.sqrt(v)); return r * r === v ? r : -1; };
  for (let z = 0; 8 * z * z <= N; z++) for (let y = 0; a * y * y + 8 * z * z <= N; y++) { const x = isq(N - a * y * y - 8 * z * z); if (x < 0) continue; const w = (x ? 2 : 1) * (y ? 2 : 1) * (z ? 2 : 1); A += w; if (z % 2 === 0) B += w; }
  return { m: String(m), even, N, A, B };
}
function nonCongruent(m) { m = BigInt(m); if (m < 1n || !isSqfreeInt(m)) return null; const T = tunnellCounts(m); if (!T || T.A === 2 * T.B) return null; return Object.assign({ how: m === 1n ? 'fermat' : 'tunnell' }, T); }
function isSqfreeInt(m) { const fm = factor(m, 400); return fm.complete && [...fm.f.values()].every(e => e === 1); }
/* recognizers: each returns candidate triangles { variant, a, b, c, q, delta, mult?: [poly per equation] } */
function triCandidates(P) {
  const n = P.vars.length, out = []; if (n < 2 || n > 10 || P.expo) return out;
  const pure = (t, i, k) => t.e[i] === k && t.e.every((x, j) => j === i || !x);
  const mono = (pows, c) => qpMono(n, pows, c);
  /* one equation: the curve alpha y^2 = beta x^3 + gamma x, and quartics alpha w^2 = beta u^4 + gamma v^4 (v^4 may be 1) */
  for (const eq of P.eqs) { const ts = eq.terms; if (ts.length !== 3) continue;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) { if (x === y) continue; const ty = ts.find(t => pure(t, y, 2)), t3 = ts.find(t => pure(t, x, 3)), t1 = ts.find(t => pure(t, x, 1)); if (!ty || !t3 || !t1) continue;
      const al = R(ty.c), be = R(-t3.c), ga = R(-t1.c); const N = rneg(rmul(rmul(al, al), rmul(be, ga))); const mq = ratSqrt(N); if (!mq || mq.n === 0n) continue;
      const X = mono([[x, 1]], rmul(al, be)), Y = mono([[y, 1]], rmul(rmul(al, al), be)), m2 = qpFrom([{ c: rmul(mq, mq), e: new Array(n).fill(0) }]);
      const X2 = qpMul(X, X); out.push({ variant: 'curve', a: qpAdd(X2, m2, R(-1n)), b: qpScale(X, R(2n * mq.n, mq.d)), c: qpAdd(X2, m2), q: Y, delta: mq, map: { x, y, alpha: rstr(al), beta: rstr(be), gamma: rstr(ga), m: rstr(mq) } }); }
    for (let w = 0; w < n; w++) for (const we of [2, 4]) { const tw = ts.find(t => pure(t, w, we)); if (!tw) continue; const rest = ts.filter(t => t !== tw);
      const fours = rest.map(t => { const i = t.e.findIndex(k => k); return i < 0 ? { i: -1, t } : pure(t, i, 4) && i !== w ? { i, t } : null; }); if (fours.some(f => !f) || fours.filter(f => f.i < 0).length > 1) continue;
      for (const [U, V] of [[fours[0], fours[1]], [fours[1], fours[0]]]) { if (U.i < 0) continue;
        const al = R(tw.c), be = R(-U.t.c), ga = R(-V.t.c); const s = ratSqrt(rmul(al, be)); if (!s || s.n === 0n) continue;
        const u2 = mono([[U.i, 2]]), v2 = V.i < 0 ? mono([]) : mono([[V.i, 2]]), W = mono([[w, we / 2]], al); const ag = rmul(al, ga);
        if (ag.n > 0n) { const k = ratSqrt(ag); if (!k) continue; out.push({ variant: 'quartic-sum', a: qpScale(u2, s), b: qpScale(v2, k), c: W, q: mono(V.i < 0 ? [[U.i, 1]] : [[U.i, 1], [V.i, 1]]), delta: rdiv(rmul(s, k), R(2n)), map: { u: U.i, v: V.i, w, we, s: rstr(s), k: rstr(k) } }); }
        else if (ag.n < 0n) { const k = ratSqrt(rneg(ag)); if (!k) continue; const M = qpScale(u2, s), Nn = qpScale(v2, k); const M2 = qpMul(M, M), N2 = qpMul(Nn, Nn);
          out.push({ variant: 'quartic-difference', a: qpAdd(M2, N2, R(-1n)), b: qpScale(qpMul(M, Nn), R(2n)), c: qpAdd(M2, N2), q: mono(V.i < 0 ? [[U.i, 1], [w, we / 2]] : [[U.i, 1], [V.i, 1], [w, we / 2]], al), delta: rmul(s, k), map: { u: U.i, v: V.i, w, we, s: rstr(s), k: rstr(k) } }); } } } }
  /* systems: the rational row space of the equations (Stage B: one-dimensional relations on three squares) */
  if (P.eqs.length >= 2) { const rs = rowSpace(P); const zero = new Array(n).fill(0); const dcol = [...Array(n).keys()].map(i => { const e = zero.slice(); e[i] = 2; return rs.idx.has(qpKey(e)) ? rs.idx.get(qpKey(e)) : -1; });
    const rels = []; const sq = (i) => mono([[i, 2]]);
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) for (let k = j + 1; k < n; k++) { const S3 = [i, j, k]; if (S3.some(v => dcol[v] < 0)) continue;
      const sp = rsSupported(rs, S3.map(v => dcol[v])); if (sp.length !== 1) continue; const co = S3.map(v => sp[0].vec[dcol[v]]); if (co.some(c => c.n === 0n)) continue; rels.push({ S: S3, co }); }
    for (const r1 of rels) for (const r2 of rels) { if (r1 === r2) continue; const sh = r1.S.filter(v => r2.S.includes(v)); if (sh.length !== 2) continue; const K = r1.S.find(v => !sh.includes(v)), L = r2.S.find(v => !sh.includes(v));
      for (const [X, Y] of [[sh[0], sh[1]], [sh[1], sh[0]]]) { const c1 = v => rdiv(r1.co[r1.S.indexOf(v)], r1.co[r1.S.indexOf(X)]), c2 = v => rdiv(r2.co[r2.S.indexOf(v)], r2.co[r2.S.indexOf(X)]);
        const al = c1(Y); if (al.n <= 0n || rstr(c2(Y)) !== rstr(rneg(al))) continue; const s = ratSqrt(rneg(c1(K))), t = ratSqrt(rneg(c2(L))); if (!s || !t) continue;
        const sK = mono([[K, 1]], s), tL = mono([[L, 1]], t); out.push({ variant: 'diagonal', a: qpAdd(sK, tL), b: qpAdd(sK, tL, R(-1n)), c: mono([[X, 1]], R(2n)), q: mono([[Y, 1]]), delta: al, map: { X, Y, K, L, alpha: rstr(al), s: rstr(s), t: rstr(t) } }); } }
    /* Stage A: x^2 + d y^2 - z^2 and x^2 - d y^2 - w^2 for small certified d, when the intersections above are not one-dimensional */
    if (n <= 7) for (const d of [1n, 2n, 3n, 10n, 11n]) for (let X = 0; X < n; X++) for (let Y = 0; Y < n; Y++) for (let K = 0; K < n; K++) for (let L = 0; L < n; L++) { if (new Set([X, Y, K, L]).size < 4 || [X, Y, K, L].some(v => dcol[v] < 0)) continue;
      const t1 = qpAdd(qpAdd(sq(X), sq(Y), R(d)), sq(K), R(-1n)), t2 = qpAdd(qpAdd(sq(X), sq(Y), R(-d)), sq(L), R(-1n)); if (!rsExpress(rs, t1) || !rsExpress(rs, t2)) continue;
      out.push({ variant: 'diagonal', a: qpAdd(mono([[K, 1]]), mono([[L, 1]])), b: qpAdd(mono([[K, 1]]), mono([[L, 1]]), R(-1n)), c: mono([[X, 1]], R(2n)), q: mono([[Y, 1]]), delta: R(d), map: { X, Y, K, L, alpha: String(d), s: '1', t: '1', stageA: true } }); }
    /* right triangle with square-class area: x^2 + p^2 y^2 = s^2 z^2 and x y = e w^2 in the row space */
    for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) { if (i === j) continue; const ex = zero.slice(); ex[i] = 1; ex[j] = 1; const cx = rs.idx.get(qpKey(ex)); if (cx === undefined) continue;
      for (let l = 0; l < n; l++) { if (l === i || l === j || dcol[l] < 0) continue; const sp = rsSupported(rs, [cx, dcol[l]]); if (sp.length !== 1) continue; const v = sp[0].vec; if (v[cx].n === 0n || v[dcol[l]].n === 0n) continue; const e = rneg(rdiv(v[dcol[l]], v[cx]));
        for (let k = 0; k < n; k++) { if (k === i || k === j || dcol[i] < 0 || dcol[j] < 0 || dcol[k] < 0) continue; const s3 = rsSupported(rs, [dcol[i], dcol[j], dcol[k]]); if (s3.length !== 1) continue; const w3 = s3[0].vec;
          const p2 = rdiv(w3[dcol[j]], w3[dcol[i]]), s2 = rneg(rdiv(w3[dcol[k]], w3[dcol[i]])); const p = ratSqrt(p2), s = ratSqrt(s2); if (!p || !s || p.n === 0n || s.n === 0n) continue;
          out.push({ variant: 'right-triangle', a: mono([[i, 1]]), b: mono([[j, 1]], p), c: mono([[k, 1]], s), q: mono([[l, 1]]), delta: rdiv(rmul(p, e), R(2n)), map: { X: i, Y: j, Z: k, W: l, p: rstr(p), s: rstr(s), e: rstr(e) } }); } } } }
  return out;
}
/* express a polynomial as a combination of the equations: constants (row space), else one equation times a polynomial */
function ruleExpress(P, rs, poly) {
  if (qpIsZero(poly)) return P.eqs.map(() => []);
  const lam = rsExpress(rs, poly); if (lam) return lam.map(c => c.n === 0n ? [] : [{ c: rstr(c), e: new Array(P.vars.length).fill(0) }]);
  for (let r = 0; r < P.eqs.length; r++) { const q = qpDivExact(poly, qpFrom(P.eqs[r].terms)); if (q) return P.eqs.map((_, j) => j === r ? qpTerms(q) : []); }
  return null;
}
function ruleCert(P, cand, rs) {
  const sq = x => qpMul(x, x); const pyth = qpAdd(qpAdd(sq(cand.a), sq(cand.b)), sq(cand.c), R(-1n)); const area = qpAdd(qpMul(cand.a, cand.b), sq(cand.q), rmul(R(-2n), cand.delta));
  if (cand.q.size !== 1) return null; const cl = sqClass(cand.delta.n < 0n ? rneg(cand.delta) : cand.delta); if (!cl) return null; const nc = nonCongruent(cl.m); if (!nc) return null;
  const l1 = ruleExpress(P, rs, pyth), l2 = ruleExpress(P, rs, area); if (!l1 || !l2) return null;
  const qe = [...cand.q.keys()][0].split(',').map(Number); const zeros = P.vars.filter((_, i) => qe[i] > 0);
  return { rule: 'triangle-area', variant: cand.variant, vars: P.vars.slice(), a: qpTerms(cand.a), b: qpTerms(cand.b), c: qpTerms(cand.c), q: qpTerms(cand.q), delta: rstr(cand.delta), d: String(cl.m), r: rstr(cl.r),
    pyth: l1, area: l2, noncongruent: nc, zero_one_of: zeros, map: cand.map };
}
/* the independent verifier: everything from the certificate and the problem */
function ruleVerify(P, C) {
  const why = []; const n = P.vars.length; if (!C || C.rule !== 'triangle-area') return { ok: false, why: ['unknown rule'] };
  if (C.vars.join() !== P.vars.join()) return { ok: false, why: ['variables differ'] };
  const poly = ts => qpFrom(ts.map(t => ({ c: rParse(t.c), e: t.e }))); const a = poly(C.a), b = poly(C.b), c = poly(C.c), q = poly(C.q), delta = rParse(C.delta);
  if ([a, b, c, q].some(p => [...p.keys()].some(k => k.split(',').length !== n))) return { ok: false, why: ['bad exponent vector'] };
  const comb = L => { let s = new Map(); L.forEach((ts, r) => { if (ts.length) s = qpAdd(s, qpMul(poly(ts), qpFrom(P.eqs[r].terms))); }); return s; };
  if (C.pyth.length !== P.eqs.length || C.area.length !== P.eqs.length) why.push('one multiplier per equation is needed');
  else { const pyth = qpAdd(qpAdd(qpMul(a, a), qpMul(b, b)), qpMul(c, c), R(-1n)); if (!qpIsZero(qpAdd(pyth, comb(C.pyth), R(-1n)))) why.push('a^2 + b^2 - c^2 is not the stated combination of the equations');
    const area = qpAdd(qpMul(a, b), qpMul(q, q), rmul(R(-2n), delta)); if (!qpIsZero(qpAdd(area, comb(C.area), R(-1n)))) why.push('ab - 2 delta q^2 is not the stated combination of the equations'); }
  const d = BigInt(C.d), r = rParse(C.r); const ad = delta.n < 0n ? rneg(delta) : delta;
  if (r.n === 0n || rstr(ad) !== rstr(rmul(R(d), rmul(r, r)))) why.push('|delta| is not d r^2');
  const T = d >= 1n && isSqfreeInt(d) ? tunnellCounts(d) : null; if (!T) why.push('d is not a squarefree positive integer that can be counted'); else if (T.A === 2 * T.B) why.push('Tunnell\'s counts are equal, so d is not certified non-congruent');
  if (q.size !== 1) why.push('q is not a monomial'); else { const e = [...q.keys()][0].split(',').map(Number); const z = P.vars.filter((_, i) => e[i] > 0); if (!z.length || z.join() !== C.zero_one_of.join()) why.push('the conclusion does not match q'); }
  return { ok: !why.length, why };
}
function ruleFind(P) { // verified certificates, best first (fewest variables forced)
  if (!P || !P.ok || P.expo || !['Z', 'Q'].includes(P.domain)) return [];
  let cands = []; try { cands = triCandidates(P); } catch (e) { return []; }
  const rs = rowSpace(P); const seen = new Set(), out = [];
  for (const cd of cands) { const key = cd.variant + ':' + qpKey([...cd.q.keys()]) + ':' + rstr(cd.delta); if (seen.has(key)) continue; seen.add(key);
    let C = null; try { C = ruleCert(P, cd, rs); } catch (e) { C = null; } if (!C) continue; const v = ruleVerify(P, C); if (v.ok) out.push(C); if (out.length >= 6) break; }
  return out.sort((x, y) => x.zero_one_of.length - y.zero_one_of.length);
}
/* binomial systems: after the forced zeros, every equation reduces (over Q, by row operations) to x_p^k = r x_f^j with one
   power of each variable. Solved completely: x_f = t free, x_p = rho t^(j/k) (rho^k = r), or 0 when r has no k-th root.
   Returns { fams: [{ params: [{ v, L }], coords: [...] }] } where a coordinate is { z: 1 } or { par, c, pow, pm }. */
function binomialSolve(P, zeroIdx) { const fx = new Map(); for (const i of zeroIdx) fx.set(i, R(0n)); return binomialFams(P, fx, 0); }
function binomialFams(P, fixed, depth) { // a list of families, or null when some equation is not of these shapes
  const n = P.vars.length; if (depth > 8) return null;
  const eqs = [];
  for (const eq of P.eqs) { const m = new Map(); for (const t of eq.terms) { let c = R(t.c); const e = t.e.slice(); for (const [i, v] of fixed) if (e[i]) { c = rmul(c, rpow(v, e[i])); e[i] = 0; } const k = qpKey(e); const s = radd(m.get(k) || R(0n), c); if (s.n === 0n) m.delete(k); else m.set(k, s); }
    const ts = [...m].map(([k, c]) => ({ c, e: k.split(',').map(Number) })); if (!ts.length) continue;
    if (ts.length === 1 && ts[0].e.every(k => !k)) return []; eqs.push(ts); }
  const branch = vals => { const out = []; for (const [i, v] of vals) { const f = new Map(fixed); f.set(i, v); const sub = binomialFams(P, f, depth + 1); if (!sub) return null; out.push(...sub); } return out; };
  for (const ts of eqs) if (ts.length === 1) return branch(ts[0].e.map((k, i) => k ? [i, R(0n)] : null).filter(Boolean)); // a monomial is 0
  for (const ts of eqs) { const vs = [...new Set(ts.flatMap(t => t.e.map((k, i) => k ? i : -1).filter(i => i >= 0)))]; if (vs.length !== 1) continue;
    const i = vs[0]; const deg = Math.max(...ts.map(t => t.e[i])); const L = ts.reduce((l, t) => lcmB(l, t.c.d), 1n); const c = new Array(deg + 1).fill(0n); for (const t of ts) c[t.e[i]] += t.c.n * (L / t.c.d);
    const roots = uRatRoots(c); if (!roots) return null; return branch(roots.map(r => [i, r])); }
  const powOf = new Array(n).fill(0);
  for (const ts of eqs) for (const t of ts) { const vs = t.e.map((k, i) => k ? i : -1).filter(i => i >= 0); if (vs.length !== 1) return null; const i = vs[0]; if (powOf[i] && powOf[i] !== t.e[i]) return null; powOf[i] = t.e[i]; }
  const cols = [...Array(n).keys()].filter(i => powOf[i]).sort((x, y) => powOf[x] - powOf[y]); const rows = eqs.map(ts => cols.map(i => { const t = ts.find(t => t.e[i]); return t ? t.c : R(0n); }));
  const red = rows.length ? qRref(rows, cols.length) : { A: [], piv: [], rank: 0 };
  const zero = new Set([...fixed].filter(([, v]) => v.n === 0n).map(([i]) => i)), rel = new Map();
  for (let i = 0; i < red.rank; i++) { const nz = red.A[i].map((x, j) => x.n !== 0n ? j : -1).filter(j => j >= 0); if (nz.length > 2) return null;
    const p = cols[red.piv[i]]; if (nz.length === 1) { zero.add(p); continue; } const fj = nz.find(j => j !== red.piv[i]); rel.set(p, { f: cols[fj], r: rneg(red.A[i][fj]) }); }
  for (const [p, { f, r }] of rel) { const k = powOf[p], j = powOf[f]; if (j % k !== 0) return null; if (!rootQ(r, k)) zero.add(f); }
  for (let ch = true; ch;) { ch = false; for (const [p, { f }] of rel) { if (zero.has(f) && !zero.has(p)) { zero.add(p); ch = true; } if (zero.has(p) && !zero.has(f)) { const r = rel.get(p).r; if (r.n !== 0n) { zero.add(f); ch = true; } } } }
  const fam = { params: [], coords: new Array(n).fill(null) };
  for (const [i, v] of fixed) if (v.n !== 0n) fam.coords[i] = { k: rstr(v) };
  const free = [...Array(n).keys()].filter(i => !fixed.has(i) && !zero.has(i) && !rel.has(i));
  for (const i of free) { const par = fam.params.length; let L = 1n;
    for (const [p, { f, r }] of rel) { if (f !== i || zero.has(p)) continue; const k = powOf[p], j = powOf[f] / k; if (P.domain === 'Z') L = lcmB(L, minMult(rootQ(r, k).d, j)); }
    fam.params.push({ v: P.vars[i], L: String(L) }); fam.coords[i] = { par, c: String(L), pow: 1, pm: false }; }
  for (const [p, { f, r }] of rel) { if (zero.has(p)) continue; const k = powOf[p], j = powOf[f] / k; const rt = rootQ(r, k); const cf = fam.coords[f]; const L = rParse(cf.c);
    fam.coords[p] = { par: cf.par, c: rstr(rmul(rt, rpow(L, j))), pow: j, pm: k % 2 === 0 }; }
  for (let i = 0; i < n; i++) if (!fam.coords[i]) fam.coords[i] = { z: 1 };
  return [fam];
}
function rootQ(r, k) { if (r.n === 0n) return R(0n); if (r.n < 0n && k % 2 === 0) return null; const a = exactRoot(r.n < 0n ? -r.n : r.n, k), b = exactRoot(r.d, k); if (a === null || b === null) return null; return R(r.n < 0n ? -a : a, b); }
const lcmB = (a, b) => a / bgcd(a, b) * b;
function minMult(d, j) { let L = 1n; const fm = factor(d, 400); for (const [p, e] of fm.f) L *= p ** BigInt(Math.ceil(e / j)); return L; } // least L with d | L^j
/* apply the constraints and the excluded denominators to families; members are t = the parameter values (integers over Z) */
function famMember(fam, us, signs) { return fam.coords.map((c, i) => c.z ? '0' : c.k !== undefined ? c.k : rstr(rmul(rmul(rParse(c.c), rpow(us[c.par], c.pow)), R(c.pm && signs[i] < 0 ? -1n : 1n)))); }
function famConstrain(P, fams) {
  const cons = P.constraints || {}; const out = { infinite: [], finite: [] };
  const ok = v => { try { return verify(P, v.map(rParse)).ok; } catch (e) { return false; } };
  const addFin = v => { if (ok(v) && !out.finite.some(w => w.join() === v.join())) out.finite.push(v); };
  for (const fam0 of fams) { const np0 = fam0.params.length; if (np0 > 3) return null;
    if (cons.primitive && P.domain === 'Z') { if (np0 === 0) { addFin(famMember(fam0, [], [])); continue; } if (np0 > 1) return null; const pmIdx = fam0.coords.map((c, i) => c.pm ? i : -1).filter(i => i >= 0);
      for (const u of [1n, -1n]) for (let m = 0; m < 1 << pmIdx.length; m++) { const sg = fam0.coords.map(() => 1); pmIdx.forEach((i, b) => { if (m >> b & 1) sg[i] = -1; }); addFin(famMember(fam0, [R(u)], sg)); }
      continue; }
    // every subset of the parameters set to 0 is a smaller family; together they cover the family
    for (let zm = 0; zm < 1 << np0; zm++) { const keep = [...Array(np0).keys()].filter(q => !(zm >> q & 1));
      const fam = { params: keep.map(q => fam0.params[q]), coords: fam0.coords.map(c => c.z || c.k !== undefined ? c : (zm >> c.par & 1) ? { z: 1 } : Object.assign({}, c, { par: keep.indexOf(c.par) })) };
      const np = fam.params.length; const pmIdx = fam.coords.map((c, i) => c.pm ? i : -1).filter(i => i >= 0); if (pmIdx.length > 8) return null;
      if (np === 0) { addFin(famMember(fam, [], [])); continue; }
      const excl = (P.exclusions || []).some(ex => [1000003n, 1000033n, 1000037n].every(big => evalTermsRat(ex, famMember(fam, fam.params.map((_, q) => R(big + BigInt(q))), fam.coords.map(() => 1)).map(rParse)).n === 0n));
      if (excl) continue;
      // sign patterns with every parameter large: one that works at large values works at all large values (a sign, or two
      // different monomials, can change only finitely often); checked at three values
      const pats = [];
      for (let ps = 0; ps < 1 << np; ps++) for (let m = 0; m < 1 << pmIdx.length; m++) { const sg = fam.coords.map(() => 1); pmIdx.forEach((i, b) => { if (m >> b & 1) sg[i] = -1; });
        if ([0n, 1n, 2n].every(off => ok(famMember(fam, fam.params.map((_, q) => R((ps >> q & 1 ? -1n : 1n) * (10n ** 12n + BigInt(q) * 7919n + off * 104729n))), sg)))) pats.push({ ps, sg }); }
      if (pats.length) out.infinite.push({ fam, pats, sub: zm !== 0 }); }
  }
  return out;
}
/* propagate a verified certificate: substitute each forced zero, solve the binomial remainder, apply the constraints */
function ruleSolve(P, C) {
  const cons = P.constraints || {}; const zi = C.zero_one_of.map(v => P.vars.indexOf(v));
  const res = { cert: C, branches: [], solved: false };
  if (cons.positive || cons.nonzero) { res.solved = true; res.verdict = 'none'; res.why = 'constraints'; return res; }
  const fams = []; for (const i of zi) { const f = binomialSolve(P, [i]); if (!f) return res; res.branches.push({ zero: P.vars[i], fams: f }); fams.push(...f); }
  const cc = famConstrain(P, fams); if (!cc) return res;
  res.solved = true; res.constrained = cc; res.verdict = cc.infinite.length ? 'infinite' : cc.finite.length ? 'finite' : 'none'; return res;
}
function binomialSystem(P) { // a system that is binomial as typed (no rule needed)
  if (!P || !P.ok || P.expo || P.eqs.length < 2 || !['Z', 'Q'].includes(P.domain)) return null; const f = binomialSolve(P, []); if (!f) return null;
  const cc = famConstrain(P, f); if (!cc) return null; return { fam: f, constrained: cc, verdict: cc.infinite.length ? 'infinite' : cc.finite.length ? 'finite' : 'none' };
}
/* TeX for a family: (x, y, z) = (u, 0, \pm u^2) */
function famTex(P, fam, pat) {
  const names = fam.params.map((p, q) => fam.params.length === 1 ? 't' : `t_{${q + 1}}`);
  const coord = (c, i) => { if (c.z) return '0'; if (c.k !== undefined) { const r = rParse(c.k); return r.d === 1n ? r.n.toString() : (r.n < 0n ? '-' : '') + `\\tfrac{${babs(r.n)}}{${r.d}}`; } const r = rParse(c.c); let s = pat ? (pat.sg[i] < 0 ? -1 : 1) * ((pat.ps >> c.par & 1) && c.pow % 2 ? -1 : 1) : 1; const neg = (r.n < 0n) !== (s < 0); const a = r.n < 0n ? -r.n : r.n;
    const cf = r.d === 1n ? (a === 1n ? '' : String(a)) : `\\tfrac{${a}}{${r.d}}`; const pw = names[c.par] + (c.pow > 1 ? `^{${c.pow}}` : '');
    return (c.pm && !pat ? '\\pm ' : neg ? '-' : '') + cf + pw; };
  return `(${P.vars.map(varTex).join(', ')}) = (${fam.coords.map(coord).join(', ')})`;
}
/* ================= Mordell's equation through cubic Thue equations =================
   The classical reduction (Mordell; made into an algorithm by Bennett and Ghadermarzi, 2015). An integer solution
   (X, Y) of Y^2 = X^3 + k gives the binary cubic form F0 = x^3 - 3X x y^2 + 2Y y^3, of discriminant -108k, with
   F0(1, 0) = 1. Its Hessian covariant H(x, y) = (b^2 - 3ac) x^2 + (bc - 9ad) x y + (c^2 - 3bd) y^2 has H0(1, 0) = 9X.
   Both the discriminant and "F = 1 has a solution" are unchanged by a substitution of determinant +-1, the Hessian
   moves along with the form, and the property 3 | b, 3 | c (F is a cube modulo 3) is kept. So: list one form from
   every class of forms a x^3 + b x^2 y + c x y^2 + d y^3 with 3 | b, 3 | c and discriminant -108k, solve F(u, v) = 1
   for each, and X = H(u, v) / 9 runs through the X of every solution. A missed class loses solutions silently, so
   the list below is every REDUCED form (each class has at least one), with duplicates kept rather than risked:
     D > 0 (three real roots): reduced = the Hessian (P, Q, R) is a reduced definite form, |Q| <= P <= R. Then
       P <= sqrt(D), a^2 <= 4P^3 / (27D), |b| <= 3a/2 + sqrt(P)   [roots t_i: P = a^2/2 * sum (t_i - t_j)^2,
       D = a^4 prod (t_i - t_j)^2 <= a^4 (2P/a^2)^3 / 54; the root of H lies within sqrt(P)/(3a) of the mean root].
     D < 0 (one real root t, a complex pair s +- iu): reduced = the pair lies in the usual fundamental domain,
       |s| <= 1/2, s^2 + u^2 >= 1. Then |D| = 4 a^4 u^2 ((t - s)^2 + u^2)^2 with u^2 >= 3/4, so a^4 <= 16|D|/27,
       |t - s| <= (|D|/3)^(1/4) / a, u^2 <= (|D| / (4a^4))^(1/3), and b = -a(t + 2s), c = a(2st + s^2 + u^2).
   a = 0 (the form has the factor y) is listed separately. d comes from the discriminant, a quadratic in d whose own
   discriminant is 16P^3 - 108 a^2 D. Of the pair F(x, y), F(x, -y) (same X) only one is kept.
   Returns { D, forms: [[a, b, c, d]] (BigInt), work } or { tooBig: true, work } when the loops would exceed o.maxWork. */
function cubicDisc(a, b, c, d) { return b * b * c * c - 4n * a * c * c * c - 4n * b * b * b * d - 27n * a * a * d * d + 18n * a * b * c * d; }
function mordellForms(k, o = {}) {
  k = BigInt(k); if (k === 0n) return null;
  const D = -108n * k, Dn = Number(D), aD = Math.abs(Dn), pos = D > 0n, maxWork = o.maxWork || 4e7;
  const r4 = Math.pow(pos ? aD : aD / 3, 0.25), sD = Math.sqrt(aD), SL = 1 + 1e-9;
  const A = Math.floor((pos ? 2 * Math.pow(aD, 0.25) / (3 * Math.sqrt(3)) : Math.pow(16 * aD / 27, 0.25)) * SL);
  const bMax = a => 3 * Math.floor((1.5 * a + r4 * SL + 1) / 3);
  const cRange = (a, b) => pos ? [Math.ceil((b * b - sD * SL) / (3 * a) - 1e-9), Math.floor((b * b - 1) / (3 * a))]
    : (C => [-C, C])(Math.floor(0.75 * a + r4 * SL + Math.pow(aD / 4, 1 / 3) * SL / Math.cbrt(a) + 1));
  let work = 0;
  for (let a = 1; a <= A; a++) { const B = bMax(a); for (let b = -B; b <= B; b += 3) { const [lo, hi] = cRange(a, b); if (hi >= lo) work += (hi - lo) / 3 + 1; } if (work > maxWork) return { tooBig: true, work, D }; }
  const forms = [], seen = new Set();
  const reducedNeg = (a, b, c, d) => { // numeric, with slack: the complex roots of a x^3 + b x^2 + c x + d in the fundamental domain
    const f = x => ((a * x + b) * x + c) * x + d; let L = -(1 + (Math.abs(b) + Math.abs(c) + Math.abs(d)) / Math.abs(a)), Hh = -L;
    const sL = Math.sign(f(L)); for (let i = 0; i < 200; i++) { const m = (L + Hh) / 2; if (Math.sign(f(m)) === sL) L = m; else Hh = m; }
    const t = (L + Hh) / 2, p = b / a + t, q = c / a + t * p, tol = 1e-6 * (1 + Math.abs(t) + Math.abs(b / a) + Math.abs(c / a));
    return Math.abs(p) <= 1 + tol && q >= 1 - tol; };
  const push = (a, b, c, d) => { // exact checks, then one of each pair F(x, y), F(x, -y)
    if (cubicDisc(a, b, c, d) !== D) return;
    if (pos) { const P = b * b - 3n * a * c, Q = b * c - 9n * a * d, Rr = c * c - 3n * b * d; if (!(babs(Q) <= P && P <= Rr)) return; }
    else if (a !== 0n) { if (!reducedNeg(Number(a), Number(b), Number(c), Number(d))) return; }
    else if (d * (b < 0n ? -1n : 1n) < babs(b)) return; // a = 0: the roots of b x^2 + c x + d, |c| <= |b| (loop), d/b >= 1
    if (b < 0n || (b === 0n && d < 0n)) { b = -b; d = -d; }
    const key = [a, b, c, d].join(','); if (!seen.has(key)) { seen.add(key); forms.push([a, b, c, d]); } };
  // a = 0: F = y (b x^2 + c x y + d y^2), D = b^2 (c^2 - 4bd)
  for (let b = 3; b * b * b * b <= aD * SL; b += 3) { const bb = BigInt(b); if (D % (bb * bb)) continue; const M = D / (bb * bb);
    for (let c = -b; c <= b; c += 3) { const cc = BigInt(c), num = cc * cc - M; if (num % (4n * bb) === 0n) push(0n, bb, cc, num / (4n * bb)); } }
  for (let a = 1; a <= A; a++) { const B = bMax(a), aa = BigInt(a), k108 = 108 * a * a * Dn;
    for (let b = -B; b <= B; b += 3) { const [lo0, hi] = cRange(a, b); const lo = 3 * Math.ceil(lo0 / 3);
      for (let c = lo; c <= hi; c += 3) { const P = b * b - 3 * a * c, P3 = 16 * P * P * P, del = P3 - k108; if (del < -1) continue;
        const tol = 1e-11 * (Math.abs(P3) + Math.abs(k108)) + 2, r = Math.round(Math.sqrt(Math.max(del, 0))); if (Math.abs(r * r - del) > tol) continue;
        const bb = BigInt(b), cc = BigInt(c), PB = bb * bb - 3n * aa * cc, dB = 16n * PB * PB * PB - 108n * aa * aa * D; if (dB < 0n) continue;
        const s = isqrt(dB); if (s * s !== dB) continue;
        const lin = 18n * aa * bb * cc - 4n * bb * bb * bb, den = 54n * aa * aa;
        for (const sg of (s === 0n ? [s] : [s, -s])) if ((lin + sg) % den === 0n) push(aa, bb, cc, (lin + sg) / den); } } }
  return { D, forms, work };
}
/* F(u, v) = 1 for a REDUCIBLE cubic form with nonzero discriminant: F = L * q with L a primitive integer linear form
   (Gauss), so L(u, v) = q(u, v) = e, e = +-1; on the line L = e, q is a quadratic polynomial in one integer. Returns
   { sols: [[u, v]] } or null when F has no rational linear factor. */
function cubicFormSplit(F) {
  const [a, b, c, d] = F; let p, r; // the linear factor r x - p y (root x/y = p/r)
  if (a === 0n) { p = 1n; r = 0n; } else { const rt = uRatRoots([d, c, b, a]); if (rt === null) return { unknown: true }; if (!rt.length) return null; p = rt[0].n; r = rt[0].d; }
  // q = F / (r x - p y) = q2 x^2 + q1 x y + q0 y^2
  let q2, q1, q0;
  if (r === 0n) { q2 = -b; q1 = -c; q0 = -d; } // F = (-y)(-(b x^2 + c x y + d y^2))
  else { if (a % r) return { unknown: true }; q2 = a / r; const t1 = b + q2 * p; if (t1 % r) return { unknown: true }; q1 = t1 / r; const t0 = c + q1 * p; if (t0 % r) return { unknown: true }; q0 = t0 / r; if (d + q0 * p !== 0n) return { unknown: true }; }
  // r u - p v = e: one solution (u0, v0) by the extended Euclid, all of them (u0 + p n, v0 + r n)
  let [g, s, t] = (function eg(x, y) { if (y === 0n) return [x, 1n, 0n]; const [g, s1, t1] = eg(y, x % y); return [g, t1, s1 - (x / y) * t1]; })(r, -p);
  if (g < 0n) { g = -g; s = -s; t = -t; } if (g !== 1n) return { unknown: true };
  const sols = [], A2 = q2 * p * p + q1 * p * r + q0 * r * r; if (A2 === 0n) return { unknown: true }; // repeated factor: excluded by D != 0
  for (const e of [1n, -1n]) { const u0 = s * e, v0 = t * e; // q(u0 + p n, v0 + r n) = e
    const B1 = 2n * q2 * u0 * p + q1 * (u0 * r + v0 * p) + 2n * q0 * v0 * r, C0 = q2 * u0 * u0 + q1 * u0 * v0 + q0 * v0 * v0 - e;
    const dd = B1 * B1 - 4n * A2 * C0; if (dd < 0n) continue; const sq = isqrt(dd); if (sq * sq !== dd) continue;
    for (const w of (sq === 0n ? [sq] : [sq, -sq])) if ((-B1 + w) % (2n * A2) === 0n) { const n = (-B1 + w) / (2n * A2), u = u0 + p * n, v = v0 + r * n;
      if (a * u * u * u + b * u * u * v + c * u * v * v + d * v * v * v === 1n) sols.push([u, v]); } }
  return { sols, factor: [r, -p], quad: [q2, q1, q0] };
}
/* The X of the solution of Y^2 = X^3 + k that (F, u, v) stands for; null when (u, v) does not fit (never, for F(u, v) = 1) */
function mordellFromForm(F, u, v, k) {
  const [a, b, c, d] = F; u = BigInt(u); v = BigInt(v); k = BigInt(k);
  if (a * u * u * u + b * u * u * v + c * u * v * v + d * v * v * v !== 1n) return null;
  const H = (b * b - 3n * a * c) * u * u + (b * c - 9n * a * d) * u * v + (c * c - 3n * b * d) * v * v; if (H % 9n) return null;
  const X = H / 9n, y2 = X * X * X + k; if (y2 < 0n) return null; const Y = isqrt(y2); return Y * Y === y2 ? [X, Y] : null;
}
/* ================= Elliptic fibrations of a surface =================
   One equation that defines a surface: three unknowns over Q, or a homogeneous equation in four unknowns (a surface in
   P^3; rational points = primitive integer points up to sign). The surface is cut by the planes of a pencil
   L1 = t L2 (L1, L2 among x_i and x_i +- x_j; for an affine equation the fourth coordinate is the constant 1, so
   "x = t" is a pencil too). When the base line L1 = L2 = 0 lies on the surface it is divided out of every fibre.
   A fibre is used when it is
     - a plane cubic: smooth (genus 1) or with a rational singular point (a rational curve);
     - of degree 2 in one plane coordinate y, A y^2 + B y + C = 0: with D = B^2 - 4AC = S^2 D0, D0 squarefree, the fibre
       is v^2 = D0(x), v = (2Ay + B)/S: genus 1 when D0 has (projective) degree 4, a conic for degree 2, two graphs
       for degree 0;
     - a conic.
   Every genus-1 fibre with a rational point is brought to a plane cubic K (below), so one group law serves all:
   Mazur's theorem makes a point whose first 12 multiples are not the origin a point of infinite order, and its
   multiples are infinitely many rational points of the fibre. Each point shown is carried back to the surface and
   verified in the user's equation, constraints and denominators included.
   v^2 = E(X, Z), E a binary quartic with E(0, 1) = V0^2 (a rational point moved to X = 0):
     V0 != 0: V = V0 + X s gives the cubic e4 X^3 + e3 X^2 + e2 X + e1 - 2 V0 s - X s^2 = 0;
     V0 = 0:  U = Z/X, W = V/X^2 gives W^2 = e1 U^3 + e2 U^2 + e3 U + e4.
   Constraints: the multiples kP (and their translates by other rational points) are dense in a closed 1-dimensional
   subgroup of the real points (and its cosets), so each of them is a limit of others; positivity, nonvanishing and
   distinctness are open conditions, so one point meeting them strictly is surrounded by infinitely many. */
function fibrationShape(P) { // null: not a case for this method (a curve, a quadric, a system); else whether it applies
  if (!P || !P.ok || !P.eqs || P.eqs.length !== 1 || !['Z', 'Q'].includes(P.domain)) return null;
  const eq = P.eqs[0], used = usedVars(eq), d = eq.deg, homog = isHomog(eq), n = P.vars.length;
  if (used.length !== n || d < 3) return null;
  const dim = homog ? n - 2 : n - 1; if (dim < 2) return null;
  if (dim > 3) return { applicable: false, why: 'dimension', dim, d };
  if (!homog && P.domain !== 'Q') return { applicable: false, why: 'integers', dim, d };
  if (d > 8 || eq.terms.length > 90) return { applicable: false, why: 'size', dim, d };
  return { applicable: true, dim, d, homog };
}
function fibrationFinder(P, opts = {}) {
  const sh = fibrationShape(P); if (!sh || !sh.applicable) return sh;
  const eq = P.eqs[0], d = eq.deg, homog = sh.homog, n = P.vars.length, dim = sh.dim;
  const tStart = Date.now(), total = opts.timeMs || 4000;
  const seedR = []; for (const v of opts.seeds || []) { try { const r = v.map(s => rParse(String(s))); if (r.length === n && r.some(c => c.n)) seedR.push(r); } catch (e) { /* skip */ } }
  const toX = (r, affine) => { const den = r.reduce((l, c) => blcm(l, c.d), 1n); const X = r.map(c => c.n * (den / c.d)); if (affine) X.push(den); return X; };
  const gcdAll = v => v.reduce((a, b) => bgcd(a, b), 0n);
  const combine = ts => { const m = new Map(); for (const t of ts) { const k = t.e.join(','); m.set(k, (m.get(k) || 0n) + t.c); } return [...m].filter(([, c]) => c).map(([k, c]) => ({ c, e: k.split(',').map(Number) })); };
  if (dim === 2) {
    const F4 = homog ? eq.terms.map(t => ({ c: t.c, e: t.e.slice() })) : eq.terms.map(t => ({ c: t.c, e: [...t.e, d - tdeg(t)] }));
    const userOf = homog ? X => { const g = gcdAll(X); if (!g) return []; const w = X.map(x => x / g); return [w.map(x => R(x)), w.map(x => R(-x))]; } : X => X[3] === 0n ? [] : [X.slice(0, 3).map(x => R(x, X[3]))];
    return fibrationCore(P, F4, d, homog ? 'proj' : 'affine', homog ? P.vars.map(varTex) : [...P.vars.map(varTex), ''], userOf, seedR.map(r => toX(r, !homog)), Object.assign({}, opts, { timeMs: total }));
  }
  // a threefold: cut it by a hyperplane first (one unknown set to a small constant, or two unknowns equal up to sign)
  const slices = []; const C = P.constraints || {}; const sign = C.positive || C.nonneg;
  const cTex = (p, q) => q === 1n ? String(p) : `${p < 0n ? '-' : ''}\\tfrac{${babs(p)}}{${q}}`;
  if (!homog) { for (const [p, q] of [[1n, 1n], [2n, 1n], [1n, 2n], [0n, 1n], [-1n, 1n], [3n, 1n], [-2n, 1n]]) { if ((p < 0n && sign) || (!p && (C.positive || C.nonzero))) continue; for (let i = 0; i < n; i++) slices.push({ i, p, q, tex: `${varTex(P.vars[i])} = ${cTex(p, q)}` }); } }
  else { if (!(C.positive || C.nonzero)) for (let i = 0; i < n; i++) slices.push({ i, p: 0n, q: 1n, tex: `${varTex(P.vars[i])} = 0` });
    for (const [p, q] of [[1n, 1n], [-1n, 1n], [2n, 1n], [1n, 2n]]) { if ((p < 0n && sign) || (p === 1n && q === 1n && C.distinct)) continue; for (let j = 0; j < n; j++) for (let i = j + 1; i < n; i++) slices.push({ i, j, p, q, tex: q === 1n ? `${varTex(P.vars[i])} = ${p === 1n ? '' : p === -1n ? '-' : p}${varTex(P.vars[j])}` : `${q}${varTex(P.vars[i])} = ${p === 1n ? '' : p}${varTex(P.vars[j])}` }); } }
  const rank = r => ({ infinite: 0, unconstrained: 1, torsion: 2, uncertified: 3, nopoint: 4, noconfirmed: 5, unscanned: 6, 'rational-nopoint': 7, nofibration: 8 })[r.status];
  let best = null, tried = 0, timedOut = false;
  for (const sl of slices) { const left = total - (Date.now() - tStart); if (left < 150) { timedOut = true; break; }
    const keep = [...Array(n).keys()].filter(q => q !== sl.i);
    const sub0 = combine(eq.terms.map(t => { const k = t.e[sl.i]; if (k && !sl.p) return null; const e2 = t.e.slice(); if (sl.j !== undefined) e2[sl.j] += k; return { c: t.c * sl.p ** BigInt(k) * sl.q ** BigInt(d - k), e: keep.map(q => e2[q]) }; }).filter(Boolean));
    const g0 = gcdAll(sub0.map(t => t.c)) || 1n; const sub = sub0.map(t => ({ c: t.c / g0, e: t.e }));
    if (!sub.length || keep.some((_, q) => !sub.some(t => t.e[q]))) continue;
    const dd = Math.max(...sub.map(t => t.e.reduce((a, b) => a + b, 0))); if (dd < 3) continue;
    if (!homog && sub.every(t => t.e.reduce((a, b) => a + b, 0) === dd)) continue; // a cone
    const F4 = homog ? sub : sub.map(t => ({ c: t.c, e: [...t.e, dd - t.e.reduce((a, b) => a + b, 0)] }));
    const lift = w => { const v = new Array(n); keep.forEach((q, k) => { v[q] = w[k]; }); v[sl.i] = sl.j !== undefined ? rmul(R(sl.p, sl.q), w[keep.indexOf(sl.j)]) : R(sl.p, sl.q); return v; };
    const userOf = homog ? X => { const r = lift(X.map(x => R(x))); const den = r.reduce((l, c) => blcm(l, c.d), 1n); const v = r.map(c => c.n * (den / c.d)); const g = gcdAll(v); if (!g) return []; const w = v.map(x => x / g); return [w.map(x => R(x)), w.map(x => R(-x))]; } // the whole tuple is made primitive after the cut coordinate is restored (audit EF-01)
      : X => X[3] === 0n ? [] : [lift(X.slice(0, 3).map(x => R(x, X[3])))];
    const uidx = P.vars.map((_, k) => k === sl.i ? (sl.j !== undefined ? keep.indexOf(sl.j) : sl.p === 0n ? -1 : -2) : keep.indexOf(k)); // user coordinate -> coordinate of the slice (-1: identically 0, -2: a nonzero constant)
    const sd = seedR.filter(r => { const tgt = sl.j !== undefined ? rmul(R(sl.p, sl.q), r[sl.j]) : R(sl.p, sl.q); return r[sl.i].n === tgt.n && r[sl.i].d === tgt.d; }).map(r => toX(keep.map(q => r[q]), !homog)).filter(X => X.some(x => x));
    const names = homog ? keep.map(q => varTex(P.vars[q])) : [...keep.map(q => varTex(P.vars[q])), ''];
    let r = null; try { r = fibrationCore(P, F4, dd, homog ? 'proj' : 'affine', names, userOf, sd, Object.assign({}, opts, { timeMs: Math.min(left, Math.max(400, total / 6)), uidx })); } catch (e) { r = null; }
    tried++; if (!r) continue; r.slice = sl.tex; if (!best || rank(r) < rank(best)) best = r; if (r.status === 'infinite') break; }
  if (!best) return { applicable: false, why: 'noslice', dim, d };
  return Object.assign(best, { dim, d, slicesTried: tried, timedOut: best.timedOut || (timedOut && best.status !== 'infinite'), ms: Date.now() - tStart });
}
function fibrationCore(P, F4, d, shape, names, userOf, seeds, opts) {
  const tStart = Date.now(), deadline = tStart + (opts.timeMs || 4000); const late = () => Date.now() > deadline;
  const Pstrict = Object.assign({}, P, { constraints: Object.assign({}, P.constraints, { positive: P.constraints.positive || P.constraints.nonneg }) });
  const gcdAll = v => v.reduce((a, b) => bgcd(a, b), 0n);
  const Pfree = Object.assign({}, P, { constraints: {} }); const hasCons = Object.values(P.constraints || {}).some(Boolean);
  const check = (X, Pv) => { for (const u of userOf(X)) { let ok = false; try { ok = verify(Pv, u).ok; } catch (e) { ok = false; } if (ok) return u.map(rstr); } return null; };
  const anyUser = X => { const u = userOf(X); return u.length ? u[0].map(rstr) : null; };
  const dot4 = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3];
  const kerZ = rows => nullspaceQ(rows.map(r => r.map(v => R(v))), 4).map(v => { const den = v.reduce((l, c) => blcm(l, c.d), 1n); const w = v.map(c => c.n * (den / c.d)); const g = gcdAll(w) || 1n; return w.map(x => x / g); });
  const one3 = new Map([['0,0,0', 1n]]);
  const restrict = B => { // the surface on the plane spanned by B[0], B[1], B[2]: a ternary form
    const L = [0, 1, 2, 3].map(i => linZ([B[0][i], B[1][i], B[2][i]])); const pw = L.map(() => [one3]);
    const pow = (i, k) => { while (pw[i].length <= k) pw[i].push(zm(pw[i][pw[i].length - 1], L[i])); return pw[i][k]; };
    let out = new Map(); for (const t of F4) { let m = new Map([['0,0,0', t.c]]); for (let i = 0; i < 4 && m.size; i++) if (t.e[i]) m = zm(m, pow(i, t.e[i])); out = za(out, m); }
    return [...out].map(([k, c]) => ({ c, e: k.split(',').map(Number) }));
  };
  const det3 = (a, b, c) => a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) + a[2] * (b[0] * c[1] - b[1] * c[0]);
  const planeCoords = (B, X) => { // X = u B0 + v B1 + s B2, projectively; null when X is not in the plane
    for (const rows of [[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]]) { const c = [0, 1, 2].map(j => rows.map(r => B[j][r])), x = rows.map(r => X[r]); const D = det3(c[0], c[1], c[2]); if (!D) continue;
      const p = [det3(x, c[1], c[2]), det3(c[0], x, c[2]), det3(c[0], c[1], x)]; const Y = [0, 1, 2, 3].map(i => p[0] * B[0][i] + p[1] * B[1][i] + p[2] * B[2][i]);
      return Y.every((y, i) => y === D * X[i]) && p.some(v => v) ? primT(p) : null; }
    return null; };
  const digits = p => Math.max(...p.map(x => babs(x).toString().length));
  // univariate polynomials over Q (low -> high)
  const Z0 = R(0n), qmul = (a, b) => { if (!a.length || !b.length) return []; const o = new Array(a.length + b.length - 1).fill(Z0); a.forEach((x, i) => b.forEach((y, j) => { o[i + j] = radd(o[i + j], rmul(x, y)); })); return qTrim(o); };
  const qsub = (a, b) => { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) o.push(rsub(a[i] || Z0, b[i] || Z0)); return qTrim(o); };
  const qder = a => qTrim(a.slice(1).map((c, i) => rmul(c, R(BigInt(i + 1)))));
  const qdivmod = (a, b) => { a = a.slice(); const q = new Array(Math.max(0, a.length - b.length + 1)).fill(Z0); const lb = b[b.length - 1]; for (let i = a.length - b.length; i >= 0; i--) { const c = rdiv(a[i + b.length - 1], lb); q[i] = c; if (c.n) for (let j = 0; j < b.length; j++) a[i + j] = rsub(a[i + j], rmul(c, b[j])); } return [qTrim(q), qTrim(a.slice(0, b.length - 1))]; };
  const qgcd = (a, b) => { a = qTrim(a); b = qTrim(b); while (b.length) { const r = qdivmod(a, b)[1]; a = b; b = r; } return a.length ? a.map(c => rdiv(c, a[a.length - 1])) : a; };
  const qev = (a, x) => a.reduceRight((s, c) => radd(rmul(s, x), c), Z0);
  const qeq = (a, b) => a.length === b.length && a.every((c, i) => c.n === b[i].n && c.d === b[i].d);
  const oddPart = D => { // D = lead * S^2 * D0 with D0 squarefree (Yun), checked by multiplying back
    let D0 = [R(1n)], S = [R(1n)]; const lead = D[D.length - 1];
    if (D.length > 1) { const f = D.map(c => rdiv(c, lead)), fd = qder(f), a0 = qgcd(f, fd); let b = qdivmod(f, a0)[0], c = qdivmod(fd, a0)[0], dd = qsub(c, qder(b)), i = 1;
      while (b.length > 1) { const a = qgcd(b, dd); if (a.length > 1) { if (i % 2) D0 = qmul(D0, a); for (let k = 0; k < (i >> 1); k++) S = qmul(S, a); } b = qdivmod(b, a)[0]; c = qdivmod(dd, a)[0]; dd = qsub(c, qder(b)); if (++i > 60) return null; } }
    if (!qeq(qmul(qmul(S, S), D0).map(c => rmul(c, lead)), D)) return null;
    if (D0.length > 2 && qgcd(D0, qder(D0)).length > 1) return null;
    return { D0, S, lead };
  };
  const smallRats = H => { const o = []; for (let q = 1; q <= H; q++) for (let p = -H; p <= H; p++) { let a = Math.abs(p), b = q; while (b) [a, b] = [b, a % b]; if (a === 1) o.push([p, q]); } o.sort((x, y) => Math.max(Math.abs(x[0]), x[1]) - Math.max(Math.abs(y[0]), y[1]) || Math.abs(x[0]) + x[1] - Math.abs(y[0]) - y[1] || y[0] - x[0]); return o.map(([p, q]) => [BigInt(p), BigInt(q)]); };
  const RATS = smallRats(7);
  const SMALL3 = []; for (let a = -3; a <= 3; a++) for (let b = -3; b <= 3; b++) for (let c = 0; c <= 3; c++) { if (!a && !b && !c) continue; let g = Math.abs(a), h = Math.abs(b); while (h) [g, h] = [h, g % h]; h = c; while (h) [g, h] = [h, g % h]; if (g !== 1) continue; SMALL3.push([BigInt(a), BigInt(b), BigInt(c)]); }
  SMALL3.sort((p, q) => Math.max(...p.map(x => Number(babs(x)))) - Math.max(...q.map(x => Number(babs(x)))));

  /* one fibre: the plane with basis B (B[0], B[1] span the base line). full = false only classifies. */
  const fibre = (B, known, full) => {
    let G = restrict(B); if (!G.length) return { type: 'inside' };
    const k = Math.min(...G.map(t => t.e[2])); if (k) G = G.map(t => ({ c: t.c, e: [t.e[0], t.e[1], t.e[2] - k] }));
    const g = gcdAll(G.map(t => t.c)) || 1n; G = G.map(t => ({ c: t.c / g, e: t.e })); const e = d - k;
    const toX = p => [0, 1, 2, 3].map(i => p[0] * B[0][i] + p[1] * B[1][i] + p[2] * B[2][i]);
    const res = { type: 'other', e, base: k };
    const kn = full ? known.map(X => planeCoords(B, X)).filter(p => p && fEval(G, p) === 0n) : [];
    // collect verified surface points from plane points
    const sols = new Map(), free = new Map(); let strict = 0, tried = 0, viaZero = 0;
    // coordinates of the user's tuple that vanish at every point of this plane (audit EF-07)
    const zeroX = [0, 1, 2, 3].filter(i => B[0][i] === 0n && B[1][i] === 0n && B[2][i] === 0n);
    const uidx = opts.uidx || P.vars.map((_, k) => k); const zeroU = P.vars.map((_, k) => uidx[k] === -1 || (uidx[k] >= 0 && zeroX.includes(uidx[k])));
    const boundary = !!(P.constraints && P.constraints.nonneg && !P.constraints.positive) && zeroU.some(Boolean);
    // noStrict: a starting point that need not lie on the parametrized component is shown but is not the witness
    const take = (pl, noStrict) => { if (!pl || !pl.some(v => v) || fEval(G, pl) !== 0n) return; const X = toX(pl); tried++; const u = check(X, P); if (!u) { if (hasCons && free.size < 12) { const w = check(X, Pfree); if (w) free.set(w.join(','), w); } return; } const key = u.join(','); if (sols.has(key)) return; sols.set(key, u); if (noStrict) return;
      if (check(X, Pstrict)) strict++; else if (boundary && u.every((c, k) => zeroU[k] ? c === '0' : c !== '0' && c[0] !== '-')) { strict++; viaZero++; } };
    const finish = extra => Object.assign(res, extra, { sols: [...sols.values()], free: [...free.values()], strict, tried, zeroVars: viaZero && viaZero === strict ? P.vars.filter((_, k) => zeroU[k]) : null });
    const project = (p0, what) => { // lines through p0: a point of a conic, or a singular point of a cubic
      const seen = new Set();
      for (const dv of SMALL3) { if (peqT(dv, p0)) continue; const gd = fEval(G, dv), c1 = fEval(G, p0.map((x, i) => x + dv[i])) - gd; if (!gd || !c1) continue;
        const pt = primT(p0.map((x, i) => gd * x - c1 * dv[i])); if (!pt.some(v => v) || peqT(pt, p0) || fEval(G, pt) !== 0n) continue; const key = pt.join(','); if (seen.has(key)) continue; seen.add(key); take(pt); if (seen.size >= 60) break; }
      return finish({ type: what, genus: 0, family: seen.size >= 4, from: anyUser(toX(p0)) });
    };
    const elliptic = (K, back, pre, route) => { // K: smooth plane cubic; back: K point -> plane point of the fibre
      if (!full) return Object.assign(res, { type: route, genus: 1 });
      const sm = smoothCheck(K, 3, 500); if (sm.smooth !== true) return Object.assign(res, { type: 'unknown' });
      const seen = new Set(), pts = []; for (const p0 of [...pre, ...cubicPoints(K, 9)]) { const p = primT(p0); const key = p.join(','); if (!seen.has(key) && p.some(v => v) && fEval(K, p) === 0n) { seen.add(key); pts.push(p); } }
      Object.assign(res, { type: route, genus: 1, points: pts.length });
      if (!pts.length) return res;
      const vis = p => { try { const pl = back(p); return pl && pl.some(v => v) && fEval(G, pl) === 0n ? anyUser(toX(pl)) : null; } catch (e2) { return null; } }; // the point in the user's unknowns, when it is an affine point of the surface
      const visOf = new Map(pts.map(p => [p, vis(p)]));
      pts.sort((p, q) => (visOf.get(p) ? 0 : 1) - (visOf.get(q) ? 0 : 1) || digits(p) - digits(q)); const O = pts[0], Gp = cubicGroup(K, O);
      for (const p of pts) { try { take(back(p)); } catch (e2) { /* undefined there */ } }
      let inf = null, tested = 0, skipped = 0, unfinished = 0; const rest = pts.slice(1);
      for (let i = 0; i < rest.length; i++) { const p = rest[i]; if (digits(p) > 45) { skipped++; continue; } tested++; if (Gp.order(p) === 0) { inf = p; break; } if (late()) { unfinished = rest.length - i - 1; break; } }
      if (!inf) return finish({ torsion: !skipped && !unfinished, uncertified: !!(skipped || unfinished), tested, skipped, unfinished, O: visOf.get(O) });
      const cand = []; const cap = opts.digits || 500; const others = pts.filter(p => p !== O && p !== inf).slice(0, 4); const ni = Gp.neg(inf);
      let q = inf, qn = ni; for (let m = 1; m <= 12; m++) { if (m > 1) { q = Gp.add(q, inf); qn = Gp.add(qn, ni); } if (digits(q) > cap) break; cand.push(q, qn); for (const t of others) cand.push(Gp.add(q, t), Gp.add(qn, t)); if (late() && m >= 3) break; }
      for (const p of cand) { try { take(back(p)); } catch (e2) { /* undefined there */ } }
      let model = null; if (!late() && K.every(t => babs(t.c) < 10n ** 7n)) { try { const W = cubicWeierstrass(K, O); if (W && W.E && W.E.min) model = weierTex(W.E.min); } catch (e2) { model = null; } }
      return finish({ infinite: true, O: visOf.get(O), Pt: visOf.get(inf), model, generated: cand.length + pts.length });
    };
    if (e <= 1) return Object.assign(res, { type: 'line', genus: 0 });
    if (e === 2) { if (!full) return Object.assign(res, { type: 'conic', genus: 0 });
      let p0 = kn[0] || null; if (!p0) for (const v of SMALL3) { if (fEval(G, v) === 0n) { p0 = v; break; } const w = [v[0], v[1], -v[2]]; if (fEval(G, w) === 0n) { p0 = primT(w); break; } }
      if (!p0) return Object.assign(res, { type: 'conic', genus: 0, points: 0 }); take(p0, true); return project(p0, 'conic'); }
    if (e === 3) { if (!full) return Object.assign(res, { type: 'cubic', genus: 1 });
      const sm = smoothCheck(G, 3, 500);
      if (sm.smooth === false && sm.point) { const sp = sm.point.map(BigInt); return project(sp, 'singular'); }
      if (sm.smooth !== true) return Object.assign(res, { type: 'unknown' });
      return elliptic(G, p => p, kn, 'cubic'); }
    // degree >= 4: a double cover of a line, when some plane coordinate occurs to degree exactly 2
    let best = null;
    for (const yi of [1, 0, 2]) { if (Math.max(...G.map(t => t.e[yi])) !== 2) continue;
      const [xi, zi] = yi === 2 ? [0, 1] : [yi === 1 ? 0 : 1, 2];
      const co = kk => { const c = new Array(e + 1).fill(0n); for (const t of G) if (t.e[yi] === kk) c[t.e[xi]] += t.c; return qTrim(c.map(v => R(v))); };
      const Aq = co(2), Bq = co(1), Cq = co(0); if (!Aq.length) continue;
      const D = qsub(qmul(Bq, Bq), qmul(qmul(Aq, Cq), [R(4n)])); if (!D.length) continue;
      const op = oddPart(D); if (!op) continue;
      const minf = 2 * e - 2 - (D.length - 1); const pdeg = op.D0.length - 1 + (minf % 2);
      const cand = { yi, xi, zi, Aq, Bq, Cq, op, pdeg }; if (!best || (pdeg === 4 && best.pdeg !== 4) || (best.pdeg !== 4 && pdeg < best.pdeg)) best = cand;
      if (pdeg === 4) break; }
    if (!best) return Object.assign(res, { type: 'other' });
    const { yi, xi, zi, Aq, Bq, Cq, op, pdeg } = best;
    if (pdeg > 4) return Object.assign(res, { type: 'double', genus: pdeg / 2 - 1 });
    const route = pdeg === 4 ? 'quartic' : pdeg === 2 ? 'conicbundle' : 'graphs';
    if (!full) return Object.assign(res, { type: route, genus: pdeg === 4 ? 1 : 0 });
    // v^2 = D0int(x), v = (2 A y + B)/Sx, with integer D0int
    const kd = op.D0.map(c => rmul(c, op.lead)); const m = kd.reduce((l, c) => blcm(l, c.d), 1n); let dz = kd.map(c => c.n * (m * m / c.d)); let Sx = op.S.map(c => rdiv(c, R(m)));
    { let g2 = gcdAll(dz); for (const p of [2n, 3n, 5n, 7n, 11n, 13n, 17n, 19n, 23n, 29n, 31n]) while (g2 && g2 % (p * p) === 0n) { g2 /= p * p; dz = dz.map(c => c / (p * p)); Sx = Sx.map(c => rmul(c, R(p))); } }
    const toPlane = (x, v) => { const a = qev(Aq, x), bx = qev(Bq, x), num = rsub(rmul(qev(Sx, x), v), bx); if (!a.n && (num.n || !bx.n)) return null; // A(x) = 0: the equation is linear in y; v = B/S is its root y = -C/B, v = -B/S the root at infinity
      const y = a.n ? rdiv(num, rmul(R(2n), a)) : rneg(rdiv(qev(Cq, x), bx)); const den = blcm(x.d, y.d); const pt = [0n, 0n, 0n]; pt[xi] = x.n * (den / x.d); pt[yi] = y.n * (den / y.d); pt[zi] = den; return pt; };
    const fromPlane = pl => { if (pl[zi] === 0n) return null; const x = R(pl[xi], pl[zi]), y = R(pl[yi], pl[zi]); const sx = qev(Sx, x); if (!sx.n) return null; return [x, rdiv(radd(rmul(rmul(R(2n), qev(Aq, x)), y), qev(Bq, x)), sx)]; };
    while (dz.length < 5) dz.push(0n);
    const Dh = (p, q) => { let s = 0n; for (let i = 0; i <= 4; i++) if (dz[i]) s += dz[i] * p ** BigInt(i) * q ** BigInt(4 - i); return s; };
    if (pdeg === 0) { // D is a constant times a square: two graphs y = (+-sqrt(k) S - B)/(2A) when k is a square
      const k0 = dz[0]; if (k0 < 0n || isqrt(k0) ** 2n !== k0) return Object.assign(res, { type: route, genus: 0, points: 0, nonsquare: k0.toString() });
      const r = R(isqrt(k0)); for (const [p, q] of RATS) { const x = R(p, q); take(toPlane(x, r)); take(toPlane(x, rneg(r))); }
      return finish({ type: route, genus: 0, family: sols.size >= 4 }); }
    if (pdeg === 2) { // a conic v^2 = d2 x^2 + d1 x + d0
      let base = null; for (const pl of kn) { const xv = fromPlane(pl); if (xv) { base = xv; break; } }
      if (!base) for (const [p, q] of smallRats(12)) { const val = dz[2] * p * p + dz[1] * p * q + dz[0] * q * q; if (val < 0n) continue; const r = isqrt(val); if (r * r === val) { base = [R(p, q), R(r, q)]; break; } }
      if (!base) return Object.assign(res, { type: route, genus: 0, points: 0 });
      const [x0, v0] = base; take(toPlane(x0, v0)); take(toPlane(x0, rneg(v0))); const d2 = R(dz[2]), sl = radd(R(dz[1]), rmul(R(2n), rmul(d2, x0)));
      for (const [p, q] of RATS) { const mm = R(p, q); const den = rsub(rmul(mm, mm), d2); if (!den.n) continue; const lam = rdiv(rsub(sl, rmul(R(2n), rmul(mm, v0))), den); const x = radd(x0, lam), v = radd(v0, rmul(mm, lam)); take(toPlane(x, v)); take(toPlane(x, rneg(v))); }
      return finish({ type: route, genus: 0, family: sols.size >= 4, from: (() => { const pl = toPlane(x0, v0); return pl ? anyUser(toX(pl)) : null; })() }); }
    // genus 1: weighted points (p : q : V), V^2 = Dh(p, q)
    const wp = []; const seenW = new Set(); const addW = (p, q, V) => { if (q < 0n) { p = -p; q = -q; } const key = p + ',' + q + ',' + V; if (!seenW.has(key)) { seenW.add(key); wp.push([p, q, V]); } };
    for (const pl of kn) { const xv = fromPlane(pl); if (!xv) continue; const V = rmul(xv[1], R(xv[0].d * xv[0].d)); if (V.d !== 1n || V.n * V.n !== Dh(xv[0].n, xv[0].d)) continue; addW(xv[0].n, xv[0].d, V.n); addW(xv[0].n, xv[0].d, -V.n); }
    const nKnown = wp.length;
    for (const [p, q] of [[1n, 0n], ...smallRats(opts.H || 24)]) { const val = Dh(p, q); if (val < 0n) continue; const r = isqrt(val); if (r * r === val) { addW(p, q, r); addW(p, q, -r); } }
    if (!wp.length) return Object.assign(res, { type: route, genus: 1, points: 0 });
    const b0 = wp.slice(nKnown).find(w => w[2] !== 0n) || wp.find(w => w[2] !== 0n) || wp[0]; const [p0, q0] = b0; const V0 = babs(b0[2]);
    // (p, q) = (r X + p0 Z, s X + q0 Z) with r q0 - s p0 = 1
    let r, s; { let [a, b, u0, u1, w0, w1] = [q0, p0, 1n, 0n, 0n, 1n]; while (b) { const qq = a / b; [a, b] = [b, a - qq * b]; [u0, u1] = [u1, u0 - qq * u1]; [w0, w1] = [w1, w0 - qq * w1]; } if (a < 0n) { a = -a; u0 = -u0; w0 = -w0; } if (a !== 1n) return Object.assign(res, { type: 'unknown' }); r = u0; s = -w0; } // u0 q0 + w0 p0 = 1
    const bmul = (a, b) => { const o = new Array(a.length + b.length - 1).fill(0n); a.forEach((x, i) => b.forEach((y, j) => { o[i + j] += x * y; })); return o; };
    const lp = [p0, r], lq = [q0, s]; const pwL = (l, k) => { let o = [1n]; for (let i = 0; i < k; i++) o = bmul(o, l); return o; };
    const E = [0n, 0n, 0n, 0n, 0n]; for (let i = 0; i <= 4; i++) if (dz[i]) bmul(pwL(lp, i), pwL(lq, 4 - i)).forEach((c, j) => { E[j] += dz[i] * c; });
    if (E[0] !== V0 * V0) return Object.assign(res, { type: 'unknown' });
    const xvOf = (Xa, V) => { const p = radd(rmul(R(r), Xa), R(p0)), q = radd(rmul(R(s), Xa), R(q0)); if (!q.n) return null; return [rdiv(p, q), rdiv(V, rmul(q, q))]; };
    let K, backW, fwdW;
    if (V0 !== 0n) {
      K = [{ c: E[4], e: [3, 0, 0] }, { c: E[3], e: [2, 0, 1] }, { c: E[2], e: [1, 0, 2] }, { c: E[1], e: [0, 0, 3] }, { c: -2n * V0, e: [0, 1, 2] }, { c: -1n, e: [1, 2, 0] }].filter(t => t.c);
      backW = kp => { if (kp[2] === 0n) return null; const Xa = R(kp[0], kp[2]), sa = R(kp[1], kp[2]); return xvOf(Xa, radd(R(V0), rmul(Xa, sa))); };
      fwdW = ([p, q, V]) => { const X = q0 * p - p0 * q, Z = -s * p + r * q; if (Z === 0n) return null; if (X === 0n) return V === V0 ? [0n, E[1], 2n * V0] : [0n, 1n, 0n]; const Xa = R(X, Z), Vn = R(V, Z * Z); const sg = rdiv(rsub(Vn, R(V0)), Xa); const den = blcm(Xa.d, sg.d); return [Xa.n * (den / Xa.d), sg.n * (den / sg.d), den]; };
    } else {
      K = [{ c: 1n, e: [0, 2, 1] }, { c: -E[1], e: [3, 0, 0] }, { c: -E[2], e: [2, 0, 1] }, { c: -E[3], e: [1, 0, 2] }, { c: -E[4], e: [0, 0, 3] }].filter(t => t.c);
      backW = kp => { if (kp[2] === 0n) return q0 ? [R(p0, q0), Z0] : null; const Ua = R(kp[0], kp[2]), Wa = R(kp[1], kp[2]); const p = radd(R(r), rmul(R(p0), Ua)), q = radd(R(s), rmul(R(q0), Ua)); if (!q.n) return null; return [rdiv(p, q), rdiv(Wa, rmul(q, q))]; };
      fwdW = ([p, q, V]) => { const X = q0 * p - p0 * q, Z = -s * p + r * q; if (X === 0n) return [0n, 1n, 0n]; const Ua = R(Z, X), Wa = R(V, X * X); const den = blcm(Ua.d, Wa.d); return [Ua.n * (den / Ua.d), Wa.n * (den / Wa.d), den]; };
    }
    const gK = gcdAll(K.map(t => t.c)) || 1n; if (gK !== 1n) K = K.map(t => ({ c: t.c / gK, e: t.e }));
    const pre = wp.map(fwdW).filter(Boolean);
    return elliptic(K, kp => { const xv = backW(kp); return xv ? toPlane(xv[0], xv[1]) : null; }, pre, 'quartic');
  };

  // the pencils
  const forms = []; for (let i = 0; i < 4; i++) { const v = [0n, 0n, 0n, 0n]; v[i] = 1n; forms.push(v); }
  for (let i = 0; i < 4; i++) for (let j = i + 1; j < 4; j++) for (const sg of [1n, -1n]) { const v = [0n, 0n, 0n, 0n]; v[i] = 1n; v[j] = sg; forms.push(v); }
  const wt = v => v.filter(x => x).length;
  const pencils = []; const seenP = new Set();
  for (let i = 0; i < forms.length; i++) for (let j = 0; j < forms.length; j++) { if (i === j) continue; const L1 = forms[i], L2 = forms[j];
    if (wt(L1) < wt(L2)) continue; // the heavier form on the left, so that L2 is a single coordinate when possible
    const base = kerZ([L1, L2]); if (base.length !== 2) continue;
    const key = (() => { const rows = nullspaceQ(base.map(b => b.map(v => R(v))), 4); return rows.map(v => v.map(rstr).join(',')).sort().join('|'); })();
    if (seenP.has(key)) continue; seenP.add(key);
    const aff = shape === 'affine' && wt(L2) === 1 && L2[3] === 1n;
    if (shape === 'affine' && wt(L1) === 1 && L1[3] === 1n) continue; // "1 = t L2": the same pencil is listed with the roles exchanged
    pencils.push({ L1, L2, base, rank: (aff ? 0 : 2) + wt(L1) + wt(L2) - 2 }); }
  pencils.sort((a, b) => a.rank - b.rank);
  const sideTex = (L, mult) => { const s = linTex(L, names); const multi = wt(L) > 1; if (mult === '1') return s; if (mult === '-1') return multi ? `-(${s})` : '-' + s; if (s === '1') return mult; return mult + (multi ? `(${s})` : /^\d/.test(s) ? ' \\cdot ' + s : '\\,' + s); };
  const pencilTex = pc => `${linTex(pc.L1, names)} = ${sideTex(pc.L2, 't')}`;
  const fibreTex = (pc, p, q) => q === 0n ? `${linTex(pc.L2, names)} = 0` : p === 0n ? `${linTex(pc.L1, names)} = 0` : q === 1n ? `${linTex(pc.L1, names)} = ${sideTex(pc.L2, p.toString())}` : wt(pc.L2) === 1 && pc.L2[3] === 1n && shape === 'affine' ? `${linTex(pc.L1, names)} = ${p < 0n ? '-' : ''}\\tfrac{${babs(p)}}{${q}}` : `${sideTex(pc.L1, q.toString())} = ${sideTex(pc.L2, p.toString())}`;
  const planeOf = (pc, p, q) => { const N = pc.L1.map((v, i) => q * v - p * pc.L2[i]); if (N.every(v => !v)) return null; const ker = kerZ([N]); const b2 = ker.find(v => dot4(pc.L2, v) !== 0n || dot4(pc.L1, v) !== 0n); return b2 ? [pc.base[0], pc.base[1], b2] : null; };

  // 1. the generic fibre of each pencil
  const counts = {}; let timedOut = false;
  for (const pc of pencils) { if (late()) { timedOut = true; pc.type = pc.type || 'skipped'; continue; }
    let best = null; for (const [p, q] of [[3n, 1n], [5n, 2n]]) { const B = planeOf(pc, p, q); if (!B) continue; let f = null; try { f = fibre(B, [], false); } catch (e) { f = null; } if (!f) continue; if (!best || (f.genus === 1 && best.genus !== 1)) best = f; if (best.genus === 1) break; }
    pc.type = best ? best.type : 'other'; pc.genus = best ? best.genus : undefined; pc.e = best ? best.e : d; pc.baseMult = best ? best.base : 0;
    counts[pc.type] = (counts[pc.type] || 0) + 1; }
  // 2. scan fibres: genus-1 pencils first, then pencils of rational curves
  const found = []; const stats = { fibres: 0, genus1: 0, withPoint: 0, torsionOnly: 0, uncertified: 0, rational: 0, genus0: 0, unknown: 0, errors: 0, other: 0 };
  const tKey = (p, q) => p + '/' + q;
  const scan = (pc, maxFibres) => {
    const ts = []; const seenT = new Set(); const addT = (p, q) => { if (!p && !q) return; const g = bgcd(p, q) || 1n; p /= g; q /= g; if (q < 0n) { p = -p; q = -q; } if (q === 0n) p = 1n; const k = tKey(p, q); if (!seenT.has(k)) { seenT.add(k); ts.push([p, q]); } };
    // under constraints the known solutions say where to look; without them the simplest planes come first
    if (hasCons) for (const X of seeds) addT(dot4(pc.L1, X), dot4(pc.L2, X));
    const nSeed = ts.length; for (const [p, q] of RATS.slice(0, hasCons ? RATS.length : 24)) addT(p, q); addT(1n, 0n);
    if (!hasCons) { for (const X of seeds) addT(dot4(pc.L1, X), dot4(pc.L2, X)); for (const [p, q] of RATS) addT(p, q); }
    let nf = 0, hit = null;
    for (let i = 0; i < ts.length && nf < maxFibres; i++) { if (late()) { timedOut = true; break; } const [p, q] = ts[i]; const B = planeOf(pc, p, q); if (!B) continue;
      let f = null; try { f = fibre(B, seeds, true); } catch (e) { f = null; } nf++; stats.fibres++; if (!f) { stats.errors++; continue; }
      if (f.type === 'unknown') stats.unknown++; else if (f.genus === 1) { stats.genus1++; if (f.points) stats.withPoint++; if (f.torsion) stats.torsionOnly++; if (f.uncertified) stats.uncertified++; } else if (f.genus === 0) stats.genus0++; else stats.other++;
      const good = (f.infinite || f.family) && f.sols && (f.sols.length || f.free.length);
      if (good) { const entry = { pencil: pencilTex(pc), fibre: fibreTex(pc, p, q), route: f.type, genus: f.genus, infinite: !!f.infinite, family: !!f.family, O: f.O || null, Pt: f.Pt || null, from: f.from || null, model: f.model || null, base: f.base, baseInf: shape === 'affine' && wt(pc.L2) === 1 && pc.L2[3] === 1n, e: f.e, sols: f.sols, free: f.free.slice(0, 6), strict: f.strict, generated: f.generated || f.tried, fromSeed: i < nSeed, zeroVars: f.zeroVars || null };
        if (f.genus === 0) stats.rational++;
        if (!hit || (entry.strict && !hit.strict) || (entry.infinite && !hit.infinite && !!entry.strict === !!hit.strict) || (!hit.strict && !entry.strict && entry.sols.length > hit.sols.length)) hit = entry;
        if (hit.strict && hit.infinite) break; } }
    if (hit) found.push(hit); return hit;
  };
  const ell = pencils.filter(pc => pc.genus === 1), rat = pencils.filter(pc => pc.genus === 0 && pc.type !== 'line');
  const enough = () => found.filter(f => f.strict && f.infinite).length >= 2 || found.filter(f => f.strict).length >= 3;
  for (const pc of ell) { if (late() || enough()) break; scan(pc, hasCons ? 40 : 14); }
  if (!found.some(f => f.strict)) for (const pc of rat) { if (late() || enough()) break; scan(pc, hasCons ? 20 : 8); }
  if (late()) timedOut = true;
  const bySize = v => v.join('').length; for (const f of found) { f.sols.sort((a, b) => bySize(a) - bySize(b)); f.free.sort((a, b) => bySize(a) - bySize(b)); }
  found.sort((a, b) => (b.strict ? 1 : 0) - (a.strict ? 1 : 0) || (b.infinite ? 1 : 0) - (a.infinite ? 1 : 0));
  const best = found[0] || null;
  const status = best && best.strict ? 'infinite' : best ? 'unconstrained' : stats.torsionOnly ? 'torsion' : stats.uncertified ? 'uncertified' : stats.genus1 ? 'nopoint' : ell.length && !stats.fibres ? 'unscanned' : ell.length ? 'noconfirmed' : rat.length ? 'rational-nopoint' : 'nofibration';
  return { applicable: true, shape, dim: 2, d, status, hasCons, timedOut, ms: Date.now() - tStart, nPencils: pencils.length, counts, ellPencils: ell.slice(0, 6).map(pc => ({ tex: pencilTex(pc), type: pc.type, base: shape === 'affine' && wt(pc.L2) === 1 && pc.L2[3] === 1n ? 0 : pc.baseMult })), nEll: ell.length, nRat: rat.length,
    stats, found: found.slice(0, 4).map(f => Object.assign({}, f, { nSols: f.sols.length, sols: f.sols.slice(0, 40) })) };
}

/* ===== Andreescu–Andrica additions (2026-12-12) =====
   Bennett–Skinner (2004), Theorem 1.1: for n >= 4 and C in {1, 2, 3, 5, 6, 10, 11, 13, 17}, X^n + Y^n = C Z^2 has no solution in
   nonzero pairwise coprime integers with |XY| > 1, except for (n, C) = (4, 17) and (n, C, X, Y, Z) = (5, 2, 3, -1, +-11),
   (5, 11, 3, 2, +-5) (and their swaps). C = 1 is Darmon–Merel. The solutions with |XY| <= 1 are immediate.
   Two shapes are read: x^n + y^n = C z^2 with the constraint "primitive" (C squarefree, so primitive = pairwise coprime), and
   x^n +- 1 = C z^2 (Y = +-1, coprime automatically). An exponent n = d k uses the theorem with exponent d and X = x^k. */
const BS_C = [1n, 2n, 3n, 5n, 6n, 10n, 11n, 13n, 17n];
function bennettSkinner(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 1) return null;
  const nv = P.vars.length; if (nv !== 2 && nv !== 3) return null;
  const pw = []; let k = 0n;
  for (const t of P.eqs[0].terms) { const nz = t.e.map((e, i) => [e, i]).filter(([e]) => e); if (!nz.length) { k += t.c; continue; } if (nz.length !== 1) return null; pw.push({ v: nz[0][1], e: nz[0][0], c: t.c }); }
  if (pw.length !== nv || new Set(pw.map(o => o.v)).size !== nv) return null;
  const sq = pw.filter(o => o.e === 2), hi = pw.filter(o => o.e >= 4);
  const out = (o) => { const seen = new Set(), sols = []; for (const v of o.cand) { const s = v.map(String); const key = s.join(','); if (seen.has(key)) continue; seen.add(key); let ok = false; try { ok = verify(P, v.map(x => R(x))).ok; } catch (e) { /* no */ } if (ok) sols.push(s); }
    delete o.cand; return Object.assign(o, { solutions: sols, who: o.C === '1' ? 'Darmon–Merel (1997)' : 'Bennett–Skinner (2004), Theorem 1.1' }); };
  if (nv === 3) {
    if (k !== 0n || sq.length !== 1 || hi.length !== 2 || hi[0].e !== hi[1].e || !(P.constraints || {}).primitive) return null;
    const n = hi[0].e, N = BigInt(n); const [X, Y] = hi, Z = sq[0];
    if (babs(X.c) !== 1n || babs(Y.c) !== 1n) return null;
    let c = -Z.c * X.c; const s = X.c * Y.c; // x^n + s y^n = c z^2
    let sx = 1n, sy = 1n;
    if (n % 2) { sy = s; if (c < 0n) { c = -c; sx = -1n; sy = -sy; } } else if (s !== 1n || c < 0n) return null;
    if (c === 1n || !BS_C.includes(c) || (n === 4 && c === 17n)) return null; // C = 1: the generalized Fermat table already covers it
    const cand = []; const push = (a, b) => { const v = a ** N + b ** N; if (v % c) return; const r = v / c; if (r < 0n) return; const z = isqrt(r); if (z * z !== r) return;
      for (const zz of z ? [z, -z] : [0n]) { const w = [0n, 0n, 0n]; w[X.v] = sx * a; w[Y.v] = sy * b; w[Z.v] = zz; cand.push(w); } };
    for (const a of [-1n, 0n, 1n]) for (const b of [-1n, 0n, 1n]) push(a, b);
    const exc = n === 5 && c === 2n ? [[3n, -1n], [-1n, 3n]] : n === 5 && c === 11n ? [[3n, 2n], [2n, 3n]] : [];
    for (const [a, b] of exc) push(a, b);
    return out({ kind: 3, n, d: n, C: String(c), cand, exc: exc.length > 0, X: (sx < 0n ? '-' : '') + varTex(P.vars[X.v]), Y: (sy < 0n ? '-' : '') + varTex(P.vars[Y.v]), Z: varTex(P.vars[Z.v]), sub: sx < 0n || sy < 0n });
  }
  if (k === 0n || sq.length !== 1 || hi.length !== 1) return null;
  const X = hi[0], Z = sq[0], n = X.e;
  if (k % X.c || Z.c % X.c) return null;
  const dl = k / X.c; let c = -Z.c / X.c; if (dl !== 1n && dl !== -1n) return null; // x^n + dl = c z^2
  let d = n, sx = 1n, yv = dl;
  if (!(c > 0n && dl === 1n)) { let m = n; while (m % 2 === 0) m /= 2; if (m < 5) return null; d = m; if (c < 0n) { c = -c; sx = -1n; yv = -dl; } }
  if (!BS_C.includes(c) || (d === 4 && c === 17n)) return null;
  const N = BigInt(n), cand = []; let exc = false;
  for (let x = -3n; x <= 3n; x++) { const v = x ** N + dl, cc = -Z.c / X.c; if (v % cc) continue; const r = v / cc; if (r < 0n) continue; const z = isqrt(r); if (z * z !== r) continue;
    if (babs(x) === 2n) return null; // would contradict the theorem: refuse rather than guess
    if (babs(x) === 3n) { if (!(n === 5 && c === 2n)) return null; exc = true; }
    for (const zz of z ? [z, -z] : [0n]) { const w = [0n, 0n]; w[X.v] = x; w[Z.v] = zz; cand.push(w); } }
  const xv = varTex(P.vars[X.v]), kq = n / d;
  return out({ kind: 2, n, d, C: String(c), cand, exc, xv, X: (sx < 0n ? '-' : '') + xv + (kq > 1 ? `^{${kq}}` : ''), Y: String(yv), Z: varTex(P.vars[Z.v]), sub: sx < 0n || kq > 1 });
}
/* Coprime split with a constant: (alpha x + beta)(gamma x + delta) = M y^n, n >= 3, where the two linear forms are primitive and
   alpha delta - beta gamma = +-1, so their values are coprime for every integer x. Then each is, up to sign, a divisor part of M
   times an n-th power: alpha x + beta = e1 A u^n, gamma x + delta = e2 B v^n, and eliminating x leaves the binomial Thue
   equation gamma e1 A u^n - alpha e2 B v^n = beta gamma - alpha delta = +-1, which Bennett's theorem (2001) settles once its one
   possible positive solution has been found (binomialThue). A case with no solution found must fail a congruence test. */
function coprimeSplit(P, deadline) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  const ts = P.eqs[0].terms; let yi = -1, n = 0, cy = 0n; const q = [0n, 0n, 0n];
  for (const t of ts) { const [e0, e1] = t.e; if (e0 && e1) return null; }
  for (const i of [0, 1]) { const hi = ts.filter(t => t.e[i] >= 3); if (hi.length === 1 && ts.filter(t => t.e[i]).length === 1 && ts.every(t => t.e[1 - i] <= 2)) { yi = i; n = hi[0].e[i]; cy = hi[0].c; break; } }
  if (yi < 0) return null; const xi = 1 - yi;
  for (const t of ts) if (!t.e[yi]) q[t.e[xi]] += t.c;
  const [c0, b, a] = q; if (!a) return null;
  const disc = b * b - 4n * a * c0; if (disc <= 0n) return null; const r = isqrt(disc); if (r * r !== disc) return null;
  const prim = (al, be) => { let g = bgcd(al, be); if (al < 0n) g = -g; return [al / g, be / g, g]; };
  const [al, be, g1] = prim(2n * a, b - r), [ga, de, g2] = prim(2n * a, b + r);
  let kap = g1 * g2 / (4n * a); if (kap * 4n * a !== g1 * g2) return null; // f = kap (al x + be)(ga x + de)
  let M = -cy; const g = bgcd(kap, M); kap /= g; M /= g; if (kap !== 1n && kap !== -1n) return null; M *= kap;
  const Rr = al * de - be * ga; if (Rr !== 1n && Rr !== -1n) return null;
  const fm = factor(babs(M), 800); if (!fm.complete) return null;
  const pr = [...fm.f].map(([p, e]) => [p, e % n]).filter(([, e]) => e); if (pr.length > 6) return null;
  const sols = [], seen = new Set(); const N = BigInt(n);
  const take = x => { const v = (al * x + be) * (ga * x + de); if (v % M) return; const y = exactRoot(v / M, n); if (y === null) return;
    for (const yy of n % 2 === 0 && y ? [y, -y] : [y]) { const w = [0n, 0n]; w[xi] = x; w[yi] = yy; const key = w.join(','); if (seen.has(key)) continue; let ok = false; try { ok = verify(P, w.map(z => R(z))).ok; } catch (e) { /* no */ } seen.add(key); if (ok) sols.push(w.map(String)); } };
  if (be % al === 0n) take(-be / al); if (de % ga === 0n) take(-de / ga); // y = 0
  const cases = []; let cited = false;
  for (let mask = 0; mask < (1 << pr.length); mask++) { let A = 1n, B = 1n; pr.forEach(([p, e], j) => { if (mask >> j & 1) A *= p ** BigInt(e); else B *= p ** BigInt(e); });
    for (const e1 of [1n, -1n]) for (const e2 of [1n, -1n]) { if (n % 2 && e1 < 0n) continue; // odd n: one sign is absorbed by u
      if (deadline && Date.now() > deadline) return null;
      const ca = ga * e1 * A, cb = -al * e2 * B, rhs = be * ga - al * de; // ca u^n + cb v^n = rhs
      const P2 = buildProblem([`${ca}*u^${n} + ${cb}*v^${n} = ${rhs}`.replace(/\+ -/g, '- ')], { domain: 'Z' }); if (!P2.ok) return null;
      const ui = P2.vars.indexOf('u'), vi = P2.vars.indexOf('v'); if (ui < 0 || vi < 0) return null;
      const cs = { A: String(e1 * A), B: String(e2 * B), ca: String(ca), cb: String(cb), rhs: String(rhs) };
      if ((ca > 0n) === (cb > 0n)) { // same sign: |ca| u^n + |cb| v^n = +-1 forces a zero
        cs.how = 'sign'; for (const [u, v] of [[1n, 0n], [-1n, 0n], [0n, 1n], [0n, -1n]]) if (ca * u ** N + cb * v ** N === rhs) { const num = e1 * A * u ** N - be; if (num % al === 0n) take(num / al); }
        cases.push(cs); continue; }
      let bt = null; try { bt = binomialThue(P2, 60000); } catch (e) { bt = null; }
      if (bt && !bt.indivisible) { cs.how = bt.trivialAB ? 'powers' : 'bennett'; cs.pos = bt.positive; if (!bt.trivialAB) cited = true;
        for (const s of bt.solutions) { const u = BigInt(s[ui]), v = BigInt(s[vi]); const num = e1 * A * u ** N - be; if (num % al) continue; const x = num / al; if (ga * x + de !== e2 * B * v ** N) continue; take(x); }
        cases.push(cs); continue; }
      if (bt && bt.indivisible) { cs.how = 'content'; cases.push(cs); continue; }
      let lc = null; try { lc = localCheck(P2, { budget: 300 }); } catch (e) { lc = null; }
      if (lc && lc.obstruction) { cs.how = 'local'; cs.m = String(lc.obstruction.m); cases.push(cs); continue; }
      return null; // one case stays undecided
    } }
  const V = P.vars.map(varTex); const lin = (al0, be0) => `${al0 === 1n ? '' : al0 === -1n ? '-' : al0}${V[xi]}${be0 === 0n ? '' : (be0 < 0n ? ' - ' : ' + ') + babs(be0)}`;
  return { solutions: sols, n, M: String(M), L1: lin(al, be), L2: lin(ga, de), x: V[xi], y: V[yi], cases, cited, primes: pr.map(([p]) => String(p)) };
}
/* x^3 + y^3 + z^3 + t^3 = N (signs of the cubes free), one solution to infinitely many (Andreescu–Andrica, Quadratic Diophantine
   Equations, 5.6). With the seed (a, b, c, d) put x = a + X, y = b - X, z = c + Y, t = d - Y: the cubes of X and Y cancel and the
   equation becomes p U^2 + q V^2 = p (a-b)^2 + q (c-d)^2 with p = a + b, q = c + d, U = 2X + a - b, V = 2Y + c - d. When
   D = -p q is positive and not a square this is a Pell-type equation: multiplying p U + V sqrt(D) by a unit s + t sqrt(D) of norm 1
   with 2p | t keeps p | (pU)' and both parities, so every power of that unit gives a new integer solution. */
function fourCubesFamily(P, sols, deadline) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 4) return null;
  const sg = [0n, 0n, 0n, 0n]; let Nc = 0n;
  for (const t of P.eqs[0].terms) { const nz = t.e.map((e, i) => [e, i]).filter(([e]) => e); if (!nz.length) { Nc -= t.c; continue; } if (nz.length !== 1 || nz[0][0] !== 3 || (t.c !== 1n && t.c !== -1n) || sg[nz[0][1]]) return null; sg[nz[0][1]] = t.c; }
  if (sg.some(s => !s) || Nc === 0n) return null;
  const big = v => v.reduce((m, x) => babs(x) > m ? babs(x) : m, 0n);
  const seeds = sols.map(v => v.map((x, i) => BigInt(x) * sg[i])).filter(v => big(v) <= 200n).sort((u, v) => (big(u) < big(v) ? -1 : big(u) > big(v) ? 1 : 0)).slice(0, 60);
  let best = null;
  for (const w of seeds) for (const [i, j, k2, l] of [[0, 1, 2, 3], [0, 2, 1, 3], [0, 3, 1, 2]]) {
    if (deadline && Date.now() > deadline) break;
    const a = w[i], b = w[j], c = w[k2], d = w[l]; const p = a + b, q = c + d; const D = -p * q; if (D <= 0n || D > 10n ** 7n) continue;
    const U0 = a - b, V0 = c - d; if (!U0 && !V0) continue;
    const f = pellFundamental(D, deadline); if (!f) continue;
    const m2 = 2n * babs(p); let s = f.x, t = f.y, kk = 1; // least power with 2p | t
    while (t % m2 !== 0n && kk < 400 && String(s).length < 400) { [s, t] = [s * f.x + D * t * f.y, s * f.y + t * f.x]; kk++; }
    if (t % m2 !== 0n) continue;
    const members = []; let pu = p * U0, vv = V0;
    for (let r = 0; r < 2; r++) { [pu, vv] = [s * pu + t * D * vv, s * vv + t * pu]; if (pu % p) { members.length = 0; break; } const U = pu / p; if ((U - U0) % 2n || (vv - V0) % 2n) { members.length = 0; break; }
      const X = (U - U0) / 2n, Y = (vv - V0) / 2n; const nw = [0n, 0n, 0n, 0n]; nw[i] = a + X; nw[j] = b - X; nw[k2] = c + Y; nw[l] = d - Y; const usr = nw.map((x, ix) => x * sg[ix]);
      let ok = false; try { ok = verify(P, usr.map(x => R(x))).ok; } catch (e) { /* no */ } if (!ok) { members.length = 0; break; } members.push(usr.map(String)); }
    if (members.length < 2) continue;
    const size = String(big(members[1].map(BigInt))).length;
    if (!best || size < best.size) best = { size, seed: w.map((x, ix) => String(x * sg[ix])), idx: [i, j, k2, l], sg: sg.map(String), a: String(a), b: String(b), c: String(c), d: String(d), p: String(p), q: String(q), D: String(D), K: String(p * U0 * U0 + q * V0 * V0), unit: [String(s), String(t)], power: kk, fund: [String(f.x), String(f.y)], members, N: String(Nc) };
    if (best && best.size <= 6) return best;
  }
  return best;
}
/* ===== Squares in Pell sequences; even quartics of positive rank (2026-12-12, Alon) =====
   One equation in two unknowns over Z that is quadratic in one of them, A v^2 + B(y) v + C(y) = 0 with A a nonzero constant: a
   solution makes the discriminant B^2 - 4AC a square w^2, with w = |2Av + B|. When the discriminant is an even quartic in
   T = y^k (k >= 1), or becomes one after the shift that removes its cubic term, the integer solutions come from the integral
   points (U, W) of  W^2 = a U^4 + b U^2 + c,  and X = a U^2, Y = a U W sends those to integral points of the elliptic curve
   Y^2 = X^3 + b X^2 + a c X. PARI (am_eq4) lists them all when it can prove a basis of the Mordell–Weil group.
   This covers X^2 - D Y^4 = c, X^4 - D Y^2 = 1, a X^4 - b Y^2 = c, x^2 - k x y^2 + y^4 = c, n(n-1) = 2 y^4, x^8 - 13 y^2 = 1
   (T = x^2), and (x(x-1)/2)^2 = y(y-1)/2 (after x -> 2x - 1). */
function pellSquareShape(P) {
  if (P.domain !== 'Z' || P.eqs.length !== 1 || P.vars.length !== 2) return null;
  const ts = P.eqs[0].terms;
  for (const vi of [0, 1]) { const yi = 1 - vi; if (ts.some(t => t.e[vi] > 2) || !ts.some(t => t.e[vi] === 2)) continue;
    const co = [[], [], []]; let bad = false;
    for (const t of ts) { const arr = co[t.e[vi]]; const d = t.e[yi]; if (d > 64) { bad = true; break; } while (arr.length <= d) arr.push(0n); arr[d] += t.c; }
    if (bad) continue; const trim = a => { while (a.length && a[a.length - 1] === 0n) a.pop(); return a; };
    const [C0, B0, A0] = co.map(trim); if (A0.length !== 1) continue; const A = A0[0];
    const mul = (p, q) => { if (!p.length || !q.length) return []; const r = new Array(p.length + q.length - 1).fill(0n); p.forEach((x, i) => q.forEach((y, j) => { r[i + j] += x * y; })); return r; };
    const BB = mul(B0, B0), D = []; for (let i = 0; i < Math.max(BB.length, C0.length); i++) D.push((BB[i] || 0n) - 4n * A * (C0[i] || 0n)); trim(D);
    const deg = D.length - 1; if (deg < 4) continue;
    let k = 0, m = 1n, h = 0n, a, b, c;
    if (deg % 4 === 0 && D.every((x, i) => x === 0n || i === 0 || i === deg / 2 || i === deg)) { k = deg / 4; a = D[deg]; b = D[deg / 2]; c = D[0]; }
    else if (deg === 4) { const [q0, q1, q2, q3, q4] = D; // shift y -> (U - q3)/(4 q4)
      if (8n * q4 * q4 * q1 - 4n * q4 * q2 * q3 + q3 * q3 * q3 !== 0n) continue; // the linear term must vanish too
      const g = bgcd(4n * q4, q3); m = 4n * q4 / g; h = q3 / g; if (m < 0n) { m = -m; h = -h; }
      // Delta(y) with y = (g U' - q3)/(4 q4), times (4 q4)^4: q4 g^4 U'^4 + (16 q4^2 q2 - 6 q4 q3^2) g^2 U'^2 + N
      const f = 4n * q4; let N = 0n; D.forEach((q, i) => { N += q * (-q3) ** BigInt(i) * f ** BigInt(4 - i); });
      a = q4 * g ** 4n; b = (16n * q4 * q4 * q2 - 6n * q4 * q3 * q3) * g * g; c = N; k = 1; }
    else continue;
    if (!a || !c || b * b - 4n * a * c === 0n) continue;
    // remove a common square factor: W -> W / s
    { let gg = bgcd(bgcd(a, b), c); const fu = factor(gg, 300); let s2 = 1n; for (const [p, e] of fu.f) s2 *= p ** BigInt(2 * Math.floor(e / 2)); a /= s2; b /= s2; c /= s2; }
    if (String(a).length > 30 || String(b).length > 30 || String(c).length > 40) continue;
    return { vi, yi, A, B: B0, C: C0, k, m, h, a, b, c, D };
  }
  return null;
}
// the integer solutions that come from the integral points pts = [[U, W], ...] (U >= 0) of W^2 = a U^4 + b U^2 + c
function pellSquareSolve(P, sh, pts) {
  const ev = (p, y) => { let r = 0n; for (let i = p.length - 1; i >= 0; i--) r = r * y + p[i]; return r; };
  const sols = [], seen = new Set(), rows = [];
  for (const pt of pts) { const U0 = BigInt(pt[0]); const row = { U: String(U0), W: String(pt[1]), ys: [], sols: [] };
    for (const U of U0 ? [U0, -U0] : [0n]) { let ys = [];
      if (sh.m !== 1n || sh.h !== 0n) { if ((U - sh.h) % sh.m === 0n) ys = [(U - sh.h) / sh.m]; }
      else if (sh.k === 1) ys = [U];
      else { const r = exactRoot(U, sh.k); if (r !== null) ys = sh.k % 2 === 0 && r ? [r, -r] : [r]; }
      for (const y of ys) { if (!row.ys.includes(String(y))) row.ys.push(String(y));
        const Dy = ev(sh.D, y); if (Dy < 0n) continue; const w = isqrt(Dy); if (w * w !== Dy) continue; const By = ev(sh.B, y);
        for (const ww of w ? [w, -w] : [0n]) { const num = -By + ww; if (num % (2n * sh.A)) continue; const v = num / (2n * sh.A); const t = [0n, 0n]; t[sh.vi] = v; t[sh.yi] = y; const key = t.join(',');
          if (seen.has(key)) continue; seen.add(key); let ok = false; try { ok = verify(Object.assign({}, P, { constraints: {}, exclusions: [] }), t.map(z => R(z))).ok; } catch (e) { /* no */ }
          if (!ok) continue; row.sols.push(t.map(String)); let ok2 = false; try { ok2 = verify(P, t.map(z => R(z))).ok; } catch (e) { /* no */ } if (ok2) sols.push(t.map(String)); } } }
    rows.push(row); }
  return { solutions: sols, rows };
}
/* the literature on squares in Pell sequences, as a companion to the Analyzer's own proof (pellSquareShape, am_eq4) */
function pellSquareNote(P) {
  let sh = null; try { sh = pellSquareShape(P); } catch (e) { sh = null; } if (!sh) return null;
  const v = P.vars[sh.vi], y = P.vars[sh.yi];
  const refs = ['tzanakis96', 'andreescuandrica15']; let lit = '', name = 'A square in a Pell sequence';
  const pure = !sh.B.length && sh.k === 1 && sh.C.length === 5 && sh.C[1] === 0n && sh.C[2] === 0n && sh.C[3] === 0n && sh.C[0] !== 0n;
  if (pure && (sh.C[0] === 1n || sh.C[0] === -1n)) { const s = -sh.C[0]; const a = sh.C[4] * s, b = -sh.A * s; // a y^4 - b v^2 = 1
    if (a > 0n && b > 0n) {
      if (b === 1n) { refs.unshift('steinertzanakis91', 'chenvoutier97'); lit = a === 2n ? `Ljunggren (1942) proved that ${v}² + 1 = 2${y}⁴ has only the positive solutions (1, 1) and (239, 13); his proof is famously hard, and Steiner and Tzanakis (1991) gave a simpler one with linear forms in logarithms.` : `Chen and Voutier (1997) proved that ${v}² + 1 = d${y}⁴ has at most one solution in positive integers when d ≥ 3 (for d = 2 there are two, by Ljunggren).`; }
      else if (a === 1n) { refs.unshift('cohn97'); lit = `Cohn (1997) proved that in a solution of ${y}⁴ − D${v}² = 1 the number ${y}² + ${v}√D is the fundamental solution of the Pell equation or its square, so there is at most one solution in positive integers, except for D = 1785 and its multiples by 4 and 16, where ${y} = 13 and ${y} = 239 both occur.`; }
      else if (a === 3n && b === 2n) { refs.unshift('bumby67', 'akhtari09'); lit = `Bumby (1967) proved that 3${y}⁴ − 2${v}² = 1 has only the positive solutions (1, 1) and (3, 11).`; }
      else if (isSquare(a)) { refs.unshift('bennettwalsh99'); lit = `Bennett and Walsh (1999) proved that b²X⁴ − dY² = 1 has at most one solution in positive integers.`; }
      else { refs.unshift('akhtari09'); lit = `Akhtari (2009) proved that aX⁴ − bY² = 1 has at most two solutions in positive integers.`; }
    } else if (a < 0n && b === -1n) { refs.unshift('tvw05'); lit = `Ljunggren (1942) proved that ${v}² − D${y}⁴ = 1 has at most two solutions in positive integers, and Togbé, Voutier and Walsh (2005) determined exactly when there are two.`; }
  } else if (sh.B.length === 3 && sh.B[0] === 0n && sh.B[1] === 0n && sh.k === 1 && sh.C.length === 5 && sh.C[4] === sh.A && sh.C[1] === 0n && sh.C[2] === 0n && sh.C[3] === 0n) { refs.unshift('walsh99'); name = 'A quartic that hides a Pell equation';
    lit = `Walsh (1999) studied x² − kxy² + y⁴ = 1 and x² − kxy² + y⁴ = 4 through a theorem of Ljunggren on squares in Pell sequences.`; }
  return { id: 'pellsq', title: name, status: 'finite', refs, data: { k: sh.k },
    text: `The equation is quadratic in ${v}, so its discriminant, a quartic in ${y}, must be a square. Equations of this kind ask which terms of a Pell sequence are squares, and they have only finitely many integer solutions (Siegel). ${lit ? lit + ' ' : ''}The Analyzer does not rely on these theorems: it finds every integral point of the elliptic curve behind the quartic, by the method of elliptic logarithms (Tzanakis 1996).` };
}
function classify(P) {
  const r = classify0(P);
  try { if (P.domain === 'Z' && P.eqs.length === 1 && P.vars.length === 2 && r.fam.length && !r.fam.some(f => ['identity', 'contradiction', 'univariate', 'linear'].includes(f.id))) { const nt = pellSquareNote(P); if (nt) r.fam.push(nt); } } catch (e) { /* no note */ }
  return r;
}
/* ================= Public API ================= */
return {
  // arithmetic
  R, rstr, rParse, rIsInt, radd, rsub, rmul, rdiv, rneg, bgcd, isqrt, iroot, exactRoot, isSquare, factor, divisors, isProbablePrime,
  // parsing & problems
  parseEquation, buildProblem, eqTex, termsTex, termsText, varTex, tdeg, isHomog, grechukSize, formPlusConst, usedVars,
  // analysis
  classify, localCheck, noRealSolutions, search, boundedBox, enumerateBox, definiteBox, formSplit, sturmAbove, realRootBound, twoIsogenyDescent, evenQuartic, orderBound, lineFamily, prodSplit, familyFinder, upResultant, xFamily, fpToTerms, binomialThue, bennettSkinner, coprimeSplit, fourCubesFamily, pellSquareShape, pellSquareSolve, xLebesgueNagell, xStormer, xParityFactor, xCoprime, copTwoUnit, linSplit, qrProductObstruction, padicDescent, discSquare, rungeSquares, vietaDescent, twoQuadricShape, bgcd, isqrt, gfShape, gfStatus, gfCandidates, verify, parseAssignment, checkConstraints, freeVarIdx, reduceProblem, liftTuple,
  solveLinearZ, pellFundamental, pellBySquare, log10Big, cattleHerd, CATTLE_V, sumTwoSquares, uIntRoots, uRatRoots, isSquarefree, evalTermsInt, evalTermsRat, collectIn, degIn,
  xFactBound, xFactNotes, xFactSum, factBig, kempner,
  KNOWN, codeFor, GP_LIB_VERSION, identityCheck, checkMod, ellipticQuadratic, eqKey, hashKey, solTex, problemText, evalNumber, homogenize, signSymmetry, eslpData, eslpKey, eslpSearch, standardNames, renameProblem, matchFamous, splitBranches, solveBinQuad, bqAt, quadricSolve, quadricEval, localIsotropic, diagZero, quadricSurfaceFamily, qsFamilyAt, qsFamilyPolys, permGroup, applyPerm, blocksSorted, unitFractionForm, egyptianSolve, matchIdentities, exprEval, linearElim, smithForm, bmCurve, bmPoint, jAdd, jMul, bmTriple, bmOnEgg, bmEval, bmEvalA, bmTorsion,
  grechukMatch, ggVerify, GRECHUK_CERTS, hilbertVerify, hilbertMatch, HILBERT_CERTS, hurwitzData, hurwitzTree, twoSquaresAll, sumSquaresReps, jacobiR4, gaussForm,
  divSplit, subSolve, discSquare2, elimSolve, discQuartic, squareSqueeze, squareGapSystem, xLteFamily, squareValues, buildExpo, xVal, xVerify, lnTable: D => (LN_TABLE.get(BigInt(D)) || []).map(r => r.slice()), lnDescent, qdShape, cvShape, quarticLocalObstruction, classNumberNeg, polyIntRoots, xOneVar, xKnown, xSquareSplit, xClassLocal, xSearch, xLocal, xPillai, xPillaiShape, xMordellPlan, xMordellSolve, xCatalan, xNotes, xCodeFor, xTex, xText,
  zeroDimSolve, sysOrderBound, ruleFind, ruleVerify, ruleSolve, binomialSolve, binomialSystem, famConstrain, famMember, famTex, tunnellCounts, nonCongruent, sqClass,
  mordellForms, cubicFormSplit, mordellFromForm, cubicDisc,
  curveForm, smoothCheck, cubicAnalysis, cubicThird, cubicGroup, cubicWeierstrass, shTorsion, fEval, primT, cubicReport, weierTex, cubicSlices, fibrationFinder, fibrationShape,
};
}
if (typeof module !== 'undefined') module.exports = makeEngine;
