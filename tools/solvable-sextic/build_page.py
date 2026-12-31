#!/usr/bin/env python3
"""Build the Solvable Sextic walkthrough from one source.

Writes ../../solvable-sextic.html (the page on affinemess.com) and solvable-sextic.ipynb (the Sage notebook
offered for download). Edit the CONTENT list below, then run:  python3 tools/solvable-sextic/build_page.py

Origin: Alon's Quora answer "Stay, stranger, to see a solvable sextic solved" (2024) and his Sage notebook in
the repo alonamit1729/Python-Sage-demos ("Solvable Sextic.ipynb", which stopped after the fixed fields).
The Sage outputs below are from his 2024 runs (the notebook and the answer's screenshots). They were checked
independently with PARI/GP in December 2026; the postscript was computed then with PARI/GP.
"""
import html
import json
import pathlib
import re

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parent.parent
SLUG = "solvable-sextic"

# --------------------------------------------------------------------------------------------- content
# ('md', markdown with $inline$ and $$display$$ math)   ('code', sage source, [outputs])   ('fig', key)
# an output is ('text', str) or ('tex', latex)

DEG24 = (r"\begin{aligned}&x^{24} + 12x^{22} + 70x^{20} + 339x^{18} + 1139x^{16} + 3843x^{14} + 5572x^{12}\\"
         r"&\quad + 12399x^{10} + 47696x^{8} + 113322x^{6} + 113893x^{4} + 55521x^{2} + 39601\end{aligned}")
CARDANO = (r"-\frac{1}{6}\left(\frac{1}{2}\right)^{1/3}\left(21\sqrt{199}\sqrt{3}-2711\right)^{1/3}\left(i\sqrt{3}+1\right)"
           r"-\frac{121\left(\frac{1}{2}\right)^{2/3}\left(-i\sqrt{3}+1\right)}{3\left(21\sqrt{199}\sqrt{3}-2711\right)^{1/3}}"
           r"-\frac{22}{3}")
FACTORS = (r"\begin{aligned}&\left(y^{2} + \left(-\tfrac{3}{7}u^{2} - \tfrac{55}{7}u - \tfrac{159}{7}\right)y - 1\right)\\ \cdot\,&"
           r"\left(y^{2} + \left(-\tfrac{1}{2}v + \tfrac{3}{14}u^{2} + \tfrac{55}{14}u + \tfrac{83}{7}\right)y - 1\right)\\ \cdot\,&"
           r"\left(y^{2} + \left(\tfrac{1}{2}v + \tfrac{3}{14}u^{2} + \tfrac{55}{14}u + \tfrac{83}{7}\right)y - 1\right)\end{aligned}")

