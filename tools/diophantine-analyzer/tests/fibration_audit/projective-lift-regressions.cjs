#!/usr/bin/env node
'use strict';
// Read-only regression: probe the actual userOf closure built by fibrationFinder.
// The in-memory hook bypasses the expensive fibrationCore search, not the lift.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const enginePath = path.resolve(process.argv[2] || '../sources/head_engine.js');
let source = fs.readFileSync(enginePath, 'utf8');
// Optional experiment: apply only the proposed lift correction in memory.
// This never writes the source, and is not the default regression mode.
if (process.argv.includes('--reference-fix')) {
  const before='const userOf = homog ? X => { const g = gcdAll(X); if (!g) return []; const w = X.map(x => x / g); return [lift(w.map(x => R(x))), lift(w.map(x => R(-x)))]; } :';
  const after='const userOf = homog ? X => { const r = lift(X.map(x => R(x))); const den = r.reduce((l,c) => blcm(l,c.d), 1n); const v = r.map(c => c.n*(den/c.d)); const g = gcdAll(v); if (!g) return []; const w = v.map(x => x/g); return [w.map(x => R(x)),w.map(x => R(-x))]; } :';
  if(source.split(before).length!==2)throw new Error('Reference-fix marker changed; review this test.');
  source=source.replace(before,after);
  console.log('REFERENCE FIX: changed only the lift in memory; the source file is untouched.');
}
const marker = 'function fibrationCore(P, F4, d, shape, names, userOf, seeds, opts) {';
if (source.split(marker).length !== 2) throw new Error('Instrumentation marker changed; review this test.');
const captured = [];
const context = { module: { exports: {} }, console,
  __auditCore: (P,F4,d,shape,names,userOf,seeds,opts) => {
    captured.push({P,F4,d,shape,names,userOf,seeds,opts});
    return {status:'nofibration',timedOut:false};
  }
};
vm.runInNewContext(source.replace(marker, marker + '\n  return globalThis.__auditCore(P,F4,d,shape,names,userOf,seeds,opts);'), context, {filename:enginePath});
const DE = context.module.exports();
const P = DE.buildProblem(['a^3+b^3+c^3+d^3=3968*e^3'], {
  domain:'Z',constraints:{positive:true,distinct:true,primitive:true}
});
DE.fibrationFinder(P, {timeMs:10000,seeds:[['2','6','10','14','1']]});
// Locate 2e=a by its rational linear map, independently of primitive scaling.
const ratios = v => v.map(x => DE.rstr(DE.rdiv(x,v[0]))).join(',');
const target = captured.find(c => c.names.join(',') === 'a,b,c,d' &&
  c.userOf([1n,3n,5n,7n]).some(v => ratios(v)==='1,3,5,7,1/2'));
if (!target) throw new Error('The prescribed slice 2e=a was not reached.');
let passed=0, failed=0;
const check = (label,fn) => { try {const detail=fn();console.log('PASS',label,detail||'');passed++;}
  catch(e){console.log('FAIL',label,e.message);failed++;} };
const requireTrue = (v,msg) => {if(!v)throw new Error(msg);};
const cube = x=>x*x*x;
check('independent arithmetic verifies the corrected primitive solution',()=>{
  const v=[2n,6n,10n,14n,1n];
  requireTrue(v.slice(0,4).reduce((s,x)=>s+cube(x),0n)===3968n*cube(v[4]),'equation');
  requireTrue(2n*v[4]===v[0] && v.every(x=>x>0n) && new Set(v.map(String)).size===5,'constraints');
  requireTrue(v[4]===1n,'gcd is one because the last entry is one');
});
check('actual lift produces a valid primitive integer representative',()=>{
  const outputs=target.userOf([1n,3n,5n,7n]);
  requireTrue(outputs.some(v=>DE.verify(P,v).ok),
    JSON.stringify(outputs.map(v=>({tuple:v.map(DE.rstr),verification:DE.verify(P,v)}))));
  requireTrue(outputs.some(v=>v.map(DE.rstr).join(',')==='2,6,10,14,1'),'expected positive canonical representative');
});
check('actual lift recovers an already integral seed after slicing',()=>{
  const outputs=target.userOf([2n,6n,10n,14n]);
  requireTrue(outputs.some(v=>v.map(DE.rstr).join(',')==='2,6,10,14,1'),
    'got '+JSON.stringify(outputs.map(v=>v.map(DE.rstr))));
});
// Independent proposed correction for q*v_i=p*v_j: lift as an integer vector,
// then divide by the gcd of ALL restored coordinates.
const gcd=(a,b)=>{a=a<0n?-a:a;b=b<0n?-b:b;while(b)[a,b]=[b,a%b];return a;};
const corrected=(X,p,q,j)=>{
  const v=X.map(x=>q*x);v.push(p*X[j]);const g=v.reduce(gcd,0n);
  if(g===0n)return [];const w=v.map(x=>x/g);return [w,w.map(x=>-x)];
};
check('proposed correction: denominator clearing, full gcd, scale and sign invariance',()=>{
  let count=0;
  for(const X of [[1n,3n,5n,7n],[2n,6n,10n,14n],[2n,3n,5n,7n],[-2n,3n,-5n,7n],[0n,3n,5n,7n]])
  for(const [p,q] of [[0n,1n],[1n,1n],[-1n,1n],[2n,1n],[1n,2n],[2n,3n],[-3n,5n]])
  for(let j=0;j<4;j++){
    const a=corrected(X,p,q,j),b=corrected(X.map(x=>-6n*x),p,q,j);
    requireTrue(a.length===2 && a[0].reduce(gcd,0n)===1n,'primitive');
    requireTrue(q*a[0][4]===p*a[0][j],'slice equation');
    requireTrue(a[0].every((x,k)=>k===4 || x*X[j]===a[0][j]*X[k]),'projective class');
    requireTrue(a.map(v=>v.join(',')).sort().join('|')===b.map(v=>v.join(',')).sort().join('|'),'scaling');
    count++;
  }
  return count+' exact cases';
});
console.log(JSON.stringify({suite:'projective lift',engine:enginePath,passed,failed}));
process.exitCode=failed?1:0;
