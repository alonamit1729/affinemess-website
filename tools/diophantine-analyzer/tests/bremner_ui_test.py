# a/(b+c) + b/(a+c) + c/(a+b) = N (Bremner-Macleod) in the page, under every constraint setting (Alon, 2026-12-09).
#  1. With ">= 0" the elliptic-curve answer used to be skipped (only "Positive" alone was handled), leaving a bounded
#     search that cannot reach an 81-digit solution. For N != 2 a solution has no zero coordinate, so ">= 0" is "Positive".
#  2. The Solutions card lists the smallest positive solution even when it is too large to hold in the page (N = 24:
#     33,644 digits, shown by its ends), with a link to a text file holding every digit; long numbers elsewhere get a
#     "Full numbers" button.
#  3. The chart is a + b + c = 1, where the bounded component is bounded.
# From the repo root: python3 -m http.server 8765 &, python3 tools/diophantine-analyzer/src/build.py --site, then
# python3 tools/diophantine-analyzer/tests/bremner_ui_test.py
import asyncio, glob, os, sys
sys.set_int_max_str_digits(0)
from playwright.async_api import async_playwright
SITE = 'http://localhost:8765/diophantine-analyzer.html'
EXE = ([p for p in ['/usr/bin/google-chrome'] if os.path.exists(p)] + glob.glob('/opt/pw-browsers/chromium-*/chrome-linux*/chrome'))[0]
fails = 0
def ok(c, msg):
    global fails
    if not c: fails += 1
    print('ok  ' if c else 'FAIL', msg)
