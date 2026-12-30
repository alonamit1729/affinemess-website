"""The annotations at the top of every entry of the table: the list, the proof (or how the sets were found), data and code.
build_html.py calls build(data) and puts the result in the page, which also makes the table's tooltips and the note of the
JSON export from it. This file is the only place to edit them; the `note` and `sources` strings that the older scripts
leave in applet_data.json are not shown for the entries described here.

Counts are never typed here: the rows of counts come from the cell's `dims` and from the cards on the page, and build()
stops if the breakdown of a list does not add up to its number of rigid sets, or if an entry has no annotation.
Text may use **bold**, [phrase](url) and $TeX$ (only what detex() in the template can turn into plain text)."""
import json, os
HERE=os.path.dirname(os.path.abspath(__file__)); ROOT=os.path.join(HERE,'..','..')
SITE='https://affinemess.com/tools/fixed-distances/'
PDS='https://github.com/alonamit1729/planar-distance-sets/'
HEX='https://hexagonmath.org/2610.00534'
SEVEN='A. Amit and Claude (Anthropic), Hexagon 2610.00534, 2026.'
SMALLER=PDS+'blob/main/eight-distances/ranks/smaller-sets.pdf'
EIGHT=PDS+'blob/main/eight-distances/paper/eight-distances.pdf'

def link(t,u,d): return {'t':t,'u':u,'d':d}
def group(name,*items): return {'group':name,'items':list(items)}
def size(rel):
    b=os.path.getsize(os.path.join(HERE,rel)); return f'{b/1e6:.1f} MB' if b>=95000 else f'{b/1000:.0f} KB'
def methods(sec,what='describes the computation and names the programs'):
    return link('How the table was computed',SITE+'report/table-methods.pdf',f'Section {sec} {what} (PDF).')
# Every entry links the programs behind it directly, and not only through the PDF: one item per program, with a line on what it does.
CODE='https://github.com/alonamit1729/affinemess-website/'
def code(t,rel,d,repo=CODE,base='tools/fixed-distances/'):
    """link to a file or folder on GitHub; for this repository the build stops if it is not there"""
    p=os.path.join(ROOT,base,rel); assert repo!=CODE or os.path.exists(p),('no such program',rel)
    return link(t,(repo+('tree' if (os.path.isdir(p) if repo==CODE else '.' not in rel) else 'blob')+'/main/'+base+rel).rstrip('/'),d)
def colab(item,rel):
    """adds an "Open in Colab" badge to the item of a program that has a notebook; rel is the notebook, in this folder"""
    assert os.path.exists(os.path.join(HERE,rel)),('no such notebook',rel)
    return {**item,'nb':'https://colab.research.google.com/github/alonamit1729/affinemess-website/blob/main/tools/fixed-distances/'+rel}
def pds(t,rel,d): return code(t,rel,d,PDS,'')
ALLCODE=code('All the programs of the table','','The folder on GitHub. Its README says how they fit together.')
P={
 'ES':link('On Euclidean sets having only two distances between points I–II','https://doi.org/10.1016/s1385-7258(66)50054-3','S. J. Einhorn and I. J. Schoenberg, Indag. Math. 28, 1966.'),
 'S04':link('Classification of three-distance sets in two dimensional Euclidean space','https://doi.org/10.1016/j.ejc.2003.12.009','M. Shinohara, European J. Combin. 25, 2004.'),
 'S08':link('Uniqueness of maximum planar five-distance sets','https://doi.org/10.1016/j.disc.2007.08.028','M. Shinohara, Discrete Math. 308, 2008.'),
 'EF':link('Maximum planar sets that determine k distances','https://doi.org/10.1016/0012-365x(95)00153-n','P. Erdős and P. Fishburn, Discrete Math. 160, 1996.'),
 'LW':link('Classification of seven-point four-distance sets in the plane','https://doi.org/10.1134/s000143461303019x','W. Lan and X. Wei, Math. Notes 93, 2013.'),
 'W11':link('Classification of eleven-point five-distance sets in the plane','@Classification of eleven-point five-distance sets in the plane','X. Wei, Ars Combin. 102, 2011.'),
 'W12':link('A proof of Erdős–Fishburn’s conjecture for g(6) = 13','https://doi.org/10.37236/2917','X. Wei, Electron. J. Combin. 19(4), 2012.'),
 'SO':link('Constructions of maximum few-distance sets in Euclidean spaces','https://doi.org/10.37236/8565','F. Szöllősi and P. R. J. Östergård, Electron. J. Combin. 27(1), 2020.'),
 'AA':link('The maximum cardinality of a planar seven-distance set',HEX+'v1','A. Amit and GPT-6 Astra, Hexagon 2610.00534v1, October 2026.'),
}
def seven(where): return link('The largest planar seven-distance sets',HEX,SEVEN[:-1]+f': {where}.')
NOTEBOOK=link('Step-by-step notebook of the proof','https://affinemess.com/16-7-proof.html','It also [runs in the browser](https://alonamit1729.github.io/live-notebooks/16-7-proof.html).')
WALK=link('Walkthrough of the check',SITE+'g7count/reproducing.html','The commands and the output to expect.')

COMPLETE='The list is complete. Sets are counted up to similarity.'
BOUND='The list is not known to be complete. These are lower bounds, and sets are counted up to similarity.'
def family(both=''): return '**A family** is a set that can move while the same pairs of points stay at equal distance. A family is counted once for each pattern of equal distances. Its card shows the set moving, and the distances and coordinates printed there are for its starting position.'+both
FAMILY=family()
RIGID=lambda n,d: f'**No set moves in a family:** every {n}-point set with {d} distances is rigid.'
def cell(facts=(),parts=None,lead=COMPLETE,more=None,proof=None,data=None,**kw):
    L={'lead':lead}
    if parts: L['parts']=[[f'{a:,}',t] for a,t in parts]; L['_sum']=sum(a for a,_ in parts)
    if facts: L['facts']=list(facts)
    if more: L['more']=[{'title':t,'text':x} for t,x in more]
    a={'list':L}
    if proof:
        h,l,s=proof[:3]; a['proof']={'heading':h,'lead':l,'steps':list(s)}
        if len(proof)>3: a['proof']['more']=[{'title':t,'text':x} for t,x in proof[3]]
    if data: a['data']=data
    a.update(kw); return a
PAPERS={'dataHeading':'Papers and code'}
A={}

# ---- three points
A['3,1']=cell(['**The set** is the equilateral triangle.'])
A['3,2']=cell(['**The family** is the isosceles triangles. The parameter is the apex angle.'])
A['3,3']=cell(['**The family** is the scalene triangles.'])

