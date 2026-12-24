"""NWS reliability (Dec 24): with NWS answering 503, the forecast card and the alerts screen say could not be loaded and
show Try again; once NWS answers again, Try again loads both. Also: one Back tap on the alerts screen goes back one step.
Fixture data only. Usage: python3 tests/nws_retry_test.py"""
import asyncio, sys
sys.path.insert(0, 'tests')
import fixtures as F
from playwright.async_api import async_playwright


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, has_touch=True, device_scale_factor=3, timezone_id='America/New_York')
        pg = await ctx.new_page(); errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await F.install(pg, 'up')
        down = {'on': True, 'n': 0}
        async def gate(route):
            u = route.request.url
            if down['on'] and ('/gridpoints/' in u or '/alerts/' in u): down['n'] += 1; return await route.fulfill(status=503, body='')
            return await route.fallback()
        await pg.route('**/api.weather.gov/**', gate)
        await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(4000)
        await pg.evaluate("sessionStorage.clear()")
        await pg.evaluate("window.__mwt.set({sheet:'expanded'})")
        await pg.wait_for_function("() => /could not be loaded/.test(document.querySelector('#g-weather')?.textContent || '')", timeout=20000)
        txt = ' '.join((await pg.inner_text('#g-weather')).split())
        print('forecast down:', txt[-80:], '| requests answered 503:', down['n'])
        btn = pg.locator('#g-weather [data-retry=nws]')
        print('Try again button visible:', await btn.is_visible(), '| height px:', (await btn.bounding_box())['height'])
        await pg.goto(F.BASE + '#notifications'); await pg.wait_for_timeout(500)
        await pg.wait_for_function("() => /alerts could not be loaded/.test(document.querySelector('#screen').textContent)", timeout=20000)
        print('alerts down shows Try again:', await pg.locator('#screen [data-retry=nws]').is_visible())
        await pg.screenshot(path='/tmp/alerts_down.png')
        down['on'] = False
        await pg.locator('#screen [data-retry=nws]').click()
        await pg.wait_for_function("() => !/could not be loaded|Loading NWS alerts/.test(document.querySelector('#screen').textContent)", timeout=15000)
        print('after Try again, alerts screen:', ' '.join((await pg.inner_text('#screen')).split())[:120])
        await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(800); await pg.evaluate("window.__mwt.set({sheet:'expanded'})")
        await pg.wait_for_function("() => !/could not be loaded|Loading the NWS/.test(document.querySelector('#g-weather')?.textContent || '')", timeout=15000)
        print('forecast after retry:', ' '.join((await pg.inner_text('#g-weather')).split())[:100])
        print('page errors:', errs); await b.close()


async def back_main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox']); pg = await (await b.new_context(viewport={'width':393,'height':852})).new_page()
        await F.install(pg, 'up'); await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(3000)
        await pg.goto(F.BASE + '#settings'); await pg.wait_for_timeout(400)
        await pg.goto(F.BASE + '#notifications'); await pg.wait_for_timeout(1500)
        await pg.evaluate("window.__mwt.set({})")  # redraw while open
        await pg.click('#n-back'); await pg.wait_for_timeout(600)
        print('after one Back tap:', await pg.evaluate("location.hash"), '(expect #settings)'); await b.close()

async def all_tests():
    await main(); await back_main()
asyncio.run(all_tests())
