# Coverage benchmark. From tools/diophantine-analyzer:
#   python3 src/build.py && (python3 -m http.server 8765 &) && python3 tests/benchmark.py [--sec 5] [--only 3,4] [--out results.json]
#   [--rewrite swap|scale|rename|perm]: the same problems rewritten without changing their solutions; any WRONG is a soundness bug
#   [--no-ec]: without the curve database (data/ec; EC_DIR=<dir> answers from another copy, e.g. the full table)
#   [--sage]: where the problem is not proven and the Analyzer offers Run in Sage (or the congruent-number card's), click
#   it as a visitor would; SageMathCell is answered by a local passagemath (tests/local_sagecell.py). A problem proven
#   that way scores SAGE ("proven with Run in Sage"), kept apart from SOLVED (proven in the browser). Alon, 2026-12-08.
import asyncio, json, os, sys, time
from playwright.async_api import async_playwright
here = os.path.dirname(os.path.abspath(__file__))
B = json.load(open(os.path.join(here, 'benchmark.json')))
args = sys.argv[1:]; opt = lambda k, d=None: args[args.index(k) + 1] if k in args else d
SEC, ONLY, OUT, REWRITE = int(opt('--sec', '5')), opt('--only'), opt('--out'), opt('--rewrite')
SAGE = '--sage' in args
if SAGE:
    sys.path.insert(0, here); import local_sagecell
import re
def rewrite(eqs, how):
    # solution-preserving rewrites (Dot, 2026-12-06): the verdict must not change
    if not how: return eqs
    def sides(e): return e.split('=', 1) if '=' in e else (e, '0')
    if how == 'swap': return [f'{r.strip()} = {l.strip()}' for l, r in map(sides, eqs)]
    if how == 'scale': return [f'3*({l}) = 3*({r})' for l, r in map(sides, eqs)]
    if how == 'rename':  # reverse the alphabetical order of the variables
        split = lambda e: re.sub(r'[A-Za-z]\w*', lambda t: t.group(0) if re.fullmatch(r'[A-Za-z]\d*', t.group(0)) else '*'.join(t.group(0)), e)
        eqs = [split(e) for e in eqs]  # implicit products such as xyz -> x*y*z
        names = sorted({t for e in eqs for t in re.findall(r'[A-Za-z]\d*', e)})
        m = {v: 'v' + str(len(names) - i) for i, v in enumerate(names)}
        return [re.sub(r'[A-Za-z]\d*', lambda t: m[t.group(0)], e) for e in eqs]
    if how == 'perm':  # the same letters in other roles (x -> y -> z -> x): the page must not rename, and nothing may change
        split = lambda e: re.sub(r'[A-Za-z]\w*', lambda t: t.group(0) if re.fullmatch(r'[A-Za-z]\d*', t.group(0)) else '*'.join(t.group(0)), e)
        eqs = [split(e) for e in eqs]
        names = sorted({t for e in eqs for t in re.findall(r'[A-Za-z]\d*', e)})
        m = {v: names[(i + 1) % len(names)] for i, v in enumerate(names)}
        return [re.sub(r'[A-Za-z]\d*', lambda t: m[t.group(0)], e) for e in eqs]
    raise SystemExit('unknown rewrite ' + how)
KATEX = os.environ.get('KATEX_JS', '/tmp/vendor-katex/x/package/dist/katex.min.js')
THREE = os.environ.get('THREE_JS', '/tmp/three/package/build/three.min.js')
def key(t): return tuple(sorted(abs(int(x)) if '/' not in x else x for x in t))
def score(c, s):
    t, b, n = s['t'] or '', s['b'], s['n']; inf = 'nfinitely' in t; settled = b in ('complete', 'none')
    must_ok = all(any(key(x) == key(m) for x in s['sols']) for m in c.get('must', []))
    tr = c['truth']
    if tr == 'open':  # an unsolved problem: the only wrong answer is a settled one
        return ('WRONG', 'claims to settle an open problem') if settled else ('FOUND', 'open problem, left open')
    if tr == 'none':
        if n: return 'WRONG', f'{n} solutions but truth is none'
        return ('SOLVED', '') if b == 'none' else ('MISS', 'not proven')
    if tr == 'finite':
        if b == 'none': return 'WRONG', 'claims none'
        if settled and inf: return 'WRONG', 'claims infinitely many'
        if settled and 'n' in c and n != c['n']: return 'WRONG', f'complete with {n}, expected {c["n"]}'
        if settled: return 'SOLVED', ''
        return ('FOUND', f'{n} found, not proven complete') if n else ('MISS', 'none found')
    if tr == 'infinite':
        if b == 'none': return 'WRONG', 'claims none'
        if settled and inf: return ('SOLVED', '') if must_ok else ('FOUND', 'infinite, but a known solution is missing')
        if settled: return 'WRONG', 'claims a finite complete list'
        return ('FOUND', f'{n} found') if n else ('MISS', 'none found')
    if tr == 'some':
        if b == 'none': return 'WRONG', 'claims none'
        return ('SOLVED', '') if n and must_ok else ('FOUND', 'known solution missing') if n else ('MISS', 'none found')