def small(n,d,*items):
    return [colab(code('Program that solves the patterns','certify_nd.py',f'certify_nd.py, run with {n} and {d}. It lists the patterns and solves each one with msolve and Singular.'),'certify_nd.ipynb'),
            code('Its results',f'data/cert{n}{d}.json','One record for each pattern (JSON).'),*items,ALLCODE]
def four(d): return [group('Method',methods(3)),group('Code',*small(4,d))]

# ---- four points
A['4,2']=cell(parts=[(1,'square'),(1,'rhombus made of two equilateral triangles'),(1,'equilateral triangle with its centre'),(1,'regular pentagon minus a vertex'),
   (1,'kite: an equilateral triangle and a point at 30° on the circle about a vertex'),(1,'dart: the same with the point at 150°')],
 proof=('The proof','Published, and checked again here.',['**Published.** Einhorn and Schoenberg (1966).',
   '**Checked by computer.** Up to relabelling the points, the 6 pairs of points can be split into 2 classes of equal distance in 5 ways. Solved exactly, they give these 6 sets.']),
 data=[group('Papers',P['ES']),group('The check',methods(3)),group('Code',*small(4,2))],**PAPERS)
A['4,3']=cell([FAMILY,'**Where families meet:** at the 6 sets of 4 points with 2 distances.'],
 proof=('The proof','Computer-assisted.',['**List the patterns.** The 6 pairs of points are split into 3 classes of equal distance. Up to relabelling the points there are 9 patterns, and all can be realized.',
   '**Solve each one exactly.** Each of the 9 gives one family with 1 parameter.',
   '**No rigid sets.** 4 points have 4 degrees of freedom up to similarity, and 3 distances among 6 pairs impose 3 equations. So every solution lies in a family of dimension at least 1.']),data=four(3))
A['4,4']=cell([FAMILY],proof=('The proof','Computer-assisted.',['**List the patterns.** The 6 pairs of points are split into 4 classes of equal distance. Up to relabelling the points there are 7 patterns.',
   '**Solve each one exactly.** All 7 can be realized, and each gives a family of dimension exactly 2.']),data=four(4))
A['4,5']=cell(['**The families.** Exactly two of the 6 distances are equal. The two equal segments either share an endpoint or have none in common.'],
 proof=('The proof','Computer-assisted.',['**Solve both patterns exactly.** Each gives a family of dimension exactly 3.']),data=four(5))
A['4,6']=cell(['**The family** is all the sets of 4 points with no two distances equal.'])

# ---- five points
A['5,2']=cell(['**The set** is the regular pentagon.'],
 proof=('The proof','Published, and checked again here.',['**Published.** Einhorn and Schoenberg (1966).',
   '**Checked by computer.** All 17 ways to split the 10 pairs of points into 2 classes, up to relabelling, were solved exactly. Only the pentagon comes out.']),
 data=[group('Papers',P['ES']),group('The check',methods(3)),group('Code',*small(5,2))],**PAPERS)
A['5,3']=cell(['**On the cards:** the sets are grouped by the figure of Shinohara’s paper (figures 501 to 534) that they come from.'],
 more=[('A correction to the published table','Each of the 34 sets was matched to a figure by its two distance ratios $(α,β)$. All 34 correspond. For figure 524 the table in the paper gives $β=2\\sin 4π/9$, while the construction in its text gives $2\\sin 7π/18$, which is the value here.')],
 proof=('The proof','Published, and checked again here.',['**Published.** Shinohara (2004), Theorem 1.',
   '**Checked by exact computation.** All 124 ways to split the 10 pairs of points into 3 classes, up to relabelling, were solved exactly. They give 34 sets up to similarity.',
   '**Checked numerically, twice.** Adding a point to the families of 4 points, and running through all the splittings, give the same 34.']),
 data=[group('Papers',P['S04']),group('The check',methods(3)),group('Code',*small(5,3),)],**PAPERS)
def fivecode(d):
    r=lambda t,*names: t+', '.join(f'[{x}]({CODE}blob/main/tools/fixed-distances/{x})' for x in names)
    if d==4: items=[colab(code('Program that solves the patterns','certify54.py','certify54.py. It lists the 371 patterns and solves each one with msolve and Singular.'),'certify54.ipynb'),
        code('Its results','data/cert54.json','One record for each pattern (JSON).'),
        code('Count up to similarity','dedup54.py','dedup54.py groups the solutions by interval arithmetic and counts the real roots again by Sturm sequences.'),
        code('Search for hidden rigid sets','isolated54.py','isolated54.py. It checks the singular points of the curves.')]
    else: items=[code('Program that solves the patterns','certify5d.py',f'certify5d.py, run with {d}. It lists the patterns and solves each one with msolve and Singular.'),
        code('Its results',f'data/cert5{d}.json','One record for each pattern (JSON).'),
        code('Search for hidden rigid sets','hidden.py','hidden.py finds the points where the rank drops, and '+r('','hidden_final.py')+' checks them.')]
    if d in (5,6): items.append(code('The patterns that needed another method' if d==5 else 'The pattern that needed another method','certify_stubborn.py','certify_stubborn.py certifies the rank of the Jacobian.'+(' '+r('','nodetest.py')+' checks the 20 candidates.' if d==5 else '')))
    if d in (4,5): items.append(code('How the families fit together','strat.py','strat.py cuts each curve into its stretches, and '+r('','strat_analyze.py')+' builds the graph.'))
    return [group('Method',methods(3)),group('Code',*items,ALLCODE)]
def five(d,pats,real,extra,more=None):
    s=[f'**List the patterns.** Up to relabelling the points, the 10 pairs of points can be split into {d} classes of equal distance in {pats} ways.',
       '**Solve each one exactly.** Where a pattern has finitely many solutions, msolve isolates the real ones. Where it has infinitely many, Singular’s minimal primes split them into components, and each component was tested for real sets of points. '+(f'All {pats} patterns can be realized.' if real==pats else f'{real} patterns can be realized.')]+extra
    return ('The proof',f'Computer-assisted, in {len(s)} steps.',s)+((more,) if more else ())
ENDS='The 1-parameter families are curves. Three things divide a curve into stretches: rigid sets with fewer distances (two distances become equal there), states where two points merge, and infinity (one distance becomes negligible). '
A['5,4']=cell([FAMILY,'**5 equally spaced points on a line are not rigid.** They lie on a 1-parameter family of lattice pieces: $0$, $-u$, $v$, $u+v$, $-u-v$, where the angle between $u$ and $v$ is free.',
   '**On the cards:** rigid sets come first, then the families. “Distance classes of sizes 4·3·2·1” means that one distance occurs 4 times, another 3 times, and so on.' ],
 more=[('How the families fit together',ENDS+'The stretches form a graph on 35 rigid sets: the 34 sets with 3 distances and the regular pentagon. 108 stretches join rigid sets, 77 more end where points merge, and 12 go to infinity. The graph is connected, with first Betti number 74, and every rigid set with fewer distances is the limit of some family. The cards show it from both sides: a family card shows the rigid sets it passes, and a rigid card its adjacent families. The 468 rigid sets with 4 distances are isolated.')],
 proof=five(4,371,237,['**Count up to similarity.** Solutions that differ by a relabelling and a rescaling are grouped, using interval arithmetic on certified boxes. Sturm sequences confirm the numbers of real solutions.']),
 data=fivecode(4))
