/* Brudno sextic explorer: an atlas of x^6+y^6+z^6=u^6+v^6+w^6.
   Source of the applet's script; build_data.py inlines it into brudno-sextic-explorer.html. */
(function () {
'use strict';
const $ = id => document.getElementById(id);
const R = String.raw;
const SOLS = DATA.sols;                       // {i, t (signed frame), c: V|S|X|O, h, C: [|C|...], q?: [m,n], d7?: [m,n]}
const BYI = new Map(SOLS.map(s => [s.i, s]));
const onY = (s, C) => s.c !== 'O' && (s.C || cvals(s.t, 60)).includes(C);   // Y_C = W ∩ H_C, so points off M_2 are not on it
const Y7X = (DATA.y7extra || []).map((s, k) => Object.assign({ i: 'Y' + (k + 1), C: null, extra: true }, s));
const COLOR = { V: '#3F7A6E', S: '#B85820', X: '#7D4B6B', O: '#8A7D66' };
const CLASSNODE = { V: 'v', S: 's', X: 'x', O: 'off' };
const CLASSNAME = { V: 'on a copy of $V$', S: 'on a copy of $S$', X: 'in $X$, the unexplained points: on $W$, but on none of the $48$ rational planes in $M_6$ (the trivial solutions), no copy of $V$ and no copy of $S$', O: 'off the quadric $M_2$' };

/* ---------------- references: named things link where they are named ---------------- */
const REFS = {
  lps:  'https://doi.org/10.1090/s0025-5718-1967-0222008-0',
  b70:  'https://doi.org/10.1090/s0025-5718-1970-0271020-4',
  bk:   'https://doi.org/10.1016/0022-314x(74)90036-5',
  b76:  'https://doi.org/10.1090/s0025-5718-1976-0406923-6',
  br81: 'https://doi.org/10.1112/plms/s3-43.3.544',
  ch00: 'https://doi.org/10.1216/rmjm/1021477246',
  kw07: 'https://doi.org/10.1216/rmjm/1181068763',
  lmfdb480: 'https://www.lmfdb.org/EllipticCurve/Q/480/c/4',
};
const NAME_LINKS = [
  ['Lander–Parkin–Selfridge', 'lps'], ['Brudno–Kaplansky 1974', 'bk'], ['Brudno 1970', 'b70'], ['Brudno 1976', 'b76'],
  ['Bremner 1981', 'br81'], ['Choudhry 2000', 'ch00'], ['Kuwata 2007', 'kw07'], ['LMFDB 480.c4', 'lmfdb480'],
];
function linkNames(html) {
  const toks = [];
  for (const [ph, k] of NAME_LINKS) {
    if (!REFS[k] || html.indexOf(ph) < 0) continue;
    html = html.split(ph).join('\u0001' + toks.length + '\u0002');
    toks.push('<a href="' + REFS[k] + '" target="_blank" rel="noopener">' + ph + '</a>');
  }
  return html.replace(/\u0001(\d+)\u0002/g, (_, k) => toks[+k]);
}

/* ---------------- math ---------------- */
function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c])); }
function m(tex, display) {
  if (window.katex) { try { return katex.renderToString(tex, { throwOnError: false, displayMode: !!display }); } catch (_) {} }
  return '<span class="mv">' + esc(tex) + '</span>';
}
// authored text: HTML with $inline$ and $$display$$ math
function T(s) {
  let out = '', last = 0, mm;
  const re = /\$\$([\s\S]+?)\$\$|\$([^$]+?)\$/g;
  while ((mm = re.exec(s))) {
    out += linkNames(s.slice(last, mm.index));
    out += mm[1] !== undefined ? m(mm[1], true) : m(mm[2]);
    last = re.lastIndex;
  }
  return out + linkNames(s.slice(last));
}
const num = n => n >= 10000 ? String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '\\,') : String(n);   // TeX thin-space grouping
const big = s => String(s).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');

/* ---------------- exact arithmetic on solutions ---------------- */
const B6 = x => { const b = BigInt(x); return b ** 6n; };
function key(t) {
  const a = t.slice(0, 3).map(Math.abs).sort((p, q) => p - q), b = t.slice(3).map(Math.abs).sort((p, q) => p - q);
  const s = [a.join(','), b.join(',')].sort((p, q) => { const pa = p.split(',').map(Number), qa = q.split(',').map(Number); for (let k = 0; k < 3; k++) if (pa[k] !== qa[k]) return pa[k] - qa[k]; return 0; });
  return s.join('|');
}
const BYKEY = new Map(SOLS.map(s => [key(s.t), s]));
function sides(t) {
  const a = t.slice(0, 3).map(Math.abs).sort((p, q) => p - q), b = t.slice(3).map(Math.abs).sort((p, q) => p - q);
  return (a[2] < b[2] || (a[2] === b[2] && a[1] < b[1])) ? [a, b] : [b, a];
}
function solTex(t) { const [a, b] = sides(t); return a.map(x => num(x) + '^6').join('+') + '=' + b.map(x => num(x) + '^6').join('+'); }
function solShort(t) { const [a, b] = sides(t); return a.join(' ') + ' | ' + b.join(' '); }
function cvals(t, cmax, frames) {
  const out = new Set(), L = t.slice(0, 3), Rr = t.slice(3);
  const perms = a => [[a[0], a[1], a[2]], [a[0], a[2], a[1]], [a[1], a[0], a[2]], [a[1], a[2], a[0]], [a[2], a[0], a[1]], [a[2], a[1], a[0]]];
  const sg = [[1, 1, 1], [1, 1, -1], [1, -1, 1], [1, -1, -1], [-1, 1, 1], [-1, 1, -1], [-1, -1, 1], [-1, -1, -1]];
  for (const [A, B] of [[L, Rr], [Rr, L]])
    for (const pa of perms(A)) for (const pb of perms(B)) for (const sa of sg) for (const sb of sg) {
      const x = pa[0] * sa[0], y = pa[1] * sa[1], z = pa[2] * sa[2], u = pb[0] * sb[0], v = pb[1] * sb[1], w = pb[2] * sb[2];
      const d = z - w; if (d === 0) continue;
      const n = u + v - x - y;
      if (n % d || Math.abs(n / d) > cmax) continue;
      const c = Math.abs(n / d); out.add(c);
      if (frames) {
        // Flipping z and w together lets us display the nonnegative C.
        const sign = n / d < 0 ? -1 : 1;
        const a = [x,y,sign*z,u,v,sign*w], prior = frames.get(c);
        const negatives = v => v.filter(h => h < 0).length;
        if (!prior || negatives(a) < negatives(prior)) frames.set(c, a);
      }
    }
  return [...out].sort((p, q) => p - q);
}
function gcdB(a, b) { a = a < 0n ? -a : a; b = b < 0n ? -b : b; while (b) { [a, b] = [b, a % b]; } return a; }
function primitive(v) { let g = 0n; for (const x of v) g = gcdB(g, x); return g ? v.map(x => x / g) : v; }
function evalForms(forms, mm, nn) {
  const M = BigInt(mm), N = BigInt(nn);
  return primitive(forms.map(f => { const d = f.length - 1; let s = 0n; f.forEach((c, j) => { s += BigInt(c) * M ** BigInt(d - j) * N ** BigInt(j); }); return s; }));
}
const absB = x => x < 0n ? -x : x;
function bigKey(v) {
  if (v.some(x => absB(x) > 9007199254740991n)) return null;
  return key(v.map(Number));
}
function checkSix(v) { const l = v[0] ** 6n + v[1] ** 6n + v[2] ** 6n, r = v[3] ** 6n + v[4] ** 6n + v[5] ** 6n; return [l === r, l]; }
function isTrivial(v) { const a = v.slice(0, 3).map(absB).sort(), b = v.slice(3).map(absB).sort(); return a.some(x => x === 0n) && b.some(x => x === 0n) || a.join() === b.join(); }

/* ---------------- statuses ---------------- */
const ST = { P: ['proved', 'Proved'], C: ['computed', 'Computed'], J: ['conjecture', 'Conjecture'], H: ['heuristic', 'Heuristic'], O: ['open', 'Open'] };
const badge = k => '<span class="st st-' + ST[k][0] + '">' + ST[k][1] + '</span>';

/* ---------------- static tables from the paper (draft v5) ---------------- */
const CURVES_BY_DEG = [ // d, (-2)-classes, irreducible over Q(i), orbits(48), over Q, Q-orbits(48)
  [1, 32, 32, 2, 8, 1], [2, 120, 24, 2, 12, 1], [3, 672, 0, 0, 0, 0], [4, 4768, 288, 9, 24, 1], [5, 36064, 384, 15, 32, 2],
  [6, 238680, 2304, 64, 24, 1], [7, 1431520, 2432, 55, 80, 3], [8, 7481664, 16704, 372, 288, 8], [9, 35260704, 43488, 933, 216, 5],
  [10, 146289272, 79488, 1694, 576, 12], [11, 558037728, 157440, 3293, 848, 19], [12, 1916934720, 365472, 7715, 504, 11]];
const PHI_RANKS = [[2, 1], [-2, 2], [3, 1], [4, 2], [-4, 2], [5, 2], [-5, 3], [6, 3], [-6, 2], [7, 1], [-7, 2], [-8, 2], [9, 2], [12, 2]];
const SECTION_NAMES = ['the lines $\\Gamma_1,\\dots,\\Gamma_8$', 'conics $Q_1,Q_2,Q_3,Q_4,Q_7,Q_8,Q_9,Q_{11}$',
  'Brudno’s quartic (= Bremner (i), Delorme $S(4;4;a)$, $S(4;4;b)$)', 'Bremner (ii) = Delorme $S(5;1)$', 'Bremner (iii) = Delorme $S(5;9)$',
  'Bremner (iv)', '<b>new</b>; carries #1, 2, 3, 22, 27, 33, 42, 54, 72', 'Choudhry’s octic', 'Delorme $S(9;5)$',
  '<b>new</b>; carries #2, 27', '<b>new</b>; carries #2, 4, 8', '<b>new</b>; carries #2, 20'];
const QUARTIC = [[2, 4, -5, -12, -9], [3, 9, 18, 21, 9], [-1, -10, -17, -12, 0], [1, -3, -14, -15, -9], [3, 8, 9, 0, 0], [2, 12, 19, 18, 9]];
function d7forms() { // x,y,z,u,v,w of the degree-7 curve on S, expanded (coefficients of m^7, m^6 n, ..., n^7)
  const mul = (a, b) => { const r = new Array(a.length + b.length - 1).fill(0); a.forEach((x, i) => b.forEach((y, j) => { r[i + j] += x * y; })); return r; };
  const neg = a => a.map(x => -x);
  const mpn = [1, 1], mn2 = mul(mpn, mpn), M = [1, 0], N = [0, 1], N2 = [0, 0, 1];
  return [neg(mul(mn2, [4, 2, 9, -1, -4, -5])), mul(M, [4, 8, 21, 37, 46, 33, 11]), neg(mul(N2, [13, 28, 38, 35, 21, 5])),
          mul(mpn, [4, 8, 13, 11, 17, 12, 5]), neg(mul(M, [4, 6, 7, -3, -14, -15, -5])), neg(mul(N, [8, 23, 37, 37, 32, 18, 5]))];
}
const D7 = d7forms();
// the degree-6 curve on S (coefficients of m^6, m^5 n, ..., n^6)
const D6 = [[0, -40, 0, -192, 0, -1568, 0], [-5, 14, 38, 288, 812, -392, 13720], [5, 14, -38, 288, -812, -392, -13720],
            [0, -8, 0, -192, 0, -7840, 0], [-5, -2, -58, 288, -532, 2744, 13720], [5, -2, 58, 288, 532, 2744, -13720]];

/* ---------------- state ---------------- */
const S = { node: 'm6', B: 100000, hl: 'none', sel: null, C: 7, tab: 'F', q: '', sec: 6, mn: [1, 3] };

