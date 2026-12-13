/* affine·mess algebraic numbers: exact real algebraic numbers for the browser (and Node, and Web Workers).

   The one shared engine for exact algebraic arithmetic on affinemess.com. Applets load it with
     <script src="lib/algebraic.js?v=VERSION"></script>        (pages in the repo root)
   and use the global `Algebraic`; Node uses require('./lib/algebraic.js'). See lib/README.md.

   A real algebraic number is kept as its minimal polynomial f (an irreducible, primitive integer polynomial with a
   positive leading coefficient) and a rational interval (lo, hi) holding exactly one real root of f. Sums,
   products, quotients, integer powers and real k-th roots are computed with resultants, the result is factored over
   Q (Zassenhaus: distinct-degree and Cantor-Zassenhaus factoring mod p, quadratic Hensel lifting, recombination),
   and the factor that holds the value is picked with exact interval arithmetic and Sturm sequences. Nothing is
   floating point: every answer is exact or the call throws Algebraic.LimitError (degree, coefficient size, number
   of recombination trials, or time), which callers should report as "unresolved".

   The rational and polynomial core (R, radd, rmul, ..., the Bareiss resultant) follows the Diophantine Analyzer's
   engine (tools/diophantine-analyzer/src/engine.js), same representations: a rational is { n, d } with BigInt
   n, d, d > 0, reduced; a polynomial is an array of coefficients, constant term first, no trailing zeros. */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Algebraic = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
'use strict';
const VERSION = '2026-12-13a';

class LimitError extends Error { constructor(msg) { super(msg); this.name = 'LimitError'; } }

/* ================= limits ================= */
const DEFAULTS = { maxDegree: 96, maxBits: 30000, maxSubsets: 2000000, deadline: Infinity };
let LIM = Object.assign({}, DEFAULTS);
function withLimits(opts, fn) {          // run fn with these limits; opts.timeMs sets a deadline from now
  const old = LIM;
  LIM = Object.assign({}, DEFAULTS, opts || {});
  if (opts && opts.timeMs != null) LIM.deadline = Date.now() + opts.timeMs;
  try { return fn(); } finally { LIM = old; }
}
let tickN = 0;
function tick() { if ((++tickN & 63) === 0 && Date.now() > LIM.deadline) throw new LimitError('time limit'); }
function checkTime() { if (Date.now() > LIM.deadline) throw new LimitError('time limit'); }

