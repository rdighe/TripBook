/* TripBook trip screens (Wanderlog-style). Runs after shell.js has loaded TRIP, TRIP_ID, ROLE, MEMBERS, ME, ME_ID. */
function startApp() {
const PRIVATE = new URLSearchParams(location.search).get('private') === '1';
/* Inside the native iPhone app (app/src), screens that aren't native yet show this page with ?embed=1: the app has its
   own tab bar and navigation, so the page hides its own, and the app can open a sheet with window.tbOpen(kind, …). */
const EMBED = NATIVE && new URLSearchParams(location.search).get('embed') === '1';
if (EMBED) document.body.classList.add('embed');
const CAN_EDIT = ROLE !== 'viewer';
/* Guideline 5.1.2(i): before any trip data goes to a third-party AI service (Google Gemini), say so and get a yes.
   The answer is remembered on this device; declining just cancels the request. */
async function aiConsent() {
  try { if (localStorage.getItem('tb:ai-consent') === '1') return true; } catch {}
  const ok = await confirmSheet('Share trip details with Google Gemini?', 'The assistant sends your question, a summary of this trip (days, places, bookings, notes) and any confirmation you upload to Google’s Gemini service to answer you. It is not used for ads, and Google does not use it to train its models. Nothing is sent unless you agree. You can read more in the privacy policy.', 'Share and continue');
  if (ok) { try { localStorage.setItem('tb:ai-consent', '1'); } catch {} }
  return ok;
}
const store = {
  get(k, d) { try { const v = localStorage.getItem(`tb:${TRIP_ID}:` + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(`tb:${TRIP_ID}:` + k, JSON.stringify(v)); } catch {} }
};
const DAY_HUES = ['#e8590c', '#6741d9', '#a0522d', '#0b7285', '#c2255c', '#2b8a3e', '#1c7ed6', '#5f3dc4'];
const KIND_ICON = { flight: 'plane', lodging: 'bed', car: 'car', transfer: 'bus', activity: 'ticket', safari: 'binoc', food: 'food', garden: 'leaf', idea: 'bulb', info: 'info', place: 'pin', sight: 'pin', note: 'note', photo: 'ticket' };
const NO_PHOTO = new Set(['flight', 'transfer', 'car', 'note', 'info']);
const uid = () => 'u' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const now = () => Date.now();
const md = iso => `${+iso.slice(5, 7)}/${+iso.slice(8, 10)}`;
const dayName = iso => dFmt(iso, { weekday: 'short', month: 'short', day: 'numeric' });
const dayLong = iso => dFmt(iso, { weekday: 'long', month: 'long', day: 'numeric' });
const fmtShort = iso => dFmt(iso, { weekday: 'short', month: 'short', day: 'numeric' });
const ago = t => { if (!t) return ''; const m = Math.round((now() - t) / 6e4); if (m < 1) return 'just now'; if (m < 60) return `${m} min ago`; const h = Math.round(m / 60); if (h < 24) return `${h} h ago`; return new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
const copy = t => navigator.clipboard?.writeText(t).then(() => toast('Copied ' + t), () => toast(t));
const dirUrl = p => `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
const mapUrl = (p, name) => `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(name || `${p.lat},${p.lng}`)}`;
const tel = n => n.replace(/[^\d+]/g, '');
const cap = s => s ? s[0].toUpperCase() + s.slice(1) : s;

/* ---------- trip data ---------- */
TRIP.days = TRIP.days || []; TRIP.places = TRIP.places || {}; TRIP.reservations = TRIP.reservations || []; TRIP.budget = TRIP.budget || [];
TRIP.todos = TRIP.todos || []; TRIP.docs = TRIP.docs || []; TRIP.unbudgeted = TRIP.unbudgeted || []; TRIP.recommendations = TRIP.recommendations || [];
TRIP.recommendations.slice().reverse().forEach(r => {
  const d = TRIP.days.find(x => x.date === r.date); if (!d) return;
  d.stops.splice(r.after == null ? d.stops.length : r.after + 1, 0, { type: 'idea', status: 'claude', time: r.time, title: r.title, place: r.place, note: r.note });
});
TRIP.days.forEach((d, i) => d.color = DAY_HUES[i % DAY_HUES.length]);
const PEOPLE = MEMBERS.map(m => ({ ...m, name: personName(m) }));
const personByName = n => PEOPLE.find(p => p.name === n) || { name: n || '?', email: n };

const E = Object.assign({ stops: {}, order: {}, orderAt: {}, places: [], expenses: [], log: [], deleted: [], todoDone: {}, todoExtra: [], notes: { text: '', by: '', at: 0 },
  reservations: [], stopEdits: {}, hidden: [], meta: { at: 0 }, dayTitles: {}, photoPicks: {} }, store.get('edits', {}));
E.dayTitles ||= {}; E.photoPicks ||= {}; setPhotoPicks(E.photoPicks);
E.places.forEach(p => p.id ||= uid()); E.expenses.forEach(x => x.id ||= uid());
const saveE = () => { store.set('edits', E); schedulePush(); };
function logAct(action, detail) { E.log.push({ id: uid(), at: now(), by: ME, action, detail }); if (E.log.length > 800) E.log = E.log.slice(-800); saveE(); }
const dayLabel = di => fmtShort(TRIP.days[di].date);
const hiddenSet = () => new Set(E.hidden);
const dayTitle = d => E.dayTitles[d.date]?.t ?? d.title ?? '';

const LOCAL = E.meta.local || TRIP.localCurrency || (TRIP.budget.some(b => b.zar) ? 'ZAR' : 'USD');
let rate = +(E.meta.rate || TRIP.defaultRate || 1);
const usdOf = b => (b.usd || 0) + (b.zar || 0) / rate;
const fUSD = n => '$' + n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fLOC = n => (LOCAL === 'USD' ? '$' : LOCAL + ' ') + n.toLocaleString('en-US', { maximumFractionDigits: 0 });

/* ---------- stops ---------- */
const posOf = s => s.lat != null ? { lat: s.lat, lng: s.lng, name: s.addr || s.title } : TRIP.places[s.place] || null;
/* Keeping days in time order (as app/src/core/trip.js): a stop with a time goes before the first later one; stops
   without a time keep their places. */
const minutesOf = t => {
  const m = /^~?\s*(\d{1,2})(?:[:h.](\d{2}))?\s*([ap])?\.?m?\b/i.exec(String(t || '').trim()); if (!m || (m[2] == null && !m[3])) return null;
  const h = +m[1] % (m[3] ? 12 : 24) + (/p/i.test(m[3] || '') ? 12 : 0); return h * 60 + +(m[2] || 0);
};
function placeByTime(di, key) {
  const d = TRIP.days[di]; if (!d) return;
  const list = dayStops(di), st = list.find(x => x.key === key), t = minutesOf(st?.time); if (!st || t == null) return;
  const rest = list.filter(x => x.key !== key), at = rest.findIndex(x => { const m = minutesOf(x.time); return m != null && m > t; });
  const keys = rest.map(x => x.key); keys.splice(at < 0 ? keys.length : at, 0, key);
  // Saved even when it looks unchanged, so the stop stays put when untimed stops are added after it.
  E.order[d.date] = keys; E.orderAt[d.date] = now();
}
function sortDayByTime(di) {
  const d = TRIP.days[di], list = dayStops(di), timed = list.filter(x => minutesOf(x.time) != null), sorted = timed.slice().sort((a, b) => minutesOf(a.time) - minutesOf(b.time));
  if (sorted.every((x, i) => x === timed[i])) return toast('Already in time order');
  let k = 0; E.order[d.date] = list.map(x => (minutesOf(x.time) != null ? sorted[k++].key : x.key)); E.orderAt[d.date] = now();
  logAct('sorted by time', dayLabel(di)); refreshAll(); toast('Sorted by time');
}
function moveStopTo(di, key, to) {
  const d = TRIP.days[di], keys = dayStops(di).map(x => x.key), from = keys.indexOf(key); if (from < 0 || from === to) return;
  const title = dayStops(di)[from].title; keys.splice(from, 1); keys.splice(to, 0, key);
  E.order[d.date] = keys; E.orderAt[d.date] = now(); logAct('moved', `${title} ${to < from ? 'earlier' : 'later'} on ${dayLabel(di)}`);
}
function dayStops(di) {
  const d = TRIP.days[di], hid = hiddenSet();
  const base = d.stops.map((s, i) => ({ ...s, ...(E.stopEdits[`${d.date}:b${i}`] || {}), key: 'b' + i, base: true })).filter(s => !hid.has(`${d.date}:${s.key}`));
  const list = [...base, ...(E.stops[d.date] || []).map(s => ({ ...s, key: s.id, user: true, ...(s.ai ? { status: 'claude' } : {}) }))];
  const ord = E.order[d.date];
  if (ord) list.sort((a, b) => { const ia = ord.indexOf(a.key), ib = ord.indexOf(b.key); return (ia < 0 ? 1e3 + list.indexOf(a) : ia) - (ib < 0 ? 1e3 + list.indexOf(b) : ib); });
  // Added stops nobody has placed by hand (none of the day's order mentions them) go in time order when they have a time,
  // so a 12:00 lunch added after the day was arranged doesn't land at the end of it.
  const loose = list.filter(s => s.user && !(ord || []).includes(s.key) && minutesOf(s.time) != null);
  loose.forEach(s => { list.splice(list.indexOf(s), 1); const t = minutesOf(s.time), at = list.findIndex(x => { const m = minutesOf(x.time); return m != null && m > t; }); list.splice(at < 0 ? list.length : at, 0, s); });
  let n = 0; list.forEach(s => { s._n = posOf(s) && s.status !== 'claude' && s.type !== 'note' && !isLodgePill(s) ? ++n : null; });
  return list;
}
const isLodgePill = s => s.type === 'lodging' && /^check (in|out)\b/i.test(s.title);
const lodgeName = s => s.title.replace(/^check (in|out)\s*·\s*/i, '');
const km = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const dur = mins => mins >= 60 ? `${Math.floor(mins / 60)} hr${mins % 60 ? ' ' + (mins % 60) + ' min' : ''}` : `${Math.max(1, mins)} min`;
const dist = k => k < 10 ? `${k.toFixed(1)} km` : `${Math.round(k).toLocaleString()} km`;

/* Place search: Google Places through the TripBook server (/api/place-search: it knows the wineries, restaurants and
   guesthouses OpenStreetMap often doesn't), then OpenStreetMap Nominatim for what Google didn't list. As the app's
   lib/places.ts searchPlaces. Either can fail on its own. */
const nameKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9à-ÿ]+/g, ' ').trim();
async function osmFind(q, near, limit = 6) {
  const r = await fetch(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=${limit}&extratags=1&q=${encodeURIComponent(q)}${near ? `&viewbox=${near.lng - 2},${near.lat + 2},${near.lng + 2},${near.lat - 2}` : ''}`, { headers: { 'Accept-Language': 'en' } });
  return (await r.json()).map(x => ({ name: x.name || x.display_name.split(',')[0], addr: x.display_name.split(',').slice(1, 4).join(',').trim(), lat: +x.lat, lng: +x.lon, tags: cap(String(x.type || '').replace(/_/g, ' ')) }));
}
const googleFind = (q, near) => apiFetch(`/api/place-search?q=${encodeURIComponent(q)}${near ? `&lat=${near.lat.toFixed(3)}&lng=${near.lng.toFixed(3)}` : ''}`).then(j => j.results || []).catch(() => []);
async function findPlaces(q, near) {
  const [g, o] = await Promise.all([googleFind(q, near), osmFind(q, near).catch(() => [])]);
  return [...g, ...o.filter(x => !g.some(y => nameKey(y.name) === nameKey(x.name) || (Math.abs(x.lat - y.lat) < 0.01 && Math.abs(x.lng - y.lng) < 0.01)))].slice(0, 8);
}
/** Where an address or a name is: Google's first match, else OpenStreetMap's, or null. */
async function findOne(q) {
  if (!q || !navigator.onLine) return null;
  const [g] = await googleFind(q, null); if (g) return g;
  try { return (await osmFind(q, null, 1))[0] || null; } catch { return null; }
}

/* Real travel times from OpenStreetMap routing, cached on the device. */
const LEGS = LSJ.get('tb:legs', {});
const ROUTES = LSJ.get('tb:routes', {}); // legKey → the route's line (encoded polyline), for the map
{ const ks = Object.keys(ROUTES); if (ks.length > 400) ks.slice(0, ks.length - 300).forEach(k => delete ROUTES[k]); }
const legKey = (a, b, mode) => `${mode}:${a.lat.toFixed(4)},${a.lng.toFixed(4)};${b.lat.toFixed(4)},${b.lng.toFixed(4)}`;
const legQueue = []; let legBusy = 0, legRedraw = null;
function wantLeg(a, b, mode) { const k = legKey(a, b, mode); if ((LEGS[k] && ROUTES[k]) || legQueue.some(q => q.k === k)) return; legQueue.push({ k, a, b, mode }); pumpLegs(); }
function pumpLegs() {
  while (legBusy < 2 && legQueue.length && navigator.onLine) {
    const { k, a, b, mode } = legQueue.shift(); legBusy++;
    const far = Math.abs(a.lat - b.lat) + Math.abs(a.lng - b.lng) > 0.3; // a simplified line (still along the roads) for long drives
    fetch(`https://routing.openstreetmap.de/routed-${mode === 'walk' ? 'foot' : 'car'}/route/v1/driving/${a.lng},${a.lat};${b.lng},${b.lat}?overview=${far ? 'simplified' : 'full'}&geometries=polyline`)
      .then(r => r.json()).then(j => { const r = j.routes?.[0]; if (r) { LEGS[k] = { m: Math.round(r.duration / 60), km: r.distance / 1000 }; if (r.geometry) ROUTES[k] = r.geometry; LSJ.set('tb:legs', LEGS); LSJ.set('tb:routes', ROUTES);
        clearTimeout(legRedraw); legRedraw = setTimeout(() => { if (view === 'itinerary') refreshAll(); if (MK || map) renderMap(); }, 600); } })
      .catch(() => {}).finally(() => { legBusy--; setTimeout(pumpLegs, 250); });
  }
}
const legModes = store.get('legModes', {});
function legOf(s, nxt) {
  const p = posOf(s), q = posOf(nxt);
  if (!p || !q || p.world || q.world || km(p, q) < 0.05) return null;
  const straight = km(p, q), mode = legModes[`${s.key}|${nxt.key}`] || (straight < 1.2 ? 'walk' : 'car'), L = LEGS[legKey(p, q, mode)];
  if (!L && straight <= 300) wantLeg(p, q, mode);
  return { p, q, mode, straight, real: !!L, m: L ? L.m : Math.round(straight * 1.3 / (mode === 'walk' ? 4.8 : straight < 15 ? 35 : 65) * 60), km: L ? L.km : straight * 1.3, fly: straight > 300 };
}
/* The map's lines, as app/src/core/trip.js legPath/dayPaths: each leg as it's travelled, the road or footpath route
   once OpenStreetMap routing has it (straight until then), or an arc for a flight. */
function decodePolyline(str) {
  const out = []; let i = 0, lat = 0, lng = 0;
  while (i < str.length) {
    for (const k of [0, 1]) { let b, shift = 0, res = 0; do { b = str.charCodeAt(i++) - 63; res |= (b & 31) << shift; shift += 5; } while (b >= 32 && i < str.length); const d = res & 1 ? ~(res >> 1) : res >> 1; if (k) lng += d; else lat += d; }
    out.push([lat / 1e5, lng / 1e5]);
  }
  return out;
}
function flightArc(p, q, n = 40) {
  let dl = q.lng - p.lng; if (dl > 180) dl -= 360; if (dl < -180) dl += 360;
  const mx = p.lng + dl / 2, my = (p.lat + q.lat) / 2, bow = 0.18, cx = mx - (q.lat - p.lat) * bow, cy = my + dl * bow;
  return Array.from({ length: n + 1 }, (_, i) => { const t = i / n, u = 1 - t; return [u * u * p.lat + 2 * u * t * cy + t * t * q.lat, u * u * p.lng + 2 * u * t * cx + t * t * (p.lng + dl)]; });
}
function legPath(s, nxt, fly) {
  const p = posOf(s), q = posOf(nxt); if (!p || !q || p.world || q.world) return null;
  const straight = km(p, q); if (straight < 0.05) return null;
  if (straight > 300 || ((fly || s.type === 'flight') && straight > 50)) return { kind: 'fly', pts: flightArc(p, q) };
  const mode = legModes[`${s.key}|${nxt.key}`] || (straight < 1.2 ? 'walk' : 'car'), r = ROUTES[legKey(p, q, mode)];
  if (!r) wantLeg(p, q, mode);
  return { kind: mode, pts: r ? decodePolyline(r) : [[p.lat, p.lng], [q.lat, q.lng]] };
}
function dayPaths(di) {
  const out = []; let prev = null, flew = false;
  for (const s of dayStops(di)) {
    if (s.type === 'note' || s.status === 'claude') continue;
    const p = posOf(s); if (!p || p.world) { if (s.type === 'flight') flew = true; continue; }
    if (prev) { const L = legPath(prev, s, flew); if (L) out.push(L); }
    prev = s; flew = false;
  }
  return out;
}
function legHTML(s, nxt) {
  const L = legOf(s, nxt); if (!L) return '';
  if (L.fly) return `<div class="leg">${ic('plane', 'sm')}<span>${dist(L.straight)} apart</span></div>`;
  return `<div class="leg">${ic(L.mode === 'walk' ? 'walk' : 'car', 'sm')}<button data-mode="${s.key}|${nxt.key}" data-cur="${L.mode}" aria-label="Switch between driving and walking">${L.real ? '' : 'About '}${dur(L.m)} · ${dist(L.km)}${ic('chev-d', 'caret')}</button>
    <button class="dir" data-href="https://www.google.com/maps/dir/?api=1&origin=${L.p.lat},${L.p.lng}&destination=${L.q.lat},${L.q.lng}&travelmode=${L.mode === 'walk' ? 'walking' : 'driving'}">Directions</button></div>`;
}

/* ---------- photos ---------- */
const SHARED = () => PEOPLE.length > 1;
/* Swipe a card to the left to reveal a red Delete button under it (editors only). key = "<kind>|<id…>". */
const swipe = (key, html) => CAN_EDIT ? `<div class="swipe" data-swipe="${esc(key)}"><button class="swipe-del" data-swipedel="${esc(key)}" tabindex="-1">${ic('trash', 'sm')}<span>Delete</span></button>${html}</div>` : html;
const aiMark = (cls = '') => `<span class="marker ai ${cls}" title="Suggested by TripBook assistant">${ic('sparkle', 'xs')}</span>`;
const photoName = s => { const p = TRIP.places[s.place]; return (p && s.status !== 'claude' && !/airport/i.test(p.name) ? p.name : s.title).replace(/^(check (in|out)|land at)\s*·?\s*/i, ''); };
const wantsPhoto = s => !NO_PHOTO.has(s.type) && !isLodgePill(s);
const tagFrom = desc => { if (!desc) return ''; const t = desc.split(/ (in|near|on|at|of) /)[0]; return t.length > 34 ? '' : cap(t); };
function photoSlot(name, near, cls = 'thumb') {
  const k = photoKey(name, near), hit = PHOTOS[k];
  if (hit === null) return '';
  if (hit) return `<img class="${cls}" src="${esc(hit.src)}" alt="" loading="lazy">`;
  return `<img class="${cls}" data-ph="${esc(k)}" data-n="${esc(name)}" data-lat="${near?.lat ?? ''}" data-lng="${near?.lng ?? ''}" alt="" hidden>`;
}
function hydratePhotos(root = document) {
  root.querySelectorAll('img[data-ph]').forEach(img => {
    const near = img.dataset.lat ? { lat: +img.dataset.lat, lng: +img.dataset.lng } : null;
    wikiPhoto(img.dataset.n, near).then(r => {
      if (!r) return img.remove();
      img.src = r.src; img.hidden = false; img.removeAttribute('data-ph');
      const tg = img.parentElement?.querySelector('[data-tagfor]'); if (tg && !tg.textContent && tagFrom(r.desc)) { tg.textContent = tagFrom(r.desc); tg.hidden = false; }
    });
  });
}
const tagSlot = (name, near) => { const t = tagFrom(PHOTOS[photoKey(name, near)]?.desc); return `<span class="tag" data-tagfor ${t ? '' : 'hidden'}>${esc(t)}</span>`; };

/* ---------- cover ---------- */
function coverCandidates() {
  const seen = new Set(), out = [];
  TRIP.days.forEach((d, di) => dayStops(di).forEach(s => { if (!wantsPhoto(s)) return; const p = posOf(s); const n = photoName(s); if (!p || p.world || seen.has(n)) return; seen.add(n); out.push({ name: n, near: p }); }));
  E.places.forEach(p => { if (!seen.has(p.name) && p.lat != null) { seen.add(p.name); out.push({ name: p.name, near: p }); } });
  return out.slice(0, 24);
}
async function autoCover() {
  if (TRIP.cover || !CAN_EDIT || store.get('coverTried', false) || !navigator.onLine) return;
  store.set('coverTried', true);
  for (const c of coverCandidates().slice(0, 10)) {
    const r = await wikiPhoto(c.name, c.near);
    if (r) return setCover({ url: bigger(r.src, 1280), credit: r.title, page: r.page || `https://en.wikipedia.org/wiki/${encodeURIComponent(r.title.replace(/ /g, '_'))}` }, true);
  }
}
async function setCover(cover, quiet) {
  try { await apiFetch('/api/trips/' + TRIP_ID, { method: 'PATCH', body: JSON.stringify({ cover }) }); TRIP.cover = cover; if (!quiet) logAct('changed the cover photo', cover?.credit || ''); if (view === 'overview') render(); }
  catch (e) { if (!quiet) toast(e.message); }
}
function coverSheet() {
  const cands = coverCandidates();
  openSheet({ title: 'Cover photo', body: `<p class="t-sub muted" style="margin:0 0 14px">Photos of places on this trip, from Wikipedia.</p>
    <div id="coverGrid" style="display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:10px">${cands.map((c, i) => `<button data-ci="${i}" style="aspect-ratio:4/3;border-radius:14px;overflow:hidden;background:var(--pill)" aria-label="${esc(c.name)}"></button>`).join('')}</div>`,
    mount: api => {
      cands.forEach((c, i) => wikiPhoto(c.name, c.near).then(r => { const b = api.el.querySelector(`[data-ci="${i}"]`); if (!b) return; if (!r) return b.remove(); b.innerHTML = `<img src="${esc(r.src)}" alt="" style="width:100%;height:100%;object-fit:cover">`; b.dataset.src = r.src; b.dataset.title = r.title; }));
      api.el.addEventListener('click', e => { const b = e.target.closest('[data-ci]'); if (!b?.dataset.src) return; api.close(); setCover({ url: bigger(b.dataset.src, 1280), credit: b.dataset.title, page: `https://en.wikipedia.org/wiki/${encodeURIComponent(b.dataset.title.replace(/ /g, '_'))}` }); });
    } });
}

/* ---------- views & navigation ---------- */
const TABS = [['overview', 'Overview'], ['itinerary', 'Itinerary'], ['explore', 'Explore'], ['budget', '$'], ['menu', '']].filter(([id]) => !(PRIVATE && id === 'budget'));
const SUB = { people: 'Tripmates', files: 'Files', activity: 'Activity' };
let view = location.hash.slice(1) || 'overview'; if (!TABS.some(t => t[0] === view) && !SUB[view]) view = 'overview';
const desktop = () => matchMedia('(min-width: 1000px)').matches;
let showIdeas = store.get('ideas', true), mapDay = -1, selKey = null, chipDay = 0, reorderDay = -1;

