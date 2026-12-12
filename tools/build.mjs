// Build TripBook:
//   dist/                 the website: index.html with Leaflet, styles.css, shell.js and app.js inlined, plus the service worker, manifest and icons.
// Trips are not part of the build: they live on the server (server/api.js) and load after sign-in.
import { readFileSync, writeFileSync, readdirSync, mkdirSync, rmSync, copyFileSync, statSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WEB = join(ROOT, 'web'), DIST = join(ROOT, 'dist');
// Bricolage Grotesque (display) and Figtree (text), variable, SIL Open Font License (tools/vendor/fonts/OFL-*.txt),
// inlined so the app has its type offline.
const face = (family, file, weights) => `@font-face{font-family:"${family}";font-style:normal;font-weight:${weights};font-display:swap;src:url(data:font/woff2;base64,${readFileSync(join(ROOT, 'tools/vendor/fonts', file)).toString('base64')}) format("woff2")}`;
const fonts = () => [face('Bricolage Grotesque', 'bricolage-grotesque-latin-wght-normal.woff2', '200 800'), face('Figtree', 'figtree-latin-wght-normal.woff2', '300 900')].join('\n') + '\n';
// Airports' time zones (shared with the app: app/src/core/airportTz.js), for flight times, which are local to the departure airport.
const airportTz = () => readFileSync(join(ROOT, 'app/src/core/airportTz.js'), 'utf8').replace(/^\/\/.*\n/gm, '').replace('export default ', 'const AIRPORT_TZ = ') + '\n';
const html = readFileSync(join(WEB, 'index.html'), 'utf8')
  .replace('/*LEAFLET_CSS*/', () => readFileSync(join(ROOT, 'tools/vendor/leaflet.min.css'), 'utf8'))
  .replace('/*LEAFLET_JS*/', () => readFileSync(join(ROOT, 'tools/vendor/leaflet.min.js'), 'utf8'))
  .replace('/*STYLES*/', () => fonts() + readFileSync(join(WEB, 'styles.css'), 'utf8'))
  .replace('/*SHELL_JS*/', () => readFileSync(join(WEB, 'shell.js'), 'utf8'))
  .replace('/*APP_JS*/', () => airportTz() + readFileSync(join(WEB, 'app.js'), 'utf8'));
for (const m of ['/*LEAFLET_CSS*/', '/*LEAFLET_JS*/', '/*STYLES*/', '/*SHELL_JS*/', '/*APP_JS*/']) if (html.includes(m)) throw new Error('placeholder left: ' + m);

rmSync(DIST, { recursive: true, force: true }); mkdirSync(DIST, { recursive: true });
writeFileSync(join(DIST, 'index.html'), html);
for (const f of readdirSync(WEB)) if (!['index.html', 'styles.css', 'shell.js', 'app.js'].includes(f)) copyFileSync(join(WEB, f), join(DIST, f));
console.log(`dist/index.html ${(statSync(join(DIST, 'index.html')).size / 1024).toFixed(0)} KB written`);
