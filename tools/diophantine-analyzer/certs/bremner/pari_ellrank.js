// Rank bounds and a saturation check from PARI/GP (the WebAssembly build the Analyzer ships, tools/diophantine-analyzer/pari)
// for every Bremner-Macleod curve E_N in data/bremner200.json. Writes certs/bremner/pari_ellrank.json.
// certify.py uses this file only for the rows that its own descent and L-value proofs do not settle (N = 1 and 125).
//   node certs/bremner/pari_ellrank.js
const fs = require('fs'), path = require('path');
(async () => {
  const root = path.join(__dirname, '..', '..');
  const run = await require(path.join(root, 'tests', 'pari_node.js'))();
  const rows = JSON.parse(fs.readFileSync(path.join(root, 'data', 'bremner200.json'), 'utf8'));
  const version = (run('print(version())').match(/\[(\d+), (\d+), (\d+)\]/) || []).slice(1).join('.');
  const out = [];
  for (const r of rows) {
    const gens = '[' + r.gens.map(g => `[${g[0]},${g[1]}]`).join(',') + ']';
    // ellrank(E, effort, known points) returns [lower bound, upper bound, a bound on the 2-rank of Sha, points found].
    // ellsaturation(E, G, 100) enlarges G until it is saturated at every prime up to 100: an unchanged regulator means G already was.
    const code = `{my(E=ellinit([0,${r.a2},0,${r.a4},0]),G=${gens},v=ellrank(E,1,G),S,sat); S=if(#G,ellsaturation(E,G,100),[]); sat=if(#G, abs(matdet(ellheightmatrix(E,S))-matdet(ellheightmatrix(E,G)))<1e-9, 1); print("R ",v[1]," ",v[2]," ",sat," ",elltors(E)[1])}`;
    const m = /^R (\d+) (\d+) (\d) (\d+)/m.exec(run(code));
    if (!m) throw new Error('PARI gave no answer for N = ' + r.N);
    out.push({ N: r.N, lower: +m[1], upper: +m[2], saturated100: +m[3] === 1, torsion: +m[4] });
  }
  fs.writeFileSync(path.join(__dirname, 'pari_ellrank.json'), JSON.stringify({ pari: version, command: 'ellrank(E, 1, gens); ellsaturation(E, gens, 100); elltors(E)', rows: out }) + '\n');
  console.log('PARI', version, out.length, 'curves; bounds agree on', out.filter(r => r.lower === r.upper).length);
})();
