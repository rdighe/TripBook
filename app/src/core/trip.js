// A trip as TripBook sees it, as plain functions over two documents:
//   trip  the shared trip document from GET /api/trips/:id (days, places, reservations, budget, todos, docs, cover)
//   E     this device's edits, merged with every other device's (GET/PUT /api/trips/:id/state). Same shape and
//         same merge rules as the website (web/app.js, "merge & sync"), so the app and the website stay in step.
// No React and no storage here: the screens (src/lib/useTrip.ts) hold the state and save it.
import AIRPORT_TZ from './airportTz.js';

export const DAY_HUES = ['#e8590c', '#6741d9', '#a0522d', '#0b7285', '#c2255c', '#2b8a3e', '#1c7ed6', '#5f3dc4'];
export const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

export const emptyEdits = () => ({ stops: {}, order: {}, orderAt: {}, places: [], expenses: [], log: [], deleted: [], todoDone: {}, todoExtra: [],
  notes: { text: '', by: '', at: 0 }, reservations: [], stopEdits: {}, hidden: [], meta: { at: 0 }, dayTitles: {}, photoPicks: {} });

/** Fill in what an older or partial edits document lacks. */
export function normalizeEdits(e) {
  const E = { ...emptyEdits(), ...(e || {}) };
  E.dayTitles ||= {}; E.photoPicks ||= {}; E.notes ||= { text: '', by: '', at: 0 }; E.meta ||= { at: 0 };
  E.places = (E.places || []).map(p => (p.id ? p : { ...p, id: uid() }));
  E.expenses = (E.expenses || []).map(x => (x.id ? x : { ...x, id: uid() }));
  return E;
}

/** The trip document with its defaults, the assistant's suggestions placed in their days, and day colours. */
export function prepareTrip(t) {
  const T = JSON.parse(JSON.stringify(t || {}));
  for (const k of ['days', 'reservations', 'budget', 'todos', 'docs', 'unbudgeted', 'recommendations']) T[k] ||= [];
  T.places ||= {};
  T.recommendations.slice().reverse().forEach(r => {
    const d = T.days.find(x => x.date === r.date); if (!d) return;
    d.stops.splice(r.after == null ? d.stops.length : r.after + 1, 0, { type: 'idea', status: 'claude', time: r.time, title: r.title, place: r.place, note: r.note });
  });
  T.days.forEach((d, i) => { d.stops ||= []; d.color = DAY_HUES[i % DAY_HUES.length]; });
  return T;
}

/** Everyone's edits into E (in place): newest wins per item; deletions and log entries accumulate. As web/app.js mergeEdits. */
export function mergeEdits(E, o) {
  const del = new Set([...(E.deleted || []), ...(o.deleted || [])]);
  const newer = (x, y) => (x.upd || x.at || 0) >= (y.upd || y.at || 0);
  const byId = (a, b) => { const m = new Map(); [...a, ...b].forEach(x => { if (!x || !x.id || del.has(x.id)) return; const c = m.get(x.id); if (!c || newer(x, c)) m.set(x.id, x); }); return [...m.values()]; };
  new Set([...Object.keys(E.stops), ...Object.keys(o.stops || {})]).forEach(d => { E.stops[d] = byId(E.stops[d] || [], (o.stops || {})[d] || []); });
  Object.entries(o.order || {}).forEach(([d, ord]) => { if ((o.orderAt?.[d] || 0) > (E.orderAt[d] || 0)) { E.order[d] = ord; E.orderAt[d] = o.orderAt[d]; } });
  E.places = byId(E.places, o.places || []); E.expenses = byId(E.expenses, o.expenses || []); E.todoExtra = byId(E.todoExtra, o.todoExtra || []); E.reservations = byId(E.reservations, o.reservations || []);
  Object.entries(o.todoDone || {}).forEach(([k, v]) => { if (!E.todoDone[k] || (v.at || 0) > (E.todoDone[k].at || 0)) E.todoDone[k] = v; });
  Object.entries(o.stopEdits || {}).forEach(([k, v]) => { if (!E.stopEdits[k] || (v.upd || 0) > (E.stopEdits[k].upd || 0)) E.stopEdits[k] = v; });
  Object.entries(o.dayTitles || {}).forEach(([k, v]) => { if (!E.dayTitles[k] || (v.at || 0) > (E.dayTitles[k].at || 0)) E.dayTitles[k] = v; });
  E.photoPicks ||= {}; Object.entries(o.photoPicks || {}).forEach(([k, v]) => { if (!E.photoPicks[k] || (v.at || 0) > (E.photoPicks[k].at || 0)) E.photoPicks[k] = v; });
  if ((o.notes?.at || 0) > (E.notes.at || 0)) E.notes = o.notes;
  if ((o.meta?.at || 0) > (E.meta.at || 0)) E.meta = o.meta;
  E.hidden = [...new Set([...(E.hidden || []), ...(o.hidden || [])])];
  const seen = new Set(E.log.map(x => x.id)); (o.log || []).forEach(x => { if (!seen.has(x.id)) E.log.push(x); });
  E.log.sort((a, b) => a.at - b.at); E.deleted = [...del];
  return E;
}

/* ---------- stops ---------- */
export const isLodgePill = s => s.type === 'lodging' && /^check (in|out)\b/i.test(s.title || '');
export const lodgeName = s => (s.title || '').replace(/^check (in|out)\s*·\s*/i, '');
export const posOf = (T, s) => (s.lat != null ? { lat: s.lat, lng: s.lng, name: s.addr || s.title } : T.places[s.place] || null);
export const dayTitle = (E, d) => E.dayTitles[d.date]?.t ?? d.title ?? '';

/** A day's stops in order: the trip's own (with edits, minus hidden ones) and those added by tripmates, numbered. */
export function dayStops(T, E, di) {
  const d = T.days[di], hid = new Set(E.hidden);
  const base = d.stops.map((s, i) => ({ ...s, ...(E.stopEdits[`${d.date}:b${i}`] || {}), key: 'b' + i, base: true })).filter(s => !hid.has(`${d.date}:${s.key}`));
  const list = [...base, ...(E.stops[d.date] || []).map(s => ({ ...s, key: s.id, user: true, ...(s.ai ? { status: 'claude' } : {}) }))];
  const ord = E.order[d.date];
  if (ord) list.sort((a, b) => { const ia = ord.indexOf(a.key), ib = ord.indexOf(b.key); return (ia < 0 ? 1e3 + list.indexOf(a) : ia) - (ib < 0 ? 1e3 + list.indexOf(b) : ib); });
  // Added stops nobody has placed by hand (none of the day's order mentions them) go in time order when they have a time,
  // so a 12:00 lunch added after the day was arranged doesn't land at the end of it.
  const loose = list.filter(s => s.user && !(ord || []).includes(s.key) && minutesOf(s.time) != null);
  loose.forEach(s => { list.splice(list.indexOf(s), 1); const t = minutesOf(s.time), at = list.findIndex(x => { const m = minutesOf(x.time); return m != null && m > t; }); list.splice(at < 0 ? list.length : at, 0, s); });
  let n = 0; list.forEach(s => { s._n = posOf(T, s) && s.status !== 'claude' && s.type !== 'note' && !isLodgePill(s) ? ++n : null; });
  return list;
}

