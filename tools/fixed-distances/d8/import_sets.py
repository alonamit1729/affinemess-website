"""Lattice coordinates of the 14- to 17-point eight-distance sets, from the lists in planar-distance-sets (a checkout next to
this repository, or $PLANAR_DISTANCE_SETS), eight-distances/ranks/sets-<n>.json, which gives distance ranks and squared ratios.
Writes lattice-sets.json {n: [[[a, b], ...], ...]}, points a + b w, w = exp(i pi/3), in the order of the source, and
under "14 square" the 14-point piece of the square lattice, points (a, b); the regular polygons,
which are not in the lattice, are left to apply.py. Every matrix of squared distances is checked exactly.
    python3 d8/import_sets.py"""
import json, os
HERE=os.path.dirname(os.path.abspath(__file__))
SRC=os.environ.get('PLANAR_DISTANCE_SETS') or os.path.join(HERE,'..','..','..','..','planar-distance-sets')
norm=lambda p,q: (p[0]-q[0])**2+(p[0]-q[0])*(p[1]-q[1])+(p[1]-q[1])**2
BOX=[(a,b) for a in range(-6,7) for b in range(-6,7)]
sqnorm=lambda p,q: (p[0]-q[0])**2+(p[1]-q[1])**2
def embed(D,norm=norm):
    """points with the matrix of squared distances D: the first at the origin, the others by backtracking"""
    n=len(D); P=[(0,0)]
    def go(k):
        if k==n: return True
        for p in BOX:
            if all(norm(p,P[i])==D[i][k] for i in range(k)):
                P.append(p)
                if go(k+1): return True
                P.pop()
        return False
    return P if go(1) else None
if __name__=='__main__':
    out={}
    for n in (14,15,16,17):
        out[n]=[]
        for r,ranks,desc in json.load(open(os.path.join(SRC,'eight-distances','ranks',f'sets-{n}.json'))):
            if 'lattice' not in desc: continue      # a piece of a regular polygon
            sq='square' in desc; f=sqnorm if sq else norm
            assert all(x==int(x) for x in r) and len(set(r))==8 and set(ranks)==set(range(8))
            it=iter(ranks); D=[[0]*n for _ in range(n)]
            for i in range(n):
                for j in range(i+1,n): D[i][j]=D[j][i]=int(r[next(it)])
            P=embed(D,f); assert P is not None and next(it,None) is None
            assert all(f(P[i],P[j])==D[i][j] for i in range(n) for j in range(n))
            (out.setdefault(f'{n} square',[]) if sq else out[n]).append(P)
        print(n,len(out[n]))
    json.dump(out,open(os.path.join(HERE,'lattice-sets.json'),'w'),separators=(',',':'))