const app = $('#app');
const TAB_IC = { overview: 'grid', itinerary: 'calendar', explore: 'compass', budget: 'wallet', menu: 'more' }, TAB_L = { budget: 'Budget', menu: 'More' };
app.innerHTML = `<div class="ambient" id="ambient" aria-hidden="true"></div><div class="trip-layout"><main class="main" id="main"></main><aside class="mapcol" id="mapcol"></aside></div>
  <div class="fabs no-print">
    <button class="fab ai" data-fab="ai" aria-label="Ask TripBook assistant">${ic('sparkle')}</button>
    <button class="fab map-fab" data-fab="map" aria-label="Open the map">${ic('map')}</button>
    ${CAN_EDIT ? `<button class="fab edit-only" data-fab="add" aria-label="Add to the trip">${ic('plus')}</button>` : ''}
  </div>
  <nav class="tabbar glass no-print" id="tabbar" aria-label="Trip">${TABS.map(([id, l]) => `<button class="tab" data-tab="${id}">${ic(TAB_IC[id])}<span>${esc(TAB_L[id] || l)}</span></button>`).join('')}</nav>`;
$('#tabbar').addEventListener('click', e => { const b = e.target.closest('[data-tab]'); if (b) show(b.dataset.tab); });
const main = $('#main');
const scroller = () => desktop() ? main : document.scrollingElement;

function show(v, { keep } = {}) { view = v; history.replaceState(null, '', location.pathname + location.search + '#' + v); render(); if (!keep) { main.scrollTop = 0; scrollTo(0, 0); } }

function topbar(stuck, title = TRIP.title, back = 'home') {
  const l = back === 'home' ? `<button class="icon-btn" data-go-home aria-label="All trips">${ic('chev-l')}</button>` : `<button class="icon-btn" data-view="menu" aria-label="Back">${ic('chev-l')}</button>`;
  return `<div class="topbar${stuck ? ' stuck' : ''}" id="topbar"><div class="compact"><span class="l">${l}</span><span class="mid">${esc(title)}</span>
    <span class="r"><button class="icon-btn" data-view="people" aria-label="Share">${ic('share')}</button><button class="icon-btn" data-tripmenu aria-label="Trip options">${ic('dots')}</button></span></div>
  </div>`;
}
/* The cover, with the trip as a boarding pass over its foot: title, dates, nights and tripmates, and a countdown stub. */
function coverHTML() {
  const c = TRIP.cover, until = daysUntil(TRIP.start), left = daysUntil(TRIP.end), n = nightsOf(TRIP.start, TRIP.end);
  const [label, big, unit] = until > 0 ? ['Departs in', until, until === 1 ? 'day' : 'days'] : left >= 0 ? ['Today is day', 1 - until, `of ${TRIP.days.length}`] : ['Trip done', '✓', fmtShort(TRIP.end).replace(/^\w+, /, '')];
  return `<div class="cover">${c?.url ? `<img src="${esc(c.url)}" alt="" onerror="this.onerror=null;this.src=this.src.replace(/\/\d+px-/,'/500px-')">` : `<div class="sk">${routeSketch(coverCandidates().map(x => [x.near.lat, x.near.lng]), 'var(--coral)', 600, 232, 40)}</div>`}
    <div class="cover-btns"><button class="icon-btn" data-go-home aria-label="All trips">${ic('chev-l', 'lg')}</button><span class="grow"></span>
      ${CAN_EDIT ? `<button class="icon-btn edit-only" data-cover aria-label="Change cover photo">${ic('layers', 'lg')}</button>` : ''}<button class="icon-btn" data-exportmenu aria-label="Export">${ic('download', 'lg')}</button><button class="icon-btn" data-tripmenu aria-label="Trip options">${ic('dots', 'lg')}</button></div>
    ${c?.credit ? `<a class="credit" data-href="${esc(c.page || '')}">Photo: ${esc(c.credit)} · Wikipedia</a>` : ''}</div>
  <div class="pass" id="titleCard"><div class="pass-main"><h1>${esc(TRIP.title)}</h1>
      <div class="pass-fields"><span class="pf"><small>Dates</small><b>${TRIP.start ? md(TRIP.start) : ''} – ${TRIP.end ? md(TRIP.end) : ''}</b></span>${n ? `<span class="pf"><small>Nights</small><b>${n}</b></span>` : ''}
        <button class="pf" data-view="people" aria-label="Tripmates"><small>Travellers</small><span class="avs">${PEOPLE.slice(0, 3).map(m => avatar(m)).join('')}${PEOPLE.length > 3 ? `<span class="av more">+${PEOPLE.length - 3}</span>` : ''}</span></button></div></div>
    <div class="pass-stub"><small>${label}</small><b>${esc(big)}</b><span>${esc(unit)}</span></div></div>`;
}
function render() {
  const body = { overview: vOverview, itinerary: vItinerary, explore: vExplore, budget: vBudget, menu: vMenu, people: vPeople, files: vFiles, activity: vActivity }[view] || vOverview;
  const html = body();
  main.innerHTML = (view === 'overview' ? coverHTML() + topbar(false) : topbar(true, SUB[view] || TRIP.title, SUB[view] ? 'menu' : 'home')) + html;
  if (view === 'overview') { const tc = $('#titleCard'), tb = $('#topbar'); new IntersectionObserver(([en]) => tb.classList.toggle('stuck', !en.isIntersecting && en.boundingClientRect.top < 0), { threshold: 0 }).observe(tc); }
  const dc = $('#dayChips'); if (dc) dc.style.top = $('#topbar').offsetHeight + 'px';
  $$('#tabbar .tab').forEach(b => b.toggleAttribute('aria-current', b.dataset.tab === (SUB[view] ? 'menu' : view)));
  const amb = $('#ambient'), cu = TRIP.cover?.url || ''; if (amb.dataset.u !== cu) { amb.dataset.u = cu; amb.innerHTML = cu ? `<img src="${esc(bigger(cu, 500))}" alt="">` : ''; }
  if (view === 'itinerary') setTimeout(syncChips, 0);
  hydratePhotos(main); afterRender.forEach(f => f()); afterRender.length = 0;
  placeMap();
}
const afterRender = [];
let refreshLater = null;
function refreshAll() {
  // Re-rendering restores the scroll position, which would cut short a day-chip jump that is still animating.
  if (Date.now() < jumpingUntil) { clearTimeout(refreshLater); refreshLater = setTimeout(refreshAll, jumpingUntil - Date.now() + 60); return; }
  const a = document.activeElement;
  if (a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && a.value)) && main.contains(a)) { a.addEventListener('blur', () => setTimeout(refreshAll, 50), { once: true }); return; }
  const y = main.scrollTop, wy = scrollY; render(); renderMap(); main.scrollTop = y; scrollTo(0, wy); sendReminders();
}

/* ================= Overview: the trip as travel documents ================= */
/* Top to bottom: the boarding pass (coverHTML), what's next, the route (a map you scroll by time), bookings in a travel
   wallet (flights and stays as stacks of tickets), notes on a postcard, places to visit as polaroids, checklists with
   their progress, and the documents. Mirrors the iPhone app's Overview (app/src/app/trip/[id]/(tabs)/index.tsx). */
const USER_RES = () => E.reservations.filter(r => !E.deleted.includes(r.id));
const allReservations = () => [...TRIP.reservations, ...USER_RES().map(r => ({ ...r, user: true }))];
const RES_KINDS = { flight: ['Flights', 'plane', 'Flight'], lodging: ['Lodging', 'bed', 'Lodging'], car: ['Rental cars', 'car', 'Rental car'], transfer: ['Transfers', 'bus', 'Transfer'], activity: ['Activities', 'ticket', 'Activity'], food: ['Restaurants', 'food', 'Restaurant'], other: ['Other', 'ticket', 'Other'] };
const resStatus = r => r.status === 'paid' ? '<span class="status ok">Paid</span>' : r.status === 'points' ? '<span class="status ok">Paid with points</span>' : r.status === 'owed' ? '<span class="status due">Payment due</span>' : '';
const resWhen = r => r.when || (r.checkin ? `${r.checkin.split('·')[0].trim()} – ${(r.checkout || '').split('·')[0].trim()}` : '');
const nightsOf = (a, b) => { const x = Date.parse(a), y = Date.parse(b); return isFinite(x) && isFinite(y) && y > x ? Math.round((y - x) / 864e5) : 0; };
const capsDate = iso => fmtShort(iso).replace(',', '').toUpperCase(); // "SAT DEC 12"
const ovHead = (title, right = '') => `<div class="ov-h"><h2 class="h-l">${title}</h2>${right}</div>`;

/* When a stop's time happens, as app/src/core/trip.js stopMoment: a flight's in its departure airport's zone (flight
   times are local there, wherever the trip is), anything else in the stop's or the trip's zone (else the browser's). */
const AZ = new Map(); for (let i = 0; i < AIRPORT_TZ.codes.length; i += 5) AZ.set(AIRPORT_TZ.codes.slice(i, i + 3), AIRPORT_TZ.zones[parseInt(AIRPORT_TZ.codes.slice(i + 3, i + 5), 36)]);
function zonedTime(date, hh, mm, zone) {
  try {
    const f = new Intl.DateTimeFormat('en-US', { timeZone: zone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' });
    const off = t => { const p = Object.fromEntries(f.formatToParts(t).map(x => [x.type, x.value])); return Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute) - Math.floor(t / 6e4) * 6e4; };
    const [y, mo, d] = date.split('-').map(Number), wall = Date.UTC(y, mo - 1, d, +hh, +mm);
    let t = wall - off(wall); t = wall - off(t); return t;
  } catch { return NaN; }
}
function stopMoment(date, s, hh, mm) {
  const dep = s.type === 'flight' && /\b([A-Z]{3})\s*(?:→|->|–|-)\s*[A-Z]{3}\b/.exec(s.title || '')?.[1], z = dep && AZ.get(dep);
  const t = z ? zonedTime(date, hh, mm, z) : NaN;
  return isFinite(t) ? t : new Date(`${date}T${String(hh).padStart(2, '0')}:${mm}:00${s.tz || TRIP.tz || ''}`).getTime();
}
/* The next planned stop with a time, from now on (or the trip's first, before it starts). */
function stopAt(d, s) {
  const m = /^~?(\d{1,2})[:h](\d{2})/.exec(s.time || ''); if (!m) return null;
  const t = stopMoment(d.date, s, m[1], m[2]);
  return isFinite(t) ? t : null;
}
function nextUp() {
  for (let di = 0; di < TRIP.days.length; di++) for (const s of dayStops(di)) {
    if (s.status === 'claude' || s.type === 'note') continue;
    const at = stopAt(TRIP.days[di], s); if (at != null && at > now() - 30 * 6e4) return { d: TRIP.days[di], di, s, at };
  }
  return null;
}
function nextUpHTML() {
  const n = nextUp(); if (!n) return '';
  const r = n.s.res ? allReservations().find(x => x.id === n.s.res) : null;
  const when = new Date(n.at).toDateString() === new Date().toDateString() ? 'TODAY' : capsDate(n.d.date);
  return `<button class="next-up" data-stop="${n.di}|${esc(n.s.key)}"><span class="nu-ic">${ic(KIND_ICON[n.s.type] || 'pin')}</span>
    <span class="nu-body"><small>Next up · ${esc(when)}, ${esc(n.s.time)}</small><b>${esc(n.s.title)}</b></span>
    ${r?.conf && !PRIVATE ? `<span class="nu-conf">${esc(r.conf)}</span>` : ic('chev-r', 'sm')}</button>`;
}

/* ---------- photos that fit a stop: a flight shows where it lands, a stay its lodging, a sight itself ---------- */
function ctxPhoto(di, s) {
  const p = posOf(s), near = p && !p.world ? p : null;
  if (isLodgePill(s) || s.type === 'lodging') return { name: lodgeName(s), near };
  if (s.type === 'flight') {
    const after = TRIP.days.slice(di).flatMap((_, j) => dayStops(di + j).map(x => ({ x, j: di + j })));
    const at = after.findIndex(o => o.j === di && o.x.key === s.key);
    const land = after.slice(at + 1).find(({ x }) => { const q = posOf(x); return q && !q.world && !['flight', 'transfer', 'car', 'note'].includes(x.type) && x.status !== 'claude'; });
    if (land) return ctxPhoto(land.j, land.x);
    const city = (s.title.split(/→|->|⇄|↔|\bto\b/)[1] || '').replace(/\([A-Z]{3}\)|\b[A-Z]{3}\b|[·,].*$/g, '').trim();
    return city ? { name: city, near: null } : null;
  }
  return wantsPhoto(s) ? { name: photoName(s), near } : null;
}

/* ---------- the route: a map you scroll by time ---------- */
function routeHTML() {
  const items = [];
  TRIP.days.forEach((d, di) => dayStops(di).filter(s => s.status !== 'claude' && s.type !== 'note').forEach((s, i) => items.push({ d, di, s, first: !i })));
  afterRender.push(() => {
    const tl = $('#timeline'); if (!tl) return; let t = 0;
    tl.addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => tlFocus(tl), 90); }, { passive: true });
  });
  return `<div class="route-map" id="routeMap"></div>
    ${items.length ? `<div class="tl" id="timeline" role="list">${items.map(({ d, di, s, first }) => { const ph = PRIVATE ? null : ctxPhoto(di, s);
      return `<button class="tl-card" role="listitem" data-stop="${di}|${esc(s.key)}">
        <span class="tl-ph" style="--day:${d.color}">${ic(KIND_ICON[s.type] || 'pin')}${ph ? photoSlot(ph.name, ph.near, 'tl-img') : ''}</span>
        ${first ? `<span class="tl-day" style="background:${d.color}">Day ${di + 1} · ${esc(capsDate(d.date))}</span>` : ''}
        <span class="tl-body"><small>${esc(s.time || fmtShort(d.date))}</small><b>${esc(s.title)}</b></span></button>`; }).join('')}</div>`
      : `<p class="muted ov-empty">Nothing planned yet. Add places to the days on the Itinerary.</p>`}`;
}
/* The card at the strip's leading edge picks the stop the map shows. */
function tlFocus(tl) {
  const x = tl.scrollLeft + 24, cards = [...tl.children];
  const c = cards.find(el => el.offsetLeft + el.offsetWidth > x) || cards.at(-1); if (!c || c.classList.contains('on')) return;
  cards.forEach(el => el.classList.toggle('on', el === c));
  const [di, k] = c.dataset.stop.split('|'), s = dayStops(+di).find(y => y.key === k), p = s && posOf(s);
  selKey = di + '|' + k; markPin();
  if (p && !p.world && mapEl.isConnected) setMapView([p.lat, p.lng], 12);
}
function markPin() {
  mapEl.querySelectorAll('.pin.sel').forEach(x => x.classList.remove('sel'));
  const m = markers[selKey], el = m?.el || m?.getElement?.(); el?.querySelector('.pin')?.classList.add('sel');
}

