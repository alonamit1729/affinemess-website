"""The key that binds a certificate to a row of data/bremner200.json. Used by certify.py and by src/build.py.

The key is a hash of everything in the row that the proof reads or the page shows (curve, torsion, rank, generators,
heights, the listed point, its digit counts and leading and trailing digits). The provenance fields that certify.py itself
writes are left out, so writing them does not change the key.
"""
import hashlib
import json

PROVENANCE = ('rankProof', 'saturation')


def rowkey(row):
    data = {k: v for k, v in row.items() if k not in PROVENANCE}
    return hashlib.sha256(json.dumps(data, sort_keys=True, separators=(',', ':')).encode()).hexdigest()[:16]


def table_key(rows):
    return hashlib.sha256(''.join(rowkey(r) for r in rows).encode()).hexdigest()
