(function () {
'use strict';
const F = Fus;
const { Q, add, sub, mul, cmp, eq, key } = F;
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const PAPER = 'https://github.com/alonamit1729/fusible-numbers/blob/main/papers/On-Fusible-Numbers.pdf';
const paper = t => '<a href="' + PAPER + '" target="_blank" rel="noopener">' + t + '</a>';
const nf = n => Number(n).toLocaleString('en-US');

/* ---------- math typesetting ---------- */
const texCache = new Map();
function m(tex, plain) {
  if (window.katex) {
    let h = texCache.get(tex);
    if (h === undefined) {
      try { h = katex.renderToString(tex, { throwOnError: false }); } catch (_) { h = null; }
      if (texCache.size > 4000) texCache.clear();
      texCache.set(tex, h);
    }
    if (h) return h;
  }
  return '<span class="mv">' + esc(plain === undefined ? tex : plain) + '</span>';
}
function fmtInt(n) {
  const neg = n < 0n, a = neg ? -n : n, bl = F.bitLen(a), sg = neg ? '-' : '';
  if (bl > 3000) return { tex: sg + '\\langle\\text{' + nf(bl) + '-bit integer}\\rangle', plain: sg + '<' + nf(bl) + '-bit integer>', len: 14 };
  const s = a.toString();
  if (s.length > 26) return { tex: sg + s.slice(0, 8) + '\\ldots ' + s.slice(-8), plain: sg + s.slice(0, 8) + '…' + s.slice(-8), len: 19 };
  return { tex: sg + s, plain: sg + s, len: s.length + (neg ? 1 : 0) };
}
/* {tex, plain, w}: a rational, written so that it stays readable when it is huge */
function fmt(q) {
  if (q._f) return q._f;
  let r;
  if (q.d === 1n) { const i = fmtInt(q.n); r = { tex: i.tex, plain: i.plain, w: 9 * i.len + 20 }; }
  else {
    const frac = (a, b) => ({ tex: (q.n < 0n ? '-' : '') + '\\frac{' + a.tex + '}{' + b.tex + '}', plain: (q.n < 0n ? '-' : '') + a.plain + '/' + b.plain, w: 8.5 * Math.max(a.len, b.len) + 22 });
    const an = q.n < 0n ? -q.n : q.n;
    if (!F.isDyadic(q)) r = frac(fmtInt(an), fmtInt(q.d));
    else {
      const k = F.expo(q);
      if (k <= 12) r = frac(fmtInt(an), fmtInt(q.d));
      else {
        const n = F.floorQ(q), fr = q.n - n * q.d;
        const ones = x => { const s = x.toString(2).padStart(k, '0'), out = []; for (let i = 0; i < s.length && out.length < 4; i++) if (s[i] === '1') out.push(i + 1); return out; };
        const up = ones(fr), dn = up.length > 3 ? ones(q.d - fr) : null;
        const base = fmtInt(n), base1 = fmtInt(n + 1n);
        if (up.length <= 3) {
          const t = up.map(j => '2^{-' + j + '}'), p = up.map(j => '2^-' + j);
          if (n !== 0n) { t.unshift(base.tex); p.unshift(base.plain); }
          r = { tex: t.join('+'), plain: p.join(' + ') };
        } else if (dn.length <= 3) {
          r = { tex: base1.tex + dn.map(j => '-2^{-' + j + '}').join(''), plain: base1.plain + dn.map(j => ' - 2^-' + j).join('') };
        } else {
          const a = fmtInt(an);
          r = { tex: (q.n < 0n ? '-' : '') + '\\frac{' + a.tex + '}{2^{' + k + '}}', plain: (q.n < 0n ? '-' : '') + a.plain + '/2^' + k, w: 8.5 * a.len + 22 };
        }
        if (!r.w) r.w = 7.2 * r.plain.replace(/\^-/g, '').length + 26;
      }
    }
  }
  q._f = r; return r;
}
const mq = q => { const f = fmt(q); return m(f.tex, f.plain); };
function approx(q) {
  if (q.d === 1n || F.bitLen(q.n) + F.bitLen(q.d) > 6000) return null;
  const neg = q.n < 0n, a = neg ? -q.n : q.n;
  const sc = a * 10n ** 12n, t = sc / q.d, exact = t * q.d === sc;
  let s = t.toString().padStart(13, '0');
  s = s.slice(0, -12) + '.' + s.slice(-12);
  if (exact) s = s.replace(/0+$/, '');
  if (s.length > 40) return null;
  return { tex: (exact ? '=' : '\\approx') + (neg ? '-' : '') + s + (exact ? '' : '\\ldots'), plain: (exact ? '= ' : '≈ ') + (neg ? '-' : '') + s };
}
const small = q => F.bitLen(q.n) + F.bitLen(q.d) < 3000;

/* ---------- budgets ---------- */
let LIMIT = 100000;
const bud = ms => F.makeBudget({ maxBits: LIMIT, maxMs: ms || 3000, maxRecords: 2e7 });
function limitText(e) {
  if (!(e instanceof F.LimitError)) return 'Something went wrong: ' + esc(e.message);
  if (e.kind === 'time') return 'Stopped at the time limit before finishing.';
  if (e.kind === 'work') return 'Stopped at the work limit before finishing.';
  if (e.kind === 'integer') return 'The integer part is beyond this page’s limit of ' + nf(F.DEFAULTS.maxInt) + ' for this question.';
  if (e.kind === 'input-bits') return 'This number needs more binary places than the limit of ' + nf(LIMIT) + ' bits allows, so nothing was computed.';
  return 'Stopped at the limit of ' + nf(LIMIT) + ' bits.';
}

/* ---------- tree view: HTML nodes over SVG edges, pan and zoom ---------- */
const ROW = 60, GAP = 12;
function layoutTree(root, kidsOf, widthOf) {
  const out = []; let cursor = 0;
  (function rec(n, depth, k, parent) {
    const it = { n, key: k, depth, parentKey: parent ? parent.key : null, w: widthOf(n) };
    out.push(it);
    const ks = kidsOf(n);
    if (!ks.length) { it.x = cursor + it.w / 2; cursor += it.w + GAP; }
    else {
      const start = cursor;
      const cs = ks.map((c, i) => rec(c, depth + 1, k + (i ? 'R' : 'L'), it));
      it.x = (cs[0].x + cs[cs.length - 1].x) / 2;
      if (it.x - it.w / 2 < start) it.x = Math.min(start + it.w / 2, cs[cs.length - 1].x);
      if (cursor < it.x + it.w / 2 + GAP) cursor = it.x + it.w / 2 + GAP;
    }
    it.y = depth * ROW;
    return it;
  })(root, 0, '', null);
  return out;
}
function TreeView(host) {
  const el = this.el = document.createElement('div'); el.className = 'tv';
  this.pan = document.createElement('div'); this.pan.className = 'tv-pan'; el.appendChild(this.pan);
  const tools = document.createElement('div'); tools.className = 'tv-tools';
  tools.innerHTML = '<button class="am-btn" aria-label="Zoom out" data-z="-">−</button><button class="am-btn" aria-label="Zoom in" data-z="+">+</button><button class="am-btn" data-z="fit">Fit</button>';
  host.appendChild(el); host.appendChild(tools);
  this.tx = 0; this.ty = 0; this.s = 1; this.pos = new Map(); this.els = new Map(); this.items = []; this.layer = null;
  this.onNode = null; this.onBg = null;
  const self = this, pts = new Map(); let moved = false, downTarget = null, pinch = 0;
  tools.addEventListener('click', e => {
    const z = e.target.getAttribute('data-z'); if (!z) return;
    if (z === 'fit') self.fit(true); else self.zoomAt(el.clientWidth / 2, el.clientHeight / 2, z === '+' ? 1.3 : 1 / 1.3);
  });
  el.addEventListener('pointerdown', e => {
    if (e.button) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pts.size === 1) { moved = false; downTarget = e.target; }
    if (pts.size === 2) { const a = [...pts.values()]; pinch = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y); moved = true; }
    try { el.setPointerCapture(e.pointerId); } catch (_) {}
  });
  el.addEventListener('pointermove', e => {
    const p = pts.get(e.pointerId); if (!p) return;
    const dx = e.clientX - p.x, dy = e.clientY - p.y;
    if (pts.size === 1) {
      if (!moved && Math.hypot(dx, dy) < 5) return;
      moved = true; el.classList.add('drag');
      self.tx += dx; self.ty += dy; p.x = e.clientX; p.y = e.clientY; self.apply(false);
    } else if (pts.size === 2) {
      p.x = e.clientX; p.y = e.clientY;
      const a = [...pts.values()], d = Math.hypot(a[0].x - a[1].x, a[0].y - a[1].y), r = el.getBoundingClientRect();
      if (pinch > 0 && d > 0) self.zoomAt((a[0].x + a[1].x) / 2 - r.left, (a[0].y + a[1].y) / 2 - r.top, d / pinch);
      pinch = d;
    }
  });
  const up = e => {
    if (!pts.has(e.pointerId)) return;
    pts.delete(e.pointerId); el.classList.remove('drag');
    if (pts.size === 0 && !moved && e.type === 'pointerup') {
      const node = downTarget && downTarget.closest ? downTarget.closest('.tv-node') : null;
      if (node && self.onNode) self.onNode(node.getAttribute('data-key'), node);
      else if (!node && self.onBg) self.onBg();
    }
  };
  el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
  el.addEventListener('wheel', e => {
    e.preventDefault();
    const r = el.getBoundingClientRect();
    self.zoomAt(e.clientX - r.left, e.clientY - r.top, Math.exp(-e.deltaY * 0.0016));
  }, { passive: false });
}
TreeView.prototype.apply = function (smooth) {
  this.pan.style.transition = smooth ? 'transform .6s cubic-bezier(.3,.9,.3,1)' : 'none';
  this.pan.style.transform = 'translate(' + this.tx + 'px,' + this.ty + 'px) scale(' + this.s + ')';
};
TreeView.prototype.zoomAt = function (cx, cy, f) {
  const s2 = Math.min(3, Math.max(0.04, this.s * f)); f = s2 / this.s;
  this.tx = cx - (cx - this.tx) * f; this.ty = cy - (cy - this.ty) * f; this.s = s2; this.apply(false);
};
TreeView.prototype.fit = function (smooth) {
  const W = this.el.clientWidth, H = this.el.clientHeight;
  if (!this.items.length || !W || !H) return;
  let x0 = Infinity, x1 = -Infinity, y1 = 0;
  for (const it of this.items) { x0 = Math.min(x0, it.x - it.w / 2); x1 = Math.max(x1, it.x + it.w / 2); y1 = Math.max(y1, it.y); }
  const bw = x1 - x0 + 40, bh = y1 + 110;
  this.s = Math.max(0.04, Math.min(W / bw, H / bh, 1.3));
  this.tx = (W - (x0 + x1) * this.s) / 2; this.ty = Math.max(30 * this.s, (H - y1 * this.s) / 2 - 16);
  this.apply(!!smooth);
};
/* items: [{key, x, y, w, html, cls, title, parentKey, fromKey}] */
TreeView.prototype.render = function (items, opts) {
  opts = opts || {};
  const old = this.pos, oldLayer = this.layer, anim = !!opts.animate && old.size > 0;
  const layer = document.createElement('div');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', 1); svg.setAttribute('height', 1);
  layer.appendChild(svg);
  const byKey = new Map(items.map(it => [it.key, it])), els = new Map(), movers = [];
  let lines = '';
  for (const it of items) {
    if (it.parentKey !== null && byKey.has(it.parentKey)) {
      const p = byKey.get(it.parentKey);
      lines += '<line x1="' + p.x + '" y1="' + p.y + '" x2="' + it.x + '" y2="' + it.y + '"/>';
    }
  }
  svg.innerHTML = (opts.svg || '') + lines;
  const T = (x, y) => 'translate(' + x + 'px,' + y + 'px) translate(-50%,-50%)';
  for (const it of items) {
    const d = document.createElement(it.toggle ? 'button' : 'div');
    if (it.toggle) {
      d.type = 'button';
      d.setAttribute('aria-label', (it.expanded ? 'Collapse ' : 'Expand ') + it.label);
      d.setAttribute('aria-expanded', String(it.expanded));
      // Pointer activation already runs on pointerup.
      d.addEventListener('click', e => {
        if (e.detail !== 0 || !this.onNode) return;
        this.onNode(it.key, d);
        const next = this.els.get(it.key);
        if (next && next.tagName === 'BUTTON') next.focus({ preventScroll: true });
      });
    }
    d.className = 'tv-node ' + (it.cls || ''); d.setAttribute('data-key', it.key);
    if (it.title) d.title = it.title;
    d.innerHTML = it.html;
    const from = anim ? old.get(it.fromKey !== undefined ? it.fromKey : it.key) : null;
    if (anim) {
      d.style.transition = 'none';
      if (from) d.style.transform = T(from.x, from.y);
      else { d.style.transform = T(it.x, it.y) + ' scale(.5)'; d.style.opacity = 0; }
      movers.push([d, it]);
    } else d.style.transform = T(it.x, it.y);
    layer.appendChild(d); els.set(it.key, d);
  }
  if (anim) svg.style.opacity = 0;
  this.pan.appendChild(layer);
  if (oldLayer) {
    oldLayer.inert = true;
    if (anim) { oldLayer.style.transition = 'opacity .25s'; oldLayer.style.opacity = 0; oldLayer.style.pointerEvents = 'none'; setTimeout(() => oldLayer.remove(), 280); }
    else oldLayer.remove();
  }
  if (anim) {
    void layer.offsetWidth;
    for (const [d, it] of movers) { d.style.transition = ''; d.style.transform = T(it.x, it.y); d.style.opacity = 1; }
    svg.style.transition = 'opacity .45s .45s'; svg.style.opacity = 1;
  }
  this.layer = layer; this.els = els; this.items = items;
  this.pos = new Map(items.map(it => [it.key, { x: it.x, y: it.y }]));
};

