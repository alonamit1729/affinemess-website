#!/usr/bin/env node
'use strict';
// Read-only rendering tests. This evaluates the real prose functions with minimal
// state, without a browser or application initialization.
const fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
if(!process.argv[2])throw new Error('Usage: node proof-prose-regressions.cjs /path/to/src/app.js');
const appPath=path.resolve(process.argv[2]),source=fs.readFileSync(appPath,'utf8');
const first=source.indexOf('function fibWhy(o, f) {');
const second=source.indexOf('function fibApply(P, o) {',first);
const third=source.indexOf('function fibCard() {',second);
const end=source.indexOf('// rational points on one quadratic equation',third);
if([first,second,third,end].some(x=>x<0))throw new Error('Rendering hooks changed; review tests.');
const context={S:{cons:{positive:true},fibPending:false,P:{}},DE:{solTex:v=>'('+v.join(',')+')'},
  badge:()=>'',richInline:x=>x,refItem:()=>''};
vm.createContext(context);
vm.runInContext(source.slice(first,second)+'\n'+source.slice(third,end),context,{filename:appPath});
let passed=0,failed=0;
const test=(name,fn)=>{try{fn();passed++;console.log('PASS',name);}catch(e){failed++;console.log('FAIL',name,e.message);}};
const requireTrue=(v,msg)=>{if(!v)throw new Error(msg);};
test('denominator exclusions must not be described as cofinite for every rational fibre',()=>{
  const f={route:'singular',fibre:'w = 2\\,x',base:0,strict:1,generated:1,from:null};
  const text=context.fibWhy({shape:'proj'},f);
  requireTrue(!/all but finitely many of them are solutions/i.test(text),text);
});
test('unconfirmed smoothness must not be described as proved singularity',()=>{
  context.S.cons={};
  context.S.fib={applicable:true,status:'noconfirmed',shape:'proj',nPencils:1,nEll:1,nRat:0,
    counts:{cubic:1},ellPencils:[],stats:{fibres:1,genus1:0,withPoint:0,torsionOnly:0,rational:0},found:[],timedOut:false};
  const text=context.fibCard();
  requireTrue(!/every section examined was singular/i.test(text),
    'Current rendering calls every examined section singular although smoothness may be unknown.');
});
console.log(JSON.stringify({suite:'proof prose',app:appPath,passed,failed}));
process.exitCode=failed?1:0;
