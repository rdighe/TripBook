// The tools an AI agent gets through /mcp (mcp/server.js): read trips and flights, and add to them.
//
// Reading: list_trips, get_trip, list_flights. Adding (scope trips:write, and editor or owner of the trip): create_trip,
// add_reservation, add_stop, add_place, add_expense, add_todo, add_flight, import_flights_from_text. Changing and
// deleting (scope trips:edit, the consent page's "Change and delete"): update_booking, delete_booking, update_stop,
// delete_stop, update_expense, delete_expense, delete_place, delete_todo, set_todo_done — with the same functions as
// the apps' own Edit and Delete, so a booking's budget line and itinerary entries follow it. get_trip gives the ids.
//
// Each connected agent writes to a trip as one more "device" (a row in
// tb_states, like each phone and browser): it loads everyone's changes, makes its addition with the same functions the
// app uses (app/src/core/trip.js), and saves, so tripmates' apps merge it in on their next sync. Everything it adds is
// signed "<first name>'s agent (<app>)", which the apps show as "Added by …" and in the trip's activity, and can be
// deleted there like any tripmate's addition. Something already in the trip (same confirmation number, or same name on
// the same day) is reported back instead of added twice, so an agent re-reading an email doesn't duplicate it.
// FlightView is reached through the FLIGHTVIEW service binding with a five-minute TripBook session for the user.
import * as core from '../../app/src/core/trip.js';
import { googlePlaces, newTripDoc } from '../api.js';
import { signJwt } from '../auth.js';
import { limited } from '../ratelimit.js';

const KINDS = Object.keys(core.RES_KINDS); // flight, lodging, car, transfer, activity, food, other
const STOP_KINDS = ['place', 'food', 'activity', 'lodging', 'transfer', 'car', 'safari', 'garden', 'note', 'info'];
const CATS = Object.keys(core.CATS);
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s + 'T00:00:00Z'));
const hhmm = s => { const m = /^(\d{1,2}):(\d{2})/.exec(String(s || '').trim()); return m && +m[1] < 24 && +m[2] < 60 ? `${m[1].padStart(2, '0')}:${m[2]}` : ''; };
const str = (v, max = 300) => (v == null ? '' : String(v)).replace(/[\u0000-\u0008\u000b-\u001f]/g, ' ').trim().slice(0, max);
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim();
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const hex = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');

export class ToolError extends Error {}

