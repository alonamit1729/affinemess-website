# Where this history comes from

This repo continues `alonamit1729/affinemess-applets`, which is archived and stays readable at
<https://github.com/alonamit1729/affinemess-applets>.

It was copied from that repo's `main` at commit `923907c` on 2026-12-05, with one change: the old
versions of the Lego step pictures (`tools/lego-models/**/*.webp`, about 645 MB of history) were left
out. The Lego Models now live in `alonamit1729/affinemess-lego`. Every file at the point of the copy
is byte for byte the same as in the old repo.

Because of that change, every commit has a new id, and commit signatures were not kept.
`commit-map.txt` lists each old id with its new one. A new id of all zeros means the commit only
changed Lego pictures, so it was dropped (five commits).

Links to old commit ids keep working, because they point at the archived repo; leave them as they
are. For example, `tools/fixed-distances/fetch_data.py` fetches its data from old commit `ba9fb77`.
