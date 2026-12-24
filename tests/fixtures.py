import math
"""Browser-test harness. Serves every external request from local fixtures: NOAA CO-OPS, NWS (points, grid, hourly,
alerts, marine zone), NERACOOS ERDDAP (buoy 44065), the harbor model branch, MapLibre and the basemap style.
Nothing here is live data. Times are generated relative to now so tests are stable on any day."""
import json, math, os, pathlib, re, datetime as dt
import urllib.parse as up

BASE = pathlib.Path('index.html').resolve().as_uri()
ML = pathlib.Path(os.environ.get('MAPLIBRE_DIR', '/home/claude/node_cache/node_modules/maplibre-gl/dist'))
NOW = dt.datetime.now(dt.timezone.utc)
H0 = NOW.replace(minute=0, second=0, microsecond=0)
SLACK = H0 + dt.timedelta(hours=3, minutes=17)  # a published slack at an off-hour minute
fmt = lambda t: t.strftime('%Y-%m-%d %H:%M')
iso = lambda t: t.strftime('%Y-%m-%dT%H:%M:%S+00:00')
STYLE = {"version": 8, "sources": {}, "layers": [{"id": "background", "type": "background", "paint": {"background-color": "#dfe7ea"}}]}
CUR = [{"id": "NYH1929", "name": "Brooklyn Bridge", "lat": 40.7060, "lng": -73.9980, "currbin": 1, "type": "H", "depth": 8},
       {"id": "NYH1927", "name": "The Battery, 0.2 mi W of", "lat": 40.7010, "lng": -74.0190, "currbin": 1, "type": "H", "depth": 8},
       {"id": "NYH1931", "name": "Buttermilk Channel", "lat": 40.6870, "lng": -74.0180, "currbin": 1, "type": "S", "depth": 8},
       # subordinate stations where NOAA declines a 6-minute series: the map estimates between published events (Table 3)
       {"id": "SUB0001", "name": "Test East River, Wallabout", "lat": 40.7040, "lng": -73.9790, "currbin": 1, "type": "S", "depth": 8},
       {"id": "SUB0002", "name": "Test Governors Island, NE of", "lat": 40.6950, "lng": -74.0090, "currbin": 1, "type": "S", "depth": 8},
       {"id": "SUB0003", "name": "Test Hudson River, Pier 25", "lat": 40.7200, "lng": -74.0180, "currbin": 1, "type": "S", "depth": 8},
       {"id": "SUB0004", "name": "Test Red Hook Channel", "lat": 40.6750, "lng": -74.0250, "currbin": 1, "type": "S", "depth": 8},
       # NOAA type codes other than H and S, and a missing code: these must still show (v14 lost them)
       {"id": "SUB0005", "name": "Test Hudson River, Pier 40", "lat": 40.7300, "lng": -74.0150, "currbin": 1, "type": "W", "depth": 8},
       {"id": "SUB0006", "name": "Test Upper Bay, Liberty", "lat": 40.6900, "lng": -74.0400, "currbin": 1, "depth": 8},
       # a second entry within half a mile of Brooklyn Bridge: dropped in favour of the harmonic station
       {"id": "SUB0007", "name": "Test East River, near Brooklyn Bridge", "lat": 40.7055, "lng": -73.9960, "currbin": 1, "type": "S", "depth": 8}]
NO_SERIES = {'SUB0001', 'SUB0002', 'SUB0003', 'SUB0004', 'SUB0005', 'SUB0006', 'SUB0007'}
TIDE = [{"id": "8518750", "name": "The Battery", "lat": 40.7006, "lng": -74.0142}]
WL = [{"id": "8518750", "name": "The Battery", "lat": 40.7006, "lng": -74.0142}, {"id": "8516945", "name": "Kings Point", "lat": 40.8103, "lng": -73.7649}]
MET = [{"id": "8518750", "name": "The Battery", "lat": 40.7006, "lng": -74.0142}]
CURM = [{"id": "n03020", "name": "The Narrows", "lat": 40.6072, "lng": -74.0386, "currbin": 3}]
CYCLE = 744  # minutes between slacks of the same kind, x2


def cur_events(station, start):
    off = {'NYH1929': 0, 'NYH1927': 9, 'NYH1931': 21, 'SUB0001': 35, 'SUB0002': 50, 'SUB0003': 70, 'SUB0004': 95, 'SUB0005': 110, 'SUB0006': 130, 'SUB0007': 5}[station]
    out = []
    for k in range(-10, 70):
        t = SLACK + dt.timedelta(minutes=186 * k + off)
        ty = ['slack', 'flood', 'slack', 'ebb'][k % 4]
        v = 0 if ty == 'slack' else (1.8 if ty == 'flood' else -2.2)
        out.append({"Type": ty, "Time": fmt(t), "Velocity_Major": v, "meanFloodDir": 40, "meanEbbDir": 220, "Bin": "1"})
    return out