/* ---------- distances and travel ---------- */
export const km = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
export const dur = mins => (mins >= 60 ? `${Math.floor(mins / 60)} hr${mins % 60 ? ' ' + (mins % 60) + ' min' : ''}` : `${Math.max(1, mins)} min`);
export const dist = k => (k < 10 ? `${k.toFixed(1)} km` : `${Math.round(k).toLocaleString('en-US')} km`);
export const legKey = (a, b, mode) => `${mode}:${a.lat.toFixed(4)},${a.lng.toFixed(4)};${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;

/** Travel between two stops: real time and distance when LEGS has them (OpenStreetMap routing), else an estimate.
 *  `want(a, b, mode)` is asked to fetch the real leg when it is missing. As web/app.js legOf. */
/** @param {any} T @param {any} s @param {any} nxt @param {{ legs?: any, modes?: any, want?: (a: any, b: any, mode: string) => void }} [o] */
export function legOf(T, s, nxt, { legs = {}, modes = {}, want } = {}) {
  const p = posOf(T, s), q = posOf(T, nxt);
  if (!p || !q || p.world || q.world || km(p, q) < 0.05) return null;
  const straight = km(p, q), mode = modes[`${s.key}|${nxt.key}`] || (straight < 1.2 ? 'walk' : 'car'), L = legs[legKey(p, q, mode)];
  if (!L && straight <= 300 && want) want(p, q, mode);
  return { p, q, mode, straight, real: !!L, m: L ? L.m : Math.round(straight * 1.3 / (mode === 'walk' ? 4.8 : straight < 15 ? 35 : 65) * 60), km: L ? L.km : straight * 1.3, fly: straight > 300 };
}

/* ---------- time zones ---------- */
const AZ = new Map(); for (let i = 0; i < AIRPORT_TZ.codes.length; i += 5) AZ.set(AIRPORT_TZ.codes.slice(i, i + 3), AIRPORT_TZ.zones[parseInt(AIRPORT_TZ.codes.slice(i + 3, i + 5), 36)]);
/** An airport's time zone (IANA name), or ''. */
export const airportZone = iata => AZ.get(String(iata || '').toUpperCase()) || '';
/** A flight's departure airport, from its title ("UA 990 SFO → CPT", "UA1011 · IAD → CPT"), or ''. */
export const departureAirport = title => /\b([A-Z]{3})\s*(?:→|->|–|-)\s*[A-Z]{3}\b/.exec(title || '')?.[1] || '';
/** The moment a wall-clock time happens in an IANA zone (DST included), or NaN if the zone is unknown. */
export function zonedTime(date, hh, mm, zone) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const off = t => { const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(t / 6e4) * 6e4; };
    const [y, mo, d] = date.split('-').map(Number), wall = Date.UTC(y, mo - 1, d, +hh, +mm);
    let t = wall - off(wall); t = wall - off(t); return t;
  } catch { return NaN; }
}
/** When a stop's time happens: a flight's in its departure airport's zone (flight times are local there, wherever the
 *  trip is), anything else in the stop's or the trip's zone (else the device's). */
export function stopMoment(T, date, s, hh, mm) {
  const z = s.type === 'flight' ? airportZone(departureAirport(s.title)) : '';
  const t = z ? zonedTime(date, hh, mm, z) : NaN;
  return isFinite(t) ? t : new Date(`${date}T${String(hh).padStart(2, '0')}:${mm}:00${s.tz || T.tz || ''}`).getTime();
}

/* ---------- the map's lines ---------- */
/** A route's line from OpenStreetMap routing (Google's encoded-polyline format, 5 decimals) as [{lat, lng}]. */
export function decodePolyline(str) {
  const out = []; let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) {
      let b, shift = 0, res = 0;
      do { b = str.charCodeAt(i++) - 63; res |= (b & 31) << shift; shift += 5; } while (b >= 32 && i < str.length);
      const d = res & 1 ? ~(res >> 1) : res >> 1; if (k) lng += d; else lat += d;
    }
    out.push({ lat: lat / 1e5, lng: lng / 1e5 });
  }
  return out;
}
/** A flight's line: a gentle arc from p to q (bowed to one side, as flight maps draw them). */
export function flightArc(p, q, n = 40) {
  let dl = q.lng - p.lng; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
  const mx = p.lng + dl / 2, my = (p.lat + q.lat) / 2, bow = 0.18, cx = mx - (q.lat - p.lat) * bow, cy = my + dl * bow;
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return { lat: u * u * p.lat + 2 * u * t * cy + t * t * q.lat, lng: u * u * p.lng + 2 * u * t * cx + t * t * (p.lng + dl) }; });
}
/** The line from one stop to the next on the map: a flight's arc (far apart, or a flight between them), else the road
 *  or footpath route once OpenStreetMap routing has it (routes: legKey → encoded line; want asks for it), else straight. */
export function legPath(T, s, nxt, { routes = {}, modes = {}, want, fly = false } = {}) {
  const p = posOf(T, s), q = posOf(T, nxt);
  if (!p || !q || p.world || q.world) return null;
  const straight = km(p, q); if (straight < 0.05) return null;
  if (straight > 300 || ((fly || s.type === 'flight') && straight > 50)) return { kind: 'fly', pts: flightArc(p, q) };
  const mode = modes[`${s.key}|${nxt.key}`] || (straight < 1.2 ? 'walk' : 'car'), r = routes[legKey(p, q, mode)];
  if (!r && want) want(p, q, mode);
  return { kind: mode, pts: r ? decodePolyline(r) : [p, q], real: !!r };
}
/** A day's lines for the map, stop to stop in order (a flight with no place of its own between two stops makes theirs a
 *  flight). story: [{ s, p }] as the map lists the day (p null for stops with no place). */
export function dayPaths(T, story, opts) {
  const out = []; let prev = null, flew = false;
  for (const y of story) {
    if (!y.p) { if (y.s.type === 'flight') flew = true; continue; }
    if (prev) { const L = legPath(T, prev.s, y.s, { ...opts, fly: flew }); if (L) out.push(L); }
    prev = y; flew = false;
  }
  return out;
}

/* ---------- reservations ---------- */
export const RES_KINDS = { flight: ['Flights', 'airplane', 'Flight'], lodging: ['Lodging', 'bed.double.fill', 'Lodging'], car: ['Rental cars', 'car.fill', 'Rental car'],
  transfer: ['Transfers', 'bus.fill', 'Transfer'], activity: ['Activities', 'ticket.fill', 'Activity'], food: ['Restaurants', 'fork.knife', 'Restaurant'], other: ['Other', 'ticket.fill', 'Other'] };
export const userReservations = E => E.reservations.filter(r => !E.deleted.includes(r.id));
export const allReservations = (T, E) => [...T.reservations, ...userReservations(E).map(r => ({ ...r, user: true }))];
export const resWhen = r => r.when || (r.checkin ? `${r.checkin.split('·')[0].trim()} – ${(r.checkout || '').split('·')[0].trim()}` : '');
export const resStatus = r => (r.status === 'paid' ? 'Paid' : r.status === 'points' ? 'Paid with points' : r.status === 'owed' ? 'Payment due' : '');

/* ---------- checklists ---------- */
export const PACKING = ['Passports', 'Phone chargers', 'Power adapters', 'Medication', 'Sunscreen', 'Sunglasses', 'Comfortable walking shoes', 'Rain jacket', 'Toiletries', 'Travel insurance documents', 'Headphones', 'Reusable water bottle'];
export const todoList = (T, E, kind) => [...(kind === 'todo' ? T.todos.map((t, i) => ({ id: 'b' + i, t })) : []), ...E.todoExtra.filter(x => !E.deleted.includes(x.id) && (x.list || 'todo') === kind)];
export const isDone = (E, id) => !!E.todoDone[id]?.v;

/* ---------- edits (each returns the activity-log entry; the caller saves) ---------- */
export function logAct(E, me, action, detail) {
  E.log.push({ id: uid(), at: Date.now(), by: me, action, detail });
  if (E.log.length > 800) E.log = E.log.slice(-800);
}
export function addStop(T, E, me, di, v, extra = {}) {
  const date = T.days[di].date, at = Date.now();
  (E.stops[date] ||= []).push({ id: uid(), type: extra.type || 'place', title: v.name, addr: v.addr || '', lat: v.lat ?? null, lng: v.lng ?? null, time: extra.time || '', note: extra.note || '', tags: v.tags || '', by: me, at, upd: at });
  if (E.order[date]) E.order[date].push(E.stops[date].at(-1).id);
  if (extra.time) placeByTime(T, E, di, E.stops[date].at(-1).id);
  logAct(E, me, 'added', `${v.name} to ${fmtShort(date)}`);
}
export function setDayTitle(E, me, d, t) { t = t.trim(); E.dayTitles[d.date] = { t, at: Date.now(), by: me }; logAct(E, me, 'renamed', `${fmtShort(d.date)} to “${t}”`); }
export function setNotes(E, me, text) { E.notes = { text, by: me, at: Date.now() }; }
export function toggleTodo(E, me, item) {
  const v = !isDone(E, item.id); E.todoDone[item.id] = { v, by: me, at: Date.now() };
  logAct(E, me, v ? 'checked off' : 'reopened', item.t);
}
export function addTodo(E, me, t, list = 'todo') { E.todoExtra.push({ id: uid(), t, list, by: me, at: Date.now() }); logAct(E, me, list === 'packing' ? 'added to the packing list' : 'added the to-do', t); }
export function deleteTodo(E, me, item) { E.deleted.push(item.id); logAct(E, me, 'removed the to-do', item.t); }
export function savePlace(E, me, v) { E.places.push({ id: uid(), name: v.name, addr: v.addr || '', lat: v.lat ?? null, lng: v.lng ?? null, note: '', by: me, at: Date.now() }); logAct(E, me, 'saved', v.name); }
export function deletePlace(E, me, p) { E.places = E.places.filter(x => x.id !== p.id); E.deleted.push(p.id); logAct(E, me, 'removed', `${p.name || 'a place'} from Places to visit`); }
/** What a booking brought with it: its budget line and its itinerary entries. Budget lines from before they were linked
 *  (no `res`) are matched by being added with the booking, in the same moment, under its name. As web/app.js bookingParts. */
export function bookingParts(E, r) {
  const mine = x => x.res === r.id || (!x.res && x.at === r.at && x.by === r.by && x.item === r.title);
  return { expenses: E.expenses.filter(mine), stops: Object.entries(E.stops).flatMap(([date, list]) => (list || []).filter(s => s.res === r.id).map(s => [date, s])) };
}
/** Delete a booking with its budget line and itinerary entries, so deleting it doesn't leave its cost in the budget. */
export function deleteReservation(E, me, r) {
  const { expenses, stops } = bookingParts(E, r), gone = new Set([r.id, ...expenses.map(x => x.id), ...stops.map(([, s]) => s.id)]);
  E.reservations = E.reservations.filter(x => x.id !== r.id);
  E.expenses = E.expenses.filter(x => !gone.has(x.id));
  for (const [date] of stops) E.stops[date] = E.stops[date].filter(s => !gone.has(s.id));
  E.deleted.push(...gone);
  logAct(E, me, 'deleted the booking', r.title || '');
}
/** Remove a stop from a day: a tripmate's stop is deleted, one of the trip's own is hidden. */
export function deleteStop(T, E, me, di, s) {
  const d = T.days[di];
  if (s.user) { E.stops[d.date] = (E.stops[d.date] || []).filter(x => x.id !== s.key); E.deleted.push(s.key); } else E.hidden.push(`${d.date}:${s.key}`);
  logAct(E, me, s.status === 'claude' ? 'hid the suggestion' : 'removed', `${s.title} from ${fmtShort(d.date)}`);
}
/** Move a stop within its day (the full order is stored, newest wins). */
export function moveStop(T, E, me, di, from, to) {
  const d = T.days[di], list = dayStops(T, E, di), keys = list.map(s => s.key);
  const [k] = keys.splice(from, 1); keys.splice(to, 0, k);
  E.order[d.date] = keys; E.orderAt[d.date] = Date.now();
  logAct(E, me, 'moved', `${list[from]?.title} ${to < from ? 'earlier' : 'later'} on ${fmtShort(d.date)}`);
}

/* ---------- dates ---------- */
const dFmt = (iso, o) => new Date(iso + 'T12:00:00').toLocaleDateString('en-US', o);
export const fmtShort = iso => dFmt(iso, { weekday: 'short', month: 'short', day: 'numeric' });
export const dayLong = iso => dFmt(iso, { weekday: 'long', month: 'long', day: 'numeric' });
export const md = iso => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
export const fmtRange = (a, b) => {
  const sameYear = a.slice(0, 4) === b.slice(0, 4), sameMonth = sameYear && a.slice(5, 7) === b.slice(5, 7);
  return `${dFmt(a, { month: 'short', day: 'numeric' })} – ${sameMonth ? dFmt(b, { day: 'numeric' }) : dFmt(b, { month: 'short', day: 'numeric' })}, ${b.slice(0, 4)}`;
};
export const daysUntil = iso => Math.ceil((new Date(iso + 'T00:00:00') - new Date(new Date().toDateString())) / 864e5);
export const ago = t => { if (!t) return ''; const m = Math.round((Date.now() - t) / 6e4); if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };

/* ---------- people ---------- */
const PEOPLE_HUES = ['#3a6fd8', '#1f9d6b', '#c7851a', '#0e8fa3', '#b3418c', '#6b7f22', '#8d6a45', '#5a6b7d'];
export const hueFor = s => PEOPLE_HUES[[...String(s || '?')].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % PEOPLE_HUES.length];
export const initials = n => String(n || '?').split(/[\s@._-]+/).filter(Boolean).slice(0, 2).map(x => x[0].toUpperCase()).join('');
export const personName = m => m.name || (m.email || '').split('@')[0] || 'Tripmate';

/* ---------- photos (Wikipedia via /api/photo) ---------- */
export const photoKey = (name, near) => `${name.toLowerCase()}@${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}`;
/** A Wikimedia photo at another width. Wikimedia only serves its standard widths (any other gives an error), so the
 *  width is rounded up to one of them. Photos from elsewhere are left as they are. */
const WIKI_WIDTHS = [60, 120, 250, 330, 500, 960, 1280, 1920];
export const bigger = (src, w) => (src && /\/\d+px-/.test(src) ? src.replace(/\/(\d+)px-/, `/${WIKI_WIDTHS.find(x => x >= w) || 1920}px-`) : src);
const NO_PHOTO = new Set(['flight', 'transfer', 'car', 'note', 'info']);
export const wantsPhoto = s => !NO_PHOTO.has(s.type) && !isLodgePill(s);
export const photoName = (T, s) => { const p = T.places[s.place]; return (p && s.status !== 'claude' && !/airport/i.test(p.name) ? p.name : s.title).replace(/^(check (in|out)|land at)\s*·?\s*/i, ''); };
/** What a booking's photo is of: its place's name (or its own title) and where it is (the booking's own position, else its
 *  place's), or null for flights. Used by the booking sheet and the travel wallet's cards, so both show the same photo. */
export function resPhotoSubject(T, r) {
  if (!r || r.kind === 'flight') return null;
  const p = r.lat != null ? { lat: r.lat, lng: r.lng } : T.places[r.place];
  return { name: photoName(T, { title: r.title, place: r.place }), near: p && !p.world && p.lat != null ? { lat: p.lat, lng: p.lng } : null };
}
export const tagFrom = desc => { if (!desc) return ''; const t = desc.split(/ (in|near|on|at|of) /)[0]; return t.length > 34 ? '' : t[0].toUpperCase() + t.slice(1); };
/** The first page from /api/photo that names the place and is within 50 km of it. As web/shell.js wikiPhoto. */
export function pickPhoto(pages, name, near) {
  const words = name.toLowerCase().split(/[^a-z0-9à-ÿ]+/).filter(w => w.length > 3 && !['hotel', 'house', 'villa', 'guest', 'international', 'airport', 'national', 'the'].includes(w));
  const pg = (pages || []).find(pg => {
    if (!pg.src || !words.some(w => pg.title.toLowerCase().includes(w))) return false;
    if (near && pg.lat != null) return km(near, { lat: pg.lat, lng: pg.lng }) < 50;
    return true;
  });
  return pg ? { src: pg.src, title: pg.title, desc: pg.desc } : null;
}
/** Places on the trip worth a cover photo, in trip order. */
export function coverCandidates(T, E) {
  const seen = new Set(), out = [];
  T.days.forEach((d, di) => dayStops(T, E, di).forEach(s => { if (!wantsPhoto(s)) return; const p = posOf(T, s), n = photoName(T, s); if (!p || p.world || seen.has(n)) return; seen.add(n); out.push({ name: n, near: p }); }));
  E.places.forEach(p => { if (!seen.has(p.name) && p.lat != null) { seen.add(p.name); out.push({ name: p.name, near: p }); } });
  return out.slice(0, 24);
}

/** Local reminders before flights, transfers, check-ins and timed plans (the phone schedules them). As web/app.js buildReminders. */
export function buildReminders(T, E, tripId) {
  const lead = { flight: 180, transfer: 60, car: 60, safari: 60, activity: 60, garden: 60, food: 60, lodging: 0, place: 30, idea: 30 }, out = [];
  T.days.forEach((d, di) => dayStops(T, E, di).forEach(s => {
    if (s.status === 'claude' || lead[s.type] == null) return;
    const m = /^~?(\d{1,2})[:h](\d{2})/.exec(s.time || ''); if (!m) return;
    if (s.type === 'lodging' && !/check in/i.test(s.title)) return;
    if (s.type === 'flight' && !/→/.test(s.title)) return;
    const at = stopMoment(T, d.date, s, m[1], m[2]) - lead[s.type] * 6e4;
    if (!(at > Date.now())) return;
    const when = s.type === 'flight' ? 'Departs in 3 hours' : s.type === 'lodging' ? 'Check-in is open' : lead[s.type] >= 60 ? 'Starts in 1 hour' : 'Coming up';
    out.push({ id: `${tripId}:${d.date}:${s.key}`, at, title: s.title.replace(/^Check in · /, ''), body: `${when} · ${s.time}${s.note ? ' · ' + s.note.slice(0, 90) : ''}` });
  }));
  return out.sort((a, b) => a.at - b.at);
}

/** Shortest order for a day's untimed places between its first and last (nearest neighbour, then 2-opt). Returns the
 *  km saved, or a reason it can't. As web/app.js optimizeDay. */
export function optimizeDay(T, E, me, di) {
  const d = T.days[di], list = dayStops(T, E, di).filter(s => s.status !== 'claude'), P = i => posOf(T, list[i]);
  const idx = list.map((s, i) => (posOf(T, s) && !posOf(T, s).world && !isLodgePill(s) && !/^~?\d/.test(s.time || '') ? i : -1)).filter(i => i >= 0);
  if (idx.length < 4) return { error: 'Add at least four places without set times to optimize this day' };
  const first = idx[0], last = idx[idx.length - 1];
  let route = [first], rest = idx.slice(1, -1);
  while (rest.length) { const cur = P(route.at(-1)); rest.sort((a, b) => km(cur, P(a)) - km(cur, P(b))); route.push(rest.shift()); }
  route.push(last);
  const len = r => r.slice(1).reduce((t, i, k) => t + km(P(r[k]), P(i)), 0);
  for (let improved = true, guard = 0; improved && guard < 50; guard++) {
    improved = false;
    for (let a = 1; a < route.length - 2; a++) for (let b = a + 1; b < route.length - 1; b++) { const r2 = [...route.slice(0, a), ...route.slice(a, b + 1).reverse(), ...route.slice(b + 1)]; if (len(r2) < len(route) - 1e-6) { route = r2; improved = true; } }
  }
  const before = len(idx), after = len(route);
  if (before - after < 0.2) return { error: 'This day is already in the shortest order' };
  const keys = list.map(s => s.key); idx.forEach((slot, k) => { keys[slot] = list[route[k]].key; });
  E.order[d.date] = [...keys, ...dayStops(T, E, di).map(s => s.key).filter(k => !keys.includes(k))]; E.orderAt[d.date] = Date.now();
  logAct(E, me, 'optimized the route for', `${fmtShort(d.date)} (${dist(before - after)} shorter)`);
  return { saved: before - after };
}

/** Make the assistant's suggestion a real stop on its day, where it was suggested. As web/app.js adopt. */
export function adoptSuggestion(T, E, me, di, key) {
  const s = dayStops(T, E, di).find(x => x.key === key); if (!s) return;
  const d = T.days[di];
  if (s.user) { const u = (E.stops[d.date] || []).find(x => x.id === key); if (u) { delete u.ai; u.upd = Date.now(); u.updBy = me; } logAct(E, me, 'added', `${s.title} to ${fmtShort(d.date)}`); return; }
  const p = posOf(T, s), id = uid(), ord = dayStops(T, E, di).map(x => x.key);
  ord[ord.indexOf(key)] = id;
  E.hidden.push(`${d.date}:${key}`);
  (E.stops[d.date] ||= []).push({ id, type: 'place', title: s.title, addr: p?.name || '', lat: p?.lat ?? null, lng: p?.lng ?? null, time: s.time || '', note: s.note || '', by: me, at: Date.now(), upd: Date.now() });
  E.order[d.date] = ord; E.orderAt[d.date] = Date.now();
  logAct(E, me, 'added', `${s.title} to ${fmtShort(d.date)}`);
}

/** The day's route in Google Maps (driving, up to 8 stops between), or '' when it isn't a drivable day. */
export function dayRouteUrl(T, E, di) {
  const pts = dayStops(T, E, di).filter(s => s.status !== 'claude').map(s => posOf(T, s)).filter(p => p && !p.world).filter((p, i, a) => !i || km(p, a[i - 1]) > 0.05);
  if (pts.length < 2 || pts.some((p, i) => i && km(p, pts[i - 1]) > 400)) return '';
  const f = p => `${p.lat},${p.lng}`, mid = pts.slice(1, -1).slice(0, 8);
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${f(pts[0])}&destination=${f(pts.at(-1))}${mid.length ? '&waypoints=' + mid.map(f).join('%7C') : ''}`;
}

