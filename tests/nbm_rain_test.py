"""Hourly rain from the NOAA blend (MWT-050): the Precipitation chart reads the blend's hourly chance and intensity for
a launch it covers, and keeps the NWS grid when the blend is missing or too old. Fixture data only.
Run: python3 tests/nbm_rain_test.py"""
import asyncio, sys, datetime as dt
from zoneinfo import ZoneInfo
sys.path.insert(0, 'tests')
import fixtures as F
from playwright.async_api import async_playwright

FAILS = []
def check(name, ok, got=''):
    print(('PASS ' if ok else 'FAIL ') + name + ('' if ok else f'  (got {got!r})'))
    if not ok: FAILS.append(name)

NY = ZoneInfo('America/New_York')

async def tip_at(pg, hours_ahead):
    """Tap label text for the hour that starts hours_ahead after the current hour."""
    t = F.H0 + dt.timedelta(hours=hours_ahead)
    mid = t.astimezone(NY).replace(hour=0, minute=0, second=0, microsecond=0)
    steps = int((t - mid).total_seconds() // 3600)
    svg = pg.locator('#ch-rain svg')
    await svg.focus(); await pg.keyboard.press('Home')
    for _ in range(steps): await pg.keyboard.press('ArrowRight')
    return (await pg.evaluate("(()=>{const t=document.querySelector('#ch-rain .ctip');return t&&!t.hidden?t.innerText:''})()")).replace('\u202f', ' ')

async def open_rain(b, nbm):
    ctx = await b.new_context(viewport={'width': 393, 'height': 852}, has_touch=True, timezone_id='America/New_York')
    pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
    await F.install(pg, nbm=nbm); await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(4000)
    await pg.evaluate("window.__mwt.set({sheet:'expanded'})"); await pg.wait_for_timeout(800)
    tab = pg.locator('button', has_text='Precipitation').first
    await tab.scroll_into_view_if_needed(); await tab.click(); await pg.wait_for_timeout(500)
    return ctx, pg, errs

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox'])
        # 1. Blend present and recent: its hourly values are used
        ctx, pg, errs = await open_rain(b, F.nbm_fixture())
        t1, t2, t3 = await tip_at(pg, 1), await tip_at(pg, 2), await tip_at(pg, 3)
        check('blend hour with 0.18 in reads Moderate, its own 60% chance', t1.endswith('· 60%\nModerate'), t1)
        check('blend hour with 0.45 in reads Heavy, 90% chance', t2.endswith('· 90%\nHeavy'), t2)
        check('blend hour with no rain reads No rain, 10% chance', t3.endswith('· 10%\nNo rain'), t3)
        summ = await pg.evaluate("document.querySelector('#ch-rain').parentElement.innerText")
        check('summary uses the blend for this hour (Light, 30%)', 'Light rain this hour, 30% chance' in summ, summ[-200:])
        check('no page errors with the blend', not errs, errs)
        await ctx.close()
        # 2. Blend run too old (8 hours): the NWS grid is kept
        ctx, pg, errs = await open_rain(b, F.nbm_fixture(run_age_h=8))
        t1 = await tip_at(pg, 1)
        check('an 8-hour-old blend is not used', not t1.endswith('· 60%\nModerate'), t1)
        await ctx.close()
        # 3. No blend file at all: the chart still works from the NWS grid
        ctx, pg, errs = await open_rain(b, None)
        t1 = await tip_at(pg, 1)
        check('without the blend the tap label still shows a time and chance', '%' in t1 or 'Not available' in t1, t1)
        check('no page errors without the blend', not errs, errs)
        await ctx.close()
        await b.close()
    print('\nall checks passed' if not FAILS else f'\n{len(FAILS)} failed')
    sys.exit(1 if FAILS else 0)

asyncio.run(main())
