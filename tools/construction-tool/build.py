"""Build construction-tool.html from the template and the catalog fingerprints.
   python3 canon.py <fixed-distances applet_data.json> catalog.json   (only when the catalog's rigid sets change)
   python3 pipeline/sync_cells.py                                     (when a cell only gained family cards or was completed)
   python3 build.py   -> ../../construction-tool.html"""
import os, sys
here = os.path.dirname(os.path.abspath(__file__))
t = open(os.path.join(here, 'construction-tool.template.html'), encoding='utf-8').read()
cat = open(os.path.join(here, 'catalog.json'), encoding='utf-8').read()
# The tool opens the cards of a cell up to the number in the catalog's table of cells. A cell with fewer cards there than
# it has recipes cannot show its last cards ((6,7) could not show nine families until 2026-12-30), so stop on a difference.
import json
sys.path.insert(0, os.path.join(here, 'pipeline')); import sync_cells
bad = sync_cells.stale(json.loads(cat)['cells'])
if bad:
    sys.exit('catalog.json is out of date: ' + '; '.join(f'({c}) has {a} cards in its table of cells and {b} in its recipes' for c, a, b in bad)
             + '.\nRun  python3 pipeline/sync_cells.py  (if rigid cards changed: canon.py and the steps after it, see README.md).')
a, b = '/*CATALOG*/null/*END-CATALOG*/', '/*CATALOG*/' + cat + '/*END-CATALOG*/'
assert t.count(a) == 1
out = sys.argv[1] if len(sys.argv) > 1 else os.path.join(here, '..', '..', 'construction-tool.html')
open(out, 'w', encoding='utf-8').write(t.replace(a, b))
print('wrote', out, os.path.getsize(out))
