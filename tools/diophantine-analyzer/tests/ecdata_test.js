// node tests/ecdata_test.js src/engine.js : the curve database (data/ec, Cremona's tables) against the engine.
// A row is found by the minimal model; its generators and integral points must check out on the curve, and a row that
// was tampered with must be refused (gensOk / intOk false) rather than believed.
const path = require('path'), fs = require('fs'), zlib = require('zlib');
const E = require(path.resolve(process.argv[2]))();
const dir = path.join(__dirname, '..', 'data', 'ec'); const man = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json')));
const fnv = s => { let h = 0x811c9dc5; for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; } return h; };
const look = key => JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, (fnv(key) % man.shards) + '.json.gz'))))[key] || null;
let fails = 0; const ok = (c, msg) => { if (!c) { fails++; console.log('FAIL', msg); } else console.log('ok  ', msg); };
const rep = (s, d, row) => { const P = E.buildProblem([s], { domain: d || 'Q' }); const r0 = E.cubicReport(P, { ms: 2000 }); const key = r0.min.a.join(','); const rw = row === undefined ? look(key) : row; return { key, row: rw, r: rw ? E.cubicReport(P, { ms: 2000, db: { key, row: rw } }) : r0 }; };
ok(man.row.join() === 'lmfdb_label,rank,rank_proven,analytic_rank,torsion_structure,generators,sha_an,integral_x', 'manifest: row layout');
{ const { r } = rep('y^2+y=x^3+x^2-2x', 'Z'); const d = r.db;
  ok(d && d.label === '389.a1' && d.conductor === '389' && d.rank === 2 && d.rankProven && d.arank === 2, '389.a1: label, conductor, rank 2 proven');
  ok(d.gensOk && d.intOk && d.intMap && d.basisIsDb && r.rankEst === 2, '389.a1: generators and integral points check out; the basis is the database\'s');
  ok(d.intpts.length === 20 && d.intpts.every(q => q.integral), '389.a1: 20 integral points, all integer solutions of the equation');
  ok(r.points.every(q => q.order === 1 || q.label || q.rel), '389.a1: every point found is a combination of the generators'); }
{ const { r } = rep('x^3+y^3=7'); const d = r.db;
  ok(d && d.label === '441.d1' && d.rank === 1 && d.gens[0].user.join() === '2,-1', 'x^3 + y^3 = 7 is 441.d1; its generator is (2, -1) on the cubic');
  ok(d.intMap === false, 'x^3 + y^3 = 7: the map to the model has denominators, so its integral points do not bound the integer solutions'); }
{ const { r } = rep('y^2=x^3-x'); ok(r.db && r.db.label === '32.a3' && r.db.rank === 0 && r.db.tors.join() === '2,2' && r.tors.pts.length === 3, 'y^2 = x^3 - x is 32.a3: rank 0, torsion Z/2 x Z/2 (agrees with Nagell-Lutz)'); }
{ const { r } = rep('y^2=x^3-4x+4', 'Z'); ok(r.db && r.db.label === '88.a1' && r.db.intpts.length === 14 && r.db.intMap, '88.a1: 14 integral points'); }
{ const { r } = rep('x^3+y^3+z^3=3xyz+5z^3'); ok(r.db && r.db.label === '90.b4' && r.db.rank === 0 && !r.db.intMap, 'a ternary cubic form: 90.b4, rank 0'); }
{ const { r } = rep('y^2=x^3+17x+5'); ok(!r.db, 'y^2 = x^3 + 17x + 5 (conductor 325232): not in a table that stops at ' + man.conductor_below + (man.conductor_below > 325232 ? ' ??' : '')); }
{ const { r } = rep('y^2=x^3-x^2-1665x+26657'); ok(r.db && r.db.label === '9920.z2' || (r.db && r.db.gensOk && r.db.gens[0].min.join() === '223/9,8/27'), '9920bc2: a generator with a denominator, (223/9, 8/27), checks out'); }
// tampering
{ const g = rep('y^2+y=x^3+x^2-2x', 'Z'); const bad = JSON.parse(JSON.stringify(g.row)); bad[5][1] = [1, 1, 1];
  const r = rep('y^2+y=x^3+x^2-2x', 'Z', bad).r; ok(r.db && r.db.gensOk === false, 'a generator that is not on the curve is refused');
  const bad2 = JSON.parse(JSON.stringify(g.row)); bad2[7].push(7); ok(rep('y^2+y=x^3+x^2-2x', 'Z', bad2).r.db.intOk === false, 'an integral x with no point above it is refused');
  const bad3 = JSON.parse(JSON.stringify(g.row)); bad3[5].pop(); ok(rep('y^2+y=x^3+x^2-2x', 'Z', bad3).r.db.gensOk === false, 'fewer generators than the rank is refused');
  const P = E.buildProblem(['y^2=x^3-x'], { domain: 'Q' }); ok(!E.cubicReport(P, { ms: 500, db: { key: g.key, row: g.row } }).db, 'a row for another curve is ignored'); }
// every curve of one shard: generators and integral points lie on their curves
{ const sh = JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dir, '0.json.gz')))); let n = 0, bad = 0;
  for (const [key, row] of Object.entries(sh)) { const [a1, a2, a3, a4, a6] = key.split(',').map(BigInt); n++;
    const on = (x, y, z) => y * y + a1 * x * y * z + a3 * y * z ** 3n === x ** 3n + a2 * x * x * z * z + a4 * x * z ** 4n + a6 * z ** 6n; // [x, y, z] means (x/z^2, y/z^3)
    if (row[5].length !== row[1] || !row[5].every(g => on(...g.map(BigInt)))) bad++;
    for (const x0 of row[7]) { const x = BigInt(x0), b = a1 * x + a3, D = b * b + 4n * (x * x * x + a2 * x * x + a4 * x + a6); if (D < 0n) { bad++; continue; } let s = BigInt(Math.floor(Math.sqrt(Number(D)))); while (s * s > D) s--; while ((s + 1n) * (s + 1n) <= D) s++; if (s * s !== D) bad++; } }
  ok(n > 1000 && bad === 0, `shard 0: ${n} curves, every generator and integral x checks out`); }
// a row of the second table (the LMFDB's curves of conductor 500000 and more; same layout): 1129211.a1, rank 4
{ const row = ['1129211.a1', 4, 1, 4, [], [[2, 5, 1], [1, 6, 1], [3, 5, 1], [-3, 9, 1]], 1, [-5, -4, -3, -2, 1, 2, 3, 5, 8, 10, 12, 18, 32, 87, 116, 141, 205, 331, 366, 607, 1888, 4838]];
  const { key, r } = rep('y^2+y=x^3-19x+60', 'Z', row); const d = r.db;
  ok(key === '0,0,1,-19,60' && r.min.cond === '1129211' && r.min.condPrime, '1129211.a1: the key is the minimal model, and the Analyzer finds the prime conductor itself');
  ok(d && d.conductor === '1129211' && d.rank === 4 && d.rankProven && d.gensOk && d.intOk && d.intMap, '1129211.a1 (LMFDB table): rank 4, generators and integral points check out');
  ok(d.intpts.length === 44 && d.intpts.every(q => q.integral), '1129211.a1: 44 integral points, all integer solutions'); }
console.log(fails ? fails + ' FAILED' : 'all passed'); process.exit(fails ? 1 : 0);
