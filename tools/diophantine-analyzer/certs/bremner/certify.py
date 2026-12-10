"""Certificate for the Bremner-Macleod table (data/bremner200.json): for every N <= 200, prove

  * the rank of E_N: y^2 = x^3 + (4N^2+12N-3) x^2 + 32(N+3) x, and that the listed generators generate E_N(Q) modulo torsion;
  * for the 46 N with a positive solution: that the listed point gives the positive integer solution of
    a/(b+c) + b/(a+c) + c/(a+b) = N whose largest entry is the least possible (unique up to reordering; it also has the least
    sum a+b+c and the least number of digits);
  * for every other N except 2: that there is no positive solution at all. (N = 2: exactly the multiples of (1, 1, 3).)

Usage, from tools/diophantine-analyzer (Python 3.9+, standard library only, about a minute and a half):
    python3 certs/bremner/certify.py            recompute everything and compare with data/bremner200-cert.json
    python3 certs/bremner/certify.py --write    recompute, write the certificate, and write each row's rankProof and
                                                saturation fields into data/bremner200.json
    python3 certs/bremner/certify.py --only 4,34,144   recompute these rows only and compare them
Every decision is an explicit `raise` (the proof survives `python3 -O`). README.md states the proof.

The certificate is bound to the table: each row's entry carries `key`, a hash of the row's data (see rowkey.py). The Analyzer's
build drops the certificate of a row whose key no longer matches, and the page then calls that row's point a candidate.
"""
import argparse
import hashlib
import json
import sys
from fractions import Fraction as F
from itertools import product
from math import isqrt
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import basis
import central
from height import gram, quadratic, eigen_lower, xheight_error, ln
from points import multiples, translate, positive, curve, require, torsion_bound
from sizes import log_sizes, logmax, digits
from rowkey import rowkey, table_key, PROVENANCE

DATA = HERE.parent.parent / 'data'
TABLE, CERT, PARI = DATA / 'bremner200.json', DATA / 'bremner200-cert.json', HERE / 'pari_ellrank.json'
VERSION = 1
# Search this far (in canonical height) past the candidate. The proof needs only W_N (below 67.3 for N <= 200); the rest is slack.
WINDOW = 80
# Numerical data of the corrected Table 2 of Bremner-Macleod (corrigendum, DOI 10.33039/ami.2025.10.022): N -> (multiple, digits).
# A cross-check against the literature for the rank-one rows; the proof does not use it.
TABLE2 = {
    4: (9, 81), 6: (11, 134), 10: (13, 190), 12: (35, 2707), 14: (47, 1876), 16: (11, 414),
    18: (49, 10323), 24: (107, 33644), 28: (121, 81853), 32: (65, 14836), 38: (659, 1584369),
    42: (419, 886344), 46: (201, 198771), 48: (311, 418086), 58: (221, 244860), 60: (61, 9188),
    66: (107, 215532), 76: (65, 23662), 82: (157, 85465), 92: (321, 252817), 102: (423, 625533),
    112: (223, 935970), 116: (101, 112519), 126: (75, 196670), 130: (707, 3722878), 132: (461, 1566907),
    136: (65, 26942), 146: (307, 259164), 156: (353, 5231784), 158: (1211, 6556665), 162: (457, 549410),
    178: (2945, 173112152), 182: (853, 1228524), 184: (851, 9020686), 186: (643, 2363860),
    196: (701, 4917528), 198: (121, 726373), 200: (2957, 30932746)}