/* ---------- stop edits (the stop sheet) ---------- */
/** Save a stop's time, note and (for tripmates' stops and notes) name; a new day moves it there. As web/app.js stopSheet. */
export function saveStop(T, E, me, di, s, { time = '', note = '', title = '', day = di }) {
  const d = T.days[di];
  if (day !== di) return moveToDay(T, E, me, di, s, day, { time, note, title });
  if (s.user) {
    const u = (E.stops[d.date] || []).find(x => x.id === s.key); if (!u) return;
    const moved = (u.time || '') !== time;
    Object.assign(u, { time, note, title: title || u.title, upd: Date.now(), updBy: me });
    if (moved) placeByTime(T, E, di, s.key);
    logAct(E, me, 'edited', `${u.title} on ${fmtShort(d.date)}`);
  } else {
    const moved = (s.time || '') !== time;
    E.stopEdits[`${d.date}:${s.key}`] = { time, note, upd: Date.now(), by: me };
    if (moved) placeByTime(T, E, di, s.key);
    logAct(E, me, 'edited', `${s.title} on ${fmtShort(d.date)}`);
  }
}
export function moveToDay(T, E, me, di, s, nd, upd = {}) {
  const p = posOf(T, s); deleteStop(T, E, me, di, s);
  addStop(T, E, me, nd, { name: upd.title || s.title, addr: s.addr || p?.name || '', lat: p?.lat ?? null, lng: p?.lng ?? null }, { type: s.type === 'note' ? 'note' : 'place', time: upd.time ?? s.time, note: upd.note ?? s.note });
}
/** A saved place onto a day (it leaves Places to visit). */
export function placeToDay(T, E, me, p, di) {
  E.places = E.places.filter(x => x.id !== p.id); E.deleted.push(p.id);
  addStop(T, E, me, di, p, { note: p.note || '' });
}
export function savePlaceNote(E, me, v, note = '', ai = false) {
  E.places.push({ id: uid(), name: v.name, addr: v.addr || '', lat: v.lat ?? null, lng: v.lng ?? null, note, by: me, at: Date.now(), ...(ai ? { ai: true } : {}) });
  logAct(E, me, 'saved', `${v.name} to Places to visit`);
}