/* ---------------- the nodes ---------------- */
const NODES = {
  m6: {
    crumb: '$M_6$', title: R`Where the solutions of $x^6+y^6+z^6=u^6+v^6+w^6$ live`,
    lead: R`Each dot is one primitive non-trivial solution. All $1003$ with terms up to $10^5$ are known; the slider changes the counts and fades dots above your bound. Charts and the Points list keep the full census. Click a region’s name to go inside it; click a dot to show that solution in the side panel. Pause over anything to see what a click will do.`,
    viz: vizMap, ptsWhat: 'all solutions with terms $\\le10^5$', pts: () => true,
    facts: [
      ['P', R`$M_6$ is a smooth sextic fourfold in $\mathbb P^5$, so a Calabi–Yau fourfold. Its symmetry group (signed permutations of each side, swapping the sides, modulo $\pm1$) has order $2304$.`],
      ['C', R`All $1003$ primitive non-trivial solutions with terms $\le10^5$ are known, by an exhaustive search. $938$ of them ($93.5\%$) also satisfy $\sum x_i^2=\sum u_i^2$.`],
      ['P', R`Every known parametric family of solutions lies on the threefold $W=M_6\cap M_2$, on one of its copies of $V$ or $S$.`],
      ['H', R`Off $M_2$ the circle method predicts infinitely many solutions, about $15$ for each unit of $\ln B$. The observed rate agrees.`],
      ['J', R`<b>Conjecture W.</b> The rational points of $W$ are those of the $120$ planes, the $48$ copies of $V$ and the $32$ copies of $S$, plus finitely many curves and finitely many further points. So the unexplained points, the set $X$, are predicted to lie on finitely many curves, plus a finite set.`],
      ['O', R`Any structure at all among the solutions off $M_2$.`],
    ],
  },
  m2: {
    parent: 'm6', crumb: '$M_2$', title: R`The quadric $M_2$`, eq: R`M_2\colon\ x^2+y^2+z^2=u^2+v^2+w^2`,
    lead: R`Subba Rao noticed that solutions of the sextic tend to satisfy the quadratic equation as well. Almost all of the census does: most solutions lie on K3 surfaces inside $W=M_6\cap M_2$.`,
    viz: vizM2, ptsWhat: 'all solutions with terms $\\le10^5$', pts: () => true, kids: ['w', 'off'],
    facts: [
      ['C', R`$938$ of the $1003$ solutions up to $10^5$ lie on $M_2$. The share falls slowly with the height (chart).`],
      ['P', R`$W=M_6\cap M_2$ is a complete intersection of type $(2,6)$, a threefold. It is the home of every known family of solutions.`],
      ['P', R`Every hyperplane $x+y+Cz=u+v+Cw$ is the tangent hyperplane of $M_2$ at the trivial point $(1,1,C\mid1,1,C)$.`],
      ['O', R`Do the proportions on $M_2$, and on $V$, tend to limits? How do the counting functions of $V(\mathbb Q)$, $W(\mathbb Q)$ and $M_6(\mathbb Q)$ compare (Batyrev–Manin)?`],
    ],
  },
  off: {
    parent: 'm6', crumb: R`off $M_2$`, title: R`Solutions off $M_2$`, eq: R`\textstyle\sum x_i^6=\sum u_i^6,\qquad \sum x_i^2\ne\sum u_i^2`,
    lead: R`The $65$ solutions up to $10^5$ that do not satisfy the quadratic equation. No family of any kind is known through them.`,
    viz: vizOff, ptsWhat: 'solutions off $M_2$', pts: s => s.c === 'O',
    facts: [
      ['C', R`$65$ of the $1003$ solutions ($6.5\%$). Searches for structure (linear and quadratic relations with small coefficients, power relations, low-degree curves through several points) found nothing beyond chance.`],
      ['H', R`The circle method predicts infinitely many, about $15$ per unit of $\ln B$ (singular series $\approx872$). The observed increments, $7.5,\ 10.9,\ 21.5,\ 14.9,\ 28$ per unit of $\ln B$ over the five ranges of the census, are consistent with that.`],
      ['C', R`#62 is a signed $(3,6)$-multigrade: $(492,752,-1055\mid86,801,-1046)$ has equal sums of cubes ($-629\,886\,879$) and of sixth powers. It is the only one of the $65$ with such a signed cube tie; #24 is the only one with a signed tie of first powers.`],
      ['C', R`No line and no conic through #62 lies on the threefold $\sum x^3=\sum u^3,\ \sum x^6=\sum u^6$ (a check modulo $11$).`],
      ['O', R`Is #62 on a rational curve of that threefold? Are there infinitely many such multigrades?`],
    ],
  },
  w: {
    parent: 'm6', crumb: '$W$', title: R`The threefold $W=M_6\cap M_2$`, eq: R`W\colon\ \textstyle\sum x_i^6=\sum u_i^6,\ \ \sum x_i^2=\sum u_i^2\qquad\subset\mathbb P^5`,
    lead: R`A threefold of general type that carries $938$ of the $1003$ solutions. Its rational points come in a few kinds: the trivial ones on planes, the points of two kinds of K3 surface, and $81$ that nobody can explain yet.`,
    viz: vizW, ptsWhat: 'solutions on $W$', pts: s => s.c !== 'O', kids: ['planes', 'v', 's', 'vs', 'x', 'yc', 'm2'],
    facts: [
      ['P', R`A $(2,6)$ complete intersection: normal, simply connected, of general type ($\omega_W=\mathcal O(2)$), with exactly $710$ ordinary double points ($122$ of them rational) and defect $95$.`],
      ['P', R`Its resolutions have $b_3=70$, with $h^{3,0}=20$ and $h^{2,1}=15$. Its symmetry group has order $4608$.`],
      ['P', R`$W$ contains $120$ planes ($48$ rational, $72$ over $\mathbb Q(i)$), $48$ copies of $V$ and $32$ copies of $S$.`],
      ['P', R`$\mathrm{Cl}(W)\otimes\mathbb Q$ has rank $96$ and is spanned by the hyperplane class and the planes, so there is no hidden surface class. The copies of $V$ span rank $27$, those of $S$ rank $19$, together $37$.`],
      ['P', R`Every point of $W$ lies on $120$ plane quintics of genus $6$ contained in $W$. So for each direction $(x-u:y-v:z-w)$ only finitely many solutions off the planes and off $S$ have it (Faltings).`],
      ['H', R`Because $W$ is of general type, the circle-method count of “random” points of $W$ converges: only finitely many are expected off special subvarieties (Bombieri–Lang).`],
      ['C', R`The $81$ unexplained points (the set $X$) grow roughly like $B^{0.4}$ over the census, so they are not random points of $W$.`],
      ['J', R`<b>Conjecture W.</b> $W(\mathbb Q)$ is the union of the planes, the copies of $V$ and $S$, finitely many curves and a finite set.`],
      ['O', R`Identify the $70$-dimensional Galois representation $H^3(\widetilde W)$; its traces are computed for $p<2600$.`],
    ],
  },
  planes: {
    parent: 'w', crumb: 'planes', title: R`The $120$ planes`,
    lead: R`Planes of trivial solutions, where the two sides are the same up to order and sign. They are excluded from the census.`,
    viz: vizPlanes, pts: null,
    facts: [
      ['P', R`$48$ rational planes $\{u,v,w\}=\pm$ a permutation of $\{x,y,z\}$, and $72$ planes over $\mathbb Q(i)$ such as $x=iy,\ u=iv,\ z=w$ (with all signs and permutations).`],
      ['P', R`Their rational points are exactly the trivial solutions. (On a plane over $\mathbb Q(i)$, $x=\pm iy$ forces $x=y=0$ for rational points.)`],
      ['P', R`With the hyperplane class they span $\mathrm{Cl}(W)\otimes\mathbb Q$, of rank $96$.`],
      ['P', R`The hyperplanes $x+y+Cz=u+v+Cw$ all contain the two planes $\Pi_1=\{u=x,v=y,w=z\}$ and $\Pi_2=\{u=y,v=x,w=z\}$.`],
    ],
  },
  v: {
    parent: 'w', crumb: '$V$', title: R`Bremner’s K3 surface $V$`,
    eq: R`Q(x,u)=Q(w,z),\quad Q(y,v)=Q(u,x),\quad Q(z,w)=Q(v,y),\qquad Q(s,t)=s^2+st-t^2`,
    lead: R`Three quadrics in $\mathbb P^5$ cut out a K3 surface of degree $8$ lying on $W$ (Bremner 1981); $W$ contains $48$ copies of it. Most solutions live here: $726$ of the $1003$.`,
    viz: vizV, ptsWhat: 'solutions on copies of $V$', pts: s => s.c === 'V', kids: ['brudno', 'quartic', 'phi', 'curves', 'bc', 'hyp', 'vs'],
    facts: [
      ['P', R`$\mathrm{NS}(V_{\overline{\mathbb Q}})$ has rank $19$ and discriminant $48$; Bremner’s $19$ divisors (lines and conics) are a $\mathbb Z$-basis, and $\mathrm{NS}\cong U(2)\oplus E_8(-1)^2\oplus\langle-12\rangle$. Over $\mathbb Q$ the rank is $13$.`],
      ['P', R`$V\cong\mathrm{Km}(E_1\times E_2)$ for a $3$-isogeny $E_1\to E_2$; the zeta function is given by $\mathrm{Sym}^2$ of a newform of level $320$. Kuwata 2007 found the Picard number independently.`],
      ['P', R`$V(\mathbb Q)$ is Zariski dense: infinitely many solutions, on infinitely many curves.`],
      ['P', R`$\mathrm{Aut}(V_{\mathbb Q})$ is infinite and finitely presented; every automorphism is defined over $\mathbb Q(i)$.`],
      ['P', R`$32$ lines ($8$ rational), $24$ conics ($12$ rational), no cubics. All smooth rational curves of degree $\le12$ are enumerated: $62$ symmetry classes over $\mathbb Q$ in degrees $4$ to $12$, $52$ of them new. The fifteen published parametric families are ten curves.`],
      ['C', R`$726$ of the $1003$ solutions are on $V$; $219$ of these are on Brudno’s quartic alone. Of the $41$ with terms $\le1343$, $40$ lie on a smooth rational curve of degree $\le12$.`],
      ['H', R`A rational curve of degree $d$ carries about $B^{2/d}$ points of height $\le B$, an elliptic fibre of rank $r$ about $(\log B)^{r/2}$. So most points of $V$ are expected to lie on no rational curve at all.`],
      ['P', R`#49 $=(268,499,885\mid65,572,879)$, the one point of the $41$ on no curve of degree $\le12$, lies on a smooth rational curve of degree $50$, given by six explicit binary forms. It comes from an elliptic curve in the abelian surface behind $V$ (the idea is in Kuwata 2007).`],
      ['C', R`The same construction puts #1, #457 and #591 on smooth rational curves of degrees $26$, $74$ and $26$. Among the $726$ census points no other has such a relation with small coefficients.`],
      ['O', R`Is $50$ the least degree of a rational curve through #49? Singular rational curves have not been enumerated.`],
    ],
  },
  brudno: {
    parent: 'v', crumb: 'Brudno pencil', title: R`The Brudno pencil`,
    lead: R`An elliptic fibration $V\to\mathbb P^1_\lambda$ (the class $Q_5+Q_{10}$) whose fibres are space quartics of genus one. A section of the pencil is a rational curve on $V$, so a polynomial family of solutions in a parameter $\lambda=m/n$.`,
    viz: vizBrudno, ptsWhat: 'solutions on copies of $V$', pts: s => s.c === 'V', kids: ['e1', 'quartic'],
    facts: [
      ['P', R`Singular fibres $\mathrm I_4^4\,\mathrm I_2^2\,\mathrm I_1^4$. Mordell–Weil group $E(\mathbb Q(\lambda))\cong\mathbb Z^3\oplus\mathbb Z/4$, generated by Bremner’s sections $g_1,g_2,g_3$ and a $4$-torsion section $T$.`],
      ['P', R`The degree of the curve of a section is a quadratic form: $\deg C_S=2\langle S-\gamma/4,\,S-\gamma/4\rangle$ with $\gamma=-g_1+g_2+g_3$.`],
      ['P', R`Up to symmetry there are exactly twelve sections of degree $\le12$ (table). Four are new, of degrees $7,10,11,11$. Every section is reached from a line by translations that raise the degree.`],
      ['P', R`The Brudno–Kaplansky curve $E_1$ is the fibre at $\lambda=\infty$, and Brudno’s quartic is the section $g_1+g_3+2T$: Brudno’s two families are one object.`],
      ['C', R`In the small census every independent point sits on a fibre of rank $\ge4$.`],
      ['O', R`How does the rank of the fibre $\mathcal E_\lambda$ vary with $\lambda$? Does the root number explain the jumps?`],
    ],
  },
  e1: {
    parent: 'brudno', crumb: '$E_1$', title: R`The Brudno–Kaplansky curve $E_1$`,
    eq: R`E_1\colon\ W^2=(2T+1)(10T^2+2T+1)`,
    lead: R`Brudno–Kaplansky 1974 reduced a family of Brudno 1970 to this cubic. A point $(T,W)$ gives the solution $x=(T+1)W,\ y=(2T+1)(T+1),\ z=-TW,\ u=3T(2T+1),\ v=y-z,\ w=y+z$. Below, the multiples of the generator $P$ are computed here, exactly.`,
    viz: vizE1, pts: null,
    facts: [
      ['P', R`$E_1$ is the curve $480\mathrm f4$ (LMFDB 480.c4), with $E_1(\mathbb Q)\cong\mathbb Z\times\mathbb Z/4$. $P=(-\tfrac14,\tfrac34)$ generates modulo torsion, which settles the argument Tate showed Brudno and Kaplansky but nobody recorded.`],
      ['P', R`Brudno’s 1970 solutions are $2P,3P,4P,6P$; $5P$ appears in Brudno 1976; $P$ itself is a trivial solution.`],
      ['P', R`The two recursions Brudno used, Lebesgue’s and Desboves’s, are the endomorphisms $[2]$ and $[-3]$ of his quartic $z^2=x^4+38x^2y^2+y^4$, so they only reach $2^a3^b\cdot2P$. His $3P$ came from a point over $\mathbb Q(\sqrt5)$.`],
      ['P', R`$E_1$ is the fibre of the Brudno pencil at $\lambda=\infty$.`],
    ],
  },
  quartic: {
    parent: 'v', crumb: 'Brudno’s quartic', title: R`Brudno’s quartic`,
    eq: R`\begin{aligned}x&=2m^4+4m^3n-5m^2n^2-12mn^3-9n^4, & u&=m^4-3m^3n-14m^2n^2-15mn^3-9n^4,\\ y&=3m^4+9m^3n+18m^2n^2+21mn^3+9n^4, & v&=3m^4+8m^3n+9m^2n^2,\\ z&=-m^4-10m^3n-17m^2n^2-12mn^3, & w&=2m^4+12m^3n+19m^2n^2+18mn^3+9n^4\end{aligned}`,
    lead: R`Brudno 1976 published this family without saying where it came from. It is a section of the Brudno pencil, and the most productive curve on $V$.`,
    viz: vizQuartic, ptsWhat: 'solutions on Brudno’s quartic', pts: s => !!s.q,
    facts: [
      ['P', R`It satisfies $\sum x^6=\sum u^6$, $\sum x^2=\sum u^2$ and $3x+y+z=3u+v+w$ identically; its image is a rational normal quartic spanning that hyperplane.`],
      ['P', R`It is the section $g_1+g_3+2T$ of the Brudno pencil. Brudno’s involution $(m:n)\mapsto(-3(m+n):m+3n)$ is a symmetry of $V$, so every solution comes from two ratios.`],
      ['C', R`$219$ of the $726$ census points on $V$ lie on it ($30\%$), more than on all other known curves together.`],
      ['P', R`A rational curve of degree $4$ has about $B^{1/2}$ points of height $\le B$, so its share of $V(\mathbb Q)$ tends to $0$ (chart).`],
    ],
  },
  phi: {
    parent: 'v', crumb: '$\\varphi$', title: R`The fibration $\varphi$`, eq: R`\varphi(x,y,z,u,v,w)=\frac{x-z-u-v}{y+w}`,
    lead: R`A second elliptic fibration on $V$, new in the paper. Its fibre over $t=C$ is the elliptic quintic in which the hyperplane $x+y+Cz=u+v+Cw$ meets $V$, so it explains the $V$-points of every $Y_C$.`,
    viz: vizPhi, pts: null, kids: ['yc'],
    facts: [
      ['P', R`$\varphi=|H-\Gamma_4-Q_6|$, with singular fibres $\mathrm I_4^3\,\mathrm I_3\,\mathrm I_2^3\,\mathrm I_1^3$ and an explicit minimal Weierstrass model over $\mathbb Q(t)$.`],
      ['P', R`$E(\mathbb Q(t))\cong\mathbb Z^2$, generated by $\Gamma_5$ and $Q_4$ (height matrix of determinant $1/4$); $E(\overline{\mathbb Q}(t))\cong\mathbb Z^3$.`],
      ['P', R`By Silverman’s specialisation theorem the fibre over $t=\pm C$ has rank $\ge2$ for all but finitely many $C$, so all but finitely many $Y_C$ contain infinitely many $V$-points.`],
      ['C', R`Ranks of the fibres for small $t$ (chart). $E_7$ is $850\mathrm k2$ of rank $1$ ($\Gamma_5\mapsto7g$, $Q_4\mapsto4g$), which is why $Y_7$ has fewer $V$-points than $Y_5$. The searches on $Y_C$ found exactly the $V$-points $\varphi$ predicts.`],
      ['O', R`Which fibres have rank $>2$? What causes the specialisation defect at $t=2,3,7$? ($t=8$ and $t=-9$ did not finish.)`],
    ],
  },
  curves: {
    parent: 'v', crumb: 'rational curves', title: R`Rational curves on $V$`,
    lead: R`Each rational curve on $V$ defined over $\mathbb Q$ is a polynomial family of solutions. All smooth ones of degree $\le12$ are now known.`,
    viz: vizCurves, pts: null, kids: ['bc', 'quartic', 'brudno'],
    facts: [
      ['P', R`Lines and conics: $32$ lines ($8$ over $\mathbb Q$), $24$ conics ($12$ over $\mathbb Q$), no curve of degree $3$ (Bremner 1981).`],
      ['P', R`All smooth rational curves of degree $\le12$ over $\mathbb Q(i)$ and over $\mathbb Q$ are enumerated (table), unconditionally since $\mathrm{NS}(V)$ is known. Over $\mathbb Q$ there are $62$ symmetry classes in degrees $4$–$12$; $52$ of them are new, with equations.`],
      ['P', R`The fifteen published parametrisations (Brudno, Bremner, Delorme, Choudhry) are ten curves up to symmetry; all but four are sections of a Brudno-type pencil.`],
      ['C', R`$40$ of the $41$ census points with terms $\le1343$ lie on a smooth rational curve of degree $\le12$. The exception is #49.`],
      ['O', R`Singular rational curves (arithmetic genus $>0$), which Bremner says exist over $\mathbb Q$, have not been enumerated.`],
    ],
  },
  bc: {
    parent: 'v', crumb: 'Bremner’s conjecture', title: R`Bremner’s conjecture`,
    lead: R`Bremner conjectured that all rational curves on $V$ come from finitely many of them by finitely many automorphisms, with the degree going up at each step. It is a statement about curves, not about points: most points of $V$ lie on no rational curve.`,
    viz: vizBC, pts: null,
    facts: [
      ['P', R`It holds, degree clause included, with some finite sets, for every K3 surface over every field of characteristic $\ne2$ (Sterk; Bright–Logan–van Luijk; a Dirichlet-domain argument). The sets are not explicit.`],
      ['C', R`Explicitly through degree $21$: the base set is the $20$ rational lines and conics, the moves are the symmetries and the involutions of the $\mathbb Q$-rational pencils of degree $\le8$.`],
      ['C', R`The Brudno pencil’s involutions alone do not suffice; they already fail in degree $7$.`],
      ['C', R`$\mathrm{NS}(V)$ embeds in $\mathrm{II}_{1,25}$ with complement $A_2\oplus D_4\oplus\langle-4\rangle$. The obstruction cone has $7.7$ million extreme rays and does not close. Borcherds’ method in Oscar stalled at the first chamber (about $95$ h and $49$ h for two variants).`],
      ['O', R`The explicit version in all degrees. The suggested route is a Vinberg-type computation on the rank-$13$ lattice $\mathrm{NS}(V_{\mathbb Q})$.`],
    ],
  },
  hyp: {
    parent: 'v', crumb: 'plane sections', title: R`Curves through many $V$-points`,
    lead: R`A search over hyperplanes with small coefficients, for sections of $V$ through many census points of height $\le30\,000$. Most of what it finds are fibres of elliptic pencils.`,
    viz: vizHyp, pts: null,
    facts: [
      ['C', R`$43$ curves through at least $7$ census points (table): Brudno’s quartic (genus $0$), $34$ curves of genus $1$ and rank $2$ to $5$, and $8$ curves of genus $3$ and degree $7$.`],
      ['C', R`Of the $348$ $V$-points with height between $300$ and $30\,000$, $312$ lie on a known rational curve of degree $\le12$ or on one of the $34$ genus-one curves ($11$ Brudno fibres, $12$ fibres of degree-$5$ pencils, $11$ of degree-$6$ pencils).`],
      ['C', R`The other $36$ lie only on fibres of positive rank of the Brudno pencil, which is what one expects on a K3 surface with a rank-$3$ pencil.`],
    ],
  },
  vs: {
    parent: 'w', crumb: R`$V\cap S$`, title: R`Where $V$ meets $S$`,
    lead: R`No census point is on a copy of $V$ and a copy of $S$ at once, and none can be.`,
    viz: vizVS, pts: null,
    facts: [
      ['P', R`For each of the $48\times32$ pairs of copies, every rational point of $V\cap S$ lies on a plane of $W$, so it is trivial.`],
      ['P', R`For $24$ of the $32$ hyperplanes, $V\cap H$ contains a smooth quintic of genus one, the fibre of $\varphi$ at $t=1$: $y^2=x^3+12933x-2285226$, of conductor $110$, with $E(\mathbb Q)\cong\mathbb Z/5$. Its five points are trivial.`],
      ['P', R`For the other $8$, $V\cap H$ is two lines and three conics, all on planes of $W$ or on a line of trivial solutions of $S$.`],
    ],
  },
  s: {
    parent: 'w', crumb: '$S$', title: R`Choudhry’s K3 surface $S$`, eq: R`S\subset W\cap\{x+y+z=u+v+w\}\qquad(\text{first powers equal too})`,
    lead: R`The solutions for which the first powers also agree. A K3 surface of degree $6$; $W$ contains $32$ copies, one for each sign pattern. It carries $131$ of the $1003$ solutions.`,
    viz: vizS, ptsWhat: 'solutions on copies of $S$', pts: s => s.c === 'S', kids: ['chp', 'd6', 'd7', 'vs'],
    facts: [
      ['P', R`$W\cap\{x+y+z=u+v+w\}$ is $S$ together with six planes of trivial solutions, $(u,v,w)=\sigma(x,y,z)$. $S$ itself is cut out by the hyperplane, the quadric $M_2$ and the cubic $xyz+uvw+2(x+y+z)(x^2+y^2+z^2)=0$, and it is smooth.`],
      ['P', R`A complete intersection of type $(1,2,3)$ in $\mathbb P^5$ with $42$ lines ($6$ rational, all trivial; $36$ over $\mathbb Q(i)$), the maximum for a smooth sextic K3. The lines span $\mathrm{NS}(S_{\overline{\mathbb Q}})$, of rank $19$ and discriminant $54$; $\rho(S_{\mathbb Q})=11$.`],
      ['P', R`The transcendental lattice is $\left(\begin{smallmatrix}2&3\\3&0\end{smallmatrix}\right)\oplus\langle6\rangle$. Its discriminant is not divisible by $8$, so $S$ is not a Kummer surface.`],
      ['P', R`Choudhry’s pencil of plane cubics has Mordell–Weil group $\mathbb Z/3$ over $\mathbb Q(\alpha)$, rank $0$. So no solution comes from a section; each sits on a fibre whose rank jumps.`],
      ['P', R`Rank-one pencils of residual quartics give infinitely many rational curves on $S$; among them a polynomial family of degree $7$.`],
      ['P', R`There is a polynomial family of degree $6$ on $S$ as well: a rational curve with one node, a bisection of Choudhry’s pencil.`],
      ['C', R`Every census solution on $S$ lies on fibres of Choudhry’s pencil of positive rank, where the rank was determined. $19$ of the $131$ lie on the degree-$7$ curve and $8$ on the degree-$6$ curve; two lie on both, so the two curves carry $25$. With the degree-$10$ curve and the images of the three curves under automorphisms of $S$, $56$ of the $131$ lie on rational curves.`],
      ['P', R`No curve of degree $\le5$ on $S$ can be parametrized over $\mathbb Q$, apart from the six trivial lines. So the degree-$6$ curve has the least possible degree.`],
      ['P', R`The non-trivial rational points of $S$ are dense in $S(\mathbb R)$, which is a torus. The points of the degree-$6$ curve with $(m,n)\equiv(7,2)\pmod{437}$ have infinite order on their fibres of Choudhry’s pencil, and their multiples fill the fibres.`],
      ['O', R`What is Bremner’s conjecture for $S$?`],
    ],
  },
  chp: {
    parent: 's', crumb: 'Choudhry’s pencil', title: R`Choudhry’s pencil of cubics`,
    lead: R`On $S$ the planes through a line cut out plane cubics: an elliptic fibration with parameter $(\alpha:\beta)$. Choudhry 2000 used it to find his solutions.`,
    viz: vizChp, ptsWhat: 'solutions on copies of $S$', pts: s => s.c === 'S',
    facts: [
      ['P', R`Singular fibres $\mathrm I_2$ at $\alpha/\beta=1,-2,-\tfrac12$ and $\mathrm I_3$ at $\pm i,\ -1\pm i,\ (-1\pm i)/2$.`],
      ['P', R`Mordell–Weil group $\mathbb Z/3$ over $\mathbb Q(\alpha)$ (rank $0$), rank $2$ over $\overline{\mathbb Q}(\alpha)$, with the sections defined over $\mathbb Q(i)$ and conjugation acting by $-1$.`],
      ['C', R`Every fibre carrying a census solution (height $\le30\,000$) whose rank was determined has positive rank, from $1$ to $5$; most have rank $1$ or $2$ (chart). The solutions mostly sit alone on their fibres.`],
      ['P', R`$S$ has two such pencils, with fibre classes $F_1,F_2$ and $H=F_1+F_2$, $F_1\cdot F_2=3$. Rank $0$ rules out sections, not other rational curves: the degree-$7$ curve meets the fibres of the two pencils in $4$ and $3$ points, the degree-$6$ curve in $2$ and $4$.`],
    ],
  },
  d7: {
    parent: 's', crumb: 'degree-7 curve', title: R`A curve of degree $7$ on $S$`,
    eq: R`\begin{aligned}x&=-(m+n)^2(4m^5+2m^4n+9m^3n^2-m^2n^3-4mn^4-5n^5)\\ y&=m(4m^6+8m^5n+21m^4n^2+37m^3n^3+46m^2n^4+33mn^5+11n^6)\\ z&=-n^2(13m^5+28m^4n+38m^3n^2+35m^2n^3+21mn^4+5n^5)\\ u&=(m+n)(4m^6+8m^5n+13m^4n^2+11m^3n^3+17m^2n^4+12mn^5+5n^6)\\ v&=-m(4m^6+6m^5n+7m^4n^2-3m^3n^3-14m^2n^4-15mn^5-5n^6)\\ w&=-n(8m^6+23m^5n+37m^4n^2+37m^3n^3+32m^2n^4+18mn^5+5n^6)\end{aligned}`,
    lead: R`A polynomial family with $\sum x^r=\sum u^r$ for $r=1,2,6$ at once. $(m,n)=(-3,2)$ gives Choudhry’s smallest solution, $83^6+211^6+300^6=124^6+185^6+303^6$.`,
    viz: vizD7, ptsWhat: 'solutions on the degree-$7$ curve', pts: s => !!s.d7,
    facts: [
      ['P', R`The identities for $r=1,2,6$ hold symbolically. As far as we know it is the first polynomial identity for this system.`],
      ['P', R`The parameters $(1:0),(0:1),(-1:1),(1:1),(-1:2)$ give trivial solutions.`],
      ['C', R`It carries $19$ of the $131$ solutions on $S$ up to $10^5$ ($15$ of $69$ up to $30\,000$), including six rows of Choudhry’s table.`],
      ['P', R`It is not the curve of least degree on $S$ that carries solutions: there is one of degree $6$, and $6$ is the least possible.`],
    ],
  },
  d6: {
    parent: 's', crumb: 'degree-6 curve', title: R`A curve of degree $6$ on $S$`,
    eq: R`\begin{aligned}x&=-8mn(5m^4+24m^2n^2+196n^4)\\ y&=-5m^6+14m^5n+38m^4n^2+288m^3n^3+812m^2n^4-392mn^5+13720n^6\\ z&=5m^6+14m^5n-38m^4n^2+288m^3n^3-812m^2n^4-392mn^5-13720n^6\\ u&=-8mn(m^4+24m^2n^2+980n^4)\\ v&=-5m^6-2m^5n-58m^4n^2+288m^3n^3-532m^2n^4+2744mn^5+13720n^6\\ w&=5m^6-2m^5n+58m^4n^2+288m^3n^3+532m^2n^4+2744mn^5-13720n^6\end{aligned}`,
    lead: R`A second polynomial family with $\sum x^r=\sum u^r$ for $r=1,2,6$, of smaller degree than the first. It was found by ChatGPT in December 2026. $(m,n)=(7,2)$ gives $23^6+432^6+479^6=127^6+393^6+496^6$.`,
    viz: vizD6, ptsWhat: 'solutions on the degree-$6$ curve', pts: s => !!s.d6,
    facts: [
      ['P', R`The identities for $r=1,2,6$ hold symbolically (rechecked independently).`],
      ['P', R`The parametrization is one-to-one onto a curve of degree exactly $6$, and the curve has a single singular point over $\overline{\mathbb Q}$: a node at the trivial point $(0,1,-1\mid0,1,-1)$, where $(m:n)=(1:0)$ and $(0:1)$ meet. The proof is an independent certification note (ChatGPT, 14 December 2026), rechecked here.`],
      ['P', R`It meets the fibres of one of Choudhry’s two pencils in $2$ points and those of the other in $4$.`],
      ['P', R`Arithmetic genus $1$ and self-intersection $0$: the curve is a singular fibre of a third pencil of genus-one curves on $S$, defined over $\mathbb Q$.`],
      ['C', R`It carries $8$ of the $131$ solutions on $S$ up to $10^5$: #28, 47, 63, 290, 300, 522, 687 and 847. Two of them, #47 and #300, are also on the degree-$7$ curve.`],
      ['P', R`$6$ is the least degree: every curve of degree $\le5$ on $S$ that can be parametrized over $\mathbb Q$ is one of the six trivial lines, singular curves included. A curve of degree $4$ or $5$ would meet the fibres of one of Choudhry’s pencils twice, and all such curves were enumerated exactly. The proof is by ChatGPT’s agent (14 December 2026); the enumeration was redone independently here.`],
      ['P', R`A by-product: $S$ contains curves of degree $4$ and genus $0$, defined over $\mathbb Q$, with no real points (nine for each pencil).`],
      ['P', R`The third pencil has no section over $\mathbb Q$: every rational divisor class meets its fibres in an even number of points, so its index is $2$. It does have sections over $\mathbb Q(i)$; $16$ of the $42$ lines are sections. Found by ChatGPT’s agent, rechecked here with the lattice of the $42$ lines.`],
      ['P', R`The Jacobian of the third pencil has Mordell–Weil rank $1$ over $\mathbb Q$ (rank $3$ over $\overline{\mathbb Q}$). It acts on the pencil, so the translates of a trivial line that meets the fibres twice are infinitely many rational curves on $S$, each meeting the fibres twice. Found by ChatGPT’s agent, rechecked here with the lattice of the $42$ lines.`],
      ['P', R`These curves are now computed (new here). The rational points of the Jacobian form the group $\mathbb Z\oplus\mathbb Z/2$, and ChatGPT’s point generates the infinite part. The $k$-th translate of a line is a smooth rational curve of degree $9k^2+1$: degrees $10, 37, 82, 145,\dots$`],
      ['P', R`The first translate is a new polynomial family of degree $10$, for instance $x=2mn(931m^8+608m^6n^2+70m^4n^4-8m^2n^6-n^8)$; the identities for $r=1,2,6$ hold symbolically. The translates of the other lines are the same curve up to the symmetries of $S$.`],
      ['C', R`The degree-$10$ family carries five solutions up to $10^5$: #88, 281, 322, 625 and 889, at $(m,n)=(1,3),(3,7),(1,7),(1,5),(1,2)$. Four of them are on neither the degree-$6$ nor the degree-$7$ curve.`],
      ['C', R`The second translate, of degree $37$, is also written down. The smallest solution we found on it has terms of $15$ digits: $132554266020665$, $7133365556695$, $-124993831072032$ on one side and $64638871842007$, $-142912217968416$, $92967146631737$ on the other.`],
      ['C', R`Translating the degree-$6$ and degree-$7$ curves one step by this group picks up no further census solution. Choudhry’s involutions do better: they link $27$ more solutions to solutions on the curves of degree $6$, $7$ and $10$. So $56$ of the $131$ solutions on $S$ up to $10^5$ lie on rational curves, the images of these three curves under automorphisms of $S$.`],
      ['O', R`Of the other $75$ solutions, $36$ fall into twelve groups whose members are images of one another under these automorphisms, for instance #70, 77, 97, 179, 190, 331 and 908. Is there a rational curve through them?`],
    ],
  },
  x: {
    parent: 'w', crumb: '$X$', title: R`$X$: the unexplained points`,
    lead: R`$X$ is the set of solutions on $W$ that lie on none of the $48$ rational planes in $M_6$ (whose points are the trivial solutions), on no copy of $V$ and on no copy of $S$. No family of any kind is known through them, and they are the test case for Conjecture W.`,
    viz: vizX, ptsWhat: 'the points of $X$', pts: s => s.c === 'X', kids: ['yc', 'y7'],
    facts: [
      ['C', R`$81$ of the $938$ solutions on $W$ up to $10^5$. Their count grows roughly like $B^{0.4}$.`],
      ['H', R`$W$ is of general type, so random points of $W$ should be finite in number. A count growing like $B^{0.4}$ means these points are not random: they should lie on subvarieties with many points.`],
      ['J', R`Conjecture W predicts that $X$ lies on finitely many curves, plus a finite set.`],
      ['C', R`They concentrate on the hyperplanes $x+y+Cz=u+v+Cw$: $11$ on $Y_7$ (about $1.6$ expected), $6$ on $Y_5$, $5$ on $Y_9$, $5$ on $Y_{15}$. Four points are counted twice, so $23$ of the $81$ are on these four surfaces and $58$ are not.`],
      ['C', R`What they are not: no hyperplane or quadric with small coefficients, no symmetric-function relation, no Delorme-type quartic, no twist of $V$ or $S$, no surface of degree $\le4$ invariant under the pencil’s stabiliser, and no such curve of degree $\le8$ through the eleven points of $Y_7$.`],
      ['C', R`Searches of $Y_7$ to $10^6$ and of $Y_5,Y_9,Y_{15}$ to $3\cdot10^5$ found no new point of $X$: on those surfaces the count does not grow.`],
      ['O', R`Which curves? Curves of genus $\ge2$ in $T_7$ through several of the eleven, with Chabauty to finish? Why $C=7$?`],
    ],
  },
  yc: {
    parent: 'w', crumb: '$Y_C$', title: R`The pencil $Y_C$`,
    eq: R`H_C\colon x+y+Cz=u+v+Cw,\qquad Y_C=W\cap H_C=\Pi_1\cup\Pi_2\cup T_C`,
    lead: R`A pencil of hyperplanes through two planes of trivial solutions. A solution lies on $Y_C$ when some rearrangement of it satisfies the linear equation with that $C$. Pick $C$ below; the census solutions on $Y_C$ are then listed in the Points tab on the right.`,
    viz: vizYC, ptsWhat: () => 'solutions on $Y_{' + S.C + '}$', pts: s => onY(s, S.C), kids: ['y7', 'phi', 'x'],
    facts: [
      ['P', R`$H_C$ is the tangent hyperplane of $M_2$ at the trivial point $(1,1,C\mid1,1,C)$. $Y_C$ is a surface of degree $12$; $T_C$, of degree $10$, is the part off the two planes.`],
      ['P', R`$Y_1=S\cup(\text{six planes})$. For $C=2,3,5,7,9,15$ the residual surface $T_C$ is irreducible, and no copy of $V$ or $S$ lies in $H_C$ for $C\ne\pm1$.`],
      ['P', R`$H_C$ cuts $V$ along fibres of $\varphi$; for all but finitely many $C$ these have rank $\ge2$, so $Y_C$ has infinitely many $V$-points.`],
      ['C', R`Over its $288$ positions, $H_C$ cuts the copies of $V$ in: $96$ smooth octics of genus $5$, $96$ conic $+$ sextic of genus $2$, $48$ line $+$ septic of genus $3$, and $48$ line $+$ conic $+$ elliptic quintic (checked for $C=5,7$ and on a sample for $C=9$).`],
      ['P', R`The components of genus $2,3,5$ have finitely many rational points (Faltings).`],
      ['P', R`On each $T_C$ the plane quintics of genus $6$ form two pencils.`],
      ['P', R`For $C=4,5,7,9,15$ the surface $T_C$ is a smooth complete intersection of a quadric and a quintic in $\mathbb P^4$. So it is of general type, with $K=2H$, $K^2=40$, $p_g=14$ and $q=0$. $T_2$ has one singular point and $T_3$ has four.`],
      ['H', R`Bombieri–Lang then predicts that the rational points of $T_C$ lie on finitely many curves.`],
      ['O', R`Why the concentration at $C=7$?`],
    ],
  },
  y7: {
    parent: 'yc', crumb: '$Y_7$', title: R`The surface $Y_7$`, eq: R`Y_7=W\cap\{x+y+7z=u+v+7w\}`,
    lead: R`Eleven of the $81$ points of $X$ (the unexplained points) lie on $Y_7$, where about $1.6$ would be expected. It was searched to height $10^6$.`,
    viz: vizY7, ptsWhat: 'solutions on $Y_7$, to height $10^6$', pts: s => onY(s, 7), extra: true,
    facts: [
      ['C', R`$33$ census points up to $10^5$: $22$ on copies of $V$ and $11$ in $X$, none on $S$.`],
      ['C', R`A search to $10^6$ (four machines, $1.59\cdot10^{14}$ lines) found exactly $35$ points: the $33$ and two $V$-points of heights $100\,829$ and $385\,804$, both predicted by the Mordell–Weil computation. No twelfth point of $X$.`],
      ['C', R`The elliptic quintics on $Y_7$ are $850\mathrm k2$ (rank $1$) and a curve of conductor $2\,342\,490$ (rank $2$). $10$ of the $22$ $V$-points lie on them; $14$ lie only on components of genus $2$, $3$ or $5$ (two on both), all of height $\le12\,776$.`],
      ['P', R`Those components of genus $\ge2$ carry finitely many points (Faltings).`],
      ['O', R`One genus-$6$ quintic of $T_7$ carries two of the eleven points of $X$. Its rational points are not determined; Chabauty needs the Jacobian’s rank to be below $6$.`],
    ],
  },
};
for (const k in NODES) NODES[k].id = k;
// what a click that opens a view will show (the hover tooltip)
const GOTIP = {
  m6: 'the map of all solutions',
  m2: 'the quadric $M_2$: why almost every solution satisfies $\\sum x^2=\\sum u^2$, with a chart by height',
  off: 'the $65$ solutions off $M_2$, their growth against the circle-method prediction, and their list',
  w: 'the threefold $W$: its geometry, Conjecture W, growth charts, and the $938$ solutions on it',
  planes: 'the $120$ planes of trivial solutions',
  v: 'Bremner’s surface $V$: its $726$ points, and its curves, pencils and open questions',
  brudno: 'the Brudno pencil: its twelve small sections, which you can evaluate at any $(m:n)$',
  e1: 'the Brudno–Kaplansky curve $E_1$, with the multiples $nP$ computed exactly',
  quartic: 'Brudno’s quartic: evaluate it at any $(m:n)$, and its $219$ census points',
  phi: 'the fibration $\\varphi$ and the ranks of its fibres',
  curves: 'the table of rational curves on $V$ by degree',
  bc: 'Bremner’s conjecture: what is proved and what is still open',
  hyp: 'the $43$ curves through many $V$-points found by a hyperplane search',
  vs: 'why no solution lies on both $V$ and $S$',
  s: 'Choudhry’s surface $S$: its $131$ points, its pencil and its curves of degree $6$ and $7$',
  chp: 'Choudhry’s pencil of cubics and the ranks of the fibres carrying solutions',
  d7: 'the degree-$7$ curve on $S$: evaluate it at any $(m:n)$, and its $19$ census points',
  d6: 'the degree-$6$ curve on $S$: evaluate it at any $(m:n)$, and its $8$ census points',
  x: 'the set $X$ of $81$ unexplained points: where they concentrate and what they are not',
  yc: 'the pencil $Y_C$: choose $C$ and see which solutions lie on $Y_C$',
  y7: 'the surface $Y_7$ and its $35$ known points',
};
const TILE = {
  w: ['$W=M_6\\cap M_2$', 938, 'The threefold that carries almost everything.'],
  off: ['off $M_2$', 65, 'No family known; heuristically infinite.'],
  m2: ['$M_2$', null, 'Why the quadric matters.'],
  planes: ['the $120$ planes', null, 'Trivial solutions only (proved).'],
  v: ['Bremner’s $V$', 726, 'Zariski dense (proved); $48$ copies.'],
  s: ['Choudhry’s $S$', 131, 'First powers equal too; $32$ copies.'],
  vs: ['$V\\cap S$', 0, 'Only trivial points (proved).'],
  x: ['$X$, the unexplained points', 81, 'Conjecture: finitely many curves plus a finite set.'],
  yc: ['the pencil $Y_C$', null, 'Hyperplanes $x+y+Cz=u+v+Cw$.'],
  y7: ['$Y_7$', 35, '$11$ points of $X$; searched to $10^6$.'],
  brudno: ['the Brudno pencil', null, 'Rank $3$; twelve sections of degree $\\le12$.'],
  quartic: ['Brudno’s quartic', 219, 'The most productive curve on $V$.'],
  e1: ['the curve $E_1$', null, '$480\\mathrm f4$, the 1970/1974 family.'],
  phi: ['the fibration $\\varphi$', null, 'Rank $2$; explains the $V$-points of each $Y_C$.'],
  curves: ['rational curves', 62, 'All smooth ones of degree $\\le12$ over $\\mathbb Q$.'],
  bc: ['Bremner’s conjecture', null, 'Proved abstractly; explicit through degree $21$.'],
  hyp: ['plane sections', 43, 'Curves through many points, from a search.'],
  chp: ['Choudhry’s pencil', null, 'Rank $0$: no section gives a solution.'],
  d7: ['the degree-$7$ curve', 19, 'A polynomial family for $r=1,2,6$.'],
  d6: ['the degree-$6$ curve', 8, 'A second family, of the least possible degree.'],
};

