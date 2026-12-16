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

export const wavePowerKW = (hFt, tS) => (hFt == null || tS == null ? null : 0.4906 * (hFt / 3.28084) ** 2 * tS);

/** Find the nearest NWS grid cell with wave values: the location first, then harbor water points. */
export async function waveGrid(loc) {
  const cands = [{ name: loc.name, lat: loc.lat, lon: loc.lon, here: true }, ...HARBOR_WATER];
  for (const c of cands) {
    try {
      const g = await grid(await point(c.lat, c.lon));
      if (g.waveH && [...g.waveH.values()].some((v) => v != null)) return { g, at: c };
    } catch (e) {}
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
