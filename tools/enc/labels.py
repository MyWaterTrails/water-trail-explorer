"""Make one label point per named place for water-area, land-region, bridge and structure names.
v7: pieces of the same named area (NOAA splits areas across chart cells) are joined first, so each place
gets one label, placed at the visual centre (pole of inaccessibility) of its largest piece.
Pieces with the same name more than ~300 m apart stay separate places (e.g. two different 'Mill Creek's).
Long places (rivers) also get labels on other large pieces at least ~4 km apart; small fragments never do.
Lines get their midpoint. Usage: labels.py <merged geojson dir> <out.geojson>"""
import json, os, sys
from collections import defaultdict
from shapely.geometry import shape, Point
from shapely.ops import unary_union, polylabel
src, out = sys.argv[1], sys.argv[2]
KINDS = {"SEAARE": "water", "LNDRGN": "land", "BRIDGE": "bridge", "SLCONS": "structure", "FAIRWY": "channel"}
GAP = 0.003  # degrees (~250-330 m): pieces closer than this with the same name are one place
groups = defaultdict(list)
n_in = 0
for layer, kind in KINDS.items():
    p = os.path.join(src, layer + ".geojson")
    if not os.path.exists(p):
        continue
    for f in json.load(open(p))["features"]:
        name = (f["properties"].get("OBJNAM") or "").strip()
        if not name or ('Anchorage' in name and ('Area' in name or 'Number' in name)):
            continue
        g = shape(f["geometry"])
        if g.is_empty:
            continue
        if not g.is_valid:
            g = g.buffer(0)
        groups[(kind, name)].append(g)
        n_in += 1

def label_point(g):
    if g.geom_type in ("LineString", "MultiLineString"):
        return g.interpolate(0.5, normalized=True)
    if g.geom_type == "Point":
        return g
    if g.geom_type == "MultiPoint":
        return g.centroid
    polys = [g] if g.geom_type == "Polygon" else [x for x in getattr(g, "geoms", []) if x.geom_type == "Polygon"]
    if not polys:
        return g.representative_point()
    # v8: the area's own centre when it falls on the water (matches NOAA's placement, e.g. Buttermilk Channel
    # between Governors Island and Red Hook); otherwise the visual centre of the largest piece.
    c = g.centroid
    if g.contains(c):
        return c
    big = max(polys, key=lambda x: x.area)
    try:
        pt = polylabel(big, tolerance=1e-5)
        return pt if big.contains(pt) else big.representative_point()
    except Exception:
        return big.representative_point()

# v8: channel (fairway) names get the same one-label-per-place treatment. Where a channel shares its name
# with a named water area (e.g. Buttermilk Channel), only the water-area label is kept, as on NOAA's own chart.
water_names = {n for (k, n) in groups if k == "water"}
feats = []
for (kind, name), geoms in groups.items():
    if kind == "channel" and name in water_names:
        continue
    # Cluster pieces of the same name by proximity.
    zones = unary_union([g.buffer(GAP / 2) for g in geoms])
    zones = list(zones.geoms) if hasattr(zones, "geoms") else [zones]
    for z in zones:
        members = [g for g in geoms if g.intersects(z)]
        merged = unary_union(members)
        area = sum(m.area for m in members if m.geom_type in ("Polygon", "MultiPolygon"))
        pts = [label_point(merged)]
        # Long places (rivers, long channels): extra labels from other large pieces, spaced >= ~4 km apart.
        # Small fragments (under a quarter of the largest piece, e.g. a bay's sliver at a cell edge) never get their own label.
        polys = [m for m in members if m.geom_type in ("Polygon", "MultiPolygon")]
        if len(polys) > 1:
            big = max(p.area for p in polys)
            for m in sorted(polys, key=lambda p: -p.area):
                if m.area < 0.25 * big:
                    continue
                q = label_point(m)
                if all(((q.x - k.x) * 0.76) ** 2 + (q.y - k.y) ** 2 > 0.036 ** 2 for k in pts):
                    pts.append(q)
        rank = 0 if area > 2e-5 else 1 if area > 2e-6 else 2
        for pt in pts:
            feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [round(pt.x, 6), round(pt.y, 6)]},
                          "properties": {"kind": kind, "name": name, "rank": rank}})
json.dump({"type": "FeatureCollection", "features": feats}, open(out, "w"), separators=(",", ":"))
print(n_in, "named features,", len(feats), "labels (one per place)")
