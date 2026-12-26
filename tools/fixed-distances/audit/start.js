/* Checks that every family card starts its motion at the set whose distances and coordinates it prints; needs Playwright and
   the site served on port 8765:  node start.js 5,5 6,6 6,7 ...   (the cells with families; under a minute for all)
   Per cell: the largest difference of a distance / diameter between the printed coordinates and the drawing, the first moment
   of the motion and the start of the loop, and of the printed ratios. Cards off by more than 0.002 are listed after "!!". */
const {chromium}=require('playwright');const cells=process.argv.slice(2);
(async()=>{const b=await chromium.launch();const jobs=[...cells];
const run=async()=>{for(let c;c=jobs.shift();){const [n,d]=c.split(',');const p=await b.newPage({viewport:{width:1200,height:800}});p.on('pageerror',e=>console.log(c,'ERR',e.message));
 await p.addInitScript(()=>{window.requestAnimationFrame=()=>1;window.IntersectionObserver=class{constructor(cb){this.cb=cb}observe(t){setTimeout(()=>this.cb([{isIntersecting:true,target:t}]),0)}unobserve(){}disconnect(){}}});
 await p.goto(`http://localhost:8765/fixed-distances.html#n${n}d${d}`);await p.waitForSelector('.fd-card.flex',{timeout:60000});
 let last=-1;for(let g=0;g<8;g++){await p.waitForTimeout(1500);const [f,all]=await p.evaluate(()=>[document.querySelectorAll('.fd-card.flex').length,document.querySelectorAll('.fd-card').length]);if(f===last||f<all){break}last=f;const m=await p.$('.fd-more button');if(!m)break;await m.click();}
 await p.waitForFunction(()=>[...document.querySelectorAll('.fd-card.flex')].every(e=>e._model),null,{timeout:20000}).catch(()=>console.log(c,'cards without model'));
 const r=await p.evaluate(async()=>{const out=[];for(const e of document.querySelectorAll('.fd-card.flex')){const m=e._model,num=+e.dataset.card+1;if(!m){out.push({num,none:1});continue}
   if(m.asked)await m.asked;const it=m.it,C=it.coords.map(q=>[+q[0],+q[1]]),D=P=>{const o=[];for(let i=0;i<P.length;i++)for(let j=i+1;j<P.length;j++)o.push(Math.hypot(P[i][0]-P[j][0],P[i][1]-P[j][1]));const w=Math.max(...o);return o.map(x=>x/w)};
   const dc=D(C),xy=P=>P.map(q=>[q.x,q.y]),df=a=>Math.max(...a.map((x,i)=>Math.abs(x-dc[i])));
   const q=m.tour?m.tour(0):null;const s=[...new Set(dc.map(x=>x.toFixed(6)))].map(Number).sort((a,b)=>a-b);const R=it.ratios.map(Number);const u=s.filter((x,i)=>!i||x-s[i-1]>2e-5).map(x=>x/s[0]);
   const sr=[...R].sort((a,b)=>a-b);const rr=sr.length===u.length?Math.max(...sr.map((x,i)=>Math.abs(x-u[i])/u[i])):9;
   out.push({num,draw:df(D(m.draw)),start:q&&q.P?df(D(xy(q.P))):null,loop:m.loop?df(D(xy(m.loop.at(0).P))):-1,rat:isNaN(rr)?it.ratios.join():rr,global:!(m.line||m.round),mv:m.moving});}return out});
 const mx=k=>r.reduce((t,x)=>typeof x[k]==='number'?Math.max(t,x[k]):t,-1);
 console.log(c,'n='+r.length,'drawing',mx('draw').toExponential(1),'start',mx('start').toExponential(1),'loopstart',mx('loop').toExponential(1),'ratios',mx('rat').toExponential(1));
 for(const x of r)if(x.none||x.start===null||x.draw>2e-3||x.start>2e-3||!(x.rat<2e-3)||x.global||!x.mv)console.log('  !!',c,JSON.stringify(x));await p.close()}};
await Promise.all([run(),run(),run(),run()]);await b.close()})()
