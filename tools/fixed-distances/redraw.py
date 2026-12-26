"""Draws some family cards at another set of the same family (data/redraw.json: {cell: {card: coordinates}}).

The set first found for these families was a poor picture of them: two points almost on top of each other, or a set from
which the Construction Tool's animator (../construction-tool/pipeline/animate.js) finds no loop or only a tiny one, or, for
(6,7) card 9, a point where two branches of the family's curve cross.  The new set has the same pairs of equal distances, and
for a one-parameter family lies on the same curve, usually on the same stretch between two states where points merge.
Card numbers, dimensions and counts stay as they are.

Called by build_data2.py and d7/apply.py; standalone, on data/applet_data.json and the catalogs:
    python3 redraw.py        then the Construction Tool pipeline for these cards, merge/paths.py <cells>, build_html.py"""
import json, os, sys
HERE=os.path.dirname(os.path.abspath(__file__)); sys.path.insert(0,HERE)
FRAME='shortest distance 1, first point at the origin, second on the positive x-axis'
LABELS={'piece of the triangular lattice':'family through a configuration in the triangular lattice (shown at a generic point)'}
def apply(cats,cells=None):
    import build_data as B
    T=json.load(open(os.path.join(HERE,'data','redraw.json')))
    for key,cards in T.items():
        if cells and key not in cells: continue
        for num,xy in cards.items():
            it=cats[key]['items'][int(num)-1]; P=[tuple(map(float,p)) for p in xy]
            vals=B.dvals(P); cls=B.classes(P); old=it['cls']
            assert it['dim']>0 and len(vals)==it['d'] and len(set(zip(old,cls)))==it['d'],(key,num)    # the same pattern
            draw,ghost=B.norm_draw(P,())
            it.update(ratios=[round(v/vals[0],4) for v in vals],draw=draw,ghost=ghost,cls=cls,frame=FRAME,coords=xy,exact=None)
            it['label']=LABELS.get(it['label'],it['label'])
if __name__=='__main__':
    import datautil
    fn=os.path.join(HERE,'data','applet_data.json'); D=datautil.load(fn)
    apply(D['cats'])
    for key,cat in D['cats'].items():                       # the big cells live in data/catalogs/ only
        if not cat.get('remote'): continue
        f=os.path.join(HERE,'data','catalogs',os.path.basename(cat['remote'])); s=json.dumps(cat['items'],ensure_ascii=False,separators=(',',':'))
        if open(f).read()!=s: open(f,'w').write(s); print('changed',f)
        cat['items']=[]
    json.dump(D,open(fn,'w'),ensure_ascii=False,separators=(',',':'))
