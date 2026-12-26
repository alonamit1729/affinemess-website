/* Plays every family card of the page for 60 seconds of its own clock and measures how far it moves; needs Playwright, rec.json (cards.js)
   and the site served locally:  node motion.js [http://localhost:8765/] ['5,5 6,6'] [motion.json]
   Per card: mv largest displacement of a point (the card is 1 wide), sh largest change of a distance / diameter, maxstill longest
   standstill in seconds, min0 closest pair in the drawing. */
const {chromium}=require('playwright');const fs=require('fs');
const base=process.argv[2]||'http://localhost:8765/';const only=process.argv[3]?process.argv[3].split(' '):null;const outf=process.argv[4]||'motion.json';
(async()=>{const b=await chromium.launch();const out={};
const cells=only||[...new Set(Object.keys(JSON.parse(fs.readFileSync('rec.json'))).map(k=>k.split(',').slice(0,2).join(',')))];
for(const c of cells){const p=await b.newPage({viewport:{width:1200,height:800}});p.on('pageerror',e=>console.log(c,'ERR',e.message));
 await p.addInitScript(()=>{let now=0,q=[];performance.now=()=>now;window.requestAnimationFrame=f=>{q.push(f);return q.length};window.cancelAnimationFrame=()=>{};
  window.__step=dt=>{now+=dt;const r=q;q=[];r.forEach(f=>f(now))};
  window.IntersectionObserver=class{constructor(cb){this.cb=cb}observe(t){setTimeout(()=>this.cb([{isIntersecting:true,target:t}]),0)}unobserve(){}disconnect(){}}});
 const [n,d]=c.split(',');await p.goto(base+`fixed-distances.html#n${n}d${d}`);await p.waitForSelector('.fd-card');await p.waitForTimeout(1500);
 const fam=Object.keys(JSON.parse(fs.readFileSync('rec.json'))).filter(k=>k.startsWith(c+',')).length;
 for(let g=0;g<5;g++){const k=await p.$$eval('.fd-card.flex',e=>e.length);if(k>=fam)break;await p.click('.fd-more button');await p.waitForTimeout(1500);}
 await p.waitForTimeout(1500);
 const r=await p.evaluate(()=>{const C=[...document.querySelectorAll('.fd-card.flex')];const pos=el=>[...el.querySelectorAll('svg[role="img"] [data-p]')].filter(e=>e.tagName!=='text').map(e=>e.tagName==='circle'?[+e.getAttribute('cx'),+e.getAttribute('cy')]:(m=>[+m[1],+m[2]+0])(e.getAttribute('d').match(/^M(\S+) (\S+?)L/)));
   const D=P=>{const o=[];for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++)o.push(Math.hypot(P[i][0]-P[j][0],P[i][1]-P[j][1]));return o};
   const S=C.map(el=>{const P=pos(el),d=D(P),w=Math.max(...d);return {el,P0:P,d0:d.map(x=>x/w),w0:w,mv:0,sh:0,still:0,maxstill:0,last:P,near:0,T:0,min0:Math.min(...d),mm:9}});
   for(let k=0;k<300;k++){window.__step(200);for(const s of S){const P=pos(s.el),d=D(P),w=Math.max(...d);let m=0,l=0;P.forEach((p,i)=>{m=Math.max(m,Math.hypot(p[0]-s.P0[i][0],p[1]-s.P0[i][1]));l=Math.max(l,Math.hypot(p[0]-s.last[i][0],p[1]-s.last[i][1]))});
     s.mv=Math.max(s.mv,m);s.sh=Math.max(s.sh,...d.map((x,i)=>Math.abs(x/w-s.d0[i])));if(l<2e-3){s.still+=.2;s.maxstill=Math.max(s.maxstill,s.still)}else s.still=0;s.last=P;const mn=Math.min(...d);s.mm=Math.min(s.mm,mn);if(mn<0.03)s.near++;}}
   return S.map(s=>({num:+s.el.dataset.card+1,model:!!s.el._model,moving:!!(s.el._model&&s.el._model.moving),text:(s.el.querySelector('.play')||{}).textContent,mv:s.mv,sh:s.sh,maxstill:s.maxstill,min0:s.min0,w0:s.w0,near:s.near/300}))});
 for(const x of r)out[c+','+x.num]=x;console.log(c,r.length,'/',fam,'not moving',r.filter(x=>x.mv<1e-3).map(x=>x.num).join(' '));await p.close();fs.writeFileSync(outf,JSON.stringify(out));}
await b.close();})();