HID='**Look for rigid sets hidden on families.** The dimension count cannot see a real solution that is isolated among the real ones. '
def nodim(d): return f'**No rigid sets, by dimension.** 5 points have 6 degrees of freedom up to similarity, and {d} distances among 10 pairs impose {10-d} equations. So every family of solutions has dimension at least {d-4}.'
def bound(txt): return ('What the cards say about fewer distances',f'Each card lists the kinds of sets with fewer distances that its family approaches. They come from adding one more equality between distances to the equations. {txt}')
A['5,5']=cell([family(' 3 patterns have a family of each dimension and count in both rows.')],
 more=[('How the families fit together',ENDS+'The stretches form a graph: 5,269 of them join rigid sets, 1,901 more end where points merge, and 105 go to infinity. The rigid sets are 468 with 4 distances, 34 with 3 and 1 with 2. Another 24 vertices of the graph lie inside 1-parameter families with 4 distances. The graph is connected, with first Betti number 4,743, and every rigid set with fewer distances is the limit of some family. The cards show it from both sides: a family card shows the rigid sets it passes, and a rigid card its adjacent families.'),
  bound('Here this was done by exact decomposition into components, and the kind of each was read off a certified real point.')],
 proof=five(5,443,407,[nodim(5),HID+'For 384 patterns the Jacobian of the equations has full rank everywhere, so there is none. For the other 59, every real point where the rank drops was checked, and none is isolated.'],
  [('The patterns that needed another method','For 20 patterns the splitting into components did not finish. Instead, the solutions were shown to have dimension exactly 1, and a real solution was certified on a random slice. The Jacobian has full rank there, by interval arithmetic, so it lies on a real 1-parameter family. For 4 of these patterns (380, 381, 426 and 427) there were 20 candidates for hidden rigid sets. At each, a smooth surface contains the curve, and the Hessian of a further equation on that surface is indefinite. By the Morse lemma two real branches cross there, so the point is not isolated.')]),
 data=fivecode(5))
SLICE='For some families this was done exactly. Where the computation did not finish, random slices through the boundary were used. Every kind listed there is certified, but one may be missing.'
A['5,6']=cell([family(' 1 pattern has a family of each dimension and counts in both rows.')],more=[bound(SLICE)],
 proof=five(6,249,244,[nodim(6),HID+'For 216 patterns the Jacobian of the equations has full rank everywhere, so there is none. For the other 33, every real point where the rank drops was checked, and none is isolated.'],
  [('The pattern that needed another method','For 1 pattern the splitting into components did not finish. Instead, the solutions were shown to have dimension exactly 2, and a real solution was certified on a random slice. The Jacobian has full rank there, by interval arithmetic, so it lies on a real 2-parameter family.')]),
 data=fivecode(6))
A['5,7']=cell([FAMILY],more=[bound(SLICE)],
 proof=five(7,76,76,[nodim(7),HID+'For 70 patterns the Jacobian of the equations has full rank everywhere, so there is none. For the other 6, every real point where the rank drops was checked, and none is isolated.']),
 data=fivecode(7))

# ---- published cells, checked again
CHECK7=[code('Program that solves the patterns','reverify_published.py','reverify_published.py. It solves each pattern exactly with SymPy and compares the sets with the list here.'),
        code('Its results','data/reverify_published.json','The counts for each entry it checks (JSON).'),
        pds('The exact solver it uses','seven-distances/fewdist.py','fewdist.py, from the paper on 7 distances.'),
        pds('The lists of patterns','seven-distances/certificates','With a certificate for every pattern that was left out, and the program that checks them.')]
GRAM=[code('Program that lists the patterns','g7fin/gen/gen.py','gen.py. It adds one point at a time.'),
      code('The lists of patterns','g7fin/gen/levels','One file for each number of points, from 7 to 13.'),
      code('Program that solves them','g7count/gram_n.py','gram_n.py, run with the number of points. It uses msolve.')]
def solved(n): return code('The sets it finds','g7count/sets10_by_d.json' if n==10 else 'g7count/sets1113_by_d.json','Coordinates, by number of distances (JSON).' if n==10 else 'Coordinates for 11, 12 and 13 points, by number of distances (JSON).')
def checked(papers,published,check,sec=7,extra=(),n=None):
    return dict(proof=('The proof','Published, and checked again here.',['**Published.** '+published,'**Checked by computer.** '+check]),
                data=[group('Papers',*[P[p] for p in papers]),group('The check',methods(sec),*extra),group('Code',*(GRAM+[solved(n)] if n else CHECK7),ALLCODE)],**PAPERS)
def cand(n,d,k,m): return f'Only {k} patterns with {d} distances are possible for {n} points. Solved exactly, they give these {m} sets.'
A['6,3']=cell(parts=[(1,'regular hexagon'),(1,'regular heptagon minus a vertex'),(1,'regular hexagon with its centre, minus a vertex'),(1,'regular pentagon with its centre'),(1,'triangle of side 2 in the triangular lattice'),(4,'sets built from vertices of the regular 12-gon')],
 facts=['**Maximal sets:** 6 of the 9 are contained in no larger set with 3 distances. The other three are the first three above.'],
 **checked(['S04'],'Shinohara (2004), Theorem 2, lists the 6 maximal sets.',cand(6,3,7,9)+' Adding a point to the 34 sets of 5 points gives the same 9.'))
A['7,3']=cell(['**No larger set has 3 distances:** $g(3)=7$.'],parts=[(1,'regular heptagon'),(1,'regular hexagon with its centre')],
 **checked(['EF','S04'],'Erdős and Fishburn (1996) and Shinohara (2004).',cand(7,3,2,2)))
A['7,4']=cell(parts=[(20,'pieces of the triangular lattice'),(1,'piece of the square lattice'),(4,'regular nonagon minus two vertices'),(1,'regular octagon minus a vertex'),(1,'regular heptagon with its centre, minus a vertex'),
   (9,'subsets of the 9-point set of three concentric triangles'),(2,'subsets of a square with an equilateral triangle on each side'),(2,'subsets of a 10-point set with 5 distances'),(2,'sets given by their patterns of distances')],
 facts=['**Maximal sets:** 5 are contained in no larger set with 4 distances.'],
 **checked(['LW'],'Lan and Wei (2013), Theorem 8, with all 42 drawn in their Fig. 4. The list here was rebuilt from their descriptions.',cand(7,4,34,42)))
