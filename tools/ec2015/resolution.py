import numpy as np, sys
d=np.load(sys.argv[1]); lon,lat,tri=d['lon'],d['lat'],d['tri']
# edge length of each triangle (longest edge, metres)
k=111320*np.cos(np.radians(40.8))
P=np.c_[lon*k, lat*110540]
e=np.max(np.stack([np.linalg.norm(P[tri[:,i]]-P[tri[:,(i+1)%3]],axis=1) for i in range(3)]),axis=0)
cx,cy=lon[tri].mean(1),lat[tri].mean(1)
places=[('Harlem River (Highbridge)',40.835,-73.930),('Spuyten Duyvil',40.877,-73.925),('Hell Gate',40.778,-73.936),('East River, Brooklyn Bridge',40.706,-73.997),
('Buttermilk Channel',40.684,-74.017),('Kill Van Kull',40.643,-74.100),('Newtown Creek',40.737,-73.950),('Gowanus Canal',40.676,-73.994),('Jamaica Bay',40.610,-73.830),
('Great South Bay',40.690,-73.100),('Shinnecock Inlet',40.842,-72.477),('The Race',41.240,-72.060),('Norwalk Islands',41.060,-73.400),('Manasquan Inlet',40.102,-74.034),('Sandy Hook channel',40.470,-74.010),('Tappan Zee',41.070,-73.890)]
for n,la,lo in places:
    dd=np.hypot((cx-lo)*k,(cy-la)*110540); m=dd<400
    print(f'{n:30s} elements within 400 m: {m.sum():5d}   typical size: {np.median(e[m]) if m.any() else float("nan"):6.0f} m   nearest element {dd.min():5.0f} m away')