/* ================= calculator ================= */
const C = { r: null, tab: 'meek', roots: {}, view: null, dmode: 'weak', dstep: Infinity, timer: 0 };
const res = $('res'), pane = $('pane'), cap = $('cap');

function compute(src) {
  clearInterval(C.timer); allStop(); A.key = null; A.data = null; shStop(); S.progs = {}; S.key = null; S.state = 'idle';
  // Also invalidate a list sent after its worker finished counting.
  A.job++; S.job++; S.cur = null;
  C.dtotal = 0;
  document.querySelector('.fc-calc').scrollTop = 0;
  let r;
  try { r = F.parse(src); } catch (e) {
    C.r = C.c = null; C.roots = {};
    cap.innerHTML = '';
    message('Correct the input and press Compute to see the result.');
    res.scrollTop = 0;
    res.innerHTML = '<h3>Number</h3><p class="fc-err">' + esc(e.message === 'empty' ? 'Type a number, for example 21/16.' : e.message) + '</p>' + tryRow(); return; }
  res.scrollTop = 0;
  const c = { r, src }; C.r = r; C.c = c; C.roots = {}; C.dstep = Infinity;
  try {
    c.fus = F.isFusible(r, bud());
    c.weak = c.fus ? r : F.weakSucc(r, bud());
  } catch (e) { c.weakErr = e; if (c.fus === undefined) c.fusErr = e; }
  if (c.fus === false && c.weak) c.strict = c.weak;
  else if (c.fus) {
    try { c.strict = F.strictSucc(r, bud()); } catch (e) { c.strictErr = e; }
    c.h0 = F.minHeight(r);
    if (c.strict) c.hmax = F.expo(sub(c.strict, r)) - 1;
    try { c.limit = F.isLimit(r, bud()); } catch (_) {}
  }
  C.dmode = (c.fus && r.d === 1n) || !F.isDyadic(r) ? 'strict' : 'weak';
  renderRes(); renderTab(true);
}
function tryRow() {
  return '<h3>Try</h3><div class="fc-try">' + ['21/16', '17/16', '16/15', '2', '65/32', '11/4', '3', '4', '3-2^-20', '0.7'].map(t => '<button class="am-btn" data-go="' + t + '">' + t + '</button>').join('') + '</div>';
}
function goBtn(q, label) { return small(q) ? ' <button class="fc-link" data-go="' + key(q) + '">' + label + '</button>' : ''; }
function gapNote(c) {          /* what theory says where the page cannot write the answer */
  const r = c.r; let h = '';
  if (r.d === 1n && r.n >= 3n) {
    const n = r.n.toString();
    h += '<p class="fc-note">Theory still pins it down. By ' + paper('Theorem 1.2') + ', ' + m('s(' + n + ')-' + n + '=g(' + n + ')') + ' is the largest gap from ' + m(n) + ' on, and ' +
      m('F_{\\varepsilon_0}(' + (r.n - 2n) + ')<1/g(' + n + ')<F_{\\varepsilon_0}(' + (r.n - 1n) + ')') + ' in the fast-growing hierarchy.';
    if (r.n === 3n) h += ' For ' + m('3') + ' itself, ' + m('s(3)=3+2^{-d_3}') + ' with ' + m('2\\uparrow^{9}16<d_3<2\\uparrow^{9}17') + ' in Knuth’s arrow notation.';
    h += '</p>';
  }
  return h;
}
function renderRes() {
  const c = C.c, r = c.r; if (!c) return;
  const ap = approx(r);
  let h = '<h3>Number</h3><p class="fc-big">' + m('r=' + fmt(r).tex, 'r = ' + fmt(r).plain) + (ap ? ' <span class="fc-note">' + m(ap.tex, ap.plain) + '</span>' : '') + '</p>';
  h += '<h3>Is it fusible?</h3>';
  if (c.fusErr) h += '<p class="fc-limit">' + limitText(c.fusErr) + '</p>' + raise(c.fusErr);
  else if (c.fus) {
    h += '<p class="fc-verdict">Yes, it is fusible.</p>';
    if (r.n > 0n && F.bitLen(r.d) <= 200 && cmp(r, Q(40)) <= 0)
      h += '<p><button class="am-btn" data-challenge>Use as game target</button></p>';
  }
  else {
    h += '<p class="fc-verdict no">No.</p><p>';
    if (r.n < 0n) h += 'Fusible numbers are never negative.';
    else if (!F.isDyadic(r)) h += 'Every fusible number has a power of ' + m('2') + ' as its denominator, and ' + m(fmtInt(r.d).tex) + ' is not one.';
    else h += 'Its denominator is a power of ' + m('2') + ', but the <button class="fc-link" data-tab="digits">digit test</button> rejects it.';
    h += '</p>';
  }
  h += '<h3>Next fusible numbers</h3>';
  if (c.weakErr && !c.fusErr) h += '<p class="fc-limit">' + (c.weakErr.kind === 'bits' ?
    'The next fusible number ' + m('y') + ' is too close to ' + m('r') + ' to write within ' + nf(LIMIT) + ' bits. What is proved: ' + m('r<y<r+2^{-' + c.weakErr.info.bits + '}') + '.' : limitText(c.weakErr)) + '</p>' + raise(c.weakErr);
  else if (c.fus) {
    h += '<p>At or above ' + m('r') + ': ' + m('r') + ' itself.</p>';
    if (c.strict) {
      const g = sub(c.strict, r);
      h += '<p>Strictly above: ' + m('s(r)=' + fmt(c.strict).tex, 's(r) = ' + fmt(c.strict).plain) + goBtn(c.strict, 'go there') + '</p>' +
        '<p class="fc-note">The gap is ' + m('s(r)-r=2^{-' + F.expo(g) + '}') + '.</p>';
    } else if (c.strictErr.kind === 'bits') {
      h += '<p class="fc-limit">Strictly above: ' + m('s(r)') + ' exists but is too close to ' + m('r') + ' to write within ' + nf(LIMIT) + ' bits. What is proved: ' +
        m('r<s(r)<r+2^{-' + c.strictErr.info.bits + '}') + '.</p>' + gapNote(c) + raise(c.strictErr);
    } else h += '<p class="fc-limit">Strictly above: ' + limitText(c.strictErr) + '</p>';
  } else if (c.weak) {
    h += '<p>The next fusible number is ' + m('y=' + fmt(c.weak).tex, fmt(c.weak).plain) + goBtn(c.weak, 'go there') + '</p>';
    h += '<p class="fc-note">Since ' + m('r') + ' is not fusible, this is both its weak and its strict successor.' + (small(r) && small(c.weak) ? ' The distance is ' + mq(sub(c.weak, r)) + '.' : '') + '</p>';
  }
  if (c.fus && r.n > 0n) {
    h += '<h3>Trees</h3>';
    h += '<p>Most efficient (shortest) tree: height ' + m('h_0=\\max\\{\\nu(r),\\lceil 2r\\rceil\\}=' + fmtInt(c.h0).tex) + '. <button class="fc-link" data-tab="short">Show it</button></p>';
    h += '<p>Least efficient (tallest) tree: height ' + (c.hmax !== undefined ? m('h_{\\max}=' + c.hmax) : c.strictErr && c.strictErr.kind === 'bits' ? m('h_{\\max}\\ge ' + c.strictErr.info.bits, 'h_max >= ' + c.strictErr.info.bits) : m('h_{\\max}') + ' not computed (' + m('h_{\\max}\\ge h_0', 'h_max >= h_0') + ')') +
      '. The meek tree is one. <button class="fc-link" data-tab="meek">Show it</button></p>';
    h += '<p class="fc-note">Trees of every height in between exist, and no others (' + paper('Theorem 1.4') + '). The gap above ' + m('r') + ' is ' + m('2^{-h_{\\max}-1}') + '.</p>';
    if (c.limit !== undefined) {
      h += '<h3>Neighbours</h3>';
      if (c.limit) h += '<p>' + m('r') + ' is a limit: fusible numbers approach it from below.</p>';
      else { const pr = sub(r, F.lastWeight(r)); h += '<p>' + m('r') + ' is isolated. The fusible number just below it is ' + mq(pr) + goBtn(pr, 'go there') + '</p>'; }
    }
  }
  res.innerHTML = h + tryRow();
}
function raise(e) {
  return e && (e.kind === 'bits' || e.kind === 'input-bits') && LIMIT < 1000000 ? '<p><button class="fc-link" data-raise="1">Raise the limit to ' + nf(LIMIT * 10) + ' bits</button></p>' : '';
}