def display(f, up=False, places=9):
    """A decimal string rounded outward (down, or up when `up`), for nonnegative data."""
    z = 10**places
    a = -((-f*z)//1) if up else (f*z)//1
    require(a >= 0, 'negative display')
    return f'{a//z}.{a%z:0{places}d}'


def vectors(rank, R):
    """Every nonzero integer vector of length below R+1, one from each pair +-k."""
    for i in range(0, R+1):
        if rank == 1:
            if i:
                yield (i,)
        else:
            for j in range(-R if i else 1, R+1):
                if i*i+j*j <= R*R+2*R:
                    yield (i, j)


def rank_proof(r, pari):
    """Prove the stored rank. Returns (rankProof, descent lists or None)."""
    n, rank = r['N'], r['rank']
    A, B = int(r['a2']), int(r['a4'])
    require(len(r['gens']) == rank, ('generator count', n))
    lists = None
    if A*A-4*B > 0:
        lists = basis.descent(A, B)
        # Tate: 2^(rank+2) = |im alpha| |im alpha'|, and the two lists contain the images. For rank > 0 the lower bound
        # (independent points) is checked by basis.verify, which every such row goes through in main().
        if len(lists[0])*len(lists[1]) == 2**(rank+2):
            return dict(method='descent', lower=rank, upper=rank), lists
    if rank == 0:
        try:
            c = central.verify(n)
            return dict(method='lvalue', lower=0, upper=0, conductor=c['conductor'], terms=c['terms'],
                        central=[f"{x//10**6}.{x%10**6:06d}" for x in c['central']]), lists
        except ArithmeticError:
            pass
    p = pari[n]
    require(p['lower'] == p['upper'] == rank and (rank == 0 or p['saturated100']), ('rank unresolved', n))
    return dict(method='pari-ellrank', lower=rank, upper=rank), lists


def certify_minimum(r, bcert):
    """The size-versus-height proof for one row with a positive solution. Returns the row's certificate."""
    n = r['N']
    sm = r['smallest']
    require(sm['T'] in (None, ['0', '0']), ('unknown shift', n))
    k0 = tuple(sm['k'])
    winner = (k0, int(sm['T'] is not None))
    M = gram(r, steps=60, bits=640)
    lam = eigen_lower(M)
    h = quadratic(M, k0)
    require(lam > 0 and h[1]-h[0] < F(1, 10**13), 'height precision')
    # The table's floating-point heights are compared, never used.
    for i, row in enumerate(M):
        for j, (a, b) in enumerate(row):
            stored = F(str(r['hpm'][i][j]))
            require(max(abs(stored-a), abs(stored-b)) < F(1, 10**11), ('hpm mismatch', n))
    require(max(abs(F(str(sm['hhat']))-x) for x in h) < F(1, 10**6), ('hhat mismatch', n))
    # W_N: a positive point Q with h(Q) > h(P) + W_N has largest entry above the whole sum a+b+c of P's triple.
    minus, plus = xheight_error(r)
    prod = (2*n+3)*8*(n+3)*(2*n+5)*2*(n+3)          # L_N U_N
    width = plus-minus+2*ln(prod)[1]/3
    require(width < WINDOW-2, 'size buffer too small')   # two spare units of height: a factor e^3 > 10 in size
    cap = h[1]+WINDOW
    R = isqrt(cap//lam)
    require((R+1)**2*lam > cap, 'radius')
    P = multiples(r)
    hits = []
    tested = lower = 0
    stream = hashlib.sha256()
    for k in vectors(r['rank'], R):
        lo, hi = quadratic(M, k)
        if lo > cap:
            continue
        tested += 1
        if hi < h[0]:
            lower += 1
        Q = P(k)
        for t in [0, 1]:
            x, y = translate(n, Q, t)
            ok = positive(n, x)
            stream.update((str(k)+' '+str(t)+' '+str(int(ok))+'\n').encode())
            if ok:
                hits.append((k, t))
    require(winner in hits, ('the listed point is not positive, or lies outside the window', n))
    z = log_sizes(r, k0, winner[1], M, translate(n, P(k0), winner[1]), steps=56)
    rivals = []
    for k, t in hits:
        if (k, t) == winner:
            continue
        other = quadratic(M, k)
        m2 = logmax(log_sizes(r, k, t, M, translate(n, P(k), t)))
        # A factor above 10 gives a strict gap in the largest entry, in the digit count and (two entries more) in the sum.
        require(other[0] > h[1] and m2[0] > logmax(z)[1]+ln(10)[1]+ln(3)[1], ('unresolved rival', n, k, t))
        rivals.append(dict(k=list(k), J=t, height=[display(other[0]), display(other[1], True)],
                           max_digits=digits(m2), log_max=[display(m2[0]), display(m2[1], True)]))
    d = list(map(digits, z))
    if 'digits' in sm:
        require(d == sm['digits'], ('lengths', n))
        require(len(sm['head']) == 3, 'missing heads')
        for (a, b), length, head in zip(z, d, sm['head']):
            j = int(head)
            require(10**14 <= j < 10**15 and length >= 15, 'head size')
            head_lo = ln(j)[1]+(length-15)*ln(10)[1]
            head_hi = ln(j+1)[0]+(length-15)*ln(10)[0]
            require(head_lo < a <= b < head_hi, ('leading digits', n, head))
    else:
        require(max(d) == sm['digitsLit'], ('literature count', n))
    if r['rank'] == 1:
        require((k0[0], max(d)) == TABLE2[n], ('corrected Table 2', n))
    m = logmax(z)
    return dict(key=rowkey(r), k=list(k0), J=winner[1],
                height=[display(h[0]), display(h[1], True)],
                buffer=display(width, True), window=WINDOW, lambda_lower=display(lam), radius=R,
                vectors=tested, sign_tests=2*tested, strictly_lower=lower, positive_orbits=len(hits), rivals=rivals,
                digits=d, log_max=[display(m[0]), display(m[1], True)],
                basis=bcert, sign_stream_sha256=stream.hexdigest())


def reversal(r):
    """Two positive points on E_34 where the one of larger height gives the smaller triple (so height order alone proves nothing)."""
    require(r['N'] == 34 and r['gens'] == [['-3844', '132308'], ['-2916', '134028']], 'unexpected example')
    M = gram(r, steps=60, bits=640)
    P = multiples(r)
    out = []
    prev = None
    for k, t in [((1497, -604), 0), ((1008, 917), 1)]:
        h = quadratic(M, k)
        z = logmax(log_sizes(r, k, t, M))
        if prev:
            a, b = prev
            require(a[1] < h[0] and b[0] > z[1] and digits(b) > digits(z), 'no reversal')
        out.append(dict(k=list(k), J=t, height=[display(h[0]), display(h[1], True)],
                        log_max=[display(z[0]), display(z[1], True)], max_digits=digits(z)))
        prev = h, z
    return out


def build(rows, only=None):
    pari = {p['N']: p for p in json.loads(PARI.read_text())['rows']}
    require([r['N'] for r in rows] == list(range(1, 201)), 'range')
    cert = dict(version=VERSION, table=table_key(rows), window=WINDOW, minima={}, bases={}, ranks={},
                none=dict(nesbitt=[], no_negative_class=[], rank_zero=[]))
    prov = {}
    for r in rows:
        n = r['N']
        if only and n not in only:
            continue
        A, B = curve(r)
        rp, lists = rank_proof(r, pari)
        cert['ranks'][str(n)] = rp
        sat = None
        bcert = None
        if r['rank']:
            # Rank by descent, generators independent (rigorous heights), index bounded, saturated at every prime up to the bound.
            bcert = basis.verify(r)
            require(rp['method'] == 'descent' and bcert['rank'] == r['rank'], ('basis', n))
            # Torsion: a torsion point has height 0, and basis.low_sieve found every point of height at most log 3:
            # only the six multiples of T = (8(N+3), 8(N+3)(2N+5)).
            require(r['torsion_order'] == 6 and r['torsion'] == [[str(8*(n+3)), str(8*(n+3)*(2*n+5))]], ('torsion', n))
            bcert = dict(classes=bcert['classes'], small=bcert['small'], index_bound=bcert['index_bound'],
                         witnesses={str(q): w for q, w in bcert['witnesses'].items()})
            sat = dict(status='proved', indexBound=bcert['index_bound'], primes=sorted(int(q) for q in bcert['witnesses']))
        prov[n] = (rp, sat)
        if r['smallest']:
            cert['minima'][str(n)] = certify_minimum(r, bcert)
            print(n, 'minimum certified:', cert['minima'][str(n)]['vectors'], 'vectors,', max(cert['minima'][str(n)]['digits']), 'digits', flush=True)
            continue
        if bcert:
            cert['bases'][str(n)] = dict(key=rowkey(r), **bcert)
        # No positive solution: why.
        if n == 1:
            cert['none']['nesbitt'].append(n)          # a/(b+c) + b/(a+c) + c/(a+b) >= 3/2 for positive a, b, c
        elif n == 2:
            u, v = lists
            require(len(u)*len(v) == 4 and torsion_bound(n)[0] == 12 and r['torsion_order'] == 12, 'N=2')
            ok = [t for t in product(range(1, 4), repeat=3) if F(t[0], t[1]+t[2])+F(t[1], t[0]+t[2])+F(t[2], t[0]+t[1]) == 2]
            require(ok == [(1, 1, 3), (1, 3, 1), (3, 1, 1)], 'exceptional minimum')
            cert['N2'] = dict(key=rowkey(r), triple=[1, 1, 3])
        elif min(lists[0]) > 0:
            # x(P) modulo squares lies in the first descent list for every rational point P with x != 0; all its classes
            # are positive, so no rational point has x < 0, where the positive solutions live.
            cert['none']['no_negative_class'].append(n)
        else:
            # Rank 0 and torsion of order 6 (point counts at good primes): the only rational points are the six multiples
            # of T, with x = 8(N+3), 4, 0, 4, 8(N+3) and the point at infinity. None has x < 0.
            require(r['rank'] == 0 and torsion_bound(n)[0] == 6 and r['torsion_order'] == 6, ('no proof of emptiness', n))
            cert['none']['rank_zero'].append(n)
    if not only:
        require(len(cert['minima']) == 46 and len(cert['none']['no_negative_class']) == 140 and len(cert['none']['rank_zero']) == 12, 'classification')
        cert['reversal'] = reversal(rows[33])
    return cert, prov


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--write', action='store_true')
    ap.add_argument('--only')
    ap.add_argument('--table', type=Path, default=TABLE, help='another copy of the table (for tests)')
    args = ap.parse_args()
    text = args.table.read_text()
    rows = json.loads(text)
    only = {int(x) for x in args.only.split(',')} if args.only else None
    cert, prov = build(rows, only)
    if args.write:
        require(not only and args.table == TABLE, '--write needs the full table')
        for r in rows:
            rp, sat = prov[r['N']]
            r['rankProof'] = {k: rp[k] for k in ('method', 'lower', 'upper')}
            if sat:
                r['saturation'] = sat
            else:
                r.pop('saturation', None)
        require(table_key(rows) == cert['table'], 'the provenance fields must not change the keys')
        new = json.dumps(rows, separators=(',', ':'))
        if new != text:
            TABLE.write_text(new)
        out = json.dumps(cert, separators=(',', ':')) + '\n'
        if not CERT.exists() or CERT.read_text() != out:
            CERT.write_text(out)
        print('wrote', CERT.name, len(out), 'bytes;', len(cert['minima']), 'minima,', len(cert['bases']), 'further bases')
        return
    stored = json.loads(CERT.read_text())
    bad = []
    for part in ('minima', 'bases', 'ranks'):
        for n, c in cert[part].items():
            if stored[part].get(n) != c:
                bad.append((part, n))
    if not only:
        if stored != cert:
            bad.append('certificate file differs')
        for r in rows:
            rp, sat = prov[r['N']]
            if r.get('rankProof') != {k: rp[k] for k in ('method', 'lower', 'upper')} or r.get('saturation') != sat:
                bad.append(('provenance', r['N']))
    if bad:
        raise SystemExit('MISMATCH with the stored certificate: ' + repr(bad[:10]))
    print('OK: recomputed and identical to', CERT.name, '(' + (args.only or 'all 200 rows') + ')')


if __name__ == '__main__':
    main()
