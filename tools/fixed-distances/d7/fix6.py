"""Bring the list of the cell (6,7) in line with its classification (planar-distance-sets, seven-distances/six-points).
Run after export.py; does nothing the second time.
  * Three family patterns that the numerical measurement put at dimension 2 carry only curves (the classification found
    dimension 1 for each, checked in Singular): their lines become F1.
  * The header says what the list now is: the configurations with explicit coordinates found before the classification.
    python3 fix6.py      (from tools/fixed-distances/d7)"""
import gzip, json, os, itertools
import numpy as np
HERE=os.path.dirname(os.path.abspath(__file__)); FN=os.path.join(HERE,'..','data','catalogs','d7','n6.txt.gz')
ONLY_CURVES={'000120324541163','000011230324156','001122340435536'}   # in the classification's canonical form
E6=list(itertools.combinations(range(6),2)); I6={e:i for i,e in enumerate(E6)}
PERM=np.array([[I6[tuple(sorted((p[i],p[j])))] for i,j in E6] for p in itertools.permutations(range(6))])
def canon(col):
    """least restricted-growth form of a pattern under relabelling the points (as in planar-distance-sets six-points)"""
    A=np.asarray(col)[PERM]; n=A.max()+1
    first=np.stack([(A==c).argmax(1) for c in range(n)],1); r=np.argsort(np.argsort(first,1),1)
    B=np.take_along_axis(r,A,1); w=8**np.arange(14,-1,-1)
    return ''.join(map(str,B[(B@w).argmin()]))
def pattern(P,tol=1e-6):
    d=np.array([(P[i][0]-P[j][0])**2+(P[i][1]-P[j][1])**2 for i,j in E6]); o=np.argsort(d); c=np.zeros(15,int); k=0
    for a,b in zip(o,o[1:]):
        if d[b]-d[a]>tol*d.max(): k+=1
        c[b]=k
    assert k==6,(P,k)
    return canon(c)
HEAD=('# Planar 6-point sets with exactly 7 distinct distances: the configurations with explicit coordinates that the affinemess.com\n'
      '# Fixed Distances table listed before the cell (6,7) was classified. The complete lists are in planar-distance-sets,\n'
      '# seven-distances/six-points: all 1,653,764 rigid sets (rigid6_7.txt.gz, release g7-six-points-v1) and one configuration\n'
      '# for each of the 9,093 patterns with a family (families6_7.txt.gz). Every set below is among them. One configuration per line:')
def main():
    L=gzip.open(FN,'rt').read().splitlines()
    H=HEAD.splitlines()
    if L[0]==H[0]:   # done before: only refresh the header
        if L[:len(H)]!=H:
            L=H+L[len(H):]
            with open(FN,'wb') as f, gzip.GzipFile(fileobj=f,mode='wb',compresslevel=9,mtime=0) as g: g.write(('\n'.join(L)+'\n').encode())
            print('header refreshed')
        else: print('already done')
        return
    k=next(i for i,l in enumerate(L) if l.startswith('#   KIND SOURCE'))
    L=HEAD.splitlines()+L[k:]; fixed=0
    for i,l in enumerate(L):
        if l.startswith('F2 '):
            P=[tuple(map(float,t.split(','))) for t in l.split()[2:]]
            if pattern(P) in ONLY_CURVES: L[i]='F1'+l[2:]; fixed+=1
    assert fixed==3,fixed
    with open(FN,'wb') as f, gzip.GzipFile(fileobj=f,mode='wb',compresslevel=9,mtime=0) as g: g.write(('\n'.join(L)+'\n').encode())
    fn=os.path.join(HERE,'summary.json'); s=json.load(open(fn)); s['6']['fam']['1']+=3; s['6']['fam']['2']-=3; json.dump(s,open(fn,'w'),indent=1)
    print('fixed',fixed)
if __name__=='__main__': main()
