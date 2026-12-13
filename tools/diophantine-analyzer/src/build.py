# Build the single-file page.
#   python3 build.py [out.html]   claude.ai artifact (default build/index.html): Mordell table inlined
#   python3 build.py --site       affinemess.com applet, written to <repo>/diophantine-analyzer.html: the Mordell
#                                 table is fetched from data/ (gzip) at load time, KaTeX comes from the site's own copy
# Inlines engine.js and app.js into app.html and injects the data tables from ../data/.
import json, os, sys, gzip
here = os.path.dirname(os.path.abspath(__file__))
args = [a for a in sys.argv[1:] if a != '--site']
site = '--site' in sys.argv[1:]
rd = lambda p: open(os.path.join(here, p)).read()
t, e, a = rd('app.html'), rd('engine.js').replace("if (typeof module !== 'undefined') module.exports = makeEngine;", ''), rd('app.js')
# The shared exact-arithmetic engine, lib/algebraic.js (one source for the whole site): pasted into makeEngine in place
# of the loader, so the page and its workers carry it and the claude.ai artifact stays a single file. The copy is taken
# at build time, so a change to lib/algebraic.js reaches the Analyzer at its next build, after its tests and benchmark;
# tests/lib_sync_test.py fails while a built page carries an older copy.
import re
lib = open(os.path.join(here, '..', '..', '..', 'lib', 'algebraic.js')).read().replace('</script', '<\\/script')  # the file's header comment shows a script tag
assert e.count('/*__ALGEBRAIC__*/') == 1 and e.count('/*__END_ALGEBRAIC__*/') == 1
i, j = e.index('/*__ALGEBRAIC__*/'), e.index('/*__END_ALGEBRAIC__*/') + len('/*__END_ALGEBRAIC__*/')
e = e[:i] + '/*__ALGEBRAIC__*/(function () { const module = { exports: {} };\n' + lib + '\nreturn module.exports; })()/*__END_ALGEBRAIC__*/' + e[j:]
print('shared engine lib/algebraic.js', re.search(r"const VERSION = '([^']+)'", lib).group(1))
assert '</script' not in e and '</script' not in a
# Build stamp, shown at the top of the About drawer: the date the sources last changed and a short hash of them, so
# anyone can tell which build a page is (the site's footer version counts changes to the website, not to this applet).
import hashlib, subprocess, datetime
srcs = ['app.html', 'engine.js', 'app.js']
def _git(*c):
    try: return subprocess.run(['git', *c], cwd=here, capture_output=True, text=True).stdout.strip()
    except Exception: return ''
day = datetime.date.today().isoformat() if _git('status', '--porcelain', '--', *srcs) else (_git('log', '-1', '--format=%cs', '--', *srcs) or datetime.date.today().isoformat())
stamp = day + ' · ' + hashlib.sha256((t + e + a).encode()).hexdigest()[:6]
assert t.count('<!--__BUILD__-->') == 1
t = t.replace('<!--__BUILD__-->', stamp); print('build', stamp)
data = os.path.join(here, '..', 'data')
def load(f): return json.load(gzip.open(f, 'rt') if f.endswith('.gz') else open(f))
mfiles = [f for f in os.listdir(data) if f.startswith('mordell') and (f.endswith('.json') or f.endswith('.json.gz'))]
tabs = {f: load(os.path.join(data, f)) for f in mfiles}
mf = max(tabs, key=lambda f: tabs[f]['N']) if tabs else None
if mf and site:
    a = a.replace('/*__MORDELL_URL__*/null', json.dumps('tools/diophantine-analyzer/data/' + mf))
    print('mordell table fetched from', mf)
elif mf:
    mt = tabs[mf]; d = {}
    for k, v in mt['points'].items():
        flat = []
        for x, y in v['p']: flat += [x if abs(x) < 2**53 else str(x), y if abs(y) < 2**53 else str(y)]
        d[k] = [v['r'], v['t'], v['m'], flat] + ([v['g'], v['T']] if 'g' in v else [])
    a = a.replace('/*__MORDELL__*/null', json.dumps({'N': mt['N'], 'd': d}, separators=(',', ':')))
    print('mordell table', len(d), 'entries, fails', len(mt['fails']))
