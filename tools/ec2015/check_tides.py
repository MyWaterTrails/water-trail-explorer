"""Compare EC2015 tide constants (interpolated in the mesh) with NOAA's published harmonic constants."""
import json, numpy as np, matplotlib.tri as mtri, glob, sys
d = np.load(sys.argv[1]); T = mtri.Triangulation(d['lon'], d['lat'], d['tri']); F = T.get_trifinder()
names = [str(n).replace('(', '').replace(')', '') for n in d['names']]
def at(lon, lat, amp, pha):
    t = F(lon, lat)
    if t < 0: return None
    v = d['tri'][t]; x, y = d['lon'][v], d['lat'][v]
    A = np.array([[x[0]-x[2], x[1]-x[2]], [y[0]-y[2], y[1]-y[2]]]); w = np.linalg.solve(A, [lon-x[2], lat-y[2]]); w = np.r_[w, 1-w.sum()]
    z = (w * amp[v] * np.exp(1j * np.radians(pha[v]))).sum(); return abs(z), np.degrees(np.angle(z)) % 360
print(f"{'station':28s} {'const':5s} {'NOAA amp':>8s} {'model':>7s} {'diff':>6s}   {'NOAA G':>6s} {'model':>6s} {'diff':>6s}")
for f in sorted(glob.glob('noaa/h_*.json')):
    sid = f[7:-5]; h = json.load(open(f)).get('HarmonicConstituents');
    if not h: continue
    s = json.load(open(f'noaa/s_{sid}.json'))['stations'][0]; lon, lat = float(s['lng']), float(s['lat'])
    for c in ['M2', 'N2', 'S2', 'K1', 'O1']:
        k = names.index(c); r = at(lon, lat, d['elev_amp'][:, k], d['elev_pha'][:, k]); n = next(x for x in h if x['name'] == c)
        if r is None:
            i = np.argmin(np.hypot(d["lon"]-lon, d["lat"]-lat)); r = (d["elev_amp"][i, k], d["elev_pha"][i, k])
        dp = (r[1] - n['phase_GMT'] + 180) % 360 - 180
        print(f"{s['name'][:28]:28s} {c:5s} {n['amplitude']:8.3f} {r[0]:7.3f} {r[0]-n['amplitude']:+6.3f}   {n['phase_GMT']:6.1f} {r[1]:6.1f} {dp:+6.1f}")
