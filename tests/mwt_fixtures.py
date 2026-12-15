"""Shared fixture harness for MWT Explore browser tests. Every external request is served locally:
NOAA CO-OPS, NWS, the NOAA harbor model branch, MapLibre and the basemap style. Nothing here is live data."""
import json, os, re, math, pathlib, datetime as dt
import urllib.parse as up

BASE = pathlib.Path('index.html').resolve().as_uri()
ML = pathlib.Path(os.environ.get('MAPLIBRE_DIR', '../node_cache/node_modules/maplibre-gl/dist'))
CHROME = os.environ.get('CHROME_PATH')
NOW = dt.datetime.now(dt.timezone.utc)
H0 = NOW.replace(minute=0, second=0, microsecond=0)
SLACK = H0 + dt.timedelta(hours=3, minutes=17)
STATIONS = [{"id": "NYH1929", "name": "Brooklyn Bridge", "lat": 40.7060, "lng": -73.9980, "currbin": 1, "type": "H", "depth": 8},
            {"id": "NYH1927", "name": "The Battery, 0.2 mi W of", "lat": 40.7010, "lng": -74.0190, "currbin": 1, "type": "H", "depth": 8},
            {"id": "NYH1931", "name": "Buttermilk Channel", "lat": 40.6870, "lng": -74.0180, "currbin": 1, "type": "S", "depth": 8}]
TIDES = [{"id": "8518750", "name": "The Battery", "lat": 40.7006, "lng": -74.0142}, {"id": "8517921", "name": "Mill Basin", "lat": 40.6070, "lng": -73.9050}]
fmt = lambda t: t.strftime('%Y-%m-%d %H:%M')
STYLE = {"version": 8, "sources": {}, "layers": [{"id": "bg", "type": "background", "paint": {"background-color": "#dfe7ea"}}]}
FX = json.load(open('tests/fixtures/weather.json')) if os.path.exists('tests/fixtures/weather.json') else None
def events(off=0):
    seq = []
    for k in range(-8, 9):  # slack, max ebb/flood, alternating every ~3 h around SLACK
        t = SLACK + dt.timedelta(minutes=186 * k + off)
        ty = ['slack', 'flood', 'slack', 'ebb'][k % 4]
        v = 0 if ty == 'slack' else (1.8 if ty == 'flood' else -2.2)
        seq.append({"Type": ty, "Time": fmt(t), "Velocity_Major": v, "meanFloodDir": 20, "meanEbbDir": 200, "Bin": "1", "Depth": "8"})
    return seq


def interval6():
    # continuous series crossing zero at SLACK, sampled at 6 min, deliberately never exactly 0
    import math
    out = []; t = H0 - dt.timedelta(hours=26)
    while t < H0 + dt.timedelta(hours=48):
        ph = (t - SLACK).total_seconds() / (744 * 60) * 2 * math.pi
        v = 2.0 * math.sin(ph)
        if abs(v) < 0.02: v = 0.03 if v >= 0 else -0.03
        out.append({"Time": fmt(t), "Velocity_Major": round(v, 3), "meanFloodDir": 20, "meanEbbDir": 200, "Bin": "1", "Depth": "8"})
        t += dt.timedelta(minutes=6)
    return out




async def install(pg, mode='up'):
    """mode: up | noaa-down | nws-down | all-down"""
    calls = []
    async def noaa(route):
        calls.append(route.request.url)
        if mode in ('noaa-down', 'all-down'): return await route.abort()
        u = route.request.url; q = dict(up.parse_qsl(up.urlparse(u).query))
        if 'mdapi' in u:
            body = {"stations": TIDES} if 'tidepredictions' in u else {"stations": STATIONS}
        elif q.get('product') == 'currents_predictions':
            body = {"current_predictions": {"units": "knots", "cp": events(7 * (q.get('station') != 'NYH1929')) if q.get('interval') == 'MAX_SLACK' else interval6()}}
        elif q.get('product') == 'predictions':
            body = {"predictions": [{"t": fmt(H0 + dt.timedelta(minutes=372 * i - 600)), "v": "4.6" if i % 2 else "0.3", "type": "H" if i % 2 else "L"} for i in range(14)]}
        else:
            return await route.abort()
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})

    async def wx(route):
        if mode in ('nws-down', 'all-down') or FX is None: return await route.abort()
        u = route.request.url
        body = FX['points'] if '/points/' in u else FX['hourly'] if 'forecast/hourly' in u else FX['obs'] if 'observations' in u else FX['noalerts']
        await route.fulfill(status=200, content_type='application/geo+json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})

    async def maplib(route):
        f = ML / route.request.url.rsplit('/', 1)[-1]
        await route.fulfill(status=200, body=f.read_bytes(), content_type='text/css' if f.suffix == '.css' else 'application/javascript')
    await pg.route('https://cdn.jsdelivr.net/**', maplib)
    await pg.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(STYLE)) if 'styles' in r.request.url else r.abort())
    await pg.route('https://api.tidesandcurrents.noaa.gov/**', noaa)
    await pg.route('https://api.weather.gov/**', wx)
    model = json.load(open('tests/fixtures/nyofs.json'))
    t0 = H0 - dt.timedelta(hours=2)
    model['meta']['times'] = [(t0 + dt.timedelta(hours=i)).strftime('%Y%m%dT%H%M%SZ') for i in range(len(model['frames']))]
    await pg.route('https://raw.githubusercontent.com/**', lambda r: r.abort() if mode == 'all-down' else r.fulfill(status=200, content_type='application/json', body=json.dumps(model), headers={'Access-Control-Allow-Origin': '*'}))
    await pg.route(re.compile(r'https://(fonts|server\.arcgisonline)\..*'), lambda r: r.abort())
    return calls
