"""Data feasibility probe for spatial currents around NYC Harbor and Fire Island Inlet.

Runs in GitHub Actions (the dev sandbox cannot reach NOAA hosts). Writes probe/report.json
and probe/report.md. Nothing here is used by the app at runtime.
"""
import json, os, sys, datetime as dt, urllib.request, urllib.error, re, math, traceback

OUT = "probe"
os.makedirs(OUT, exist_ok=True)
R = {"ran_at": dt.datetime.utcnow().isoformat() + "Z", "checks": {}}

# Points we care about: harbor launches and constrictions, plus Fire Island Inlet area
PTS = {
    "Pier 4, Brooklyn Bridge Park": (40.6985, -73.9998),
    "East River at Brooklyn Bridge": (40.7060, -73.9970),
    "Hell Gate": (40.7785, -73.9370),
    "The Battery": (40.7005, -74.0175),
    "Hudson River, midtown": (40.7600, -74.0060),
    "The Narrows": (40.6070, -74.0430),
    "Kill Van Kull": (40.6450, -74.0900),
    "Arthur Kill, mid": (40.5600, -74.2400),
    "Harlem River, mid": (40.8300, -73.9350),
    "Jamaica Bay, Rockaway Inlet": (40.5700, -73.9300),
    "Fire Island Inlet, Democrat Point": (40.6290, -73.2990),
    "Fire Island Inlet, channel off Oak Beach": (40.6380, -73.2900),
    "Great South Bay, off Bay Shore": (40.6900, -73.2400),
    "Ocean off Robert Moses beach": (40.6150, -73.2700),
}


