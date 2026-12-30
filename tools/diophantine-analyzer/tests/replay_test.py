# Replay the sample proof cards in tests/cards (each must end with the expected status: 0 verdict rechecked in full,
# 2 checks passed but the verdict rests on more), tampered copies of them (each must fail, status 1) and the forged
# cards in tests/cards-forged (none may reach status 0).
#   python3 tests/replay_test.py
import json, os, subprocess, sys, tempfile, copy
here = os.path.dirname(os.path.abspath(__file__)); script = os.path.join(here, '..', 'replay', 'replay_card.py')
def run(card):
    with tempfile.NamedTemporaryFile('w', suffix='.json', delete=False) as f: json.dump(card, f)
    r = subprocess.run([sys.executable, script, f.name, '--bound', '60'], capture_output=True, text=True); os.unlink(f.name)
    return r.returncode, r.stdout + r.stderr
bad = 0
# exact integer roots in the bounded search (Dot, 2026-12-06): a rounded numerical root can miss a large integer root
import sympy as sp
src = open(script).read(); ns = {}; exec(src[src.index('def int_roots'):src.index('def check_search')], {'sp': sp}, ns)
y = sp.Symbol('y'); big = 10 ** 40 + 7
got = ns['int_roots'](sp.expand((y - big) * (y - big - 1) * (2 * y - 1) * (y ** 2 + 1)), y)
print(('ok  ' if got == [big, big + 1] else 'FAIL'), 'exact integer roots near 10^40:', got); bad += got != [big, big + 1]
cards = {n: json.load(open(os.path.join(here, 'cards', n))) for n in sorted(os.listdir(os.path.join(here, 'cards')))}
# status 0: the replay alone gives the verdict. Every other sample card rests on a cited theorem, on a step only the
# Analyzer rechecks, or asserts more than the replayed family proves (older cards carry no verdict.status): status 2.
FULL = {'padic-415.json', 'runge-216.json', 'runge-83.json', 'x-2-1-y-2-1-product.json', 'x-3-y-3-z-3-5.json', 'x-4-1-2y-2-quartic.json',
        'x-4-x-2-y-2-y-4-21-definite.json', 'x-4-y-3-17.json', 'x-4-y-4-15-split.json', 'xy-yz-zx-xyz-2-order.json', 'y-2-x-3-11x-descent.json',
        'family-pythagorean-status.json', 'unit-fractions-product.json'}  # the last two are 1.8 cards with verdict.status
for n, c in cards.items():
    want = 0 if n in FULL else 2
    code, out = run(c); good = code == want and (out.rstrip().splitlines() or [''])[-1].startswith('RESULT: ' + ('VERDICT RECHECKED IN FULL' if want == 0 else 'CHECKS PASSED, VERDICT NOT CONFIRMED'))
    print(('ok  ' if good else 'FAIL'), n, f'status {code}'); bad += not good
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
# forged cards (tests/cards-forged/README.md): none may be confirmed
fdir = os.path.join(here, 'cards-forged')
for n in sorted(x for x in os.listdir(fdir) if x.endswith('.json')):
    code, out = run(json.load(open(os.path.join(fdir, n)))); print(('ok  ' if code in (1, 2) else 'FAIL'), 'forged', n, f'status {code}'); bad += code not in (1, 2)
def expect(what, card, want, text=None):
    global bad
    code, out = run(card); good = code == want and (text is None or text in out)
    print(('ok  ' if good else 'FAIL'), what, f'status {code}'); bad += not good
    if not good: print(out[-600:])
# a family card whose verdict says only "infinitely many" (verdict.status, schema 1.8) is confirmed by the family
t = copy.deepcopy(cards['family-nodal-363.json']); t['verdict']['status'] = 'inf'; expect('family card with status inf', t, 0, 'infinitely many')
t['verdict']['status'] = 'general'; expect('family card with status general', t, 2)
# card strings are data: nothing but plain polynomials reaches the parser
for evil in ("__import__('os').system('true') - x", 'x.__class__', 'x**9**9**9', 'x**(10**9)', 'exp(x)', 'x; y', 'lambda: 0'):
    t = copy.deepcopy(cards['x-3-y-3-z-3-5.json']); t['problem']['equations'] = [evil + ' = 0']; expect('refused expression ' + evil[:24], t, 1, 'not valid')