/* ---------- the travel wallet ---------- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/* Dates written in a booking ("Sat, Dec 12 08:20 – Mon, Dec 14", "Dec 13 – 15", "13 Dec", "2026-12-13"), as ISO dates in the trip's year. */
function datesIn(text) {
  const y0 = +String(TRIP.start).slice(0, 4) || new Date().getFullYear(), m0 = +String(TRIP.start).slice(5, 7) || 1, out = [];
  const iso = (m, d) => `${m < m0 - 6 ? y0 + 1 : y0}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const re = /\b(\d{4})-(\d{2})-(\d{2})\b|\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+(\d{1,2})\b(?:\s*[–-]\s*(\d{1,2})\b(?!:))?|\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\b/gi;
  for (const m of String(text || '').matchAll(re)) {
    if (m[1]) out.push(`${m[1]}-${m[2]}-${m[3]}`);
    else if (m[4]) { const mo = MONTHS.indexOf(m[4].toLowerCase()) + 1; out.push(iso(mo, +m[5])); if (m[6]) out.push(iso(mo, +m[6])); }
    else out.push(iso(MONTHS.indexOf(m[8].toLowerCase()) + 1, +m[7]));
  }
  return out.filter(d => isFinite(Date.parse(d)));
}
const timeIn = text => ((/\b\d{1,2}:\d{2}(?:\s?[ap]m\b)?/i.exec(text || '') || /\b\d{1,2}\s?[ap]m\b/i.exec(text || '') || [''])[0]);
const AIRLINES = { UA: 'United Airlines', '4Z': 'Airlink', SA: 'South African Airways', BA: 'British Airways', AA: 'American Airlines', DL: 'Delta', LH: 'Lufthansa', KL: 'KLM', AF: 'Air France',
  EK: 'Emirates', QR: 'Qatar Airways', ET: 'Ethiopian Airlines', FA: 'FlySafair', LX: 'SWISS', VS: 'Virgin Atlantic', TK: 'Turkish Airlines' };
/* Every flight the same way, whatever its booking says: airport codes, the departure date and time, and one clean line
   of flight number, airline and aircraft (never the raw itinerary text). */
function flightInfo(r) {
  const title = r.title || '', det = r.details || '', round = /⇄|↔/.test(title);
  const ends = s => {
    const m = /^(.*?)\s*(?:→|->|⇄|↔|\s[–—-]\s|\bto\b)\s*(.+)$/.exec(s) || /^(.*?\b[A-Z]{3})-([A-Z]{3}\b.*)$/.exec(s); if (!m) return null;
    const code = (side, last) => { const p = /\(([A-Z]{3})\)/.exec(side); if (p) return p[1]; const all = side.match(/\b[A-Z]{3}\b/g) || []; return last ? all.at(-1) : all[0]; };
    const from = code(m[1], true), to = code(m[2], false);
    return from && to ? { from, to } : null;
  };
  const codes = r.from && r.to ? { from: r.from, to: r.to } : ends(title) || det.split('\n').map(ends).find(Boolean) || null;
  const aircraft = ((/(Boeing|Airbus|Embraer|Bombardier|ATR|De Havilland)[^·,\n(]*/.exec(`${title}\n${det}`) || [''])[0]).trim();
  const text = `${title}\n${det}`.replace(aircraft, '').replace(r.conf || '\0', '');
  const nums = [...new Set([...text.matchAll(/\b([A-Z][A-Z0-9]|[A-Z0-9][A-Z])\s?(\d{1,4})\b/g)].map(m => `${m[1]} ${m[2]}`))].slice(0, 2);
  const named = Object.values(AIRLINES).find(a => new RegExp(`\\b${a}\\b`, 'i').test(text)) || (/\b([A-Z][a-z]+(?: [A-Z][a-z]+)? (?:Airlines|Airways|Air))\b/.exec(text) || [])[1];
  const airline = named || AIRLINES[nums[0]?.split(' ')[0]] || '';
  const src = [r.when, r.checkin].filter(Boolean).join(' '), date = datesIn(src)[0] || (/^\d{4}-\d\d-\d\d$/.test(r.date || '') ? r.date : '');
  return { ...(codes || {}), round, date, time: timeIn(src) || r.time || '', sub: [nums.join(' / '), airline, aircraft].filter(Boolean).join(' · ') };
}
/* A booking's flights as one-way tickets: a round trip ("CPT ⇄ Kruger (MQP)") becomes its outbound and return flights,
   each with its own date, time and flight number when the booking gives them. As app/src/core/trip.js flightLegs. */
function flightLegs(r) {
  const f = flightInfo(r);
  if (!f.round || !f.from || !f.to) return [{ ...f, round: false, leg: 0 }];
  const text = `${r.title || ''} · ${r.details || ''}`, src = [r.when, r.checkin].filter(Boolean).join(' '), dates = datesIn(src), times = [...src.matchAll(/\b(\d{1,2}:\d{2})\b/g)].map(m => m[1]);
  const segs = [...text.matchAll(/\b([A-Z][A-Z0-9]|[0-9][A-Z])\s?(\d{1,4})\s+([A-Z]{3})\b(?:\s+(\d{1,2}:\d{2}))?\s*(?:→|->)\s*([A-Z]{3})\b/g)].map(m => ({ num: `${m[1]} ${m[2]}`, from: m[3], time: m[4] || '', to: m[5] }));
  const parts = f.sub ? f.sub.split(' · ') : [], nums = /\d/.test(parts[0] || '') ? parts.shift().split(' / ') : [], rest = parts.join(' · '); // rest: airline · aircraft
  const legs = [segs[0] || { num: nums[0] || '', from: f.from, to: f.to, time: '' }, segs[1] || { num: nums[1] || '', from: f.to, to: f.from, time: '' }];
  return legs.map((g, i) => ({ ...f, round: false, leg: i, from: g.from, to: g.to, date: dates[i] || (i ? '' : f.date), time: g.time || times[i] || (i ? '' : f.time),
    sub: [g.num, rest].filter(Boolean).join(' · ') }));
}
const confStub = r => `<span class="tk-stub">${r.conf && !PRIVATE ? `<small>Conf</small><b class="mono">${esc(r.conf)}</b>` : ic('plane', 'lg')}${PRIVATE ? '' : resStatus(r)}</span>`;
function flightCard({ r, f }) {
  const eyebrow = ['Flight', f.date && capsDate(f.date), f.time].filter(Boolean).join(' · ');
  return `<button class="wcard ticket" data-res="${esc(r.id)}"><span class="tk-main"><small class="tk-eyebrow">${esc(eyebrow)}</small>
    ${f.from ? `<span class="tk-route"><b>${esc(f.from)}</b><i></i>${ic('plane', 'sm')}<i></i><b>${esc(f.to)}</b></span>` : `<span class="tk-title">${esc(r.title)}</span>`}
    ${f.sub ? `<span class="tk-sub">${esc(f.sub)}</span>` : ''}</span>${confStub(r)}</button>`;
}
function stayCard(r) {
  const ci = datesIn(r.checkin)[0] || datesIn(r.when)[0], co = datesIn(r.checkout)[0] || datesIn(r.when)[1];
  const day = iso => `<span class="sd"><b>${+iso.slice(8, 10)}</b><small>${MONTHS[+iso.slice(5, 7) - 1]}</small></span>`;
  return `<button class="wcard stay" data-res="${esc(r.id)}"><span class="tk-main"><small class="tk-eyebrow">Stay</small><span class="tk-title">${esc(r.title)}</span>
    ${r.conf && !PRIVATE ? `<span class="tk-sub">Conf ${esc(r.conf)}</span>` : ''}</span>
    ${ci ? `<span class="stay-dates">${day(ci)}${co ? `${ic('down', 'xs')}${day(co)}` : ''}</span>` : ''}</button>`;
}
function stubCard(r) {
  const col = { car: '#2b8a3e', transfer: '#0b7285', activity: 'var(--coral)', food: 'var(--coral)' }[r.kind] || 'var(--ink-2)', d = datesIn(resWhen(r))[0];
  return `<button class="wcard stub" data-res="${esc(r.id)}"><small style="color:${col}">${esc((RES_KINDS[r.kind]?.[2] || 'Booking') + (d ? ' · ' + capsDate(d).replace(/^\w+ /, '') : ''))}</small>
    <b>${esc(r.title)}</b>${r.conf && !PRIVATE ? `<span class="mono">${esc(r.conf)}</span>` : ''}${r.status === 'owed' && !PRIVATE ? '<span class="status due">Payment due</span>' : ''}</button>`;
}
/* More than one flight (or stay) sits in a stack: the first card in front, two peeking below it. A tap fans it out. */
const openStacks = new Set();
function stackHTML(kind, list, card, noun) { // list items are bookings, or { r, f } flight tickets
  if (list.length < 2) return list.map(card).join('');
  afterRender.push(sizeStacks);
  return `<div class="wgroup${openStacks.has(kind) ? ' open' : ''}" data-stack="${kind}"><div class="wgroup-h"><small class="caps">${list.length} ${noun}</small><button class="link" data-collapse="${kind}">Collapse</button></div>
    <div class="wstack" aria-expanded="${openStacks.has(kind)}">${list.map(card).join('')}</div></div>`;
}
/* Collapsed, each card is pulled up under the one before by its own height, less the 8px that peeks out. */
function sizeStacks() { $$('.wstack > .wcard').forEach(c => c.style.setProperty('--h', c.offsetHeight + 'px')); }
function walletHTML() {
  const all = allReservations(), order = Object.keys(RES_KINDS), by = k => all.filter(r => r.kind === k);
  const rest = all.filter(r => r.kind !== 'flight' && r.kind !== 'lodging').sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  if (!all.length) return `<p class="muted ov-empty">${CAN_EDIT ? 'Flights, stays, cars and reservations go here. Add one, or import a confirmation from the + menu.' : 'No bookings yet.'}</p>`;
  // Every flight is its own ticket: a round-trip booking shows as its outbound and return flights.
  const tickets = by('flight').flatMap(r => flightLegs(r).map(f => ({ r, f }))).sort((a, b) => (Date.parse(a.f.date) || 0) - (Date.parse(b.f.date) || 0));
  return `<div class="wallet">${stackHTML('flight', tickets, flightCard, 'flights')}${stackHTML('lodging', by('lodging'), stayCard, 'stays')}
    ${rest.length ? `<div class="wstubs">${rest.map(stubCard).join('')}</div>` : ''}</div>`;
}

/* ---------- notes, places, checklists, documents ---------- */
const postcardHTML = () => `<div class="postcard"><textarea id="notes" placeholder="How to get around, tips, ideas. Everyone on the trip sees this." ${CAN_EDIT ? '' : 'disabled'} aria-label="Notes">${esc(E.notes.text)}</textarea>
  <p id="notesBy">${E.notes.by ? `Last edited by ${esc(E.notes.by)} · ${ago(E.notes.at)}` : 'Shared with everyone on the trip'}</p></div>`;
function placesHTML() {
  afterRender.push(() => { const i = $('#placeAdd'); if (i) attachSearch(i, v => savePlace(v)); });
  return `${CAN_EDIT ? `<div class="search edit-only" style="margin-bottom:18px">${ic('pin')}<input class="field" id="placeAdd" placeholder="Add a place" autocomplete="off"></div>` : ''}
    ${E.places.length ? `<div class="polaroids">${E.places.map((p, i) => { const near = p.lat != null ? p : null, sub = p.by && p.by !== ME && SHARED() ? `Saved by ${p.by}` : (p.addr || '').split(',')[0];
      return `<button class="polaroid" data-place="${esc(p.id)}" style="--rot:${[-2, 1.5, 1, -1.5][i % 4]}deg"><span class="pol-ph">${ic('pin')}${PRIVATE ? '' : photoSlot(p.name, near, 'pol-img')}</span>
        <b>${esc(p.name)}</b>${sub ? `<small>${esc(sub)}</small>` : ''}</button>`; }).join('')}</div>`
      : `<p class="muted ov-empty">Save places you might want to go. Add them to a day when you decide.</p>`}`;
}
function ringHTML(pct, color, label) {
  const r = 27, L = 2 * Math.PI * r;
  return `<span class="ring"><svg viewBox="0 0 64 64" aria-hidden="true"><circle cx="32" cy="32" r="${r}" fill="none" stroke="var(--pill-2)" stroke-width="7"/>
    ${pct > 0 ? `<circle cx="32" cy="32" r="${r}" fill="none" stroke="${color}" stroke-width="7" stroke-linecap="round" stroke-dasharray="${(L * pct).toFixed(1)} ${L.toFixed(1)}" transform="rotate(-90 32 32)"/>` : ''}</svg><b>${label}</b></span>`;
}
let openList = null;
function checkCard(kind) {
  const items = todoList(kind), done = items.filter(x => isDone(x.id)).length, left = items.filter(x => !isDone(x.id)), open = openList === kind;
  const sub = !items.length ? (kind === 'packing' ? 'Nothing packed yet' : 'Nothing to do yet') : left.length ? `Next: ${left.slice(0, 2).map(x => x.t).join(', ')}` : 'All done';
  return `<div class="check-card${open ? ' open' : ''}"><button class="check-h" data-list="${kind}" aria-expanded="${open}">${ringHTML(items.length ? done / items.length : 0, kind === 'packing' ? 'var(--green)' : 'var(--amber)', `${done}/${items.length}`)}
    <span class="grow"><b>${kind === 'packing' ? 'Packing list' : 'To-do'}</b><small>${esc(sub)}</small></span>${ic('chev-r', 'sm')}</button>${open ? `<div class="check-body">${checklistHTML(kind)}</div>` : ''}</div>`;
}
function docsHTML() {
  const ext = n => (/\.([a-z0-9]{1,4})$/i.exec(n || '') || [, 'file'])[1].toUpperCase();
  const all = [...TRIP.docs.map(d => ({ attr: `data-doc="${esc(d.id)}"`, title: d.title, sub: 'Ticket · PDF', kind: 'PDF' })),
    ...FILES.map(f => ({ attr: `data-file="${esc(f.id)}"`, title: f.name, sub: [f.by, ago(f.created)].filter(Boolean).join(' · '), kind: ext(f.name) }))];
  if (!all.length) return `<p class="muted ov-empty">Boarding passes, vouchers and screenshots, shared with your tripmates and kept for offline use.</p>`;
  return `<div class="docs n${Math.min(all.length, 3)}"><div class="docs-card">${all.slice(0, 3).map(f => `<button class="doc-row" ${f.attr}><span class="doc-badge">${esc(f.kind)}</span>
      <span class="grow"><b>${esc(f.title)}</b><small>${esc(f.sub)}</small></span></button>`).join('')}
    <button class="link" data-view="files">${all.length > 3 ? `See all ${all.length} documents` : 'Open documents'}</button></div></div>`;
}

function vOverview() {
  return `${nextUpHTML()}
    <section class="ov-sec ov-route">${routeHTML()}</section>
    <section class="ov-sec">${ovHead('Travel wallet', CAN_EDIT ? `<button class="btn black sm edit-only" data-addres="">${ic('plus', 'sm')}Booking</button>` : '')}${walletHTML()}</section>
    <section class="ov-sec">${ovHead('Notes')}${postcardHTML()}</section>
    <section class="ov-sec">${ovHead('Places to visit')}${placesHTML()}</section>
    <section class="ov-sec">${ovHead('Before you go')}<div class="checks">${checkCard('packing')}${checkCard('todo')}</div></section>
    ${PRIVATE ? '' : `<section class="ov-sec">${ovHead('Documents', CAN_EDIT ? `<button class="icon-btn edit-only" data-attach="" aria-label="Add a file">${ic('plus')}</button>` : '')}${docsHTML()}</section>`}`;
}
/* ================= Itinerary ================= */
function dayHTML(di) {
  const d = TRIP.days[di], list = dayStops(di).filter(s => showIdeas || s.status !== 'claude');
  let tm = 0, tk = 0; list.forEach((s, i) => { const nx = list.slice(i + 1).find(x => x.status !== 'claude'); if (s.status === 'claude' || !nx) return; const L = legOf(s, nx); if (L && !L.fly) { tm += L.m; tk += L.km; } });
  const items = list.map((s, i) => { const nx = list.slice(i + 1).find(x => showIdeas || x.status !== 'claude'); return stopHTML(d, di, s) + (nx ? legHTML(s, nx) : ''); }).join('');
  return `<section class="day" id="day-${di}" data-d="${di}">
    <div class="day-head"><h2 class="h-xl"><span class="dd" style="background:${d.color}"></span>${dayLong(d.date)}</h2>
      <input class="subhead" data-subhead="${di}" value="${esc(dayTitle(d))}" placeholder="Add subheading" aria-label="Subheading for ${fmtShort(d.date)}" ${CAN_EDIT ? '' : 'disabled'}>
      <button class="icon-btn" data-daymenu="${di}" aria-label="Day options">${ic('dots')}</button></div>
    <div class="day-tools">${reorderDay === di ? `<button class="btn sm black" data-reorderdone>Done</button><span class="day-total">Drag the handles to change the order.</span>`
      : `${CAN_EDIT ? `<button class="optimize edit-only" data-optimize="${di}">${ic('route')}Optimize route</button>${list.length > 1 ? `<button class="optimize edit-only" data-reorder="${di}">${ic('up')}Reorder</button>` : ''}` : ''}${tm ? `<span class="day-total">${CAN_EDIT ? '· ' : ''}${dur(tm)}, ${dist(tk)}</span>` : ''}`}</div>
    ${reorderDay === di ? reorderHTML(di, list) : items || `<p class="empty-day">Nothing planned yet. Add places, notes or bookings to this day.</p>`}
    ${CAN_EDIT ? `<div class="add-row edit-only"><div class="search">${ic('pin')}<input class="field" data-add="${di}" placeholder="Add a place" autocomplete="off" aria-label="Add a place to ${fmtShort(d.date)}"></div>
      <button class="sq-btn" data-addnote="${di}" aria-label="Add a note">${ic('note')}</button><button class="sq-btn" data-addtodo aria-label="Add a to-do">${ic('checklist')}</button></div>` : ''}
  </section>`;
}
function reorderHTML(di, list) {
  afterRender.push(() => wireReorder(di));
  return `<ol class="ro-list" data-ro="${di}">${list.map(s => `<li class="ro-row" data-key="${esc(s.key)}"><span class="ro-n" style="${s._n ? `background:${TRIP.days[di].color};color:#fff` : ''}">${s._n || (s.status === 'claude' ? ic('sparkle', 'xs') : ic('pin', 'xs'))}</span>
    <span class="ro-t"><b>${esc(s.title)}</b>${s.time ? `<small>${esc(s.time)}</small>` : ''}</span><span class="ro-h" aria-label="Drag to reorder" role="button" tabindex="0">${ic('dots')}</span></li>`).join('')}</ol>`;
}
/* Dragging a row in reorder mode: the row follows the pointer, the others slide aside, and letting go saves the order.
   Arrow keys on a handle move its row up or down. */
function wireReorder(di) {
  const ol = document.querySelector(`[data-ro="${di}"]`); if (!ol) return;
  const rows = [...ol.children];
  ol.addEventListener('pointerdown', e => {
    const row = e.target.closest('.ro-row'); if (!row) return;
    e.preventDefault(); const from = rows.indexOf(row), h = row.offsetHeight + 8, y0 = e.clientY; let to = from;
    row.classList.add('dragging'); row.setPointerCapture(e.pointerId);
    const move = ev => {
      const dy = ev.clientY - y0; to = Math.max(0, Math.min(rows.length - 1, from + Math.round(dy / h)));
      row.style.transform = `translateY(${dy}px)`;
      rows.forEach((r2, i) => { if (r2 === row) return; r2.style.transform = from < to && i > from && i <= to ? `translateY(${-h}px)` : from > to && i < from && i >= to ? `translateY(${h}px)` : ''; });
    };
    const up = () => {
      row.removeEventListener('pointermove', move); row.removeEventListener('pointerup', up); row.removeEventListener('pointercancel', up);
      if (to !== from) { moveStopTo(di, row.dataset.key, to); saveE(); }
      refreshAll();
    };
    row.addEventListener('pointermove', move); row.addEventListener('pointerup', up); row.addEventListener('pointercancel', up);
  });
  ol.addEventListener('keydown', e => {
    const row = e.target.closest('.ro-row'); if (!row || !['ArrowUp', 'ArrowDown'].includes(e.key)) return;
    e.preventDefault(); const from = rows.indexOf(row), to = from + (e.key === 'ArrowUp' ? -1 : 1); if (to < 0 || to >= rows.length) return;
    moveStopTo(di, row.dataset.key, to); saveE(); refreshAll();
    setTimeout(() => document.querySelector(`[data-ro="${di}"] [data-key="${CSS.escape(row.dataset.key)}"] .ro-h`)?.focus(), 30);
  });
}
function stopHTML(d, di, s) {
  const p = posOf(s), sug = s.status === 'claude', sel = selKey === di + '|' + s.key;
  if (isLodgePill(s)) return swipe(`stop|${di}|${s.key}`, `<button class="lodge" data-stop="${di}|${s.key}"><span class="bdg">${ic('bed')}</span><span class="nm">${esc(lodgeName(s))}</span><span class="caps">${/^check out/i.test(s.title) ? 'Check out' : 'Check in'}</span></button>`);
  const r = allReservations().find(x => x.id === s.res);
  const marker = sug ? aiMark() : s.type === 'note' ? `<span class="marker ghost">${ic('note', 'xs')}</span>` : s._n ? `<span class="marker" style="background:${d.color};color:${d.color}"><span style="color:#fff">${s._n}</span></span>` : `<span class="marker ghost">${ic(KIND_ICON[s.type] || 'pin', 'xs')}</span>`;
  const name = photoName(s), near = p && !p.world ? p : null, photo = wantsPhoto(s) && !PRIVATE ? photoSlot(name, near) : '';
  return swipe(`stop|${di}|${s.key}`, `<button class="card place${sug ? ' suggest' : ''}${sel ? ' sel' : ''}" data-stop="${di}|${s.key}"><span class="body">
      ${sug ? '<span class="caps">TripBook assistant</span>' : ''}<span class="nm">${marker}<span>${esc(s.title)}</span></span>
      ${s.time && !sug ? `<span class="info">${ic('clock', 'sm')}${esc(s.time)}</span>` : ''}
      ${s.note ? `<span class="note">${esc(s.note)}</span>` : ''}
      <span class="tags">${s.status === 'pending' ? '<span class="tag warn">Not confirmed</span>' : ''}${s.flag ? `<span class="tag warn">${esc(s.flag.length > 40 ? s.flag.slice(0, 38) + '…' : s.flag)}</span>` : ''}${r && !PRIVATE && r.conf ? `<span class="tag">${ic(KIND_ICON[r.kind] || 'ticket', 'xs')}&nbsp;${esc(r.conf)}</span>` : ''}${wantsPhoto(s) ? tagSlot(name, near) : ''}</span>
      ${s.user && s.by && s.by !== ME && SHARED() && !sug ? `<span class="by">Added by ${esc(s.by)}</span>` : ''}
      ${sug && CAN_EDIT ? `<span class="edit-only" style="margin-top:4px"><span class="btn sm adopt" role="button" data-adopt="${di}|${s.key}">${ic('plus', 'sm')}Add to day</span></span>` : ''}
    </span>${photo}</button>`);
}
function vItinerary() {
  afterRender.push(() => TRIP.days.forEach((_, di) => { const inp = main.querySelector(`[data-add="${di}"]`); if (inp) attachSearch(inp, v => addStop(di, v)); }));
  return `<nav class="day-chips" id="dayChips" aria-label="Days">${TRIP.days.map((d, di) => `<button class="chip" data-day="${di}" aria-pressed="${di === chipDay}">${dayName(d.date)}</button>`).join('')}</nav>
    ${TRIP.days.map((_, di) => dayHTML(di)).join('')}
    <section class="band" style="text-align:center"><button class="link" data-ideas>${showIdeas ? 'Hide suggestions' : 'Show suggestions'}</button></section>`;
}
function addStop(di, v, extra = {}) {
  const date = TRIP.days[di].date;
  (E.stops[date] ||= []).push({ id: uid(), type: extra.type || 'place', title: v.name, addr: v.addr || '', lat: v.lat ?? null, lng: v.lng ?? null, time: extra.time || '', note: extra.note || '', tags: v.tags || '', by: ME, at: now(), upd: now() });
  if (E.order[date]) E.order[date].push(E.stops[date].at(-1).id);
  if (extra.time) placeByTime(di, E.stops[date].at(-1).id);
  logAct('added', `${v.name} to ${dayLabel(di)}`); refreshAll(); toast(`Added to ${dayName(date)}`);
}
/* Day chips: scroll the page (the window on phones, the content column on desktop) to a day without letting the
   scroll-tracking below fight the animation, and keep the chosen chip centred in its row. */
let jumpingUntil = 0;
function centerChip(di, smooth) {
  const row = $('#dayChips'), c = row?.querySelector(`[data-day="${di}"]`); if (!c) return;
  row.scrollTo({ left: c.offsetLeft - (row.clientWidth - c.offsetWidth) / 2, behavior: smooth ? 'smooth' : 'auto' });
}
function pressChip(di) { $$('#dayChips .chip').forEach(c => c.setAttribute('aria-pressed', +c.dataset.day === di)); }
function jumpDay(di) {
  chipDay = di; if (view !== 'itinerary') { view = 'itinerary'; history.replaceState(null, '', location.pathname + location.search + '#itinerary'); render(); }
  pressChip(di); centerChip(di, true);
  const el = $('#day-' + di);
  if (el) {
    // Photos loading mid-scroll can move the day, so aim again as the animation ends.
    const aim = behavior => {
      const offset = ($('#topbar')?.offsetHeight || 0) + ($('#dayChips')?.offsetHeight || 0) + 4, dy = el.getBoundingClientRect().top - (desktop() ? main.getBoundingClientRect().top : 0) - offset;
      if (Math.abs(dy) < 3) return;
      if (desktop()) main.scrollTo({ top: main.scrollTop + dy, behavior }); else window.scrollTo({ top: scrollY + dy, behavior });
    };
    jumpingUntil = Date.now() + 1800; aim('smooth');
    setTimeout(() => aim('smooth'), 700); setTimeout(() => aim('auto'), 1500);
  }
  mapDay = di; renderMap(); fitDay(di);
}
function optimizeDay(di) {
  const d = TRIP.days[di], list = dayStops(di).filter(s => s.status !== 'claude');
  const idx = list.map((s, i) => posOf(s) && !posOf(s).world && !isLodgePill(s) && !/^~?\d/.test(s.time || '') ? i : -1).filter(i => i >= 0);
  if (idx.length < 4) return toast('Add at least four places without set times to optimize this day');
  const first = idx[0], last = idx[idx.length - 1], P = i => posOf(list[i]);
  let route = [first], rest = idx.slice(1, -1);
  while (rest.length) { const cur = P(route.at(-1)); rest.sort((a, b) => km(cur, P(a)) - km(cur, P(b))); route.push(rest.shift()); }
  route.push(last);
  const len = r => r.slice(1).reduce((t, i, k) => t + km(P(r[k]), P(i)), 0);
  for (let improved = true, guard = 0; improved && guard < 50; guard++) { improved = false;
    for (let a = 1; a < route.length - 2; a++) for (let b = a + 1; b < route.length - 1; b++) { const r2 = [...route.slice(0, a), ...route.slice(a, b + 1).reverse(), ...route.slice(b + 1)]; if (len(r2) < len(route) - 1e-6) { route = r2; improved = true; } } }
  const before = len(idx), after = len(route);
  if (before - after < 0.2) return toast('This day is already in the shortest order');
  const keys = list.map(s => s.key); idx.forEach((slot, k) => keys[slot] = list[route[k]].key);
  E.order[d.date] = [...keys, ...dayStops(di).map(s => s.key).filter(k => !keys.includes(k))]; E.orderAt[d.date] = now();
  logAct('optimized the route for', `${dayLabel(di)} (${dist(before - after)} shorter)`); refreshAll(); toast(`Reordered: about ${dist(before - after)} less travel`);
}
function dayRouteUrl(di) {
  const pts = dayStops(di).filter(s => s.status !== 'claude').map(posOf).filter(p => p && !p.world).filter((p, i, a) => !i || km(p, a[i - 1]) > 0.05);
  if (pts.length < 2 || pts.some((p, i) => i && km(p, pts[i - 1]) > 400)) return '';
  const f = p => `${p.lat},${p.lng}`, mid = pts.slice(1, -1).slice(0, 8);
  return `https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=${f(pts[0])}&destination=${f(pts.at(-1))}${mid.length ? '&waypoints=' + mid.map(f).join('%7C') : ''}`;
}
async function dayMenu(di) {
  const url = dayRouteUrl(di);
  const a = await actionSheet(fmtShort(TRIP.days[di].date), [{ label: 'Show on map', icon: 'map', value: 'map' }, ...(url ? [{ label: 'Open route in Google Maps', icon: 'dir', value: 'gm' }] : []),
    ...(CAN_EDIT && dayStops(di).length > 1 ? [{ label: 'Reorder stops', icon: 'up', value: 'reorder', sub: 'Drag them into a new order' }, { label: 'Sort by time', icon: 'clock', value: 'sort', sub: 'Timed stops in time order; others stay put' }] : []),
    ...(CAN_EDIT ? [{ label: 'Suggest things to do', icon: 'sparkle', value: 'ideas', sub: 'Ideas from TripBook assistant, added as suggestions' }, { label: 'Optimize route', icon: 'route', value: 'opt', sub: 'Shortest order between the first and last place' }, { label: 'Add a note', icon: 'note', value: 'note' }] : [])]);
  if (a === 'map') openMap(di);
  if (a === 'gm') openExternal(url);
  if (a === 'opt') optimizeDay(di);
  if (a === 'reorder') { reorderDay = di; refreshAll(); }
  if (a === 'sort') sortDayByTime(di);
  if (a === 'ideas') suggestForDay(di);
  if (a === 'note') noteSheet(di);
}
/* Ask the assistant for a few things to do on one day and add them to it as suggestions (with map pins when found). */
async function suggestForDay(di) {
  const d = TRIP.days[di], near = dayStops(di).filter(s => s.status !== 'claude').map(s => posOf(s)?.name || s.title).slice(0, 6).join('; ');
  if (!(await aiConsent())) return;
  toast('Asking TripBook assistant…');
  try {
    const r = await apiFetch(`/api/trips/${TRIP_ID}/assist`, { method: 'POST', body: JSON.stringify({ messages: [{ role: 'user', text: `Suggest 3 specific things to do on ${fmtShort(d.date)}${dayTitle(d) ? ' (' + dayTitle(d) + ')' : ''} that fit around what's already planned that day: ${near || 'nothing yet'}. Keep them close to those places. List each in places.` }] }) });
    const places = (r.places || []).slice(0, 4); if (!places.length) return toast('No suggestions this time; try again');
    for (const p of places) {
      let geo = {}; const x = await findOne([p.name, p.area].filter(Boolean).join(', ')); if (x) geo = { lat: x.lat, lng: x.lng };
      (E.stops[d.date] ||= []).push({ id: uid(), type: 'idea', ai: true, title: p.name, addr: p.area || '', lat: geo.lat ?? null, lng: geo.lng ?? null, time: '', note: p.why || '', by: ME, at: now(), upd: now() });
    }
    logAct('asked for suggestions for', dayLabel(di)); if (!showIdeas) { showIdeas = true; store.set('ideas', true); } refreshAll(); toast(`${places.length} suggestions added to ${dayName(d.date)}`);
  } catch (e) { toast(e.message); }
}
function noteSheet(di) {
  openSheet({ title: 'Add a note', left: 'Cancel', right: 'Add', body: `<textarea class="field" id="noteText" placeholder="Pick up the keys from reception" autofocus></textarea>`,
    onRight: api => { const v = api.el.querySelector('#noteText').value.trim(); if (!v) return; api.close(); const [h, ...rest] = v.split('\n'); addStop(di, { name: h.slice(0, 80) }, { type: 'note', note: rest.join(' ') }); } });
}

/* Under a stop's or a saved place's photo: where it's from, and (for editors) "Another photo" and "Remove photo", or
   "Show a photo" once removed. The choice goes in the trip's edits, so everyone sees the same photo (the app too). */
function photoTools(k, name, reopen) {
  const l = CANDS[k] || [], ph = PHOTOS[k], mine = !!PHOTO_PICKS[k]?.file && !PHOTO_PICKS[k]?.hide;
  if (!l.length && !ph && !CAN_EDIT) return '';
  const credit = ph?.credit ? `<p class="t-foot muted" style="margin:0 4px 8px">Photo: ${ph.page ? `<a data-href="${esc(ph.page)}">${esc(ph.credit)}</a>` : esc(ph.credit)}</p>` : '';
  const btn = (act, icon, label) => `<button class="btn sm" data-photopick="${act}" data-pk="${esc(k)}" data-pn="${esc(name)}" data-reopen="${esc(reopen)}">${ic(icon, 'sm')}${label}</button>`;
  const others = mine ? l.length > 0 : l.length > 1;
  return `${credit}${CAN_EDIT ? `<div class="edit-only" style="display:flex;gap:8px;flex-wrap:wrap;margin:0 2px 14px">${
    ph || mine ? `${others ? btn('next', 'layers', 'Another photo') : ''}${btn('upload', 'plus', mine ? 'Change your photo' : 'Use your own photo')}${btn('hide', 'x', 'Remove photo')}`
      : `${btn('upload', 'plus', 'Add a photo')}${l.length ? btn('show', 'layers', 'Show a found photo') : ''}`}</div>` : ''}`;
}
/* Upload a photo from this device as the place's photo: it is saved with the trip's files (res photo:<key>, kept out of
   the Files list) and chosen for everyone. */
function uploadPhoto(b) {
  const inp = document.createElement('input'); inp.type = 'file'; inp.accept = 'image/*';
  inp.onchange = async () => {
    const f = inp.files[0]; if (!f) return;
    if (!/^image\//.test(f.type)) return toast('Choose a photo');
    if (f.size > 20e6) return toast(`${f.name} is over 20 MB`);
    toast('Adding the photo…');
    try {
      const j = await uploadFile(f, `photo:${b.dataset.pk}`.slice(0, 64));
      E.photoPicks[b.dataset.pk] = { file: `/api/trips/${TRIP_ID}/files/${j.id}`, byName: String(ME || '').split(' ')[0], at: now(), by: ME };
      setPhotoPicks(E.photoPicks); logAct('added a photo of', b.dataset.pn);
      await pickFileSrc(E.photoPicks[b.dataset.pk].file); setPhotoPicks(E.photoPicks);
      closeSheets(); refreshAll(); toast('Photo added');
      const [kind, a, c] = b.dataset.reopen.split(':'); if (kind === 'stop') stopSheet(+a, c); else if (kind === 'res') resSheet(a); else placeSheet(a);
    } catch (err) { toast(err.message || 'Couldn’t add that photo'); }
  };
  inp.click();
}
function pickPhoto(b) {
  const k = b.dataset.pk, cur = E.photoPicks[k] || {}, act = b.dataset.photopick;
  if (act === 'upload') return uploadPhoto(b);
  // "Another photo" from your own photo goes back to the first found one.
  E.photoPicks[k] = { ...(act === 'hide' ? { hide: true, n: cur.n || 0 } : { n: cur.file && !cur.hide ? cur.n || 0 : (cur.n || 0) + (act === 'next' ? 1 : 0) }), at: now(), by: ME };
  setPhotoPicks(E.photoPicks);
  logAct(act === 'hide' ? 'removed the photo of' : act === 'next' ? 'changed the photo of' : 'restored the photo of', b.dataset.pn);
  closeSheets(); refreshAll();
  const [kind, a, c] = b.dataset.reopen.split(':'); if (kind === 'stop') stopSheet(+a, c); else if (kind === 'res') resSheet(a); else placeSheet(a);
}

/* place / stop sheet */
function stopSheet(di, key) {
  const d = TRIP.days[di], list = dayStops(di), i = list.findIndex(s => s.key === key), s = list[i]; if (!s) return;
  selKey = di + '|' + key; mapDay = di; renderMap(); focusMarker(di, key);
  const p = posOf(s), r = allReservations().find(x => x.id === s.res), files = (FILES || []).filter(f => f.res === `stop:${d.date}:${key}`);
  const ro = !CAN_EDIT || s.status === 'claude', name = isLodgePill(s) ? lodgeName(s) : photoName(s), cp = PRIVATE ? null : ctxPhoto(di, s);
  const ph = cp && PHOTOS[photoKey(cp.name, cp.near)], own = ph && cp.name === name;
  const body = `${ph ? `<img class="sheet-ph" src="${esc(bigger(ph.src, 960))}" alt="">` : cp && PHOTOS[photoKey(cp.name, cp.near)] === undefined ? photoSlot(cp.name, cp.near, 'sheet-ph') : ''}
    ${cp ? photoTools(photoKey(cp.name, cp.near), cp.name, `stop:${di}:${key}`) : ''}
    <h2 class="h-l" style="margin:0 2px 4px">${esc(isLodgePill(s) ? lodgeName(s) : s.title)}</h2>
    ${own && ph.desc ? `<p class="muted" style="margin:0 2px 12px">${esc(cap(ph.desc))} · <a data-href="https://en.wikipedia.org/wiki/${encodeURIComponent(ph.title.replace(/ /g, '_'))}">Wikipedia</a></p>` : p?.name && p.name !== s.title ? `<p class="muted" style="margin:0 2px 12px">${esc(p.name)}</p>` : ''}
    ${s.status === 'claude' ? '<p class="t-sub muted" style="margin:0 2px 14px">A suggestion, not a booking. Add it to the day to plan it.</p>' : ''}
    ${s.flag ? `<p style="margin:0 2px 14px;color:var(--amber);font-weight:700">${esc(s.flag)}</p>` : ''}
    <div class="card" style="padding:4px 16px;margin-bottom:14px">
      ${s.user || s.type === 'note' ? `<label class="kv"><span>Name</span><input class="field" id="sTitle" value="${esc(s.title)}" ${ro ? 'disabled' : ''}></label>` : ''}
      <label class="kv"><span>Day</span><select class="field" id="sDay" ${ro ? 'disabled' : ''}>${TRIP.days.map((x, j) => `<option value="${j}" ${j === di ? 'selected' : ''}>${fmtShort(x.date)}</option>`).join('')}</select></label>
      <label class="kv"><span>Time</span><input class="field" id="sTime" value="${esc(s.time || '')}" placeholder="e.g. 10:30" ${ro ? 'disabled' : ''}></label>
      <label class="kv"><span>Notes</span><textarea class="field" id="sNote" placeholder="Add notes for everyone" ${ro ? 'disabled' : ''}>${esc(s.note || '')}</textarea></label></div>
    <div class="menu-list">
      ${p ? `<button class="menu-item" data-href="${dirUrl(p)}">${ic('dir')}Directions</button><button class="menu-item" data-href="${mapUrl(p, name + (p.name && p.name !== name ? ', ' + p.name : ''))}">${ic('search')}Look up on Google Maps</button>` : ''}
      ${r ? `<button class="menu-item" data-res="${r.id}">${ic(KIND_ICON[r.kind] || 'ticket')}<span>Booking details<small>${esc(r.title)}</small></span></button>` : ''}
      ${files.map(f => fileItem(f)).join('')}
      ${CAN_EDIT && s.status !== 'claude' ? `<button class="menu-item edit-only" data-attach="stop:${d.date}:${key}">${ic('clip')}Attach a file</button>` : ''}
      ${CAN_EDIT ? (s.status === 'claude' ? `<button class="menu-item edit-only" data-adopt="${di}|${key}">${ic('plus')}Add to ${dayName(d.date)}</button>` :
        `${i > 0 ? `<button class="menu-item edit-only" data-move="up">${ic('up')}Move earlier</button>` : ''}${i < list.length - 1 ? `<button class="menu-item edit-only" data-move="down">${ic('down')}Move later</button>` : ''}`) +
        `<button class="menu-item danger edit-only" data-remove>${ic('trash')}${s.status === 'claude' ? 'Hide this suggestion' : 'Remove from trip'}</button>` : ''}
    </div>
    ${s.user && s.by ? `<p class="t-foot muted" style="margin:12px 2px 0">Added by ${esc(s.by)} · ${ago(s.at)}${s.updBy && s.upd !== s.at ? ` · edited by ${esc(s.updBy)} ${ago(s.upd)}` : ''}</p>` : ''}`;
  openSheet({ title: dayName(d.date), left: 'Close', right: ro ? '' : 'Save', body, onClose: () => { selKey = null; },
    onRight: api => {
      const nd = +api.el.querySelector('#sDay').value, time = api.el.querySelector('#sTime').value.trim(), note = api.el.querySelector('#sNote').value.trim(), title = api.el.querySelector('#sTitle')?.value.trim();
      if (nd !== di) moveToDay(di, s, nd, { time, note, title });
      else if (s.user) { const u = E.stops[d.date].find(x => x.id === key), moved = (u.time || '') !== time; Object.assign(u, { time, note, title: title || u.title, upd: now(), updBy: ME }); if (moved) placeByTime(di, key); logAct('edited', `${u.title} on ${dayLabel(di)}`); }
      else { const moved = (s.time || '') !== time; E.stopEdits[`${d.date}:${key}`] = { time, note, upd: now(), by: ME }; if (moved) placeByTime(di, key); logAct('edited', `${s.title} on ${dayLabel(di)}`); }
      api.close(); refreshAll();
    },
    mount: api => { hydratePhotos(api.el); api.el.addEventListener('click', e => {
      const mv = e.target.closest('[data-move]'); if (mv) { moveStop(di, key, mv.dataset.move); api.close(); return; }
      if (e.target.closest('[data-remove]')) { removeStop(di, s); api.close(); }
    }); } });
}
function moveStop(di, key, dir) {
  const d = TRIP.days[di], keys = dayStops(di).map(s => s.key), i = keys.indexOf(key), j = dir === 'up' ? i - 1 : i + 1;
  if (j < 0 || j >= keys.length) return;
  [keys[i], keys[j]] = [keys[j], keys[i]]; E.order[d.date] = keys; E.orderAt[d.date] = now();
  logAct('moved', `${dayStops(di).find(s => s.key === key)?.title} ${dir === 'up' ? 'earlier' : 'later'} on ${dayLabel(di)}`); refreshAll();
}
function removeStop(di, s) {
  const d = TRIP.days[di];
  if (s.user) { E.stops[d.date] = (E.stops[d.date] || []).filter(x => x.id !== s.key); E.deleted.push(s.key); } else E.hidden.push(`${d.date}:${s.key}`);
  logAct(s.status === 'claude' ? 'hid the suggestion' : 'removed', `${s.title} from ${dayLabel(di)}`); refreshAll(); toast('Removed');
}
function moveToDay(di, s, nd, upd = {}) {
  const p = posOf(s); removeStop(di, s);
  addStop(nd, { name: upd.title || s.title, addr: s.addr || p?.name || '', lat: p?.lat ?? null, lng: p?.lng ?? null }, { type: s.type === 'note' ? 'note' : 'place', time: upd.time ?? s.time, note: upd.note ?? s.note });
}
function adopt(di, key) {
  const s = dayStops(di).find(x => x.key === key); if (!s) return;
  if (s.user) { const u = (E.stops[TRIP.days[di].date] || []).find(x => x.id === key); if (u) { delete u.ai; u.upd = now(); u.updBy = ME; } logAct('added', `${s.title} to ${dayLabel(di)}`); refreshAll(); return toast(`Added to ${dayName(TRIP.days[di].date)}`); }
  const p = posOf(s), d = TRIP.days[di], id = uid(), ord = dayStops(di).map(x => x.key);
  ord[ord.indexOf(key)] = id;
  E.hidden.push(`${d.date}:${key}`);
  (E.stops[d.date] ||= []).push({ id, type: 'place', title: s.title, addr: p?.name || '', lat: p?.lat ?? null, lng: p?.lng ?? null, time: s.time || '', note: s.note || '', by: ME, at: now(), upd: now() });
  E.order[d.date] = ord; E.orderAt[d.date] = now();
  logAct('added', `${s.title} to ${dayLabel(di)}`); refreshAll(); toast(`Added to ${dayName(d.date)}`);
}

/* place search (trip places, saved places, OpenStreetMap) */
function attachSearch(input, onPick) {
  const box = document.createElement('div'); box.className = 'results'; box.hidden = true; input.parentElement.appendChild(box);
  let items = [], hl = -1, timer, seq = 0;
  const draw = () => { box.hidden = !items.length; box.innerHTML = items.map((r, i) => `<button type="button" class="result ${i === hl ? 'hl' : ''}" data-i="${i}">${ic(r.custom ? 'note' : 'pin')}<span><b>${esc(r.name)}</b><span>${esc(r.addr || '')}</span></span></button>`).join(''); };
  const local = q => { const ql = q.toLowerCase(), seen = new Set();
    return [...Object.values(TRIP.places).map(p => ({ ...p, addr: 'Already in this trip' })), ...E.places.map(p => ({ ...p, addr: 'Saved · ' + (p.addr || '') }))]
      .filter(p => p.name.toLowerCase().includes(ql) && !seen.has(p.name) && seen.add(p.name)).slice(0, 4); };
  input.addEventListener('input', () => {
    const q = input.value.trim(); clearTimeout(timer); hl = -1;
    if (q.length < 2) { items = []; return draw(); }
    items = local(q); draw();
    if (!navigator.onLine) { items.push({ name: `Add “${q}”`, addr: 'Offline: added without a map pin', custom: q }); return draw(); }
    const my = ++seq;
    timer = setTimeout(async () => {
      try {
        const near = TRIP.days.flatMap((_, di) => dayStops(di)).map(posOf).find(p => p && !p.world);
        const js = await findPlaces(q, near); if (my !== seq) return;
        items = [...local(q), ...js, { name: `Add “${q}” without a map pin`, addr: '', custom: q }];
        draw();
      } catch {}
    }, 400);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'ArrowDown') { hl = Math.min(items.length - 1, hl + 1); draw(); e.preventDefault(); }
    else if (e.key === 'ArrowUp') { hl = Math.max(0, hl - 1); draw(); e.preventDefault(); }
    else if (e.key === 'Enter') { e.preventDefault(); const it = items[hl >= 0 ? hl : 0]; const q = input.value.trim(); if (it) pick(it); else if (q) pick({ custom: q }); }
    else if (e.key === 'Escape') { items = []; draw(); }
  });
  input.addEventListener('blur', () => setTimeout(() => { items = []; draw(); }, 200));
  box.addEventListener('mousedown', e => { const b = e.target.closest('[data-i]'); if (b) { e.preventDefault(); pick(items[+b.dataset.i]); } });
  function pick(r) { input.value = ''; items = []; draw(); onPick(r.custom ? { name: r.custom } : { name: r.name, addr: /^(Already|Saved)/.test(r.addr) ? '' : r.addr, lat: r.lat, lng: r.lng, tags: r.tags }); }
}

/* ================= Map ================= */
let map = null, layer = null, markers = {};
const mapEl = document.createElement('div'); mapEl.className = 'map';
function placeMap() {
  const host = desktop() ? $('#mapcol') : $('#mapview #mapHost') || $('#routeMap');
  if (host && mapEl.parentElement !== host) { host.appendChild(mapEl); setTimeout(() => { initMap(); map?.invalidateSize?.(); }, 30); }
}
/* ================= Apple Maps (MapKit JS) =================
   Menu > Map picks Apple Maps (the default) or OpenStreetMap. Apple Maps needs a token from the server
   (/api/mapkit-token, signed with a MapKit key); until the server has one, or if MapKit can't load, OpenStreetMap is
   used and the menu says why. */
let MK = null, MK_STATE = '', MK_WHY = '', MK_AUTH = false;
const mapPref = () => LS.get('tb:map') || 'apple';
function loadMapKit() {
  if (window.mapkit?.Map) return Promise.resolve();
  return new Promise((res, rej) => {
    window.__tbMapKit = () => res();
    const s = document.createElement('script');
    s.src = 'https://cdn.apple-mapkit.com/mk/5.x.x/mapkit.core.js'; s.crossOrigin = 'anonymous';
    s.dataset.libraries = 'map,annotations,overlays'; s.dataset.callback = '__tbMapKit';
    s.onerror = () => rej(new Error('unavailable'));
    document.head.appendChild(s);
  });
}
async function mapkitToken() {
  const r = await fetch(API + '/api/mapkit-token', { headers: { Authorization: authHeader() } });
  if (r.status === 404) throw new Error('not set up');
  if (!r.ok) throw new Error('unavailable');
  return (await r.json()).token;
}
const mkScheme = () => (document.documentElement.dataset.theme === 'dark' ? mapkit.Map.ColorSchemes.Dark : mapkit.Map.ColorSchemes.Light);
async function initAppleMap() {
  MK_STATE = 'loading';
  const fail = why => { if (MK_STATE === 'failed') return; MK_STATE = 'failed'; MK_WHY = why; try { MK?.destroy(); } catch {} MK = null; mapEl.innerHTML = ''; initLeaflet(); };
  try {
    const first = await mapkitToken();
    await loadMapKit();
    if (!initAppleMap.done) {
      initAppleMap.done = true; let used = false;
      mapkit.init({ authorizationCallback: done => { if (!used) { used = true; return done(first); } mapkitToken().then(done).catch(() => done('')); } });
      mapkit.addEventListener('configuration-change', e => { if (e.status === 'Initialized' || e.status === 'Refreshed') MK_AUTH = true; });
      mapkit.addEventListener('error', e => { console.warn('MapKit', e.status); if (!MK_AUTH) fail(e.status === 'Unauthorized' ? 'key rejected' : 'unavailable'); });
    }
    if (MK_STATE === 'failed') return;
    MK = new mapkit.Map(mapEl, { colorScheme: mkScheme(), showsCompass: mapkit.FeatureVisibility.Hidden, showsScale: mapkit.FeatureVisibility.Hidden,
      showsZoomControl: false, showsMapTypeControl: false, showsUserLocationControl: false, isRotationEnabled: false, showsPointsOfInterest: true });
    MK.addEventListener('select', e => { const d = e.annotation?.data; if (e.annotation) MK.selectedAnnotation = null; d?.onClick?.(); });
    MK_STATE = 'ready';
    renderMap(); mapDay >= 0 ? fitDay(mapDay) : fitAll();
  } catch (e) { fail(e.message); }
}
/* MapKit places an annotation by its element's bottom centre, so each pin is a 0 × 0 anchor with the pin centred on it. */
function mkPin(lat, lng, html, onClick, title) {
  const wrap = document.createElement('div'); wrap.style.cssText = 'position:relative;width:0;height:0;overflow:visible';
  wrap.innerHTML = `<div style="position:absolute;left:0;top:0;transform:translate(-50%,-50%)">${html}</div>`;
  const a = new mapkit.Annotation(new mapkit.Coordinate(lat, lng), () => wrap, { calloutEnabled: false, enabled: !!onClick, data: { onClick }, title: title || '',
    displayPriority: mapkit.Annotation.DisplayPriority.Required, collisionMode: mapkit.Annotation.CollisionMode.None });
  a.el = wrap; return a;
}
function mkRender() {
  MK.colorScheme = mkScheme();
  MK.removeOverlays(MK.overlays); MK.removeAnnotations(MK.annotations); markers = {};
  const an = [], ov = [];
  TRIP.days.forEach((d, di) => {
    const pts = [], dim = mapDay >= 0 && mapDay !== di;
    dayStops(di).forEach(s => {
      const p = posOf(s); if (!p || s.type === 'note') return;
      const idea = s.status === 'claude'; if (idea && (!showIdeas || dim)) return;
      if (!idea && !p.world) pts.push(new mapkit.Coordinate(p.lat, p.lng));
      const label = idea ? ic('sparkle', 'xs') : isLodgePill(s) ? '' : s._n, z = idea ? 24 : 28;
      const cls = `${idea ? 'idea' : ''}${dim ? ' dim' : ''}${selKey === di + '|' + s.key ? ' sel' : ''}`;
      const a = mkPin(p.lat, p.lng, `<div class="pin ${cls}" style="width:${z}px;height:${z}px;${!idea && d.color ? 'background:' + d.color : ''}">${label}</div>`, () => stopSheet(di, s.key), s.title);
      an.push(a); markers[di + '|' + s.key] = { getLatLng: () => [p.lat, p.lng], el: a.el };
    });
    for (const L of dayPaths(di)) ov.push(new mapkit.PolylineOverlay(L.pts.map(([a, b]) => new mapkit.Coordinate(a, b)), { enabled: false, style: new mapkit.Style({ strokeColor: d.color, lineWidth: L.kind === 'fly' ? 2.5 : dim ? 2 : 4, strokeOpacity: dim ? .2 : .85, lineJoin: 'round', lineCap: 'round', ...(L.kind === 'fly' ? { lineDash: [8, 6] } : L.kind === 'walk' ? { lineDash: [2, 6] } : {}) }) }));
  });
  E.places.forEach(p => { if (p.lat == null) return; an.push(mkPin(p.lat, p.lng, '<div class="pin saved" style="width:28px;height:28px">★</div>', () => placeSheet(p.id), p.name)); });
  MK.addOverlays(ov); MK.addAnnotations(an);
}
/* A zoom level (as Leaflet counts them) to the span MapKit wants, for this map's size. */
function mkView(lat, lng, zoom) {
  const w = mapEl.clientWidth || 400, h = mapEl.clientHeight || 400, lon = 360 / 2 ** zoom * (w / 256), la = lon * h / w * Math.cos(lat * Math.PI / 180);
  MK.setRegionAnimated(new mapkit.CoordinateRegion(new mapkit.Coordinate(lat, lng), new mapkit.CoordinateSpan(Math.max(.002, la), Math.max(.002, lon))), true);
}
function mkFit(pts) {
  if (!pts.length) return mkView(20, 0, 2);
  if (pts.length === 1) return mkView(pts[0][0], pts[0][1], 12);
  const la = pts.map(p => p[0]), lo = pts.map(p => p[1]), n = Math.max(...la), s = Math.min(...la), e = Math.max(...lo), w = Math.min(...lo);
  MK.padding = new mapkit.Padding(50, 50, 50, 50);
  MK.setRegionAnimated(new mapkit.CoordinateRegion(new mapkit.Coordinate((n + s) / 2, (e + w) / 2), new mapkit.CoordinateSpan(Math.max(.01, (n - s) * 1.1), Math.max(.01, (e - w) * 1.1))), true);
}
function setMapView(ll, zoom) { if (MK) return mkView(ll[0], ll[1], zoom); map?.setView(ll, zoom); }
function switchMap() {
  try { MK?.destroy(); } catch {} MK = null; try { map?.remove(); } catch {} map = null; layer = null;
  MK_STATE = ''; MK_WHY = ''; mapEl.innerHTML = ''; initMap();
}
async function mapSheet() {
  const cur = mapPref(), mark = v => v === cur ? ' ✓' : '';
  const note = cur === 'apple' && MK_STATE === 'failed' ? `Showing OpenStreetMap: Apple Maps is ${MK_WHY === 'not set up' ? 'not set up on the server yet' : MK_WHY === 'key rejected' ? 'set up, but Apple rejected its key' : 'unavailable right now'}` : '';
  const a = await actionSheet('Map', [{ label: 'Apple Maps' + mark('apple'), value: 'apple', sub: note }, { label: 'OpenStreetMap' + mark('osm'), value: 'osm' }]);
  if (!a || a === cur) return; LS.set('tb:map', a); switchMap();
}

function initMap() {
  if (map || MK || MK_STATE === 'loading') return;
  if (mapPref() === 'apple') return initAppleMap();
  initLeaflet();
}
function initLeaflet() {
  if (map) return;
  if (typeof L === 'undefined') { mapEl.innerHTML = '<p class="muted" style="padding:20px">The map needs one online visit first.</p>'; return; }
  map = L.map(mapEl, { zoomControl: false, worldCopyJump: true });
  const Cached = L.TileLayer.extend({ createTile(coords, done) {
    const img = document.createElement('img'); img.alt = ''; const url = this.getTileUrl(coords);
    (async () => { try { const c = await caches.open('tb-tiles'); let r = await c.match(url);
        if (!r) { r = await fetch(url, { referrerPolicy: 'strict-origin-when-cross-origin' }); if (r.ok) c.put(url, r.clone()); }
        img.src = URL.createObjectURL(await r.blob()); img.onload = () => { URL.revokeObjectURL(img.src); done(null, img); }; }
      catch { img.onload = () => done(null, img); img.onerror = e => done(e, img); img.src = url; } })();
    return img; } });
  new Cached('https://tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>' }).addTo(map);
  layer = L.layerGroup().addTo(map);
  renderMap(); mapDay >= 0 ? fitDay(mapDay) : fitAll();
}
const pinIcon = (cls, color, label) => { const z = /idea/.test(cls) ? 24 : 28; return L.divIcon({ className: '', html: `<div class="pin ${cls}" style="${color ? 'background:' + color : ''}">${label}</div>`, iconSize: [z, z], iconAnchor: [z / 2, z / 2], popupAnchor: [0, -z / 2] }); };
function renderMap() {
  if (MK) return mkRender();
  if (!map) return; layer.clearLayers(); markers = {};
  TRIP.days.forEach((d, di) => {
    const pts = [], dim = mapDay >= 0 && mapDay !== di;
    dayStops(di).forEach(s => {
      const p = posOf(s); if (!p || s.type === 'note') return;
      const idea = s.status === 'claude'; if (idea && (!showIdeas || dim)) return;
      if (!idea && !p.world) pts.push([p.lat, p.lng]);
      if (isLodgePill(s) && !s._n) { /* hotels show once, as a bed pin */ }
      const label = idea ? ic('sparkle', 'xs') : isLodgePill(s) ? '' : s._n;
      const m = L.marker([p.lat, p.lng], { icon: pinIcon(`${idea ? 'idea' : ''}${dim ? ' dim' : ''}${selKey === di + '|' + s.key ? ' sel' : ''}`, idea ? '' : d.color, label), zIndexOffset: dim ? -500 : 0, title: s.title });
      m.on('click', () => stopSheet(di, s.key)); m.addTo(layer); markers[di + '|' + s.key] = m;
    });
    for (const P of dayPaths(di)) L.polyline(P.pts, { color: d.color, weight: P.kind === 'fly' ? 2.5 : dim ? 2 : 4, opacity: dim ? .2 : .85, ...(P.kind === 'fly' ? { dashArray: '8 6' } : P.kind === 'walk' ? { dashArray: '2 6' } : {}) }).addTo(layer);
  });
  E.places.forEach(p => { if (p.lat == null) return; const m = L.marker([p.lat, p.lng], { icon: pinIcon('saved', '', '★'), title: p.name }); m.on('click', () => placeSheet(p.id)); m.addTo(layer); });
}
function fitPts(pts) { if (MK) return mkFit(pts); if (!map) return; if (!pts.length) return map.setView([20, 0], 2); pts.length === 1 ? map.setView(pts[0], 12) : map.fitBounds(pts, { padding: [50, 50], maxZoom: 13 }); }
function fitAll() { fitPts([...Object.values(TRIP.places).filter(p => !p.world), ...E.places, ...Object.values(E.stops).flat()].filter(p => p.lat != null).map(p => [p.lat, p.lng])); }
function fitDay(di) { setTimeout(() => fitPts(dayStops(di).map(posOf).filter(p => p && !p.world).map(p => [p.lat, p.lng])), 60); }
function focusMarker(di, key) { const m = markers[di + '|' + key]; if (m && MK && desktop()) return setMapView(m.getLatLng(), 13); if (m && map && desktop()) map.setView(m.getLatLng(), Math.max(map.getZoom(), 13)); }
function openMap(di = mapDay) {
  if (desktop()) { mapDay = di; renderMap(); return di >= 0 ? fitDay(di) : fitAll(); }
  mapDay = di;
  const ov = document.createElement('div'); ov.className = 'mapview'; ov.id = 'mapview';
  const cards = () => mapDay < 0 ? '' : dayStops(mapDay).filter(s => posOf(s) && s.status !== 'claude').map(s => { const ph = PRIVATE ? null : ctxPhoto(mapDay, s);
    return `<button class="map-card" data-mapstop="${mapDay}|${esc(s.key)}"><span class="ph">${ph ? photoSlot(ph.name, ph.near, 'ph-img') : ''}</span><span><b>${s._n ? s._n + '. ' : ''}${esc(s.title)}</b><span>${esc(s.time || '')}</span></span></button>`; }).join('');
  const sheet = () => `<div class="sheet-grab"></div><div class="chips-row"><button class="chip" data-mday="-1" aria-pressed="${mapDay < 0}">All days</button>${TRIP.days.map((d, j) => `<button class="chip" data-mday="${j}" aria-pressed="${mapDay === j}"><span class="dot" style="background:${d.color}"></span>${dayName(d.date)}</button>`).join('')}</div><div class="map-cards">${cards()}</div>`;
  ov.innerHTML = `<div id="mapHost" style="position:absolute;inset:0"></div>
    <button class="map-btn" data-mapclose style="left:16px;top:calc(14px + var(--safe-t))" aria-label="Close map">${ic('chev-l')}</button>
    <button class="map-btn" data-mapai style="right:16px;top:calc(14px + var(--safe-t))" aria-label="Ask TripBook assistant">${ic('sparkle')}</button>
    <button class="map-btn" data-mapfit style="right:16px;top:calc(78px + var(--safe-t))" aria-label="Show everything">${ic('layers')}</button>
    <button class="map-btn" data-locate style="right:16px;bottom:calc(196px + var(--safe-b))" aria-label="Show my location">${ic('locate')}</button>
    <div class="map-sheet">${sheet()}</div>`;
  document.body.appendChild(ov);
  const centerChip = () => ov.querySelector('.chips-row [aria-pressed="true"]')?.scrollIntoView({ inline: 'center', block: 'nearest' });
  centerChip(); hydratePhotos(ov); placeMap(); setTimeout(() => { map?.invalidateSize?.(); di >= 0 ? fitDay(di) : fitAll(); renderMap(); }, 80);
  ov.addEventListener('click', e => {
    if (e.target.closest('[data-mapclose]')) { ov.remove(); return placeMap(); }
    if (e.target.closest('[data-mapai]')) { ov.remove(); return show('explore'); }
    if (e.target.closest('[data-mapfit]')) { mapDay = -1; renderMap(); fitAll(); ov.querySelector('.map-sheet').innerHTML = sheet(); centerChip(); return; }
    if (e.target.closest('[data-locate]')) { navigator.geolocation?.getCurrentPosition(pos => { const ll = [pos.coords.latitude, pos.coords.longitude]; if (MK) MK.addAnnotation(mkPin(ll[0], ll[1], '<div style="width:18px;height:18px;border-radius:50%;background:#1c7ed6;border:3px solid #fff;box-shadow:0 1px 4px #0004"></div>')); else L.circleMarker(ll, { radius: 8, color: '#fff', weight: 3, fillColor: '#1c7ed6', fillOpacity: 1 }).addTo(layer); setMapView(ll, 14); }, () => toast('Location is off for TripBook')); return; }
    const md2 = e.target.closest('[data-mday]'); if (md2) { mapDay = +md2.dataset.mday; renderMap(); mapDay < 0 ? fitAll() : fitDay(mapDay); ov.querySelector('.map-sheet').innerHTML = sheet(); centerChip(); hydratePhotos(ov); return; }
    const ms = e.target.closest('[data-mapstop]'); if (ms) { const [d2, k] = ms.dataset.mapstop.split('|'); const m = markers[d2 + '|' + k]; if (m) setMapView(m.getLatLng(), 14); stopSheet(+d2, k); }
  });
}

/* ================= Bookings ================= */
/* A booking's photo (not flights'): the one its itinerary stop shows, keyed the same way (photoName, its pin). */
function resPhoto(r) {
  if (PRIVATE || r.kind === 'flight') return '';
  const name = photoName({ title: r.title, place: r.place }), near = r.lat != null ? { lat: r.lat, lng: r.lng } : null, k = photoKey(name, near), ph = PHOTOS[k];
  return `${ph ? `<img class="sheet-ph" src="${esc(bigger(ph.src, 960))}" alt="">` : ph === undefined ? photoSlot(name, near, 'sheet-ph') : ''}${photoTools(k, name, `res:${r.id}`)}`;
}
function resSheet(id) {
  const r = allReservations().find(x => x.id === id); if (!r) return;
  const p = TRIP.places[r.place] || (r.lat != null ? { lat: r.lat, lng: r.lng } : null);
  const files = (FILES || []).filter(f => f.res === r.id), docs = TRIP.docs.filter(d => d.res === r.id);
  const kv = (k, v) => v ? `<div class="kv"><span>${k}</span><span>${v}</span></div>` : '';
  const body = `<div style="display:flex;gap:14px;align-items:center;margin:0 2px 16px"><span class="res-card"><span class="badge ${r.kind}" style="width:52px;height:52px">${ic(RES_KINDS[r.kind]?.[1] || 'ticket', 'lg')}</span></span><h2 class="h-l">${esc(r.title)}</h2></div>
    ${resPhoto(r)}
    ${r.flag ? `<p style="margin:0 2px 14px;color:var(--amber);font-weight:700">${esc(r.flag)}</p>` : ''}
    <div class="card" style="padding:4px 16px;margin-bottom:14px">
      ${!PRIVATE && r.conf ? `<div class="kv"><span>Confirmation</span><span class="kv-row"><span class="conf" style="font-size:20px">${esc(r.conf)}</span><button class="btn sm" data-copy="${esc(r.conf)}">${ic('copy', 'sm')}Copy</button></span></div>` : ''}
      ${kv('When', esc(r.when || ''))}${kv('Check-in', esc(r.checkin || ''))}${kv('Check-out', esc(r.checkout || ''))}
      ${r.address ? `<div class="kv"><span>Address</span><a data-href="${mapUrl(p, r.title + ', ' + r.address)}">${esc(r.address)}</a></div>` : ''}
      ${!PRIVATE && r.phone ? `<div class="kv"><span>Phone${r.phoneNote ? ' · ' + esc(r.phoneNote) : ''}</span><a data-href="tel:${tel(r.phone)}">${esc(r.phone)}</a></div>` : ''}
      ${!PRIVATE ? kv('Also', esc(r.extra || '')) : ''}${kv('Booked with', esc(r.provider || ''))}${kv('Details', esc(r.details || ''))}${kv('Cancellation', esc(r.cancel || ''))}
      ${!PRIVATE && (r.cost || r.status) ? `<div class="kv"><span>Cost</span><span class="kv-row"><span>${esc(r.cost || '—')}</span>${resStatus(r)}</span></div>` : ''}</div>
    ${!PRIVATE ? `<h3 class="h-s" style="margin:6px 2px 8px">Tickets and files</h3><div class="menu-list" style="margin-bottom:14px">
      ${docs.map(d => `<button class="menu-item" data-doc="${d.id}">${ic('ticket')}${esc(d.title)}</button>`).join('')}${files.map(f => fileItem(f)).join('')}
      ${CAN_EDIT ? `<button class="menu-item edit-only" data-attach="${r.id}" style="color:var(--blue)">${ic('clip')}Attach a file</button>` : docs.length || files.length ? '' : '<p class="muted">None yet.</p>'}</div>` : ''}
    ${!PRIVATE && r.emails?.length ? `<h3 class="h-s" style="margin:6px 2px 2px">Emails</h3><p class="t-foot muted" style="margin:0 2px 8px">Open in ${esc(TRIP.emailOwner || 'the booker')}’s Gmail</p><div class="menu-list">${r.emails.map(m => `<button class="menu-item" data-href="${esc(m.url)}">${ic('mail')}<span>${esc(m.label)}<small>${esc(m.date)}</small></span></button>`).join('')}</div>` : ''}
    ${r.user && CAN_EDIT ? `<button class="btn danger wide edit-only" data-delres="${r.id}" style="margin-top:16px">Delete booking</button><p class="t-foot muted" style="margin:10px 2px 0">Added by ${esc(r.by || '')} · ${ago(r.at)}</p>` : ''}`;
  openSheet({ title: RES_KINDS[r.kind]?.[2] || 'Booking', body, mount: api => api.el.addEventListener('click', async e => {
    const d = e.target.closest('[data-delres]'); if (d && await confirmSheet('Delete this booking?', deleteBookingText(r), 'Delete booking', { danger: true })) { deleteBooking(r); api.close(); refreshAll(); }
  }) });
}
/* What a booking brought with it: its budget line and its itinerary entries. Budget lines from before they were linked
   (no `res`) are matched by being added with the booking, in the same moment, under its name. As core bookingParts. */
function bookingParts(r) {
  const mine = x => x.res === r.id || (!x.res && x.at === r.at && x.by === r.by && x.item === r.title);
  return { expenses: E.expenses.filter(mine), stops: Object.entries(E.stops).flatMap(([date, list]) => (list || []).filter(s => s.res === r.id).map(s => [date, s])) };
}
function deleteBookingText(r) {
  const { expenses, stops } = bookingParts(r);
  const also = [expenses.length && 'its budget line', stops.length && (stops.length === 1 ? 'its itinerary entry' : 'its itinerary entries')].filter(Boolean);
  return `It is deleted for everyone on the trip${also.length ? `, with ${also.join(' and ')}` : ''}.`;
}
/* Delete a booking with its budget line and itinerary entries, so deleting it doesn't leave its cost in the budget. */
function deleteBooking(r) {
  const { expenses, stops } = bookingParts(r), gone = new Set([r.id, ...expenses.map(x => x.id), ...stops.map(([, s]) => s.id)]);
  E.reservations = E.reservations.filter(x => x.id !== r.id);
  E.expenses = E.expenses.filter(x => !gone.has(x.id));
  for (const [date] of stops) E.stops[date] = E.stops[date].filter(s => !gone.has(s.id));
  E.deleted.push(...gone);
  logAct('deleted the booking', r.title || '');
}
/* What the booking form asks, by kind (as the iPhone app's add-res.tsx). */
const RES_TITLE = { flight: 'Add flight', lodging: 'Add stay' };
const RES_FIELDS = {
  flight: { title: 'Flight number', ph: 'UA 990', date: 'Departs', time: 'Departure time', until: 'Arrives (optional)', untilTime: 'Arrival time' },
  lodging: { title: 'Name', ph: 'Hotel, lodge or rental', date: 'Check-in', time: 'Check-in time', until: 'Check-out', untilTime: 'Check-out time' },
  other: { title: 'Name', ph: 'Restaurant, tour, show or activity', date: 'Date', time: 'Time', until: 'Until (optional)', untilTime: 'Until time' },
};
/* A flight's name with its route, "UA 990 SFO → CPT", unless it already names both airports. */
const withRoute = (title, from, to) => (new RegExp(`\\b${from}\\b[^A-Z]*\\b${to}\\b`).test(title) ? title : `${title} ${from} → ${to}`.trim());
const RES_CAT = { flight: 'Flights', lodging: 'Lodging', car: 'Transport', transfer: 'Transport', food: 'Food' };
const inTrip = d => d && d >= TRIP.start && d <= TRIP.end;
/* Save a reservation and, when asked, its itinerary stops (check-in and check-out for lodging, each leg for flights)
   and its cost as an expense. Returns the reservation id. */
function createReservation(d) {
  const id = uid(), t = now(), amt = +d.amt || 0, cur = d.cur || LOCAL;
  const when = [d.date && fmtShort(d.date), d.time, d.until && '– ' + fmtShort(d.until), d.untilTime].filter(Boolean).join(' ');
  const details = [d.details, d.provider && `Booked with ${d.provider}`, d.cancel && `Cancellation: ${d.cancel}`].filter(Boolean).join('\n');
  const r = { id, kind: d.kind, title: d.title, conf: d.conf || '', when, address: d.address || '', lat: d.lat ?? null, lng: d.lng ?? null, phone: d.phone || '', details,
    cost: amt ? `${cur} ${amt.toLocaleString()}` : '', status: amt ? (d.paid ? 'paid' : 'owed') : '', by: ME, at: t, upd: t, ...(d.fv ? { fv: d.fv } : {}),
    ...(d.kind === 'flight' && d.from && d.to ? { from: d.from, to: d.to, title: withRoute(d.title, d.from, d.to) } : {}) };
  E.reservations.push(r);
  if (amt) E.expenses.push({ id: uid(), item: r.title, cat: RES_CAT[d.kind] || 'Activities', [cur === 'USD' ? 'usd' : 'zar']: amt, status: d.paid ? 'paid' : 'owed', paidBy: d.paid ? ME : '', split: PEOPLE.map(p => p.name), res: id, by: ME, at: t });
  if (d.toDay) {
    const stop = (date, x) => {
      if (!inTrip(date)) return;
      const sid = uid(); (E.stops[date] ||= []).push({ id: sid, type: d.kind === 'other' ? 'place' : d.kind, addr: r.address, lat: r.lat, lng: r.lng, note: '', res: id, by: ME, at: t, upd: t, ...x });
      if (E.order[date]) E.order[date].push(sid);
      if (x.time) placeByTime(TRIP.days.findIndex(dd => dd.date === date), sid);
    };
    const segs = (d.segments || []).filter(g => inTrip(g.date));
    if (d.kind === 'flight' && segs.length) segs.forEach(g => stop(g.date, { title: g.title || r.title, time: g.time || '', note: g.note || '', lat: null, lng: null, addr: '' }));
    else stop(d.date, { title: d.kind === 'lodging' ? `Check in · ${r.title}` : r.title, time: d.time || '' });
    if (d.kind === 'lodging' && d.until) stop(d.until, { title: `Check out · ${r.title}`, time: d.untilTime || '' });
  }
  logAct('added the reservation', r.title);
  return id;
}
async function uploadFile(file, res) {
  const r = await fetch(`${API}/api/trips/${TRIP_ID}/files?name=${encodeURIComponent(file.name)}&res=${encodeURIComponent(res)}`, { method: 'POST', headers: { Authorization: authHeader(), 'Content-Type': file.type || 'application/octet-stream' }, body: file });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Upload failed');
  return j;
}
/* Read a booking confirmation (PDF, saved email or screenshot) with the assistant and return what it found. */
async function readConfirmation(file) {
  if (!(await aiConsent())) throw new Error('Reading confirmations needs the assistant. Turn it on to continue.');
  if (file.size > 15e6) throw new Error(`${file.name} is over 15 MB`);
  const type = file.type || (/\.eml$/i.test(file.name) ? 'message/rfc822' : /\.pdf$/i.test(file.name) ? 'application/pdf' : 'application/octet-stream');
  const r = await fetch(`${API}/api/trips/${TRIP_ID}/extract?name=${encodeURIComponent(file.name)}`, { method: 'POST', headers: { Authorization: authHeader(), 'Content-Type': type }, body: file });
  const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || 'Couldn’t read that file');
  if (!j.bookings?.length) throw new Error('No booking details found in that file');
  return j.bookings;
}
function pickConfirmation() {
  return new Promise(res => { const i = document.createElement('input'); i.type = 'file'; i.accept = '.pdf,.eml,application/pdf,message/rfc822,image/*'; i.hidden = true; document.body.appendChild(i); i.onchange = () => { res(i.files[0] || null); i.parentNode && i.parentNode.removeChild(i); }; i.click(); });
}
async function importConfirmation(file) {
  file ||= await pickConfirmation(); if (!file) return;
  toast(`Reading ${file.name}…`);
  try { const found = await readConfirmation(file); addResSheet(found[0].kind || 'other', { found, file }); }
  catch (e) { toast(e.message); }
}
function addResSheet(kind = 'flight', imported = null) {
  let found = imported?.found || null, file = imported?.file || null, pick = 0;
  openSheet({ title: RES_TITLE[kind] || 'Add reservation', left: 'Cancel', right: 'Add', body: `<form id="resForm">
    <div class="import-box edit-only" id="importBox"></div>
    <label class="form-row"><span>Type</span><select class="field" name="kind">${Object.entries(RES_KINDS).map(([k, v]) => `<option value="${k}" ${k === kind ? 'selected' : ''}>${v[2]}</option>`).join('')}</select></label>
    <label class="form-row"><span data-l="title">Name</span><input class="field" name="title" required></label>
    <div class="form-grid" data-only="flight"><label class="form-row"><span>From</span><input class="field" name="from" placeholder="SFO" maxlength="3" autocapitalize="characters" autocomplete="off"></label>
      <label class="form-row"><span>To</span><input class="field" name="to" placeholder="CPT" maxlength="3" autocapitalize="characters" autocomplete="off"></label></div>
    <label class="form-row"><span>Confirmation number</span><input class="field" name="conf" autocapitalize="characters"></label>
    <div class="form-grid"><label class="form-row"><span data-l="date">Date</span><input class="field" type="date" name="date" value="${TRIP.start}"></label><label class="form-row"><span data-l="time">Time</span><input class="field" type="time" name="time"></label></div>
    <div class="form-grid"><label class="form-row"><span data-l="until">Until (optional)</span><input class="field" type="date" name="until"></label><label class="form-row"><span data-l="untilTime">Until time</span><input class="field" type="time" name="untilTime"></label></div>
    <label class="form-row" data-not="flight"><span>Address</span><span class="search">${ic('search')}<input class="field" name="address" placeholder="Search for the place" autocomplete="off"></span></label>
    <label class="form-row" data-not="flight"><span>Phone</span><input class="field" type="tel" name="phone"></label>
    <label class="form-row"><span>Notes</span><textarea class="field" name="details"></textarea></label>
    <div class="form-grid"><label class="form-row"><span>Cost</span><input class="field" name="amt" type="number" step="0.01" min="0" inputmode="decimal"></label>
      <label class="form-row"><span>Currency</span><select class="field" name="cur"><option>${LOCAL}</option>${LOCAL !== 'USD' ? '<option>USD</option>' : ''}</select></label></div>
    <label class="check"><input type="checkbox" name="paid" checked> Already paid</label>
    <label class="check"><input type="checkbox" name="toDay" checked> Add to the itinerary</label><button hidden></button></form>`,
    onRight: api => api.el.querySelector('form').requestSubmit(),
    mount: api => {
      const f = api.el.querySelector('form'), box = api.el.querySelector('#importBox'); let place = null;
      // Labels and fields for the kind chosen (flights: number, airports, departs/arrives; stays: check-in/out).
      const shape = () => {
        const k = f.kind.value, L = RES_FIELDS[k] || RES_FIELDS.other; f.dataset.kind = k;
        f.querySelectorAll('[data-l]').forEach(el => { el.textContent = L[el.dataset.l]; });
        f.title.placeholder = L.ph;
        f.querySelectorAll('[data-only]').forEach(el => { el.hidden = el.dataset.only !== k; });
        f.querySelectorAll('[data-not]').forEach(el => { el.hidden = el.dataset.not === k; });
        const t = api.el.closest('.sheet')?.querySelector('.t-head'); if (t) t.textContent = RES_TITLE[k] || 'Add reservation';
      };
      f.kind.addEventListener('change', shape); shape();
      ['from', 'to'].forEach(n => f[n].addEventListener('input', () => { f[n].value = f[n].value.toUpperCase().replace(/[^A-Z]/g, ''); }));
      attachSearch(f.address, v => { place = v; f.address.value = v.name + (v.addr ? ', ' + v.addr : ''); });
      const drawBox = (busy = '') => {
        box.innerHTML = busy ? `<div class="import-row">${ic('sparkle')}<span>${esc(busy)}</span></div>`
          : found ? `<div class="import-row">${ic('sparkle')}<span><b>Filled in from ${esc(file?.name || 'your file')}</b><small>Check the details before adding. The file is attached to the reservation.</small></span></div>
            ${found.length > 1 ? `<div class="chips-row">${found.map((b, i) => `<button type="button" class="chip" data-pickfound="${i}" aria-pressed="${i === pick}">${esc(b.title || 'Booking ' + (i + 1))}</button>`).join('')}</div>
              <button type="button" class="btn sm black" data-addall>${ic('plus', 'sm')}Add all ${found.length}</button>` : ''}`
          : fv ? fvList()
          : `<button type="button" class="import-row btn-like" data-import>${ic('clip')}<span><b>Fill in from a confirmation</b><small>Upload a PDF, a saved email (.eml) or a screenshot</small></span></button>
            <button type="button" class="import-row btn-like" data-fvimport>${ic('plane')}<span><b>Import from FlightView</b><small>Your flights in FlightView during this trip</small></span></button>`;
      };
      // Import from FlightView: the person's flights there during the trip, ticked unless already added here.
      let fv = null;
      const had = new Set(allReservations().map(r => r.fv).filter(Boolean));
      const fvLabel = x => `${x.number} ${x.from} → ${x.to}`;
      const fvList = () => !fv.length ? `<div class="import-row">${ic('plane')}<span><b>No FlightView flights during this trip</b><small>Flights you add in FlightView between ${esc(fmtShort(TRIP.start))} and ${esc(fmtShort(TRIP.end))} show up here.</small></span></div>`
        : `<div class="fv-list">${fv.map((x, i) => `<label class="fv-row"><input type="checkbox" data-fvpick="${i}" ${had.has(x.id) ? '' : 'checked'}>
            <span><b>${esc(fvLabel(x))}</b><small>${esc([fmtShort(x.date), x.time, x.airline, x.seat && 'Seat ' + x.seat].filter(Boolean).join(' · '))}${had.has(x.id) ? ' · already added' : ''}</small></span></label>`).join('')}</div>
          <button type="button" class="btn sm black" data-fvadd>${ic('plus', 'sm')}Add selected flights</button>`;
      const fill = b => {
        f.kind.value = RES_KINDS[b.kind] ? b.kind : 'other'; f.title.value = b.title || ''; f.conf.value = b.conf || ''; shape();
        f.date.value = b.date || ''; f.time.value = b.time || ''; f.until.value = b.endDate || ''; f.untilTime.value = b.endTime || '';
        f.address.value = b.address || ''; place = null; f.phone.value = b.phone || '';
        f.details.value = [b.details, b.provider && `Booked with ${b.provider}`, b.cancel && `Cancellation: ${b.cancel}`].filter(Boolean).join('\n');
        f.amt.value = b.amount || ''; if (b.currency && [...f.cur.options].some(o => o.value === b.currency)) f.cur.value = b.currency;
        f.paid.checked = b.paid !== false;
      };
      const geocode = async b => { const x = await findOne(b.address); return x ? { lat: x.lat, lng: x.lng } : {}; };
      const fromFound = async b => ({ kind: RES_KINDS[b.kind] ? b.kind : 'other', title: b.title || 'Booking', conf: b.conf, date: b.date, time: b.time, until: b.endDate, untilTime: b.endTime, address: b.address, phone: b.phone,
        details: b.details, provider: b.provider, cancel: b.cancel, amt: b.amount, cur: b.currency === 'USD' ? 'USD' : LOCAL === b.currency ? LOCAL : '', paid: b.paid !== false, toDay: true, segments: b.segments, ...(await geocode(b)) });
      drawBox(); if (found) fill(found[0]);
      box.addEventListener('click', async e => {
        if (e.target.closest('[data-fvimport]')) {
          drawBox('Getting your FlightView flights…');
          try {
            const r = await fetch(`${API}/api/trips/${TRIP_ID}/flightview`, { headers: { Authorization: authHeader() } });
            const j = await r.json().catch(() => ({})); if (!r.ok) throw new Error(j.error || "Couldn't reach FlightView");
            fv = j.flights || [];
          } catch (err) { toast(err.message); fv = null; }
          drawBox(); return;
        }
        if (e.target.closest('[data-fvadd]')) {
          const picked = [...box.querySelectorAll('[data-fvpick]:checked')].map(c => fv[+c.dataset.fvpick]);
          if (!picked.length) return toast('Choose at least one flight');
          for (const x of picked) {
            const title = fvLabel(x);
            createReservation({ kind: 'flight', title, conf: x.conf, date: x.date, time: x.time, until: x.arrDate !== x.date ? x.arrDate : '', untilTime: x.arrTime,
              details: [x.airline, x.seat && `Seat ${x.seat}`, x.cabin && x.cabin[0].toUpperCase() + x.cabin.slice(1), x.terminal && `Terminal ${x.terminal}`, x.aircraft].filter(Boolean).join(' · '),
              toDay: true, segments: [{ date: x.date, time: x.time, title }], fv: x.id });
          }
          api.close(); refreshAll(); toast(`Added ${picked.length} ${picked.length === 1 ? 'flight' : 'flights'} from FlightView`); return;
        }
        if (e.target.closest('[data-import]')) {
          const fl = await pickConfirmation(); if (!fl) return; drawBox(`Reading ${fl.name}…`);
          try { found = await readConfirmation(fl); file = fl; pick = 0; fill(found[0]); } catch (err) { toast(err.message); found = null; }
          drawBox(); return;
        }
        const pf = e.target.closest('[data-pickfound]'); if (pf) { pick = +pf.dataset.pickfound; fill(found[pick]); drawBox(); return; }
        if (e.target.closest('[data-addall]')) {
          drawBox('Adding…'); const ids = [];
          for (const b of found) ids.push(createReservation(await fromFound(b)));
          if (file) try { await uploadFile(file, ids[0]); } catch (err) { toast(err.message); }
          api.close(); await loadFiles(); refreshAll(); toast(`Added ${found.length} reservations`);
        }
      });
      f.onsubmit = async e => {
        e.preventDefault(); const F = new FormData(f), b = found?.[pick];
        if (F.get('kind') === 'flight' && (F.get('from') || F.get('to')) && !(/^[A-Z]{3}$/.test(F.get('from')) && /^[A-Z]{3}$/.test(F.get('to')))) return toast('Enter both airports as three-letter codes, like SFO and CPT');
        const id = createReservation({ kind: F.get('kind'), title: F.get('title').trim(), from: F.get('from'), to: F.get('to'), conf: F.get('conf').trim(), date: F.get('date'), time: F.get('time'), until: F.get('until'), untilTime: F.get('untilTime'),
          address: F.get('address').trim(), lat: place?.lat ?? null, lng: place?.lng ?? null, phone: F.get('phone').trim(), details: F.get('details').trim(),
          amt: F.get('amt'), cur: F.get('cur'), paid: !!F.get('paid'), toDay: !!F.get('toDay'), segments: b && b.kind === F.get('kind') ? b.segments : null,
          ...(place || !b ? {} : await geocode({ address: F.get('address').trim() })) });
        api.close(); refreshAll(); toast('Reservation added');
        if (file) { try { await uploadFile(file, id); await loadFiles(); refreshAll(); } catch (err) { toast(err.message); } }
      };
    } });
}

