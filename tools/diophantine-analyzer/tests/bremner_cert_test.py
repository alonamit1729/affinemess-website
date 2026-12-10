# The minimality certificate of the Bremner-Macleod table, and what the page says on its strength (2026-12-10).
# An outside audit (shared by Alon) confirmed the 46 listed solutions but showed that "first positive point in order of
# height" proves nothing about size: on E_34 a point of larger height gives a smaller triple. So:
#  1. certs/bremner/certify.py proves minimality (least largest entry, up to reordering) with a size-versus-height bound;
#     this test recomputes the whole certificate and compares, also under python3 -O.
#  2. The certificate is bound to the table: a changed row loses it (the build drops it, the page says "candidate"), and
#     certify.py refuses a wrong multiple (N = 4 with 17P, which is a valid solution with 286 digits).
#  3. The page defines "smallest", cites the certificate, names the primitive integer representative over Q, and states how
#     each rank was proved (no blanket "mwrank").
#  4. The downloaded Python script fails loudly under python3 -O (it used asserts), says that it does not prove minimality,
#     and validates its input.
# From the repo root: python3 -m http.server 8765 &, python3 tools/diophantine-analyzer/src/build.py --site, then
# python3 tools/diophantine-analyzer/tests/bremner_cert_test.py   (add --quick to recompute only a few rows)
import asyncio, glob, json, os, re, subprocess, sys, tempfile
sys.set_int_max_str_digits(0)
HERE = os.path.dirname(os.path.abspath(__file__)); ROOT = os.path.join(HERE, '..')
sys.path.insert(0, os.path.join(ROOT, 'certs', 'bremner'))
from rowkey import rowkey, table_key
SITE = 'http://localhost:8765/diophantine-analyzer.html'
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg, flush=True)
run = lambda *a, **k: subprocess.run([sys.executable, *a], capture_output=True, text=True, timeout=900, **k)
CERTIFY = os.path.join(ROOT, 'certs', 'bremner', 'certify.py')
rows = json.load(open(os.path.join(ROOT, 'data', 'bremner200.json'))); cert = json.load(open(os.path.join(ROOT, 'data', 'bremner200-cert.json')))

# 1. the certificate: bound to the table, complete, and reproducible
pos = [r for r in rows if r['smallest']]
ok(len(pos) == 46 and sorted(map(int, cert['minima'])) == [r['N'] for r in pos], '46 rows have a positive solution, each with a minimality certificate (N = 2 is the 47th N, by torsion)')
ok(cert['table'] == table_key(rows) and all(cert['minima'][str(r['N'])]['key'] == rowkey(r) and cert['minima'][str(r['N'])]['k'] == r['smallest']['k'] for r in pos), 'every certificate carries the key of its row as the table has it now')
ok(all(float(m['buffer']) < m['window'] - 2 and m['positive_orbits'] == 1 + len(m['rivals']) for m in cert['minima'].values()), 'each search window (80) exceeds the proven size buffer by more than 2')
ok([n for n, m in cert['minima'].items() if m['rivals']] == ['34'] and cert['minima']['34']['rivals'][0]['max_digits'] == 302, 'only N = 34 has a second positive point in its window (302 digits against 270)')
rv = cert['reversal']
ok(rv[0]['height'][1] < rv[1]['height'][0] and rv[0]['max_digits'] == 8858943 and rv[1]['max_digits'] == 8858942, 'E_34: 1008 P1 + 917 P2 + T is higher than 1497 P1 - 604 P2, and its triple is smaller')
ok(all(r.get('rankProof', {}).get('lower') == r['rank'] == r['rankProof']['upper'] and r['rankProof']['method'] in ('descent', 'lvalue', 'pari-ellrank') for r in rows), 'every row records how its rank was proved')
ok(all((r.get('saturation') or {}).get('status') == 'proved' for r in rows if r['rank']) and not any('saturation' in r for r in rows if not r['rank']), 'every row of positive rank records a proved saturation')
ok(len(cert['none']['no_negative_class']) == 140 and len(cert['none']['rank_zero']) == 12 and cert['none']['nesbitt'] == [1] and cert['N2']['triple'] == [1, 1, 3], 'the other 154 values of N: 1 (Nesbitt), 2 (multiples of (1, 1, 3)), 140 with no rational point with x < 0, 12 of rank 0')
quick = '--quick' in sys.argv
for flags in (['-O'], []) if not quick else (['-O'],):
    out = run(*flags, CERTIFY, *(['--only', '4,34,111,144,84,125,2,1'] if quick else []))
    ok(out.returncode == 0 and 'OK: recomputed and identical' in out.stdout, f"certify.py {' '.join(flags)} recomputes the certificate{' (a few rows)' if quick else ''} and finds it identical {out.stderr[-300:]}")
