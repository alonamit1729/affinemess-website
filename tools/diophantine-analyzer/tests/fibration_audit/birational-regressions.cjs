#!/usr/bin/env node
'use strict';
// Read-only audit: inject test-only accessors into an in-memory copy of the engine.
// Usage: node birational_regressions.js /path/to/engine.js
// No dependency, network call, or write to the supplied engine.
const fs = require('fs'), path = require('path'), vm = require('vm');
const sourcePath = path.resolve(process.argv[2] || path.join(__dirname,'../sources/head_engine.js'));
let source = fs.readFileSync(sourcePath, 'utf8');
function inject(needle, replacement) {
  if (source.split(needle).length !== 2) throw Error('Audit hook no longer uniquely matches: '+needle.slice(0,70));
  source = source.replace(needle, replacement);
}
inject('  // the pencils\n', '  if (opts.__audit) return { fibre, oddPart, restrict, planeCoords };\n  // the pencils\n');
inject("    return elliptic(K, kp => { const xv = backW(kp); return xv ? toPlane(xv[0], xv[1]) : null; }, pre, 'quartic');", "    if (opts.__audit) return { K, backW, fwdW, toPlane, fromPlane, E, r, s, p0, q0, V0, wp, dz, Sx, Aq, Bq, Cq, op, pdeg };\n    return elliptic(K, kp => { const xv = backW(kp); return xv ? toPlane(xv[0], xv[1]) : null; }, pre, 'quartic');");
inject('  // arithmetic\n', '  __auditCore: fibrationCore,\n  // arithmetic\n');
const sandbox = { module: { exports: {} }, console, Date, setTimeout, clearTimeout };
vm.runInNewContext(source, sandbox, { filename: sourcePath, timeout: 1000 });
const DE = sandbox.module.exports();

// Independent fraction and polynomial arithmetic (not the engine's helpers).
const abs=x=>x<0n?-x:x;
function gcd(a,b) { a=abs(a);b=abs(b);while(b){const t=a%b;a=b;b=t;}return a; }
function F(n,d=1n){n=BigInt(n);d=BigInt(d);if(!d)throw Error('zero denominator');if(d<0n){n=-n;d=-d;}const g=gcd(n,d);return {n:n/g,d:d/g};}
const zero=F(0), one=F(1), add=(a,b)=>F(a.n*b.d+b.n*a.d,a.d*b.d), sub=(a,b)=>F(a.n*b.d-b.n*a.d,a.d*b.d), mul=(a,b)=>F(a.n*b.n,a.d*b.d), div=(a,b)=>F(a.n*b.d,a.d*b.n), eq=(a,b)=>a.n*b.d===b.n*a.d;
const neg=a=>F(-a.n,a.d), pow=(a,k)=>F(a.n**BigInt(k),a.d**BigInt(k));
const ev=(a,x)=>a.reduceRight((v,c)=>add(mul(v,x),c),zero);
function pmul(a,b){const o=Array(a.length+b.length-1).fill(zero);a.forEach((x,i)=>b.forEach((y,j)=>o[i+j]=add(o[i+j],mul(x,y))));return o;}
function ppow(a,k){let p=[one];while(k--)p=pmul(p,a);return p;}
function feval(terms, pt){return terms.reduce((s,t)=>add(s,mul(F(t.c),t.e.reduce((p,k,i)=>mul(p,pow(pt[i],k)),one))),zero);}
function ratPlane(pt){const d=pt.reduce((l,x)=>l*x.d/gcd(l,x.d),1n);return pt.map(x=>x.n*(d/x.d));}
let checks=0;
function check(c,msg){checks++;if(!c)throw Error('FAIL: '+msg);}
const B=[[1n,0n,0n,0n],[0n,1n,0n,0n],[0n,0n,1n,0n]];
function core(equation,H=2){
  const P=DE.buildProblem([equation],{domain:'Q',constraints:{}});
  check(P.ok, 'parsed '+equation);check(P.vars.join(',')==='w,x,y,z','explicit variable order');
  // The engine sorts unknown names, so use a basis for x,y,z while setting w=0.
  const basis=[[0n,1n,0n,0n],[0n,0n,1n,0n],[0n,0n,0n,1n]];
  const C=DE.__auditCore(P,P.eqs[0].terms,P.eqs[0].deg,'proj',P.vars,X=>[X.map(x=>DE.R(x))],[],{__audit:true,H,timeMs:1000});
  return {P,C,basis,G:C.restrict(basis)};
}

