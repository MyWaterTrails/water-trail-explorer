// Moon phase (Predicted, computed; owner decision, Dec 19, from tester feedback). No data source: astronomy only.
//  - Illumination and waxing or waning: Meeus, Astronomical Algorithms, ch. 48 (low-precision phase angle).
//  - Times of full and new moon: Meeus ch. 49 with the main periodic terms, about a minute from the U.S. Naval
//    Observatory (checked: full moon 24 Dec 2026 01:28 UTC; new moon 9 Dec 2026 00:51 UTC).
// Full and new moon bring the month's largest tides and strongest currents (spring tides), which is why paddlers watch it.
const rad = Math.PI / 180;
const jd = (t) => t / 864e5 + 2440587.5;
const fromJd = (j) => (j - 2440587.5) * 864e5;
const DT = 69 / 86400; // TT minus UT, about 69 s in the 2020s

/** {illum: 0 to 1, waxing, name} at time t (ms). */
export function moonPhase(t) {
  const T = (jd(t) - 2451545) / 36525;
  const D = 297.8501921 + 445267.1114034 * T, M = 357.5291092 + 35999.0502909 * T, Mp = 134.9633964 + 477198.8675055 * T;
  const i = 180 - D - 6.289 * Math.sin(Mp * rad) + 2.1 * Math.sin(M * rad) - 1.274 * Math.sin((2 * D - Mp) * rad)
    - 0.658 * Math.sin(2 * D * rad) - 0.214 * Math.sin(2 * Mp * rad) - 0.11 * Math.sin(D * rad);
  const illum = (1 + Math.cos(i * rad)) / 2, waxing = ((D % 360) + 360) % 360 < 180;
  const name = illum < 0.03 ? 'New moon' : illum > 0.97 ? 'Full moon' : Math.abs(illum - 0.5) < 0.04 ? (waxing ? 'First quarter' : 'Last quarter')
    : illum < 0.5 ? (waxing ? 'Waxing crescent' : 'Waning crescent') : waxing ? 'Waxing gibbous' : 'Waning gibbous';
  return { illum, waxing, name };
}

function phaseJde(k, full) {
  const T = k / 1236.85, E = 1 - 0.002516 * T - 0.0000074 * T * T;
  const M = (2.5534 + 29.1053567 * k - 0.0000014 * T * T) * rad;
  const Mp = (201.5643 + 385.81693528 * k + 0.0107582 * T * T + 0.00001238 * T ** 3) * rad;
  const F = (160.7108 + 390.67050284 * k - 0.0016118 * T * T - 0.00000227 * T ** 3) * rad;
  const O = (124.7746 - 1.56375588 * k + 0.0020672 * T * T) * rad;
  const s = Math.sin;
  const c = full
    ? -0.40614 * s(Mp) + 0.17302 * E * s(M) + 0.01614 * s(2 * Mp) + 0.01043 * s(2 * F) + 0.00734 * E * s(Mp - M) - 0.00515 * E * s(Mp + M) + 0.00209 * E * E * s(2 * M)
    : -0.4072 * s(Mp) + 0.17241 * E * s(M) + 0.01608 * s(2 * Mp) + 0.01039 * s(2 * F) + 0.00739 * E * s(Mp - M) - 0.00514 * E * s(Mp + M) + 0.00208 * E * E * s(2 * M);
  const rest = -0.00111 * s(Mp - 2 * F) - 0.00057 * s(Mp + 2 * F) + 0.00056 * E * s(2 * Mp + M) - 0.00042 * s(3 * Mp) + 0.00042 * E * s(M + 2 * F)
    + 0.00038 * E * s(M - 2 * F) - 0.00024 * E * s(2 * Mp - M) - 0.00017 * s(O) - 0.00007 * s(Mp + 2 * M) + 0.00004 * s(2 * Mp - 2 * F) + 0.00004 * s(3 * M)
    + 0.00003 * s(Mp + M - 2 * F) + 0.00003 * s(2 * Mp + 2 * F) - 0.00003 * s(Mp + M + 2 * F) + 0.00003 * s(Mp - M + 2 * F) - 0.00002 * s(Mp - M - 2 * F)
    - 0.00002 * s(3 * Mp + M) + 0.00002 * s(4 * Mp);
  return 2451550.09766 + 29.530588861 * k + 0.00015437 * T * T - 0.00000015 * T ** 3 + c + rest;
}

/** The next full or new moon after t (ms): {kind: 'Full' | 'New', t}. */
export function nextFullOrNew(t) {
  const k0 = Math.floor(((jd(t) - 2451550.09766) / 29.530588861) - 1);
  const out = [];
  for (let k = k0; k < k0 + 3; k++) for (const full of [false, true]) {
    const tt = fromJd(phaseJde(k + (full ? 0.5 : 0), full) - DT);
    if (tt > t) out.push({ kind: full ? 'Full' : 'New', t: tt });
  }
  return out.sort((a, b) => a.t - b.t)[0];
}

/** A small moon icon lit like the sky: the right side waxing, the left side waning (northern hemisphere). */
export function moonIcon({ illum, waxing }, size = 15) {
  const r = 9, rx = Math.abs(1 - 2 * illum) * r, gib = illum > 0.5;
  const a = waxing ? 1 : 0, b = waxing ? (gib ? 1 : 0) : gib ? 0 : 1;
  const lit = illum < 0.02 ? '' : illum > 0.98 ? `<circle cx="12" cy="12" r="${r}" fill="currentColor"/>`
    : `<path d="M12 3A${r} ${r} 0 0 ${a} 12 21A${rx.toFixed(2)} ${r} 0 0 ${b} 12 3z" fill="currentColor"/>`;
  return `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="${r}" fill="none" stroke="currentColor" stroke-width="1.6"/>${lit}</svg>`;
}
