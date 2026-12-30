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

/* ---------- all trees of a fusible number ---------- */
/* Trees are counted up to swapping the two children of a node (left and right do not matter).
   A tree is then the same thing as its shape: the values are forced from the leaves up. */
function isqrt(n) { if (n < 2n) return n; let x = 1n << BigInt((bitLen(n) + 1) >> 1); for (;;) { const y = (x + n / x) >> 1n; if (y >= x) return x; x = y; } }
/* largest fusible number <= y, for dyadic y >= 0 */
function floorFus(y, b) { const c = weakDyadic(y, b); return eq(c, y) ? y : sub(c, Q(1n, c.d)); }
/* All ways to write a fusible x > 0 as a ~ b with a <= b fusible.  Finite: b runs down a well-ordered set.
   Every child has a tree of height < h_max(x), so it lies on the grid 2^-(h_max(x)-1); that is the step used after a hit. */
function allSplits(x, b) {
  b = b || makeBudget();
  const s = sub(mul(x, Q(2)), ONE);
  if (cmp(x, ONE) < 0) return [[ZEROQ, s]];
  const mh = maxHeight(x, b);
  if (mh.h === undefined) throw new LimitError('bits', { bits: mh.atLeast });
  const step = pow2(1 - mh.h), half = div(s, Q(2)), out = [];
  let alpha = add(sub(x, ONE), step);
  for (;;) {
    charge(b);
    if (cmp(alpha, half) > 0) break;
    const a = weakDyadic(alpha, b);
    if (cmp(a, half) > 0) break;
    const bs = sub(s, a), bf = floorFus(bs, b);
    if (eq(bf, bs)) { out.push([a, bs]); alpha = add(a, step); }
    else alpha = sub(s, bf);
  }
  return out;
}
/* The space of all trees of x.  For every number v that occurs in some tree it holds the splits of v and
   le[i] = the number of trees of v of height <= lo + i.  Trees of a given height are then produced by index. */