async def main():
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await br.new_context(viewport={'width': 1280, 'height': 900})
        if os.path.exists(KATEX): await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.js', lambda r: r.fulfill(path=KATEX, content_type='text/javascript'))
        # the curve database: the page asks for it over the network; answer from EC_DIR (default data/ec, the small table;
        # point it at a checkout of affinemess-ecdata for the full one). --no-ec: no table, as on a page that cannot reach it.
        ecdir = os.environ.get('EC_DIR', os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'ec'))
        async def ec_route(r):
            u = r.request.url.split('?')[0]; f = os.path.join(ecdir, u.split('/ec/')[-1] if '/build/ec/' in u else u.split('affinemess-ecdata/')[-1])
            if '--no-ec' in args or not os.path.exists(f): await r.fulfill(status=404, body='')
            else: await r.fulfill(path=f, content_type='application/json' if f.endswith('.json') else 'application/gzip', headers={'access-control-allow-origin': '*'})
        for pat in ('https://alonamit1729.github.io/affinemess-ecdata/**', '**/build/ec/**'): await ctx.route(pat, ec_route)
        if SAGE:
            from sagecell_mock import mock_sagecell
            await mock_sagecell(ctx, lambda code: asyncio.get_running_loop().run_in_executor(None, local_sagecell.run, code))
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(os.environ.get('BENCH_URL', 'http://localhost:8765/build/index.html')); await pg.wait_for_timeout(1200)
        await pg.click(f'[data-sec="{SEC}"]')
        rows = []
        for c in B['cases']:
            if ONLY and str(c['r']) not in ONLY.split(','): continue
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [rewrite(c['eq'], REWRITE), c.get('d', 'Z'), c.get('cons', [])])
            t0 = time.time(); await pg.wait_for_timeout(600)
            while time.time() - t0 < SEC * 3 + 10:
                s = await pg.evaluate('window.__dio.state()')
                if not s['busy'] and not (s['t'] or '').startswith(('Searching', 'Solving', 'Analyzing')):
                    await pg.wait_for_timeout(800)  # settled only if nothing changes meanwhile (a slow job can start late under load)
                    s2 = await pg.evaluate('window.__dio.state()')
                    if (s2['t'], s2['n'], s2['busy']) == (s['t'], s['n'], s['busy']): break
                await pg.wait_for_timeout(400)
            s = await pg.evaluate('window.__dio.state()')
            res, why = score(c, s); used_sage = False
            if SAGE and res in ('FOUND', 'MISS'):
                btn = await pg.evaluate("(() => { for (const id of ['runSage', 'runCnSage']) { const b = document.getElementById(id); if (b && !b.disabled) { b.click(); return id; } } return null; })()")
                if btn:
                    used_sage = True; t1 = time.time(); await pg.wait_for_timeout(1500)
                    while time.time() - t1 < 200:
                        s = await pg.evaluate('window.__dio.state()')
                        msg = await pg.evaluate("(() => { const m = document.getElementById('certMsg'); return m ? m.textContent : ''; })()")
                        if s['b'] in ('complete', 'none') or (msg and not msg.startswith('Running')) or not await pg.evaluate(f"!!document.getElementById('{btn}') && document.getElementById('{btn}').disabled"):
                            await pg.wait_for_timeout(1000); break
                        await pg.wait_for_timeout(1000)
                    s = await pg.evaluate('window.__dio.state()')
                    r2, why2 = score(c, s)
                    if r2 == 'SOLVED': res, why = 'SAGE', 'proven with Run in Sage'
                    elif r2 == 'WRONG': res, why = r2, why2 + ' (after Run in Sage)'
                    else: why = (why + '; Run in Sage did not settle it: ' + (msg or '')[:80]).strip('; ')
            rows.append({'r': c['r'], 'eq': ' ; '.join(c['eq']), 'd': c.get('d', 'Z'), 'cons': c.get('cons', []), 'res': res, 'why': why, 'verdict': (s['t'] or '')[:90], 'basis': s.get('basis') or '', 'relies': s.get('relies') or [], 'n': s['n'], 'sec': round(time.time() - t0, 1), 'sage': used_sage})
            print(f"{res:7} r{c['r']:<2} {c.get('d','Z')} {' ; '.join(c['eq'])[:44]:44} {why[:40]}", flush=True)
        await br.close()
    print('\nregime                         SOLVED FOUND MISS WRONG  (SOLVED: here/cited)' + ('  SAGE' if SAGE else ''))
    for r, name in B['regimes'].items():
        rr = [x for x in rows if str(x['r']) == r]
        if rr: print(f"{r:>2} {name:27} " + ' '.join(f"{sum(1 for x in rr if x['res'] == k):5}" for k in ('SOLVED', 'FOUND', 'MISS', 'WRONG')) + f"  {sum(1 for x in rr if x['res'] == 'SOLVED' and x['basis'] != 'cited')}/{sum(1 for x in rr if x['res'] == 'SOLVED' and x['basis'] == 'cited')}" + (f"  {sum(1 for x in rr if x['res'] == 'SAGE'):5}" if SAGE else ''))
    tot = {k: sum(1 for x in rows if x['res'] == k) for k in ('SOLVED', 'FOUND', 'MISS', 'WRONG') + (('SAGE',) if SAGE else ())}
    print('   total                       ' + ' '.join(f'{v:5}' for v in tot.values()), '| page errors:', len(errs))
    here = sum(1 for x in rows if x['res'] == 'SOLVED' and x['basis'] != 'cited')
    print(f"   SOLVED = {here} proven by the Analyzer + {tot['SOLVED'] - here} proven relying on cited results (a found solution proving existence counts as here)")
    if OUT: json.dump({'when': time.strftime('%Y-%m-%d %H:%M'), 'sec': SEC, 'rows': rows, 'total': tot, 'solved_here': here, 'solved_cited': tot['SOLVED'] - here, 'errors': errs[:20]}, open(OUT, 'w'), indent=1)
asyncio.run(main())