CONTENT = [
('md', r"""# A Solvable Sextic, Solved

### Galois theory, carried out in Sage, on a polynomial whose coefficients are all ±1

Someone on Quora asked whether there is an exact solution of

$$z^{N} + z^{N-1} + r_1 z^{N-2} + \dots + r_{N-2}\,z + r_{N-1} = 0,$$

where every $r_i$ is $+1$ or $-1$. Let's call these polynomials *PM1*, for "plus or minus 1". This page grew out of [my answer](https://www.quora.com/Is-there-an-exact-solution-of-the-polynomial-having-the-form-z-N-z-N-1-r-1-Z-N-2-r-N-1-z-0-0-The-integer-N-takes-a-value-from-1-2-3-and-r-1-r-N-1-take-a-value-only-of-either-one-or-minus-one?topAns=1477743814163947).

"Exact solution" isn't quite the right term: every polynomial has exact solutions. What the question means is nice, explicit expressions for the roots, and the usual reading of that is *solutions in radicals*.

So, can PM1 polynomials be solved with radicals? Usually, no. But rarely, yes, for essentially two different reasons.

One reason is that PM1 polynomials are sometimes reducible:

$$z^6 + z^5 - z^4 - z^3 - z^2 - z - 1 = (z^3 - z - 1)(z^3 + z^2 + 1).$$

Solving the polynomial on the left is the same as solving the smaller ones on the right, and since cubics are always solvable by radicals, we're good.

Very often, though, the PM1 polynomial itself is irreducible. When can an irreducible polynomial be solved in radicals? This is what Galois theory is about. Every polynomial with rational coefficients has a *Galois group*, and its roots have radical expressions precisely when that group is *solvable*: when it can be pieced together from very simple parts (cyclic groups).

In degree $5$, every PM1 polynomial is either reducible (so solvable by radicals) or has the full symmetric group $S_5$ as its Galois group. Of the sixteen, ten are reducible and six have group $S_5$. That group is not solvable, so those six have no radical expressions for their roots. There are other ways to write the roots (Bring radicals, theta functions), but not simple radical expressions.

In degree $6$ things are more fun. Again some PM1 polynomials are reducible and many irreducible ones have the unsolvable group $S_6$, but a few have much smaller Galois groups: smaller and solvable.

A personal confession: I had long wanted to use Sage to apply Galois theory to a solvable polynomial of high degree, and this question finally coaxed me into doing just that. Here is how it goes."""),

('md', r"""## 1. The polynomial

Construct the ring of polynomials with integer coefficients, $R = \mathbb{Z}[x]$, and define

$$p(x) = x^6 + x^5 + x^4 - x^3 - x^2 + x - 1.$$

It is one of the few solvable PM1 sextics; the postscript lists all of them."""),
('code', 'R.<x> = ZZ["x"]\np = x^6+x^5+x^4-x^3-x^2+x-1', []),

('md', r"""## 2. The splitting field

The *splitting field* $L$ of $p$ is the smallest field containing all its roots. Sage constructs it and finds a primitive element for it, which we call $a$."""),
('code', 'L.<a> = p.splitting_field()\nL', [('tex', r"\begin{aligned}&\text{Number Field in } a \text{ with defining polynomial}\\ &\quad" + DEG24 + r"\end{aligned}")]),
('md', r"""Don't worry about the complicated polynomial of degree $24$: it's the minimal polynomial of $a$, and we won't need it. What matters is that $L$ has degree $24$ over $\mathbb{Q}$. That is great news. Most polynomials of degree $6$ split in fields of much larger degree, typically $6! = 720$. A degree of $24 < 60$ already tells us the polynomial is solvable, since every group of order less than $60$ is solvable."""),

('md', r"""## 3. The Galois group

Once we have the field, we can ask Sage for its Galois group $G$, the group of automorphisms of $L$."""),
('code', 'G = L.galois_group()\nG.is_solvable()', [('text', 'True')]),
('md', r"""There was no real need to check: $G$ has order $24$, and groups of order less than $60$ are solvable. But it's nice to verify. In fact $G$ is the symmetric group $S_4$, acting on the six roots of $p$."""),

('md', r"""## 4. Normal subgroups and their fields

To construct the roots, which is the same as constructing the field $L$, we look for nice intermediate fields between $\mathbb{Q}$ and $L$. The nicest are themselves Galois extensions of $\mathbb{Q}$, and they correspond to the normal subgroups of $G$. So let's find those."""),
('code', 'normals = [h for h in G.subgroups() if h.is_normal() and not (h.order()==1 or h.order()==24)]\n'
         '[h.order() for h in normals]', [('text', '[4, 12]')]),
('md', r"""Our Galois group has two proper normal subgroups, of orders $4$ and $12$ (in $S_4$ these are the Klein four-group $V_4$ and the alternating group $A_4$). The elements of $L$ fixed by each subgroup form a subfield, and the field gets smaller as the subgroup gets larger.

The subgroup of order $12$ corresponds to a field of degree $2$ over $\mathbb{Q}$, which is less exciting. The other one corresponds to an extension of degree $6$: if we can make that leap, we've made a lot of progress. Sage finds minimal polynomials for generators of both fields."""),
('code', 'fixed_fields = [h.fixed_field()[0] for h in normals]\n[f.defining_polynomial() for f in fixed_fields]',
 [('tex', r"\left[x^{6} + 22x^{4} + 121x^{2} + 199,\ \ x^{2} - x + 50\right]")]),
('md', r"""The first polynomial,

$$q_2(z) = z^6 + 22z^4 + 121z^2 + 199,$$

belongs to the degree-$6$ field, and the second to the field of degree $2$, which is $\mathbb{Q}(\sqrt{-199})$. Great news: at a glance we can solve $q_2$. It has degree $6$, sure, but it's a fake degree $6$, a cubic in disguise:

$$q_1(z) = z^3 + 22z^2 + 121z + 199, \qquad q_2(z) = q_1(z^2).$$"""),
('fig', 'tower'),
('md', r"""*The fields used below and the subgroups of $G \cong S_4$ that fix them. Each line is labelled with the degree of the extension. $\mathbb{Q}(u)$ is fixed by a subgroup of order $8$ that is not normal, which is why it didn't show up in the list above.*"""),

('md', r"""## 5. Climbing the tower

To solve the original sextic $p(z)$, we proceed like so:

1. Start with $\mathbb{Q}$, the rational numbers.
2. Introduce $u$, a root of $q_1(z)$.
3. Introduce $v$, a square root of $u$. It is a root of $q_2(z)$.
4. Factor $p$ over the resulting field $\mathbb{Q}(v)$. It has to factor.
5. We'll be left with simple quadratic equations. Solve them, and we're done.

Let's do this."""),
('code', 'F1.<u> = NumberField(x^3+22*x^2+121*x+199)\nF2.<v> = F1.extension(x^2-u)\nS.<y> = F2[]\n'
         'show((y^6+y^5+y^4-y^3-y^2+y-1).factor())', [('tex', FACTORS)]),
('md', r"""We're faced with three quadratics, each of the form $y^2 + by - 1$, and each can be solved with the usual quadratic formula."""),

('md', r"""## 6. The roots in radicals

If you really, really want to, you can write explicit expressions for everything here. For starters, $u$ is a root of a cubic, and we know how to solve cubics in radicals. Sage has no trouble:"""),
('code', "t = var('t')\nq1 = t^3+22*t^2+121*t+199\nshow(q1.roots()[0][0])", [('tex', CARDANO)]),
('md', r"""This is just one of the three roots; the others look quite similar. So we may define

$$u = """ + CARDANO + r""",$$

and then

$$v = \sqrt{u}, \qquad b = -\frac{3}{7}u^2 - \frac{55}{7}u - \frac{159}{7}, \qquad \Delta = b^2 + 4,$$

and then, solving the first quadratic,

$$\alpha_1 = \frac{-b + \sqrt{\Delta}}{2}.$$

That $\alpha_1$ is one of the six roots of $p(z)$. With principal branches of every root, $u \approx -3.6592 + 0.4058i$, $b \approx 0.3686 - 1.9158i$ and $\alpha_1 \approx 0.30973 + 0.60054i$, and $p(\alpha_1)$ vanishes to within $10^{-13}$. The other roots come from solving the other quadratics in the same way.

See? Solving Solvable Sextics with Sage is Easy."""),

('md', r"""## Postscript: which PM1 sextics are solvable, and why

*Added in December 2026, computed with PARI/GP.*

Of the $32$ PM1 sextics, $8$ are reducible, $18$ have the unsolvable Galois group $S_6$, and six are irreducible with a solvable group:

| polynomial | Galois group | order | symmetry |
|---|---|---|---|
| $z^6+z^5+z^4+z^3+z^2+z+1$ | $C_6$ | $6$ | palindromic |
| $z^6+z^5+z^4-z^3+z^2+z+1$ | $C_2 \wr S_3$ | $48$ | palindromic |
| $z^6+z^5-z^4+z^3+z^2+z-1$ | $C_2 \wr S_3$ | $48$ | $z \mapsto -1/z$ |
| $z^6+z^5+z^4-z^3-z^2+z-1$ | $S_4$ | $24$ | $z \mapsto -1/z$ |
| $z^6+z^5-z^4+z^3-z^2+z+1$ | $S_4$ | $24$ | palindromic |
| $z^6+z^5-z^4-z^3-z^2+z+1$ | $S_4$ | $24$ | palindromic |

The first is $(z^7-1)/(z-1)$, whose roots are the seventh roots of unity. Ours is the fourth row.

Every one of the six has a symmetry. Three are *palindromic*: the coefficients read the same backwards, so $z^6 p(1/z) = p(z)$ and the roots come in pairs $\alpha, 1/\alpha$. The other three, ours included, satisfy $z^6 p(-1/z) = -p(z)$, so the roots come in pairs $\alpha, -1/\alpha$. A sextic with such a symmetry is always solvable, and that explains all six: its Galois group sits inside $C_2 \wr S_3$, of order $48$.

For our $p$ the symmetry gives the solution directly. Put $w = z - 1/z$; then

$$p(z) = z^3\, g\!\left(z - \tfrac{1}{z}\right), \qquad g(w) = w^3 + w^2 + 4w + 1.$$

So $w$ solves a cubic, and $z$ solves $z^2 - wz - 1 = 0$. These are exactly the three quadratics Sage found, with $b = -w$; the field $\mathbb{Q}(u)$ is the same as $\mathbb{Q}(w)$. The discriminant of $g$ is $-199$, the same $-199$ as in the quadratic subfield $\mathbb{Q}(\sqrt{-199})$.

This route also gives tidy formulas for the two real roots. The real root of $g$ is

$$w = \frac{1}{3}\left(c - 1 - \frac{11}{c}\right), \qquad c = \sqrt[3]{\frac{7 + 3\sqrt{597}}{2}}, \qquad w \approx -0.26272,$$

and the real roots of $p$ are

$$z = \frac{w \pm \sqrt{w^2 + 4}}{2} \approx 0.87723 \ \text{ and } \ -1.13995.$$

The Galois machinery didn't need to know about the symmetry; it found the same tower on its own. That is rather the point of it."""),
]

