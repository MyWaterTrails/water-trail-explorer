# Water Trail Explorer

A mobile-first web app for New York area paddlers to explore launch sites, landings and harbor points of interest. It is a parallel prototype to My Water Trails, used to test ideas for the Explore screen.

**Status:** prototype for testing with paddlers. Not for navigation.

## What it does

- **Map** of New York Harbor with all 83 NYC Water Trail sites (55 launches, 28 landings). Pinch, drag and zoom; nearby pins group into numbered circles.
- **Site details** in a draggable bottom sheet: quick facts (access, tide limits, permit, street access, parking, restrooms), directions, nearby sites, photo placeholders.
- **Filters** by site type, access type and waterway, plus search.
- **Map layers** you can switch on and off: boathouses, ferry and tour boat terminals, cruise ships, seaplanes, security zones, eddies and standing waves, tide choke points, low bridges, pile fields, fishing piers and rain advisory areas.
- **Sites, Saved and Safety** tabs. Saved sites and layer choices stay on the device.
- Accessible: Atkinson Hyperlegible type, 44px touch targets, keyboard navigation between pins, screen reader labels, light and dark themes.

## Project layout

```
index.html                  Built app (what GitHub Pages serves)
src/app.html                App source; data is injected at __DATA__
data/app-data.json          Basemap shapes + enriched sites, injected into the page
data/nyc_water_trail_sites.json   Clean site data, reusable in My Water Trails
data/raw_sites.json         Sites parsed straight from the KML
data/source/                Original 2023 NYC Water Trail KML
tools/parse_kml.py          KML -> data/raw_sites.json
tools/build_data.py         Adds waterway, borough, access and notes; builds the basemap
tools/build_page.py         src/app.html + data -> index.html
tools/get_water_trail_photos.py   Attempts to download the KML photos (currently blocked by Google)
tests/smoke_test.py         Playwright check of the main flows
```

## Build

From the repo root:

```
python3 tools/parse_kml.py data/source/2023_NYC_Water_Trail_Map.kml data/raw_sites.json
pip install shapely
python3 tools/build_data.py
python3 tools/build_page.py
```

Only `build_page.py` is needed after editing `src/app.html`.

## Test

```
pip install playwright && playwright install chromium
python3 tests/smoke_test.py
```

## Data sources and credits

- **Sites:** 2023 NYC Water Trail Map (Google Earth KML), NYC Department of Parks and Recreation Water Trail.
- **Map layers:** New York Harbor Kayakers Guide 2026 (copy-left). Positions were placed from the guide's descriptions and are approximate. The guide is a work in progress and not for navigation.
- **Shoreline:** NYC borough boundaries (water-clipped) and US county outlines, simplified.
- Access types and "Things to know" notes are generated from site descriptions and need review.

## Disclaimer

Unofficial prototype, not a NYC Parks product. Conditions change; confirm with the site manager before you paddle.