def cur_series(station, start):
    off = {'NYH1929': 0, 'NYH1927': 9, 'NYH1931': 21, 'SUB0001': 35, 'SUB0002': 50, 'SUB0003': 70, 'SUB0004': 95, 'SUB0005': 110, 'SUB0006': 130, 'SUB0007': 5}[station]
    out, t = [], start
    while t < start + dt.timedelta(hours=36):
        ph = (t - SLACK - dt.timedelta(minutes=off)).total_seconds() / (CYCLE * 60) * 2 * math.pi
        v = 2.0 * math.sin(ph)
        if abs(v) < 0.02: v = 0.03 if v >= 0 else -0.03  # the series never claims an exact zero
        out.append({"Time": fmt(t), "Velocity_Major": round(v, 3), "meanFloodDir": 40, "meanEbbDir": 220, "Bin": "1"})
        t += dt.timedelta(minutes=6)
    return out


def tide_hilo(start):
    return [{"t": fmt(H0 + dt.timedelta(minutes=372 * i - 900)), "v": "4.6" if i % 2 else "0.3", "type": "H" if i % 2 else "L"} for i in range(70)]


def tide_series(start):
    out, t = [], start
    while t < start + dt.timedelta(hours=36):
        f = ((t - H0).total_seconds() / 60 + 900) / 372
        out.append({"t": fmt(t), "v": f"{2.45 - 2.15 * math.cos(math.pi * f):.3f}"})
        t += dt.timedelta(minutes=6)
    return out


def grid(x, y, marine):
    start = H0 - dt.timedelta(hours=26)  # covers the whole local day at any time of day
    def layer(fn, hours=194, step=1):
        return {"values": [{"validTime": iso(start + dt.timedelta(hours=i)) + f"/PT{step}H", "value": fn(i)} for i in range(0, hours, step)]}
    p = {"updateTime": iso(H0), "temperature": layer(lambda i: 6 + 4 * math.sin(i / 24 * 2 * math.pi)), "apparentTemperature": layer(lambda i: 3 + 4 * math.sin(i / 24 * 2 * math.pi)),
         "windSpeed": layer(lambda i: 14 + 8 * math.sin(i / 9)), "windGust": layer(lambda i: 26 + 10 * math.sin(i / 9)),
         "windDirection": layer(lambda i: (230 + i * 3) % 360), "probabilityOfPrecipitation": layer(lambda i: max(0, 60 * math.sin(i / 7))),
         "quantitativePrecipitation": layer(lambda i: max(0, 3 * math.sin(i / 7)), step=6), "skyCover": layer(lambda i: 50),
         "visibility": layer(lambda i: 16093)}
    if marine:
        p.update({"waveHeight": layer(lambda i: 0.4 + 0.2 * math.sin(i / 6), step=3), "wavePeriod": layer(lambda i: 4, step=3),
                  "waveDirection": layer(lambda i: 140, step=3), "primarySwellHeight": layer(lambda i: 0.3, step=3), "primarySwellDirection": layer(lambda i: 150, step=3)})
    else:
        p.update({"waveHeight": {"values": []}})
    return {"properties": p}


