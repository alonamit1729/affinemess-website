/* Regression tests: node tools/fusible-calculator/test.js */
'use strict';
const F = require('./engine.js');
const { Q, key, eq, cmp, add, sub, fuse, legal } = F;
let checks = 0;
function ok(c, msg) { checks++; if (!c) { console.error('FAIL', msg); process.exit(1); } }
const big = () => F.makeBudget({ maxBits: 200000, maxMs: 120000, maxRecords: 1e9 });
const p = s => F.parse(s);

/* 1. Independent enumeration: legal trees of height <= k live on the grid 2^-k; a bitmask holds the numerators. */
const KMAX = 11;
const masks = [1n];                       /* masks[k]: values with a tree of height <= k, on grid 2^-k */
{
  let mask = 1n;
  for (let k = 1; k <= KMAX; k++) {
    const q = 1 << (k - 1); let nw = 1n;
    const str = mask.toString(2); const L = str.length;
    for (let i = 0; i < L; i++) if (str[L - 1 - i] === '1') {
      const lo = Math.max(0, i - q + 1);
      const win = mask & ((1n << BigInt(i + q)) - (1n << BigInt(lo)));
      nw |= win << BigInt(i + q);
    }
    mask = nw; masks.push(mask);
    ok(F.bitLen(mask) === k * q + 1, 'top of height ' + k);
    let nxt = null; const den = 1n << BigInt(k);
    for (let pp = k * q; pp >= 0; pp--) {
      if ((mask >> BigInt(pp)) & 1n) nxt = pp;
      const w = F.weakDyadic(Q(BigInt(pp), den), big());
      ok(eq(w, Q(BigInt(nxt), den)), 'weak successor of ' + pp + '/2^' + k);
    }
  }
}
console.log('grid comparisons through height', KMAX, ':', checks);

/* 2. The supplied examples and the first gaps */
ok(key(F.strictSucc(p('5/4'))) === '21/16', 's(5/4)');
ok(key(F.weakSucc(p('17/16'))) === '9/8', '17/16');
ok(key(F.weakSucc(p('16/15'))) === '9/8', '16/15');
ok(key(F.strictSucc(p('16/15'))) === '9/8', '16/15 strict');
ok(key(F.strictSucc(p('9/8'))) === '19/16', 's(9/8)');
ok(key(F.strictSucc(p('3/2'))) === '49/32', 's(3/2)');
ok(key(F.strictSucc(p('1/2'))) === '3/4', 's(1/2), where ENX Table 3 errs');
ok(key(F.weakSucc(p('-3'))) === '0' && key(F.strictSucc(p('-1/7'))) === '0', 'negatives');
[1, 3, 10].forEach((d, n) => {
  ok(eq(F.strictSucc(Q(n)), add(Q(n), F.pow2(-d))), 's(' + n + ')');
  for (let i = 1; i < 2 ** (d + 1); i++) ok(F.isFusible(add(Q(n), Q(BigInt(i), 1n << BigInt(d + 1)))) === (i !== 1), 'near ' + n);
});
ok(!F.isFusible(p('1/3')) && !F.isFusible(p('-1/2')) && F.isFusible(p('0')), 'non-dyadic and negative');
/* heights that the successor-of-3 note derives: T(2,i) = 10, 50, 48802 */
ok(F.maxHeight(p('2'), big()).h === 9 && F.maxHeight(p('5/2'), big()).h === 50 && F.maxHeight(p('11/4'), big()).h === 48803, 'h(2), h(5/2), h(11/4)');

/* 3. Enormous outputs stop at the limit with a rigorous statement */
{
  let e = null; try { F.strictSucc(p('3'), F.makeBudget({ maxBits: 5000 })); } catch (x) { e = x; }
  ok(e instanceof F.LimitError && e.kind === 'bits' && e.info.bits === 5000, 's(3) hits the bit limit');
  e = null; try { F.strictSucc(p('7/2'), F.makeBudget({ maxBits: 1e9, maxRecords: 2e5 })); } catch (x) { e = x; }
  ok(e instanceof F.LimitError && e.kind === 'work', 'work limit');
  ok(F.maxHeight(p('3'), F.makeBudget({ maxBits: 3000 })).atLeast === 3000, 'hmax(3) lower bound');
  e = null; try { F.parse('2^(10^9)'); } catch (x) { e = x; } ok(e, 'parser refuses towers');
  e = null; try { F.parse('7^99999'); } catch (x) { e = x; } ok(e, 'parser refuses huge powers');
  e = null; try { F.weakSucc(p('10^9+1/3')); } catch (x) { e = x; } ok(e instanceof F.LimitError && e.kind === 'integer', 'integer-part limit');
  ok(F.isFusible(p('10^50+1/4')), 'large dyadic with n >= k is fusible at once');
}