/* ---------- the tool list (MCP tools/list) ---------- */
const tripId = { type: 'string', description: 'The trip id, from list_trips.' };
const ro = { readOnlyHint: true, destructiveHint: false, openWorldHint: false };
const add = { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false };
const change = { readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false };
const ref = (what, from) => ({ type: 'string', description: `The ${what}'s id, from get_trip (${from}).` });
export const TOOLS = [
  { name: 'list_trips', title: 'List trips', annotations: ro,
    description: 'The trips you can see in TripBook: id, title, dates, your role (owner, editor or viewer) and tripmates. Call this first to find a trip id.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false } },
  { name: 'get_trip', title: 'Get a trip', annotations: ro,
    description: 'Everything in one trip: the itinerary day by day (times, places, notes, linked bookings), bookings (confirmation numbers, dates, addresses, phone numbers, costs), places to visit, to-dos and packing list, trip notes, budget and tripmates. Pass date (YYYY-MM-DD) for just that day.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, date: { type: 'string', description: 'Optional: only this day (YYYY-MM-DD).' } }, required: ['trip_id'], additionalProperties: false } },
  { name: 'list_flights', title: 'List flights', annotations: ro,
    description: 'Your flights in FlightView with live status: number, airline, airports, scheduled/estimated/actual times (UTC), terminals, gates, baggage belt, seat, confirmation. Upcoming and in-air flights unless include_past is true.',
    inputSchema: { type: 'object', properties: { include_past: { type: 'boolean', description: 'Also flights that have landed (default false).' } }, additionalProperties: false } },
  { name: 'create_trip', title: 'Create a trip', annotations: { ...add, idempotentHint: false },
    description: 'Start a new trip (you become its owner). Use only when no existing trip covers these dates and place; check list_trips first.',
    inputSchema: { type: 'object', properties: { title: { type: 'string', description: 'For example "Lisbon · May 2027".' }, start: { type: 'string', description: 'First day, YYYY-MM-DD.' }, end: { type: 'string', description: 'Last day, YYYY-MM-DD (up to 90 days).' } }, required: ['title', 'start', 'end'], additionalProperties: false } },
  { name: 'add_reservation', title: 'Add a booking', annotations: add,
    description: 'Add a booking from a confirmation (hotel, flight, rental car, transfer, tour or ticket, restaurant). It also goes on the itinerary for its date (check-in and check-out for stays; each leg for flights), and a cost becomes an expense. Fill in what the confirmation says; leave out what it doesn’t. Never include card numbers, passwords or passport numbers. If the same booking is already in the trip it is not added again. For flights, also call add_flight so FlightView tracks it.',
    inputSchema: { type: 'object', properties: {
      trip_id: tripId, kind: { type: 'string', enum: KINDS, description: 'flight, lodging (hotel, lodge, rental), car (rental car), transfer (shuttle, taxi, train, ferry, bus), activity (tours, tickets, events), food (restaurants), other.' },
      title: { type: 'string', description: 'Short, like "Harfield Guest Villa", "UA 990", "Hertz rental car", "La Colombe".' },
      date: { type: 'string', description: 'Start date YYYY-MM-DD (check-in, departure, pick-up, reservation day).' }, time: { type: 'string', description: 'Start time HH:MM, 24-hour, local.' },
      end_date: { type: 'string', description: 'End date YYYY-MM-DD (check-out, arrival, drop-off).' }, end_time: { type: 'string', description: 'End time HH:MM.' },
      confirmation: { type: 'string', description: 'Confirmation or booking reference.' }, address: { type: 'string' }, phone: { type: 'string' },
      provider: { type: 'string', description: 'Who it was booked with (Booking.com, the airline, …).' }, details: { type: 'string', description: 'A few short lines that matter on the day: room type, inclusions, seats, baggage, pick-up instructions.' },
      cancellation: { type: 'string', description: 'The cancellation policy in one line.' }, amount: { type: 'number', description: 'Total price.' }, currency: { type: 'string', description: 'ISO code of amount, like USD or ZAR.' },
      paid: { type: 'boolean', description: 'Already charged (default true when there is an amount).' },
      from: { type: 'string', description: 'Flights: departure airport IATA code.' }, to: { type: 'string', description: 'Flights: arrival airport IATA code.' },
      segments: { type: 'array', description: 'Flights with several legs: one per leg.', items: { type: 'object', properties: { title: { type: 'string', description: 'Like "UA1011 · IAD → CPT".' }, date: { type: 'string' }, time: { type: 'string' }, note: { type: 'string', description: 'Arrival time, seats.' } }, required: ['title', 'date'] } },
      add_to_itinerary: { type: 'boolean', description: 'Also put it on the itinerary (default true).' } }, required: ['trip_id', 'kind', 'title'], additionalProperties: false } },
  { name: 'add_stop', title: 'Add to the itinerary', annotations: add,
    description: 'Add a plan to one day of the itinerary: somewhere to go, a meal, an activity, or a note. Use add_reservation instead for anything with a booking.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, date: { type: 'string', description: 'The day, YYYY-MM-DD, within the trip.' }, title: { type: 'string' },
      time: { type: 'string', description: 'HH:MM, 24-hour, local.' }, kind: { type: 'string', enum: STOP_KINDS, description: 'Default place; note for a reminder with no location.' },
      note: { type: 'string' }, address: { type: 'string', description: 'Where it is, to put it on the map (an address, or name and town).' } }, required: ['trip_id', 'date', 'title'], additionalProperties: false } },
  { name: 'add_place', title: 'Save a place to visit', annotations: add,
    description: 'Save a place to the trip’s "Places to visit" list (not on a particular day).',
    inputSchema: { type: 'object', properties: { trip_id: tripId, name: { type: 'string' }, address: { type: 'string', description: 'An address, or the town, to put it on the map.' }, note: { type: 'string' } }, required: ['trip_id', 'name'], additionalProperties: false } },
  { name: 'add_expense', title: 'Add an expense', annotations: add,
    description: 'Add something to the trip budget. Use add_reservation for bookings: their cost is added as an expense automatically.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, item: { type: 'string' }, amount: { type: 'number' }, currency: { type: 'string', description: 'USD or the trip’s local currency (default the local one).' },
      category: { type: 'string', enum: CATS }, paid_by: { type: 'string', description: 'A tripmate’s name; omit if not paid yet.' }, split_between: { type: 'array', items: { type: 'string' }, description: 'Tripmates’ names (default everyone).' } }, required: ['trip_id', 'item', 'amount'], additionalProperties: false } },
  { name: 'add_todo', title: 'Add a to-do', annotations: add,
    description: 'Add an item to the trip’s to-do list or packing list.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, text: { type: 'string' }, list: { type: 'string', enum: ['todo', 'packing'], description: 'Default todo.' } }, required: ['trip_id', 'text'], additionalProperties: false } },
  { name: 'add_flight', title: 'Track a flight in FlightView', annotations: add,
    description: 'Add a flight to FlightView by number and date; FlightView looks up the route and times and tracks it live. Give from/to when the flight number flies several routes that day. Skipped if it is already there.',
    inputSchema: { type: 'object', properties: { number: { type: 'string', description: 'Like "BA283" or "UA 990".' }, date: { type: 'string', description: 'Departure date, YYYY-MM-DD, local.' },
      from: { type: 'string', description: 'Departure airport IATA code (optional).' }, to: { type: 'string', description: 'Arrival airport IATA code (optional).' },
      confirmation: { type: 'string' }, seat: { type: 'string' }, cabin: { type: 'string', enum: ['economy', 'premium', 'business', 'first'] } }, required: ['number', 'date'], additionalProperties: false } },
  { name: 'import_flights_from_text', title: 'Import flights from an email', annotations: add,
    description: 'Paste the text of an airline or travel-agency confirmation: FlightView reads every flight in it (its own parser; nothing is sent to another service) and adds the new ones. Returns what was added and skipped.',
    inputSchema: { type: 'object', properties: { text: { type: 'string', description: 'The confirmation email or itinerary as plain text.' } }, required: ['text'], additionalProperties: false } },
  { name: 'update_booking', title: 'Change a booking', annotations: change,
    description: 'Change a booking that was added to the trip (get_trip shows its id as [booking …]): its name, confirmation number, dates and times, address, phone, details, cost or whether it is paid. Its budget line and itinerary entries change with it (new dates move them to the new days). Give only what changes. Never include card numbers, passwords or passport numbers.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, booking_id: ref('booking', '[booking …]'), title: { type: 'string' }, confirmation: { type: 'string' },
      date: { type: 'string', description: 'Start date YYYY-MM-DD.' }, time: { type: 'string', description: 'Start time HH:MM, 24-hour, local; "" for none.' },
      end_date: { type: 'string', description: 'End date YYYY-MM-DD (check-out, drop-off); "" for none.' }, end_time: { type: 'string', description: 'End time HH:MM; "" for none.' },
      address: { type: 'string' }, phone: { type: 'string' }, details: { type: 'string', description: 'Replaces the details.' },
      amount: { type: 'number', description: 'Total price; 0 removes the cost and its budget line.' }, currency: { type: 'string', description: 'USD or the trip’s local currency.' },
      paid: { type: 'boolean', description: 'Whether it has been paid.' } }, required: ['trip_id', 'booking_id'], additionalProperties: false } },
  { name: 'delete_booking', title: 'Delete a booking', annotations: change,
    description: 'Delete a booking (a cancelled one, or a duplicate) with its budget line and its itinerary entries. get_trip shows its id as [booking …].',
    inputSchema: { type: 'object', properties: { trip_id: tripId, booking_id: ref('booking', '[booking …]') }, required: ['trip_id', 'booking_id'], additionalProperties: false } },
  { name: 'update_stop', title: 'Change an itinerary entry', annotations: change,
    description: 'Change an entry on the itinerary (get_trip shows its id as [stop …]): its time, its note, its name (entries tripmates added), or move it to another day. A booking’s entries change with update_booking.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, stop_id: ref('entry', '[stop YYYY-MM-DD/…]'), title: { type: 'string' }, time: { type: 'string', description: 'HH:MM, 24-hour; "" for none.' },
      note: { type: 'string', description: 'Replaces the note; "" for none.' }, move_to_date: { type: 'string', description: 'Another day of the trip, YYYY-MM-DD.' } }, required: ['trip_id', 'stop_id'], additionalProperties: false } },
  { name: 'delete_stop', title: 'Remove an itinerary entry', annotations: change,
    description: 'Take an entry off the itinerary (get_trip shows its id as [stop …]). To remove a booking itself, with its budget line, use delete_booking.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, stop_id: ref('entry', '[stop YYYY-MM-DD/…]') }, required: ['trip_id', 'stop_id'], additionalProperties: false } },
  { name: 'update_expense', title: 'Change a budget line', annotations: change,
    description: 'Change a line of the budget (get_trip shows its id as [expense …]): its name, amount, currency, category, who paid, or who it is split between. A booking’s cost is better changed with update_booking.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, expense_id: ref('budget line', '[expense …]'), item: { type: 'string' }, amount: { type: 'number' }, currency: { type: 'string' },
      category: { type: 'string', enum: CATS }, paid_by: { type: 'string', description: 'A tripmate’s name; "" for not paid yet.' }, split_between: { type: 'array', items: { type: 'string' } } }, required: ['trip_id', 'expense_id'], additionalProperties: false } },
  { name: 'delete_expense', title: 'Delete a budget line', annotations: change,
    description: 'Delete a line of the budget, like a duplicate (get_trip shows its id as [expense …]). A booking’s own line goes with delete_booking.',
    inputSchema: { type: 'object', properties: { trip_id: tripId, expense_id: ref('budget line', '[expense …]') }, required: ['trip_id', 'expense_id'], additionalProperties: false } },
  { name: 'delete_place', title: 'Remove a place to visit', annotations: change,
    description: 'Take a place off the trip’s Places to visit (get_trip shows its id as [place …]).',
    inputSchema: { type: 'object', properties: { trip_id: tripId, place_id: ref('place', '[place …]') }, required: ['trip_id', 'place_id'], additionalProperties: false } },
  { name: 'delete_todo', title: 'Remove a to-do', annotations: change,
    description: 'Take an item off the to-do or packing list (get_trip shows its id as [to-do …]).',
    inputSchema: { type: 'object', properties: { trip_id: tripId, todo_id: ref('to-do', '[to-do …]') }, required: ['trip_id', 'todo_id'], additionalProperties: false } },
  { name: 'set_todo_done', title: 'Check off a to-do', annotations: { ...change, destructiveHint: false },
    description: 'Check off (or reopen) an item on the to-do or packing list (get_trip shows its id as [to-do …]).',
    inputSchema: { type: 'object', properties: { trip_id: tripId, todo_id: ref('to-do', '[to-do …]'), done: { type: 'boolean', description: 'Default true.' } }, required: ['trip_id', 'todo_id'], additionalProperties: false } },
];
export const WRITES = new Set(['create_trip', 'add_reservation', 'add_stop', 'add_place', 'add_expense', 'add_todo', 'add_flight', 'import_flights_from_text']);
export const EDITS = new Set(['update_booking', 'delete_booking', 'update_stop', 'delete_stop', 'update_expense', 'delete_expense', 'delete_place', 'delete_todo', 'set_todo_done']);

