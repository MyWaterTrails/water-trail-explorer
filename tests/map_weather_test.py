import asyncio,json,io,re,sys,os,pathlib
# Usage: python3 tests/make_weather_fixtures.py && python3 tests/map_weather_test.py up|down
# Mocks map tiles and the Weather Service so the test runs offline.
BASE=pathlib.Path('index.html').resolve().as_uri()
CHROME=os.environ.get('CHROME_PATH')
os.makedirs('tests/out',exist_ok=True)
from PIL import Image,ImageDraw
from playwright.async_api import async_playwright
FX=json.load(open('tests/fixtures/weather.json'))
def tile(z,x,y,sat=False):
    im=Image.new('RGB',(256,256),(70,90,70) if sat else (236,232,222));d=ImageDraw.Draw(im)
    d.rectangle([0,0,255,255],outline=(180,120,120));d.text((8,8),f"{z}/{x}/{y}",fill=(120,40,40))
    b=io.BytesIO();im.save(b,'PNG');return b.getvalue()
async def main(mode):
  async with async_playwright() as p:
    b=await p.chromium.launch(**({'executable_path':CHROME} if CHROME else {}),args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':390,'height':844},has_touch=True); errs=[];reqs=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    async def wx(route):
        u=route.request.url;reqs.append(u)
        if mode=='down': return await route.abort()
        if '/points/' in u: body=FX['points']
        elif 'forecast/hourly' in u: body=FX['hourly']
        elif 'observations/latest' in u: body=FX['obs']
        elif 'alerts/active' in u: body=FX['alerts'] if '-74.04' in u else FX['noalerts']
        else: return await route.abort()
        await route.fulfill(status=200,content_type='application/geo+json',body=json.dumps(body),headers={'Access-Control-Allow-Origin':'*'})
    async def tiles(route):
        u=route.request.url
        if mode=='down': return await route.abort()
        m=re.search(r'/(\d+)/(\d+)/(\d+)(@2x)?\.png',u)
        if m: z,x,y=m.group(1),m.group(2),m.group(3)
        else:
            m=re.search(r'/tile/(\d+)/(\d+)/(\d+)',u); z,y,x=m.group(1),m.group(2),m.group(3)
        await route.fulfill(status=200,content_type='image/png',body=tile(z,x,y,'arcgis' in u))
    await pg.route('https://api.weather.gov/**',wx)
    await pg.route(re.compile(r'https://(tile\.openstreetmap\.org|server\.arcgisonline\.com)/.*'),tiles)
    await pg.route(re.compile(r'https://fonts\..*'),lambda r:r.abort())
    await pg.goto(BASE); await pg.wait_for_timeout(1500)
    print(mode,'wx hidden',await pg.is_hidden('#wx'),'| chip:',(await pg.text_content('#windw')).strip(),'| tiled',await pg.evaluate("document.getElementById('map').classList.contains('tiled')"),'| tiles',await pg.eval_on_selector_all('#tiles img','e=>e.length'),'| attr',await pg.text_content('#attr'))
    await pg.screenshot(path=f'tests/out/{mode}1.png')
    if mode=='up':
      print('aria',await pg.get_attribute('#wx','aria-label'))
      await pg.click('#windw');await pg.wait_for_timeout(300);await pg.screenshot(path='tests/out/up2.png')
      print('sun',await pg.eval_on_selector_all('.sunrow b','e=>e.map(x=>x.textContent)'))
      await pg.click('#wdone')
      await pg.goto(BASE+'#site-pier-26-kayak-dock');await pg.wait_for_timeout(1500)
      await pg.evaluate("document.getElementById('hdl').click()");await pg.wait_for_timeout(100)
      await pg.evaluate("location.hash='explore'");await pg.evaluate("window.__ev(\"setSnap('peek')\")");await pg.wait_for_timeout(400)
      for _ in range(5): await pg.click('#zin'); await pg.wait_for_timeout(250)
      await pg.wait_for_timeout(800);await pg.screenshot(path='tests/out/up3.png')
      await pg.click('#lbtn');await pg.click('[data-base=satellite]');await pg.click('#ldone');await pg.wait_for_timeout(1200)
      await pg.screenshot(path='tests/out/up4.png')
      print('max tile z',await pg.evaluate("Math.max(...[...document.querySelectorAll('#tiles img')].map(i=>+i.style.zIndex))"))
    print('errors',errs[:3]); await b.close()
asyncio.run(main(sys.argv[1]))
