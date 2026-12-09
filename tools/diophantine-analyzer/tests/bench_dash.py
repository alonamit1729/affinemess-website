import json, sys, datetime
# Usage: python3 tests/bench_dash.py base.json [swap.json scale.json rename.json] [--sage sage.json]
# --sage: a benchmark.py --sage run; problems it proves with Run in Sage (and the base run did not) get the result
# 'Proven with Run in Sage', a category of its own (Alon, 2026-12-08).
# Writes benchmark-results.json and benchmark-rewrites.json in the current directory: the two data files of the
# benchmark page (a Claude artifact; see NOTES.md). Inputs are benchmark.py --out files.
import os
B = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
cases = json.load(open(B + 'tests/benchmark.json'))
reg = cases['regimes']; cases = cases['cases']
argv = sys.argv[1:]; SAGEF = None
if '--sage' in argv: k = argv.index('--sage'); SAGEF = argv[k + 1]; del argv[k:k + 2]
sys.argv = sys.argv[:1] + argv
base = json.load(open(sys.argv[1]))
sage = json.load(open(SAGEF))['rows'] if SAGEF else [None] * len(base['rows'])
RES = {'SOLVED': 'Proven', 'FOUND': 'Correct, not proven complete', 'MISS': 'No answer', 'WRONG': 'Wrong'}
CON = {'positive': 'positive', 'nonneg': '≥ 0', 'nonzero': '≠ 0', 'distinct': 'distinct', 'primitive': 'gcd = 1'}
rows = []
for i, (c, r, sr) in enumerate(zip(cases, base['rows'], sage)):
    assert c['eq'][0] == r['eq'].split(' ; ')[0]
    t = c['truth']
    known = {'none': 'No solutions', 'infinite': 'Infinitely many', 'some': 'Has solutions', 'open': 'Open problem'}.get(t) or (
        f"Finitely many ({c['n']})" if 'n' in c else 'Finitely many')
    if c.get('src'): known += ' — ' + c['src']
    dom = 'ℤ' if r['d'] == 'Z' else 'ℚ'
    if r['cons']: dom += ', ' + ', '.join(CON.get(k, k) for k in r['cons'])
    rows.append({'id': i + 1, 'family': reg[str(c['r'])], 'equation': ' ; '.join(c['eq']), 'domain': dom, 'known': known,
                 'analyzer': r['verdict'] or r.get('why', ''), 'result': ('Proven via citation' if r.get('basis') == 'cited' else 'Proven by the Analyzer') if r['res'] == 'SOLVED' else RES[r['res']],
                 'relies_on': '; '.join(r.get('relies') or []).replace('$', '')})
    if sr and sr['res'] == 'SAGE' and r['res'] != 'SOLVED':
        assert sr['eq'] == r['eq']
        rows[-1].update({'analyzer': sr['verdict'] or 'proven with Run in Sage', 'result': 'Proven with Run in Sage', 'relies_on': 'a Sage computation (Run in Sage)'})
json.dump(rows, open('benchmark-results.json', 'w'), ensure_ascii=False)
rw = []
for mode, p in [('As written', sys.argv[1])] + list(zip(['swap', 'scale', 'rename'], sys.argv[2:5])):
    try: J = json.load(open(p)); t = {k: sum(1 for x in J['rows'] if x['res'] == k) for k in ('SOLVED', 'FOUND', 'MISS', 'WRONG')}  # from the rows, so a patched row counts
    except Exception as e: print('skip', mode, e); continue
    name = {'swap': 'Variables swapped', 'scale': 'Equation scaled', 'rename': 'Variables renamed'}.get(mode, mode)
    cited = sum(1 for x in J['rows'] if x['res'] == 'SOLVED' and x.get('basis') == 'cited')
    row = {'version': name, 'proven_here': t['SOLVED'] - cited, 'proven_cited': cited, 'correct': t['FOUND'], 'noanswer': t['MISS'], 'wrong': t['WRONG']}
    if mode == 'As written' and SAGEF:  # Run in Sage moves problems out of 'correct' / 'no answer'
        sg = [x for x in rows if x['result'] == 'Proven with Run in Sage']; row['proven_sage'] = len(sg)
        row['correct'] = sum(1 for x in rows if x['result'] == RES['FOUND']); row['noanswer'] = sum(1 for x in rows if x['result'] == RES['MISS'])
    rw.append(row)
json.dump(rw, open('benchmark-rewrites.json', 'w'), ensure_ascii=False)
print(len(rows), rw)
