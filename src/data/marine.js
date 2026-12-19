// NWS Coastal Waters Forecast (owner decision, Dec 19): written by NWS forecasters (New York office, Upton NY) for each
// marine zone, by period. It is the official marine forecast for the harbor, so it leads the Swell & Wave Energy card
// in place of the gridded wave cells, whose whole-foot values read 0 ft in the harbor while forecasters said 1 to 2 ft.
import { waveEnergyKJ } from './waves.js';

const WD = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];

/** One period's text, e.g. "NW winds 5 to 10 kt. Waves 1 to 2 ft. Wave Detail: SW 2 ft at 2 seconds."
 *  kind is 'Waves' (harbor and sound zones) or 'Seas' (ocean zones). Each wave train in the detail adds energy. */
export function parseMarinePeriod(text) {
  const t = String(text || '');
  const m = /\b(Waves|Seas)\s+([^.]*?)\.(?:\s|$)/.exec(t);
  const wd = /Wave Detail:\s*([^.]*)\./.exec(t);
  const detail = [];
  // the conditions at the start of the period: "SE 2 ft at 11 seconds, becoming SW 5 ft at 5 seconds" stops at "becoming"
  if (wd) for (const part of wd[1].split(/,?\s*(?:becoming|then)\b/i)[0].split(/\s+and\s+/)) {
    const d = /^([NESW]{1,3})\s+(\d+(?:\.\d+)?)\s*ft at\s+(\d+(?:\.\d+)?)\s*seconds?/i.exec(part.trim());
    if (d) detail.push({ dir: d[1].toUpperCase(), ft: +d[2], s: +d[3] });
  }
  const es = detail.map((d) => waveEnergyKJ(d.ft, d.s)).filter((v) => v != null);
  const wind = /^([^.]*?\bkt\b[^.]*)\./.exec(t);
  return { kind: m ? m[1] : null, waves: m ? m[2].trim() : null, detail, energy: es.length ? es.reduce((a, b) => a + b, 0) : null, wind: wind ? wind[1].trim() : null };
}

/** The local day (0 = the day the forecast was issued) and whether it is a night period, from the period name:
 *  "Rest Of Today", "This Afternoon", "Tonight", "Overnight", "Sun", "Sun Night", "Monday Night". */
export function periodDay(name, issued) {
  const n = String(name || '').toLowerCase();
  const night = /night|overnight|tonight/.test(n);
  if (/today|this afternoon|tonight|overnight|this evening/.test(n)) return { day: 0, night };
  const k = WD.indexOf(n.slice(0, 3));
  if (k < 0) return { day: null, night };
  const d0 = new Date(issued).getDay();
  return { day: ((k - d0 + 7) % 7) || 7, night };
}
