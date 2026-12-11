#!/usr/bin/env node
'use strict';
// Read-only audit checks. Usage: node density_denominator_regressions.cjs /absolute/path/engine.js
// The one scoped probe adds an audit-only dispatch in memory; no source file is written.
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const enginePath = path.resolve(process.argv[2] || '../sources/head_engine.js');
const makeEngine = require(enginePath);
const DE = makeEngine();
const results = [];
function need(ok, message) { if (!ok) throw new Error(message); }
function check(name, fn) {
  const started = Date.now();
  try { const detail = fn(); results.push({name, ok: true, ms: Date.now()-started, detail}); }
  catch (error) { results.push({name, ok: false, ms: Date.now()-started, error: String(error.stack || error)}); }
}
const gcd = (a,b) => { a=a<0n?-a:a; b=b<0n?-b:b; while(b) [a,b]=[b,a%b]; return a; };
const gcdAll = v => v.reduce(gcd, 0n);
const tuple = (P, named) => P.vars.map(k => DE.R(BigInt(named[k])));
const cleared = ({w,x,y,z}) => x*x*w-y*z*z;

check('actual rational fibre: infinite excluded and surviving primitive families', () => {
  const P = DE.buildProblem(['(x^2*w-y*z^2)/(z-1)=0'], {domain:'Z', constraints:{positive:true}});
  need(P.ok, 'problem parse');
  const seed = tuple(P,{w:4,x:2,y:1,z:4}).map(DE.rstr);
  const out = DE.fibrationFinder(P,{timeMs:2000,seeds:[seed]});
  need(out.status === 'infinite', 'expected an infinitude certificate');
  const f = out.found.find(f => f.route === 'singular' && f.fibre === 'w = 2\\,x');
  need(!!f, 'expected actual returned fibre w=2x');
  need(f.strict>0 && f.sols.every(v=>DE.verify(P,v.map(DE.rParse)).ok), 'displayed points must verify');
  let excluded=0, surviving=0;
  for(let m=1n;m<=24n;m++) {
    const v={w:2n*m,x:m,y:2n*m*m*m,z:1n};
    need(cleared(v)===0n && gcdAll(Object.values(v))===1n, 'excluded family algebra/gcd');
    const r=DE.verify(P,tuple(P,v));
    need(!r.ok && r.why.length===1 && r.why[0]==='a denominator vanishes','excluded family verifier');
    excluded++;
  }
  for(let a=1n;a<=24n;a++) if(a%3n) {
    const v={w:18n*a,x:9n*a,y:2n*a*a*a,z:27n};
    need(cleared(v)===0n && gcdAll(Object.values(v))===1n, 'surviving family algebra/gcd');
    need(DE.verify(P,tuple(P,v)).ok,'surviving family verifier');
    surviving++;
  }
  return {status:out.status,route:f.route,fibre:f.fibre,excluded_samples:excluded,surviving_samples:surviving,
    interpretation:'Verdict correct. The all-but-finitely-many-solutions prose is false: excluded family exists for every m>=1; survivors for every a>0 coprime to 3.'};
});

check('primitive-representative exclusion is not an open projective condition', () => {
  const P=DE.buildProblem(['(x^2*w-y*z^2)/(z-1)=0'],{domain:'Z',constraints:{}});
  const limit={w:0n,x:0n,y:1n,z:0n};
  need(DE.verify(P,tuple(P,limit)).ok,'limit primitive tuple is allowed');
  for(let m=2n;m<=20n;m++) {
    const v={w:1n,x:m,y:m*m,z:1n};
    need(cleared(v)===0n && gcdAll(Object.values(v))===1n,'approaching sequence on surface');
    need(!DE.verify(P,tuple(P,v)).ok,'approaching primitive tuples excluded');
    // After division by y=m^2, this tends projectively to (0,0,1,0).
  }
  return {limit:['0','0','1','0'],variable_order:P.vars,
    interpretation:'Allowed limit has excluded primitive rational points arbitrarily close; direct openness of denominator exclusion after primitive normalization is false.'};
});

check('nonnegative boundary elliptic fibre: record whether the witness is recognized', () => {
  const original=fs.readFileSync(enginePath,'utf8');
  const marker='  // the pencils';
  need(original.split(marker).length===2,'unique scoped hook marker required');
  const instrumented=original.replace(marker,
    '  if (opts.auditPlane) return fibre(opts.auditPlane, seeds, true);\n'+marker);
  const context={module:{exports:{}},exports:{},console};
  vm.runInNewContext(instrumented,context,{filename:enginePath,timeout:10000});
  const E=context.module.exports();
  const P=E.buildProblem(['y^2*z-x^3+x*z^2-z^3+w^3=0'],{domain:'Z',constraints:{nonneg:true,primitive:true}});
  need(JSON.stringify(P.vars)===JSON.stringify(['w','x','y','z']),'coordinate order');
  const out=E.fibrationFinder(P,{timeMs:2000,seeds:[['0','1','1','1']],auditPlane:
    [[0n,1n,0n,0n],[0n,0n,1n,0n],[0n,0n,0n,1n]]});
  need(out.infinite===true && out.genus===1,'fibre must certify a point of infinite order');
  need(out.sols.length>0 && out.sols.every(v=>E.verify(P,v.map(E.rParse)).ok),'nonnegative primitive samples');
  need(Number.isInteger(out.strict) && out.strict>=0,'valid strict-witness counter');
  return {genus:out.genus,infinite:out.infinite,nonnegative_samples:out.sols.length,strict:out.strict,
    interpretation:out.strict===0 ? 'Known scoped missed opportunity: w=0 is identically zero, so strict positivity rejects this fibre. This is not an end-to-end failure.' : 'Boundary-witness improvement recognized: a relatively open nonnegative arc can be certified with w identically zero.'};
});

console.log(JSON.stringify({engine:enginePath,results},null,2));
process.exitCode=results.every(r=>r.ok)?0:1;
