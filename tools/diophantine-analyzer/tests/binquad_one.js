const fs=require('fs'); const src=fs.readFileSync(require('path').join(__dirname,'..','src','engine.js'),'utf8'); const DE=(new Function(src+'\nreturn makeEngine();'))();
const [a,b,c,d,e,f] = process.argv.slice(2).map(BigInt);
const t0=Date.now(); const r = DE.solveBinQuad({a,b,c,d,e,f}, {X:'x',Y:'y', deadline: Date.now() + Number(process.env.MS||5000)}); if (r && r.timeout) { console.log('TIMEOUT at', r.timeout); process.exit(0); } console.log('ms', Date.now()-t0);
console.log(r.kind, 'D', r.D, 'N', r.N, 'unit', r.unit, 'L', r.L, 'fund', r.fund, '\nsteps', r.steps, '\nhow', r.how);
console.log('points', r.points.map(p=>p.join(',')));
console.log('families', r.families.map(f=>f.type+' '+(f.base?f.base.join(','):f.tex)));
console.log('mapF', r.mapF, 'mapB', r.mapB);
for (const f of r.families.slice(0,3)) console.log([-2,-1,0,1,2].map(k=>DE.bqAt(r,f,k).join(',')));
