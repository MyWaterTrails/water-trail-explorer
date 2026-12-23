import glob, json, os, subprocess, sys
src, out = sys.argv[1], sys.argv[2]
parts = os.path.join(out, os.environ.get("MWT_PARTS", "parts"))
os.makedirs(parts, exist_ok=True)
env = dict(os.environ, OGR_S57_OPTIONS="SPLIT_MULTIPOINT=ON,ADD_SOUNDG_DEPTH=ON,RETURN_PRIMITIVES=OFF,LNAM_REFS=ON")
FIELDS = {
    "SOUNDG": "DEPTH", "DEPARE": "DRVAL1,DRVAL2", "DEPCNT": "VALDCO", "DRGARE": "DRVAL1",
    "LIGHTS": "COLOUR,LITCHR,SIGPER,SIGGRP,OBJNAM", "LNDARE": "OBJNAM", "COALNE": "OBJNAM",
    "BRIDGE": "OBJNAM,VERCLR", "FAIRWY": "OBJNAM", "RESARE": "OBJNAM,CATREA,INFORM,DATSTA,DATEND",
    "ACHARE": "OBJNAM", "CBLARE": "OBJNAM", "PONTON": "OBJNAM",
    "SLCONS": "OBJNAM", "OBSTRN": "VALSOU", "WRECKS": "VALSOU,CATWRK", "UWTROC": "VALSOU",
    "BOYLAT": "OBJNAM,COLOUR,CATLAM,BOYSHP", "BOYSPP": "OBJNAM,COLOUR,BOYSHP",
    "BCNLAT": "OBJNAM,COLOUR,CATLAM", "BCNSPP": "OBJNAM,COLOUR",
    "UNSARE": "OBJNAM", "HULKES": "OBJNAM", "FLODOC": "OBJNAM",
    "SEAARE": "OBJNAM", "LNDRGN": "OBJNAM", "WEDKLP": "CATWED",
    "WATTUR": "CATWAT,OBJNAM", "CBLOHD": "VERCLR,VERCSA,OBJNAM", "BERTHS": "OBJNAM", "PYLONS": "OBJNAM", "PIPOHD": "VERCLR", "PILPNT": "OBJNAM", "CTNARE": "INFORM,OBJNAM", "FOGSIG": "CATFOG,OBJNAM", "DAYMAR": "COLOUR,OBJNAM", "NAVLNE": "ORIENT", "RECTRC": "ORIENT", "PRCARE": "OBJNAM", "DMPGRD": "OBJNAM", "BOYSAW": "OBJNAM,COLOUR", "LNDMRK": "OBJNAM,CATLMK,FUNCTN", "MORFAC": "CATMOR,OBJNAM",
}
cells = sorted(glob.glob(os.path.join(src, "US5*.000")))
only = set(sys.argv[3].split(',')) if len(sys.argv) > 3 else None
for layer, fields in FIELDS.items():
    if only and layer not in only:
        continue
    feats = []
    for f in cells:
        cell = os.path.basename(f)[:-4]
        dst = os.path.join(parts, f"{layer}_{cell}.geojson")
        if not os.path.exists(dst):
            subprocess.run(["ogr2ogr", "-q", "-f", "GeoJSON", "-skipfailures", "-select", fields,
                            dst, f, layer], env=env, capture_output=True)
        if os.path.exists(dst):
            try:
                for ft in json.load(open(dst)).get("features", []):
                    if ft.get("geometry"):
                        ft["properties"]["cell"] = cell
                        feats.append(ft)
            except Exception:
                pass
    json.dump({"type": "FeatureCollection", "features": feats},
              open(os.path.join(out, layer + ".geojson"), "w"), separators=(",", ":"))
    print(layer, len(feats), flush=True)
