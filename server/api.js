// TripBook account API (all routes need a signed-in user, see auth.js).
//
//   GET    /api/me                         -> {user}
//   DELETE /api/me                         delete the account (see deleteAccount)
//   POST   /api/me/signout-all             sign out every device (tokens issued before now stop working), and disconnect agents
//   GET    /api/me/agents                  -> {agents: [{id, name, canAdd, connected}], url}   AI agents connected over MCP
//   DELETE /api/me/agents/:grantId         disconnect one
//   GET    /api/trips                      -> {trips: [{id, title, start, end, role, members}]}
//   POST   /api/trips {title, start, end}  -> {id}            create a trip (you are its owner)
//   GET    /api/trips/:id                  -> {trip, role, members}
//   PATCH  /api/trips/:id {title?, start?, end?}              editors and owners
//   DELETE /api/trips/:id                  owner only
//   POST   /api/trips/:id/leave
//   DELETE /api/trips/:id/members/:userId  owner only
//   PATCH  /api/trips/:id/members/:userId {role}              owner only
//   POST   /api/trips/:id/invites {role}   -> {code}          editors and owners
//   GET    /api/invites/:code              -> {title, start, end, role, invitedBy}
//   POST   /api/invites/:code/accept       -> {id}
//   GET    /api/trips/:id/state?since=     -> {states: [{device, by, data, updated}], now}
//   PUT    /api/trips/:id/state/:device {data}                editors and owners
//   GET    /api/trips/:id/docs/:docId      a PDF attached to the trip (stored in KV as doc:<trip>:<doc>)
//   GET    /api/trips/:id/files            -> {files}           attachments shared with tripmates
//   POST   /api/trips/:id/files?name=&res= (raw bytes)          editors and owners, up to 20 MB
//   GET    /api/trips/:id/files/:fileId    the file
//   DELETE /api/trips/:id/files/:fileId    editors and owners
//   POST   /api/trips/:id/assist {messages}-> {answer, places}  trip assistant (Gemini), any tripmate
//   POST   /api/trips/:id/extract?name= (raw PDF, .eml or image) -> {bookings}   read a confirmation, editors and owners
import { mapkitConfigured, mapkitToken } from './mapkit.js';
import { authenticate, isAdmin } from './auth.js';
import { limited } from './ratelimit.js';

const MAX_STATE = 1024 * 1024;
const MAX_FILE = 20 * 1024 * 1024;
const MAX_TRIP_FILES = 1024 * 1024 * 1024; // all of one trip's attachments together

/* Attachments are written by tripmates, so they are never served as something a browser would run: only these types
   keep their type and open in place; anything else (HTML, SVG, XML, scripts...) is served as a download of raw bytes.
   The response is also sandboxed (CSP) and never sniffed. web/app.js applies the same list when it opens a file. */
