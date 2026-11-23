// Upload dist/ to the SITE KV namespace that the tripbook Worker serves. Run `npm run build` first.
// Needs wrangler and a Cloudflare API token (CLOUDFLARE_API_TOKEN) with Workers KV edit access.
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, relative, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), DIST = join(ROOT, 'dist');
const walk = d => readdirSync(d).flatMap(f => statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : [join(d, f)]);
const items = walk(DIST).filter(f => !f.endsWith('_headers')).map(f => ({ key: relative(DIST, f).split('\\').join('/'), value: readFileSync(f).toString('base64'), base64: true }));
const file = join(tmpdir(), `tripbook-kv-${Date.now()}.json`);
writeFileSync(file, JSON.stringify(items));
const wrangler = process.env.WRANGLER || 'wrangler';
const run = extra => execFileSync(wrangler, ['kv', 'bulk', 'put', file, '--binding', 'SITE', ...extra], { cwd: join(ROOT, 'server'), stdio: ['ignore', 'inherit', 'pipe'] });
try { run(['--remote']); } // wrangler 4 needs --remote to write to Cloudflare (not the local dev store)
catch (e) { if (!String(e.stderr).includes('remote')) { process.stderr.write(e.stderr || ''); throw e; } run([]); } // wrangler 3: remote is the default
console.log(`Uploaded ${items.length} files: ${items.map(i => i.key).join(', ')}`);