# 2. controls: a wrong multiple is refused; an edited row no longer matches its certificate
tmp = tempfile.mkdtemp()
def variant(change):
    alt = json.loads(json.dumps(rows)); change(alt[3]); p = os.path.join(tmp, 'table.json'); json.dump(alt, open(p, 'w'), separators=(',', ':')); return p, alt
def k17(r):   # 17P is positive too (286 digits): a valid solution that is not the smallest
    r['smallest'].update(k=[17], hhat=r['hpm'][0][0] * 289); [r['smallest'].pop(x) for x in ('digits', 'head', 'tail')]; r['smallest']['digitsLit'] = 286
p, alt = variant(k17)
out = run('-O', CERTIFY, '--table', p, '--only', '4')
ok(out.returncode != 0 and 'unresolved rival' in out.stderr, 'certify.py refuses N = 4 with 17P in place of 9P, also under python3 -O (9P is in the window and smaller)')
ok(rowkey(alt[3]) != cert['minima']['4']['key'], 'the edited row has another key, so the build would drop its certificate')
p, alt = variant(lambda r: r['smallest'].update(k=[1], hhat=r['hpm'][0][0]))
out = run(CERTIFY, '--table', p, '--only', '4')
ok(out.returncode != 0 and 'not positive' in out.stderr, 'certify.py refuses N = 4 with P in place of 9P (not a positive point)')