function TreeSpace(x, b, opts) {
  opts = opts || {};
  this.b = b = b || makeBudget();
  this.nodes = new Map(); this.memo = new Map(); this.special = { meek: new Map(), short: new Map() };
  const maxNodes = opts.maxNodes || 300000, self = this;
  const get = v => {
    const k = key(v); let n = self.nodes.get(k);
    if (!n) {
      if (self.nodes.size >= maxNodes) throw new LimitError('work', { records: self.nodes.size });
      n = { v, key: k, pairs: null, todo: 0, lo: 0, le: null }; self.nodes.set(k, n);
      if (v.n === 0n) { n.pairs = []; n.le = [1n]; }
      if (opts.onProgress && (self.nodes.size & 255) === 0) opts.onProgress(self.nodes.size);
    }
    return n;
  };
  this.root = get(x);
  const stack = this.root.le ? [] : [this.root];
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (!top.pairs) top.pairs = allSplits(top.v, b).map(p => [get(p[0]), get(p[1])]);
    let pushed = false;
    while (top.todo < 2 * top.pairs.length) {
      const c = top.pairs[top.todo >> 1][top.todo & 1]; top.todo++;
      if (!c.le) { stack.push(c); pushed = true; break; }
    }
    if (pushed) continue;
    let lo = Infinity, hi = 0;
    for (const [a, c] of top.pairs) {
      lo = Math.min(lo, 1 + Math.max(a.lo, c.lo));
      hi = Math.max(hi, 1 + Math.max(a.lo + a.le.length - 1, c.lo + c.le.length - 1));
    }
    top.lo = lo; top.le = [];
    for (let h = lo; h <= hi; h++) {
      let t = 0n; charge(b);
      for (const p of top.pairs) t += W(p, h - 1);
      top.le.push(t);
    }
    stack.pop();
  }
  this.total = this.root.le[this.root.le.length - 1];
}
/* number of trees of n of height <= k */
function LE(n, k) { return k < n.lo ? 0n : k >= n.lo + n.le.length - 1 ? n.le[n.le.length - 1] : n.le[k - n.lo]; }
/* number of unordered pairs of trees (one of p[0], one of p[1]), both of height <= k */
function W(p, k) { const A = LE(p[0], k); return p[0] === p[1] ? A * (A + 1n) / 2n : A * LE(p[1], k); }
TreeSpace.prototype.heights = function () {
  const r = this.root, out = [];
  for (let i = 0; i < r.le.length; i++) out.push({ h: r.lo + i, n: r.le[i] - (i ? r.le[i - 1] : 0n) });
  return out;
};
/* the tree number i (from 0) among the trees of node n of height exactly h */
TreeSpace.prototype.tree = function (n, h, i) {
  if (n.v.n === 0n) return this.leaf || (this.leaf = { v: n.v, key: '0', h: 0, kids: null, size: 0n, meek: true, short: true });
  const mk = n.key + '|' + h + '|' + i; let t = this.memo.get(mk); if (t) return t;
  const k = h - 1; let p = null;
  for (const q of n.pairs) { const c = W(q, k) - W(q, k - 1); if (i < c) { p = q; break; } i -= c; }
  if (!p) throw new RangeError('no such tree');
  const a = p[0], c = p[1], Alt = LE(a, k - 1), Aeq = LE(a, k) - Alt;
  let t1, t2;
  if (a === c) {                               /* t1 <= t2 in the order (height, index); t2 has height k */
    const B = 2n * Alt + 1n; let j = (isqrt(B * B + 8n * i) - B) / 2n;
    const upto = jj => jj * Alt + jj * (jj + 1n) / 2n;
    while (upto(j + 1n) <= i) j++;
    while (upto(j) > i) j--;
    t2 = this.tree(a, k, j); t1 = this.treeLE(a, i - upto(j));
  } else {
    const Ble = LE(c, k), Beq = Ble - LE(c, k - 1);
    if (i < Aeq * Ble) { t1 = this.tree(a, k, i / Ble); t2 = this.treeLE(c, i % Ble); }
    else { i -= Aeq * Ble; t1 = this.treeLE(a, i / Beq); t2 = this.tree(c, k, i % Beq); }
  }
  t = { v: n.v, key: n.key, h, kids: [t1, t2], size: 1n + t1.size + t2.size };
  t.meek = t1.meek && t2.meek && this.isSplit(n, 'meek', t1, t2);
  t.short = t1.short && t2.short && this.isSplit(n, 'short', t1, t2);
  if (this.memo.size > 400000) this.memo.clear();
  this.memo.set(mk, t); charge(this.b); return t;
};
/* the tree number j of node n when its trees are listed by height, then by index */
TreeSpace.prototype.treeLE = function (n, j) {
  if (n.v.n === 0n) return this.tree(n, 0, 0n);
  let i = 0; while (n.le[i] <= j) i++;
  return this.tree(n, n.lo + i, j - (i ? n.le[i - 1] : 0n));
};
/* the prescribed split of node n: the meek one, or the one the shortest tree uses; null when it is out of reach */
TreeSpace.prototype.split = function (n, mode) {
  const f = mode + 'Kids'; if (n[f] !== undefined) return n[f];
  let r = null;
  try {
    if (mode === 'meek') { const s = meekSplit(n.v, this.b); if (!s.symbolic) r = [key(s.C), key(s.A)]; }
    else { const s = shortSplit(n.v, minHeight(n.v), this.b); r = [key(s.a), key(s.b)]; }
  } catch (e) { if (!(e instanceof LimitError) || e.kind === 'time') throw e; }
  return (n[f] = r);
};
TreeSpace.prototype.isSplit = function (n, mode, t1, t2) {
  const s = this.split(n, mode);
  return !!s && ((s[0] === t1.key && s[1] === t2.key) || (s[0] === t2.key && s[1] === t1.key));
};
/* the meek tree, or the shortest tree the page shows, as a tree object (null when out of reach) */
TreeSpace.prototype.specialTree = function (mode) {
  const self = this, memo = this.special[mode];
  const rec = n => {
    if (n.v.n === 0n) return self.tree(n, 0, 0n);
    let t = memo.get(n.key); if (t !== undefined) return t;
    const s = self.split(n, mode); t = null;
    if (s) {
      const t1 = rec(self.nodes.get(s[0])), t2 = rec(self.nodes.get(s[1]));
      if (t1 && t2) { t = { v: n.v, key: n.key, h: 1 + Math.max(t1.h, t2.h), kids: cmp(t1.v, t2.v) <= 0 ? [t1, t2] : [t2, t1], size: 1n + t1.size + t2.size, meek: mode === 'meek' && t1.meek && t2.meek, short: mode === 'short' && t1.short && t2.short }; }
    }
    memo.set(n.key, t); return t;
  };
  try { return rec(this.root); } catch (e) { if (e instanceof RangeError) return null; throw e; }
};
/* plain data for one tree: {h, size, meek, short, nodes}.  nodes is [[key, kid, kid], ...] with the root first
   and shared subtrees stored once; it is null when the tree has more than cap fusions. */
