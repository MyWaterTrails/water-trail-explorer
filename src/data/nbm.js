// NOAA National Blend of Models (NBM): the hourly rain amount (QPF01) and the hourly chance of at least 0.01 in, for each
// launch, 36 hours ahead (owner decision, Dec 24, MWT-050: NWS gives rain in 6-hour blocks, "every six hours is not
// accurate"). Published every 10 minutes by the GitHub Action nbm-data.yml (tools/nbm/nbm_extract.py). Forecast · Point.
import { getJSON, cached, HOUR } from '../util.js';

export const NBM_URL = 'https://raw.githubusercontent.com/MyWaterTrails/water-trail-explorer/nbm-data/nbm.json';
const MAX_RUN_AGE = 6 * HOUR; // an older run is not used; the NWS grid stays in place

export function loadNbm() {
  return cached('mwt14-nbm', 10 * 60e3, () => getJSON(NBM_URL, { retries: 1, timeout: 15e3 }));
}

/** The NWS grid with its rain amount and chance replaced, hour by hour, by the blend's for a launch the blend covers.
 *  Each hour takes both values from the same source, so a chance never sits beside another source's amount. */
export function withNbm(g, j, id, now = Date.now()) {
  const pt = j && j.points && j.points[id];
  if (!pt || !Array.isArray(j.hours) || now - Date.parse(j.run) > MAX_RUN_AGE) return g;
  const qpf = new Map(g.qpf), pop = new Map(g.pop);
  let from = null, until = null;
  j.hours.forEach((h, i) => {
    const t = Date.parse(h), q = pt.qpf[i], c = pt.pop[i];
    if (!Number.isFinite(t) || q == null || c == null) return;
    qpf.set(t, q); pop.set(t, c);
    if (from == null) from = t;
    until = t;
  });
  return from == null ? g : { ...g, qpf, pop, rain: { source: 'NOAA National Blend of Models', run: j.run, from, until } };
}
