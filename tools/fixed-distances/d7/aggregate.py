"""Merge the verified subsets of every source with the configurations already in the table's d = 7 catalogs, and
count, for each n, (a) rigid configurations up to similarity and (b) families, one per pattern of equal pairs.

Similarity: two similar sets have the same sorted rows of the distance-rank matrix and the same ratios of their
squared distances to the smallest. Sets are grouped by the rows, and within a group single-linkage on each ratio in
turn (gap 1e-7) splits them; similar sets are never separated (their ratios agree to ~1e-12), so the number of
groups is at most the number of similarity classes: a lower bound.
Families: the non-rigid sets are grouped by a Weisfeiler-Lehman hash of their pattern (symfam.type_hash; equal
patterns always get equal hashes); for one set per hash, famtest.family moves along the solution set of the pattern (up to three
sets per hash are tried) and measures the local dimension at the moved point; a family is counted when the move
succeeds with the same seven classes and the dimension is at least 1. The table's earlier family items keep their
dimensions.
usage: python3 aggregate.py   ->  agg/summary.json, agg/rigid_<n>.jsonl, agg/fam_<n>.json"""
import json, glob, os, sys, math, itertools, collections
sys.path.insert(0,'..')
import numpy as np
import symfam as SF
import famtest
rng=np.random.default_rng(2026)
nonrig_col={}
from cyclo import Ring
NS=range(6,14)
def rows_ratios_from_coords(P):
    n=len(P); E=list(itertools.combinations(range(n),2))
    ds=[(P[i][0]-P[j][0])**2+(P[i][1]-P[j][1])**2 for i,j in E]
    sv=sorted(ds); vals=[sv[0]]
    for x in sv[1:]:
        if x-vals[-1]>1e-7*sv[-1]: vals.append(x)
    col=[min(range(len(vals)),key=lambda k:abs(vals[k]-x)) for x in ds]
    rows=[[0]*len(vals) for _ in range(n)]
    for (i,j),c in zip(E,col): rows[i][c]+=1; rows[j][c]+=1
    return sorted(map(tuple,rows)),[v/vals[0] for v in vals],col,len(vals)
def link_groups(items,key,tol):
    """items: list of (ratios, payload). single linkage on coordinate k, recursively"""
    out=[]
    def rec(grp,k):
        if k==len(grp[0][0]) or len(grp)==1: out.append(grp); return
        grp=sorted(grp,key=lambda t:t[0][k]); cur=[grp[0]]
        for t in grp[1:]:
            if t[0][k]-cur[-1][0][k]>tol*max(1.0,t[0][k]): rec(cur,k+1); cur=[t]
            else: cur.append(t)
        rec(cur,k+1)
    rec(items,0); return out
def prio(p):
    nm=p[0]
    if nm=='old': return (0,)
    if nm.startswith('tri'): return (1,nm)
    if nm.startswith('sq'): return (2,nm)
    if nm.startswith('num'): return (9,nm)
    return (5,nm)
def main():
    D=json.load(open('../data/applet_data.json'))
    old={n:D['cats'][f'{n},7']['items'] for n in NS}
    oldcell={n:D['cells'][f'{n},7']['dims'] for n in NS}
    rig=collections.defaultdict(lambda: collections.defaultdict(list))   # n -> rows -> [(ratios, payload)]
    nonrig={n:{} for n in NS}   # n -> tuple(col) -> payload
    srcpts={}
    for n in NS:
        for k,it in enumerate(old[n]):
            P=[tuple(map(float,c)) for c in it['coords']]
            rows,rat,col,nv=rows_ratios_from_coords(P); assert nv==7,(n,k)
            if it['dim']==0: rig[n][tuple(rows)].append((rat,('old',k)))
            else: nonrig[n][('old',k)]=('old',k,P,col,it['dim'])
    files=sorted(glob.glob('verified/*.jsonl'))
    for fn in files:
        name=os.path.basename(fn).split('_')[0]
        for line in open(fn):
            n,S,ok,rows,rat,col=json.loads(line)
            if ok: rig[n][tuple(map(tuple,rows))].append((rat,(name,S)))
            else:
                key=tuple(col)
                if key not in nonrig[n]: nonrig[n][key]=(name,S); nonrig_col[(n,name,tuple(S))]=key
    summary={}
    os.makedirs('agg',exist_ok=True)
    pts_cache={}
    def coords(name,S):
        if name not in pts_cache:
            m=json.load(open(f'out/{name}.pts.json')); K=Ring(m['M']); pts_cache[name]=[(K.num(p).real,K.num(p).imag) for p in m['pts']]
        Z=pts_cache[name]; return [Z[i] for i in S]
    for n in NS:
        groups=[]
        for rows,L in rig[n].items(): groups+=link_groups(L,0,1e-7)
        nold=sum(1 for g in groups if any(p[0]=='old' for _,p in g))
        with open(f'agg/rigid_{n}.jsonl','w') as f:
            for g in groups:
                pay=[p for _,p in g]
                rep=min(pay,key=prio)
                f.write(json.dumps({'rep':rep,'size':len(g),'srcs':sorted(set(p[0] for p in pay))})+'\n')
        # families
        byhash={}
        for key,pay in nonrig[n].items():
            if pay[0]=='old':
                _,k,P,col,dim=pay; h=SF.type_hash(P,col); byhash.setdefault(h,[]).insert(0,pay)
            else:
                P=coords(*pay); col=list(key); h=SF.type_hash(P,col); byhash.setdefault(h,[]).append(pay)
        fams=[]; nfail=0
        for h,L in byhash.items():
            if L[0][0]=='old':
                fams.append({'hash':h,'dim':L[0][4],'rep':['old',L[0][1]]}); continue
            got=None
            for pay in L[:3]:
                P=coords(*pay); col=list(nonrig_col[(n,pay[0],tuple(pay[1]))])
                r=famtest.family(P,col,rng)
                if r is None: continue
                dim,G=r
                got={'hash':h,'dim':int(dim),'rep':list(pay),'generic':[list(map(float,p)) for p in G]}; break
            if got: fams.append(got)
            else: nfail+=1
        json.dump(fams,open(f'agg/fam_{n}.json','w'))
        fd=collections.Counter(f['dim'] for f in fams)
        summary[n]={'rigid':len(groups),'rigid_old':nold,'fam':dict(fd),'fam_unsettled_patterns':nfail,'old':oldcell[n]}
        print(n,summary[n],flush=True)
    json.dump(summary,open('agg/summary.json','w'),indent=1)
if __name__=='__main__': main()
