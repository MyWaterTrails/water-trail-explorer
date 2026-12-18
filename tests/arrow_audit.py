"""Live audit: every current arrow (station and harbor model) and its speed badge must sit on clear water, with no
pier, building, sand or land under it. Live NOAA, harbor model and basemap; no fixtures.
Usage: python3 tests/arrow_audit.py [shots]"""
import asyncio, json, pathlib, sys
from playwright.async_api import async_playwright

BASE = pathlib.Path('index.html').resolve().as_uri()
VIEWS = [  # name, lat, lon, zoom
    ('Owner screenshot: Brooklyn piers', 40.6935, -74.0035, 15.6),
    ('Brooklyn Bridge Park piers', 40.6960, -74.0010, 15.2),
    ('Battery and Governors Island', 40.6990, -74.0180, 14.6),
    ('Brooklyn Bridge, East River', 40.7060, -73.9930, 15.0),
    ('Hell Gate', 40.7800, -73.9300, 14.4),
    ('Newtown Creek mouth', 40.7370, -73.9620, 15.0),
    ('Upper Bay, Liberty Island', 40.6900, -74.0450, 14.2),
    ('Wide view', 40.6900, -74.0100, 12.5),
    ('Buttermilk Channel and Red Hook', 40.6830, -74.0130, 14.6),
    ('Harbor overview', 40.6900, -74.0200, 13.0),
    ('East River, Manhattan side', 40.7300, -73.9700, 14.2),
    ('Hudson River piers', 40.7400, -74.0130, 14.5),
    ('Kill Van Kull', 40.6440, -74.1000, 14.0),
    ('Harlem River and Spuyten Duyvil', 40.8700, -73.9200, 14.2),
    ('Jamaica Bay inlet', 40.5700, -73.8900, 13.6),
]

AUDIT = r"""() => {
  const map = window.__mwt.getMap(), cr = map.getContainer().getBoundingClientRect();
  const L = map.getStyle().layers.filter(l => l.type !== 'symbol');
  const water = L.filter(l => l['source-layer'] === 'water' || l['source-layer'] === 'waterway').map(l => l.id);
  const land = L.filter(l => ['building','aeroway','transportation','landcover','landuse','park'].includes(l['source-layer'])).map(l => l.id);
  const res = [];
  for (const el of document.querySelectorAll('.mk.cur')) {
    if (getComputedStyle(el).visibility === 'hidden' || el.classList.contains('off')) continue;
    const er = [el.querySelector('.arw'), el.querySelector('.lbl')].filter(Boolean).map(p => p.getBoundingClientRect());
    if (er.some(r => r.left < cr.left || r.top < cr.top || r.right > cr.right || r.bottom > cr.bottom - 160)) continue; // judged only when fully on the visible map
    const parts = [el.querySelector('.arw'), el.querySelector('.lbl')].filter(Boolean);
    let bad = [];
    for (const p of parts) {
      const r = p.getBoundingClientRect(); if (!r.width) continue;
      const x0 = r.left - cr.left, y0 = r.top - cr.top, x1 = x0 + r.width, y1 = y0 + r.height;
      if (x1 < 0 || y1 < 0 || x0 > cr.width || y0 > cr.height) continue;
      const inset = p.classList.contains('arw') ? r.width * 0.2 : 0; // arrow box corners are empty (rotated arrow)
      for (let y = y0 + inset; y <= y1 - inset + 0.1; y += Math.max(3, (y1 - y0 - 2 * inset) / 5))
        for (let x = x0 + inset; x <= x1 - inset + 0.1; x += Math.max(3, (x1 - x0 - 2 * inset) / 8)) {
          if (x < 2 || y < 2 || x > cr.width - 2 || y > cr.height - 2) continue;
          const fs = map.queryRenderedFeatures([x, y], { layers: [...water, ...land] });
          const w = fs.some(f => f.sourceLayer === 'water' || f.sourceLayer === 'waterway');
          const l = fs.filter(f => !(f.sourceLayer === 'water' || f.sourceLayer === 'waterway'))
                      .filter(f => !(f.sourceLayer === 'transportation' && (f.properties.brunnel === 'bridge' || f.properties.class === 'ferry' || !/Polygon/.test(f.geometry.type))))
                      .filter(f => !(f.sourceLayer === 'park')); // park polygons extend over water near shore; land is the test
          if (!w || l.length) bad.push((p.classList.contains('arw') ? 'arrow' : 'badge') + ':' + (!w ? 'no water' : l[0].sourceLayer + '/' + (l[0].properties.class || '')));
        }
    }
    res.push({ tier: el.dataset.tier, model: el.classList.contains('model'), label: (el.querySelector('.lbl') || {}).textContent, tight: el.classList.contains('tight'), bad: [...new Set(bad)] });
  }
  return res;
}"""


async def main():
    shots = 'shots' in sys.argv
    async with async_playwright() as p:
        b = await p.chromium.launch(args=['--no-sandbox', '--use-gl=swiftshader', '--enable-unsafe-swiftshader'])
        ctx = await b.new_context(viewport={'width': 393, 'height': 852}, device_scale_factor=2, timezone_id='America/New_York')
        pg = await ctx.new_page(); errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        await pg.goto(BASE + '#explore'); await pg.wait_for_timeout(9000)
        await pg.evaluate("() => window.__mwt.set({ sheet: 'map' })"); await pg.wait_for_timeout(800)
        total = clean = 0
        for name, lat, lon, z in VIEWS:
            await pg.evaluate(f"() => window.__mwt.getMap().jumpTo({{center:[{lon},{lat}], zoom:{z}}})")
            await pg.wait_for_function("() => { const m = window.__mwt.getMap(); return m.areTilesLoaded() && !m.isMoving(); }", timeout=30000)
            await pg.wait_for_timeout(2500)
            r = await pg.evaluate(AUDIT)
            bad = [x for x in r if any(b.startswith('arrow') for b in x['bad'])]
            badge = [x for x in r if x['bad'] and x not in bad]
            total += len(r); clean += len(r) - len(bad)
            print(f"{name}: {len(r)} arrows, {len(bad)} arrows touching land, {len(badge)} badges over land (narrow water)" + ''.join(f"\n    {'model' if x['model'] else 'station'} {x['label']} tier {x['tier']}{' (no clear spot nearby)' if x['tight'] else ''}: {', '.join(x['bad'][:3])}" for x in bad + badge))
            if shots: await pg.screenshot(path=f"tests/out/audit-{name.split()[0].lower()}.png")
        print(f"TOTAL {clean}/{total} arrows clear of land (arrow itself); page errors: {len(errs)}")
        await b.close()

if __name__ == '__main__': asyncio.run(main())
