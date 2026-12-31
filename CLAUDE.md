# affinemess-website: rules for every Claude session

This repo is the **master copy of everything on affinemess.com**, and GitHub
Pages serves it directly at **https://affinemess.com** (since 2026-10-25; the
domain is in `CNAME`, DNS at Squarespace Domains): the site itself
(`index.html`, generated from `src/`), the applets (`<slug>.html` in the root,
plus each applet's own tools folder), Quora answers (`quora/`) and papers
(`papers/`). The old address apps.affinemess.com is served by the separate
repo `alonamit1729/apps-redirect`, which forwards every path to the same path
on affinemess.com. Squarespace no longer hosts anything. Several chats and
Claude Projects push here; these rules keep them from overwriting each other.

**This repo replaced `alonamit1729/affinemess-applets` on 2026-12-05.** Its history is that repo's,
minus old versions of the Lego pictures, so every commit id changed (`history/README.md`,
`history/commit-map.txt` maps old ids to new). The old repo is archived (read-only) and stays readable:
links to old commit ids, such as the pinned commit in `tools/fixed-distances/fetch_data.py`, point there
and keep working; don't repoint them. Never push to the old repo or try to unarchive it.

## Push straight to `main`

Alon doesn't review pull requests (decided 2026-12-05), so don't open them. Follow "Before every push"
below and push your commits straight to `main`. If your session was started on its own branch
(`claude/…`) and can't push to `main`, open a pull request and merge it yourself once the checks pass,
then delete the branch. Don't leave branches behind.

## The website: edit `src/`, never `index.html` or `site/`

- `src/master.html` is the readable source of the whole site (style, markup,
  script). `python3 src/build_site.py` regenerates `index.html` (the site
  itself, a complete static page with relative links) and the legacy
  Squarespace-loader files `site/site.html`, `site/site.js`,
  `site/preview.html` (to be retired once Squarespace is cancelled;
  `site/aom-logo.jpg` is a real asset and stays). A hand edit to any of them is lost at the next build,
  and the GitHub check (`site matches master`) fails.
- `python3 src/build_site.py --check` tells you whether the generated files are in sync.
- Links inside the site are relative; applets link home to
  `https://affinemess.com/#applets/<slug>`.
- `python3 src/test_site.py` smoke-tests the built site in headless Chromium.
- Quora rows in the site are generated from `quora/index.json`; never
  hand-edit between `<!--QUORA-ROWS BEGIN/END-->`. `src/build_quora.py`
  rebuilds `quora/` from Alon's private Quora export (not in the repo).
- **Any session may change the website** (`src/master.html`: homepage cards,
  header, head tags) when Alon asks, provided it (a) keeps the site's look and
  feel: the `affinemess-applet-style` tokens, fonts and components, no new
  colours or fonts; and (b) follows the concurrency rules below, so it never
  overrides a session working at the same time.
- Keep website commits small and focused: one change per commit, touching
  only the lines it needs, so concurrent sessions rarely edit the same lines.
- A homepage card needs: slug, card title, label, one-line description, and a
  small SVG glyph (64x64 viewBox, stroke-only, site colours).

## Applets

- An applet's own files belong to the session working on that applet.
- Commit only the paths you meant to change: `git add <slug>.html` (and the
  applet's own folder), never `git add -A` or `git add .`.

## License notice (since 2026-12-18)

- Applet and lesson content is CC BY-NC-SA 4.0, code is MIT (`LICENSE`, `LICENSE-CONTENT.md`). Papers, Quora answers
  and third-party material are not covered.
- Every applet carries the notice: a comment after `<!DOCTYPE html>` and a License section at the end of its About
  drawer, both written by `python3 tools/license/stamp.py` (idempotent). A new applet: add it to `PAGES` in that file
  and run it. Builders keep the notice (stamped templates, or `stamp()` on the output). Lessons get it from the
  lesson kit in `affinemess-lessons`. The check `license notice` flags a page without it.

## Buttons: filled means on (Alon, 2026-12-31)

- A mode (it stays on and changes what is shown until switched off) with a word on its button carries a small on/off
  switch, class `am-sw` with `aria-pressed`, and its label never changes: no "Show / Hide". Copy the CSS from any page
  that has it, such as `regular-polygon-polynomials.html`. Icon toggles keep the dark fill when on.
- A filled button always means "on", as in a pick-one group. One-time actions are never filled; the main one has the
  accent outline (class `am-main`, `lx-primary` in lessons). Play / Pause may change its label.

## Artifact copies stay in sync (since 2026-12-18)

- Pages listed in `tools/artifact-sync/pairs.json` also exist as claude.ai artifacts. The site is the master copy.
  **After pushing a change to one of them, republish its artifact in the same session** with
  `tools/artifact-sync/sync.py` (steps in `tools/artifact-sync/README.md`), and commit `synced.json`. Never edit
  such an artifact directly. If you can't reach the artifact tools, say so; a weekly scheduled task (Sunday mornings) catches up.

## Shared code: `lib/` (since 2026-12-12)

- `lib/` holds the one copy of code that several applets use; applets load it with a `<script src>` instead of
  carrying their own version. First file: `lib/algebraic.js`, the exact algebraic-number engine (minimal polynomials,
  factoring over Q, root isolation), used by Fractional Parts. Need exact algebraic arithmetic in an applet? Use it;
  don't write another.
- A change there changes every applet that loads it: keep the API backward compatible, run
  `node lib/tests/algebraic_test.js` and the users' checks, and bump `VERSION` and the `?v=` of every page that
  loads it. Details and the list of users: `lib/README.md`.
- The Diophantine Analyzer builds `lib/algebraic.js` into its page (`tools/diophantine-analyzer/src/build.py`) instead of
  loading it (Web Workers, single-file artifact). A change in `lib/` reaches it at its next build, after its tests and
  benchmark, so you need not rebuild the Analyzer when you change `lib/` for another applet.

## How the site shows an applet (matters for anything with more than one page)

- A homepage tile with `data-slug="<slug>"` opens the applet **in place**, in an iframe, at
  `affinemess.com/#<tab>/<slug>` (applets: `#applets/<slug>`). An optional `data-src` loads a different URL than
  the tile's `href` (YouTube, Desmos embeds).
- The viewer creates a fresh iframe per open and adds a throwaway `?_v=<timestamp>` to our own `.html` pages so
  a stale cached copy is never shown. Don't rely on query parameters surviving navigation inside the applet.
- The viewer pushes exactly one history entry when it opens, and its "← Applets" button calls `history.back()`.
  **Every navigation inside the iframe also adds an entry to the browser's (joint) history**, so a multi-page
  applet that uses ordinary links makes "← Applets" walk back through its pages one by one.
- So a multi-page applet must not add history entries while framed:
  - keep in-page state (step number, selected model, colour scheme) in the URL with `history.replaceState`,
    never `pushState`;
  - make page-to-page links replace instead of push when framed. The Lego Models applet does it like this
    (a script every page loads):

```js
let framed = false;
try { framed = window.self !== window.top; } catch (_) { framed = true; }
if (framed) document.addEventListener("click", e => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest && e.target.closest("a[href]");
  if (!a || (a.target && a.target !== "_self") || a.hasAttribute("download")) return;
  const u = new URL(a.href, location.href);
  if (u.origin !== location.origin) return;
  e.preventDefault();
  location.replace(u.href);
});
```

- The link home is `https://affinemess.com/#applets/<slug>` with `target="_top"` (hidden when framed, shown
  standalone; see the `affinemess-applet-style` skill).
- Links between an applet's own pages are relative (`../../<slug>.html`, `tools/<slug>/...`), so they work both
  on affinemess.com and on a local server.

## Applet layout: the wide frame and shared breakpoints (since 2026-12-07)

- On a desktop window (wider than 700px and taller than 600px) an open applet gets a **wide frame**: the window
  width less 32px margins, capped at 1960px. The site header and footer, and every reading page (Home, tile
  grids, Papers, Quora answers, About), keep the 1100px column. Smaller windows get the full-screen overlay
  viewer as before. So design an applet to use whatever width it is given; don't cap the whole page at a
  reading width. Cap only prose (about 70ch per paragraph) and let charts, tables and panes take the rest.
- Inside an applet, lay out in steps by the frame's width, with the same breakpoints in every applet:
  - **wide, above 1400px:** up to three panes side by side where it helps (for an analyzer: inputs, results,
    chart);
  - **medium, 900 to 1400px:** two panes;
  - **narrow, below 900px:** one stacked column, in the order inputs, results, then chart or visuals.
  Each applet decides its own panes. Use plain `@media (min-width: 1400px)` / `(max-width: 899px)` queries:
  inside the frame they measure the iframe, which is the frame's width.
- No horizontal scroll at any width; test at 390, 800, 1024, 1440 and 2560px, framed and standalone.
- Existing applets adopt this when they are next worked on; there's no need to restyle one only for this.

## Testing

- Serve the repo root locally (`python3 -m http.server 8765`) and test in headless Chromium (Playwright):
  desktop, short window and phone sizes, no console errors, no 404s, no horizontal scroll. Look at the
  screenshots yourself before showing Alon.
- Test **framed** as well as standalone: a small host page that does `history.pushState(null,'','#applets/<slug>')`
  and loads the applet in an `<iframe>`. Click around the applet, check that `history.length` doesn't grow, and
  that one `history.back()` leaves the applet.
- The sandbox often can't reach affinemess.com. Verify the live site with a browser tool if one is available;
  otherwise ask Alon to open the page (and mention that browsers may keep an old copy for up to ~10 minutes
  after a push; a push to `main` is live in about a minute).

## Commits

Short subject naming the applet or area (`Lego Models: ...`, `Website: ...`), a body saying what changed and
why, and the attribution lines the session asks for.

## Research code and papers do not go here

This repo is the website. It shows research; it is not where research lives.

- **Paper sources and the code that checks a paper** (LaTeX, programs, data, certificates, logs,
  replays) live in a research repository, never under `tools/`. For planar few-distance sets
  (g(7), g(8), later g(d) papers and their side notes) that is `alonamit1729/planar-distance-sets`,
  one folder per paper; read its `CLAUDE.md` before adding to it. For polynomials with prescribed critical
  points ("Point sets as extremal points of polynomials", the regular-polygon-polynomials applet) it is
  `alonamit1729/polynomial-critical-points`; the applet's data in `tools/regular-polygon-polynomials/` is a copy
  of that repo's `point-sets/data/regular-polygons/`, so keep the two identical. For a new line of research, ask Alon
  for a new repository rather than starting a folder here.
- `tools/<slug>/` holds only what builds or feeds an applet or page: builders, the applet's own data,
  downloads the page offers. A builder that needs research files reads them from a checkout of the
  research repo next to this one (`../planar-distance-sets`, or `$PLANAR_DISTANCE_SETS`), as
  `tools/16-7-proof/build_page.py` and `tools/fixed-distances/reverify_published.py` do; it does not
  copy them in.
- Link to a paper's PDF and code where they live (the research repo, or Hexagon/arXiv once posted),
  not to a copy on affinemess.com. Link a Hexagon paper without its version suffix, `https://hexagonmath.org/2612.00385`
  (not `…v2`, not `/abs/`): that address always opens the latest version, so a new version needs no edit here. A finished paper listed on the Papers tab may also have its PDF in
  `papers/`.
- `tools/fixed-distances` is the exception: its computations (`g7count/`, `g7fin/`, `cells/`, the
  certifiers, the methods report) are what make the Fixed Distances table, so they are that applet's own
  tools and stay here, and new computations for the table go there too. If a paper about the table is
  ever written, Alon will decide then how to reorganize.

## Teaching: animated lessons

- Each animated lesson lives in its own folder `teaching/<slug>/`: `index.html` (the lesson page, three.js from
  the CDN) plus, for a narrated lesson, its audio `narration.mp4` (AAC, about 2 MB; the narration is the clock). Subtitles are built into the page.
- A lesson gets a tile in the Applets panel (label "Lesson") that opens `teaching/<slug>/index.html` in the viewer.
  With many lessons, give them their own tab. Commit a lesson's audio once; don't re-encode and re-commit it
  (see Large files). Sources (recordings, Whisper output, rendered MP4s) stay on Alon's iMac, `~/Claude/lessons/`, not here.
- A lesson's page sources (`src/` parts, `build.py`, final audio, `SOURCES.md`) live in the private repo `alonamit1729/affinemess-lessons`,
  folder `<slug>/`; this repo gets only the built `teaching/<slug>/index.html` and `narration.mp4`. Always rebuild from that repo's
  latest `src/`, never from an older page.
- A lesson page is assembled from the shared kit plus the lesson's own head, scene and (if narrated) narration data. The kit
  (am-kit, `lesson-kit`, `painter`, `ink3d`, `cast3d`) exists once, in `affinemess-lessons/_kit/`; lesson sources include
  it with `@@kit/<file>@@` lines (see `_kit/README.md`). Change shared code only there, then rebuild every lesson and compare
  each with its `teaching/<slug>/index.html` here before pushing. Lessons so far: `simple-question/` (narrated) and
  `three-times-around/` (silent, draggable 3D; no audio file). The iMac's `~/Claude/lessons/` keeps only large media and
  older, superseded copies.

## Lego Models live in their own repo

Since 2026-12-05 the Lego Models applet is `alonamit1729/affinemess-lego`, served at **https://lego.affinemess.com**
(its own `CNAME`; DNS: CNAME `lego` → `alonamit1729.github.io` at Squarespace Domains), so re-rendered pictures no longer
grow this repo. Here only the Applets tile (`src/master.html`, href `https://lego.affinemess.com/index.html`) and small
redirect pages at the old paths (`lego-models.html`, `tools/lego-models/{viewer,render}.html`,
`tools/lego-models/<model>/index.html`, keeping `?scheme=` and `#step-…`) remain. All Lego work goes in that repo
(read its `CLAUDE.md`); never add Lego files here again. Other big-media applets can follow the same pattern.

## Large files

GitHub Pages publishes everything on `main`, and every committed version of a file stays in history for every
clone. So:

- Don't commit generated or intermediate files over **1 MB** under `tools/`. Exceptions: `tools/diophantine-analyzer/pari/pari.wasm.gz`
  (PARI/GP compiled to WebAssembly, 2.5 MB, committed once per PARI version; Alon, 2026-12-09), `tools/fixed-distances/data/catalogs/*`
  (fetched live by the applet) and `tools/fixed-distances/data/applet_data.json` (slim: the big cells' items live in
  the catalogs; `tools/fixed-distances/datautil.py` merges them back). Anything else that big goes behind a
  `fetch_data.py` + `DATA.md` pointer, as in `tools/fixed-distances/DATA.md` (files stay in history at a pinned
  commit; never rewrite history, the pointer depends on it).
- Rebuild generated data only when its content changed, and commit it only then (the builders write a file only if
  the bytes differ). A 30 MB catalog rewritten on every rebuild adds megabytes to every future clone.
- The GitHub check `size-check` flags (red X and email) a push that adds or changes a file over 5 MB outside the exceptions; it flags, it does not block.
- The weekly workflow `repo-size-watch` reads the repo's total size (history included) from GitHub: a warning above 800 MB, a failed run (email) above 900 MB. GitHub's own soft limit is about 1 GB. The repo started at about 76 MB (2026-12-05, after the move described at the top). Never rewrite history or force-push: GitHub keeps the old objects anyway, so it saves nothing, and it breaks every clone. If the repo ever grows too big, Alon decides; the fix is a fresh repo, as on 2026-12-05.

## Before every push

1. `git fetch origin main` and rebase onto it; never force-push.
2. `git diff --stat origin/main` must list only the paths your change
   touched (for a website change: `src/`, `index.html`, `site/`, plus any new
   assets). Anything else means you picked up stray changes: stop.
3. Website changes: edit `src/master.html`, bump the version in both places
   (the `VERSION` header comment and `data-version` on `.am-root`; the footer
   shows it), run `build_site.py`, run `test_site.py`, then read every removed
   line in `git diff origin/main -- site/ src/` and make sure each removal is
   intended. Commit `src/`, `index.html` and `site/` together.
4. Site versions (`v2026-MM-DDx` in the footer) are assigned at push time by
   whichever session pushes a website change: after your final rebase, take
   the latest version on `origin/main` and bump the letter (a new date starts
   at `a`), so no two deploys share a number.

## Concurrency: other sessions may be pushing at the same moment

- Fetch and rebase onto `origin/main` right before committing, not only at
  the start of the session.
- Generated files (`index.html`, `site/`) are never hand-merged: on a
  conflict, take `origin/main`'s version, rerun `python3 src/build_site.py`,
  and commit the result.
- A rebase conflict in `src/` or any hand-written file, where another session
  changed the same lines: stop and ask Alon. Never discard another session's
  lines to make your change apply.
- If the push is rejected (non-fast-forward), someone pushed meanwhile:
  fetch, rebase, rebuild, re-test, re-bump the version, retry. Never force-push.
- After pushing, confirm both GitHub checks (`site matches master`,
  `size-check`) went green.
