// NWS (api.weather.gov). The raw grid forecast (forecastGridData, about 2.5 km cells) is the main source: it carries
// gusts, rain amount, visibility and, over water, wave and swell fields that the hourly text forecast does not.
// The hourly forecast adds the short text and icon. Every value is a Forecast for an Area (the grid cell).
import { getJSON, cached, HOUR } from '../util.js';

const H = { Accept: 'application/geo+json' };
// NWS requests try again twice before they count as failed (see getJSON).
const NWS = { headers: H, retries: 2 };
const ISO_DUR = /P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?)?/;
const durMs = (s) => { const m = ISO_DUR.exec(s) || []; return ((+m[1] || 0) * 24 + (+m[2] || 0)) * HOUR + (+m[3] || 0) * 60e3; };

/** Expand a grid layer {values:[{validTime:'start/PTnH', value}]} into hourly entries {t: value}. */
function hourly(layer, conv = (v) => v) {
  const out = new Map();
  for (const v of layer?.values || []) {
    if (v.value == null) continue;
    const [start, dur] = v.validTime.split('/'), t0 = Date.parse(start), n = Math.max(1, Math.round(durMs(dur) / HOUR));
    for (let i = 0; i < n; i++) out.set(t0 + i * HOUR, conv(v.value, n));
  }
  return out;
}
const kmh2mph = (v) => v / 1.609344, c2f = (v) => (v * 9) / 5 + 32, m2ft = (v) => v * 3.28084, m2mi = (v) => v / 1609.344;

export async function point(lat, lon) {
  const k = `mwt14-pt-${lat.toFixed(3)},${lon.toFixed(3)}`;
  return cached(k, 24 * HOUR, async () => {
    const p = (await getJSON(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, NWS)).properties;
    return { office: p.gridId, x: p.gridX, y: p.gridY, grid: p.forecastGridData, hourly: p.forecastHourly, zone: p.forecastZone };
  });
}

/** Parsed grid forecast for a point: hourly Maps keyed by UTC ms. Units converted to mph, °F, in, ft, mi. */
export async function grid(pt) {
  return cached('mwt14-grid3-' + pt.office + pt.x + ',' + pt.y, 20 * 60e3, async () => {
    const j = await getJSON(pt.grid, NWS), p = j.properties;
    const ring = (j.geometry && j.geometry.coordinates && j.geometry.coordinates[0]) || [];
    const ctr = ring.length > 1 ? ring.slice(0, -1).reduce((a, c, i, r) => [a[0] + c[0] / r.length, a[1] + c[1] / r.length], [0, 0]) : null;
    const wv = (p.waveHeight && p.waveHeight.values) || [];
    const g = {
      updated: p.updateTime, cell: `${pt.office} ${pt.x},${pt.y}`, lat: ctr && ctr[1], lon: ctr && ctr[0],
      // A shoreline or land cell carries one flat 0 for the whole forecast; real water cells vary by the hour.
      waveFlat: !wv.some((x) => x.value > 0) && wv.length <= 1,
      temp: hourly(p.temperature, c2f), feels: hourly(p.apparentTemperature, c2f), wind: hourly(p.windSpeed, kmh2mph), gust: hourly(p.windGust, kmh2mph), dir: hourly(p.windDirection),
      pop: hourly(p.probabilityOfPrecipitation), qpf: hourly(p.quantitativePrecipitation, (v, n) => v / 25.4 / n), sky: hourly(p.skyCover),
      vis: hourly(p.visibility, m2mi),
      waveH: hourly(p.waveHeight, m2ft), waveP: hourly(p.wavePeriod), waveD: hourly(p.waveDirection),
      swellH: hourly(p.primarySwellHeight, m2ft), swellD: hourly(p.primarySwellDirection), swell2H: hourly(p.secondarySwellHeight, m2ft), swell2D: hourly(p.secondarySwellDirection),
      windWaveH: hourly(p.windWaveHeight, m2ft), waveP2: hourly(p.wavePeriod2),
    };
    // Maps do not survive JSON caching; store as entry arrays
    return Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v instanceof Map ? [...v] : v]));
  }).then((g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, Array.isArray(v) ? new Map(v) : v])));
}

export async function hourlyText(pt) {
  return cached('mwt14-hr-' + pt.office + pt.x + ',' + pt.y, 20 * 60e3, async () => {
    const p = (await getJSON(pt.hourly, NWS)).properties;
    return (p.periods || []).map((x) => ({ t: Date.parse(x.startTime), text: x.shortForecast, day: x.isDaytime, icon: x.icon }));
  });
}