/* ---------- trips ---------- */
async function membersOf(env, tripId) {
  const { results } = await env.DB.prepare(`SELECT u.user_id AS id, u.name, u.email, m.role FROM tb_members m JOIN users u ON u.user_id = m.user_id WHERE m.trip_id = ? ORDER BY m.role = 'owner' DESC, m.joined`).bind(tripId).all();
  return results;
}
/** A trip as the apps see it: the trip document (T), everyone's changes merged (E), tripmates, and the caller's role. */
async function loadTrip(env, me, tripId, { write = false } = {}) {
  if (!/^[a-f0-9]{8,32}$/.test(String(tripId || ''))) throw new ToolError('Unknown trip_id; call list_trips for the ids.');
  const role = (await env.DB.prepare('SELECT role FROM tb_members WHERE trip_id = ? AND user_id = ?').bind(tripId, me.userId).first())?.role;
  if (!role) throw new ToolError('No trip with that id is shared with you; call list_trips.');
  if (write && role === 'viewer') throw new ToolError('You can only view this trip, so nothing in it can be added or changed. Ask its owner to make you an editor.');
  const t = await env.DB.prepare('SELECT data FROM tb_trips WHERE trip_id = ?').bind(tripId).first();
  const { results } = await env.DB.prepare('SELECT device, data FROM tb_states WHERE trip_id = ? ORDER BY updated').bind(tripId).all();
  return { T: core.prepareTrip(JSON.parse(t.data)), states: results, members: await membersOf(env, tripId), role, tripId };
}
const mergedEdits = (states, skip) => { const E = core.normalizeEdits({}); for (const s of states) { if (s.device === skip) continue; try { core.mergeEdits(E, JSON.parse(s.data)); } catch {} } return E; };

/** Make an addition or change as the agent's own device: its saved state, with everyone's merged in (as a phone does on
 *  sync). A change wins over older ones when tripmates' apps merge it, as an edit on a phone does. */
async function addAsAgent(env, me, trip, fn) {
  const own = trip.states.find(s => s.device === me.device);
  const E = core.normalizeEdits(own ? JSON.parse(own.data) : {});
  for (const s of trip.states) if (s.device !== me.device) { try { core.mergeEdits(E, JSON.parse(s.data)); } catch {} }
  const out = fn(E);
  const data = JSON.stringify(E); if (data.length > 1024 * 1024) throw new ToolError('This trip is too large to add to from here.');
  await env.DB.prepare(`INSERT INTO tb_states (trip_id, device, user_id, by_name, data, updated) VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT (trip_id, device) DO UPDATE SET user_id = excluded.user_id, by_name = excluded.by_name, data = excluded.data, updated = excluded.updated`)
    .bind(trip.tripId, me.device, me.userId, me.author, data, Date.now()).run();
  return out;
}

/** Where a place is: Google Places when the server has a key (it knows the wineries and guesthouses OpenStreetMap often
 *  doesn't), else OpenStreetMap's Nominatim, as the apps' place search. Null when neither finds it. A few seconds at most. */
