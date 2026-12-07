# The hollow circles on the chart (points of the curve where a denominator vanishes) are computed from the equations,
# so zooming must not make them appear or disappear (Alon, 2026-12-07: Bremner–Macleod N = 4).
#   python3 tests/holes_test.py [file:///path/to/index.html]
import asyncio, sys, time
from playwright.async_api import async_playwright
URL = sys.argv[1] if len(sys.argv) > 1 else 'file:///tmp/b8/index.html'
CASES = [['a/(b+c) + b/(c+a) + c/(a+b) = 4'], ['x/(y+1) + y/(x+1) = 3'], ['1/x + 1/y = 1/(x+y-3)']]
async def main():
    fails = 0
    async with async_playwright() as p:
        br = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        pg = await br.new_page(viewport={'width': 1280, 'height': 800}); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(URL); await pg.wait_for_timeout(1200)
        for lines in CASES:
            await pg.evaluate('l => window.__dio.load(l, "Z", [])', lines); t0 = time.time(); await pg.wait_for_timeout(800)
            while time.time() - t0 < 25 and (await pg.evaluate('window.__dio.state()'))['busy']: await pg.wait_for_timeout(400)
            box = await pg.evaluate("(() => { const b = document.getElementById('plot').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()")
            seen = []
            for k in range(14):  # zoom in, then out, in small steps around the centre
                await pg.mouse.move(*box); await pg.mouse.wheel(0, -60 if k < 7 else 60); await pg.wait_for_timeout(250)
                view = await pg.evaluate("window.__dio.view ? window.__dio.view() : null")
                seen.append((await pg.evaluate('window.__dio.holes()'), view))
            # every hole drawn at any zoom must be drawn at every zoom whose view contains it (with a margin)
            allh = {tuple(h) for hs, _ in seen for h in hs}; bad = []
            for hs, v in seen:
                if not v: continue
                x0, x1, y0, y1 = v; mx, my = (x1 - x0) * 0.04, (y1 - y0) * 0.04
                need = {h for h in allh if x0 + mx < h[0] < x1 - mx and y0 + my < h[1] < y1 - my}
                got = {tuple(h) for h in hs}
                if not need <= got: bad.append(sorted(need - got))
            ok = not bad and len(allh) > 0; fails += not ok
            print('ok  ' if ok else 'FAIL', lines[0], f'{len(allh)} excluded points', bad[:2])
        if errs: print('PAGE ERRORS', errs[:3]); fails += 1
        await br.close()
    print('excluded points stable under zoom' if not fails else f'{fails} failing'); sys.exit(1 if fails else 0)
asyncio.run(main())