/* ---------------- rendering ---------------- */
const pic = $('pic'), pane = $('pane'), crumbs = $('crumbs');
let waffles = [];          // live dot plots, re-laid out on resize

const BACK = [];          // views visited in this session, for the Back button
const FAMILIES = { quartic: 'q', d6: 'd6', d7: 'd7', brudno: null };
function familyDefault(node) {
  return node === 'd6' ? [7, 2] : node === 'd7' ? [-3, 2] : [1, 3];
}
// A full decimal integer, including zero and negatives. Reject fractional
// values, scientific notation, whitespace and other partial inputs.
function parameter(raw) {
  const n = Number(raw);
  return /^[+-]?\d+$/.test(raw) && Math.abs(n) <= 1000000 ? n : null;
}
function go(node, opts) {
  if (!NODES[node]) node = 'm6';
  if (!(opts && opts.back) && (node !== S.node || S.node === 'yc')) { BACK.push({ node: S.node, C: S.C, mn: S.mn.slice(), sec: S.sec }); if (BACK.length > 200) BACK.shift(); }
  if (opts && opts.C != null) S.C = opts.C;
  if (Object.hasOwn(FAMILIES, node)) {
    if (opts && opts.mn) S.mn = opts.mn.slice();
    else if (node !== S.node) S.mn = familyDefault(node);
    if (opts && opts.sec != null) S.sec = opts.sec;
  }
  S.node = node;
  writeHash(); render();
  pic.scrollTop = 0;
}
function writeHash() {
  let h = '#' + S.node;
  if (S.node === 'yc') h += '/C' + S.C;
  if (S.sel != null) h += '/p' + S.sel;
  if (Object.hasOwn(FAMILIES, S.node)) h += '/mn' + S.mn.join(',');
  if (S.node === 'brudno') h += '/s' + S.sec;
  try { history.replaceState(null, '', h); } catch (_) {}
  const link = $('familyLink');
  if (link && !link.hidden) link.href = 'https://affinemess.com/#applets/brudno-sextic-explorer/' + h.slice(1);   // the claude.ai copy has no file of this name
}
function readHash() {
  const h = (location.hash || '').slice(1).split('/');
  S.node = Object.hasOwn(NODES, h[0]) ? h[0] : 'm6';
  S.sel = null; S.C = 7; S.mn = familyDefault(S.node); S.sec = 6;
  for (const p of h.slice(1)) {
    if (/^C\d+$/.test(p)) S.C = Math.min(60, +p.slice(1));
    if (/^p(\d+|Y\d)$/.test(p)) { const v = p.slice(1); const id = /^\d+$/.test(v) ? +v : v; if (getPt(id)) S.sel = id; }
    if (Object.hasOwn(FAMILIES, S.node) && /^mn-?\d+,-?\d+$/.test(p)) {
      const pair = p.slice(2).split(',').map(parameter);
      if (!pair.includes(null) && pair.some(Boolean)) S.mn = pair;
    }
    if (S.node === 'brudno' && /^s\d+$/.test(p) && +p.slice(1) < DATA.sections.length) S.sec = +p.slice(1);
  }
}
function goBack() {
  hideTip();
  while (BACK.length) { const b = BACK.pop(); if (b.node !== S.node || b.C !== S.C) { go(b.node, { ...b, back: true }); return; } }
  if (NODES[S.node].parent) go(NODES[S.node].parent, { back: true });
}
function trail(node) { const t = []; for (let n = node; n; n = NODES[n].parent) t.unshift(n); return t; }