const INLINE_TYPES = new Set(['application/pdf', 'image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/heic', 'image/heif', 'text/plain']);
export const safeType = t => { const x = String(t || '').split(';')[0].trim().toLowerCase(); return INLINE_TYPES.has(x) ? x : 'application/octet-stream'; };
const fileHeaders = (type, name) => {
  const t = safeType(type), inline = t !== 'application/octet-stream';
  return { 'Content-Type': t === 'text/plain' ? 'text/plain; charset=utf-8' : t,
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name || 'file')}`,
    'Content-Security-Policy': "default-src 'none'; img-src 'self' data:; style-src 'unsafe-inline'; sandbox", 'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, max-age=86400', 'X-Robots-Tag': 'noindex' };
};
const ROLES = { viewer: 1, editor: 2, owner: 3 };
const json = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
const err = (status, error) => json({ error }, status);
const rid = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => b.toString(16).padStart(2, '0')).join('');
const isDate = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(Date.parse(s + 'T00:00:00Z'));
const dayList = (start, end) => { const out = []; for (let t = Date.parse(start + 'T12:00:00Z'); t <= Date.parse(end + 'T12:00:00Z') && out.length < 120; t += 864e5) out.push(new Date(t).toISOString().slice(0, 10)); return out; };

/** A new, empty trip document. */
export function newTripDoc(title, start, end) {
  return { title, start, end, tz: '', defaultRate: 1, diet: '', route: '', tips: [], places: {},
    days: dayList(start, end).map((date, i) => ({ date, title: i === 0 ? 'Arrive' : `Day ${i + 1}`, stops: [] })),
    recommendations: [], reservations: [], budget: [], unbudgeted: [], todos: [], docs: [] };
}

/** The trip's route for the small sketch on trip cards: stop coordinates in day order (rounded, at most 80). */
function routeOf(doc) {
  const out = [];
  for (const d of doc.days || []) for (const s of d.stops || []) {
    const p = (doc.places || {})[s.place]; if (!p || p.world || s.status === 'claude') continue;
    const pt = [Math.round(p.lat * 1000) / 1000, Math.round(p.lng * 1000) / 1000];
    const last = out[out.length - 1]; if (!last || last[0] !== pt[0] || last[1] !== pt[1]) out.push(pt);
  }
  return out.slice(0, 80);
}
async function deleteTripFiles(env, tripId) {
  const { results } = await env.DB.prepare('SELECT file_id FROM tb_files WHERE trip_id = ?').bind(tripId).all();
  await Promise.all(results.map(f => env.SITE.delete(`file:${tripId}:${f.file_id}`)));
}

async function members(env, tripId) {
  const { results } = await env.DB.prepare(`SELECT u.user_id AS id, u.name, u.email, m.role, m.joined FROM tb_members m JOIN users u ON u.user_id = m.user_id
    WHERE m.trip_id = ? ORDER BY m.role = 'owner' DESC, m.joined`).bind(tripId).all();
  return results;
}
const roleOf = async (env, tripId, userId) => (await env.DB.prepare('SELECT role FROM tb_members WHERE trip_id = ? AND user_id = ?').bind(tripId, userId).first())?.role || null;

/* The person's FlightView data (flights, friends, push tokens, inbox) goes with the account: FlightView signs in with
   TripBook accounts, so ask it to delete, with the person's own session, before the account itself is gone. */
async function deleteFlightViewData(env, req) {
  const auth = req.headers.get('Authorization') || '';
  if (!env.FLIGHTVIEW || !/^Bearer\s/.test(auth)) return true; // local dev sign-in, or no FlightView bound
  try {
    const r = await env.FLIGHTVIEW.fetch(new Request('https://flightview/api/me', { method: 'DELETE', headers: { Authorization: auth, Accept: 'application/json' } }));
    if (r.ok) return true;
    // A FlightView that turns waitlisted accounts away (before it let them delete) holds nothing for them.
    if (r.status === 403 && (await r.json().catch(() => ({}))).waitlist) return true;
    console.error('FlightView DELETE /api/me', r.status);
  } catch (e) { console.error('FlightView DELETE /api/me', e.message); }
  return false;
}

/* AI agents connected over MCP (mcp/, worker.js): their OAuth grants, newest first. */
async function connectedAgents(env, userId) {
  const out = []; let cursor;
  do { const r = await env.OAUTH_PROVIDER.listUserGrants(String(userId), { cursor }); out.push(...r.items); cursor = r.cursor; } while (cursor && out.length < 200);
  return out.sort((a, b) => b.createdAt - a.createdAt).map(g => ({ id: g.id, name: g.metadata?.clientName || 'An AI agent', canAdd: (g.scope || []).includes('trips:write'), canEdit: (g.scope || []).includes('trips:edit'), connected: g.createdAt * 1000 }));
}
async function disconnectAgents(env, userId) {
  if (!env.OAUTH_PROVIDER) return;
  for (const a of await connectedAgents(env, userId)) await env.OAUTH_PROVIDER.revokeGrant(a.id, String(userId)).catch(e => console.error('revoke agent', e.message));
}

export async function deleteAccount(env, userId) {
  const { results } = await env.DB.prepare(`SELECT m.trip_id, m.role,
      (SELECT o.user_id FROM tb_members o WHERE o.trip_id = m.trip_id AND o.user_id <> ?1 ORDER BY o.role = 'editor' DESC, o.joined LIMIT 1) AS heir
    FROM tb_members m WHERE m.user_id = ?1`).bind(userId).all();
  const stmts = [];
  for (const t of results) {
    if (t.heir == null) { await deleteTripFiles(env, t.trip_id); stmts.push(env.DB.prepare('DELETE FROM tb_trips WHERE trip_id = ?').bind(t.trip_id)); }
    else if (t.role === 'owner') stmts.push(env.DB.prepare(`UPDATE tb_members SET role = 'owner' WHERE trip_id = ? AND user_id = ?`).bind(t.trip_id, t.heir));
  }
  stmts.push(env.DB.prepare('DELETE FROM tb_members WHERE user_id = ?').bind(userId));
  stmts.push(env.DB.prepare('DELETE FROM tb_invites WHERE created_by = ?').bind(userId));
  stmts.push(env.DB.prepare('DELETE FROM users WHERE user_id = ?').bind(userId));
  await env.DB.batch(stmts);
}

export async function handleApi(req, env, url) {
  if (url.pathname === '/api/diag/google-places') return googlePlacesDiag(req, env, url); // TEMPORARY: remove after checking the key
  const me = await authenticate(req, env);
  if (!me) return err(401, 'Please sign in');
  const path = url.pathname.replace(/\/+$/, '').split('/').slice(2); // after "/api"
  const M = req.method;
  const body = async () => { try { return await req.json(); } catch { return {}; } };

  if (path[0] === 'me') {
    if (path[1] === 'agents') {
      if (!env.OAUTH_PROVIDER) return M === 'GET' ? json({ agents: [], url: null }) : err(404, 'Not found');
      if (M === 'GET' && !path[2]) return json({ agents: await connectedAgents(env, me.userId), url: env.MCP_ORIGIN ? `${env.MCP_ORIGIN}/mcp` : null });
      if (M === 'DELETE' && path[2]) {
        const mine = (await connectedAgents(env, me.userId)).some(a => a.id === path[2]); if (!mine) return err(404, 'No such connection');
        await env.OAUTH_PROVIDER.revokeGrant(path[2], String(me.userId)); return json({ ok: true });
      }
      return err(405, 'Method not allowed');
    }
    if (M === 'GET') return json({ user: { id: me.userId, email: me.email, name: me.name, status: me.status, admin: me.admin } });
    if (M === 'DELETE' && !path[1]) {
      if (!(await deleteFlightViewData(env, req))) return err(502, "Your FlightView flights couldn't be deleted, so nothing was deleted yet; try again in a moment");
      await disconnectAgents(env, me.userId); await deleteAccount(env, me.userId); return json({ ok: true });
    }
    if (M === 'POST' && path[1] === 'signout-all') {
      await env.DB.prepare('UPDATE users SET sessions_after = ? WHERE user_id = ?').bind(Math.floor(Date.now() / 1000) * 1000, me.userId).run();
      await disconnectAgents(env, me.userId); // "everywhere" includes connected AI agents
      return json({ ok: true });
    }
  }
  // Waiting or declined: nothing else until an admin approves the account (auth.js, the waitlist).
  if (me.status !== 'active') return waitlisted(me);
  if (path[0] === 'admin' && path[1] === 'members') return adminMembers(env, me, M, path[2], await body());

  if (path[0] === 'invites' && path[1]) {
    const inv = await env.DB.prepare(`SELECT i.*, t.title, t.start_date, t.end_date, u.name AS by_name FROM tb_invites i JOIN tb_trips t ON t.trip_id = i.trip_id
      LEFT JOIN users u ON u.user_id = i.created_by WHERE i.code = ?`).bind(path[1]).first();
    if (!inv || inv.expires < Date.now()) return err(404, 'This invite link has expired or does not exist');
    if (M === 'GET' && !path[2]) return json({ title: inv.title, start: inv.start_date, end: inv.end_date, role: inv.role, invitedBy: inv.by_name, id: inv.trip_id, member: !!(await roleOf(env, inv.trip_id, me.userId)) });
    if (M === 'POST' && path[2] === 'accept') {
      const cur = await roleOf(env, inv.trip_id, me.userId);
      if (!cur) await env.DB.prepare('INSERT INTO tb_members (trip_id, user_id, role, joined) VALUES (?, ?, ?, ?)').bind(inv.trip_id, me.userId, inv.role, Date.now()).run();
      else if (ROLES[inv.role] > ROLES[cur]) await env.DB.prepare('UPDATE tb_members SET role = ? WHERE trip_id = ? AND user_id = ?').bind(inv.role, inv.trip_id, me.userId).run();
      return json({ id: inv.trip_id });
    }
  }

  // Apple Maps (MapKit JS) for the map, when the server has a MapKit key (mapkit.js).
  if (path[0] === 'mapkit-token' && M === 'GET') return mapkitConfigured(env) ? json(await mapkitToken(env)) : err(404, 'Apple Maps is not set up on this server');
  if (path[0] === 'photo' && M === 'GET') return photoSearch(url);
  if (path[0] === 'place-photo' && M === 'GET') return placePhoto(env, url);
  if (path[0] === 'place-search' && M === 'GET') {
    if (await limited(env, `places:${me.userId}`, 600, 3600e3)) return err(429, 'Too many place searches; try again in a while');
    return placeSearch(env, url);
  }

  if (path[0] !== 'trips') return err(404, 'Not found');

  if (!path[1]) {
    if (M === 'GET') {
      const { results } = await env.DB.prepare(`SELECT t.trip_id AS id, t.title, t.start_date AS start, t.end_date AS end, m.role, t.updated, t.data,
          (SELECT json_group_array(json_object('name', u.name, 'email', u.email)) FROM tb_members mm JOIN users u ON u.user_id = mm.user_id WHERE mm.trip_id = t.trip_id) AS members
        FROM tb_members m JOIN tb_trips t ON t.trip_id = m.trip_id WHERE m.user_id = ? ORDER BY t.start_date DESC`).bind(me.userId).all();
      return json({ trips: results.map(({ data, ...r }) => { const doc = JSON.parse(data); return { ...r, cover: doc.cover || null, route: routeOf(doc), members: JSON.parse(r.members || '[]') }; }) });
    }
    if (M === 'POST') {
      const b = await body();
      const title = String(b.title || '').trim().slice(0, 120);
      if (!title) return err(400, 'Give the trip a name');
      if (!isDate(b.start) || !isDate(b.end) || b.end < b.start) return err(400, 'Choose valid start and end dates');
      if (dayList(b.start, b.end).length > 90) return err(400, 'Trips can be up to 90 days long');
      const id = rid(8), now = Date.now();
      await env.DB.batch([
        env.DB.prepare('INSERT INTO tb_trips (trip_id, title, start_date, end_date, data, created_by, created, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .bind(id, title, b.start, b.end, JSON.stringify(newTripDoc(title, b.start, b.end)), me.userId, now, now),
        env.DB.prepare(`INSERT INTO tb_members (trip_id, user_id, role, joined) VALUES (?, ?, 'owner', ?)`).bind(id, me.userId, now)
      ]);
      return json({ id }, 201);
    }
    return err(405, 'Method not allowed');
  }

  const tripId = path[1];
  if (!/^[a-f0-9]{8,32}$/.test(tripId)) return err(404, 'Trip not found');
  const role = await roleOf(env, tripId, me.userId);
  if (!role) return err(404, 'Trip not found');
  const can = r => ROLES[role] >= ROLES[r];
  const sub = path[2];

  if (!sub) {
    if (M === 'GET') {
      const t = await env.DB.prepare('SELECT data, updated FROM tb_trips WHERE trip_id = ?').bind(tripId).first();
      return json({ id: tripId, trip: JSON.parse(t.data), updated: t.updated, role, members: await members(env, tripId), me: { id: me.userId, name: me.name, email: me.email } });
    }
    if (M === 'PATCH') {
      if (!can('editor')) return err(403, 'Only editors can change the trip');
      const b = await body(), t = await env.DB.prepare('SELECT data FROM tb_trips WHERE trip_id = ?').bind(tripId).first(), doc = JSON.parse(t.data);
      if (b.title != null) { const title = String(b.title).trim().slice(0, 120); if (!title) return err(400, 'Give the trip a name'); doc.title = title; }
      if (b.cover !== undefined) { // {url, credit, page} from Wikipedia/Commons, or null to clear
        const c = b.cover; doc.cover = c && /^https:\/\/(upload|thumb)\.wikimedia\.org\//.test(c.url || '') ? { url: String(c.url).slice(0, 600), credit: String(c.credit || '').slice(0, 120), page: String(c.page || '').slice(0, 300) } : null;
      }
      if (b.start != null || b.end != null) {
        const start = b.start ?? doc.start, end = b.end ?? doc.end;
        if (!isDate(start) || !isDate(end) || end < start || dayList(start, end).length > 90) return err(400, 'Choose valid dates (up to 90 days)');
        const old = new Map(doc.days.map(d => [d.date, d])), keep = new Set(dayList(start, end));
        doc.days = [...keep].map((date, i) => old.get(date) || { date, title: `Day ${i + 1}`, stops: [] });
        for (const d of old.values()) if (!keep.has(d.date) && d.stops.length) doc.days.push(d); // never drop days that have plans
        doc.days.sort((a, c) => a.date.localeCompare(c.date)); doc.start = start; doc.end = end;
      }
      await env.DB.prepare('UPDATE tb_trips SET title = ?, start_date = ?, end_date = ?, data = ?, updated = ? WHERE trip_id = ?')
        .bind(doc.title, doc.start, doc.end, JSON.stringify(doc), Date.now(), tripId).run();
      return json({ ok: true });
    }
    if (M === 'DELETE') {
      if (!can('owner')) return err(403, 'Only the owner can delete this trip');
      await deleteTripFiles(env, tripId);
      await env.DB.prepare('DELETE FROM tb_trips WHERE trip_id = ?').bind(tripId).run();
      return json({ ok: true });
    }
  }

  if (sub === 'leave' && M === 'POST') {
    const ms = await members(env, tripId);
    if (ms.length === 1) { await deleteTripFiles(env, tripId); await env.DB.prepare('DELETE FROM tb_trips WHERE trip_id = ?').bind(tripId).run(); return json({ ok: true, deleted: true }); }
    const stmts = [env.DB.prepare('DELETE FROM tb_members WHERE trip_id = ? AND user_id = ?').bind(tripId, me.userId)];
    if (role === 'owner' && !ms.some(m => m.role === 'owner' && m.id !== me.userId)) {
      const heir = ms.find(m => m.id !== me.userId && m.role === 'editor') || ms.find(m => m.id !== me.userId);
      stmts.push(env.DB.prepare(`UPDATE tb_members SET role = 'owner' WHERE trip_id = ? AND user_id = ?`).bind(tripId, heir.id));
    }
    await env.DB.batch(stmts); return json({ ok: true });
  }

  if (sub === 'members' && path[3]) {
    if (!can('owner')) return err(403, 'Only the owner can manage tripmates');
    const uid = Number(path[3]); if (uid === me.userId) return err(400, 'Use "Leave trip" for yourself');
    if (M === 'DELETE') { await env.DB.prepare('DELETE FROM tb_members WHERE trip_id = ? AND user_id = ?').bind(tripId, uid).run(); return json({ ok: true }); }
    if (M === 'PATCH') {
      const r = (await body()).role; if (!ROLES[r]) return err(400, 'Unknown role');
      await env.DB.prepare('UPDATE tb_members SET role = ? WHERE trip_id = ? AND user_id = ?').bind(r, tripId, uid).run(); return json({ ok: true });
    }
  }

  if (sub === 'invites' && M === 'POST') {
    if (!can('editor')) return err(403, 'Only editors can invite people');
    const r = (await body()).role === 'viewer' ? 'viewer' : 'editor', code = rid(10);
    await env.DB.prepare('INSERT INTO tb_invites (code, trip_id, role, created_by, created, expires) VALUES (?, ?, ?, ?, ?, ?)')
      .bind(code, tripId, r, me.userId, Date.now(), Date.now() + 30 * 864e5).run();
    return json({ code, role: r, url: `${url.origin}/join/${code}` }, 201);
  }

  if (sub === 'state') {
    if (M === 'GET' && !path[3]) {
      const since = Number(url.searchParams.get('since')) || 0;
      const { results } = await env.DB.prepare('SELECT device, by_name AS by, data, updated FROM tb_states WHERE trip_id = ? AND updated > ? ORDER BY updated').bind(tripId, since).all();
      return json({ states: results.map(r => ({ ...r, data: JSON.parse(r.data) })), now: Date.now() });
    }
    if (M === 'PUT' && path[3]) {
      if (!can('editor')) return err(403, 'Viewers cannot make changes');
      if (!/^[A-Za-z0-9_-]{6,64}$/.test(path[3])) return err(400, 'bad device');
      const raw = await req.text(); if (raw.length > MAX_STATE) return err(413, 'Too large');
      let b; try { b = JSON.parse(raw); } catch { return err(400, 'bad json'); }
      if (!b || typeof b.data !== 'object') return err(400, 'data is required');
      const updated = Date.now();
      await env.DB.prepare(`INSERT INTO tb_states (trip_id, device, user_id, by_name, data, updated) VALUES (?, ?, ?, ?, ?, ?)
        ON CONFLICT (trip_id, device) DO UPDATE SET user_id = excluded.user_id, by_name = excluded.by_name, data = excluded.data, updated = excluded.updated`)
        .bind(tripId, path[3], me.userId, me.name || '', JSON.stringify(b.data), updated).run();
      return json({ ok: true, updated });
    }
  }

  if (sub === 'docs' && path[3] && M === 'GET') {
    if (!/^[\w.-]{1,80}$/.test(path[3])) return err(404, 'Not found');
    const pdf = await env.SITE.get(`doc:${tripId}:${path[3]}`, 'arrayBuffer');
    if (!pdf) return err(404, 'Document not found');
    return new Response(pdf, { headers: fileHeaders('application/pdf', path[3] + '.pdf') });
  }

  if (sub === 'files') {
    const fid = path[3];
    if (!fid && M === 'GET') {
      const { results } = await env.DB.prepare('SELECT file_id AS id, name, type, size, res, by_name AS by, created FROM tb_files WHERE trip_id = ? ORDER BY created DESC').bind(tripId).all();
      return json({ files: results.map(f => ({ ...f, type: safeType(f.type) })) });
    }
    if (!fid && M === 'POST') {
      if (!can('editor')) return err(403, 'Viewers cannot add files');
      const name = String(url.searchParams.get('name') || 'file').replace(/[\/\\\0]/g, '').slice(0, 120) || 'file';
      const res = String(url.searchParams.get('res') || '').slice(0, 64);
      const type = safeType(req.headers.get('Content-Type'));
      const len = Number(req.headers.get('Content-Length') || 0); if (len > MAX_FILE) return err(413, 'Files can be up to 20 MB');
      if (await limited(env, `upload:${me.userId}`, 200, 864e5)) return err(429, 'That is a lot of files for one day; try again tomorrow');
      const used = (await env.DB.prepare('SELECT COALESCE(SUM(size), 0) AS n FROM tb_files WHERE trip_id = ?').bind(tripId).first())?.n || 0;
      if (used + Math.max(len, 0) > MAX_TRIP_FILES) return err(413, 'This trip has 1 GB of files already; delete some first');
      const bytes = await req.arrayBuffer(); if (!bytes.byteLength) return err(400, 'Empty file'); if (bytes.byteLength > MAX_FILE) return err(413, 'Files can be up to 20 MB');
      if (used + bytes.byteLength > MAX_TRIP_FILES) return err(413, 'This trip has 1 GB of files already; delete some first');
      const id = rid(8), now = Date.now();
      await env.SITE.put(`file:${tripId}:${id}`, bytes);
      await env.DB.prepare('INSERT INTO tb_files (file_id, trip_id, name, type, size, res, by_user, by_name, created) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
        .bind(id, tripId, name, type, bytes.byteLength, res, me.userId, me.name || '', now).run();
      return json({ id, name, type, size: bytes.byteLength, res, by: me.name || '', created: now }, 201);
    }
    if (fid && /^[a-f0-9]{8,32}$/.test(fid)) {
      const f = await env.DB.prepare('SELECT * FROM tb_files WHERE trip_id = ? AND file_id = ?').bind(tripId, fid).first();
      if (!f) return err(404, 'File not found');
      if (M === 'GET') {
        const bytes = await env.SITE.get(`file:${tripId}:${fid}`, 'arrayBuffer'); if (!bytes) return err(404, 'File not found');
        return new Response(bytes, { headers: fileHeaders(f.type, f.name) }); // f.type may predate safeType: re-checked here
      }
      if (M === 'DELETE') {
        if (!can('editor')) return err(403, 'Viewers cannot delete files');
        await env.SITE.delete(`file:${tripId}:${fid}`);
        await env.DB.prepare('DELETE FROM tb_files WHERE file_id = ?').bind(fid).run();
        return json({ ok: true });
      }
    }
  }

  if (sub === 'assist' && M === 'POST') {
    if (await limited(env, `assist:${me.userId}`, 60, 3600e3)) return err(429, 'That is a lot of questions for one hour; try again a little later');
    return assist(env, tripId, me, await body());
  }
  if (sub === 'flightview' && M === 'GET') { if (!can('editor')) return err(403, 'Viewers cannot add reservations'); return flightviewFlights(env, req, tripId); }
  if (sub === 'extract' && M === 'POST') {
    if (!can('editor')) return err(403, 'Viewers cannot add reservations');
    if (await limited(env, `extract:${me.userId}`, 40, 3600e3)) return err(429, 'That is a lot of confirmations for one hour; try again a little later');
    return extract(env, tripId, req, url);
  }

  return err(404, 'Not found');
}

/* ---------- Trip assistant (Gemini) ---------- */
const ASSIST_MODEL = 'gemini-flash-latest'; // Google's current Flash model (older pinned versions get retired for new keys)
/* Merge every device's changes the way the app does (union by id, newest wins, deletions win) for the assistant. */
async function mergedState(env, tripId) {
  const { results } = await env.DB.prepare('SELECT data FROM tb_states WHERE trip_id = ? ORDER BY updated').bind(tripId).all();
  const E = { stops: {}, places: [], reservations: [], dayTitles: {}, notes: { text: '', at: 0 }, deleted: new Set() };
  const byId = (list, add) => { const m = new Map(list.map(x => [x.id, x])); for (const x of add || []) { if (!x?.id) continue; const c = m.get(x.id); if (!c || (x.upd || x.at || 0) >= (c.upd || c.at || 0)) m.set(x.id, x); } return [...m.values()]; };
  for (const r of results) {
    let o; try { o = JSON.parse(r.data); } catch { continue; }
    (o.deleted || []).forEach(id => E.deleted.add(id));
    for (const [d, list] of Object.entries(o.stops || {})) E.stops[d] = byId(E.stops[d] || [], list);
    E.places = byId(E.places, o.places); E.reservations = byId(E.reservations, o.reservations);
    for (const [k, v] of Object.entries(o.dayTitles || {})) if (!E.dayTitles[k] || (v.at || 0) > (E.dayTitles[k].at || 0)) E.dayTitles[k] = v;
    if ((o.notes?.at || 0) >= E.notes.at && o.notes?.text != null) E.notes = o.notes;
  }
  const live = x => !E.deleted.has(x.id);
  for (const d of Object.keys(E.stops)) E.stops[d] = E.stops[d].filter(live);
  E.places = E.places.filter(live); E.reservations = E.reservations.filter(live);
  return E;
}
function tripContext(doc, E) {
  const lines = [`Trip: ${doc.title} (${doc.start} to ${doc.end}).`];
  if (doc.diet) lines.push(`Travellers' diet: ${doc.diet}.`);
  const P = doc.places || {};
  for (const d of doc.days || []) {
    const fmt = s => `${s.time ? s.time + ' ' : ''}${s.title}${P[s.place] ? ' @ ' + P[s.place].name : s.addr ? ' @ ' + s.addr : ''}${s.note ? ' (' + s.note.slice(0, 120) + ')' : ''}`;
    const all = [...(d.stops || []), ...(E.stops[d.date] || [])];
    const planned = all.filter(s => s.status !== 'claude' && !s.ai).map(fmt), ideas = all.filter(s => s.status === 'claude' || s.ai).map(s => s.title);
    lines.push(`${d.date} ${E.dayTitles[d.date]?.t || d.title || ''}: ${planned.join('; ') || 'nothing planned'}${ideas.length ? ' [already suggested: ' + ideas.join('; ') + ']' : ''}`);
  }
  const res = [...(doc.reservations || []), ...E.reservations].map(r => `${r.title}${r.when ? ' (' + r.when + ')' : r.checkin ? ' (' + r.checkin + ' to ' + r.checkout + ')' : ''}${r.address ? ' at ' + r.address : ''}`);
  if (res.length) lines.push('Bookings: ' + res.join('; '));
  const wish = E.places.map(p => p.name); if (wish.length) lines.push('Saved places to visit: ' + wish.join('; '));
  if (E.notes.text) lines.push('Trip notes: ' + E.notes.text.slice(0, 1500));
  return lines.join('\n').slice(0, 16000);
}
async function assist(env, tripId, me, b) {
  if (!env.GEMINI_API_KEY) return err(503, "TripBook assistant isn't set up yet");
  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
    .map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: String(m.text || '').slice(0, 2000) }] }))
    .filter(m => m.parts[0].text);
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return err(400, 'Ask a question');
  const t = await env.DB.prepare('SELECT data FROM tb_trips WHERE trip_id = ?').bind(tripId).first();
  const extra = await mergedState(env, tripId);
  const system = `You help ${me.name || 'a traveller'} and their tripmates plan and enjoy one trip. Be concise and practical: short paragraphs or a few bullet lines, no headings, no emoji. ` +
    `Ground answers in the trip below; say so when something is not in it rather than guessing times, prices or opening hours. ` +
    `When you suggest specific places to visit or eat, also list each in "places" with its name, the town or neighbourhood it is in, and one short reason. ` +
    `Never invent booking details.\n\n` + tripContext(JSON.parse(t.data), extra);
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${ASSIST_MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system }] }, contents: msgs,
      generationConfig: { temperature: 0.6, maxOutputTokens: 2400, responseMimeType: 'application/json',
        responseSchema: { type: 'OBJECT', required: ['answer'], properties: {
          answer: { type: 'STRING' },
          places: { type: 'ARRAY', items: { type: 'OBJECT', required: ['name'], properties: { name: { type: 'STRING' }, area: { type: 'STRING' }, why: { type: 'STRING' } } } } } } }
    })
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('assist', r.status, JSON.stringify(out).slice(0, 300)); return err(502, 'TripBook assistant is unavailable right now; try again'); }
  let parsed = {}; try { parsed = JSON.parse(out.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}'); } catch {}
  if (!parsed.answer) return err(502, 'TripBook assistant had no answer; try rephrasing');
  return json({ answer: String(parsed.answer).slice(0, 6000), places: (parsed.places || []).slice(0, 8) });
}