A['8,4']=cell(parts=[(1,'regular octagon'),(1,'regular heptagon with its centre'),(1,'square with the apexes of four outward equilateral triangles'),(1,'regular nonagon minus a vertex'),(8,'9-point pieces of the triangular lattice, minus a point'),(3,'three concentric triangles, minus a point')],
 facts=['**The last 12** are the sets with 4 distances left by deleting a point from one of the 4 sets of 9 points.'],
 **checked(['S08','EF'],'Shinohara (2008), Theorem 1.2.',cand(8,4,14,15)))
A['9,4']=cell(['**No larger set has 4 distances:** $g(4)=9$.','**The concentric triangles are special.** They are the only known largest set, for any number of distances, that is neither a regular polygon, with or without its centre, nor a piece of the lattice.'],
 parts=[(1,'regular nonagon'),(2,'pieces of the triangular lattice'),(1,'three equilateral triangles with a common centre and parallel sides')],
 **checked(['EF'],'Erdős and Fishburn (1996), Theorem 1.',cand(9,4,4,4)))
A['11,5']=cell(['**The lattice pieces** are all subsets of the unique set of 12 points with 5 distances.'],parts=[(3,'pieces of the triangular lattice'),(1,'regular 11-gon')],
 **checked(['W11','SO'],'Wei (2011), Theorem 13.','Of the 62 patterns with at most 6 distances that are possible for 11 points, 4 have exactly 5 distances. msolve finds exactly these 4 sets. A search in the lattice finds the same three pieces.',5,(WALK,),n=11))
A['12,5']=cell(['**The set** is a piece of the triangular lattice.','**No larger set has 5 distances:** $g(5)=12$.'],
 **checked(['EF','S08','SO'],'Erdős and Fishburn (1996) proved $g(5)=12$, and Shinohara (2008) proved that the set is unique.','Of the 15 patterns with at most 6 distances that are possible for 12 points, 1 has exactly 5 distances. msolve finds exactly this set.',5,(WALK,),n=12))
A['13,6']=cell(['**No larger set has 6 distances:** $g(6)=13$.'],
 **checked(['W12','SO'],'Wei (2012), confirmed by Szöllősi and Östergård (2020).','Only 3 patterns with at most 6 distances are possible for 13 points. msolve finds exactly these 3 sets.',5,(WALK,),n=13))

# ---- six to nine points, four to six distances
def midcode(n,d):
    res=f'cells/cert_{n}_{d}.json'; big=(n,d) in ((6,6),(7,6))   # over 1 MB, so not in the published tree (DATA.md)
    items=[code('Program that lists the patterns','g7fin/gen/gen.py','gen.py. It adds one point at a time.'),
           code('Program that solves them','cells/cellcert.py',f'cellcert.py, run with {n} and {d}. It uses msolve and Singular, sorts out the families and looks for hidden rigid sets.')]
    if not big: items.append(code('Its results',res,'One record for each pattern (JSON).'))
    if (n,d)==(6,6): items.append(code('The 19 curves with no real set','cells/settle66.py','settle66.py. It proves that there is none.'))
    return items+[code('Count up to similarity','cells/summary.py','summary.py. It decides which solutions are the same set.')]
def middle(n,d,pats,none,maximal,rigid,fams,extra=(),more=None):
    facts=[FAMILY,f'**Maximal sets:** {maximal:,} of the rigid sets are contained in no {n+1}-point set with {d} distances. The others are subsets of the sets in the entry for {n+1} points.']
    if rigid>600: facts.append(f'**On the cards:** families come first. The rigid sets are numbered 1 to {rigid:,}, and the '+(f'families {rigid+1:,} to {rigid+fams:,}.' if fams>1 else f'family is number {rigid+1:,}.'))
    else: facts.append('**On the cards:** rigid sets come first, then the '+('families.' if fams>1 else 'family.'))
    s=[f'**List the patterns.** A pattern says which pairs of points are at equal distance. Every {n}-point set with {d} distances has one of {pats:,} candidate patterns. The program that lists them follows the method of Szöllősi and Östergård and reproduces their counts.',
       f'**Solve each one exactly.** The unknowns are the squared distances. The points lie in a plane, so the Gram matrix has rank at most 2. msolve isolates the real solutions where there are finitely many. A solution is a set of points when its {d} values are distinct and non-zero and its Gram matrix is positive semidefinite.'+(f' {none:,} patterns have no such solution.' if none else ''),
       '**Sort out the families.** Where a pattern has infinitely many solutions, Singular’s minimal primes split them into components, and each component was tested for real sets of points.',
       '**Look for rigid sets hidden on families.** Such a set would be a singular point of a curve or surface of solutions. No component has a real singular point with distinct distances, so there is none.',
       '**Count up to similarity.** An exact congruence test decides which solutions are the same set.']
    s[3:3]=extra
    return cell(facts,proof=('The proof',f'Computer-assisted, in {len(s)} steps.',s)+((more,) if more else ()),
      data=[group('Method',methods(4),P['SO']),group('Code',*midcode(n,d),ALLCODE)])
A['6,4']=middle(6,4,104,5,68,149,4)
A['6,5']=middle(6,5,1509,116,2084,3062,39)
A['6,6']=middle(6,6,18609,1351,33304,44242,757,['**Settle the curves with no real set in sight.** On 19 of the 911 curves and surfaces of solutions, random slices found no real set of points. Exact computation shows that there is none.'],
  [('How the 19 curves were settled','On 16 of them, the critical points of a distance function on the curve and the points where the Gram matrix has rank at most 1 were all computed. None has a positive semidefinite Gram matrix, so no point of the curve has one. On the other 3, the equations force two squared distances to have opposite signs: they contain $s_4+s_5$, $s_2+s_5$ or $s_3+2s_5$.')])
A['7,5']=middle(7,5,362,21,184,508,9)
A['7,6']=middle(7,6,4269,368,3365,7161,51)
A['8,5']=middle(8,5,143,2,34,165,2)
A['8,6']=middle(8,6,1408,73,354,1897,12)
A['9,5']=middle(9,5,53,0,7,57,1)
A['9,6']=middle(9,6,578,10,145,698,1)