/* ---------- money ---------- */
export const CATS = { Flights: ['airplane', '#1c7ed6'], Lodging: ['bed.double.fill', '#6741d9'], Activities: ['ticket.fill', '#f2543d'], Transport: ['car.fill', '#2b8a3e'], Food: ['fork.knife', '#e8590c'], Other: ['ellipsis', '#868e96'] };
/** The trip's local currency and its rate per US dollar. As web/app.js LOCAL and rate. */
export const localCur = (T, E) => E.meta.local || T.localCurrency || (T.budget.some(b => b.zar) ? 'ZAR' : 'USD');
export const rateOf = (T, E) => +(E.meta.rate || T.defaultRate || 1);
export const usdOf = (b, rate) => (b.usd || 0) + (b.zar || 0) / rate;
export const fUSD = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const fLOC = (n, cur) => (cur === 'USD' ? '$' : cur + ' ') + n.toLocaleString('en-US', { maximumFractionDigits: 0 });
export const userExpenses = E => E.expenses.filter(x => !E.deleted.includes(x.id));
export const allExpenses = (T, E) => [...T.budget, ...userExpenses(E).map(x => ({ ...x, user: true }))];
/** Totals, categories, points, balances between tripmates and the fewest payments to settle up. As web/app.js budgetCalc. */
export function budgetCalc(T, E, people) {
  const rate = rateOf(T, E), items = allExpenses(T, E), sum = (a, f) => a.reduce((t, b) => t + f(b), 0), u = b => usdOf(b, rate);
  const cats = Object.keys(CATS).map(c => [c, sum(items.filter(b => b.cat === c), u)]).filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]);
  const pts = {}; items.filter(b => b.points).forEach(b => { pts[b.unit] = (pts[b.unit] || 0) + b.points; });
  const bal = {}; people.forEach(p => { bal[p] = 0; });
  items.filter(b => b.paidBy && b.split?.length).forEach(b => { const v = u(b); bal[b.paidBy] = (bal[b.paidBy] || 0) + v; b.split.forEach(n => { bal[n] = (bal[n] || 0) - v / b.split.length; }); });
  const settle = [], cred = Object.entries(bal).filter(([, v]) => v > 0.005), debt = Object.entries(bal).filter(([, v]) => v < -0.005).map(([n, v]) => [n, -v]);
  cred.sort((a, b) => b[1] - a[1]); debt.sort((a, b) => b[1] - a[1]);
  while (cred.length && debt.length) { const amt = Math.min(cred[0][1], debt[0][1]); settle.push([debt[0][0], cred[0][0], amt]); cred[0][1] -= amt; debt[0][1] -= amt; if (cred[0][1] < 0.005) cred.shift(); if (debt[0][1] < 0.005) debt.shift(); }
  return { items, rate, total: sum(items, u), paid: sum(items.filter(b => b.status === 'paid'), u), owed: sum(items.filter(b => b.status === 'owed'), u), cats, pts,
    redeemed: sum(items, b => b.valueZar || 0), bal, settle, splitCount: items.filter(b => b.paidBy && b.split?.length).length };
}
/** Add or change an expense ({item, cat, amt, cur, paidBy, split}). Amounts in the local currency are kept in `zar`, as the website does. */
export function saveExpense(E, me, v, id) {
  const usd = v.cur === 'USD';
  const rec = { item: v.item, cat: v.cat, usd: usd ? v.amt : undefined, zar: usd ? undefined : v.amt, status: v.paidBy ? 'paid' : 'owed', paidBy: v.paidBy || '', split: v.split, upd: Date.now() };
  const x = id && E.expenses.find(e => e.id === id);
  if (x) { Object.assign(x, rec); logAct(E, me, 'edited the expense', rec.item); }
  else { E.expenses.push({ id: uid(), ...rec, by: me, at: Date.now() }); logAct(E, me, 'added the expense', `${rec.item} · ${v.cur} ${v.amt.toLocaleString()}`); }
}
export function deleteExpense(E, me, x) { E.expenses = E.expenses.filter(e => e.id !== x.id); E.deleted.push(x.id); logAct(E, me, 'deleted the expense', x.item || ''); }
export function setBudgetLimit(E, me, usd) { E.meta = { ...E.meta, budget: usd || 0, at: Date.now() }; logAct(E, me, 'set the budget', usd ? fUSD(usd) : 'none'); }
export function setCurrency(E, me, local, rate) { E.meta = { ...E.meta, ...(local ? { local } : {}), rate, at: Date.now() }; if (local) logAct(E, me, 'set the local currency to', local); }

