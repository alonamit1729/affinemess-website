# Headless smoke test. From tools/diophantine-analyzer: python3 src/build.py; python3 -m http.server 8765 &; python3 tests/ui_smoke.py "3x^2-xy-y^2=36" "x^2+y^2+z^2=100|positive"
# KATEX_JS may point to a local katex.min.js (cdnjs is often unreachable from sandboxes).
import asyncio, sys
from playwright.async_api import async_playwright
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(executable_path='/usr/bin/google-chrome', args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width':1280,'height':1000})
        await ctx.route('https://cdnjs.cloudflare.com/ajax/libs/KaTeX/0.16.11/katex.min.js', lambda r: r.fulfill(path=__import__('os').environ.get('KATEX_JS', '/tmp/vendor-katex/x/package/dist/katex.min.js'), content_type='text/javascript'))
        pg = await ctx.new_page(); errs=[]; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto('http://localhost:8765/build/index.html'); await pg.wait_for_timeout(1000)
        for spec in sys.argv[1:]:
            eq, _, cons = spec.partition('|')
            for c in ['positive','nonneg','nonzero','distinct','primitive']:
                on = await pg.get_attribute(f'[data-c="{c}"]','aria-pressed') == 'true'
                if on != (c in cons.split(',')): await pg.click(f'[data-c="{c}"]')
            await pg.fill('input.eq', eq); await pg.press('input.eq','Enter'); await pg.wait_for_timeout(int(__import__("os").environ.get("W","3500")))
            v=(await pg.inner_text('#verdict')).replace('\n',' '); i=max(v.find('SETTLED'),v.find('PARTIAL'),v.find('OPEN'),v.find('NO SOLUTIONS'))
            ch=(await pg.inner_text('#checks')).replace('\n',' ')
            print('===', spec, '\n V:', v[:200], '\n S:', (await pg.inner_text('#solutions')).replace('\n',' ')[:330], '\n K:', ch[:700])
        await pg.locator('#checks').screenshot(path='/tmp/bq_checks.png')
        print('ERR', errs); await b.close()
asyncio.run(main())
