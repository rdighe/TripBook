// Create, decrypt and encrypt TripBook trips.
//
//   TRIP_PASSWORD=... node tools/trip.mjs new <folder> "<Title>" "<Name1,Name2>"   start a new trip in trips/<folder>/
//   TRIP_PASSWORD=... node tools/trip.mjs decrypt <folder>    -> trips/<folder>/trip.json + docs-src/*.pdf
//   TRIP_PASSWORD=... node tools/trip.mjs encrypt <folder>    -> trips/<folder>/trip.enc.json + docs/*.enc
//
// trip.json and docs-src/ hold plaintext and are git-ignored; never commit them.
// AES-256-GCM, key = PBKDF2-SHA256(password, random salt, 600k iterations), same as the app.
// Every PDF in docs-src/ is encrypted with the trip key to docs/<name>.enc (12-byte IV + ciphertext).
// Each trip has a permanent random `id` (storage + URLs) and a `syncKey` (live sync) inside its data.
import { webcrypto as crypto } from 'node:crypto';
import { readFileSync, writeFileSync, readdirSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join, basename } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const [cmd, folder, title, users] = process.argv.slice(2);
const pw = process.env.TRIP_PASSWORD;
const usage = () => { console.error('usage: TRIP_PASSWORD=... node tools/trip.mjs new|decrypt|encrypt <folder> [title] [names]'); process.exit(1); };
if (!pw || !folder || !['new', 'decrypt', 'encrypt'].includes(cmd)) usage();
if (pw.length < 8) { console.error('Use a password of at least 8 characters.'); process.exit(1); }

const DIR = join(ROOT, 'trips', folder), PLAIN = join(DIR, 'trip.json'), ENC = join(DIR, 'trip.enc.json'), SRC = join(DIR, 'docs-src'), OUT = join(DIR, 'docs');
const b64 = b => Buffer.from(b).toString('base64'), unb64 = s => Buffer.from(s, 'base64');
const rand = n => crypto.getRandomValues(new Uint8Array(n));
async function key(salt, iter) {
  const base = await crypto.subtle.importKey('raw', new TextEncoder().encode(pw), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey({ name: 'PBKDF2', salt, iterations: iter, hash: 'SHA-256' }, base, { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
}

async function encrypt() {
  const trip = JSON.parse(readFileSync(PLAIN, 'utf8'));
  const id = existsSync(ENC) ? JSON.parse(readFileSync(ENC, 'utf8')).id : Buffer.from(rand(8)).toString('hex');
  if (!trip.syncKey) trip.syncKey = b64(rand(32));
  if (!trip.users?.length) throw new Error('trip.json needs "users": ["Name", ...]');
  const salt = rand(16), iv = rand(12), iter = 600000, k = await key(salt, iter);
  const ct = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, new TextEncoder().encode(JSON.stringify(trip)));
  writeFileSync(ENC, JSON.stringify({ id, enc: { v: 1, iter, salt: b64(salt), iv: b64(iv), ct: b64(ct) } }) + '\n');
  writeFileSync(PLAIN, JSON.stringify(trip, null, 2)); // keeps a generated syncKey
  console.log(`Encrypted trips/${folder}/trip.enc.json (trip id ${id})`);
  rmSync(OUT, { recursive: true, force: true });
  if (existsSync(SRC)) {
    mkdirSync(OUT, { recursive: true });
    for (const f of readdirSync(SRC).filter(f => !f.startsWith('.'))) {
      const fiv = rand(12), fct = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv: fiv }, k, readFileSync(join(SRC, f))));
      const out = new Uint8Array(12 + fct.length); out.set(fiv); out.set(fct, 12);
      const name = basename(f).replace(/\.[^.]+$/, '') + '.enc';
      writeFileSync(join(OUT, name), out); console.log(`  docs/${name}`);
    }
  }
  console.log('Next: npm run build (in the repo root) and commit trip.enc.json + docs/.');
}

if (cmd === 'new') {
  if (existsSync(PLAIN) || existsSync(ENC)) { console.error(`trips/${folder} already exists`); process.exit(1); }
  if (!title || !users) usage();
  mkdirSync(DIR, { recursive: true });
  const names = users.split(',').map(s => s.trim()).filter(Boolean);
  const colors = ['#1f4d3a', '#e8743b', '#2f6fde', '#b04fd1', '#0f9fb0', '#d6336c'];
  writeFileSync(PLAIN, JSON.stringify({
    title, start: '2027-01-01', end: '2027-01-07', tz: '+00:00', defaultRate: 1,
    users: names, travelers: names.map((n, i) => ({ initials: n.slice(0, 2).toUpperCase(), name: n, color: colors[i % colors.length] })),
    diet: '', route: '', tips: [], places: {}, days: [{ date: '2027-01-01', title: 'Day one', stops: [] }],
    recommendations: [], reservations: [], budget: [], unbudgeted: [], todos: [], docs: [],
    syncUrl: 'https://tripbook.rohandighe1.workers.dev'
  }, null, 2));
  await encrypt();
  console.log(`Edit trips/${folder}/trip.json, then run encrypt again.`);
} else if (cmd === 'encrypt') {
  await encrypt();
} else {
  const { enc } = JSON.parse(readFileSync(ENC, 'utf8'));
  const k = await key(unb64(enc.salt), enc.iter);
  const pt = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: unb64(enc.iv) }, k, unb64(enc.ct)).catch(() => { console.error('Wrong password'); process.exit(1); });
  writeFileSync(PLAIN, JSON.stringify(JSON.parse(new TextDecoder().decode(pt)), null, 2));
  console.log(`Wrote trips/${folder}/trip.json`);
  if (existsSync(OUT)) {
    mkdirSync(SRC, { recursive: true });
    for (const f of readdirSync(OUT).filter(f => f.endsWith('.enc'))) {
      const buf = readFileSync(join(OUT, f));
      writeFileSync(join(SRC, f.replace(/\.enc$/, '.pdf')), Buffer.from(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: buf.subarray(0, 12) }, k, buf.subarray(12))));
      console.log(`Wrote trips/${folder}/docs-src/${f.replace(/\.enc$/, '.pdf')}`);
    }
  }
}