/* ---------- new reservations ---------- */
const RES_CAT = { flight: 'Flights', lodging: 'Lodging', car: 'Transport', transfer: 'Transport', food: 'Food' };
/** Save a reservation and, when asked, its itinerary stops (check-in and check-out for lodging, each leg for flights)
 *  and its cost as an expense. Returns the reservation id. As web/app.js createReservation. */
export function createReservation(T, E, me, people, d) {
  const id = uid(), t = Date.now(), amt = +d.amt || 0, cur = d.cur || localCur(T, E), inTrip = x => x && x >= T.start && x <= T.end;
  const when = [d.date && fmtShort(d.date), d.time, d.until && '– ' + fmtShort(d.until), d.untilTime].filter(Boolean).join(' ');
  const details = [d.details, d.provider && `Booked with ${d.provider}`, d.cancel && `Cancellation: ${d.cancel}`].filter(Boolean).join('\n');
  const r = { id, kind: d.kind, title: d.title, conf: d.conf || '', when, date: d.date || '', time: d.time || '', until: d.until || '', untilTime: d.untilTime || '',
    address: d.address || '', lat: d.lat ?? null, lng: d.lng ?? null, phone: d.phone || '', details,
    cost: amt ? `${cur} ${amt.toLocaleString()}` : '', status: amt ? (d.paid ? 'paid' : 'owed') : '', by: me, at: t, upd: t, ...(d.fv ? { fv: d.fv } : {}),
    ...(d.kind === 'flight' && d.from && d.to ? { from: String(d.from).trim().toUpperCase(), to: String(d.to).trim().toUpperCase(), title: withRoute(d.title, String(d.from).trim().toUpperCase(), String(d.to).trim().toUpperCase()) } : {}) };
  E.reservations.push(r);
  if (amt) E.expenses.push({ id: uid(), item: r.title, cat: RES_CAT[d.kind] || 'Activities', [cur === 'USD' ? 'usd' : 'zar']: amt, status: d.paid ? 'paid' : 'owed', paidBy: d.paid ? me : '', split: people, res: id, by: me, at: t });
  if (d.toDay) addBookingStops(T, E, me, r, d);
  logAct(E, me, 'added the reservation', r.title);
  return id;
}
/** A booking's itinerary entries: check-in and check-out for stays, each leg for flights, else one on its date. */
function addBookingStops(T, E, me, r, d) {
  const t = Date.now(), inTrip = x => x && x >= T.start && x <= T.end;
  const stop = (date, x) => {
    if (!inTrip(date)) return;
    const sid = uid(); (E.stops[date] ||= []).push({ id: sid, type: r.kind === 'other' ? 'place' : r.kind, addr: r.address, lat: r.lat, lng: r.lng, note: '', res: r.id, by: me, at: t, upd: t, ...x });
    if (E.order[date]) E.order[date].push(sid);
    if (x.time) placeByTime(T, E, T.days.findIndex(dd => dd.date === date), sid);
  };
  const segs = (d.segments || []).filter(g => inTrip(g.date));
  if (r.kind === 'flight' && segs.length) segs.forEach(g => stop(g.date, { title: g.title || r.title, time: g.time || '', note: g.note || '', lat: null, lng: null, addr: '' }));
  else stop(d.date, { title: r.kind === 'lodging' ? `Check in · ${r.title}` : r.title, time: d.time || '' });
  if (r.kind === 'lodging' && d.until) stop(d.until, { title: `Check out · ${r.title}`, time: d.untilTime || '' });
}
/** A booking's dates and times: stored on it since bookings had them, else read off its itinerary entries. */
export function bookingDates(E, r) {
  if (r.date) return { date: r.date, time: r.time || '', until: r.until || '', untilTime: r.untilTime || '' };
  const { stops } = bookingParts(E, r), out = /^check out/i, first = stops.find(([, s]) => !out.test(s.title || '')), last = stops.find(([, s]) => out.test(s.title || ''));
  return { date: first?.[0] || '', time: first?.[1].time || '', until: last?.[0] || '', untilTime: last?.[1].time || '' };
}
/** Change a tripmate's booking (as the booking sheet's Edit): its details, cost and dates, keeping its budget line and
 *  itinerary entries in step. ch: any of title, conf, address, lat, lng, phone, details, amt, cur, paid, paidBy, people,
 *  date, time, until, untilTime. Returns false if it isn't a booking that can be changed. */