/* ================= BigInt integers ================= */
const babs = a => a < 0n ? -a : a;
function bgcd(a, b) { a = babs(a); b = babs(b); while (b) { const t = a % b; a = b; b = t; } return a; }
function bitlen(n) {
  if (n === 0n) return 0;
  const s = babs(n).toString(16);
  return (s.length - 1) * 4 + parseInt(s[0], 16).toString(2).length;
}
function iroot(n, k) {                     // floor(n^(1/k)), n >= 0
  if (n < 2n || k === 1) return n;
  const K = BigInt(k);
  let x = 1n << BigInt(Math.ceil(bitlen(n) / k) + 1);
  for (;;) { const y = ((K - 1n) * x + n / (x ** (K - 1n))) / K; if (y >= x) return x; x = y; }
}
function binv(a, m) {                      // a^-1 mod m
  let [r0, r1, s0, s1] = [((a % m) + m) % m, m, 1n, 0n];
  while (r1) { const q = r0 / r1; [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; }
  if (r0 !== 1n) throw new Error('not invertible');
  return ((s0 % m) + m) % m;
}

/* ================= rationals { n, d } ================= */
function R(n, d = 1n) {
  if (typeof n === 'number') n = BigInt(n); if (typeof d === 'number') d = BigInt(d);
  if (d === 0n) throw new RangeError('division by zero');
  if (d < 0n) { n = -n; d = -d; }
  const g = bgcd(n, d) || 1n; return { n: n / g, d: d / g };
}
const radd = (a, b) => R(a.n * b.d + b.n * a.d, a.d * b.d);
const rsub = (a, b) => R(a.n * b.d - b.n * a.d, a.d * b.d);
const rmul = (a, b) => R(a.n * b.n, a.d * b.d);
const rdiv = (a, b) => { if (b.n === 0n) throw new RangeError('division by zero'); return R(a.n * b.d, a.d * b.n); };
const rneg = a => ({ n: -a.n, d: a.d });
const rpow = (a, e) => e >= 0 ? R(a.n ** BigInt(e), a.d ** BigInt(e)) : rpow(rdiv(R(1n), a), -e);
const rsign = a => a.n > 0n ? 1 : a.n < 0n ? -1 : 0;
const rcmp = (a, b) => { const c = a.n * b.d - b.n * a.d; return c > 0n ? 1 : c < 0n ? -1 : 0; };
const rmin = (...a) => a.reduce((x, y) => rcmp(x, y) <= 0 ? x : y);
const rmax = (...a) => a.reduce((x, y) => rcmp(x, y) >= 0 ? x : y);
const rstr = a => a.d === 1n ? a.n.toString() : a.n + '/' + a.d;
const rIsInt = a => a.d === 1n;
const rFloor = a => { const q = a.n / a.d; return a.n < 0n && q * a.d !== a.n ? q - 1n : q; };
function rParse(s) {                       // "12", "-3/4", "1.25", "1e-3"
  s = String(s).trim().replace(/[−–]/g, '-');
  let m = s.match(/^([+-]?\d+)(?:\/(\d+))?$/); if (m) return R(BigInt(m[1]), m[2] ? BigInt(m[2]) : 1n);
  m = s.match(/^([+-]?)(\d*)\.?(\d*)(?:[eE]([+-]?\d+))?$/);
  if (!m || (m[2] + m[3]) === '') throw new SyntaxError('not a number: ' + s);
  let n = BigInt((m[2] || '0') + m[3]), d = 10n ** BigInt(m[3].length);
  const e = m[4] ? parseInt(m[4], 10) : 0;
  if (e > 0) n *= 10n ** BigInt(e); else if (e < 0) d *= 10n ** BigInt(-e);
  return R(m[1] === '-' ? -n : n, d);
}

/* ================= integer polynomials (BigInt, constant term first) ================= */
function zTrim(c) { let k = c.length; while (k && !c[k - 1]) k--; return k === c.length ? c : c.slice(0, k); }
const zDeg = c => c.length - 1;
const zLc = c => c[c.length - 1];
function zAdd(a, b) { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) o.push((a[i] || 0n) + (b[i] || 0n)); return zTrim(o); }
function zSub(a, b) { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) o.push((a[i] || 0n) - (b[i] || 0n)); return zTrim(o); }
function zMul(a, b) {
  if (!a.length || !b.length) return [];
  const o = new Array(a.length + b.length - 1).fill(0n);
  for (let i = 0; i < a.length; i++) { if (!a[i]) continue; for (let j = 0; j < b.length; j++) o[i + j] += a[i] * b[j]; }
  return zTrim(o);
}
const zScale = (a, c) => zTrim(a.map(v => v * c));
function zDeriv(a) { return zTrim(a.slice(1).map((v, i) => v * BigInt(i + 1))); }
function zContent(a) { let g = 0n; for (const v of a) { g = bgcd(g, v); if (g === 1n) break; } return g; }
function zPrim(a) {                        // primitive part with a positive leading coefficient
  a = zTrim(a); if (!a.length) return a;
  let g = zContent(a); if (zLc(a) < 0n) g = -g;
  return g === 1n ? a : a.map(v => v / g);
}
function zEvalR(c, r) {                    // c(r) as a rational
  let n = 0n; const N = BigInt(c.length - 1); let dp = 1n;
  for (let i = c.length - 1; i >= 0; i--) { n = n * r.n + c[i] * dp; dp *= r.d; }
  return R(n, r.d ** (N < 0n ? 0n : N));
}
function zSignAt(c, r) {                   // sign of c(r): the sign of d^deg * c(n/d)
  let s = 0n, dp = 1n;
  for (let i = c.length - 1; i >= 0; i--) { s = s * r.n + c[i] * dp; dp *= r.d; }
  return s > 0n ? 1 : s < 0n ? -1 : 0;
}
function zFromQ(q) {                       // rational coefficients -> primitive integer polynomial (positive multiple)
  let L = 1n; for (const v of q) L = L / bgcd(L, v.d) * v.d;
  return zPrim(zTrim(q.map(v => v.n * (L / v.d))));
}
/* positive multiple of the remainder of a by b: each step multiplies by |lc b| (so signs survive, for Sturm) */
function zPrem(a, b) {
  a = a.slice(); const db = b.length - 1, lb = b[db], ab = babs(lb), sb = lb < 0n ? -1n : 1n;
  while (a.length - 1 >= db && a.length) {
    const k = a.length - 1 - db, c = a[a.length - 1] * sb;
    for (let i = 0; i < a.length; i++) a[i] *= ab;
    for (let i = 0; i <= db; i++) a[k + i] -= c * b[i];
    a = zTrim(a);
    if (a.length > 8 && (a.length & 3) === 0) { const g = zContent(a); if (g > 1n) a = a.map(v => v / g); }
  }
  return a;
}
function zDivExact(a, b) {                 // a / b over Z, or null if b does not divide a
  a = a.slice(); const db = b.length - 1, lb = b[db]; if (a.length - 1 < db) return a.length ? null : [];
  const q = new Array(a.length - db).fill(0n);
  while (a.length && a.length - 1 >= db) {
    const k = a.length - 1 - db, c = a[a.length - 1];
    if (c % lb) return null;
    const f = c / lb; q[k] = f;
    for (let i = 0; i <= db; i++) a[k + i] -= f * b[i];
    a = zTrim(a);
  }
  return a.length ? null : zTrim(q);
}
function zGcd(a, b) {                      // primitive gcd, positive leading coefficient
  a = zPrim(a); b = zPrim(b);
  if (a.length < b.length) [a, b] = [b, a];
  while (b.length) { tick(); const r = zPrim(zPrem(a, b)); a = b; b = r; }
  return zPrim(a);
}
function zSquarefree(a) {                  // the squarefree part, primitive
  a = zPrim(a); if (a.length < 3) return a;
  const g = zGcd(a, zDeriv(a)); if (g.length < 2) return a;
  return zPrim(zDivExact(a, g));
}
function zShift(c, r) {                    // primitive multiple of c(x - r), r rational
  // c(x - p/q) * q^n = sum c_i (q x - p)^i q^(n - i)
  const n = c.length - 1; let out = []; let pw = [1n]; const lin = [-r.n, r.d];
  for (let i = 0; i <= n; i++) { out = zAdd(out, zScale(pw, c[i] * r.d ** BigInt(n - i))); pw = zMul(pw, lin); }
  return zPrim(out);
}
function zScaleVar(c, r) {                 // primitive multiple of c(x / r), r rational, nonzero
  // c(x q/p) p^n = sum c_i q^i p^(n-i) x^i
  const n = c.length - 1;
  return zPrim(c.map((v, i) => v * r.d ** BigInt(i) * r.n ** BigInt(n - i)));
}
function zStr(c, v = 'x') {
  const t = [];
  for (let i = c.length - 1; i >= 0; i--) {
    const a = c[i]; if (!a) continue;
    const s = a < 0n ? '-' : '+', m = babs(a);
    const mon = i === 0 ? '' : i === 1 ? v : v + '^' + i;
    t.push(s + ' ' + (m === 1n && i ? '' : m.toString()) + (m === 1n || !i ? '' : '*') + mon);
  }
  if (!t.length) return '0';
  let s = t.join(' '); s = s[0] === '+' ? s.slice(2) : '-' + s.slice(2); return s;
}

/* resultant of two integer polynomials: Sylvester determinant, fraction-free (Bareiss), as in the Analyzer */
function zResultant(f, g) {
  f = zTrim(f); g = zTrim(g); const m = f.length - 1, k = g.length - 1;
  if (m < 0 || k < 0) return 0n; if (m === 0) return f[0] ** BigInt(k); if (k === 0) return g[0] ** BigInt(m);
  const N = m + k, M = [];
  for (let i = 0; i < k; i++) { const r = Array(N).fill(0n); for (let j = 0; j <= m; j++) r[i + j] = f[m - j]; M.push(r); }
  for (let i = 0; i < m; i++) { const r = Array(N).fill(0n); for (let j = 0; j <= k; j++) r[i + j] = g[k - j]; M.push(r); }
  let sign = 1n, prev = 1n;
  for (let p = 0; p < N - 1; p++) {
    if (!M[p][p]) { const s = M.findIndex((r, i) => i > p && r[p]); if (s < 0) return 0n; [M[p], M[s]] = [M[s], M[p]]; sign = -sign; }
    for (let i = p + 1; i < N; i++) { for (let j = p + 1; j < N; j++) M[i][j] = (M[i][j] * M[p][p] - M[i][p] * M[p][j]) / prev; M[i][p] = 0n; }
    prev = M[p][p];
  }
  return sign * M[N - 1][N - 1];
}
/* P(x) = Res_y(F(y), G_x(y)), a polynomial in x of degree <= D with integer coefficients, by evaluation at D + 1
   integers and exact interpolation. Gat(x) returns G_x(y) as an integer polynomial in y whose degree in y does
   not depend on x. */