function render() {
  const N = NODES[S.node];
  // breadcrumb
  crumbs.innerHTML = trail(S.node).map((k, j, a) => (j ? '<span class="crumb-sep">›</span>' : '') +
    '<button type="button" class="crumb' + (k === S.node ? ' cur' : '') + '" data-go="' + k + '"' + (k === S.node ? ' aria-current="page"' : '') + '>' + T(NODES[k].crumb) + '</button>').join('');
  $('mapBtn').disabled = S.node === 'm6';
  $('backBtn').disabled = S.node === 'm6' && !BACK.length;
  { const pb = BACK.slice().reverse().find(b => b.node !== S.node || b.C !== S.C), pv = pb ? pb.node : NODES[S.node].parent; $('backBtn').dataset.tip = pv ? 'Back to ' + GOTIP[pv] : ''; }
  // picture
  waffles = [];
  let h = '<div class="ph"><h1>' + T(N.title) + '</h1>';
  if (N.eq) h += '<div class="eqn">' + m(N.eq, true) + '</div>';
  h += '<p class="lead">' + T(N.lead) + '</p></div><div id="viz"></div>';
  if (N.kids) h += '<div class="sl">Go inside</div><div class="tiles">' + N.kids.map(tileHtml).join('') + '</div>';
  pic.innerHTML = h;
  N.viz($('viz'));
  layoutWaffles();
  renderPane();
}
function tileHtml(k) {
  const t = TILE[k] || [NODES[k].crumb, null, ''];
  return '<button type="button" class="tile" data-go="' + k + '">' + (t[1] != null ? '<span class="tn">' + t[1] + '</span>' : '') +
    '<div class="tt">' + T(t[0]) + '</div><div class="td">' + T(t[2]) + '</div></button>';
}

