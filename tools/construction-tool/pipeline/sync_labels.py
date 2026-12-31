"""python3 sync_labels.py [--check]   — bring the descriptions of the cards in the tool's data up to date.

Every card's description (its label) is written in the fixed-distances catalog (tools/fixed-distances/data/applet_data.json).
The tool keeps copies of it in three places, and shows those copies:
    ../recipes/<n>_<d>/<k>.json      {labels: [...], items: {num: [.., .., .., .., .., index into labels, ..]}}      view mode
    ../catalog.json                  {labels: [...], items: [[cell, index into labels, fingerprint, num, verdict]]}  edit mode,
    ../catalogs/<n>_<d>.json         {labels: [...], items: [[index into labels, fingerprint, num, verdict]]}          "this is no. …"
When only the wording of a description changes (the sets, their order and their numbers stay as they are), run this instead
of the search and of canon.py: it rewrites the descriptions and nothing else; then  python3 ../build.py  puts catalog.json
into the page. (canon.py also takes the descriptions from the catalog, but run alone it drops the verdicts that later steps add.)

A recipe file gets the list that write_recipes.js writes: the descriptions in the order in which its cards first use them.
In catalog.json and catalogs/ as little as possible moves: a description that all its cards have left is replaced where it
stands, another new one goes to the end of the list, and no other index changes.
A file is touched only if a description in it changed, and it is written by the program that wrote it before (the recipes
by node, as write_recipes.js does; the other two here), so that nothing else in it changes, not even the way a number is printed.
It stops if a cell's cards are not the catalog's (a card without a recipe, or the other way round): then the pipeline must
run for that cell (README.md).  --check only reports, and exits with 1 if something is out of date."""
import json, os, subprocess, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..')
sys.path.insert(0, os.path.join(ROOT, '..', 'fixed-distances')); import datautil

def relabel(labels, items, at, want):
    """items: lists whose entry `at` is an index into labels; want(item) is the description the item must have.
    Changes labels and items in place, moving as little as possible; returns the number of items with a new description."""
    need = [want(it) for it in items]
    keep = {it[at] for it, t in zip(items, need) if labels[it[at]] == t}     # places whose description is still in use
    where = {labels[i]: i for i in sorted(keep, reverse=True)}                # a description -> its (first) place
    changed = 0
    for it, t in zip(items, need):
        if labels[it[at]] == t: continue
        if t not in where:
            i = it[at]
            if i in keep: i = len(labels); labels.append(t)                  # its old place is taken: to the end
            else: labels[i] = t                                              # all its cards have left this place: reuse it
            keep.add(i); where[t] = i
        it[at] = where[t]; changed += 1
    return changed

# the recipes are written by node (JSON.stringify), as write_recipes.js writes them
APPLY = r'''
const fs = require('fs');
for (const { fn, labels, li } of JSON.parse(fs.readFileSync(0, 'utf8'))) {
  const s = fs.readFileSync(fn, 'utf8'), C = JSON.parse(s);
  if (JSON.stringify(C) !== s) { console.error('not as write_recipes.js writes it: ' + fn); process.exit(2); }
  C.labels = labels; for (const num in li) C.items[num][5] = li[num];
  fs.writeFileSync(fn, JSON.stringify(C));
}'''

if __name__ == '__main__':
    check = '--check' in sys.argv[1:]
    D = datautil.load(os.path.join(ROOT, '..', 'fixed-distances', 'data', 'applet_data.json'))
    LAB = {cell: [it['label'] for it in c['items']] for cell, c in D['cats'].items()}        # LAB[cell][num - 1]
    KIND = {cell: [it['kind'] for it in c['items']] for cell, c in D['cats'].items()}
    said = []
    def say(fn, k): said.append(fn); print(('out of date: ' if check else 'wrote ') + os.path.relpath(fn, ROOT) + f'  ({k} card{"" if k == 1 else "s"} with a new description)')

    # the recipes: one file per thousand cards
    patch = []
    for cell, labs in sorted(LAB.items(), key=lambda a: tuple(map(int, a[0].split(',')))):
        d = os.path.join(ROOT, 'recipes', cell.replace(',', '_')); idx = os.path.join(d, 'index.json')
        n = json.load(open(idx))['n'] if os.path.exists(idx) else 0
        if n != len(labs): sys.exit(f'sync_labels.py cannot do this: ({cell}) has {len(labs)} cards in the catalog and {n} in its recipes. Run the pipeline for that cell (README.md).')
        for k in sorted({num // 1000 for num in range(1, n + 1)}):
            fn = os.path.join(d, f'{k}.json'); C = json.load(open(fn, encoding='utf-8'))
            nums = [num for num in range(1, n + 1) if num // 1000 == k]
            if sorted(map(int, C['items'])) != nums: sys.exit(f'sync_labels.py cannot do this: the cards of {os.path.relpath(fn, ROOT)} are not the catalog\'s. Run the pipeline for that cell (README.md).')
            labels = []; li = {}; ch = 0
            for num in nums:                                    # as write_recipes.js: in the order of the cards
                it = C['items'][str(num)]; t = labs[num - 1]
                if it[0] != KIND[cell][num - 1]: sys.exit(f'sync_labels.py cannot do this: ({cell}) no. {num} is "{it[0]}" in its recipe and "{KIND[cell][num - 1]}" in the catalog.')
                if C['labels'][it[5]] != t: ch += 1
                if t not in labels: labels.append(t)
                li[str(num)] = labels.index(t)
            if labels != C['labels'] or any(C['items'][num][5] != i for num, i in li.items()):
                patch.append({'fn': fn, 'labels': labels, 'li': li}); say(fn, ch)
    if patch and not check:
        subprocess.run(['node', '-e', APPLY], input=json.dumps(patch), text=True, check=True)

    # the fingerprints: catalog.json for the small cells, catalogs/<n>_<d>.json for the big ones (both written by Python)
    def fingerprints(fn, at, want):
        old = open(fn, encoding='utf-8').read(); C = json.loads(old)
        if json.dumps(C, separators=(',', ':')) != old: sys.exit(f'sync_labels.py: {os.path.relpath(fn, ROOT)} is not as canon.py writes it; not touched')
        ch = relabel(C['labels'], C['items'], at, want(C))
        if ch:
            say(fn, ch)
            if not check: open(fn, 'w', encoding='utf-8').write(json.dumps(C, separators=(',', ':')))
        return C
    top = os.path.join(ROOT, 'catalog.json')
    C = fingerprints(top, 1, lambda C: lambda it: LAB[it[0]][it[3] - 1])
    for cell, c in C['cells'].items():
        if len(c) > 3 and c[3] == 1:
            fingerprints(os.path.join(ROOT, 'catalogs', cell.replace(',', '_') + '.json'), 0, lambda B: lambda it: LAB[B['cell']][it[2] - 1])

    if not said: print('the descriptions in recipes/, catalog.json and catalogs/ are those of the fixed-distances catalog')
    elif check: sys.exit(1)
    elif top in said: print('now run  python3 ../build.py')