/* Wikipedia photo candidates for a place name. Wikimedia asks API clients to identify themselves, which browsers can't do,
   so lookups go through here with a proper User-Agent and are cached at the edge for everyone. The client picks the match. */
async function photoSearch(url) {
  const q = (url.searchParams.get('q') || '').slice(0, 120).trim(), size = Math.min(1280, Math.max(100, +url.searchParams.get('size') || 400));
  if (!q) return err(400, 'Missing q');
  const key = new Request(`https://tripbook-photo.cache/${size}/${encodeURIComponent(q.toLowerCase())}`), cache = caches.default;
  const hit = await cache.match(key); if (hit) return hit;
  const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=4&gsrsearch=${encodeURIComponent(q)}&prop=pageimages|description|coordinates&piprop=thumbnail&pithumbsize=${size}`,
    { headers: { 'User-Agent': 'TripBook/1.0 (private trip planner; https://tripbook.rohandighe1.workers.dev)' } });
  if (!r.ok) return err(502, 'Photo lookup failed');
  const j = await r.json().catch(() => null); if (!j) return err(502, 'Photo lookup failed');
  const pages = Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index)
    .map(p => ({ title: p.title, src: p.thumbnail?.source?.replace(/\?.*$/, '') || null, desc: p.description || '', lat: p.coordinates?.[0]?.lat ?? null, lng: p.coordinates?.[0]?.lon ?? null }));
  const res = new Response(JSON.stringify({ pages }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=2592000' } });
  await cache.put(key, res.clone()); return res;
}

/* Photos for a place, for the apps' cards, best first:
   1. Wikipedia: a page whose title has most of the place's distinctive words (generic ones like "lodge", "beach" or
      "dinner" don't count), that isn't about a person, a band, a film or the like, and, when we know where the place
      is, that is itself located within 50 km of it;
   2. Google Places, when GOOGLE_PLACES_KEY is set (a Maps Platform key with Places API (New) enabled): the place's
      own photo, found by a text search near it. Asked only when 1 finds nothing;
   3. Wikimedia Commons: photos taken within ~800 m of the place whose title or description names it (so a grave or a
      police dog next door doesn't stand in for a hotel), leaving out portraits and pictures of people;
   4. Openverse (openly licensed photos), when nothing else has one, matched strictly by name (openversePhotos).
   ?q=<name>&lat=&lng=. Returns { photo, photos: [{ src, title, desc, credit, page, from }] } (photo = photos[0]; the
   apps offer the others as "Another photo"). Cached at the edge: 30 days, 7 with a Google photo (its address
   expires), and a day for none, so a key added later takes effect. */
const UA = { 'User-Agent': 'TripBook/1.0 (private trip planner; https://tripbook.rohandighe1.workers.dev)' };
const GENERIC = new Set(('hotel house villa guest guesthouse lodge camp safari resort inn suites apartment apartments airbnb international airport national the and ' +
  'restaurant cafe coffee bar pub dinner lunch breakfast brunch drinks market museum gallery tour tours trip drive game walk hike beach park garden gardens ' +
  'check stay night day morning afternoon evening visit flight transfer pickup shuttle station centre center city town village area road street ' +
  'point view lookout bay island mountain river lake falls reserve wine tasting farm estate spa shop shopping mall').split(' '));
const NOT_A_PLACE = /\b(born|died|\(?\d{4}\s*[–-]\s*\d{4}\)?|actor|actress|singer|rapper|politician|footballer|cricketer|rugby|player|athlete|musician|writer|author|poet|painter|businessman|businesswoman|surname|given name|family name|disambiguation|band|album|song|single|film|movie|novel|television|tv series|sitcom|video game|character|company|brand|software|ship|aircraft type|racehorse|politician)\b/i;
const kmBetween = (a, b) => { const R = 6371, t = Math.PI / 180, dLa = (b.lat - a.lat) * t, dLo = (b.lng - a.lng) * t; const x = Math.sin(dLa / 2) ** 2 + Math.cos(a.lat * t) * Math.cos(b.lat * t) * Math.sin(dLo / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
const distinctive = q => [...new Set(q.toLowerCase().split(/[^a-z0-9à-ÿ]+/).filter(w => w.length > 2 && !GENERIC.has(w)))];
async function placePhoto(env, url) {
  const q = (url.searchParams.get('q') || '').slice(0, 120).trim(); if (!q) return err(400, 'Missing q');
  const lat = parseFloat(url.searchParams.get('lat')), lng = parseFloat(url.searchParams.get('lng')), near = isFinite(lat) && isFinite(lng) ? { lat, lng } : null;
  const key = new Request(`https://tripbook-photo.cache/v6/${encodeURIComponent(q.toLowerCase())}@${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}`), cache = caches.default;
  const hit = await cache.match(key); if (hit) return hit;
  // A source that fails (an error, a timeout, Google over its quota) doesn't make the place "photo-less": if nothing was
  // found and anything failed, the answer says retry and isn't cached, here or in the apps, so the next look asks again.
  let photos = [], failed = false;
  const ask = async f => { try { photos.push(...await f()); } catch { failed = true; } };
  await ask(() => wikipediaPhotos(q, near));
  if (!photos.length && env.GOOGLE_PLACES_KEY && (near || distinctive(q).length >= 2)) await ask(() => googlePhotos(env.GOOGLE_PLACES_KEY, q, near));
  if (near && !photos.length) await ask(() => commonsPhotos(q, near));
  if (!photos.length) await ask(() => openversePhotos(q));
  photos = photos.slice(0, 8);
  if (!photos.length && failed) { // kept 10 minutes here (so a busy source isn't asked over and over), never in the apps
    const res = new Response(JSON.stringify({ photo: null, photos: [], retry: true }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=600' } });
    await cache.put(key, res.clone()); return res;
  }
  const age = !photos.length ? 86400 : photos.some(p => p.from === 'google') ? 7 * 86400 : 30 * 86400;
  const res = new Response(JSON.stringify({ photo: photos[0] || null, photos }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${age}` } });
  await cache.put(key, res.clone()); return res;
}
/* Place search for the apps' "Add a place" and booking address boxes: Google Places (Text Search, New) when
   GOOGLE_PLACES_KEY is set, which knows the wineries, restaurants and guesthouses OpenStreetMap often doesn't. Near the
   trip when the app says where (lat/lng: a 50 km bias, not a limit). ?q=&lat=&lng=. Returns { results: [{ name, addr,
   lat, lng, tags, gid }] }, or { results: [], google: false } without a key (the apps then use OpenStreetMap alone).
   Cached at the edge for a week. */
export async function googlePlaces(apiKey, q, near, max = 6) {
  const body = { textQuery: q, maxResultCount: max, languageCode: 'en', ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 50000 } } } : {}) };
  const r = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', body: JSON.stringify(body), signal: AbortSignal.timeout(5000),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'places.id,places.displayName,places.formattedAddress,places.location,places.primaryTypeDisplayName' } });
  if (!r.ok) throw new Error(`Google search ${r.status}`);
  return ((await r.json()).places || []).filter(p => p.location).map(p => ({ name: p.displayName?.text || q, addr: (p.formattedAddress || '').split(',').slice(0, 3).join(',').trim(),
    lat: Math.round(p.location.latitude * 1e6) / 1e6, lng: Math.round(p.location.longitude * 1e6) / 1e6, tags: p.primaryTypeDisplayName?.text || '', gid: p.id }));
}
async function placeSearch(env, url) {
  const q = (url.searchParams.get('q') || '').slice(0, 120).trim(); if (q.length < 2) return json({ results: [] });
  if (!env.GOOGLE_PLACES_KEY) return json({ results: [], google: false });
  const lat = parseFloat(url.searchParams.get('lat')), lng = parseFloat(url.searchParams.get('lng')), near = isFinite(lat) && isFinite(lng) ? { lat, lng } : null;
  const key = new Request(`https://tripbook-places.cache/v1/${encodeURIComponent(q.toLowerCase())}@${near ? near.lat.toFixed(1) + ',' + near.lng.toFixed(1) : ''}`), cache = caches.default;
  const hit = await cache.match(key); if (hit) return hit;
  let results; try { results = await googlePlaces(env.GOOGLE_PLACES_KEY, q, near); } catch (e) { return err(502, 'Place search is unavailable right now'); }
  const res = new Response(JSON.stringify({ results }), { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=604800' } });
  await cache.put(key, new Response(res.clone().body, { headers: { 'Content-Type': 'application/json', 'Cache-Control': 'public, max-age=604800' } })); return res;
}
/* 4. Openverse (openly licensed photos, mostly from Flickr; no key needed), for the hotels, restaurants and tours that
   Wikipedia and Commons don't have. Openverse has no locations, so a match must name the place outright: every one of
   its distinctive words, as whole words in the photo's title, and at least two of them unless the one is long and
   unusual (a proper name like "Babylonstoren"). So "Stay at friends" or "Easy first evening" find nothing rather than
   someone else's photo. Landscape-ish photos at least 600 px wide; credited with the photographer and licence. */
async function openversePhotos(q) {
  const words = distinctive(q); if (words.length < 2 && !(words[0]?.length >= 8)) return [];
  const r = await fetch(`https://api.openverse.org/v1/images/?q=${encodeURIComponent(q)}&page_size=12&mature=false`, { headers: UA });
  if (!r.ok) throw new Error(`Openverse ${r.status}`);
  const j = await r.json(), esc = w => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const whole = (t, w) => new RegExp(`(^|[^a-z0-9à-ÿ])${esc(w)}($|[^a-z0-9à-ÿ])`, 'i').test(t);
  return (j.results || []).filter(x => x.url && (x.width || 0) >= 600 && (x.width || 0) >= (x.height || 0) * 0.9 && words.every(w => whole(String(x.title || '').toLowerCase(), w)))
    .slice(0, 3).map(x => ({ src: x.url, title: String(x.title || q).slice(0, 120), desc: '', from: 'openverse', page: x.foreign_landing_url || '',
      credit: `${x.creator ? String(x.creator).slice(0, 60) + ' · ' : ''}${x.source === 'flickr' ? 'Flickr' : 'Openverse'}${x.license ? ` (CC ${String(x.license).toUpperCase()})` : ''}` }));
}
async function wikipediaPhotos(q, near) {
  const words = distinctive(q); if (!words.length) return []; // "Lodge", "Beach walk": nothing to tell the place apart by
  const r = await fetch(`https://en.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=6&gsrsearch=${encodeURIComponent(q)}&prop=pageimages|description|coordinates&piprop=thumbnail&pithumbsize=960`, { headers: UA });
  const j = await r.json(), need = Math.max(1, Math.ceil(words.length / 2));
  return Object.values(j.query?.pages || {}).sort((a, b) => a.index - b.index).filter(p => {
    if (!p.thumbnail?.source) return false;
    const t = p.title.toLowerCase(); if (words.filter(w => t.includes(w)).length < need) return false;
    if (NOT_A_PLACE.test(`${p.title} ${p.description || ''}`)) return false;
    const c = p.coordinates?.[0];
    return near ? !!c && kmBetween(near, { lat: c.lat, lng: c.lon }) < 50 : true;
  }).slice(0, 2).map(p => ({ src: p.thumbnail.source.replace(/\?.*$/, ''), title: p.title, desc: p.description || '', credit: 'Wikipedia', page: `https://en.wikipedia.org/wiki/${encodeURIComponent(p.title.replace(/ /g, '_'))}`, from: 'wikipedia' }));
}
async function commonsPhotos(q, near) {
  const words = distinctive(q); if (!words.length) return [];
  const r = await fetch(`https://commons.wikimedia.org/w/api.php?action=query&format=json&generator=geosearch&ggsnamespace=6&ggsradius=800&ggslimit=25&ggscoord=${near.lat}|${near.lng}&prop=imageinfo&iiprop=url|size|mime|extmetadata&iiurlwidth=960`, { headers: UA });
  const j = await r.json(), meta = i => `${i.extmetadata?.Categories?.value || ''} ${i.extmetadata?.ImageDescription?.value || ''}`.replace(/<[^>]+>/g, ' ');
  return Object.values(j.query?.pages || {}).map(p => ({ p, i: p.imageinfo?.[0] }))
    .filter(({ i }) => i && /jpeg/.test(i.mime) && i.width >= 800 && i.width >= i.height * 0.9 && i.thumburl)
    .filter(({ p, i }) => words.some(w => `${p.title} ${meta(i)}`.toLowerCase().includes(w)))
    .filter(({ p, i }) => !/map|plan|logo|diagram|sign\b|coat of arms|flag|interior|\bcar\b|portrait|selfie|person|\bman\b|\bwoman\b|wedding/i.test(`${p.title} ${meta(i)}`) && !/^File:[A-Z][a-z]+ [A-Z][a-z]+( \d+)?\.\w+$/.test(p.title)) // "File:Jane Smith.jpg" is usually a person
    .sort((a, b) => (a.p.index ?? 0) - (b.p.index ?? 0)).slice(0, 6)
    .map(({ p, i }) => { const by = (i.extmetadata?.Artist?.value || '').replace(/<[^>]+>/g, '').trim().slice(0, 60);
      return { src: i.thumburl, title: p.title.replace(/^File:|\.\w+$/g, ''), desc: '', credit: by ? `${by} · Wikimedia Commons` : 'Wikimedia Commons', page: i.descriptionurl, from: 'commons' }; });
}
async function googlePhotos(apiKey, q, near) {
  const body = { textQuery: q, maxResultCount: 1, ...(near ? { locationBias: { circle: { center: { latitude: near.lat, longitude: near.lng }, radius: 5000 } } } : {}) };
  const s = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', body: JSON.stringify(body),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': apiKey, 'X-Goog-FieldMask': 'places.displayName,places.photos' } });
  if (!s.ok) throw new Error(`Google search ${s.status}`); // over quota, a bad key, Google down: a failure, not "no photo"
  const found = await s.json(), place = found.places?.[0], ph = place?.photos?.[0]; if (!ph) return [];
  const mr = await fetch(`https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=960&skipHttpRedirect=true&key=${apiKey}`);
  if (!mr.ok) throw new Error(`Google photo ${mr.status}`);
  const m = await mr.json(); if (!m.photoUri) throw new Error('Google photo without an address');
  const by = ph.authorAttributions?.[0];
  return [{ src: m.photoUri, title: place.displayName?.text || q, desc: '', credit: by?.displayName ? `${by.displayName} · Google` : 'Google', page: by?.uri || '', from: 'google', at: Date.now() }]; // at: Google's photo addresses expire, so the apps ask again after a week
}

/* TEMPORARY diagnostic for GOOGLE_PLACES_KEY: runs one Google Places lookup and reports what Google answered (statuses
   and error messages; never the key). Only with the X-Diag-Token header matching the DIAG_TOKEN secret; without that
   secret it doesn't exist. Remove this and the DIAG_TOKEN secret once the key works. */
async function googlePlacesDiag(req, env, url) {
  const given = req.headers.get('X-Diag-Token') || '', want = env.DIAG_TOKEN || '';
  const a = new TextEncoder().encode(given), b = new TextEncoder().encode(want);
  let same = want.length >= 32 && a.length === b.length; for (let i = 0; i < a.length && i < b.length; i++) same &= a[i] === b[i];
  if (!same) return err(404, 'Not found');
  if (url.searchParams.get('search')) return json({ results: await googlePlaces(env.GOOGLE_PLACES_KEY, url.searchParams.get('search'), url.searchParams.get('lat') ? { lat: +url.searchParams.get('lat'), lng: +url.searchParams.get('lng') } : null) });
  if (url.searchParams.get('pipeline')) { // each source on its own, uncached, as placePhoto would ask them
    const q = (url.searchParams.get('q') || '').slice(0, 120), lat = parseFloat(url.searchParams.get('lat')), lng = parseFloat(url.searchParams.get('lng')), near = isFinite(lat) && isFinite(lng) ? { lat, lng } : null;
    const run = async f => { try { return (await f()).map(p => `${p.from || ''} ${p.title || ''}`.slice(0, 80)); } catch (e) { return ['error: ' + (e.message || e)]; } };
    const cached = await caches.default.match(new Request(`https://tripbook-photo.cache/v6/${encodeURIComponent(q.toLowerCase())}@${near ? near.lat.toFixed(2) + ',' + near.lng.toFixed(2) : ''}`));
    return json({ q, near, cachedNow: cached ? (await cached.json()).photos.map(p => p.from) : null, googleEligible: !!(near || distinctive(q).length >= 2),
      wikipedia: await run(() => wikipediaPhotos(q, near)), commons: near ? await run(() => commonsPhotos(q, near)) : 'not asked (no location)',
      google: await run(() => googlePhotos(env.GOOGLE_PLACES_KEY, q, near)), openverse: await run(() => openversePhotos(q)) });
  }
  const key = env.GOOGLE_PLACES_KEY || '', q = (url.searchParams.get('q') || 'Foxcroft restaurant Constantia Cape Town').slice(0, 120);
  const out = { keySet: !!key, keyLength: key.length, keyLooksLikeGoogle: /^AIza[0-9A-Za-z_-]{35}$/.test(key), keyHasWhitespace: /\s/.test(key) };
  if (!key) return json(out);
  const s = await fetch('https://places.googleapis.com/v1/places:searchText', { method: 'POST', body: JSON.stringify({ textQuery: q, maxResultCount: 1 }),
    headers: { 'Content-Type': 'application/json', 'X-Goog-Api-Key': key, 'X-Goog-FieldMask': 'places.displayName,places.photos' } });
  const sj = await s.json().catch(() => ({}));
  out.search = { status: s.status, error: sj.error ? { status: sj.error.status, message: sj.error.message, reason: sj.error.details?.find(d => d.reason)?.reason } : undefined,
    place: sj.places?.[0]?.displayName?.text, photos: sj.places?.[0]?.photos?.length || 0 };
  const ph = sj.places?.[0]?.photos?.[0];
  if (ph) {
    const m = await fetch(`https://places.googleapis.com/v1/${ph.name}/media?maxWidthPx=960&skipHttpRedirect=true&key=${encodeURIComponent(key)}`);
    const mj = await m.json().catch(() => ({}));
    out.media = { status: m.status, gotPhoto: !!mj.photoUri, error: mj.error ? { status: mj.error.status, message: mj.error.message } : undefined };
  }
  return json(out);
}

/* ---------- Reading booking confirmations ---------- */
const MAX_EXTRACT = 15 * 1024 * 1024;
const bytesToBin = u8 => { let out = ''; for (let i = 0; i < u8.length; i += 0x8000) out += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000)); return out; };
const binToBytes = bin => { const u8 = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u8[i] = bin.charCodeAt(i) & 255; return u8; };
const toB64 = u8 => btoa(bytesToBin(u8));
const decodeText = (u8, charset) => { try { return new TextDecoder(charset || 'utf-8').decode(u8); } catch { return new TextDecoder().decode(u8); } };
const qp = bin => bin.replace(/=\r?\n/g, '').replace(/=([0-9A-F]{2})/gi, (_, h) => String.fromCharCode(parseInt(h, 16)));
const headerWords = v => v.replace(/=\?([^?]+)\?([BQ])\?([^?]*)\?=/gi, (_, cs, enc, txt) => decodeText(binToBytes(enc.toUpperCase() === 'B' ? atob(txt) : qp(txt.replace(/_/g, ' '))), cs));
const htmlText = h => h.replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ').replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n').replace(/<[^>]+>/g, ' ')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(+n)).replace(/&[a-z]+;/g, ' ')
  .replace(/[ \t]+/g, ' ').replace(/\n\s*\n+/g, '\n').trim();

