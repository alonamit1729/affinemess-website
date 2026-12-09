# Build the Analyzer's elliptic-curve lookup table from Cremona's database (the source of the LMFDB's
# elliptic curves over Q of conductor below 500000).
#
#   python3 ecdata_build.py OUT_DIR [--max-conductor N] [--shard-size S] [--cache DIR]
#
# Source: https://github.com/JohnCremona/ecdata (Artistic License 2.0), files curvedata/curvedata.<range>.
# Output: OUT_DIR/manifest.json and OUT_DIR/<shard>.json.gz. A curve is found by its reduced minimal model
# [a1,a2,a3,a4,a6]: shard = FNV-1a(32 bit) of the string "a1,a2,a3,a4,a6", modulo the number of shards.
# Each shard is a JSON object  key -> [lmfdb_label, rank, rank_proven, analytic_rank, torsion_structure,
#   generators, sha_an, integral_x]
#   (the regulator and the Cremona label are left out: they cost a quarter of the size, and the LMFDB page has them)
#   generators: points on the minimal model written [x, y, z], meaning (x/z^2, y/z^3) (the tables' convention;
#               integers, as strings when longer than 15 digits)
#   integral_x: x-coordinates of all integral points on the minimal model
# The page (ecLookup in app.js) fetches one shard per curve. Only plain Python is needed (no Sage).
import gzip, json, os, re, sys, urllib.request

BASE = 'https://raw.githubusercontent.com/JohnCremona/ecdata/master/curvedata/curvedata.'
COLS = ['label', 'isoclass', 'number', 'lmfdb_label', 'lmfdb_isoclass', 'lmfdb_number', 'iso_nlabel', 'faltings_index',
        'faltings_ratio', 'conductor', 'ainvs', 'jinv', 'cm', 'isogeny_degrees', 'semistable', 'squarefree_disc', 'signD',
        'absD', 'min_quad_twist_ainvs', 'min_quad_twist_disc', 'bad_primes', 'tamagawa_numbers', 'kodaira_symbols',
        'reduction_types', 'root_numbers', 'conductor_valuations', 'discriminant_valuations', 'j_denominator_valuations',
        'rank', 'rank_bounds', 'analytic_rank', 'ngens', 'gens', 'heights', 'regulator', 'torsion', 'torsion_structure',
        'torsion_generators', 'tamagawa_product', 'real_period', 'area', 'faltings_height', 'stable_faltings_height',
        'special_value', 'sha_an', 'sha', 'trace_hash', 'degree', 'xcoord_integral_points', 'num_int_pts', 'twoadic_index',
        'twoadic_label', 'twoadic_log_level', 'twoadic_gens', 'modp_images', 'nonmax_primes', 'nonmax_rad']
I = {c: i for i, c in enumerate(COLS)}

def fnv(s):
    h = 0x811c9dc5
    for ch in s.encode():
        h = ((h ^ ch) * 0x01000193) & 0xffffffff
    return h

def num(s):  # an integer that fits a double stays a number, else a string
    s = s.strip()
    return int(s) if len(s) <= 15 else s

def ints(s):  # "[1,2,3]" -> list
    s = s.strip()[1:-1]
    return [num(x) for x in s.split(',')] if s else []

def points(s):  # "[[0,0,1],[1,0,1]]" or "[[0:0:1],...]" -> [[x, y, z], ...]
    return [[num(x) for x in re.split('[,:]', p)] for p in re.findall(r'\[([-\d,:]+)\]', s)]

def rows(path):
    for line in open(path):
        d = line.split()
        if len(d) != len(COLS):
            raise RuntimeError('%s: %d columns, expected %d' % (path, len(d), len(COLS)))
        g = lambda c: d[I[c]]
        rb = ints(g('rank_bounds'))
        rank = int(g('rank'))
        gens = points(g('gens')) if g('gens') != '[]' else []
        assert len(gens) == int(g('ngens'))
        key = g('ainvs')[1:-1]
        yield int(g('conductor')), key, [g('lmfdb_label'), rank, 1 if rb == [rank, rank] else 0, int(g('analytic_rank')),
                                         ints(g('torsion_structure')), gens, int(g('sha')), ints(g('xcoord_integral_points'))]

def main():
    a = sys.argv[1:]
    opt = lambda k, dflt: type(dflt)(a[a.index(k) + 1]) if k in a else dflt
    out = a[0]; maxN = opt('--max-conductor', 500000); size = opt('--shard-size', 1500); cache = opt('--cache', '/tmp/ecdata')
    os.makedirs(out, exist_ok=True); os.makedirs(cache, exist_ok=True)
    recs = []
    for lo in range(0, maxN, 10000):
        name = '%05d-%05d' % (lo, lo + 9999); p = os.path.join(cache, name)
        if not os.path.exists(p):
            urllib.request.urlretrieve(BASE + name, p + '.part'); os.rename(p + '.part', p)
        n0 = len(recs)
        recs += [(k, r) for N, k, r in rows(p) if N < maxN]
        print(name, len(recs) - n0, 'curves', flush=True)
        if '--drop' in a: os.remove(p)
    K = max(1, round(len(recs) / size))
    shards = [dict() for _ in range(K)]
    for k, r in recs:
        s = shards[fnv(k) % K]
        assert k not in s
        s[k] = r
    total = 0
    for i, s in enumerate(shards):
        b = gzip.compress(json.dumps(s, separators=(',', ':'), sort_keys=True).encode(), 9, mtime=0)
        p = os.path.join(out, '%d.json.gz' % i)
        if not os.path.exists(p) or open(p, 'rb').read() != b: open(p, 'wb').write(b)
        total += len(b)
    man = {'source': "J. E. Cremona's elliptic curve database (github.com/JohnCremona/ecdata), the source of the LMFDB's curves of conductor below 500000",
           'conductor_below': maxN, 'curves': len(recs), 'shards': K, 'hash': 'fnv1a32(ainvs joined by commas) mod shards',
           'row': ['lmfdb_label', 'rank', 'rank_proven', 'analytic_rank', 'torsion_structure', 'generators', 'sha_an', 'integral_x']}
    json.dump(man, open(os.path.join(out, 'manifest.json'), 'w'), indent=1)
    print(len(recs), 'curves,', K, 'shards,', total, 'bytes gz,', max(len(s) for s in shards), 'max curves per shard')

if __name__ == '__main__':
    main()