/* ----- lazy trees ----- */
function mkNode(v, mode) { return { v, mode, kids: undefined, open: false }; }
function symNode(tex, plain, title) { return { sym: { tex, plain }, title, kids: [], open: false }; }
function kidsOf(n) {
  if (n.kids !== undefined) return n.kids;
  if (n.v.n === 0n) return (n.kids = []);
  try {
    if (n.mode === 'meek') {
      const s = F.meekSplit(n.v, bud(1500));
      if (s.symbolic) {
        const x = fmt(s.x), r = fmt(n.v), t = 'The gap m(x) is smaller than 2^-' + s.gapBits + ': too small to write down.';
        n.kids = [symNode('s(' + x.tex + ')', 's(' + x.plain + ')', t), symNode(r.tex + '-m(' + x.tex + ')', r.plain + ' - m(' + x.plain + ')', t)];
      } else n.kids = [mkNode(s.C, 'meek'), mkNode(s.A, 'meek')];
    } else {
      const s = F.shortSplit(n.v, F.minHeight(n.v), bud(1500));
      const ks = cmp(s.a, s.b) <= 0 ? [s.a, s.b] : [s.b, s.a];
      n.kids = ks.map(v => mkNode(v, 'short'));
    }
  } catch (e) { n.kids = []; n.err = limitText(e); }
  return n.kids;
}
function autoOpen(root, want) {
  let count = 1; const q = [root];
  while (q.length) {
    const n = q.shift(); if (n.sym) continue;
    const ks = kidsOf(n); if (!ks.length) continue;
    if (count + ks.length > want) break;
    n.open = true; count += ks.length; for (const k of ks) q.push(k);
  }
}
function countVisible(n) { let c = 1; if (n.open) for (const k of n.kids) c += countVisible(k); return c; }
function splitVals(v, mode) {
  try {
    if (mode === 'meek') { const s = F.meekSplit(v, bud(300)); return s.symbolic ? null : [s.C, s.A]; }
    const s = F.shortSplit(v, F.minHeight(v), bud(300)); return [s.a, s.b];
  } catch (_) { return null; }
}
/* number of fusions in the whole tree, or null when it is beyond a small budget */
function countFusions(v, mode) {
  const memo = new Map(), kids = new Map(), t0 = Date.now(), stack = [v];
  while (stack.length) {
    const top = stack[stack.length - 1];
    if (F.bitLen(top.d) > 3000) return null;
    const k = key(top);
    if (memo.has(k)) { stack.pop(); continue; }
    if (top.n === 0n) { memo.set(k, 0n); stack.pop(); continue; }
    let ks = kids.get(k);
    if (!ks) { if (kids.size > 3000 || Date.now() - t0 > 500) return null; ks = splitVals(top, mode); if (!ks) return null; kids.set(k, ks); }
    const a = memo.get(key(ks[0])), b = memo.get(key(ks[1]));
    if (a === undefined) stack.push(ks[0]); else if (b === undefined) stack.push(ks[1]); else { memo.set(k, 1n + a + b); stack.pop(); }
  }
  return memo.get(key(v));
}
function calcItems(root) {
  const items = layoutTree(root, n => n.open ? n.kids : [], n => n.sym ? 8 * n.sym.plain.length + 26 : fmt(n.v).w);
  for (const it of items) {
    const n = it.n;
    if (n.sym) { it.html = m(n.sym.tex, n.sym.plain); it.cls = 'sym'; it.title = n.title; continue; }
    it.html = mq(n.v);
    const leaf = n.v.n === 0n, has = !leaf && (n.kids === undefined || n.kids.length > 0);
    if (has) { it.toggle = true; it.expanded = n.open; it.label = fmt(n.v).plain; }
    it.cls = (leaf ? 'leaf' : has && !n.open ? 'closed' : '') + (it.key === '' ? ' root' : '') + (n.err ? ' sym' : '');
    it.title = n.err ? n.err : leaf ? 'A leaf' : small(n.v) ? key(n.v) + (n.open ? ' (click to close)' : ' (click to open)') : '';
  }
  return items;
}
function setTab(t) {
  C.tab = t;
  document.querySelectorAll('#tabSeg .am-btn').forEach(b => b.setAttribute('aria-pressed', b.getAttribute('data-tab') === t ? 'true' : 'false'));
  renderTab(true);
}
function message(html) { pane.innerHTML = '<div class="fc-msg"><div>' + html + '</div></div>'; C.view = null; }
function renderTab(fresh) {
  clearInterval(C.timer);
  const c = C.c; if (!c) return;
  if (C.tab !== 'shared') shStop();
  if (C.tab === 'digits') { allStop(); cap.innerHTML = 'Definition 3.1 of ' + paper('On Fusible Numbers') + ', one binary digit at a time.'; C.view = null; renderDigits(); return; }
  const r = c.r;
  if (!c.fus) {
    cap.innerHTML = ''; allStop();
    message(c.fusErr ? limitText(c.fusErr) : m('r') + ' is not fusible, so it has no tree.' + (c.weak ? ' The next fusible number is ' + mq(c.weak) + '.' + goBtn(c.weak, 'Go there') : ''));
    return;
  }
  if (C.tab === 'all') { C.view = null; renderAll(); return; }
  allStop();
  if (C.tab === 'shared') {
    if (r.n === 0n) { cap.innerHTML = ''; message(m('0') + ' is where every program starts. It needs no fusion.'); return; }
    renderShared(); return;
  }
  const mode = C.tab;
  let root = C.roots[mode];
  if (!root) {
    const wOf = n => n.sym ? 8 * n.sym.plain.length + 26 : fmt(n.v).w, pw = pane.clientWidth || 800;
    for (const want of pw < 700 ? [31, 15, 7, 3] : [63, 31, 15, 7, 3]) {      /* open fewer levels when the labels are wide */
      root = mkNode(r, mode); autoOpen(root, want);
      const its = layoutTree(root, n => n.open ? n.kids : [], wOf);
      if (Math.max(...its.map(it => it.x + it.w / 2)) <= 1.7 * pw) break;
    }
    C.roots[mode] = root;
    root.count = countFusions(r, mode);
  }
  const cnt = root.count === null || root.count === undefined ? '' : ', ' + (root.count.toString().length > 15 ? 'about ' + m('10^{' + (root.count.toString().length - 1) + '}') : nf(root.count)) + (root.count === 1n ? ' fusion' : ' fusions');
  if (mode === 'meek') cap.innerHTML = 'Meek tree of ' + mq(r) + ': height ' + (c.hmax !== undefined ? m(String(c.hmax)) + ', the tallest possible' : 'beyond the limit') + cnt + '. Click a dashed node to open it.';
  else cap.innerHTML = 'A shortest tree of ' + mq(r) + ': height ' + m(fmtInt(c.h0).tex, fmtInt(c.h0).plain) + cnt + '. Click a dashed node to open it.';
  if (!C.view || fresh) { pane.innerHTML = ''; C.view = new TreeView(pane); C.view.onNode = onCalcNode; }
  C.view.render(calcItems(root), { animate: !fresh });
  if (fresh) C.view.fit(false);
}
function onCalcNode(k) {
  let n = C.roots[C.tab]; for (const ch of k) n = n.kids[ch === 'L' ? 0 : 1];
  if (n.sym || n.v.n === 0n) return;
  if (n.open) n.open = false;
  else {
    const ks = kidsOf(n); if (!ks.length) { renderTab(false); return; }
    if (countVisible(C.roots[C.tab]) > 1200) { cap.innerHTML = 'That is a lot of open nodes. Close some before opening more.'; return; }
    n.open = true;
    for (const c2 of ks) if (!c2.sym && c2.v.n !== 0n && kidsOf(c2).length && c2.kids.every(g => g.sym || g.v.n === 0n)) c2.open = true;
  }
  renderTab(false);
}