/* ================= Files ================= */
const notPhoto = f => !/^photo:/.test(f.res || '');
let FILES = LSJ.get(`tb:c:files:${TRIP_ID}`, []).filter(notPhoto);
async function loadFiles() { if (PRIVATE) return; try { FILES = (await apiFetch(`/api/trips/${TRIP_ID}/files`)).files.filter(notPhoto); LSJ.set(`tb:c:files:${TRIP_ID}`, FILES); if (['files', 'overview'].includes(view)) refreshAll(); } catch {} }
const fmtSize = n => n > 1e6 ? (n / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(n / 1e3)) + ' KB';
const fileItem = f => `<button class="menu-item" data-file="${f.id}">${ic('clip')}<span style="flex:1;min-width:0">${esc(f.name)}<small>${fmtSize(f.size)} · ${esc(f.by || '')} · ${ago(f.created)}</small></span>${CAN_EDIT ? `<span class="icon-btn edit-only" role="button" data-delfile="${f.id}" aria-label="Delete ${esc(f.name)}" style="color:var(--ink-3)">${ic('trash', 'sm')}</span>` : ''}</button>`;
function filesHTML() {
  return `<div class="menu-list">${TRIP.docs.map(d => `<button class="menu-item" data-doc="${d.id}">${ic('ticket')}${esc(d.title)}</button>`).join('')}${FILES.map(fileItem).join('')}
    ${CAN_EDIT ? `<button class="menu-item edit-only" data-attach="" style="color:var(--blue)">${ic('plus')}Add a file<small style="display:none"></small></button>` : ''}</div>
    <p class="t-foot muted" style="margin:10px 4px 0">Boarding passes, vouchers and screenshots are shared with your tripmates and kept for offline use.</p>`;
}
let attachTarget = '';
function pickFile(res) { attachTarget = res; $('#filePick').value = ''; $('#filePick').click(); }
$('#filePick').onchange = async e => {
  for (const f of e.target.files) {
    if (f.size > 20e6) { toast(`${f.name} is over 20 MB`); continue; }
    toast(`Uploading ${f.name}…`);
    try { const r = await fetch(`${API}/api/trips/${TRIP_ID}/files?name=${encodeURIComponent(f.name)}&res=${encodeURIComponent(attachTarget)}`, { method: 'POST', headers: { Authorization: authHeader(), 'Content-Type': f.type || 'application/octet-stream' }, body: f });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || 'Upload failed'); logAct('attached', f.name); toast(`${f.name} attached`); }
    catch (err) { toast(err.message); }
  }
  $$('.sheet-bg').forEach(s => s.remove()); await loadFiles(); refreshAll();
};
/* Files come from tripmates, so only types a browser shows without running anything (the same list as the server's
   safeType in server/api.js) open in a tab; anything else, such as HTML or SVG, is saved as a download. A blob: URL
   belongs to this site, so opening an HTML file here would let it read your session. */