/* A small MIME reader for saved emails: headers, the readable text, and PDF or image attachments. */
function parseEmail(bin) {
  const out = { headers: {}, text: [], html: [], files: [] };
  const walk = (part, depth) => {
    if (depth > 6) return;
    const cut = part.search(/\r?\n\r?\n/); const head = cut < 0 ? part : part.slice(0, cut), body = cut < 0 ? '' : part.slice(cut).replace(/^\r?\n\r?\n/, '');
    const H = {}; head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/).forEach(l => { const i = l.indexOf(':'); if (i > 0) H[l.slice(0, i).trim().toLowerCase()] = l.slice(i + 1).trim(); });
    if (depth === 0) out.headers = H;
    const ct = (H['content-type'] || 'text/plain').toLowerCase(), cte = (H['content-transfer-encoding'] || '').toLowerCase();
    const boundary = /boundary="?([^";]+)"?/i.exec(H['content-type'] || '')?.[1];
    if (ct.startsWith('multipart/') && boundary) {
      body.split('--' + boundary).slice(1).forEach(p => { if (!p.startsWith('--')) walk(p.replace(/^\r?\n/, ''), depth + 1); });
      return;
    }
    if (ct.startsWith('message/rfc822')) return walk(body, depth + 1);
    const raw = cte === 'base64' ? (() => { try { return atob(body.replace(/\s+/g, '')); } catch { return ''; } })() : cte === 'quoted-printable' ? qp(body) : body;
    const charset = /charset="?([^";]+)"?/i.exec(H['content-type'] || '')?.[1];
    if (ct.startsWith('text/plain') && !/attachment/i.test(H['content-disposition'] || '')) out.text.push(decodeText(binToBytes(raw), charset));
    else if (ct.startsWith('text/html')) out.html.push(decodeText(binToBytes(raw), charset));
    else if (/application\/pdf|image\/(png|jpe?g|webp|heic)/.test(ct) || /\.pdf"?$/i.test(H['content-disposition'] || '')) out.files.push({ mime: ct.startsWith('image/') ? ct.split(';')[0] : 'application/pdf', data: binToBytes(raw) });
  };
  walk(bin, 0);
  return out;
}