function resultantInX(F, Gat, D) {
  const xs = [], ys = [];
  for (let j = 0; j <= D; j++) { tick(); const x = BigInt(j - (D >> 1)); xs.push(x); ys.push(R(zResultant(F, Gat(x)))); }
  // Newton divided differences, then expand
  const c = ys.slice();
  for (let j = 1; j <= D; j++) for (let i = D; i >= j; i--) c[i] = rdiv(rsub(c[i], c[i - 1]), R(xs[i] - xs[i - j]));
  let p = [c[D]];
  for (let i = D - 1; i >= 0; i--) {         // p = p * (x - xs[i]) + c[i]
    const q = new Array(p.length + 1).fill(R(0n));
    for (let k = 0; k < p.length; k++) { q[k + 1] = radd(q[k + 1], p[k]); q[k] = rsub(q[k], rmul(p[k], R(xs[i]))); }
    q[0] = radd(q[0], c[i]); p = q;
  }
  if (p.some(v => v.d !== 1n)) throw new Error('resultant interpolation is not integral');
  return zTrim(p.map(v => v.n));
}

/* ================= Sturm sequences ================= */
function sturmSeq(f) {
  const s = [f, zPrim(zDeriv(f))];
  while (s[s.length - 1].length > 1) {
    tick();
    const r = zPrem(s[s.length - 2], s[s.length - 1]);
    if (!r.length) break;
    const g = zContent(r); s.push(r.map(v => -v / g));   // -rem, divided by a positive constant
  }
  return s;
}
function sturmVar(seq, x) {
  let v = 0, last = 0;
  for (const p of seq) { const s = zSignAt(p, x); if (!s) continue; if (last && s !== last) v++; last = s; }
  return v;
}
const sturmCount = (seq, a, b) => sturmVar(seq, a) - sturmVar(seq, b);   // roots in (a, b], a and b not roots

/* ================= polynomials mod a small prime p (Number coefficients, p < 2^26) ================= */
function pTrim(a) { let k = a.length; while (k && !a[k - 1]) k--; return k === a.length ? a : a.slice(0, k); }
const md = (a, p) => { a %= p; return a < 0 ? a + p : a; };
const mulm = (a, b, p) => (a * b) % p;
function pInv(a, p) { let [r0, r1, s0, s1] = [md(a, p), p, 1, 0]; while (r1) { const q = Math.floor(r0 / r1); [r0, r1] = [r1, r0 - q * r1]; [s0, s1] = [s1, s0 - q * s1]; } return md(s0, p); }
function pFromZ(c, p) { const P = BigInt(p); return pTrim(c.map(v => Number(((v % P) + P) % P))); }
function pAdd(a, b, p) { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) o.push(((a[i] || 0) + (b[i] || 0)) % p); return pTrim(o); }
function pSub(a, b, p) { const o = []; for (let i = 0; i < Math.max(a.length, b.length); i++) o.push(md((a[i] || 0) - (b[i] || 0), p)); return pTrim(o); }
function pMul(a, b, p) {
  if (!a.length || !b.length) return [];
  const o = new Array(a.length + b.length - 1).fill(0);
  for (let i = 0; i < a.length; i++) { const x = a[i]; if (!x) continue; for (let j = 0; j < b.length; j++) o[i + j] = (o[i + j] + x * b[j]) % p; }
  return pTrim(o);
}
function pDivmod(a, b, p) {
  a = a.slice(); const db = b.length - 1, inv = pInv(b[db], p);
  if (a.length - 1 < db) return [[], pTrim(a)];
  const q = new Array(a.length - db).fill(0);
  for (let k = a.length - 1 - db; k >= 0; k--) {
    const c = mulm(a[k + db], inv, p); q[k] = c; if (!c) continue;
    for (let i = 0; i <= db; i++) a[k + i] = md(a[k + i] - c * b[i] % p, p);
  }
  return [pTrim(q), pTrim(a.slice(0, db))];
}
function pMonic(a, p) { if (!a.length) return a; const i = pInv(a[a.length - 1], p); return a.map(v => mulm(v, i, p)); }
function pGcd(a, b, p) { while (b.length) { const r = pDivmod(a, b, p)[1]; a = b; b = r; } return pMonic(a, p); }
function pXgcd(a, b, p) {                  // s, t with s a + t b = 1 (gcd 1), deg s < deg b, deg t < deg a
  let [r0, r1, s0, s1, t0, t1] = [a, b, [1], [], [], [1]];
  while (r1.length) {
    const [q, r] = pDivmod(r0, r1, p);
    [r0, r1] = [r1, r]; [s0, s1] = [s1, pSub(s0, pMul(q, s1, p), p)]; [t0, t1] = [t1, pSub(t0, pMul(q, t1, p), p)];
  }
  if (r0.length !== 1) throw new Error('not coprime mod p');
  const i = pInv(r0[0], p);
  return [s0.map(v => mulm(v, i, p)), t0.map(v => mulm(v, i, p))];
}
function pPowMod(b, e, m, p) {             // b^e mod m, e a BigInt
  let r = [1], x = pDivmod(b, m, p)[1];
  while (e > 0n) { if (e & 1n) r = pDivmod(pMul(r, x, p), m, p)[1]; e >>= 1n; if (e) x = pDivmod(pMul(x, x, p), m, p)[1]; tick(); }
  return r;
}
function ddf(f, p) {                        // f monic squarefree mod p -> [{ g, d }]: g = product of the degree-d factors
  const out = []; let g = f, h = [0, 1], d = 0;
  while (2 * (d + 1) <= g.length - 1) {
    d++; h = pPowMod(h, BigInt(p), g, p);
    const t = pGcd(pSub(h, [0, 1], p), g, p);
    if (t.length > 1) { out.push({ g: t, d }); g = pDivmod(g, t, p)[0]; h = pDivmod(h, g, p)[1]; }
  }
  if (g.length > 1) out.push({ g, d: g.length - 1 });
  return out;
}
function makeRng(seed) { let s = seed >>> 0 || 1; return () => { s ^= s << 13; s >>>= 0; s ^= s >>> 17; s ^= s << 5; s >>>= 0; return s; }; }
function edf(g, d, p, rng) {               // Cantor-Zassenhaus: g monic, a product of distinct degree-d irreducibles
  const n = g.length - 1; if (n === d) return [g];
  const e = (BigInt(p) ** BigInt(d) - 1n) / 2n;
  for (;;) {
    tick();
    const a = pTrim(Array.from({ length: n }, () => rng() % p)); if (a.length < 2) continue;
    const b = pSub(pPowMod(a, e, g, p), [1], p);
    const h = pGcd(b, g, p);
    if (h.length > 1 && h.length < g.length) return edf(h, d, p, rng).concat(edf(pDivmod(g, h, p)[0], d, p, rng));
  }
}
let PRIMES = null;
function primes() {
  if (PRIMES) return PRIMES;
  const N = 20000, s = new Uint8Array(N + 1); PRIMES = [];
  for (let i = 2; i <= N; i++) { if (s[i]) continue; if (i > 2) PRIMES.push(i); for (let j = i * i; j <= N; j += i) s[j] = 1; }
  return PRIMES;
}

