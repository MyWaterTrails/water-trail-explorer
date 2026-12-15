"""Screenshots of the running app (fixture data). Usage: python3 tests/shots.py [width] [height] [prefix]"""
import asyncio, sys
sys.path.insert(0, 'tests')
import mwt_fixtures as F
from playwright.async_api import async_playwright
W = int(sys.argv[1]) if len(sys.argv) > 1 else 393; H = int(sys.argv[2]) if len(sys.argv) > 2 else 852; P = sys.argv[3] if len(sys.argv) > 3 else 'shot'
async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': F.CHROME} if F.CHROME else {}), args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': W, 'height': H}, has_touch=W < 900, timezone_id='America/New_York', device_scale_factor=2 if W < 900 else 1)
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await F.install(pg); await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(3500)
        ev = lambda c: pg.evaluate('c=>window.__ev(c)', c)
        for snap in ['peek', 'half', 'full']:
            try: await ev(f"setSnap('{snap}')")
            except Exception as e: print('snap', snap, e)
            await pg.wait_for_timeout(700); await pg.screenshot(path=f'tests/out/{P}_{W}_{snap}.png', full_page=False)
        print('errors:', errs)
        await b.close()
asyncio.run(main())
