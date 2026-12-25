"""Put the d = 8 column into the table data. Two cells are classified, in planar-distance-sets, folder eight-distances
(paper/eight-distances.pdf): (18,8), five sets (Theorem 12), and (19,8), one set (Theorem 1). The cells n = 5..17 are possible but
not classified: status 'unknown', no dimensions and no catalog; the page shows a question mark. Three and four points have at most
six distances, and twenty or more points have at least nine, so those cells stay out (impossible).
Used by build_data2.py (apply(cells, cats) at the end), or standalone on data/applet_data.json:
    python3 d8/apply.py             (from tools/fixed-distances; then build_exact_alg.py, build_html.py)
When a cell gets a classification or lower bounds, take its n out of UNKNOWN and add the cell here."""
import json, math, os, sys
HERE=os.path.dirname(os.path.abspath(__file__)); TOP=os.path.dirname(HERE)
sys.path.insert(0,TOP)
UNKNOWN=range(5,18)
ROWS=[str(k) for k in range(3,20)]; COLS=list(range(1,9))
S3=math.sqrt(3)
PAPER='https://github.com/alonamit1729/planar-distance-sets/blob/main/eight-distances/paper/eight-distances.pdf'
CODE='https://github.com/alonamit1729/planar-distance-sets/tree/main/eight-distances'
NORMS=[1,3,4,7,9,12,13,16]      # the squared distances of all six sets
R=range(-2,3)
# lattice points (a, b) = a + b w, w = exp(i pi/3), squared length a^2 + ab + b^2
H2=[(a,b) for b in R for a in R if abs(a+b)<=2]
P18=[(a,b) for b in R for a in R if -1<=a+b<=3]
DIST='with distances 1, √3, 2, √7, 3, √12, √13, 4'
HEX='hexagon of side 2 in the triangular lattice, with its 19 lattice points'
SETS={18:[([p for p in H2 if p!=q],f'{HEX}, minus {what}') for q,what in
          (((0,0),'the centre'),((2,0),'a corner'),((1,1),'the midpoint of a side'),((1,0),'a point next to the centre'))]
         +[(P18,f'piece of the triangular lattice {DIST}: rows of 4, 5, 4, 3, 2 points, not contained in any nineteen-point eight-distance set')],
      19:[(H2,HEX)]}
def norm(p,q):
    a,b=p[0]-q[0],p[1]-q[1]; return a*a+a*b+b*b
def profile(S): return sorted(sorted(norm(p,q) for q in S) for p in S)
def mkitem(S,lab):
    import build_data as B
    from d7.apply import _tri_exact
    assert sorted({norm(p,q) for p in S for q in S if p!=q})==NORMS
    P=[(a+b/2,b*S3/2) for a,b in S]; draw,gh=B.norm_draw(P,()); vals=B.dvals(P)
    assert len(vals)==8
    return {'label':lab,'kind':'rigid','dim':0,'n':len(S),'d':8,'ratios':[round(v/vals[0],4) for v in vals],'draw':draw,'ghost':gh,
            'cls':B.classes(P),'frame':'triangular lattice, unit spacing','coords':[['%.10g'%x,'%.10g'%y] for x,y in P],
            'exact':[list(_tri_exact(a,b)) for a,b in S],'note':''}
NOTE={
 18:('Exactly five eighteen-point eight-distance sets, all pieces of the triangular lattice: the hexagon of side 2 (the nineteen-point set) minus its centre, a corner, the midpoint of a '
     'side, or a point next to the centre, and one further piece, with rows of 4, 5, 4, 3 and 2 points, which is not contained in any nineteen-point eight-distance set. '
     f'Proof (computer-assisted, [Amit–Claude 2026, Theorem 12]({PAPER})): at most seven points meet all the pairs at the largest distance (a diameter-graph argument; the one exception, '
     'fifteen points whose largest distances form a 15-cycle, is excluded by hand), so every such set contains eleven points with at most seven distances. The 2,162 sets of eleven points with at most seven '
     'distances are known, and each was extended by seven points in exact arithmetic. A direct search of the lattice finds the same five sets.'),
 19:('g(8) = 19, and exactly one nineteen-point eight-distance set exists: the hexagon of side 2 in the triangular lattice. '
     f'Proof (computer-assisted, [Amit–Claude 2026, Theorem 1]({PAPER})): at most seven points meet all the pairs at the largest distance (a diameter-graph argument; the one exception, '
     'fifteen points whose largest distances form a 15-cycle, is excluded by hand), so every such set contains twelve points with at most seven distances. The 972 sets of twelve points with at most seven '
     'distances are known, and each was extended by seven points in exact arithmetic; only the hexagon has nineteen points, and no set has twenty.')}
TITLE={18:'The five eighteen-point eight-distance sets',19:'The nineteen-point eight-distance set'}
THM={18:'Theorem 12',19:'Theorem 1'}
def apply(cells,cats):
    for n in UNKNOWN:
        cells[f'{n},8']={'n':n,'d':8,'status':'unknown','dims':{},'marks':[],'note':f'{n} points with eight distances: not classified yet.','finite':None,'krull':2*n-4-n*(n-1)//2+8}
    for n,L in SETS.items():
        assert all(len(set(S))==n for S,_ in L) and len({str(profile(S)) for S,_ in L})==len(L)
        k=len(L)
        cells[f'{n},8']={'n':n,'d':8,'status':'exact','dims':{'0':{'lo':k,'hi':k}},'marks':['‡'],'note':NOTE[n],'finite':True,'krull':2*n-4-n*(n-1)//2+8}
        cats[f'{n},8']={'items':[mkitem(S,lab) for S,lab in L],'complete':True,'title':TITLE[n],
            'note':'All configurations shown are rigid.' if k>1 else 'It is rigid.',
            'sources':[f'A. Amit and Claude (Anthropic), [The largest planar eight-distance set]({PAPER}) (December 2026), {THM[n]}; [programs and data]({CODE})']}
def main():
    fn=os.path.join(TOP,'data','applet_data.json'); D=json.load(open(fn))      # the big cells stay slim: this column does not touch them
    apply(D['cells'],D['cats']); D['meta']['rows']=ROWS; D['meta']['cols']=COLS
    json.dump(D,open(fn,'w'),ensure_ascii=False,separators=(',',':'))
    for k,c in D['cells'].items():
        if c['d']==8: print(k,c['status'],c['dims'])
if __name__=='__main__': main()
