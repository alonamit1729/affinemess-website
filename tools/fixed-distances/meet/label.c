/* The ways to put a pattern of equal distances on the points of a set (used by loops.py).
   ways(n, F, S, out, max): F, S are n x n tables of classes (F: the family's, S: the set's, both 0..31). Finds the orders p of the
   points such that pairs of one class of F go to pairs of one class of S; writes them to out, n numbers each, returns how many. */
static int n_,max_,cnt; static const signed char *F_,*S_; static signed char *out_;
static void go(int i,int used,signed char *p,signed char *m){
  if(i==n_){ if(cnt<max_) for(int k=0;k<n_;k++) out_[cnt*n_+k]=p[k]; cnt++; return; }
  for(int q=0;q<n_;q++){ if(used>>q&1) continue;
    signed char w[32]; for(int k=0;k<32;k++) w[k]=m[k];
    int j=0; for(;j<i;j++){ int a=F_[i*n_+j],b=S_[q*n_+p[j]]; if(w[a]<0) w[a]=b; else if(w[a]!=b) break; }
    if(j==i){ p[i]=q; go(i+1,used|1<<q,p,w); } }
}
int ways(int n,const signed char *F,const signed char *S,signed char *out,int max){
  signed char p[16],m[32]; for(int k=0;k<32;k++) m[k]=-1;
  n_=n; F_=F; S_=S; out_=out; max_=max; cnt=0; go(0,0,p,m); return cnt; }
