# Merge the |k|<=1000 table, the 1000<|k|<=10000 shards and the retries; compare with von Kanel-Matschke integral points and ranks.
import json, sys
base = json.load(open('/home/claude/sage/mordell1000g.json'))
pts = {int(k): v for k, v in base['points'].items()}; fails = {int(k): v for k, v in base['fails'].items()}
for f in ['t1e4/shard0.jsonl', 't1e4/shard1.jsonl', 't1e4/retry.jsonl']:
    try: lines = open('/home/claude/sage/' + f).read().splitlines()
    except FileNotFoundError: continue
    for line in lines:
        r = json.loads(line); k = r.pop('k')
        if 'fail' in r:
            if k not in pts: fails[k] = r['fail']
        else: pts[k] = r; fails.pop(k, None)
vk = {int(a): v for a, v in json.load(open('/home/claude/vkm/vkm_integral.json')).items()}
rank_dis, pt_dis = [], []
for k, v in pts.items():
    w = vk.get(k)
    if not w: continue
    if v['r'] != w['r']: rank_dis.append((k, v['r'], w['r']))
    a = set(map(tuple, v['p'])); b = set(map(tuple, w['p']))
    if a != b: pt_dis.append((k, sorted(a - b), sorted(b - a)))
bad = [(k, x, y) for k, v in pts.items() for x, y in v['p'] if y * y != x ** 3 + k]
print('curves', len(pts), 'fails', len(fails), 'rank disagreements', len(rank_dis), 'point disagreements', len(pt_dis), 'bad points', len(bad))
print('rank dis', rank_dis[:10]); print('pt dis', pt_dis[:10])
for k in (-10000, 8569): print(k, pts.get(k, {}).get('p'), 'rank', pts.get(k, {}).get('r'))
if len(sys.argv) > 1:
    json.dump({'N': 10000, 'points': {str(k): pts[k] for k in sorted(pts)}, 'fails': {str(k): fails[k] for k in sorted(fails)}}, open(sys.argv[1], 'w'), separators=(',', ':'))
    print('wrote', sys.argv[1])