# ---- ten to twelve points, five and six distances
TEN=['**List the patterns.** Every 10-point set with at most 6 distances has one of 228 candidate patterns. This is the count of Szöllősi and Östergård, found again by an independent program.']
def ten(x): return ('The proof','Computer-assisted, with certificates.',TEN+[x,'**Published.** Corollary 7 of the paper on 7 distances. No other published classification is known to us.'])
FEWDIST=pds('Programs of the proof','seven-distances/fewdist.py','fewdist.py. The exact mathematics of the paper and its notebook, in Python with SymPy.')
CERTS=pds('The lists of patterns','seven-distances/certificates','With a certificate for every pattern that was left out, and the program that checks them.')
TENDATA=[group('Papers',seven('Corollary 7'),P['SO']),group('Proof',NOTEBOOK,methods(5)),group('Code',FEWDIST,CERTS),
         group('Code of a second computation',GRAM[2],solved(10),WALK,ALLCODE)]
A['10,5']=cell([RIGID(10,5)],parts=[(15,'pieces of the triangular lattice'),(1,'regular nonagon with its centre'),(1,'regular decagon'),(1,'regular 11-gon minus a vertex'),(1,'regular pentagon with the inner pentagon of its pentagram')],
 proof=ten('**Solve each one exactly.** 19 of them have 5 distances, and each gives one set. All are rigid.'),data=TENDATA,**PAPERS)
A['10,6']=cell([RIGID(10,6),'**The set $R_{12}+R_{12}$** is the 73 sums of two 12th roots of unity.'],
 parts=[(184,'pieces of the triangular lattice'),(14,'regular 13-gon minus three vertices'),(12,'regular 12-gon with its centre, minus three vertices'),(6,'regular 12-gon minus two vertices'),(5,'regular 11-gon with its centre, minus two vertices'),(1,'regular decagon with its centre, minus a vertex'),(10,'pairs of regular pentagons with a common centre'),(6,'other subsets of $R_{12}+R_{12}$')],
 proof=ten('**Solve each one exactly.** 209 of them have 6 distances. All are rigid, and 29 give more than one set, which makes 238 in all.'),data=TENDATA,**PAPERS)
A['11,6']=cell([RIGID(11,6)],parts=[(49,'pieces of the triangular lattice'),(6,'regular 13-gon minus two vertices'),(6,'regular 12-gon with its centre, minus two vertices'),(1,'regular 12-gon minus a vertex'),(1,'regular 11-gon with its centre, minus a vertex'),(1,'regular decagon with its centre')],
 proof=('The proof','Computer-assisted.',['**List the patterns.** Every 11-point set with at most 6 distances has one of 62 candidate patterns, and 58 of them have 6 distances.','**Solve each one exactly.** All are rigid, and they give these 64 sets.','**Published.** Theorem 28 of the paper on 7 distances. The first classification is Lemma 6 of the paper of Amit and Astra.']),
 data=[group('Papers',seven('Theorem 28'),P['AA'],P['SO']),group('Method',methods(5),WALK),group('Code',*GRAM,solved(11),ALLCODE)],**PAPERS)
A['12,6']=cell([RIGID(12,6)],parts=[(10,'pieces of the triangular lattice'),(1,'regular 12-gon'),(1,'regular 13-gon minus a vertex'),(1,'regular 12-gon with its centre, minus a vertex'),(1,'regular 11-gon with its centre')],
 proof=('The proof','Computer-assisted.',['**List the patterns.** Every 12-point set with at most 6 distances has one of 15 candidate patterns, the count of Szöllősi and Östergård. 14 of them have 6 distances.','**Solve each one exactly.** Each has one real solution, and all are rigid. No published classification is known to us.']),
 data=[group('Papers',P['SO'],P['AA']),group('Method',methods(5),WALK),group('Code',*GRAM,solved(12),ALLCODE)],**PAPERS)

# ---- seven distances
A['6,7']=cell(['**A pattern** says which pairs of points are at equal distance. A family is a set that can move while it keeps its pattern.',
   '**An example with 2 parameters:** two congruent isosceles triangles on one circle, one a rotation of the other.',
   '**No collinear set is rigid.** Put its points on a large circle at the same arc lengths: the pattern stays the same, so the set lies on a family. Every family through a collinear set is on this page.'],
 labels={'1':'distance patterns with 1-parameter families only','2':'distance patterns with a 2-parameter family'},
 more=[('“Degree 8 for the shape, 16 for the coordinates”: what it means','1,252 of the cards have such a line. It says how complicated the exact numbers behind the set are. The ratios of the squared distances generate a number field; its degree over the rational numbers is the degree of the shape. The coordinates, with two of the points placed at $(0,0)$ and $(1,0)$, generate a larger or equal field; its degree is the degree of the coordinates. Degree 1 means rational numbers. No similar copy of the set has coordinates in a field of lower degree.')],
 proof=('The proof','Computer-assisted, in 6 steps.',[
   '**List the patterns.** A pattern splits the 15 pairs of points into 7 classes. Up to relabelling the points there are 579,529 of them.',
   '**Solve each one exactly.** The unknowns are the squared distances. The points lie in a plane, so every $3\\times 3$ minor of the Gram matrix vanishes. A real solution is a set of points when its 7 values are distinct and non-zero and its Gram matrix is positive semidefinite.',
   '**Sort out the families.** Where a pattern has infinitely many solutions, they were split into components, and each component was tested for real sets of points.',
   '**Look for rigid sets hidden on families.** Such a set would be a singular point of a curve or surface of solutions. All the singular points were checked, and none is an isolated real solution.',
   '**Compare with a second computation.** Adding one point, in exact arithmetic, to the 5-point sets with at most 4 distances gives the same sets wherever the two computations overlap.',
   '**Check everything again, exactly.** A different method, by ChatGPT, gives an exact certificate for each pattern that has finitely many solutions, 570,369 in all. It finds the same rigid sets, one for one, and proves that these patterns have no families. ChatGPT’s earlier audit settles the rigid sets of the other 9,160 patterns.']),
 data=[group('Complete lists',link('All 1,653,764 rigid sets',PDS+'releases/tag/g7-six-points-v1','Pattern and squared distances. The file is rigid6_7.txt.gz, 78 MB. An audit by ChatGPT found [24 sets that lie on families](https://github.com/alonamit1729/planar-distance-sets/blob/main/seven-distances/six-points/data/removed-from-v1.txt) in the first version of this file; they have been removed.'),
     link('All 9,093 patterns with families',PDS+'blob/main/seven-distances/six-points/families6_7.txt.gz','One set of points for each. Gzipped text, 0.7 MB.')),
   group('Coordinates',link('98,615 rigid sets and 5,488 families with coordinates',SITE+'data/catalogs/d7/n6.txt.gz',f'A part of the complete lists. Exact coordinates where they are known. Gzipped text, {size("data/catalogs/d7/n6.txt.gz")}.')),
   group('Proof and programs',link('Method and programs',PDS+'tree/main/seven-distances/six-points','A. Amit and Claude (Anthropic), Six points, seven distances, December 2026.'),
     link('The exact check',PDS+'tree/main/seven-distances/six-points/exact','Programs, proof of the method (Six67-exact.pdf) and result. The method is by ChatGPT (OpenAI); the run is ours.'),
     link('Exact proofs for 1,252 of the cards',SITE+'d7/algebraic/note/algebraic-certificates.pdf','These sets were found by Newton’s method. The note (PDF) proves that each exists, has 7 distances and is rigid. [Certificates and a program that checks them](https://github.com/alonamit1729/affinemess-website/tree/main/tools/fixed-distances/d7/algebraic).'))])
