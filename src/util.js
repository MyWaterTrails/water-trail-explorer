// Shared helpers. All display times are New York local time (the NYC Harbor region), DST handled by Intl.
export const TZ = 'America/New_York';
export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
export const HOUR = 3600e3, DAY = 864e5;

const fmt = (o) => new Intl.DateTimeFormat('en-US', { timeZone: TZ, ...o });
const fTime = fmt({ hour: 'numeric', minute: '2-digit' });
const fHour = fmt({ hour: 'numeric' });
const fWday = fmt({ weekday: 'short' });
const fWdayLong = fmt({ weekday: 'long', month: 'long', day: 'numeric' });
const fDate = fmt({ weekday: 'short', month: 'short', day: 'numeric' });
const fParts = fmt({ year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const timeLabel = (t) => fTime.format(t);
export const hourLabel = (t) => fHour.format(t).replace(' ', ' ');
export const weekday = (t) => fWday.format(t);
export const dateLabel = (t) => fDate.format(t);
export const dateLong = (t) => fWdayLong.format(t);
export function parts(t) { const o = {}; for (const p of fParts.formatToParts(t)) o[p.type] = +p.value || p.value; o.hour = o.hour % 24; return o; }
/** UTC ms of local midnight for the NY calendar day containing t, plus `addDays`. DST-safe. */
const tzOffset = (t) => { const p = parts(t); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - Math.floor(t / 60e3) * 60e3; };
export function localMidnight(t, addDays = 0) {
  const p = parts(t);
  const wall = Date.UTC(p.year, p.month - 1, p.day + addDays);
  let u = wall - tzOffset(wall);
  u = wall - tzOffset(u);
  return u;
}
export const dayKey = (t) => { const p = parts(t); return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`; };
export const floorHour = (t) => Math.floor(t / HOUR) * HOUR;

export const CARD = ['N', 'NNE', 'NE', 'ENE', 'E', 'ESE', 'SE', 'SSE', 'S', 'SSW', 'SW', 'WSW', 'W', 'WNW', 'NW', 'NNW'];
export const card = (d) => (d == null || !Number.isFinite(d) ? '' : CARD[Math.round((((d % 360) + 360) % 360) / 22.5) % 16]);
export const cardDeg = (c) => { const i = CARD.indexOf(String(c || '').toUpperCase()); return i < 0 ? null : i * 22.5; };
export const deg3 = (d) => String(Math.round(((d % 360) + 360) % 360)).padStart(3, '0') + '°';

/** nautical miles between {lat,lon} points */
export function nm(a, b) {
  const R = 3440.065, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dn = (b.lon - a.lon) * r;
  const h = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dn / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
export const miles = (n) => n * 1.15078;
export const fmtDist = (n) => (miles(n) < 0.1 ? 'under 0.1 mi' : miles(n).toFixed(1) + ' mi');

export async function getJSON(url, opts = {}) {
  const r = await fetch(url, opts);
  if (!r.ok) throw new Error(`${r.status} ${url.split('?')[0]}`);
  return r.json();
}
/** sessionStorage cache with max age */
export function cached(key, maxMs, fn) {
  try { const c = JSON.parse(sessionStorage.getItem(key) || 'null'); if (c && Date.now() - c.at < maxMs) return Promise.resolve(c.d); } catch (e) {}
  return fn().then((d) => { try { sessionStorage.setItem(key, JSON.stringify({ at: Date.now(), d })); } catch (e) {} return d; });
}
export function lsGet(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } }
export function lsSet(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) {} }
export const debounce = (fn, ms) => { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; };
export const round1 = (v) => (Math.round(v * 10) / 10).toFixed(1);
