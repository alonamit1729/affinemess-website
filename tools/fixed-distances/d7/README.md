# d = 7 lower bounds (cells n = 6 … 13; n = 6, 11, 12 and 13 are now exact)

The cell n = 13 is exact since December 2026: [the classification](https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/thirteen)
proves that the 330 sets found here are all of them. The cell n = 12 is exact too: [its classification](https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/twelve)
gives 957 sets, the 954 found here and three with three-fold symmetry over Q(√6) and Q(√33) that lie in none of the point sets searched. `add12.py`
adds those three to the list and to `summary.json` (run it after `export.py`). The cell n = 11 is exact as well: [its classification](https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/eleven)
gives 2094 sets, the 2085 found here and those three minus a point, in nine ways (`add11.py`). `apply.py` (`exact11`, `exact12`, `exact13`) writes the three cells' status, note and source.

The cell n = 6 is exact too: [its classification](https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/six-points) solved all 579,529
patterns and gives 1,653,788 rigid sets and 9,093 family patterns. Every set listed here is among them. `fix6.py` (run after `export.py`) marks three families
of the list as curves (the numerical test below had measured them as two-dimensional) and rewrites the list's header; `apply.py` (`exact6`) writes the cell,
corrects the shown cards and adds a card for every family through a collinear set.

The lower bounds in column d = 7 of the Fixed Distances table, for n = 6 … 13, count the configurations in the
lists `../data/catalogs/d7/n<n>.txt.gz` (format in each file's header). How they were found and checked:

1. **Exhaustive subset search in exact point sets** (`enum7.c`, driven by `run.py`; point sets in `source.py`).
   Every n-point subset (n = 6 … 13) with exactly seven distinct distances of: the triangular lattice within
   distance 12 of a point (`tri144`) and smaller discs, the square lattice within distance 10 of a point (`sq100`), regular m-gons with
   their centres (m ≤ 40), and the sums of at most two or three m-th roots of unity for many m (`sum*`, `le*`;
   `r12x2` is the 73-point set R₁₂ + R₁₂). The points are elements of Z[e^{2πi/M}] and every squared distance is
   computed exactly (`cyclo.py`), so "exactly seven distances" is exact. The search prunes as soon as an eighth
   distance appears, and prints one subset per similarity invariant.
2. **Verification** (`verify.py`): recomputes the seven exact distance classes, and sorts the sets by the floating-point rank of the
   Jacobian of the equal-distance equations of the set's pattern: rank 2n − 4 means that the set is isolated up to similarity.
   **`exact_rigidity.py` proves it in exact arithmetic**, for every rigid set with 7 to 16 points (Python standard library, about a
   minute): modulo a prime for the sets made of roots of unity, and in their number fields for the 81 sets that came from other constructions. `exact-forms.json`
   holds the exact form of the sets that the lists give as decimals or closed forms. The idea, exact rank with roots of unity sent to
   residues, comes from a proof by ChatGPT for eight distances and 14 points.
   **Isolated, not infinitesimally rigid**: `nonrigid.py` (with `jrank.c`) goes through all the subsets of smaller rank. 31 of them, all with 7 points,
   are isolated because of the second-order terms (proof in the docstring of `exact_rigidity.py`). `add7.py` puts them in the list as
   lines of kind S; they count as rigid. All the others move in a numerical test, except 8 points equally spaced on a line, where it
   finds no small step; they bend into a circular arc.
   The search keeps one subset per similarity invariant (`enum7.c`). Repeating it on all 86 point sets with a finer invariant, which also
   compares the neighbours' rows, gave the same numbers (26 December 2026).
3. **Six points, numerically** (`num6.py`): Newton's method on random partitions of the 15 pairs into 7 classes
   (8 equations, 8 unknowns after fixing two points); each solution is refined to 60 digits and certified by the
   Newton–Kantorovich theorem (exact solution within 10⁻⁴⁰, nonsingular Jacobian), and the seven class values are
   certified distinct.
   The 1,252 of these sets that the page shows also have exact algebraic certificates (`apply.py` puts them on the cards), in [`algebraic/`](algebraic): the
   number field, the coordinates in it, and the equations and the Jacobian checked there in exact arithmetic.
4. **Counting** (`aggregate.py`, then `export.py`): rigid sets are merged when they have the same sorted rows of the
   distance-rank matrix and the same squared-distance ratios (single linkage, gap 10⁻⁷); similar sets always merge,
   so the count is a lower bound for the number of similarity classes. The table's earlier catalog items are merged in.
   Non-rigid sets are grouped by a Weisfeiler–Lehman hash of their pattern (equal patterns, equal hashes); one family
   is counted per hash when `famtest.py` can move along the pattern's solution set (step 10⁻³, same seven classes)
   and measures a dimension ≥ 1 there.
5. **Table** (`apply.py`): counts, notes and a selection of cards for the page; `build_data2.py` calls it, or run
   `python3 d7/apply.py` on `data/applet_data.json`, then `python3 build_html.py`.

Reproduce: `gcc -O2 -o enum7 enum7.c -lm`; for each source `python3 run.py NAME 6 13 && python3 verify.py
out/NAME_6_13.txt` (the sources used are listed in `summary.json`); `python3 num6.py SEED SECONDS`;
then `python3 aggregate.py && python3 export.py`, `gcc -O2 -shared -fPIC -o jrank.so jrank.c && python3 nonrigid.py && python3 add7.py`,
and `python3 exact_rigidity.py` to check. Scratch output (`out/`, `verified/`, `agg/`) is not committed.