TreeSpace.prototype.plain = function (t, cap) {
  const out = { h: t.h, size: t.size.toString(), meek: !!t.meek, short: !!t.short, nodes: null };
  if (t.size > BigInt(cap)) return out;
  const ids = new Map(), nodes = [];
  const rec = u => { let id = ids.get(u); if (id !== undefined) return id; id = nodes.length; ids.set(u, id); const row = [u.key, -1, -1]; nodes.push(row); if (u.kids) { row[1] = rec(u.kids[0]); row[2] = rec(u.kids[1]); } return id; };
  rec(t); out.nodes = nodes; return out;
};

/* ---------- shared programs (straight-line programs: every value is computed once and reused) ---------- */
/* A program is a list of gates {v, a, b} with v = a ~ b, in increasing order of v.  A legal fusion exceeds both
   inputs, so increasing order is an order in which the gates can be carried out.  0 is free: it is not a gate. */
function progFrom(splits) {
  return [...splits.values()].sort((p, q) => cmp(p.v, q.v));
}
/* The tree of x built by one split rule ('meek' or 'short'), with equal values merged. */
function collapse(x, mode, b, cap) {
  b = b || makeBudget(); cap = cap || 20000;
  const splits = new Map(), stack = [x];
  while (stack.length) {
    const v = stack.pop(), k = key(v);
    if (v.n === 0n || splits.has(k)) continue;
    charge(b);
    if (splits.size >= cap) throw new LimitError('work', { records: splits.size });
    let a, c;
    if (mode === 'meek') {
      const s = meekSplit(v, b);
      if (s.symbolic) throw new LimitError('bits', { bits: s.gapBits });
      a = s.C; c = s.A;
    } else { const s = shortSplit(v, minHeight(v), b); a = s.a; c = s.b; }
    if (cmp(a, c) > 0) { const t = a; a = c; c = t; }
    splits.set(k, { v, a, b: c });
    stack.push(a, c);
  }
  return progFrom(splits);
}
/* On Fusible Numbers, “The largest output at a prescribed precision”.
   With k = nu(x), m gates imply x <= z_k + (m-k)/2, where
   z_k = k/3 + (1-(-1/2)^k)/9. The budget m is also at least k.
   For k = 0,1 the ceiling below is simply ceil(2x).
   Evaluate ceil(2x + k/3 - 2(1-(-1/2)^k)/9) over denominator 9*2^k. */
function sigmaLowerExact(x) {
  if (x.n <= 0n) return 0n;
  if (!isDyadic(x)) throw new RangeError('Expected a dyadic value');
  const k = BigInt(expo(x)), sign = k % 2n === 0n ? 1n : -1n;
  const num = 18n * x.n + 3n * k * x.d - 2n * (x.d - sign), den = 9n * x.d;
  const lower = (num + den - 1n) / den;
  return lower > k ? lower : k;
}
function sigmaLower(x) {
  // Search budgets are Numbers. Saturation only weakens the lower bound.
  const n = sigmaLowerExact(x);
  return n > BigInt(Number.MAX_SAFE_INTEGER) ? Number.MAX_SAFE_INTEGER : Number(n);
}
/* A program for x with as few gates as the search can find.
   Returns {prog, lower, exact}: sigma(x) lies between lower and prog.length, and exact means they are equal.
   The search is complete: it tries bounds B = lower, lower+1, ...; with the largest value still needed, z, it
   tries every split of z into two fusible numbers.  Everything already produced is larger than z, so the rest of
   the cost depends only on the set of values still needed. */