/* 4. Meek split: legal, children fusible, and the A-path has length hmax (Corollary 11.2) */
const K2 = 9, den2 = 1n << BigInt(K2);
const fusibles = []; let nmh = 0;
for (let pp = 0; pp <= 3 * (1 << K2); pp++) { const z = Q(BigInt(pp), den2); if (F.isFusible(z)) fusibles.push(z); }
for (const z of fusibles) {
  if (z.n === 0n) continue;
  const s = F.meekSplit(z, big());
  ok(!s.symbolic && eq(fuse(s.C, s.A), z) && legal(s.C, s.A), 'meek split legal at ' + key(z));
  ok(F.isFusible(s.C) && F.isFusible(s.A) && cmp(s.C, z) < 0 && cmp(s.A, z) < 0, 'meek children fusible at ' + key(z));
  if (cmp(z, Q(11, 4)) < 0) {
    const hz = F.maxHeight(z, big()).h, ha = F.maxHeight(s.A, big()).h, hc = F.maxHeight(s.C, big()).h;
    if (hz !== undefined) { ok(hz === ha + 1 && hc <= ha, 'hmax(r) = 1 + hmax(A(r)) at ' + key(z)); nmh++; }
  }
}
ok(key(F.meekSplit(p('65/32')).C) === '9/8' && key(F.meekSplit(p('65/32')).A) === '31/16', 'paper example (1)');
ok(key(F.meekSplit(p('33/16')).C) === '19/16' && key(F.meekSplit(p('33/16')).A) === '31/16', 'dividing point 33/16');
ok(key(F.meekSplit(p('11/8')).C) === '7/8' && key(F.meekSplit(p('11/8')).A) === '7/8', '11/8 = 7/8 ~ 7/8');
{ const s = F.meekSplit(p('4'), F.makeBudget({ maxBits: 2000 })); ok(s.symbolic && key(s.x) === '3' && s.gapBits === 2000, 'meek split of 4 is symbolic'); }
console.log('meek splits checked on', fusibles.length, 'fusible numbers; height identity on', nmh);

/* 5. Heights: minimum from the enumeration equals h0; the built shortest tree is legal and has that height */
function minByEnum(z) { for (let k = 0; k <= KMAX; k++) { const e = F.expo(z); if (e > k) continue; const idx = z.n << BigInt(k - e); if ((masks[k] >> idx) & 1n) return k; } return null; }
const memoH = new Map();
function shortHeight(z, h) {            /* builds the whole tree, checking every fusion; returns its height */
  if (z.n === 0n) return 0;
  const kk = key(z) + '@' + h; if (memoH.has(kk)) return memoH.get(kk);
  ok(F.minHeight(z) <= h, 'h0 <= h at ' + kk);
  const s = F.shortSplit(z, h, big());
  ok(eq(fuse(s.a, s.b), z) && legal(s.a, s.b), 'short split legal at ' + kk);
  ok(F.isFusible(s.a) && F.isFusible(s.b), 'short children fusible at ' + kk);
  ok(F.minHeight(s.a) <= h - 1 && F.minHeight(s.b) <= h - 1, 'children fit at ' + kk);
  const r = 1 + Math.max(shortHeight(s.a, F.minHeight(s.a)), shortHeight(s.b, F.minHeight(s.b)));   /* as the page does */
  memoH.set(kk, r); return r;
}
let nh = 0;
for (const z of fusibles) {
  const h0 = F.minHeight(z), me = minByEnum(z);
  if (me !== null) { ok(me === h0, 'enumerated minimum height at ' + key(z) + ': ' + me + ' vs ' + h0); nh++; }
  ok(shortHeight(z, h0) === h0, 'shortest tree height at ' + key(z));
}
for (const t of ['3', '4', '7/2', '4-2^-30', '3+2^-40', '5', '3-2^-12', '2+2^-10']) {
  const z = p(t); ok(F.isFusible(z, big()), t + ' fusible'); ok(shortHeight(z, F.minHeight(z)) === F.minHeight(z), 'shortest tree of ' + t);
}
console.log('minimum heights:', nh, 'against the enumeration;', memoH.size, 'shortest-tree nodes verified');

/* 6. The step-by-step trace agrees with the record algorithm */
let nt = 0;
for (let pp = 0; pp <= 3 * 256; pp++) {
  const z = Q(BigInt(pp), 256n), n = Number(F.floorQ(z));
  if (z.d === 1n) continue;
  const bits = F.deficitBits(z, false, 1e9), tr = F.trace(n, bits, big(), 1e9);
  const w = F.weakDyadic(z, big());
  if (tr.accepted) ok(eq(w, z), 'trace accepts ' + key(z));
  else { let pre = Q(0); for (let i = 0; i < tr.rejectedAt; i++) pre = add(pre, F.pow2(-bits[i])); ok(eq(w, sub(Q(n + 1), pre)), 'trace successor at ' + key(z)); }
  const sb = F.deficitBits(z, true, 400), ts = F.trace(n, sb, big(), 1e9);
  if (cmp(z, Q(11, 4)) < 0 && !ts.cut && ts.rejectedAt !== undefined) {
    let pre = Q(0); for (let i = 0; i < ts.rejectedAt; i++) pre = add(pre, F.pow2(-sb[i]));
    ok(eq(F.strictSucc(z, big()), sub(Q(n + 1), pre)), 'strict trace at ' + key(z));
  }
  nt++;
}
console.log('digit traces checked:', nt);

/* 7. Parser */
ok(key(p('1.3125')) === '21/16' && key(p('2+2^-10')) === '2049/1024' && key(p('(3/4+1)/2 + 1/2')) === '11/8' && key(p('-(1/2)^2')) === '-1/4' && key(p('2 − 1/8')) === '15/8', 'parser');
for (const bad of ['', '1/0', '2^x', '3+', '(1', 'abc', '1..2']) { let e = null; try { p(bad); } catch (x) { e = x; } ok(e, 'parser rejects "' + bad + '"'); }

console.log('all', checks, 'checks passed');
