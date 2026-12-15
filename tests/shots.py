"""Screenshots of the running app with fixture data. Usage: python3 tests/shots.py [width] [height] [prefix] [dark]"""
import asyncio, sys
sys.path.insert(0, 'tests')
import fixtures as F
from playwright.async_api import async_playwright
W = int(sys.argv[1]) if len(sys.argv) > 1 else 393; H = int(sys.argv[2]) if len(sys.argv) > 2 else 852
P = sys.argv[3] if len(sys.argv) > 3 else 'shot'; DARK = len(sys.argv) > 4

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': W, 'height': H}, has_touch=W < 900, timezone_id='America/New_York', device_scale_factor=2, color_scheme='dark' if DARK else 'light')
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e))); pg.on('console', lambda m: m.type == 'error' and errs.append(m.text))
        await F.install(pg); await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(4000)
        for st in ['map', 'partial', 'expanded']:
            await pg.evaluate(f"window.__mwt.set({{sheet:'{st}'}})"); await pg.wait_for_timeout(900)
            await pg.screenshot(path=f'tests/out/{P}_{W}_{st}.png')
        await pg.evaluate("document.getElementById('exp').scrollTop=900"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f'tests/out/{P}_{W}_expanded2.png')
        await pg.evaluate("document.getElementById('exp').scrollTop=2000"); await pg.wait_for_timeout(300)
        await pg.screenshot(path=f'tests/out/{P}_{W}_expanded3.png')
        print('errors:', errs)
        await b.close()
asyncio.run(main())
