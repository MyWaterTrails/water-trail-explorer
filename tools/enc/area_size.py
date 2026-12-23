"""Add 'akm2' (approximate area in square km) to restricted-area polygons so the style can treat
port-wide administrative zones, mid-size areas and small site-specific zones differently."""
import json, math, os, sys
from shapely.geometry import shape
p = os.path.join(sys.argv[1], "RESARE.geojson")
fc = json.load(open(p))
for f in fc["features"]:
    g = shape(f["geometry"]); lat = g.centroid.y if not g.is_empty else 40.7
    f["properties"]["akm2"] = round(g.area * 111.32 * 111.32 * math.cos(math.radians(lat)), 3)
json.dump(fc, open(p, "w"), separators=(",", ":"))
small = sum(1 for f in fc["features"] if f["properties"]["akm2"] < 3)
mid = sum(1 for f in fc["features"] if 3 <= f["properties"]["akm2"] < 40)
print(len(fc["features"]), "areas:", small, "small (<3 km2, hatched),", mid, "mid (3-40, outline),", len(fc["features"]) - small - mid, "port-wide (>=40, left out)")
