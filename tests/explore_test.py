"""Functional browser tests for the fresh Explore build. Fixture data only (see fixtures.py); not live NOAA/NWS.
Usage: python3 tests/explore_test.py [360 375 393 430 820 1280 data]"""
import asyncio, json, sys
sys.path.insert(0, 'tests')
import fixtures as F
from playwright.async_api import async_playwright

OUT = {}
SLACK_MS = int(F.SLACK.timestamp() * 1000)
WIDTHS = [(360, 780, 3), (375, 812, 3), (393, 852, 3), (430, 932, 3), (820, 1180, 2), (1280, 800, 1)]


def ok(name, cond, detail=''):
    OUT[name] = bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''))


async def open_page(p, w, h, dpr, mode='up', scheme='light'):
    b = await p.chromium.launch(args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': w, 'height': h}, has_touch=w < 900, device_scale_factor=dpr, timezone_id='America/New_York', color_scheme=scheme)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await F.install(pg, mode)
    await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(4000)
    return b, ctx, pg, errs


async def checks(p, w, h, dpr):
    tag = f'{w}px'; mobile = w < 900
    b, ctx, pg, errs = await open_page(p, w, h, dpr)
    ev = lambda c: pg.evaluate(c)
    S = lambda k: pg.evaluate(f'window.__mwt.S.{k}')
    setS = lambda o: pg.evaluate(f'window.__mwt.set({o})')

    # readings
    labels = await ev("[...document.querySelectorAll('#readings .lb')].map(e=>e.textContent)")
    ok(f'{tag} readings Current, Wind, Tide Height, Weather', labels == ['Current', 'Wind', 'Tide Height', 'Weather'], str(labels))
    vals = await ev("[...document.querySelectorAll('#readings .v')].map(e=>e.textContent)")
    ok(f'{tag} all four readings have live values', all(v != '—' for v in vals), str(vals))
    ctxs = await ev("[...document.querySelectorAll('#readings .c')].map(e=>e.textContent).join(' | ')")
    ok(f'{tag} current phase in words', 'Flood' in ctxs or 'Ebb' in ctxs or 'Slack' in ctxs, ctxs)
    clip = await ev("[...document.querySelectorAll('#readings .lb, #readings .v')].filter(e=>e.scrollWidth>e.clientWidth+1).map(e=>e.textContent+':'+e.scrollWidth+'/'+e.clientWidth)")
    ok(f'{tag} reading labels and values fit', not clip, str(clip))
    row = await ev("(()=>{const r=document.querySelector('.timerow');return [...r.children].filter(e=>!e.hidden&&e.offsetParent).filter(e=>e.getBoundingClientRect().right>r.getBoundingClientRect().right+1).map(e=>e.id+':'+Math.round(e.getBoundingClientRect().right)+'/'+Math.round(r.getBoundingClientRect().right))})()")
    ok(f'{tag} time row fits', not row, str(row))

    # map labels say Flood/Ebb/Slack
    ml = await ev("[...document.querySelectorAll('.mk.cur:not(.off) .lbl')].map(e=>e.textContent)")
    ok(f'{tag} map current labels name the phase', ml and all(x.split()[0] in ('Flood', 'Ebb', 'Slack', 'Events') for x in ml), str(ml))

    # DeepZoom-style slider: whole day, 15-minute steps, no tick labels, no Slack button
    ok(f'{tag} no Slack button in the time row', await ev("!document.getElementById('t-slack')"))
    ok(f'{tag} slider has no Now / hour labels', await ev("!document.getElementById('ticks')"))
    dt_txt = (await pg.text_content('#t-date')).strip()
    import re as _re
    ok(f'{tag} date button shows the date (e.g. Dec 15th)', bool(_re.match(r'^[A-Z][a-z]{2} \d{1,2}(st|nd|rd|th)$', dt_txt)), dt_txt)
    order = await ev("[...document.querySelectorAll('.timerow > *')].filter(e=>e.offsetParent).map(e=>e.id||e.className)")
    ok(f'{tag} Now sits right of the date button', order.index('t-date') < order.index('t-now'), str(order))
    ok(f'{tag} Now is shown as current at now', await ev("document.getElementById('t-now').getAttribute('aria-pressed')") == 'true')
    await pg.focus('#t-range')
    seen = []
    for _ in range(3):
        await pg.keyboard.press('ArrowRight'); await pg.wait_for_timeout(120); seen.append(await S('t'))
    ok(f'{tag} slider steps 15 minutes', all(t and t % 900000 == 0 for t in seen) and len(set(seen)) == 3, str(seen))
    await pg.click('#t-now'); await pg.wait_for_timeout(200)
    ok(f'{tag} Now restores present', await S('t') is None)
    kinds = await ev("[...document.querySelectorAll('#scrub .ev')].map(e=>e.className.replace('ev ',''))")
    ok(f'{tag} slider marks Slack, Max Flood and Max Ebb', all(k in kinds for k in ('slack', 'flood', 'ebb')), str(kinds))
    lbls = await ev("[...document.querySelectorAll('#evlabels span')].map(e=>e.textContent)")
    ok(f'{tag} mark labels read Slack, Flood, Ebb', lbls and set(lbls) <= {'Slack', 'Flood', 'Ebb'}, str(lbls))
    tsz = await ev("(()=>{const b=document.querySelector('#scrub .ev').getBoundingClientRect();return [b.width,b.height]})()")
    ok(f'{tag} slider marks have 24px or larger tap targets', min(tsz) >= 24, str(tsz))
    # the fixture slack can fall after midnight: show the day that holds it
    sday = 0 if await ev(f"{SLACK_MS} < window.__mwt.dayStart(1)") else 1
    if sday: await setS("{day:1,t:null,exact:false}"); await pg.wait_for_timeout(500)
    # live label while dragging, and snapping to a published event
    geo = await ev("(()=>{const r=document.getElementById('scrub').getBoundingClientRect();const a=window.__mwt.dayStart(window.__mwt.S.day);return {l:r.left,w:r.width,y:r.top+r.height/2,a,span:864e5}})()")
    X = lambda t: geo['l'] + (t - geo['a']) / geo['span'] * geo['w']
    if geo['a'] <= SLACK_MS < geo['a'] + geo['span']:
        sg = -1 if SLACK_MS - geo['a'] > 2 * 3600000 else 1
        await pg.mouse.move(X(SLACK_MS + sg * 90 * 60000), geo['y']); await pg.mouse.down(); await pg.wait_for_timeout(150)
        l1 = (await pg.text_content('#t-label')).strip()
        await pg.mouse.move(X(SLACK_MS + sg * 40 * 60000), geo['y']); await pg.wait_for_timeout(150)
        l2 = (await pg.text_content('#t-label')).strip()
        ok(f'{tag} time label updates live while dragging', l1 != l2 and await S('t') is not None, f'{l1} -> {l2}')
        await pg.mouse.move(X(SLACK_MS + sg * 4 * 60000), geo['y']); await pg.wait_for_timeout(150); await pg.mouse.up(); await pg.wait_for_timeout(300)
        ok(f'{tag} dragging near a published slack snaps to it', await S('t') == SLACK_MS and await S('exact') == 'slack', str(await S('t')))
        if sday: await setS("{day:1,t:null,exact:false}"); await pg.wait_for_timeout(400)
        else: await pg.click('#t-now'); await pg.wait_for_timeout(200)
    # slack mark: exact event; map shows Slack marker
    await pg.click(f'#scrub .ev[data-t="{SLACK_MS}"]'); await pg.wait_for_timeout(500)
    ok(f'{tag} slack mark inspects the exact published slack', await S('t') == SLACK_MS and await S('exact') == 'slack', str(await S('t')))
    lab = (await pg.text_content('#t-label')).strip()
    ok(f'{tag} time label says Slack', lab.startswith('Slack'), lab)
    exp_name = await ev(f"(()=>{{const ev=Object.values(window.__mwt.S.cev).find(a=>a.some(e=>e.t==={SLACK_MS}))||[];const i=ev.findIndex(e=>e.t==={SLACK_MS});const nx=ev.slice(i+1).find(e=>e.ty==='flood'||e.ty==='ebb');return nx?'Slack before '+(nx.ty==='flood'?'Flood':'Ebb'):'Slack'}})()")
    cline = (await pg.text_content('#readings [data-go=current] .c') or '').strip()
    ok(f'{tag} Current reading names the slack ({exp_name})', cline == exp_name, cline)
    row2 = await ev("(()=>{const r=document.querySelector('.timerow');return [...r.children].filter(e=>!e.hidden&&e.offsetParent).filter(e=>e.getBoundingClientRect().right>r.getBoundingClientRect().right+1).map(e=>e.id)})()")
    ok(f'{tag} time row fits while showing a Slack event', not row2, str(row2))
    sl = await ev("document.querySelectorAll('.mk.cur:not(.off) .slack').length")
    ok(f'{tag} map shows Slack marker at that time', sl >= 1, str(sl))
    await pg.screenshot(path=f'tests/out/t_slack_{w}.png')
    fl = await ev("(document.querySelector('#scrub .ev.flood')||{}).dataset?.t")
    if fl:
        await pg.click(f'#scrub .ev.flood[data-t="{fl}"]'); await pg.wait_for_timeout(300)
        ok(f'{tag} Max Flood mark inspects the published maximum', await S('exact') == 'flood' and (await pg.text_content('#t-label')).startswith('Max Flood'))
    await pg.click('#t-now'); await pg.wait_for_timeout(200)
    # wind in knots by default
    wv = (await pg.text_content('#readings [data-go=wind] .v')).strip()
    ok(f'{tag} wind shows in knots by default', wv.endswith('kt'), wv)

    # return to reference: inactive at reference, active away
    ok(f'{tag} return inactive at reference', await ev("document.getElementById('c-ret').dataset.state") == 'at')
    await setS("{focus:{kind:'station',id:'NYH1927',name:'The Battery, 0.2 mi W of',sub:'NOAA current station',lat:40.701,lon:-74.019}}"); await pg.wait_for_timeout(400)
    st = await ev("document.getElementById('c-ret').dataset.state+'|'+document.getElementById('c-ret').getAttribute('aria-label')")
    ok(f'{tag} return active away', st.startswith('away|Return to Pier 4 Beach'), st)
    ret_d = await ev("document.querySelector('#c-ret path').getAttribute('d')"); route_d = await ev("document.querySelector('#nav [data-tab=route] path').getAttribute('d')")
    ok(f'{tag} return uses the v13 navigation arrow', ret_d == 'M27 5L5 14L14 18L18 27Z', ret_d)
    ok(f'{tag} no Return button in the partial sheet', await ev("document.querySelectorAll('#dock .retbtn').length") == 0)
    if w < 900:
        await setS("{sheet:'expanded'}"); await pg.wait_for_timeout(700)
        xs = await ev("(()=>{const b=document.getElementById('x-ret');return b?b.dataset.state+'|'+b.querySelector('path').getAttribute('d'):'missing'})()")
        ok(f'{tag} expanded sheet has an active Return with the v13 arrow', xs == 'away|M27 5L5 14L14 18L18 27Z', xs)
        await setS("{sheet:'partial'}"); await pg.wait_for_timeout(700)
    await pg.click('#c-ret'); await pg.wait_for_timeout(400)
    ok(f'{tag} return restores reference', await S('focus') is None)

    # water tap -> area reading
    mp = await ev("(()=>{const m=document.getElementById('map').getBoundingClientRect();return [m.left+m.width*(innerWidth>=900?0.62:0.3),m.top+m.height*0.25]})()")
    await pg.mouse.click(mp[0], mp[1]); await pg.wait_for_timeout(700)
    f = await S('focus')
    ok(f'{tag} tapping water inspects an area', f and f['kind'] == 'water', str(f and f['name']))
    await setS("{focus:null}"); await pg.wait_for_timeout(300)

    # layers
    await pg.click('#c-layers'); await pg.wait_for_timeout(300)
    names = await ev("[...document.querySelectorAll('#ov-layers .lrow b')].map(e=>e.textContent)")
    ok(f'{tag} layers: Current arrows, Data stations, Tide stations, Spatial currents, Launches, Landings, Pull-ins', names == ['Current arrows', 'Data stations', 'Tide stations', 'Spatial currents', 'Launches', 'Landings', 'Pull-ins'], str(names))
    on = await ev("[...document.querySelectorAll('#ov-layers .lrow')].filter(b=>b.getAttribute('aria-checked')==='true').map(b=>b.dataset.layer)")
    ok(f'{tag} default layers: current arrows, data stations and tide stations', on == ['currents', 'data', 'tides'], str(on))
    nplace = await ev("document.querySelectorAll('.mk.place').length")
    ok(f'{tag} only the reference place shows by default', nplace == 1, str(nplace))
    await pg.click('#ov-layers [data-layer=launch]'); await pg.wait_for_timeout(500)
    ok(f'{tag} Launches layer shows launches', await ev("document.querySelectorAll('.mk.place.launch').length") > 5)
    await pg.click('#ov-layers [data-layer=spatial]'); await pg.wait_for_timeout(500)
    nsup = await ev("window.__mwt && (()=>{try{return document.querySelector('#map canvas')?1:0}catch(e){return 0}})()")
    await pg.click('#ov-layers #l-reset'); await pg.wait_for_timeout(300)
    await pg.click('#ov-layers .x'); await pg.wait_for_timeout(200)

    # place overlay (pull-in condition)
    await setS("{layers:{currents:true,tides:true,spatial:false,launch:false,landing:false,pullin:true}}"); await pg.wait_for_timeout(500)
    await ev("document.querySelector('.mk.place.pullin')?.click()"); await pg.wait_for_timeout(400)
    ov = await ev("document.getElementById('ov-place').hidden?'':document.getElementById('ov-place').textContent")
    ok(f'{tag} pull-in overlay shows source condition', 'Pull-in' in ov and 'Condition stated in source' in ov, ov[:80])
    await ev("document.querySelector('#ov-place .x')?.click()")
    await setS("{layers:{currents:true,tides:true,spatial:false,launch:false,landing:false,pullin:false}}")

    # expanded
    await setS("{sheet:'expanded'}"); await pg.wait_for_timeout(800)
    heads = await ev("[...document.querySelectorAll('#exp .ghead h2')].map(e=>e.textContent)")
    want = ['Tidal Conditions', 'Weather Conditions', 'Swell & Wave Energy', 'Marine Activity', 'Nearby launches & landings', 'Data & sources']
    ok(f'{tag} expanded sections in order', heads == want, str(heads))
    ok(f'{tag} current and tide charts drawn', await ev("document.querySelectorAll('#p-current svg.chart, #p-tide svg.chart').length") == 2)
    sec = await ev("[...document.querySelectorAll('.sec strong')].map(e=>e.textContent)")
    ok(f'{tag} visibility, sunset, water temp have values', len(sec) == 3 and all(s != '—' for s in sec), str(sec))
    sw = await ev("document.getElementById('g-swell').textContent")
    ok(f'{tag} swell from live grid with energy', 'kW/m' in sw and 'Upper New York Bay' in sw, sw[:100])
    mt = await ev("document.getElementById('g-marine').innerText")
    ok(f'{tag} marine card shows no Sample labels', 'sample' not in mt.lower() and 'Vessels reported' in mt, mt[:120])
    await ev("document.getElementById('m-toggle').click()"); await pg.wait_for_timeout(150)
    ok(f'{tag} marine details disclosure opens', not await pg.is_hidden('#m-types'))
    ok(f'{tag} no emergency wording', 'emergency' not in (await ev('document.body.innerText')).lower())
    ok(f'{tag} no kJ energy values', ' kJ' not in await ev('document.body.innerText'))
    # chart local cursor does not change global time
    t_before = await S('t')
    await ev("document.querySelector('#p-tide svg.chart').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
    box = await ev("(()=>{const r=document.querySelector('#p-tide svg.chart').getBoundingClientRect();return [r.left+r.width*0.6,r.top+r.height*0.5]})()")
    await pg.mouse.click(box[0], box[1]); await pg.wait_for_timeout(200)
    ro = (await ev("document.querySelector('#p-tide .readout').textContent")).strip()
    ok(f'{tag} tide chart local cursor reads a value', 'rising' in ro or 'falling' in ro, ro)
    ok(f'{tag} local cursor leaves global time alone', await S('t') == t_before)
    # list mode and event inspection lowers the sheet
    await pg.click('[data-group=tidal][data-mode=list]'); await pg.wait_for_timeout(500)
    rows = await ev("document.querySelectorAll('#g-tidal .evlist tbody tr').length")
    names = await ev("[...document.querySelectorAll('#g-tidal .evlist .slackr .lab span')].map(x=>x.textContent)")
    ok(f'{tag} event list names each slack before Flood or Ebb', names and all(n in ('Slack before Flood','Slack before Ebb') for n in names), str(names))
    ok(f'{tag} tidal list has events', rows > 4, str(rows))
    await pg.screenshot(path=f'tests/out/t_list_{w}.png')
    btn = pg.locator('#g-tidal .slackr [data-event], #g-tidal [data-event]').first
    if await btn.count():
        et = int(await btn.get_attribute('data-event'))
        await btn.click(); await pg.wait_for_timeout(700)
        ok(f'{tag} list event shows the map at exact time', await S('t') == et and (await S('sheet') == 'partial' or not mobile), str(await S('sheet')))
    else: ok(f'{tag} list event shows the map at exact time', False, 'slack row missing')
    await setS("{tideView:'charts',t:null,exact:false,sheet:'expanded'}"); await pg.wait_for_timeout(600)
    # weather tabs + list
    for tab in ['weather', 'precip', 'wind']:
        await pg.click(f'[data-tab={tab}]'); await pg.wait_for_timeout(250)
    await pg.click('[data-group=weather][data-mode=list]'); await pg.wait_for_timeout(400)
    rowsW = await ev("[...document.querySelectorAll('#g-weather .across th[scope=row]')].map(e=>e.textContent)")
    ok(f'{tag} weather list rows incl. gust and rain amount', 'Gust (kt)' in rowsW and 'Rain (in)' in rowsW, str(rowsW))
    await pg.click('[data-group=weather][data-mode=charts]')
    # date: day 9 is tidal only
    await setS("{day:9}"); await pg.wait_for_timeout(900)
    wtxt = await ev("document.getElementById('g-weather').textContent")
    ok(f'{tag} beyond 7 days: weather says not published, tides still shown', 'reach 7 days' in wtxt and await ev("document.querySelectorAll('#p-tide svg.chart').length") == 1, wtxt[:80])
    await setS("{day:0}"); await pg.wait_for_timeout(400)
    await pg.screenshot(path=f'tests/out/t_exp_{w}.png')
    await setS("{sheet:'partial'}"); await pg.wait_for_timeout(500)

    # nav and screens
    nav = await ev("[...document.querySelectorAll('#nav a')].map(a=>a.textContent.trim())")
    ok(f'{tag} nav Explore, Route, Trip, Settings', nav == ['Explore', 'Route', 'Trip', 'Settings'], str(nav))
    await pg.click('#c-bell'); await pg.wait_for_timeout(400)
    ok(f'{tag} notifications show live NWS alerts', 'Small Craft Advisory' in await ev("document.getElementById('screen').textContent"))
    await ev("location.hash='explore'"); await pg.wait_for_timeout(300)
    if mobile:
        # sheet drag: from partial, drag the handle up -> expanded, then down -> map
        g = await ev("(()=>{const r=document.getElementById('grab').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
        await pg.mouse.move(g[0], g[1]); await pg.mouse.down(); await pg.mouse.move(g[0], g[1] - 200, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(600)
        ok(f'{tag} drag handle up expands', await S('sheet') == 'expanded', await S('sheet'))
        await setS("{sheet:'partial'}"); await pg.wait_for_timeout(500)
        g = await ev("(()=>{const r=document.getElementById('grab').getBoundingClientRect();return [r.left+r.width/2,r.top+r.height/2]})()")
        await pg.mouse.move(g[0], g[1]); await pg.mouse.down(); await pg.mouse.move(g[0], g[1] + 160, steps=8); await pg.mouse.up(); await pg.wait_for_timeout(600)
        ok(f'{tag} drag handle down shows full map', await S('sheet') == 'map', await S('sheet'))
        vis = await ev("getComputedStyle(document.getElementById('readings')).display")
        ok(f'{tag} full map hides the four readings', vis == 'none', vis)
        await pg.screenshot(path=f'tests/out/t_map_{w}.png')
    ok(f'{tag} no page errors', not errs, '; '.join(errs)[:300])
    await b.close()


async def data_states(p):
    b, ctx, pg, errs = await open_page(p, 393, 852, 3)
    await ctx.set_offline(True); await pg.evaluate("dispatchEvent(new Event('offline'))"); await pg.wait_for_timeout(500)
    msg = (await pg.text_content('#net') or '').strip()
    ok('offline: status shown', msg.startswith('No connection'), msg)
    vals = await pg.evaluate("[...document.querySelectorAll('#readings .v')].map(e=>e.textContent)")
    ok('offline: loaded readings stay visible', all(v != '—' for v in vals), str(vals))
    await pg.screenshot(path='tests/out/t_offline.png')
    await ctx.set_offline(False); await pg.evaluate("dispatchEvent(new Event('online'))"); await pg.wait_for_timeout(1500)
    ok('reconnect: status clears', await pg.is_hidden('#net'))
    ok('offline: no page errors', not errs, '; '.join(errs)[:200]); await b.close()
    for mode, expect, miss in [('noaa-down', 'NOAA', ['Tide Height']), ('nws-down', 'NWS', ['Wind', 'Weather']), ('all-down', 'NOAA and NWS', ['Current', 'Wind', 'Tide Height', 'Weather'])]:
        b, ctx, pg, errs = await open_page(p, 393, 852, 3, mode)
        await pg.evaluate("sessionStorage.clear();localStorage.clear()")
        msg = (await pg.text_content('#net') or '').strip()
        ok(f'{mode}: status names the source', msg.startswith(expect), msg)
        items = await pg.evaluate("[...document.querySelectorAll('#readings .reading')].map(b=>[b.querySelector('.lb').textContent,b.querySelector('.v').textContent])")
        ok(f'{mode}: affected readings show a dash, not zero', all(v == '—' for n, v in items if n in miss), str(items))
        if mode == 'noaa-down':
            c = await pg.evaluate("document.querySelector('#readings [data-go=current] .c').textContent")
            ok('noaa-down: Current falls back to the harbor model area reading, labeled', 'model' in c, c)
        await pg.screenshot(path=f'tests/out/t_{mode}.png')
        ok(f'{mode}: no page errors', not errs, '; '.join(errs)[:200]); await b.close()
    b, ctx, pg, errs = await open_page(p, 393, 852, 3, 'up', 'dark')
    await pg.screenshot(path='tests/out/t_dark.png')
    await pg.evaluate("window.__mwt.set({sheet:'expanded'})"); await pg.wait_for_timeout(800)
    await pg.screenshot(path='tests/out/t_dark_exp.png')
    ok('dark scheme: no page errors', not errs); await b.close()
    # Dark is the app theme for testing, whatever the phone's system setting is
    b, ctx, pg, errs = await open_page(p, 393, 852, 3, 'up', 'light')
    bg = await pg.evaluate("getComputedStyle(document.getElementById('sheet')).backgroundColor")
    ok('dark theme applies with a light system setting', bg == 'rgb(11, 34, 48)', bg)
    await pg.evaluate("window.__mwt.set({sheet:'map'})"); await pg.wait_for_timeout(700)
    vis = await pg.evaluate("[...document.querySelectorAll('.sheet-acts button')].filter(x=>!x.hidden).map(x=>x.textContent)")
    ok('map state shows the Conditions label only', vis == ['Conditions'], str(vis))
    await pg.click('#to-part'); await pg.wait_for_timeout(700)
    ok('Conditions label raises the sheet to Partial', await pg.evaluate("window.__mwt.S.sheet") == 'partial')
    vis = await pg.evaluate("[...document.querySelectorAll('.sheet-acts button')].filter(x=>!x.hidden).map(x=>x.textContent)")
    ok('partial state shows no Full map or Details links (owner mockup)', vis == [], str(vis))
    # NOAA data stations: markers from MDAPI lists, latest Actual readings on tap
    nd = await pg.evaluate("document.querySelectorAll('.mk.data').length")
    ok('data stations show from NOAA water level, met and current meter lists', nd == 3, str(nd))
    ok('tide station marker is not doubled where a data station sits', await pg.evaluate("document.querySelectorAll('.mk.tide').length") == 0)
    await pg.evaluate("[...document.querySelectorAll('.mk.data')].find(e=>e.getAttribute('aria-label').includes('The Battery')).click()"); await pg.wait_for_timeout(900)
    rows = await pg.evaluate("[...document.querySelectorAll('#ov-place table.obs th')].map(e=>e.textContent)")
    ok('The Battery shows water level, wind, air and water temperature', rows == ['Water level', 'Wind', 'Air temp', 'Water temp'], str(rows))
    wtxt = await pg.evaluate("[...document.querySelectorAll('#ov-place table.obs td')].map(e=>e.textContent).join(' | ')")
    ok('station wind reads in knots from NOAA english units', '12 kt from WSW · G16' in wtxt, wtxt)
    ok('readings are labeled Actual', 'Actual · Point' in await pg.text_content('#ov-place'))
    await pg.click('#ov-place .x'); await pg.wait_for_timeout(300)
    await pg.evaluate("[...document.querySelectorAll('.mk.data')].find(e=>e.getAttribute('aria-label').includes('Narrows')).click()"); await pg.wait_for_timeout(900)
    ctext = await pg.evaluate("[...document.querySelectorAll('#ov-place table.obs tr')].map(e=>e.textContent).join(' | ')")
    ok('current meter shows measured current toward its direction', 'Current (measured)' in ctext and '1.6 kt toward SSW' in ctext, ctext)
    await pg.click('#ov-place .x'); await pg.wait_for_timeout(300)
    await pg.evaluate("[...document.querySelectorAll('.mk.data')].find(e=>e.getAttribute('aria-label').includes('Kings Point')).click()"); await pg.wait_for_timeout(900)
    krows = await pg.evaluate("[...document.querySelectorAll('#ov-place table.obs th')].map(e=>e.textContent)")
    ok('a missing NOAA reading is left out, not shown as zero', krows == ['Water level'], str(krows))
    await pg.click('#ov-place .x'); await pg.wait_for_timeout(300)
    # units in Settings
    await pg.evaluate("location.hash='settings'"); await pg.wait_for_timeout(400)
    await pg.click('[data-unit=wind][data-v=mph]'); await pg.click('[data-unit=dist][data-v=km]'); await pg.wait_for_timeout(300)
    await pg.evaluate("location.hash='explore'"); await pg.wait_for_timeout(600)
    wvm = (await pg.text_content('#readings [data-go=wind] .v')).strip()
    ok('Settings: wind can switch to mph', wvm.endswith('mph'), wvm)
    await pg.evaluate("window.__mwt.set({sheet:'expanded'})"); await pg.wait_for_timeout(900)
    near = await pg.evaluate("[...document.querySelectorAll('#exp .linkrow .sub')].map(e=>e.textContent).join(' | ')")
    ok('Settings: distances switch to kilometers', ' km' in near, near[:120])
    await pg.evaluate("localStorage.removeItem('mwt14-u-wind');localStorage.removeItem('mwt14-u-dist')")
    await pg.evaluate("window.__mwt.set({sheet:'partial'})"); await pg.wait_for_timeout(600)
    # date picker opens with focus on the selected day
    await pg.click('#t-date'); await pg.wait_for_timeout(300)
    ok('date picker focuses the selected day, not the close button', await pg.evaluate("document.activeElement.getAttribute('aria-pressed')") == 'true')
    ok('dark default: no page errors', not errs); await b.close()


async def main():
    only = sys.argv[1:]
    async with async_playwright() as p:
        for w, h, d in WIDTHS:
            if not only or str(w) in only: await checks(p, w, h, d)
        if not only or 'data' in only: await data_states(p)
    bad = [k for k, v in OUT.items() if not v]
    print(f'\n{len(OUT) - len(bad)}/{len(OUT)} passed (fixture data, not live NOAA/NWS)')
    for k in bad: print('  FAILED:', k)
    sys.exit(1 if bad else 0)

asyncio.run(main())
