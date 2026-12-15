"""Fixture-based functional test of the December 15 pre-testing corrections (Explore).
All NOAA, NWS, model, map library and basemap responses are local fixtures; nothing here is live data.
Usage: python3 tests/make_weather_fixtures.py && python3 tests/explore_corrections_test.py"""
import asyncio, json, os, sys
sys.path.insert(0, 'tests')
import mwt_fixtures as F
from playwright.async_api import async_playwright

os.makedirs('tests/out', exist_ok=True)
OUT = {}
SLACK_MS = int(F.SLACK.timestamp() * 1000)
WIDTHS = [(360, 780, 3), (375, 812, 3), (393, 852, 3), (430, 932, 3), (820, 1180, 2), (1280, 800, 1)]


def ok(name, cond, detail=''):
    OUT[name] = bool(cond)
    print(('PASS ' if cond else 'FAIL ') + name + (f'  [{detail}]' if detail else ''))


async def page(p, w, h, dpr, mode='up', scheme='light'):
    b = await p.chromium.launch(**({'executable_path': F.CHROME} if F.CHROME else {}), args=['--no-sandbox'])
    ctx = await b.new_context(viewport={'width': w, 'height': h}, has_touch=w < 900, device_scale_factor=dpr,
                              timezone_id='America/New_York', color_scheme=scheme)
    pg = await ctx.new_page(); errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    await F.install(pg, mode)
    await pg.goto(F.BASE + '#explore'); await pg.wait_for_timeout(3500)
    return b, ctx, pg, errs


