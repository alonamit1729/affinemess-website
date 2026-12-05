"""Write the full lists of the d = 7 configurations counted in the table (one gzipped text file per n) and
summary.json, from the output of aggregate.py.  Format: see HEADER."""
import json, gzip, os, sys, collections
from cyclo import Ring
NS=range(6,14)
HEADER='''# Planar {n}-point sets with exactly 7 distinct distances: the configurations counted in the lower bounds of the
# affinemess.com Fixed Distances table, cell ({n},7).  One configuration per line:
#   KIND SOURCE POINT POINT ...
# KIND: R = rigid (isolated up to similarity), F1/F2/F3 = a point of a family of that dimension (one per pattern).
# SOURCE and the points:
#   tri   a,b      the point a + b*w of the triangular lattice, w = exp(i*pi/3) = (1/2, sqrt(3)/2)
#   sq    a,b      the point (a, b) of the square lattice
#   cycM  k+l+...  the point z^k + z^l + ... with z = exp(2*pi*i/M) (a sum of M-th roots of unity); "o" is the origin
#   num   x,y      a rigid set found numerically and certified (Newton-Kantorovich): an exact configuration lies within
#                  1e-40 of the point found; coordinates rounded to 12 significant digits (enough to recover it by Newton's method on the line's pattern)
#   table x,y      a configuration of the table's earlier catalog (10 significant digits)
#   fam:S x,y      a generic point of a family (numerical, 12 significant digits), found near a set of source S
# Every line has exactly 7 distinct distances (exact arithmetic for tri, sq, cycM); no two rigid lines are similar.
'''
def main():
    D=json.load(open('../data/applet_data.json'))
    pts={}
    def P(name):
        if name not in pts:
            m=json.load(open(f'out/{name}.pts.json')); pts[name]=(Ring(m['M']),m['pts'])
        return pts[name]
    def tok_exact(name,S):
        K,PT=P(name)
        if name.startswith('tri') or name=='sum6x3':
            # cyclic coefficients in Z[z6]: a + b z with z = exp(i pi/3) after reduction
            out=[]
            for i in S:
                a,b=K.reduce(PT[i]); out.append(f'{a},{b}')
            return 'tri',out
        if name.startswith('sq'):
            return 'sq',['%d,%d'%K.reduce(PT[i]) for i in S]
        M=K.M; out=[]
        for i in S:
            e=PT[i]; ks=[]
            for k,c in enumerate(e):
                ks+= [str(k)]*c if c>0 else []
                assert c>=0
            out.append('+'.join(ks) if ks else 'o')
        return f'cyc{M}',out
    os.makedirs('../data/catalogs/d7',exist_ok=True)
    summary={}
    for n in NS:
        old=D['cats'][f'{n},7']['items']
        lines=[]; cnt=collections.Counter()
        for l in open(f'agg/rigid_{n}.jsonl'):
            r=json.loads(l); name,S=r['rep']
            if name=='old':
                it=old[S]; src,toks='table',[f'{x},{y}' for x,y in it['coords']]
            elif name.startswith('num'):
                src,toks='num',['%.12g,%.12g'%tuple(p) for p in S]
            else: src,toks=tok_exact(name,S)
            lines.append(f'R {src} '+' '.join(toks)); cnt[src if not src.startswith('cyc') else 'cyc']+=1
        fams=json.load(open(f'agg/fam_{n}.json')); fd=collections.Counter()
        for f in fams:
            if f['rep'][0]=='old':
                it=old[f['rep'][1]]; toks=[f'{x},{y}' for x,y in it['coords']]; src='table'
            else:
                toks=['%.12g,%.12g'%tuple(p) for p in f['generic']]; nm=f['rep'][0]
                src='fam:'+('tri' if nm.startswith('tri') or nm=='sum6x3' else 'sq' if nm.startswith('sq') else 'cyc%d'%P(nm)[0].M)
            lines.append(f'F{f["dim"]} {src} '+' '.join(toks)); fd[f['dim']]+=1
        with gzip.open(f'../data/catalogs/d7/n{n}.txt.gz','wt',compresslevel=9) as g:
            g.write(HEADER.format(n=n)); g.write('\n'.join(lines)+'\n')
        summary[n]={'rigid':sum(1 for x in lines if x[0]=='R'),'fam':{str(k):v for k,v in sorted(fd.items())},'rigid_by_source':dict(cnt)}
        print(n,summary[n],os.path.getsize(f'../data/catalogs/d7/n{n}.txt.gz'))
    import glob
    summary['sources']=sorted(os.path.basename(f)[:-6] for f in glob.glob('verified/*.jsonl'))
    json.dump(summary,open('summary.json','w'),indent=1)
if __name__=='__main__': main()
