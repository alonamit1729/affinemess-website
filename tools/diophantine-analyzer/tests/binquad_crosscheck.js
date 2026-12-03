const fs=require('fs'); const src=fs.readFileSync(require('path').join(__dirname,'..','src','engine.js'),'utf8'); const DE=(new Function(src+'\nreturn makeEngine();'))();
let seed = Number(process.argv[2]||1); const rnd = (lo,hi) => { seed = (seed*1103515245+12345) % 2147483648; return lo + seed % (hi-lo+1); };
const B = 60n; let bad = 0, tested = 0, kinds = {}, maxFam = 0, maxEq = "";
const sz = p => { const a = p[0]<0n?-p[0]:p[0], b=p[1]<0n?-p[1]:p[1]; return a>b?a:b; };
for (let it = 0; it < Number(process.argv[3]||400); it++) {
  const co = Array.from({length:6}, () => BigInt(rnd(-6,6))); const [a,b,c,d,e,f] = co;
  const D = b*b-4n*a*c; if (D < 0n || (a===0n&&b===0n&&c===0n)) continue;
  const t0=Date.now(); const r = DE.solveBinQuad({a,b,c,d,e,f}, {forceLocal: process.env.FL==="1"}); const dt=Date.now()-t0; if (dt>500) console.log("SLOW", dt, co.join(" "), r && r.kind, r && r.L); if (!r) { kinds.fail=(kinds.fail||0)+1; continue; }
  kinds[r.kind]=(kinds[r.kind]||0)+1; tested++;
  const t1=Date.now();
  const F = (x,y) => a*x*x+b*x*y+c*y*y+d*x+e*y+f;
  const brute = new Set(); for (let x=-B;x<=B;x++) for (let y=-B;y<=B;y++) if (F(x,y)===0n) brute.add(x+','+y);
  const mine = new Set(); const addp = p => { if (p && sz(p) <= B) { if (F(p[0],p[1])!==0n) { console.log('NOT A SOLUTION', co.join(' '), p.join(',')); bad++; } mine.add(p.join(',')); } };
  r.points.forEach(addp);
  for (const fm of r.families) { const rng = fm.type==='orbit' ? 10 : 400; for (let k=-rng;k<=rng;k++) addp(DE.bqAt(r, fm, k)); }
  if (Date.now()-t1>1000) console.log("SLOWTEST", Date.now()-t1, co.join(" "), r.kind, r.L, r.families.length);
  if (r.families.length > maxFam) { maxFam = r.families.length; maxEq = co.join(" ") + " L=" + r.L + " D=" + r.D + " N=" + r.N; }
  const miss = [...brute].filter(x=>!mine.has(x)), extra=[...mine].filter(x=>!brute.has(x));
  if (miss.length || extra.length) { bad++; console.log('MISMATCH', co.join(' '), r.kind, 'missing', miss.slice(0,5), 'extra', extra.slice(0,5)); }
}
console.log("tested", tested, "bad", bad, kinds, "maxFam", maxFam, maxEq);