D7=CODE+'blob/main/tools/fixed-distances/d7/'
def dashed(n,rigid,fams,second=0):
    return cell(['**Families** are counted once for each pattern of equal distances.']+([f'**Almost flexible:** {second} of the rigid sets have a first-order motion: moving the points a little in a certain direction keeps equal distances equal to first order. The second-order terms rule the motion out, so these sets are isolated too. [Show their cards](https://affinemess.com/#applets/fixed-distances/n{n}d7;f=ro+), or tap the filter “isolated, not infinitesimally rigid” below.'] if second else []),lead=BOUND,
     proof=('How they were found','By an exhaustive search inside several exact point sets.',[
       f'**Where we looked.** All the {n}-point subsets of these sets: pieces of the triangular lattice (diameter up to 12) and of the square lattice, regular polygons with their centres (up to 40 sides), and sums of at most 2 or 3 $m$-th roots of unity for many $m$. One of these is the set of all 73 sums of two 12th roots of unity.',
       '**Exactly 7 distances.** Distances in these point sets are compared in exact arithmetic.',
       f'**Rigid.** A set counts as rigid when it is isolated up to similarity. '+(f'For all but {second} of the sets, the' if second else 'The')+f' Jacobian of the equal-distance equations has rank $2n-4={2*n-4}$, which proves this. '+('For those, the rank is smaller, and the second-order terms of the equations prove it. ' if second else '')+'Both the distances and the rank are computed exactly: a root of unity is replaced by a residue modulo a prime, which can only lower the rank'+(', and 67 sets that came from other constructions are treated in their own number fields' if n==9 else ', and two sets that came from other constructions are treated in their own number field' if n==10 else '')+'. The idea is from a proof by ChatGPT for 14 points and 8 distances.',
       '**Not rigid.** The other sets that the search found move in a family; this was checked numerically, set by set.',
       '**No set is counted twice.** Two sets count as the same when their distance ratios and the rows of their matrices of distance ranks agree. This can only lower the count.',
       '**Families.** Their dimensions were measured numerically at a generic point.']),
     data=[group('The complete list of what is known',link(f'All {rigid:,} rigid sets and {fams:,} families',SITE+f'data/catalogs/d7/n{n}.txt.gz',f'Exact coordinates where the set is exact. Gzipped text, {size(f"data/catalogs/d7/n{n}.txt.gz")}.')),
       group('Method',methods(8,'describes this search')),
       group('Code',code('The search','d7/enum7.c','enum7.c, in C. [run.py](RUN) runs it on the point sets that [source.py](SRC) makes.'.replace('RUN',D7+'run.py').replace('SRC',D7+'source.py')),
         code('Proof that they are rigid','d7/exact_rigidity.py',f'exact_rigidity.py. It proves in exact arithmetic that every rigid set of the list is isolated. [nonrigid.py]({D7}nonrigid.py) examines the sets whose Jacobian has smaller rank.'),
         code('Count and families','d7/aggregate.py',f'aggregate.py merges the lists and counts, and [famtest.py]({D7}famtest.py) measures the families.'),
         code('The folder of this search','d7','Its README explains the steps.'))],_check=(rigid,fams))
A['7,7']=dashed(7,28225,561,31); A['8,7']=dashed(8,12696,90); A['9,7']=dashed(9,6527,21); A['10,7']=dashed(10,3807,2)
LAT='with squared distances proportional to '
def textfile(n,m): return group('The list',link(f'All {m:,} sets',SITE+f'data/catalogs/d7/n{n}.txt.gz',f'With exact coordinates. Gzipped text, {size(f"data/catalogs/d7/n{n}.txt.gz")}.'))
def repo(n,Name,name): return group('Proof and programs',link('Proof and programs',PDS+f'tree/main/seven-distances/{name}',f'A. Amit and Claude (Anthropic), {Name} points, seven distances, December 2026.'),methods(6,'compares this proof with those for the other sizes'))
SOLVE7='**Solve the core.** The 7 points have one of 4,667 candidate patterns, and each was solved exactly.'
def extend(k,m): return f'**Extend.** {k} points were added to every {m}-point set in every possible way, in exact arithmetic. For the 1-parameter families the parameter was kept as a symbol.'
A['11,7']=cell([RIGID(11,7),f'**The usual lattice distances:** 1,815 of the pieces of the triangular lattice have squared distances proportional to 1, 3, 4, 7, 9, 12, 13.'],
 parts=[(1957,'pieces of the triangular lattice'),(3,'pieces of the square lattice'),(56,'regular 15-gon minus four vertices'),(16,'regular 14-gon minus three vertices'),(14,'regular 13-gon with its centre, minus three vertices'),(1,'two regular pentagons on one circle, turned by 12° against each other, with the centre'),
   (29,'other sets of sums of two 12th roots of unity'),(9,'other sets of sums of at most three 10th, 16th or 18th roots of unity'),(9,'12-point sets with $\\sqrt{6}$ or $\\sqrt{33}$ in their squared distances, minus a point')],
 proof=('The proof','Computer-assisted, in 4 steps.',['**Find a core.** Apart from 11 sets, every such set contains 7 points, not all on a line, with at most 6 distances. This is an argument about the graph of the largest distances.',SOLVE7,extend('Four','7'),
   '**Settle the 11 exceptions.** They come from the cases that the first step leaves open, with 9, 10 or 11 points on diameters. A SAT solver searched the convex polygons, and the patterns it left were solved exactly.']),
 data=[textfile(11,2094),repo(11,'Eleven','eleven')])
A['12,7']=cell([RIGID(12,7),'**The usual lattice distances:** 894 of the pieces of the triangular lattice have squared distances proportional to 1, 3, 4, 7, 9, 12, 13.'],
 parts=[(917,'pieces of the triangular lattice'),(1,'piece of the square lattice'),(19,'regular 15-gon minus three vertices'),(7,'regular 14-gon minus two vertices'),(6,'regular 13-gon with its centre, minus two vertices'),(4,'other sets of sums of two 12th roots of unity'),(3,'sets with 3-fold symmetry, two with $\\sqrt{6}$ and one with $\\sqrt{33}$ in their squared distances')],
 proof=('The proof','Computer-assisted, in 3 steps.',['**Find a core.** Every such set contains 7 points, not all on a line, with at most 6 distances. There are two exceptions: the regular 14-gon minus two opposite vertices, and the regular 15-gon minus the vertices of an equilateral triangle. This is an argument about the graph of the largest distances; a SAT solver searched the convex polygons in the cases it leaves open.',SOLVE7,extend('Five','7')]),
 data=[textfile(12,957),repo(12,'Twelve','twelve')])
