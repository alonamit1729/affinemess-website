"""Put the d = 8 column into the table data. Five cells are classified, in planar-distance-sets, folder eight-distances:
(18,8), five sets, and (19,8), one set (paper/eight-distances.pdf, Theorems 12 and 1); (17,8), 27 sets, (16,8), 137 sets, and (15,8), 572 sets
(ranks/smaller-sets.pdf, Theorems 1, 2 and 3; lattice coordinates in lattice-sets.json, made by import_sets.py). (14,8) has a lower bound, the 1906 sets of ranks/sets-14.json;
check_rigid.py checks that they are rigid. The cells n = 5..13 are possible but
not classified: status 'unknown', no dimensions and no catalog; the page shows a question mark. Three and four points have at most
six distances, and twenty or more points have at least nine, so those cells stay out (impossible).
Used by build_data2.py (apply(cells, cats) at the end), or standalone on data/applet_data.json:
    python3 d8/apply.py             (from tools/fixed-distances; then build_exact_alg.py, build_html.py)
When a cell gets a classification or lower bounds, take its n out of UNKNOWN and add the cell here."""
import functools, itertools, json, math, os, sys
HERE=os.path.dirname(os.path.abspath(__file__)); TOP=os.path.dirname(HERE)
sys.path.insert(0,TOP)
UNKNOWN=range(5,14)
ROWS=[str(k) for k in range(3,20)]; COLS=list(range(1,9))
S3=math.sqrt(3)
PAPER='https://github.com/alonamit1729/planar-distance-sets/blob/main/eight-distances/paper/eight-distances.pdf'
CODE='https://github.com/alonamit1729/planar-distance-sets/tree/main/eight-distances'
SMALLER='https://github.com/alonamit1729/planar-distance-sets/blob/main/eight-distances/ranks/smaller-sets.pdf'
SMALLER_CODE='https://github.com/alonamit1729/planar-distance-sets/tree/main/eight-distances/ranks'
NORMS=[1,3,4,7,9,12,13,16]      # the squared distances of the six sets with 18 and 19 points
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
def canon(P):
    """the set up to the symmetries and translations of the lattice"""
    out=[]
    for _ in range(6):
        P=[(-b,a+b) for a,b in P]
        for T in (P,[(b,a) for a,b in P]):
            m=min(T); out.append(tuple(sorted((a-m[0],b-m[1]) for a,b in T)))
    return min(out)
def subsets(S,k): return {canon([p for p in S if p not in q]) for q in itertools.combinations(S,len(S)-k)}
ROOT={1:'1',3:'√3',4:'2',7:'√7',9:'3',12:'√12',13:'√13',16:'4',19:'√19',21:'√21',25:'5'}
@functools.cache
def lattice_list(n):
    """[(points, label)]: the lattice pieces with n = 14, ..., 17 points, and how each sits in the larger sets"""
    L=[[tuple(p) for p in S] for S in json.load(open(os.path.join(HERE,'lattice-sets.json')))[str(n)]]
    inH,inP=subsets(H2,n),subsets(P18,n); out=[]
    up=[S for S,_ in lattice_list(n+1)] if n<17 else [S for S,_ in SETS[18]]; larger=set().union(*(subsets(S,n) for S in up))
    for S in L:
        N=sorted({norm(p,q) for p in S for q in S if p!=q}); c=canon(S); w=lambda k: {1:'a point',2:'two points',3:'three points',4:'four points',5:'five points'}[k]
        where=[t for t,ok in ((f'{HEX}, minus {w(19-n)}',c in inH),(f'the lattice piece with rows of 4, 5, 4, 3, 2 points, minus {w(18-n)}',c in inP)) if ok]
        assert (c in larger) or not where; assert N==NORMS or not where
        out.append((S,('; also '.join(where) if where else 'piece of the triangular lattice with distances '+', '.join(ROOT[x] for x in N)+('' if c in larger else f', not contained in any {n+1}-point eight-distance set'))))
    return out