export function updateReservation(T, E, me, r, ch) {
  const x = E.reservations.find(y => y.id === r.id); if (!x) return false;
  const t = Date.now(), { expenses, stops } = bookingParts(E, x), was = bookingDates(E, x);
  for (const k of ['title', 'conf', 'address', 'phone', 'details']) if (ch[k] != null) x[k] = ch[k];
  if (ch.lat !== undefined) { x.lat = ch.lat; x.lng = ch.lng; }
  if (x.kind === 'flight' && x.from && x.to) x.title = withRoute(x.title, x.from, x.to);
  // its cost: the budget line follows (made, changed, or removed when the cost goes to nothing)
  if (ch.amt != null || ch.paid != null || ch.cur) {
    const e = expenses[0], local = localCur(T, E);
    const cur = ch.cur || (e ? (e.usd != null ? 'USD' : local) : (String(x.cost || '').split(' ')[0] === 'USD' ? 'USD' : local));
    const amt = ch.amt != null ? +ch.amt || 0 : e ? (e.usd ?? e.zar ?? 0) : parseFloat(String(x.cost || '').replace(/[^\d.]/g, '')) || 0;
    const paid = ch.paid != null ? !!ch.paid : x.status === 'paid' || x.status === 'points';
    x.cost = amt ? `${cur} ${amt.toLocaleString()}` : ''; x.status = amt ? (paid ? 'paid' : 'owed') : '';
    if (!amt) { for (const y of expenses) { E.expenses = E.expenses.filter(z => z.id !== y.id); E.deleted.push(y.id); } }
    else if (e) Object.assign(e, { usd: cur === 'USD' ? amt : undefined, zar: cur === 'USD' ? undefined : amt, status: paid ? 'paid' : 'owed', paidBy: paid ? e.paidBy || ch.paidBy || me : '', upd: t });
    else E.expenses.push({ id: uid(), item: x.title, cat: RES_CAT[x.kind] || 'Activities', [cur === 'USD' ? 'usd' : 'zar']: amt, status: paid ? 'paid' : 'owed', paidBy: paid ? ch.paidBy || me : '', split: ch.people || [], res: x.id, by: me, at: t, upd: t });
  }
  for (const y of bookingParts(E, x).expenses) if (y.item !== x.title) { y.item = x.title; y.upd = t; }
  // its dates: the itinerary entries are made again on the new days
  const now = { date: ch.date ?? was.date, time: ch.time ?? was.time, until: ch.until ?? was.until, untilTime: ch.untilTime ?? was.untilTime };
  const moved = ['date', 'time', 'until', 'untilTime'].some(k => (now[k] || '') !== (was[k] || ''));
  Object.assign(x, now, { when: [now.date && fmtShort(now.date), now.time, now.until && '– ' + fmtShort(now.until), now.untilTime].filter(Boolean).join(' ') || x.when });
  if (moved || (ch.lat !== undefined && stops.length)) {
    const gone = new Set(stops.map(([, s]) => s.id));
    for (const [date] of stops) E.stops[date] = (E.stops[date] || []).filter(s => !gone.has(s.id));
    E.deleted.push(...gone);
    if (stops.length) addBookingStops(T, E, me, x, now);
  } else for (const [, s] of stops) {
    const title = x.kind === 'lodging' ? s.title.replace(/·.*$/, `· ${x.title}`) : x.kind === 'flight' && stops.length > 1 ? s.title : x.title;
    if (s.title !== title || (ch.address != null && s.addr !== x.address)) Object.assign(s, { title, addr: x.address, upd: t });
  }
  x.upd = t; x.updBy = me;
  logAct(E, me, 'edited the booking', x.title);
  return true;
}
/** A flight's name with its route, "UA 990 SFO → CPT", unless it already names both airports (as web/app.js withRoute). */
export const withRoute = (title, from, to) => (new RegExp(`\\b${from}\\b[^A-Z]*\\b${to}\\b`).test(title) ? title : `${title} ${from} → ${to}`.trim());
/** A booking the assistant read from a confirmation, as createReservation's input. */
export const fromFound = (T, E, b, geo = {}) => ({ kind: RES_KINDS[b.kind] ? b.kind : 'other', title: b.title || 'Booking', conf: b.conf, date: b.date, time: b.time, until: b.endDate, untilTime: b.endTime,
  address: b.address, phone: b.phone, details: b.details, provider: b.provider, cancel: b.cancel, amt: b.amount, cur: b.currency === 'USD' ? 'USD' : localCur(T, E) === b.currency ? b.currency : '',
  paid: b.paid !== false, toDay: true, segments: b.segments, ...geo });
/** A FlightView flight as createReservation's input. */
export const fvLabel = x => `${x.number} ${x.from} → ${x.to}`;
export const fromFlightView = x => ({ kind: 'flight', title: fvLabel(x), from: x.from, to: x.to, conf: x.conf, date: x.date, time: x.time, until: x.arrDate !== x.date ? x.arrDate : '', untilTime: x.arrTime,
  details: [x.airline, x.seat && `Seat ${x.seat}`, x.cabin && x.cabin[0].toUpperCase() + x.cabin.slice(1), x.terminal && `Terminal ${x.terminal}`, x.aircraft].filter(Boolean).join(' · '),
  toDay: true, segments: [{ date: x.date, time: x.time, title: fvLabel(x) }], fv: x.id });

/* ---------- exports ---------- */
export const slug = T => (T.title || 'trip').replace(/[^\w]+/g, '-').toLowerCase();
/** The plan as a calendar file. As web/app.js exportICS. */
export function tripICS(T, E) {
  const pad = s => s.replace(/[-:]/g, ''), x = s => String(s).replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n'), res = allReservations(T, E);
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TripBook//EN', `X-WR-CALNAME:${x(T.title)}`];
  T.days.forEach((d, di) => dayStops(T, E, di).forEach(s => {
    if (s.status === 'claude') return;
    const m = /^~?(\d{2}):(\d{2})/.exec(s.time || ''), p = posOf(T, s), r = res.find(y => y.id === s.res);
    const desc = [s.note, r?.conf ? 'Confirmation ' + r.conf : ''].filter(Boolean).join(' · ');
    lines.push('BEGIN:VEVENT', `UID:${d.date}-${s.key}@tripbook`, 'DTSTAMP:20260101T000000Z', m ? `DTSTART:${pad(d.date)}T${m[1]}${m[2]}00` : `DTSTART;VALUE=DATE:${pad(d.date)}`, m ? 'DURATION:PT1H' : 'DURATION:P1D', `SUMMARY:${x(s.title)}`, desc && `DESCRIPTION:${x(desc)}`, p && `LOCATION:${x(p.name || s.addr || '')}`, 'END:VEVENT');
  }));
  lines.push('END:VCALENDAR');
  return lines.filter(Boolean).join('\r\n');
}
/** The places as KML for Google My Maps, a folder per day. As web/app.js exportKML. */
export function tripKML(T, E) {
  const x = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  const folders = T.days.map((d, di) => `<Folder><name>${x(fmtShort(d.date))}${dayTitle(E, d) ? ' · ' + x(dayTitle(E, d)) : ''}</name>${dayStops(T, E, di).filter(s => s.status !== 'claude' && posOf(T, s) && !posOf(T, s).world).map(s => { const p = posOf(T, s); return `<Placemark><name>${x((s._n ? s._n + '. ' : '') + s.title)}</name><description>${x([s.time, s.note].filter(Boolean).join(' · '))}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`; }).join('')}</Folder>`).join('');
  const saved = E.places.filter(p => p.lat != null).map(p => `<Placemark><name>${x(p.name)}</name><description>${x(p.note || p.addr || '')}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`).join('');
  return `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(T.title)}</name>${folders}${saved ? `<Folder><name>Places to visit</name>${saved}</Folder>` : ''}</Document></kml>`;
}
export const wikiPage = title => `https://en.wikipedia.org/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
export const mapsSearch = (p, name) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name || `${p.lat},${p.lng}`)}`;
export const mapsDir = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
export const cap = s => (s ? s[0].toUpperCase() + s.slice(1) : s);