if site and mf:  # the page converts the raw table itself; that only works while every point fits a double
    assert all(abs(c) < 2**53 for v in tabs[mf]['points'].values() for p in v['p'] for c in p)
# PARI/GP (WebAssembly): the site loads it from its own folder, the artifact from the site
a = a.replace('/*__PARI_BASE__*/null', json.dumps('tools/diophantine-analyzer/pari/') if site else 'null')  # claude.ai blocks fetches to other hosts, so the artifact shows the GP code as text only)
# full text files of the huge Bremner-Macleod solutions: the artifact links to the site's copies
a = a.replace('/*__BM_FILES__*/null', json.dumps(('' if site else 'https://affinemess.com/') + 'tools/diophantine-analyzer/data/bremner/'))
xd = os.path.join(data, 'mordell-ext')  # extension shards (sage/mordell_merge_ext.py), loaded on first use
xf = sorted(f for f in os.listdir(xd) if f.endswith('.json.gz')) if os.path.isdir(xd) else []
if xf:
    xs = [load(os.path.join(xd, f)) for f in xf]; step = xs[0]['N'] - xs[0]['lo']
    assert [f for f in xf] == ['%02d.json.gz' % i for i in range(len(xf))] and all(x['lo'] == xs[0]['lo'] + i * step and x['N'] == x['lo'] + step for i, x in enumerate(xs))
    ext = {'lo': xs[0]['lo'], 'N': xs[-1]['N'], 'step': step}
    if site: ext['url'] = 'tools/diophantine-analyzer/data/mordell-ext/'
    else:  # the artifact cannot fetch: inline the shards without generators and torsion points (gzip, base64)
        import base64, io
        def slim(x):
            doc = {'lo': x['lo'], 'N': x['N'], 'points': {k: {'p': v['p'], 'r': v['r'], 't': v['t'], 'm': v['m']} for k, v in x['points'].items()}}
            buf = io.BytesIO()
            with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, compresslevel=9) as g: g.write(json.dumps(doc, separators=(',', ':')).encode())
            return base64.b64encode(buf.getvalue()).decode()
        ext['b64'] = [slim(x) for x in xs]
    a = a.replace('/*__MORDELL_EXT__*/null', json.dumps(ext, separators=(',', ':')))
    print('mordell extension', ext['lo'], '< |k| <=', ext['N'], len(xf), 'shards,', sum(len(x['points']) for x in xs), 'curves, fails', sum(len(x['fails']) for x in xs))
bm = os.path.join(data, 'bremner200.json')
if os.path.exists(bm):
    rows = load(bm); keep = ['N', 'a2', 'a4', 'rank', 'proved', 'rankProof', 'saturation', 'gens', 'torsion', 'torsion_order', 'smallest']
    slim = [{k: r[k] for k in keep if k in r} for r in rows]
    # The minimality certificate (certs/bremner/certify.py) is bound to the table: a row gets its certificate only while the
    # row's key (a hash of its data, certs/bremner/rowkey.py) is the one the certificate was computed for. A row without one
    # is shown as a candidate, not as the smallest solution.
    cf, bound = os.path.join(data, 'bremner200-cert.json'), 0
    if os.path.exists(cf):
        sys.path.insert(0, os.path.join(here, '..', 'certs', 'bremner'))
        from rowkey import rowkey
        cert = load(cf)
        for r, o in zip(rows, slim):
            m = cert['minima'].get(str(r['N']))
            if m and m['key'] == rowkey(r) and r['smallest'] and m['k'] == r['smallest']['k']:
                o['cert'] = {'buffer': m['buffer'], 'window': m['window'], 'vectors': m['vectors'], 'orbits': m['positive_orbits'], 'rivals': [x['max_digits'] for x in m['rivals']]}
                bound += 1
            elif r.get('smallest'): print('WARNING: no matching minimality certificate for N =', r['N'], '(rerun certs/bremner/certify.py --write)')
    a = a.replace('/*__BREMNER__*/null', json.dumps(slim, separators=(',', ':')))
    print('bremner table', len(rows), 'curves,', bound, 'minimality certificates bound')