// Yun squarefree decomposition, including nonmonic irreducible factors and scalars.
const base=core('y^2*z^2=x^4+x*z^3+z^4+w^4');
const factors=[[F(-2),one],[F(3),one],[one,zero,one],[F(2),one,F(2)]];
let decompositionCases=0;
for(const mults of [[1,1,1,1],[2,3,1,2],[3,2,2,1],[4,4,1,1],[0,0,0,0]]){
  for(const scalar of [F(3,5),F(-7,2),one]){
    let D=[scalar], odd=[one], square=[one];
    factors.forEach((f,i)=>{D=pmul(D,ppow(f,mults[i]));const monic=f.map(c=>div(c,f[f.length-1]));if(mults[i]%2)odd=pmul(odd,monic);square=pmul(square,ppow(monic,Math.floor(mults[i]/2)));});
    const out=base.C.oddPart(D.map(x=>DE.R(x.n,x.d)));
    check(out!==null,'squarefree factorization returned');
    check(out.D0.length===odd.length&&out.D0.every((x,i)=>eq(x,odd[i])),'odd factors exactly match multiplicity oracle');
    check(out.S.length===square.length&&out.S.every((x,i)=>eq(x,square[i])),'square factors exactly match multiplicity oracle');
    const back=pmul(pmul(out.S,out.S),out.D0).map(x=>mul(x,out.lead));
    check(back.length===D.length&&back.every((x,i)=>eq(x,D[i])),'factorization multiplies back independently');
    decompositionCases++;
  }
}