/* ----- all trees ----- */
/* Runs inside a Web Worker (or, when workers are unavailable, on the page itself).  It may only use F and post. */
function treeHandler(F, post) {
  let sp = null;
  return function (msg) {
    try {
      if (msg.type === 'build') {
        sp = null;
        const t0 = Date.now(), b = F.makeBudget({ maxBits: msg.bits, maxMs: msg.ms, maxRecords: Infinity, maxInt: 4096 });
        let last = t0;
        const s = new F.TreeSpace(F.parse(msg.key, 1e9), b, { maxNodes: 1500000, onProgress: n => { const t = Date.now(); if (t - last > 150) { last = t; post({ type: 'progress', job: msg.job, nodes: n }); } } });
        b.maxMs = Infinity;
        const sp1 = t => { let u = null; try { u = s.specialTree(t); } catch (_) {} return u ? s.plain(u, msg.cap) : null; };
        const out = { type: 'built', job: msg.job, total: s.total.toString(), heights: s.heights().map(r => ({ h: r.h, n: r.n.toString() })), nodes: s.nodes.size, meek: sp1('meek'), short: sp1('short'), ms: Date.now() - t0 };
        sp = s; post(out);
      } else if (msg.type === 'list' && sp) {
        const trees = [];
        for (let i = 0; i < msg.limit; i++) {
          const j = BigInt(msg.offset + i);
          if (msg.h === null) { if (j >= sp.total) break; trees.push(sp.plain(sp.treeLE(sp.root, j), msg.cap)); }
          else { const row = sp.root.le, k = msg.h - sp.root.lo, n = row[k] - (k ? row[k - 1] : 0n); if (j >= n) break; trees.push(sp.plain(sp.tree(sp.root, msg.h, j), msg.cap)); }
        }
        post({ type: 'trees', job: msg.job, h: msg.h, offset: msg.offset, trees });
      }
    } catch (e) {
      post({ type: 'error', job: msg.job, kind: e && e.kind ? e.kind : 'other', bits: e && e.info ? e.info.bits : undefined, message: String(e && e.message) });
    }
  };
}
const A = { key: null, data: null, state: 'idle', err: null, labels: false, ms: 5000, hsel: null, items: [], more: false, job: 0, w: null, local: null, noWorker: false, nodes: 0, t0: 0, tick: 0, kill: 0 };
const ALL_MS = [[5000, '5 s'], [30000, '30 s'], [60000, '1 min'], [300000, '5 min']];
const DRAWCAP = 400, LABELCAP = 48;
function allWorker() {
  if (A.w || A.noWorker) return;
  try {
    const src = document.getElementById('fc-engine').textContent + '\n;var __h=(' + treeHandler.toString() + ')(self.Fus,function(m){postMessage(m);});onmessage=function(e){__h(e.data);};';
    A.w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
    A.w.onmessage = e => onAllMsg(e.data);
    A.w.onerror = () => { A.w = null; A.noWorker = true; if (A.state === 'run') allStart(); };
  } catch (_) { A.w = null; A.noWorker = true; }
}
function allSend(msg) {
  allWorker();
  if (A.w) { A.w.postMessage(msg); return; }
  if (!A.local) A.local = treeHandler(F, mm => setTimeout(() => onAllMsg(mm), 0));
  setTimeout(() => A.local(msg), 40);
}
function allStop() {                             /* abandon a running count */
  clearInterval(A.tick); clearTimeout(A.kill);
  if (A.state !== 'run') return;
  A.job++; A.state = 'idle'; A.key = null;
  if (A.w) { A.w.terminate(); A.w = null; }
}
function allStart() {
  const c = C.c; clearInterval(A.tick); clearTimeout(A.kill);
  if (A.w && A.state === 'run') { A.w.terminate(); A.w = null; }
  A.key = key(c.r) + '|' + LIMIT; A.data = null; A.err = null; A.state = 'run'; A.items = []; A.hsel = null; A.nodes = 0; A.t0 = Date.now();
  const job = ++A.job; allWorker();
  const ms = A.w ? A.ms : Math.min(A.ms, 5000);    /* without a worker the page itself is busy: keep it short */
  allSend({ type: 'build', job, key: key(c.r), bits: LIMIT, ms, cap: DRAWCAP });
  if (A.w) {
    A.tick = setInterval(allPaint, 500);
    A.kill = setTimeout(() => { if (A.job !== job || A.state !== 'run') return; A.w.terminate(); A.w = null; onAllMsg({ type: 'error', job, kind: 'time' }); }, ms + 1500);
  }
}
function onAllMsg(d) {
  if (d.job !== A.job) return;
  if (d.type === 'progress') { A.nodes = d.nodes; return; }
  if (d.type === 'built') { clearInterval(A.tick); clearTimeout(A.kill); A.state = 'done'; A.data = d; allList(0); return; }
  if (d.type === 'trees') { A.items = d.offset ? A.items.concat(d.trees) : d.trees; A.more = false; if (C.tab === 'all') allPaint(); return; }
  if (d.type === 'error') { clearInterval(A.tick); clearTimeout(A.kill); A.state = 'err'; A.err = d; if (C.tab === 'all') allPaint(); }
}
function allPage() { return A.labels ? 12 : 60; }
function allList(offset) { A.more = offset > 0; allSend({ type: 'list', job: A.job, h: A.hsel, offset, limit: allPage(), cap: DRAWCAP }); }
function renderAll() {
  const c = C.c;
  if (A.key !== key(c.r) + '|' + LIMIT || A.state === 'idle') allStart();
  allPaint();
}
const big = s => { const f = fmtInt(BigInt(s)); return m(f.tex, f.plain); };
/* one tree, from its plain form: a bare shape, or with every value written out */
function expand(pl) { const mk = i => { const r = pl.nodes[i]; return r[1] < 0 ? { key: r[0], kids: [] } : { key: r[0], kids: [mk(r[1]), mk(r[2])] }; }; return mk(0); }
function shapeSvg(pl) {
  const pts = [], lines = []; let leaf = 0;
  const lay = (n, d) => { let x; if (!n.kids.length) x = leaf++; else { const a = lay(n.kids[0], d + 1), b = lay(n.kids[1], d + 1); x = (a + b) / 2; lines.push([x, d, a, d + 1], [x, d, b, d + 1]); } pts.push([x, d, !n.kids.length]); return x; };
  lay(expand(pl), 0);
  const ux = leaf <= 24 ? 11 : Math.max(3, 264 / leaf), uy = leaf <= 24 ? 17 : 14, r = Math.max(1.1, Math.min(3, ux * 0.3)), pad = 6;
  const W = (leaf - 1) * ux + 2 * pad, H = pl.h * uy + 2 * pad, X = x => (pad + x * ux).toFixed(1), Y = y => pad + y * uy;
  let s = '<svg class="fc-shape" viewBox="0 0 ' + W.toFixed(1) + ' ' + H + '" width="' + W.toFixed(0) + '" height="' + H + '">';
  for (const l of lines) s += '<line x1="' + X(l[0]) + '" y1="' + Y(l[1]) + '" x2="' + X(l[2]) + '" y2="' + Y(l[3]) + '"/>';
  for (const q of pts) s += '<circle cx="' + X(q[0]) + '" cy="' + Y(q[1]) + '" r="' + (q[2] ? r * 0.8 : r) + '"' + (q[2] ? ' class="lf"' : '') + '/>';
  return s + '</svg>';
}
function labelTree(pl) {
  const root = expand(pl), val = n => n.q || (n.q = F.parse(n.key, 1e9));
  const items = layoutTree(root, n => n.kids, n => fmt(val(n)).w), byKey = new Map(items.map(it => [it.key, it]));
  let x0 = Infinity, x1 = -Infinity;
  for (const it of items) { x0 = Math.min(x0, it.x - it.w / 2); x1 = Math.max(x1, it.x + it.w / 2); }
  const RY = 46, W = x1 - x0 + 12, H = pl.h * RY + 34, X = it => it.x - x0 + 6, Y = it => it.depth * RY + 17;
  let s = '<div class="fc-ltree" style="width:' + W.toFixed(0) + 'px;height:' + H + 'px"><svg width="' + W.toFixed(0) + '" height="' + H + '">';
  for (const it of items) if (it.parentKey !== null) { const q = byKey.get(it.parentKey); s += '<line x1="' + X(q).toFixed(1) + '" y1="' + Y(q) + '" x2="' + X(it).toFixed(1) + '" y2="' + Y(it) + '"/>'; }
  s += '</svg>';
  for (const it of items) s += '<div class="tv-node' + (it.n.kids.length ? '' : ' leaf') + (it.key === '' ? ' root' : '') + '" style="transform:translate(' + X(it).toFixed(1) + 'px,' + Y(it) + 'px) translate(-50%,-50%)">' + mq(val(it.n)) + '</div>';
  return s + '</div>';
}
function treeCard(pl, tag) {
  const n = BigInt(pl.size), badges = (pl.meek ? '<b class="mk">meek tree</b>' : '') + (pl.short ? '<b class="sh">shortest tree</b>' : '');
  let body;
  if (!pl.nodes) body = '<div class="fc-toobig">Too large to draw</div>';
  else if (A.labels && n <= BigInt(LABELCAP)) body = labelTree(pl);
  else body = shapeSvg(pl) + (A.labels ? '<div class="fc-toobig">Too large for labels</div>' : '');
  return '<figure class="fc-tree' + (pl.meek ? ' meek' : '') + (pl.short ? ' short' : '') + '">' + body + '<figcaption>' + (tag ? tag + ' · ' : '') + 'height ' + pl.h + ' · ' + big(pl.size) + (n === 1n ? ' fusion' : ' fusions') + badges + '</figcaption></figure>';
}
function allPaint() {
  if (C.tab !== 'all' || !C.c) return;
  const r = C.c.r, old = pane.querySelector('.fc-all'), top = old ? old.scrollTop : 0;
  const msSel = '<label class="fc-allms"><span class="am-label">Time limit</span> <select class="am-input" id="allMs">' + ALL_MS.map(o => '<option value="' + o[0] + '"' + (o[0] === A.ms ? ' selected' : '') + '>' + o[1] + '</option>').join('') + '</select></label>';
  const next = ALL_MS.find(o => o[0] > A.ms);
  if (A.state === 'run') {
    cap.innerHTML = 'All trees of ' + mq(r) + '.';
    pane.innerHTML = '<div class="fc-all"><div class="fc-allbar">' + msSel + '</div><p class="fc-wait">Counting the trees… ' + Math.floor((Date.now() - A.t0) / 1000) + ' s' + (A.nodes ? ', ' + nf(A.nodes) + ' different numbers met so far' : '') + '. <button class="fc-link" data-all="stop">Stop</button></p></div>';
    return;
  }
  if (A.state === 'err') {
    const e = A.err; let t;
    if (e.kind === 'time') t = 'Stopped at the time limit of ' + ALL_MS.find(o => o[0] === A.ms)[1] + ' before all the trees were counted.' + (A.noWorker ? ' (This browser gives the page no background thread, so the limit stays at 5 s.)' : next ? ' <button class="fc-link" data-all="ms" data-ms="' + next[0] + '">Try ' + next[1] + '</button>' : '');
    else if (e.kind === 'stopped') t = 'Stopped. <button class="fc-link" data-all="again">Start again</button>';
    else if (e.kind === 'bits') t = 'These trees cannot be listed: some of them are taller than ' + nf(LIMIT) + ' levels, the bit limit.' + raise({ kind: 'bits' });
    else if (e.kind === 'work') t = 'Stopped: more than 1,500,000 different numbers occur in these trees.';
    else if (e.kind === 'integer' || e.kind === 'input-bits') t = limitText(new F.LimitError(e.kind));
    else t = 'Something went wrong: ' + esc(e.message || '');
    cap.innerHTML = 'All trees of ' + mq(r) + '.';
    pane.innerHTML = '<div class="fc-all"><div class="fc-allbar">' + msSel + '</div><p class="fc-limit">' + t + '</p></div>';
    return;
  }
  const d = A.data; if (!d) return;
  const total = BigInt(d.total), hs = d.heights, one = total === 1n;
  cap.innerHTML = (one ? 'The only tree of ' : 'All ' + big(d.total) + ' trees of ') + mq(r) + (hs.length > 1 ? ', of heights ' + m(hs[0].h + '\\le h\\le ' + hs[hs.length - 1].h, hs[0].h + ' to ' + hs[hs.length - 1].h) : ', ' + (one ? 'of' : 'all of') + ' height ' + m(String(hs[0].h))) + '. Left and right are not told apart.';
  let h = '<div class="fc-all"><div class="fc-allbar"><span class="am-seg"><button class="am-btn" data-all="view" data-v="0" aria-pressed="' + !A.labels + '">Shapes</button><button class="am-btn" data-all="view" data-v="1" aria-pressed="' + A.labels + '">Labels</button></span>' + msSel + '</div>';
  if (hs.length > 1) {
    h += '<div class="fc-hts"><span class="am-label">Height</span><button class="fc-chip' + (A.hsel === null ? ' hit' : '') + '" data-all="h" data-h="">all</button>';
    for (const x of hs) h += '<button class="fc-chip' + (A.hsel === x.h ? ' hit' : '') + '" data-all="h" data-h="' + x.h + '">' + m(String(x.h)) + ' <small>' + big(x.n) + '</small></button>';
    h += '</div>';
  }
  const inSel = A.hsel === null ? total : BigInt(hs.find(x => x.h === A.hsel).n), allShown = BigInt(A.items.length) >= inSel;
  h += '<p class="fc-note">The <span class="fc-key mk">meek tree</span> is unique: its rule fixes both children at every node. ' + (hs[hs.length - 1].n === '1' ? 'Here it is the only tallest tree.' : 'It is one of the ' + big(hs[hs.length - 1].n) + ' tallest.') + ' The <span class="fc-key sh">shortest tree</span> marked is the one in the Shortest tab, ' + (hs[0].n === '1' ? 'the only one' : 'one of ' + big(hs[0].n)) + ' of the least height.</p>';
  if (!(A.hsel === null && allShown) && (d.meek || d.short)) {
    h += '<div class="fc-grid pin">' + (d.short ? treeCard(d.short, 'Shortest tab') : '') + (d.meek ? treeCard(d.meek, 'Meek') : '') + '</div>';
  }
  h += '<div class="fc-grid">' + A.items.map((t, i) => treeCard(t, '#' + (i + 1))).join('') + '</div>';
  if (!allShown) h += '<p class="fc-more">' + nf(A.items.length) + ' of ' + big(inSel.toString()) + ' shown. ' + (A.more ? 'Loading…' : '<button class="fc-link" data-all="more">Show ' + allPage() + ' more</button>') + '</p>';
  pane.innerHTML = h + '</div>';
  pane.querySelector('.fc-all').scrollTop = top;
}
function allClick(t) {
  const a = t.getAttribute('data-all');
  if (a === 'stop') { allStop(); A.state = 'err'; A.err = { kind: 'stopped' }; A.key = key(C.c.r) + '|' + LIMIT; allPaint(); }
  else if (a === 'again') allStart(), allPaint();
  else if (a === 'ms') { A.ms = Number(t.getAttribute('data-ms')); allStart(); allPaint(); }
  else if (a === 'view') { const v = t.getAttribute('data-v') === '1'; if (v !== A.labels) { A.labels = v; if (A.items.length > allPage()) A.items = A.items.slice(0, allPage()); allPaint(); } }
  else if (a === 'h') { const v = t.getAttribute('data-h'); A.hsel = v === '' ? null : Number(v); A.items = []; allList(0); }
  else if (a === 'more' && !A.more) { allList(A.items.length); allPaint(); }
}

