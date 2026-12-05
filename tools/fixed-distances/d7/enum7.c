/* enum7.c: enumerate the subsets with exactly D distinct distances of a finite point set, one per similarity invariant.
   Input (stdin, text):  N K NSTART NMIN NMAX D
                         K doubles: the distance values (any monotone function of distance, e.g. squared)
                         NSTART indices: the allowed smallest points of a subset
                         N*N ints: distance id of each pair (diagonal ignored)
   A subset is a strictly increasing index sequence starting at an allowed point; the search prunes as soon as more than
   D distinct distances occur. For each size n in [NMIN,NMAX], each subset with exactly D distances is reduced to a
   similarity invariant (the D values divided by the smallest, rounded to 1e-8, and the sorted rows of the matrix of
   distance ranks); the first subset with each new invariant (64-bit hash) is printed:  n i1 i2 ... in
   Merging two sets by a hash collision can only lower a count, never raise it. */
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <stdint.h>
#include <math.h>
static int N,K,NS,NMIN,NMAX,DD; static double *V; static int *starts; static int *Dm;
static int sub[64], cnt[1<<16], present[64], npres=0; static long long visited=0;
typedef struct { uint64_t *t; size_t cap, used; } HS;
static HS hs[64];
static uint64_t mix(uint64_t x){ x+=0x9e3779b97f4a7c15ULL; x=(x^(x>>30))*0xbf58476d1ce4e5b9ULL; x=(x^(x>>27))*0x94d049bb133111ebULL; return x^(x>>31); }
static int hs_add(HS*h,uint64_t k){ if(k==0)k=1; if(h->used*2>=h->cap){ size_t oc=h->cap; uint64_t*ot=h->t; h->cap=oc?oc*2:1024; h->t=calloc(h->cap,8); h->used=0;
  for(size_t i=0;i<oc;i++) if(ot[i]){ size_t j=ot[i]&(h->cap-1); while(h->t[j]) j=(j+1)&(h->cap-1); h->t[j]=ot[i]; h->used++; } free(ot);}
  size_t j=k&(h->cap-1); while(h->t[j]){ if(h->t[j]==k) return 0; j=(j+1)&(h->cap-1);} h->t[j]=k; h->used++; return 1; }
static int cmprow(const void*a,const void*b){ return memcmp(a,b,8); }
static int cmpd(const void*a,const void*b){ double x=V[*(int*)a],y=V[*(int*)b]; return x<y?-1:x>y; }
static void emit(int n){
  int ids[64]; int m=0; for(int i=0;i<npres;i++) ids[m++]=present[i];
  qsort(ids,m,sizeof(int),cmpd); int rank[1<<16];
  for(int r=0;r<m;r++) rank[ids[r]]=r;
  unsigned char rows[64][8]; memset(rows,0,sizeof rows);
  for(int i=0;i<n;i++) for(int j=0;j<n;j++) if(i!=j) rows[i][rank[Dm[sub[i]*N+sub[j]]]]++;
  qsort(rows,n,8,cmprow);
  uint64_t h=mix(n*1000003ULL+m);
  for(int r=1;r<m;r++){ long long q=llround(V[ids[r]]/V[ids[0]]*1e8); h=mix(h^(uint64_t)q); }
  for(int i=0;i<n;i++){ uint64_t w; memcpy(&w,rows[i],8); h=mix(h^w); }
  if(hs_add(&hs[n],h)){ printf("%d",n); for(int i=0;i<n;i++) printf(" %d",sub[i]); printf("\n"); }
}
static void dfs(int n,int last){
  visited++;
  if(n>=NMIN && npres==DD) emit(n);
  if(n==NMAX) return;
  for(int j=last+1;j<N;j++){
    int added=0, ok=1, i;
    for(i=0;i<n;i++){ int id=Dm[sub[i]*N+j]; if(cnt[id]++==0){ present[npres++]=id; added++; if(npres>DD){ ok=0; i++; break; } } }
    if(ok){ sub[n]=j; dfs(n+1,j); }
    for(int t=0;t<i;t++){ int id=Dm[sub[t]*N+j]; cnt[id]--; }
    npres-=added;
  }
}
int main(){
  if(scanf("%d %d %d %d %d %d",&N,&K,&NS,&NMIN,&NMAX,&DD)!=6) return 1;
  V=malloc(K*sizeof(double)); for(int i=0;i<K;i++) scanf("%lf",&V[i]);
  starts=malloc(NS*sizeof(int)); for(int i=0;i<NS;i++) scanf("%d",&starts[i]);
  Dm=malloc((size_t)N*N*sizeof(int)); for(long i=0;i<(long)N*N;i++) scanf("%d",&Dm[i]);
  for(int s=0;s<NS;s++){ sub[0]=starts[s]; dfs(1,starts[s]); fflush(stdout); }
  fprintf(stderr,"visited %lld\n",visited);
  for(int n=NMIN;n<=NMAX;n++) fprintf(stderr,"n=%d invariants %zu\n",n,hs[n].used);
  return 0;
}