async def main_checks(p, w, h, dpr):
    tag = f'{w}px'
    b, ctx, pg, errs = await page(p, w, h, dpr)
    ev = lambda c: pg.evaluate('c=>window.__ev(c)', c)
    mobile = w < 900

    # 1. hourly scrubbing, exact event inspection
    stops = await ev('JSON.stringify(scrubStops())')
    st = json.loads(stops); step = 60 if mobile else 15
    ok(f'{tag} 1 scrubber stops are only every {step} min', all(m % step == 0 for m in st), str(st[:4]))
    await pg.focus('#trange')
    seen = []
    for _ in range(8):
        await pg.keyboard.press('ArrowRight'); seen.append(await ev('simT'))
    tb = await ev('tBase')
    ok(f'{tag} 1 keyboard stepping never lands off-step', all(((t - tb) / 6e4) % step == 0 for t in seen if t), str([(t - tb) / 6e4 for t in seen if t]))
    await pg.keyboard.press('Home'); await pg.wait_for_timeout(250)
    chip = (await pg.text_content('#tslack') or '').strip()
    ok(f'{tag} 1 Next slack chip shows published time', 'slack' in chip.lower() and not await pg.is_hidden('#tslack'), chip)
    await pg.click('#tslack'); await pg.wait_for_timeout(300)
    ok(f'{tag} 1 chip inspects exact Slack time', await ev('simT') == SLACK_MS, str(await ev('simT')))
    lab = (await pg.text_content('#tlabel')).strip()
    ok(f'{tag} 1 time label names Slack', lab.startswith('Slack'), lab)
    sl = await ev("[...document.querySelectorAll('#curs .cur:not(.off) .sl')].length")
    ok(f'{tag} 1 map shows the Slack marker at that time', sl >= 1, str(sl))
    await pg.wait_for_timeout(300)
    await pg.screenshot(path=f'tests/out/c1_slack_{w}.png')
    # from Expanded: event list inspection lowers the sheet so the map is visible
    if mobile:
        await ev("setSim(0)"); await ev("location.hash='cur-NYH1929'"); await pg.wait_for_timeout(900)
        await ev("setSnap('full')"); await pg.wait_for_timeout(500)
        btn = pg.locator(f'.mwt-event[data-event-time="{SLACK_MS}"]').first
        if await btn.count():
            await btn.scroll_into_view_if_needed(); await btn.click(); await pg.wait_for_timeout(600)
            snap = await ev('snap')
            ok(f'{tag} 1 Expanded event inspection shows the map', snap == 'half' and await ev('simT') == SLACK_MS, snap)
        else:
            ok(f'{tag} 1 Expanded event inspection shows the map', False, 'no event button')
        await ev("returnToAnchor()"); await pg.wait_for_timeout(700)
    # tap on a Slack mark of the strip
    await ev('setSim(0)'); await pg.wait_for_timeout(200)
    r = await ev("(()=>{const r=document.getElementById('tstrip').getBoundingClientRect();return [r.left,r.top,r.width,r.height]})()")
    m = (SLACK_MS - await ev('tBase||q15()')) / 6e4
    if r[2] > 0:
        await pg.mouse.click(r[0] + r[2] * m / 1440 + 3, r[1] + r[3] / 2); await pg.wait_for_timeout(300)
        ok(f'{tag} 1 tap on strip Slack mark inspects exact time', await ev('simT') == SLACK_MS, str(await ev('simT')))
    await ev('setSim(0)')

    # 2. Return to Reference
    st0 = await ev("document.getElementById('mwt-return').dataset.state+'|'+document.getElementById('mwt-return').getAttribute('aria-disabled')")
    ok(f'{tag} 2 Return inactive at reference', st0 == 'at|true', st0)
    ret_d = await ev("document.querySelector('#mwt-return path').getAttribute('d')")
    route_d = await ev("document.querySelector('.tabs [data-tab=route] path').getAttribute('d')")
    ok(f'{tag} 2 Return icon differs from Route icon', ret_d != route_d, ret_d)
    await ev("location.hash='cur-NYH1927'"); await pg.wait_for_timeout(900)
    st1 = await ev("document.getElementById('mwt-return').dataset.state+'|'+document.getElementById('mwt-return').getAttribute('aria-label')")
    ok(f'{tag} 2 Return active away from reference', st1.startswith('away|Return to Pier 4'), st1)
    if not mobile or await pg.is_visible('#mwt-return'):
        await pg.click('#mwt-return'); await pg.wait_for_timeout(800)
    else:
        await ev('returnToAnchor()'); await pg.wait_for_timeout(800)
    st2 = await ev("document.getElementById('mwt-return').dataset.state+'|'+ENV.type")
    ok(f'{tag} 2 Return restores reference and goes inactive', st2 == 'at|anchor', st2)
    if mobile:
        await ev("setSnap('full')"); await pg.wait_for_timeout(500)
        hb = await ev("(()=>{const b=document.querySelector('[data-mwt-reference]');return b?b.dataset.state+'|'+b.textContent.trim():'none'})()")
        ok(f'{tag} 2 Expanded header shows At reference (inactive)', hb.startswith('at|At reference'), hb)
        await ev("setSnap('half')"); await pg.wait_for_timeout(400)

    # 3. explicit Flood / Ebb labels, collision check at device scale
    labs = json.loads(await ev("JSON.stringify([...document.querySelectorAll('#curs .cur:not(.off):not(.mwt-events) span')].filter(e=>e.offsetParent).map(e=>{const r=e.getBoundingClientRect();return [e.textContent,r.left,r.top,r.right,r.bottom]}))"))
    ok(f'{tag} 3 every visible arrow label says Flood, Ebb or Slack', labs and all(l[0].split()[0] in ('Flood', 'Ebb', 'Slack') for l in labs), str([l[0] for l in labs]))
    over = [(a[0], c[0]) for i, a in enumerate(labs) for c in labs[i + 1:] if a[1] < c[3] and c[1] < a[3] and a[2] < c[4] and c[2] < a[4]]
    ok(f'{tag} 3 visible current labels do not overlap', not over, str(over))

    # 4. Launch / Landing / Pull-in terminology
    kinds = json.loads(await ev("JSON.stringify(S.reduce((a,s)=>(a[s.kind]=(a[s.kind]||0)+1,a),{}))"))
    ok(f'{tag} 4 sites typed Launch / Landing / Pull-in', set(kinds) == {'launch', 'landing', 'pullin'}, str(kinds))
    ok(f'{tag} 4 Oyster Island is not a landing', await ev("!byId['oyster-island']"), '')
    labels = await ev("[...document.querySelectorAll('[aria-label]')].map(e=>e.getAttribute('aria-label')).join(' ')+' '+[...document.querySelectorAll('.pk,.mk + *, .lrow b')].map(e=>e.textContent).join(' ')")
    ok(f'{tag} 4 no Emergency classification in labels', 'emergency' not in labels.lower(), '')
    lrows = await ev("(openL(),[...document.querySelectorAll('.lrow b')].map(e=>e.textContent))")
    for n in ['Launches', 'Landings', 'Pull-ins']:
        ok(f'{tag} 4 layer row {n}', n in lrows, '')
    # 6. layer distinctions
    for n in ['Current arrows', 'Tide stations', 'Spatial currents']:
        ok(f'{tag} 6 layer row {n}', n in lrows, '')
    ok(f'{tag} 6 no Water data areas layer (MWT-008 deferred)', 'Water data areas' not in lrows, '')
    ok(f'{tag} 6 Spatial currents off by default', await ev("!LS.spatial && document.getElementById('sups').innerHTML===''"), '')
    await ev('closeL()')
    # launch / landing / pull-in layers off by default; the planning reference still shows
    vis = json.loads(await ev("JSON.stringify(pins.filter(p=>!p.el.hidden).map(p=>p.s.id))"))
    ok(f'{tag} 4b launch, landing, pull-in layers off by default', await ev("!LS.launch&&!LS.landing&&!LS.pullin"), '')
    ok(f'{tag} 4b only the planning reference pin shows', vis == ['pier-4-beach'] and await pg.is_visible('.pin[data-id="pier-4-beach"]'), str(vis))
    await ev("(openL(),document.querySelector('[data-layer=launch]').click())"); await pg.wait_for_timeout(300)
    nl = await ev("pins.filter(p=>!p.el.hidden&&p.s.kind==='launch').length")
    ok(f'{tag} 4b turning Launches on shows launches', nl > 1, str(nl))
    await ev("(document.querySelector('[data-layer=launch]').click(),closeL())"); await pg.wait_for_timeout(300)
    ok(f'{tag} 4b site data still loaded for planning', await ev("S.length") > 70, '')
    ntst = await ev("document.querySelectorAll('#tsts .tst').length")
    ok(f'{tag} 6 tide station markers drawn', ntst == len(F.TIDES), str(ntst))
    pin_aria = await ev("document.querySelector('.pin.pullin')?.getAttribute('aria-label')||''")
    ok(f'{tag} 4 pull-in marker named Pull-in', 'Pull-in' in pin_aria, pin_aria)
    await ev("openCard('site','buttermilk-beach')"); await pg.wait_for_timeout(500)
    card = await pg.text_content('#pcard')
    ok(f'{tag} 4 pull-in card shows source condition', 'Pull-in' in card and 'Condition stated in source' in card, card[:120])
    await ev('closeCard()'); await pg.wait_for_timeout(300)

    # 5. Tide Height
    if mobile:
        ptxt = await ev("[...document.querySelectorAll('.mwt-primary-grid .p-label')].map(e=>e.textContent)")
        ok(f'{tag} 5 indicators Current, Wind, Tide Height, Weather', ptxt == ['Current', 'Wind', 'Tide Height', 'Weather'], str(ptxt))
        clip = await ev("[...document.querySelectorAll('.mwt-primary-grid .p-label')].some(e=>e.scrollWidth>e.clientWidth+1)")
        ok(f'{tag} 5 indicator labels fit without clipping', not clip, '')
    # 7. no unvalidated wave energy
    body = await ev("document.body.innerText")
    ok(f'{tag} 7 no wave energy values', 'kJ' not in body and 'energy' not in body.lower(), '')
    # 8. navigation
    nav = await ev("[...document.querySelectorAll('.tabs a')].map(a=>a.textContent.trim())")
    ok(f'{tag} 8 nav is Explore, Route, Trip, Settings', nav == ['Explore', 'Route', 'Trip', 'Settings'], str(nav))
    await ev("location.hash='profile'"); await pg.wait_for_timeout(400)
    ok(f'{tag} 8 Profile opens inside Settings', await ev("!document.getElementById('v-settings').hidden && document.querySelector('[data-tab=settings]').getAttribute('aria-current')==='page' && document.getElementById('v-settings').textContent.includes('Profile')"), '')
    await ev("location.hash='explore'"); await pg.wait_for_timeout(600)
    # 10. styles
    sty = await ev("(()=>{const g=document.querySelector('.mwt-primary-grid');return g?getComputedStyle(g).borderRadius:'-'})()")
    if mobile: ok(f'{tag} 10 indicator surface styled (12px radius)', sty == '12px', sty)
    await pg.screenshot(path=f'tests/out/c_partial_{w}.png')
    ok(f'{tag} no page errors', not errs, '; '.join(errs)[:300])
    await b.close()