/* ---------- overview and map summaries ---------- */
/** A stop's start as a time (ms), when it has one; uses the stop's or the trip's time zone like buildReminders. */
export function stopAt(T, d, s) {
  const m = /^~?(\d{1,2})[:h](\d{2})/.exec(s.time || ''); if (!m) return null;
  const t = stopMoment(T, d.date, s, m[1], m[2]);
  return isFinite(t) ? t : null;
}
/** The next planned stop with a time, from now on (or the trip's first, before it starts). */
export function nextUp(T, E, now = Date.now()) {
  for (let di = 0; di < T.days.length; di++) {
    const d = T.days[di];
    for (const s of dayStops(T, E, di)) {
      if (s.status === 'claude' || s.type === 'note') continue;
      const at = stopAt(T, d, s); if (at != null && at > now - 30 * 6e4) return { d, di, s, at };
    }
  }
  return null;
}
/** "SFO → CPT" style airport codes in a flight's title, or null. */
export function flightCodes(title) {
  const m = /\b([A-Z]{3})\s*(?:→|->|–|-|to)\s*([A-Z]{3})\b/.exec(title || '');
  return m ? { from: m[1], to: m[2], rest: (title || '').replace(m[0], '').replace(/[\s·,-]+$/, '').replace(/^[\s·,-]+/, '').trim() } : null;
}
/** A day at a glance: its planned stops, travel time and distance (estimates), and a stop worth a photo. */
export function daySummary(T, E, di, legs = {}) {
  const list = dayStops(T, E, di).filter(s => s.status !== 'claude');
  let m = 0, k = 0;
  list.forEach((s, i) => { const nx = list[i + 1]; const L = nx && legOf(T, s, nx, { legs }); if (L && !L.fly) { m += L.m; k += L.km; } });
  const hero = list.find(s => wantsPhoto(s) && posOf(T, s) && !posOf(T, s).world && s.type !== 'lodging') || list.find(s => wantsPhoto(s) && posOf(T, s) && !posOf(T, s).world);
  return { stops: list.filter(s => s.type !== 'note' && !isLodgePill(s)).length, mins: m, km: k, hero: hero ? { name: photoName(T, hero), near: posOf(T, hero) } : null, list };
}
/** Whole-trip numbers for the passport stamps. */
export function tripStats(T, E, legs = {}) {
  const places = new Set();
  let km = 0;
  T.days.forEach((d, di) => {
    const s = daySummary(T, E, di, legs); km += s.km;
    s.list.forEach(x => { if (posOf(T, x) && x.type !== 'note' && !isLodgePill(x) && !['flight', 'transfer', 'car'].includes(x.type)) places.add(photoName(T, x)); });
  });
  return { days: T.days.length, places: places.size + E.places.length, km };
}
/** Nights between two dates, if both parse. */
export const nights = (a, b) => { const x = Date.parse(a), y = Date.parse(b); return isFinite(x) && isFinite(y) && y > x ? Math.round((y - x) / 864e5) : 0; };

/* ---------- flights and stays, normalised for the travel wallet ---------- */
const AIRLINES = { UA: 'United Airlines', '4Z': 'Airlink', SA: 'South African Airways', BA: 'British Airways', AA: 'American Airlines', DL: 'Delta', LH: 'Lufthansa', KL: 'KLM',
  AF: 'Air France', EK: 'Emirates', QR: 'Qatar Airways', ET: 'Ethiopian Airlines', FA: 'FlySafair', LX: 'SWISS', VS: 'Virgin Atlantic', TK: 'Turkish Airlines', AS: 'Alaska Airlines',
  B6: 'JetBlue', WN: 'Southwest', AC: 'Air Canada', NH: 'ANA', JL: 'Japan Airlines', SQ: 'Singapore Airlines', CX: 'Cathay Pacific', IB: 'Iberia', TP: 'TAP Air Portugal', EI: 'Aer Lingus', KQ: 'Kenya Airways' };
const MON = 'Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec';
/** The first date ("SAT DEC 12" or "DEC 12") and first time in a booking's when/check-in text. */
export function firstWhen(text) {
  const t = String(text || ''), d = new RegExp(`(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\w*,?\\s+)?(${MON})\\w*\\.?\\s+(\\d{1,2})`).exec(t), tm = /\b(\d{1,2}:\d{2})\b/.exec(t);
  return { date: d ? [d[1], d[2], d[3]].filter(Boolean).join(' ').toUpperCase() : '', mon: d ? d[2].toUpperCase() : '', day: d ? d[3] : '', time: tm ? tm[1] : '' };
}
const code3 = side => { const p = /\(([A-Z]{3})\)/.exec(side); if (p) return p[1]; const m = side.match(/\b[A-Z]{3}\b/g); return m ? m[m.length - 1] : ''; };
/** A flight as the wallet shows it: airport codes, round trip or not, flight numbers, airline, aircraft, date and time. */
export function flightInfo(r) {
  const title = r.title || '', details = [r.details, r.extra, r.provider].filter(Boolean).join(' · ');
  let from = r.from || '', to = r.to || '', round = /⇄|↔|<->/.test(title);
  if (!from || !to) {
    const parts = title.split(/\s*(?:→|->|⇄|↔|<->|–|—|\s-\s|-(?=[A-Z]{3}\b)|\bto\b)\s*/);
    if (parts.length >= 2) { from ||= code3(parts[0]); to ||= code3(parts[1]); }
  }
  if (!from || !to) { const m = /\b([A-Z]{3})\s*(?:→|->|–|-)\s*([A-Z]{3})\b/.exec(details); if (m) { from ||= m[1]; to ||= m[2]; } }
  const nums = [...new Set([...`${title} ${details}`.matchAll(/\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})\b/g)].map(m => `${m[1]} ${m[2]}`).filter(n => AIRLINES[n.split(' ')[0]] || /^[A-Z]{2} /.test(n)))].slice(0, 2);
  const iata = nums[0]?.split(' ')[0];
  const named = Object.values(AIRLINES).find(a => new RegExp(`\\b${a.split(' ')[0]}\\b`, 'i').test(`${title} ${details}`));
  const airline = (iata && AIRLINES[iata]) || named || '';
  const aircraft = /(Boeing|Airbus|Embraer|Bombardier|ATR|De Havilland|Dash)[^·,\n;]*/.exec(details)?.[0].trim() || '';
  const w = firstWhen(r.when || r.checkin || '');
  return { from, to, round, nums, airline, aircraft, ...w, sub: [nums.join(' / '), airline, aircraft].filter(Boolean).join(' · ') || (from && to ? '' : title) };
}
/** A stay's check-in and check-out days, for the big dates on its card. */
export function stayInfo(r) {
  const w = String(r.when || ''), arrow = w.split(/\s*→\s*/), [a, b] = r.checkin ? [r.checkin, r.checkout || ''] : arrow.length > 1 ? arrow : w.split(/\s+[–—-]\s+/);
  return { inn: firstWhen(a), out: firstWhen(b || '') };
}

