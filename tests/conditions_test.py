"""Offline test for tidal current arrows and the Harbor conditions panel.
Mocks NOAA Tides and Currents, the Weather Service and map tiles.
Usage: python3 tests/make_weather_fixtures.py && python3 tests/conditions_test.py [up|noaa-down]"""
import asyncio,json,io,re,sys,os,pathlib,datetime as dt,urllib.parse as up
from PIL import Image
from playwright.async_api import async_playwright
BASE=pathlib.Path('index.html').resolve().as_uri();CHROME=os.environ.get('CHROME_PATH');os.makedirs('tests/out',exist_ok=True)
FX=json.load(open('tests/fixtures/weather.json'));MODE=sys.argv[1] if len(sys.argv)>1 else 'up'
now=dt.datetime.now(dt.timezone.utc)
STATIONS=[('NYH1927','The Battery, 0.2 mi W of',40.7010,-74.0190,1),('ACT3191','Hell Gate (East River)',40.7780,-73.9360,None),('NYH1928','The Narrows, midchannel',40.6070,-74.0440,4),
 ('NYH1929','Brooklyn Bridge',40.7060,-73.9980,None),('NYH1930','Hudson River, Pier 92',40.7650,-74.0020,None),('NYH1931','Kill Van Kull, Bergen Point',40.6430,-74.1000,None),
 ('NYH1932','Brooklyn Bridge duplicate',40.7062,-73.9982,None),('FAR001','Far away',41.5,-72.0,None)]
mdapi={"count":len(STATIONS),"stations":[{"id":i,"name":n,"lat":la,"lng":lo,"currbin":b} for i,n,la,lo,b in STATIONS]}
tidest={"stations":[{"id":"8518750","name":"The Battery","lat":40.7006,"lng":-74.0142},{"id":"8531680","name":"Sandy Hook","lat":40.4669,"lng":-74.0094},{"id":"8517921","name":"Mill Basin","lat":40.6070,"lng":-73.9050}]}
def fmt(t):return t.strftime('%Y-%m-%d %H:%M')
def hilo():
    t0=(now-dt.timedelta(hours=30)).replace(minute=12,second=0,microsecond=0);out=[]
    for i in range(12):out.append({"t":fmt(t0+dt.timedelta(minutes=372*i)),"v":"%.3f"%(4.6 if i%2==0 else 0.3),"type":"H" if i%2==0 else "L"})
    return {"predictions":out}
def cp(sid):
    t0=(now-dt.timedelta(hours=30)).replace(minute=0,second=0,microsecond=0);ev=[];seq=['slack','flood','slack','ebb'];k=hash(sid)%5*0.2
    for i in range(24):
        ty=seq[i%4];v=0 if ty=='slack' else (1.6+k if ty=='flood' else -(2.1+k))
        ev.append({"Type":ty,"meanFloodDir":20,"Bin":"1","meanEbbDir":200,"Time":fmt(t0+dt.timedelta(minutes=186*i)),"Depth":"12","Velocity_Major":round(v,2)})
    return {"current_predictions":{"units":"knots","cp":ev}}
def tile():
    im=Image.new('RGB',(256,256),(225,226,228));b=io.BytesIO();im.save(b,'PNG');return b.getvalue()