const INLINE_TYPES = ['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/heic', 'image/heif', 'text/plain'];
async function openBlob(blob, name, type) {
  const t = String(type || blob.type || '').split(';')[0].trim().toLowerCase(), safe = INLINE_TYPES.includes(t) ? t : 'application/octet-stream';
  if (NATIVE) { postNative({ type: 'open', name, mime: safe, b64: b64(await blob.arrayBuffer()) }); return; }
  const url = URL.createObjectURL(new Blob([blob], { type: safe }));
  if (safe === 'application/octet-stream') { const a = document.createElement('a'); a.href = url; a.download = name || 'file'; document.body.append(a); a.click(); a.remove(); }
  else window.open(url, '_blank') || (location.href = url);
  setTimeout(() => URL.revokeObjectURL(url), 120000);
}
async function cachedBytes(url) {
  let c = null; try { c = await caches.open('tb-docs'); const hit = await c.match(url); if (hit) return hit.blob(); } catch {}
  const r = await fetch(url.startsWith('/') ? API + url : url, { headers: { Authorization: authHeader() } }); if (!r.ok) throw new Error('fetch'); if (c) try { await c.put(url, r.clone()); } catch {}
  return r.blob();
}
async function openFileId(id) { const f = FILES.find(x => x.id === id); if (!f) return; try { openBlob(await cachedBytes(`/api/trips/${TRIP_ID}/files/${id}`), f.name, f.type); } catch { toast(navigator.onLine ? 'Couldn’t open that file' : 'Open this file once online to keep it offline'); } }
async function openDoc(id) { const d = TRIP.docs.find(x => x.id === id); try { openBlob(new Blob([await cachedBytes(`/api/trips/${TRIP_ID}/docs/${id}`)], { type: 'application/pdf' }), (d?.title || id).replace(/[^\w .()-]+/g, '') + '.pdf', 'application/pdf'); } catch { toast(navigator.onLine ? 'Couldn’t open that ticket' : 'Open this ticket once online to keep it offline'); } }
const vFiles = () => `<section class="band"><h1 class="h-l" style="margin-bottom:16px">Files</h1>${filesHTML()}</section>`;

