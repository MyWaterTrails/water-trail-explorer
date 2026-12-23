"""Add a short 'num' (the buoy or beacon number, e.g. 32, 20A) from NOAA's OBJNAM to buoy and beacon layers."""
import json, os, re, sys
d = sys.argv[1]
for layer in ("BOYLAT", "BOYSPP", "BCNLAT", "BCNSPP"):
    p = os.path.join(d, layer + ".geojson")
    if not os.path.exists(p): continue
    fc = json.load(open(p)); n = 0
    for f in fc["features"]:
        m = re.search(r'\b(?:Buoy|Beacon|Light|Daybeacon)\s+"?([0-9]+[A-Z]?|[A-Z]{1,2})"?\s*$', f["properties"].get("OBJNAM") or "")
        if m: f["properties"]["num"] = m.group(1); n += 1
    json.dump(fc, open(p, "w"), separators=(",", ":")); print(layer, n, "of", len(fc["features"]), "numbered")
