import json
import re
"""Functional browser tests for the fresh Explore build. Fixture data only (see fixtures.py); not live NOAA/NWS.
Usage: python3 tests/explore_test.py [360 375 393 430 820 1280 data]"""
import asyncio, json, re, sys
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

    # Allow concurrent fixture requests to complete before checking all four readings.
    await pg.wait_for_function("""() => document.querySelectorAll('#readings .v').length === 4 && [...document.querySelectorAll('#readings .v')].every(e => e.textContent.trim() !== '—')""", timeout=12000)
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
    ok(f'{tag} map current badges show speed in kt or Slack', ml and all(re.fullmatch(r'(<0\.1|\d+\.\d) kt|Slack|Events', x) for x in ml), str(ml))
    await pg.wait_for_timeout(1500)
    sub = await ev("[...document.querySelectorAll('.mk.cur')].filter(e=>/^Test /.test(e.getAttribute('aria-label'))).map(e=>e.getAttribute('aria-label'))")
    ids = await ev("(window.__mwt.S.cst||[]).map(x=>x.id)")
    pos = await ev("(()=>{const m=window.__mwt.getMap(),c=m.getContainer().getBoundingClientRect(),S=window.__mwt.S;return [...document.querySelectorAll('.mk.cur')].map(e=>{const id=[...S.cst].find(s=>e.getAttribute('aria-label').startsWith(s.name.split(',')[0].replace(/\\s*\\(.*\\)/,'')))||null;const r=e.getBoundingClientRect();return {mlClass:e.classList.contains('maplibregl-marker'),cx:Math.round(r.left+r.width/2-c.left),cy:Math.round(r.top+r.height/2-c.top)}})})()")
    exp = await ev("(()=>{const m=window.__mwt.getMap();return [...document.querySelectorAll('.mk.cur')].map(e=>{const t=getComputedStyle(e).transform;return t})})()")
    ok(f'{tag} current markers keep MapLibre positioning (no arrow pushed off its station)', pos and all(p_['mlClass'] for p_ in pos), str(pos)[:200])
    drift = await ev("(()=>{const m=window.__mwt.getMap(),c=m.getContainer().getBoundingClientRect(),out=[];for(const e of document.querySelectorAll('.mk.maplibregl-marker')){if(getComputedStyle(e).position!=='absolute')out.push('not absolute');}return out.length?out.slice(0,3):'ok'})()")
    ok(f'{tag} every map marker is absolutely positioned', drift == 'ok', str(drift))
    if w >= 1280:
        sc = await ev("(()=>{const off=[...document.querySelectorAll('.mk.cur:not(.model).off')].length;const n=+(/spatial arrows (\\d+)/.exec(window.__mwt.waterCheck())||[0,-1])[1];return {off,n,green:!!window.__mwt.getMap().getLayer('sup2')}})()")
        ok(f'{tag} station arrows are never hidden', sc['off'] == 0, str(sc))
        ok(f'{tag} spatial arrows: at most 140, and the small green supporting arrows are gone', 0 <= sc["n"] <= 140 and not sc['green'], str(sc))
        await ev("window.__mwt.getMap().jumpTo({zoom:11})"); await pg.wait_for_timeout(1500)
        z11 = await ev("+(/spatial arrows (\\d+)/.exec(window.__mwt.waterCheck())||[0,-1])[1]")
        ok(f'{tag} spatial arrows: none when zoomed far out', z11 == 0, str(z11))
        await ev("window.__mwt.getMap().jumpTo({zoom:13.6})"); await pg.wait_for_timeout(1200)
    ok(f'{tag} stations with other NOAA type codes or none are kept', 'SUB0005' in ids and 'SUB0006' in ids, str(ids))
    ok(f'{tag} a duplicate within half a mile of a harmonic station is dropped', 'SUB0007' not in ids and 'NYH1929' in ids, str(ids))
    shapes = await ev("[...document.querySelectorAll('.mk.cur .arw')].map(a=>a.dataset.shape)")
    ok(f'{tag} every loaded current station draws an arrow or Slack bar (not only harmonic stations)', len(shapes) >= (5 if w >= 820 else 2) and sub and all(x in ('arrow', 'bar') for x in shapes), str(shapes))
    ok(f'{tag} subordinate stations without a NOAA series show an estimate between published times', sub and all(('estimated between NOAA published times' in x) or ('Slack' in x) for x in sub), str(sub))
    gaps = await ev("[...document.querySelectorAll('.mk.cur:not(.off):not(.compact)')].map(e=>{const g=e.querySelector('.arw path, .arw rect'), svg=g.ownerSVGElement, m=g.getScreenCTM(), n=g.getTotalLength(); let low=-1e9; for(let i=0;i<=200;i++){const q=g.getPointAtLength(n*i/200), pt=svg.createSVGPoint(); pt.x=q.x; pt.y=q.y; low=Math.max(low, pt.matrixTransform(m).y)} return Math.round(e.querySelector('.lbl').getBoundingClientRect().top-low)})")
    ok(f'{tag} speed badge sits about 3 px below its arrow', gaps and all(1 <= g <= 5 for g in gaps), str(gaps))
    sizes = await ev("[...document.querySelectorAll('.mk.cur')].map(e=>e.getBoundingClientRect().width)")
    ok(f'{tag} arrows sized 32 to 46 px by speed', sizes and all(31 <= w <= 47 for w in sizes), str(sizes))
    bst = await ev("(()=>{const l=document.querySelector('.mk.cur .lbl');if(!l)return '';const c=getComputedStyle(l);return c.fontSize+'|'+c.color+'|'+c.backgroundColor})()")
    ok(f'{tag} badge is 13px white on the sheet colour', bst == '13px|rgb(255, 255, 255)|rgb(11, 34, 48)', bst)
    fam = await ev("(()=>{const l=document.querySelector('.mk.cur .lbl');return l?getComputedStyle(l).fontFamily:''})()")
    ok(f'{tag} badge uses Inter, not the map library font', fam.startswith('Inter'), fam)
    sl = await ev("(()=>{const r=document.getElementById('t-range'),th=document.querySelector('#scrub .thumb'),tk=document.querySelector('#scrub .tick');return {max:+r.max,val:+r.value,left:th.style.left,tick:!tk.hidden}})()")
    ok(f'{tag} today slider starts at now (far left) and spans 24 hours with a midnight tick', sl['max'] == 96 and sl['val'] == 0 and sl['left'] in ('0%', '0px') and sl['tick'], str(sl))
    evm = await ev("[...document.querySelectorAll('.mk.cur .lbl')].map(e=>e.textContent).filter(t=>t==='Events').length")
    ok(f'{tag} no Events placeholder on the map', evm == 0, str(evm))
    ok(f'{tag} tide height marker is a rounded square', await ev("[...document.querySelectorAll('.mk.tide svg rect')].every(r=>+r.getAttribute('rx')>0) && document.querySelectorAll('.mk.tide svg rect').length>0") or not await ev("document.querySelectorAll('.mk.tide').length"))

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
    seen = []; key = 'ArrowLeft' if int(await ev("document.getElementById('t-range').value")) > 90 else 'ArrowRight'
    for _ in range(3):
        await pg.keyboard.press(key); await pg.wait_for_timeout(120); seen.append(await S('t'))
    ok(f'{tag} slider steps 15 minutes', all(t and t % 900000 == 0 for t in seen) and len(set(seen)) == 3, str(seen))
    await pg.click('#t-now'); await pg.wait_for_timeout(200)
    ok(f'{tag} Now restores present', await S('t') is None)
    ok(f'{tag} slider has no event marks or labels (owner decision)', await ev("document.querySelectorAll('#scrub .ev, #evlabels').length") == 0)
    sday = 0
    # exact slack is still inspectable from the Expanded event list and 'Next slack' link (tested below)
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
    # a spot on the map with no marker or control on top (launches and landings show by default)
    await pg.wait_for_timeout(900)  # let model and spatial arrows settle before choosing the spot
    mp = await ev("(()=>{const m=document.getElementById('map').getBoundingClientRect();for(const fy of [0.25,0.3,0.2,0.35,0.15]){for(const fx of [innerWidth>=900?0.62:0.3,0.5,0.4,0.7,0.2,0.8]){const x=m.left+m.width*fx,y=m.top+m.height*fy,e=document.elementFromPoint(x,y);if(e&&e.tagName==='CANVAS')return [x,y]}}return [m.left+m.width*0.5,m.top+m.height*0.25]})()")
    await pg.mouse.click(mp[0], mp[1]); await pg.wait_for_timeout(700)
    f = await S('focus')
    ok(f'{tag} tapping water inspects an area', f and f['kind'] == 'water', str(f and f['name']))
    ok(f'{tag} tapped water is named by a place or the water, not by a station', f and f['name'] and not f['name'].startswith('Near ') and ' mi ' not in f['name'] and (f['name'].startswith('Off ') or f['name'] != 'Selected point'), str(f and f['name']))
    ok(f'{tag} coordinates read N and W', f and '° N, ' in f['sub'] and f['sub'].endswith('° W'), str(f and f['sub']))
    await setS("{focus:null}"); await pg.wait_for_timeout(300)

    # layers
    await pg.click('#c-layers'); await pg.wait_for_timeout(300)
    names = await ev("[...document.querySelectorAll('#ov-layers .lrow b')].map(e=>e.textContent)")
    ok(f'{tag} layers: Current arrows, Data stations, Tide height, Spatial currents, Launch & Landing, Shore Stops', names == ['Current arrows', 'Data stations', 'Tide height', 'Spatial currents', 'Launch & Landing', 'Shore Stops'], str(names))
    mt = await ev("[...document.querySelectorAll('#ov-layers .bases button')].map(b=>b.textContent.trim()+':'+b.getAttribute('aria-pressed'))")
    segs = await ev("[...document.querySelectorAll('.ghead > .seg')].map(e=>getComputedStyle(e).display)")
    ok(f'{tag} Charts/List switches keep their own style (not the map type control)', segs and all(d == 'flex' for d in segs), str(segs))
    ok(f'{tag} map type: Standard, Satellite, Nautical Chart as thumbnails; Standard selected', mt == ['Standard:true', 'Satellite:false', 'Nautical Chart:false'], str(mt))
    li = await ev("(()=>{const o=document.getElementById('ov-layers');return {icons:[...o.querySelectorAll('.lrow .lic2')].filter(e=>e.innerHTML.trim()).length,rows:o.querySelectorAll('.lrow').length,key:!!o.querySelector('.key'),link:!!o.querySelector('#l-key')}})()")
    ok(f'{tag} layers: every row has its map icon; the key moved to the glossary with a link to it', li['icons'] == li['rows'] and not li['key'] and li['link'], str(li))
    on = await ev("[...document.querySelectorAll('#ov-layers .lrow')].filter(b=>b.getAttribute('aria-checked')==='true').map(b=>b.dataset.layer)")
    ok(f'{tag} default layers: current arrows and data stations; Tide height off; Spatial currents, launches and landings on', sorted(on) == sorted(['currents', 'data', 'spatial', 'launch', 'landing']), str(on))
    nplace = await ev("document.querySelectorAll('.mk.place').length")
    ok(f'{tag} launches and landings show by default', nplace > 5, str(nplace))
    ok(f'{tag} removed places are gone (Pier 101, Buttermilk Beach)', not await ev("[...document.querySelectorAll('.mk.place')].some(e=>/Pier 101|Buttermilk Beach/.test(e.getAttribute('aria-label')))"))
    await pg.click('#ov-layers [data-layer=launch]'); await pg.wait_for_timeout(500)
    ok(f'{tag} Launch & Landing switch turns launches off (the reference launch stays)', await ev("document.querySelectorAll('.mk.place.launch:not(.ref)').length") == 0)
    sup = "+(/spatial arrows (\\d+)/.exec(window.__mwt.waterCheck())||[0,-1])[1]"
    n_on = await ev(sup)
    await pg.click('#ov-layers [data-layer=spatial]'); await pg.wait_for_timeout(800)
    n_off = await ev(sup); feats_off = await ev("window.__mwt.getMap().querySourceFeatures('sup').length")
    ok(f'{tag} Spatial currents switch hides the spatial arrows', n_off == 0 and feats_off == 0, f'on {n_on}, off {n_off}, features {feats_off}')
    await pg.click('#ov-layers [data-layer=spatial]'); await pg.wait_for_timeout(1200)
    await ev("window.__mwt.getMap().fire('idle')"); await pg.wait_for_timeout(600)
    n_back = await ev(sup)
    ok(f'{tag} Spatial currents switch brings them back', n_on <= 0 or n_back > 0, f'on {n_on}, back {n_back}')
    await pg.click('#ov-layers [data-layer=spatial]'); await pg.wait_for_timeout(300)
    await pg.click('#ov-layers #l-reset'); await pg.wait_for_timeout(300)
    await pg.click('#ov-layers .x'); await pg.wait_for_timeout(200)

    # place overlay (pull-in condition)
    await setS("{layers:{currents:true,tides:true,spatial:false,launch:false,landing:true}}"); await pg.wait_for_timeout(500)
    await ev("(()=>{const els=[...document.querySelectorAll('.mk.place.landing')];for(const e of els){e.click();const o=document.getElementById('ov-place');if(!o.hidden&&/Condition:/.test(o.textContent))return;o.querySelector('.x')?.click()}})()"); await pg.wait_for_timeout(400)
    ov = await ev("document.getElementById('ov-place').hidden?'':document.getElementById('ov-place').textContent")
    ok(f'{tag} Shore Stop details keep the condition, with no outside credit', 'Shore Stop' in ov and 'Condition:' in ov and 'NYC Parks paddling map' not in ov and 'Source:' not in ov, ov[:80])
    await ev("document.querySelector('#ov-place .x')?.click()")
    await setS("{layers:{currents:true,tides:true,spatial:false,launch:false,landing:false}}")

    # expanded
    await setS("{sheet:'expanded'}"); await pg.wait_for_timeout(800)
    heads = await ev("[...document.querySelectorAll('#exp .ghead h2, #exp .srcacc summary h2')].map(e=>e.textContent)")
    want = ['Tidal Conditions', 'Weather Conditions', 'Swell & Wave Energy', 'Marine Activity', 'Nearby launches & landings', 'Data, Sources & Glossary']
    ok(f'{tag} expanded sections in order', heads == want, str(heads))
    # Every chart label reads on the dark card: none falls back to the browser's default black (owner report, Dec 19)
    dark = await ev("[...document.querySelectorAll('#exp svg text')].filter(t=>t.textContent.trim()&&getComputedStyle(t).fill==='rgb(0, 0, 0)').map(t=>t.textContent.trim()).slice(0,6)")
    ok(f'{tag} no chart text in default black', not dark, str(dark))
    ok(f'{tag} current and tide charts drawn', await ev("document.querySelectorAll('#p-current svg.chart, #p-tide svg.chart').length") == 2)
    ce = await ev("[...document.querySelectorAll('#p-current svg.chart, #p-tide svg.chart')].map(s=>({evt:s.querySelectorAll('text.evt').length,dots:s.querySelectorAll('circle').length,hours:[...s.querySelectorAll('text')].filter(t=>/^\\d{1,2} ?(AM|PM)$/i.test(t.textContent.trim())).length}))")
    ok(f'{tag} current and tide charts: a time at every event dot, no hour axis', all(c['evt'] > 0 and c['hours'] == 0 for c in ce), str(ce))
    lov = await ev("""(()=>{const out=[];for(const svg of document.querySelectorAll('#p-current svg.chart,#p-tide svg.chart')){const bs=[...svg.querySelectorAll('text.evt,text.evv')].map(t=>t.getBBox());
      for(let i=0;i<bs.length;i++)for(let j=i+1;j<bs.length;j++){const a=bs[i],c=bs[j];if(a.x<c.x+c.width&&a.x+a.width>c.x&&a.y<c.y+c.height&&a.y+a.height>c.y)out.push(i+'-'+j)}}return out})()""")
    ok(f'{tag} chart event labels never overlap (owner feedback, Dec 19)', lov == [], str(lov))
    sec = await ev("[...document.querySelectorAll('.sec strong')].map(e=>e.textContent)")
    ok(f'{tag} visibility, sunset, moon, water temp have values', len(sec) == 4 and all(s != '—' for s in sec), str(sec))
    mn = await ev("(()=>{const m=document.querySelector('.sec .moon');return m?{pct:m.querySelector('strong').textContent,s:m.querySelector('.s').textContent,icon:!!m.querySelector('svg')}:null})()")
    ok(f'{tag} moon tile: lit %, phase name and next full or new moon, with an icon', bool(mn) and mn['icon'] and re.match(r'^\d{1,3}%$', mn['pct']) and re.search(r'(crescent|quarter|gibbous|moon)', mn['s']) and re.search(r'(Full|New) .*[AP]M', mn['s']), str(mn))
    ok(f'{tag} sunset tile shows sunrise', 'Sunrise' in await ev("[...document.querySelectorAll('.sec>div')].find(d=>/Sunset/.test(d.textContent)).textContent"))
    sw = await ev("document.getElementById('g-swell').textContent")
    tabs = await ev("[...document.querySelectorAll('#g-swell [data-swtab]')].map(b=>b.textContent+':'+b.getAttribute('aria-selected'))")
    ok(f'{tag} swell opens on Here, with Outside the harbor beside it', tabs == ['Here:true', 'Outside the harbor:false'], str(tabs))
    ok(f'{tag} swell Here is the place\'s 3-hour chart with energy, and the NWS harbor forecast under it', await ev("!!document.querySelector('#g-swell .swchart')") and ' kJ' in sw and 'NWS marine forecast' in sw and 'New York Harbor' in sw and 'kW/m' not in sw and 'Demo data' not in sw, sw[:200])
    ok(f'{tag} swell Here uses the Open-Meteo wave model, with swell and wind waves split', 'Open-Meteo wave model' in sw and '≈' not in sw and await ev("!!document.querySelector('#g-swell .msplit')") and 'Swell 1.0 ft at 11 s from SSE' in sw, sw[:240])
    ok(f'{tag} swell never shows 0 ft (NWS whole feet: under half a foot reads <1 ft)', not re.search(r'(^|[^\d.])0 ft', sw), sw[:200])
    await pg.click('#g-swell [data-swtab=out]'); await pg.wait_for_timeout(300)
    sw = await ev("document.getElementById('g-swell').textContent")
    ok(f'{tag} swell Outside the harbor: grid at the harbor entrance with energy', 'harbor entrance' in sw and ' kJ' in sw and await ev("!!document.querySelector('#g-swell .swchart')"), sw[:120])
    await pg.click('#g-swell [data-swtab=here]'); await pg.wait_for_timeout(300)
    mt = await ev("document.getElementById('g-marine').innerText")
    smp = await ev("[...document.querySelectorAll('#g-marine .counts .badge.smp')].length")
    await ev("document.getElementById('m-toggle').click()"); await pg.wait_for_timeout(150)
    mtab = await ev("(()=>{const r=[...document.querySelectorAll('#m-types tbody tr')].map(t=>[...t.cells].map(c=>c.textContent));const sum=r.slice(0,-1).reduce((a,x)=>a+ +x[1],0);return {rows:r.length,total:r[r.length-1],sum,btn:document.querySelector('#m-toggle span').textContent}})()")
    ok(f'{tag} marine details: vessel types add up to the Total row, Hide details shown', mtab['total'] == ['Total', str(mtab['sum'])] and mtab['sum'] == 18 and mtab['btn'] == 'Hide details', str(mtab))
    await ev("document.getElementById('m-toggle').click()"); await pg.wait_for_timeout(150)
    ok(f'{tag} marine card: vessel counts labelled Sample, notices live', smp == 2 and 'not live traffic' in mt and 'Vessels reported' in mt, mt[:160])
    mc = await ev("document.querySelector('#m-notices strong').textContent")
    await ev("document.getElementById('m-notices').click()"); await pg.wait_for_timeout(500)
    mv = await ev("(()=>({hash:location.hash,h1:document.querySelector('#screen h1').textContent,n:document.querySelectorAll('#screen article.notice:not(.example)').length,all:(document.getElementById('n-all')||{}).textContent||'',txt:document.getElementById('screen').textContent}))()")
    ok(f'{tag} marine notices: the count matches the notices it opens; land alerts (heat, winter storm) stay out', mv['hash'] == '#notifications-marine' and mv['h1'] == 'Marine notices' and str(mv['n']) == mc and 'Heat Advisory' not in mv['txt'] and 'Show all NWS alerts (6)' in mv['all'] and 'Winter Storm' not in mv['txt'], str({k: v for k, v in mv.items() if k != 'txt'}) + ' count ' + mc)
    await ev("document.getElementById('n-all').click()"); await pg.wait_for_timeout(500)
    ok(f'{tag} marine notices: Show all opens every NWS alert', await ev("location.hash") == '#notifications' and 'Heat Advisory' in await ev("document.getElementById('screen').textContent"))
    await ev("location.hash='explore'"); await pg.wait_for_timeout(400); await setS("{sheet:'expanded'}"); await pg.wait_for_timeout(600)
    await ev("document.getElementById('m-toggle').click()"); await pg.wait_for_timeout(150)
    ok(f'{tag} marine details disclosure opens', not await pg.is_hidden('#m-types'))
    ok(f'{tag} no emergency wording', 'emergency' not in (await ev('document.body.innerText')).lower())
    ok(f'{tag} Wave Energy in kJ, never kW/m (owner decision, Dec 19)', 'kW/m' not in await ev('document.body.innerText'))
    # chart local cursor does not change global time
    t_before = await S('t')
    await ev("document.querySelector('#p-tide svg.chart').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
    box = await ev("(()=>{const r=document.querySelector('#p-tide svg.chart').getBoundingClientRect();return [r.left+r.width*0.6,r.top+r.height*0.5]})()")
    await pg.mouse.click(box[0], box[1]); await pg.wait_for_timeout(200)
    ro = (await ev("(()=>{const t=document.querySelector('#p-tide .ctip');return t&&!t.hidden?t.textContent:''})()")).strip()
    ok(f'{tag} tide chart cursor shows time and value in the bubble', 'ft' in ro and ('AM' in ro or 'PM' in ro), ro)
    tp = await ev("(()=>{const t=document.querySelector('#p-tide .ctip'),c=document.querySelector('#p-tide svg.chart').getBoundingClientRect(),r=t.getBoundingClientRect(),line=document.querySelector('#p-tide svg.chart g[visibility=visible] line');const l=line.getBoundingClientRect();return {tipMid:Math.round(r.left+r.width/2),line:Math.round(l.left),tipTop:Math.round(r.top-c.top),inside:r.left>=c.left-1&&r.right<=c.right+1}})()")
    ok(f'{tag} bubble sits at the top of the cursor line and inside the chart', tp['inside'] and abs(tp['tipMid'] - tp['line']) < 60 and tp['tipTop'] < 10, str(tp))
    ab = await ev("(()=>{const t=document.querySelector('#p-tide .ctip').getBoundingClientRect(),dot=document.querySelector('#p-tide svg.chart g[visibility=visible] circle').getBoundingClientRect(),grid=[...document.querySelectorAll('#p-tide svg.chart line')].map(l=>l.getBoundingClientRect().top);return {tipBottom:Math.round(t.bottom),dotTop:Math.round(dot.top),plotTop:Math.round(Math.min(...grid.filter(y=>y>t.bottom-60)))}})()")
    ok(f'{tag} bubble sits above the plot and never covers the dot', ab['tipBottom'] <= ab['dotTop'], str(ab))
    pz = await ev("(()=>{const c=document.querySelector('#p-tide svg.chart');return {hatch:!!c.querySelector('rect.past'),now:!!c.querySelector('line.nowline')}})()")
    ok(f'{tag} today chart: past dimmed and a thin Now line', pz['hatch'] and pz['now'], str(pz))
    acc = await ev("(()=>{const d=document.querySelector('#exp details.srcacc');return {exists:!!d,open:d&&d.open,disclaimer:!!d&&/Not for navigation/.test(d.nextElementSibling.textContent)}})()")
    ok(f'{tag} Data, Sources & Glossary collapsed by default, safety line visible', acc['exists'] and not acc['open'] and acc['disclaimer'], str(acc))
    gl = await ev("(()=>{const d=document.getElementById('srcacc');return {h:[...d.querySelectorAll('h3.acch')].map(e=>e.textContent),key:[...d.querySelectorAll('.key > span')].map(e=>e.textContent.trim()),terms:d.querySelectorAll('.gloss dt').length}})()")
    ok(f'{tag} Data, Sources & Glossary: map key, sources and glossary', gl['h'] == ['Map key', 'Sources', 'Glossary'] and gl['key'] == ['Flood', 'Ebb', 'Slack', 'Spatial currents', 'Data station', 'Tide station', 'Launch & Landing', 'Shore Stop'] and gl['terms'] >= 10, str(gl))
    ib = await ev("[...document.querySelectorAll('#exp [data-info]')].map(b=>b.dataset.info)")
    ok(f'{tag} ⓘ on Tidal, Weather and Swell (Marine has its own)', sorted(set(ib)) == ['swell', 'tidal', 'weather'] and await ev("!!document.getElementById('m-info')"), str(ib))
    await ev("document.querySelector('#exp [data-info=tidal]').click()"); await pg.wait_for_timeout(300)
    dl = await ev("(()=>{const d=document.getElementById('dlg');return {open:d.open,t:(d.querySelector('h2')||{}).textContent,gl:!!d.querySelector('#i-gl')}})()")
    ok(f'{tag} ⓘ opens a short explanation with a link to the glossary', dl['open'] and dl['t'] == 'About Tidal Conditions' and dl['gl'], str(dl))
    await ev("document.getElementById('dlg').close()"); await pg.wait_for_timeout(200)
    ok(f'{tag} local cursor leaves global time alone', await S('t') == t_before)
    # list mode and event inspection lowers the sheet
    await pg.click('[data-group=tidal][data-mode=list]'); await pg.wait_for_timeout(500)
    rows = await ev("document.querySelectorAll('#g-tidal .evlist tbody tr').length")
    tw = await ev("(()=>{const th=[...document.querySelectorAll('#g-tidal .evlist thead th')].map(e=>e.textContent);const d=[...document.querySelectorAll('#g-tidal .evlist tr.flood td.tw, #g-tidal .evlist tr.ebb td.tw')].map(e=>e.textContent);return {th,d}})()")
    ok(f'{tag} tidal list has a Toward column with compass and degrees', tw['th'] == ['Time', 'Event', 'Toward', 'Value'] and all(re.fullmatch(r'[NSEW]{1,3} \d{3}°', x) for x in tw['d']), str(tw))
    names = await ev("[...document.querySelectorAll('#g-tidal .evlist .slackr .lab span')].map(x=>x.textContent)")
    ok(f'{tag} event list names each slack before Flood or Ebb', all(n in ('Slack before Flood','Slack before Ebb') for n in names), str(names))  # late in the day there may be none left
    ok(f'{tag} tidal list has events', rows >= 1, str(rows))  # today's list starts at the last current event, so late in the day it is short
    fl = await ev("""(()=>{const S=window.__mwt.S, now=Date.now(); const evs=[...document.querySelectorAll('#g-tidal .evlist [data-event]')].map(b=>+b.dataset.event);
      const ids=Object.keys(S.cev); const all=ids.flatMap(k=>S.cev[k]).filter(e=>e.t<=now).map(e=>e.t); const past=evs.filter(t=>t<=now);
      return {first:evs[0], pastCur: past.filter(t=>all.includes(t)).length, earliestPast: past.length?Math.min(...past):null}})()""")
    al = await ev("(()=>{const r=document.querySelector('#g-tidal .evlist tr.nowrow td');return r?getComputedStyle(r).textAlign:'none'})()")
    ok(f'{tag} Now row in the tidal list is left aligned', al in ('left', 'start'), al)
    ok(f'{tag} tidal list today starts at the last current event before now', fl['first'] is not None and fl['pastCur'] == 1 and fl['earliestPast'] == fl['first'], str(fl))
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
    ok(f'{tag} weather list: Feels like under Air temp, Rain chance renamed, group rules', rowsW.index('Feels like (°F)') == rowsW.index('Air temp (°F)') + 1 and 'Rain chance' in rowsW and 'Rain (%)' not in rowsW and await ev("document.querySelectorAll('#g-weather .across tr.grp').length") == 2, str(rowsW))
    hd = await ev("[...document.querySelectorAll('#g-weather .across thead th')].slice(1,3).map(e=>e.textContent)")
    hr0 = await ev("(()=>{const H=3600e3,h=Math.floor(Date.now()/H)*H-H;return new Date(h).toLocaleString('en-US',{timeZone:'America/New_York',hour:'numeric'}).replace(' ',' ')})()")
    midnight = await ev("new Date().getHours() === 0")  # in the midnight hour the hour before now is yesterday, so today starts at Now
    ok(f'{tag} weather list today starts one hour before now', len(hd) == 2 and ((not hd[0].startswith('Now') and hd[1].startswith('Now')) or (midnight and hd[0].startswith('Now'))), str(hd) + ' expected first ' + hr0)
    last = await ev("(()=>{const th=[...document.querySelectorAll('#g-weather .across thead th')];return th.length?th[th.length-1].textContent:''})()")
    ok(f'{tag} weather list runs to 12 AM', last.replace('\u202f', ' ').replace('\xa0', ' ').strip().endswith('12 AM'), last)
    await setS("{weatherView:'charts',atmoTab:'wind'}"); await pg.wait_for_timeout(500)
    await ev("document.querySelector('#ch-wind svg.chart').scrollIntoView({block:'center'})"); await pg.wait_for_timeout(200)
    wb = await ev("(()=>{const r=document.querySelector('#ch-wind svg.chart').getBoundingClientRect();return [r.left+r.width*0.8,r.top+r.height*0.6]})()")
    await pg.mouse.click(wb[0], wb[1]); await pg.wait_for_timeout(200)
    wt = await ev("(()=>{const t=document.querySelector('#ch-wind .ctip');return t&&!t.hidden?t.querySelector('strong').textContent:''})()")
    ok(f'{tag} wind bubble is minimal: speed, compass point, degrees and G gust, no "from" (owner decisions, Dec 17 and 19)', bool(re.fullmatch(r'\d+ (kt|mph) [NSEW]{1,3} \d{3}°( G\d+ (kt|mph))?', wt)), wt)
    wl = await ev("""(()=>{const svg=document.querySelector('#ch-wind svg.chart'),ps=[...svg.querySelectorAll('path')].filter(p=>p.getAttribute('stroke')==='var(--line)'&&p.getAttribute('fill')==='none');
      const g=[...svg.querySelectorAll('path')].filter(p=>p.getAttribute('stroke')==='var(--gust)');
      const xs=[...svg.querySelectorAll('line')].map(l=>+l.getAttribute('x1')).filter(x=>x>0);return {n:ps.length,gn:g.length,b:ps.map(p=>{const b=p.getBBox();return [Math.round(b.x),Math.round(b.x+b.width)]}),w:svg.viewBox.baseVal.width}})()""")
    ok(f'{tag} wind chart: one continuous wind line and one gust line (owner feedback, Dec 18)', wl['n'] == 1 and wl['gn'] == 1, str(wl))
    ok(f'{tag} wind chart: the line reaches the end of the day', wl['n'] == 1 and wl['b'][0][1] >= wl['w'] - 40, str(wl))
    wsl = await ev("(document.querySelector('#g-weather .wline')||{}).innerText||''")
    ok(f'{tag} wind summary names gusts and their time', not re.search(r'Now|Later|≈', wsl) and bool(re.search(r'Gusts may reach \d+ (kt|mph) around \d+', wsl)) and not await ev("!!document.querySelector('#g-weather .obsnote')"), wsl)
    await setS("{atmoTab:'weather'}"); await pg.wait_for_timeout(400)
    hs = await ev("[...document.querySelectorAll('#g-weather .hstrip .t')].map(e=>e.textContent.replace(/\\s/g,' '))")
    ok(f'{tag} hourly weather runs to 12 AM (owner feedback, Dec 18)', bool(hs) and hs[-1].endswith('12 AM'), str(hs[-3:]))
    wxl = await ev("(document.querySelector('#g-weather .wline')||{}).innerText||''")
    ok(f'{tag} weather summary: natural language, en dash range, never "mostly partly"', not re.search(r'Now|Later|mostly partly', wxl) and bool(re.search(r'\d+(–\d+)?°F (and|with) ', wxl)), wxl)
    hdr = await ev("(document.querySelector('#g-weather section').innerText||'')")
    ok(f'{tag} weather header: Feels like shown, H and L for the day', 'Feels like' in hdr and bool(re.search(r'H \d+° · L \d+°', hdr)), hdr[:120])
    # Review findings 3.1 and 3.2 (Dec 19): a 60% chance with no amount never reads 0.00 in; missing words never show sun
    await ev("(()=>{const S=window.__mwt.S;for(const k in S.wx){const g=S.wx[k].g;S.wx[k]._q=g.qpf;S.wx[k]._p=g.pop;S.wx[k]._t=S.wx[k].text;g.qpf=new Map();g.pop=new Map([...g.pop].map(([t])=>[t,60]));S.wx[k].text=[];}})()")
    await setS("{atmoTab:'precip'}"); await pg.wait_for_timeout(500)
    rl = await ev("(document.querySelector('#g-weather .wline')||{}).innerText||''")
    ok(f'{tag} rain: 60% chance with no amount says amount not available, never 0.00 in', 'amount not available' in rl and '0.00' not in rl and '60%' in rl, rl)
    await setS("{atmoTab:'weather'}"); await pg.wait_for_timeout(500)
    ic = await ev("[...document.querySelectorAll('#g-weather .hstrip svg')].map(e=>e.getAttribute('aria-label'))")
    ok(f'{tag} weather: missing description shows a neutral icon labelled not available, never sun', bool(ic) and all(x == 'Weather description not available' for x in ic), str(ic[:3]))
    await ev("(()=>{const S=window.__mwt.S;for(const k in S.wx){const w=S.wx[k];if(w._q){w.g.qpf=w._q;w.g.pop=w._p;w.text=w._t;}}})()")
    await setS("{atmoTab:'precip'}"); await pg.wait_for_timeout(300); await setS("{atmoTab:'weather'}"); await pg.wait_for_timeout(300)
    il = await ev("[...document.querySelectorAll('#g-weather .hstrip svg')].map(e=>e.getAttribute('aria-label'))[0]")
    ok(f'{tag} weather icons carry the NWS words as their label', bool(il) and il != 'Weather description not available', str(il))
    fs = await ev("[...document.querySelectorAll('#exp .ghead h2, #exp .srcacc summary h2')].map(e=>getComputedStyle(e).fontSize)")
    ok(f'{tag} all section titles the same size', len(set(fs)) == 1, str(fs))
    await pg.click('#g-swell [data-swtab=out]'); await pg.wait_for_timeout(300)
    swc = await ev("(()=>{const th=document.querySelector('#g-swell .swth th'),td=document.querySelector('#g-swell .swtd td');return th&&td?[getComputedStyle(th).color,getComputedStyle(td).color]:null})()")
    ok(f'{tag} swell row labels in the light text colour', bool(swc) and swc[0] == swc[1], str(swc))
    dark = await ev("[...document.querySelectorAll('#g-swell svg text')].filter(t=>t.textContent.trim()&&getComputedStyle(t).fill==='rgb(0, 0, 0)').length")
    ok(f'{tag} swell height scale readable (not default black)', dark == 0, str(dark))
    await pg.click('#g-swell [data-swtab=here]'); await pg.wait_for_timeout(300)
    await setS("{atmoTab:'wind'}"); await pg.wait_for_timeout(300)
    await setS("{weatherView:'list'}"); await pg.wait_for_timeout(300)
    rows = await ev("[...document.querySelectorAll('#g-weather .across th[scope=row]')].map(t=>t.textContent)")
    wcell = await ev("(document.querySelector('#g-weather .across tr:nth-child(4) td .wdir')||{}).textContent||''")
    ok(f'{tag} weather list: one Wind row with arrow and compass point, no From row', 'From' not in rows and 'Wind' in rows and wcell.strip() in ('N','NNE','NE','ENE','E','ESE','SE','SSE','S','SSW','SW','WSW','W','WNW','NW','NNW'), f'{rows} {wcell}')
    body = await ev("document.body.innerText")
    ok(f'{tag} wording: Max, never Peak; no bin numbers; no From in the Wind tile', 'Peak' not in body and not __import__('re').search(r'\bbin \d', body) and 'From ' not in await ev("document.getElementById('dock').textContent"))
    ok(f'{tag} Tide Height icon: arrow over water', 'M12 4v9' in await ev("document.querySelector('#p-tide .phead svg').innerHTML"))
    vis = "(()=>{const m=window.__mwt.getMap();if(!m||!m.getLayer('base-satellite-usgs'))return 'no map';return ['satellite-usgs','satellite-nys','chart-enc'].map(k=>m.getLayoutProperty('base-'+k,'visibility')).join()})()"
    seq = [await ev(vis)]
    for bk in ('satellite', 'chart', 'standard'):
        await setS("{base:'%s'}" % bk); await pg.wait_for_timeout(250); seq.append(await ev(vis))
    bases = '|'.join(seq) if seq[0] != 'no map' else 'no map'
    ok(f'{tag} map selection: one base at a time, Standard by default and after reset', bases in ('no map', 'none,none,none|visible,visible,none|none,none,visible|none,none,none'), bases)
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
    nl = await ev("[...document.querySelectorAll('#screen article.notice:not(.example)')].map(a=>({c:a.className,l:a.querySelector('.lvl').textContent,bg:getComputedStyle(a).backgroundColor}))")
    lv = [x['l'].lstrip('!i').split(' · ')[0] for x in nl]
    ok(f'{tag} notifications: official NWS types, Warning, Watch, Advisory, Statement, in that order', lv == ['Warning', 'Warning', 'Watch', 'Advisory', 'Advisory', 'Statement'] and len({x['bg'] for x in nl}) == 3, str(lv))
    ex = await ev("(()=>{const h=[...document.querySelectorAll('#screen h2')].map(e=>e.textContent);const c=[...document.querySelectorAll('#screen article.example')].map(a=>a.className.split('lv-')[1].split(' ')[0]);return {h,c}})()")
    ok(f'{tag} notifications: example notices for every level, first under the title, each badged Sample data', ex['h'][0] == 'Example notices' and set(ex['c']) == {'warn', 'adv', 'inf'} and await ev("[...document.querySelectorAll('#screen article.example')].every(a=>a.querySelector('.badge.smpl'))"), str(ex))
    ok(f'{tag} notifications: NWS WHAT and WHERE shown as summary and place', await ev("(()=>{const a=[...document.querySelectorAll('#screen article.notice:not(.example)')].find(x=>x.querySelector('h3').textContent==='Small Craft Advisory');return a.querySelector('.sum').textContent.includes('Winds 20 to 25 kt')&&a.querySelector('.meta').textContent.includes('New York Harbor')})()"))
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
    await pg.evaluate("location.hash='diag'"); await pg.wait_for_timeout(800)
    dg = await pg.text_content('#screen') or await pg.evaluate("document.body.innerText")
    ok('diagnostics: shows NOAA type codes, markers drawn and the water check', 'NOAA type codes received' in dg and 'drawn on the map now' in dg and 'Water check' in dg and 'spatial arrows' in dg, dg[:300])
    await pg.evaluate("location.hash='explore'"); await pg.wait_for_timeout(500)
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
        # NWS requests retry twice (1.5 s, then 4 s) before they count as failed, so wait for the status
        try: await pg.wait_for_function("e => (document.querySelector('#net')?.textContent || '').trim().startsWith(e)", arg=expect, timeout=12000)
        except Exception: pass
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
    acts = "[...document.querySelectorAll('.sheet-acts button')].filter(x=>!x.hidden).map(x=>x.textContent.trim())"
    vis = await pg.evaluate(acts)
    ok('map state: More only, no title (owner decision, Dec 18)', vis == ['More'] and not await pg.evaluate("document.querySelector('#s-title')") and 'Conditions' not in await pg.evaluate("document.querySelector('.sheet-acts').textContent"), str(vis))
    await pg.click('#s-more'); await pg.wait_for_timeout(700)
    ok('More raises the sheet one step, to Partial', await pg.evaluate("window.__mwt.S.sheet") == 'partial')
    vis = await pg.evaluate(acts)
    ok('partial state: Less on the left, More on the right', vis == ['Less', 'More'], str(vis))
    await pg.click('#s-more'); await pg.wait_for_timeout(700)
    ok('More from Partial opens the full sheet', await pg.evaluate("window.__mwt.S.sheet") == 'expanded')
    vis = await pg.evaluate(acts)
    ok('full sheet: Less only', vis == ['Less'], str(vis))
    await pg.click('#s-less'); await pg.wait_for_timeout(700)
    ok('Less from the full sheet goes back one step, to Partial', await pg.evaluate("window.__mwt.S.sheet") == 'partial')
    await pg.click('#s-less'); await pg.wait_for_timeout(700)
    ok('Less from Partial shows the map only', await pg.evaluate("window.__mwt.S.sheet") == 'map')
    sz = await pg.evaluate("(()=>{const r=document.querySelector('#s-more').getBoundingClientRect();return [Math.round(r.width),Math.round(r.height)]})()")
    ok('More is at least 44 px tall', sz[1] >= 44, str(sz))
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
    # Swell & Wave Energy (owner decision, Dec 19): real NWS waves only, never demo values; trend summary
    await pg.evaluate("window.__mwt.set({sheet:'expanded'})"); await pg.wait_for_timeout(900)
    pl = json.load(open('src/data/places.json')); q = next(x for x in pl if x['id'] == 'pier-84-kayak-dock'); r0 = await pg.evaluate("window.__mwt.S.ref")
    await pg.evaluate("r=>window.__mwt.set({ref:r})", {'kind': 'place', 'id': q['id'], 'name': q['name'], 'sub': q['waterway'], 'lat': q['lat'], 'lon': q['lon']}); await pg.wait_for_timeout(1500)
    await pg.wait_for_function("!document.getElementById('g-swell').innerText.includes('Loading')", timeout=12000)
    hud = await pg.evaluate("document.getElementById('g-swell').innerText")
    ok('swell: where the wave model has no values (narrow Hudson), the chart falls back to the NWS forecast', 'Open-Meteo' not in hud and await pg.evaluate("!!document.querySelector('#g-swell .swchart')"), hud[:160])
    await pg.evaluate("r=>window.__mwt.set({ref:r})", r0); await pg.wait_for_timeout(1500)
    ml = await pg.evaluate("[...document.querySelectorAll('#g-swell .mline span:not(.sub)')].map(e=>e.textContent)")
    ok('swell Here: harbor forecast line by period; "becoming" is not read as another wave train', ml == ['Today: waves 1 to 2 ft', 'Tonight: waves 2 to 3 ft, SW 2 ft at 3 s, 6.6 kJ'] or ml == ['Tonight: waves 2 to 3 ft, SW 2 ft at 3 s, 6.6 kJ'], str(ml))
    await pg.click('#g-swell [data-swtab=out]'); await pg.wait_for_timeout(300)
    swinfo = await pg.evaluate("(()=>{const dir=[...document.querySelectorAll('#g-swell .swth th')].some(t=>t.textContent==='From');return {badge:!!document.querySelector('#g-swell .badge'),rows:document.querySelectorAll('#g-swell .swt.swtd tr').length,dir}})()")
    ok('swell card: real NWS waves, no Demo badge, a From row only when NWS gives a direction', not swinfo['badge'] and swinfo['rows'] == (5 if swinfo['dir'] else 4), str(swinfo))
    ok('swell card: no demo values anywhere in the app', 'Demo data' not in await pg.evaluate("document.body.innerText"))
    await pg.evaluate("document.querySelector('#g-swell [data-swi=\"5\"]').scrollIntoView({inline:'center',block:'center'})"); await pg.click('#g-swell [data-swi="5"]'); await pg.wait_for_timeout(300)
    sel = await pg.evaluate("(()=>({top:[...document.querySelectorAll('#g-swell .swm strong')].map(e=>e.textContent),col:[...document.querySelectorAll('#g-swell .swt.swtd tr:nth-child(2) td')].map(e=>e.textContent)[5]}))()")
    ok('swell card: choosing 3 PM shows that interval in the numbers', sel['top'][0] == sel['col'], str(sel))
    ek = await pg.evaluate("(()=>{const L=[...document.querySelectorAll('#g-swell .swth th')].map(e=>e.textContent);const c=n=>[...document.querySelectorAll('#g-swell .swt.swtd tr:nth-child('+(L.indexOf(n)+1)+') td')].map(e=>e.textContent);const H=c('Height'),T=c('Period'),E=c('Energy');const out=[];for(let i=0;i<H.length;i++){const h=parseFloat(H[i]),t=parseFloat(T[i]);if(h>0&&t>0){const f=(a,b)=>1.962*(a*0.3048)**2*b**2;out.push([parseFloat(E[i].replace('<','')),f(h-0.05,t-0.5)-0.06,f(h+0.05,t+0.5)+0.06])}}return out})()")
    ok('swell card: Wave Energy (kJ) = 1.962 × H² (m) × T² (s) for every interval, within display rounding', bool(ek) and all(lo <= v <= hi for v, lo, hi in ek), str(ek))
    swl = await pg.evaluate("(document.querySelector('#g-swell .wline')||{}).textContent||''")
    ok('swell summary shows height without time headings', ' ft' in swl and not re.search(r'Now|Later', swl), swl)
    await pg.evaluate("(()=>{const S=window.__mwt.S;for(const k in S.waves){const w=S.waves[k];if(w&&w.g){w.g.waveP=new Map();w.g.waveP2=new Map();}}window.__mwt.set({day:0})})()"); await pg.wait_for_timeout(800)
    await pg.evaluate("document.querySelector('#g-swell [data-swi=\"5\"]').scrollIntoView({inline:'center',block:'center'})"); await pg.click('#g-swell [data-swi="5"]'); await pg.wait_for_timeout(300)
    nper = await pg.evaluate("[...document.querySelectorAll('#g-swell .swm strong')].map(e=>e.textContent)")
    ok('swell card: no period from NWS leaves period and energy empty, never invented', nper[1] == '–' and nper[-1] == '–' and 'Demo data' not in await pg.evaluate("document.getElementById('g-swell').textContent"), str(nper))
    ax = await pg.evaluate("[...document.querySelectorAll('#g-swell .swaxis .ax')].map(e=>e.textContent).filter(t=>/^\\d+$/.test(t))")
    ok('swell chart: fixed 0 to 10 ft scale for small swells', ax == ['0', '2', '4', '6', '8', '10'], str(ax))
    ok('swell: significant wave height explained once, in Data & sources', 'highest third of waves' in await pg.evaluate("document.querySelector('#exp details.srcacc').textContent") and 'highest third' not in await pg.evaluate("document.getElementById('g-swell').textContent"))
    sws = await pg.evaluate("(()=>{const sc=document.querySelector('#g-swell .swscroll');return {cols:document.querySelectorAll('#g-swell .swt.swtd tr:first-child td').length,scrolls:sc.scrollWidth>sc.clientWidth,first:document.querySelector('#g-swell .swt.swtd td').textContent}})()")
    ok('swell: whole day in 8 intervals from 12 AM, scrolling sideways', sws['cols'] == 8 and sws['scrolls'] and sws['first'].startswith('12'), str(sws))
    await pg.evaluate("(()=>{const S=window.__mwt.S;for(const k in S.waves){const w=S.waves[k];if(w&&w.g&&w.g.waveH){for(const t of w.g.waveH.keys())w.g.waveH.set(t,12.4);w.g.waveP=new Map([...w.g.waveH.keys()].map(t=>[t,11]));}}window.__mwt.set({day:0})})()"); await pg.wait_for_timeout(800)
    await pg.click('#g-swell [data-swi="1"]'); await pg.wait_for_timeout(300)
    ax2 = await pg.evaluate("[...document.querySelectorAll('#g-swell .swaxis .ax')].map(e=>e.textContent).filter(t=>/^\\d+$/.test(t))")
    top = await pg.evaluate("(()=>{const p=[...document.querySelectorAll('#g-swell .swchart path')];return p.length?Math.min(...p.map(e=>e.getBBox().y)):-1})()")
    ok('swell chart: a 12.4 ft swell extends the scale to 15 ft and stays inside the chart', ax2 == ['0', '5', '10', '15'] and top > 30, str(ax2) + ' top ' + str(top))
    await pg.evaluate("window.__mwt.set({sheet:'partial'})"); await pg.wait_for_timeout(500)
    # bottom navigation stays on every tab
    for tab in ['route', 'trip', 'settings']:
        await pg.evaluate(f"location.hash='{tab}'"); await pg.wait_for_timeout(400)
        vis = await pg.evaluate("(()=>{const n=document.getElementById('nav').getBoundingClientRect();const e=document.elementFromPoint(n.left+n.width/2,n.top+n.height/2);return !!e.closest('#nav')})()")
        ok(f'bottom navigation is visible and tappable on {tab}', vis)
    await pg.click('#nav [data-tab=explore]'); await pg.wait_for_timeout(500)
    ok('navigation returns to Explore', await pg.evaluate("location.hash") in ('#explore', ''))
    lab = await pg.evaluate("[...document.querySelectorAll('.mk.cur')].map(e=>e.getAttribute('aria-label').split(':')[0])")
    ok('current station labels use short names (no "0.2 mi W of")', lab and all(',' not in x for x in lab), str(lab))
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


async def review_checks(p):
    b, ctx, pg, errs = await open_page(p, 360, 780, 1)
    pg.set_default_timeout(5000)
    await pg.evaluate("window.__mwt.set({sheet:'expanded',day:1})")
    await pg.wait_for_timeout(1200)
    names = json.load(open('src/data/displayNames.json'))
    places = json.load(open('src/data/places.json'))
    for width in [360, 393, 430]:
        await pg.set_viewport_size({'width': width, 'height': 800})
        await pg.wait_for_timeout(300)
        clipped = await pg.evaluate("""names => {
          const h = document.querySelector('.exp-head h1'), title = h.textContent;
          const clipped = names.filter(n => { h.textContent = n; return h.scrollWidth > h.clientWidth + 1 || h.scrollHeight > h.clientHeight + 1; });
          h.textContent = title;
          return clipped;
        }""", [names.get(x['id'], x['name']) for x in places])
        ok(f'{width} all location titles fit', not clipped, clipped)
    for sel in ['[data-info=tidal]', '[data-info=weather]', '[data-info=swell]', '#m-info']:
        await pg.click(sel)
        ok(sel + ' accessible heading', await pg.locator('#dlg').evaluate("d=>!!d.querySelector('#'+d.getAttribute('aria-labelledby'))?.innerText"))
        await pg.keyboard.press('Escape')
    for value, label in [('null', 'loading'), ('false', 'could not be loaded'), ('[]', '0 active')]:
        await pg.evaluate("window.__mwt.set({alerts:" + value + "})")
        await pg.wait_for_timeout(300)
        actual = await pg.get_attribute('#m-notices', 'aria-label')
        ok('Marine ' + label, label in actual, actual)
    await pg.evaluate("""()=>{for(const w of Object.values(window.__mwt.S.wx)){
        w.g.qpf=new Map([...w.g.temp.keys()].map(t=>[t,[9,17].includes(new Date(t).getHours())?0.1:0]));
        w.g.pop=new Map([...w.g.temp.keys()].map(t=>[t,[9,17].includes(new Date(t).getHours())?80:0]));
    }window.__mwt.set({atmoTab:'rain'})}""")
    await pg.wait_for_timeout(600)
    rain = ' '.join((await pg.inner_text('#g-weather')).split())
    ok('Separate rain windows', 'around 9 AM and around 5 PM' in rain and '0.20 in' in rain, rain[-120:])
    calls = []
    async def alerts(route):
        calls.append(route.request.url)
        await route.fulfill(json={"features":[]}, headers={"Access-Control-Allow-Origin":"*"})
    await pg.route('**/alerts/active**', alerts)
    await pg.locator('#exp [data-place]').first.evaluate("b=>b.click()")
    await pg.locator('#ov-place [data-a=ref]').evaluate("b=>b.click()")
    await pg.wait_for_timeout(750)
    ref = await pg.evaluate('window.__mwt.S.ref')
    point = f"{ref['lat']:.4f},{ref['lon']:.4f}"
    zones = await pg.evaluate("(() => { const r = window.__mwt.S.ref; return window.__mwt.placeZones ? window.__mwt.placeZones(r.id) : []; })()")
    ok('New launch requests matching alerts', bool(calls) and any(point in c for c in calls), calls)
    ok('New launch also requests its shore and marine zone alerts', all(any(f'zone={z}' in c for c in calls) for z in zones) and len(zones) >= 1, [calls, zones])
    await pg.evaluate("window.__mwt.set({focus:{kind:'water',id:'away',name:'Test inlet',lat:40.51,lon:-74.2},cst:[],tst:[]})")
    await pg.wait_for_timeout(500)
    ok('Current unavailable', 'No nearby current station' in await pg.inner_text('#p-current'))
    ok('Tide unavailable', 'No tide station available' in await pg.inner_text('#p-tide'))
    # Coverage names the reference launch in the Marine notices view it opens (short in-card wording is In review)
    await pg.evaluate("document.getElementById('m-notices').click()"); await pg.wait_for_timeout(400)
    ok('Inspected water keeps notice coverage explicit', ref['name'] in await pg.inner_text('#screen'))
    await pg.evaluate("document.getElementById('n-back')?.click()"); await pg.wait_for_timeout(300)
    await pg.click('#m-notices')
    await pg.wait_for_timeout(500)
    ok('Notification destination names the same launch', ref['name'] in await pg.inner_text('#screen'))
    ok('No browser errors', not errs, errs)
    await b.close()

async def weather_refresh_checks(p):
    b, ctx, pg, errs = await open_page(p, 402, 874, 1)
    await pg.evaluate("window.__mwt.set({sheet:'expanded', atmoTab:'weather'})")
    await pg.wait_for_timeout(600)
    for width in [360, 393, 402, 430]:
        await pg.set_viewport_size({'width':width, 'height':874})
        for mode in ['list', 'charts']:
            await pg.evaluate("m=>window.__mwt.set({weatherView:m,tideView:m})", mode)
            await pg.wait_for_timeout(250)
            offsets = await pg.evaluate("""()=>['tidal','weather'].map(k=>{
                const s = document.querySelector('#g-'+k+' .ghead > .seg');
                return s.parentElement.getBoundingClientRect().right-s.getBoundingClientRect().right;
            })""")
            ok(f'{width}px {mode} both switches aligned right', all(abs(v)<1 for v in offsets), offsets)
    requests = []
    async def updated(route):
        requests.append(route.request.url)
        grid = F.grid(40, 27, marine=False)
        for v in grid['properties']['temperature']['values']:
            v['value'] = 0
        await route.fulfill(json=grid, headers={'Access-Control-Allow-Origin':'*'})
    await pg.route(re.compile(r'/gridpoints/OKX/\d+,\d+$'), updated)
    await pg.evaluate("""()=>{
        const now = Date.now;
        Date.now = ()=>now()+31*60000;
        document.dispatchEvent(new Event('visibilitychange'));
    }""")
    await pg.wait_for_timeout(1900)
    temp = await pg.inner_text('#g-weather .big', timeout=4000)
    ok('Stale weather reloaded without changing place or day', bool(requests) and '32°' in temp, [requests,temp])
    ok('No errors during weather refresh', not errs, errs)
    await b.close()


async def refresh_state_checks(p):
    """Owner review, Dec 20: loading, unavailable and none stay distinct, and a refresh keeps what is shown."""
    b, ctx, pg, errs = await open_page(p, 402, 874, 1)
    await pg.evaluate("window.__mwt.set({sheet:'expanded'})"); await pg.wait_for_timeout(800)
    # 1. A refresh keeps the alert count; a failed refresh keeps the list
    gate = {'mode': None}
    async def alerts(route):
        if gate['mode'] == 'slow': await asyncio.sleep(2.5)
        if gate['mode'] == 'fail': return await route.abort()
        await route.fallback()
    await pg.route('**/alerts/active**', alerts)
    before = await pg.inner_text('#m-notices strong')
    gate['mode'] = 'slow'; await pg.evaluate("window.__mwt.refresh()"); await pg.wait_for_timeout(400)
    ok('Refresh keeps the alert count while new alerts load', await pg.inner_text('#m-notices strong') == before, before)
    await pg.wait_for_timeout(2600)
    gate['mode'] = 'fail'; await pg.evaluate("window.__mwt.refresh()"); await pg.wait_for_timeout(800)
    ok('A failed alert refresh keeps the last list', await pg.inner_text('#m-notices strong') == before, before)
    gate['mode'] = None
    # 2. Swell, harbor-entrance waves and the harbor forecast are fetched again once older than 30 minutes
    seen = []
    pg.on('request', lambda r: seen.append(r.url))
    await pg.evaluate("""()=>{const now=Date.now; Date.now=()=>now()+31*60000; window.__mwt.refresh();}""")
    await pg.wait_for_timeout(2500)
    ok('Refresh fetches the wave model again', any('marine-api.open-meteo.com' in u for u in seen), len(seen))
    ok('Refresh fetches the NWS harbor forecast again', any('/zones/forecast/' in u for u in seen), len(seen))
    ok('Refresh fetches the harbor-entrance waves again', any('/gridpoints/' in u for u in seen), len(seen))
    await b.close()
    # 3. Far-off dates: Loading while NOAA answers, the chart after, "could not be loaded" if it fails
    for card, cls, word in [('current', '#p-current', 'current'), ('tide', '#p-tide', 'tide')]:
        b, ctx, pg, errs = await open_page(p, 402, 874, 1)
        st = {'mode': 'slow'}
        async def far(route):
            u = route.request.url
            if ('currents_predictions' in u and 'range=72' in u) or ('product=predictions' in u and 'begin_date' in u):
                if st['mode'] == 'fail': return await route.abort()
                await asyncio.sleep(3)
            await route.fallback()
        await pg.route('**/api.tidesandcurrents.noaa.gov/**', far)
        await pg.evaluate("window.__mwt.set({sheet:'expanded', day:40})"); await pg.wait_for_timeout(700)
        ok(f'Far date {card}: Loading while NOAA answers, not "No predictions"', f'Loading NOAA {word} predictions' in await pg.inner_text(cls), (await pg.inner_text(cls))[:80])
        await pg.wait_for_timeout(9000)
        ok(f'Far date {card}: the chart once NOAA answers', await pg.evaluate(f"!!document.querySelector('{cls} svg')"), (await pg.inner_text(cls))[:80])
        st['mode'] = 'fail'; await pg.evaluate("window.__mwt.set({day:60})"); await pg.wait_for_timeout(10500)
        ok(f'Far date {card}: a failed load says could not be loaded', f'NOAA {word} predictions could not be loaded' in await pg.inner_text(cls), (await pg.inner_text(cls))[:80])
        ok(f'Far date {card}: no page errors', not errs, errs)
        await b.close()


async def main():
    only = sys.argv[1:]
    async with async_playwright() as p:
        for w, h, d in WIDTHS:
            if not only or str(w) in only: await checks(p, w, h, d)
        if not only or 'refresh' in only: await weather_refresh_checks(p); await refresh_state_checks(p)
        if not only or 'review' in only: await review_checks(p)
        if not only or 'data' in only: await data_states(p)
    bad = [k for k, v in OUT.items() if not v]
    print(f'\n{len(OUT) - len(bad)}/{len(OUT)} passed (fixture data, not live NOAA/NWS)')
    for k in bad: print('  FAILED:', k)
    sys.exit(1 if bad else 0)

asyncio.run(main())
