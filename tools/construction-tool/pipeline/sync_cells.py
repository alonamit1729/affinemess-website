"""python3 sync_cells.py [--check]   — refresh the table of cells in ../catalog.json from the fixed-distances catalog.

The table says, for every cell, how many cards it has and whether its list is complete:
    cells[<n>,<d>] = [rigid cards, 1 if the list is complete, family cards] (+ [1] for a cell whose fingerprints are in catalogs/)
The tool takes a cell's number of cards from it (rigid + family): view mode will not open a card beyond that number.
canon.py writes the same table, but it also recomputes every fingerprint, and run alone it drops the verdicts that the
later steps of the pipeline add. So when a cell only gains family cards (families have no fingerprint), or its list is
completed, run this instead: it changes nothing but the table. It stops if the rigid cards of a cell changed (then the
fingerprints are out of date: canon.py and the steps after it must run), or if a cell's cards are not the ones of its
recipes (then the recipes are out of date: run the pipeline for that cell).  --check only reports; build.py runs it."""
import json, os, sys
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..')
BIG = 1000                                   # as in canon.py

def table():
    """the table as canon.py writes it, from the fixed-distances data"""
    sys.path.insert(0, os.path.join(ROOT, '..', 'fixed-distances')); import datautil
    D = datautil.load(os.path.join(ROOT, '..', 'fixed-distances', 'data', 'applet_data.json'))
    out = {}
    for cell, c in D['cats'].items():
        rig = sum(1 for it in c['items'] if it['kind'] == 'rigid'); fam = len(c['items']) - rig
        out[cell] = [rig, 1 if c.get('complete') else 0, fam] + ([1] if rig > BIG else [])
    return out

def recipe_cards(cell):
    fn = os.path.join(ROOT, 'recipes', cell.replace(',', '_'), 'index.json')
    return json.load(open(fn))['n'] if os.path.exists(fn) else None

def stale(cells):
    """cells of the tool's table whose number of cards is not that of their recipes: [(cell, in the table, in the recipes)]"""
    return [(cell, c[0] + c[2], recipe_cards(cell)) for cell, c in cells.items() if recipe_cards(cell) != c[0] + c[2]]

if __name__ == '__main__':
    check = '--check' in sys.argv[1:]
    fn = os.path.join(ROOT, 'catalog.json'); C = json.load(open(fn)); new = table(); old = C['cells']
    stop = []
    for cell in sorted(set(old) | set(new), key=lambda k: tuple(map(int, k.split(',')))):
        a, b = old.get(cell), new.get(cell)
        if a is None or b is None: stop.append(f'{cell}: only in the {"catalog" if a is None else "tool"}'); continue
        if a[0] != b[0] or a[3:] != b[3:]: stop.append(f'{cell}: {a[0]} rigid cards in the tool, {b[0]} in the catalog')
        n = recipe_cards(cell)
        if n != b[0] + b[2]: stop.append(f'{cell}: {b[0] + b[2]} cards in the catalog, {n} in its recipes')
    if stop:
        sys.exit('sync_cells.py cannot do this:\n  ' + '\n  '.join(stop) + '\nRigid cards changed: run canon.py and the steps after it. Recipes differ: run the pipeline for that cell (see README.md).')
    diff = {cell: (old[cell], new[cell]) for cell in new if old[cell] != new[cell]}
    for cell, (a, b) in diff.items(): print(f'{cell}: {a} -> {b}')
    if not diff: print('catalog.json: the table of cells is up to date'); sys.exit(0)
    if check: sys.exit(1)
    C['cells'] = {cell: new[cell] for cell in old}          # the order of the file is kept
    open(fn, 'w').write(json.dumps(C, separators=(',', ':')))
    print('catalog.json:', len(diff), 'cells updated; now run  python3 ../build.py')
