// Sunrise and sunset (Predicted, computed): NOAA solar position approximation, accurate to about a minute.
export function sunTimes(day, lat, lon) {
  const rad = Math.PI / 180, J = day / 864e5 + 2440587.5, n = Math.round(J - 2451545 - 0.0009 + lon / 360);
  const Js = 2451545 + 0.0009 - lon / 360 + n, M = (357.5291 + 0.98560028 * (Js - 2451545)) % 360;
  const C = 1.9148 * Math.sin(M * rad) + 0.02 * Math.sin(2 * M * rad) + 0.0003 * Math.sin(3 * M * rad);
  const lam = (M + C + 180 + 102.9372) % 360, Jt = Js + 0.0053 * Math.sin(M * rad) - 0.0069 * Math.sin(2 * lam * rad);
  const dec = Math.asin(Math.sin(lam * rad) * Math.sin(23.44 * rad));
  const h = Math.acos((Math.sin(-0.833 * rad) - Math.sin(lat * rad) * Math.sin(dec)) / (Math.cos(lat * rad) * Math.cos(dec))) / rad;
  const toMs = (j) => (j - 2440587.5) * 864e5;
  return { rise: toMs(Jt - h / 360), set: toMs(Jt + h / 360) };
}