# --------------------------------------------------------------------------------------------- figure
TOWER = r"""<div class="fig tower" role="img" aria-label="Field diagram: Q at the bottom; Q(sqrt(-199)) of degree 2 and Q(u) of degree 3 above it; Q(v) of degree 6 above both; L of degree 24 at the top. The fixing subgroups are S4, A4, a subgroup of order 8, V4 and the trivial group.">
<svg viewBox="0 0 520 330" preserveAspectRatio="none" aria-hidden="true">
  <g stroke="var(--line)" stroke-width="1.4" fill="none">
    <line x1="260" y1="62" x2="260" y2="112"/>
    <line x1="250" y1="142" x2="138" y2="196"/>
    <line x1="270" y1="142" x2="382" y2="196"/>
    <line x1="138" y1="226" x2="250" y2="280"/>
    <line x1="382" y1="226" x2="270" y2="280"/>
  </g>
  <g font-family="'JetBrains Mono', ui-monospace, Menlo, Consolas, monospace" font-size="12" fill="var(--accent-deep)" text-anchor="middle">
    <text x="276" y="92">4</text>
    <text x="182" y="162">2</text><text x="338" y="162">3</text>
    <text x="182" y="268">3</text><text x="338" y="268">2</text>
  </g>
</svg>
<span class="node" style="left:50%;top:10%"><span class="tex" data-tex="L">L</span><span class="grp">degree 24 · fixed by <span class="tex" data-tex="\{1\}">{1}</span></span></span>
<span class="node" style="left:50%;top:38.5%"><span class="tex" data-tex="\mathbb{Q}(v)">Q(v)</span><span class="grp">degree 6 · <span class="tex" data-tex="V_4">V4</span></span></span>
<span class="node" style="left:26.5%;top:63.5%"><span class="tex" data-tex="\mathbb{Q}(u)">Q(u)</span><span class="grp">degree 3 · order 8</span></span>
<span class="node" style="left:73.5%;top:63.5%"><span class="tex" data-tex="\mathbb{Q}(\sqrt{-199})">Q(√−199)</span><span class="grp">degree 2 · <span class="tex" data-tex="A_4">A4</span></span></span>
<span class="node" style="left:50%;top:90%"><span class="tex" data-tex="\mathbb{Q}">Q</span><span class="grp">degree 1 · <span class="tex" data-tex="S_4">S4</span></span></span>
</div>"""
FIGS = {'tower': TOWER}