def hourly():
    return {"properties": {"periods": [{"startTime": iso(H0 + dt.timedelta(hours=i - 2)), "endTime": iso(H0 + dt.timedelta(hours=i - 1)), "shortForecast": ["Mostly Cloudy", "Chance Rain Showers", "Partly Sunny"][(i // 8) % 3], "isDaytime": 11 <= (H0 + dt.timedelta(hours=i)).hour <= 22} for i in range(160)]}}


def nbm_fixture(place='pier-4-beach', hours=36, qpf=None, pop=None, run_age_h=1):
    """An NOAA blend file like nbm-data/nbm.json: one launch, hourly steps from the current hour."""
    qpf = qpf or [0.02, 0.18, 0.45, 0.0] * (hours // 4)
    pop = pop or [30, 60, 90, 10] * (hours // 4)
    t0 = H0.astimezone(dt.timezone.utc)
    hrs = [(t0 + dt.timedelta(hours=i)).strftime('%Y-%m-%dT%H:%MZ') for i in range(hours)]
    run = (t0 - dt.timedelta(hours=run_age_h)).strftime('%Y-%m-%dT%H:00Z')
    return {"source": "test", "kind": "forecast", "run": run, "generated": run, "hours": hrs, "points": {place: {"qpf": qpf[:hours], "pop": pop[:hours]}}}


async def install(pg, mode='up', nbm=None):
    """mode: up | noaa-down | nws-down | all-down. nbm: an NOAA blend file to serve (see nbm_fixture), else none."""
    async def noaa(route):
        if mode in ('noaa-down', 'all-down'): return await route.abort()
        u = route.request.url; q = dict(up.parse_qsl(up.urlparse(u).query))
        if 'mdapi' in u:
            ty = q.get('type')
            body = {"stations": {'tidepredictions': TIDE, 'currentpredictions': CUR, 'waterlevels': WL, 'met': MET, 'currents': CURM}.get(ty, [])}
        elif q.get('date') == 'latest' and q.get('product') in ('water_level', 'wind', 'air_temperature') or q.get('product') == 'currents':
            t = fmt(H0 - dt.timedelta(minutes=12)); pr = q['product']
            if q['station'] == '8516945' and pr != 'water_level': body = {"error": {"message": "No data was found."}}
            else: body = {"data": [{"t": t, "s": "11.5", "d": "250.0", "dr": "WSW", "g": "16.2"} if pr == 'wind' else {"t": t, "s": "1.6", "d": "205.0", "b": "3"} if pr == 'currents' else {"t": t, "v": "3.42" if pr == 'water_level' else "41.0"}]}
        elif q.get('product') == 'currents_predictions':
            start = dt.datetime.strptime(q['begin_date'], '%Y%m%d').replace(tzinfo=dt.timezone.utc)
            if q.get('interval') != 'MAX_SLACK' and q['station'] in NO_SERIES: body = {"error": {"message": "Interval not available for this station."}}
            else: body = {"current_predictions": {"cp": cur_events(q['station'], start) if q.get('interval') == 'MAX_SLACK' else cur_series(q['station'], start)}}
        elif q.get('product') == 'predictions':
            start = dt.datetime.strptime(q['begin_date'], '%Y%m%d').replace(tzinfo=dt.timezone.utc)
            body = {"predictions": tide_hilo(start) if q.get('interval') == 'hilo' else tide_series(start)}
        elif q.get('product') == 'water_temperature' and q.get('station') == '8516945':
            body = {"error": {"message": "No data was found."}}
        elif q.get('product') == 'water_temperature':
            body = {"metadata": {"name": "The Battery"}, "data": [{"t": fmt(H0 - dt.timedelta(minutes=30)), "v": "44.1"}]}
        else: return await route.abort()
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})

    async def nws(route):
        if mode in ('nws-down', 'all-down'): return await route.abort()
        u = route.request.url
        m = re.search(r'/points/([-\d.]+),([-\d.]+)', u)
        if m:
            lat, lon = float(m[1]), float(m[2]); x, y = int((lon + 75) * 40), int((lat - 40) * 40)
            body = {"properties": {"gridId": "OKX", "gridX": x, "gridY": y, "forecastGridData": f"https://api.weather.gov/gridpoints/OKX/{x},{y}", "forecastHourly": f"https://api.weather.gov/gridpoints/OKX/{x},{y}/forecast/hourly", "forecastZone": "https://api.weather.gov/zones/forecast/NYZ075"}}
        elif '/forecast/hourly' in u: body = hourly()
        elif '/gridpoints/' in u:
            x, y = map(int, re.search(r'/OKX/(\d+),(\d+)', u).groups()); body = grid(x, y, marine=(y < 27))  # only open-bay cells carry waves
        elif '/alerts/active' in u: body = {"features": [{"properties": {"id": "a1", "event": "Small Craft Advisory", "headline": "Small Craft Advisory until 6 PM", "description": "* WHAT...Winds 20 to 25 kt with gusts to 30 kt. Test fixture.\n\n* WHERE...New York Harbor.\n\n* WHEN...Until 6 PM.", "severity": "Minor", "senderName": "NWS Upton NY", "ends": iso(H0 + dt.timedelta(hours=8))}}, {"properties": {"id": "a2", "event": "Gale Warning", "headline": "Gale Warning", "description": "Test fixture gale.", "severity": "Moderate", "senderName": "NWS Upton NY", "ends": iso(H0 + dt.timedelta(hours=8))}}, {"properties": {"id": "a3", "event": "Marine Weather Statement", "headline": "Fog", "description": "Test fixture fog.", "severity": "Minor", "senderName": "NWS Upton NY", "ends": iso(H0 + dt.timedelta(hours=3))}}, {"properties": {"id": "a4", "event": "Heat Advisory", "headline": "Heat", "description": "Test fixture heat.", "severity": "Moderate", "senderName": "NWS Upton NY", "ends": iso(H0 + dt.timedelta(hours=6))}}, {"properties": {"id": "a6", "event": "Winter Storm Warning", "headline": "Winter Storm Warning", "description": "Test fixture snow.", "severity": "Moderate", "senderName": "NWS Upton NY", "ends": iso(H0 + dt.timedelta(hours=20))}}, {"properties": {"id": "a5", "event": "Gale Watch", "headline": "Gale Watch", "description": "Test fixture gale watch.", "severity": "Moderate", "senderName": "NWS Upton NY", "ends": iso(H0 + dt.timedelta(hours=30))}}]}
        elif '/zones/forecast/ANZ338' in u: body = {"properties": {"updated": iso(H0), "periods": [{"name": "Today", "detailedForecast": "W winds 15 to 20 kt. Waves 1 to 2 ft. Test fixture."}, {"name": "Tonight", "detailedForecast": "SW winds 10 to 15 kt. Waves 2 to 3 ft. Wave Detail: SW 2 ft at 3 seconds, becoming W 3 ft at 4 seconds."}]}}
        elif '/zones?type=coastal' in u: body = {"features": [{"properties": {"id": "ANZ338", "name": "New York Harbor"}}]}
        else: return await route.abort()
        await route.fulfill(status=200, content_type='application/geo+json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})

    async def erddap(route):
        if mode == 'all-down': return await route.abort()
        body = {"table": {"columnNames": ["time", "WVHT", "DPD", "APD", "MWD", "WTMP"], "rows": [[iso(H0 - dt.timedelta(minutes=40)).replace('+00:00', 'Z'), 0.8, 7, 5.1, 150, 7.4]]}}
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})

    async def maplib(route):
        f = ML / route.request.url.rsplit('/', 1)[-1]
        await route.fulfill(status=200, body=f.read_bytes(), content_type='text/css' if f.suffix == '.css' else 'application/javascript')

    model = json.load(open('tests/fixtures/nyofs.json')) if os.path.exists('tests/fixtures/nyofs.json') else None
    if model:
        t0 = H0 - dt.timedelta(hours=2)
        model['meta']['times'] = [(t0 + dt.timedelta(hours=i)).strftime('%Y%m%dT%H%M%SZ') for i in range(len(model['frames']))]

    async def raw(route):
        if 'nbm-data' in route.request.url:
            if mode == 'all-down' or not nbm: return await route.abort()
            return await route.fulfill(status=200, content_type='application/json', body=json.dumps(nbm), headers={'Access-Control-Allow-Origin': '*'})
        if mode == 'all-down' or not model: return await route.abort()
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(model), headers={'Access-Control-Allow-Origin': '*'})

    await pg.route('https://cdn.jsdelivr.net/**', maplib)
    await pg.route('https://tiles.openfreemap.org/**', lambda r: r.fulfill(status=200, content_type='application/json', body=json.dumps(STYLE)) if 'styles' in r.request.url else r.abort())
    await pg.route('https://api.tidesandcurrents.noaa.gov/**', noaa)
    await pg.route('https://api.weather.gov/**', nws)
    await pg.route('https://data.neracoos.org/**', erddap)

    async def openmeteo(route):
        # Open-Meteo wave model: real values in the harbor; all nulls north of 40.74 (narrow Hudson), so the app falls back to NWS
        if mode == 'all-down': return await route.abort()
        q = dict(x.split('=', 1) for x in route.request.url.split('?', 1)[1].split('&'))
        lat = float(q['latitude']); t0 = int((H0 - dt.timedelta(hours=30)).timestamp()); n = 24 * 9
        T = [t0 + 3600 * i for i in range(n)]
        if lat > 40.74:
            nul = [None] * n; body = {"latitude": lat, "longitude": float(q['longitude']), "hourly": {"time": T, "wave_height": nul, "wave_period": nul, "wave_direction": nul}}
        else:
            body = {"latitude": round(lat - 0.02, 3), "longitude": float(q['longitude']), "hourly": {"time": T,
                "wave_height": [round(0.40 + 0.10 * math.sin(i / 6), 2) for i in range(n)], "wave_period": [9.0] * n, "wave_direction": [150.0] * n,
                "swell_wave_height": [0.30] * n, "swell_wave_period": [11.0] * n, "swell_wave_direction": [150.0] * n, "wind_wave_height": [0.20] * n, "wind_wave_period": [3.0] * n}}
        await route.fulfill(status=200, content_type='application/json', body=json.dumps(body), headers={'Access-Control-Allow-Origin': '*'})
    await pg.route('https://marine-api.open-meteo.com/**', openmeteo)
    await pg.route('https://raw.githubusercontent.com/**', raw)
    await pg.route(re.compile(r'https://(fonts\.|.*\.openstreetmap).*'), lambda r: r.abort())
