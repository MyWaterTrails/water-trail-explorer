# Data pipeline tools

Scripts that build the data layers My Water Trails uses outside the app itself. They need no keys or accounts. Output files are hosted on Cloudflare R2, not in this repository.

## Nautical chart (tools/enc)

Builds the vector chart file (PMTiles) from NOAA Electronic Navigational Charts (S-57). Used by the map source comparison page (branch prototype/basemap-compare), chart v8.

Needs: GDAL (ogr2ogr), Python 3 with shapely, tippecanoe (felt/tippecanoe).

1. Download the NOAA ENC cells for the area from https://charts.noaa.gov/ENCs/ENCs.shtml and unzip them. The NYC chart uses the 45 harbor-scale cells (names starting US5NY); approach cells (US4) are not used.
2. `python3 convert.py <folder with the .000 cells> <work folder>`: one GeoJSON file per S-57 layer, merged across cells. Depths stay in metres.
3. `python3 labels.py <work folder> <work folder>/LABELS.geojson`: one label point per named place (water areas, channels, land regions, bridges, structures).
4. `python3 buoy_numbers.py <work folder>` and `python3 light_text.py <work folder>`: buoy numbers and light descriptions (for example "Fl R 5s").
5. `python3 zones.py <work folder>`: restricted areas classified by NOAA's own notes; temporary, sewage and ship-only rules left out.
6. `bash build_pmtiles.sh <work folder> mwt-enc-nyc-vN.pmtiles`: the chart file. Upload it to the mwt-tiles bucket on R2.
7. Optional: `python3 osm_water_names.py ...` lists street map water names NOAA does not name (for example Gowanus Canal). Review the list by hand, then update OSM_WATER_NAMES in compare.html.

The chart's content rules (what is kept, left out and why) are in "MWT Nautical Chart Framework (Proposal)" in the project's Research folder.

## Tidal model (tools/ec2015)

Cuts a region out of the EC2015 tidal database (ADCIRC, https://adcirc.org/products/adcirc-tidal-databases/) and checks it against NOAA.

Needs: Python 3 with numpy and matplotlib.

1. Download and unpack the EC2015 database (mesh, elevation harmonics fort.53, velocity harmonics fort.54; about 2.6 GB).
2. `python3 -I cut_region.py <database folder> ec2015_nyregion.npz -74.40 -71.80 40.05 41.40`: the region agreed in Decision Register MWT-044 (190,406 mesh nodes, about 157 MB).
3. `python3 resolution.py ec2015_nyregion.npz`: how fine the mesh is at key places.
4. `python3 check_tides.py ec2015_nyregion.npz` and `python3 check_currents.py ec2015_nyregion.npz`: comparisons with NOAA harmonic constants. They expect NOAA's station metadata and harmonic constants in a `noaa/` folder, downloaded from https://api.tidesandcurrents.noaa.gov/mdapi/prod/ (files `s_<id>.json`, `h_<id>.json` for tide stations, `c_<id>.json` for current stations).

Results are in "MWT EC2015 Regional Extract, Validation" in the project's Research folder. The model is astronomical tide only (no wind or river flow), depth-averaged, and its timing can differ from NOAA's station predictions by 15 to 25 minutes in places, so NOAA stations stay the reference for timing.
