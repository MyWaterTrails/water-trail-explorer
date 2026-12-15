# My Water Trails · Explore (testing prototype)

Fresh build of the Explore experience for paddler testing (NYC Harbor). Started from the v13 navigation study and built on
the NOAA, NWS and harbor-model data handling proven in Water Trail Explorer. Not for navigation.

- `src/` source (plain JavaScript modules), `src/data/` data adapters, `src/ui/` interface.
- `index.html` the built, self-contained page. Rebuild with `node tools/build.mjs` (needs `esbuild`).
- `tests/` browser tests with local fixture data (Playwright, Python): `python3 tests/explore_test.py`.
- Notes and decisions: `docs/explore-v14.md`.

Live sources: NOAA CO-OPS (currents, tides, water temperature), NOAA harbor model NYOFS (model-data branch of this repo),
NWS api.weather.gov (grid forecast incl. waves and visibility, hourly text, alerts, marine zone ANZ338),
NDBC buoy 44065 via NERACOOS ERDDAP, OpenFreeMap / OpenStreetMap basemap, MapLibre GL JS.
