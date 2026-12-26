"""Put the d = 7 cells n = 6..13 (lower bounds; n = 6, 11, 12 and 13 are exact) into the table data: counts, notes and catalogs, from
d7/summary.json and the full lists data/catalogs/d7/n<n>.txt.gz written by export.py.
Used by build_data2.py (apply(cells, cats) at the end), or standalone on data/applet_data.json:
    python3 d7/apply.py [n ...]     (from tools/fixed-distances; run build_html.py after it: it slims the big cells again)"""
import json, gzip, os, re, sys, math, itertools
from fractions import Fraction
HERE=os.path.dirname(os.path.abspath(__file__)); TOP=os.path.dirname(HERE)
sys.path.insert(0,TOP); import datautil
ALG_DIR='https://github.com/alonamit1729/affinemess-website/tree/main/tools/fixed-distances/d7/algebraic'
ALG_NOTE='https://affinemess.com/tools/fixed-distances/d7/algebraic/note/algebraic-certificates.pdf'
NUM='found by Newton’s method on a random distance pattern; '
NS=range(6,14); SHOW_RIGID=2000; SHOW_FAM=300
URL='https://affinemess.com/tools/fixed-distances/data/catalogs/d7/n{n}.txt.gz'
S3=math.sqrt(3)
def _frac(p,q):
    g=math.gcd(p,q); p//=g; q//=g
    return str(p) if q==1 else f'{p}/{q}'
