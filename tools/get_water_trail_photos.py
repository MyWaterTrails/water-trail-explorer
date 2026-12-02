#!/usr/bin/env python3
"""Download every photo from the 2023 NYC Water Trail KML into one zip.

Usage (Python 3, no extra installs):
    python3 get_water_trail_photos.py 2023_NYC_Water_Trail_Map.kml

Creates water_trail_photos.zip next to the KML. Photos are named
<site-id>/<n>.jpg so they match the ids in nyc_water_trail_sites.json.
"""
import io, json, re, sys, time, urllib.request, zipfile
import xml.etree.ElementTree as ET
from pathlib import Path

SIZE = "1200"  # long edge in pixels; lower (e.g. 800) for smaller files
K = "{http://www.opengis.net/kml/2.2}"
GX = "{http://www.google.com/kml/ext/2.2}"

def slug(name):
    return re.sub(r"[^a-z0-9]+", "-", name.strip().lower()).strip("-")

def main(kml):
    root = ET.parse(kml).getroot()
    doc_id = root.find(K + "Document").get("id") or "*"
    # Ways to fill the "*" placeholder; the first one that works is reused.
    fills = ["*", doc_id, "%2A"]
    out = Path(kml).with_name("water_trail_photos.zip")
    manifest, ok, failed = {}, 0, []
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        for pm in root.iter(K + "Placemark"):
            sid = slug(pm.find(K + "name").text)
            urls = [u.text.strip().replace("{size}", SIZE) for u in pm.iter(GX + "imageUrl")]
            for i, url in enumerate(urls, 1):
                path = f"{sid}/{i}.jpg"
                data, err = None, None
                for f in list(fills):
                    try:
                        req = urllib.request.Request(url.replace("/*/", f"/{f}/"), headers={"User-Agent": "Mozilla/5.0"})
                        data = urllib.request.urlopen(req, timeout=30).read()
                        fills.remove(f); fills.insert(0, f)  # remember what worked
                        break
                    except Exception as e:
                        err = e
                try:
                    if data is None:
                        raise err
                    z.writestr(path, data)
                    manifest.setdefault(sid, []).append(path)
                    ok += 1
                    print(f"ok   {path} ({len(data)//1024} KB)")
                except Exception as e:
                    failed.append(path)
                    print(f"FAIL {path}: {e}")
                time.sleep(0.2)
        z.writestr("manifest.json", json.dumps(manifest, indent=1))
    print(f"\nDone: {ok} photos saved, {len(failed)} failed -> {out}")

if __name__ == "__main__":
    if len(sys.argv) < 2:
        sys.exit("Usage: python3 get_water_trail_photos.py <path-to-kml>")
    main(sys.argv[1])
