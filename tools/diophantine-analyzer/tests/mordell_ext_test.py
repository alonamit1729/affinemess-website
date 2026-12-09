# The Mordell table's extension shards (data/mordell100k/, 10^4 < |k| <= 10^5) load on first use, in the artifact
# build (inlined) and the site build (fetched), and give proven complete answers.
#   python3 tests/mordell_ext_test.py     (serve tools/diophantine-analyzer on 8765 and the repo root on 8770)
import asyncio, gzip, json, os, sys
from playwright.async_api import async_playwright
HERE = os.path.dirname(os.path.abspath(__file__)); XD = os.path.join(HERE, '..', 'data', 'mordell100k')
URLS = [os.environ.get('BENCH_URL', 'http://localhost:8765/build/index.html'), os.environ.get('SITE_URL', 'http://localhost:8770/diophantine-analyzer.html')]

def cases():
    out = []
    for f in sorted(os.listdir(XD)):
        d = json.load(gzip.open(os.path.join(XD, f)))
        ks = sorted(d['points'], key=lambda k: (-len(d['points'][k]['p']), abs(int(k))))
        for k in [ks[0], ks[len(ks) // 2], ks[-1]]:  # most points, a middle one, none
            out.append((int(k), d['points'][k]['p']))
    return out

async def main():
    bad = 0; cs = cases()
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
                ok = s['b'] == ('complete' if pts else 'none') and got == want and s['basis'] == 'cited'
                if not ok: bad += 1; print('FAIL', url, k, s['b'], s['basis'], got[:4], want[:4])
            if errs: bad += 1; print('page errors', errs[:3])
            await pg.close()
        await b.close()
    print('mordell_ext_test:', len(cs), 'curves x', len(URLS), 'builds,', 'ALL OK' if not bad else f'{bad} FAILED')
    sys.exit(1 if bad else 0)
asyncio.run(main())