# --------------------------------------------------------------------------------------------- markdown -> html
def tex_span(tex, display=False):
    cls = 'tex formula' if display else 'tex'
    tag = 'div' if display else 'span'
    return f'<{tag} class="{cls}" data-tex="{html.escape(tex, quote=True)}">{html.escape(tex)}</{tag}>'


def inline(text):
    keep = []
    def stash(s):
        keep.append(s)
        return f'\x00{len(keep) - 1}\x00'
    text = re.sub(r'\$\$(.+?)\$\$', lambda m: stash(tex_span(m.group(1).strip(), True)), text, flags=re.S)
    text = re.sub(r'\$(.+?)\$', lambda m: stash(tex_span(m.group(1))), text)
    text = re.sub(r'`([^`]+)`', lambda m: stash('<code>' + html.escape(m.group(1)) + '</code>'), text)
    text = html.escape(text, quote=False)
    text = re.sub(r'\*\*(.+?)\*\*', r'<strong>\1</strong>', text)
    text = re.sub(r'\*(.+?)\*', r'<em>\1</em>', text)
    text = re.sub(r'\[([^\]]+)\]\((https://[^)\s]+)\)', r'<a href="\2" target="_blank" rel="noopener">\1</a>', text)
    return re.sub(r'\x00(\d+)\x00', lambda m: keep[int(m.group(1))], text)


def slugify(s):
    return re.sub(r'[^a-z0-9]+', '-', s.lower()).strip('-')