async function extract(env, tripId, req, url) {
  if (!env.GEMINI_API_KEY) return err(503, "Reading confirmations isn't set up yet");
  const name = (url.searchParams.get('name') || 'file').slice(0, 200);
  const buf = new Uint8Array(await req.arrayBuffer());
  if (!buf.length) return err(400, 'The file is empty');
  if (buf.length > MAX_EXTRACT) return err(413, 'That file is over 15 MB');
  const type = (req.headers.get('Content-Type') || '').toLowerCase();
  const isPdf = type.includes('pdf') || /\.pdf$/i.test(name) || bytesToBin(buf.subarray(0, 5)) === '%PDF-';
  const isImg = /^image\/(png|jpe?g|webp|heic|heif)/.test(type);
  const parts = [];
  if (isPdf) parts.push({ inline_data: { mime_type: 'application/pdf', data: toB64(buf) } });
  else if (isImg) parts.push({ inline_data: { mime_type: type.split(';')[0], data: toB64(buf) } });
  else {
    const mail = parseEmail(bytesToBin(buf)), h = mail.headers;
    const text = (mail.text.join('\n').trim() || htmlText(mail.html.join('\n'))).slice(0, 60000);
    parts.push({ text: `Email\nFrom: ${headerWords(h.from || '')}\nDate: ${h.date || ''}\nSubject: ${headerWords(h.subject || '')}\n\n${text || '(no text)'}` });
    let size = 0; for (const f of mail.files) { size += f.data.length; if (size > MAX_EXTRACT) break; parts.push({ inline_data: { mime_type: f.mime, data: toB64(f.data) } }); }
    if (!text && !mail.files.length) return err(400, 'That doesn’t look like a PDF or a saved email');
  }
  const t = await env.DB.prepare('SELECT start_date, end_date FROM tb_trips WHERE trip_id = ?').bind(tripId).first();
  const prompt = `Read this travel confirmation and return every booking in it, for a trip from ${t.start_date} to ${t.end_date} (use these dates to work out years). ` +
    `One booking per reservation: a flight booking with several legs is one booking with a segment for each leg. ` +
    `kind is one of flight, lodging, car (rental car), transfer (shuttle, taxi, train, ferry, bus), activity (tours, tickets, safaris, events), food (restaurants), other. ` +
    `title is short, like "Harfield Guest Villa", "United · SFO → CPT", "Hertz rental car", "La Colombe". date and time are the start (check-in, departure, pick-up, reservation time); endDate and endTime the end (check-out, arrival, drop-off). ` +
    `Dates as YYYY-MM-DD, times as 24-hour HH:MM in local time. For each flight segment give title like "UA1011 · IAD → CPT", its date and departure time, and a note with the arrival time and seats. ` +
    `details: a few short lines with what matters on the day (room type, inclusions, seats, baggage, pick-up instructions). provider: who it was booked with. cancel: the cancellation policy in one line. ` +
    `amount: the total price as a number; currency: its ISO code; paid: true if it has already been charged. Fill every field the document supports (use an empty string or empty list when it says nothing); flights always need their segments. ` +
    `Never include payment card numbers, PINs, passwords, loyalty or frequent flyer numbers, or passport numbers.`;
  parts.unshift({ text: prompt });
  const str = { type: 'STRING' };
  const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${ASSIST_MODEL}:generateContent`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
    body: JSON.stringify({ contents: [{ role: 'user', parts }], generationConfig: { temperature: 0, maxOutputTokens: 8000, responseMimeType: 'application/json',
      responseSchema: { type: 'OBJECT', required: ['bookings'], properties: { bookings: { type: 'ARRAY', items: { type: 'OBJECT', required: ['kind', 'title', 'conf', 'date', 'time', 'endDate', 'endTime', 'address', 'provider', 'details', 'segments'], properties: {
        kind: { type: 'STRING', enum: ['flight', 'lodging', 'car', 'transfer', 'activity', 'food', 'other'] }, title: str, conf: str, date: str, time: str, endDate: str, endTime: str,
        address: str, phone: str, provider: str, details: str, cancel: str, amount: { type: 'NUMBER' }, currency: str, paid: { type: 'BOOLEAN' },
        segments: { type: 'ARRAY', items: { type: 'OBJECT', required: ['title', 'date', 'time', 'note'], properties: { title: str, date: str, time: str, note: str } } } } } } } } } })
  });
  const out = await r.json().catch(() => ({}));
  if (!r.ok) { console.error('extract', r.status, JSON.stringify(out).slice(0, 300)); return err(502, 'Couldn’t read that file right now; try again'); }
  let parsed = {}; try { parsed = JSON.parse(out.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}'); } catch {}
  const clean = v => typeof v === 'string' ? v.trim().slice(0, 600) : v;
  const okDate = v => /\d{4}-\d{2}-\d{2}/.exec(v || '')?.[0] || '', okTime = v => { const m = /(\d{1,2}):(\d{2})/.exec(v || ''); return m ? m[1].padStart(2, '0') + ':' + m[2] : ''; };
  const bookings = (parsed.bookings || []).slice(0, 12).map(b => ({ ...Object.fromEntries(Object.entries(b).map(([k, v]) => [k, clean(v)])),
    date: okDate(b.date), endDate: okDate(b.endDate), time: okTime(b.time), endTime: okTime(b.endTime), amount: typeof b.amount === 'number' && b.amount > 0 ? b.amount : null,
    segments: (b.segments || []).slice(0, 8).map(g => ({ title: clean(g.title) || '', date: okDate(g.date), time: okTime(g.time), note: clean(g.note) || '' })) }));
  return json({ bookings });
}

/* "Import from FlightView": the signed-in person's FlightView flights that leave between the day before the trip and
   the day after it, in local airport times, through the FLIGHTVIEW service binding (FlightView accepts TripBook sessions). */
const localParts = (iso, tz) => {
  const ms = Date.parse(iso); if (!isFinite(ms)) return { date: '', time: '' };
  try {
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz || 'UTC', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value]));
    return { date: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  } catch { return { date: iso.slice(0, 10), time: iso.slice(11, 16) }; }
};
const shiftDay = (d, n) => new Date(Date.parse(d + 'T12:00:00Z') + n * 864e5).toISOString().slice(0, 10);
async function flightviewFlights(env, req, tripId) {
  if (!env.FLIGHTVIEW) return err(503, 'FlightView is not connected');
  const trip = await env.DB.prepare('SELECT start_date, end_date FROM tb_trips WHERE trip_id = ?').bind(tripId).first();
  let r;
  try { r = await env.FLIGHTVIEW.fetch(new Request('https://flightview/api/flights', { headers: { Authorization: req.headers.get('Authorization') || '', Accept: 'application/json' } })); }
  catch { return err(502, "Couldn't reach FlightView"); }
  if (r.status === 401) return err(401, 'Please sign in to FlightView with this account');
  if (!r.ok) return err(502, "Couldn't reach FlightView");
  const from = shiftDay(trip.start_date, -1), to = shiftDay(trip.end_date, 1);
  const flights = ((await r.json()).flights || []).filter(f => f.status !== 'cancelled').map(f => {
    const dep = localParts(f.act_dep || f.est_dep || f.sched_dep, f.from?.tz), arr = localParts(f.act_arr || f.est_arr || f.sched_arr, f.to?.tz);
    const date = dep.date || f.date || '';
    return { id: f.id, number: String(f.number || '').replace(/^([A-Z0-9]{2})(\d)/, '$1 $2'), airline: f.airline?.name || '',
      from: f.from?.iata || '', fromCity: f.from?.city || '', to: f.to?.iata || '', toCity: f.to?.city || '',
      date, time: dep.time, arrDate: arr.date, arrTime: arr.time, seat: f.seat || '', cabin: f.cabin || '', conf: f.confirmation || '',
      terminal: f.dep_terminal || '', aircraft: f.aircraft?.name || '' };
  }).filter(f => f.date >= from && f.date <= to).sort((a, b) => (a.date + a.time).localeCompare(b.date + b.time));
  return json({ flights });
}

/* ---------- the waitlist ---------- */
export const waitlisted = me => json({ error: me.status === 'denied' ? "This account doesn't have access" : "You're on the waitlist", waitlist: true, status: me.status }, 403);

/** Admins: GET /api/admin/members -> {members}; POST /api/admin/members/:id {status: active|denied|waiting}. */
async function adminMembers(env, me, M, id, b) {
  if (!me.admin) return err(403, 'Only admins can manage members');
  if (M === 'GET') {
    const { results } = await env.DB.prepare(`SELECT user_id AS id, email, name, created, status, decided FROM users WHERE auth_sub NOT LIKE 'dev:%' ORDER BY created DESC`).all();
    return json({ members: results.map(r => ({ ...r, status: isAdmin(env, r.id) ? 'active' : r.status, admin: isAdmin(env, r.id) })) });
  }
  if (M === 'POST' && /^\d+$/.test(id || '')) {
    if (!['active', 'denied', 'waiting'].includes(b.status)) return err(400, 'Send {status: "active" | "denied" | "waiting"}');
    if (isAdmin(env, id)) return err(400, "Admins can't change their own access");
    const r = await env.DB.prepare('UPDATE users SET status = ?, decided = ? WHERE user_id = ?').bind(b.status, Date.now(), Number(id)).run();
    if (!r.meta?.changes) return err(404, 'No such member');
    return json({ ok: true });
  }
  return err(405, 'Method not allowed');
}
