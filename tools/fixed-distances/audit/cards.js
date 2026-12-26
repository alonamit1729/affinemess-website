// node cards.js   -> rec.json in the current folder; step 1 of the audit, see params.py
// per family card: drawn points, derivative of the points and of the equalities in the unknowns
const fs=require('fs');const T=require('path').join(__dirname,'..','..','construction-tool')+'/';
const {evaluate,decodeRecipe}=require(T+'pipeline/core.js');const out={};
for(const c of fs.readdirSync(T+'recipes'))for(const f of fs.readdirSync(T+'recipes/'+c)){if(f=='index.json')continue;
 const it=JSON.parse(fs.readFileSync(T+'recipes/'+c+'/'+f)).items;
 for(const n in it){const r=it[n];if(r[0]=='rigid')continue;const rec=r[6],nodes=decodeRecipe(rec),U=nodes.filter(q=>q.t=='free'||q.t=='glide'),x0=U.flatMap(q=>q.t=='free'?[q.x,q.y]:[q.u]);
  const ev=x=>{const ov=new Map();let k=0;for(const q of U){if(q.t=='free'){ov.set(q.id,{x:x[k],y:x[k+1]});k+=2}else ov.set(q.id,{u:x[k++]})}const V=evaluate(nodes,ov);const P=rec.m.flatMap(id=>{const q=V.get(id);return q&&q.x!==undefined?[q.x,q.y]:[NaN,NaN]});
   const e=[];for(const g of rec.q||[]){const d=s=>{const a=V.get(s[0]),b=V.get(s[1]);return (a.x-b.x)**2+(a.y-b.y)**2};for(let i=1;i<g.length;i++)e.push(d(g[i])-d(g[0]))}return [P,e]};
  const [P,e]=ev(x0),dP=[],dE=[],h=1e-6;for(let j=0;j<x0.length;j++){const a=x0.slice(),b=x0.slice();a[j]+=h;b[j]-=h;const A=ev(a),B=ev(b);dP.push(A[0].map((v,i)=>(v-B[0][i])/2/h));dE.push(A[1].map((v,i)=>(v-B[1][i])/2/h))}
  out[c.replace('_',',')+','+n]={dim:r[1],level:r[2],eq:r[3],unk:r[4],anim:r[8]?1:0,P,e,dP,dE}}}
fs.writeFileSync('rec.json',JSON.stringify(out));console.log(Object.keys(out).length);