F = lambda N: f'a/(b+c)+b/(a+c)+c/(b+a)={N}'
G = lambda N: f'a(a+b)(a+c)+b(b+a)(b+c)+c(c+a)(c+b)={N}(a+b)(b+c)(c+a)'  # the same cubic with the denominators cleared: poles and (0,0,0) are solutions
S = lambda st: {tuple(v) for v in st['sols']}
big4 = lambda st: st['n'] == 6 and all(sorted(len(x) for x in v) == [79, 80, 81] for v in st['sols'])
inf = lambda st: st['b'] == 'complete' and 'Infinitely many' in st['t']
CASES = [
    (F(4), 'Z', ['positive'], lambda st: inf(st) and '81 digits' in st['t'] and big4(st), 'N = 4, Positive: the 81-digit solution'),
    (F(4), 'Z', ['nonneg'], lambda st: inf(st) and '81 digits' in st['t'] and 'Every nonnegative solution is positive' in st['t'] and big4(st), "N = 4, >= 0 (Alon's report): the same answer"),
    (F(4), 'Q', ['positive'], lambda st: inf(st) and '81 digits' in st['t'] and big4(st), 'N = 4, Positive over Q'),
    (F(4), 'Q', ['nonneg'], lambda st: inf(st) and big4(st), 'N = 4, >= 0 over Q'),
    (F(4), 'Z', ['nonneg', 'primitive'], lambda st: inf(st) and big4(st), 'N = 4, >= 0 with gcd 1'),
    (F(4), 'Z', ['positive', 'distinct'], lambda st: inf(st) and big4(st), 'N = 4, Positive and Distinct'),
    (F(4), 'Z', [], lambda st: inf(st), 'N = 4, no constraints: infinitely many'),
    (F(4), 'Z', ['nonzero'], lambda st: inf(st) and ('-1', '11', '4') in S(st), 'N = 4, != 0: infinitely many (general cubic route)'),
    (F(4), 'Z', ['distinct'], lambda st: inf(st), 'N = 4, Distinct'),
    (F(4), 'Z', ['primitive'], lambda st: inf(st), 'N = 4, gcd 1'),
    (F(4), 'Q', [], lambda st: inf(st), 'N = 4 over Q'),
    (F(19), 'Z', ['nonneg'], lambda st: st['b'] == 'none' and 'egg' in st['t'], 'N = 19, >= 0: none (no rational point on the egg)'),
    (F(19), 'Q', ['positive'], lambda st: st['b'] == 'none', 'N = 19, Positive over Q: none'),
    (F(1), 'Z', ['nonneg'], lambda st: st['b'] == 'none' and 'rank 0' in st['t'], 'N = 1, >= 0: none (rank 0)'),
    (F(1), 'Z', [], lambda st: st['b'] == 'none', 'N = 1: none'),
    # N = 2 is the one N with zero or repeated coordinates: (1, 1, 0) and (1, 1, 3)
    (F(2), 'Z', ['positive'], lambda st: inf(st) and S(st) == {('3', '1', '1'), ('1', '3', '1'), ('1', '1', '3')}, 'N = 2, Positive: multiples of (1, 1, 3)'),
    (F(2), 'Z', ['nonneg'], lambda st: inf(st) and len(S(st)) == 6 and ('1', '1', '0') in S(st) and ('1', '1', '3') in S(st), 'N = 2, >= 0: also multiples of (1, 1, 0)'),
    (F(2), 'Z', ['nonzero'], lambda st: inf(st) and len(S(st)) == 3 and ('1', '1', '0') not in S(st), 'N = 2, != 0: (1, 1, 0) drops out'),
    (F(2), 'Z', ['distinct'], lambda st: st['b'] == 'none', 'N = 2, Distinct: none'),
    (F(2), 'Z', ['positive', 'primitive'], lambda st: st['b'] == 'complete' and 'Exactly 3 positive' in st['t'] and len(S(st)) == 3, 'N = 2, Positive with gcd 1: exactly 3'),
    (F(2), 'Z', ['primitive'], lambda st: st['b'] == 'complete' and 'Exactly 12' in st['t'] and len(S(st)) == 12, 'N = 2, gcd 1: exactly 12'),
    (F(2), 'Q', ['nonneg'], lambda st: inf(st) and len(S(st)) == 6, 'N = 2, >= 0 over Q'),
    # the cleared cubic: the poles and the zero triple are solutions there
    (G(4), 'Z', ['nonneg'], lambda st: inf(st) and 'other than (0, 0, 0)' in st['t'] and ('0', '0', '0') in S(st) and st['n'] == 7, 'cleared cubic, N = 4, >= 0: (0, 0, 0) too'),
    (G(19), 'Z', ['nonneg'], lambda st: st['b'] == 'complete' and 'Exactly one nonnegative solution, (0, 0, 0)' in st['t'] and S(st) == {('0', '0', '0')}, 'cleared cubic, N = 19, >= 0: only (0, 0, 0)'),
    (G(19), 'Z', ['positive'], lambda st: st['b'] == 'none', 'cleared cubic, N = 19, Positive: none'),
    (G(1), 'Z', ['nonneg'], lambda st: st['b'] == 'complete' and S(st) == {('0', '0', '0')}, 'cleared cubic, N = 1, >= 0: only (0, 0, 0)'),
    (G(1), 'Z', ['primitive'], lambda st: st['b'] == 'complete' and 'Exactly 12' in st['t'] and len(S(st)) == 12 and ('1', '-1', '0') in S(st), 'cleared cubic, N = 1, gcd 1: the 12 poles'),
    (G(2), 'Z', ['nonneg'], lambda st: inf(st) and len(S(st)) == 7, 'cleared cubic, N = 2, >= 0'),
]

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=EXE, args=['--no-sandbox'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900}, accept_downloads=True)).new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        async def load(eq, d, cons, want_sol=False):
            await pg.evaluate('([l, d, c]) => window.__dio.load(l, d, c)', [[eq], d, cons]); st = None
            for _ in range(60):
                await pg.wait_for_timeout(500); st = await pg.evaluate('window.__dio.state()')
                if not st['busy'] and st['b'] and st['t'] not in ('Searching…', 'Solving exactly…') and st['n'] >= int(want_sol): break
            await pg.wait_for_timeout(300); return await pg.evaluate('window.__dio.state()')
        await pg.goto(SITE); await pg.wait_for_timeout(1200)
        for eq, d, cons, check, desc in CASES:
            st = await load(eq, d, cons, 7 if desc.startswith('cleared cubic, N = 4') else 6 if desc.startswith(('N = 4, Positive', 'N = 4, >= 0')) else 0)  # wait for the exact computation
            ok(bool(check(st)), f"{desc}: {d} {cons} -> [{st['b']}] n={st['n']} {st['t'][:110]}")
        # N = 24: the Solutions card lists the 33,644-digit solution by its ends, with a link to every digit
        for cons in (['positive'], ['nonneg']):
            await load(F(24), 'Z', cons); card = await pg.locator('#solutions').inner_text()
            ok('None found' not in card and '125073026973553…970688868181815' in card and '33,644' in card and '107' in card, f'N = 24 {cons}: the Solutions card shows the smallest solution, abbreviated')
            for where in ('#solutions', '#checks'):
                a = pg.locator(f'{where} a.fullnum').first
                async with pg.expect_download() as dl: await a.click()
                d = await dl.value; t = open(await d.path()).read()
                ok(d.suggested_filename == 'bremner-macleod-N24.txt' and 'a = 125073026973553' in t and t.rstrip().endswith('471987808485253') and len(t) > 100000, f'N = 24 {cons}: the link in {where} downloads every digit ({len(t):,} bytes)')
        # the Python script (Alon, 2026-12-09): self-contained, computes every digit; run it and compare with the stored numbers
        import subprocess, tempfile
        for N, cons in ((24, ['positive']), (144, ['nonneg']), (4, ['positive'])):  # N = 144: rank 2, generators with fractions
            await load(F(N), 'Z', cons, 6 if N != 24 else 0)
            async with pg.expect_download() as dl: await pg.locator('#checks [data-full="bmpy"]').first.click()
            d = await dl.value; tmp = tempfile.mkdtemp(); py = os.path.join(tmp, d.suggested_filename); await d.save_as(py)
            out = subprocess.run([sys.executable, py], cwd=tmp, capture_output=True, text=True, timeout=120)
            txt = open(os.path.join(tmp, f'bremner-macleod-N{N}.txt')).read() if out.returncode == 0 else ''
            v = [int(l.split('= ')[1]) for l in txt.splitlines() if l[:4] in ('a = ', 'b = ', 'c = ')]
            good = len(v) == 3 and all(x > 0 for x in v) and sum(v[i] * (v[i] + v[j]) * (v[i] + v[k]) for i, j, k in ((0, 1, 2), (1, 0, 2), (2, 0, 1))) == N * (v[0] + v[1]) * (v[1] + v[2]) * (v[0] + v[2])
            if N == 24: good = good and f'a = {v[0]}' in open(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'data', 'bremner', 'N24.txt')).read()
            ok(good and 'Checked' in out.stdout, f'N = {N}: {d.suggested_filename} runs and writes a positive solution ({max(len(str(x)) for x in v) if v else 0} digits) {out.stderr[-200:]}')
        await load(F(24), 'Z', ['positive']); ok(await pg.locator('#solutions [data-full="bmpy"]').count() == 1, 'N = 24: the Solutions card offers the Python script too')
        # too large for a file (over 1 MB), and too large for anything
        await load(F(38), 'Z', ['positive']); card = await pg.locator('#solutions').inner_text()
        ok('564916759514857…507896089493633' in card and '1,584,369' in card and await pg.locator('#solutions a.fullnum').count() == 0, 'N = 38: abbreviated, no file link (1.6 million digits)')
        await load(F(178), 'Z', ['positive']); card = await pg.locator('#solutions').inner_text()
        ok('173,112,152 digits' in card and 'None found' not in card and await pg.locator('#solutions [data-full="bmpy"]').count() == 1, 'N = 178: the size is stated, the Python script is offered')
        # computed in the page: 134 digits are shown by their ends, the button saves all of them
        st = await load(F(6), 'Z', ['nonneg'], True); card = await pg.locator('#solutions').inner_text()
        ok('…' in card and st['n'] == 6, 'N = 6: numbers over 120 digits are shown by their ends')
        async with pg.expect_download() as dl: await pg.locator('#solutions [data-full]').first.click()
        d = await dl.value; t = open(await d.path()).read(); v = [int(l.split('= ')[1]) for l in t.splitlines() if l[:4] in ('a = ', 'b = ', 'c = ')]
        ok(len(v) == 3 and all(x > 0 for x in v) and sum(v[i] * (v[i] + v[j]) * (v[i] + v[k]) for i, j, k in ((0, 1, 2), (1, 0, 2), (2, 0, 1))) == 6 * (v[0] + v[1]) * (v[1] + v[2]) * (v[0] + v[2]),
           f'N = 6: "Full numbers" saves {d.suggested_filename} with a solution in full ({max(len(str(x)) for x in v)} digits)')
        st = await load(F(4), 'Z', ['positive'], True); card = await pg.locator('#solutions').inner_text()
        ok('154476802108746166441951315019919837485664325669565431700026634898253202035277999' in card, 'N = 4: the 81-digit numbers are still written out')
        # a huge Pell unit: the button saves x and y in full
        await load('x^2-1000099y^2=1', 'Z', [])
        async with pg.expect_download() as dl: await pg.locator('[data-full]').first.click()
        d = await dl.value; t = open(await d.path()).read(); xy = [int(l.split('= ')[1]) for l in t.splitlines() if l[:4] in ('x = ', 'y = ')]
        ok(len(xy) == 2 and xy[0] ** 2 - 1000099 * xy[1] ** 2 == 1 and xy[1] > 0, f'Pell x^2 - 1000099y^2 = 1: the saved fundamental solution checks ({len(str(xy[0]))} digits)')
        # the chart a + b + c = 1
        await load(F(178), 'Z', ['positive']); cap = (await pg.locator('#plotcap').inner_text()).replace(' ', ' ').lower(); view = await pg.evaluate('window.__dio.view()')
        ok('a + b + c = 1' in cap and view and max(abs(x) for x in view) < 20, f'N = 178: chart a + b + c = 1, view {[round(x, 1) for x in view]}')
        await load('x^3+y^3=z^3', 'Z', []); cap = (await pg.locator('#plotcap').inner_text()).replace(' ', ' ').lower()
        ok('chart z = 1' in cap, 'other homogeneous cubics keep the chart z = 1')
        ok(not errs, 'no page errors ' + '; '.join(errs)[:200])
        await b.close()
    print('ALL OK' if not fails else f'{fails} FAILURES'); sys.exit(1 if fails else 0)
asyncio.run(main())