/* ================= Budget ($) ================= */
const CATS = { Flights: ['plane', '#1c7ed6'], Lodging: ['bed', '#6741d9'], Activities: ['ticket', '#f2543d'], Transport: ['car', '#2b8a3e'], Food: ['food', '#e8590c'], Other: ['more', '#868e96'] };
const userExp = () => E.expenses.filter(x => !E.deleted.includes(x.id));
const allItems = () => [...TRIP.budget, ...userExp().map(x => ({ ...x, user: true }))];
function budgetCalc() {
  const items = allItems(), sum = (a, f) => a.reduce((t, b) => t + f(b), 0);
  const paid = items.filter(b => b.status === 'paid'), owed = items.filter(b => b.status === 'owed');
  const cats = Object.keys(CATS).map(c => [c, sum(items.filter(b => b.cat === c), usdOf)]).filter(([, v]) => v > 0);
  const total = sum(items, usdOf), pts = {}; items.filter(b => b.points).forEach(b => pts[b.unit] = (pts[b.unit] || 0) + b.points);
  const bal = {}; PEOPLE.forEach(p => bal[p.name] = 0);
  items.filter(b => b.paidBy && b.split?.length).forEach(b => { const v = usdOf(b); bal[b.paidBy] = (bal[b.paidBy] || 0) + v; b.split.forEach(n => bal[n] = (bal[n] || 0) - v / b.split.length); });
  const settle = [], cred = Object.entries(bal).filter(([, v]) => v > .005), debt = Object.entries(bal).filter(([, v]) => v < -.005).map(([n, v]) => [n, -v]);
  cred.sort((a, b) => b[1] - a[1]); debt.sort((a, b) => b[1] - a[1]);
  while (cred.length && debt.length) { const amt = Math.min(cred[0][1], debt[0][1]); settle.push([debt[0][0], cred[0][0], amt]); cred[0][1] -= amt; debt[0][1] -= amt; if (cred[0][1] < .005) cred.shift(); if (debt[0][1] < .005) debt.shift(); }
  return { total, paid: sum(paid, usdOf), owed: sum(owed, usdOf), cats, pts, redeemed: sum(items, b => b.valueZar || 0), bal, settle, splitCount: items.filter(b => b.paidBy && b.split?.length).length };
}
function vBudget() {
  const B = budgetCalc(), limit = +E.meta.budget || 0, max = Math.max(...B.cats.map(c => c[1]), 1), n = PEOPLE.length || 1;
  return `<section class="band panel"><div class="budget-head"><span class="muted" style="font-weight:700">Budget</span>
      <span class="big">${fUSD(B.total)}</span>
      <span class="muted num">${LOCAL !== 'USD' ? fLOC(B.total * rate) + ' · ' : ''}${fUSD(B.total / n)} per person</span></div>
      ${limit ? `<div class="meter${B.total > limit ? ' over' : ''}"><span style="width:${Math.min(100, B.total / limit * 100)}%"></span></div><p class="t-sub" style="margin:0;font-weight:700">${B.total <= limit ? `${fUSD(limit - B.total)} left of your ${fUSD(limit)} budget` : `<span class="status bad">${fUSD(B.total - limit)} over</span> your ${fUSD(limit)} budget`}</p>`
        : `<div class="meter"><span style="width:${B.total ? B.paid / B.total * 100 : 0}%"></span></div><p class="t-sub muted num" style="margin:0">Paid ${fUSD(B.paid)} · still owed ${fUSD(B.owed)}</p>`}
      <div style="display:flex;gap:10px;margin-top:18px;flex-wrap:wrap">${CAN_EDIT ? `<button class="btn black edit-only" data-addexp>${ic('plus')}Add expense</button><button class="btn edit-only" data-setbudget>${limit ? 'Edit budget' : 'Set budget'}</button>` : ''}
        ${LOCAL !== 'USD' ? `<button class="btn" data-rate>${rate} ${LOCAL} = $1</button>` : CAN_EDIT ? `<button class="btn edit-only" data-local>Add local currency</button>` : ''}</div></section>
    <section class="band panel"><h2 class="h-l" style="margin-bottom:6px">Group balances</h2>
      <p class="t-sub muted" style="margin:0 0 8px">${B.splitCount ? `From ${B.splitCount} shared expense${B.splitCount === 1 ? '' : 's'}.` : 'Add an expense with who paid and who it’s split between to see who owes whom.'}</p>
      ${PEOPLE.map(p => { const v = B.bal[p.name] || 0; return `<div class="settle">${avatar(p)}<span style="flex:1">${esc(p.name)}${p.id === ME_ID ? ' (you)' : ''}</span><span class="money">${Math.abs(v) < .005 ? '<span class="muted">Settled up</span>' : v > 0 ? `<span class="status ok">gets back</span> ${fUSD(v)}` : `<span class="status due">owes</span> ${fUSD(-v)}`}</span></div>`; }).join('')}
      ${B.settle.length ? `<h3 class="h-s" style="margin:14px 0 4px">Settle up</h3>${B.settle.map(([from, to, amt]) => `<div class="settle">${avatar(personByName(from))}${ic('chev-r', 'sm')}${avatar(personByName(to))}<span style="flex:1">${esc(from)} pays ${esc(to)}</span><span class="money">${fUSD(amt)}</span></div>`).join('')}` : ''}</section>
    ${B.cats.length ? `<section class="band panel"><h2 class="h-l" style="margin-bottom:8px">By category</h2>${B.cats.sort((a, b) => b[1] - a[1]).map(([c, v]) => `<div class="cat"><span class="cbdg" style="background:${CATS[c][1]};color:#fff">${ic(CATS[c][0])}</span><span class="grow"><span style="display:flex;justify-content:space-between;font-weight:700"><span>${c}</span><span class="money">${fUSD(v)}</span></span><span class="bar"><span style="width:${v / max * 100}%;background:${CATS[c][1]}"></span></span></span></div>`).join('')}</section>` : ''}
    <section class="band panel"><h2 class="h-l" style="margin-bottom:8px">Expenses</h2>
      ${allItems().map(b => { const cash = b.usd || b.zar ? usdOf(b) : null, cc = CATS[b.cat] || CATS.Other;
        const st = b.status === 'owed' ? '<span class="status due">Owed</span>' : b.status === 'tbd' ? '<span class="status na">Not priced</span>' : b.points && !cash ? '<span class="status ok">Points</span>' : '';
        return (b.user ? h => swipe('exp|' + b.id, h) : h => h)(`<button class="exp" ${b.user && CAN_EDIT ? `data-exp="${b.id}"` : 'disabled style="cursor:default"'}><span class="cbdg" style="width:40px;height:40px;border-radius:20px;display:grid;place-items:center;background:${cc[1]};color:#fff">${ic(cc[0], 'sm')}</span>
          <span class="grow"><span class="t">${esc(b.item)}</span><span class="s" style="display:block">${b.cat}${b.paidBy ? ` · paid by ${esc(b.paidBy)}` : ''}${b.split?.length && b.split.length < PEOPLE.length ? ` · split with ${b.split.map(esc).join(', ')}` : ''}${b.points ? ` · ${b.points.toLocaleString()} ${esc(b.unit)}` : ''}${b.note ? ' · ' + esc(b.note) : ''}</span></span>
          <span class="money"><span style="display:block">${cash == null ? '—' : fUSD(cash)}</span>${st}</span></button>`); }).join('') || '<p class="muted">No expenses yet.</p>'}</section>
    ${Object.keys(B.pts).length ? `<section class="band panel"><h2 class="h-l" style="margin-bottom:8px">Points used</h2>${Object.entries(B.pts).map(([u, v]) => `<div class="settle"><span style="flex:1">${esc(u)}</span><span class="money">${v.toLocaleString()}</span></div>`).join('')}
      ${B.redeemed ? `<p class="t-sub muted" style="margin:8px 0 0">Points stays worth ${fLOC(B.redeemed)} in cash aren’t counted in the total.</p>` : ''}</section>` : ''}
    ${TRIP.unbudgeted.length ? `<section class="band panel"><h2 class="h-s" style="margin-bottom:10px">Not budgeted yet</h2><div class="tags">${TRIP.unbudgeted.map(u => `<span class="tag">${esc(u)}</span>`).join('')}</div></section>` : ''}`;
}
function expenseSheet(id) {
  const x = id ? E.expenses.find(e => e.id === id) : null;
  const amt = x ? (x.usd || x.zar) : '', cur = x?.usd ? 'USD' : LOCAL;
  openSheet({ title: x ? 'Expense' : 'Add expense', left: 'Cancel', right: x ? 'Save' : 'Add', body: `<form id="expForm">
    <label class="form-row"><span>What was it?</span><input class="field" name="item" value="${esc(x?.item || '')}" placeholder="Dinner at Kloof Street" required ${x ? '' : 'autofocus'}></label>
    <div class="form-grid"><label class="form-row"><span>Amount</span><input class="field num" name="amt" type="number" step="0.01" min="0" inputmode="decimal" value="${amt}" required></label>
      <label class="form-row"><span>Currency</span><select class="field" name="cur"><option ${cur === LOCAL ? 'selected' : ''}>${LOCAL}</option>${LOCAL !== 'USD' ? `<option ${cur === 'USD' ? 'selected' : ''}>USD</option>` : ''}</select></label></div>
    <div class="form-grid"><label class="form-row"><span>Category</span><select class="field" name="cat">${Object.keys(CATS).map(c => `<option ${c === (x?.cat || 'Food') ? 'selected' : ''}>${c}</option>`).join('')}</select></label>
      <label class="form-row"><span>Paid by</span><select class="field" name="paidBy"><option value="">Not paid yet</option>${PEOPLE.map(p => `<option ${p.name === (x ? x.paidBy : ME) ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}</select></label></div>
    <div class="form-row"><span>Split between</span>${PEOPLE.map(p => `<label class="check">${avatar(p)}<span style="flex:1;font-weight:700">${esc(p.name)}</span><input type="checkbox" name="split" value="${esc(p.name)}" ${!x || (x.split || []).includes(p.name) ? 'checked' : ''}></label>`).join('')}</div>
    ${x ? `<button type="button" class="btn danger wide" data-delexp="${x.id}">Delete expense</button>` : ''}<button hidden></button></form>`,
    onRight: api => api.el.querySelector('form').requestSubmit(),
    mount: api => api.el.querySelector('form').onsubmit = e => {
      e.preventDefault(); const F = new FormData(e.target), a = +F.get('amt'), paidBy = F.get('paidBy');
      const rec = { item: F.get('item').trim(), cat: F.get('cat'), usd: F.get('cur') === 'USD' ? a : undefined, zar: F.get('cur') === 'USD' ? undefined : a, status: paidBy ? 'paid' : 'owed', paidBy, split: F.getAll('split'), upd: now() };
      if (x) { Object.assign(x, rec); logAct('edited the expense', rec.item); } else { E.expenses.push({ id: uid(), ...rec, by: ME, at: now() }); logAct('added the expense', `${rec.item} · ${F.get('cur')} ${a.toLocaleString()}`); }
      api.close(); refreshAll();
    } });
}

/* ================= Explore (assistant + suggestions) ================= */
let chat = store.get('chat', []), asking = false;
const PROMPTS = ['What still needs booking?', 'Ideas for a free afternoon', 'Vegetarian dinner near where we’re staying', 'What should we pack?'];
const msgHTML = m => m.role === 'user' ? `<div class="msg me">${esc(m.text)}</div>` : `<div class="msg it">${esc(m.text)}</div>${(m.places || []).length ? `<div class="stack" style="max-width:94%">${m.places.map(p => `<div class="card place" style="padding:12px"><span class="body"><span class="nm" style="font-size:17px">${esc(p.name)}</span><span class="note" style="font-size:15px">${esc([p.area, p.why].filter(Boolean).join(' · '))}</span></span>${CAN_EDIT ? `<span class="edit-only" style="align-self:center"><button class="btn sm black" data-saveplace="${esc(JSON.stringify(p))}">Save</button></span>` : ''}</div>`).join('')}</div>` : ''}`;
function vExplore() {
  const ideas = TRIP.days.flatMap((d, di) => dayStops(di).filter(s => s.status === 'claude').map(s => ({ d, di, s })));
  afterRender.push(() => {
    const f = $('#ask'); if (!f) return; const ta = f.q;
    ta.addEventListener('keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); f.requestSubmit(); } });
    ta.addEventListener('input', () => { ta.style.height = 'auto'; ta.style.height = Math.min(150, ta.scrollHeight) + 'px'; });
    f.onsubmit = e => { e.preventDefault(); ask(ta.value); };
    const inp = $('#exploreAdd'); if (inp) attachSearch(inp, v => savePlace(v));
  });
  return `<section class="band"><div class="ai-card"><span class="ai-badge">${ic('sparkle', 'lg')}</span><div><h2 class="h-m">TripBook assistant</h2><p class="t-sub muted" style="margin:2px 0 0">Ideas, gaps in the plan, places near where you’re staying.</p></div></div>
      <div class="chat" id="chat">${chat.map(msgHTML).join('')}${asking ? '<div class="msg it muted">Thinking…</div>' : ''}</div>
      ${!chat.length ? `<div class="prompts">${PROMPTS.map(p => `<button class="chip" data-ask="${esc(p)}">${esc(p)}</button>`).join('')}</div>` : ''}
      <form class="composer" id="ask"><textarea class="field" name="q" rows="1" placeholder="Ask anything about the trip" aria-label="Your question"></textarea><button class="send" ${asking ? 'disabled' : ''} aria-label="Send">${ic('send')}</button></form>
      <div class="disclaimer">${ic('info', 'sm')}<span>Answers come from Google’s Gemini using your itinerary and may not be fully accurate. Check times and prices.${chat.length ? ' <button class="link" data-clearchat>Start over</button>' : ''}</span></div></section>
    ${ideas.length ? `<section class="band"><h2 class="h-l" style="margin-bottom:14px">Suggested for your trip</h2><div class="stack">${ideas.filter(x => showIdeas || true).map(({ d, di, s }) => { const nm = photoName(s), p = posOf(s), near = p && !p.world ? p : null;
      return `<button class="card place" data-stop="${di}|${s.key}"><span class="body"><span class="caps">${dayName(d.date)}${s.time ? ' · ' + esc(s.time) : ''}</span><span class="nm">${esc(s.title)}</span><span class="note">${esc(s.note || '')}</span><span class="tags">${tagSlot(nm, near)}</span>
        ${CAN_EDIT ? `<span class="edit-only"><span class="btn sm black" role="button" data-adopt="${di}|${s.key}">${ic('plus', 'sm')}Add to ${dayName(d.date)}</span></span>` : ''}</span>${photoSlot(nm, near)}</button>`; }).join('')}</div></section>` : ''}
    <section class="band"><h2 class="h-l" style="margin-bottom:14px">Find places</h2>
      ${CAN_EDIT ? `<div class="search edit-only">${ic('search')}<input class="field" id="exploreAdd" placeholder="Search for restaurants, beaches, museums" autocomplete="off"></div><p class="t-foot muted" style="margin:8px 4px 0">Places you pick are saved to Places to visit.</p>` : ''}</section>`;
}
async function ask(q) {
  q = q.trim(); if (!q || asking) return;
  if (!(await aiConsent())) return;
  chat.push({ role: 'user', text: q }); asking = true; store.set('chat', chat); if (view === 'explore') render();
  try { const r = await apiFetch(`/api/trips/${TRIP_ID}/assist`, { method: 'POST', body: JSON.stringify({ messages: chat.map(m => ({ role: m.role === 'user' ? 'user' : 'model', text: m.text })) }) }); chat.push({ role: 'model', text: r.answer, places: r.places }); }
  catch (e) { chat.push({ role: 'model', text: e.message }); }
  asking = false; chat = chat.slice(-30); store.set('chat', chat); if (view === 'explore') { render(); $('#ask')?.scrollIntoView({ block: 'end' }); }
}
function savePlace(v, note = '', ai = false) { E.places.push({ ...v, note, id: uid(), by: ME, at: now(), ...(ai ? { ai: true } : {}) }); logAct('saved', `${v.name} to Places to visit`); refreshAll(); toast('Saved to Places to visit'); }
async function saveSuggested(p) {
  toast(`Finding ${p.name}…`);
  try { const x = await findOne([p.name, p.area].filter(Boolean).join(', '));
    savePlace(x ? { name: p.name, addr: x.addr, lat: x.lat, lng: x.lng } : { name: p.name, addr: p.area || '' }, p.why || '', true); }
  catch { savePlace({ name: p.name, addr: p.area || '' }, p.why || '', true); }
}
function placeSheet(id) {
  const p = E.places.find(x => x.id === id); if (!p) return;
  const ph = PHOTOS[photoKey(p.name, p.lat != null ? p : null)];
  openSheet({ title: 'Saved place', body: `${ph ? `<img src="${esc(bigger(ph.src, 960))}" alt="" style="width:100%;height:200px;object-fit:cover;border-radius:16px;margin-bottom:6px">` : ''}
    ${PRIVATE ? '' : photoTools(photoKey(p.name, p.lat != null ? p : null), p.name, `place:${id}`)}
    <h2 class="h-l" style="margin:0 2px 4px">${esc(p.name)}</h2><p class="muted" style="margin:0 2px 12px">${esc(ph?.desc ? cap(ph.desc) : p.addr || '')}</p>
    ${p.note ? `<p style="margin:0 2px 14px">${esc(p.note)}</p>` : ''}
    ${CAN_EDIT ? `<div class="card edit-only" style="padding:4px 16px;margin-bottom:14px"><label class="kv"><span>Add to day</span><select class="field" id="toDay"><option value="">Choose a day…</option>${TRIP.days.map((d, j) => `<option value="${j}">${fmtShort(d.date)}</option>`).join('')}</select></label></div>` : ''}
    <div class="menu-list">${p.lat != null ? `<button class="menu-item" data-href="${dirUrl(p)}">${ic('dir')}Directions</button>` : ''}<button class="menu-item" data-href="${mapUrl(p.lat != null ? p : null, p.name + (p.addr ? ', ' + p.addr : ''))}">${ic('search')}Look up on Google Maps</button>
      ${CAN_EDIT ? `<button class="menu-item danger edit-only" data-unsave>${ic('trash')}Remove</button>` : ''}</div>
    ${p.by ? `<p class="t-foot muted" style="margin:12px 2px 0">Saved by ${esc(p.by)} · ${ago(p.at)}</p>` : ''}`,
    mount: api => { api.el.querySelector('#toDay')?.addEventListener('change', e => { if (e.target.value === '') return; const di = +e.target.value; E.places = E.places.filter(x => x.id !== id); E.deleted.push(id); api.close(); addStop(di, p, { note: p.note }); });
      api.el.querySelector('[data-unsave]')?.addEventListener('click', () => { E.places = E.places.filter(x => x.id !== id); E.deleted.push(id); logAct('removed', `${p.name} from Places to visit`); api.close(); refreshAll(); }); } });
}

/* ================= Checklists ================= */
const PACKING = ['Passports', 'Phone chargers', 'Power adapters', 'Medication', 'Sunscreen', 'Sunglasses', 'Comfortable walking shoes', 'Rain jacket', 'Toiletries', 'Travel insurance documents', 'Headphones', 'Reusable water bottle'];
function todoList(kind) { return [...(kind === 'todo' ? TRIP.todos.map((t, i) => ({ id: 'b' + i, t })) : []), ...E.todoExtra.filter(x => !E.deleted.includes(x.id) && (x.list || 'todo') === kind)]; }
const isDone = id => !!E.todoDone[id]?.v;
function checklistHTML(kind) {
  const items = todoList(kind);
  afterRender.push(() => {
    const add = () => { const v = $('#newTodo').value.trim(); if (!v) return; E.todoExtra.push({ id: uid(), t: v, list: kind, by: ME, at: now() }); logAct(kind === 'packing' ? 'added to the packing list' : 'added the to-do', v); refreshAll(); setTimeout(() => $('#newTodo')?.focus(), 30); };
    $('#addTodo')?.addEventListener('click', add); $('#newTodo')?.addEventListener('keydown', e => e.key === 'Enter' && add());
    $('#addCommon')?.addEventListener('click', () => { PACKING.forEach(t => E.todoExtra.push({ id: uid(), t, list: 'packing', by: ME, at: now() })); logAct('started the packing list', `${PACKING.length} items`); refreshAll(); });
  });
  return `${items.map(x => { const d = E.todoDone[x.id]; return `<label class="todo${isDone(x.id) ? ' done' : ''}"><input type="checkbox" data-id="${x.id}" ${isDone(x.id) ? 'checked' : ''} ${CAN_EDIT ? '' : 'disabled'}>
      <span class="grow"><span>${esc(x.t)}</span>${d?.by && d.v ? `<span class="by">Done by ${esc(d.by)} · ${ago(d.at)}</span>` : x.by ? `<span class="by">Added by ${esc(x.by)}</span>` : ''}</span>
      ${x.by && CAN_EDIT ? `<button class="icon-btn edit-only" data-deltodo="${x.id}" aria-label="Delete" style="color:var(--ink-3)">${ic('x', 'sm')}</button>` : ''}</label>`; }).join('')}
    ${CAN_EDIT ? `<div class="add-row edit-only" style="margin-top:10px"><input class="field" id="newTodo" placeholder="${kind === 'packing' ? 'Add an item' : 'Add a to-do'}"><button class="btn black" id="addTodo">Add</button></div>` : ''}
    ${kind === 'packing' && !items.length && CAN_EDIT ? `<button class="btn wide edit-only" id="addCommon" style="margin-top:10px">Start with common items</button>` : ''}`;
}

/* ================= Menu, tripmates, activity ================= */
function vMenu() {
  const item = (attr, i, l, sub = '', cls = '') => `<button class="row-link ${cls}" ${attr}>${ic(i)}<span class="grow">${l}${sub ? `<small>${sub}</small>` : ''}</span>${ic('chev-r', 'sm')}</button>`;
  return `<section class="band"><h1 class="h-l" style="margin-bottom:8px">Trip</h1>
      ${item('data-view="people"', 'people', 'Tripmates and sharing', `${PEOPLE.length} on this trip`)}${PRIVATE ? '' : item('data-view="files"', 'clip', 'Files', `${FILES.length + TRIP.docs.length} files and tickets`)}${item('data-view="activity"', 'history', 'Activity', 'Who changed what')}
      ${CAN_EDIT ? item('data-edittrip class="edit-only"', 'pencil', 'Rename or change dates') : ''}${item('data-appearance', 'layers', 'Appearance', { light: 'Light', dark: 'Dark', system: 'Match system' }[themePref()])}${item('data-mapsrc', 'map', 'Map', mapPref() === 'apple' ? (MK_STATE === 'failed' ? 'Apple Maps (not available, showing OpenStreetMap)' : 'Apple Maps') : 'OpenStreetMap')}</section>
    <section class="band"><h2 class="h-m" style="margin-bottom:8px">Export</h2>
      ${item('data-ics', 'calendar', 'Add to calendar')}${item('data-kml', 'map', 'Export places for Google Maps', 'A KML file for Google My Maps')}${item('data-print', 'print', 'Print itinerary')}${item('data-export', 'download', 'Back up my changes')}
      ${item('data-ideas', 'bulb', showIdeas ? 'Hide suggestions' : 'Show suggestions')}</section>
    <section class="band">${item('data-leave', 'signout', 'Leave trip')}${ROLE === 'owner' ? item('data-deltrip', 'trash', '<span style="color:var(--red)">Delete trip</span>') : ''}
      <p class="t-foot muted" style="margin:14px 0 0"><a href="${PRIVACY_URL}" target="_blank" rel="noopener">Privacy policy</a> · <span id="syncStatus"></span> · Signed in as ${esc(ME)}${ROLE === 'viewer' ? ' (view only)' : ''} · <button class="link" data-signout>Sign out</button></p></section>`;
}
function vPeople() {
  const owner = ROLE === 'owner', role = r => ({ owner: 'Owner', editor: 'Can edit', viewer: 'Can view' }[r]);
  return `<section class="band"><h1 class="h-l" style="margin-bottom:12px">Tripmates</h1>
      ${PEOPLE.map(m => `<div class="settle">${avatar(m, 'lg')}<span style="flex:1;min-width:0"><span style="display:block">${esc(m.name)}${m.id === ME_ID ? ' (you)' : ''}</span><span class="t-sub muted" style="font-weight:400">${esc(m.email || '')}</span></span>
        ${owner && m.id !== ME_ID ? `<button class="btn sm" data-member="${m.id}">${role(m.role)}${ic('chev-d', 'xs')}</button>` : `<span class="muted t-sub">${role(m.role)}</span>`}</div>`).join('')}</section>
    ${CAN_EDIT ? `<section class="band edit-only"><h2 class="h-m" style="margin-bottom:12px">Invite</h2>
      <button class="btn black wide" data-invite="editor">${ic('share')}Invite tripmates</button>
      <button class="btn wide" data-invite="viewer" style="margin-top:10px">Share a view-only link</button>
      <p class="t-foot muted" style="margin:12px 2px 0">Tripmates can add places, bookings and expenses. View-only links suit family following along. Links expire after 30 days.</p></section>` : ''}`;
}
function vActivity() {
  const items = E.log.slice().sort((a, b) => b.at - a.at).slice(0, 300);
  return `<section class="band"><h1 class="h-l" style="margin-bottom:12px">Activity</h1>${items.map(x => `<div class="settle" style="align-items:flex-start">${avatar(personByName(x.by))}<span style="flex:1;font-weight:400"><b>${esc(x.by || 'Someone')}</b> ${esc(x.action)} ${esc(x.detail || '')}<span class="t-foot muted" style="display:block">${ago(x.at)}</span></span></div>`).join('') || '<p class="muted">Changes anyone makes to the trip show up here.</p>'}</section>`;
}
async function tripMenu() {
  const a = await actionSheet(TRIP.title, [{ label: 'Tripmates and sharing', icon: 'people', value: 'people' }, ...(CAN_EDIT ? [{ label: 'Change cover photo', icon: 'layers', value: 'cover' }, { label: 'Rename or change dates', icon: 'pencil', value: 'edit' }] : []),
    { label: 'Add to calendar', icon: 'calendar', value: 'ics' }, { label: 'Export places for Google Maps', icon: 'map', value: 'kml' }, { label: showIdeas ? 'Hide suggestions' : 'Show suggestions', icon: 'bulb', value: 'ideas' }, { label: 'Print itinerary', icon: 'print', value: 'print' }]);
  ({ people: () => show('people'), cover: coverSheet, ics: exportICS, kml: exportKML, ideas: toggleIdeas, edit: editTripSheet, print: printIt })[a]?.();
}
async function exportMenu() { const a = await actionSheet('Export', [{ label: 'Add to calendar', icon: 'calendar', value: 'ics' }, { label: 'Export places for Google Maps', icon: 'map', value: 'kml' }, { label: 'Print itinerary', icon: 'print', value: 'print' }]); ({ ics: exportICS, kml: exportKML, print: printIt })[a]?.(); }
/* The + menu: what can be added to a trip, the same as the iPhone app's (app/src/lib/nav.ts addMenu). From the
   Itinerary a place goes to the day in view by default; elsewhere to Places to visit. */
async function addMenu() {
  const onDay = view === 'itinerary';
  const a = await actionSheet('Add to trip', [
    { label: 'Place', icon: 'pin', value: 'place', sub: onDay ? 'To this day, or to Places to visit' : 'To Places to visit, or to a day' },
    { label: 'Reservation', icon: 'ticket', value: 'res', sub: 'A restaurant, tour, show or activity' },
    { label: 'Stay', icon: 'bed', value: 'stay', sub: 'A hotel, lodge or rental' },
    { label: 'Flight', icon: 'plane', value: 'flight', sub: 'By hand, from a confirmation, or from FlightView' },
    { label: 'Expense', icon: 'wallet', value: 'exp', sub: 'What it cost and who paid' },
    { label: 'File', icon: 'clip', value: 'file', sub: 'A boarding pass, voucher or screenshot' },
    { label: 'To-do', icon: 'checklist', value: 'todo', sub: 'Something to sort out before you go' }]);
  if (a === 'place') addPlaceSheet(onDay ? chipDay : -1);
  if (a === 'res') addResSheet('activity');
  if (a === 'stay') addResSheet('lodging');
  if (a === 'flight') addResSheet('flight');
  if (a === 'exp') expenseSheet();
  if (a === 'file') pickFile('');
  if (a === 'todo') addTodoSheet();
}
/* Add a place: to Places to visit or to a day (as the iPhone app's Add a place). */
function addPlaceSheet(day = -1) {
  openSheet({ title: 'Add a place', left: 'Cancel', body: `<label class="form-row"><span>Add to</span><select class="field" id="placeDest">
      <option value="-1">Places to visit</option>${TRIP.days.map((d, j) => `<option value="${j}" ${j === day ? 'selected' : ''}>${esc(dayLong(d.date))}</option>`).join('')}</select></label>
    <label class="form-row"><span>Place</span><span class="search">${ic('search')}<input class="field" id="placeQ" placeholder="Search for a place, an address or an activity" autocomplete="off" autofocus></span></label>
    <p class="t-foot muted" style="margin:0 4px">Places already on the trip come first, then map results. You can also add the words as typed, without a pin.</p>`,
    mount: api => {
      const sel = api.el.querySelector('#placeDest'), q = api.el.querySelector('#placeQ');
      attachSearch(q, v => { const di = +sel.value; api.close(); if (di < 0) savePlace(v); else addStop(di, v); });
      setTimeout(() => q.focus(), 60);
    } });
}
function addTodoSheet() {
  openSheet({ title: 'Add a to-do', left: 'Cancel', right: 'Add', body: `<input class="field" id="todoText" placeholder="Book the wine tram" autofocus>`,
    onRight: api => { const v = api.el.querySelector('#todoText').value.trim(); if (!v) return; E.todoExtra.push({ id: uid(), t: v, list: 'todo', by: ME, at: now() }); logAct('added the to-do', v); api.close(); refreshAll(); toast('Added to the to-do list'); } });
}
const toggleIdeas = () => { showIdeas = !showIdeas; store.set('ideas', showIdeas); refreshAll(); };
const printIt = () => { show('itinerary'); setTimeout(print, 200); };
function editTripSheet() {
  openSheet({ title: 'Trip details', left: 'Cancel', right: 'Save', body: `<form><label class="form-row"><span>Name</span><input class="field" name="title" value="${esc(TRIP.title)}" required></label>
    <div class="form-grid"><label class="form-row"><span>Start</span><input class="field" type="date" name="start" value="${TRIP.start}" required></label><label class="form-row"><span>End</span><input class="field" type="date" name="end" value="${TRIP.end}" required></label></div>
    <p class="t-foot muted">Days you remove keep their plans and stay at the end of the trip.</p><button hidden></button></form>`,
    onRight: api => api.el.querySelector('form').requestSubmit(),
    mount: api => api.el.querySelector('form').onsubmit = async e => { e.preventDefault(); const F = new FormData(e.target);
      try { await apiFetch('/api/trips/' + TRIP_ID, { method: 'PATCH', body: JSON.stringify({ title: F.get('title'), start: F.get('start'), end: F.get('end') }) }); logAct('changed the trip details', `${F.get('title')} · ${F.get('start')} to ${F.get('end')}`); setTimeout(() => location.reload(), 300); }
      catch (err) { toast(err.message); } } });
}

/* ================= events ================= */
function openExternal(url) { if (!url) return; if (NATIVE) { location.href = url; return; } window.open(url, '_blank', 'noopener'); }
function swipeDelete(key) {
  const [kind, a, b] = key.split('|');
  if (kind === 'stop') { const s = dayStops(+a).find(x => x.key === b); if (s) removeStop(+a, s); return; }
  if (kind === 'place') { const p = E.places.find(x => x.id === a); E.places = E.places.filter(x => x.id !== a); E.deleted.push(a); logAct('removed', `${p?.name || 'a place'} from Places to visit`); }
  if (kind === 'res') { const r = E.reservations.find(x => x.id === a); if (r) deleteBooking(r); }
  if (kind === 'exp') { const x = E.expenses.find(y => y.id === a); E.expenses = E.expenses.filter(y => y.id !== a); E.deleted.push(a); logAct('deleted the expense', x?.item || ''); }
  refreshAll(); toast('Deleted');
}

/* Swipe gestures: a horizontal drag on a card slides it left; let go past half way and it stays open on its Delete
   button. Vertical drags scroll as usual (touch-action: pan-y). A tap anywhere closes an open card. */
const SWIPE_W = 96;
let sw = null, openSw = null, swallowClick = false;
const swCard = w => w.lastElementChild;
function closeSwipe(w = openSw) { if (!w) return; w.classList.remove('open'); swCard(w).style.transform = ''; w.style.removeProperty('--rev'); if (openSw === w) openSw = null; }
main.addEventListener('pointerdown', e => {
  const w = e.target.closest('.swipe');
  if (openSw && openSw !== w) { closeSwipe(); swallowClick = true; setTimeout(() => { swallowClick = false; }, 500); }
  if (!w || e.target.closest('.swipe-del') || (e.pointerType === 'mouse' && e.button !== 0)) return;
  sw = { w, x: e.clientX, y: e.clientY, dx: 0, drag: false, base: w.classList.contains('open') ? -SWIPE_W : 0 };
});
main.addEventListener('pointermove', e => {
  if (!sw) return;
  const mx = e.clientX - sw.x, my = e.clientY - sw.y;
  if (!sw.drag) {
    if (Math.abs(my) > 8 && Math.abs(my) > Math.abs(mx)) { sw = null; return; }
    if (Math.abs(mx) < 8) return;
    sw.drag = true; sw.w.classList.add('swiping'); try { sw.w.setPointerCapture(e.pointerId); } catch {}
  }
  sw.dx = Math.max(-SWIPE_W * 1.5, Math.min(0, sw.base + mx));
  swCard(sw.w).style.transform = `translateX(${sw.dx}px)`; sw.w.style.setProperty('--rev', `${-sw.dx}px`);
});
const endSwipe = () => {
  if (!sw) return; const { w, drag, dx } = sw; sw = null; if (!drag) return;
  swallowClick = true; setTimeout(() => { swallowClick = false; }, 500); w.classList.remove('swiping');
  if (dx < -SWIPE_W / 2) { w.classList.add('open'); swCard(w).style.transform = `translateX(${-SWIPE_W - 8}px)`; w.style.setProperty('--rev', `${SWIPE_W + 8}px`); openSw = w; }
  else closeSwipe(w);
};
main.addEventListener('pointerup', endSwipe); main.addEventListener('pointercancel', endSwipe);
document.addEventListener('click', e => {
  if (swallowClick && !e.target.closest('.swipe-del')) { swallowClick = false; e.preventDefault(); e.stopPropagation(); return; }
  swallowClick = false;
  if (openSw && openSw.contains(e.target) && !e.target.closest('.swipe-del')) { e.preventDefault(); e.stopPropagation(); closeSwipe(); return; }
  const del = e.target.closest('[data-swipedel]');
  if (del) { e.preventDefault(); e.stopPropagation(); openSw = null; swipeDelete(del.dataset.swipedel); }
}, true);

document.addEventListener('click', async e => {
  const t = e.target;
  if (t.closest('[data-go-home]')) return go();
  const href = t.closest('[data-href]'); if (href) { e.preventDefault(); return openExternal(href.dataset.href); }
  const cp = t.closest('[data-copy]'); if (cp) return copy(cp.dataset.copy);
  const doc = t.closest('[data-doc]'); if (doc) return openDoc(doc.dataset.doc);
  const df = t.closest('[data-delfile]'); if (df) { e.stopPropagation(); const f = FILES.find(x => x.id === df.dataset.delfile); if (f && await confirmSheet(`Delete ${f.name}?`, 'It is deleted for everyone on the trip.', 'Delete file', { danger: true })) { try { await apiFetch(`/api/trips/${TRIP_ID}/files/${f.id}`, { method: 'DELETE' }); logAct('deleted the file', f.name); $$('.sheet-bg').forEach(s => s.remove()); await loadFiles(); refreshAll(); } catch (err) { toast(err.message); } } return; }
  const fl = t.closest('[data-file]'); if (fl) return openFileId(fl.dataset.file);
  const at = t.closest('[data-attach]'); if (at) return pickFile(at.dataset.attach);
  const pp = t.closest('[data-photopick]'); if (pp) { e.stopPropagation(); return pickPhoto(pp); }
  const ad = t.closest('[data-adopt]'); if (ad) { e.stopPropagation(); const [di, k] = ad.dataset.adopt.split('|'); $$('.sheet-bg').forEach(s => s.remove()); return adopt(+di, k); }
  const stk = t.closest('.wgroup'), col = t.closest('[data-collapse]');
  if (stk && (col || !stk.classList.contains('open'))) { const k = stk.dataset.stack, open = !col; open ? openStacks.add(k) : openStacks.delete(k); stk.classList.toggle('open', open); stk.querySelector('.wstack').setAttribute('aria-expanded', open); return; }
  const res = t.closest('[data-res]'); if (res) { $$('.sheet-bg').forEach(s => s.remove()); return resSheet(res.dataset.res); }
  const dx = t.closest('[data-delexp]'); if (dx) { if (!(await confirmSheet('Delete this expense?', 'It is deleted for everyone on the trip.', 'Delete expense', { danger: true }))) return; const x = E.expenses.find(y => y.id === dx.dataset.delexp); E.expenses = E.expenses.filter(y => y.id !== dx.dataset.delexp); E.deleted.push(dx.dataset.delexp); logAct('deleted the expense', x?.item || ''); $$('.sheet-bg').forEach(s => s.remove()); return refreshAll(); }
  const fab = t.closest('[data-fab]'); if (fab) return ({ ai: () => show('explore'), map: () => openMap(view === 'itinerary' ? chipDay : -1), add: addMenu })[fab.dataset.fab]();
  if (t.closest('#mapview')) return;
  if (!main.contains(t)) return;
  const v = t.closest('[data-view]'); if (v) return show(v.dataset.view);
  const day = t.closest('[data-day]'); if (day) return jumpDay(+day.dataset.day);
  const ls = t.closest('[data-list]'); if (ls) { openList = openList === ls.dataset.list ? null : ls.dataset.list; return refreshAll(); }
  const dm = t.closest('[data-daymenu]'); if (dm) return dayMenu(+dm.dataset.daymenu);
  const op = t.closest('[data-optimize]'); if (op) return optimizeDay(+op.dataset.optimize);
  const ro = t.closest('[data-reorder]'); if (ro) { reorderDay = +ro.dataset.reorder; return refreshAll(); }
  if (t.closest('[data-reorderdone]')) { reorderDay = -1; return refreshAll(); }
  const an = t.closest('[data-addnote]'); if (an) return noteSheet(+an.dataset.addnote);
  if (t.closest('[data-addtodo]')) return addTodoSheet();
  const mode = t.closest('[data-mode]'); if (mode) { legModes[mode.dataset.mode] = mode.dataset.cur === 'walk' ? 'car' : 'walk'; store.set('legModes', legModes); return refreshAll(); }
  const st = t.closest('[data-stop]'); if (st) { const [di, k] = st.dataset.stop.split('|'); return stopSheet(+di, k); }
  const pl = t.closest('[data-place]'); if (pl) return placeSheet(pl.dataset.place);
  if (t.closest('[data-ideas]')) return toggleIdeas();
  if (t.closest('[data-tripmenu]')) return tripMenu();
  if (t.closest('[data-exportmenu]')) return exportMenu();
  if (t.closest('[data-cover]')) return coverSheet();
  const addr = t.closest('[data-addres]'); if (addr) return addResSheet(addr.dataset.addres || 'flight');
  if (t.closest('[data-addexp]')) return expenseSheet();
  const ex = t.closest('[data-exp]'); if (ex) return expenseSheet(ex.dataset.exp);
  if (t.closest('[data-setbudget]')) { const v = await askSheet(E.meta.budget ? 'Edit budget' : 'Set budget', { text: 'The trip budget in US dollars. Leave it empty to remove it.', value: E.meta.budget || '', placeholder: 'e.g. 5000', inputmode: 'decimal', ok: 'Save' }); if (v === null) return; E.meta = { ...E.meta, budget: +v || 0, at: now() }; logAct('set the budget', v ? fUSD(+v) : 'none'); return refreshAll(); }
  if (t.closest('[data-rate]') && CAN_EDIT) { const v = parseFloat(await askSheet('Exchange rate', { text: `${LOCAL} per US dollar.`, value: rate, inputmode: 'decimal', ok: 'Save' })); if (v > 0) { rate = v; E.meta = { ...E.meta, rate: v, at: now() }; saveE(); refreshAll(); } return; }
  if (t.closest('[data-local]')) { const c = ((await askSheet('Local currency', { text: 'Its three-letter code, like EUR, GBP or JPY.', placeholder: 'EUR', ok: 'Next' })) || '').trim().toUpperCase(); if (!/^[A-Z]{3}$/.test(c)) return; const r = parseFloat(await askSheet('Exchange rate', { text: `${c} per US dollar.`, inputmode: 'decimal', ok: 'Save' })); if (!(r > 0)) return; E.meta = { ...E.meta, local: c, rate: r, at: now() }; logAct('set the local currency to', c); saveE(); return setTimeout(() => location.reload(), 300); }
  const dt = t.closest('[data-deltodo]'); if (dt) { e.preventDefault(); const x = E.todoExtra.find(y => y.id === dt.dataset.deltodo); E.todoExtra = E.todoExtra.filter(y => y.id !== dt.dataset.deltodo); E.deleted.push(dt.dataset.deltodo); logAct('removed', x?.t || ''); return refreshAll(); }
  const inv = t.closest('[data-invite]'); if (inv) { try { const r = await apiFetch(`/api/trips/${TRIP_ID}/invites`, { method: 'POST', body: JSON.stringify({ role: inv.dataset.invite }) }); shareLink(TRIP.title, `Join "${TRIP.title}" on TripBook`, NATIVE ? r.url : location.origin + BASE + 'join/' + r.code); } catch (err) { toast(err.message); } return; }
  const mem = t.closest('[data-member]'); if (mem) {
    const a = await actionSheet('Change access', [{ label: 'Can edit', value: 'editor' }, { label: 'Can view', value: 'viewer' }, { label: 'Make owner', value: 'owner' }, { label: 'Remove from trip', value: 'remove', danger: true }]); if (!a) return;
    try { if (a === 'remove') await apiFetch(`/api/trips/${TRIP_ID}/members/${mem.dataset.member}`, { method: 'DELETE' }); else await apiFetch(`/api/trips/${TRIP_ID}/members/${mem.dataset.member}`, { method: 'PATCH', body: JSON.stringify({ role: a }) });
      const t2 = await apiFetch('/api/trips/' + TRIP_ID); window.MEMBERS = t2.members; PEOPLE.splice(0, PEOPLE.length, ...t2.members.map(m => ({ ...m, name: personName(m) }))); render(); } catch (err) { toast(err.message); } return; }
  if (t.closest('[data-ics]')) return exportICS();
  if (t.closest('[data-kml]')) return exportKML();
  if (t.closest('[data-print]')) return printIt();
  if (t.closest('[data-edittrip]')) return editTripSheet();
  if (t.closest('[data-appearance]')) return appearanceSheet().then(() => { if (MK) MK.colorScheme = mkScheme(); if (view === 'menu') render(); });
  if (t.closest('[data-mapsrc]')) return mapSheet().then(() => view === 'menu' && render());
  if (t.closest('[data-export]')) return saveFile(`tripbook-${ME.toLowerCase()}-${new Date().toISOString().slice(0, 10)}.json`, 'application/json', JSON.stringify({ v: 2, by: ME, edits: E }));
  if (t.closest('[data-signout]')) return signOut();
  if (t.closest('[data-leave]') && await confirmSheet('Leave this trip?', 'You can rejoin with an invite link.', 'Leave trip', { danger: true })) { try { await apiFetch(`/api/trips/${TRIP_ID}/leave`, { method: 'POST' }); go(); } catch (err) { toast(err.message); } return; }
  if (t.closest('[data-deltrip]') && await confirmSheet(`Delete "${TRIP.title}"?`, "It is deleted for everyone on the trip. This can't be undone.", 'Delete trip', { danger: true })) { try { await apiFetch('/api/trips/' + TRIP_ID, { method: 'DELETE' }); go(); } catch (err) { toast(err.message); } return; }
  const ak = t.closest('[data-ask]'); if (ak) return ask(ak.dataset.ask);
  const sp = t.closest('[data-saveplace]'); if (sp) return saveSuggested(JSON.parse(sp.dataset.saveplace));
  if (t.closest('[data-clearchat]')) { chat = []; store.set('chat', chat); return render(); }
});
document.addEventListener('change', e => {
  if (!main.contains(e.target)) return;
  const id = e.target.dataset?.id;
  if (id) { E.todoDone[id] = { v: e.target.checked, by: ME, at: now() }; const tt = [...todoList('todo'), ...todoList('packing')].find(x => x.id === id)?.t || ''; logAct(e.target.checked ? 'checked off' : 'reopened', tt); return refreshAll(); }
  const sh = e.target.dataset?.subhead; if (sh != null) { const d = TRIP.days[+sh]; E.dayTitles[d.date] = { t: e.target.value.trim(), at: now(), by: ME }; logAct('renamed', `${dayLabel(+sh)} to “${e.target.value.trim()}”`); }
});
document.addEventListener('input', e => {
  if (e.target.id !== 'notes') return;
  E.notes = { text: e.target.value, by: ME, at: now() }; saveE(); const nb = $('#notesBy'); if (nb) nb.textContent = `Last edited by ${ME} · just now`; notesDirty = true;
});
let notesDirty = false;
document.addEventListener('focusout', e => { if (e.target.id === 'notes' && notesDirty) { notesDirty = false; logAct('edited', 'the notes'); } });
const syncChips = () => {
  if (view !== 'itinerary' || Date.now() < jumpingUntil) return;
  const top = ($('#topbar')?.offsetHeight || 0) + ($('#dayChips')?.offsetHeight || 0) + 40; let cur = 0;
  $$('.day').forEach(d => { if (d.getBoundingClientRect().top < top) cur = +d.dataset.d; });
  if (cur !== chipDay) { chipDay = cur; pressChip(cur); centerChip(cur, false); if (desktop()) { mapDay = cur; renderMap(); } }
};
addEventListener('scroll', syncChips, { passive: true }); main.addEventListener('scroll', syncChips, { passive: true });

/* ================= merge & sync ================= */
function mergeEdits(o) {
  const del = new Set([...(E.deleted || []), ...(o.deleted || [])]);
  const newer = (x, y) => (x.upd || x.at || 0) >= (y.upd || y.at || 0);
  const byId = (a, b) => { const m = new Map(); [...a, ...b].forEach(x => { if (!x || !x.id || del.has(x.id)) return; const c = m.get(x.id); if (!c || newer(x, c)) m.set(x.id, x); }); return [...m.values()]; };
  new Set([...Object.keys(E.stops), ...Object.keys(o.stops || {})]).forEach(d => E.stops[d] = byId(E.stops[d] || [], (o.stops || {})[d] || []));
  Object.entries(o.order || {}).forEach(([d, ord]) => { if ((o.orderAt?.[d] || 0) > (E.orderAt[d] || 0)) { E.order[d] = ord; E.orderAt[d] = o.orderAt[d]; } });
  E.places = byId(E.places, o.places || []); E.expenses = byId(E.expenses, o.expenses || []); E.todoExtra = byId(E.todoExtra, o.todoExtra || []); E.reservations = byId(E.reservations, o.reservations || []);
  Object.entries(o.todoDone || {}).forEach(([k, v]) => { if (!E.todoDone[k] || (v.at || 0) > (E.todoDone[k].at || 0)) E.todoDone[k] = v; });
  Object.entries(o.stopEdits || {}).forEach(([k, v]) => { if (!E.stopEdits[k] || (v.upd || 0) > (E.stopEdits[k].upd || 0)) E.stopEdits[k] = v; });
  Object.entries(o.dayTitles || {}).forEach(([k, v]) => { if (!E.dayTitles[k] || (v.at || 0) > (E.dayTitles[k].at || 0)) E.dayTitles[k] = v; });
  Object.entries(o.photoPicks || {}).forEach(([k, v]) => { if (!E.photoPicks[k] || (v.at || 0) > (E.photoPicks[k].at || 0)) E.photoPicks[k] = v; }); setPhotoPicks(E.photoPicks);
  if ((o.notes?.at || 0) > (E.notes.at || 0)) E.notes = o.notes;
  if ((o.meta?.at || 0) > (E.meta.at || 0)) E.meta = o.meta;
  E.hidden = [...new Set([...(E.hidden || []), ...(o.hidden || [])])];
  const seen = new Set(E.log.map(x => x.id)); (o.log || []).forEach(x => { if (!seen.has(x.id)) E.log.push(x); });
  E.log.sort((a, b) => a.at - b.at); E.deleted = [...del];
}
var SYNC = { on: false, device: '', since: 0, pushT: null, last: 0, state: 'off', busy: false };
async function initSync() {
  if (PRIVATE) return setSync('off');
  SYNC.device = store.get('device', null) || (() => { const d = 'd' + uid(); store.set('device', d); return d; })();
  SYNC.on = true; await pull(); if (CAN_EDIT) await push();
  setInterval(() => { if (document.visibilityState === 'visible') pull(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') pull(); });
  addEventListener('online', () => { push(); pull(); pumpLegs(); pumpPhotos(); });
}
function schedulePush() { if (!SYNC.on || !CAN_EDIT) return; clearTimeout(SYNC.pushT); SYNC.pushT = setTimeout(push, 1200); setSync('pending'); }
async function push() {
  if (!SYNC.on || !CAN_EDIT) return; if (!navigator.onLine) return setSync('offline');
  try { const r = await fetch(`${API}/api/trips/${TRIP_ID}/state/${SYNC.device}`, { method: 'PUT', headers: { 'Content-Type': 'application/json', Authorization: authHeader() }, body: JSON.stringify({ data: E }) }); if (!r.ok) throw r.status; SYNC.last = now(); setSync('ok'); }
  catch { setSync(navigator.onLine ? 'error' : 'offline'); }
}
async function pull() {
  if (!SYNC.on || SYNC.busy) return; if (!navigator.onLine) return setSync('offline');
  SYNC.busy = true;
  try { const r = await fetch(`${API}/api/trips/${TRIP_ID}/state?since=${SYNC.since}`, { headers: { Authorization: authHeader() } }); if (!r.ok) throw r.status;
    const { states } = await r.json(), before = JSON.stringify(E), who = new Set();
    for (const st of states) { SYNC.since = Math.max(SYNC.since, st.updated); if (st.device === SYNC.device) continue; try { mergeEdits(st.data); if (st.by) who.add(st.by); } catch {} }
    SYNC.last = now(); setSync(CAN_EDIT ? 'ok' : 'view');
    if (JSON.stringify(E) !== before) { store.set('edits', E); refreshAll(); const w = [...who].filter(x => x !== ME); if (w.length) toast(`Updated with changes from ${w.join(' and ')}`); schedulePush(); } }
  catch { setSync(navigator.onLine ? 'error' : 'offline'); }
  SYNC.busy = false;
}
function setSync(st) {
  SYNC.state = st;
  const txt = { off: 'Sync off', ok: `Up to date${SYNC.last ? ' · ' + ago(SYNC.last) : ''}`, view: 'View only · up to date', pending: 'Saving…', offline: 'Offline · changes will sync later', error: 'Couldn’t sync · retrying' }[st] || '';
  const el = $('#syncStatus'); if (el) el.textContent = txt;
}
setInterval(() => SYNC.state === 'ok' && setSync('ok'), 30000);

/* ================= exports, reminders ================= */
async function saveFile(name, type, text) {
  const blob = new Blob([text], { type });
  if (NATIVE) { postNative({ type: 'save', name, mime: type, b64: b64(await blob.arrayBuffer()) }); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}
const slug = () => (TRIP.title || 'trip').replace(/[^\w]+/g, '-').toLowerCase();
function exportICS() {
  const pad = s => s.replace(/[-:]/g, ''), x = s => String(s).replace(/[,;\\]/g, '\\$&').replace(/\n/g, '\\n');
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//TripBook//EN', `X-WR-CALNAME:${x(TRIP.title)}`];
  TRIP.days.forEach((d, di) => dayStops(di).forEach(s => {
    if (s.status === 'claude') return;
    const m = /^~?(\d{2}):(\d{2})/.exec(s.time || ''), p = posOf(s), r = allReservations().find(y => y.id === s.res);
    const desc = [s.note, !PRIVATE && r?.conf ? 'Confirmation ' + r.conf : ''].filter(Boolean).join(' · ');
    lines.push('BEGIN:VEVENT', `UID:${d.date}-${s.key}@tripbook`, 'DTSTAMP:20260101T000000Z', m ? `DTSTART:${pad(d.date)}T${m[1]}${m[2]}00` : `DTSTART;VALUE=DATE:${pad(d.date)}`, m ? 'DURATION:PT1H' : 'DURATION:P1D', `SUMMARY:${x(s.title)}`, desc && `DESCRIPTION:${x(desc)}`, p && `LOCATION:${x(p.name || s.addr || '')}`, 'END:VEVENT');
  }));
  lines.push('END:VCALENDAR'); saveFile(slug() + '.ics', 'text/calendar', lines.filter(Boolean).join('\r\n')); toast(NATIVE ? 'Choose Calendar to add the events' : 'Calendar file downloaded');
}
function exportKML() {
  const x = s => String(s ?? '').replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]));
  const folders = TRIP.days.map((d, di) => `<Folder><name>${x(dayName(d.date))}${dayTitle(d) ? ' · ' + x(dayTitle(d)) : ''}</name>${dayStops(di).filter(s => s.status !== 'claude' && posOf(s) && !posOf(s).world).map(s => { const p = posOf(s); return `<Placemark><name>${x((s._n ? s._n + '. ' : '') + s.title)}</name><description>${x([s.time, s.note].filter(Boolean).join(' · '))}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`; }).join('')}</Folder>`).join('');
  const saved = E.places.filter(p => p.lat != null).map(p => `<Placemark><name>${x(p.name)}</name><description>${x(p.note || p.addr || '')}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`).join('');
  saveFile(slug() + '.kml', 'application/vnd.google-earth.kml+xml', `<?xml version="1.0" encoding="UTF-8"?><kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>${x(TRIP.title)}</name>${folders}${saved ? `<Folder><name>Places to visit</name>${saved}</Folder>` : ''}</Document></kml>`);
  toast('Import this file at google.com/mymaps');
}
function buildReminders() {
  const lead = { flight: 180, transfer: 60, car: 60, safari: 60, activity: 60, garden: 60, food: 60, lodging: 0, place: 30, idea: 30 }, out = [];
  TRIP.days.forEach((d, di) => dayStops(di).forEach(s => {
    if (s.status === 'claude' || lead[s.type] == null) return;
    const m = /^~?(\d{1,2})[:h](\d{2})/.exec(s.time || ''); if (!m) return;
    if (s.type === 'lodging' && !/check in/i.test(s.title)) return;
    if (s.type === 'flight' && !/→/.test(s.title)) return;
    const at = stopMoment(d.date, s, m[1], m[2]) - lead[s.type] * 6e4;
    if (!(at > now())) return;
    const when = s.type === 'flight' ? 'Departs in 3 hours' : s.type === 'lodging' ? 'Check-in is open' : lead[s.type] >= 60 ? 'Starts in 1 hour' : 'Coming up';
    out.push({ id: `${TRIP_ID}:${d.date}:${s.key}`, at, title: s.title.replace(/^Check in · /, ''), body: `${when} · ${s.time}${s.note ? ' · ' + s.note.slice(0, 90) : ''}` });
  }));
  return out.sort((a, b) => a.at - b.at);
}
const sendReminders = () => postNative({ type: 'reminders', trip: TRIP_ID, title: TRIP.title, items: buildReminders() });
function prefetch() { if (!navigator.onLine || PRIVATE) return; TRIP.docs.forEach(d => cachedBytes(`/api/trips/${TRIP_ID}/docs/${d.id}`).catch(() => {})); }

window.tbOpen = (kind, a, b) => ({ res: () => resSheet(a), stop: () => stopSheet(+a, b), place: () => placeSheet(a), addres: () => addResSheet(a || 'flight'),
  add: () => addMenu(), map: () => openMap(a == null ? -1 : +a), cover: () => coverSheet(), view: () => show(a) })[kind]?.();
/* ================= boot ================= */
addEventListener('resize', () => { if (!desktop() && mapEl.parentElement?.id === 'mapcol') mapEl.remove(); placeMap(); sizeStacks(); });
render(); if (view === 'itinerary') syncChips();
setSync('off'); initSync(); loadFiles(); prefetch(); sendReminders(); setTimeout(autoCover, 1500);
}