def polygon_item(M,ks,centre,lab):
    """vertices ks of the regular M-gon, and its centre"""
    from d7.apply import _cyc_exact
    import build_data as B
    K=[[k] for k in ks]+([[]] if centre else [])
    P=[(math.cos(2*math.pi*k[0]/M),math.sin(2*math.pi*k[0]/M)) if k else (0.0,0.0) for k in K]
    draw,gh=B.norm_draw(P,()); vals=B.dvals(P); assert len(vals)==8
    z=lambda x: ('%.10g'%x) if abs(x)>5e-11 else '0'
    return {'label':lab,'kind':'rigid','dim':0,'n':len(P),'d':8,'ratios':[round(v/vals[0],4) for v in vals],'draw':draw,'ghost':gh,
            'cls':B.classes(P),'frame':f'z = e^(2πi/{M}): unit circle, centre at the origin','coords':[[z(x),z(y)] for x,y in P],
            'exact':[list(_cyc_exact(k,M)) for k in K],'note':''}
POLY={17:[(17,range(17),False,'regular 17-gon')],
      16:[(16,range(16),False,'regular 16-gon'),(17,range(16),False,'regular 17-gon minus a vertex'),(15,range(15),True,'regular 15-gon with its centre')],
      14:[(14,range(13),True,'regular 14-gon with its centre, minus a vertex of the 14-gon')]
         +[(15,[v for v in range(15) if v not in (0,k)],True,'regular 15-gon with its centre, minus '+('two neighbouring vertices' if k==1 else f'two vertices {k} steps apart')) for k in range(1,8)]
         +[(16,[v for v in range(16) if v not in (0,k)],False,'regular 16-gon minus '+('two neighbouring vertices' if k==1 else f'two vertices {k} steps apart')) for k in range(1,9)]
         +[(17,[v for v in range(17) if v not in (0,a,a+b)],False,f'regular 17-gon minus three vertices, {a}, {b} and {17-a-b} steps apart')
           for a in range(1,16) for b in range(a,16) if b<=17-a-b],
      15:[(14,range(14),True,'regular 14-gon with its centre'),(15,range(14),True,'regular 15-gon with its centre, minus a vertex of the 15-gon'),(16,range(15),False,'regular 16-gon minus a vertex')]
         +[(17,[v for v in range(17) if v not in (0,k)],False,'regular 17-gon minus '+('two neighbouring vertices' if k==1 else f'two vertices {k} steps apart')) for k in range(1,9)]}
def mkitem(S,lab,norms=NORMS):
    import build_data as B
    from d7.apply import _tri_exact
    assert sorted({norm(p,q) for p in S for q in S if p!=q})==norms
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
METHOD=('the 2,162 sets of eleven points with at most seven distances were extended in exact arithmetic; if a set contains none of them, its largest distances form one of finitely many '
        'graphs on the vertices of a convex polygon, and an exact search over the possible orders of the distances leaves only subsets of the regular 16-gon and 17-gon. ')
SMALL={
 17:('Exactly 27 seventeen-point eight-distance sets: 26 pieces of the triangular lattice, all with squared distances proportional to 1, 3, 4, 7, 9, 12, 13, 16, and the regular 17-gon. '
     'Each of the 26 is one of the five eighteen-point sets minus a point. '
     f'Proof (computer-assisted, [Amit–Claude 2026, Theorem 1]({SMALLER})): '+METHOD),
 15:('Exactly 572 fifteen-point eight-distance sets: 561 pieces of the triangular lattice (487 with squared distances proportional to 1, 3, 4, 7, 9, 12, 13, 16, 63 with 19 in place of 16, '
     'and 11 with 21), the regular 17-gon minus two vertices in eight ways, the regular 16-gon minus a vertex, the regular 15-gon with its centre, minus a vertex of the 15-gon, and the regular 14-gon with its centre. '
     'All but four of the 561 are sixteen-point sets minus a point. '
     f'Proof (computer-assisted, [Amit–Claude 2026, Theorem 3]({SMALLER})): '+METHOD.replace('the vertices of a convex polygon','nine or more vertices of a convex polygon').replace('an exact search over the possible orders of the distances leaves only subsets of the regular 16-gon and 17-gon. ',
     'the possible orders of the distances are searched exactly. With eleven or more points on the largest distances only subsets of the regular 16-gon and 17-gon are left; with nine or ten, the patterns that remain are solved and extended to fifteen points, which gives no further sets.')),
 16:('Exactly 137 sixteen-point eight-distance sets: 134 pieces of the triangular lattice (127 with squared distances proportional to 1, 3, 4, 7, 9, 12, 13, 16, six with 19 in place of 16, '
     'and one with 21), the regular 16-gon, the regular 17-gon minus a vertex, and the regular 15-gon with its centre. The 127 are the seventeen-point lattice pieces minus a point; '
     f'the other seven are not contained in any seventeen-point eight-distance set. Proof (computer-assisted, [Amit–Claude 2026, Theorem 2]({SMALLER})): '+METHOD)}