# Runge with a large root: y^4 = (10^7 x^2 + 999999)^2 + 1999999 has (0, +-1000); listed, the card is confirmed
t = json.load(open(os.path.join(fdir, 'runge_large.json'))); t['solutions'] = [{'values': ['0', '1000']}, {'values': ['0', '-1000']}]
t['verdict'].update(kind='complete', text='Complete: 2 solutions.'); expect('Runge card with y^k = 10^6', t, 0)
# descent: a composite "prime" in a local obstruction, and a descent attached to another curve
t = copy.deepcopy(cards['y-2-x-3-11x-descent.json']); d = next(x for x in t['claims'] if x['kind'] == 'two-isogeny-descent')
w = next(w for w in d['image'] if not w['in'] and w['obstruction']['p'] != 'inf'); w['obstruction'].update(p=4, k=2); expect('descent with a composite modulus', t, 1, 'not a prime power')
t = copy.deepcopy(cards['y-2-x-3-11x-descent.json']); t['problem']['equations'] = ['x**3 - y**2 - 11*x + 1 = 0']; t['problem']['input'] = ['y^2 = x^3 - 11x + 1']; t['solutions'] = []; expect('descent attached to another curve', t, 2)
# a claim that is cited cannot confirm a verdict, whatever its replay shows
t = copy.deepcopy(cards['runge-216.json']); next(x for x in t['claims'] if x['kind'] == 'runge')['basis'] = 'cited'; expect('a cited claim does not confirm', t, 2)
t = copy.deepcopy(cards['runge-216.json']); t['problem']['input'] = ['y^2 = x^6 + 2']; expect('typed line differs from the equation', t, 2, 'as typed')
# free variables (schema 1.9): the completions are rechecked against the full problem; such a card never reaches status 0
t = copy.deepcopy(cards['free-mordell-z.json']); f = next(x for x in t['claims'] if x['kind'] == 'free-variables'); f['completions'][0]['witnesses'][0][1] = '4'; expect('a completion that does not extend its solution', t, 1, 'does not extend')
t = copy.deepcopy(cards['free-gcd-x2.json']); f = next(x for x in t['claims'] if x['kind'] == 'free-variables'); f['completions'][0]['witnesses'][0] = ['2', '4']; expect('a completion with gcd 2 under gcd = 1', t, 1, 'not primitive')
t = copy.deepcopy(cards['free-ellipse-denominator.json']); f = next(x for x in t['claims'] if x['kind'] == 'free-variables'); w = f['completions'][0]['witnesses'][0]; w[2] = w[0]; expect('a completion on a zero of the denominator', t, 1, 'denominator vanishes')
t = copy.deepcopy(cards['free-mordell-z.json']); f = next(x for x in t['claims'] if x['kind'] == 'free-variables'); f['free'] = ['y']; expect('a "free" variable that is in the equation', t, 1)
t = copy.deepcopy(cards['free-mordell-z.json']); f = next(x for x in t['claims'] if x['kind'] == 'free-variables'); f['completions'][0]['witnesses'] = []; expect('a solution said to extend, with no completion listed', t, 1, 'no completion')
t = copy.deepcopy(cards['free-gcd-zero.json']); t['verdict']['status'] = 'list'; expect('a free-variable card is never confirmed in full', t, 2)
# the schema (replay/proof-card.schema.json, replay/SPEC.md): every sample card validates; malformed cards and a
# future major version are refused before any claim is read
import jsonschema
schema = json.load(open(os.path.join(here, '..', 'replay', 'proof-card.schema.json')))
jsonschema.Draft202012Validator.check_schema(schema); V = jsonschema.Draft202012Validator(schema)
for n, c in cards.items():
    e = list(V.iter_errors(c)); v = c.get('schema_version'); print(('ok  ' if not e and v in ('1.0', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9') else 'FAIL'), n, f'matches the schema, version {v}'); bad += bool(e) or v not in ('1.0', '1.3', '1.4', '1.5', '1.6', '1.7', '1.8', '1.9')
c0 = cards['x-3-y-3-z-3-5.json']
for what, mod in [('version 2.0', lambda t: t.update(schema_version='2.0')), ('domain R', lambda t: t['problem'].update(domain='R')),
                  ('solution 1.5', lambda t: t['solutions'].append({'values': ['1.5', '0', '0']})), ('congruence without modulus', lambda t: t['claims'][0].pop('modulus'))]:
    t = copy.deepcopy(c0); mod(t); code, out = run(t); print(('ok  ' if code != 0 else 'FAIL'), 'refused:', what); bad += code == 0
t = copy.deepcopy(c0); t.pop('schema_version'); t.pop('schema'); code, out = run(t); print(('ok  ' if code == 0 else 'FAIL'), 'a card from before versioning still replays'); bad += code != 0
print('FAILED' if bad else 'all passed'); sys.exit(1 if bad else 0)
