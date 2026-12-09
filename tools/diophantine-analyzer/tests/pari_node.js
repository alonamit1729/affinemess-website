// Run GP code in the WebAssembly PARI exactly as the page's worker does (node). Usage: const run = await require('./pari_node.js')();
const fs = require('fs'), path = require('path'), zlib = require('zlib');
module.exports = async function () {
  const dir = path.join(__dirname, '..', 'pari');
  const createPari = require(path.join(dir, 'pari.js'));
  let out = [];
  const M = await createPari({ wasmBinary: zlib.gunzipSync(fs.readFileSync(path.join(dir, 'pari.wasm.gz'))), print: s => out.push(s), printErr: s => out.push(s) });
  let size = 64; M._am_init(size << 20);
  const ev = M.cwrap('am_eval', 'string', ['string']);
  ev(fs.readFileSync(path.join(dir, 'am.gp'), 'utf8'));
  return code => { for (;;) { out = []; const r = ev(code); const txt = out.join('\n') + (r ? '\n' + r : '');
    if (/the PARI stack overflows/.test(txt) && size < 1024) { size *= 4; M._am_setsize(size << 20); continue; } return txt; } };
};