/* ---------------- side pane ---------------- */
function setTab(t) {
  S.tab = t;
  $('tabF').setAttribute('aria-selected', t === 'F'); $('tabP').setAttribute('aria-selected', t === 'P');
  renderPane();
}
function nodePoints(N) {
  if (!N.pts) return null;
  let a = SOLS.filter(N.pts);
  if (N.extra) a = a.concat(Y7X);
  return a;
}
function renderPane() {
  const N = NODES[S.node];
  let h = '';
  if (S.sel != null) h += cardHtml(S.sel);
  if (S.tab === 'F') {
    h += '<ul class="facts">' + N.facts.map(f => '<li>' + badge(f[0]) + '<div>' + T(f[1]) + '</div></li>').join('') + '</ul>';
    h += '<div class="legend">' + ['P', 'C', 'J', 'H', 'O'].map(k => '<div>' + badge(k) + '<span>' + {
      P: 'a theorem (some computer-assisted)', C: 'exact computation or exhaustive search, to the stated height',
      J: 'a stated conjecture', H: 'a prediction from a heuristic (circle method, Bombieri–Lang)', O: 'an open question' }[k] + '</span></div>').join('') + '</div>';
    pane.innerHTML = h;
  } else {
    const pts = nodePoints(N);
    if (!pts) { pane.innerHTML = h + '<p class="note">' + T(S.node === 'planes' ? 'The points of the planes are the trivial solutions, which the census leaves out.' : 'This view has no list of its own. The census points are listed in the views of the surfaces that carry them.') + '</p>'; return; }
    const what = typeof N.ptsWhat === 'function' ? N.ptsWhat() : N.ptsWhat;
    h += '<div class="pl-what"><span class="am-label">Listing</span><span>' + T(what) + ': <b>' + pts.length + '</b></span>' + (S.node === 'yc' ? '<span class="note">' + T('Change $C$ on the left.') + '</span>' : '') + '</div>';
    h += '<div class="pl-ctl"><input class="am-input" id="plq" type="search" placeholder="term prefix or number, e.g. #49" value="' + esc(S.q) + '" aria-label="Search within these solutions"></div><div id="plbody"></div>';
    pane.innerHTML = h;
    fillList(pts);
    $('plq').addEventListener('input', e => { S.q = e.target.value.trim(); fillList(pts); });
  }
}
function fillList(pts) {
  const q = S.q;
  let a = pts;
  if (q.charAt(0) === '#') a = pts.filter(s => String(s.i) === q.slice(1).trim());   // #49 means solution number 49 only
  else if (q) a = pts.filter(s => String(s.i) === q || s.t.some(x => String(Math.abs(x)).indexOf(q) === 0));
  const tag = s => [s.q ? 'q' : '', s.d6 ? '6c' : '', s.d7 ? '7c' : '', onY(s, 7) ? 'Y7' : ''].filter(Boolean).join(' ');
  const body = '<p class="pl-count" role="status">' + T((q ? a.length + ' of ' : '') + pts.length + ' solution' + (pts.length === 1 ? '' : 's') + ', smallest first.' + ' q: on Brudno’s quartic; 6c, 7c: on the curves of degree 6 and 7 on $S$; Y7: on $Y_7$.') + '</p><div class="plist">' +
    a.map(s => '<button type="button" class="prow' + (S.sel === s.i ? ' sel' : '') + '" data-pt="' + s.i + '"><span class="pi">' + (s.extra ? '>10⁵' : '#' + s.i) + '</span><span>' + solShort(s.t) + '<span class="tg">' + tag(s) + '</span></span><span class="pd" style="background:' + COLOR[s.c] + '"></span></button>').join('') + '</div>';
  $('plbody').innerHTML = body;
}
const HCTIP = {
  H_C: '$H_C$ is the hyperplane $x+y+Cz=u+v+Cw$ of $\\mathbb P^5$, one for each $C$. A solution is on it when some rearrangement of its terms satisfies this equation: permute each side, change signs, or swap the two sides. Click to open the pencil $Y_C$.',
  Y_C: '$Y_C=W\\cap H_C$: the part of $W$ on the hyperplane $H_C\\colon x+y+Cz=u+v+Cw$. A solution is on it when it lies on $W$ and some rearrangement of its terms (permuting, changing signs, swapping sides) satisfies this equation. Click to open the pencil $Y_C$.',
};
const hcLink = (t, c) => '<button type="button" class="cl" data-yc="' + c + '" data-tip="' + esc(HCTIP[t]) + '">' + m(t) + '</button>';
function getPt(i) { return typeof i === 'number' ? BYI.get(i) : Y7X.find(s => s.i === i); }
function vFrame(t) {
  // The two points above the census are stored in H_7 coordinates.
  // Recover an actual V witness instead of assuming both frames coincide.
  const Q = (a, b) => a*a + a*b - b*b;
  const fits = ([x,y,z,u,v,w]) => Q(x,u) === Q(w,z) && Q(y,v) === Q(u,x) && Q(z,w) === Q(v,y);
  if (fits(t)) return t;
  function* frames([a,b,c]) {
    for (const [p,q,r] of [[a,b,c],[a,c,b],[b,a,c],[b,c,a],[c,a,b],[c,b,a]]) {
      for (const x of [p,-p]) for (const y of [q,-q]) for (const z of [r,-r]) yield [x,y,z];
    }
  }
  for (const l of frames(t.slice(0,3))) for (const r of frames(t.slice(3))) {
    if (fits(l.concat(r))) return l.concat(r);
    if (fits(r.concat(l))) return r.concat(l);
  }
  return null;
}
function cardHtml(i) {
  const s = getPt(i); if (!s) return '';
  const v = s.t.map(BigInt), [ok, sum] = checkSix(v);
  const sq = v[0] * v[0] + v[1] * v[1] + v[2] * v[2], sq2 = v[3] * v[3] + v[4] * v[4] + v[5] * v[5];
  const [x, y, z, u, w_, ww] = s.t;
  const witness = s.c === 'V' && vFrame(s.t);
  const onS = x + y + z === u + w_ + ww;
  const activeC = S.node === 'yc' ? S.C : S.node === 'y7' ? 7 : null;
  const frames = activeC == null ? null : new Map();
  const Cs = cvals(s.t, 60, frames);
  let h = '<div class="card"><button class="am-btn x" type="button" data-unsel="1" aria-label="Close">×</button><h4>' +
    (s.extra ? 'A point of $Y_7$ above $10^5$'.replace(/\$([^$]+)\$/g, (_, t) => m(t)) : 'Solution #' + s.i) + '</h4>';
  h += '<div class="sol">' + m(solTex(s.t)) + '</div><dl>';
  h += '<dt>sum</dt><dd class="mono">' + big(sum) + (ok ? ' <span class="ok">✓ checked</span>' : ' <span class="bad">✗</span>') + '</dd>';
  h += '<dt>squares</dt><dd>' + (sq === sq2 ? T('on $M_2$: both sides have $\\sum x^2=' + num(Number(sq)) + '$') : T('off $M_2$: $' + num(Number(sq)) + '\\ne' + num(Number(sq2)) + '$')) + '</dd>';
  h += '<dt>where</dt><dd><button type="button" class="cl" data-go="' + CLASSNODE[s.c] + '">' + T(CLASSNAME[s.c]) + '</button></dd>';
  if (witness) h += '<dt>frame</dt><dd>' + T('$(x,y,z\\mid u,v,w)=(' + witness.slice(0, 3).join(',') + '\\mid ' + witness.slice(3).join(',') + ')$ satisfies the three quadrics of $V$ <span class="ok">✓</span>') + '</dd>';
  if ((s.c === 'V' && !witness) || (s.c === 'S' && !onS))
    h += '<dt>frame</dt><dd class="bad">Surface label unverified. No valid frame found.</dd>';
  if (s.C && String(Cs) !== String(s.C)) h += '<dt>warning</dt><dd class="bad">Pencil tags differ from the computed values below.</dd>';
  if (s.c === 'S' && onS) h += '<dt>frame</dt><dd>' + T('$(' + s.t.slice(0, 3).join(',') + '\\mid ' + s.t.slice(3).join(',') + ')$: also $x+y+z=u+v+w$ <span class="ok">✓</span>') + '</dd>';
  for (const [node, title] of [['quartic','Brudno’s quartic'], ['d7','degree-7 curve on S'], ['d6','degree-6 curve on S']]) {
    const pair = s[FAMILIES[node]];
    if (pair) h += '<dt>family</dt><dd><button type="button" class="cl" data-family="1" data-go="' + node + '">Load ' + title + ' ' + T('at $(m:n)=(' + pair.join(':') + ')$') + '</button></dd>';
  }
  h += '<dt>pencil</dt><dd>' + (Cs.length ? (s.c === 'O' ? T('on the hyperplane ') + hcLink('H_C', Cs[0]) + T(' (but not on ') + hcLink('Y_C', Cs[0]) + T(', which lies in $W$) for these $|C|\\le60$ values ') : T('on ') + hcLink('Y_C', Cs[0]) + T(' for these $|C|\\le60$ values ')) + Cs.map(c => '<button type="button" class="cl" data-yc="' + c + '">' + c + '</button>').join(', ') : T('no matching hyperplane for $|C|\\le60$')) + '</dd>';
  if (frames && frames.has(activeC)) {
    const [a,b,d,e,f,g] = frames.get(activeC);
    const total = a + b + activeC*d;
    const term = (p, k) => (p < 0 ? '-' : '+') + (k == null ? '' : k + '\\cdot ') + Math.abs(p);
    if (total === e + f + activeC*g) {
      h += '<dt>check</dt><dd>' + T('A signed rearrangement for $C=' + activeC + '$') +
        '<br>' + m(a + term(b) + term(d,activeC) + '=' + total) +
        '<br>' + m(e + term(f) + term(g,activeC) + '=' + total) + ' <span class="ok">✓</span></dd>';
    }
  } else if (frames) {
    h += '<dt>check</dt><dd>' + T('The selected point has no rearrangement for $C=' + activeC + '$.') + '</dd>';
  }
  h += '<dt>height</dt><dd>' + m(num(s.h)) + '</dd>';
  if (s.i === 49) h += '<dt>note</dt><dd>' + T('On no smooth rational curve of degree $\\le12$ of $V$, but on a smooth rational curve of degree $50$. Whether $50$ is the least degree is open.') + '</dd>';
  if (s.i === 62) h += '<dt>note</dt><dd>' + T('A signed $(3,6)$-multigrade: $(492,752,-1055\\mid86,801,-1046)$ has equal sums of cubes and of sixth powers. No rational curve through it is known.') + '</dd>';
  return h + '</dl></div>';
}
function select(i) {
  S.sel = (S.sel === i) ? null : i;
  writeHash();
  document.querySelectorAll('.dt.sel').forEach(e => e.classList.remove('sel'));
  if (S.sel != null) document.querySelectorAll('.dt[data-pt="' + S.sel + '"]').forEach(e => e.classList.add('sel'));
  renderPane();
  if (S.sel != null) {
    pane.scrollTop = 0;
    const close = pane.querySelector('[data-unsel]');
    if (close) close.focus({ preventScroll: true });
  } else if ($('plq')) $('plq').focus({ preventScroll: true });
}

/* ---------------- dot plots ---------------- */
function waffle(el, pts, o) {
  o = Object.assign({ pitch: 10, r: 3.3, color: s => COLOR[s.c] }, o || {});
  const w = { el, pts, o }; waffles.push(w); return w;
}
function layoutWaffles() {
  for (const w of waffles) {
    const W = Math.max(40, w.el.clientWidth), p = w.o.pitch, n = w.pts.length;
    let cols = Math.max(3, Math.floor(W / p));
    if (w.o.maxCols) cols = Math.min(cols, w.o.maxCols);
    const rows = Math.max(1, Math.ceil(n / cols));
    let s = '<svg class="dots" width="' + cols * p + '" height="' + rows * p + '" viewBox="0 0 ' + cols * p + ' ' + rows * p + '" role="img" aria-label="' + n + ' solutions, one dot each">';
    w.pts.forEach((pt, k) => {
      const cx = (k % cols) * p + p / 2, cy = Math.floor(k / cols) * p + p / 2;
      const cls = 'dt' + (S.sel === pt.i ? ' sel' : '') + (w.o.ghost && w.o.ghost(pt) ? ' ghost' : '') + (w.o.dim && w.o.dim(pt) ? ' dim' : '');
      s += '<circle class="' + cls + '" data-pt="' + pt.i + '" cx="' + cx + '" cy="' + cy + '" r="' + w.o.r + '" fill="' + w.o.color(pt) + '"' + (w.o.ring && w.o.ring(pt) ? ' stroke="#1E1810" stroke-width="1.5"' : '') + '/>';
    });
    w.el.innerHTML = s + '</svg>';
  }
  layoutBand();
}
function layoutBand() {
  const g = document.querySelector('.map .w-grid'), band = g && g.querySelector('.ycband');
  if (!band) return;
  const rows = [];
  g.querySelectorAll('.yclane').forEach(l => { const t = l.offsetTop + l.offsetParent.offsetTop, hgt = l.offsetHeight; if (!rows.some(r => Math.abs(r[0] - t) < 3)) rows.push([t, hgt]); });
  band.innerHTML = rows.map(r => '<i style="top:' + r[0] + 'px;height:' + r[1] + 'px"></i>').join('');
}
let roT = 0;
new ResizeObserver(() => { cancelAnimationFrame(roT); roT = requestAnimationFrame(layoutWaffles); }).observe(pic);

