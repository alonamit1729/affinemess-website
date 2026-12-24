/* references.js: automatic source links for registered reference phrases.
   One list (REFS) and one linker, shared by the planar few-distance applets (see lib/README.md).
     References.link(root)   links registered phrases, once per prose block and destination (explicit links take precedence)
   Text inside links, controls, headings, code and SVG is left alone. Safe to call twice.
   REFS is strict JSON between the two markers, because tools/fixed-distances/check_references.py reads it too.
   Hexagon papers are linked without a version (the bare address opens the latest); the one exception is Amit–Astra,
   which is version 1 only: later versions are a different paper. "Amit and Claude" is not an alias, because the
   source lists use it for several papers.
   "re" is a regular expression without capturing groups, valid in JavaScript and Python; earlier entries win ties. */
(function (root) {
  'use strict';
  const VERSION = '2026-12-24b';
  const REFS = /*REFS*/[
    {"re": "Newton[‐‑–—-]Kantorovich(?: theorem)?", "url": "https://en.wikipedia.org/wiki/Kantorovich_theorem"},
    {"re": "Newton['’]s method|Newton iterations?", "url": "https://en.wikipedia.org/wiki/Newton%27s_method"},
    {"re": "Morse lemma", "url": "https://en.wikipedia.org/wiki/Morse_theory"},
    {"re": "Sturm sequences?", "url": "https://en.wikipedia.org/wiki/Sturm%27s_theorem"},
    {"re": "Rabinowitsch (?:variable|trick)", "url": "https://en.wikipedia.org/wiki/Rabinowitsch_trick"},
    {"re": "Gröbner bas[ie]s", "url": "https://en.wikipedia.org/wiki/Gr%C3%B6bner_basis"},
    {"re": "Gram matri(?:x|ces)", "url": "https://en.wikipedia.org/wiki/Gram_matrix"},
    {"re": "Jacobian(?:s)?", "url": "https://en.wikipedia.org/wiki/Jacobian_matrix_and_determinant"},
    {"re": "Hessian(?:s)?", "url": "https://en.wikipedia.org/wiki/Hessian_matrix"},
    {"re": "Betti numbers?", "url": "https://en.wikipedia.org/wiki/Betti_number"},
    {"re": "Minkowski sums?", "url": "https://en.wikipedia.org/wiki/Minkowski_addition"},
    {"re": "Galois (?:groups?|analysis|verdicts?)", "url": "https://en.wikipedia.org/wiki/Galois_group"},
    {"re": "SAT solvers?", "url": "https://en.wikipedia.org/wiki/SAT_solver"},
    {"re": "msolve|Berthomieu–Eder–Safey El Din", "url": "https://arxiv.org/abs/2104.03572"},
    {"re": "Singular(?=['’]s|\\s+(?:4|minimal|CAS|software|computer algebra)|[,.;:)]|$)", "url": "https://www.singular.uni-kl.de/"},
    {"re": "SymPy", "url": "https://peerj.com/articles/cs-103"},
    {"re": "On Euclidean sets having only two distances between points\\.? I(?!I)|Indag\\. Math\\. 28 \\(1966\\)", "url": "https://doi.org/10.1016/s1385-7258(66)50054-3"},
    {"re": "On Euclidean sets having only two distances between points\\.? II|Einhorn(?:[‐‑–—-]| and )Schoenberg(?: 1966)?|II(?=, Indag\\. Math\\.)", "url": "https://doi.org/10.1016/s1385-7258(66)50055-5"},
    {"re": "Classification of three-distance sets in two dimensional Euclidean space|Shinohara(?= \\(?2004)|Shinohara['’]s (?:six-point sets|figures 5)|European J\\. Combin\\. 25 \\(2004\\)", "url": "https://doi.org/10.1016/j.ejc.2003.12.009"},
    {"re": "Uniqueness of maximum planar five-distance sets|Shinohara(?= \\(?2008)|Shinohara['’]s (?:eight-point lists?|fig\\. 1\\(e\\))|Discrete Math\\. 308 \\(2008\\)", "url": "https://doi.org/10.1016/j.disc.2007.08.028"},
    {"re": "Maximum planar sets that determine k distances|Erdős(?:[‐‑–—-]| and )Fishburn(?: 1996)?|Discrete Math\\. 160 \\(1996\\)", "url": "https://doi.org/10.1016/0012-365x(95)00153-n"},
    {"re": "Classification of seven-point four-distance sets in the plane|Lan(?:[‐‑–—-]| and )Wei(?: 2013)?|Math\\. Notes 93 \\(2013\\)", "url": "https://doi.org/10.1134/s000143461303019x"},
    {"re": "Classification of eleven-point five-distance sets in the plane|Wei(?= \\(?2011)|Ars Combin\\. 102 \\(2011\\)", "url": "https://combinatorialpress.com/ars-articles/volume-102-ars-articles/classification-of-eleven-point-five-distance-sets-in-the-plane/"},
    {"re": "A proof of Erdős–Fishburn['’]s conjecture for g\\(6\\) = 13|Wei(?= \\(?2012)|Electron\\. J\\. Combin\\. 19\\(4\\) \\(2012\\)", "url": "https://doi.org/10.37236/2917"},
    {"re": "Constructions of maximum few-distance sets in Euclidean spaces|Szöllősi(?:[‐‑–—-]| and )Östergård(?: 2020)?|Electron\\. J\\. Combin\\. 27\\(1\\) \\(2020\\)", "url": "https://doi.org/10.37236/8565"},
    {"re": "E\\. Bannai, E\\. Bannai, D\\. Stanton \\(1983\\)", "url": "https://doi.org/10.1007/bf02579288"},
    {"re": "A\\. Blokhuis \\(1984\\)", "url": "https://ir.cwi.nl/pub/12716/12716D.pdf"},
    {"re": "arXiv:2509\\.00880", "url": "https://arxiv.org/abs/2509.00880"},
    {"re": "arXiv:1911\\.11688", "url": "https://arxiv.org/abs/1911.11688"},
    {"re": "The maximum cardinality of a planar seven-distance set|Amit(?:[‐‑–—-]| and )Astra(?: 2026)?|Hexagon 2610\\.00534v1", "url": "https://hexagonmath.org/2610.00534v1"},
    {"re": "Amit[‐‑–—-]Claude(?: 2026)?", "url": "https://hexagonmath.org/2610.00534"}
  ]/*END-REFS*/;

  // Whole words only; ordinary JS \b is ASCII-only. No lookbehind (Safari before 16.4 rejects it): link() checks the
  // character before a match itself.
  const WORD = '[\\p{L}\\p{N}\\p{M}_]';
  const ANY = new RegExp('(?:' + REFS.map(r => '(' + r.re + ')').join('|') + ')(?!' + WORD + ')', 'gu');
  const WORD_END = new RegExp(WORD + '$', 'u');
  const SKIP = 'a,button,input,label,pre,code,h1,h2,h3,h4,h5,h6,svg,script,style,textarea,select,[role="button"],[contenteditable]';
  const BLOCK = 'p,li,td,th,.lab,.strat';
  const INLINE = 'b,strong,i,em,span,small,s,u,mark,sub,sup,abbr';

  function link(rootEl) {
    if (!rootEl || rootEl.closest(SKIP)) return;
    const doc = rootEl.ownerDocument;
    const blockOf = el => {
      const b = el.closest(BLOCK);
      return b && rootEl.contains(b) ? b : rootEl;
    };
    const seen = new Map(), runs = [];
    const urlsFor = block => {
      if (!seen.has(block)) seen.set(block, new Set());
      return seen.get(block);
    };
    // An explicit link only suppresses this destination in its own block.
    for (const a of rootEl.querySelectorAll('a[href]')) urlsFor(blockOf(a)).add(a.href);
    let run = null;
    const flush = () => { run = null; };
    function walk(el) {
      if (el.nodeType === 3) {
        if (!el.data) return;
        const block = blockOf(el.parentElement);
        if (!run || run.block !== block) {
          run = { block, nodes: [], text: '' };
          runs.push(run);
        }
        run.nodes.push({ node: el, start: run.text.length });
        run.text += el.data;
        return;
      }
      if (el.nodeType !== 1) return;
      if (el !== rootEl && (el.matches(SKIP) || el.matches('br,hr'))) { flush(); return; }
      // Match across ordinary inline formatting, never across block/control boundaries.
      // Elements with IDs are separate runs to avoid cloning IDs when extracting a range.
      const boundary = el !== rootEl && (!el.matches(INLINE) || el.matches(BLOCK) || el.id);
      if (boundary) flush();
      for (const child of el.childNodes) walk(child);
      if (boundary) flush();
    }
    walk(rootEl);
    for (const {block, nodes, text} of runs) {
      const urls = urlsFor(block), matches = [];
      ANY.lastIndex = 0;
      for (let m; (m = ANY.exec(text));) {
        if (WORD_END.test(text.slice(Math.max(0, m.index - 2), m.index))) { ANY.lastIndex = m.index + 1; continue; }
        const url = REFS[m.slice(1).findIndex(g => g !== undefined)].url;
        if (urls.has(url)) continue;
        urls.add(url);
        matches.push({ start:m.index, end:m.index+m[0].length, url });
      }
      // Work backwards: earlier text offsets remain valid when a later range is split.
      for (const m of matches.reverse()) {
        let i = nodes.length - 1, j = i;
        while (nodes[i].start > m.start) --i;
        while (nodes[j].start >= m.end) --j;
        const first = nodes[i], last = nodes[j];
        const range = doc.createRange();
        range.setStart(first.node, m.start - first.start);
        range.setEnd(last.node, m.end - last.start);
        // Lift a boundary over fully selected inline wrappers rather than leaving
        // empty formatting elements (e.g. <em></em>) behind.
        const liftable = el => el && el !== rootEl && el !== block && !el.id && el.matches(INLINE);
        if (m.start === first.start) {
          let n = first.node;
          while (!n.previousSibling && liftable(n.parentElement)) n = n.parentElement;
          if (n !== first.node) range.setStartBefore(n);
        }
        if (m.end - last.start === last.node.length) {
          let n = last.node;
          while (!n.nextSibling && liftable(n.parentElement)) n = n.parentElement;
          if (n !== last.node) range.setEndAfter(n);
        }
        const a = doc.createElement('a');
        a.href = m.url; a.target = '_blank'; a.rel = 'noopener'; a.className = 'am-ref';
        a.append(range.extractContents());
        const label = a.textContent === 'II' ? 'II — Einhorn and Schoenberg, part II' : a.textContent;
        a.setAttribute('aria-label', label + ' (opens in a new tab)');
        range.insertNode(a);
      }
    }
  }
  root.References = { VERSION, REFS, link };
})(typeof self !== 'undefined' ? self : this);