async def main():
  async with async_playwright() as p:
    b=await p.chromium.launch(**({'executable_path':CHROME} if CHROME else {}),args=['--no-sandbox'])
    pg=await b.new_page(viewport={'width':390,'height':844},has_touch=True,timezone_id='America/New_York');errs=[];calls=[]
    pg.on('pageerror',lambda e:errs.append(str(e)))
    async def noaa(route):
        u=route.request.url;q=dict(up.parse_qsl(up.urlparse(u).query));calls.append(q.get('product') or 'mdapi')
        if MODE=='noaa-down':return await route.abort()
        if 'mdapi' in u:body=tidest if 'tidepredictions' in u else mdapi
        elif q['product']=='predictions':body=hilo()
        elif q['product']=='wind':body={"metadata":{"id":"8518750"},"data":[{"t":fmt(now-dt.timedelta(minutes=6)),"s":"9.33","d":"315.00","dr":"NW","g":"14.58","f":"0,0"}]}
        elif q['product']=='water_temperature':body={"metadata":{"id":"8518750"},"data":[{"t":fmt(now-dt.timedelta(minutes=6)),"v":"47.1","f":"0,0,0"}]}
        elif q['product']=='currents_predictions':body=cp(q['station'])
        else:return await route.abort()
        await route.fulfill(status=200,content_type='application/json',body=json.dumps(body),headers={'Access-Control-Allow-Origin':'*'})
    async def wx(route):
        u=route.request.url
        body=FX['points'] if '/points/' in u else FX['hourly'] if 'forecast/hourly' in u else FX['obs'] if 'observations' in u else FX['noalerts']
        await route.fulfill(status=200,content_type='application/geo+json',body=json.dumps(body),headers={'Access-Control-Allow-Origin':'*'})
    await pg.route('https://api.tidesandcurrents.noaa.gov/**',noaa)
    await pg.route('https://api.weather.gov/**',wx)
    await pg.route(re.compile(r'https://server\.arcgisonline\.com/.*'),lambda r:r.fulfill(status=200,content_type='image/png',body=tile()))
    await pg.route(re.compile(r'https://fonts\..*'),lambda r:r.abort())
    await pg.goto(BASE);await pg.wait_for_timeout(2500)
    arrows=await pg.eval_on_selector_all('.cur','e=>e.map(x=>x.getAttribute("aria-label"))')
    print(MODE,'chip:',(await pg.text_content('#windw')).strip(),'| arrows:',len(arrows),'| calls:',sorted(set(calls)))
    print(' sample arrow:',arrows[:2])
    await pg.screenshot(path=f'tests/out/cond_{MODE}_map.png')
    await pg.click('#windw');await pg.wait_for_timeout(500)
    print(' panel sections:',await pg.eval_on_selector_all('#wbody h3','e=>e.map(x=>x.textContent)'))
    print(' currents rows:',await pg.eval_on_selector_all('#wbody .crow .cv','e=>e.map(x=>x.textContent)'))
    print(' wind src:',await pg.eval_on_selector_all('#wbody .wsrc','e=>e[0]&&e[0].textContent'))
    await pg.screenshot(path=f'tests/out/cond_{MODE}_panel.png',full_page=True)
    await pg.click('#wdone')
    if arrows:
        await pg.click('.cur:not(.off) >> nth=0',force=True);await pg.wait_for_timeout(700)
        print(' current sheet:',await pg.text_content('#sh-t'),'|',await pg.eval_on_selector_all('.facts li','e=>e.map(x=>x.textContent)'))
        print(' curve:',await pg.get_attribute('.ccurve svg','aria-label'))
        print(' wac box:',(await pg.text_content('.wac') if await pg.locator('.wac').count() else await pg.text_content('#sb .wsrc'))[:200])
        await pg.evaluate("document.getElementById('hdl').click()");await pg.wait_for_timeout(400)
        await pg.screenshot(path=f'tests/out/cond_{MODE}_curve.png')
        bb=await pg.locator('.ccurve svg').bounding_box();await pg.mouse.click(bb['x']+bb['width']*0.6,bb['y']+bb['height']/2);await pg.wait_for_timeout(400)
        print(' tap curve -> slider:',await pg.input_value('#trange'),await pg.text_content('#tlabel'),'| map marker:',await pg.eval_on_selector_all('.ccurve .mp','e=>e.length'))
        await pg.screenshot(path=f'tests/out/cond_{MODE}_curve2.png')
        await pg.evaluate("document.getElementById('tlabel').click()");await pg.wait_for_timeout(200)
        await pg.screenshot(path=f'tests/out/cond_{MODE}_sheet.png')
        await pg.keyboard.press('Escape');await pg.evaluate("window.__ev(\"setSnap('peek')\")");await pg.wait_for_timeout(400)
    print(' slider visible:',not await pg.is_hidden('#tbar'))
    if await pg.is_hidden('#tbar'):
        await pg.goto(BASE+'#site-pier-26-kayak-dock');await pg.wait_for_timeout(1500);await pg.click('#pcard [data-pa=cond]');await pg.wait_for_timeout(1500)
        print(' site water:',await pg.eval_on_selector_all('#envcond .envrow','e=>e.map(x=>x.textContent)'));print(' errors',errs[:3]);await b.close();return
    a0=await pg.eval_on_selector_all('.cur','e=>e.map(x=>x.getAttribute("aria-label"))')
    await pg.fill('#trange','12');await pg.wait_for_timeout(300)
    a1=await pg.eval_on_selector_all('.cur','e=>e.map(x=>x.getAttribute("aria-label"))')
    print(' +3h label:',await pg.text_content('#tlabel'),'| arrow changed:',a0[:1]!=a1[:1],'|',a1[:1])
    await pg.screenshot(path=f'tests/out/cond_{MODE}_slider.png')
    bb=await pg.locator('#tstrip').bounding_box();y=bb['y']+bb['height']/2
    await pg.mouse.move(bb['x']+bb['width']*0.1,y);await pg.mouse.down()
    for f in (0.2,0.35,0.5):await pg.mouse.move(bb['x']+bb['width']*f,y,steps=4)
    await pg.wait_for_timeout(150);mid=await pg.input_value('#trange');await pg.screenshot(path=f'tests/out/cond_{MODE}_drag.png')
    await pg.mouse.move(bb['x']+bb['width']*0.7,y,steps=4);await pg.mouse.up();await pg.wait_for_timeout(250)
    print(' drag: mid',mid,'end',await pg.input_value('#trange'),await pg.text_content('#tlabel'),'| ref:',await pg.text_content('#tref'),'| night:',await pg.eval_on_selector_all('#tsvg .nt','e=>e.length'))
    print(' wind-against bars on strip:',await pg.eval_on_selector_all('#tsvg .wab','e=>e.length'),'| arrows flagged:',await pg.eval_on_selector_all('.cur.wa','e=>e.length'))
    await pg.screenshot(path=f'tests/out/cond_{MODE}_wac_map.png')
    await pg.keyboard.press('ArrowRight');await pg.wait_for_timeout(150);print(' key right ->',await pg.input_value('#trange'))
    await pg.click('#tplay');await pg.wait_for_timeout(1300);v=await pg.input_value('#trange');await pg.click('#tplay');print(' played to step',v)
    await pg.click('#tlabel');print(' back to:',await pg.text_content('#tlabel'),await pg.input_value('#trange'))
    await pg.goto(BASE+'#site-pier-26-kayak-dock');await pg.wait_for_timeout(1500);await pg.click('#pcard [data-pa=cond]');await pg.wait_for_timeout(1500)
    print(' site water:',await pg.eval_on_selector_all('#envcond .envrow','e=>e.map(x=>x.textContent)'))
    await pg.screenshot(path=f'tests/out/cond_{MODE}_site.png')
    await pg.goto(BASE+'#site-gerritsen-creek-kayak-launch');await pg.wait_for_timeout(1500);await pg.click('#pcard [data-pa=cond]');await pg.wait_for_timeout(1500)
    print(' site water 2:',await pg.eval_on_selector_all('#envcond .envrow','e=>e.map(x=>x.textContent)'))
    await pg.goto(BASE+'#explore');await pg.wait_for_timeout(400)
    await pg.click('#lbtn');print(' layer row:',await pg.text_content('[data-layer=cur]'));await pg.click('[data-layer=cur]');await pg.click('#ldone');await pg.wait_for_timeout(300)
    print(' arrows after toggle off:',await pg.eval_on_selector_all('.cur','e=>e.length'))
    print(' errors',errs[:3]);await b.close()
if __name__=="__main__":asyncio.run(main())
