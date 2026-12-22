"""Run from repo root with the existing fixtures and MWT_CHROMIUM set."""
import asyncio, os
from playwright.async_api import async_playwright
import fixtures as F

async def run():
    async with async_playwright() as p:
        browser = await p.chromium.launch(executable_path=os.environ.get('MWT_CHROMIUM'),args=['--no-sandbox'])
        for w,h in [(393,852),(360,780),(430,932),(1280,800)]:
            mobile = w < 900
            for key in ['tide','current','wind','weather']:
                page = await browser.new_page(viewport=dict(width=w,height=h),has_touch=mobile,device_scale_factor=3 if mobile else 1,timezone_id='America/New_York',color_scheme='dark' if w in (393,1280) else 'light')
                errors=[]
                page.on('pageerror',lambda e: errors.append(str(e)))
                await F.install(page,'up')
                await page.goto(F.BASE+'#explore')
                await page.wait_for_timeout(1150)
                press = page.tap if mobile else page.click
                for target in [key,'tide']:
                    await press('[data-go='+target+']',timeout=15000)
                    await page.wait_for_timeout(850)
                    gap,tab = await page.evaluate("""k=>{
                      const rect=s=>document.querySelector(s).getBoundingClientRect();
                      const t=rect(k==='tide'?'#p-tide':k==='current'?'#p-current':'#g-weather');
                      return [Math.round(t.top-rect('.exp-head').bottom),window.__mwt.S.atmoTab]
                    }""",target)
                    print(w,key,target,gap,tab,errors,flush=True)
                    assert not errors and 0<=gap<=55 and (target in ('tide','current') or tab==target)
                    await press('#s-less',timeout=15000)
                    await page.wait_for_timeout(380)
                await page.close()
        await browser.close()
asyncio.run(run())
