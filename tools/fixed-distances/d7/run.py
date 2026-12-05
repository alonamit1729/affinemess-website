"""Run enum7 on a point source and save the subsets found (exact check: the distance ids are exact).
usage: python3 run.py NAME NMIN NMAX   (NAME as in SOURCES below)"""
import sys, json, subprocess, time, os
import source as S
SOURCES={
 'tri25':lambda:S.tri_lattice(25),'tri36':lambda:S.tri_lattice(36),'tri49':lambda:S.tri_lattice(49),'tri64':lambda:S.tri_lattice(64),
 'sq25':lambda:S.sq_lattice(25),'sq36':lambda:S.sq_lattice(36),'sq50':lambda:S.sq_lattice(50),
 'r12x2':lambda:S.sumset(12,2),
}
for m in range(5,41): SOURCES[f'poly{m}c']=(lambda m=m:S.polygon(m,True))
for m in (5,7,8,9,10,11,13,14,15,16,18,20,24): SOURCES[f'sum{m}x2']=(lambda m=m:S.sumset(m,2))
for m in (5,6,8,10,12): SOURCES[f'sum{m}x3']=(lambda m=m:S.sumset(m,3))
for R2 in (81,100,121,144,196): SOURCES[f'tri{R2}']=(lambda R2=R2:S.tri_lattice(R2))
for R2 in (65,85,100,130): SOURCES[f'sq{R2}']=(lambda R2=R2:S.sq_lattice(R2))
for m in range(5,37): SOURCES[f'le{m}x2']=(lambda m=m:S.sumle(m,2))
for m in range(5,17): SOURCES[f'le{m}x3']=(lambda m=m:S.sumle(m,3))
def main():
    name=sys.argv[1]; nmin=int(sys.argv[2]); nmax=int(sys.argv[3]); D=7
    K,P,starts=SOURCES[name]()
    N=len(P); ids={}; vals=[]
    Dm=[[0]*N for _ in range(N)]
    for i in range(N):
        for j in range(i+1,N):
            k=K.norm2(K.sub(P[i],P[j]))
            if k not in ids: ids[k]=len(ids); vals.append(abs(K.num(K.sub(P[i],P[j])))**2)
            Dm[i][j]=Dm[j][i]=ids[k]
    assert min(vals)>1e-9
    # distinct exact values must be distinct numerically (the C invariant uses the float values)
    sv=sorted(vals); assert all(b-a>1e-9*b for a,b in zip(sv,sv[1:])), 'two exact values numerically too close'
    inp=f'{N} {len(vals)} {len(starts)} {nmin} {nmax} {D}\n'+' '.join('%.17g'%v for v in vals)+'\n'+' '.join(map(str,starts))+'\n'+'\n'.join(' '.join(map(str,r)) for r in Dm)+'\n'
    t=time.time()
    os.makedirs('out',exist_ok=True)
    with open(f'out/{name}_{nmin}_{nmax}.txt','w') as f:
        r=subprocess.run(['./enum7'],input=inp,text=True,stdout=f,stderr=subprocess.PIPE)
    print(name,N,'points',len(vals),'distances',r.stderr.strip().replace('\n','; '),'%.1fs'%(time.time()-t),flush=True)
    json.dump({'M':K.M,'pts':P},open(f'out/{name}.pts.json','w'))
if __name__=='__main__': main()
