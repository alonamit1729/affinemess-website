/* jrank.c: rank modulo p of the linearised equations "equal distances stay equal" of n points (used by nonrigid.py).
   U, V: the residues of u = x + iy and v = x - iy; col: the class of each pair (i<j, in lexicographic order); p < 2^31.
   gcc -O2 -shared -fPIC -o jrank.so jrank.c */
#include <stdint.h>
#include <string.h>
typedef uint64_t u; 
static u pw(u a,u e,u p){u r=1;for(;e;e>>=1,a=a*a%p)if(e&1)r=r*a%p;return r;}
int jrank(int n,const u*U,const u*V,const int*col,u p){
  static u M[2000][80]; u F[64][80]; char have[64]={0}; int m=0,k=0,w=2*n,e=0;
  for(int i=0;i<n;i++)for(int j=i+1;j<n;j++,e++){ u r[80]; memset(r,0,sizeof r); u du=(U[i]+p-U[j])%p,dv=(V[i]+p-V[j])%p;
    r[2*i]=dv;r[2*i+1]=du;r[2*j]=(p-dv)%p;r[2*j+1]=(p-du)%p; int c=col[e];
    if(!have[c]){have[c]=1;memcpy(F[c],r,sizeof r);} else {for(int t=0;t<w;t++)M[m][t]=(r[t]+p-F[c][t])%p; m++;} }
  for(int c=0;c<w;c++){ int i=k; while(i<m&&!M[i][c])i++; if(i==m)continue;
    if(i!=k)for(int t=0;t<w;t++){u x=M[i][t];M[i][t]=M[k][t];M[k][t]=x;}
    u v=pw(M[k][c],p-2,p);
    for(i=k+1;i<m;i++)if(M[i][c]){u f=p-M[i][c]*v%p;for(int t=c;t<w;t++)M[i][t]=(M[i][t]+f*M[k][t])%p;}
    k++; }
  return k;}
