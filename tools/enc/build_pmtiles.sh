#!/bin/bash
# Build the MWT NOAA ENC vector tile file (chart v8): IHO S-52 Display Base and Standard Display plus paddler promotions, from merged GeoJSON layers. Minzooms here are hints only; tippecanoe ignores them, so the page style sets them.
# Usage: build_pmtiles.sh <geojson dir> <output.pmtiles>
set -e
G="$1"; OUT="$2"
L() { echo "-L{\"file\":\"$G/$1.geojson\",\"layer\":\"$2\"${3:+,\"minzoom\":$3}}"; }
tippecanoe -q -o "$OUT" -Z9 -z16 --force --no-tile-size-limit --simplification=4 \
  --detect-shared-borders -r1 \
  -n "MWT NOAA ENC NY Harbor" -A "NOAA ENC (public domain). Not for navigation." \
  "$(L LNDARE land)" "$(L DEPARE depth_area)" "$(L DRGARE dredged)" "$(L UNSARE unsurveyed)" \
  "$(L HULKES hulk 12)" "$(L FLODOC floating_dock 12)" \
  "$(L DEPCNT contour 11)" "$(L COALNE coast)" "$(L SLCONS shoreline_construction 11)" \
  "$(L PONTON pontoon 12)" "$(L BRIDGE bridge)" "$(L FAIRWY fairway 11)" \
  "$(L RESARE_MWT restricted 12)" "$(L ACHARE anchorage 13)" \
  "$(L SOUNDG sounding 14)" "$(L OBSTRN obstruction 14)" "$(L WRECKS wreck 13)" "$(L UWTROC rock 14)" \
  "$(L BOYLAT buoy 12)" "$(L BOYSPP buoy 12)" "$(L BCNLAT beacon 12)" "$(L BCNSPP beacon 12)" \
  "$(L WEDKLP kelp 12)" "$(L WATTUR rips 11)" "$(L LNDMRK landmark 14)" "$(L MORFAC mooring 15)" "$(L LIGHTS light 13)" "$(L CBLOHD overhead_cable 12)" "$(L PIPOHD overhead_pipe 12)" "$(L PYLONS pylon 13)" "$(L PILPNT pile 15)" "$(L CTNARE caution 13)" "$(L FOGSIG fog 15)" "$(L DAYMAR daymark 13)" "$(L BOYSAW buoy 12)" "$(L NAVLNE navline 13)" "$(L RECTRC rectrack 13)" "$(L PRCARE precaution 12)" "$(L DMPGRD dumping 13)" "$(L BERTHS berth 15)" "$(L LABELS label 11)" 2>&1 | grep -v "ignoring dimensions" || true
ls -la "$OUT"