def apply_small(cells,cats,n,count,thm):
    items=[mkitem(S,lab,sorted({norm(p,q) for p in S for q in S if p!=q})) for S,lab in lattice_list(n)]+[polygon_item(*a) for a in POLY[n]]
    assert len(items)==count
    cells[f'{n},8']={'n':n,'d':8,'status':'exact','dims':{'0':{'lo':count,'hi':count}},'marks':['‡'],'note':SMALL[n].strip(),'finite':True,'krull':2*n-4-n*(n-1)//2+8}
    cats[f'{n},8']={'items':items,'complete':True,'title':f'The {count} { {15:"fifteen",16:"sixteen",17:"seventeen"}[n]}-point eight-distance sets','note':'All configurations shown are rigid.',
        'sources':[f'A. Amit and Claude (Anthropic), [Planar eight-distance sets with 15, 16 and 17 points]({SMALLER}) (December 2026), Theorem {thm}; [programs and data]({SMALLER_CODE})']}
def square_item(S):
    import build_data as B
    P=[(float(a),float(b)) for a,b in S]; draw,gh=B.norm_draw(P,()); vals=B.dvals(P); assert len(vals)==8
    s=lambda x: str(x).replace('-','−')
    return {'label':'piece of the square lattice with distances 1, √2, 2, √5, √8, 3, √10, √13','kind':'rigid','dim':0,'n':len(S),'d':8,'ratios':[round(v/vals[0],4) for v in vals],'draw':draw,'ghost':gh,
            'cls':B.classes(P),'frame':'square lattice, unit spacing','coords':[[str(a),str(b)] for a,b in S],'exact':[[s(a),s(b)] for a,b in S],'note':''}
def items14():
    sq=json.load(open(os.path.join(HERE,'lattice-sets.json')))['14 square']
    return ([mkitem(S,lab,sorted({norm(p,q) for p in S for q in S if p!=q})) for S,lab in lattice_list(14)]+[square_item(S) for S in sq]+[polygon_item(*a) for a in POLY[14]])
def apply14(cells,cats):
    items=items14(); assert len(items)==1906
    cells['14,8']={'n':14,'d':8,'status':'bounds','dims':{'0':{'lo':1906,'hi':None}},'marks':[],'finite':None,'krull':24-91+8,
        'note':('At least 1,906 fourteen-point eight-distance sets; the list is not known to be complete. It has 1,865 pieces of the triangular lattice (1,425 with squared distances proportional to 1, 3, 4, 7, 9, 12, 13, 16, '
         '363 with 19 in place of 16, 76 with 21 and one with 25), one piece of the square lattice, and 40 pieces of regular polygons: the 17-gon minus three vertices in 24 ways, the 16-gon minus two in eight, '
         'the 15-gon with its centre, minus two vertices of the 15-gon, in seven, and the 14-gon with its centre, minus a vertex of the 14-gon. '
         f'The list contains every such set in which some eleven points have at most seven distances: the 2,162 sets of eleven points with at most seven distances were extended by three points in exact arithmetic ([programs and data]({SMALLER_CODE})). '
         'What is open is whether there are sets in which every eleven points have all eight distances, other than the pieces of the regular 16-gon and 17-gon.')}
    cats['14,8']={'items':items,'complete':False,'title':'Fourteen points with eight distances','note':'All configurations shown are rigid.',
        'sources':[f'A. Amit and Claude (Anthropic), [Planar eight-distance sets with 15, 16 and 17 points]({SMALLER}) (December 2026), for the method; [the list, programs and data]({SMALLER_CODE})']}
def apply(cells,cats):
    for n in UNKNOWN:
        cells[f'{n},8']={'n':n,'d':8,'status':'unknown','dims':{},'marks':[],'note':f'{n} points with eight distances: not classified yet.','finite':None,'krull':2*n-4-n*(n-1)//2+8}
    apply14(cells,cats); apply_small(cells,cats,15,572,3); apply_small(cells,cats,16,137,2); apply_small(cells,cats,17,27,1)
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
