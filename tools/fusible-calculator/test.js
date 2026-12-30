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
  e = null; try { F.parse('1 1/2'); } catch (x) { e = x; } ok(e && /operator/.test(e.message), 'a pasted mixed number must not become 11/2');
  ok(key(p('1 + 1 / 2')) === '3/2', 'spaces around operators');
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
  h = Number(h); const kk = key(z) + '@' + h; if (memoH.has(kk)) return memoH.get(kk);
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
  if (me !== null) { ok(BigInt(me) === h0, 'enumerated minimum height at ' + key(z) + ': ' + me + ' vs ' + h0); nh++; }
  ok(shortHeight(z, h0) === Number(h0), 'shortest tree height at ' + key(z));
}
for (const t of ['3', '4', '7/2', '4-2^-30', '3+2^-40', '5', '3-2^-12', '2+2^-10']) {
  const z = p(t); ok(F.isFusible(z, big()), t + ' fusible'); ok(shortHeight(z, F.minHeight(z)) === Number(F.minHeight(z)), 'shortest tree of ' + t);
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

/* 8. Regressions from the audit of 16 Dec 2026 */
const throwsKind = (f, kind) => { try { f(); } catch (e) { return kind === undefined ? true : e instanceof F.LimitError && e.kind === kind; } return false; };
/* exact minimum heights far beyond 2^53, and their first splits without building a huge grid */
for (const [t, h] of [['9007199254740993', 18014398509481986n], ['9007199254740992+1/4', 18014398509481985n], ['4503599627370496', 2n ** 53n],
  ['10^50+1/4', 2n * 10n ** 50n + 1n], ['10^400+1/4', 2n * 10n ** 400n + 1n]]) {
  let z = p(t); ok(F.isFusible(z, big()), t + ' fusible'); ok(F.minHeight(z) === h, 'exact minimum height of ' + t);
  for (let lvl = 0; lvl < 6; lvl++) {
    const hz = F.minHeight(z), s = F.shortSplit(z, hz, F.makeBudget({ maxBits: 64, maxRecords: 1000 }));
    ok(eq(fuse(s.a, s.b), z) && legal(s.a, s.b), 'huge short split legal at level ' + lvl + ' of ' + t);
    ok(F.isFusible(s.a, big()) && F.isFusible(s.b, big()), 'huge short children fusible, ' + t);
    ok(F.minHeight(s.a) <= hz - 1n && F.minHeight(s.b) <= hz - 1n, 'huge short children fit, ' + t);
    z = s.b;
  }
}
ok(throwsKind(() => F.shortSplit(p('5'), 2 ** 60), undefined), 'unsafe Number height refused');
/* an input-length stop is not a proximity certificate */
ok(throwsKind(() => F.weakSucc(p('1/1024'), F.makeBudget({ maxBits: 3 })), 'input-bits'), 'input cap has its own kind');
ok(throwsKind(() => F.isFusible(p('1/1024'), F.makeBudget({ maxBits: 3 })), 'input-bits'), 'membership input cap');
/* a genuine 'bits' stop does certify r < s(r) < r + 2^-j */
let ncert = 0;
for (let pp = 0; pp <= 150; pp++) {
  for (const z of [Q(BigInt(pp), 64n), Q(BigInt(3 * pp + 1), 192n)]) {
    const full = F.strictSucc(z, big());
    for (const j of [1, 2, 3, 5, 8, 13, 21, 34]) {
      let got = null, err = null;
      try { got = F.ceiling(z, true, F.makeBudget({ maxBits: Math.max(j, F.isDyadic(z) ? F.expo(z) : 0) })); } catch (e) { err = e; }
      if (err) { ok(err instanceof F.LimitError && err.kind === 'bits', 'stop kind at ' + key(z)); ok(cmp(full, z) > 0 && cmp(sub(full, z), F.pow2(-err.info.bits)) < 0, 'certificate at ' + key(z) + ' / ' + j); ncert++; }
      else ok(eq(got, full), 'capped successor at ' + key(z));
    }
  }
}
ok(ncert > 300, 'enough certificates exercised');
/* shortest split stays inside the caller's budget */
ok(throwsKind(() => F.shortSplit(p('4'), 10, F.makeBudget({ maxBits: 3 })), 'input-bits'), 'shortSplit respects the bit limit');
{ const b = F.makeBudget({ maxBits: 12 }), s = F.shortSplit(p('4'), 10, b);
  ok(eq(fuse(s.a, s.b), p('4')) && legal(s.a, s.b) && F.isFusible(s.a) && F.isFusible(s.b) && F.minHeight(s.a) <= 9n && F.minHeight(s.b) <= 9n, 'shortSplit(4,10)');
  ok(b.records > 0 && b.maxBits === 12, 'shortSplit charges the caller and restores the limit'); }
ok(F.deficitBits(Q(1), false, 4).length === 0 && F.deficitBits(Q(7), false, 4).length === 0, 'integer terminating deficit');
ok(throwsKind(() => F.parse('(3/5)^4', 12), undefined) && key(F.parse('(3/5)^4', 17)) === '81/625', 'parser cap after a power');
ok(throwsKind(() => F.lastWeight(Q(0)), undefined), 'lastWeight(0)');
console.log('audit regressions:', ncert, 'successor certificates');

/* 9. All trees of a number: counts by height and the trees themselves, against a plain enumeration on a grid */
{
  const GE = 11, G = 1n << BigInt(GE), bruteMemo = new Map();
  const brute = x => {                       /* canonical strings of all trees of x (children unordered) */
    const kx = key(x); let r = bruteMemo.get(kx); if (r) return r;
    r = new Set();
    if (x.n === 0n) r.add('0');
    else if (x.n > 0n) {
      const s2 = sub(F.mul(x, Q(2)), Q(1));
      for (let n = 0n; ; n++) {
        const a = Q(n, G), c = sub(s2, a);
        if (cmp(a, c) > 0) break;
        if (!legal(a, c)) continue;
        const ta = brute(a); if (!ta.size) continue; const tc = brute(c);
        for (const u of ta) for (const w of tc) r.add(u <= w ? '(' + u + w + ')' : '(' + w + u + ')');
      }
    }
    bruteMemo.set(kx, r); return r;
  };
  const canon = t => t.canon || (t.canon = t.kids ? (() => { const u = canon(t.kids[0]), w = canon(t.kids[1]); return u <= w ? '(' + u + w + ')' : '(' + w + u + ')'; })() : '0');
  let nx = 0, ntrees = 0;
  const list = []; for (let pp = 1; pp <= 132; pp++) list.push(Q(BigInt(pp), 64n)); for (const t of ['189/128', '2047/1024', '3/2-2^-9', '271/256']) list.push(p(t));
  for (const x of list) {
    if (!F.isFusible(x, big())) { ok(brute(x).size === 0, 'no trees for the non-fusible ' + key(x)); continue; }
    const mh = F.maxHeight(x, big()); if (mh.h === undefined || mh.h > GE + 1) continue;
    const sp = new F.TreeSpace(x, big()), hs = sp.heights(), want = brute(x);
    ok(sp.total === BigInt(want.size), 'number of trees of ' + key(x) + ': ' + sp.total + ' vs ' + want.size);
    ok(BigInt(hs[0].h) === F.minHeight(x) && hs[hs.length - 1].h === mh.h && hs.every(r => r.n > 0n), 'heights of the trees of ' + key(x) + ' fill [h0, hmax]');
    const seen = new Set(); let meek = 0, short = 0;
    for (const { h, n } of hs) for (let i = 0n; i < n; i++) {
      const t = sp.tree(sp.root, h, i), c = canon(t);
      ok(t.h === h && want.has(c) && !seen.has(c), 'tree ' + i + ' of height ' + h + ' of ' + key(x)); seen.add(c);
      if (t.meek) { meek++; ok(h === mh.h && c === canon(sp.specialTree('meek')), 'the meek tree of ' + key(x)); }
      if (t.short) { short++; ok(h === hs[0].h && c === canon(sp.specialTree('short')), 'the shortest tree of ' + key(x)); }
      const pl = sp.plain(t, 1e9); ok(pl.nodes[0][0] === key(x) && pl.size === t.size.toString(), 'plain form');
    }
    ok(seen.size === want.size && meek === 1 && short === 1, 'all trees of ' + key(x) + ' listed once, one meek, one shortest');
    nx++; ntrees += want.size;
  }
  ok(nx > 50 && ntrees > 20000, 'enough trees compared');
  ok(new F.TreeSpace(p('189/128'), big()).total === 5n && new F.TreeSpace(p('23/16'), big()).total === 7n, 'the two drawn examples');
  for (let mm = 3; mm <= 30; mm++) ok(new F.TreeSpace(sub(Q(3, 2), F.pow2(-mm)), big()).total === BigInt(3 * mm - 5), 'N(3/2 - 2^-m) = 3m - 5');
  ok(new F.TreeSpace(p('9/4'), big()).total === 13227162n, 'N(9/4)');
  { const sp = new F.TreeSpace(p('9/4'), big()), t = sp.tree(sp.root, 16, 161279n), u = sp.tree(sp.root, 9, 12345n);
    const legalTree = w => !w.kids || (eq(fuse(w.kids[0].v, w.kids[1].v), w.v) && legal(w.kids[0].v, w.kids[1].v) && legalTree(w.kids[0]) && legalTree(w.kids[1]));
    ok(t.h === 16 && u.h === 9 && legalTree(t) && legalTree(u) && canon(t) !== canon(u), 'trees of 9/4 by index'); }
  ok(throwsKind(() => new F.TreeSpace(p('3'), F.makeBudget({ maxBits: 500 })), 'bits'), 'trees of 3 are out of reach');
  ok(F.isqrt(10n ** 40n + 5n) === 10n ** 20n && F.isqrt(15n) === 3n && F.isqrt(16n) === 4n, 'isqrt');
  console.log('all trees:', nx, 'numbers,', ntrees, 'trees compared with the enumeration');
}

/* shared programs: sigma against a brute-force enumeration of all increasing chains, and the collapsed trees */
{
  const MAXG = 6, sigma = new Map([['0', 0]]); let nmeek = 0;
  let level = [[Q(0)]];
  for (let g = 1; g <= MAXG; g++) {
    const nxt = new Map();
    for (const ch of level) {
      const top = ch[ch.length - 1];
      for (let i = 0; i < ch.length; i++) for (let j = i; j < ch.length; j++) {
        if (!legal(ch[i], ch[j])) break;
        const r = fuse(ch[i], ch[j]);
        if (cmp(r, top) > 0) { const c = ch.concat([r]), k = c.map(key).join(' '); if (!nxt.has(k)) nxt.set(k, c); if (!sigma.has(key(r))) sigma.set(key(r), g); }
      }
    }
    level = [...nxt.values()];
  }
  const valid = (prog, x) => {
    const have = new Set(['0']); let last = Q(0);
    for (const g of prog) {
      if (!have.has(key(g.a)) || !have.has(key(g.b)) || !legal(g.a, g.b) || !eq(fuse(g.a, g.b), g.v) || cmp(g.v, last) <= 0) return false;
      have.add(key(g.v)); last = g.v;
    }
    return have.has(key(x)) && have.size === prog.length + 1;
  };
  for (const [k, s] of sigma) {
    if (k === '0') continue;
    const x = p(k), r = F.fewest(x, big());
    ok(r.exact && r.prog.length === s && r.lower === s && valid(r.prog, x), 'sigma(' + k + ') = ' + s);
    ok(s >= F.sigmaLower(x), 'lower bound for sigma(' + k + ')');
    { const c = F.collapse(x, 'short', big()); ok(valid(c, x) && c.length >= s, 'short program of ' + k); }
    let c = null;                                  /* some meek trees have too many values to list */
    try { c = F.collapse(x, 'meek', big(), 4000); } catch (e) { ok(e instanceof F.LimitError, 'meek program of ' + k + ' stops cleanly'); }
    if (c) { nmeek++; ok(valid(c, x) && c.length >= s, 'meek program of ' + k); }
  }
  ok(F.fewest(p('3/2'), big()).prog.length === 3 && F.collapse(p('3/2'), 'short', big()).length === 3, '3/2 takes three fusions');
  ok(F.sigmaLower(p('15/8')) === 5 && F.minHeight(p('15/8')) === 4n, 'shared count can exceed shortest height');
  ok(F.sigmaLowerExact(p('2^90+1/2')) === (1n << 91n) + 1n, 'exact shared bound above the safe integer range');
  ok(nmeek > 40, 'enough meek programs listed');
  for (let n = 1; n <= 6; n++) ok(F.fewest(Q(BigInt(n)), big()).prog.length === 2 * n, 'sigma(n) = 2n');
  { const r = F.fewest(p('2+341/1024'), big()); ok(r.exact && r.prog.length === 10 && valid(r.prog, p('2+341/1024')), 'sigma(2389/1024) = 10'); }
  { const r = F.fewest(p('3-2^-20'), F.makeBudget({ maxBits: 100000, maxMs: 300, maxRecords: 1e9 })); ok(!r.exact && r.lower <= r.prog.length && valid(r.prog, p('3-2^-20')), 'a stopped search still returns a valid program'); }
  ok(throwsKind(() => F.collapse(p('4'), 'meek', F.makeBudget({ maxBits: 500 })), 'bits'), 'the meek tree of 4 cannot be listed');
  console.log('shared programs:', sigma.size - 1, 'values compared with the brute-force sigma');
}

console.log('all', checks, 'checks passed');
