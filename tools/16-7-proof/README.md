# (16, 7) proof: moved

The proof that g(7) = 16 (paper, notebook, programs, data and certificates) now lives in its own
repository: **<https://github.com/alonamit1729/planar-distance-sets>**, folder
[`seven-distances`](https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances).
It moved there on 4 December 2026, from this folder at commit `7326a38`; earlier versions are still in
this repository's history. The large certificate files are on the release
[`g7-certificates-v1`](https://github.com/alonamit1729/planar-distance-sets/releases/tag/g7-certificates-v1)
of `planar-distance-sets`; the old copy on this repository's release `certificates-v1` is kept only for old links.

What stays here is only what the website needs:

| file | what it is |
|---|---|
| `build_page.py` | builds the walkthrough page `../../16-7-proof.html` and the download below from the notebook in `planar-distance-sets/seven-distances` |
| `16-7-proof-notebook.zip` | the *Notebook* download on <https://affinemess.com/16-7-proof.html> |
| `card.md` | the homepage card |

To rebuild the page, with `planar-distance-sets` checked out next to this repository:

    python3 tools/16-7-proof/build_page.py
