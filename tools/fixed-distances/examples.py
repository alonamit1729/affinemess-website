"""Known example configurations for cells whose full list is not known: subsets of regular polygons,
triangular-lattice pieces (hexagonal), and the Erdős–Fishburn 16-point 7-distance set."""
import math, itertools, json, random
S3=math.sqrt(3)
def ndist(P):
    ds=sorted(math.dist(P[i],P[j]) for i,j in itertools.combinations(range(len(P)),2))
    vals=[ds[0]]
    for x in ds[1:]:
        if x-vals[-1]>1e-7*ds[-1]: vals.append(x)
    return vals
def poly(N,S,R=1.0):
    return [(R*math.cos(2*math.pi*k/N),R*math.sin(2*math.pi*k/N)) for k in S]
def chord_classes(N,S):
    return set(min((a-b)%N,(b-a)%N) for a,b in itertools.combinations(S,2))
def polygon_examples(n,d,limit=3):
    out=[]
    for N in (2*d,2*d+1):
        if n>N: continue
        if n==N:
            out.append(('regular %d-gon'%N,poly(N,range(N)),N,list(range(N)))); continue
        # search subsets of size n with exactly d chord classes: prefer "consecutive-ish" nice ones
        found=None
        cands=[]
        # consecutive block
        S=list(range(n))
        if len(chord_classes(N,S))==d: cands.append(S)
        # polygon minus a few vertices (remove N-n vertices spread out)
        rem=N-n
        for R_ in itertools.combinations(range(N),rem):
            S=[k for k in range(N) if k not in R_]
            if len(chord_classes(N,S))==d:
                cands.append(S)
                if len(cands)>=40: break
        # pick canonical: minimise lexicographic "gap pattern" up to rotation/reflection
        def key(S):
            best=None
            for r in range(N):
                for sgn in (1,-1):
                    T=sorted(((sgn*k+r)%N) for k in S)
                    if best is None or T<best: best=T
            return best
        seen=set(); picks=[]
        for S in cands:
            k=tuple(key(S))
            if k in seen: continue
            seen.add(k); picks.append(list(k))
        picks.sort(key=lambda S:(sum(S),S))
        for S in picks[:2]:
            rem_=[k for k in range(N) if k not in S]
            lab='regular %d-gon minus vertex%s %s'%(N,'' if len(rem_)==1 else 'es',', '.join(map(str,rem_))) if len(rem_)<=4 else 'vertices %s of a regular %d-gon'%(', '.join(map(str,S)),N)
            out.append((lab,poly(N,S),N,S))
    return out[:limit]
def tri(a,b): return (a+b/2,b*S3/2)
def hexagon_side(r):
    # lattice points with hex-norm <= r
    pts=[]
    for a in range(-r,r+1):
        for b in range(-r,r+1):
            c=-a-b
            if max(abs(a),abs(b),abs(c))<=r: pts.append((a,b))
    return pts
def lattice_examples(n,d):
    """a few lattice pieces with exactly d distances, found by greedy removal from hexagons"""
    out=[]
    random.seed(n*100+d)
    base=hexagon_side(2) if n<=19 else hexagon_side(3)
    tries=0; seen=set()
    while tries<4000 and len(out)<2:
        tries+=1
        S=random.sample(base,n)
        P=[tri(*p) for p in S]
        if len(ndist(P))==d:
            key=tuple(sorted(round(x,6) for x in [math.dist(P[i],P[j]) for i,j in itertools.combinations(range(n),2)]))
            if key in seen: continue
            seen.add(key); out.append(('piece of the triangular lattice',P,S))
    return out
def ef16():
    # hexagon of side 2 (19 points) minus one endpoint of each of the three long diameters -> 16 points, 7 distances
    pts=hexagon_side(2)
    outer=[(a,b) for a,b in pts if max(abs(a),abs(b),abs(a+b))==2]
    # remove (2,0),(0,2),(-2,2): one from each antipodal pair among the 6 corners
    rem={(2,0),(0,2),(-2,2)}
    S=[p for p in pts if p not in rem]
    P=[tri(*p) for p in S]
    assert len(P)==16 and len(ndist(P))==7, (len(P),len(ndist(P)))
    return P,S
def lattice_rows(P):
    """A piece P of the triangular lattice, cut into parallel rows along each of its three lattice directions (those
    of the pairs at the smallest distance): for each direction the numbers of points on the successive lattice lines,
    in the order in which the lines lie. A row sequence and its reverse are the same rows read from the other side;
    the smaller of the two is returned. Three tuples, in the order of the directions' angles."""
    n=len(P); m=min(math.dist(P[i],P[j]) for i,j in itertools.combinations(range(n),2))
    dirs=[]
    for i in range(n):
        for j in range(n):
            if i!=j and abs(math.dist(P[i],P[j])-m)<1e-6*m:
                a=math.atan2(P[j][1]-P[i][1],P[j][0]-P[i][0])%math.pi
                if not any(min(abs(a-b),math.pi-abs(a-b))<1e-6 for b in dirs): dirs.append(a)
    assert len(dirs)==3,'not a piece of the triangular lattice with its shortest distance in all three directions'
    out=[]
    for a in sorted(dirs):
        t=[(-math.sin(a)*x+math.cos(a)*y)/(m*S3/2) for x,y in P]       # which lattice line of this direction each point is on
        k=[round(v-min(t)) for v in t]
        assert all(abs(v-min(t)-q)<1e-6 for v,q in zip(t,k)),'not a piece of the triangular lattice'
        r=tuple(k.count(q) for q in range(max(k)+1)); out.append(min(r,r[::-1]))
    return out
def rows_text(P):
    """The rows of a lattice piece in words: 'rows of 2, 4, 4, 4, 2 points in all three lattice directions', or, when
    the directions differ, 'rows of 2, 4, 4, 4, 2 points in one lattice direction, and of 1, 4, 4, 4, 3 points in the
    other two'. The counts are in the order of the rows, never sorted: sorted counts describe several different sets."""
    R=lattice_rows(P); say=lambda r: ', '.join(map(str,r))
    kinds=sorted(set(R),key=lambda r:(R.count(r),r))
    if len(kinds)==1: return 'rows of %s points in all three lattice directions'%say(kinds[0])
    if len(kinds)==2: return 'rows of %s points in one lattice direction, and of %s points in the other two'%(say(kinds[0]),say(kinds[1]))
    return 'rows of %s points, of %s points and of %s points in the three lattice directions'%tuple(say(r) for r in R)
if __name__=='__main__':
    P,S=ef16(); print('EF16 ok',[round(v,4) for v in ndist(P)])
    assert sorted(lattice_rows(P))==[(1,4,4,4,3),(1,4,4,4,3),(2,4,4,4,2)]; print('EF16',rows_text(P))
    H=[tri(*p) for p in hexagon_side(2)]; assert lattice_rows(H)==[(3,4,5,4,3)]*3; print('hexagon of side 2:',rows_text(H))
    for n,d in [(8,4),(7,4),(6,4),(10,5),(11,5),(12,6),(14,7),(16,7),(6,7),(7,7)]:
        ex=polygon_examples(n,d)
        print(n,d,[(e[0],len(ndist(e[1]))) for e in ex])
        le=lattice_examples(n,d); print('   lattice',len(le))
