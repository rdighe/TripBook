// Import a trip from trips/<folder>/trip.json into a TripBook account.
//
//   TRIP_PASSWORD=... node tools/trip.mjs decrypt <folder>          # first: trip.json + docs-src/
//   node tools/import-trip.mjs <folder> <owner email> [email:role ...]
//
// The owner (and any extra people) must have signed in to TripBook once so their account exists.
// It also brings over changes made on phones with the original password-based page (legacy sync, which the
// trip's syncKey can read), and uploads docs-src/*.pdf as the trip's documents.
// Needs wrangler and a Cloudflare API token (CLOUDFLARE_API_TOKEN).
import { readFileSync, existsSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { webcrypto as crypto } from 'node:crypto';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..'), SERVER = join(ROOT, 'server');
const LOCAL = process.argv.includes('--local'); // test against `wrangler dev` data
const [folder, ownerEmail, ...extra] = process.argv.slice(2).filter(a => a !== '--local');
const TARGET = LOCAL ? '--local' : '--remote';
if (!folder || !ownerEmail) { console.error('usage: node tools/import-trip.mjs <folder> <owner email> [email:role ...]'); process.exit(1); }
const DIR = join(ROOT, 'trips', folder);
if (!existsSync(join(DIR, 'trip.json'))) { console.error(`trips/${folder}/trip.json not found; decrypt it first (tools/trip.mjs decrypt)`); process.exit(1); }

const wrangler = process.env.WRANGLER || join(ROOT, 'node_modules/.bin/wrangler');
const run = args => execFileSync(wrangler, args, { cwd: SERVER, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const q = s => `'${String(s).replace(/'/g, "''")}'`;
const sql = cmd => JSON.parse(run(['d1', 'execute', 'trip-sync', TARGET, '--json', '--command', cmd]))[0].results;

// Who gets the trip.
const people = [[ownerEmail, 'owner'], ...extra.map(x => x.split(':'))];
const users = [];
for (const [email, role] of people) {
  if (!['owner', 'editor', 'viewer'].includes(role)) throw new Error(`Unknown role for ${email}: ${role}`);
  const rows = sql(`SELECT user_id, name, email FROM users WHERE lower(email) = lower(${q(email)})`);
  if (!rows.length) { console.error(`No TripBook account for ${email} yet. Ask them to sign in once, then run this again.`); process.exit(1); }
  users.push({ ...rows[0], role });
}

// The trip document, without the old password-trip fields (members now come from accounts).
const src = JSON.parse(readFileSync(join(DIR, 'trip.json'), 'utf8'));
const { syncKey, syncUrl, users: _u, travelers: _t, ...doc } = src;
const tripId = [...crypto.getRandomValues(new Uint8Array(8))].map(b => b.toString(16).padStart(2, '0')).join('');
const now = Date.now();

// Changes already synced from phones through the legacy (encrypted) sync.
const states = [];
if (syncKey) {
  const hex = async t => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(t)))].map(b => b.toString(16).padStart(2, '0')).join('');
  const legacyTrip = (await hex('trip:' + syncKey)).slice(0, 32), token = await hex('auth:' + syncKey);
  const base = (syncUrl || 'https://tripbook.rohandighe1.workers.dev').replace(/\/$/, '');
  const r = await fetch(`${base}/v1/${legacyTrip}/state?since=0`, { headers: { 'X-Trip-Auth': token } });
  if (r.ok) {
    const key = await crypto.subtle.importKey('raw', Buffer.from(syncKey, 'base64'), 'AES-GCM', false, ['decrypt']);
    for (const st of (await r.json()).states) {
      try {
        const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: Buffer.from(st.iv, 'base64') }, key, Buffer.from(st.ct, 'base64'));
        states.push({ device: 'legacy-' + st.device, by: st.by || '', data: new TextDecoder().decode(pt) });
      } catch { console.warn('Skipped an unreadable legacy state'); }
    }
  }
}

const stmts = [
  `INSERT INTO tb_trips (trip_id, title, start_date, end_date, data, created_by, created, updated) VALUES (${q(tripId)}, ${q(doc.title)}, ${q(doc.start)}, ${q(doc.end)}, ${q(JSON.stringify(doc))}, ${users[0].user_id}, ${now}, ${now});`,
  ...users.map(u => `INSERT INTO tb_members (trip_id, user_id, role, joined) VALUES (${q(tripId)}, ${u.user_id}, ${q(u.role)}, ${now});`),
  ...states.map(s => `INSERT INTO tb_states (trip_id, device, user_id, by_name, data, updated) VALUES (${q(tripId)}, ${q(s.device)}, NULL, ${q(s.by)}, ${q(s.data)}, ${now});`)
];
const file = join(tmpdir(), `tripbook-import-${now}.sql`);
// The SQL holds the whole trip in plain text: readable only by you, and removed straight after.
writeFileSync(file, stmts.join('\n'), { mode: 0o600 });
try { run(['d1', 'execute', 'trip-sync', TARGET, '--file', file, ...(LOCAL ? [] : ['-y'])]); }
finally { rmSync(file, { force: true }); }

// Documents.
const docsDir = join(DIR, 'docs-src');
const docIds = new Set((doc.docs || []).map(d => d.id));
if (existsSync(docsDir)) for (const f of readdirSync(docsDir)) {
  const id = f.replace(/\.[^.]+$/, '');
  if (!docIds.has(id)) { console.warn(`docs-src/${f} is not listed in trip.json "docs"; skipped`); continue; }
  run(['kv', 'key', 'put', `doc:${tripId}:${id}`, '--path', join(docsDir, f), '--binding', 'SITE', TARGET]);
}

console.log(`Imported "${doc.title}" as trip ${tripId}`);
console.log(`Members: ${users.map(u => `${u.email} (${u.role})`).join(', ')}; ${states.length} synced change set(s); ${docIds.size} document(s).`);
