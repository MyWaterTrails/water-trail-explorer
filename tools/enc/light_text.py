"""Add a short light description ('txt', e.g. 'Fl(2) G 4s') to NOAA LIGHTS features, from IHO S-57 codes.
LITCHR (light character), SIGGRP (group), COLOUR (colours), SIGPER (period in seconds)."""
import json, os, sys
CHR = {1: "F", 2: "Fl", 3: "LFl", 4: "Q", 5: "VQ", 6: "UQ", 7: "Iso", 8: "Oc", 9: "IQ", 10: "IVQ", 11: "IUQ",
       12: "Mo", 13: "FFl", 14: "Fl+LFl", 15: "OcFl", 16: "FLFl", 17: "Al.Oc", 18: "Al.LFl", 19: "Al.Fl",
       20: "Al.Gr", 25: "Q+LFl", 26: "VQ+LFl", 27: "UQ+LFl", 28: "Al", 29: "Al.FFl"}
COL = {1: "W", 2: "B", 3: "R", 4: "G", 5: "Bu", 6: "Y", 7: "Gy", 8: "Br", 9: "Am", 10: "Vi", 11: "Or"}
def first_int(v):
    if isinstance(v, list): v = v[0] if v else None
    try: return int(v)
    except (TypeError, ValueError): return None
p = os.path.join(sys.argv[1], "LIGHTS.geojson")
fc = json.load(open(p)); n = 0
for f in fc["features"]:
    pr = f["properties"]
    c = CHR.get(first_int(pr.get("LITCHR")))
    if not c: continue
    grp = (pr.get("SIGGRP") or "").strip()
    grp = grp if grp and grp not in ("()", "(1)") else ""
    cols = pr.get("COLOUR") or []
    if not isinstance(cols, list): cols = [cols]
    col = "".join(COL.get(first_int(x), "") for x in cols)
    per = pr.get("SIGPER")
    per = (f"{per:g}s" if isinstance(per, (int, float)) and per > 0 else "")
    pr["txt"] = " ".join(x for x in (c + grp, col, per) if x); n += 1
json.dump(fc, open(p, "w"), separators=(",", ":"))
print(n, "of", len(fc["features"]), "lights described; e.g.", [f["properties"].get("txt") for f in fc["features"][:6]])
