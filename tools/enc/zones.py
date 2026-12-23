"""Classify NOAA restricted areas by NOAA's own notes (INFORM) into 'zone' kinds, and drop those the notes show are
temporary event rules, vessel-sewage zones, or ship-only rules. Writes RESARE_MWT.geojson and prints a summary."""
import collections, json, os, re, sys
d = sys.argv[1]
fc = json.load(open(os.path.join(d, "RESARE.geojson")))
keep, why = [], collections.Counter()
for f in fc["features"]:
    p = f["properties"]; t = re.sub(r"\s+", " ", (p.get("INFORM") or "")).lower(); name = (p.get("OBJNAM") or "").lower()
    if "165.t" in t or "special local regulation" in t or "sail 4th" in name: why["temporary event rule"] += 1; continue
    if "40 cfr 140" in t: why["no-discharge zone (vessel sewage)"] += 1; continue
    if "50 cfr 224" in t or "right whale" in name: why["ship-only rule (vessels 65 ft and over)"] += 1; continue
    if "captain of the port zone" in name and "security" not in t: why["administrative boundary"] += 1; continue
    if "security zone" in t: kind = "security"
    elif "regulated navigation area" in t: kind = "regulated"
    elif "334." in t or "naval" in t: kind = "naval"
    elif "safety zone" in t: kind = "safety"
    else: kind = "other"
    p["zone"] = kind; keep.append(f); why["kept: " + kind] += 1
json.dump({"type": "FeatureCollection", "features": keep}, open(os.path.join(d, "RESARE_MWT.geojson"), "w"), separators=(",", ":"))
for k, v in sorted(why.items()): print(f"{v:4}  {k}")
