# Artifact copies of site pages

Some applets and lessons also live as claude.ai artifacts (some on Alon's public Claude profile). The site is the
master copy: an artifact copy is always republished from this repo, never edited on its own, so the two can't drift
apart (Alon, 2026-12-18).

- `pairs.json`: which site page has which artifact copy, what to watch and what to publish. Pages that need a special
  build for the artifact (the Diophantine Analyzer: data inlined, curve shards as plain JSON) give a `build` command,
  and then `watch` lists every file the build reads, not only the site page: the Analyzer's site page fetches its
  tables at runtime, so a data-only change leaves the page as it was while the artifact (which inlines them) changes.
  When a builder starts reading another file, add it to `watch`. A pattern with `*` may match nothing; a plain path
  must exist. A pair's own entry in `pairs.json` (and the KaTeX rewrite, for pages copied as they are) is watched too.
- `synced.json`: for each artifact, the hash of the watched files and the artifact version at the last sync. Written by
  `sync.py record`; commit it with the sync.
- `sync.py`: `status`, `prepare SLUG`, `record SLUG VERSION` (see its docstring). `prepare` rewrites the site's own
  KaTeX path (`quora/katex/`) to cdnjs, since an artifact has no `quora/` folder; it builds into an emptied folder, so
  a file whose source was removed is not published again, and it remembers the hash of the inputs it built from.
  `record` stores that hash, not the hash of the files at record time: if they changed in between, the pair stays
  stale and the next sync publishes it again. `record` refuses a pair that wasn't prepared.

## When you push a change to a page listed in pairs.json

Sync its artifact in the same session, right after the push:

1. `python3 tools/artifact-sync/sync.py status` lists the stale pairs, and under `all` every pair.
2. For **every** pair, stale or not: `get_artifact(slug)`. If its version isn't the `version` that `synced.json` has for
   it, someone changed the artifact directly: don't overwrite it; tell Alon what differs and let him decide.
3. For each stale pair: `python3 tools/artifact-sync/sync.py prepare SLUG` prints the files; call `publish_files` with
   `slug`, that `base_version`, those files and `mode: "replace"` (so files no longer built, such as a retired curve
   shard, are removed from the artifact; a public artifact also needs `shared_live: "public"` and `artifact_title`).
   `publish_files` refuses a `base_version` that is no longer live, so two sessions can't overwrite each other.
4. `python3 tools/artifact-sync/sync.py record SLUG NEW_VERSION`, then commit `tools/artifact-sync/synced.json` and push.

A session without Claude's artifact tools (Claude Code on a computer, say) can't do steps 2–4: it says so in its reply.
A weekly scheduled task (Sunday mornings, Pacific) runs the same steps as a backstop and tells Alon only when it synced something or hit a conflict.

## A new artifact copy

When a page gets an artifact copy (a preview made before the first push, say), add a pair to `pairs.json` once the
page is on the site, publish it with the steps above, and record it. Previews of work not yet pushed are not paired.

## Changing what is watched

A change to `watch`, to a pair's entry or to how `sync.py` hashes makes every affected pair look stale. If the
artifacts are in fact current, compare each live artifact's files (`list_files`, `read_file`) with what `prepare` makes,
and only when the content matches run `python3 tools/artifact-sync/sync.py rebaseline SLUG VERSION` (VERSION must be the
one `synced.json` already records), then commit `synced.json`; otherwise sync them as above. Expect byte differences
that aren't content: a rebuild of the Analyzer on another machine compresses its inlined shards differently (decompress
and compare), and claude.ai may wrap a page in its own `<html>` shell.