def get(url, binary=False, headers=None, timeout=60):
    req = urllib.request.Request(url, headers=headers or {"User-Agent": "mwt-probe"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        data = r.read()
        return (data if binary else data.decode("utf-8", "replace")), dict(r.headers)


def check(name):
    def deco(fn):
        try:
            R["checks"][name] = {"ok": True, **(fn() or {})}
        except Exception as e:  # keep going, record the failure
            R["checks"][name] = {"ok": False, "error": f"{type(e).__name__}: {e}", "trace": traceback.format_exc()[-1500:]}
        return fn
    return deco


def hav_nm(a, b):
    la1, lo1, la2, lo2 = map(math.radians, (a[0], a[1], b[0], b[1]))
    h = math.sin((la2 - la1) / 2) ** 2 + math.cos(la1) * math.cos(la2) * math.sin((lo2 - lo1) / 2) ** 2
    return 2 * 3440.065 * math.asin(math.sqrt(h))


# 1. CORS on the data hosts the browser would hit directly
@check("cors")
def _():
    out = {}
    for name, url in {
        "s111_bucket": "https://noaa-s111-pds.s3.amazonaws.com/ed1.0.1/model_forecast_guidance/nyofs/catalog.xml",
        "ofs_bucket": "https://noaa-nos-ofs-pds.s3.amazonaws.com/?list-type=2&prefix=nyofs/&max-keys=1",
        "coops_api": "https://api.tidesandcurrents.noaa.gov/api/prod/datagetter?product=currents_predictions&station=NYH1927&date=today&units=english&time_zone=gmt&format=json&interval=MAX_SLACK",
    }.items():
        try:
            _, h = get(url, headers={"User-Agent": "mwt-probe", "Origin": "https://mywatertrails.github.io"})
            out[name] = {k: v for k, v in h.items() if k.lower().startswith("access-control")} or "no CORS headers"
        except Exception as e:
            out[name] = f"error {e}"
    return out


# 2. Current prediction stations: harbor and Fire Island Inlet
@check("current_stations")
def _():
    txt, _ = get("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=currentpredictions")
    st = json.loads(txt)["stations"]
    near = {}
    for label, p in PTS.items():
        d = sorted(((hav_nm(p, (s["lat"], s["lng"])), s) for s in st), key=lambda x: x[0])[:3]
        near[label] = [{"id": s["id"], "name": s["name"], "nm": round(n, 2), "type": s.get("type"), "bin": s.get("currbin"), "depth": s.get("depth")} for n, s in d]
    fi = [{"id": s["id"], "name": s["name"], "lat": s["lat"], "lng": s["lng"], "type": s.get("type"), "depth": s.get("depth")}
          for s in st if 40.58 < s["lat"] < 40.72 and -73.45 < s["lng"] < -73.10]
    harbor = [s for s in st if 40.48 < s["lat"] < 40.92 and -74.30 < s["lng"] < -73.70]
    types = {}
    for s in harbor:
        types[s.get("type") or "?"] = types.get(s.get("type") or "?", 0) + 1
    return {"nearest": near, "fire_island_area": fi, "harbor_count": len(harbor), "harbor_types": types}


# 3. Tide stations near Fire Island Inlet (Democrat Point is a tide station, not a current station)
@check("tide_stations_fire_island")
def _():
    txt, _ = get("https://api.tidesandcurrents.noaa.gov/mdapi/prod/webapi/stations.json?type=tidepredictions")
    st = json.loads(txt)["stations"]
    return {"stations": [{"id": s["id"], "name": s["name"], "lat": s["lat"], "lng": s["lng"], "type": s.get("type")}
                         for s in st if 40.58 < s["lat"] < 40.72 and -73.45 < s["lng"] < -73.10]}


def s3_list(bucket, prefix, max_keys=1000):
    txt, _ = get(f"https://{bucket}.s3.amazonaws.com/?list-type=2&prefix={prefix}&max-keys={max_keys}")
    keys = re.findall(r"<Key>([^<]+)</Key>", txt)
    sizes = [int(x) for x in re.findall(r"<Size>(\d+)</Size>", txt)]
    return list(zip(keys, sizes))


def latest_s111(model):
    today = dt.datetime.utcnow()
    for back in range(0, 4):
        d = today - dt.timedelta(days=back)
        pre = f"ed1.0.1/model_forecast_guidance/{model}/{d:%Y/%m/%d}/"
        ks = s3_list("noaa-s111-pds", pre)
        if ks:
            return ks
    return []


# 4. NYOFS S-111 (regular grid surface currents): what exists and how big
@check("s111_nyofs_listing")
def _():
    ks = latest_s111("nyofs")
    regional = [k for k in ks if "/dcf3/" in k[0] or "regional" in k[0]]
    tiles = [k for k in ks if "/dcf2/" in k[0]]
    return {"n_files": len(ks), "regional_sample": regional[:4], "n_tiles": len(tiles), "tiles_sample": tiles[:6]}


def inspect_s111(path):
    import h5py, numpy as np
    info = {}
    with h5py.File(path, "r") as f:
        info["root_attrs"] = {k: (v.decode() if isinstance(v, bytes) else (v.tolist() if hasattr(v, "tolist") else v)) for k, v in f.attrs.items()}
        sc = f["SurfaceCurrent"]
        info["sc_attrs"] = {k: (v.decode() if isinstance(v, bytes) else (v.tolist() if hasattr(v, "tolist") else v)) for k, v in sc.attrs.items()}
        inst = sc["SurfaceCurrent.01"]
        ia = {k: (v.decode() if isinstance(v, bytes) else (v.tolist() if hasattr(v, "tolist") else v)) for k, v in inst.attrs.items()}
        info["instance_attrs"] = ia
        groups = sorted([g for g in inst.keys() if g.startswith("Group_")])
        info["n_groups"] = len(groups)
        g = inst[groups[0]]
        vals = g["values"][()]
        info["values_dtype"] = str(vals.dtype)
        info["values_shape"] = list(vals.shape)
        spd = vals["surfaceCurrentSpeed"].astype(float)
        valid = spd > -9000
        info["valid_cells"] = int(valid.sum())
        info["total_cells"] = int(spd.size)
        # grid geometry
        ox, oy = ia.get("gridOriginLongitude"), ia.get("gridOriginLatitude")
        dx, dy = ia.get("gridSpacingLongitudinal"), ia.get("gridSpacingLatitudinal")
        nx, ny = ia.get("numPointsLongitudinal"), ia.get("numPointsLatitudinal")
        info["grid"] = {"ox": ox, "oy": oy, "dx": dx, "dy": dy, "nx": nx, "ny": ny,
                        "dx_m": round(dx * 111320 * math.cos(math.radians(oy)), 1) if dx else None, "dy_m": round(dy * 110540, 1) if dy else None}
        samples = {}
        for label, (la, lo) in PTS.items():
            if None in (ox, oy, dx, dy):
                break
            i, j = round((la - oy) / dy), round((lo - ox) / dx)
            if 0 <= i < spd.shape[0] and 0 <= j < spd.shape[1]:
                win = spd[max(0, i - 1):i + 2, max(0, j - 1):j + 2]
                samples[label] = {"cell": [i, j], "speed_kt": None if spd[i, j] < -9000 else round(float(spd[i, j]), 2),
                                  "dir": None if spd[i, j] < -9000 else round(float(vals["surfaceCurrentDirection"][i, j]), 1),
                                  "valid_neighbors": int((win > -9000).sum())}
            else:
                samples[label] = "outside grid"
        info["samples"] = samples
        info["group_times"] = [inst[gn].attrs.get("timePoint").decode() if isinstance(inst[gn].attrs.get("timePoint"), bytes) else str(inst[gn].attrs.get("timePoint")) for gn in groups[:3]] + ["..."]
    return info


@check("s111_nyofs_inspect")
def _():
    ks = latest_s111("nyofs")
    h5 = [k for k in ks if k[0].endswith(".h5")]
    regional = [k for k in h5 if "dcf3" in k[0] or "regional" in k[0]] or h5
    if not regional:
        return {"note": "no h5 files"}
    key, size = sorted(regional)[-1]
    data, _ = get("https://noaa-s111-pds.s3.amazonaws.com/" + key, binary=True, timeout=300)
    open(f"{OUT}/nyofs.h5", "wb").write(data)
    return {"file": key, "mb": round(size / 1e6, 1), **inspect_s111(f"{OUT}/nyofs.h5")}


# 5. Raw OFS NetCDF in the NODD bucket (NYOFS): file sizes, field vs 2ds
@check("ofs_netcdf_listing")
def _():
    today = dt.datetime.utcnow()
    for back in range(0, 3):
        d = today - dt.timedelta(days=back)
        ks = s3_list("noaa-nos-ofs-pds", f"nyofs/netcdf/{d:%Y/%m/%d}/")
        if ks:
            fields = [k for k in ks if ".fields." in k[0]]
            return {"day": f"{d:%Y-%m-%d}", "n_files": len(ks), "fields_sample": fields[:3], "kinds": sorted({k[0].split('.')[2] for k in ks if k[0].count('.') > 3})}
    return {"note": "no files found in last 3 days"}


# 6. NECOFS parallel output on NOMADS (successor to NYOFS)
@check("necofs_nomads")
def _():
    out = {}
    for url in ["https://nomads.ncep.noaa.gov/pub/data/nccf/com/nosofs/para/", "https://nomads.ncep.noaa.gov/pub/data/nccf/com/nosofs/v3.7/", "https://nomads.ncep.noaa.gov/pub/data/nccf/com/nosofs/prod/"]:
        try:
            txt, _ = get(url)
            out[url] = re.findall(r'href="([^"]+)"', txt)[:40]
        except Exception as e:
            out[url] = f"error {e}"
    return out


@check("s111_models_available")
def _():
    txt, _ = get("https://noaa-s111-pds.s3.amazonaws.com/?list-type=2&prefix=ed1.0.1/model_forecast_guidance/&delimiter=/")
    return {"models": re.findall(r"<Prefix>ed1\.0\.1/model_forecast_guidance/([^<]+)/</Prefix>", txt)}


# RTOFS east S-111 coverage at Fire Island (coarse global model)
@check("s111_rtofs_east_listing")
def _():
    ks = latest_s111("rtofs_east")
    return {"n_files": len(ks), "sample": ks[:4]}


json.dump(R, open(f"{OUT}/report.json", "w"), indent=1, default=str)
lines = ["# Data probe report", "", f"Ran {R['ran_at']}", ""]
for k, v in R["checks"].items():
    lines += [f"## {k}", "", "```", json.dumps(v, indent=1, default=str)[:6000], "```", ""]
open(f"{OUT}/report.md", "w").write("\n".join(lines))
print("\n".join(lines)[:20000])