function fewest(x, b, opts) {
  b = b || makeBudget(); opts = opts || {};
  if (x.n === 0n) return { prog: [], lower: 0, exact: true };
  let best = null, firstErr = null;
  let lower = sigmaLower(x);
  for (const mode of ['short', 'meek']) {            /* starting points; they get a small budget of their own */
    const sb = makeBudget({ maxBits: b.maxBits, maxInt: b.maxInt, maxRecords: 2e6, maxMs: Math.min(700, b.maxMs / 4) });
    try { const p = collapse(x, mode, sb, 5000); if (!best || p.length < best.length) best = p; }
    catch (e) { if (!(e instanceof LimitError)) throw e; firstErr = firstErr || e; }
    if (best && best.length <= lower) return { prog: best, lower: best.length, exact: true };
  }
  if (!best) throw firstErr;
  /* Splits z = a ~ c (a <= c) whose parts can still be made with R more gates: a value made with R gates lies on
     the grid 2^-R and is at most R/2, because a gate adds at most one binary place and raises the largest value
     by at most 1/2. */
  const splitCache = new Map();
  const splitsOf = (z, R) => {
    const ck = key(z) + '|' + R; let out = splitCache.get(ck); if (out) return out;
    out = []; splitCache.set(ck, out);
    const s = sub(mul(z, Q(2)), ONE);
    if (!onGrid(s, R)) return out;
    if (cmp(z, ONE) < 0) { if (onGrid(s, R)) out.push([ZEROQ, s]); return out; }
    const step = pow2(-R), half = div(s, Q(2)), cap2 = Q(BigInt(R), 2n);
    let alpha = add(floorGrid(sub(z, ONE), R), step);
    const lo = ceilGrid(sub(s, cap2), R);
    if (cmp(lo, alpha) > 0) alpha = lo;
    for (;;) {
      charge(b);
      if (cmp(alpha, half) > 0) break;
      const a = weakDyadic(alpha, b);
      if (cmp(a, half) > 0) break;
      if (!onGrid(a, R)) { alpha = ceilGrid(a, R); continue; }
      const bs = sub(s, a), bf = floorFus(bs, b);
      if (eq(bf, bs)) { out.push([a, bs]); alpha = add(a, step); }
      else alpha = ceilGrid(sub(s, bf), R);
    }
    return out;
  };
  let memo, B, chosen;
  /* S: the values still needed, nonzero, largest first; g: gates already used */
  function dfs(S, g) {
    if (!S.length) return true;
    charge(b);
    const z = S[0];
    if (g + Math.max(S.length, sigmaLower(z)) > B) return false;
    const sk = S.map(key).join(' '), seen = memo.get(sk);
    if (seen !== undefined && seen <= g) return false;
    const rest = S.slice(1), have = new Set(rest.map(key));
    const cands = splitsOf(z, B - g - 1).map(p => {
      const add = [];
      if (p[0].n !== 0n && !have.has(key(p[0]))) add.push(p[0]);
      if (p[1].n !== 0n && !have.has(key(p[1])) && !eq(p[0], p[1])) add.push(p[1]);
      return { p, add };
    }).sort((u, w) => u.add.length - w.add.length);
    for (const c of cands) {
      if (g + 1 + rest.length + c.add.length > B) break;
      const S2 = c.add.length ? rest.concat(c.add).sort((u, w) => cmp(w, u)) : rest;
      chosen.push({ v: z, a: c.p[0], b: c.p[1] });
      if (dfs(S2, g + 1)) return true;
      chosen.pop();
    }
    if (memo.size < 400000) memo.set(sk, g);
    return false;
  }
  try {
    for (B = lower; B < best.length; B++) {
      memo = new Map(); chosen = [];
      if (opts.onProgress) opts.onProgress(B);
      if (dfs([x], 0)) { best = chosen.slice().sort((p, q) => cmp(p.v, q.v)); break; }
      lower = B + 1;
    }
  } catch (e) {
    if (!(e instanceof LimitError)) throw e;
    return { prog: best, lower, exact: false, stopped: e.kind };
  }
  return { prog: best, lower: best.length, exact: true };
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
  // Never concatenate separate numeric tokens (e.g. a pasted mixed fraction).
  if (/[0-9.]\s+[0-9.]/.test(src)) throw new Error('Put an operator between numbers. For example, write 1 + 1/2.');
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
  isqrt, floorFus, allSplits, TreeSpace, collapse, sigmaLower, sigmaLowerExact, fewest,
  ZEROQ, ONE, HALF };
if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Fus = api;
})(typeof self !== 'undefined' ? self : this);
