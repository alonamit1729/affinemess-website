/* references.js: every named theorem, method, program and paper that an applet mentions is a link to a source.
   One list (REFS) and one linker, shared by the planar few-distance applets (see lib/README.md).
     References.link(root)   turns the first mention of each entry in every text block under root into a link
   Text already inside a link, button, heading or list of coordinates is left alone. Safe to call twice.
   REFS is strict JSON between the two markers, because tools/fixed-distances/check_references.py reads it too.
   "re" is a regular expression without capturing groups, valid in JavaScript and Python; earlier entries win ties. */
(function (root) {
  'use strict';
  const VERSION = '2026-12-24a';
  const REFS = /*REFS*/[
    {"re": "Newton[–-]Kantorovich(?: theorem)?", "url": "https://en.wikipedia.org/wiki/Kantorovich_theorem"},
    {"re": "Newton’s method|Newton iterations?", "url": "https://en.wikipedia.org/wiki/Newton%27s_method"},
    {"re": "Morse lemma", "url": "https://en.wikipedia.org/wiki/Morse_theory"},
    {"re": "Sturm sequences?", "url": "https://en.wikipedia.org/wiki/Sturm%27s_theorem"},
    {"re": "Rabinowitsch (?:variable|trick)", "url": "https://en.wikipedia.org/wiki/Rabinowitsch_trick"},
    {"re": "Gröbner bas[ie]s", "url": "https://en.wikipedia.org/wiki/Gr%C3%B6bner_basis"},
    {"re": "Gram matri(?:x|ces)", "url": "https://en.wikipedia.org/wiki/Gram_matrix"},
    {"re": "Jacobian", "url": "https://en.wikipedia.org/wiki/Jacobian_matrix_and_determinant"},
    {"re": "Hessian", "url": "https://en.wikipedia.org/wiki/Hessian_matrix"},
    {"re": "Betti number", "url": "https://en.wikipedia.org/wiki/Betti_number"},
    {"re": "Minkowski sum", "url": "https://en.wikipedia.org/wiki/Minkowski_addition"},
    {"re": "Galois (?:groups?|analysis|verdicts?)", "url": "https://en.wikipedia.org/wiki/Galois_group"},
    {"re": "SAT solver", "url": "https://en.wikipedia.org/wiki/SAT_solver"},
    {"re": "msolve|Berthomieu–Eder–Safey El Din", "url": "https://arxiv.org/abs/2104.03572"},
    {"re": "Singular(?=’s| 4| minimal|[,.;:)])", "url": "https://www.singular.uni-kl.de"},
    {"re": "SymPy", "url": "https://peerj.com/articles/cs-103"},

    {"re": "On Euclidean sets having only two distances between points I|Einhorn(?:–| and )Schoenberg(?: 1966)?|Indag\\. Math\\. 28 \\(1966\\)", "url": "https://doi.org/10.1016/s1385-7258(66)50054-3"},
    {"re": "II(?=, Indag\\. Math\\.)", "url": "https://doi.org/10.1016/s1385-7258(66)50055-5"},
    {"re": "Classification of three-distance sets in two dimensional Euclidean space|Shinohara(?= \\(?2004)|Shinohara’s (?:six-point sets|figures 5)|European J\\. Combin\\. 25 \\(2004\\)", "url": "https://doi.org/10.1016/j.ejc.2003.12.009"},
    {"re": "Uniqueness of maximum planar five-distance sets|Shinohara(?= \\(?2008)|Shinohara’s (?:eight-point lists?|fig\\. 1\\(e\\))|Discrete Math\\. 308 \\(2008\\)", "url": "https://doi.org/10.1016/j.disc.2007.08.028"},
    {"re": "Maximum planar sets that determine k distances|Erdős(?:–| and )Fishburn(?: 1996)?|Discrete Math\\. 160 \\(1996\\)", "url": "https://doi.org/10.1016/0012-365x(95)00153-n"},
    {"re": "Classification of seven-point four-distance sets in the plane|Lan(?:–| and )Wei(?: 2013)?|Math\\. Notes 93 \\(2013\\)", "url": "https://doi.org/10.1134/s000143461303019x"},
    {"re": "Classification of eleven-point five-distance sets in the plane|Wei(?= \\(?2011)|Ars Combin\\. 102 \\(2011\\)", "url": "https://combinatorialpress.com/ars-articles/volume-102-ars-articles/classification-of-eleven-point-five-distance-sets-in-the-plane/"},
    {"re": "A proof of Erdős–Fishburn’s conjecture for g\\(6\\) = 13|Wei(?= \\(?2012)|Electron\\. J\\. Combin\\. 19\\(4\\) \\(2012\\)", "url": "https://doi.org/10.37236/2917"},
    {"re": "Constructions of maximum few-distance sets in Euclidean spaces|Szöllősi(?:–| and )Östergård(?: 2020)?|Electron\\. J\\. Combin\\. 27\\(1\\) \\(2020\\)", "url": "https://doi.org/10.37236/8565"},
    {"re": "E\\. Bannai, E\\. Bannai, D\\. Stanton \\(1983\\)", "url": "https://doi.org/10.1007/bf02579288"},
    {"re": "A\\. Blokhuis \\(1984\\)", "url": "https://ir.cwi.nl/pub/12716/12716D.pdf"},
    {"re": "arXiv:2509\\.00880", "url": "https://arxiv.org/abs/2509.00880"},
    {"re": "arXiv:1911\\.11688", "url": "https://arxiv.org/abs/1911.11688"},
    {"re": "The maximum cardinality of a planar seven-distance set|Amit(?:–| and )Astra|Amit–Claude(?: 2026)?", "url": "https://hexagonmath.org/2610.00534"}
  ]/*END-REFS*/;

  const ANY = new RegExp(REFS.map(r => '(' + r.re + ')').join('|'), 'g');
  const SKIP = 'a,button,pre,code,h1,h2,h3,h4,svg,script,style,textarea,select';
  const BLOCK = 'p,li,td,.lab,.strat';

  function link(rootEl) {
    if (!rootEl) return;
    const w = document.createTreeWalker(rootEl, NodeFilter.SHOW_TEXT), nodes = [];
    for (let t = w.nextNode(); t; t = w.nextNode()) nodes.push(t);
    const seen = new Map();                                   // text block -> urls it already links to
    nodes.forEach(t => {
      const s = t.nodeValue; ANY.lastIndex = 0;
      if (!ANY.test(s) || t.parentElement.closest(SKIP)) return;
      const block = t.parentElement.closest(BLOCK) || rootEl;
      if (!seen.has(block)) seen.set(block, new Set(Array.from(block.querySelectorAll('a[href]'), a => a.getAttribute('href'))));
      const urls = seen.get(block), out = document.createDocumentFragment();
      let at = 0, m; ANY.lastIndex = 0;
      while ((m = ANY.exec(s))) {
        const url = REFS[m.slice(1).findIndex(g => g !== undefined)].url;
        if (urls.has(url)) continue;
        urls.add(url);
        const a = document.createElement('a');
        a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.className = 'am-ref'; a.textContent = m[0];
        out.append(s.slice(at, m.index), a); at = m.index + m[0].length;
      }
      if (at) { out.append(s.slice(at)); t.replaceWith(out); }
    });
  }
  root.References = { VERSION, REFS, link };
})(typeof self !== 'undefined' ? self : this);