/* ----- shared programs: every value once, on the number line ----- */
/* Runs inside a Web Worker (or on the page itself when workers are unavailable).  It may only use F and post. */
function fewHandler(F, post) {
  return function (msg) {
    try {
      const b = F.makeBudget({ maxBits: msg.bits, maxMs: msg.ms, maxRecords: Infinity });
      const r = F.fewest(F.parse(msg.key, 1e9), b);
      post({ type: 'few', job: msg.job, exact: r.exact, lower: r.lower, prog: r.prog.map(g => [F.key(g.v), F.key(g.a), F.key(g.b)]) });
    } catch (e) {
      post({ type: 'error', job: msg.job, kind: e && e.kind ? e.kind : 'other', bits: e && e.info ? e.info.bits : undefined, message: String(e && e.message) });
    }
  };
}
const S = { src: 'few', progs: {}, key: null, state: 'idle', ms: 5000, job: 0, w: null, noWorker: false, kill: 0, cur: null, mark: null, els: null };
const SH_DRAW = 250, SH_ROW = 58;
function shStop() {
  clearTimeout(S.kill);
  if (S.state !== 'run') return;
  S.job++; S.state = 'idle'; S.key = null;
  if (S.w) { S.w.terminate(); S.w = null; }
}
function shDone(d) {
  if (d.job !== S.job) return;
  clearTimeout(S.kill); S.state = 'done';
  if (d.type === 'few') S.progs.few = { prog: d.prog.map(g => ({ v: F.parse(g[0], 1e9), a: F.parse(g[1], 1e9), b: F.parse(g[2], 1e9) })), exact: d.exact, lower: d.lower };
  else S.progs.few = { err: d };
  if (C.tab === 'shared' && S.src === 'few') renderShared();
}
function shStart() {
  const c = C.c; shStop();
  S.key = key(c.r) + '|' + LIMIT + '|' + S.ms; S.state = 'run'; delete S.progs.few;
  const job = ++S.job, msg = { job, key: key(c.r), bits: LIMIT, ms: S.ms };
  if (!S.w && !S.noWorker) {
    try {
      const src = document.getElementById('fc-engine').textContent + '\n;var __h=(' + fewHandler.toString() + ')(self.Fus,function(m){postMessage(m);});onmessage=function(e){__h(e.data);};';
      S.w = new Worker(URL.createObjectURL(new Blob([src], { type: 'text/javascript' })));
      S.w.onmessage = e => shDone(e.data);
      S.w.onerror = () => { S.w = null; S.noWorker = true; if (S.state === 'run') shStart(); };
    } catch (_) { S.w = null; S.noWorker = true; }
  }
  if (S.w) {
    S.w.postMessage(msg);
    S.kill = setTimeout(() => { if (S.job !== job || S.state !== 'run') return; S.w.terminate(); S.w = null; shDone({ type: 'error', job, kind: 'time' }); }, S.ms + 2500);
  } else {
    msg.ms = Math.min(S.ms, 1500);
    setTimeout(() => fewHandler(F, mm => setTimeout(() => shDone(mm), 0))(msg), 40);
  }
}
function shProgram() {                           /* {prog, ...} | {err} | null while the search runs */
  const c = C.c;
  if (S.src === 'few') {
    if (S.key !== key(c.r) + '|' + LIMIT + '|' + S.ms || S.state === 'idle') shStart();
    return S.progs.few || null;
  }
  let p = S.progs[S.src];
  if (!p) {
    try { p = { prog: F.collapse(c.r, S.src, bud(1500), 20000) }; } catch (e) { p = { err: e }; }
    p.tree = countFusions(c.r, S.src);
    S.progs[S.src] = p;
  }
  return p;
}
const toNum = q => { const sc = 1n << 40n; return Number(q.n * sc / q.d) / 2 ** 40; };
const count = (n, one, many) => nf(n) + ' ' + (n === 1 ? one : many);
function renderShared() {
  const c = C.c, r = c.r, p = shProgram();
  const seg = '<span class="am-seg">' + [['few', 'Fewest'], ['short', 'Shortest'], ['meek', 'Meek']].map(o => '<button class="am-btn" data-sh="' + o[0] + '" aria-pressed="' + (S.src === o[0]) + '">' + o[1] + '</button>').join('') + '</span>';
  const frame = (side, pic) => { pane.innerHTML = '<div class="shp"><div class="sh-side"><div class="sh-bar">' + seg + '</div>' + side + '</div><div class="sh-pic">' + pic + '</div></div>'; };
  const msg = t => '<div class="fc-msg"><div>' + t + '</div></div>';
  C.view = null; S.cur = null; S.mark = null;
  const sig = m('\\sigma(r)');
  if (!p) {
    cap.innerHTML = 'Looking for a program for ' + mq(r) + ' with the fewest fusions.';
    frame('<p class="fc-note">Searching, for at most ' + ALL_MS.find(x => x[0] === S.ms)[1] + '.</p>', msg('<span class="fc-wait">Searching…</span>'));
    return;
  }
  if (p.err) {
    const e = p.err;
    cap.innerHTML = '';
    frame('', msg((S.src === 'meek' && e.kind === 'bits' ? 'The meek tree of ' + mq(r) + ' contains numbers too close together to write down, so its values cannot be listed.' :
      e.kind === 'work' && S.src !== 'few' ? 'This tree has more than ' + nf(20000) + ' different values. That is too many to list.' :
      e.kind === 'other' ? 'Something went wrong: ' + esc(e.message) : limitText(e instanceof F.LimitError ? e : new F.LimitError(e.kind, { bits: e.bits }))) +
      (S.src !== 'short' ? ' <button class="fc-link" data-sh="short">Use the shortest tree instead</button>' : '')));
    return;
  }
  const prog = p.prog, N = prog.length, fus = count(N, 'fusion', 'fusions');
  if (S.src === 'few') {
    cap.innerHTML = p.exact ? 'Fewest fusions for ' + mq(r) + ': ' + m('\\sigma(r)=' + N) + '. No program with sharing uses fewer.' :
      'A program for ' + mq(r) + ' with ' + fus + '. The search stopped early, so all that is proved is ' + m(p.lower + '\\le\\sigma(r)\\le ' + N) + '.' +
      (S.ms < 300000 ? ' <button class="fc-link" data-sh="longer">Search longer</button>' : '');
  } else {
    const t = p.tree, name = S.src === 'meek' ? 'The meek tree' : 'The shortest tree';
    cap.innerHTML = name + ' of ' + mq(r) + ' with equal values merged: ' + fus +
      (t === null || t === undefined ? '' : t === BigInt(N) ? ', the same as the tree, which repeats nothing' : ' instead of ' + (t.toString().length > 15 ? 'about ' + m('10^{' + (t.toString().length - 1) + '}') : nf(t))) + '.';
  }
  if (N > SH_DRAW) { frame('', msg('This program has ' + fus + '. That is too many to draw.')); return; }
  /* v_0 = 0, then the gates in increasing order */
  const idx = new Map([['0', 0]]); prog.forEach((g, i) => idx.set(key(g.v), i + 1));
  const rows = [{ v: Q(0) }].concat(prog.map(g => ({ v: g.v, a: idx.get(key(g.a)), b: idx.get(key(g.b)) })));
  S.cur = rows;
  let list = '<ol class="sh-list"><li data-i="0">' + m('v_{0}=0') + '<small>given</small></li>';
  for (let i = 1; i <= N; i++) list += '<li data-i="' + i + '">' + m('v_{' + i + '}=v_{' + rows[i].a + '}\\sim v_{' + rows[i].b + '}=' + fmt(rows[i].v).tex, 'v' + i + ' = v' + rows[i].a + ' ~ v' + rows[i].b + ' = ' + fmt(rows[i].v).plain) + '</li>';
  frame(list + '</ol>', '');
  const pic = pane.querySelector('.sh-pic');
  const view = C.view = new TreeView(pic);
  const pw = pic.clientWidth || 700, ph = pic.clientHeight || 420, xmax = toNum(r);
  const XS = Math.max(170, Math.min(1400, N * SH_ROW * (pw / ph) / xmax));
  const items = rows.map((g, i) => {
    const f = fmt(g.v), tall = f.tex.indexOf('\\frac') >= 0;
    return { key: String(i), parentKey: null, x: toNum(g.v) * XS, y: (N - i) * SH_ROW, w: f.w, hh: tall ? 19 : 14,
      html: m(f.tex, f.plain) + '<span class="sh-ix">' + m('v_{' + i + '}', 'v' + i) + '</span>', cls: i === N ? 'root' : i === 0 ? 'leaf' : '',
      title: i ? 'v' + i + ' = v' + g.a + ' ~ v' + g.b : 'v0 = 0, given' };
  });
  /* edges: the smaller input climbs first and enters from the left; the larger one runs right first and enters from below.
     Every arrowhead is horizontal or vertical and points straight at the result.
     A number fused with itself therefore sends both, and they enclose a lens. */
  const n1 = x => x.toFixed(1);
  /* An input too close in x for its usual route.  Where the two nodes overlap in x: a plain vertical arrow, at x = vert().
     The left side of a result belongs to its smaller input and the underside to its larger input, always. */
  const vert = (p, z, want) => {
    const lo = Math.max(p.x - p.w / 2, z.x - z.w / 2) + 4, hi = Math.min(p.x + p.w / 2, z.x + z.w / 2) - 4;
    return lo <= hi ? Math.min(hi, Math.max(lo, z.x + want)) : null;
  };
  let svg = '<defs><marker id="shA" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path class="sh-head" d="M0 1L10 5L0 9z"/></marker>' +
    '<marker id="shB" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path class="sh-head on" d="M0 1L10 5L0 9z"/></marker></defs>';
  const base = N * SH_ROW + 52;
  for (const it of items) svg += '<path class="sh-drop" d="M' + n1(it.x) + ' ' + (it.y + it.hh) + 'V' + base + '"/>';
  for (let i = 1; i <= N; i++) {
    const z = items[i], a = items[rows[i].a], b = items[rows[i].b];
    const nearA = z.x - z.w / 2 - a.x <= 16, nearB = z.x - (b.x + b.w / 2) <= 16, yb = z.y + z.hh + 2;
    let xa = nearA ? vert(a, z, -z.w / 4) : null, xb = nearB ? vert(b, z, nearA ? z.w / 6 : 0) : null;
    if (xa !== null && xb !== null && xb - xa < 10) { xa = Math.max(Math.max(a.x - a.w / 2, z.x - z.w / 2) + 4, xb - 10); xb = Math.min(Math.min(b.x + b.w / 2, z.x + z.w / 2) - 4, xa + 10); }
    let d;
    if (xa !== null) d = 'M' + n1(xa) + ' ' + (a.y - a.hh) + 'V' + yb;
    else { const xs = Math.min(a.x, z.x - z.w / 2 - 12); d = 'M' + n1(xs) + ' ' + (a.y - a.hh) + 'Q' + n1(xs) + ' ' + z.y + ' ' + n1(z.x - z.w / 2 - 2) + ' ' + z.y; }
    svg += '<path class="sh-edge" data-g="' + i + '" marker-end="url(#shA)" d="' + d + '"/>';
    if (xb !== null) d = 'M' + n1(xb) + ' ' + (b.y - b.hh) + 'V' + yb;
    else { const xe = Math.min(z.x + z.w / 2 - 5, Math.max(z.x, b.x + b.w / 2 + 10)); d = 'M' + n1(b.x + b.w / 2) + ' ' + b.y + 'Q' + n1(xe) + ' ' + b.y + ' ' + n1(xe) + ' ' + yb; }
    svg += '<path class="sh-edge" data-g="' + i + '" marker-end="url(#shA)" d="' + d + '"/>';
  }
  /* the number line under the picture */
  svg += '<path class="sh-axis" d="M-24 ' + base + 'H' + n1(xmax * XS + 24) + '"/>';
  for (const it of items) svg += '<path class="sh-tick" d="M' + n1(it.x) + ' ' + (base - 5) + 'v10"/>';
  const halves = Math.floor(xmax * 2 + 1e-9), every = Math.max(1, Math.ceil(46 / (XS / 2)));
  for (let h = 0; h <= halves; h += every) {
    const q = Q(BigInt(h), 2n), f = fmt(q);
    svg += '<path class="sh-axis" d="M' + n1(h / 2 * XS) + ' ' + (base - 3) + 'v6"/>';
    items.push({ key: 'ax' + h, parentKey: null, x: h / 2 * XS, y: base + 22, w: f.w, html: m(f.tex, f.plain), cls: 'sh-ax' });
  }
  view.render(items, { svg });
  view.fit(false);
  view.onNode = k => { if (/^\d+$/.test(k)) shMark(Number(k), true); };
  view.onBg = () => shMark(null, true);
  S.els = { pic, list: pane.querySelector('.sh-list') };
  const over = e => { const t = e.target.closest('.tv-node[data-key],li[data-i]'); if (!t) return; const k = t.getAttribute('data-i') || t.getAttribute('data-key'); if (/^\d+$/.test(k)) shMark(Number(k), false, t.tagName === 'LI'); };
  pane.querySelector('.shp').addEventListener('mouseover', over);
  pane.querySelector('.shp').addEventListener('mouseleave', () => shMark(S.pin === undefined ? null : S.pin, false, true));
  S.els.list.addEventListener('click', e => { const t = e.target.closest('li[data-i]'); if (t) shMark(Number(t.getAttribute('data-i')), true, true); });
  S.pin = null;
}
/* highlight gate i with its two inputs, in the picture and in the listing */
function shMark(i, pin, fromList) {
  if (!S.cur || !S.els) return;
  if (pin) S.pin = i;
  const g = i === null ? null : S.cur[i], ins = g && i ? [g.a, g.b] : [];
  S.els.pic.querySelectorAll('.tv-node').forEach(d => {
    const k = d.getAttribute('data-key'), n = /^\d+$/.test(k) ? Number(k) : -1;
    d.classList.toggle('hit', n === i); d.classList.toggle('pick', n !== i && ins.indexOf(n) >= 0);
    d.classList.toggle('dim', i !== null && n >= 0 && n !== i && ins.indexOf(n) < 0);
  });
  S.els.pic.querySelectorAll('.sh-edge').forEach(e => {
    const on = Number(e.getAttribute('data-g')) === i;
    e.classList.toggle('on', on); e.classList.toggle('dim', i !== null && i > 0 && !on); e.setAttribute('marker-end', 'url(#' + (on ? 'shB' : 'shA') + ')');
  });
  S.els.list.querySelectorAll('li').forEach(li => {
    const n = Number(li.getAttribute('data-i'));
    li.classList.toggle('on', n === i); li.classList.toggle('in', n !== i && ins.indexOf(n) >= 0);
    if (n === i && !fromList && li.scrollIntoView) li.scrollIntoView({ block: 'nearest' });
  });
}
function shClick(t) {
  const a = t.getAttribute('data-sh');
  if (a === 'longer') { const j = ALL_MS.findIndex(x => x[0] === S.ms); S.ms = ALL_MS[Math.min(ALL_MS.length - 1, j + 1)][0]; }
  else S.src = a;
  renderShared();
}