def md_to_html(md, heads):
    out = []
    for block in re.split(r'\n\s*\n', md.strip()):
        lines = block.split('\n')
        b = block.strip()
        if b.startswith('# '):
            out.append('<h1>' + inline(b[2:]) + '</h1>')
        elif b.startswith('## '):
            title = b[3:]
            hid = 's' + str(len(heads) + 1)
            heads.append((hid, re.sub(r'\$[^$]*\$', '', title).strip()))
            out.append(f'<h2 id="{hid}">' + inline(title) + '</h2>')
        elif b.startswith('### '):
            out.append('<h3>' + inline(b[4:]) + '</h3>')
        elif b.startswith('$$') and b.endswith('$$') and b.count('$$') == 2:
            out.append(tex_span(b[2:-2].strip(), True))
        elif all(re.match(r'\d+\. ', l) for l in lines):
            out.append('<ol>' + ''.join('<li>' + inline(re.sub(r'^\d+\. ', '', l)) + '</li>' for l in lines) + '</ol>')
        elif all(l.startswith('- ') for l in lines):
            out.append('<ul>' + ''.join('<li>' + inline(l[2:]) + '</li>' for l in lines) + '</ul>')
        elif all(l.startswith('|') for l in lines):
            rows = [[c.strip() for c in l.strip('|').split('|')] for l in lines if not re.match(r'^\|[-| ]+\|$', l)]
            t = '<table><thead><tr>' + ''.join('<th>' + inline(c) + '</th>' for c in rows[0]) + '</tr></thead><tbody>'
            t += ''.join('<tr>' + ''.join('<td>' + inline(c) + '</td>' for c in r) + '</tr>' for r in rows[1:])
            out.append(t + '</tbody></table>')
        elif b.startswith('*') and b.endswith('*') and not b.startswith('**'):
            out.append('<div class="cap"><p>' + inline(b[1:-1]) + '</p></div>')
        else:
            out.append('<p>' + inline(b) + '</p>')
    return '\n'.join(out)


SAGE_KW = r'\b(for|in|if|and|not|or|import|def|return|show)\b'


def highlight(code):
    s = html.escape(code, quote=False)
    s = re.sub(r'(&quot;[^&]*&quot;|"[^"]*"|\'[^\']*\')', r'<span class="s">\1</span>', s)
    s = re.sub(SAGE_KW, r'<span class="k">\1</span>', s)
    return s


def cell_html(code, outputs):
    h = f'<div class="cell"><pre class="code">{highlight(code)}</pre>'
    for kind, val in outputs:
        if kind == 'tex':
            h += tex_span(val, True)
        else:
            h += f'<pre class="out">{html.escape(val)}</pre>'
    return h + '</div>'


# --------------------------------------------------------------------------------------------- page
CSS_KIT = (ROOT / '16-7-proof.html').read_text().split('/* am-kit v1 BEGIN */')[1].split('/* am-kit v1 END */')[0]
JS_KIT = (ROOT / '16-7-proof.html').read_text().split('/* am-kit v1 BEGIN */')[2].split('/* am-kit v1 END */')[0]

