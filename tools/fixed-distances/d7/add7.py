"""Add to the list of the cell (7,7) the sets of nonrigid.jsonl (written by nonrigid.py): isolated up to similarity, but not
infinitesimally rigid.  They become lines of kind S.  Run after export.py; does nothing if they are there already.
    python3 add7.py      (from tools/fixed-distances/d7)"""
import gzip, json, os, collections, itertools
from cyclo import Ring
HERE=os.path.dirname(os.path.abspath(__file__)); FN=os.path.join(HERE,'..','data','catalogs','d7','n7.txt.gz')
HEAD=['#       S = isolated up to similarity but not infinitesimally rigid: the linearised equations have more solutions than the similarities, and',
      '#       the second-order terms exclude them (proved exactly by exact_rigidity.py)']
def tokens(M,P):
    """lattice coordinates when all the points are in the triangular or square lattice of Z[zeta_M]; otherwise sums of roots of unity"""
    K=Ring(M); R=[K.reduce(a) for a in P]
    for src,m in (('tri',6),('sq',4)):
        if M%m==0:
            z=[0]*M; z[M//m]=1; b=K.reduce(z); k=next(i for i,c in enumerate(b) if c); assert b[k]==1 and b[0]==0
            ab=[(r[0],r[k]) for r in R]
            if all(tuple(x*(i==0)+y*c for i,c in enumerate(b))==r for (x,y),r in zip(ab,R)): return src,[f'{x},{y}' for x,y in ab]
    return f'cyc{M}',['+'.join(str(k) for k,c in enumerate(a) for _ in range(c)) or 'o' for a in P]
def main():
    S=[json.loads(l) for l in open(os.path.join(HERE,'nonrigid.jsonl'))]; S=[s for s in S if s['outcome']=='isolated']
    assert all(s['n']==7 for s in S)
    for a,b in itertools.combinations(S,2):                         # no two are similar
        inv=lambda s: sorted(sorted(abs(complex(*p)-complex(*q))**2 for q in s['xy']) for p in s['xy'])
        x,y=inv(a),inv(b); u,v=x[0][1],y[0][1]; u=min(r[1] for r in x); v=min(r[1] for r in y)
        assert any(abs(p/u-q/v)>1e-6 for r,t in zip(x,y) for p,q in zip(r,t))
    L=gzip.open(FN,'rt').read().splitlines()
    if any(l.startswith('S ') for l in L): print('already there'); return
    new=[tokens(s['M'],s['points']) for s in S]; new.sort(key=lambda t:(('tri','sq').index(t[0]) if t[0] in ('tri','sq') else int(t[0][3:]),t[1]))
    k=next(i for i,l in enumerate(L) if l.startswith('# KIND')); L[k+1:k+1]=HEAD
    L=[l.replace('no two rigid lines are similar','no two lines of kind R or S are similar') for l in L]
    k=max(i for i,l in enumerate(L) if l.startswith('R '))+1; L[k:k]=['S '+s+' '+' '.join(t) for s,t in new]
    with open(FN,'wb') as f, gzip.GzipFile(fileobj=f,mode='wb',compresslevel=9,mtime=0) as g: g.write(('\n'.join(L)+'\n').encode())
    fn=os.path.join(HERE,'summary.json'); s=json.load(open(fn)); s['7']['rigid']+=len(new); s['7']['second_order']=len(new)
    for c,m in collections.Counter('cyc' if t[0].startswith('cyc') else t[0] for t in new).items(): s['7']['rigid_by_source'][c]+=m
    json.dump(s,open(fn,'w'),indent=1); print(len(new),'sets added:',collections.Counter(t[0] for t in new))
if __name__=='__main__': main()