/** Marine-relevant NWS alerts: one filter for the Marine Activity count and the Marine notices view it opens.
 *  Exact NWS event names with Marine, Shore, Coast or Storm scope in the MWT Notification Mapping (v1.1, accepted rules;
 *  plus the v1.2 marine gap rows). Land products (Flood Warning, Winter Storm Warning, Heat Advisory) stay out. */
export const MARINE_EVENTS = new Set([
  'Special Marine Warning', 'Gale Warning', 'Gale Watch', 'Storm Warning', 'Storm Watch', 'Hurricane Force Wind Warning', 'Hurricane Force Wind Watch',
  'Heavy Freezing Spray Warning', 'Heavy Freezing Spray Watch', 'Small Craft Advisory', 'Dense Fog Advisory', 'Freezing Spray Advisory', 'Low Water Advisory',
  'Marine Weather Statement', 'Hazardous Seas Warning', 'Hazardous Seas Watch', 'Brisk Wind Advisory',
  'Coastal Flood Warning', 'Coastal Flood Watch', 'Coastal Flood Advisory', 'Coastal Flood Statement',
  'High Surf Warning', 'High Surf Advisory', 'Rip Current Statement', 'Beach Hazards Statement',
  'Hurricane Warning', 'Hurricane Watch', 'Tropical Storm Warning', 'Tropical Storm Watch', 'Storm Surge Warning', 'Storm Surge Watch', 'Hurricane Local Statement', 'Extreme Wind Warning',
  'Tsunami Warning', 'Tsunami Watch', 'Tsunami Advisory', 'Tsunami Information Statement',
].map((x) => x.toLowerCase()));
export const isMarineAlert = (a) => MARINE_EVENTS.has(String(a.event || '').trim().toLowerCase());
/** Official NWS alert type from the event name (NWS terms, not ours), most serious first. */
export const NWS_LEVELS = ['Warning', 'Watch', 'Advisory', 'Statement', 'Information'];
export const nwsLevel = (ev = '') => /warning/i.test(ev) ? 'Warning' : /watch/i.test(ev) ? 'Watch' : /advisory/i.test(ev) ? 'Advisory' : /statement/i.test(ev) ? 'Statement' : 'Information';

/** Active alerts for a launch: by its point, and by its NWS zones. A point query returns only the zones the point
 *  falls in, so a launch on land misses the marine zone (Dec 24: Pier 4 Beach returned the Coastal Flood Warning but
 *  not the Gale Warning for New York Harbor) and a point on the water misses the shore zone (the Battery returned only
 *  the Gale Warning). zones: the launch's shore and marine zones from places.json (nwsZone, nwsMarineZone: the NWS
 *  forecast zone containing or nearest the launch, and the marine zone within 1 nmi; none past that, as on the Hudson
 *  above the Battery). Without zones, only the point. Merged by alert ID; fails only if every lookup fails. */
export async function alerts(lat, lon, zones = []) {
  const at = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const asks = [`point=${at}`, ...zones.filter((z) => /^[A-Z]{2}Z\d{3}$/.test(z)).map((z) => `zone=${z}`)];
  const got = await Promise.allSettled(asks.map((q) => getJSON(`https://api.weather.gov/alerts/active?${q}&status=actual`, NWS)));
  const ok = got.filter((x) => x.status === 'fulfilled' && Array.isArray(x.value?.features)).map((x) => x.value.features);
  if (!ok.length) throw new Error('Missing NWS alert collection');
  const seen = new Set(), features = ok.flat().filter((f) => { const id = f?.properties?.id; if (!id || seen.has(id)) return false; seen.add(id); return true; });
  return features.map((f) => f.properties).map((p) => ({ id: p.id, event: p.event, headline: p.headline, desc: p.description, severity: p.severity, urgency: p.urgency, ends: p.ends || p.expires, sent: p.sent, area: p.areaDesc, sender: p.senderName }));
}

/** Official NWS marine zone forecast text (ANZ338 New York Harbor). Waves in sheltered water are stated here. */
export async function marineZone(zone = 'ANZ338') {
  return cached('mwt14-mz-' + zone, 25 * 60e3, async () => {
    const j = await getJSON(`https://api.weather.gov/zones/forecast/${zone}/forecast`, NWS);
    const p = j.properties || {};
    return { zone, updated: p.updated, periods: (p.periods || []).map((x) => ({ name: x.name, text: x.detailedForecast })) };
  });
}

