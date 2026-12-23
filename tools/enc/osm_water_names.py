"""List street map (OpenFreeMap) water names to show on the chart where NOAA has no name of its own.
A name is kept only if: NOAA's labels do not have it; it names a tidal waterway (canal, creek, kill, basin, cove, inlet,
channel, river, bay, harbor, reach, slip, lagoon, marsh); and some point of it lies within about 350 m of NOAA-charted
water (depth areas, dredged areas, unsurveyed areas). Review the result by hand: inland names near the shore can pass.
Usage: osm_water_names.py <NOAA geojson dir> <tiles url template> lon0 lat1 lon1 lat0 > names.json
The tiles url is the vector tile template from https://tiles.openfreemap.org/planet (curl is used for downloads)."""
import json, math, subprocess, sys, gzip, re
import mapbox_vector_tile
from shapely.geometry import shape, Point
from shapely.ops import unary_union
gj, url = sys.argv[1], sys.argv[2]; lon0, lat1, lon1, lat0 = map(float, sys.argv[3:7]); z = 14
def tile(lon, lat):
    n = 2 ** z; return int((lon + 180) / 360 * n), int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
def ll(x, y, px, py, ext):
    n = 2 ** z; yy = y + 1 - py / ext
    return (x + px / ext) / n * 360 - 180, math.degrees(math.atan(math.sinh(math.pi * (1 - 2 * yy / n))))
pts = []
x0, y0 = tile(lon0, lat1); x1, y1 = tile(lon1, lat0)
for x in range(x0, x1 + 1):
    for y in range(y0, y1 + 1):
        d = subprocess.run(['curl', '-s', '-A', 'Mozilla/5.0', url.format(z=z, x=x, y=y)], capture_output=True).stdout
        if not d: continue
        if d[:2] == b'\x1f\x8b': d = gzip.decompress(d)
        t = mapbox_vector_tile.decode(d, default_options={'y_coord_down': True})
        for lyr in ('water_name', 'waterway'):
            L = t.get(lyr, {}); ext = L.get('extent', 4096)
            for f in L.get('features', []):
                nm = f['properties'].get('name:latin') or f['properties'].get('name')
                if not nm: continue
                g = f['geometry']; c = g['coordinates']; ty = g['type']
                q = [c] if ty == 'Point' else c if ty in ('MultiPoint', 'LineString') else [p for l in c for p in l] if ty == 'MultiLineString' else []
                for p in q[::max(1, len(q) // 8)]: pts.append((nm, ll(x, y, p[0], p[1], ext)))
geoms = []
for f in ['DEPARE', 'DRGARE', 'UNSARE']:
    geoms += [shape(x['geometry']) for x in json.load(open(f'{gj}/{f}.geojson'))['features']]
water = unary_union([g if g.is_valid else g.buffer(0) for g in geoms]).buffer(0.004)
norm = lambda s: re.sub(r'[^a-z0-9 ]', '', s.lower()).strip()
noaa = {norm(f['properties']['name']) for f in json.load(open(f'{gj}/LABELS.geojson'))['features'] if f['properties']['kind'] in ('water', 'channel', 'land')}
noaa |= {'upper new york bay', 'lower new york bay'}  # NOAA's Upper Bay and Lower Bay
WORDS = re.compile(r'\b(canal|creek|kill|basin|cove|inlet|channel|river|bay|harbor|harbour|reach|slip|lagoon|marsh)\b', re.I)
NOT = re.compile(r'\b(pond|lake|fountain|pool|reservoir|reservior|brook|ditch|tunnel|culvert|raceway|drain)\b', re.I)
keep = sorted({n for n, (lo, la) in pts if norm(n) not in noaa and WORDS.search(n) and not NOT.search(n) and water.contains(Point(lo, la))})
print(json.dumps(keep, indent=0))