async def data_states(p):
    # 9. connection loss and unavailable data (393 px)
    b, ctx, pg, errs = await page(p, 393, 852, 3)
    ev = lambda c: pg.evaluate('c=>window.__ev(c)', c)
    await ev("setSnap('half')"); await pg.wait_for_timeout(400)
    before = await ev("mwtPrimaryData(mapT()).items.map(i=>i.value).join('|')")
    await ctx.set_offline(True); await pg.wait_for_timeout(600)
    msg = (await pg.text_content('#mwt-net') or '').strip()
    ok('9 offline: connection status shown', msg.startswith('No connection') and not await pg.is_hidden('#mwt-net'), msg)
    after = await ev("mwtPrimaryData(mapT()).items.map(i=>i.value).join('|')")
    ok('9 offline: loaded conditions stay visible', after.count('—') == before.count('—') == 0 and await pg.is_visible('.mwt-primary-grid'), after)
    await pg.screenshot(path='tests/out/c9_offline.png')
    await ctx.set_offline(False); await pg.wait_for_timeout(1500)
    ok('9 reconnect: status clears', await pg.is_hidden('#mwt-net'), '')
    ok('9 no page errors (offline)', not errs, '; '.join(errs)[:300])
    await b.close()
    for mode, expect in [('noaa-down', ('NOAA', ['Current', 'Tide Height'])), ('nws-down', ('NWS', ['Wind', 'Weather'])), ('all-down', ('NOAA and NWS', ['Current', 'Wind', 'Tide Height', 'Weather']))]:
        b, ctx, pg, errs = await page(p, 393, 852, 3, mode)
        ev = lambda c: pg.evaluate('c=>window.__ev(c)', c)
        await ev("setSnap('half')"); await pg.wait_for_timeout(400)
        msg = (await pg.text_content('#mwt-net') or '').strip()
        ok(f'9 {mode}: status names the source', msg.startswith(expect[0]), msg)
        items = json.loads(await ev("JSON.stringify(mwtPrimaryData(mapT()).items.map(i=>[i.label,i.value,i.context]))"))
        un = [i[0] for i in items if i[1] == '—']
        ok(f'9 {mode}: affected readings unavailable, not zero', all(n in un for n in expect[1]), str(items))
        arrows = await ev("document.querySelectorAll('#curs .cur:not(.mwt-events)').length")
        if 'NOAA' in expect[0]: ok(f'9 {mode}: no current arrows without data', arrows == 0, str(arrows))
        ok(f'9 {mode}: indicators still shown', await pg.is_visible('.mwt-primary-grid'), '')
        await pg.screenshot(path=f'tests/out/c9_{mode}.png')
        ok(f'9 {mode}: no page errors', not errs, '; '.join(errs)[:300])
        await b.close()
    # dark scheme renders
    b, ctx, pg, errs = await page(p, 393, 852, 3, 'up', 'dark')
    await pg.screenshot(path='tests/out/c10_dark.png')
    ok('10 dark scheme: no page errors', not errs, '; '.join(errs)[:300])
    await b.close()


async def main():
    only = sys.argv[1:]
    async with async_playwright() as p:
        for w, h, d in WIDTHS:
            if not only or str(w) in only: await main_checks(p, w, h, d)
        if not only or 'data' in only: await data_states(p)
    bad = [k for k, v in OUT.items() if not v]
    print(f'\n{len(OUT) - len(bad)}/{len(OUT)} passed (fixture-based, not live NOAA/NWS)')
    for k in bad: print('  FAILED:', k)
    sys.exit(1 if bad else 0)

asyncio.run(main())
