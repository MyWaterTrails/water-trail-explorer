"""Offline test of the Explore model: arrows drive the environmental sheet, place markers open cards,
the planning anchor persists, return controls, layers, wind widget, GPS and model-backed supporting arrows.
Mocks NOAA, NWS, map tiles and the NYOFS model branch. Usage: python3 tests/explore_test.py"""
import asyncio, json, os, re, sys, pathlib, datetime as dt
sys.path.insert(0, 'tests')
import conditions_test as C  # reuse mock data builders
from playwright.async_api import async_playwright

BASE = pathlib.Path('index.html').resolve().as_uri()
os.makedirs('tests/out', exist_ok=True)
MODEL = json.load(open('tests/fixtures/nyofs.json'))
t0 = dt.datetime.now(dt.timezone.utc).replace(minute=0, second=0, microsecond=0) - dt.timedelta(hours=2)
MODEL['meta']['times'] = [(t0 + dt.timedelta(hours=i)).strftime('%Y%m%dT%H%M%SZ') for i in range(len(MODEL['frames']))]
OUT = {}


def ok(name, cond, detail=''):
    OUT[name] = bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''))


async def main():
    async with async_playwright() as p:
        b = await p.chromium.launch(**({'executable_path': C.CHROME} if C.CHROME else {}), args=['--no-sandbox'])
        ctx = await b.new_context(viewport={'width': 390, 'height': 844}, has_touch=True, timezone_id='America/New_York',
                                  geolocation={'latitude': 40.7003, 'longitude': -74.0150}, permissions=['geolocation'])
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))

        async def noaa(route):
            import urllib.parse as up
            u = route.request.url; q = dict(up.parse_qsl(up.urlparse(u).query))
            if 'mdapi' in u: body = C.tidest if 'tidepredictions' in u else {"stations": [dict(s, type='H', depth=8) for s in C.mdapi['stations']]}
            elif q['product'] == 'predictions': body = C.hilo()
            elif q['product'] == 'wind': body = {"data": [{"t": C.fmt(C.now - dt.timedelta(minutes=6)), "s": "11.7", "d": "225.00", "dr": "SW", "g": "17.5", "f": "0,0"}]}
            elif q['product'] == 'water_temperature': body = {"data": [{"t": C.fmt(C.now - dt.timedelta(minutes=6)), "v": "47.1", "f": "0,0,0"}]}
            elif q['product'] == 'currents_predictions': body = C.cp(q['station'])
            else: return await route.abort()
            await route.fulfill(status=200, content_type='application/json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})

        async def wx(route):
            u = route.request.url
            body = C.FX['points'] if '/points/' in u else C.FX['hourly'] if 'forecast/hourly' in u else C.FX['obs'] if 'observations' in u else C.FX['noalerts']
            await route.fulfill(status=200, content_type='application/geo+json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})
        await pg.route('https://api.tidesandcurrents.noaa.gov/**', noaa)
        await pg.route('https://api.weather.gov/**', wx)
        await pg.route('https://raw.githubusercontent.com/**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(MODEL), headers={'Access-Control-Allow-Origin': '*'}))
        await pg.route(re.compile(r'https://server\.arcgisonline\.com/.*'), lambda r: r.fulfill(status=200, content_type='image/png', body=C.tile()))
        await pg.route(re.compile(r'https://fonts\..*'), lambda r: r.abort())
        await pg.goto(BASE + '#explore'); await pg.wait_for_timeout(2600)
        ev = lambda c: pg.evaluate('c=>window.__ev(c)', c)

        # 1. persistent anchor and collapsed environmental sheet
        snap = await ev("document.getElementById('sheet').dataset.snap")
        title = await pg.text_content('#sh-t')
        ok('sheet visible and collapsed at start', snap == 'peek' and not await pg.is_hidden('#sheet'), snap)
        ok('sheet shows the Pier 4 anchor', 'Pier 4' in title, title)
        ok('anchor label shown', 'Pier 4' in (await pg.text_content('#anc')), (await pg.text_content('#anc')).strip())
        w = (await pg.text_content('#windw')).strip()
        ok('wind widget upper right: speed, direction, gusts', 'kt' in w and 'Gusts' in w, w)
        ok('old weather chip hidden', await pg.is_hidden('#wx'))
        envrows = await pg.eval_on_selector_all('#envcond .envrow > span:first-child', 'e=>e.map(x=>x.textContent)')
        ok('water temperature lives in the sheet', any('Water temperature' in r for r in envrows), envrows)
        await pg.screenshot(path='tests/out/ex_01_rest.png')

        # 2. tap a primary arrow while collapsed: sheet rises to half, no zoom
        k0 = await ev('V.k')
        await ev("selectStation('NYH1927')"); await pg.wait_for_timeout(500)
        ok('collapsed sheet rises to half on arrow selection', await ev("snap") == 'half', await ev('snap'))
        ok('sheet shows the selected station', 'Battery' in await pg.text_content('#sh-t'))
        ok('selecting an arrow does not zoom the map', abs(await ev('V.k') - k0) < 1e-9)
        ok('selected arrow marked', await ev("document.querySelector('.cur[data-cur=NYH1927]').getAttribute('aria-current')") == 'true')
        ok('arrow and speed label are one button', await ev("!!document.querySelector('.cur[data-cur=NYH1927] span')"))
        await pg.screenshot(path='tests/out/ex_02_arrow_half.png')
        await ev("setSnap('full')"); await pg.wait_for_timeout(1200)
        await ev("document.getElementById('nearwx').scrollIntoView()"); await pg.wait_for_timeout(200)
        nw = await pg.text_content('#nearwx')
        ok('station sheet lists nearest water data stations, not Water Trail sites', 'Nearest water data stations' in nw and 'Water Trail sites' not in (await pg.text_content('#sheet')) and 'ft' in nw and 'Current' in nw and 'nmi' in nw, nw[:160])
        ok('water data rows have curves', await ev("document.querySelectorAll('#nearwx .wxs svg').length") >= 3)
        await pg.screenshot(path='tests/out/ex_02c_water_stations.png')
        ok('slider has no current chart or wind-against-current marks', await ev("document.querySelectorAll('#tstrip svg path, #tstrip .wab, #tstrip .nt').length") == 0)
        await ev("setSnap('half')"); await pg.wait_for_timeout(450)
        corr = await ev("[byId['pier-4-beach'].desc, byId['pier-4-beach'].corr, poiById['boat-the-kayak-foundation']&&poiById['boat-the-kayak-foundation'].where, poiById['boat-brooklyn-bridge-park-boathouse'].where]")
        ok('Pier 4 and Pier 2 corrections applied', 'The Kayak Foundation' in corr[0] and 'Boathouse' not in corr[0] and corr[1]=='My Water Trails' and corr[2].startswith('Pier 4 Beach') and corr[3].startswith('Pier 2'), str(corr))
        b1 = await ev("[S.some(x=>x.id==='oyster-island'), !!poiById['scenic-oyster-island'], LAYERS.some(l=>l.id==='bridge'||l.id==='fish'), document.title, typeof wac==='function'&&wac()===null]")
        ok('Oyster Island is a scenic point, not a site; low bridges and fishing piers removed; app renamed', b1==[False,True,False,'My Water Trails Explorer',True], str(b1))
        ok('no Water Trail wording in visible app text except source credits', all('Water Trail map' in seg or 'My Water Trails' in seg for seg in (await ev("[...document.body.innerText.matchAll(/.{0,20}Water Trail.{0,12}/g)].map(m=>m[0])"))), '')
        ok('selected arrow uses the halo treatment by default', await ev("document.getElementById('map').dataset.sel") == 'halo')
        ok('station sheet says Inspecting', 'Inspecting' in await pg.text_content('#sheet .sh-head'))
        await ev("PROTO.sel='fill';mapEl.dataset.sel='fill'"); await pg.wait_for_timeout(150)
        ok('filled label treatment colors the speed label', await ev("getComputedStyle(document.querySelector('.cur[data-cur=NYH1927] span')).color") in ('rgb(255, 255, 255)',))
        await pg.screenshot(path='tests/out/ex_02b_arrow_fill.png')
        await ev("PROTO.sel='halo';mapEl.dataset.sel='halo'")

        # 3. already expanded: content swaps in place, height kept
        await ev("setSnap('full')"); await pg.wait_for_timeout(450); h0 = await ev("document.getElementById('sheet').offsetHeight")
        await ev("selectStation('NYH1928')"); await pg.wait_for_timeout(450)
        h1 = await ev("document.getElementById('sheet').offsetHeight")
        ok('full sheet stays full when another arrow is selected', await ev('snap') == 'full' and abs(h0 - h1) < 2, f'{h0}->{h1}')
        ok('content swapped to the new station', 'Narrows' in await pg.text_content('#sh-t'))
        await ev("setSnap('half')")

        # 4. time and layers survive a return to the anchor
        await ev("tBase=q15();setSim(20)"); await pg.wait_for_timeout(200)
        sim0 = await ev('simT'); layers0 = await ev('JSON.stringify(LS)')
        ok('label return control appears while away', await pg.is_visible('#aret'))
        await pg.click('#aret'); await pg.wait_for_timeout(800)
        ok('return goes back to the anchor context', await ev("ENV.type") == 'anchor' and 'Pier 4' in await pg.text_content('#sh-t'))
        ok('return keeps the selected time', await ev('simT') == sim0)
        ok('return keeps layer choices', await ev('JSON.stringify(LS)') == layers0)
        ok('return clears arrow selection', await ev("document.querySelectorAll('.cur[aria-current=true]').length") == 0)
        await pg.screenshot(path='tests/out/ex_03_returned.png')

        # 5. return control alternatives
        await ev("PROTO.ret='float';selectStation('NYH1927')"); await pg.wait_for_timeout(300)
        ok('floating return button variant', await pg.is_visible('#fret') and not await pg.is_visible('#aret'), (await pg.text_content('#fret')).strip())
        await pg.screenshot(path='tests/out/ex_04_float.png')
        await ev("PROTO.ret='sheet';openCur('NYH1927');renderAnchorUI()"); await pg.wait_for_timeout(200)
        ok('in-sheet return variant', await pg.is_visible('#sback') and await pg.is_hidden('#anc'), (await pg.text_content('#sback')).strip())
        await pg.screenshot(path='tests/out/ex_05_insheet.png')
        await ev("PROTO.ret='label';returnToAnchor()"); await pg.wait_for_timeout(700)
        await ev("setSim(0)")

        # 6. place cards keep the environmental context
        await ev("selectStation('NYH1927')"); await pg.wait_for_timeout(300)
        cases = [('site-pier-26-kayak-dock', 'Launch'), ('site-pier-2-kayak-dock', 'Landing'), ('poi-ferry-wall-street-ferry-terminal', 'Ferry terminal'),
                 ('poi-rest-rest-afloat-test-point-a', 'Rest Afloat'), ('poi-boat-brooklyn-bridge-park-boathouse', 'Boathouse'),
                 ('poi-pile-' , 'Hazard'), ('poi-eddy-', 'Water movement'), ('poi-scenic-oyster-island', 'Scenic point'), ('poi-zone-', 'Security zone')]
        for h, want in cases:
            if h.endswith('-'):
                h = 'poi-' + await ev(f"POIS.find(p=>p.id.startsWith('{h[4:]}')).id")
            await ev(f"location.hash='{h}'"); await pg.wait_for_timeout(450)
            vis = await pg.is_visible('#pcard'); kind = (await pg.text_content('#pcard .pk')).strip() if vis else ''
            ok(f'card for {want}', vis and want.lower() in kind.lower() and await pg.is_visible('#pcx'), f'{h}: {kind}')
            ok(f'{want} card keeps the station sheet', 'Battery' in await pg.text_content('#sh-t'))
            await pg.screenshot(path=f'tests/out/ex_06_card_{want.replace(" ","_").lower()}.png')
        ok('Rest Afloat layer off by default', await ev("defaults().rest") is False)
        await pg.click('#pcx'); await pg.wait_for_timeout(200)
        ok('X closes the card only', await pg.is_hidden('#pcard') and 'Battery' in await pg.text_content('#sh-t'))

        # 7. View conditions here
        await ev("location.hash='site-pier-26-kayak-dock'"); await pg.wait_for_timeout(400)
        await pg.click('#pcard [data-pa=cond]'); await pg.wait_for_timeout(500)
        ok('View conditions here points the sheet at the place', await ev("ENV.type") == 'place' and 'Pier 26' in await pg.text_content('#sh-t') and await pg.is_hidden('#pcard'))
        await pg.screenshot(path='tests/out/ex_07_conditions_here.png')
        await ev("returnToAnchor()"); await pg.wait_for_timeout(700)

        # 8. card anchored to the marker
        await ev("PROTO.card='marker'"); await ev("location.hash='poi-ferry-wall-street-ferry-terminal'"); await pg.wait_for_timeout(500)
        d = await ev("(()=>{const r=document.getElementById('pcard').getBoundingClientRect(),m=document.querySelector('.poi[aria-current=true]').getBoundingClientRect();const mx=m.x+m.width/2,my=m.y+m.height/2;return Math.min(Math.abs(r.bottom-my),Math.abs(r.top-my))})()")
        ok('marker-anchored card sits next to its marker', d < 72, f'{d:.0f}px')
        await pg.screenshot(path='tests/out/ex_08_card_marker.png')
        await ev("PROTO.card='dock';pcard.classList.remove('marker');placeCard()"); await pg.wait_for_timeout(200)
        ld = await ev("(()=>{const l=document.getElementById('lead');if(l.hidden)return null;const L=l.querySelector('line'),m=document.querySelector('.poi[aria-current=true]').getBoundingClientRect(),o=l.getBoundingClientRect();return Math.abs(+L.getAttribute('x2')-(m.x+m.width/2-o.x))})()")
        ok('free-space card has a leader line to its marker', ld is not None and ld < 3, str(ld))
        await pg.screenshot(path='tests/out/ex_08b_card_leader.png')
        await pg.click('#pcx')
        ok('leader line goes away with the card', await ev("document.getElementById('lead').hidden"))

        # 9. supporting arrows from the model, only where it agrees with the station
        await ev("const s=CST.find(x=>x.id==='NYH1927');const r=box();V.k=fitK*6;V.x=r.width/2-s.x*V.k;V.y=r.height*0.35-s.y*V.k;apply()"); await pg.wait_for_timeout(600)
        await ev("(()=>{const s=CST.find(x=>x.id==='NYH1927');tBase=q15();for(let v=0;v<=96;v++){const c=curNow(s,tBase+v*15*60e3);if(c&&c.type!=='slack'&&c.kt>0.8){setSim(v);return v}}})()"); await pg.wait_for_timeout(300)
        st = await ev("(()=>{const c=curNow(CST.find(x=>x.id==='NYH1927'),mapT());return c&&c.type})()")
        # make the model agree with the Battery station everywhere, then disagree
        await ev("(()=>{const c=curNow(CST.find(x=>x.id==='NYH1927'),mapT());const d=(c.dir)*Math.PI/180;for(const a of MOD.fr)for(let i=0;i<a.length/2;i++){a[2*i]=Math.round(Math.sin(d)*24);a[2*i+1]=Math.round(Math.cos(d)*24)}positionCurs()})()")
        n_agree = await ev("document.querySelectorAll('#sups i').length")
        await pg.screenshot(path='tests/out/ex_09_supporting.png')
        await ev("(()=>{for(const a of MOD.fr)for(let i=0;i<a.length;i++)a[i]=-a[i];positionCurs()})()")
        n_dis = await ev("document.querySelectorAll('#sups i').length")
        ok('supporting arrows drawn where model agrees', st in ('flood','ebb') and n_agree > 0, f'station {st}, {n_agree}')
        ok('no supporting arrows where model disagrees', n_dis == 0, n_dis)
        ok('supporting arrows are not interactive', await ev("getComputedStyle(document.getElementById('sups')).pointerEvents") == 'none')
        await ev("selectStation('NYH1927')"); await pg.wait_for_timeout(300)
        mc = (await pg.text_content('#modelchk')).strip()
        ok('station sheet shows the model check', 'Model check' in mc, mc[:90])
        await ev("PROTO.field=true;positionCurs()"); await pg.wait_for_timeout(200)
        ok('model field test overlay', await ev("document.querySelectorAll('#field i').length") > 20)
        await pg.screenshot(path='tests/out/ex_10_field.png')
        await ev("PROTO.field=false;setSim(0);positionCurs()")

        # 10. layers: four categories, zoom detail
        await pg.click('#lbtn'); await pg.wait_for_timeout(300)
        groups = await pg.eval_on_selector_all('#lgroups .lg h3', 'e=>e.map(x=>x.textContent)')
        ok('four layer categories in order', groups == ['Environmental conditions', 'Places & access', 'Marine navigation', 'Hazards & restrictions'], groups)
        ok('prototype test switches present', await ev("document.querySelectorAll('#proto [data-proto]').length") >= 7)
        await pg.screenshot(path='tests/out/ex_11_layers.png', full_page=True)
        await pg.click('#ldone')

        # 11. GPS recenter leaves anchor, time and selection alone
        await ev("setSnap('peek')"); await pg.wait_for_timeout(400)
        ok('map controls hidden while the sheet is raised, back at peek', await pg.is_visible('#gps'))
        env0 = await ev("JSON.stringify(ENV)")
        await pg.click('#gps'); await pg.wait_for_timeout(900)
        ok('GPS shows my location', not await pg.is_hidden('#me'))
        ok('GPS does not change the environmental context', await ev("JSON.stringify(ENV)") == env0)

        # 12. sites list opens the card on the map, not a sheet
        await ev("location.hash='sites'"); await pg.wait_for_timeout(300)
        await ev("location.hash='site-pier-40-public-access-dock'"); await pg.wait_for_timeout(800)
        ok('site from the list opens a card on the map', await pg.is_visible('#pcard') and 'Pier 40' in await pg.text_content('#pc-t'))
        await pg.click('#pcard [data-pa=det]'); await pg.wait_for_timeout(300)
        ok('Details opens a dialog, not a draggable sheet', await pg.is_visible('#dsheet') and 'Pier 40' in await pg.text_content('#dt'))
        await pg.screenshot(path='tests/out/ex_12_details.png')
        await pg.click('#dclose')

        ok('no page errors', not errs, errs[:3])
        await b.close()
    bad = [k for k, v in OUT.items() if not v]
    print(f'\n{len(OUT)-len(bad)}/{len(OUT)} passed'); sys.exit(1 if bad else 0)

asyncio.run(main())