async function geocode(env, q) {
  q = str(q, 200); if (!q) return null;
  if (env.GOOGLE_PLACES_KEY) try { const [p] = await googlePlaces(env.GOOGLE_PLACES_KEY, q, null, 1); if (p) return { lat: Math.round(p.lat * 1e5) / 1e5, lng: Math.round(p.lng * 1e5) / 1e5 }; } catch {}
  try {
    const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=1&q=${encodeURIComponent(q)}`,
      { headers: { 'User-Agent': 'TripBook/1.0 (private trip planner; https://tripbook.rohandighe1.workers.dev)', 'Accept-Language': 'en' }, signal: AbortSignal.timeout(4000) });
    const j = r.ok ? await r.json() : []; const p = j[0];
    return p ? { lat: Math.round(+p.lat * 1e5) / 1e5, lng: Math.round(+p.lon * 1e5) / 1e5 } : null;
  } catch { return null; }
}

/* ---------- reading ---------- */
const fmtBooking = r => {
  const bits = [core.RES_KINDS[r.kind]?.[2] || 'Booking', core.resWhen(r) || r.when, r.conf && `confirmation ${r.conf}`, r.address, r.phone && `phone ${r.phone}`, r.cost, core.resStatus(r)].filter(Boolean);
  return `- ${r.title} (${bits.join('; ')}) ${r.user ? `[booking ${r.id}]` : '(part of the trip’s original plan: can’t be changed or deleted)'}${r.details ? `\n  ${String(r.details).replace(/\n/g, '\n  ')}` : ''}${r.by && r.user ? `\n  added by ${r.by}` : ''}`;
};
function tripText(trip, onlyDate) {
  const { T, members, role } = trip, E = mergedEdits(trip.states), people = members.map(core.personName);
  const out = [`# ${T.title} (${T.start} to ${T.end})`, `Trip id ${trip.tripId}. Your role: ${role}. Tripmates: ${members.map(m => `${core.personName(m)} (${m.role})`).join(', ')}.`,
    `Open in TripBook: ${tripUrl(trip.tripId)}, or the TripBook iPhone app.`];
  const resById = new Map(core.allReservations(T, E).map(r => [r.id, r]));
  out.push('', '## Itinerary');
  T.days.forEach((d, di) => {
    if (onlyDate && d.date !== onlyDate) return;
    const title = core.dayTitle(E, d), stops = core.dayStops(T, E, di);
    out.push(`### ${core.dayLong(d.date)} (${d.date})${title ? ` · ${title}` : ''}`);
    if (!stops.length) out.push('- nothing planned yet');
    for (const s of stops) {
      const p = core.posOf(T, s), res = s.res ? resById.get(s.res) : null;
      const where = p && !p.world && p.name && norm(p.name) !== norm(s.title) ? ` @ ${p.name}` : s.addr && norm(s.addr) !== norm(s.title) ? ` @ ${s.addr}` : '';
      out.push(`- ${s.time ? s.time + ' ' : ''}${s.title || s.note}${where}${s.status === 'claude' || s.ai ? ' (suggestion, not planned)' : s.status === 'pending' ? ' (not confirmed)' : ''}${s.flag ? ` [${s.flag}]` : ''}${res?.conf ? ` (booking ${res.conf})` : ''} [stop ${d.date}/${s.key}]${s.note && s.title ? `\n  ${s.note}` : ''}`);
    }
  });
  if (onlyDate) {
    if (!T.days.some(d => d.date === onlyDate)) out.push(`(${onlyDate} is not a day of this trip.)`);
    const day = [...resById.values()].filter(r => JSON.stringify(r).includes(core.fmtShort(onlyDate)));
    if (day.length) out.push('', '## Bookings that day', ...day.map(fmtBooking));
    return out.join('\n');
  }
  const bookings = [...resById.values()];
  out.push('', '## Bookings', ...(bookings.length ? bookings.map(fmtBooking) : ['- none yet']));
  const places = E.places.filter(p => !E.deleted.includes(p.id));
  if (places.length) out.push('', '## Places to visit', ...places.map(p => `- ${p.name}${p.addr ? ` (${p.addr})` : ''}${p.note ? `: ${p.note}` : ''} [place ${p.id}]`));
  for (const [kind, label] of [['todo', 'To-dos'], ['packing', 'Packing list']]) {
    const list = core.todoList(T, E, kind); if (list.length) out.push('', `## ${label}`, ...list.map(x => `- [${core.isDone(E, x.id) ? 'x' : ' '}] ${x.t} [to-do ${x.id}]`));
  }
  if (E.notes.text) out.push('', '## Trip notes', E.notes.text);
  const B = core.budgetCalc(T, E, people), limit = +E.meta.budget || 0, local = core.localCur(T, E);
  if (B.items.length) {
    out.push('', '## Budget', `Total ${core.fUSD(B.total)}${local !== 'USD' ? ` (${core.fLOC(B.total * B.rate, local)}, at ${B.rate} ${local} per USD)` : ''}; paid ${core.fUSD(B.paid)}, still owed ${core.fUSD(B.owed)}${limit ? `; budget ${core.fUSD(limit)}` : ''}.`);
    const same = x => B.items.filter(y => norm(y.item) === norm(x.item) && (y.usd || 0) === (x.usd || 0) && (y.zar || 0) === (x.zar || 0)).length;
    for (const x of B.items) { const usd = x.usd || x.zar ? core.usdOf(x, B.rate) : null, n = same(x);
      out.push(`- ${x.item}: ${usd == null ? 'not priced' : core.fUSD(usd)}${x.zar ? ` (${core.fLOC(x.zar, local)})` : ''}; ${x.cat}${x.paidBy ? `, paid by ${x.paidBy}` : x.status === 'owed' ? ', not paid yet' : ''}${x.split?.length && x.split.length < people.length ? `, split with ${x.split.join(', ')}` : ''}${n > 1 ? ` (one of ${n} identical lines: possibly a duplicate)` : ''}${x.user ? ` [expense ${x.id}]` : ' (part of the trip’s original plan)'}${x.res ? ' (a booking’s cost)' : ''}`); }
    B.settle.forEach(([from, to, amt]) => out.push(`- To settle up: ${from} pays ${to} ${core.fUSD(amt)}`));
  }
  return out.join('\n');
}