const equations=[
  {name:'nonzero base at infinity',eq:'y^2*z^2=x^4+x*z^3+z^4+w^4',H:2,zero:false,finite:false},
  {name:'nonzero finite base',eq:'y^2*z^2=2*x^4+x*z^3+z^4+w^4',H:2,zero:false,finite:true},
  {name:'zero finite base',eq:'y^2*z^2=x*(x-z)*(x-2*z)*(2*x-z)+w^4',H:1,zero:true,finite:true},
  {name:'zero base at infinity',eq:'4*(x^2+z^2)*y^2+4*(x*z^2+z^3)*y+z^4-3*x*z^3+w^4=0',H:1,zero:true,finite:false},
  {name:'A vanishes at a finite point',eq:'x^2*y^2+y*z^3+x^2*z^2+x*z^3+z^4+w^4=0',H:2,zero:false,finite:true},
  {name:'square factor S vanishes',eq:'y^2*z^4=x^2*(x^4+x*z^3+z^4)+w^6',H:2,zero:false,finite:false},
  {name:'vertical line component',eq:'(x-2*z)*(y^2*z-x^3-x*z^2-z^3)+w^4=0',H:2,zero:false,finite:true}
];
let pointCases=0, exceptionalCases=0;
for(const spec of equations){
  const {C,basis,G}=core(spec.eq,spec.H), maps=C.fibre(basis,[],true);
  check(maps.K&&maps.wp,'map test hook returned for '+spec.name);
  check((maps.V0===0n)===spec.zero,'selected zero/nonzero base: '+spec.name);
  check((maps.q0!==0n)===spec.finite,'selected finite/infinite base: '+spec.name);
  check(maps.pdeg===4,'branch divisor degree four: '+spec.name);
  check(maps.r*maps.q0-maps.s*maps.p0===1n,'SL2 coordinate transformation');
  // Verify the actual cubic coefficient list against the defining symbolic identity,
  // by evaluations at more independent x,s values than its degrees.
  for(const x of [F(-2),F(-1,2),zero,F(2,3),F(3)])for(const t of [F(-3),F(-1,3),zero,F(1,2),F(2)]){
    const k=feval(maps.K,[x,t,one]);
    if(maps.V0){
      const rhs=sub(ev(maps.E.map(x=>F(x)),x),pow(add(F(maps.V0),mul(x,t)),2));
      // Primitive K may have had a common coefficient divided out.
      const g=maps.K.reduce((a,b)=>gcd(a,b.c),0n);check(g===1n,'primitive cubic');
      // Recover the scaling from its coefficient of X*S^2, which is -1 before normalization.
      const c=maps.K.find(t=>t.e.join(',')==='1,2,0').c;
      check(eq(mul(x,k),mul(F(-c),rhs)),'nonzero-base cubic identity: '+spec.name);
    }else{
      const cubic=add(add(mul(F(maps.E[1]),pow(x,3)),mul(F(maps.E[2]),pow(x,2))),add(mul(F(maps.E[3]),x),F(maps.E[4])));
      check(eq(k,sub(pow(t,2),cubic)),'zero-base cubic identity: '+spec.name);
    }
  }
  for(const w of maps.wp){
    const kp=maps.fwdW(w);if(!kp){exceptionalCases++;continue;}
    check(feval(maps.K,kp.map(x=>F(x))).n===0n,'forward map lands on cubic');
    const xv=maps.backW(kp);if(!xv){exceptionalCases++;continue;}
    check(eq(pow(xv[1],2),ev(maps.dz.map(x=>F(x)),xv[0])),'back map lands on normalized quartic');
    if(w[1]!==0n){check(eq(xv[0],F(w[0],w[1]))&&eq(xv[1],F(w[2],w[1]*w[1])),'quartic-cubic round trip');}
    const pl=maps.toPlane(...xv);if(!pl){exceptionalCases++;continue;}
    check(feval(G,pl.map(x=>F(x))).n===0n,'back map lands on original fibre');
    const again=maps.fromPlane(pl);
    if(again)check(eq(again[0],xv[0])&&eq(again[1],xv[1]),'plane-double-cover round trip');
    else exceptionalCases++;
    pointCases++;
  }
  if(spec.name==='A vanishes at a finite point'){
    const pl=maps.toPlane(DE.R(0n),DE.R(1n));check(pl!==null&&pl[1]===-pl[2],'A=0 plus branch maps to y=-C/B=-1');
    check(maps.toPlane(DE.R(0n),DE.R(-1n))===null,'A=0 minus branch is excluded');
  }
  if(spec.name==='vertical line component'){
    check(feval(G,[F(2),F(3),F(1)]).n===0n,'point on removed vertical component is valid');
    check(maps.fromPlane([2n,3n,1n])===null,'vertical component is outside birational inverse');
    check(maps.toPlane(DE.R(2n),DE.R(3n))===null,'A=B=0 branch is safely rejected');
  }
  if(spec.name==='square factor S vanishes'){
    const p1=maps.toPlane(DE.R(0n),DE.R(1n)),p2=maps.toPlane(DE.R(0n),DE.R(-1n));
    check(p1&&p2&&p1.join(',')===p2.join(','),'normalization identifies branches at S=0');
    check(maps.fromPlane(p1)===null,'S=0 inverse explicitly excluded');
  }
}

// Degree d residual equation after removing a base-line factor: both original and
// residual identities are exact. No smoothness claim is inferred from degree alone.
{
 const {C,basis,G}=core('z*(y^2*z-x^3+x*z^2)+w^4=0');
 check(G.length>0&&G.every(t=>t.e[2]>=1),'base line is an exact factor');
 for(const pt of [[0n,0n,1n],[1n,0n,1n],[-1n,0n,1n]]){
   check(feval(G,pt.map(x=>F(x))).n===0n,'residual cubic point satisfies original section');
 }
}
console.log(JSON.stringify({engine:sourcePath,checks,decompositionCases,mapCases:equations.length,pointCases,exceptionalCases,status:'PASS'},null,2));
