import json, sys, datetime
# Usage: python3 tests/bench_dash.py base.json [swap.json scale.json rename.json]
# Writes benchmark-results.json and benchmark-rewrites.json in the current directory: the two data files of the
# benchmark page (a Claude artifact; see NOTES.md). Inputs are benchmark.py --out files.
import os
B = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..') + '/'
cases = json.load(open(B + 'tests/benchmark.json'))
reg = cases['regimes']; cases = cases['cases']
base = json.load(open(sys.argv[1]))
RES = {'SOLVED': 'Proven', 'FOUND': 'Correct, not proven complete', 'MISS': 'No answer', 'WRONG': 'Wrong'}
CON = {'positive': 'positive', 'nonneg': '≥ 0', 'nonzero': '≠ 0', 'distinct': 'distinct', 'primitive': 'gcd = 1'}
rows = []
for i, (c, r) in enumerate(zip(cases, base['rows'])):
    assert c['eq'][0] == r['eq'].split(' ; ')[0]
    t = c['truth']
    known = {'none': 'No solutions', 'infinite': 'Infinitely many', 'some': 'Has solutions'}.get(t) or (
        f"Finitely many ({c['n']})" if 'n' in c else 'Finitely many')
    if c.get('src'): known += ' — ' + c['src']
    dom = 'ℤ' if r['d'] == 'Z' else 'ℚ'
    if r['cons']: dom += ', ' + ', '.join(CON.get(k, k) for k in r['cons'])
    rows.append({'id': i + 1, 'family': reg[str(c['r'])], 'equation': ' ; '.join(c['eq']), 'domain': dom, 'known': known,
                 'analyzer': r['verdict'] or r.get('why', ''), 'result': ('Proven via citation' if r.get('basis') == 'cited' else 'Proven by the Analyzer') if r['res'] == 'SOLVED' else RES[r['res']],
                 'relies_on': '; '.join(r.get('relies') or []).replace('$', '')})
json.dump(rows, open('benchmark-results.json', 'w'), ensure_ascii=False)
rw = []
for mode, p in [('As written', sys.argv[1])] + list(zip(['swap', 'scale', 'rename'], sys.argv[2:5])):
    try: J = json.load(open(p)); t = {k: sum(1 for x in J['rows'] if x['res'] == k) for k in ('SOLVED', 'FOUND', 'MISS', 'WRONG')}  # from the rows, so a patched row counts
    except Exception as e: print('skip', mode, e); continue
    name = {'swap': 'Variables swapped', 'scale': 'Equation scaled', 'rename': 'Variables renamed'}.get(mode, mode)
    cited = sum(1 for x in J['rows'] if x['res'] == 'SOLVED' and x.get('basis') == 'cited')
    rw.append({'version': name, 'proven_here': t['SOLVED'] - cited, 'proven_cited': cited, 'correct': t['FOUND'], 'noanswer': t['MISS'], 'wrong': t['WRONG']})
json.dump(rw, open('benchmark-rewrites.json', 'w'), ensure_ascii=False)
print(len(rows), rw)