/** The trip in TripBook on the web (the person can also change things there themselves). */
export const tripUrl = id => `https://www.foodscape.blog/travel/tripbook/?trip=${encodeURIComponent(id)}`;

/* ---------- FlightView ---------- */
async function flightview(env, me, path, init = {}) {
  if (!env.FLIGHTVIEW) throw new ToolError('FlightView isn’t connected to this server.');
  const u = await env.DB.prepare('SELECT auth_sub, email, name FROM users WHERE user_id = ?').bind(me.userId).first();
  const now = Math.floor(Date.now() / 1000);
  const token = await signJwt(env.AUTH_SESSION_SECRET, { iss: 'tripbook', aud: 'tripbook', sub: u.auth_sub, email: u.email, name: u.name, iat: now, exp: now + 300 });
  const r = await env.FLIGHTVIEW.fetch(new Request(`https://flightview${path}`, { ...init, headers: { Authorization: `Bearer ${token}`, Accept: 'application/json', 'Content-Type': 'application/json' } }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok) throw new ToolError(j.error || `FlightView answered ${r.status}`);
  return j;
}
const fmtFlight = f => {
  const t = (a, b, c) => a || b || c || '';
  return `- ${f.number || 'Flight'} ${f.airline?.name ? `(${f.airline.name}) ` : ''}${f.from?.iata || '?'} → ${f.to?.iata || '?'} on ${f.date}: ${f.status || 'scheduled'}; departs ${t(f.act_dep, f.est_dep, f.sched_dep) || 'time unknown'}, arrives ${t(f.act_arr, f.est_arr, f.sched_arr) || 'time unknown'} (UTC)` +
    [f.dep_terminal && `terminal ${f.dep_terminal}`, f.dep_gate && `gate ${f.dep_gate}`, f.baggage && `bags at belt ${f.baggage}`, f.seat && `seat ${f.seat}`, f.confirmation && `confirmation ${f.confirmation}`].filter(Boolean).map(x => `; ${x}`).join('') + `. FlightView id ${f.id}.`;
};

/* ---------- calling a tool ---------- */
/** me: {userId, person (their name on trips), author ("Rohan's agent (Claude)"), device ("mcp-…"), canWrite}. Returns {text, data?}. */
export async function callTool(env, me, name, a = {}) {
  if (WRITES.has(name)) {
    if (!me.canWrite) throw new ToolError('This connection can read but not add. Disconnect it and connect again with "Add" ticked to let it add things.');
    if (await limited(env, `mcp:${me.userId}:${me.device}`, 300, 3600e3)) throw new ToolError('Too many additions in the last hour; try again later.');
  }
  if (EDITS.has(name)) {
    if (!me.canEdit) throw new ToolError('This connection can’t change or delete things yet. In TripBook, disconnect this AI app (account menu › Connect your AI assistant), then connect it again and leave “Change and delete” ticked. Until then, the person can make the change in TripBook: ' + (a.trip_id ? tripUrl(a.trip_id) : 'https://www.foodscape.blog/travel/tripbook/'));
    if (await limited(env, `mcp:${me.userId}:${me.device}`, 300, 3600e3)) throw new ToolError('Too many changes in the last hour; try again later.');
    return editTool(env, me, name, a);
  }
  switch (name) {
    case 'list_trips': {
      const { results } = await env.DB.prepare(`SELECT t.trip_id AS id, t.title, t.start_date AS start, t.end_date AS end, m.role FROM tb_members m JOIN tb_trips t ON t.trip_id = m.trip_id WHERE m.user_id = ? ORDER BY t.start_date DESC`).bind(me.userId).all();
      const trips = await Promise.all(results.map(async t => ({ ...t, tripmates: (await membersOf(env, t.id)).map(core.personName) })));
      return { text: trips.length ? trips.map(t => `- ${t.title}: ${t.start} to ${t.end}, id ${t.id}, you are ${t.role === 'viewer' ? 'a viewer (read only)' : `the ${t.role}`}; with ${t.tripmates.join(', ')}`).join('\n') : 'No trips yet.', data: { trips } };
    }
    case 'get_trip': {
      if (a.date && !isDate(a.date)) throw new ToolError('date must be YYYY-MM-DD.');
      let text = tripText(await loadTrip(env, me, a.trip_id), a.date || '');
      if (text.length > 60000) text = text.slice(0, 60000) + '\n… (cut short: ask for one date at a time)';
      return { text };
    }
    case 'list_flights': {
      const { flights = [] } = await flightview(env, me, '/api/flights');
      const cut = Date.now() - 6 * 3600e3, when = f => Date.parse(f.act_arr || f.est_arr || f.sched_arr || f.date + 'T23:59:00Z');
      const list = a.include_past ? flights : flights.filter(f => !(when(f) < cut));
      return { text: list.length ? list.map(fmtFlight).join('\n') : 'No flights in FlightView' + (a.include_past ? '.' : ' coming up.'), data: { flights: list } };
    }
    case 'create_trip': {
      const title = str(a.title, 120); if (!title) throw new ToolError('Give the trip a title.');
      if (!isDate(a.start) || !isDate(a.end) || a.end < a.start) throw new ToolError('start and end must be dates (YYYY-MM-DD), end not before start.');
      if ((Date.parse(a.end) - Date.parse(a.start)) / 864e5 >= 90) throw new ToolError('Trips can be up to 90 days long.');
      const { results } = await env.DB.prepare(`SELECT t.trip_id AS id, t.title FROM tb_members m JOIN tb_trips t ON t.trip_id = m.trip_id WHERE m.user_id = ? AND t.start_date = ? AND t.end_date = ?`).bind(me.userId, a.start, a.end).all();
      const same = results.find(t => norm(t.title) === norm(title)); if (same) return { text: `Already a trip: ${same.title}, id ${same.id}. Nothing created.`, data: { id: same.id, existing: true } };
      const id = rid(8), now = Date.now(), doc = newTripDoc(title, a.start, a.end);
      await env.DB.batch([
        env.DB.prepare('INSERT INTO tb_trips (trip_id, title, start_date, end_date, data, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').bind(id, title, a.start, a.end, JSON.stringify(doc), me.userId, now, now),
        env.DB.prepare(`INSERT INTO tb_members (trip_id, user_id, role, joined) VALUES (?, ?, 'owner', ?)`).bind(id, me.userId, now),
      ]);
      return { text: `Created the trip ${title} (${a.start} to ${a.end}), id ${id}.`, data: { id } };
    }
    case 'add_reservation': {
      const trip = await loadTrip(env, me, a.trip_id, { write: true }), { T } = trip, E = mergedEdits(trip.states);
      const kind = KINDS.includes(a.kind) ? a.kind : 'other', title = str(a.title, 120); if (!title) throw new ToolError('Give the booking a title.');
      for (const k of ['date', 'end_date']) if (a[k] && !isDate(a[k])) throw new ToolError(`${k} must be YYYY-MM-DD.`);
      const conf = str(a.confirmation, 40), existing = core.allReservations(T, E).find(r => (conf && norm(r.conf) === norm(conf) && r.kind === kind) || (norm(r.title) === norm(title) && (!a.date || String(r.when || r.checkin || '').includes(core.fmtShort(a.date)))));
      if (existing) return { text: `Already in the trip: ${existing.title}${existing.conf ? ` (${existing.conf})` : ''}. Nothing added.`, data: { id: existing.id, existing: true } };
      const geo = a.address ? await geocode(env, a.address) : null, local = core.localCur(T, E), cur = str(a.currency, 3).toUpperCase();
      const amt = typeof a.amount === 'number' && a.amount > 0 ? a.amount : 0;
      const d = { kind, title, conf, date: a.date || '', time: hhmm(a.time), until: a.end_date || '', untilTime: hhmm(a.end_time), address: str(a.address, 200), phone: str(a.phone, 40),
        details: str(a.details, 600), provider: str(a.provider, 80), cancel: str(a.cancellation, 200), amt, cur: cur === 'USD' || cur === local ? cur : '', paid: a.paid !== false,
        toDay: a.add_to_itinerary !== false, ...(geo || {}), ...(kind === 'flight' ? { from: str(a.from, 3), to: str(a.to, 3) } : {}),
        segments: Array.isArray(a.segments) ? a.segments.slice(0, 8).map(g => ({ title: str(g.title, 80), date: isDate(g.date) ? g.date : '', time: hhmm(g.time), note: str(g.note, 200) })) : [] };
      const note = amt && cur && !d.cur ? ` The ${cur} amount isn’t in the trip’s currencies (USD, ${local}), so it wasn’t added to the budget.` : '';
      if (note) d.amt = 0;
      const id = await addAsAgent(env, me, trip, E2 => {
        const rid = core.createReservation(T, E2, me.author, trip.members.map(core.personName), d);
        // Its cost, paid: by the person whose agent this is (a tripmate), not "<name>'s agent", so balances add up.
        const x = E2.expenses.at(-1); if (x && x.by === me.author && x.paidBy === me.author) x.paidBy = me.person;
        return rid;
      });
      const outside = d.date && (d.date < T.start || d.date > T.end) ? ` Its date is outside the trip (${T.start} to ${T.end}), so it isn’t on the itinerary.` : '';
      return { text: `Added ${core.RES_KINDS[kind][2].toLowerCase()} “${title}” to ${T.title}${d.toDay && d.date && !outside ? ' and its itinerary' : ''}${geo ? ', on the map' : ''}.${outside}${note}`, data: { id } };
    }
    case 'add_stop': {
      const trip = await loadTrip(env, me, a.trip_id, { write: true }), { T } = trip, E = mergedEdits(trip.states);
      const di = T.days.findIndex(d => d.date === a.date); if (di < 0) throw new ToolError(`${a.date} isn’t a day of this trip (${T.start} to ${T.end}).`);
      const title = str(a.title, 120); if (!title) throw new ToolError('Give it a title.');
      const dup = core.dayStops(T, E, di).find(s => norm(s.title) === norm(title)); if (dup) return { text: `Already on ${a.date}: ${dup.title}. Nothing added.`, data: { existing: true } };
      const type = STOP_KINDS.includes(a.kind) ? a.kind : 'place', geo = type !== 'note' ? await geocode(env, a.address || '') : null;
      await addAsAgent(env, me, trip, E2 => core.addStop(T, E2, me.author, di, { name: title, addr: str(a.address, 200), ...(geo || {}) }, { type, time: hhmm(a.time), note: str(a.note, 600) }));
      return { text: `Added “${title}” to ${core.dayLong(a.date)}${geo ? ', on the map' : ''}.` };
    }
    case 'add_place': {
      const trip = await loadTrip(env, me, a.trip_id, { write: true }), E = mergedEdits(trip.states), name = str(a.name, 120); if (!name) throw new ToolError('Give the place a name.');
      const dup = E.places.find(p => !E.deleted.includes(p.id) && norm(p.name) === norm(name)); if (dup) return { text: `Already in Places to visit: ${dup.name}. Nothing added.`, data: { existing: true } };
      const geo = await geocode(env, a.address ? `${name}, ${a.address}` : name);
      await addAsAgent(env, me, trip, E2 => { core.savePlace(E2, me.author, { name, addr: str(a.address, 200), ...(geo || {}) }); if (a.note) E2.places.at(-1).note = str(a.note, 600); });
      return { text: `Saved “${name}” to Places to visit${geo ? ', on the map' : ''}.` };
    }
    case 'add_expense': {
      const trip = await loadTrip(env, me, a.trip_id, { write: true }), { T } = trip, E = mergedEdits(trip.states), people = trip.members.map(core.personName);
      const item = str(a.item, 120), amt = +a.amount; if (!item || !(amt > 0)) throw new ToolError('Give the expense a name and a positive amount.');
      const local = core.localCur(T, E), cur = (str(a.currency, 3) || local).toUpperCase(); if (cur !== 'USD' && cur !== local) throw new ToolError(`The trip’s currencies are USD and ${local}; convert the amount to one of them.`);
      const dup = core.userExpenses(E).find(x => norm(x.item) === norm(item) && (x.usd || x.zar) === amt); if (dup) return { text: `Already in the budget: ${dup.item}. Nothing added.`, data: { existing: true } };
      const pick = n => people.find(p => norm(p) === norm(n)) || '';
      const split = Array.isArray(a.split_between) && a.split_between.length ? a.split_between.map(pick).filter(Boolean) : people;
      await addAsAgent(env, me, trip, E2 => core.saveExpense(E2, me.author, { item, amt, cur, cat: CATS.includes(a.category) ? a.category : 'Other', paidBy: a.paid_by ? pick(a.paid_by) : '', split }));
      return { text: `Added the expense “${item}” (${cur} ${amt.toLocaleString('en-US')}).` };
    }
    case 'add_todo': {
      const trip = await loadTrip(env, me, a.trip_id, { write: true }), { T } = trip, E = mergedEdits(trip.states), text = str(a.text, 200), list = a.list === 'packing' ? 'packing' : 'todo';
      if (!text) throw new ToolError('Give the to-do some text.');
      if (core.todoList(T, E, list).some(x => norm(x.t) === norm(text))) return { text: `Already on the ${list === 'packing' ? 'packing list' : 'to-do list'}. Nothing added.`, data: { existing: true } };
      await addAsAgent(env, me, trip, E2 => core.addTodo(E2, me.author, text, list));
      return { text: `Added “${text}” to the ${list === 'packing' ? 'packing list' : 'to-do list'}.` };
    }
    case 'add_flight': {
      const number = str(a.number, 10).toUpperCase().replace(/\s+/g, ''); if (!/^[A-Z0-9]{2}\d{1,4}[A-Z]?$/.test(number)) throw new ToolError('number must be a flight number like BA283.');
      if (!isDate(a.date)) throw new ToolError('date must be YYYY-MM-DD.');
      const { flights = [] } = await flightview(env, me, '/api/flights');
      const have = flights.find(f => f.number === number && f.date === a.date); if (have) return { text: `Already in FlightView: ${fmtFlight(have).slice(2)}`, data: { id: have.id, existing: true } };
      const { candidates = [] } = await flightview(env, me, `/api/lookup?number=${encodeURIComponent(number)}&date=${a.date}`);
      const from = str(a.from, 4).toUpperCase(), to = str(a.to, 4).toUpperCase();
      const c = candidates.find(x => (!from || x.from?.iata === from) && (!to || x.to?.iata === to));
      if (!c) throw new ToolError(candidates.length ? `${number} flies ${candidates.map(x => `${x.from?.iata} → ${x.to?.iata}`).join(', ')} that day; say which with from and to.` : `No route found for ${number} on ${a.date}.`);
      const { flight } = await flightview(env, me, '/api/flights', { method: 'POST', body: JSON.stringify({ ...c, source: 'manual', confirmation: str(a.confirmation, 40), seat: str(a.seat, 12), cabin: a.cabin || '', notes: `Added by ${me.author}` }) });
      return { text: `Added to FlightView: ${fmtFlight(flight).slice(2)}`, data: { id: flight.id } };
    }
    case 'import_flights_from_text': {
      const text = String(a.text || '').slice(0, 200000); if (text.trim().length < 20) throw new ToolError('Pass the confirmation’s text.');
      const { drafts = [] } = await flightview(env, me, '/api/parse', { method: 'POST', body: JSON.stringify({ text }) });
      const usable = drafts.filter(d => d.from && d.to && d.date);
      if (!usable.length) return { text: drafts.length ? `Found ${drafts.length} flight(s) but couldn’t work out their airports; add them with add_flight.` : 'No flights found in that text.', data: { added: 0 } };
      const r = await flightview(env, me, '/api/flights/import', { method: 'POST', body: JSON.stringify({ flights: usable.map(d => ({ ...d, notes: [d.notes, `Added by ${me.author}`].filter(Boolean).join(' · ') })) }) });
      return { text: `Read ${usable.length} flight(s): ${usable.map(d => `${d.number || ''} ${d.from?.iata || d.from} → ${d.to?.iata || d.to} on ${d.date}`.trim()).join('; ')}. Added ${r.added}, already there ${r.skipped}.`, data: r };
    }
  }
  throw new ToolError(`Unknown tool ${name}.`);
}

/* ---------- changing and deleting (scope trips:edit) ---------- */
const parseStopId = id => { const m = /^(\d{4}-\d{2}-\d{2})\/(.+)$/.exec(String(id || '').trim()); return m ? { date: m[1], key: m[2] } : null; };
async function editTool(env, me, name, a) {
  const trip = await loadTrip(env, me, a.trip_id, { write: true }), { T } = trip, people = trip.members.map(core.personName);
  const pick = n => people.find(p => norm(p) === norm(n)) || '';
  for (const k of ['date', 'end_date', 'move_to_date']) if (a[k] && !isDate(a[k])) throw new ToolError(`${k} must be YYYY-MM-DD.`);
  const local = core.localCur(T, mergedEdits(trip.states)), curOf = c => { const x = str(c, 3).toUpperCase(); if (x && x !== 'USD' && x !== local) throw new ToolError(`The trip’s currencies are USD and ${local}; convert the amount to one of them.`); return x; };
  const geo = a.address ? await geocode(env, a.address) : null;
  return addAsAgent(env, me, trip, E => {
    switch (name) {
      case 'update_booking': case 'delete_booking': {
        const r = core.allReservations(T, E).find(x => x.id === a.booking_id);
        if (!r) throw new ToolError('No booking with that id; get_trip lists them as [booking …].');
        if (!r.user) throw new ToolError(`${r.title} is part of the trip’s original plan, which can’t be changed or deleted here.`);
        if (name === 'delete_booking') {
          const { expenses, stops } = core.bookingParts(E, r); core.deleteReservation(E, me.author, r);
          return { text: `Deleted the booking “${r.title}”${expenses.length ? `, its budget line` : ''}${stops.length ? ` and its ${stops.length === 1 ? 'itinerary entry' : `${stops.length} itinerary entries`}` : ''}.` };
        }
        const ch = {};
        if (a.title != null) { ch.title = str(a.title, 120); if (!ch.title) throw new ToolError('A booking needs a name.'); }
        if (a.confirmation != null) ch.conf = str(a.confirmation, 40);
        for (const [k, to, f] of [['phone', 'phone', 40], ['details', 'details', 600]]) if (a[k] != null) ch[to] = str(a[k], f);
        if (a.address != null) { ch.address = str(a.address, 200); ch.lat = geo?.lat ?? null; ch.lng = geo?.lng ?? null; }
        if (a.date != null) { if (!a.date) throw new ToolError('A booking needs a date; to remove it, use delete_booking.'); ch.date = a.date; }
        if (a.time != null) ch.time = hhmm(a.time); if (a.end_date != null) ch.until = a.end_date; if (a.end_time != null) ch.untilTime = hhmm(a.end_time);
        if (a.amount != null) { if (!(+a.amount >= 0)) throw new ToolError('amount must be 0 or more.'); ch.amt = +a.amount; }
        if (a.currency) ch.cur = curOf(a.currency); if (a.paid != null) ch.paid = !!a.paid;
        if (r.kind === 'flight' && (ch.date || ch.until) && core.bookingParts(E, r).stops.length > 1) throw new ToolError('This flight has several legs on the itinerary: to change its dates, delete it with delete_booking and add it again with add_reservation.');
        if (!Object.keys(ch).length) throw new ToolError('Nothing to change: give the fields that change.');
        core.updateReservation(T, E, me.author, r, { ...ch, paidBy: me.person, people });
        return { text: `Changed the booking “${E.reservations.find(x => x.id === r.id).title}”: ${Object.keys(ch).filter(k => k !== 'lng').map(k => ({ conf: 'confirmation', amt: 'cost', cur: 'currency', until: 'end date', untilTime: 'end time', lat: 'map pin' }[k] || k)).join(', ')}.${a.address != null && !geo ? ' The new address wasn’t found on the map.' : ''}` };
      }
      case 'update_stop': case 'delete_stop': {
        const id = parseStopId(a.stop_id), di = id ? T.days.findIndex(d => d.date === id.date) : -1;
        const s = di >= 0 ? core.dayStops(T, E, di).find(x => x.key === id.key) : null;
        if (!s) throw new ToolError('No itinerary entry with that id; get_trip lists them as [stop YYYY-MM-DD/…].');
        if (name === 'delete_stop') { core.deleteStop(T, E, me.author, di, s); return { text: `Took “${s.title || s.note}” off ${core.dayLong(id.date)}.` }; }
        const nd = a.move_to_date ? T.days.findIndex(d => d.date === a.move_to_date) : di;
        if (nd < 0) throw new ToolError(`${a.move_to_date} isn’t a day of this trip (${T.start} to ${T.end}).`);
        if (a.title != null && !s.user && str(a.title, 120) !== s.title) throw new ToolError(`“${s.title}” is part of the trip’s original plan: its time and note can change, not its name.`);
        if (s.res && nd !== di) throw new ToolError('This entry belongs to a booking: change the booking’s date with update_booking.');
        core.saveStop(T, E, me.author, di, s, { time: a.time != null ? hhmm(a.time) : s.time || '', note: a.note != null ? str(a.note, 600) : s.note || '', title: a.title != null ? str(a.title, 120) : '', day: nd });
        return { text: `Changed “${a.title || s.title}”${nd !== di ? `, now on ${core.dayLong(T.days[nd].date)}` : ''}.` };
      }
      case 'update_expense': case 'delete_expense': {
        const x = core.allExpenses(T, E).find(y => y.id === a.expense_id);
        if (!x) throw new ToolError('No budget line with that id; get_trip lists them as [expense …].');
        if (!x.user) throw new ToolError(`“${x.item}” is part of the trip’s original budget, which can’t be changed here.`);
        if (name === 'delete_expense') { core.deleteExpense(E, me.author, x); return { text: `Deleted the budget line “${x.item}”.` }; }
        const r = x.res && E.reservations.find(y => y.id === x.res);
        if (r && (a.amount != null || a.currency || a.paid_by != null)) core.updateReservation(T, E, me.author, r, { ...(a.amount != null ? { amt: +a.amount || 0 } : {}), ...(a.currency ? { cur: curOf(a.currency) } : {}), ...(a.paid_by != null ? { paid: !!pick(a.paid_by), paidBy: pick(a.paid_by) } : {}), people });
        const y = E.expenses.find(e => e.id === x.id) || x, cur = a.currency ? curOf(a.currency) : y.usd != null ? 'USD' : local;
        const amt = a.amount != null ? +a.amount : y.usd ?? y.zar ?? 0; if (!(amt > 0) && !r) throw new ToolError('amount must be more than 0; to remove the line, use delete_expense.');
        if (E.expenses.some(e => e.id === x.id)) core.saveExpense(E, me.author, { item: a.item != null ? str(a.item, 120) || y.item : y.item, cat: CATS.includes(a.category) ? a.category : y.cat, amt, cur,
          paidBy: a.paid_by != null ? pick(a.paid_by) : y.paidBy || '', split: Array.isArray(a.split_between) && a.split_between.length ? a.split_between.map(pick).filter(Boolean) : y.split || people }, x.id);
        return { text: `Changed the budget line “${a.item || x.item}”.` };
      }
      case 'delete_place': {
        const p = E.places.find(x => x.id === a.place_id && !E.deleted.includes(x.id)); if (!p) throw new ToolError('No place with that id; get_trip lists them as [place …].');
        core.deletePlace(E, me.author, p); return { text: `Took “${p.name}” off Places to visit.` };
      }
      case 'delete_todo': case 'set_todo_done': {
        const x = [...core.todoList(T, E, 'todo'), ...core.todoList(T, E, 'packing')].find(y => y.id === a.todo_id); if (!x) throw new ToolError('No to-do with that id; get_trip lists them as [to-do …].');
        if (name === 'set_todo_done') { const want = a.done !== false; if (core.isDone(E, x.id) !== want) core.toggleTodo(E, me.author, x); return { text: `${want ? 'Checked off' : 'Reopened'} “${x.t}”.` }; }
        if (/^b\d+$/.test(x.id)) throw new ToolError(`“${x.t}” is part of the trip’s original to-do list; it can be checked off (set_todo_done) but not removed.`);
        core.deleteTodo(E, me.author, x); return { text: `Removed “${x.t}”.` };
      }
    }
    throw new ToolError(`Unknown tool ${name}.`);
  });
}

/** The device id an agent writes as: one per user and connected app, stable across its tokens. */
export const agentDevice = async (userId, clientId) => 'mcp-' + (await hex(`${userId}|${clientId}`)).slice(0, 20);
