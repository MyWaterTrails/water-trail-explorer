// Swell & wave energy. Sources, in order of what a paddler at a harbor location can use:
//  1. NWS grid forecast wave fields (waveHeight, wavePeriod, waveDirection, primary/secondary swell, wind waves)
//     for the forecast cell over water nearest the location. Forecast · Area.
//  2. NDBC buoy 44065, New York Harbor Entrance (observed). Actual · Point, about 15 nmi outside the Narrows.
//     Read through the NERACOOS ERDDAP server.
//  3. NWS marine zone forecast text for New York Harbor (ANZ338), which states waves in words.
// Wave energy: wave power per metre of crest from the standard deep-water relation P = rho g^2 H^2 T / (64 pi),
// using significant height H (m) and period T (s); about 0.49 * H^2 * T kW/m. This is a calculated estimate:
// it assumes deep water and uses the forecast period, so it overstates power in shallow harbor water.
import { getJSON, cached } from '../util.js';
import { point, grid } from './nws.js';

// Water points to try when the location's own grid cell has no wave values (a land or shoreline cell).
export const HARBOR_WATER = [
  { name: 'Upper New York Bay', lat: 40.668, lon: -74.04 },
  { name: 'The Narrows', lat: 40.607, lon: -74.045 },
  { name: 'Lower New York Bay', lat: 40.53, lon: -74.05 },
  { name: 'Sandy Hook Channel', lat: 40.475, lon: -74.0 },
  { name: 'Ambrose Channel', lat: 40.46, lon: -73.88 },
];

export const wavePowerKW = (hFt, tS) => (hFt == null || tS == null || hFt <= 0 || tS <= 0 ? null : 0.4906 * (hFt / 3.28084) ** 2 * tS);

/** Find the nearest NWS grid cell with wave values: the location first, then harbor water points. */
/** The NWS wave forecast for a place (owner decision, Dec 19). The place's own forecast cell when it is a water cell.
 *  A shoreline or land cell (one flat 0 for the whole week) has no wave forecast, so the nearest water cell around the
 *  place is used and the card names it, with its distance and direction: never shown as the conditions at the place. */
const nmBetween = (a, b) => Math.hypot(b.lat - a.lat, (b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180)) * 60;
const bearing = (a, b) => ((Math.atan2((b.lon - a.lon) * Math.cos((a.lat * Math.PI) / 180), b.lat - a.lat) * 180) / Math.PI + 360) % 360;
const usable = (g) => g && g.waveH && [...g.waveH.values()].some((v) => v != null) && !g.waveFlat;
export async function waveGrid(loc) {
  let pt;
  try { pt = await point(loc.lat, loc.lon); } catch (e) { return null; }
  try { const g = await grid(pt); if (usable(g)) return { g, at: { name: loc.name, lat: loc.lat, lon: loc.lon, here: true } }; } catch (e) {}
  const base = pt.grid.replace(/\/\d+,\d+$/, '');
  for (const r of [1, 2]) {
    const cells = [];
    for (let dx = -r; dx <= r; dx++) for (let dy = -r; dy <= r; dy++) if (Math.max(Math.abs(dx), Math.abs(dy)) === r) cells.push({ office: pt.office, x: pt.x + dx, y: pt.y + dy, grid: `${base}/${pt.x + dx},${pt.y + dy}` });
    const got = (await Promise.all(cells.map((c) => grid(c).catch(() => null)))).filter((g) => usable(g) && g.lat != null);
    if (got.length) {
      const g = got.sort((a, b) => nmBetween(loc, a) - nmBetween(loc, b))[0];
      const named = [...HARBOR_WATER].sort((a, b) => nmBetween(g, a) - nmBetween(g, b))[0];
      const name = nmBetween(g, named) <= 3 ? named.name : 'Open water';
      return { g, at: { name, lat: g.lat, lon: g.lon, here: false, dist: nmBetween(loc, g), dir: bearing(loc, g) } };
    }
  }
  for (const c of HARBOR_WATER) {
    try { const g = await grid(await point(c.lat, c.lon)); if (usable(g)) return { g, at: { ...c, here: false, dist: nmBetween(loc, c), dir: bearing(loc, c) } }; } catch (e) {}
  }
  return null;
}

export async function buoy44065() {
  return cached('mwt14-44065', 20 * 60e3, async () => {
    const q = 'time,WVHT,DPD,APD,MWD,WTMP&time>=now-12hours&orderBy("time")';
    const j = await getJSON(`https://data.neracoos.org/erddap/tabledap/NDBC_44065.json?${q}`);
    const cols = j.table.columnNames, rows = j.table.rows.map((r) => Object.fromEntries(cols.map((c, i) => [c, r[i]])));
    const last = [...rows].reverse().find((r) => r.WVHT != null);
    if (!last) return null;
    return { t: Date.parse(last.time), hFt: last.WVHT * 3.28084, dpd: last.DPD, apd: last.APD, from: last.MWD, wtF: last.WTMP != null ? (last.WTMP * 9) / 5 + 32 : null, name: 'NDBC 44065 New York Harbor Entrance', lat: 40.369, lon: -73.703 };
  });
}
