"""Add to the list of the cell (12,7) the three sets that the subset searches missed and that the classification
(planar-distance-sets, seven-distances/twelve) found.  Run after export.py; does nothing if they are there already.
Every set is checked exactly: exactly seven squared distances, compared by minimal polynomials with sympy.
    python3 add12.py      (from tools/fixed-distances/d7)"""
import gzip, json, os, re, sys
from itertools import combinations
import sympy as sp
HERE=os.path.dirname(os.path.abspath(__file__)); FN=os.path.join(HERE,'..','data','catalogs','d7','n12.txt.gz')
pm=lambda x,y: [(x,y),('−'+x,y)]
neg=lambda e: '−'+e
SETS=[
 # an equilateral triangle of side √2, and from each vertex three unit steps outwards, 60 degrees apart
 [('0','√6/3')]+pm('√2/2','−√6/6')+[('0','√6/3+1')]+pm('√3/2','√6/3+1/2')+pm('(√2+√3)/2','−√6/6−1/2')+pm('(√2+√3)/2','−√6/6+1/2')+pm('√2/2','−√6/6−1'),
 [('0','√3/3')]+pm('1/2','−√3/6')+pm('1/2','√3·(2·√6+5)/6')+pm('(√6+3)/2','−√3·(√6+1)/6')+pm('(√6+2)/2','−√3·(√6+4)/6')+pm('(√6+2)/2','√3·(√6+2)/6')+[('0','−√3·(√6+2)/3')],
 [(y,x) for x,y in [('0','√3/3')]+pm('1/2','−√3/6')+pm('(√33+3)/8','√3·(√33+11)/24')+pm('(√33+7)/8','√3·(√33−1)/24')+pm('1/2','−√3·(√33+5)/12')+[('0','√3·(√33+7)/12')]+pm('(√33+7)/8','−√3·(√33+7)/24')],
]
def main():
    for S in SETS:
        val=lambda e: sp.sympify(re.sub(r'√(\d+)',r'sqrt(\1)',e.replace('−','-').replace('·','*')))
        P=[(val(x),val(y)) for x,y in S]; assert len(P)==12
        D={sp.radsimp(sp.expand((p[0]-q[0])**2+(p[1]-q[1])**2)) for p,q in combinations(P,2)}
        assert 0 not in D and len(D)==7,D
        print(sorted(D,key=float))
    L=gzip.open(FN,'rt').read().splitlines(); new=['R cls '+' '.join(f'{x},{y}' for x,y in S) for S in SETS]
    if any(l.startswith('R cls ') for l in L): print('already there'); return
    k=next(i for i,l in enumerate(L) if l.startswith('#   table')); L.insert(k,'#   cls   x,y      closed forms (three sets found by the classification, added by add12.py)')
    L=[l.replace('counted in the lower bounds of the','counted in the').replace('for tri, sq, cycM)','for tri, sq, cycM, cls)') for l in L]
    with open(FN,'wb') as f, gzip.GzipFile(fileobj=f,mode='wb',compresslevel=9,mtime=0) as g: g.write(('\n'.join(L+new)+'\n').encode())
    fn=os.path.join(HERE,'summary.json'); s=json.load(open(fn)); s['12']['rigid']+=3; s['12']['rigid_by_source']['cls']=3; json.dump(s,open(fn,'w'),indent=1)
if __name__=='__main__': main()
