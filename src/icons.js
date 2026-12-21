// Icon set (24 px grid, stroke). Shapes follow the v13 study; Return uses the reference flag, distinct from Route.
const s = (d, extra = '') => `<svg class="i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"${extra}>${d}</svg>`;
export const I = {
  current: s('<path d="M3 8h15l-3.5-3.5M21 16H6l3.5 3.5"/>'),
  wind: s('<path d="M3 8h11a3 3 0 1 0-3-3M3 12h15a3 3 0 1 1-3 3M3 16h7"/>'),
  tide: s('<path d="M12 4v9M9 7l3-3 3 3M9 10l3 3 3-3M4 16.5c2.7-1.9 5.3-1.9 8 0s5.3 1.9 8 0M4 20c2.7-1.9 5.3-1.9 8 0s5.3 1.9 8 0"/>'),
  weather: s('<path d="M8 3v1M3.5 8H5M4.6 4.6l1 1M11.4 6.6A4 4 0 0 0 4.3 9.4M7 19h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.6A3.2 3.2 0 0 0 7 19z"/>'),
  na: s('<path d="M8 12h8"/>'),
  cloud: s('<path d="M7 19h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.6A3.2 3.2 0 0 0 7 19z"/>'),
  sun: s('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M2 12h2M20 12h2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>'),
  moon: s('<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>'),
  rain: s('<path d="M7 16h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.6A3.2 3.2 0 0 0 7 16zM9 19l-1 2M13 19l-1 2M17 19l-1 2"/>'),
  storm: s('<path d="M7 16h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.6A3.2 3.2 0 0 0 7 16zM13 16l-2 3h3l-2 3"/>'),
  snow: s('<path d="M7 15h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.6A3.2 3.2 0 0 0 7 15zM9 19h.01M12 21h.01M15 19h.01"/>'),
  sleet: s('<path d="M7 14h10a4 4 0 0 0 0-8 5 5 0 0 0-9.6 1.6A3.2 3.2 0 0 0 7 14z"/><path d="M8 17l-1 2M16 17l-1 2"/><circle cx="12" cy="19" r=".6" fill="currentColor"/><circle cx="10" cy="21.5" r=".6" fill="currentColor"/>'),
  haze: s('<circle cx="12" cy="8" r="3"/><path d="M12 2.5v1.3M6.8 4.8l.9.9M17.2 4.8l-.9.9M4 14h16M6 18h12M8 22h8"/>'),
  fog: s('<path d="M4 9h16M4 13h16M6 17h12"/>'),
  wave: s('<path d="M2 12q4-8 8 0t8 0 4 0M2 18q4-8 8 0t8 0 4 0"/>'),
  eye: s('<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'),
  sunset: s('<path d="M3 18h18M6 21h12M7 15a5 5 0 0 1 10 0M12 3v4M5 8l2 2M19 8l-2 2M12 9v3"/>'),
  therm: s('<path d="M10 14V5a2 2 0 0 1 4 0v9a4 4 0 1 1-4 0zM12 9v8"/>'),
  ship: s('<path d="M3 15l9-3 9 3-3 5H6zM7 13V7h10v6M10 7V4h4v3"/>'),
  info: s('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>'),
  bell: s('<path d="M18 8a6 6 0 0 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14 18 8M10 20a2 2 0 0 0 4 0"/>'),
  layers: s('<path d="m2.5 8.5 9.5-5 9.5 5-9.5 5zM2.5 12.5l9.5 5 9.5-5M2.5 16.5l9.5 5 9.5-5"/>'),
  flag: s('<path d="M6 21V4M6 4h11l-2.5 4L17 12H6"/>', ' stroke-width="2"'),
  // Return to Reference: the v13 navigation arrow (owner decision, Dec 15)
  ret: '<svg class="i" viewBox="0 0 32 32" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M27 5L5 14L14 18L18 27Z"/></svg>',
  close: s('<path d="M6 6l12 12M18 6 6 18"/>'),
  cal: s('<rect x="4" y="5" width="16" height="16" rx="2"/><path d="M4 10h16M9 3v4M15 3v4"/>'),
  chev: s('<path d="m9 6 6 6-6 6"/>'),
  down: s('<path d="m6 9 6 6 6-6"/>'),
  up: s('<path d="m6 15 6-6 6 6"/>'),
  play: s('<path d="M8 5v14l11-7z"/>'),
  pause: s('<path d="M8 5v14M16 5v14"/>'),
  explore: s('<circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.2 4.2"/>'),
  route: s('<path d="m21 3-7 18-4-8-8-4z"/>'),
  trip: s('<path d="m3 18 6-7 4 4 8-10M15 5h6v6"/>'),
  settings: s('<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>'),
};
/** Weather icon from NWS short forecast text, with day/night. */
/** Weather icon from the NWS short forecast, with its words as the accessible label. Missing words never become sun:
 *  a neutral dash, labelled "Weather description not available" (review finding, Dec 19). */