/* ----- digit test ----- */
const MAXROWS = 300;
function renderDigits() {
  C.dtotal = 0;
  if (!C.c) return;
  const c = C.c, r = c.r;
  if (r.n < 0n) return message('Negative numbers have no digit test: the next fusible number is ' + m('0') + '.');
  const n = F.floorQ(r);
  if (n > BigInt(F.DEFAULTS.maxInt)) return message('The integer part is beyond this page’s limit for the step-by-step view.');
  const dy = F.isDyadic(r), strict = C.dmode === 'strict' || !dy;
  let h = '<div class="fc-digits"><div class="fc-ctl"><span class="am-seg">' +
    '<button class="am-btn" data-dm="weak" aria-pressed="' + (!strict) + '"' + (dy ? '' : ' disabled') + '>Membership</button>' +
    '<button class="am-btn" data-dm="strict" aria-pressed="' + strict + '">Strict successor</button></span>' +
    '<button class="am-btn" data-ds="back">Back</button><button class="am-btn" data-ds="step">Step</button><button class="am-btn" data-ds="play">Play</button><button class="am-btn" data-ds="all">All</button></div>';
  if (!strict && r.d === 1n) {
    pane.innerHTML = h + '<p>Start from ' + m('0') + '. Every positive integer is fusible since ' + m('n=(n-\\tfrac12)\\sim(n-\\tfrac12)') + ', so membership needs no digits here. Choose <em>Strict successor</em> to see the digits at work.</p></div>';
    return;
  }
  const N = Number(n), pos = F.deficitBits(r, strict, MAXROWS + 1);
  let tr;
  try { tr = F.trace(N, pos, bud(), MAXROWS); } catch (e) { pane.innerHTML = h + '<p class="fc-limit">' + limitText(e) + '</p></div>'; return; }
  const rows = tr.rows, total = rows.length + (tr.rejectedAt !== undefined ? 1 : 0);
  const shown = Math.max(0, Math.min(C.dstep, total)); C.dtotal = total;
  /* the deficit in binary */
  const last = pos.length ? pos[Math.min(pos.length, rows.length + 1) - 1] : 0, L = Math.min(last, 96), set = new Set(pos);
  let bits = '';
  for (let j = 1; j <= L; j++) {
    const one = set.has(j), idx = one ? pos.indexOf(j) : -1;
    bits += one ? (idx < Math.min(shown, rows.length) ? '<b>1</b>' : '1') : '<i>0</i>';
  }
  const more = last > L || strict || pos.length > rows.length + 1;
  h += '<p>' + m('r=' + (N + 1) + '-D') + ' with ' + m('D=') + ' <span class="fc-bits">0.' + bits + (more ? '…' : '') + '</span>' + m('{}_2') +
    (strict ? ' <span class="fc-note">(the expansion that never ends' + (dy ? ', so it finishes with ones' : '') + ')</span>' : '') + '</p>';
  h += '<p class="fc-note">A pointer starts at ' + m(String(N)) + ' and reads the ones of ' + m('D') + ' from the left. At a limit it moves left by the digit it reads. At an isolated number it steps to the previous fusible number and the unread digits count double. At ' + m('0') + ' it may read one last digit.</p>';
  h += lineSvg(N, rows, shown);
  h += '<table><tr><th>Step</th><th>Digit read</th><th>Pointer</th><th>Kind</th><th>Moves to</th></tr>';
  for (let i = 0; i < Math.min(shown, rows.length); i++) {
    const w = rows[i];
    h += '<tr' + (i === shown - 1 ? ' class="now"' : '') + '><td>' + (i + 1) + '</td><td>' + m('2^{-' + w.pos + '}') + (w.seen !== w.pos ? ' <span class="fc-note">counts as ' + m('2^{-' + w.seen + '}') + '</span>' : '') + '</td><td>' + mq(w.state) + '</td><td>' +
      (w.kind === 'limit' ? 'limit' : w.kind === 'isolated' ? 'isolated' : 'zero') + '</td><td>' + (w.next ? mq(w.next) : 'used up') + '</td></tr>';
  }
  if (tr.rejectedAt !== undefined && shown > rows.length) h += '<tr class="rej now"><td>' + (rows.length + 1) + '</td><td>' + m('2^{-' + pos[tr.rejectedAt] + '}') + '</td><td colspan="3">no digit can be read: the test is used up</td></tr>';
  h += '</table>';
  if (shown >= total) {
    const pre = k => { let p = Q(0); for (let i = 0; i < k; i++) p = add(p, F.pow2(-pos[i])); return sub(Q(BigInt(N + 1)), p); };
    if (tr.cut) h += '<p class="fc-limit">Stopped after ' + MAXROWS + ' steps, the display limit. The test is not used up yet, so the answer has more than ' + pos[MAXROWS - 1] + ' binary places.</p>';
    else if (!strict) h += tr.accepted ? '<p>Every digit was read, so ' + m('r') + ' is fusible.</p>' :
      '<p>' + m('D') + ' has a digit left that cannot be read, so ' + m('r') + ' is not fusible. Keeping only the digits that were read gives the next fusible number, ' + mq(pre(tr.rejectedAt)) + '.</p>';
    else if (tr.rejectedAt !== undefined) h += '<p>The test is used up. Keeping only the digits that were read gives the next fusible number above ' + m('r') + ': ' + m('s(r)=' + fmt(pre(tr.rejectedAt)).tex, fmt(pre(tr.rejectedAt)).plain) + '.</p>';
  }
  pane.innerHTML = h + '</div>';
}
function lineSvg(N, rows, shown) {
  const W = 720, x = v => 24 + (W - 48) * (Number(v.n * 1000000n / v.d) / 1e6) / Math.max(N, 1);
  if (N < 1) return '';
  let s = '<svg class="fc-line" viewBox="0 0 ' + W + ' 74" preserveAspectRatio="xMinYMid meet"><line x1="24" y1="50" x2="' + (W - 24) + '" y2="50" stroke="#B8AB8A"/>';
  for (let i = 0; i <= N && N <= 40; i++) s += '<line x1="' + x(Q(i)) + '" y1="45" x2="' + x(Q(i)) + '" y2="55" stroke="#8A7D66"/><text x="' + x(Q(i)) + '" y="70" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#8A7D66">' + i + '</text>';
  const k = Math.min(shown, rows.length);
  for (let i = 0; i < k; i++) {
    const a = x(rows[i].state), b = rows[i].next ? x(rows[i].next) : a, rr = Math.max(2, (a - b) / 2);
    if (rows[i].next) s += '<path d="M' + a + ' 50 A' + rr + ' ' + Math.min(rr, 38) + ' 0 0 0 ' + b + ' 50" fill="none" stroke="' + (rows[i].kind === 'limit' ? '#5C5142' : '#B85820') + '" stroke-width="1.3"' + (rows[i].kind === 'limit' ? '' : ' stroke-dasharray="4 3"') + '/>';
    s += '<circle cx="' + a + '" cy="50" r="2.6" fill="#1E1810"/>';
  }
  const cur = k === 0 ? Q(N) : rows[k - 1].next || rows[k - 1].state;
  s += '<circle cx="' + x(cur) + '" cy="50" r="5" fill="#B85820"/>';
  return s + '</svg>';
}