/* ================= polynomials mod a big modulus M (BigInt) for Hensel lifting ================= */
const mr = (a, M) => { a %= M; return a < 0n ? a + M : a; };
function mPoly(a, M) { return zTrim(a.map(v => mr(v, M))); }
function mMul(a, b, M) { return mPoly(zMul(a, b), M); }
function mDivmodMonic(a, b, M) {           // b monic mod M
  a = mPoly(a, M); const db = b.length - 1;
  if (a.length - 1 < db) return [[], a];
  const q = new Array(a.length - db).fill(0n);
  for (let k = a.length - 1 - db; k >= 0; k--) {
    const c = mr(a[k + db], M); q[k] = c; if (!c) continue;
    for (let i = 0; i <= db; i++) a[k + i] = a[k + i] - c * b[i];
  }
  return [mPoly(q, M), mPoly(a.slice(0, db), M)];
}
function henselStep(f, g, h, s, t, m) {    // von zur Gathen and Gerhard, Algorithm 15.10: mod m -> mod m^2
  const M = m * m;
  const e = mPoly(zSub(f, zMul(g, h)), M);
  const [q, r] = mDivmodMonic(zMul(s, e), h, M);
  const g1 = mPoly(zAdd(zAdd(g, zMul(t, e)), zMul(q, g)), M);
  const h1 = mPoly(zAdd(h, r), M);
  const b = mPoly(zSub(zAdd(zMul(s, g1), zMul(t, h1)), [1n]), M);
  const [c, d] = mDivmodMonic(zMul(s, b), h1, M);
  const s1 = mPoly(zSub(s, d), M);
  const t1 = mPoly(zSub(zSub(t, zMul(t, b)), zMul(c, g1)), M);
  return [g1, h1, s1, t1];
}
function multiLift(F, facs, p, M) {        // F monic mod M with F = prod facs mod p (facs monic mod p) -> lifted factors mod M
  if (facs.length === 1) return [mPoly(F, M)];
  const k = facs.length >> 1;
  const g0 = facs.slice(0, k).reduce((a, b) => pMul(a, b, p)), h0 = facs.slice(k).reduce((a, b) => pMul(a, b, p));
  const [s0, t0] = pXgcd(g0, h0, p);
  const P = BigInt(p);
  let g = g0.map(BigInt), h = h0.map(BigInt), s = s0.map(BigInt), t = t0.map(BigInt), m = P;
  while (m < M) { checkTime(); [g, h, s, t] = henselStep(mPoly(F, m * m), g, h, s, t, m); m *= m; }
  return multiLift(mPoly(g, M), facs.slice(0, k), p, M).concat(multiLift(mPoly(h, M), facs.slice(k), p, M));
}

