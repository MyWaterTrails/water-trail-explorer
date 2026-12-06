# Water Trail Explorer

A mobile-first web app for New York area paddlers to explore launch sites, landings and harbor points of interest. It is a parallel prototype to My Water Trails, used to test ideas for the Explore screen.

**Status:** prototype for testing with paddlers. Not for navigation.

## What it does

- **Map** of New York Harbor with all 83 NYC Water Trail sites (55 launches, 28 landings). Pinch, drag and zoom; nearby pins group into numbered circles.
- **Base maps:** Water (a quiet gray map where water and shoreline lead and streets stay faint), Satellite, or a Simple offline drawing with no streets. If map tiles can't load, the app falls back to Simple.
- **Tidal current arrows** at NOAA current stations, pointing where the water flows, sized and colored by speed. Tap one for upcoming slack and peak times and a 24-hour current curve (flood above the line, ebb below, dots at slack). Tap the curve to move the map arrows to that time. A timeline scrubber moves the arrows through the next 24 hours: drag anywhere on it, or press play. It shows flood and ebb for the station nearest the map center, slack dots and night shading.
- **Wind against current warnings.** When wind of 10 kt or more blows against a current of about 1 kt or more, the water gets steep and choppy. Flagged arrows get an amber halo (red when wind is 15 kt or more against 1.5 kt or more), the scrubber marks those hours, and each station sheet lists the times. Wind comes from the NWS hourly forecast and the Battery wind sensor, so local wind can differ.
- **Explore = Area + Time.** The bottom sheet always holds environmental context. It starts collapsed on the planning anchor (Pier 4 Beach by default). Tapping a primary current arrow raises a collapsed sheet to the station view, or swaps the content in place if the sheet is already open, without zooming the map. The map pans only when the selected arrow would be hidden.
- **Primary and supporting arrows.** Primary arrows are NOAA stations: arrow plus speed in one tap target, decluttered by zoom (selected first, then measured stations, then stronger flow). Supporting arrows are small, unlabelled and not tappable. They come from NOAA's NYOFS model and appear only where the model agrees with the station within 35 degrees. Each station sheet shows this model check. Harmonic stations use their shallowest depth bin.
- **Planning anchor.** A launch or a sample route stays anchored while you inspect other areas. Return to the anchor keeps the selected time and layers. Three return controls can be compared under Layers, Prototype tests: on the anchor label, a floating button, or inside the sheet. GPS (show my location), Return to now (the scrubber) and Return to route are separate controls.
- **Place cards.** Place markers open a dismissible card over the map with an X, not another sheet: launches, landings, ferry terminals, Rest Afloat (test placeholders, off by default), boathouses, physical hazards and security zones. The sheet underneath keeps its context. View conditions here points the sheet at that place until you return. Launch cards add Plan from here. Cards can sit in free map space or on the marker (Prototype tests).
- **Conditions for a launch or place:** nearest NOAA current station with its distance and a warning when it may not represent the spot, other stations to compare, the NYOFS model value when the grid resolves the spot, tide, wind and water temperature, all at the scrubber time.
- **Harbor conditions panel:** tide at the Battery (rising or falling, next high and low), currents at six key spots, wind measured at the Battery, water temperature with a cold-water note, the next hours and daylight.
- **Live harbor weather** from the National Weather Service: temperature, wind and gusts in knots, active alerts such as small craft advisories, the next hours, and sunrise and sunset. Hidden if the service can't be reached.
- **Site details** in a dialog from the place card: quick facts (access, tide limits, permit, street access, parking, restrooms), directions, nearby sites, photo placeholders.
- **Filters** by site type, access type and waterway, plus search.
- **Map layers in four categories:** Environmental conditions (tidal currents), Places & access (Water Trail sites, boathouses, Rest Afloat), Marine navigation (ferry, tour and cruise terminals, seaplanes) and Hazards & restrictions (security zones, eddies, choke points, low bridges, pile fields, fishing piers, rain advisory areas). Lower-priority layers appear only as you zoom in.
- **Wind widget** in the upper right: speed, direction and gusts. Water temperature stays in the sheet.
- **Sites, Saved and Safety** tabs. Saved sites and layer choices stay on the device.
- Accessible: Atkinson Hyperlegible type, 44px touch targets, keyboard navigation between pins, screen reader labels, light and dark themes.

## Project layout

```
index.html                  Built app (what GitHub Pages serves)
src/app.html                App source; data is injected at __DATA__
data/app-data.json          Basemap shapes + enriched sites, injected into the page
data/nyc_water_trail_sites.json   Clean site data, reusable in My Water Trails
data/raw_sites.json         Sites parsed straight from the KML
data/source/                Original Water Trail KML
tools/parse_kml.py          KML -> data/raw_sites.json
tools/build_data.py         Adds waterway, borough, access and notes; builds the basemap
tools/build_page.py         src/app.html + data -> index.html
tools/get_water_trail_photos.py   Attempts to download the KML photos
tests/smoke_test.py         Playwright check of the main flows
tests/map_weather_test.py   Map tiles and weather, with the network mocked (run make_weather_fixtures.py first)
tests/conditions_test.py    Current arrows and the conditions panel, with NOAA mocked
tests/explore_test.py       The Explore model: sheet behavior, anchor and returns, place cards, layers, supporting arrows
tools/model/nyofs_extract.py  NYOFS surface currents (S-111) -> compact JSON
tools/probe/probe.py        Data feasibility probe (stations, model coverage, CORS)
.github/workflows/          model-data.yml publishes the model JSON to the model-data branch every 6 hours; data-probe.yml is manual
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
python3 tests/make_weather_fixtures.py && python3 tests/map_weather_test.py up
```

## Data sources and credits

- **Sites:** NY Water Trail Map, NYC Dept of Parks and Recreation Water Trail.
- **Map layers:** New York Harbor Kayakers Guide 2025 (not for navigation). Positions were placed from the guide's descriptions and are approximate.
- **Shoreline (Simple map):** NYC borough boundaries (water-clipped) and US county outlines, simplified.
- **Map tiles:** Esri World Light and Dark Gray Canvas (Water); Esri World Imagery (Satellite). All need no key and allow light use with attribution; a real launch should move to a paid or self-hosted tile provider.
- **Tides, currents, harbor wind and water temperature:** NOAA Tides and Currents API (api.tidesandcurrents.noaa.gov), public domain, no key. Current speed between NOAA's predicted slack and peak times is estimated with a smooth curve. Predictions, not for navigation.
- **Weather:** National Weather Service API (api.weather.gov). Wind is observed at LaGuardia Airport, with JFK and Newark as backups, so open-water wind can be stronger.
- Access types and "Things to know" notes are generated from site descriptions and need review.

## Disclaimer

Unofficial prototype, Conditions change; confirm with the site manager before you paddle.