/* ---------- contextual photos ---------- */
const CITIES = { CPT: 'Cape Town', JNB: 'Johannesburg', DUR: 'Durban', PLZ: 'Gqeberha', MQP: 'Kruger National Park', HDS: 'Kruger National Park', SZK: 'Skukuza', VFA: 'Victoria Falls', WDH: 'Windhoek',
  IAD: 'Washington, D.C.', DCA: 'Washington, D.C.', SFO: 'San Francisco', SMF: 'Sacramento', OAK: 'Oakland', SJC: 'San Jose', LAX: 'Los Angeles', SEA: 'Seattle', JFK: 'New York City', EWR: 'New York City',
  LGA: 'New York City', BOS: 'Boston', ORD: 'Chicago', DEN: 'Denver', ATL: 'Atlanta', MIA: 'Miami', IAH: 'Houston', DFW: 'Dallas', LAS: 'Las Vegas', HNL: 'Honolulu', YVR: 'Vancouver', YYZ: 'Toronto',
  LHR: 'London', LGW: 'London', CDG: 'Paris', AMS: 'Amsterdam', FRA: 'Frankfurt', MUC: 'Munich', ZRH: 'Zürich', FCO: 'Rome', MXP: 'Milan', BCN: 'Barcelona', MAD: 'Madrid', LIS: 'Lisbon', OPO: 'Porto',
  DUB: 'Dublin', IST: 'Istanbul', ATH: 'Athens', CPH: 'Copenhagen', DXB: 'Dubai', DOH: 'Doha', ADD: 'Addis Ababa', NBO: 'Nairobi', CAI: 'Cairo', HND: 'Tokyo', NRT: 'Tokyo', KIX: 'Osaka', ICN: 'Seoul',
  SIN: 'Singapore', HKG: 'Hong Kong', BKK: 'Bangkok', SYD: 'Sydney', MEL: 'Melbourne', AKL: 'Auckland', MEX: 'Mexico City', CUN: 'Cancún', GRU: 'São Paulo', EZE: 'Buenos Aires', LIM: 'Lima' };
/** What to show a photo of for a stop: a flight shows its destination (the city, else the next place on the trip),
 *  a stay its lodging, a place itself; null for notes and things with nothing to show. */
export function photoSubject(T, E, di, s) {
  if (s.type === 'note') return null;
  if (s.type === 'flight') {
    const f = stopFlight(T, E, di, s), city = CITIES[f.to] || (!f.to && /→\s*([A-Za-z][\w .'-]+?)(?:\s*\(|$)/.exec(s.title || '')?.[1]);
    if (city) return { name: city, near: null };
    for (let d = di; d < Math.min(T.days.length, di + 2); d++) {
      const list = dayStops(T, E, d), from = d === di ? list.findIndex(x => x.key === s.key) + 1 : 0;
      const nx = list.slice(from).find(x => x.status !== 'claude' && x.type !== 'flight' && posOf(T, x) && !posOf(T, x).world);
      if (nx) return { name: isLodgePill(nx) ? lodgeName(nx) : photoName(T, nx), near: posOf(T, nx) };
    }
    return null;
  }
  const p = posOf(T, s), near = p && !p.world ? p : null;
  if (isLodgePill(s)) return { name: lodgeName(s), near };
  return wantsPhoto(s) ? { name: photoName(T, s), near } : null;
}

/** A booking's flights as one-way tickets: a round trip ("CPT ⇄ Kruger (MQP)") becomes its outbound and return
 *  flights, each with its own date, time and flight number when the booking gives them; other flights stay as one. */
export function flightLegs(r) {
  const f = flightInfo(r);
  if (!f.round || !f.from || !f.to) return [{ ...f, round: false, leg: 0 }];
  const text = `${r.title || ''} · ${r.details || ''}`, w = String(r.when || r.checkin || '');
  const segs = [...text.matchAll(/\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})\s+([A-Z]{3})\b(?:\s+(\d{1,2}:\d{2}))?\s*(?:→|->)\s*([A-Z]{3})\b/g)]
    .map(m => ({ num: `${m[1]} ${m[2]}`, from: m[3], time: m[4] || '', to: m[5] }));
  const dates = [...w.matchAll(new RegExp(`(?:(Mon|Tue|Wed|Thu|Fri|Sat|Sun)\\w*,?\\s+)?(${MON})\\w*\\.?\\s+(\\d{1,2})`, 'g'))].map(m => ({ date: [m[1], m[2], m[3]].filter(Boolean).join(' ').toUpperCase(), mon: m[2].toUpperCase(), day: m[3] }));
  const times = [...w.matchAll(/\b(\d{1,2}:\d{2})\b/g)].map(m => m[1]);
  const out = segs[0] || { num: f.nums[0] || '', from: f.from, to: f.to, time: '' }, back = segs[1] || { num: f.nums[1] || '', from: f.to, to: f.from, time: '' };
  return [out, back].map((g, i) => {
    const d = dates[i] || (i === 0 ? { date: f.date, mon: f.mon, day: f.day } : { date: '', mon: '', day: '' });
    return { ...f, ...d, round: false, leg: i, from: g.from, to: g.to, nums: g.num ? [g.num] : [], time: g.time || times[i] || (i === 0 ? f.time : ''),
      sub: [g.num, f.airline, f.aircraft].filter(Boolean).join(' · ') };
  });
}
/** The one-way flight a flight stop stands for: a round trip's outbound on its first day, its return on a later one. */
export function stopFlight(T, E, di, s) {
  const legs = flightLegs(s);
  if (legs.length < 2) return legs[0];
  const earlier = T.days.slice(0, di).some((d, j) => dayStops(T, E, j).some(x => x.type === 'flight' && x.title === s.title));
  return legs[earlier ? 1 : 0];
}

/* ---------- choosing photos ---------- */
/** Everyone's photo choices, by photoKey: { hide: true } removes a place's photo, { n } shows its nth candidate. */
export function setPhotoPick(E, me, key, name, pick) {
  E.photoPicks ||= {};
  E.photoPicks[key] = { ...pick, at: Date.now(), by: me };
  logAct(E, me, pick.file ? 'added a photo of' : pick.hide ? 'removed the photo of' : pick.n ? 'changed the photo of' : 'restored the photo of', name);
}

/* ---------- keeping days in time order ---------- */
const minutesOf = t => {
  const m = /^~?\s*(\d{1,2})(?:[:h.](\d{2}))?\s*([ap])?\.?m?\b/i.exec(String(t || '').trim()); if (!m || (m[2] == null && !m[3])) return null;
  const h = +m[1] % (m[3] ? 12 : 24) + (/p/i.test(m[3] || '') ? 12 : 0); return h * 60 + +(m[2] || 0);
};
/** Put one stop where its time belongs among the day's timed stops (before the first later one); stops without a
 *  time keep their places. Called when a stop is added or its time changes. */
export function placeByTime(T, E, di, key) {
  const d = T.days[di]; if (!d) return;
  const list = dayStops(T, E, di), s = list.find(x => x.key === key), t = minutesOf(s?.time);
  if (!s || t == null) return;
  const rest = list.filter(x => x.key !== key), at = rest.findIndex(x => { const m = minutesOf(x.time); return m != null && m > t; });
  const keys = rest.map(x => x.key); keys.splice(at < 0 ? keys.length : at, 0, key);
  // Saved even when it looks unchanged, so the stop stays put when untimed stops are added after it.
  E.order[d.date] = keys; E.orderAt[d.date] = Date.now();
}
/** Sort a day's timed stops by time, leaving untimed ones where they are. Returns false if it was already in order. */
export function sortDayByTime(T, E, me, di) {
  const d = T.days[di], list = dayStops(T, E, di);
  const timed = list.filter(x => minutesOf(x.time) != null), sorted = timed.slice().sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
  if (sorted.every((x, i) => x === timed[i])) return false;
  let k = 0; const keys = list.map(x => (minutesOf(x.time) != null ? sorted[k++].key : x.key));
  E.order[d.date] = keys; E.orderAt[d.date] = Date.now();
  logAct(E, me, 'sorted by time', fmtShort(d.date));
  return true;
}
/** Move a stop to a new position in its day (indexes in dayStops order). */
export function moveStopTo(T, E, me, di, key, to) {
  const list = dayStops(T, E, di), from = list.findIndex(x => x.key === key);
  if (from < 0 || from === to) return;
  moveStop(T, E, me, di, from, Math.max(0, Math.min(list.length - 1, to)));
}
