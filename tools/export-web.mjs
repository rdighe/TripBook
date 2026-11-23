// Copy the built web app (dist/) into another site's folder, e.g. foodscape.blog's Firebase Hosting:
//   npm run build && node tools/export-web.mjs ../foodscape.blog/public/travel
// The app works out its folder from the page address (/travel/ there, / on tripbook.rohandighe1.workers.dev) and
// calls the TripBook server directly; that site's origin must be listed in ALLOWED_ORIGINS in server/wrangler.toml.
import { readdirSync, copyFileSync, mkdirSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), DIST = join(ROOT, 'dist');
const dest = process.argv[2] ? resolve(process.argv[2]) : null;
if (!dest) { console.error('usage: node tools/export-web.mjs <folder>'); process.exit(1); }
if (!existsSync(join(DIST, 'index.html'))) { console.error('Build first: npm run build'); process.exit(1); }
mkdirSync(dest, { recursive: true });
const files = readdirSync(DIST).filter(f => f !== '_headers' && f !== 'google-return.html' && statSync(join(DIST, f)).isFile());
for (const f of files) copyFileSync(join(DIST, f), join(dest, f));
// Google sign-in returns to <folder>/auth/ (see GOOGLE_RETURN_PAGES in server/wrangler.toml).
mkdirSync(join(dest, 'auth'), { recursive: true });
copyFileSync(join(DIST, 'google-return.html'), join(dest, 'auth', 'index.html')); files.push('auth/index.html');
console.log(`Copied ${files.length} files to ${dest}: ${files.join(', ')}`);
