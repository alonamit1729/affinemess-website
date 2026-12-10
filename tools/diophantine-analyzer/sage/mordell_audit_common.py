# Shared loader for the audit scripts (2026-12-10): every row of the Mordell table, from data/mordell10000.json.gz
# and data/mordell-ext/NN.json.gz. rows[k] = {p, r, t, m, g, T}; fails[k] = reason.
import gzip, json, glob, os
D = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data')
def load():
    rows, fails = {}, {}
    for f in [os.path.join(D, 'mordell10000.json.gz')] + sorted(glob.glob(os.path.join(D, 'mordell-ext', '*.json.gz'))):
        d = json.load(gzip.open(f))
        for k, v in d['points'].items(): rows[int(k)] = v
        for k, v in d.get('fails', {}).items(): fails[int(k)] = v
    return rows, fails