PAGE_CSS = r"""
/* a mode with a word on it carries a switch, and its label never changes (filled means on) */
.am-btn.am-sw { display:inline-flex; align-items:center; gap:7px; }
.am-btn.am-sw::before { content:''; flex:none; width:20px; height:11px; border:1px solid var(--ink-faint); border-radius:6px;
  background:radial-gradient(circle at 4.5px 50%, var(--ink-faint) 0 2.8px, transparent 3.4px); }
.am-btn.am-sw[aria-pressed="true"] { color:var(--ink); background:var(--paper-hover); border-color:var(--ink); }
.am-btn.am-sw[aria-pressed="true"]::before { border-color:var(--ink); background:radial-gradient(circle at 13.5px 50%, var(--paper-card) 0 2.8px, transparent 3.4px) var(--ink); }
.am-btn.am-sw:not(:disabled):hover, .am-btn.am-sw:not(:disabled):focus-visible { color:var(--accent); border-color:var(--accent); }
/* ---- this applet: a notebook as a scrolling document ---- */
:root { --code-key:#8A3F12; --code-str:#35598F; }
a.am-btn { text-decoration:none; display:inline-block; }
#jump { max-width:min(300px, 52vw); font-size:12px; }
.am-about { width:min(520px, 100%); }
.am-about code { font-family:var(--mono); font-size:.86em; }
.doc { position:absolute; inset:0; overflow-y:auto; overflow-x:hidden; outline:none; }
.page { max-width:800px; margin:0 auto; padding:26px 22px 96px; font-size:17px; line-height:1.62; }
.page h1 { font-style:italic; font-weight:400; font-size:44px; line-height:1.05; letter-spacing:-.015em;
  font-variation-settings:"opsz" 144, "SOFT" 80; margin:6px 0 6px; }
.page h1 + h3 { font-family:var(--serif); text-transform:none; letter-spacing:0; font-size:19px; font-weight:380;
  color:var(--ink-soft); margin:0 0 22px; }
.page h2 { font-style:italic; font-weight:400; font-size:30px; line-height:1.15; letter-spacing:-.01em;
  font-variation-settings:"opsz" 144, "SOFT" 80; margin:54px 0 12px; padding-top:14px; border-top:1px solid var(--line-soft); }
.page p { margin:0 0 14px; }
.page strong { font-weight:560; }
.page em { color:var(--accent-deep); }
.page a { color:var(--accent-deep); }
.page ol, .page ul { margin:0 0 14px; padding-left:24px; }
.page li { margin:0 0 6px; }
.page code { font-family:var(--mono); font-size:.8em; background:var(--paper-card); border:1px solid var(--line-soft);
  border-radius:3px; padding:1px 5px; }
.page table { border-collapse:collapse; margin:16px 0 20px; font-size:15px; line-height:1.4; display:block; max-width:100%; overflow-x:auto; }
.page th { font-family:var(--mono); font-size:10px; letter-spacing:.12em; text-transform:uppercase; font-weight:500;
  color:var(--ink-faint); text-align:left; }
.page th, .page td { padding:7px 12px; border-bottom:1px solid var(--line-soft); vertical-align:top; white-space:nowrap; }
.cell { margin:16px 0 20px; }
pre { margin:0; font-family:var(--mono); font-size:clamp(11px, calc((100vw - 100px) / 57.8), 12.4px); line-height:1.55; overflow-x:auto;
  font-variant-ligatures:none; font-feature-settings:"liga" 0, "calt" 0; }
pre.code { background:var(--paper-card); border:1px solid var(--line-soft); border-left:3px solid var(--line); border-radius:3px;
  padding:11px 14px; color:var(--ink); }
pre.out { padding:8px 14px 2px; color:var(--ink-soft); white-space:pre-wrap; overflow-wrap:anywhere; }
.doc.no-code pre.code { display:none; }
.doc.no-code pre.out { padding-left:0; }
.code .k { color:var(--code-key); font-weight:500; }
.code .s { color:var(--code-str); }
.cap { font-size:14.5px; line-height:1.5; color:var(--ink-soft); font-style:italic; margin:-4px 0 20px; }
.cap p { margin:0; }
.cap em { color:inherit; }
.tex.formula { display:block; margin:12px 0 16px; overflow-x:auto; overflow-y:hidden; text-align:center; padding:2px 0; }
.cell .tex.formula { text-align:left; padding-left:14px; color:var(--ink-soft); margin-top:8px; }
.cell .katex-display { text-align:left; margin:0; }
.cell .katex-display > .katex { text-align:left; }
.katex { font-size:1.04em; }
.tower { position:relative; width:min(520px, 100%); aspect-ratio:520 / 330; margin:22px auto 14px; }
.tower svg { position:absolute; inset:0; width:100%; height:100%; }
.tower .node { position:absolute; transform:translate(-50%, -50%); text-align:center; background:var(--paper);
  padding:2px 8px; line-height:1.2; white-space:nowrap; }
.tower .node > .tex { font-size:19px; }
.tower .grp { display:block; font-family:var(--mono); font-size:10px; letter-spacing:.06em; color:var(--ink-faint); }
.tower .grp .katex { font-size:1.15em; }
@media (max-width:600px) {
  .page { padding:18px 14px 80px; font-size:16px; }
  .page h1 { font-size:34px; }
  .page h2 { font-size:25px; margin-top:42px; }
  pre { font-size:11.5px; }
  .tower .node > .tex { font-size:16px; }
  .tower .grp { font-size:9px; }
}
"""