/** The NWS coastal marine zone that covers a point, or null where none does (the Hudson above the Battery, the upper
 *  East River). Zones change rarely, so the answer is kept for a week. */
const zoneAtPoint = async (lat, lon) => {
  const j = await getJSON(`https://api.weather.gov/zones?type=coastal&point=${lat.toFixed(4)},${lon.toFixed(4)}`, NWS);
  const f = (j.features || [])[0];
  return f ? { id: f.properties.id, name: f.properties.name } : null;
};
/** Launches sit on the shoreline, often just outside a zone's water outline, so when the point itself has no zone this
 *  looks at the water 0.25 and then 0.5 nmi around it (8 directions) and takes the zone found closest. */
export async function coastalZoneAt(lat, lon) {
  return cached(`mwt14-cz2-${lat.toFixed(3)},${lon.toFixed(3)}`, 7 * 24 * 3600e3, async () => {
    const here = await zoneAtPoint(lat, lon);
    if (here) return { ...here, dist: 0 };
    const kx = 1 / (60 * Math.cos((lat * Math.PI) / 180)), ky = 1 / 60;
    for (const r of [0.25, 0.5]) {
      const tries = [0, 45, 90, 135, 180, 225, 270, 315].map((a) => [lat + r * ky * Math.cos((a * Math.PI) / 180), lon + r * kx * Math.sin((a * Math.PI) / 180)]);
      const got = (await Promise.all(tries.map(([a, b]) => zoneAtPoint(a, b).catch(() => null)))).find(Boolean);
      if (got) return { ...got, dist: r };
    }
    return null;
  });
}

export const valueAt = (map, t) => (map && map.has(t) ? map.get(t) : null);

/** Observed wind at an NWS station (e.g. KLGA) since local midnight, as hourly rows in knots like NOAA's:
 *  {t, kt, gust, dir}. NWS reports a gust only when the wind varies 10 kt or more between peaks and lulls, so gust
 *  is often null; the app fills those hours from the NWS forecast and marks them as estimates. */
/** Hourly measured air temperature (°F) at an NWS station since a time: fills the early hours of today that the grid
 *  forecast no longer carries, so the day's high and low cover the whole day (owner request, Dec 19). */
export async function stationTemps(id, since) {
  return cached(`mwt14-nwstemp-${id}-${Math.floor(Date.now() / (20 * 60e3))}`, 20 * 60e3, async () => {
    const j = await getJSON(`https://api.weather.gov/stations/${id}/observations?start=${new Date(since).toISOString()}`, NWS);
    const by = new Map();
    for (const f of j.features || []) {
      const pr = f.properties, t = Date.parse(pr.timestamp), c = pr.temperature && pr.temperature.value; if (!Number.isFinite(t) || c == null) continue;
      const h = Math.floor(t / HOUR) * HOUR, o = by.get(h) || { n: 0, f: 0 }; o.n++; o.f += c2f(c); by.set(h, o);
    }
    return by.size ? { id, rows: [...by].map(([t, o]) => ({ t, f: o.f / o.n })).sort((a, b) => a.t - b.t) } : null;
  });
}
export async function stationWind(id, since) {
  return cached(`mwt14-nwsobs-${id}-${Math.floor(Date.now() / (20 * 60e3))}`, 20 * 60e3, async () => {
    const j = await getJSON(`https://api.weather.gov/stations/${id}/observations?start=${new Date(since).toISOString()}`, NWS);
    const KT = 0.539957, by = new Map(); let latest = null;
    for (const f of j.features || []) {
      const p = f.properties, t = Date.parse(p.timestamp), ws = p.windSpeed && p.windSpeed.value; if (!Number.isFinite(t) || ws == null) continue;
      const kt = ws * KT, gv = p.windGust && p.windGust.value, gust = gv == null ? null : gv * KT, dir = p.windDirection && p.windDirection.value;
      if (!latest || t > latest.t) latest = { t, kt, gust, dir: dir ?? null };
      const h = Math.floor(t / HOUR) * HOUR, o = by.get(h) || { t: h, n: 0, kt: 0, gust: null, dir: null };
      o.n++; o.kt += kt; if (gust != null) o.gust = Math.max(o.gust ?? 0, gust); if (dir != null) o.dir = dir; by.set(h, o);
    }
    const rows = [...by.values()].map((o) => ({ t: o.t, kt: o.kt / o.n, gust: o.gust, dir: o.dir })).sort((a, b) => a.t - b.t);
    return rows.length ? { id, rows, latest, kind: 'nws' } : null;
  });
}
