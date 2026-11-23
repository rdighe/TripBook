// TripBook account API (all routes need a signed-in user, see auth.js).
//
//   GET    /api/me                         -> {user}
//   DELETE /api/me                         delete the account (see deleteAccount)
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
import { authenticate } from './auth.js';

const MAX_STATE = 1024 * 1024;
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

async function members(env, tripId) {
  const { results } = await env.DB.prepare(`SELECT u.user_id AS id, u.name, u.email, m.role, m.joined FROM tb_members m JOIN users u ON u.user_id = m.user_id
    WHERE m.trip_id = ? ORDER BY m.role = 'owner' DESC, m.joined`).bind(tripId).all();
  return results;
}
const roleOf = async (env, tripId, userId) => (await env.DB.prepare('SELECT role FROM tb_members WHERE trip_id = ? AND user_id = ?').bind(tripId, userId).first())?.role || null;

export async function deleteAccount(env, userId) {
  const { results } = await env.DB.prepare(`SELECT m.trip_id, m.role,
      (SELECT o.user_id FROM tb_members o WHERE o.trip_id = m.trip_id AND o.user_id <> ?1 ORDER BY o.role = 'editor' DESC, o.joined LIMIT 1) AS heir
    FROM tb_members m WHERE m.user_id = ?1`).bind(userId).all();
  const stmts = [];
  for (const t of results) {
    if (t.heir == null) stmts.push(env.DB.prepare('DELETE FROM tb_trips WHERE trip_id = ?').bind(t.trip_id));
    else if (t.role === 'owner') stmts.push(env.DB.prepare(`UPDATE tb_members SET role = 'owner' WHERE trip_id = ? AND user_id = ?`).bind(t.trip_id, t.heir));
  }
  stmts.push(env.DB.prepare('DELETE FROM tb_members WHERE user_id = ?').bind(userId));
  stmts.push(env.DB.prepare('DELETE FROM tb_invites WHERE created_by = ?').bind(userId));
  stmts.push(env.DB.prepare('DELETE FROM users WHERE user_id = ?').bind(userId));
  await env.DB.batch(stmts);
}

export async function handleApi(req, env, url) {
  const me = await authenticate(req, env);
  if (!me) return err(401, 'Please sign in');
  const path = url.pathname.replace(/\/+$/, '').split('/').slice(2); // after "/api"
  const M = req.method;
  const body = async () => { try { return await req.json(); } catch { return {}; } };

  if (path[0] === 'me') {
    if (M === 'GET') return json({ user: { id: me.userId, email: me.email, name: me.name } });
    if (M === 'DELETE') { await deleteAccount(env, me.userId); return json({ ok: true }); }
  }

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

  if (path[0] !== 'trips') return err(404, 'Not found');

  if (!path[1]) {
    if (M === 'GET') {
      const { results } = await env.DB.prepare(`SELECT t.trip_id AS id, t.title, t.start_date AS start, t.end_date AS end, m.role, t.updated,
          (SELECT json_group_array(json_object('name', u.name, 'email', u.email)) FROM tb_members mm JOIN users u ON u.user_id = mm.user_id WHERE mm.trip_id = t.trip_id) AS members
        FROM tb_members m JOIN tb_trips t ON t.trip_id = m.trip_id WHERE m.user_id = ? ORDER BY t.start_date DESC`).bind(me.userId).all();
      return json({ trips: results.map(r => ({ ...r, members: JSON.parse(r.members || '[]') })) });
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
      await env.DB.prepare('DELETE FROM tb_trips WHERE trip_id = ?').bind(tripId).run();
      return json({ ok: true });
    }
  }

  if (sub === 'leave' && M === 'POST') {
    const ms = await members(env, tripId);
    if (ms.length === 1) { await env.DB.prepare('DELETE FROM tb_trips WHERE trip_id = ?').bind(tripId).run(); return json({ ok: true, deleted: true }); }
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
    return new Response(pdf, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, max-age=86400', 'X-Robots-Tag': 'noindex' } });
  }

  return err(404, 'Not found');
}