/* ================= factoring over Z ================= */
/* irreducible factors of a squarefree primitive integer polynomial f (positive leading coefficient) */
function factorSquarefree(f) {
  f = zPrim(f); const n = f.length - 1;
  if (n <= 1) return n === 1 ? [f] : [];
  if (f[0] === 0n) return [[0n, 1n]].concat(factorSquarefree(f.slice(1)));
  if (n > LIM.maxDegree) throw new LimitError('degree ' + n);
  const L = zLc(f);
  // test several good primes: fewest modular factors, and the possible factor degrees common to all of them
  let allowed = null, best = null;
  const P = primes(); let good = 0;
  for (let i = 0; i < P.length && good < 7; i++) {
    const p = P[i]; if (L % BigInt(p) === 0n) continue;
    const fp = pMonic(pFromZ(f, p), p);
    if (pGcd(fp, pFromZ(zDeriv(f), p), p).length > 1) continue;    // not squarefree mod p
    good++; tick();
    const D = ddf(fp, p);
    let cnt = 0; const degs = [];
    for (const { g, d } of D) { const k = (g.length - 1) / d; cnt += k; for (let j = 0; j < k; j++) degs.push(d); }
    if (cnt === 1) return [f];
    let ss = new Uint8Array(n + 1); ss[0] = 1;
    for (const d of degs) for (let s = n; s >= d; s--) if (ss[s - d]) ss[s] = 1;
    if (allowed) for (let s = 0; s <= n; s++) allowed[s] &= ss[s]; else allowed = ss;
    let any = false; for (let s = 1; s < n; s++) if (allowed[s]) { any = true; break; }
    if (!any) return [f];
    if (!best || cnt < best.cnt || (cnt === best.cnt && p > best.p)) best = { p, cnt, D, fp };
  }
  if (!best) throw new LimitError('no good prime');
  const { p, D, fp } = best, rng = makeRng(0x9e3779b9 ^ n);
  let facs = [];
  for (const { g, d } of D) facs = facs.concat(edf(g, d, p, rng));
  // lift to M = p^(2^j) > 2 B, B a bound for coefficients of L * (factor of f)
  let mx = 0n; for (const v of f) if (babs(v) > mx) mx = babs(v);
  const Bbits = bitlen(mx) + n + Math.ceil(Math.log2(n + 1) / 2) + bitlen(L) + 2;
  if (Bbits > LIM.maxBits) throw new LimitError('coefficients too large to factor');
  let M = BigInt(p); while (bitlen(M) <= Bbits) M *= M;
  const Fm = mPoly(f.map(v => v * binv(L, M)), M);
  const us = multiLift(Fm, facs, p, M);
  return recombine(f, us, M, allowed, 1n << BigInt(Bbits));
}
function divides(G, f, x) {               // quick test: G(x) | f(x) when G divides f
  const a = zEvalR(G, R(x)).n, b = zEvalR(f, R(x)).n;
  return a === 0n ? b === 0n : b % a === 0n;
}
function recombine(f, us, M, allowed, Bmax) {   // Bmax: no true factor (times L) has a coefficient above it
  const out = []; let rest = us.slice(), d = 1, L = zLc(f), trials = 0;
  const half = M / 2n, sym = v => { v = mr(v, M); return v > half ? v - M : v; };
  while (2 * d <= rest.length) {
    let found = null;
    const r = rest.length, idx = Array.from({ length: d }, (_, i) => i);
    const c0 = rest.map(u => u[0] || 0n), dg = rest.map(u => u.length - 1);
    const tryS = idx => {                    // [G, f / G] if the subset idx gives a true factor G
      let deg = 0; for (const i of idx) deg += dg[i];
      if (!allowed[deg]) return null;
      let c = L; for (const i of idx) c = mr(c * c0[i], M);
      c = sym(c);
      if (c === 0n || (L * f[0]) % c !== 0n) return null;
      let G = [L]; for (const i of idx) G = mMul(G, rest[i], M);
      G = zTrim(G.map(sym));
      if (G.some(v => babs(v) > Bmax)) return null;
      G = zPrim(G);
      if (!divides(G, f, 1n) || !divides(G, f, -1n) || !divides(G, f, 2n)) return null;
      const q = zDivExact(f, G);
      return q ? [G, q] : null;
    };
    for (;;) {
      if (++trials > LIM.maxSubsets) throw new LimitError('too many factor combinations');
      tick();
      const q = tryS(idx);
      if (q) { found = { G: q[0], q: q[1], idx: idx.slice() }; break; }
      let i = d - 1; while (i >= 0 && idx[i] === r - d + i) i--;
      if (i < 0) break;
      idx[i]++; for (let j = i + 1; j < d; j++) idx[j] = idx[j - 1] + 1;
    }
    if (found) {
      out.push(found.G); f = zPrim(found.q); L = zLc(f);
      rest = rest.filter((_, i) => !found.idx.includes(i));
    } else d++;
  }
  if (f.length > 1) out.push(f);
  return out;
}
/* factor any nonzero integer polynomial: { content, factors: [{ f, e }] }, f irreducible primitive, positive lc */
function factor(c) {
  c = zTrim(c.map(v => BigInt(v))); if (!c.length) throw new RangeError('factor: zero polynomial');
  let content = zContent(c); if (zLc(c) < 0n) content = -content;
  let a = c.map(v => v / content); const out = [];
  // Yun's squarefree decomposition over Z
  if (a.length > 1) {
    let a0 = zGcd(a, zDeriv(a)), b = zDivExact(a, a0) || a, cc = zDivExact(zDeriv(a), a0) || [], d = zSub(cc, zDeriv(b)), i = 1;
    while (b.length > 1) {
      const g = zGcd(b, d); b = zDivExact(b, g); cc = zDivExact(d, g); d = zSub(cc, zDeriv(b));
      if (g.length > 1) for (const h of factorSquarefree(g)) out.push({ f: h, e: i });
      i++;
    }
  }
  return { content, factors: out };
}

/* ================= exact interval arithmetic on rationals ================= */
function iAdd(a, b) { return [radd(a[0], b[0]), radd(a[1], b[1])]; }
function iMul(a, b) { const p = [rmul(a[0], b[0]), rmul(a[0], b[1]), rmul(a[1], b[0]), rmul(a[1], b[1])]; return [rmin(...p), rmax(...p)]; }
function iPow(a, k) {
  const [lo, hi] = a, l = rpow(lo, k), h = rpow(hi, k);
  if (k % 2 || rsign(lo) >= 0) return [l, h];
  if (rsign(hi) <= 0) return [h, l];
  return [R(0n), rmax(l, h)];
}
function rootDown(x, k, s) {               // a rational <= x^(1/k), within 2^-s
  if (rsign(x) < 0) return rneg(rootUp(rneg(x), k, s));
  const S = 1n << BigInt(k * s), N = x.n * S / x.d;
  return R(iroot(N, k), 1n << BigInt(s));
}
function rootUp(x, k, s) {
  if (rsign(x) < 0) return rneg(rootDown(rneg(x), k, s));
  const S = 1n << BigInt(k * s); let N = x.n * S; N = N / x.d + (N % x.d ? 1n : 0n);
  let r = iroot(N, k); if (r ** BigInt(k) < N) r++;
  return R(r, 1n << BigInt(s));
}
function iRoot(a, k, s) { const lo = k % 2 ? a[0] : rmax(a[0], R(0n)); return [rootDown(lo, k, s), rootUp(a[1], k, s)]; }