/* ---------------- charts ---------------- */
const sw = c => '<i class="sw" style="background:' + c + '"></i>';   // colour swatch for legends and captions
function barChart(el, o) {
  // o: {cats, series:[{name,color,vals}], hl: index, onBar: true, ylab, xlab, w, h}
  const W = o.w || 640, H = o.h || 230, ml = 34, mr = 10, mt = 14, mb = 34;
  const n = o.cats.length, tot = o.cats.map((_, i) => o.series.reduce((a, s) => a + s.vals[i], 0));
  const max = Math.max(1, ...tot), step = (W - ml - mr) / n, bw = Math.max(2, step * .72);
  const ys = v => mt + (H - mt - mb) * (1 - v / max);
  const tick = max <= 6 ? 1 : max <= 15 ? 5 : max <= 60 ? 10 : max <= 150 ? 25 : max <= 300 ? 50 : 100;
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  for (let t = 0; t <= max; t += tick) s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + ys(t) + '" y2="' + ys(t) + '" stroke="#D8CCAE" stroke-width="0.6"/><text x="' + (ml - 5) + '" y="' + (ys(t) + 3) + '" text-anchor="end">' + t + '</text>';
  o.cats.forEach((c, i) => {
    const x = ml + i * step + (step - bw) / 2;
    let acc = 0;
    s += '<g class="bar' + (o.onBar ? ' click' : '') + '" data-bar="' + i + '"' + (o.barTip ? ' data-tip="' + esc(o.barTip(i)) + '"' : '') + '>';
    s += '<rect x="' + (ml + i * step) + '" y="' + mt + '" width="' + step + '" height="' + (H - mt - mb) + '" fill="transparent"/>';
    o.series.forEach(sr => {
      const v = sr.vals[i]; if (!v) return;
      const y0 = ys(acc), y1 = ys(acc + v); acc += v;
      const hl = o.hl === i || o.hl == null;
      s += '<rect x="' + x + '" y="' + y1 + '" width="' + bw + '" height="' + Math.max(0.5, y0 - y1) + '" fill="' + (sr.colorAt ? sr.colorAt(i) : sr.color) + '" opacity="' + (hl ? 1 : .55) + '"/>';
    });
    if (o.labelTop) s += '<text x="' + (x + bw / 2) + '" y="' + (ys(tot[i]) - 4) + '" text-anchor="middle">' + (tot[i] || '') + '</text>';
    s += '<text x="' + (x + bw / 2) + '" y="' + (H - mb + 13) + '" text-anchor="middle"' + (o.hl === i ? ' style="fill:#1E1810;font-weight:500"' : '') + '>' + c + '</text></g>';
  });
  if (o.xlab) s += '<text class="lbl" x="' + (ml + (W - ml - mr) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(o.xlab) + '</text>';
  s += '</svg>';
  // a colour legend whenever there is more than one series (o.legend: extra [color, tex] entries)
  const lg = (o.series.length > 1 ? o.series.map(sr => [sr.color, sr.lab || sr.name]) : []).concat(o.legend || []);
  el.innerHTML = (lg.length ? '<div class="chlg">' + lg.map(e => '<span>' + sw(e[0]) + T(e[1]) + '</span>').join('') + '</div>' : '') + s;
  if (o.onBar) el.querySelectorAll('.bar').forEach(g => g.addEventListener('click', () => o.onBar(+g.dataset.bar)));
}
function lineChart(el, o) {
  // o: {series:[{name,color,pts:[[x,y]],dash}], xlog, ylog, xmin,xmax,ymin,ymax, refs:[{name, f, color}], xlab}
  const W = 640, H = 260, ml = 40, mr = 92, mt = 12, mb = 34;
  const lx = v => o.xlog ? Math.log10(v) : v, ly = v => o.ylog ? Math.log10(Math.max(v, .8)) : v;
  const X0 = lx(o.xmin), X1 = lx(o.xmax), Y0 = ly(o.ymin), Y1 = ly(o.ymax);
  const xs = v => ml + (W - ml - mr) * (lx(v) - X0) / (X1 - X0), ys = v => mt + (H - mt - mb) * (1 - (ly(v) - Y0) / (Y1 - Y0));
  let s = '<svg viewBox="0 0 ' + W + ' ' + H + '">';
  const xt = o.xticks || [], yt = o.yticks || [];
  xt.forEach(v => { s += '<line x1="' + xs(v) + '" x2="' + xs(v) + '" y1="' + mt + '" y2="' + (H - mb) + '" stroke="#D8CCAE" stroke-width=".6"/><text x="' + xs(v) + '" y="' + (H - mb + 13) + '" text-anchor="middle">' + fmtTick(v) + '</text>'; });
  yt.forEach(v => { s += '<line x1="' + ml + '" x2="' + (W - mr) + '" y1="' + ys(v) + '" y2="' + ys(v) + '" stroke="#D8CCAE" stroke-width=".6"/><text x="' + (ml - 5) + '" y="' + (ys(v) + 3) + '" text-anchor="end">' + fmtTick(v) + '</text>'; });
  (o.refs || []).forEach(r => {
    let d = ''; const N = 60;
    for (let k = 0; k <= N; k++) { const xv = o.xlog ? Math.pow(10, X0 + (X1 - X0) * k / N) : o.xmin + (o.xmax - o.xmin) * k / N; d += (k ? 'L' : 'M') + xs(xv).toFixed(1) + ',' + ys(r.f(xv)).toFixed(1); }
    s += '<path d="' + d + '" fill="none" stroke="' + r.color + '" stroke-width="1.2" stroke-dasharray="5 4"/>';
    s += '<text class="lbl" x="' + (W - mr + 4) + '" y="' + (ys(r.f(o.xmax)) - 8) + '" style="fill:' + r.color + '">' + esc(r.name) + '</text>';
  });
  const labs = [];
  o.series.forEach(sr => {
    const d = sr.pts.map((p, k) => (k ? 'L' : 'M') + xs(p[0]).toFixed(1) + ',' + ys(p[1]).toFixed(1)).join('');
    s += '<path d="' + d + '" fill="none" stroke="' + sr.color + '" stroke-width="1.8"' + (sr.dash ? ' stroke-dasharray="4 3"' : '') + '/>';
    const last = sr.pts[sr.pts.length - 1];
    labs.push({ x: xs(last[0]) + 5, y: ys(last[1]) + 4, t: esc(sr.name) + ' ' + last[1], c: sr.color });
  });
  labs.sort((a, b) => a.y - b.y);                       // keep end labels at least 14px apart
  for (let k = 1; k < labs.length; k++) if (labs[k].y - labs[k - 1].y < 14) labs[k].y = labs[k - 1].y + 14;
  labs.forEach(l => { s += '<text class="lbl" x="' + l.x + '" y="' + l.y + '" style="fill:' + l.c + '">' + l.t + '</text>'; });
  if (o.xlab) s += '<text class="lbl" x="' + (ml + (W - ml - mr) / 2) + '" y="' + (H - 4) + '" text-anchor="middle">' + esc(o.xlab) + '</text>';
  el.innerHTML = s + '</svg>';
}
function fmtTick(v) { if (v >= 1000) { const e = Math.log10(v); if (Math.abs(e - Math.round(e)) < 1e-9) return '10' + '⁰¹²³⁴⁵⁶⁷⁸⁹'[Math.round(e)]; } return String(v); }
// cumulative counts by height (stairs sampled on a log grid)
function cum(filter, Bs) { const hs = SOLS.filter(filter).map(s => s.h).sort((a, b) => a - b); return Bs.map(B => { let lo = 0, hi = hs.length; while (lo < hi) { const md = (lo + hi) >> 1; if (hs[md] <= B) lo = md + 1; else hi = md; } return [B, lo]; }); }
const LOGB = Array.from({ length: 41 }, (_, k) => Math.round(Math.pow(10, 2 + 3 * k / 40)));
function growth(el, keys, refs) {
  const defs = { V: ['V', COLOR.V, s => s.c === 'V'], q: ['quartic', COLOR.V, s => !!s.q, 1], S: ['S', COLOR.S, s => s.c === 'S'], X: ['X', COLOR.X, s => s.c === 'X'], O: ['off M₂', COLOR.O, s => s.c === 'O'], all: ['all', '#1E1810', () => true] };
  const series = keys.map(k => { const d = defs[k]; return { name: d[0], color: d[1], dash: d[3], pts: cum(d[2], LOGB).filter(p => p[1] > 0) }; });
  // spread end labels apart
  const ends = series.map((s, k) => [Math.log10(s.pts[s.pts.length - 1][1]), k]).sort((a, b) => b[0] - a[0]);
  for (let j = 1; j < ends.length; j++) if (ends[j - 1][0] - ends[j][0] < .09) { series[ends[j][1]].dy = 9; }
  lineChart(el, { series, xlog: true, ylog: true, xmin: 100, xmax: 100000, ymin: 1, ymax: 1100, xticks: [100, 1000, 10000, 100000], yticks: [1, 10, 100, 1000], refs, xlab: 'count of solutions with all terms ≤ B (log–log)' });
}

/* ---------------- views ---------------- */
const bLabel = B => m(B >= 100000 ? '10^5' : num(B));
function vizMap(el) {
  const B = S.B, vis = s => s.h <= B;
  const cnt = f => SOLS.filter(s => f(s) && vis(s)).length;
  const HL = { none: null, q: s => !!s.q, d7: s => !!s.d7, y7: s => onY(s, 7) };
  const hl = HL[S.hl];
  const STW = { P: 'Proved', C: 'Computed', J: 'Conjecture', H: 'Heuristic', O: 'Open' };
  const claim = (k, text) => '<div class="claim cl-' + k + '">' + badge(k) + '<span>' + T(text) + '</span></div>';
  const y7 = c => cnt(s => s.c === c && onY(s, 7));
  // a region: big letter label L, then its name, count, a sub-line, the status claim, the dots and the Y_C lane
  const rg = (cls, node, L, title, n, sub, pill, dots, lane) => '<div class="rg ' + cls + '">' +
    '<div class="rg-h whead" data-go="' + node + '" tabindex="0" role="button">' + (L ? '<span class="rg-L">' + m(L) + '</span>' : '') + '<span class="rg-t">' + T(title) + '</span>' + (n != null ? '<span class="rg-n">' + n + '</span>' : '') + '<span class="open">open ›</span></div>' +
    (sub ? '<div class="rg-sub">' + T(sub) + '</div>' : '') + (pill ? claim(pill[0], pill[1]) : '') + (dots ? '<div class="dotsbox" data-w="' + dots + '"></div>' : '') +
    (lane ? '<div class="yclane" data-yc="7" tabindex="0" role="button">' + lane + '</div>' : '') + '</div>';
  const lane = (c, first) => (first ? '<span class="yc-L">' + m('Y_C') + '</span><span class="ycf">a pencil of surfaces in ' + m('W') + ', crossing ' + m('V') + ', ' + m('S') + ' and ' + m('X') + '</span>' : '') +
    '<span class="yc-n">' + T('on $Y_7$: ') + '<b data-y7="' + c + '">' + y7(c) + '</b></span>';
  let h = '<div class="map"><div class="fr"><div class="rg-h" style="margin-bottom:8px"><span class="rg-L">' + m('M_6') + '</span><span class="rg-t">' + T('a sextic fourfold in $\\mathbb P^5$') + '</span><span class="rg-n">' + cnt(() => true) + '</span><span class="hctl">' + T('solutions with terms $\\le$') + ' <span class="bval" id="bval">' + bLabel(B) + '</span><input type="range" id="bslider" min="2" max="5" step="0.05" value="' + Math.log10(B).toFixed(2) + '" aria-label="Largest term allowed"></span></div>';
  h += '<div class="map-top">';
  h += '<div class="map-off">' + rg('dashed c-o', 'off', null, 'off $M_2$', cnt(s => s.c === 'O'), 'no family known', ['H', 'infinitely many (circle method)'], 'O') + '</div>';
  h += '<div class="fr inner map-w"><div class="rg-h whead" data-go="w" tabindex="0" role="button"><span class="rg-L">' + m('W') + '</span><span class="rg-t">' + T('$=M_6\\cap M_2$') + '</span><span class="rg-n">' + cnt(s => s.c !== 'O') + '</span><span class="open">open ›</span></div>' +
    '<div class="rg-sub">' + T('threefold of general type with $710$ nodes, on the quadric ') + '<span class="wlink" data-go="m2">' + T('$M_2\\colon\\sum x_i^2=\\sum u_i^2$') + '</span></div>';
  h += '<div class="w-grid">';
  h += rg('solid c-v v', 'v', 'V', 'Bremner’s K3 surface', cnt(s => s.c === 'V'), '$48$ copies in $W$; degree $8$, three quadrics', ['P', '$V(\\mathbb Q)$ is Zariski dense'], 'V', lane('V', true));
  h += rg('solid c-s', 's', 'S', 'Choudhry’s K3 surface', cnt(s => s.c === 'S'), '$32$ copies; first powers equal too', ['P', '$S$ carries infinitely many rational curves'], 'S', lane('S'));
  h += rg('dashed c-x', 'x', 'X', 'the unexplained points', cnt(s => s.c === 'X'), 'on none of the $48$ rational planes in $M_6$, no $V$, no $S$', ['J', '$X$ lies on finitely many curves, plus a finite set'], 'X', lane('X'));
  h += '<div class="ycband" aria-hidden="true"></div></div><div class="w-foot">';
  h += '<div class="rg vs" data-go="vs" tabindex="0" role="button"><div class="rg-pill" style="margin:0">' + badge('P') + '<span>' + T('$V\\cap S$: trivial points only, for all $48\\times32$ pairs of copies') + '</span><span class="open">open ›</span></div></div>';
  h += '<div class="rg planes" data-go="planes" tabindex="0" role="button"><div class="rg-pill" style="margin:0">' + badge('P') + '<span>' + T('$120$ planes ($48$ rational, $72$ over $\\mathbb Q(i)$): trivial solutions only, left out of the census') + '</span><span class="open">open ›</span></div></div>';
  h += '</div></div></div></div>';
  // controls
  h += '<div class="mctl"><div class="grp"><span class="am-label">Show</span>' + [['none', 'everything'], ['q', 'Brudno’s quartic'], ['d7', 'the degree-$7$ curve'], ['y7', 'on $Y_7$']].map(([k, l]) => '<button type="button" class="chip" data-hl="' + k + '" aria-pressed="' + (S.hl === k) + '">' + T(l) + '</button>').join('') + '</div></div>';
  h += '<p class="cap">' + T('In every box the dots run in order of solution number, left to right and row by row: #1 is the solution with the smallest common sum of sixth powers. Hover over a dot to see which solution it is.') + '</p>';
  h += '<div class="charts2" style="margin-top:12px"><div><div class="sl">Growth with height</div><div class="chart" id="gch"></div></div><div><div class="sl">The $C=7$ spike</div><div class="chart" id="cch"></div><p class="cap" id="cchcap">' + T('Points of $X$ having a rearrangement on $x+y+Cz=u+v+Cw$, by $|C|$. Click a bar to open $Y_C$.') + '</p></div></div>';
  h += '</div>';
  el.innerHTML = h;
  el.querySelectorAll('.dotsbox').forEach(b => {
    const c = b.dataset.w;
    let pts = SOLS.filter(s => s.c === c);
    waffle(b, pts, { pitch: c === 'O' ? 12 : 10, r: c === 'O' ? 3.8 : 3.3, ghost: s => !vis(s), dim: hl ? s => !hl(s) : null });
  });
  $('cchcap').innerHTML = T('Points of $X$ having a rearrangement on $x+y+Cz=u+v+Cw$, by $|C|$. Click a bar to open $Y_C$.');
  el.querySelectorAll('.sl').forEach(e => { e.innerHTML = T(e.textContent); });
  growth($('gch'), ['V', 'q', 'S', 'X', 'O']);
  censusBars($('cch'), ['X'], 15, 7);
  $('bslider').addEventListener('input', e => { const v = +e.target.value; S.B = v >= 4.999 ? 100000 : Math.round(Math.pow(10, v)); updateMapCounts(); });
}
function updateMapCounts() {
  // cheap update: ghost dots and counts without rebuilding the charts
  const B = S.B;
  document.querySelectorAll('.map .dt').forEach(c => { const s = getPt(+c.dataset.pt); c.classList.toggle('ghost', s.h > B); });
  const cnt = f => SOLS.filter(s => f(s) && s.h <= B).length;
  const ns = document.querySelectorAll('.map .rg-n');
  const vals = [cnt(() => true), cnt(s => s.c === 'O'), cnt(s => s.c !== 'O'), cnt(s => s.c === 'V'), cnt(s => s.c === 'S'), cnt(s => s.c === 'X')];
  ns.forEach((e, k) => { if (vals[k] != null) e.textContent = vals[k]; });
  document.querySelectorAll('.map [data-y7]').forEach(e => { const c = e.dataset.y7; e.textContent = cnt(s => s.c === c && onY(s, 7)); });
  $('bval').innerHTML = bLabel(B);
}
function censusBars(el, classes, cmax, hl, onBar) {
  const cats = Array.from({ length: cmax + 1 }, (_, k) => k);
  const names = { V: 'on V', S: 'on S', X: 'in X', O: 'off M₂' };
  const labs = { V: 'on $V$', S: 'on $S$', X: 'in $X$', O: 'off $M_2$' };
  const series = classes.map(c => ({ name: names[c], lab: labs[c], color: COLOR[c], vals: cats.map(C => SOLS.filter(s => s.c === c && s.C.indexOf(C) >= 0).length) }));
  if (classes.length === 1 && classes[0] === 'X') series[0].colorAt = i => i === hl ? '#35598F' : '#B79AAD';
  const xleg = classes.length === 1 && classes[0] === 'X' && hl != null ? [['#B79AAD', 'points of $X$'], ['#35598F', '$C=' + hl + '$']] : null;
  barChart(el, { cats, series, legend: xleg, hl: classes.length === 1 ? null : hl, labelTop: classes.length === 1, xlab: '|C|', onBar: onBar || (i => { go('yc', { C: i }); }),
    barTip: i => '$|C|=' + i + '$: ' + series.map((sr, k) => sr.vals[i] + ' ' + { V: 'on $V$', S: 'on $S$', X: 'in $X$', O: 'off $M_2$' }[classes[k]]).join(', ') + '. ' + (onBar ? 'Click to set $C=' + i + '$: the census solutions on $Y_{' + i + '}$ are then listed in the Points tab on the right.' : 'Click to open the pencil $Y_C$ at $C=' + i + '$.') });
}
function vizM2(el) {
  const edges = [0, 1000, 3000, 10000, 30000, 100000];
  const cats = ['≤10³', '10³–3·10³', '3·10³–10⁴', '10⁴–3·10⁴', '3·10⁴–10⁵'];
  const on = [], off = [];
  for (let k = 1; k < edges.length; k++) { const a = SOLS.filter(s => s.h > edges[k - 1] && s.h <= edges[k]); on.push(a.filter(s => s.c !== 'O').length); off.push(a.filter(s => s.c === 'O').length); }
  el.innerHTML = '<div class="sl">New solutions in each range of height</div><div class="chart" id="m2c"></div><p class="cap" id="m2cap"></p>';
  barChart($('m2c'), { cats, series: [{ name: 'on M₂', lab: 'on $M_2$', color: '#3F7A6E', vals: on }, { name: 'off M₂', lab: 'off $M_2$', color: COLOR.O, vals: off }], labelTop: true, xlab: 'height range' });
  $('m2cap').innerHTML = T('Green: on $M_2$; grey: off $M_2$. Shares by range: ' + on.map((o, k) => Math.round(100 * o / (o + off[k])) + '\\%').map(x => '$' + x + '$').join(', ') + '.');
}
function vizOff(el) {
  el.innerHTML = '<div class="dotsbox" id="offd" style="max-width:520px"></div><div class="sl">Count against the circle-method rate</div><div class="chart" id="offc"></div><p class="cap" id="offcap"></p>';
  waffle($('offd'), SOLS.filter(s => s.c === 'O'), { pitch: 14, r: 4.6, maxCols: 22 });
  const pts = cum(s => s.c === 'O', LOGB).filter(p => p[0] >= 1000);
  lineChart($('offc'), { series: [{ name: 'off M₂', color: COLOR.O, pts }], xlog: true, xmin: 1000, xmax: 100000, ymin: 0, ymax: 90, xticks: [1000, 10000, 100000], yticks: [0, 20, 40, 60, 80],
    refs: [{ name: 'slope 15 per ln B', color: '#B85820', f: B => 14 + 15 * Math.log(B / 1000) }], xlab: 'B (log scale); count of solutions off M₂ with terms ≤ B' });
  $('offcap').innerHTML = T('The heuristic predicts a straight line in $\\ln B$ with slope about $15$; the dashed line starts at the observed count at $B=10^3$. The census is small, and the paper finds the observed increments consistent with the prediction given its variance.');
}
function vizW(el) {
  const c = k => SOLS.filter(s => s.c === k).length;
  el.innerHTML = '<div class="sl">The 938 solutions on W, by where they lie</div><div class="chart" id="wbar"></div><div class="sl">Growth with height</div><div class="chart" id="wg"></div><p class="cap" id="wcap"></p>';
  const tot = c('V') + c('S') + c('X');
  let s = '<svg viewBox="0 0 640 52">'; let x = 0;
  [['V', 'on copies of V'], ['S', 'on copies of S'], ['X', 'X (unexplained)']].forEach(([k, n]) => { const w = 640 * c(k) / tot; s += '<g class="bar click" data-go="' + CLASSNODE[k] + '"><rect x="' + x + '" y="0" width="' + (w - 2) + '" height="26" fill="' + COLOR[k] + '"/><text class="lbl" x="' + (x + 4) + '" y="44">' + n + ' ' + c(k) + '</text></g>'; x += w; });
  $('wbar').innerHTML = s + '</svg>';
  growth($('wg'), ['V', 'S', 'X'], [{ name: 'B^0.4', color: COLOR.X, f: B => 81 * Math.pow(B / 1e5, .4) }]);
  $('wcap').innerHTML = T('The dashed curve is $c\\,B^{0.4}$ through the count of $X$ at $10^5$. On a threefold of general type random points would not grow at all.');
}
function vizPlanes(el) {
  let s = '<svg viewBox="0 0 640 150" style="max-width:640px">';
  for (let k = 0; k < 120; k++) { const x = (k % 24) * 26 + 4, y = Math.floor(k / 24) * 26 + 4, rat = k < 48; s += '<rect x="' + x + '" y="' + y + '" width="20" height="20" rx="2" fill="' + (rat ? '#5C5142' : '#FBF6E8') + '" stroke="#5C5142" stroke-width="1"' + (rat ? '' : ' stroke-dasharray="3 2"') + '/>'; }
  el.innerHTML = '<div class="chart">' + s + '</svg></div><p class="cap">' + T('Filled: the $48$ planes defined over $\\mathbb Q$, such as $u=x,\\ v=y,\\ w=z$. Dashed: the $72$ defined over $\\mathbb Q(i)$, such as $x=iy,\\ u=iv,\\ z=w$.') + '</p>';
}
function vizV(el) {
  el.innerHTML = '<div class="dotsbox" id="vd"></div><p class="cap">' + T('The $726$ census points on $V$, in order of solution number, row by row. Dark: the $219$ on Brudno’s quartic. Click a dot to see that solution.') + '</p>';
  const v = SOLS.filter(s => s.c === 'V');
  waffle($('vd'), v, { color: s => s.q ? '#24584E' : '#8DB8AD' });
}
function evaluator(el, o) {
  // o: {forms() -> forms, title, extra(htmlBefore), note(v) -> html}
  let h = '<div class="ev">' + (o.pre || '') + '<div class="ev-row"><label for="evm">' + m('m') + '</label><input class="am-input" id="evm" type="text" spellcheck="false" aria-describedby="evo" value="' + S.mn[0] + '"><label for="evn">' + m('n') + '</label><input class="am-input" id="evn" type="text" spellcheck="false" aria-describedby="evo" value="' + S.mn[1] + '"><button class="am-btn" id="evr" type="button">Random</button><a class="cl" id="familyLink" target="_blank" rel="noopener" title="Open in a new tab or copy this link to share the parameters">Link to this calculation ↗</a></div><div class="ev-out" id="evo" role="status"></div></div>';
  el.insertAdjacentHTML('beforeend', h);
  const run = () => {
    $('familyLink').hidden = true;
    const mm = parameter($('evm').value), nn = parameter($('evn').value);
    $('evm').setAttribute('aria-invalid', mm === null);
    $('evn').setAttribute('aria-invalid', nn === null);
    if (mm === null || nn === null) { $('evo').innerHTML = '<span class="note">' + T('Use whole numbers written in digits, with $|m|,|n|\\le10^6$.') + '</span>'; return; }
    const v = evalForms(o.forms(), mm, nn);
    if (v.every(x => x === 0n)) { $('evo').innerHTML = '<span class="note">' + T(mm || nn ? 'All six coordinates vanish. These parameters do not define a projective point.' : '$(m,n)=(0,0)$ is not a point.') + '</span>'; return; }
    S.mn = [mm, nn];
    const [ok] = checkSix(v), sq = v[0] * v[0] + v[1] * v[1] + v[2] * v[2] === v[3] * v[3] + v[4] * v[4] + v[5] * v[5];
    const trivial = isTrivial(v), k = bigKey(v), hit = k && BYKEY.get(k);
    const a = v.slice(0, 3).map(absB), b = v.slice(3).map(absB);
    let r = '<div class="big">(' + v.slice(0, 3).map(String).join(', ') + ' | ' + v.slice(3).map(String).join(', ') + ')</div>';
    r += '<div style="margin-top:6px">' + (ok ? '<span class="ok">✓</span> ' + T('$\\sum x^6=\\sum u^6$') : '<span class="bad">✗ not a solution</span>') + (sq ? ' &nbsp;<span class="ok">✓</span> ' + T('$\\sum x^2=\\sum u^2$') : '') + (o.extraCheck ? o.extraCheck(v) : '') + '</div>';
    r += '<div style="margin-top:4px">' + (trivial ? T('A trivial solution (the two sides agree up to order and sign).') : hit ? 'In the census: <button type="button" class="cl" data-pt="' + hit.i + '">solution #' + hit.i + '</button>' + T(', height $' + num(hit.h) + '$.') : T('Height ' + (a.concat(b).some(x => x > 100000n) ? 'above $10^5$, beyond the census.' : 'within the census.'))) + '</div>';
    if (o.after) r += o.after(mm, nn);
    $('evo').innerHTML = r;
    $('familyLink').hidden = false;
    writeHash();
  };
  $('evm').addEventListener('input', run); $('evn').addEventListener('input', run);
  $('evr').addEventListener('click', () => { let a, b; do { a = Math.round(Math.random() * 18 - 9); b = Math.round(Math.random() * 18 - 9); } while (gcdB(BigInt(a), BigInt(b)) !== 1n); $('evm').value = a; $('evn').value = b; run(); });
  run();
  return run;
}
function vizBrudno(el) {
  const secs = DATA.sections;
  let t = '<div class="sl">The twelve sections of degree at most 12, up to symmetry</div><div class="tblwrap"><table class="tbl"><thead><tr><th>orbit</th><th class="l">representative</th><th>degree</th><th class="l">what it is</th></tr></thead><tbody>';
  const lin = mw => { let r = ''; [0, 1, 2].forEach(j => { const c = mw[j]; if (!c) return; r += (c < 0 ? '-' : r ? '+' : '') + (Math.abs(c) === 1 ? '' : Math.abs(c)) + 'g_' + (j + 1); }); return r || '0\\ (\\Gamma_5)'; };
  secs.forEach((s, k) => { const mw = s.mw; t += '<tr class="click' + (S.sec === k ? ' hl' : '') + '" data-sec="' + k + '" data-tip="Load this section into the calculator above"><td>' + s.orbit + '</td><td class="l">' + m(lin(mw)) + '</td><td>' + s.deg + '</td><td class="l">' + T(SECTION_NAMES[k]) + '</td></tr>'; });
  t += '</tbody></table></div>';
  el.innerHTML = '<div class="sl">Evaluate a section at λ = m/n</div>';
  el.querySelector('.sl').innerHTML = T('Evaluate a section at $\\lambda=m/n$');
  const sel = '<div class="ev-row" style="margin-bottom:8px"><label class="am-label" for="secsel">Section</label><select class="am-input" id="secsel">' + secs.map((s, k) => '<option value="' + k + '"' + (S.sec === k ? ' selected' : '') + '>orbit ' + s.orbit + ', degree ' + s.deg + '</option>').join('') + '</select></div>';
  const run = evaluator(el, { pre: sel, forms: () => secs[S.sec].forms });
  el.insertAdjacentHTML('beforeend', t);
  el.querySelectorAll('.sl').forEach(e => { if (/representative/.test(e.textContent)) e.innerHTML = T(e.textContent); });
  const pick = k => { S.sec = k; $('secsel').value = k; el.querySelectorAll('tr[data-sec]').forEach(r => r.classList.toggle('hl', +r.dataset.sec === k)); run(); };
  $('secsel').addEventListener('change', e => pick(+e.target.value));
  el.querySelectorAll('tr[data-sec]').forEach(r => r.addEventListener('click', () => pick(+r.dataset.sec)));
  el.insertAdjacentHTML('beforeend', '<p class="cap">' + T('Sections are written $n_1g_1+n_2g_2+n_3g_3$ in Bremner’s generators (zero section $\\Gamma_5$). The new degree-$7$ curve gives Subba Rao’s #1 at $(m,n)=(1,3)$ and #2 at $(3,2)$.') + '</p>');
}
function vizQuartic(el) {
  evaluator(el, {
    forms: () => QUARTIC,
    extraCheck: v => (3n * v[0] + v[1] + v[2] === 3n * v[3] + v[4] + v[5]) ? ' &nbsp;<span class="ok">✓</span> ' + T('$3x+y+z=3u+v+w$') : '',
    after: (a, b) => '<div class="note" style="margin-top:4px">' + T('The same solution comes from $(m:n)=(' + (-3 * (a + b)) + ':' + (a + 3 * b) + ')$, its image under Brudno’s involution.') + '</div>',
  });
  el.insertAdjacentHTML('beforeend', '<div class="sl">Its share of V</div><div class="chart" id="qg"></div><p class="cap">' + T('Census points on the quartic against all points on $V$; the dashed curve is $c\\,B^{1/2}$ through the count at $10^5$.') + '</p>');
  el.querySelectorAll('.sl').forEach(e => { e.innerHTML = T(e.textContent.replace('V', '$V$')); });
  growth($('qg'), ['V', 'q'], [{ name: 'B^1/2', color: '#24584E', f: B => 219 * Math.sqrt(B / 1e5) }]);
}
function vizD6(el) {
  evaluator(el, {
    forms: () => D6,
    extraCheck: v => (v[0] + v[1] + v[2] === v[3] + v[4] + v[5]) ? ' &nbsp;<span class="ok">✓</span> ' + T('$x+y+z=u+v+w$') : '',
  });
}
function vizD7(el) {
  evaluator(el, {
    forms: () => D7,
    extraCheck: v => (v[0] + v[1] + v[2] === v[3] + v[4] + v[5]) ? ' &nbsp;<span class="ok">✓</span> ' + T('$x+y+z=u+v+w$') : '',
  });
}
/* the Brudno–Kaplansky curve: exact rational arithmetic */
function fr(n, d) { n = BigInt(n); d = BigInt(d === undefined ? 1 : d); if (d < 0n) { n = -n; d = -d; } const g = gcdB(n, d) || 1n; return [n / g, d / g]; }
const fadd = (a, b) => fr(a[0] * b[1] + b[0] * a[1], a[1] * b[1]), fsub = (a, b) => fr(a[0] * b[1] - b[0] * a[1], a[1] * b[1]);
const fmul = (a, b) => fr(a[0] * b[0], a[1] * b[1]), fdiv = (a, b) => fr(a[0] * b[1], a[1] * b[0]);
function e1add(P, Q) { // W^2 = 20T^3+14T^2+4T+1; points as [T,W] or null (origin)
  if (!P) return Q; if (!Q) return P;
  let s;
  if (P[0][0] === Q[0][0] && P[0][1] === Q[0][1]) {
    if (P[1][0] === -Q[1][0] && P[1][1] === Q[1][1]) return null;
    const T = P[0]; s = fdiv(fadd(fadd(fmul(fr(60), fmul(T, T)), fmul(fr(28), T)), fr(4)), fmul(fr(2), P[1]));
  } else s = fdiv(fsub(Q[1], P[1]), fsub(Q[0], P[0]));
  const T3 = fsub(fsub(fdiv(fsub(fmul(s, s), fr(14)), fr(20)), P[0]), Q[0]);
  const W3 = fr(-(fadd(P[1], fmul(s, fsub(T3, P[0])))[0]), fadd(P[1], fmul(s, fsub(T3, P[0])))[1]);
  return [T3, W3];
}
function e1sol(P) {
  const [T, W] = P, one = fr(1), two = fr(2);
  const x = fmul(fadd(T, one), W), y = fmul(fadd(fmul(two, T), one), fadd(T, one)), z = fr(-fmul(T, W)[0], fmul(T, W)[1]);
  const u = fmul(fmul(fr(3), T), fadd(fmul(two, T), one)), v = fsub(y, z), w = fadd(y, z);
  const all = [x, y, z, u, v, w]; let L = 1n; all.forEach(q => { L = L / gcdB(L, q[1]) * q[1]; });
  return primitive(all.map(q => q[0] * (L / q[1])));
}
function vizE1(el) {
  const P = [fr(-1, 4), fr(3, 4)];
  let Q = null, rows = '';
  for (let n = 1; n <= 9; n++) {
    Q = e1add(Q, P);
    const v = e1sol(Q), [ok] = checkSix(v), k = bigKey(v), hit = k && BYKEY.get(k), digits = String(v.map(absB).reduce((a, b) => a > b ? a : b)).length;
    rows += '<tr><td>' + m(n + 'P') + '</td><td class="l mono">' + (n <= 5 ? Q[0][0] + (Q[0][1] !== 1n ? '/' + Q[0][1] : '') : '…') + '</td><td>' + digits + '</td><td class="l">' +
      (isTrivial(v) ? 'trivial' : hit ? '<span class="cl" data-pt="' + hit.i + '">#' + hit.i + '</span>' : (digits > 6 ? 'beyond the census' : '')) + '</td><td>' + (ok ? '<span class="ok">✓</span>' : '<span class="bad">✗</span>') + '</td><td class="l mono" style="word-break:break-all">' + (digits <= 24 ? v.map(absB).join(' ') : '') + '</td></tr>';
  }
  el.innerHTML = '<div class="tblwrap"><table class="tbl"><thead><tr><th></th><th class="l">T</th><th>digits</th><th class="l">census</th><th>check</th><th class="l">solution (absolute values)</th></tr></thead><tbody>' + rows + '</tbody></table></div><p class="cap">' +
    T('Each row is computed here by the chord-and-tangent law and checked in exact arithmetic. The number of digits grows like $n^2$, because the canonical height of $nP$ is $n^2\\hat h(P)$: points of an elliptic curve are far sparser than those of a polynomial family, whose height grows only like a fixed power of the parameter.') + '</p>';
}
function vizPhi(el) {
  el.innerHTML = '<div class="sl">Rank of the fibre over t</div><div class="chart" id="phc"></div><p class="cap">' + T('Ranks of $E_t(\\mathbb Q)$ for the small integers $t$ that were computed. The generic rank is $2$; $t=7$ (where $Y_7$ lives) drops to $1$.') + '</p>';
  el.querySelector('.sl').innerHTML = T('Rank of the fibre over $t$');
  barChart($('phc'), { cats: PHI_RANKS.map(r => r[0]), series: [{ name: 'rank', color: '#3F7A6E', vals: PHI_RANKS.map(r => r[1]), colorAt: i => PHI_RANKS[i][0] === 7 ? '#35598F' : '#3F7A6E' }], legend: [['#3F7A6E', 'fibres $E_t$'], ['#35598F', '$t=7$']], labelTop: true, xlab: 't', h: 200 });
}
function vizCurves(el) {
  el.innerHTML = '<div class="sl">Q-rational smooth rational curves, symmetry classes by degree</div><div class="chart" id="cvc"></div>';
  el.querySelector('.sl').innerHTML = T('$\\mathbb Q$-rational smooth rational curves on $V$, classes up to symmetry, by degree');
  barChart($('cvc'), { cats: CURVES_BY_DEG.map(r => r[0]), series: [{ name: 'Q-orbits', color: '#3F7A6E', vals: CURVES_BY_DEG.map(r => r[5]) }], labelTop: true, xlab: 'degree', h: 200 });
  let t = '<div class="tblwrap"><table class="tbl"><thead><tr><th>degree</th><th>(−2)-classes</th><th>curves over Q(i)</th><th>up to symmetry</th><th>curves over Q</th><th>up to symmetry</th></tr></thead><tbody>';
  CURVES_BY_DEG.forEach(r => { t += '<tr>' + r.map(x => '<td>' + x.toLocaleString('en-US') + '</td>').join('') + '</tr>'; });
  el.insertAdjacentHTML('beforeend', t + '</tbody></table></div><p class="cap">' + T('Degree $1$: the lines; degree $2$: the conics; none in degree $3$. In degrees $4$–$6$ the $\\mathbb Q$-classes are Bremner’s four curves. Symmetry here is the group of order $48$.') + '</p>');
}
function vizBC(el) {
  let s = '<svg viewBox="0 0 640 74">';
  for (let d = 1; d <= 26; d++) { const x = (d - 1) * 24 + 4, done = d <= 21; s += '<rect x="' + x + '" y="8" width="20" height="28" rx="2" fill="' + (done ? '#1E1810' : '#FBF6E8') + '" stroke="' + (done ? '#1E1810' : '#B85820') + '"' + (done ? '' : ' stroke-dasharray="3 2"') + '/><text x="' + (x + 10) + '" y="52" text-anchor="middle">' + d + '</text>'; }
  s += '<text class="lbl" x="4" y="70">explicit through degree 21</text><text class="lbl" x="508" y="70" style="fill:#8A3F12">open beyond</text></svg>';
  el.innerHTML = '<div class="chart">' + s + '</div><p class="cap">' + T('Degrees in which every rational curve on $V$ is known to come from a line or conic by the explicit moves. Beyond degree $21$ the statement is known to hold with some finite set of moves, not yet these.') + '</p>';
}
function vizHyp(el) {
  let t = '<div class="tblwrap"><table class="tbl"><thead><tr><th class="l">hyperplane coefficients</th><th>deg</th><th>genus</th><th>points</th><th>rank</th><th>conductor</th></tr></thead><tbody>';
  DATA.vcurves.forEach(c => { t += '<tr><td class="l mono">' + c.H.join(' ') + '</td><td>' + c.deg + '</td><td>' + c.g + '</td><td>' + c.n + '</td><td>' + (c.rank === '—' ? '' : c.rank) + '</td><td class="mono">' + (c.cond === '—' ? '' : c.cond) + '</td></tr>'; });
  el.innerHTML = t + '</tbody></table></div><p class="cap">' + T('Each row is a hyperplane $a_1x+\\dots+a_6w=0$ (in a fixed frame) whose section of $V$, after removing lines and conics, is a curve through at least $7$ census points of height $\\le30\\,000$. Genus-one curves come with the rank of their Jacobian.') + '</p>';
}
function vizVS(el) {
  el.innerHTML = '<div class="vsbox"><svg viewBox="0 0 300 150" style="width:300px;max-width:100%"><ellipse cx="110" cy="75" rx="90" ry="62" fill="#3F7A6E" fill-opacity=".12" stroke="#3F7A6E" stroke-width="1.6"/><ellipse cx="190" cy="75" rx="90" ry="62" fill="#B85820" fill-opacity=".10" stroke="#B85820" stroke-width="1.6"/><text x="60" y="80" style="font:italic 22px Fraunces,serif;fill:#3F7A6E">V</text><text x="228" y="80" style="font:italic 22px Fraunces,serif;fill:#B85820">S</text><text x="150" y="86" text-anchor="middle" style="font:300 34px Fraunces,serif;fill:#1E1810">∅</text></svg><div>' +
    '<div class="eqn">' + m('y^2=x^3+12933x-2285226', true) + '</div><p class="cap">' + T('The curve that decides it: conductor $110$, Mordell–Weil group $\\mathbb Z/5$, all five points trivial.') + '</p></div></div>';
}
function vizS(el) {
  el.innerHTML = '<div class="dotsbox" id="sd" style="max-width:640px"></div><p class="cap">' + T('The $131$ census points on $S$, in order of solution number. Dark: the $19$ on the degree-$7$ curve. Ringed: the $8$ on the degree-$6$ curve.') + '</p>';
  const v = SOLS.filter(s => s.c === 'S');
  waffle($('sd'), v, { pitch: 12, r: 4, maxCols: 33, color: s => s.d7 ? '#8A3F12' : '#E0A57E', ring: s => !!s.d6 });
}
function vizChp(el) {
  const fr_ = DATA.chfib || {};
  el.innerHTML = '<div class="sl">Fibres that carry census points, by rank</div><div class="chart" id="chc"></div><p class="cap" id="chcap"></p>';
  const cats = Object.keys(fr_).sort();
  barChart($('chc'), { cats, series: [{ name: 'fibres', color: COLOR.S, vals: cats.map(k => fr_[k]) }], labelTop: true, xlab: 'rank of the fibre', h: 190, w: 420 });
  $('chcap').innerHTML = T('Each solution on $S$ (height $\\le30\\,000$) lies on several fibres, one for each way of pairing its terms. The bar marked ? counts fibres whose rank was not determined. Every fibre whose rank is known has positive rank, although the pencil as a whole has rank $0$.');
}
function vizX(el) {
  el.innerHTML = '<div class="dotsbox" id="xd" style="max-width:560px"></div><p class="cap">' + T('The $81$ points of $X$, in order of solution number;') + ' ' + sw('#35598F') + T('the $11$ on $Y_7$.') + '</p><div class="charts2"><div><div class="sl">By hyperplane</div><div class="chart" id="xc"></div><p class="cap">' + T('Points with a rearrangement on $x+y+Cz=u+v+Cw$, by $|C|$. Click a bar to open $Y_C$.') + '</p></div><div><div class="sl">Growth</div><div class="chart" id="xg"></div></div></div>';
  const v = SOLS.filter(s => s.c === 'X'), y = s => onY(s, 7);
  waffle($('xd'), v, { pitch: 13, r: 4.3, maxCols: 27, color: s => y(s) ? '#35598F' : COLOR.X });
  censusBars($('xc'), ['X'], 15, 7);
  growth($('xg'), ['X'], [{ name: 'B^0.4', color: COLOR.X, f: B => 81 * Math.pow(B / 1e5, .4) }]);
}
function vizYC(el) {
  el.innerHTML = '<div class="ev-row" style="margin-bottom:6px"><span class="am-label">Choose</span><label for="cin">' + m('|C|=') + '</label><input class="am-input" id="cin" type="number" min="0" max="60" value="' + S.C + '" style="width:74px"><input type="range" id="crng" min="0" max="60" value="' + S.C + '" aria-label="C"><span id="csum" role="status" class="note"></span></div>' +
    '<div class="sl">Census points on Y_C, by |C|</div><div class="chart" id="ycc"></div><p class="cap">' + T('The chart covers $0$ through $30$. The controls and point list go to $60$. Bars are stacked by kind of point. $C=1$ is $S$ itself; on $V$, $C=3$ gives Brudno’s quartic, which lies on $3x+y+z=3u+v+w$, plus $8$ more points. Click a bar to choose $C$.') + '</p>' +
    '<div class="sl">How H_C meets V</div><div class="tblwrap"><table class="tbl"><thead><tr><th>positions</th><th class="l">components</th><th>genus</th><th class="l">rational points of the main curve</th></tr></thead><tbody>' +
    '<tr><td>96</td><td class="l">smooth octic</td><td>5</td><td class="l">' + T(badge('P') + ' finitely many on the octic') + '</td></tr><tr><td>96</td><td class="l">conic + sextic</td><td>2</td><td class="l">' + T(badge('P') + ' finitely many on the sextic') + '</td></tr><tr><td>48</td><td class="l">line + septic</td><td>3</td><td class="l">' + T(badge('P') + ' finitely many on the septic') + '</td></tr><tr><td>48</td><td class="l">line + conic + quintic</td><td>1</td><td class="l">' + T(badge('P') + ' a fibre of $\\varphi$: rank $\\ge2$ for almost all $C$') + '</td></tr></tbody></table></div>';
  el.querySelectorAll('.sl').forEach(e => { e.innerHTML = T(e.textContent.replace('Y_C', '$Y_C$').replace('|C|', '$|C|$').replace('H_C', '$H_C$').replace(' V', ' $V$')); });
  const draw = () => {
    censusBars($('ycc'), ['V', 'S', 'X'], 30, S.C <= 30 ? S.C : null, i => setC(i));
    const on = SOLS.filter(s => onY(s, S.C)), c = k => on.filter(s => s.c === k).length;
    $('csum').innerHTML = T('$' + on.length + '$ census points on $Y_{' + S.C + '}$: $' + c('V') + '$ on $V$, $' + c('S') + '$ on $S$, $' + c('X') + '$ in $X$.');
  };
  const setC = c => { S.C = c; $('cin').value = S.C; $('cin').setAttribute('aria-invalid', 'false'); $('crng').value = S.C; draw(); writeHash(); renderPane(); };
  $('cin').addEventListener('input', e => { const n = parameter(e.target.value);
    if (n !== null && n >= 0 && n <= 60) setC(n);
    else {
      e.target.setAttribute('aria-invalid', 'true');
      $('csum').textContent = 'Use 0 to 60 in whole numbers. The chart and list still show |C| = ' + S.C + '.';
    } });
  $('crng').addEventListener('input', e => setC(+e.target.value));
  draw();
}
function vizY7(el) {
  const pts = SOLS.filter(s => onY(s, 7)).concat(Y7X);
  el.innerHTML = '<div class="dotsbox" id="y7d" style="max-width:520px"></div><p class="cap">' + T('All $35$ points of $Y_7$ up to height $10^6$, in order:') + ' ' + sw(COLOR.V) + T('$24$ on $V$ (the last two, ringed, are above $10^5$) and') + ' ' + sw(COLOR.X) + T('$11$ in $X$.') + '</p>' +
    '<div class="sl">The two elliptic curves</div><div class="tblwrap"><table class="tbl"><thead><tr><th class="l">fibre of φ</th><th class="l">curve</th><th>rank</th></tr></thead><tbody><tr><td class="l">' + m('t=7') + '</td><td class="l">' + m('850\\mathrm k2') + '</td><td>1</td></tr><tr><td class="l">' + m('t=-7') + '</td><td class="l">' + T('conductor $2\\,342\\,490$') + '</td><td>2</td></tr></tbody></table></div>';
  el.querySelector('th.l').innerHTML = T('fibre of $\\varphi$');
  waffle($('y7d'), pts, { pitch: 16, r: 5.2 });
  setTimeout(() => document.querySelectorAll('#y7d .dt').forEach(c => { if (/^Y/.test(c.dataset.pt)) { c.setAttribute('stroke', '#35598F'); c.setAttribute('stroke-width', '2'); } }), 0);
}

/* ---------------- hover tooltips: say what a click will do ---------------- */
const tip = document.createElement('div'); tip.className = 'tip'; tip.setAttribute('role', 'tooltip'); document.body.appendChild(tip);
let tipEl = null, tipT = 0, tipXY = [0, 0];
function tipText(el) {
  if (el.dataset.tip) return el.dataset.tip;
  if (el.dataset.unsel) return 'Close this card';
  if (el.dataset.pt) {
    const s = getPt(/^\d+$/.test(el.dataset.pt) ? +el.dataset.pt : el.dataset.pt); if (!s) return '';
    const head = (s.extra ? 'A point of $Y_7$ above $10^5$' : '<b>#' + s.i + '</b>') + ' &nbsp;' + solShort(s.t);
    return head + '<br>' + (S.sel === s.i ? 'Click to close its card.' : 'Click to show this solution in the side panel.');
  }
  if (el.dataset.yc) return el.classList.contains('yclane') ? 'The surfaces $Y_C=W\\cap\\{x+y+Cz=u+v+Cw\\}$ cut across $V$, $S$ and $X$; the counts are for $C=7$, where $11$ points of $X$ lie although about $1.6$ would be expected. Click to open the pencil $Y_C$ at $C=7$.' : 'Open the pencil $Y_C$ at $C=' + el.dataset.yc + '$.';
  if (el.dataset.hl) return el.dataset.hl === 'none' ? 'Show all dots at full strength' : 'Dim every dot that is not ' + { q: 'on Brudno’s quartic', d7: 'on the degree-$7$ curve on $S$', y7: 'on $Y_7$' }[el.dataset.hl];
  if (el.dataset.go) {
    if (el.classList.contains('crumb')) return el.classList.contains('cur') ? '' : 'Go back to ' + GOTIP[el.dataset.go];
    return 'Opens ' + GOTIP[el.dataset.go] + '.';
  }
  return '';
}
function showTip() {
  if (!tipEl || !document.body.contains(tipEl)) return;
  const t = tipText(tipEl); if (!t) return;
  tip.innerHTML = T(t); tip.style.display = 'block';
  const r = tip.getBoundingClientRect(), W = innerWidth, H = innerHeight;
  let x = tipXY[0] + 14, y = tipXY[1] + 18;
  if (x + r.width > W - 6) x = Math.max(6, W - r.width - 6);
  if (y + r.height > H - 6) y = tipXY[1] - r.height - 10;
  tip.style.left = x + 'px'; tip.style.top = y + 'px';
}
function hideTip() { clearTimeout(tipT); tip.style.display = 'none'; }
const TIPSEL = '[data-tip],[data-pt],[data-go],[data-yc],[data-hl],[data-unsel]';
document.addEventListener('mouseover', e => {
  const el = e.target.closest && e.target.closest(TIPSEL);
  if (el === tipEl) return;
  hideTip(); tipEl = el;
  if (el) tipT = setTimeout(showTip, 450);
});
document.addEventListener('mousemove', e => { tipXY = [e.clientX, e.clientY]; });
document.addEventListener('scroll', hideTip, true);
document.addEventListener('mousedown', hideTip);

/* ---------------- events ---------------- */
document.addEventListener('click', e => {
  const t = e.target.closest('[data-pt],[data-go],[data-yc],[data-hl],[data-unsel]');
  if (!t) return;
  if (t.dataset.unsel) { select(S.sel); return; }
  if (t.dataset.pt) { e.stopPropagation(); const v = t.dataset.pt; select(/^\d+$/.test(v) ? +v : v); return; }
  if (t.dataset.yc) { go('yc', { C: +t.dataset.yc }); return; }
  if (t.dataset.hl) { S.hl = t.dataset.hl; render(); return; }
  if (t.dataset.go) {
    const node = t.dataset.go, point = t.dataset.family && getPt(S.sel);
    const mn = point && point[FAMILIES[node]];
    go(node, { mn });
    if (mn) $('evm').focus({ preventScroll: true });
  }
});
document.addEventListener('keydown', e => {
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.rg[data-go],.whead')) { e.preventDefault(); go(e.target.dataset.go); }
  if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('.yclane')) { e.preventDefault(); go('yc', { C: 7 }); }
  if (e.key === 'Backspace' && !/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) && !$('backBtn').disabled) { e.preventDefault(); goBack(); }
});
$('tabF').addEventListener('click', () => setTab('F'));
$('tabP').addEventListener('click', () => setTab('P'));
$('mapBtn').addEventListener('click', () => go('m6'));
$('backBtn').addEventListener('click', goBack);
window.addEventListener('katex-ready', render);
window.addEventListener('hashchange', () => { readHash(); render(); });
readHash();
render();
})();
