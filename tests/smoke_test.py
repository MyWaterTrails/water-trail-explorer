import asyncio,os,sys,pathlib
# Usage: python3 tests/smoke_test.py [url]   (default: local index.html). Needs: pip install playwright && playwright install chromium
BASE=sys.argv[1] if len(sys.argv)>1 else pathlib.Path('index.html').resolve().as_uri()
CHROME=os.environ.get('CHROME_PATH')
from playwright.async_api import async_playwright
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(**({'executable_path':CHROME} if CHROME else {}),args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':390,'height':844},has_touch=True); errs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    await pg.goto(BASE); await pg.wait_for_timeout(600)
    print('pois on',await pg.eval_on_selector_all('.poi','e=>e.length'),'badge',await pg.text_content('#lcount'))
    await pg.screenshot(path='l1.png')
    await pg.click('#lbtn'); await pg.wait_for_timeout(300); await pg.screenshot(path='l2.png')
    for lid in ['boat','tour','fish','rain']: await pg.click(f'[data-layer={lid}]')
    print('after toggles',await pg.eval_on_selector_all('.poi','e=>e.length'),await pg.text_content('#lcount'))
    await pg.click('#ldone'); await pg.wait_for_timeout(200)
    await pg.goto(BASE+'#poi-ferry-wall-street-ferry-terminal'); await pg.wait_for_timeout(900)
    print('poi sheet',await pg.text_content('#sh-t')); await pg.screenshot(path='l3.png')
    await pg.goto(BASE+'#poi-zone-ellis-island-bridge'); await pg.wait_for_timeout(900)
    await pg.click('#hdl'); await pg.wait_for_timeout(400); await pg.screenshot(path='l4.png')
    await pg.goto(BASE+'#site-halletts-cove-beach'); await pg.wait_for_timeout(800)
    print('facts',await pg.eval_on_selector_all('.facts li','e=>e.map(x=>x.textContent)'))
    # sites layer off
    await pg.goto(BASE+'#explore'); await pg.wait_for_timeout(300)
    await pg.click('#lbtn'); await pg.click('[data-layer=sites]'); await pg.click('#ldone')
    print('pins visible',await pg.evaluate("getComputedStyle(document.getElementById('pins')).display"))
    await pg.click('#lbtn'); await pg.click('#lreset'); await pg.click('#ldone')
    print('errors',errs); await b.close()
asyncio.run(main())