/* ================= real algebraic numbers ================= */
class AlgebraicReal {
  constructor(f, lo, hi) {                 // f irreducible, primitive, lc > 0; one root in (lo, hi), or lo = hi = root
    this.f = f; this.lo = lo; this.hi = hi; this._sturm = null;
    if (f.length === 2) { const r = R(-f[0], f[1]); this.lo = this.hi = r; }
  }
  get degree() { return this.f.length - 1; }
  isRational() { return this.f.length === 2; }
  rational() { if (!this.isRational()) throw new Error('not rational'); return this.lo; }
  isInteger() { return this.isRational() && this.lo.d === 1n; }
  isAlgebraicInteger() { return zLc(this.f) === 1n; }
  minimalPolynomial() { return this.f.slice(); }
  sturm() { return this._sturm || (this._sturm = sturmSeq(this.f)); }
  refine(bits) {                            // shrink the interval to width <= 2^-bits
    if (this.isRational()) return this;
    const w = R(1n, 1n << BigInt(bits)); const sl = zSignAt(this.f, this.lo);
    while (rcmp(rsub(this.hi, this.lo), w) > 0) {
      tick();
      const m = R(this.lo.n * this.hi.d + this.hi.n * this.lo.d, 2n * this.lo.d * this.hi.d);
      if (zSignAt(this.f, m) === sl) this.lo = m; else this.hi = m;
    }
    return this;
  }
  interval(bits) { if (bits != null) this.refine(bits); return [this.lo, this.hi]; }
  sign() {
    if (this.isRational()) return rsign(this.lo);
    let b = 4; while (rsign(this.lo) < 0 && rsign(this.hi) > 0) this.refine(b *= 2);
    return rsign(this.lo) >= 0 ? 1 : -1;
  }
  approx() { return parseFloat(this.toDecimal(18)); }
  toDecimal(digits = 20) {                  // the value rounded to this many decimals (the last digit may be off by one)
    const [lo, hi] = this.interval(Math.ceil(digits * 3.33) + 8);
    const mid = rmul(radd(lo, hi), R(1n, 2n)), S = 10n ** BigInt(digits);
    const neg = mid.n < 0n; let q = ((neg ? -mid.n : mid.n) * S * 2n / mid.d + 1n) / 2n;   // rounded
    let s = q.toString().padStart(digits + 1, '0'); s = s.slice(0, -digits) + '.' + s.slice(-digits);
    return (neg ? '-' : '') + s;
  }
  toString() { return this.isRational() ? rstr(this.lo) : 'root of ' + zStr(this.f) + ' in (' + rstr(this.lo) + ', ' + rstr(this.hi) + ')'; }

  neg() { return this.isRational() ? fromRational(rneg(this.lo)) : new AlgebraicReal(zPrim(this.f.map((v, i) => i % 2 ? -v : v)), rneg(this.hi), rneg(this.lo)); }
  inv() {
    if (this.isRational()) return fromRational(rdiv(R(1n), this.lo));
    this.sign(); let b = 8;                 // now 0 is not inside (lo, hi); keep it off the endpoints too
    while (!rsign(this.lo) || !rsign(this.hi)) this.refine(b *= 2);
    return new AlgebraicReal(zPrim(this.f.slice().reverse()), rdiv(R(1n), this.hi), rdiv(R(1n), this.lo));
  }
  add(b) {
    b = lift(b); const a = this;
    if (a.isRational() && b.isRational()) return fromRational(radd(a.lo, b.lo));
    if (b.isRational()) return new AlgebraicReal(zShift(a.f, b.lo), radd(a.lo, b.lo), radd(a.hi, b.lo));
    if (a.isRational()) return b.add(a);
    const na = a.neg(); if (samePoly(na, b) && sameRoot(na, b)) return fromRational(R(0n));   // b = -a
    const D = a.degree * b.degree; checkDegree(D);
    const g = b.f, m = g.length - 1;
    // Res_y(f(y), g(x - y)): g(x - y) as a polynomial in y
    const A = resultantInX(a.f, x => { let o = [], pw = [1n]; for (let i = 0; i <= m; i++) { o = zAdd(o, zScale(pw, g[i])); pw = zMul(pw, [x, -1n]); } return o; }, D);
    return select(A, bits => iAdd(a.interval(bits), b.interval(bits)));
  }
  sub(b) { return this.add(lift(b).neg()); }
  mul(b) {
    b = lift(b); const a = this;
    if (a.isRational() && b.isRational()) return fromRational(rmul(a.lo, b.lo));
    if (b.isRational()) {
      if (!b.lo.n) return fromRational(R(0n));
      const r = b.lo, x = rmul(a.lo, r), y = rmul(a.hi, r);
      return new AlgebraicReal(zScaleVar(a.f, r), rmin(x, y), rmax(x, y));
    }
    if (a.isRational()) return b.mul(a);
    const D = a.degree * b.degree; checkDegree(D);
    const g = b.f, m = g.length - 1;
    // Res_y(f(y), y^m g(x / y)) = sum g_i x^i y^(m - i)
    const A = resultantInX(a.f, x => zTrim(Array.from({ length: m + 1 }, (_, k) => g[m - k] * x ** BigInt(m - k))), D);
    return select(A, bits => iMul(a.interval(bits), b.interval(bits)));
  }
  div(b) { return this.mul(lift(b).inv()); }
  pow(k) {                                  // k an integer (Number or BigInt), or a rational { n, d } (real root, then power)
    if (typeof k === 'object') { const r = R(k.n, k.d); return this.root(Number(r.d)).pow(Number(r.n)); }
    k = Number(k);
    if (k < 0) return this.pow(-k).inv();
    if (k === 0) return fromRational(R(1n));
    if (k === 1) return this;
    if (this.isRational()) return fromRational(rpow(this.lo, k));
    const a = this, K = BigInt(k);
    // Res_y(f(y), x - y^k)
    const A = resultantInX(a.f, x => { const o = new Array(k + 1).fill(0n); o[0] = x; o[k] = -1n; return o; }, a.degree);
    return select(A, bits => iPow(a.interval(bits), k));
  }
  root(k) {                                 // the real k-th root (k odd: any sign; k even: x >= 0)
    k = Number(k); if (k < 1 || !Number.isInteger(k)) throw new RangeError('root: the order must be a whole number >= 1');
    if (k === 1) return this;
    const s = this.sign();
    if (s < 0 && k % 2 === 0) throw new RangeError('even root of a negative number');
    if (s === 0) return this;
    checkDegree(this.degree * k);
    const A = new Array(this.degree * k + 1).fill(0n); this.f.forEach((v, i) => { A[i * k] = v; });
    const a = this;
    return select(zTrim(A), bits => iRoot(a.interval(bits + 4), k, bits + 4));
  }
  cmp(b) {
    b = lift(b); const a = this;
    if (samePoly(a, b) && !a.isRational()) {    // same minimal polynomial: compare the isolating intervals
      if (sameRoot(a, b)) return 0;
      for (let bits = 8; ; bits *= 2) { a.refine(bits); b.refine(bits); if (rcmp(a.hi, b.lo) <= 0) return -1; if (rcmp(b.hi, a.lo) <= 0) return 1; }
    }
    return a.sub(b).sign();
  }
  equals(b) { return this.cmp(b) === 0; }
  /* x^n for n = 0..N: the integer x^n where it is one, else null. Exact: with the minimal polynomial f, x^n is an
     integer exactly when T^n mod f is a constant integer (and never, for n >= 1, if f is not monic). */
  integerPowers(N) {
    const out = [1n];
    if (this.isRational()) {
      const r = this.lo; for (let n = 1; n <= N; n++) out.push(r.d === 1n ? r.n ** BigInt(n) : null); return out;
    }
    if (zLc(this.f) !== 1n) { for (let n = 1; n <= N; n++) out.push(null); return out; }
    const f = this.f, d = f.length - 1; let r = new Array(d).fill(0n); r[0] = 1n;
    for (let n = 1; n <= N; n++) {
      tick();
      const top = r[d - 1]; for (let i = d - 1; i > 0; i--) r[i] = r[i - 1] - top * f[i]; r[0] = -top * f[0];
      let c = true; for (let i = 1; i < d; i++) if (r[i]) { c = false; break; }
      out.push(c ? r[0] : null);
    }
    return out;
  }
}
const samePoly = (a, b) => a.f.length === b.f.length && a.f.every((v, i) => v === b.f[i]);
function sameRoot(a, b) {                  // a, b roots of the same irreducible f of degree >= 2: equal?
  const lo = rmax(a.lo, b.lo), hi = rmin(a.hi, b.hi);
  return rcmp(lo, hi) < 0 && sturmCount(a.sturm(), lo, hi) > 0;
}
function checkDegree(D) { if (D > LIM.maxDegree) throw new LimitError('degree ' + D); checkTime(); }
function fromRational(r) { if (typeof r !== 'object') r = R(BigInt(r)); else r = R(r.n, r.d); return new AlgebraicReal([-r.n, r.d], r, r); }
function lift(x) { return x instanceof AlgebraicReal ? x : fromRational(typeof x === 'string' ? rParse(x) : x); }
/* ================= integer and rational roots, exactly and without factoring =================
   Take a small prime p that does not divide the leading coefficient and modulo which the squarefree part s stays
   squarefree. Every integer root of s reduces to a simple root mod p; each root mod p is lifted p-adically (Newton's
   iteration) to a modulus above 2|s(0)|, which is enough because a nonzero integer root divides s(0), and the lifted
   number is then tested in s. No floating point, no factoring, no degree limit. */