# 3 and 4: the page
from playwright.async_api import async_playwright
EXE = ([p for p in ['/usr/bin/google-chrome'] if os.path.exists(p)] + glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome'))[0]
F = lambda N: f'a/(b+c)+b/(a+c)+c/(b+a)={N}'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True); pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def load(pg, eq, d, cons, n=0):
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [[eq], d, cons]); st = None
            for _ in range(60):
                await pg.wait_for_timeout(500); st = await pg.evaluate('window.__dio.state()')
                if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…') and st['n'] >= n: break
            await pg.wait_for_timeout(300); return await pg.evaluate('window.__dio.state()')
        flat = lambda s: re.sub(r'\s+', ' ', s.replace('​', ''))
        card = lambda pg: pg.locator('#checks .card', has_text='The elliptic curve').first
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        st = await load(pg, F(4), 'Z', ['positive'], 6); c = flat(await card(pg).inner_text()); sol = flat(await pg.locator('#solutions').inner_text())
        ok('The smallest one (least largest entry, up to reordering) has 81 digits' in st['t'], 'N = 4: the verdict says what "smallest" means')
        ok('Why it is the smallest' in c and 'its largest entry is the least possible' in c and 'least sum' in c and 'only this one gives a positive triple' in c and 'each of the 11 points' in c, 'N = 4: the card states the claim and the proof by the size bound')
        ok('first one that gives a positive triple' not in c and 'mwrank' not in c and 'proved by 2-isogeny descent' in c and 'modulo torsion' in c, 'N = 4: no "first in height order" argument, no blanket mwrank; rank by descent, generator saturated')
        ok(await card(pg).locator('a[href*="certs/bremner"]').count() == 1, 'N = 4: the card links to the certificate')
        ok('come from a table that the Analyzer precomputed for these equations' in c, 'N = 4: the card says that the curve data is a precomputed table (Alon, 2026-12-10)')
        ok('its largest entry is the least possible' in sol, 'N = 4: the Solutions card says in what sense it is the smallest')
        # the Python script
        async with pg.expect_download() as dl: await pg.locator('#checks [data-full="bmpy"]').first.click()
        d = await dl.value; py = os.path.join(tmp, d.suggested_filename); await d.save_as(py); src = open(py).read()
        ok(not re.search(r'^\s*assert\b', src, re.M) and 'raise ArithmeticError' in src, 'the script has no assert statements: every check raises')
        ok('least largest entry' in src and 'not checked here' in src and 'certs/bremner' in src, 'the script says what it computes, that it does not prove minimality, and where the proof is')
        def variant_py(name, a, b_):
            assert a in src; q = os.path.join(tmp, name); open(q, 'w').write(src.replace(a, b_)); return q
        for flags in ([], ['-O']):
            out = run(*flags, py, cwd=tmp)
            ok(out.returncode == 0 and 'Checked' in out.stdout and 'has 81 digits' in out.stdout, f"python3 {' '.join(flags)}: the script computes the 81-digit solution")
            out = run(*flags, variant_py('p1.py', 'MULTIPLES = [9]', 'MULTIPLES = [1]'), cwd=tmp)   # P gives (4, -1, 11)
            ok(out.returncode != 0 and 'Checked' not in out.stdout and 'not positive' in out.stderr, f"python3 {' '.join(flags)}: with P in place of 9P the script fails (it used to report success under -O)")
            out = run(*flags, variant_py('g.py', "('-100', '260')", "('-100', '261')"), cwd=tmp)
            ok(out.returncode != 0 and 'not on the curve' in out.stderr, f"python3 {' '.join(flags)}: a generator off the curve is refused")
            out = run(*flags, variant_py('z.py', 'MULTIPLES = [9]', 'MULTIPLES = [6]'), cwd=tmp)
            ok(out.returncode != 0 and 'Checked' not in out.stdout, f"python3 {' '.join(flags)}: 6P (not positive) fails")
        out = run(variant_py('p17.py', 'MULTIPLES = [9]', 'MULTIPLES = [17]'), cwd=tmp)
        ok(out.returncode == 0 and 'has 286 digits' in out.stdout, '17P passes every check of the script (a valid 286-digit solution): the script cannot prove minimality, and says so')
        open(os.path.join(tmp, 'zero.py'), 'w').write(src.replace('MULTIPLES = [9]', 'MULTIPLES = [6]').replace("GENERATORS = [('-100', '260')]", "GENERATORS = [('56', '728')]"))
        out = run(os.path.join(tmp, 'zero.py'), cwd=tmp)
        ok(out.returncode != 0 and 'point at infinity' in out.stderr, 'a sum that is the point at infinity is refused before unpacking')
        # over Q: the primitive integer representative
        st = await load(pg, F(4), 'Q', ['positive'], 6); c = flat(await card(pg).inner_text()); sol = flat(await pg.locator('#solutions').inner_text())
        ok('smallest primitive integer representative' in st['t'] and 'no smallest rational solution' in st['t'] and 'smallest primitive integer representative' in c and 'smallest primitive integer representative' in sol, 'N = 4 over Q: the verdict, the card and the Solutions card call it the smallest primitive integer representative')
        # rank 2, the curve of the reversal
        st = await load(pg, F(34), 'Z', ['positive'], 6); c = flat(await card(pg).inner_text())
        ok('270 digits' in st['t'] and '2 give positive triples' in c and '302 digits' in c and 'on this very curve' in c and 'rules out the primes 2,3,5' in c.replace(', ', ','), 'N = 34: the second positive point in the window (302 digits) and the reversal are stated')
        async with pg.expect_download() as dl: await pg.locator('#solutions [data-full^="sol:"]').first.click()
        t = open(await (await dl.value).path()).read()
        ok('the one with the least largest entry' in t, 'N = 34: the saved text file says in what sense the solution is the smallest')
        st = await load(pg, F(178), 'Z', ['positive']); c = flat(await card(pg).inner_text())
        ok('173,112,152 digits' in st['t'] and 'the certificate confirms it' in c and 'each of the 2,945 points' in c, 'N = 178: the size from the literature is confirmed by the certificate')
        # how each rank was proved
        for N, want in ((84, 'by a certified computation, so the rank is 0 by Kolyvagin\'s theorem'), (125, "the lower and upper bounds of PARI's ellrank agree"), (19, 'proved by 2-isogeny descent'), (111, 'rules out the primes 2,3,5,7,11')):
            st = await load(pg, F(N), 'Z', ['positive']); c = flat(await card(pg).inner_text()).replace(', ', ',').replace(',so', ', so')
            ok(st['b'] == 'none' and want in c and 'mwrank' not in c and '&#' not in c, f'N = {N}: no positive solutions; the card says: {want}')
        ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
        # a row without a matching certificate is a candidate, nowhere called the smallest
        pg2 = await ctx.new_page(); html = open(os.path.join(ROOT, '..', '..', 'diophantine-analyzer.html')).read()
        cut = re.sub(r'(\{"N":4,[^\n]*?"tail":\[[^\]]*\]\}),"cert":\{[^}]*\}', r'\1', html, count=1); assert cut != html
        await pg2.route('**/diophantine-analyzer.html*', lambda route: route.fulfill(body=cut, content_type='text/html'))
        await pg2.goto(SITE); await pg2.wait_for_timeout(1200)
        st = await load(pg2, F(4), 'Z', ['positive'], 6); c = flat(await card(pg2).inner_text()); sol = flat(await pg2.locator('#solutions').inner_text())
        ok('smallest one' not in st['t'] and 'candidate for the smallest, not certified' in st['t'] and 'no certificate for this row' in c and 'Why it is the smallest' not in c and 'candidate for the smallest, not certified' in sol, 'without a matching certificate N = 4 is shown as a candidate, in the verdict, the card and the Solutions card')
        async with pg2.expect_download() as dl: await pg2.locator('#checks [data-full="bmpy"]').first.click()
        t = open(await (await dl.value).path()).read()
        ok(t.startswith('# A positive integer solution of') and 'it is not certified' in t and 'least largest entry' not in t, 'and its script claims only "a positive integer solution"')
        st = await load(pg2, F(6), 'Z', ['positive'], 6)
        ok('The smallest one (least largest entry' in st['t'], 'the other rows keep their certificates')
        await b.close()
asyncio.run(main())
print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