/* ================= game ================= */
const TARGETS = [['1', 'a warm-up'], ['9/8', 'the first number after 1'], ['5/4', ''], ['21/16', 'the first after 5/4'], ['11/8', ''], ['3/2', ''], ['49/32', 'the first after 3/2'],
  ['7/4', ''], ['2', ''], ['65/32', 'two very different trees'], ['2049/1024', 'the first after 2'], ['5/2', ''], ['3', '']];
const G = { items: null, idx: null, cur: 0, pick: null, target: null, view: null, ready: false, last: '' };
const say = $('say'), goal = $('goal'), shelf = $('shelf'), gpane = $('gpane'), statusEl = $('status');
const CAP = 260;
function gReset() { G.items = [{ v: Q(0), L: null, R: null }]; G.idx = new Map([['0', 0]]); G.cur = 0; G.pick = null; G.won = false; }
function gTree() {
  const root = { i: G.cur, kids: [] }; let count = 1; const q = [root];
  while (q.length) {
    const n = q.shift(), it = G.items[n.i];
    if (it.L === null) continue;
    if (count + 2 > CAP) { n.folded = true; continue; }
    n.kids = [{ i: it.L, kids: [] }, { i: it.R, kids: [] }]; count += 2; q.push(n.kids[0], n.kids[1]);
  }
  return root;
}
function gItems(fromA, fromB) {
  const items = layoutTree(gTree(), n => n.kids, n => fmt(G.items[n.i].v).w);
  for (const it of items) {
    const v = G.items[it.n.i].v;
    it.html = mq(v); it.item = it.n.i;
    it.cls = (v.n === 0n ? 'leaf' : '') + (it.key === '' ? ' root' : '') + (it.n.folded ? ' folded' : '') + (G.target && eq(v, G.target) ? ' hit' : '');
    it.title = it.n.folded ? 'Its tree is folded away to keep the picture small' : '';
    if (fromA !== undefined) {
      if (it.key === '') it.fromKey = '\u0000';
      else if (it.key[0] === 'L') it.fromKey = fromA === null ? '\u0000' : fromA + it.key.slice(1);
      else it.fromKey = fromB === null ? '\u0000' : fromB + it.key.slice(1);
    }
  }
  return items;
}
function gRender(fromA, fromB) {
  if (!G.view) { gpane.innerHTML = ''; G.view = new TreeView(gpane); G.view.onNode = (k, el) => { const it = G.view.items.find(t => t.key === k); gPick(it.item, k); }; G.view.onBg = () => { if (G.pick) { G.pick = null; gSay('Pick two numbers to fuse.'); gMarks(); } }; }
  G.view.render(gItems(fromA, fromB), { animate: fromA !== undefined });
  G.view.fit(fromA !== undefined);
  gMarks(); gLine();
}
function gMarks() {
  const focused = shelf.contains(document.activeElement) ? document.activeElement.closest('[data-i]') : null;
  const previousIndex = focused && focused.getAttribute('data-i');
  if (G.view) G.view.els.forEach((el, k) => el.classList.toggle('pick', !!G.pick && G.pick.path === k));
  const order = G.items.map((it, i) => i).sort((a, b) => cmp(G.items[a].v, G.items[b].v));
  shelf.innerHTML = '<span class="am-label">Yours</span>' + order.map(i => '<button class="fc-chip' + (G.pick && G.pick.i === i ? ' pick' : '') + (G.target && eq(G.items[i].v, G.target) ? ' hit' : '') + '" data-i="' + i + '">' + mq(G.items[i].v) + '</button>').join('');
  if (previousIndex !== null) {
    const again = shelf.querySelector('[data-i="' + previousIndex + '"]'); if (again) again.focus();
  }
  const n = G.items.length - 1;
  goal.innerHTML = (G.target ? 'Target ' + mq(G.target) + ' · ' : '') + n + (n === 1 ? ' fusion' : ' fusions');
  $('undoBtn').disabled = n === 0;
}
function gSay(html, win) { G.last = html; say.innerHTML = html; statusEl.classList.toggle('win', !!win); }
function gPick(i, path) {
  const v = G.items[i].v;
  if (!G.pick) { G.pick = { i, path: path === undefined ? null : path }; gSay(mq(v) + ' ' + m('\\sim') + ' ? Pick the second number. The same one again is allowed.'); gMarks(); return; }
  const a = G.pick, av = G.items[a.i].v; G.pick = null;
  const bpath = path === undefined ? null : path;
  if (!F.legal(av, v)) {
    gSay(mq(av) + ' and ' + mq(v) + ' are too far apart. A fusion needs ' + m('|a-b|<1') + '.');
    gMarks();
    for (const k of [a.path, bpath]) { const el = k !== null && G.view.els.get(k); if (el) { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); } }
    return;
  }
  const nv = F.fuse(av, v), k = key(nv), eqn = mq(av) + ' ' + m('\\sim') + ' ' + mq(v) + ' ' + m('=') + ' ' + mq(nv);
  if (G.idx.has(k)) { gSay(eqn + ', which you already have.'); gMarks(); return; }
  if (F.bitLen(nv.d) > 400) { gSay('That number would need more than 400 binary places. The game stops there.'); gMarks(); return; }
  G.items.push({ v: nv, L: a.i, R: i }); G.idx.set(k, G.items.length - 1); G.cur = G.items.length - 1;
  gSay(eqn + '.'); gRender(a.path, bpath);
  if (G.target && eq(nv, G.target)) gCheckWin();
}
function gCheckWin() {
  if (!G.target || !G.idx.has(key(G.target))) return;
  // Each stored result has one producer. Count just the distinct producers
  // reachable from the target, even after a detour or a later target change.
  const t = G.target, goalIndex = G.idx.get(key(t)), used = new Set(), stack = [goalIndex];
  while (stack.length) {
    const i = stack.pop();
    if (i === 0 || used.has(i)) continue;
    used.add(i);
    stack.push(G.items[i].L, G.items[i].R);
  }
  const n = used.size, lb = F.sigmaLower(t);
  gSay('Your construction of ' + mq(t) + ' uses ' + n + (n === 1 ? ' fusion' : ' fusions') + '. ' +
    (n === lb ? 'That is the fewest possible.' : 'At least ' + lb + ' are needed by the precision bound in ' + paper('On Fusible Numbers') + '.'), true);
}
function gSetTarget(t, quiet) {
  G.target = t; G.pick = null; if (!G.ready) return;
  gRender();
  if (G.idx.has(key(t))) gCheckWin(); else if (!quiet) gSay('New target: ' + mq(t) + '. Pick two numbers to fuse.');
}
function gHint() {
  let g = G.target; const have = v => G.idx.has(key(v));
  if (!g) return;
  if (have(g)) { gSay('You already have ' + mq(g) + '. Choose another target.'); return; }
  try {
    for (let i = 0; i < 400; i++) {
      const s = F.shortSplit(g, F.minHeight(g), bud(500));
      if (have(s.a) && have(s.b)) { gSay('Hint: make ' + mq(g) + ' ' + m('=') + ' ' + mq(s.a) + ' ' + m('\\sim') + ' ' + mq(s.b) + (eq(g, G.target) ? '.' : ', on the way to ' + mq(G.target) + '.')); return; }
      g = have(s.b) ? s.a : s.b;
    }
  } catch (_) {}
  gSay('No hint for this one.');
}
function gLine() {
  const svg = $('nl'), W = svg.clientWidth || 600; let mx = Q(1);
  for (const it of G.items) if (cmp(it.v, mx) > 0) mx = it.v;
  if (G.target && cmp(G.target, mx) > 0) mx = G.target;
  const top = Number(mx.n) / Number(mx.d) + 0.25, x = v => 20 + (W - 40) * (Number(v.n) / Number(v.d)) / top;
  let s = '<line x1="20" y1="22" x2="' + (W - 20) + '" y2="22" stroke="#B8AB8A"/>';
  for (let i = 0; i <= top * 2; i++) { const xx = x(Q(i, 2)); s += '<line x1="' + xx + '" y1="' + (i % 2 ? 19 : 17) + '" x2="' + xx + '" y2="' + (i % 2 ? 25 : 27) + '" stroke="#8A7D66"/>' + (i % 2 ? '' : '<text x="' + xx + '" y="42" text-anchor="middle" font-family="JetBrains Mono, monospace" font-size="11" fill="#8A7D66">' + i / 2 + '</text>'); }
  if (G.target) { const xx = x(G.target); s += '<path d="M' + xx + ' 15 l-5 -9 h10 z" fill="#B85820"/>'; }
  for (const it of G.items) s += '<circle cx="' + x(it.v) + '" cy="22" r="3.2" fill="#1E1810"/>';
  s += '<circle cx="' + x(G.items[G.cur].v) + '" cy="22" r="6" fill="none" stroke="#B85820" stroke-width="1.4"/>';
  svg.setAttribute('viewBox', '0 0 ' + W + ' 50'); svg.innerHTML = s;
}
function gInit() {
  if (G.ready) return;
  G.ready = true; gReset(); gRender(); gSay('You have ' + m('0') + '. Pick two numbers to fuse; to start, click ' + m('0') + ' twice.');
}

