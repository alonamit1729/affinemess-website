"""Add to the list of the cell (11,7) the sets that the subset searches missed and that the classification
(planar-distance-sets, seven-distances/eleven) found: the three sets of add12.py minus a point, in the ways that are different
up to symmetry.  Run after export.py; does nothing if they are there already.
    python3 add11.py      (from tools/fixed-distances/d7)"""
import gzip, json, math, os, re
from itertools import combinations
from add12 import SETS
HERE=os.path.dirname(os.path.abspath(__file__)); FN=os.path.join(HERE,'..','data','catalogs','d7','n11.txt.gz')
val=lambda e: eval(re.sub(r'√(\d+)',r'math.sqrt(\1)',e.replace('−','-').replace('·','*')))
def rows(S):
    """Sorted rows of the matrix of distances: they tell the subsets of one set apart, and are equal for equivalent ones."""
    P=[(val(x),val(y)) for x,y in S]; return tuple(sorted(tuple(sorted(round(math.dist(p,q),7) for q in P)) for p in P))
def main():
    new=[]
    for S in SETS:                                # add12.py has checked that S has exactly seven distances
        orb={}
        for k in range(12): T=S[:k]+S[k+1:]; orb.setdefault(rows(T),T)
        for T in orb.values():
            assert len({round(math.dist((val(a),val(b)),(val(c),val(d))),7) for (a,b),(c,d) in combinations(T,2)})==7
            new.append(T)
        print('different ways to drop a point:',len(orb))
    L=gzip.open(FN,'rt').read().splitlines(); lines=['R cls '+' '.join(f'{x},{y}' for x,y in T) for T in new]
    if any(l.startswith('R cls ') for l in L): print('already there'); return
    k=next(i for i,l in enumerate(L) if l.startswith('#   table')); L.insert(k,f'#   cls   x,y      closed forms ({len(new)} sets found by the classification, added by add11.py)')
    L=[l.replace('counted in the lower bounds of the','counted in the').replace('for tri, sq, cycM)','for tri, sq, cycM, cls)') for l in L]
    with open(FN,'wb') as f, gzip.GzipFile(fileobj=f,mode='wb',compresslevel=9,mtime=0) as g: g.write(('\n'.join(L+lines)+'\n').encode())
    fn=os.path.join(HERE,'summary.json'); s=json.load(open(fn)); s['11']['rigid']+=len(new); s['11']['rigid_by_source']['cls']=len(new); json.dump(s,open(fn,'w'),indent=1)
if __name__=='__main__': main()
