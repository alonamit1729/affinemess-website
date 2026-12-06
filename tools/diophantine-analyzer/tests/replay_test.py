# Replay the sample proof cards in tests/cards (each must pass) and tampered copies of them (each must fail).
#   python3 tests/replay_test.py
import json, os, subprocess, sys, tempfile, copy
here = os.path.dirname(os.path.abspath(__file__)); script = os.path.join(here, '..', 'replay', 'replay_card.py')
def run(card):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f: json.dump(card, f)
    r = subprocess.run([sys.executable, script, f.name, '--bound', '60'], capture_output=True, text=True); os.unlink(f.name)
    return r.returncode, r.stdout
bad = 0
cards = {n: json.load(open(os.path.join(here, 'cards', n))) for n in sorted(os.listdir(os.path.join(here, 'cards')))}
for n, c in cards.items():
    code, out = run(c); print(('ok  ' if code == 0 else 'FAIL'), n); bad += code != 0
    tampered = []
    for k, cl in enumerate(c['claims']):
        t = copy.deepcopy(c); x = t['claims'][k]
        if cl['kind'] == 'congruence': x['modulus'] = x['prime'] = 7
        elif cl['kind'] == 'classification': t['problem']['equations'] = [t['problem']['equations'][0].replace(' = 0', ' + 2 = 0')]
        elif cl['kind'] == 'quadratic-certificate': I = (x['certificate'].get('ids') or [x['certificate']])[0]; I['c'] = str(int(I['c']) + 1)
        elif cl['kind'] == 'search' and len(t['solutions']) > 1: t['solutions'] = t['solutions'][1:]
        elif cl['kind'] == 'solutions': t['solutions'][0]['values'][0] = str(int(t['solutions'][0]['values'][0]) + 1)
        else: continue
        tampered.append((cl['kind'], t))
    for kind, t in tampered:
        code, out = run(t); print(('ok  ' if code == 1 else 'FAIL'), n, 'tampered', kind); bad += code != 1
print('FAILED' if bad else 'all passed'); sys.exit(1 if bad else 0)
