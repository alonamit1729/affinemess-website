# Replay the sample proof cards in tests/cards (each must pass) and tampered copies of them (each must fail).
#   python3 tests/replay_test.py
import json, os, subprocess, sys, tempfile, copy
here = os.path.dirname(os.path.abspath(__file__)); script = os.path.join(here, '..', 'replay', 'replay_card.py')
def run(card):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f: json.dump(card, f)
    r = subprocess.run([sys.executable, script, f.name, '--bound', '60'], capture_output=True, text=True); os.unlink(f.name)
    return r.returncode, r.stdout
bad = 0
# exact integer roots in the bounded search (Dot, 2026-12-06): a rounded numerical root can miss a large integer root
import sympy as sp
src = open(script).read(); ns = {}; exec(src[src.index('def int_roots'):src.index('def check_search')], {'sp': sp}, ns)
y = sp.Symbol('y'); big = 10 ** 40 + 7
got = ns['int_roots'](sp.expand((y - big) * (y - big - 1) * (2 * y - 1) * (y ** 2 + 1)), y)
print(('ok  ' if got == [big, big + 1] else 'FAIL'), 'exact integer roots near 10^40:', got); bad += got != [big, big + 1]
cards = {n: json.load(open(os.path.join(here, 'cards', n))) for n in sorted(os.listdir(os.path.join(here, 'cards')))}
for n, c in cards.items():
    code, out = run(c); print(('ok  ' if code == 0 else 'FAIL'), n); bad += code != 0
    tampered = []
    for k, cl in enumerate(c['claims']):
        t = copy.deepcopy(c); x = t['claims'][k]
        if cl['kind'] == 'congruence': x['modulus'] = x['prime'] = 7
        elif cl['kind'] == 'classification': t['problem']['equations'] = [t['problem']['equations'][0].replace(' = 0', ' + 2 = 0')]
        elif cl['kind'] == 'quadratic-certificate': I = (x['certificate'].get('ids') or [x['certificate']])[0]; I['c'] = str(int(I['c']) + 1)
        elif cl['kind'] == 'reciprocity-certificate': q = next(q for q in x['certificate']['pairs'] if q.get('cross')); q['cross']['c'] = str(int(q['cross']['c']) + 1)
        elif cl['kind'] == 'search' and len(t['solutions']) > 1: t['solutions'] = t['solutions'][1:]
        elif cl['kind'] in ('bounded-region', 'form-split', 'order-bound', 'product-split') and t['solutions']: t['solutions'] = t['solutions'][1:]
        elif cl['kind'] == 'two-isogeny-descent': x['rank'] = x['rank'] + 1
        elif cl['kind'] == 'family' and 'coordinates' in x: x['coordinates'][0][0] = str(int(x['coordinates'][0][0]) + 1)
        elif cl['kind'] == 'family' and x.get('unit'): x['unit'][0] = str(int(x['unit'][0]) + 1)
        elif cl['kind'] == 'family' and x['method'] == 'quadric': x['seed'][0] = str(int(x['seed'][0]) + 1)
        elif cl['kind'] == 'solutions': t['solutions'][0]['values'][0] = str(int(t['solutions'][0]['values'][0]) + 1)
        else: continue
        tampered.append((cl['kind'], t))
    for kind, t in tampered:
        code, out = run(t); print(('ok  ' if code == 1 else 'FAIL'), n, 'tampered', kind); bad += code != 1
# the schema (replay/proof-card.schema.json, replay/SPEC.md): every sample card validates; malformed cards and a
# future major version are refused before any claim is read
import jsonschema
schema = json.load(open(os.path.join(here, '..', 'replay', 'proof-card.schema.json')))
jsonschema.Draft202012Validator.check_schema(schema); V = jsonschema.Draft202012Validator(schema)
for n, c in cards.items():
    e = list(V.iter_errors(c)); v = c.get('schema_version'); print(('ok  ' if not e and v in ('1.0', '1.3', '1.4', '1.5', '1.6', '1.7') else 'FAIL'), n, f'matches the schema, version {v}'); bad += bool(e) or v not in ('1.0', '1.3', '1.4', '1.5', '1.6', '1.7')
c0 = cards['x-3-y-3-z-3-5.json']
for what, mod in [('version 2.0', lambda t: t.update(schema_version='2.0')), ('domain R', lambda t: t['problem'].update(domain='R')),
                  ('solution 1.5', lambda t: t['solutions'].append({'values': ['1.5', '0', '0']})), ('congruence without modulus', lambda t: t['claims'][0].pop('modulus'))]:
    t = copy.deepcopy(c0); mod(t); code, out = run(t); print(('ok  ' if code != 0 else 'FAIL'), 'refused:', what); bad += code == 0
t = copy.deepcopy(c0); t.pop('schema_version'); t.pop('schema'); code, out = run(t); print(('ok  ' if code == 0 else 'FAIL'), 'a card from before versioning still replays'); bad += code != 0
print('FAILED' if bad else 'all passed'); sys.exit(1 if bad else 0)