ABOUT = r"""
      <button class="am-btn am-close">Close</button>
      <h2>A Solvable Sextic, Solved</h2>
      <p>A walk through Galois theory in <a href="https://www.sagemath.org" target="_blank" rel="noopener">SageMath</a>: take a sextic whose Galois group is solvable, find its splitting field, its Galois group and the fields fixed by the normal subgroups, then climb that tower of fields to write a root in radicals.</p>
      <h3>Where it comes from</h3>
      <p>The text is <a href="https://www.quora.com/Is-there-an-exact-solution-of-the-polynomial-having-the-form-z-N-z-N-1-r-1-Z-N-2-r-N-1-z-0-0-The-integer-N-takes-a-value-from-1-2-3-and-r-1-r-N-1-take-a-value-only-of-either-one-or-minus-one?topAns=1477743814163947" target="_blank" rel="noopener">my 2024 Quora answer</a> to a question about polynomials with coefficients <span class="tex" data-tex="\pm 1">±1</span>, lightly edited. The Sage code and its outputs are from my 2024 notebook and the answer's screenshots; Sage isn't run when you open this page. Every output was checked again independently with <a href="https://pari.math.u-bordeaux.fr" target="_blank" rel="noopener">PARI/GP</a> in December 2026.</p>
      <p>The postscript (which PM1 sextics are solvable, and the shortcut through <span class="tex" data-tex="w = z - 1/z">w = z − 1/z</span>) was added in December 2026 and computed with PARI/GP.</p>
      <h3>Run it yourself</h3>
      <p><em>Notebook</em> downloads the Sage notebook with all the cells on this page. It needs SageMath (installed locally, or on <a href="https://cocalc.com" target="_blank" rel="noopener">CoCalc</a>). A few cells were lightly edited for this page (variable names) after the original run.</p>
      <h3>Hide the code</h3>
      <p>The <em>Code</em> switch hides the code cells and leaves the text and the outputs.</p>
"""

JS_PAGE = r"""
(function () {
  var doc = document.getElementById('doc'), jump = document.getElementById('jump'), codeBtn = document.getElementById('codeBtn');
  var heads = Array.prototype.slice.call(doc.querySelectorAll('h2[id]'));
  jump.addEventListener('change', function () {
    var el = jump.value === 'top' ? null : document.getElementById(jump.value);
    doc.scrollTop = el ? el.offsetTop - 6 : 0;
    doc.focus({ preventScroll: true });
  });
  var ticking = false;
  doc.addEventListener('scroll', function () {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(function () {
      ticking = false;
      var here = 'top', y = doc.scrollTop + 40;
      for (var i = 0; i < heads.length; i++) if (heads[i].offsetTop <= y) here = heads[i].id;
      if (jump.value !== here) jump.value = here;
    });
  }, { passive: true });
  codeBtn.addEventListener('click', function () {
    var on = codeBtn.getAttribute('aria-pressed') !== 'true';
    var y = doc.scrollTop + 40, anchor = null;
    var marks = doc.querySelectorAll('.page > h1, .page > h2, .page > p, .fig');
    for (var i = 0; i < marks.length; i++) { if (marks[i].offsetTop <= y) anchor = marks[i]; else break; }
    var before = anchor ? anchor.getBoundingClientRect().top : 0;
    codeBtn.setAttribute('aria-pressed', on ? 'true' : 'false');
    doc.classList.toggle('no-code', !on);
    if (anchor) doc.scrollTop += anchor.getBoundingClientRect().top - before;
  });
  function typeset() {
    if (!window.katex) return;
    Array.prototype.forEach.call(document.querySelectorAll('.tex'), function (el) {
      try { katex.render(el.dataset.tex, el, { throwOnError: false, displayMode: el.classList.contains('formula') }); } catch (e) {}
    });
  }
  function load(srcs) {
    if (!srcs.length) return;
    var s = document.createElement('script');
    s.src = srcs[0]; s.onload = typeset; s.onerror = function () { load(srcs.slice(1)); };
    document.head.appendChild(s);
  }
  load(['quora/katex/katex.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.js']);
})();
"""