export function wxIcon(text, day = true) {
  const raw = String(text || '').trim(), t = raw.toLowerCase();
  const lab = (svg) => svg.replace(' aria-hidden="true"', ` role="img" aria-label="${(raw || 'Weather description not available').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c])}"`);
  if (!raw) return lab(I.na);
  if (/thunder|t-storm/.test(t)) return lab(I.storm);
  if (/freezing|sleet|ice pellet|wintry mix|rain and snow|snow and rain/.test(t)) return lab(I.sleet); // freezing rain, sleet, mixed
  if (/snow|flurr|blizzard/.test(t)) return lab(I.snow);
  if (/rain|shower|drizzle/.test(t)) return lab(I.rain);
  if (/fog|mist/.test(t)) return lab(I.fog);
  if (/haze|smoke|dust/.test(t)) return lab(I.haze);
  if (/cloudy|overcast/.test(t) && !/partly|mostly sunny|mostly clear/.test(t)) return lab(I.cloud);
  if (/partly|mostly/.test(t)) return lab(day ? I.weather : I.cloud);
  if (/sunny|clear|fair/.test(t)) return lab(day ? I.sun : I.moon);
  return lab(I.na); // words we do not recognise: neutral, the words stay in the label
}
/** Option C current arrow (30 x 30), pointing up; rotate the svg to the TO direction. */
// Map current arrow (block arrow, points up = toward north before rotation) and the Slack bar: the same shape at rest.
// Both drawn in a -18..18 box; ARROW_PTS / BAR_PTS let the map place the speed badge 3 px below the drawn shape.
export const ARROW_PTS = [[-6, 14], [-6, -2], [-14, -2], [0, -18], [14, -2], [6, -2], [6, 14]];
export const BAR_PTS = [[-6, -14], [6, -14], [6, 14], [-6, 14]];
export const arrowG = '<svg viewBox="-18 -18 36 36" aria-hidden="true"><path d="M-6 14L-6 -2L-14 -2L0 -18L14 -2L6 -2L6 14Z" fill="var(--lime)" stroke="#0B2230" stroke-width="1.6" stroke-linejoin="round"/></svg>';
export const slackBar = '<svg viewBox="-18 -18 36 36" aria-hidden="true"><rect x="-6" y="-14" width="12" height="28" rx="2" fill="var(--lime)" stroke="#0B2230" stroke-width="1.6"/></svg>';
export const tideSquare = '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="1.5" y="1.5" width="21" height="21" rx="6" fill="#fff" stroke="#0B2230" stroke-width="1.5"/><path d="M6 13.5c1.5-3 4.5-3 6 0s4.5 3 6 0" fill="none" stroke="#0B2230" stroke-width="2.2" stroke-linecap="round"/></svg>';

// Layer marks, shared by the Layers panel and the map key (Dec 19)
export const SPATIAL_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" opacity=".7"><path d="M4 9l4-4M5.2 5H8v2.8M12 15l4-4M13.2 11H16v2.8M15 21l4-4M16.2 17H19v2.8"/></svg>';
export const DATA_ICON = '<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2" fill="currentColor"/><path d="M6.5 6.5a7.8 7.8 0 0 0 0 11M17.5 6.5a7.8 7.8 0 0 1 0 11" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