def _tri_exact(a,b):
    x=_frac(2*a+b,2); y='0' if b==0 else (('√3/2' if b==1 else '−√3/2' if b==-1 else ('%s√3/2'%b if b%2 else ('√3' if b==2 else '−√3' if b==-2 else '%d√3'%(b//2)))))
    return x.replace('-','−'),y.replace('-','−')
def _trig(f,k,M):
    g=math.gcd(k,M); k//=g; m=M//g
    if k==0: return '1' if f=='cos' else '0'
    return f'{f}(2π/{m})' if k==1 else f'{f}(2π·{k}/{m})'
def _cyc_exact(ks,M):
    if not ks: return ('0','0')
    return (' + '.join(_trig('cos',k,M) for k in ks),' + '.join(_trig('sin',k,M) for k in ks))
def parse(line):
    kind,src,*toks=line.split()
    if src=='tri':
        ab=[tuple(map(int,t.split(','))) for t in toks]
        return kind,src,[(a+b/2,b*S3/2) for a,b in ab],[_tri_exact(a,b) for a,b in ab]
    if src=='sq':
        ab=[tuple(map(int,t.split(','))) for t in toks]
        return kind,src,[(float(a),float(b)) for a,b in ab],[(str(a).replace('-','−'),str(b).replace('-','−')) for a,b in ab]
    if src.startswith('cyc'):
        M=int(src[3:]); K=[[] if t=='o' else list(map(int,t.split('+'))) for t in toks]
        P=[(sum(math.cos(2*math.pi*k/M) for k in ks),sum(math.sin(2*math.pi*k/M) for k in ks)) for ks in K]
        return kind,src,P,[_cyc_exact(ks,M) for ks in K],K
    if src=='cls':
        E=[tuple(t.split(',')) for t in toks]; f=lambda e: eval(re.sub(r'√(\d+)',r'math.sqrt(\1)',e.replace('−','-').replace('·','*')),{'math':math})
        return kind,src,[(f(x),f(y)) for x,y in E],E
    return kind,src,[tuple(map(float,t.split(','))) for t in toks],None
def label(rec):
    kind,src=rec[0],rec[1]
    if src=='tri': return 'piece of the triangular lattice'
    if src=='sq': return 'piece of the square lattice'
    if src.startswith('cyc'):
        M=int(src[3:]); K=rec[4]; mx=max(len(k) for k in K)
        if mx<=1:
            vs=sorted(k[0] for k in K if k); c=any(not k for k in K)
            return f'vertices {", ".join(map(str,vs))} of a regular {M}-gon'+(' and its centre' if c else '')
        return f'sums of at most {["","one","two","three"][mx]} {M}th roots of unity'
    if src=='cls':
        t='three-fold symmetric set over Q(√33)' if any('√33' in x+y for x,y in rec[3]) else 'three-fold symmetric set over Q(√6)'
        return t if len(rec[2])==12 else t.replace('three-fold','twelve-point three-fold')+', minus a point'
    if src=='num': return NUM+'certified rigid (Newton–Kantorovich)'      # algebraic() replaces it where there is an exact proof
    if src.startswith('fam:'):
        s=src[4:]
        where='the triangular lattice' if s=='tri' else 'the square lattice' if s=='sq' else f'the sums of {s[3:]}th roots of unity'
        return f'family through a configuration in {where} (shown at a generic point)'
    return ''
FRAME={'tri':'triangular lattice, unit spacing','sq':'square lattice, unit spacing','cls':'centre of symmetry at the origin','num':'first point at the origin, second at (1, 0)'}
def mkitem(rec):
    import build_data as B
    kind,src,P=rec[0],rec[1],rec[2]
    dim=0 if kind in 'RS' else int(kind[1:])
    draw,gh=B.norm_draw(P,()); vals=B.dvals(P); m=vals[0]
    assert len(vals)==7,(src,P)
    fr=FRAME.get(src) or (f'z = e^(2πi/{src[3:]}): unit circle, centre at the origin' if src.startswith('cyc') else 'generic point of the family, shortest distance about 1')
    it={'label':label(rec),'kind':'rigid' if dim==0 else 'family','dim':dim,'n':len(P),'d':7,
            'ratios':[round(v/m,4) for v in vals],'draw':draw,'ghost':gh,'cls':B.classes(P),'frame':fr,
            'coords':[[('%.10g'%x) if abs(x)>5e-11 else '0',('%.10g'%y) if abs(y)>5e-11 else '0'] for x,y in P],
            'exact':[list(e) for e in rec[3]] if rec[3] else None,'note':''}
    if kind=='S': it['second']=1          # isolated, not infinitesimally rigid (add7.py): the card says so, and the filter finds it
    return it
def _generator(name,b):
    """the certificate's generator (d7/algebraic) in LaTeX, with the card's point letters"""
    L='ABCDEF'
    m=re.fullmatch(r'1/\((.*)\)',name)
    if m: return '1/'+_generator(m.group(1),b)
    m=re.fullmatch(r'\|P(\d) P(\d)\|\^2',name)
    if m: return '|%s%s|^2'%(L[int(m.group(1))],L[int(m.group(2))])
    if name=='w': return 'y_%s^2'%L[b]
    m=re.fullmatch(r'x(\d)',name)
    if m: return 'x_'+L[int(m.group(1))]
    m=re.fullmatch(r'u(\d)',name)
    if m: return '(y_%s/y_%s)'%(L[int(m.group(1))],L[b])
    m=re.fullmatch(r'16\*x(\d)-17',name)
    if m: return '16x_%s-17'%L[int(m.group(1))]
    raise ValueError(name)
def _isolate(poly,a,b):
    """a short decimal interval around (a, b) that still holds exactly one real root of poly (constant term first)"""
    if a==b: return [str(a),str(b)]
    import flint
    P=flint.fmpz_poly(poly); val=lambda t: sum(c*t**i for i,c in enumerate(poly))
    roots=[z.real for z,_ in P.complex_roots() if z.imag.contains(0)]
    for k in range(6,40):
        q=10**k; lo=Fraction(math.floor(a*q),q); hi=Fraction(math.floor(b*q)+1,q)
        inside=sum(1 for r in roots if r.overlaps(flint.arb(flint.fmpq(lo.numerator,lo.denominator)).union(flint.arb(flint.fmpq(hi.numerator,hi.denominator)))))
        if inside==1 and val(lo)*val(hi)<0: return [str(lo),str(hi)]
    raise ValueError(poly)
def algebraic(cat):
    """cards of (6,7) with an exact algebraic proof (d7/algebraic/certificates.jsonl.gz): label, degrees, minimal polynomial.
    alg = {k: degree of the field of squared-distance ratios, l: degree of the coordinate field, t: the generator in LaTeX,
    poly: its minimal polynomial, leading coefficient first, iso: isolating interval}"""
    done=0
    for line in gzip.open(os.path.join(HERE,'algebraic','certificates.jsonl.gz'),'rt'):
        C=json.loads(line); it=cat['items'][C['card']-1]
        assert it['coords']==C['coords'] and it['cls']==C['classes'], ('certificate is for another set',C['card'])
        P=C['poly']; s=1 if P[-1]>0 else -1; a,b=map(Fraction,C['interval'])
        it['label']=NUM+'proved rigid algebraically'
        it['alg']={'k':C['degree_K'],'l':C['degree_L'],'t':_generator(C['generator'],C['b']),'poly':[s*c for c in reversed(P)],'iso':_isolate(P,a,b)}
        done+=1
    assert done==sum(it['label'].startswith(NUM) for it in cat['items']), 'a card found by Newton’s method has no algebraic certificate (d7/algebraic/find.py)'
    cat['note']+=(f' The {done:,} sets shown that were found by Newton’s method each have an [exact algebraic proof]({ALG_NOTE}) that the set exists, has seven distances and is rigid; '
        f'[the certificates and a program that checks them]({ALG_DIR}) are public. Their cards give two degrees over the rational numbers: of the shape (the number field generated by the ratios '
        'of the squared distances) and of the coordinates (the field generated by the coordinates when two points are at (0, 0) and (1, 0)). No similar copy has coordinates in a field of lower degree.')
def pick(L,k):
    if len(L)<=k: return L
    step=len(L)/k; return [L[int(i*step)] for i in range(k)]
def note_for(n,s):
    R=s['rigid']; F=s['fam']; srcs=s['rigid_by_source']; num=srcs.get('num',0)
    famtxt=', '.join(f'{v:,} {["","one","two","three"][int(k)]}-parameter famil{"y" if v==1 else "ies"}' for k,v in F.items())
    parts=[f'{R:,} rigid configurations']+([x for x in famtxt.split(', ')] if F else [])
    t=(f'Exact counts unknown; these are lower bounds: '+(parts[0] if len(parts)==1 else ', '.join(parts[:-1])+' and '+parts[-1])+'. '
       f'The rigid sets are counted up to similarity; each has exactly seven distances and is certified isolated. '
       f'They come from an exhaustive search of the {n}-point subsets of several exact point sets: pieces of the triangular '
       f'lattice (diameter up to 12) and of the square lattice, regular polygons with their centres (up to 40 sides), and the '
       f'sums of at most two or three m-th roots of unity for many m (all {n}-point subsets with seven distances of the '
       f'twelvefold set R₁₂ + R₁₂, the 73 sums of two twelfth roots of unity, are included)')
    if num: t+=f'; {num:,} more were found by Newton’s method on random distance patterns, each certified by the Newton–Kantorovich theorem (an exact configuration lies within 10⁻⁴⁰ of the computed one)'+('; those shown here also have exact algebraic proofs' if n==6 else '')
    t+=('. Distances in the exact point sets are compared in exact arithmetic. A set counts as rigid when it is isolated up to similarity. The Jacobian of the '
        f'equal-distance equations has rank 2n − 4 = {2*n-4}, which proves this'+(f' (for {s["second_order"]} sets the rank is smaller, and the second-order terms prove it)' if s.get('second_order') else '')+'. Two sets are '
        'treated as the same when their distance ratios and the rows of their matrices of distance ranks agree, which can only '
        'lower the count. ')
    if F: t+='Families are counted one per pattern of equal pairs, with the dimension measured numerically at a generic point. '
    if n==6: t+=('Finiteness is not known to us, so higher-dimensional families cannot be excluded. '
                 'Estimate (not a bound): sampling 1,520 random distance patterns uniformly and solving each from 400 random starts '
                 'gives on average 3.5 rigid sets per labelled pattern, which scaled to all 408,741,333 labelled patterns suggests '
                 'about 2 million rigid six-point seven-distance sets in total, probably between 2 and 2.5 million; [the sampling script](https://github.com/alonamit1729/affinemess-website/blob/main/tools/fixed-distances/d7/est6.py). ')
    return t
PROOF13='https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/thirteen'
def exact13(c,cat):
    """(13,7) is classified (planar-distance-sets, seven-distances/thirteen): the 330 sets of the list are all of them."""
    assert c['dims']=={'0':{'lo':330,'hi':None}} and len(cat['items'])==330 and all(it['dim']==0 for it in cat['items'])
    c.update(dims={'0':{'lo':330,'hi':330}},status='exact',marks=['‡'],finite=True)
    c['note']=('Exactly 330 thirteen-point seven-distance sets: 321 pieces of the triangular lattice (320 with squared distances '
        'proportional to 1, 3, 4, 7, 9, 12, 13 and one with 1, 3, 4, 7, 9, 12, 16), the regular 15-gon minus two vertices in seven ways, '
        'the regular 14-gon minus a vertex, and the regular 13-gon with its centre, minus a vertex of the 13-gon. In particular every '
        f'thirteen-point seven-distance set is rigid. Proof (computer-assisted, [Amit–Claude, proof and programs]({PROOF13})): every such '
        'set contains seven points, not all on a line, with at most six distances (a diameter-graph argument); the 4667 candidate '
        'seven-point patterns were solved (4607 with finitely many realizations, 60 with one-parameter families), and every seven-point '
        'set was extended by six points in exact arithmetic, the families with the parameter kept symbolic.')
    cat.update(complete=True,title='The 330 thirteen-point seven-distance sets',
        note=f'All configurations shown are rigid. They are also in [one text file]({URL.format(n=13)}) with exact coordinates (gzipped, format described at its top).',
        sources=[f'A. Amit and Claude (Anthropic), [Thirteen points, seven distances]({PROOF13}): proof, programs and the list of the 330 sets (December 2026)'])
PROOF12='https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/twelve'
def exact12(c,cat):
    """(12,7) is classified (planar-distance-sets, seven-distances/twelve): the 957 sets of the list are all of them."""
    assert c['dims']=={'0':{'lo':957,'hi':None}} and len(cat['items'])==957 and all(it['dim']==0 for it in cat['items'])
    c.update(dims={'0':{'lo':957,'hi':957}},status='exact',marks=['‡'],finite=True)
    c['note']=('Exactly 957 twelve-point seven-distance sets: 917 pieces of the triangular lattice (894 of them with squared distances proportional to '
        '1, 3, 4, 7, 9, 12, 13), one piece of the square lattice, the regular 15-gon minus three vertices in 19 ways, the regular 14-gon minus two in seven, '
        'the regular 13-gon with its centre, minus two vertices of the 13-gon, in six, four subsets of the sums of two twelfth roots of unity, and three '
        'sets with three-fold symmetry whose squared distances involve √6 (two sets) or √33 (one). In particular every twelve-point seven-distance set is rigid. '
        f'Proof (computer-assisted, [Amit–Claude, proof and programs]({PROOF12})): apart from the regular 14-gon minus two opposite vertices and the '
        'regular 15-gon minus the vertices of an equilateral triangle, every such set contains seven points, not all on a line, with at most six distances '
        '(a diameter-graph argument, and a search over convex polygons with a SAT solver for the cases it leaves open); the 4667 candidate seven-point patterns were solved, and every '
        'seven-point set was extended by five points in exact arithmetic, the one-parameter families with the parameter kept symbolic.')
    cat.update(complete=True,title='The 957 twelve-point seven-distance sets',
        note=f'All configurations shown are rigid. They are also in [one text file]({URL.format(n=12)}) with exact coordinates (gzipped, format described at its top).',
        sources=[f'A. Amit and Claude (Anthropic), [Twelve points, seven distances]({PROOF12}): proof, programs and the list of the 957 sets (December 2026)'])
PROOF11='https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/eleven'
def exact11(c,cat):
    """(11,7) is classified (planar-distance-sets, seven-distances/eleven): the 2094 sets of the list are all of them."""
    assert c['dims']=={'0':{'lo':2094,'hi':None}} and len(cat['items'])==2094 and all(it['dim']==0 for it in cat['items'])
    c.update(dims={'0':{'lo':2094,'hi':2094}},status='exact',marks=['‡'],finite=True)
    c['note']=('Exactly 2,094 eleven-point seven-distance sets: 1,957 pieces of the triangular lattice (1,815 of them with squared distances proportional to '
        '1, 3, 4, 7, 9, 12, 13), three pieces of the square lattice, the regular 15-gon minus four vertices in 56 ways, the regular 14-gon minus three in 16, '
        'the regular 13-gon with its centre, minus three vertices of the 13-gon, in 14, two regular pentagons on one circle turned by 12° against each other, with the centre, '
        '29 subsets of the sums of two twelfth roots of unity, nine subsets of the sums of at most three 10th, 16th or 18th roots of unity, and nine sets whose squared distances '
        'involve √6 or √33: the three twelve-point sets of that kind, minus a point. In particular every eleven-point seven-distance set is rigid. '
        f'Proof (computer-assisted, [Amit–Claude, proof and programs]({PROOF11})): apart from eleven sets, every such set contains seven points, not all on a line, with at most '
        'six distances (a diameter-graph argument); the 4667 candidate seven-point patterns were solved, and every seven-point set was extended by four points in exact arithmetic, '
        'the one-parameter families with the parameter kept symbolic. The eleven exceptions come from the cases that the argument leaves open, with nine, ten or eleven points on '
        'diameters; these were settled by a search over convex polygons with a SAT solver and exact solutions of the patterns it left.')
    cat.update(complete=True,title='The 2,094 eleven-point seven-distance sets',
        note=f'All configurations shown are rigid. They are also in [one text file]({URL.format(n=11)}) with exact coordinates (gzipped, format described at its top).',
        sources=[f'A. Amit and Claude (Anthropic), [Eleven points, seven distances]({PROOF11}): proof, programs and the list of the 2,094 sets (December 2026)'])
PROOF6='https://github.com/alonamit1729/planar-distance-sets/tree/main/seven-distances/six-points'
RELEASE6='https://github.com/alonamit1729/planar-distance-sets/releases/tag/g7-six-points-v1'
FAMS6='https://github.com/alonamit1729/planar-distance-sets/blob/main/seven-distances/six-points/families6_7.txt.gz'
COLLINEAR6=['001231034522460','001122340433526','001121032304546','001123231324560','001122340435536','001234135212460',
            '001123241423560','001231034552460']   # families through a collinear set that are in the list n6.txt.gz but were not shown
DIM2_6={   # shown cards found as one-parameter symmetric families that lie on a two-parameter family: a generic point of it
 '000121200345563':[[0,0],[1.2998300732,0],[-0.6135852485,1.1458932594],[0.3817362323,1.2425118382],[1.9134153217,-1.1458932594],[0.9180938408,-1.2425118382]],
 '001231032425526':[[0,0],[1,0],[-0.9852411448,-0.1711720961],[1.9852411448,-0.1711720961],[-0.2795935946,-1.3117376713],[1.2795935946,-1.3117376713]],
 '001234256365004':[[0,0],[2.173374826,0],[1.3095978408,1.734506163],[0.6131217872,2.4520861982],[2.5307267528,1.4291740171],[0.952245914,0.305332146]],
 '001121345435066':[[0,0],[1.820033771,0],[-0.04398575014,1.81950218],[1.053646416,2.382222951],[2.356063108,1.110911152],[1.415272641,1.449899791]]}
def _found_among(label):
    m=re.match(r'(\d+-fold rotational symmetry|mirror symmetry): (.*?)(, with .*)?$',label)
    return (f'two-parameter family through sets with {m.group(1)} ('+re.sub(r' \(.*?\)','',m.group(2))+'); shown at a generic point' if m else label)
REPOINT_6={   # shown family cards whose drawn point gave no animation: another point of the same family, close to the old one
 '001231405504361':[[0.0,0.0],[2.764037043,0.0],[1.382018522,-0.6441390335],[1.382018522,0.6441390335],[2.230869427,-1.172771364],[0.5331676162,1.172771364]],
 '001231032456651':[[0.0,0.0],[1.0,0.0],[-0.409843734,1.395234598],[1.409843734,1.395234598],[-0.6556312406,-0.7550812382],[1.655631241,-0.7550812382]],
 '001120121344556':[[0.0,0.0],[1.981914944,0.0],[1.372069167,-1.045144656],[1.372069167,1.045144656],[0.3792786222,0.9252825118],[0.3792786222,-0.9252825118]],
 '001123341435602':[[0.0,0.0],[1.568241645,0.0],[-0.9080666813,-1.278591709],[2.095825508,-1.836958118],[2.115220803,-0.8371462241],[1.516790584,-2.652260857]],
 '001121032455456':[[0.0,0.0],[2.171544457,0.0],[1.585772229,1.483553763],[0.5857722285,1.483553763],[1.085772229,3.419200673],[-0.412592252,1.540723371]]}
def exact6(c,cat):
    """(6,7) is classified (planar-distance-sets, seven-distances/six-points): 1,653,788 rigid sets, 9,093 family patterns.
    Corrects the dimension of the shown families that carry only curves, and adds cards for every family through a collinear set."""
    sys.path.insert(0,HERE); from fix6 import pattern, ONLY_CURVES
    for i,it in enumerate(cat['items']):
        k=pattern([tuple(map(float,p)) for p in it['coords']]) if it['dim'] else None
        if it['dim']==2 and k in ONLY_CURVES: it['dim']=1
        if it['dim']==1 and k in DIM2_6:
            new=mkitem(('F2','fam',[tuple(p) for p in DIM2_6[k]],None)); assert pattern([tuple(p) for p in DIM2_6[k]])==k
            new.update(label=_found_among(it['label']),frame='shortest distance 1, first point at the origin, second on the positive x-axis'); cat['items'][i]=new
        elif it['dim'] and k in REPOINT_6:
            new=mkitem((f"F{it['dim']}",'fam',[tuple(p) for p in REPOINT_6[k]],None)); assert pattern([tuple(p) for p in REPOINT_6[k]])==k
            new.update(label=it['label'],frame='shortest distance 1, first point at the origin, second on the positive x-axis'); cat['items'][i]=new
    shown={pattern([tuple(map(float,p)) for p in it['coords']]) for it in cat['items'] if it['dim']>0}
    for l in gzip.open(os.path.join(TOP,'data','catalogs','d7','n6.txt.gz'),'rt'):
        if not l.startswith('F'): continue
        rec=parse(l); k=pattern(rec[2])
        if k in COLLINEAR6 and k not in shown: cat['items'].append(mkitem(rec)); shown.add(k)
    assert all(k in shown for k in COLLINEAR6)
    a,b=0.8,2.9; P=[(math.cos(t),math.sin(t)) for t in (0,a,2*a,b,b+a,b+2*a)]
    assert pattern(P)=='001234235612040'
    it=mkitem(('F2','circle',P,None)); it['label']='two congruent isosceles triangles on one circle, one a rotation of the other'
    it['frame']='unit circle, centre at the origin'; cat['items'].append(it)
    R,F1,F2=1653788,8933,160
    c.update(dims={'0':{'lo':R,'hi':R},'1':{'lo':F1,'hi':F1},'2':{'lo':F2,'hi':F2}},status='exact',marks=['‡'],finite=None)
    c['note']=(f'Exactly {R:,} rigid six-point seven-distance sets, up to similarity, and {F1+F2:,} patterns of equal distances that carry '
        f'continuous families: {F1:,} with one-parameter families only and {F2} with two-parameter families (for example two congruent isosceles '
        'triangles on one circle, one a rotation of the other). No other pattern has a real configuration. No collinear set is rigid: '
        'placed on a large circle at the same arc lengths, a collinear set keeps its pattern, so it lies on a family. '
        f'Proof (computer-assisted, [Amit–Claude, method, programs and data]({PROOF6})): a pattern splits the 15 pairs of points into seven classes, '
        'and all 579,529 patterns up to relabelling the points were solved exactly as equations in the squared distances (the points lie in a plane: '
        'every 3 × 3 minor of the Gram matrix vanishes), keeping the solutions with seven distinct non-zero values and a positive semidefinite Gram matrix. '
        'The positive-dimensional solution sets were split into components and each was tested for real configurations; the singular points of every '
        'curve and surface were checked, and none is an isolated real configuration, so no rigid set hides on a family. '
        'A second computation, adding one point in exact arithmetic to the five-point sets with at most four distances, agrees set for set where the two overlap.')
    nr=sum(1 for it in cat['items'] if it['dim']==0); nf=len(cat['items'])-nr
    alg=cat['note'][cat['note'].index(' The 1,252'):]
    cat.update(complete=False,title='6 points, 7 distances: a selection',
        note=(f'Shown: {nr:,} of the {R:,} rigid sets and {nf} of the {F1+F2:,} family patterns, with every family through a collinear set. '
              f'The complete lists are in the research repository: [all {R:,} rigid sets]({RELEASE6}) (rigid6_7.txt.gz, 78 MB: pattern and squared distances), '
              f'and [one configuration for each of the {F1+F2:,} family patterns]({FAMS6}). [The {98615:,} rigid sets and {5488:,} families found before the '
              f'classification]({URL.format(n=6)}) have coordinates, exact where the set is exact (gzipped text, format described at its top).')+alg,
        sources=[f'A. Amit and Claude (Anthropic), [Six points, seven distances]({PROOF6}): method, programs and the complete lists (December 2026)'])
def apply(cells,cats,ns=NS):
    summ=json.load(open(os.path.join(HERE,'summary.json')))
    for n in ns:
        key=f'{n},7'; s=summ[str(n)]; c=cells[key]; cat=cats[key]
        assert not cat.get('remote'), 'apply() needs the full catalog (run before build_html slims it)'
        dims={'0':{'lo':s['rigid'],'hi':None}}
        for k,v in s['fam'].items(): dims[k]={'lo':v,'hi':None}
        old=cat['items'][:cat['d7old']] if 'd7old' in cat else list(cat['items'])   # the earlier catalog keeps its card numbers
        nold_r=sum(1 for it in old if it['dim']==0); nold_f=len(old)-nold_r
        lines=[l for l in gzip.open(os.path.join(TOP,'data','catalogs','d7',f'n{n}.txt.gz'),'rt') if not l.startswith('#')]
        newR=[l for l in lines if l.startswith('R ') and ' table ' not in l]
        newF=[l for l in lines if l.startswith('F') and ' table ' not in l]
        items=list(old)
        kR=len(newR) if len(newR)+nold_r<=SHOW_RIGID*5//4 else max(0,SHOW_RIGID-nold_r)
        for l in pick(newF,max(0,SHOW_FAM-nold_f))+pick(newR,kR):
            items.append(mkitem(parse(l)))
        items+=[mkitem(parse(l)) for l in lines if l.startswith('S ')]                # isolated, not infinitesimally rigid (add7.py): all of them, last
        cat['d7old']=len(old)
        c['dims']=dims; c['note']=note_for(n,s); c['status']='bounds'
        cat['items']=items
        nf=sum(s['fam'].values())
        cat['note']=(f'Shown: {sum(1 for it in items if it["dim"]==0):,} of the {s["rigid"]:,} rigid sets'+(f' and {sum(1 for it in items if it["dim"]>0):,} of the {nf:,} families' if nf else '')+
                     f'; all of them, with exact coordinates where the set is exact, are in [the complete list]({URL.format(n=n)}) (gzipped text, format described at its top).')
    if 6 in ns: algebraic(cats['6,7']); exact6(cells['6,7'],cats['6,7']); import redraw; redraw.apply(cats,['6,7'])
    if 11 in ns: exact11(cells['11,7'],cats['11,7'])
    if 12 in ns: exact12(cells['12,7'],cats['12,7'])
    if 13 in ns: exact13(cells['13,7'],cats['13,7'])
def main():
    fn=os.path.join(TOP,'data','applet_data.json'); D=datautil.load(fn)
    ns=[int(a) for a in sys.argv[1:]] or NS
    for n in ns: D['cats'][f'{n},7'].pop('remote',None); D['cats'][f'{n},7'].pop('remoteCount',None)
    apply(D['cells'],D['cats'],ns)
    json.dump(D,open(fn,'w'),ensure_ascii=False,separators=(',',':'))
    for n in ns: print(n,D['cells'][f'{n},7']['dims'],len(D['cats'][f'{n},7']['items']))
if __name__=='__main__': main()
