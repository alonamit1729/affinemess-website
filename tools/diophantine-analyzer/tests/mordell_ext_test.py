# The Mordell table's extension shards (data/mordell-ext/, 10^4 < |k| <= 1.5 * 10^5) load on first use, in the artifact
# build (inlined) and the site build (fetched), and give proven complete answers.
#   python3 tests/mordell_ext_test.py     (serve tools/diophantine-analyzer on 8765 and the repo root on 8770)
import asyncio, gzip, json, os, sys
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); XD = os.path.join(HERE, '..', 'data', 'mordell-ext')
URLS = [os.environ.get('BENCH_URL', 'http://localhost:8765/build/index.html'), os.environ.get('SITE_URL', 'http://localhost:8770/diophantine-analyzer.html')]

def cases():
    out = []
    for f in sorted(os.listdir(XD)):
        d = json.load(gzip.open(os.path.join(XD, f)))
        ks = sorted(d['points'], key=lambda k: (-len(d['points'][k]['p']), abs(int(k))))
        for k in [ks[0], ks[len(ks) // 2], ks[-1]]:  # most points, a middle one, none
            out.append((int(k), d['points'][k]['p']))
    return out

def qcases():
    # over Q (Dot, 2026-12-09): every rank-0 curve with torsion must list its t - 1 torsion points (the artifact's
    # shards carry no torsion list; they are the integral points), plus a rank-0 curve without torsion and a rank-1 curve
    out = []; extra = {}
    for f in sorted(os.listdir(XD)):
        d = json.load(gzip.open(os.path.join(XD, f)))
        for k, v in d['points'].items():
            if v['r'] == 0 and v['t'] > 1: out.append((int(k), v['p'], 'complete'))
            elif v['r'] == 0: extra.setdefault('none', (int(k), [], 'none'))
            else: extra.setdefault('inf', (int(k), None, 'infinite'))
    return out + list(extra.values())

async def main():
    bad = 0; cs = cases(); qs = qcases()
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path=os.environ.get('CHROME', '/usr/bin/google-chrome'))
        for url in URLS:
            pg = await b.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
            await pg.goto(url); await pg.wait_for_timeout(2500)
            for k, pts in cs:
                await pg.evaluate('([l]) => window.__dio.load(l, "Z", [])', [[f'y^2 = x^3 {"+" if k > 0 else "-"} {abs(k)}']])
                await pg.wait_for_timeout(700)
                for _ in range(60):
                    s = await pg.evaluate('window.__dio.state()')
                    if not s['busy']: break
                    await pg.wait_for_timeout(300)
                await pg.wait_for_timeout(400); s = await pg.evaluate('window.__dio.state()')
                want = sorted((str(x), str(sy * y)) for x, y in pts for sy in ([1, -1] if y else [1]))
                got = sorted((str(v[0]), str(v[1])) for v in s['sols'])
                ok = s['b'] == ('complete' if pts else 'none') and got == want and s['basis'] == 'verified'
                if not ok: bad += 1; print('FAIL', url, k, s['b'], s['basis'], got[:4], want[:4])
            for k, pts, want_b in (qs if url == URLS[0] else qs[::12] + qs[-2:]):
                await pg.evaluate('([l]) => window.__dio.load(l, "Q", [])', [[f'y^2 = x^3 {"+" if k > 0 else "-"} {abs(k)}']])
                await pg.wait_for_timeout(500)
                for _ in range(60):
                    s = await pg.evaluate('window.__dio.state()')
                    if not s['busy']: break
                    await pg.wait_for_timeout(300)
                await pg.wait_for_timeout(300); s = await pg.evaluate('window.__dio.state()')
                ok = (s['t'] or '').startswith('Infinitely many') if want_b == 'infinite' else s['b'] == want_b and s['basis'] == 'verified'
                if pts is not None:
                    want = sorted((str(x), str(sy * y)) for x, y in pts for sy in ([1, -1] if y else [1]))
                    ok = ok and sorted((str(v[0]), str(v[1])) for v in s['sols']) == want
                if not ok: bad += 1; print('FAIL over Q', url, k, s['b'], s['basis'], s['sols'][:4], pts)
            if errs: bad += 1; print('page errors', errs[:3])
            await pg.close()
        await b.close()
    print('mordell_ext_test:', len(cs), 'curves over Z x', len(URLS), 'builds,', len(qs), 'over Q,', 'ALL OK' if not bad else f'{bad} FAILED')
    sys.exit(1 if bad else 0)
asyncio.run(main())