ec = os.path.join(data, 'ec', 'manifest.json')
if os.path.exists(ec):  # curve database (Cremona's tables): fetched one small file per curve; the artifact asks the site for it
    # site: the full table (its own repo), then the small one here. Artifact: claude.ai blocks fetches to other hosts, so the
    # small table is published with the page as its own files, ec/<name> (publish data/ec/* as ec/*)
    a = a.replace('/*__ECDATA_URLS__*/null', json.dumps(['https://alonamit1729.github.io/affinemess-ecdata/', 'tools/diophantine-analyzer/data/ec/'] if site else ['ec/']))
    if not site and not args:  # build/ec: the same shards as plain .json (claude.ai serves no .gz), manifest marked "plain"
        ed = os.path.join(here, '..', 'build', 'ec'); os.makedirs(ed, exist_ok=True)
        for f in os.listdir(os.path.dirname(ec)):
            src = os.path.join(os.path.dirname(ec), f)
            b = (json.dumps(dict(json.load(open(src)), plain=True)) if f == 'manifest.json' else gzip.open(src, 'rt').read()).encode()
            dst = os.path.join(ed, f[:-3] if f.endswith('.gz') else f)
            if not os.path.exists(dst) or open(dst, 'rb').read() != b: open(dst, 'wb').write(b)
    print('curve database:', json.load(open(ec))['curves'], 'curves, conductor below', json.load(open(ec))['conductor_below'])
gc = os.path.join(data, 'gg-classification.json.gz')
if os.path.exists(gc):  # Grechuk-Go classification lookup: fetched on the site, inlined (gzip, base64) in the artifact
    if site: a = a.replace('/*__GGCLASS_URL__*/null', json.dumps('tools/diophantine-analyzer/data/gg-classification.json.gz'))
    else:
        import base64
        a = a.replace('/*__GGCLASS__*/null', json.dumps(base64.b64encode(open(gc, 'rb').read()).decode()))
    print('classification table', os.path.getsize(gc), 'bytes gz')
out = t.replace('/*__ENGINE__*/', e).replace('/*__APP__*/', a)
if site:
    css = '<link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.css" onload="window.__katexCss=1;window.dispatchEvent(new Event(\'katex-ready\'))">'
    assert css in out
    out = out.replace(css, css.replace('https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.css', 'quora/katex/katex.min.css').replace('">', '" onerror="this.onerror=null;this.href=\'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.css\'">'))
    cdn = '<script src="https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.js" defer onload="window.dispatchEvent(new Event(\'katex-ready\'))"></script>'
    assert cdn in out
    out = out.replace(cdn, """<script>
(function () { // KaTeX: the site's own copy first, then cdnjs
  var urls = ['quora/katex/katex.min.js', 'https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.js'];
  (function next(i) {
    if (i >= urls.length) return;
    var s = document.createElement('script'); s.src = urls[i];
    s.onload = function () { window.dispatchEvent(new Event('katex-ready')); };
    s.onerror = function () { s.remove(); next(i + 1); };
    document.head.appendChild(s);
  })(0);
})();
</script>""")
dst = args[0] if args else os.path.join(here, '..', '..', '..', 'diophantine-analyzer.html') if site else os.path.join(here, '..', 'build', 'index.html')
os.makedirs(os.path.dirname(os.path.abspath(dst)), exist_ok=True)
old = open(dst).read() if os.path.exists(dst) else None
if old != out: open(dst, 'w').write(out)
print(len(out), 'bytes ->', os.path.abspath(dst), '' if old != out else '(unchanged)')