/* ================= wiring ================= */
function setMode(md) {
  document.body.setAttribute('data-mode', md);
  document.querySelectorAll('[data-mode].am-btn').forEach(b => b.setAttribute('aria-pressed', b.getAttribute('data-mode') === md ? 'true' : 'false'));
  try { history.replaceState(null, '', md === 'game' ? '#game' : '#calc'); } catch (_) {}
  if (md === 'game') { gInit(); G.view.fit(false); gLine(); } else if (C.view) C.view.fit(false);
}
document.querySelectorAll('[data-mode].am-btn').forEach(b => b.addEventListener('click', () => setMode(b.getAttribute('data-mode'))));
const numIn = $('numIn');
const run = () => compute(numIn.value);
$('goBtn').addEventListener('click', run);
numIn.addEventListener('keydown', e => { if (e.key === 'Enter') run(); });
$('limSel').addEventListener('change', e => { LIMIT = Number(e.target.value); run(); });
document.querySelector('.fc-calc').addEventListener('click', e => {
  const t = e.target.closest('[data-challenge],[data-go],[data-tab],[data-raise],[data-dm],[data-ds],[data-all],[data-sh]'); if (!t) return;
  if (t.hasAttribute('data-challenge') && C.c && C.c.fus) {
    const x = C.c.r, k = key(x);
    tgtSel.value = TARGETS.some(a => a[0] === k) ? k : 'custom';
    customIn.hidden = tgtSel.value !== 'custom';
    if (!customIn.hidden) customIn.value = k;
    setMode('game'); gSetTarget(x);
    const first = shelf.querySelector('[data-i="0"]'); if (first) first.focus();
  }
  else if (t.hasAttribute('data-all')) allClick(t);
  else if (t.hasAttribute('data-sh')) shClick(t);
  else if (t.hasAttribute('data-go')) { numIn.value = t.getAttribute('data-go'); run(); }
  else if (t.hasAttribute('data-tab')) {
    setTab(t.getAttribute('data-tab'));
    if (t.closest('.fc-res') && window.matchMedia('(max-width:899px)').matches) {
      const active = document.querySelector('#tabSeg [aria-pressed="true"]');
      if (active) active.focus({ preventScroll:true });
      document.querySelector('.fc-view').scrollIntoView({ block:'start' });
    }
  }
  else if (t.hasAttribute('data-raise')) { LIMIT = Math.min(1000000, LIMIT * 10); $('limSel').value = String(LIMIT); run(); }
  else if (t.hasAttribute('data-dm')) { C.dmode = t.getAttribute('data-dm'); C.dstep = Infinity; clearInterval(C.timer); renderDigits(); }
  else if (t.hasAttribute('data-ds')) {
    const a = t.getAttribute('data-ds'), tot = C.dtotal || 0; clearInterval(C.timer);
    const curStep = Math.min(C.dstep, tot);
    if (a === 'all') C.dstep = Infinity;
    else if (a === 'back') C.dstep = Math.max(0, curStep - 1);
    else if (a === 'step') C.dstep = Math.min(tot, curStep + 1);
    else { C.dstep = curStep >= tot ? 0 : curStep; C.timer = setInterval(() => { if (C.dstep >= (C.dtotal || 0)) { clearInterval(C.timer); return; } C.dstep++; renderDigits(); }, 700); }
    renderDigits();
  }
});
pane.addEventListener('change', e => { if (e.target.id === 'allMs') { A.ms = Number(e.target.value); if (A.state !== 'done') { allStart(); allPaint(); } } });
addEventListener('keydown', e => {
  if (C.c && document.body.getAttribute('data-mode') === 'calc' && C.tab === 'digits' && document.activeElement !== numIn && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    const tot = C.dtotal || 0, cur = Math.min(C.dstep, tot); clearInterval(C.timer);
    C.dstep = e.key === 'ArrowLeft' ? Math.max(0, cur - 1) : Math.min(tot, cur + 1); renderDigits();
  }
  if (e.key === 'Escape' && G.pick) { G.pick = null; gSay('Pick two numbers to fuse.'); gMarks(); }
});
/* game controls */
const tgtSel = $('tgtSel'), customIn = $('customIn');
tgtSel.innerHTML = TARGETS.map(t => '<option value="' + t[0] + '">' + t[0] + (t[1] ? ' · ' + t[1] : '') + '</option>').join('') + '<option value="custom">Your own…</option>';
tgtSel.value = '9/8'; G.target = F.parse('9/8');
tgtSel.addEventListener('change', () => {
  if (tgtSel.value === 'custom') { customIn.hidden = false; customIn.focus(); gSay('Type your own target and press Enter.'); return; }
  customIn.hidden = true; gSetTarget(F.parse(tgtSel.value));
});
function customTarget(src) {
  let t;
  try { t = F.parse(src, 2000); } catch (e) { gSay('<span class="fc-err">' + esc(e.message === 'empty' ? 'Type a number.' : e.message) + '</span>'); return; }
  if (F.bitLen(t.d) > 200 || cmp(t, Q(40)) > 0) { gSay('That target is out of the game’s range.'); return; }
  let fus;
  try { fus = F.isFusible(t, bud()); } catch (e) { gSay('Could not decide whether ' + mq(t) + ' is fusible. ' + limitText(e)); return; }
  if (fus) { gSetTarget(t); return; }
  const no = mq(t) + ' is not fusible, so it cannot be reached. ';
  try {
    const y = F.weakSucc(t, bud(1500));
    gSay(no + 'The next fusible number is ' + mq(y) + '.' + (F.bitLen(y.d) <= 200 ? ' <button class="fc-link" data-use="' + key(y) + '">Use it</button>' : ' It is out of the game’s range.'));
  } catch (e) { gSay(no + (e instanceof F.LimitError && e.kind === 'bits' ? 'The next fusible number is too close to it to write down.' : 'The search for the next fusible number did not finish. ' + limitText(e))); }
}
customIn.addEventListener('keydown', e => { if (e.key === 'Enter') customTarget(customIn.value); });
say.addEventListener('click', e => { const t = e.target.closest('[data-use]'); if (t) { customIn.value = t.getAttribute('data-use'); gSetTarget(F.parse(customIn.value)); } });
shelf.addEventListener('click', e => { const t = e.target.closest('[data-i]'); if (t) gPick(Number(t.getAttribute('data-i'))); });
$('hintBtn').addEventListener('click', gHint);
$('undoBtn').addEventListener('click', () => {
  if (G.items.length < 2) return;
  const it = G.items.pop(); G.idx.delete(key(it.v)); G.cur = G.items.length - 1; G.pick = null;
  gRender(); gSay('Took back ' + mq(it.v) + '.');
});
$('resetBtn').addEventListener('click', () => { gReset(); gRender(); gSay('Back to ' + m('0') + '. Click it twice to start.'); });

if (window.ResizeObserver) new ResizeObserver(() => { if (G.ready && document.body.getAttribute('data-mode') === 'game') { G.view.fit(false); gLine(); } }).observe(gpane);
addEventListener('katex-ready', () => {
  texCache.clear();
  const walk = n => { if (n && n.v) delete n.v._f; };
  walk(null);
  if (C.c) { renderRes(); renderTab(true); }
  if (G.ready) { gRender(); say.innerHTML = G.last; }
});
run();
if (location.hash === '#game') setMode('game');
})();
