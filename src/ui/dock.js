// The dock: location header with Return to Reference, the time row (time, Now, Next slack, date, desktop Play),
// the hourly scrubber with published Slack marks, and the four readings (Current, Wind, Tide Height, Weather).
import { S, set, loc, isAway, viewT, dayHours, dayStart, primaryStation, pred, tidalOnly } from '../store.js';
import { currentReading, tideReading, wxReading } from '../reading.js';
import { I, wxIcon } from '../icons.js';
import { $, esc, timeLabel, hourLabel, dateLabel, card, clamp, HOUR, weekday } from '../util.js';

let playTimer = null;
const dash = '—';

export function initDock(actions) {
  const d = $('#dock');
  d.innerHTML = `
  <div class="locrow"><div class="nm"><h1 id="loc-name"></h1><p id="loc-sub"></p></div><button class="retbtn" id="d-ret" data-state="at" aria-disabled="true">${I.flag}</button></div>
  <div class="timerow"><output id="t-label" class="num" aria-live="polite"></output>
    <button class="pill" id="t-now">Now</button><button class="pill slack" id="t-slack" hidden></button><span class="grow"></span>
    <button class="pill" id="play" aria-label="Play through the day">${I.play}</button>
    <button class="pill" id="t-date" aria-haspopup="dialog"><span></span>${I.down.replace('class="i"', 'class="i" style="width:14px;height:14px"')}</button></div>
  <div class="scrub" id="scrub"><div class="track"></div><div class="fill"></div><div class="evs"></div><div class="thumb"></div>
    <input type="range" id="t-range" min="0" max="23" step="1" aria-label="Selected hour"></div>
  <div class="ticks" id="ticks" aria-hidden="true"></div>
  <div class="readings partial-only" id="readings">
    <button class="reading" data-go="current"></button><button class="reading" data-go="wind"></button>
    <button class="reading" data-go="tide"></button><button class="reading" data-go="weather"></button></div>
  <p class="srcnote partial-only" id="srcnote"></p>`;
  $('#d-ret').onclick = () => { if (isAway()) actions.returnToRef(); };
  $('#t-now').onclick = () => { stopPlay(); set({ t: null, exact: false, day: 0 }); };
  $('#t-slack').onclick = (e) => { const t = +e.currentTarget.dataset.t; if (t) actions.inspectEvent(t); };
  $('#t-date').onclick = () => actions.openDate();
  $('#play').onclick = () => (playTimer ? stopPlay() : startPlay());
  for (const b of d.querySelectorAll('[data-go]')) b.onclick = () => actions.expandTo(b.dataset.go);
  const range = $('#t-range');
  range.addEventListener('input', () => { stopPlay(); toIndex(+range.value); });
  const scrub = $('#scrub');
  let drag = false;
  const at = (e) => { const r = scrub.getBoundingClientRect(), n = dayHours().length; toIndex(Math.round(clamp((e.clientX - r.left) / r.width, 0, 1) * (n - 1))); };
  scrub.addEventListener('pointerdown', (e) => {
    if (e.target.closest('.ev')) return; // a Slack mark is an explicit event inspection
    drag = true; scrub.classList.add('drag'); scrub.setPointerCapture(e.pointerId); stopPlay(); at(e); e.preventDefault(); e.stopPropagation();
  });
  scrub.addEventListener('pointermove', (e) => { if (drag) at(e); });
  for (const n of ['pointerup', 'pointercancel', 'lostpointercapture']) scrub.addEventListener(n, () => { drag = false; scrub.classList.remove('drag'); });
  scrub.addEventListener('click', (e) => { const b = e.target.closest('.ev'); if (b) actions.inspectEvent(+b.dataset.t); });
}

function toIndex(i) {
  const hrs = dayHours(); i = clamp(i, 0, hrs.length - 1);
  const t = S.day === 0 && i === 0 ? null : hrs[i];
  if (t !== S.t || S.exact) set({ t, exact: false });
}
function startPlay() { $('#play').innerHTML = I.pause; playTimer = setInterval(() => { const hrs = dayHours(), i = hrs.indexOf(S.t ?? hrs[0]); if (i >= hrs.length - 1) return stopPlay(); toIndex(i + 1); }, 900); }
function stopPlay() { clearInterval(playTimer); playTimer = null; const p = $('#play'); if (p) p.innerHTML = I.play; }

