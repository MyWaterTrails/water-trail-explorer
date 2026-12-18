// Bottom sheet with three states (Full Map, Partial, Expanded). One element moved with a GPU transform; it follows
// the finger while dragging and settles on the nearest state, or the next one in the direction of a fast flick.
import { S, set } from '../store.js';
import { $ } from '../util.js';
import { I } from '../icons.js';

const sheet = () => $('#sheet');
const ORDER = ['map', 'partial', 'expanded'];
let dragging = null, onChange = () => {};

const navH = () => (innerWidth >= 900 ? 0 : $('#nav').offsetHeight || 72);
function h(sel) { const e = $(sel); return e ? e.offsetHeight + (parseFloat(getComputedStyle(e).marginTop) || 0) + (parseFloat(getComputedStyle(e).marginBottom) || 0) : 0; }
/** Visible height of the sheet for a state, measured from the content so it fits any width or text size. */
export function visible(state) {
  const H = innerHeight, grab = 28;
  if (state === 'expanded') return H - Math.max(10, parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sat')) || 10);
  const time = h('#dock .timerow') + h('#dock .scrub') + 10;
  if (state === 'map') return grab + time + 6 + navH();
  return Math.min(H * 0.62, grab + h('#dock .locrow') + time + h('#dock .readings') + 16 + navH());
}
const yFor = (state) => innerHeight - visible(state);

export function place(state, animate = true) {
  const el = sheet(), desk = innerWidth >= 900;
  el.classList.toggle('anim', animate && !desk);
  el.dataset.state = state; document.body.dataset.sheet = state;
  // desktop: the panel keeps its place at the top left and changes size (full, summary, slim bar); no sliding
  requestAnimationFrame(() => { if (!desk) el.style.setProperty('--y', yFor(state) + 'px'); onChange(state, desk ? 0 : visible(state)); });
  const grab = $('#grab');
  grab.setAttribute('aria-label', state === 'map' ? 'Show conditions' : state === 'partial' ? 'Show detailed conditions' : 'Show the map');
  // Less on the left, More on the right, one step each (owner decision, Dec 18); dragging still works
  const less = $('#s-less'), more = $('#s-more');
  $('#s-title').hidden = state !== 'map'; less.hidden = state === 'map'; more.hidden = state === 'expanded';
  less.setAttribute('aria-label', state === 'expanded' ? 'Show less: back to the summary' : 'Show less: map only');
  more.setAttribute('aria-label', state === 'map' ? 'Show more: conditions summary' : 'Show more: detailed conditions');
}

export function initSheet(changed) {
  onChange = changed;
  const el = sheet(), grab = $('#grab');
  grab.addEventListener('click', () => { if (dragging?.moved) return; const i = ORDER.indexOf(S.sheet); set({ sheet: S.sheet === 'expanded' ? 'partial' : ORDER[i + 1] }); });
  grab.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowUp') { e.preventDefault(); set({ sheet: ORDER[Math.min(2, ORDER.indexOf(S.sheet) + 1)] }); }
    if (e.key === 'ArrowDown') { e.preventDefault(); set({ sheet: ORDER[Math.max(0, ORDER.indexOf(S.sheet) - 1)] }); }
  });
  const less = $('#s-less'), more = $('#s-more');
  less.innerHTML = `${I.down}<span>Less</span>`; more.innerHTML = `<span>More</span>${I.up}`;
  less.onclick = () => set({ sheet: ORDER[Math.max(0, ORDER.indexOf(S.sheet) - 1)] });
  more.onclick = () => set({ sheet: ORDER[Math.min(2, ORDER.indexOf(S.sheet) + 1)] });

  const start = (e, fromScroll) => {
    if (innerWidth >= 900) return;
    const y0 = parseFloat(getComputedStyle(el).getPropertyValue('--y')) || yFor(S.sheet);
    dragging = { y: e.clientY, y0, t: performance.now(), v: 0, last: e.clientY, moved: false, fromScroll, id: e.pointerId };
  };
  const move = (clientY) => {
    if (!dragging) return false;
    const dy = clientY - dragging.y;
    if (!dragging.moved && Math.abs(dy) < 6) return false;
    if (!dragging.moved) { dragging.moved = true; el.classList.remove('anim'); }
    const now = performance.now(); dragging.v = (clientY - dragging.last) / Math.max(1, now - dragging.t); dragging.t = now; dragging.last = clientY;
    const minY = yFor('expanded'), maxY = yFor('map');
    let y = dragging.y0 + dy; if (y < minY) y = minY - (minY - y) * 0.25; if (y > maxY) y = maxY + (y - maxY) * 0.25;
    el.style.setProperty('--y', y + 'px');
    return true;
  };
  const end = () => {
    if (!dragging) return; const d = dragging; setTimeout(() => { if (dragging === d) dragging = null; }, 0);
    if (!d.moved) return;
    const y = parseFloat(getComputedStyle(el).getPropertyValue('--y'));
    const ys = ORDER.map((s) => ({ s, y: yFor(s) }));
    let target = ys.reduce((a, b) => (Math.abs(b.y - y) < Math.abs(a.y - y) ? b : a)).s;
    if (Math.abs(d.v) > 0.5) { const i = ORDER.indexOf(S.sheet); target = ORDER[Math.max(0, Math.min(2, d.v < 0 ? i + 1 : i - 1))]; }
    if (target === S.sheet) place(target); else set({ sheet: target });
  };
  // Drag from the handle or the dock (not from its controls), and from the expanded content when scrolled to the top.
  const dragZone = (e) => !e.target.closest('button:not(#grab),input,a,.scrub,.readings,.ctrl,select,[role=slider]');
  for (const zone of [grab, $('#dock'), $('.sheet-acts')]) {
    zone.addEventListener('pointerdown', (e) => { if (!dragZone(e)) return; start(e); zone.setPointerCapture?.(e.pointerId); });
    zone.addEventListener('pointermove', (e) => { if (dragging && dragging.id === e.pointerId) move(e.clientY); });
    zone.addEventListener('pointerup', end); zone.addEventListener('pointercancel', end);
  }
  const exp = $('#exp');
  let ty = null;
  exp.addEventListener('touchstart', (e) => { ty = e.touches[0].clientY; if (exp.scrollTop <= 0) start({ clientY: ty, pointerId: 'touch' }, true); else dragging = null; }, { passive: true });
  exp.addEventListener('touchmove', (e) => {
    if (!dragging || !dragging.fromScroll) return;
    const y = e.touches[0].clientY;
    if (!dragging.moved && y < dragging.y) { dragging = null; return; } // scrolling content up
    if (move(y)) e.preventDefault();
  }, { passive: false });
  exp.addEventListener('touchend', end);
  addEventListener('resize', () => place(S.sheet, false));
}