def build_html():
    heads, body = [], []
    for item in CONTENT:
        if item[0] == 'md':
            body.append(md_to_html(item[1], heads))
        elif item[0] == 'code':
            body.append(cell_html(item[1], item[2]))
        else:
            body.append(FIGS[item[1]])
    options = '<option value="top">Top</option>' + ''.join(
        f'<option value="{hid}">{html.escape(t)}</option>' for hid, t in heads)
    return f"""<!DOCTYPE html>
<html lang="en"><head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>A Solvable Sextic, Solved · affine·mess</title>
<meta name="description" content="Galois theory carried out in Sage: solving a sextic with coefficients ±1 in radicals, through its splitting field, Galois group and a tower of fields.">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Fraunces:ital,opsz,wght,SOFT@0,9..144,300..600,0..100;1,9..144,300..500,0..100&family=JetBrains+Mono:wght@400;500&display=swap">
<link rel="stylesheet" href="quora/katex/katex.min.css" onerror="this.onerror=null;this.href='https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.css'">
<style>
/* am-kit v1 BEGIN */{CSS_KIT}/* am-kit v1 END */{PAGE_CSS}</style></head>
<body>
<!-- generated by tools/{SLUG}/build_page.py; edit that, not this file -->
<div class="am-app">
  <header class="am-bar">
    <a class="am-home" href="https://affinemess.com/#applets/{SLUG}" target="_top">affine<span class="sep">·</span>mess</a>
    <select class="am-input" id="jump" aria-label="Jump to a section">{options}</select>
    <button class="am-btn am-sw" id="codeBtn" aria-pressed="true" title="Show or hide the code cells">Code</button>
    <span class="am-spacer"></span>
    <a class="am-btn" href="tools/{SLUG}/{SLUG}.ipynb" download title="Download the Sage notebook">Notebook</a>
    <button class="am-btn" data-am-about aria-expanded="false" aria-controls="am-about">About</button>
  </header>
  <div class="am-stage">
    <main class="doc" id="doc" tabindex="0"><div class="page">
{chr(10).join(body)}
    </div></main>
    <aside class="am-about" id="am-about" aria-hidden="true">{ABOUT}    </aside>
  </div>
</div>
<script>
/* am-kit v1 BEGIN */{JS_KIT}/* am-kit v1 END */
</script>
<script>{JS_PAGE}</script>
</body></html>
"""


# --------------------------------------------------------------------------------------------- notebook
def lines(s):
    parts = s.split('\n')
    return [p + '\n' for p in parts[:-1]] + [parts[-1]]


def build_ipynb():
    cells = [{"cell_type": "markdown", "metadata": {}, "source": lines(
        "*From [affinemess.com/solvable-sextic.html](https://affinemess.com/solvable-sextic.html). "
        "The outputs are from Alon's 2024 runs; the cells in sections 5 and 6 were lightly edited afterwards "
        "(variable names), so run the notebook again to see them fresh. Needs SageMath.*")}]
    n = 0
    for item in CONTENT:
        if item[0] == 'md':
            src = item[1]
            src = src.replace('\n\n*The fields used below', '\n\n*The fields used here')
            cells.append({"cell_type": "markdown", "metadata": {}, "source": lines(src)})
        elif item[0] == 'fig':
            cells.append({"cell_type": "markdown", "metadata": {}, "source": lines(
                r"$$\begin{array}{ccccc} & & L & & \\ & & \big| {\scriptstyle 4} & & \\ & & \mathbb{Q}(v) & & \\"
                r" & {\scriptstyle 2}\diagup & & \diagdown{\scriptstyle 3} & \\ \mathbb{Q}(u) & & & & \mathbb{Q}(\sqrt{-199}) \\"
                r" & {\scriptstyle 3}\diagdown & & \diagup{\scriptstyle 2} & \\ & & \mathbb{Q} & & \end{array}$$")})
        else:
            n += 1
            outs = []
            for kind, val in item[2]:
                if kind == 'tex':
                    outs.append({"output_type": "display_data", "metadata": {},
                                 "data": {"text/plain": [val], "text/latex": ["$$" + val + "$$"]}})
                else:
                    outs.append({"output_type": "execute_result", "execution_count": n, "metadata": {},
                                 "data": {"text/plain": [val]}})
            cells.append({"cell_type": "code", "execution_count": n if outs else None, "metadata": {},
                          "outputs": outs, "source": lines(item[1])})
    nb = {"cells": cells, "metadata": {
        "kernelspec": {"display_name": "SageMath", "language": "sage", "name": "sagemath"},
        "language_info": {"name": "sage"}}, "nbformat": 4, "nbformat_minor": 5}
    return json.dumps(nb, indent=1, ensure_ascii=False) + '\n'


def write_if_changed(path, text):
    if path.exists() and path.read_text() == text:
        return False
    path.write_text(text)
    return True


if __name__ == '__main__':
    import sys
    sys.path.insert(0, str(ROOT / 'tools' / 'license'))
    from stamp import stamp  # the page's license notice (tools/license/stamp.py)
    for path, text in ((ROOT / f'{SLUG}.html', stamp(build_html())), (HERE / f'{SLUG}.ipynb', build_ipynb())):
        print(('wrote ' if write_if_changed(path, text) else 'unchanged ') + str(path.relative_to(ROOT)))
