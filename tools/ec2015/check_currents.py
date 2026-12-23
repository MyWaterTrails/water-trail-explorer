"""Compare the EC2015 M2 current (depth-averaged) with NOAA's harmonic constants at current stations."""
import json, numpy as np, matplotlib.tri as mtri, sys
d = np.load(sys.argv[1]); T = mtri.Triangulation(d['lon'], d['lat'], d['tri']); F = T.get_trifinder()
names = [str(n).replace('(', '').replace(')', '') for n in d['names']]; k = names.index('M2')
def interp(lon, lat, amp, pha):
    t = F(lon, lat)
    if t < 0:  # station just outside the mesh: nearest node
        i = np.argmin(np.hypot(d['lon'] - lon, d['lat'] - lat)); return amp[i] * np.exp(1j * np.radians(pha[i]))
    v = d['tri'][t]; x, y = d['lon'][v], d['lat'][v]
    A = np.array([[x[0]-x[2], x[1]-x[2]], [y[0]-y[2], y[1]-y[2]]]); w = np.linalg.solve(A, [lon-x[2], lat-y[2]]); w = np.r_[w, 1-w.sum()]
    return (w * amp[v] * np.exp(1j * np.radians(pha[v]))).sum()
for sid in ['NYH1924', 'NYH1927', 'LIS1001']:
    s = json.load(open(f'noaa/s_{sid}.json'))['stations'][0]; lon, lat = float(s['lng']), float(s['lat'])
    U = interp(lon, lat, d['u_amp'][:, k], d['u_pha'][:, k]); V = interp(lon, lat, d['v_amp'][:, k], d['v_pha'][:, k])
    ph = np.radians(np.arange(0, 360, 0.25)); u = abs(U) * np.cos(ph - np.angle(U)); v = abs(V) * np.cos(ph - np.angle(V))
    sp = np.hypot(u, v); j = np.argmax(sp); az = np.degrees(np.arctan2(u[j], v[j])) % 360; g = np.degrees(ph[j])
    n = next(x for x in json.load(open(f'noaa/c_{sid}.json'))['HarmonicConstituents'] if x['constituentName'] == 'M2')
    # align the model's major axis with NOAA's flood direction (an axis has two ends, 180 deg apart)
    if abs((az - n['azi'] + 180) % 360 - 180) > 90: az = (az + 180) % 360; g = (g + 180) % 360
    print(f"{s['name']:22s} M2 speed NOAA {n['majorAmplitude']/100:.2f} m/s at {n['binDepth']:.0f} m, model {sp[j]:.2f} m/s (depth-averaged) | direction NOAA {n['azi']:.0f}, model {az:.0f} | timing NOAA G {n['majorPhaseGMT']:.0f}, model {g:.0f}, diff {((g-n['majorPhaseGMT']+180)%360-180)*2.07:+.0f} min")