function zEvalInt(c, x) { let v = 0n; for (let i = c.length - 1; i >= 0; i--) v = v * x + c[i]; return v; }
function intRootsSquarefree(s) {           // s squarefree, s(0) != 0, degree >= 1: its integer roots
  if (s.length === 2) return s[0] % s[1] === 0n ? [-s[0] / s[1]] : [];
  const ds = zDeriv(s), lc = zLc(s), bound = 2n * babs(s[0]), out = [];
  let p = 2;
  for (;;) {                               // the first good prime
    p++; tick();
    let prime = true; for (let q = 2; q * q <= p; q++) if (p % q === 0) { prime = false; break; }
    if (!prime || lc % BigInt(p) === 0n) continue;
    if (pGcd(pFromZ(s, p), pFromZ(ds, p), p).length === 1) break;
  }
  const P = BigInt(p), sp = pFromZ(s, p);
  for (let x = 0; x < p; x++) {
    let v = 0; for (let i = sp.length - 1; i >= 0; i--) v = (v * x + sp[i]) % p;
    if (v) continue;
    let r = BigInt(x), m = P, inv = binv(zEvalInt(ds, r), P);
    while (m <= bound) {                   // r is a root mod m and inv = 1 / s'(r) mod m: double the precision
      tick();
      const m2 = m * m;
      r = (((r - zEvalInt(s, r) * inv) % m2) + m2) % m2;
      inv = (((inv * (2n - zEvalInt(ds, r) * inv)) % m2) + m2) % m2;
      m = m2;
    }
    if (2n * r > m) r -= m;
    if (zEvalInt(s, r) === 0n) out.push(r);
  }
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
/* the distinct integer roots of an integer polynomial, in increasing order */
function integerRoots(c) {
  c = zTrim(c); if (!c.length) throw new RangeError('integerRoots: the zero polynomial');
  let k = 0; while (c[k] === 0n) k++;
  const out = c.length - k > 1 ? intRootsSquarefree(zSquarefree(c.slice(k))) : [];
  if (k) out.push(0n);
  return out.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
}
/* the distinct rational roots of an integer polynomial, in increasing order: with L the leading coefficient of the
   squarefree part s of degree n, L^(n-1) s(y / L) is monic with integer coefficients, and its integer roots y give
   the rational roots y / L of s */
function rationalRoots(c) {
  c = zTrim(c); if (!c.length) throw new RangeError('rationalRoots: the zero polynomial');
  let k = 0; while (c[k] === 0n) k++;
  let out = [];
  if (c.length - k > 1) {
    const s = zSquarefree(c.slice(k)), n = s.length - 1, L = zLc(s);
    const h = s.map((v, i) => i === n ? 1n : v * L ** BigInt(n - 1 - i));
    out = intRootsSquarefree(h).map(y => R(y, L));
  }
  if (k) out.push(R(0n));
  return out.sort(rcmp);
}

/* the root of the integer polynomial A given by an enclosure that shrinks to it: factor A, then refine until exactly
   one factor has exactly one root in the enclosure */
function select(A, encl) {
  A = zPrim(A);
  let mx = 0; for (const v of A) { const b = bitlen(v); if (b > mx) mx = b; }
  if (mx > LIM.maxBits) throw new LimitError('coefficients too large');
  const facs = factorSquarefree(zSquarefree(A)).map(f => ({ f, seq: null }));
  for (let bits = 8; bits <= 1 << 15; bits *= 2) {
    checkTime();
    const [lo, hi] = encl(bits), cand = [];
    for (const F of facs) {
      if (F.f.length === 2) { const r = R(-F.f[0], F.f[1]); if (rcmp(lo, r) <= 0 && rcmp(r, hi) <= 0) cand.push({ F, n: 1 }); continue; }
      if (rcmp(lo, hi) === 0) continue;
      const n = sturmCount(F.seq || (F.seq = sturmSeq(F.f)), lo, hi);
      if (n) cand.push({ F, n });
    }
    if (cand.length === 1 && cand[0].n === 1) return new AlgebraicReal(cand[0].F.f, lo, hi);
    if (!cand.length) throw new Error('select: no factor has a root in the enclosure');
  }
  throw new LimitError('could not isolate the root');
}
/* all real roots of an integer polynomial, in increasing order (exact, with multiplicity ignored) */
function realRoots(c) {
  const out = [];
  for (const { f } of factor(c).factors) {
    if (f.length === 2) { out.push(new AlgebraicReal(f)); continue; }
    let mx = 0n; for (const v of f) if (babs(v) > mx) mx = babs(v);
    const B = R(mx / zLc(f) + 2n), seq = sturmSeq(f), stack = [[rneg(B), B]];
    while (stack.length) {
      const [a, b] = stack.pop(), n = sturmCount(seq, a, b);
      if (n === 1) out.push(new AlgebraicReal(f, a, b));
      else if (n > 1) { const m = rmul(radd(a, b), R(1n, 2n)); stack.push([a, m], [m, b]); }
    }
  }
  return sortDistinct(out);
}
function sortDistinct(xs) {               // sort distinct algebraic numbers: refine until the intervals are disjoint
  for (let bits = 4; ; bits *= 2) {
    xs.sort((a, b) => rcmp(a.lo, b.lo));
    let clash = false;
    for (let i = 1; i < xs.length; i++) if (rcmp(xs[i - 1].hi, xs[i].lo) >= 0) { clash = true; xs[i - 1].refine(bits); xs[i].refine(bits); }
    if (!clash) return xs;
    checkTime();
  }
}
/* cos(r pi) for a rational r, exactly: a root of T_q(x) - (-1)^p (r = p/q), whose real roots are cos(j pi / q) with
   0 <= j <= q, j = p mod 2, in decreasing order of j */
function cosPi(r) {
  r = typeof r === 'object' ? R(r.n, r.d) : rParse(String(r));
  r = rsub(r, R(2n * rFloor(rdiv(r, R(2n))))); if (rcmp(r, R(1n)) > 0) r = rsub(R(2n), r);   // now 0 <= r <= 1
  const p = r.n, q = r.d; checkDegree(Number(q));
  let t0 = [1n], t1 = [0n, 1n];
  for (let k = 1n; k < q; k++) [t0, t1] = [t1, zSub(zMul([0n, 2n], t1), t0)];
  const A = zSub(t1, [p % 2n ? -1n : 1n]);
  const js = []; for (let j = q; j >= 0n; j--) if ((j - p) % 2n === 0n) js.push(j);
  return realRoots(A)[js.indexOf(p)];
}
const sinPi = r => cosPi(rsub(R(1n, 2n), typeof r === 'object' ? R(r.n, r.d) : rParse(String(r))));

function fromPolynomial(c, lo, hi) {      // the unique real root of c in the closed interval [lo, hi]
  const a = lift(lo), b = lift(hi);
  const rs = realRoots(c).filter(r => r.cmp(a) >= 0 && r.cmp(b) <= 0);
  if (rs.length !== 1) throw new RangeError('fromPolynomial: ' + rs.length + ' roots in the interval');
  return rs[0];
}

/* ================= a small expression language =================
   numbers (12, 1.5, 3/4 via /), + - * / ^ (rational exponents give real roots), parentheses,
   sqrt(x), cbrt(x), root(k, x) (real k-th root), abs(x), phi. */
function parse(src) {
  let i = 0; const s = String(src).replace(/[−–]/g, '-').replace(/×/g, '*').replace(/÷/g, '/').replace(/√/g, 'sqrt');
  const ws = () => { while (i < s.length && /\s/.test(s[i])) i++; };
  const peek = () => { ws(); return s[i]; };
  const need = c => { if (peek() !== c) throw new SyntaxError(`expected '${c}' at ${i}`); i++; };
  function expr() { let v = term(); for (;;) { const c = peek(); if (c === '+') { i++; v = v.add(term()); } else if (c === '-') { i++; v = v.sub(term()); } else return v; } }
  function term() { let v = unary(); for (;;) { const c = peek(); if (c === '*') { i++; v = v.mul(unary()); } else if (c === '/') { i++; v = v.div(unary()); } else return v; } }
  function unary() { const c = peek(); if (c === '-') { i++; return unary().neg(); } if (c === '+') { i++; return unary(); } return power(); }
  function power() {
    const b = primary(); if (peek() !== '^') return b; i++;
    const e = unary(); if (!e.isRational()) throw new RangeError('exponent must be rational');
    const r = e.rational(); if (r.d > 1000n || babs(r.n) > 100000n) throw new LimitError('exponent too large');
    return b.root(Number(r.d)).pow(Number(r.n));
  }
  function primary() {
    const c = peek(); if (c === undefined) throw new SyntaxError('unexpected end');
    if (c === '(') { i++; const v = expr(); need(')'); return v; }
    if (/[0-9.]/.test(c)) { const m = s.slice(i).match(/^(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/); i += m[0].length; return fromRational(rParse(m[0])); }
    const m = s.slice(i).match(/^[a-zA-Z]+/); if (!m) throw new SyntaxError(`unexpected '${c}'`);
    i += m[0].length; const name = m[0].toLowerCase();
    if (name === 'phi') return PHI();
    need('(');
    if (name === 'root') { const k = expr(); need(','); const x = expr(); need(')'); if (!k.isInteger()) throw new RangeError('root order must be whole'); return x.root(Number(k.rational().n)); }
    const x = expr(); need(')');
    if (name === 'sqrt') return x.root(2);
    if (name === 'cbrt') return x.root(3);
    if (name === 'abs') return x.sign() < 0 ? x.neg() : x;
    throw new SyntaxError('unknown function ' + name);
  }
  const v = expr(); if (peek() !== undefined) throw new SyntaxError(`unexpected '${s.slice(i)}'`);
  return v;
}
const PHI = () => new AlgebraicReal([-1n, -1n, 1n], R(1n), R(2n));

return {
  VERSION, LimitError, withLimits, DEFAULTS,
  // rationals
  R, radd, rsub, rmul, rdiv, rneg, rpow, rsign, rcmp, rstr, rIsInt, rFloor, rParse,
  // integer polynomials
  zTrim, zAdd, zSub, zMul, zDeriv, zPrim, zContent, zGcd, zSquarefree, zDivExact, zEvalR, zSignAt, zResultant, zFromQ, zStr,
  sturmSeq, sturmCount, factor, factorSquarefree, realRoots, integerRoots, rationalRoots,
  // algebraic numbers
  AlgebraicReal, fromRational, fromPolynomial, lift, parse, phi: PHI, cosPi, sinPi,
  sqrt: x => lift(x).root(2), cbrt: x => lift(x).root(3),
};
});
