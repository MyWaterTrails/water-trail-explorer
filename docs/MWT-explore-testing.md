# MWT Explore testing increment — December 15, 2026

This branch uses the existing Water Trail Explorer application and its NOAA/NWS data pipelines. Main and model-data remain unchanged.

- MapLibre GL JS 5.6.2 / OpenFreeMap Liberty vector geography; marine blue water, reduced road/POI labels. Existing Web Mercator camera drives the renderer and overlays; north-up only. Explicit unavailable state instead of automatic schematic fallback. Simple map remains a separately selected offline option.
- Four compact controls, N / Notifications / Layers / Return to reference; 40 px visuals and 44 px targets. Explore / Route / Trip / Profile navigation; non-Explore flows are placeholders. Existing reference lists remain accessible from Profile.
- Existing NOAA station predictions retained, with fixed arrow sizes and phase colors. Slack only at a source event (no 0.2 kt rule). Unknown bearings do not produce an arrow. Speeds between NOAA peak/slack events are interpolated estimates, marked ≈; they are not observations. Actual forecast grid vectors retain separate neutral treatment, no extrapolation beyond forecast time. Model cells are not station readings.
- Place overlay includes existing illustrative image with explicit caption; existing action logic is preserved. Summary/source text 11 px. Mobile play hidden; mobile hourly steps on existing rolling 24-hour timeline. Calendar horizon, grouped expanded charts/lists, full three-state redesign, actual harmonic interval series, forecast freshness/units, exact Slack event inspection and native MapLibre interaction remain follow-up work. Not a completed handoff.
- Original map-data workflows and regression tests retained. Existing raster/UI tests may need adaptation for this branch. Browser/live network verification required; no claim of readiness for navigation.

## Follow-up: station data accuracy

Use NOAA's native six-minute harmonic interval predictions, with linear interpolation only between adjacent valid samples and the approximate marker. Subordinate stations remain event-only; no fabricated continuous curve or local phase. A white square opens actual published events. Exact event-time actions show Slack without rounding to the scrubber hour. Retain all distinct official metadata station coordinates; declutter by viewport. Model vectors remain separate, time bounded, with issue and depth provenance. Source: https://api.tidesandcurrents.noaa.gov/api/prod/ and https://api.tidesandcurrents.noaa.gov/mdapi/prod/. Live NOAA response and connected browser verification still pending.

## Marker visibility refinement — December 15, 2026

Owner requested thicker current arrows (2–4 px). Primary station Flood/Ebb arrow stroke increased from 3 to 6 SVG units (approximately 3.25 to 6.5 CSS px at the existing 26 px display size); inset geometry and rounded stroke caps avoid clipping. The 44 px target, phase colors, selection halo, Slack and event-only symbols, and secondary model arrows remain unchanged. Visual verification on a connected phone remains pending.

## Marker shape correction — December 15, 2026

Supersedes the preceding 6-unit filled-arrow treatment. Owner identified a mismatch between the original open-chevron design reference and the implemented filled triangular arrow; the increased stroke was too heavy. Primary Flood/Ebb arrows now use open-chevron line geometry, a 4-unit colored stroke and a 6-unit dark casing (about 4.33 and 6.5 CSS px respectively at 26 px display size). The casing is an outline, not the colored stroke thickness. This weight is a working refinement pending visual review, not a final approved token. Secondary model vectors, Slack/event markers, colors, label and hit target remain unchanged. Future design previews must use the same geometry and dimensions as the implementation.

## Option C — owner-selected current arrow for device review (December 15, 2026)

Owner selected Option C from the revised Current Arrow Study; this supersedes earlier primary Flood/Ebb arrow treatments for the testing baseline, not a final approved production token. Exact rendered geometry uses a 30 × 30 CSS px SVG with matching 30-unit viewBox, 4.5 px colored stroke, 6 px dark casing (0.75 px exposed per edge), rounded ends and open chevron. Stem centerline length 21.334 px versus 17.333 px in the preceding open-chevron implementation (+4 px). The casing replaces the previous shadow on these arrows. The primary speed label moves down 3 px to maintain separation. Existing 44 px hit target, phase colors, selection halo, Slack/event symbols, and secondary model vectors are unchanged. Review contextual visibility on actual devices before further refinement. No deployment or live device verification claimed.
