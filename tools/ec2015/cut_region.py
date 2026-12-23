"""Cut a region out of the EC2015 ADCIRC tidal database (mesh fort.14, elevation harmonics fort.53, velocity
harmonics fort.54). Keeps every node inside the box and every element whose three nodes are all inside.
Output: one .npz with node positions and depths, triangles, constituent names and frequencies, and per node the
elevation amplitude (m) and phase (deg), and the east (u) and north (v) velocity amplitude (m/s) and phase (deg).
Usage: cut_region.py <db dir> <out.npz> lon0 lon1 lat0 lat1"""
import gzip, sys, numpy as np, time
db, out = sys.argv[1], sys.argv[2]
lon0, lon1, lat0, lat1 = map(float, sys.argv[3:7])
t0 = time.time()
with gzip.open(f'{db}/ec2012_v3d_chk.grd.gz', 'rt') as f:
    f.readline(); ne, nn = map(int, f.readline().split())
    xy = np.empty((nn, 3))
    for i in range(nn):
        p = f.readline().split(); xy[i] = (float(p[1]), float(p[2]), float(p[3]))
    keep = (xy[:, 0] >= lon0) & (xy[:, 0] <= lon1) & (xy[:, 1] >= lat0) & (xy[:, 1] <= lat1)
    tri = []
    for _ in range(ne):
        p = f.readline().split(); a, b, c = int(p[2]) - 1, int(p[3]) - 1, int(p[4]) - 1
        if keep[a] and keep[b] and keep[c]: tri.append((a, b, c))
ids = np.flatnonzero(keep); newid = -np.ones(nn, dtype=np.int64); newid[ids] = np.arange(len(ids))
tri = newid[np.array(tri, dtype=np.int64)]
print(f'mesh: {len(ids)} nodes, {len(tri)} elements in box ({time.time()-t0:.0f}s)', flush=True)
def harm(path, ncol):
    with gzip.open(path, 'rt') as f:
        nf = int(f.readline()); names, freqs = [], []
        for _ in range(nf):
            p = f.readline().split(); freqs.append(float(p[0])); names.append(p[3])
        npn = int(f.readline()); assert npn == nn
        arr = np.empty((len(ids), nf, ncol), dtype=np.float32); j = 0
        for i in range(nn):
            f.readline()
            if keep[i]:
                for k in range(nf): arr[j, k] = [float(v) for v in f.readline().split()]
                j += 1
            else:
                for k in range(nf): f.readline()
    return names, np.array(freqs), arr
names, freqs, el = harm(f'{db}/ec2012_v3d_otis3_fort.53.gz', 2); print(f'elevation done ({time.time()-t0:.0f}s)', flush=True)
_, _, ve = harm(f'{db}/ec2012_v3d_otis3_fort.54.gz', 4); print(f'velocity done ({time.time()-t0:.0f}s)', flush=True)
np.savez_compressed(out, lon=xy[ids, 0], lat=xy[ids, 1], depth=xy[ids, 2], tri=tri.astype(np.int32), names=np.array(names), freqs=freqs,
    elev_amp=el[:, :, 0], elev_pha=el[:, :, 1], u_amp=ve[:, :, 0], u_pha=ve[:, :, 1], v_amp=ve[:, :, 2], v_pha=ve[:, :, 3], orig_id=ids + 1,
    box=np.array([lon0, lon1, lat0, lat1]))
print('saved', out, f'({time.time()-t0:.0f}s)')
