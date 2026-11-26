// Give the App Review demo account a sample trip ("Cape Town & Kruger", Dec 12–20): places with map positions, flights,
// stays, a car, restaurants, expenses in rand, Places to visit, checklists and notes.
//   TRIPBOOK_SERVER=https://tripbook.rohandighe1.workers.dev REVIEW_EMAIL=… REVIEW_PASSWORD=… node tools/seed-demo-trip.mjs
// or, for a local server (wrangler dev), node tools/seed-demo-trip.mjs server/.dev.vars. Each run adds another copy.
import { readFileSync } from 'node:fs';
const S = process.env.TRIPBOOK_SERVER || 'http://127.0.0.1:8787';
const vars = process.argv[2] ? Object.fromEntries(readFileSync(process.argv[2], 'utf8').trim().split('\n').map(l => l.split('='))) : { REVIEW_EMAIL: process.env.REVIEW_EMAIL, REVIEW_PASSWORD: process.env.REVIEW_PASSWORD };
const j = async (path, opt = {}) => { const r = await fetch(S + path, { ...opt, headers: { 'Content-Type': 'application/json', ...(opt.headers || {}) } }); const b = await r.json().catch(() => ({})); if (!r.ok) throw new Error(path + ' ' + r.status + ' ' + JSON.stringify(b)); return b; };
const sess = await j('/api/auth/review', { method: 'POST', body: JSON.stringify({ email: vars.REVIEW_EMAIL, password: vars.REVIEW_PASSWORD }) });
const auth = { Authorization: 'Bearer ' + sess.token };
const { id } = await j('/api/trips', { method: 'POST', headers: auth, body: JSON.stringify({ title: 'Cape Town & Kruger', start: '2026-12-12', end: '2026-12-20' }) });

