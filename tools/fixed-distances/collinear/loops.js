// The recipe drawings of the given cards along their loop (48 samples; one if the card has no loop), printed as JSON: node loops.js '[[5,4,483],...]'
const fs=require('fs'),path=require('path');const T=path.join(__dirname,'..','..')+'/';
// cut functions as build_html does
const ct=fs.readFileSync(T+'construction-tool/construction-tool.template.html','utf8');
const cut=n=>{const i=ct.indexOf('function '+n+'(');let d=0;for(let k=ct.indexOf('{',i);k<ct.length;k++){if(ct[k]=='{')d++;else if(ct[k]=='}'&&!--d)return ct.slice(i,k+1);}};
const CT=new Function(ct.match(/^const EPS = .*$/m)[0]+'\n'+['latVec','polyGeom','curveVal','meet','evaluate','decodeRecipe','animAt'].map(cut).join('\n')+'\nreturn {evaluate,decodeRecipe,animAt}')();
const cards=JSON.parse(process.argv[2]),out={};
for(const [n,d,c] of cards){const it=JSON.parse(fs.readFileSync(`${T}construction-tool/recipes/${n}_${d}/${Math.floor(c/1000)}.json`)).items; const r=it[c],rec=r[6],nodes=CT.decodeRecipe(rec),U=nodes.filter(q=>q.t==='free'||q.t==='glide'),x0=U.flatMap(q=>q.t==='free'?[q.x,q.y]:[q.u]);
 const pts=x=>{const ov=new Map();let k=0;for(const q of U){if(q.t==='free'){ov.set(q.id,{x:x[k],y:x[k+1]});k+=2}else ov.set(q.id,{u:x[k++]})}const V=CT.evaluate(nodes,ov);return rec.m.map(id=>{const q=V.get(id);return q?[q.x,q.y]:null})};
 const loop=[];if(!r[8])loop.push(pts(x0));else for(let i=0;i<48;i++)loop.push(pts(CT.animAt(r[8],x0,2*Math.PI*i/48)));
 out[[n,d,c]]=loop;}
process.stdout.write(JSON.stringify(out));
