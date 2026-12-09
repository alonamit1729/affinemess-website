# Merge shard and retry output (JSON lines from mordell_shard.py / mordell_retry.py) for LO < |k| <= HI into the
# extension shards the Analyzer loads on demand: data/mordell-ext/NN.json.gz, shard NN holding
# LO + NN*STEP < |k| <= LO + (NN+1)*STEP. Plain Python (no Sage); every point is rechecked exactly.
#   python3 mordell_merge_ext.py out_dir shard0.jsonl shard1.jsonl ... retry.jsonl
import sys, json, gzip, os, io
LO, HI, STEP = 10000, int(os.environ.get('HI', '150000')), 10000
out = sys.argv[1]; pts, fails = {}, {}
for f in sys.argv[2:]:
    for line in open(f):
        try: r = json.loads(line)
        except Exception: continue  # a line cut off by a restart
        k = r.pop('k')
        if 'fail' in r:
            if k not in pts: fails[k] = r['fail']
        else:
            for x, y in r['p']: assert y * y == x ** 3 + k, (k, x, y)
            pts[k] = r; fails.pop(k, None)
want = [s * m for m in range(LO + 1, HI + 1) for s in (1, -1)]
missing = [k for k in want if k not in pts and k not in fails]
print('curves', len(pts), 'fails', len(fails), 'not yet computed', len(missing))
big = lambda c: c if abs(c) < 2 ** 53 else str(c)  # the page reads JSON numbers as doubles
os.makedirs(out, exist_ok=True); total = 0
for i in range((HI - LO) // STEP):
    lo, hi = LO + i * STEP, LO + (i + 1) * STEP
    ks = [k for k in sorted(pts) if lo < abs(k) <= hi]
    if not ks: continue
    doc = {'lo': lo, 'N': hi,
           'points': {str(k): dict(pts[k], p=[[big(x), big(y)] for x, y in pts[k]['p']]) for k in ks},
           'fails': {str(k): fails[k] for k in sorted(fails) if lo < abs(k) <= hi}}
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode='wb', mtime=0, compresslevel=9) as g: g.write(json.dumps(doc, separators=(',', ':')).encode())
    path = os.path.join(out, '%02d.json.gz' % i); data = buf.getvalue(); total += len(data)
    if not os.path.exists(path) or open(path, 'rb').read() != data: open(path, 'wb').write(data)
    print(path, len(ks), 'curves', len(doc['fails']), 'fails', len(data), 'bytes')
print('total bytes', total)
