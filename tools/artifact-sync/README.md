# Artifact copies of site pages

Some applets and lessons also live as claude.ai artifacts (some on Alon's public Claude profile). The site is the
master copy: an artifact copy is always republished from this repo, never edited on its own, so the two can't drift
apart (Alon, 2026-12-18).

- `pairs.json`: which site page has which artifact copy, what to watch and what to publish. Pages that need a special
  build for the artifact (the Diophantine Analyzer: data inlined, curve shards as plain JSON) give a `build` command.
- `synced.json`: for each artifact, the hash of the watched files and the artifact version at the last sync. Written by
  `sync.py record`; commit it with the sync.
- `sync.py`: `status`, `prepare SLUG`, `record SLUG VERSION` (see its docstring). `prepare` rewrites the site's own
  KaTeX path (`quora/katex/`) to cdnjs, since an artifact has no `quora/` folder.

## When you push a change to a page listed in pairs.json

Sync its artifact in the same session, right after the push:

1. `python3 tools/artifact-sync/sync.py status` lists the stale pairs.
2. For each: `get_artifact(slug)`. If its version isn't the `version` that `synced.json` has for it, someone changed the
   artifact directly: don't overwrite it; tell Alon what differs and let him decide.
3. `python3 tools/artifact-sync/sync.py prepare SLUG` prints the files; call `publish_files` with `slug`, that
   `base_version` and those files (a public artifact also needs `shared_live: "public"` and `artifact_title`).
4. `python3 tools/artifact-sync/sync.py record SLUG NEW_VERSION`, then commit `tools/artifact-sync/synced.json` and push.

A session without Claude's artifact tools (Claude Code on a computer, say) can't do steps 2–4: it says so in its reply.
A daily scheduled task runs the same steps as a backstop and tells Alon only when it synced something or hit a conflict.

## A new artifact copy

When a page gets an artifact copy (a preview made before the first push, say), add a pair to `pairs.json` once the
page is on the site, publish it with the steps above, and record it. Previews of work not yet pushed are not paired.
