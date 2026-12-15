# Explore v14: fresh testing build (December 15, 2026)

Branch `prototype/mwt-explore-v14` (no shared history with Explorer). `prototype/mwt-explore-testing` is frozen as a
reference. `main` and `model-data` are unchanged. Owner decisions are recorded in the Explore Functions & Specifications
v1.5 amendment (Google Drive).

## What is built

- **Map:** MapLibre GL JS 5.6.2 with the OpenFreeMap style, restyled to the MWT marine palette. Rotation is
  supported; the compass resets north. Controls top to bottom: Compass, Notifications (live NWS alert count), Layers
  (count of layers on), Return to Reference (the v13 navigation arrow, per owner decision; subdued and inactive at the reference, active away).
- **Current arrows:** Option C geometry, labels name the phase ("Flood 1.2 kt", "Ebb ≈2.0 kt", "Slack"). Slack appears
  only at a published NOAA event time. Subordinate stations show the white Events square. Screen-space declutter keeps
  the selected station and the dock's station.
- **Layers:** Current arrows (on), Tide stations (on), Spatial currents (harbor model vectors, off), Launches, Landings,
  Pull-ins (off by default; the reference launch always shows). No water data area overlay.
- **Sheet:** Full Map (handle, time, scrubber), Partial (adds location, Return, four readings), Expanded. The sheet is
  one element moved with a transform; it follows the finger and settles by position or flick speed. Handle tap and
  arrow keys also change state; "Full map" and "Details" buttons remain as visible alternatives. Desktop shows one
  left panel with everything and allows Play.
- **Time:** hourly scrubbing for the selected day (Today from now). Now button. Next slack chip, Slack marks on the
  scrubber and tidal list rows inspect an exact published event and show it on the map. Date picker: 15 days, weather
  to 7 days, tidal predictions to 14 days.
- **Area reading:** a station tap, a tide station tap, a place's "View conditions here" or a tap on the water selects a
  location. Current uses the nearest NOAA station prediction within 0.6 nmi, otherwise the average of NOAA harbor
  model cells within 0.4 nmi, otherwise a farther station; the expanded view shows the station and the model side by
  side. Tide Height uses the nearest NOAA tide station. Wind, weather, rain and visibility use the NWS grid cell.
  Every value carries its source label (Predicted / Forecast / Actual, Point / Area).
- **Expanded:** Tidal Conditions (stacked Current and Tide Height charts with local cursors, or one chronological
  event list), Weather Conditions (Wind, Weather, Precipitation tabs, or the Across list with gusts and rain amount),
  Visibility / Sunset / Water temp, Swell & Wave Energy, Marine Activity, nearby places, Data & sources.
- **Connection:** offline and per-source failures show a status pill; loaded readings stay visible; missing values
  show a dash, never zero.

## Sources and gaps

| Component | Source | Status |
|---|---|---|
| Current | NOAA CO-OPS currents_predictions (6-minute harmonic series, MAX_SLACK events) | Live |
| Harbor model | NOAA NYOFS via the `model-data` branch | Live (Action-refreshed) |
| Tide Height | NOAA CO-OPS predictions, MLLW | Live |
| Wind, weather, rain, visibility | NWS forecastGridData + forecastHourly | Live |
| Waves (height, period, direction, swell) | NWS forecastGridData wave fields, nearest grid cell over water | Live where NWS publishes wave grids; inner East River cells have none, so the nearest harbor water cell is used and named |
| Observed waves | NDBC 44065 via NERACOOS ERDDAP | Live if the server allows browser requests (not verified from the build environment) |
| Harbor wave statement | NWS marine zone ANZ338 text | Live |
| Wave energy | Calculated: P ≈ 0.49 · H² · T kW/m (deep-water formula) | Estimate, labeled; method to be validated |
| Water temperature | NOAA CO-OPS water_temperature (The Battery first) | Live, Actual |
| Sunset | Calculated | Predicted |
| Alerts / notices | NWS alerts for the reference point | Live |
| Vessel counts, ferries, vessel types | none connected yet (AIS, ferry feeds, Coast Guard notices planned) | Placeholder numbers, not labeled on screen (owner decision, Dec 15: closed testing, not distributed); explained in the card info popover |

## Tests

`tests/explore_test.py` with `tests/fixtures.py`: about 250 checks at 360, 375, 393, 430 px (3x), 820 px (2x) and
1280 px, plus offline, NOAA down, NWS down, all down and dark mode. All external responses are fixtures; live APIs and
physical devices are not tested from the build environment.

## Open items

- Place photos: none are sourced; the place overlay has no image.
- Return icon: v13 navigation arrow restored (owner decision). It resembles the Route tab icon by design.
- Live verification on a phone with real network access, especially NWS wave grid coverage and the ERDDAP request.
