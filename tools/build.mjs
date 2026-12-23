// Build: bundle src/main.js with esbuild and inline it and the CSS into one self-contained index.html.
// Usage: node tools/build.mjs           writes index.html with a new build time
//        node tools/build.mjs --check   writes nothing; rebuilds with the build time already in index.html
//                                       and fails if the committed page does not match the source
// Needs esbuild at the version pinned in package.json: run npm install once. A different esbuild version
// can minify differently, so --check names the version it used when it fails.
import { build, version as esbuildVersion } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const CHECK = process.argv.includes('--check');
const STAMP_RE = /\d{4}-\d{2}-\d{2} \d{2}:\d{2} UTC/g;

function committedStamp() {
  let html;
  try { html = readFileSync('index.html', 'utf8'); } catch (e) { fail('index.html not found.'); }
  const found = [...new Set(html.match(STAMP_RE) || [])];
  if (found.length !== 1) fail(`Expected one build time in index.html, found ${found.length} (${found.join(', ') || 'none'}).`);
  return { html, stamp: found[0] };
}

function fail(msg) { console.error(`Build check failed: ${msg}`); process.exit(1); }

async function render(stamp) {
  const r = await build({ define: { __BUILD__: JSON.stringify(stamp) }, entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, target: ['es2020', 'safari15'], write: false, loader: { '.json': 'json' }, legalComments: 'none' });
  const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
  // Inter (SIL Open Font License, src/fonts/Inter-OFL.txt), the Figma typeface, embedded so it works offline
  const inter = readFileSync('src/fonts/inter-latin-wght-normal.woff2').toString('base64');
  const css = `@font-face{font-family:Inter;font-style:normal;font-weight:100 900;font-display:swap;src:url(data:font/woff2;base64,${inter}) format('woff2')}\n` + readFileSync('src/styles.css', 'utf8');
  return readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
}

if (CHECK) {
  const { html, stamp } = committedStamp();
  const fresh = await render(stamp);
  if (fresh !== html) {
    let i = 0; while (i < fresh.length && fresh[i] === html[i]) i++;
    fail(`index.html does not match the source (build time ${stamp}, esbuild ${esbuildVersion}). First difference at character ${i}: committed "${html.slice(i, i + 60)}" vs source "${fresh.slice(i, i + 60)}". Rebuild with node tools/build.mjs and commit the result.`);
  }
  console.log(`Build check passed: index.html matches the source (build time ${stamp}, esbuild ${esbuildVersion}).`);
} else {
  const html = await render(new Date().toISOString().slice(0, 16).replace('T', ' ') + ' UTC');
  writeFileSync('index.html', html);
  console.log(`index.html written (${(html.length / 1024).toFixed(0)} KB)`);
}
