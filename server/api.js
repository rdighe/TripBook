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
//   GET    /api/trips/:id/files            -> {files}           attachments shared with tripmates
//   POST   /api/trips/:id/files?name=&res= (raw bytes)          editors and owners, up to 20 MB
//   GET    /api/trips/:id/files/:fileId    the file
//   DELETE /api/trips/:id/files/:fileId    editors and owners
//   POST   /api/trips/:id/assist {messages}-> {answer, places}  trip assistant (Gemini), any tripmate
import { authenticate } from './auth.js';

const MAX_STATE = 1024 * 1024;
const MAX_FILE = 20 * 1024 * 1024;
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

  if (path[0] === 'photo' && M === 'GET') return photoSearch(url);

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
    return new Response(pdf, { headers: { 'Content-Type': 'application/pdf', 'Cache-Control': 'private, max-age=86400', 'X-Robots-Tag': 'noindex' } });
  }

  if (sub === 'files') {
    const fid = path[3];
    if (!fid && M === 'GET') {
      const { results } = await env.DB.prepare('SELECT file_id AS id, name, type, size, res, by_name AS by, created FROM tb_files WHERE trip_id = ? ORDER BY created DESC').bind(tripId).all();
      return json({ files: results });
    }
    if (!fid && M === 'POST') {
      if (!can('editor')) return err(403, 'Viewers cannot add files');
      const name = String(url.searchParams.get('name') || 'file').replace(/[\/\\\0]/g, '').slice(0, 120) || 'file';
      const res = String(url.searchParams.get('res') || '').slice(0, 64);
      const type = (req.headers.get('Content-Type') || 'application/octet-stream').split(';')[0].slice(0, 100);
      const len = Number(req.headers.get('Content-Length') || 0); if (len > MAX_FILE) return err(413, 'Files can be up to 20 MB');
      const bytes = await req.arrayBuffer(); if (!bytes.byteLength) return err(400, 'Empty file'); if (bytes.byteLength > MAX_FILE) return err(413, 'Files can be up to 20 MB');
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
        return new Response(bytes, { headers: { 'Content-Type': f.type, 'Content-Disposition': `inline; filename="${encodeURIComponent(f.name)}"`, 'Cache-Control': 'private, max-age=86400' } });
      }
      if (M === 'DELETE') {
        if (!can('editor')) return err(403, 'Viewers cannot delete files');
        await env.SITE.delete(`file:${tripId}:${fid}`);
        await env.DB.prepare('DELETE FROM tb_files WHERE file_id = ?').bind(fid).run();
        return json({ ok: true });
      }
    }
  }

  if (sub === 'assist' && M === 'POST') return assist(env, tripId, me, await body());

  return err(404, 'Not found');
}

/* ---------- Trip assistant (Gemini) ---------- */
const ASSIST_MODEL = 'gemini-flash-latest'; // Google's current Flash model (older pinned versions get retired for new keys)
function tripContext(doc, extra) {
  const lines = [`Trip: ${doc.title} (${doc.start} to ${doc.end}).`];
  if (doc.diet) lines.push(`Travellers' diet: ${doc.diet}.`);
  const P = doc.places || {};
  for (const d of doc.days || []) {
    const stops = [...(d.stops || []).filter(s => s.status !== 'claude'), ...((extra.stops || {})[d.date] || [])]
      .map(s => `${s.time ? s.time + ' ' : ''}${s.title}${P[s.place] ? ' @ ' + P[s.place].name : s.addr ? ' @ ' + s.addr : ''}`);
    lines.push(`${d.date} ${d.title || ''}: ${stops.join('; ') || 'nothing planned'}`);
  }
  const res = (doc.reservations || []).map(r => `${r.title}${r.when ? ' (' + r.when + ')' : r.checkin ? ' (' + r.checkin + ' to ' + r.checkout + ')' : ''}`);
  if (res.length) lines.push('Bookings: ' + res.join('; '));
  const wish = (extra.places || []).map(p => p.name); if (wish.length) lines.push('Saved places to visit: ' + wish.join('; '));
  return lines.join('\n').slice(0, 12000);
}
async function assist(env, tripId, me, b) {
  if (!env.GEMINI_API_KEY) return err(503, "The trip assistant isn't set up yet");
  const msgs = (Array.isArray(b.messages) ? b.messages : []).slice(-12)
    .map(m => ({ role: m.role === 'model' ? 'model' : 'user', parts: [{ text: String(m.text || '').slice(0, 2000) }] }))
    .filter(m => m.parts[0].text);
  if (!msgs.length || msgs[msgs.length - 1].role !== 'user') return err(400, 'Ask a question');
  const t = await env.DB.prepare('SELECT data FROM tb_trips WHERE trip_id = ?').bind(tripId).first();
  const latest = await env.DB.prepare('SELECT data FROM tb_states WHERE trip_id = ? ORDER BY updated DESC LIMIT 1').bind(tripId).first();
  let extra = {}; try { extra = latest ? JSON.parse(latest.data) : {}; } catch {}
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
  if (!r.ok) { console.error('assist', r.status, JSON.stringify(out).slice(0, 300)); return err(502, 'The assistant is unavailable right now; try again'); }
  let parsed = {}; try { parsed = JSON.parse(out.candidates?.[0]?.content?.parts?.map(p => p.text).join('') || '{}'); } catch {}
  if (!parsed.answer) return err(502, 'The assistant had no answer; try rephrasing');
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