const ME = 'Alex Morgan', at = Date.now() - 3 * 864e5; let n = 0;
const uid = () => 'u' + (at + n++).toString(36);
const stop = (title, lat, lng, time, extra = {}) => ({ id: uid(), type: extra.type || 'place', title, addr: extra.addr || '', lat, lng, time, note: extra.note || '', tags: '', by: extra.by || ME, at, upd: at, ...extra });
const R = {
  ua1: uid(), air: uid(), ua2: uid(), kloof: uid(), kruger: uid(), car: uid(), dinner: uid(), cable: uid(),
};
const E = {
  stops: {
    '2026-12-12': [stop('UA 2337 SFO → CPT', null, null, '08:20', { type: 'flight', res: R.ua1, note: 'Via Washington Dulles. Seats 32A and 32B.' })],
    '2026-12-13': [
      stop('Check in · Kloof Street Inn', -33.9306, 18.4093, '15:00', { type: 'lodging', res: R.kloof }),
      stop('V&A Waterfront', -33.9036, 18.4207, '17:30', { note: 'Sunset walk and snacks at the food market.' }),
      stop('The Pot Luck Club', -33.9271, 18.4567, '20:00', { type: 'food', res: R.dinner, note: 'Tasting menu, ask for the window table.', by: 'Sam Rivera' }),
    ],
    '2026-12-14': [
      stop('Table Mountain Aerial Cableway', -33.9485, 18.4031, '08:30', { type: 'activity', res: R.cable, note: 'Go early: the queue builds by 10. Bring a jacket for the top.' }),
      stop('Kirstenbosch National Botanical Garden', -33.9881, 18.4326, '12:00', { note: 'Picnic lunch and the Boomslang canopy walkway.', by: 'Jordan Lee' }),
      stop('Bo-Kaap', -33.9205, 18.4153, '16:30', { note: 'Colourful houses on Wale Street; Cape Malay cooking class at 5.' }),
    ],
    '2026-12-15': [
      stop('Boulders Beach', -34.1975, 18.4517, '10:00', { note: 'The penguin colony. Boardwalk opens at 8.' }),
      stop('Cape Point', -34.3568, 18.4970, '13:00', { note: 'Funicular up to the old lighthouse.' }),
      stop("Chapman's Peak Drive", -34.0857, 18.3590, '17:00', { note: 'Toll road; stop at the lookout for sunset.' }),
    ],
    '2026-12-16': [
      stop('Check out · Kloof Street Inn', -33.9306, 18.4093, '10:00', { type: 'lodging', res: R.kloof }),
      stop('4Z 663 CPT → MQP', null, null, '12:30', { type: 'flight', res: R.air }),
      stop('Check in · Kruger Gate Hotel', -24.9834, 31.4867, '16:00', { type: 'lodging', res: R.kruger }),
    ],
    '2026-12-17': [
      stop('Sunrise game drive', -24.9962, 31.5920, '05:30', { type: 'safari', note: 'Open vehicle from the hotel. Lions were seen near the Sabie River yesterday.' }),
      stop('Skukuza Rest Camp', -24.9946, 31.5945, '12:00', { note: 'Lunch on the deck over the river.' }),
      stop('Lake Panic Bird Hide', -24.9843, 31.5547, '17:30', { note: 'Hippos and kingfishers at golden hour.', by: 'Jordan Lee' }),
    ],
    '2026-12-18': [
      stop('Lower Sabie Rest Camp', -25.1197, 31.9174, '07:00', { note: 'Self-drive along the H4-1. Elephants at the river crossing.' }),
      stop('Sunset bush braai', -24.9870, 31.4900, '18:30', { type: 'food', note: 'Booked through the hotel.' }),
    ],
    '2026-12-19': [
      stop('Check out · Kruger Gate Hotel', -24.9834, 31.4867, '09:00', { type: 'lodging', res: R.kruger }),
      stop('4Z 664 MQP → CPT', null, null, '13:30', { type: 'flight', res: R.air }),
      stop('Camps Bay', -33.9509, 18.3772, '18:00', { note: 'Last sunset on the beach.' }),
    ],
    '2026-12-20': [
      stop('Zeitz MOCAA', -33.9077, 18.4232, '10:00', { note: 'Contemporary African art in the old grain silo.' }),
      stop('UA 2023 CPT → SFO', null, null, '20:50', { type: 'flight', res: R.ua2 }),
    ],
  },
  order: {}, orderAt: {}, hidden: [], deleted: [], stopEdits: {}, photoPicks: {}, log: [],
  dayTitles: Object.fromEntries([['2026-12-12', 'Fly to Cape Town'], ['2026-12-13', 'Arrive, the Waterfront'], ['2026-12-14', 'Mountain and gardens'], ['2026-12-15', 'Cape Peninsula'],
    ['2026-12-16', 'To Kruger'], ['2026-12-17', 'Kruger National Park'], ['2026-12-18', 'Self-drive safari'], ['2026-12-19', 'Back to the coast'], ['2026-12-20', 'Last day, fly home']].map(([d, t]) => [d, { t, at, by: ME }])),
  places: [
    { id: uid(), name: "Lion's Head", addr: 'Signal Hill, Cape Town', lat: -33.9352, lng: 18.3891, note: 'Sunrise hike, about 2 hours return.', by: 'Jordan Lee', at },
    { id: uid(), name: 'Babylonstoren', addr: 'Franschhoek', lat: -33.8228, lng: 18.9259, note: 'Garden, farm lunch and wine tasting.', by: 'Sam Rivera', at },
    { id: uid(), name: 'Robben Island', addr: 'Table Bay', lat: -33.8076, lng: 18.3712, note: 'Ferry from the Waterfront; book ahead.', by: ME, at },
    { id: uid(), name: 'Muizenberg', addr: 'False Bay, Cape Town', lat: -34.1083, lng: 18.4697, note: 'Beach huts and a surf lesson.', by: ME, at },
  ],
  reservations: [
    { id: R.ua1, kind: 'flight', title: 'UA 2337 SFO → CPT', from: 'SFO', to: 'CPT', conf: 'K7QX2M', when: 'Sat, Dec 12 08:20 – Sun, Dec 13 13:05', details: 'United Airlines · Boeing 787-9', cost: 'USD 2,850', status: 'paid', by: ME, at, upd: at },
    { id: R.air, kind: 'flight', title: 'Airlink · CPT ⇄ Kruger (MQP)', conf: 'YU5998', when: 'Wed, Dec 16 12:30 · Sat, Dec 19 13:30', details: '4Z663 CPT 12:30 → MQP 14:15 · 4Z664 MQP 13:30 → CPT 15:30', status: 'paid', by: 'Jordan Lee', at, upd: at },
    { id: R.ua2, kind: 'flight', title: 'UA 2023 CPT → SFO', from: 'CPT', to: 'SFO', conf: 'LRH7SX', when: 'Sun, Dec 20 20:50', details: 'United Airlines · Boeing 787-9', status: 'paid', by: ME, at, upd: at },
    { id: R.kloof, kind: 'lodging', title: 'Kloof Street Inn', conf: '6696663107', when: 'Sun, Dec 13 · 15:00 → Wed, Dec 16 · 10:00', address: 'Kloof Street, Gardens, Cape Town', lat: -33.9306, lng: 18.4093, status: 'paid', by: ME, at, upd: at },
    { id: R.kruger, kind: 'lodging', title: 'Kruger Gate Hotel', conf: '6168143908', when: 'Wed, Dec 16 · 16:00 → Sat, Dec 19 · 09:00', address: 'Paul Kruger Gate, Skukuza', lat: -24.9834, lng: 31.4867, status: 'owed', by: 'Sam Rivera', at, upd: at },
    { id: R.car, kind: 'car', title: 'Avis · compact SUV', conf: 'AV-55218', when: 'Sun, Dec 13 – Wed, Dec 16', status: 'paid', by: 'Jordan Lee', at, upd: at },
    { id: R.dinner, kind: 'food', title: 'The Pot Luck Club', conf: 'PLC-2041', when: 'Sun, Dec 13 20:00', status: 'owed', by: 'Sam Rivera', at, upd: at },
    { id: R.cable, kind: 'activity', title: 'Table Mountain Cableway', conf: 'TMC-8841', when: 'Mon, Dec 14 08:30', status: 'paid', by: ME, at, upd: at },
  ],
  expenses: [
    { id: uid(), item: 'Flights to Cape Town', cat: 'Flights', usd: 2850, status: 'paid', paidBy: 'Alex Morgan', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: ME, at },
    { id: uid(), item: 'Airlink to Kruger', cat: 'Flights', zar: 9600, status: 'paid', paidBy: 'Jordan Lee', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: 'Jordan Lee', at },
    { id: uid(), item: 'Kloof Street Inn', cat: 'Lodging', zar: 12600, status: 'paid', paidBy: 'Alex Morgan', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: ME, at },
    { id: uid(), item: 'Kruger Gate Hotel', cat: 'Lodging', zar: 16200, status: 'owed', paidBy: '', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: 'Sam Rivera', at },
    { id: uid(), item: 'Avis compact SUV', cat: 'Transport', zar: 3150, status: 'paid', paidBy: 'Jordan Lee', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: 'Jordan Lee', at },
    { id: uid(), item: 'Table Mountain Cableway', cat: 'Activities', zar: 1140, status: 'paid', paidBy: 'Alex Morgan', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: ME, at },
    { id: uid(), item: 'Dinner at The Pot Luck Club', cat: 'Food', zar: 4200, status: 'paid', paidBy: 'Sam Rivera', split: ['Alex Morgan', 'Jordan Lee', 'Sam Rivera'], by: 'Sam Rivera', at },
    { id: uid(), item: 'Game drive', cat: 'Activities', zar: 2400, status: 'paid', paidBy: 'Alex Morgan', split: ['Alex Morgan', 'Sam Rivera'], by: ME, at },
  ],
  todoExtra: [
    ...['Book the Robben Island ferry', 'Get rand from the ATM', 'Download offline maps', 'Malaria tablets for Kruger'].map((t, i) => ({ id: 'td' + i, t, list: 'todo', by: i % 2 ? 'Jordan Lee' : ME, at })),
    ...['Passports', 'Phone chargers', 'Power adapters (type M)', 'Sunscreen', 'Binoculars', 'Rain jacket', 'Hiking shoes', 'Headlamp'].map((t, i) => ({ id: 'pk' + i, t, list: 'packing', by: ME, at })),
  ],
  todoDone: Object.fromEntries(['td1', 'pk0', 'pk1', 'pk3', 'pk4'].map(k => [k, { v: true, by: ME, at }])),
  notes: { text: 'Ubers are easy from the airport. Kirstenbosch closes at 7pm in December. In Kruger, gates close at 18:30: plan drives to be back in time. Tip guides about R100 a day.', by: 'Jordan Lee', at },
  meta: { local: 'ZAR', rate: 18, budget: 9000, at },
};
E.log = [['added', 'Boulders Beach to Tue, Dec 15', 'Alex Morgan'], ['added the reservation', 'Kruger Gate Hotel', 'Sam Rivera'], ['saved', 'Babylonstoren to Places to visit', 'Sam Rivera'], ['checked off', 'Get rand from the ATM', 'Jordan Lee']]
  .map(([action, detail, by], i) => ({ id: 'lg' + i, at: at + i * 36e5, by, action, detail }));
await j(`/api/trips/${id}/state/seeddevice1`, { method: 'PUT', headers: auth, body: JSON.stringify({ data: E }) });
console.log(JSON.stringify({ id, token: sess.token, user: sess }));
