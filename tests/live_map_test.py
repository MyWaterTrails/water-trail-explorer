"""Live map test (review finding 4.3, Dec 19): the fixture suites use a basemap with no water layer, so they cannot show
that spatial current arrows appear, sit on water and follow time. This runs the built app against the real basemap and
the live NOAA harbor model. Usage: python3 tests/live_map_test.py   (needs network)"""
import asyncio, pathlib, sys
from playwright.async_api import async_playwright

RESULTS = []
def ok(name, cond, detail=''):
    RESULTS.append((name, bool(cond))); print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail and not cond else ''))

FEATS = """(()=>{const m=window.__mwt.getMap();const seen=new Set(),out=[];
  for(const f of m.querySourceFeatures('sup')){const c=f.geometry.coordinates,k=c[0].toFixed(5)+','+c[1].toFixed(5);if(seen.has(k))continue;seen.add(k);
    const p=m.project(c),box=[[p.x-1,p.y-1],[p.x+1,p.y+1]];
    const here=m.queryRenderedFeatures(box).filter(x=>x.source!=='sup');
    const water=here.some(x=>x.sourceLayer==='water'),land=here.some(x=>['building','aeroway'].includes(x.sourceLayer));
    const r=m.getContainer().getBoundingClientRect(),inView=p.x>=0&&p.y>=0&&p.x<=r.width&&p.y<=r.height;
    out.push({k,dir:f.properties.dir,water,land,inView});}
  return out;})()"""

async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        pg = await (await b.new_context(viewport={'width': 1280, 'height': 900}, timezone_id='America/New_York')).new_page()
        errs = []; pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(pathlib.Path('index.html').resolve().as_uri() + '#explore'); await pg.wait_for_timeout(14000)
        ev = pg.evaluate
        have_model = await ev("!!window.__mwt.S.model")
        ok('live: NOAA harbor model loaded', have_model)
        await ev("window.__mwt.getMap().jumpTo({center:[-74.005,40.69],zoom:13.6,bearing:0})"); await pg.wait_for_timeout(5000)
        a = await ev(FEATS)
        vis = [f for f in a if f['inView']]
        ok('live: spatial arrows appear at zoom 13.6 near Pier 4', len(vis) >= 10, f'{len(vis)} in view')
        on_water = [f for f in vis if f['water'] and not f['land']]
        ok('live: every spatial arrow in view sits on water, none on buildings or piers', len(vis) > 0 and len(on_water) == len(vis), f'{len(vis) - len(on_water)} of {len(vis)} off water')
        T0 = await ev("Date.now()")
        # A tidal current reverses about every 6 hours, so compare now with 6 hours later
        await ev(f"window.__mwt.set({{t:{T0} + 6*3600e3}})"); await pg.wait_for_timeout(3000)
        b6 = {f['k']: f['dir'] for f in await ev(FEATS)}
        same = [f for f in a if f['k'] in b6]
        turned = sum(1 for f in same if abs(((f['dir'] - b6[f['k']] + 540) % 360) - 180) > 90)
        ok('live: arrows follow the time slider (most reverse 6 hours later)', same and turned >= len(same) // 2, f'{turned} of {len(same)} reversed')
        await ev("window.__mwt.set({t:null})"); await pg.wait_for_timeout(800)
        await ev("window.__mwt.getMap().jumpTo({zoom:11})"); await pg.wait_for_timeout(3000)
        z11 = await ev("+(/spatial arrows (\\d+)/.exec(window.__mwt.waterCheck())||[0,-1])[1]")
        ok('live: no spatial arrows when zoomed far out', z11 == 0, str(z11))
        # Missing model coverage never reads as slack: arrows are drawn only where the model has a value (code path),
        # and the station arrows stay separate markers, not part of the spatial layer.
        st = await ev("document.querySelectorAll('.mk.cur:not(.model)').length")
        ok('live: station arrows stay separate from the spatial layer', st > 0, str(st))
        ok('live: no page errors', not errs, str(errs[:2]))
        await b.close()
    n = sum(1 for _, c in RESULTS if c); print(f'\n{n}/{len(RESULTS)} passed (live basemap and NOAA model)')
    sys.exit(0 if n == len(RESULTS) else 1)

asyncio.run(main())
