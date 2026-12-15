// Build: bundle src/main.js with esbuild and inline it and the CSS into one self-contained index.html.
// Usage: node tools/build.mjs   (needs esbuild: npm i --no-save esbuild, or NODE_PATH to an install)
import { build } from 'esbuild';
import { readFileSync, writeFileSync } from 'node:fs';

const r = await build({ entryPoints: ['src/main.js'], bundle: true, format: 'iife', minify: true, target: ['es2020', 'safari15'], write: false, loader: { '.json': 'json' }, legalComments: 'none' });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script');
const css = readFileSync('src/styles.css', 'utf8');
const html = readFileSync('src/index.html', 'utf8').replace('/*CSS*/', () => css).replace('/*JS*/', () => js);
writeFileSync('index.html', html);
console.log(`index.html written (${(html.length / 1024).toFixed(0)} KB)`);