A['13,7']=cell([RIGID(13,7),'**The usual lattice distances:** all but one of the pieces of the triangular lattice have squared distances proportional to 1, 3, 4, 7, 9, 12, 13. The other has 16 in place of 13.'],
 parts=[(321,'pieces of the triangular lattice'),(7,'regular 15-gon minus two vertices'),(1,'regular 14-gon minus a vertex'),(1,'regular 13-gon with its centre, minus a vertex')],
 proof=('The proof','Computer-assisted, in 3 steps.',['**Find a core.** Every such set contains 7 points, not all on a line, with at most 6 distances. This is an argument about the graph of the largest distances.',SOLVE7+' 4,607 have finitely many solutions and 60 have 1-parameter families.',extend('Six','7')]),
 data=[textfile(13,330),repo(13,'Thirteen','thirteen')])
A['14,7']=cell([RIGID(14,7),'**The lattice pieces** are all the 14-point sets with squared distances proportional to 1, 3, 4, 7, 9, 12, 13. Five of them come from the 15-point piece that lies in no 16-point set, by deleting a point; four of these five lie in no 16-point set either.'],
 parts=[(81,'pieces of the triangular lattice'),(1,'regular 14-gon'),(1,'regular 15-gon minus a vertex'),(1,'regular 13-gon with its centre')],
 proof=('The proof','Computer-assisted, in 3 steps.',['**Find a core.** Every such set, other than the regular 14-gon and the regular 15-gon minus a vertex, contains 8 points with at most 6 distances. This is an argument about the graph of the largest distances.',
   '**Solve the core.** The 8 points have one of 1,565 candidate patterns, and each was solved exactly. 1,551 have finitely many solutions and 14 have 1-parameter families.',extend('Six','8')]),
 data=[group('Papers',seven('Theorem 22'),P['EF']),group('Method',methods(6)),
   group('Code',pds('Program that finds the sets','seven-distances/fourteen/fourteen.py','fourteen.py. It solves the 8-point patterns and extends each solution to 14 points.'),
     pds('Its results','seven-distances/fourteen','The folder has the solutions, the sets and a README with the proof.'),FEWDIST,CERTS)],**PAPERS)
A['15,7']=cell([RIGID(15,7),'**The lattice pieces** are all the 15-point sets with squared distances proportional to 1, 3, 4, 7, 9, 12, 13.','**In no larger set:** the regular 15-gon and one of the lattice pieces lie in no 16-point set with 7 distances.'],
 parts=[(14,'16-point sets minus a point'),(1,'further piece of the triangular lattice'),(1,'regular 15-gon')],
 proof=('The proof','Computer-assisted, in 3 steps.',['**Find a core.** Every such set other than the regular 15-gon contains 9 points with at most 6 distances. This is an argument about the graph of the largest distances.',
   '**Solve the core.** The 9 points have one of 635 candidate patterns, and each was solved exactly. 633 have finitely many solutions and two have 1-parameter families.',extend('Six','9')]),
 data=[group('Papers',seven('Theorem 16'),P['EF']),group('Method',methods(6)),
   group('Code',pds('Program that finds the sets','seven-distances/fifteen/fifteen.py','fifteen.py. It solves the 9-point patterns and extends each solution to 15 points.'),
     pds('Its results','seven-distances/fifteen','The folder has the solutions and the sets.'),FEWDIST,CERTS)],**PAPERS)
A['16,7']=cell(['**The sets** are the two pieces of the triangular lattice found by Erdős and Fishburn.','**No larger set has 7 distances:** $g(7)=16$.'],
 proof=('The proof','Computer-assisted and self-contained, in 4 steps.',['**List the patterns.** 10-point sets with at most 6 distances have 228 distance patterns. Every pattern discarded on the way is certified impossible by a polynomial identity.',
   '**Solve them.** The sets with these patterns are determined exactly.',
   '**Find a core.** Every 16-point set with 7 distances contains such a 10-point set. This is an argument about the graph of the largest distances. It uses an elementary proof that 13 points with at most 7 distances, whose largest distances form a 13-cycle, are a regular 13-gon.',
   '**Extend.** An exhaustive search in exact arithmetic finds exactly the two sets.']),
 data=[group('Papers',seven('Theorem 1'),P['EF'],dict(P['AA'],d=P['AA']['d']+' An earlier proof.'),P['SO']),group('Proof',NOTEBOOK),group('Code',FEWDIST,CERTS,pds('Everything for this proof','seven-distances','The folder on GitHub. Its README says how to run it.'))],**PAPERS)

# ---- eight distances
def ranks(thm): return [group('Papers',link('Planar eight-distance sets with 14 to 17 points',SMALLER,f'A. Amit and Claude (Anthropic), December 2026{thm} (PDF).')),
    group('Data and programs',link('The list, programs and data',PDS+'tree/main/eight-distances/ranks','On GitHub.'))]
BASE='**Extend smaller sets.** The 2,162 sets of 11 points with at most 7 distances are known. Points were added to each of them in every possible way, in exact arithmetic.'
USUAL='squared distances proportional to 1, 3, 4, 7, 9, 12, 13, 16'
LARGE='**Look at what is left.** If a set contains none of these, its largest distances form one of finitely many graphs on the vertices of a convex polygon. An exact search over the possible orders of the distances '
A['14,8']=cell(['**The usual lattice distances:** 1,425 of the pieces of the triangular lattice have '+USUAL+'. In place of 16, 363 have 19, 76 have 21 and one has 25.',RIGID(14,8)],
 parts=[(1865,'pieces of the triangular lattice'),(1,'piece of the square lattice'),(24,'regular 17-gon minus three vertices'),(8,'regular 16-gon minus two vertices'),(7,'regular 15-gon with its centre, minus two vertices'),(1,'regular 14-gon with its centre, minus a vertex')],
 proof=('The proof','Computer-assisted, in 3 steps.',[BASE,LARGE+'covers these graphs. With 11 or more points on the largest distances, almost all that is left is subsets of the regular 16-gon and 17-gon.',
   '**Settle the smaller graphs.** With 7 to 10 points on the largest distances, and in a few cases with 11 or 12, the patterns that remain were solved and extended to 14 points. This gives only pieces of regular polygons. The solving uses msolve, whose results are computed modulo primes and are not certified.']),data=ranks(', Theorem 4'),**PAPERS)