export function renderDock() {
  const p = loc(), T = viewT(), hrs = dayHours();
  $('#loc-name').textContent = p.name; $('#loc-sub').textContent = p.sub || '';
  const ret = $('#d-ret'), away = isAway();
  ret.dataset.state = away ? 'away' : 'at'; ret.setAttribute('aria-disabled', String(!away));
  ret.setAttribute('aria-label', away ? `Return to ${S.ref.name}` : `At reference: ${S.ref.name}`); ret.title = ret.getAttribute('aria-label');
  // time row
  const now = S.t == null && S.day === 0;
  $('#t-label').textContent = (S.exact ? 'Slack ' : '') + timeLabel(T);
  $('#t-label').setAttribute('aria-label', (now ? 'Now, ' : S.exact ? 'Published slack, ' : 'Showing ') + timeLabel(T));
  $('#t-now').setAttribute('aria-pressed', String(now)); $('#t-now').setAttribute('aria-label', now ? 'Showing now' : 'Return to now');
  $('#t-date span').textContent = S.day === 0 ? 'Today' : S.day === 1 ? 'Tomorrow' : dateLabel(dayStart());
  $('#t-date').setAttribute('aria-label', 'Choose date, ' + (S.day === 0 ? 'today' : dateLabel(dayStart())));
  // scrubber
  const n = hrs.length, range = $('#t-range');
  range.max = Math.max(0, n - 1);
  const frac = n < 2 ? 0 : clamp((T - hrs[0]) / (hrs[n - 1] - hrs[0]), 0, 1);
  range.value = Math.round(frac * (n - 1));
  range.setAttribute('aria-valuetext', `${S.day === 0 ? 'Today' : dateLabel(dayStart())} ${timeLabel(T)}`);
  $('#scrub .thumb').style.left = frac * 100 + '%'; $('#scrub .fill').style.width = frac * 100 + '%';
  // published Slack marks for the primary station, within the scrubber's span
  const st = primaryStation(p), pr = st && pred(st);
  const slacks = pr && n > 1 ? pr.events.filter((e) => e.ty === 'slack' && e.t >= hrs[0] && e.t <= hrs[n - 1]) : [];
  const evs = $('#scrub .evs'), html = slacks.map((e) => `<button class="ev" data-t="${e.t}" style="left:${((e.t - hrs[0]) / (hrs[n - 1] - hrs[0])) * 100}%" aria-label="Show published slack at ${timeLabel(e.t)}, ${esc(st.name)}"></button>`).join('');
  if (evs.innerHTML !== html) evs.innerHTML = html;
  const nx = pr ? pr.events.find((e) => e.ty === 'slack' && e.t > (S.exact ? T : T + 60e3) && e.t < hrs[n - 1] + 12 * HOUR) : null;
  const chip = $('#t-slack');
  if (nx) { chip.hidden = false; chip.dataset.t = nx.t; chip.innerHTML = `<i class="sl" aria-hidden="true"></i>${S.exact ? '' : '<span class="wide">Next slack</span><span class="narrow">Slack</span> '}<b class="num">${timeLabel(nx.t)}</b>`; chip.setAttribute('aria-label', `Show next published slack, ${timeLabel(nx.t)} ${weekday(nx.t)}, ${st.name}`); }
  else chip.hidden = true;
  // ticks every 3 or 6 hours
  const tk = []; if (n > 1) { const step = n > 12 ? 6 : 3; for (const t of hrs) { const hh = new Date(t).getUTCHours(); if (t === hrs[0] || (Math.round((t - dayStart()) / HOUR) % step === 0)) tk.push(`<span style="left:${((t - hrs[0]) / (hrs[n - 1] - hrs[0])) * 100}%">${t === hrs[0] && S.day === 0 ? 'Now' : hourLabel(t)}</span>`); } }
  $('#ticks').innerHTML = tk.join('');
  renderReadings(T);
}

function renderReadings(T) {
  const cr = currentReading(T), tr = tideReading(T), wr = wxReading(T), far = tidalOnly();
  const put = (k, label, icon, v, c) => { const b = $(`#readings [data-go=${k}]`); const html = `<span class="lb">${icon}${label}</span><span class="v">${v}</span><span class="c">${c}</span>`; if (b.innerHTML !== html) b.innerHTML = html; b.setAttribute('aria-label', `${label} ${b.querySelector('.v').textContent}, ${b.querySelector('.c').textContent}. Open details`); };
  // Current
  const c = cr.primary;
  if (c) {
    const sp = (c.kt < 0.05 ? '&lt;0.1' : c.kt.toFixed(1));
    const ph = c.type === 'slack' ? '<b>Slack</b>' : c.type ? `<b>${c.type === 'flood' ? 'Flood' : 'Ebb'}</b> · ${card(c.dir)}` : `Toward ${card(c.dir)} · model`;
    put('current', 'Current', I.current, c.type === 'slack' ? '0 <small>kt</small>' : `${c.estimated ? '≈ ' : ''}${sp} <small>kt</small>`, ph);
  } else put('current', 'Current', I.current, dash, cr.loading ? 'Loading' : cr.station && cr.station.type === 'S' ? 'Event times only' : 'No prediction');
  // Wind
  if (far) put('wind', 'Wind', I.wind, dash, 'Forecast to 7 days');
  else if (wr.wind != null) put('wind', 'Wind', I.wind, `${Math.round(wr.wind)} <small>mph</small>`, `From ${card(wr.dir)}${wr.gust != null && wr.gust > wr.wind + 1 ? ` · G${Math.round(wr.gust)}` : ''}`);
  else put('wind', 'Wind', I.wind, dash, wr.loading ? 'Loading' : 'No forecast');
  // Tide Height
  if (tr.v) put('tide', 'Tide Height', I.tide, `${tr.v.estimated ? '≈ ' : ''}${tr.v.h.toFixed(1)} <small>ft</small>`, tr.v.rising ? 'Rising' : 'Falling');
  else put('tide', 'Tide Height', I.tide, dash, tr.loading ? 'Loading' : 'No prediction');
  // Weather
  if (far) put('weather', 'Weather', I.weather, dash, 'Forecast to 7 days');
  else if (wr.temp != null) put('weather', 'Weather', wxIcon(wr.text, wr.day).replace('class="i"', 'class="i" style="width:14px;height:14px"'), `${Math.round(wr.temp)}° <small>F</small>`, esc(wr.text || (wr.pop != null ? `Rain ${Math.round(wr.pop)}%` : '')));
  else put('weather', 'Weather', I.weather, dash, wr.loading ? 'Loading' : 'No forecast');
  const src = [];
  if (c) src.push(c.src.kind === 'model' ? 'Current: NOAA harbor model' : `Current: NOAA ${esc(cr.station.name)}`);
  if (tr.station) src.push(`Tide Height: NOAA ${esc(tr.station.name)}`);
  if (wr.w) src.push('Wind, Weather: NWS forecast grid');
  $('#srcnote').innerHTML = src.join(' · ') + (src.length ? ' · ≈ estimated' : '');
}
