/* Fusible-number engine. Exact arithmetic (BigInt rationals).
   The digit test is a port of python/FusibleDigits.py from
   github.com/alonamit1729/fusible-numbers (Amit and GPT-6.3 Astra, "On Fusible Numbers").
   Every long computation is charged to a budget and stops with a LimitError. */
(function (root) {
'use strict';

/* ---------- rationals ---------- */
function gcd(a, b) { if (a < 0n) a = -a; if (b < 0n) b = -b; while (b) { const t = a % b; a = b; b = t; } return a; }
function Q(n, d) {
  n = BigInt(n); d = d === undefined ? 1n : BigInt(d);
  if (d === 0n) throw new Error('division by zero');
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d); if (g > 1n) { n /= g; d /= g; }
  return { n, d };
}
const ZEROQ = Q(0), ONE = Q(1), HALF = Q(1, 2);
const add = (a, b) => Q(a.n * b.d + b.n * a.d, a.d * b.d);
const sub = (a, b) => Q(a.n * b.d - b.n * a.d, a.d * b.d);
const mul = (a, b) => Q(a.n * b.n, a.d * b.d);
const div = (a, b) => Q(a.n * b.d, a.d * b.n);
const cmp = (a, b) => { const x = a.n * b.d - b.n * a.d; return x < 0n ? -1 : x > 0n ? 1 : 0; };
const eq = (a, b) => a.n === b.n && a.d === b.d;
const key = a => a.d === 1n ? a.n.toString() : a.n + '/' + a.d;
const floorQ = a => { let q = a.n / a.d; if (a.n < 0n && q * a.d !== a.n) q -= 1n; return q; };
function bitLen(x) { if (x < 0n) x = -x; return x === 0n ? 0 : x.toString(2).length; }
const isPow2 = d => d > 0n && (d & (d - 1n)) === 0n;
const isDyadic = a => isPow2(a.d);
const expo = a => bitLen(a.d) - 1;                 /* nu(a) for dyadic a: reduced denominator is 2^nu */
const pow2 = e => e >= 0 ? Q(1n << BigInt(e), 1n) : Q(1n, 1n << BigInt(-e));
const fuse = (a, b) => div(add(add(a, b), ONE), Q(2));
const legal = (a, b) => { const d = sub(a, b); return cmp(d, ONE) < 0 && cmp(d, Q(-1)) > 0; };
/* rounding to the grid 2^-j (j a Number or a BigInt).  A number already on the grid is returned as is,
   so no power 2^j is ever built for it: j can then be arbitrarily large. */
const onGrid = (a, j) => isPow2(a.d) && BigInt(expo(a)) <= BigInt(j);
function floorGrid(a, j) { if (onGrid(a, j)) return a; j = Number(j); return Q(floorQ(mul(a, pow2(j))), 1n << BigInt(j)); }
function ceilGrid(a, j) { if (onGrid(a, j)) return a; j = Number(j); return add(floorGrid(a, j), pow2(-j)); }
/* least e with 2^e >= t, for rational t > 0 */
function ceilLog2(t) {
  let e = bitLen(t.n) - bitLen(t.d);
  while (cmp(pow2(e), t) < 0) e++;
  while (cmp(pow2(e - 1), t) >= 0) e--;
  return e;
}

/* ---------- budgets ---------- */
class LimitError extends Error {
  constructor(kind, info) { super('limit: ' + kind); this.name = 'LimitError'; this.kind = kind; this.info = info || {}; }
}
const DEFAULTS = { maxBits: 4096, maxRecords: 4e6, maxMs: 4000, maxInt: 4096 };
function makeBudget(opts) {
  const b = Object.assign({}, DEFAULTS, opts || {});
  b.records = 0; b.t0 = Date.now(); b.tick = 0;
  return b;
}
function charge(b) {
  if (++b.records > b.maxRecords) throw new LimitError('work', { records: b.records });
  if ((++b.tick & 1023) === 0 && Date.now() - b.t0 > b.maxMs) throw new LimitError('time', { ms: b.maxMs });
}

/* ---------- the digit test (records) ---------- */
function Rec(top, last, parent, state, shift) { this.top = top; this.last = last; this.parent = parent; this.state = state; this.shift = shift; }
const ZERO = new Rec(0, 0, null, null, 0);
const INTS = [ZERO];
function integers(n, b) {
  if (n > b.maxInt + 1) throw new LimitError('integer', { n });
  while (INTS.length <= n) INTS.push(new Rec(INTS.length, 0, null, INTS[INTS.length - 1], 0));
  return INTS[n];
}
/* Subtract 2^-j by appending one bit. Returns null on rejection. */
function append(a, j, b) {
  const pending = [];
  let out;
  for (;;) {
    let s = a.state;
    if (s === null) return null;
    if (s === ZERO) { charge(b); out = new Rec(a.top, j, a, null, a.shift); break; }
    const bb = j - a.shift;
    if (s.state !== null) {                    /* limit */
      pending.push(a, j, a.shift);
      a = s; j = bb;
    } else {                                   /* isolated: carry */
      pending.push(a, j, a.shift + 1);
      let h = s.last;
      while (h && s.last === h) { s = s.parent; h -= 1; charge(b); }
      if (h === 0) { out = s.state; break; }
      a = s; j = h;
    }
  }
  for (let i = pending.length - 3; i >= 0; i -= 3) { charge(b); out = new Rec(pending[i], pending[i + 1], pending[i], out, pending[i + 2]); }
  return out;
}

/* Least fusible >= r for dyadic r >= 0.  Polynomial time. */
function weakDyadic(r, b) {
  b = b || makeBudget();
  if (r.n <= 0n) return ZEROQ;
  const k = expo(r), n = floorQ(r);
  if (r.d === 1n || n >= BigInt(k)) return r;
  if (k > b.maxBits) throw new LimitError('input-bits', { bits: k });   /* the input is too long: this says nothing about the answer */
  const nn = Number(n);
  let a = integers(nn + 1, b);
  const rem = (n + 1n) * r.d - r.n;            /* deficit numerator on the grid 2^-k */
  const s = rem.toString(2).padStart(k, '0');
  for (let j = 1; j <= k; j++) {
    if (s[j - 1] !== '1') continue;
    const c = append(a, j, b);
    if (c === null) {                          /* keep only the bits before position j */
      const pre = BigInt('0b0' + s.slice(0, j - 1)) << BigInt(k - j + 1);
      return Q((n + 1n) * r.d - pre, r.d);
    }
    a = c;
  }
  return r;
}
function isFusible(r, b) {
  if (r.n < 0n || !isDyadic(r)) return false;
  return eq(weakDyadic(r, b), r);
}
/* Least fusible >= r, or > r if strict.  The output can be enormous: bounded by b.maxBits.
   On overflow throws LimitError('bits') with info.bits = j, meaning: the answer y satisfies r < y < r + 2^-j.
   Only this scan throws kind 'bits'.  Every other kind ('input-bits', 'integer', 'work', 'time') proves nothing about y. */
function ceiling(r, strict, b) {
  b = b || makeBudget();
  if (r.n < 0n) return ZEROQ;
  if (!strict && isFusible(r, b)) return r;
  const n = floorQ(r);
  if (n > BigInt(b.maxInt)) throw new LimitError('integer', { n: n.toString() });
  let a = integers(Number(n) + 1, b);
  let num = (n + 1n) * r.d - r.n; const den = r.d;
  const dy = isPow2(den);
  const bits = [];
  for (let j = 1; ; j++) {
    if (j > b.maxBits) throw new LimitError('bits', { bits: j - 1 });
    let bit;
    if (dy && num === den) bit = 1;            /* the tail .1111... of a dyadic deficit */
    else { num *= 2n; bit = num > den ? 1 : 0; if (bit) num -= den; }
    if (bit) {
      bits.push(j);
      a = append(a, j, b);
      if (a.state === null) {
        let pref = 0n;
        for (const p of bits) pref |= 1n << BigInt(j - p);
        return sub(Q(n + 1n), Q(pref, 1n << BigInt(j)));
      }
    }
  }
}
const weakSucc = (r, b) => ceiling(r, false, b);
const strictSucc = (r, b) => ceiling(r, true, b);

/* L(t) = 2^-e(t) for a nonzero dyadic: the weight of its last bit (can exceed 1 at integers) */
function lastWeight(t) {
  if (t.n === 0n) throw new Error('lastWeight(0) is not defined');
  if (t.d !== 1n) return Q(1n, t.d);
  let e = 0; let n = t.n < 0n ? -t.n : t.n; while ((n & 1n) === 0n) { n >>= 1n; e++; }
  return pow2(e);
}
/* For fusible a > 0: is it a limit (approached from below by fusible numbers)? */
function isLimit(a, b) {
  if (a.n === 0n) return false;
  if (a.d === 1n) return true;
  return isFusible(sub(a, Q(1n, 2n * a.d)), b);
}
/* Largest fusible <= y (y >= 0 dyadic), together with its outgoing gap m.
   If the gap needs more than the budget's bits, m is null and gapBits = j with m < 2^-j. */
function floorWithGap(y, b) {
  const c = weakDyadic(y, b);
  if (!eq(c, y)) { const m = Q(1n, c.d); return { x: sub(c, m), m }; }
  try { const s = strictSucc(y, b); return { x: y, m: sub(s, y) }; }
  catch (e) { if (e instanceof LimitError && e.kind === 'bits') return { x: y, m: null, gapBits: e.info.bits }; throw e; }
}
/* h_max(z) for fusible z: m(z) = 2^(-hmax-1).  Returns {h} or {atLeast} */
function maxHeight(z, b) {
  try { const s = strictSucc(z, b); return { h: expo(sub(s, z)) - 1 }; }
  catch (e) { if (e instanceof LimitError && e.kind === 'bits') return { atLeast: e.info.bits }; throw e; }
}
/* h_0(z) = max(nu(z), ceil(2z)), as a BigInt: ceil(2z) is not bounded by anything a Number holds exactly */
function minHeight(z) {
  const c = mul(z, Q(2)); let t = floorQ(c); if (t * c.d !== c.n) t += 1n;
  const nu = BigInt(expo(z));
  return nu > t ? nu : t;
}

/* ---------- splits ---------- */
/* The prescribed (meek) split r = C ~ A of a fusible r > 0 (Section 5 of the paper).
   Returns {C, A, x, m, n} or, when m(x) is beyond the budget, {symbolic:true, x, gapBits}. */
function meekSplit(r, b) {
  b = b || makeBudget();
  if (cmp(r, ONE) < 0) return { C: ZEROQ, A: sub(mul(r, Q(2)), ONE), below1: true };
  const f = floorWithGap(sub(r, ONE), b);
  if (f.m === null) return { symbolic: true, x: f.x, gapBits: f.gapBits };
  const x = f.x, m = f.m, U = add(x, ONE);
  const t = sub(add(U, m), r);
  const e = ceilLog2(t), w = pow2(e);
  const C = sub(add(x, mul(m, Q(2))), w);
  const A = sub(sub(mul(r, Q(2)), ONE), C);
  return { C, A, x, m, w, n: 1 - e - expo(m) };
}
/* A split z = a ~ b into fusible numbers that both have trees of height <= h-1,
   for fusible z > 0 with h >= minHeight(z) (proof of Theorem 1.4).  h is a BigInt or a safe integer Number. */
function shortSplit(z, h, b) {
  b = b || makeBudget();
  if (typeof h === 'number' && !Number.isSafeInteger(h)) throw new RangeError('shortSplit: the height must be a BigInt or a safe integer');
  h = BigInt(h);
  const J = h - 1n;
  if (cmp(z, Q(J, 2n)) > 0) {                    /* top band; when y is on the grid 2^-J both children are y */
    const y = sub(z, HALF);
    return { a: floorGrid(y, J), b: ceilGrid(y, J), top: true };
  }
  /* The gap is needed to h+2 bits only.  The search runs on the caller's budget (work and clock shared),
     and stops rather than go beyond the caller's bit limit. */
  if (h + 2n > BigInt(b.maxBits)) throw new LimitError('input-bits', { bits: h.toString() });
  const hn = Number(h), keep = b.maxBits;
  let s;
  b.maxBits = Math.max(hn + 2, 8) < keep ? Math.max(hn + 2, 8) : keep;
  try { s = meekSplit(z, b); } finally { b.maxBits = keep; }
  let a;
  if (s.symbolic) {                              /* m(x) < 2^-gapBits; the substitution below needs m(x) < 2^-h */
    if (s.gapBits < hn) throw new LimitError('input-bits', { bits: h.toString() });
    a = add(floorGrid(s.x, J), pow2(1 - hn));
  } else a = ceilGrid(s.C, J);
  return { a, b: sub(sub(mul(z, Q(2)), ONE), a) };
}

/* ---------- trace of Definition 3.1, for the visualization ---------- */
/* Reads the deficit N+1-r bit by bit.  bitsOf: array of positions (1-based) of the set bits to read.
   Returns rows {pos, state, limit, move, next, scale} and the outcome. */
function trace(n, positions, b, maxSteps) {
  b = b || makeBudget();
  const rows = []; let a = Q(BigInt(n)); let shift = 0; let exhausted = false;
  for (let i = 0; i < positions.length; i++) {
    const j = positions[i];
    if (exhausted) return { rows, rejectedAt: i };
    if (rows.length >= maxSteps) return { rows, cut: true };
    const seen = j - shift;                      /* the bit as the pointer sees it: 2^-seen */
    if (a.n === 0n) {
      rows.push({ pos: j, seen, state: a, kind: 'zero', next: null });
      exhausted = true; continue;
    }
    const lim = isLimit(a, b);
    let next;
    if (lim) next = sub(a, pow2(-seen));
    else { next = sub(a, lastWeight(a)); shift += 1; }
    rows.push({ pos: j, seen, state: a, kind: lim ? 'limit' : 'isolated', next });
    a = next;
  }
  return { rows, accepted: true, exhausted, final: exhausted ? null : a };
}
/* positions of the set bits of the deficit n+1-r, first `count` of them (nonterminating expansion if strict) */
function deficitBits(r, strict, count) {
  if (!strict && r.d === 1n) return [];          /* an integer's terminating deficit is 1: no fractional digits */
  const n = floorQ(r); let num = (n + 1n) * r.d - r.n; const den = r.d; const out = [];
  const dy = isPow2(den);
  for (let j = 1; out.length < count; j++) {
    let bit;
    if (strict) { if (dy && num === den) bit = 1; else { num *= 2n; bit = num > den ? 1 : 0; if (bit) num -= den; } }
    else { if (num === 0n) break; num *= 2n; bit = num >= den ? 1 : 0; if (bit) num -= den; }
    if (bit) out.push(j);
  }
  return out;
}

/* ---------- parsing ---------- */
function parse(src, maxBits) {
  maxBits = maxBits || 20000;
  const s = src.replace(/\s+/g, '').replace(/[−–]/g, '-').replace(/[×·]/g, '*').replace(/÷/g, '/');
  if (!s) throw new Error('empty');
  if (s.length > 4000) throw new Error('The input is too long.');
  let i = 0;
  const check = q => { if (bitLen(q.n) + bitLen(q.d) > maxBits) throw new Error('That number is too large for this page (more than ' + maxBits + ' bits).'); return q; };
  function expr() { let v = term(); while (s[i] === '+' || s[i] === '-') { const op = s[i++]; const t = term(); v = check(op === '+' ? add(v, t) : sub(v, t)); } return v; }
  function term() { let v = unary(); while (s[i] === '*' || s[i] === '/') { const op = s[i++]; const t = unary(); if (op === '/' && t.n === 0n) throw new Error('Division by zero.'); v = check(op === '*' ? mul(v, t) : div(v, t)); } return v; }
  function unary() { if (s[i] === '-') { i++; const v = unary(); return Q(-v.n, v.d); } if (s[i] === '+') { i++; return unary(); } return power(); }
  function power() {
    const base = primary();
    if (s[i] !== '^') return base;
    i++;
    let neg = false; if (s[i] === '-') { neg = true; i++; }
    let par = false; if (s[i] === '(') { par = true; i++; if (s[i] === '-') { neg = !neg; i++; } }
    const m = /^\d+/.exec(s.slice(i)); if (!m) throw new Error('An exponent must be an integer.');
    i += m[0].length; if (par) { if (s[i] !== ')') throw new Error('Missing ")".'); i++; }
    const e = Number(m[0]);
    if (e > maxBits) throw new Error('That exponent is too large for this page.');
    if (e * Math.max(bitLen(base.n), bitLen(base.d)) > maxBits) throw new Error('That number is too large for this page (more than ' + maxBits + ' bits).');
    let v = Q(base.n ** BigInt(e), base.d ** BigInt(e));
    if (neg) { if (v.n === 0n) throw new Error('Division by zero.'); v = Q(v.d, v.n); }
    return check(v);
  }
  function primary() {
    if (s[i] === '(') { i++; const v = expr(); if (s[i] !== ')') throw new Error('Missing ")".'); i++; return v; }
    const m = /^(\d+)(?:\.(\d+))?|^\.(\d+)/.exec(s.slice(i));
    if (!m) throw new Error(i >= s.length ? 'The expression ends too early.' : 'Unexpected "' + s[i] + '".');
    i += m[0].length;
    const ip = m[1] || '0', fp = m[2] || m[3] || '';
    return check(Q(BigInt(ip + fp), 10n ** BigInt(fp.length)));
  }
  const v = expr();
  if (i < s.length) throw new Error('Unexpected "' + s[i] + '".');
  return v;
}

const api = { Q, add, sub, mul, div, cmp, eq, key, floorQ, bitLen, isPow2, isDyadic, expo, pow2, fuse, legal,
  floorGrid, ceilGrid, ceilLog2, LimitError, makeBudget, DEFAULTS, weakDyadic, isFusible, ceiling, weakSucc, strictSucc,
  lastWeight, isLimit, floorWithGap, maxHeight, minHeight, meekSplit, shortSplit, trace, deficitBits, parse,
  ZEROQ, ONE, HALF };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Fus = api;
})(typeof self !== 'undefined' ? self : this);