A['15,8']=cell(['**The usual lattice distances:** 487 of the pieces of the triangular lattice have '+USUAL+'. In place of 16, 63 have 19 and 11 have 21.','**Larger sets:** all but four of the 561 lattice pieces are 16-point sets minus a point.',RIGID(15,8)],
 parts=[(561,'pieces of the triangular lattice'),(8,'regular 17-gon minus two vertices'),(1,'regular 16-gon minus a vertex'),(1,'regular 15-gon with its centre, minus a vertex'),(1,'regular 14-gon with its centre')],
 proof=('The proof','Computer-assisted, in 3 steps.',[BASE,LARGE+'covers these graphs. With 11 or more points on the largest distances, it leaves only subsets of the regular 16-gon and 17-gon.',
   '**Settle the smaller graphs.** With 9 or 10 points on the largest distances, the patterns that remain were solved and extended to 15 points. This gives no further sets.']),data=ranks(', Theorem 3'),**PAPERS)
A['16,8']=cell(['**The usual lattice distances:** 127 of the pieces of the triangular lattice have '+USUAL+'. In place of 16, six have 19 and one has 21.','**Larger sets:** these 127 are the 17-point lattice pieces minus a point. The other seven lattice pieces lie in no 17-point set with 8 distances.',RIGID(16,8)],
 parts=[(134,'pieces of the triangular lattice'),(1,'regular 16-gon'),(1,'regular 17-gon minus a vertex'),(1,'regular 15-gon with its centre')],
 proof=('The proof','Computer-assisted, in 2 steps.',[BASE,LARGE+'leaves only subsets of the regular 16-gon and 17-gon.']),data=ranks(', Theorem 2'),**PAPERS)
A['17,8']=cell(['**The lattice pieces** all have '+USUAL+'. Each is one of the 5 sets of 18 points minus a point.',RIGID(17,8)],parts=[(26,'pieces of the triangular lattice'),(1,'regular 17-gon')],
 proof=('The proof','Computer-assisted, in 2 steps.',[BASE,LARGE+'leaves only subsets of the regular 16-gon and 17-gon.']),data=ranks(', Theorem 1'),**PAPERS)
def eight(thm): return [group('Papers',link('The largest planar eight-distance set',EIGHT,f'A. Amit and Claude (Anthropic), December 2026, Theorem {thm} (PDF).')),group('Data and programs',link('Programs and data',PDS+'tree/main/eight-distances','On GitHub.'))]
def core8(k): return f'**Find a core.** At most 7 points meet all the pairs at the largest distance, so every such set contains {k} points with at most 7 distances. This is an argument about the graph of the largest distances. Its one exception, 15 points whose largest distances form a 15-cycle, is excluded by hand.'
A['18,8']=cell(['**The hexagon** is the one of side 2 in the triangular lattice, the only 19-point set. All 5 sets are pieces of this lattice.','**In no larger set:** the piece with rows of 4, 5, 4, 3 and 2 points lies in no 19-point set with 8 distances.',RIGID(18,8)],
 parts=[(1,'hexagon minus its centre'),(1,'hexagon minus a corner'),(1,'hexagon minus the midpoint of a side'),(1,'hexagon minus a point next to the centre'),(1,'piece with rows of 4, 5, 4, 3 and 2 points')],
 proof=('The proof','Computer-assisted, in 3 steps.',[core8(11),'**Extend.** The 2,162 sets of 11 points with at most 7 distances are known. Seven points were added to each of them in every possible way, in exact arithmetic.','**Compare.** A direct search of the lattice finds the same 5 sets.']),data=eight(12),**PAPERS)
A['19,8']=cell(['**The set** is the hexagon of side 2 in the triangular lattice.','**No larger set has 8 distances:** $g(8)=19$.'],
 proof=('The proof','Computer-assisted, in 2 steps.',[core8(12),'**Extend.** The 972 sets of 12 points with at most 7 distances are known. Points were added to each of them in every possible way, in exact arithmetic. Only the hexagon has 19 points, and no set has 20.']),data=eight(1),**PAPERS)

def build(data):
    refs=json.loads(open(os.path.join(ROOT,'lib','references.js'),encoding='utf-8').read().split('/*REFS*/')[1].split('/*END-REFS*/')[0])
    known={k for k,c in data['cells'].items() if c['status']!='unknown'}
    assert known==set(A),('entries without an annotation, or the reverse',known^set(A))
    out={}
    for key,src in A.items():
        a=json.loads(json.dumps(src)); c=data['cells'][key]; cat=data['cats'][key]; L=a['list']; labels=a.pop('labels',{})
        items=cat['items'] or json.load(open(os.path.join(ROOT,cat['remote']),encoding='utf-8'))
        a['title']=f"{c['n']} points, {c['d']} distance"+('s' if c['d']!=1 else '')
        L['counts']=[]
        for k in sorted(c['dims'],key=int):
            b=c['dims'][k]; lo=b['lo']; exact=b['hi']==lo; here=sum(1 for i in items if i['dim']==int(k)); assert exact==(c['status']=='exact'),key
            what=labels.get(k) or (('rigid set' if k=='0' else f'{k}-parameter famil')+(('' if lo==1 else 's') if k=='0' else ('y' if lo==1 else 'ies')))
            assert here<=lo,(key,k,here,lo)
            L['counts'].append({'n':('' if exact else '≥ ')+f'{lo:,}','what':what,'shown':('on this page' if lo==1 else 'both on this page' if lo==2 else 'all on this page') if here==lo else f'{here:,} on this page'})
        assert (c['status']=='exact')==(L['lead']==COMPLETE),key
        s=L.pop('_sum',None); assert s in (None,c['dims'].get('0',{}).get('lo')),(key,'breakdown adds up to',s)
        chk=a.pop('_check',None); assert not chk or tuple(chk)==(c['dims']['0']['lo'],sum(b['lo'] for k,b in c['dims'].items() if k!='0')),(key,chk)
        for g in a.get('data',[]):
            for i in g['items']:
                if i['u'].startswith('@'): i['u']=next(r['url'] for r in refs if i['u'][1:] in r['re'])
        out[key]=a
    return out
def texts(about):
    """every reader-facing string, for check_references.py"""
    for key,a in about.items():
        L=a['list']; P_=a.get('proof',{})
        yield from ((f'annotation {key}',s) for s in [L['lead'],P_.get('lead','')]+[t for _,t in L.get('parts',[])]+L.get('facts',[])+P_.get('steps',[])
                    +[m['text'] for x in (L,P_) for m in x.get('more',[])]+[i['d'] for g in a.get('data',[]) for i in g['items']])
