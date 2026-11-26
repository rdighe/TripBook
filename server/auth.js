// Sign-in for TripBook, following WineTracker's approach (rdighe/WineTracker src/auth):
//
// Google (OpenID Connect authorization-code flow, run by the server so it works on the web and in the app):
//   1. The client opens GET /api/auth/google/start?redirect=<return URL>.
//   2. The server sends the user to Google; Google returns to /api/auth/google/callback.
//   3. The server exchanges the code for an ID token, signs the user in and redirects to the return URL with
//      "#token=<session token>&email=<email>&name=<name>" (or "#error=<message>").
//   Return URLs are limited to this site's own origin and the app's custom scheme (tripbook://).
//
// Apple (iOS): the app signs in natively and POSTs Apple's identity token to /api/auth/apple. The server checks
// its signature against Apple's published keys and that it was issued to this app, then returns {token, email, name}.
//
// Sessions: an HS256 JWT signed with AUTH_SESSION_SECRET, sent as "Authorization: Bearer <token>", valid 90 days.
// "Sign out everywhere" (POST /api/me/signout-all, api.js) sets users.sessions_after; tokens issued before it stop
// working (and within a minute in FlightView, which caches answers that long).

import { limited, clientIp } from './ratelimit.js';

const enc = new TextEncoder();
const b64u = buf => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const b64uJson = o => b64u(enc.encode(JSON.stringify(o)));
const unb64u = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4)), c => c.charCodeAt(0));
const parseJson = s => JSON.parse(new TextDecoder().decode(unb64u(s)));

const SESSION_ISSUER = 'tripbook';
const SESSION_TTL = 90 * 24 * 3600;
const STATE_TTL = 600;

async function hmacKey(secret) {
  return crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign', 'verify']);
}
export async function signJwt(secret, payload) {
  const head = b64uJson({ alg: 'HS256', typ: 'JWT' }), body = b64uJson(payload);
  const sig = await crypto.subtle.sign('HMAC', await hmacKey(secret), enc.encode(`${head}.${body}`));
  return `${head}.${body}.${b64u(sig)}`;
}
export async function verifyJwt(secret, token, aud) {
  const [h, p, s] = String(token || '').split('.');
  if (!h || !p || !s) throw new Error('malformed token');
  if (parseJson(h).alg !== 'HS256') throw new Error('bad alg');
  const ok = await crypto.subtle.verify('HMAC', await hmacKey(secret), unb64u(s), enc.encode(`${h}.${p}`));
  if (!ok) throw new Error('bad signature');
  const payload = parseJson(p), now = Math.floor(Date.now() / 1000);
  if (payload.iss !== SESSION_ISSUER || payload.aud !== aud || !(payload.exp > now)) throw new Error('expired or wrong audience');
  return payload;
}
export const createSession = (secret, sub, email, name) => {
  const now = Math.floor(Date.now() / 1000);
  return signJwt(secret, { iss: SESSION_ISSUER, aud: SESSION_ISSUER, sub, email, name, iat: now, exp: now + SESSION_TTL });
};

/* The waitlist. New accounts start as 'waiting' and can only see the waitlist screen (and delete themselves) until an
   admin approves them ('active') or declines them ('denied'). Admins are the account ids in ADMIN_USER_IDS (and are
   always active). WAITLIST = "off" lets everyone straight in. */
export const isAdmin = (env, id) => (env.ADMIN_USER_IDS || '').split(',').map(s => s.trim()).filter(Boolean).includes(String(id));
const account = (env, row) => ({ userId: row.user_id, email: row.email, name: row.name, admin: isAdmin(env, row.user_id),
  status: isAdmin(env, row.user_id) ? 'active' : row.status || 'active' });

/** Find or create the account for this identity; returns {userId, email, name, status, admin}. */
export async function userFor(env, authSub, email, name) {
  const now = Date.now(), first = env.WAITLIST === 'off' ? 'active' : 'waiting';
  await env.DB.prepare(`INSERT INTO users (auth_sub, email, name, created, status) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT (auth_sub) DO UPDATE SET
      email = CASE WHEN excluded.email <> '' THEN excluded.email ELSE users.email END,
      name = CASE WHEN excluded.name <> '' THEN excluded.name ELSE users.name END`).bind(authSub, email || '', name || '', now, first).run();
  const row = await env.DB.prepare('SELECT user_id, email, name, status, created FROM users WHERE auth_sub = ?').bind(authSub).first();
  // A brand-new account on the waitlist: push the admins (through FlightView's push, server/adminalerts.js there).
  if (row.created === now && row.status === 'waiting' && env.ADMIN_ALERTS && !authSub.startsWith('dev:')) {
    const adminIds = (env.ADMIN_USER_IDS || '').split(',').map(s => Number(s.trim())).filter(Number.isInteger);
    try { await env.ADMIN_ALERTS.waitlistJoined({ adminIds, name: row.name, email: row.email }); } catch (e) { console.error('waitlist alert', e.message); }
  }
  return account(env, row);
}

/** The signed-in user for a request, or null. Dev auth ("Dev <name>") only when ALLOW_DEV_AUTH=true (local testing). */
export async function authenticate(req, env) {
  const [scheme, value] = (req.headers.get('Authorization') || '').split(/\s+/, 2);
  if (env.ALLOW_DEV_AUTH === 'true' && scheme === 'Dev' && /^[\w.@-]{1,64}$/.test(value || '')) {
    return userFor(env, `dev:${value}`, value.includes('@') ? value : `${value}@dev.test`, value.split('@')[0]);
  }
  if (scheme !== 'Bearer' || !value || !env.AUTH_SESSION_SECRET) return null;
  try {
    const p = await verifyJwt(env.AUTH_SESSION_SECRET, value, SESSION_ISSUER);
    // SELECT * so this keeps working before the sessions_after column exists (schema.sql).
    const row = await env.DB.prepare('SELECT * FROM users WHERE auth_sub = ?').bind(p.sub).first();
    if (!row || (row.sessions_after && (p.iat || 0) * 1000 < row.sessions_after)) return null; // signed out everywhere since
    return account(env, row);
  } catch { return null; }
}

const firstName = n => String(n || '').trim().split(/\s+/)[0] || '';

/** Return URLs a session token may be handed to: this site, the app pages on the sites in ALLOWED_RETURN_PREFIXES
 *  (e.g. only foodscape.blog/travel/, not the rest of that site, whose other pages load third-party scripts), or the
 *  apps' own schemes. */
export function isAllowedRedirect(redirect, env, selfOrigin) {
  let u; try { u = new URL(redirect); } catch { return false; }
  const scheme = u.protocol.slice(0, -1);
  if (scheme === 'https' || scheme === 'http') {
    if (u.origin === selfOrigin) return true;
    if (u.username || u.password) return false;
    const here = u.origin + u.pathname; // normalized by URL: no "..", no encoded slashes left to play with
    return (env.ALLOWED_RETURN_PREFIXES || '').split(',').map(s => s.trim()).filter(Boolean).some(p => here.startsWith(p));
  }
  return (env.APP_SCHEMES || 'tripbook').split(',').map(s => s.trim()).includes(scheme);
}

const back = (redirect, params) => Response.redirect(`${redirect.split('#')[0]}#${new URLSearchParams(params)}`, 302);
const text = (msg, status = 400) => new Response(msg, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

/* Where Google sends people back after they pick an account. Google's sign-in screen names that site ("to continue to
   foodscape.blog"), so sign-ins from a site in GOOGLE_RETURN_PAGES ("<app origin>=<return page>, …") come back through
   that site's small return page (web/google-return.html), which hands the result straight to googleCallback below.
   Each return page must also be an authorized redirect URI on the Google OAuth client. */
function returnPageFor(redirect, env, selfOrigin) {
  // A site matches by origin; an app (tripbook://auth, flightview://auth) by its scheme, listed as "tripbook:".
  let origin; try { const u = new URL(redirect); origin = u.origin !== 'null' ? u.origin : u.protocol; } catch { origin = ''; }
  for (const pair of (env.GOOGLE_RETURN_PAGES || '').split(',')) {
    const [o, page] = pair.split('=').map(s => s && s.trim());
    if (o && page && o === origin) return page;
  }
  return `${selfOrigin}/api/auth/google/callback`;
}

export async function googleStart(req, env, url) {
  const redirect = url.searchParams.get('redirect') || '';
  if (!env.GOOGLE_CLIENT_ID || !env.GOOGLE_CLIENT_SECRET) return text('Google sign-in is not set up yet.', 503);
  if (!isAllowedRedirect(redirect, env, url.origin)) return text('That return address is not allowed.');
  const nonce = b64u(crypto.getRandomValues(new Uint8Array(16)));
  const now = Math.floor(Date.now() / 1000);
  const ru = returnPageFor(redirect, env, url.origin);
  const state = await signJwt(env.AUTH_SESSION_SECRET, { iss: SESSION_ISSUER, aud: 'tripbook-google-state', redirect, ru, nonce, iat: now, exp: now + STATE_TTL });
  const params = new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, redirect_uri: ru, response_type: 'code',
    scope: 'openid email profile', state, nonce, prompt: 'select_account' });
  return Response.redirect(`https://accounts.google.com/o/oauth2/v2/auth?${params}`, 302);
}

export async function googleCallback(req, env, url) {
  let st;
  try { st = await verifyJwt(env.AUTH_SESSION_SECRET, url.searchParams.get('state'), 'tripbook-google-state'); }
  catch { return text('This sign-in link has expired. Go back to TripBook and try again.'); }
  try {
    const err = url.searchParams.get('error');
    if (err) return back(st.redirect, { error: err === 'access_denied' ? 'Sign-in was cancelled' : err });
    const code = url.searchParams.get('code');
    if (!code) return back(st.redirect, { error: 'Google returned no code' });
    const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: st.ru || `${url.origin}/api/auth/google/callback`, grant_type: 'authorization_code' }) });
    const body = await r.json().catch(() => ({}));
    if (!r.ok || !body.id_token) throw new Error('token exchange failed: ' + (body.error || r.status));
    // The ID token came straight from Google's token endpoint over TLS, which OpenID Connect accepts
    // in place of checking its signature (Core 3.1.3.7).
    const id = parseJson(body.id_token.split('.')[1]);
    if (!['https://accounts.google.com', 'accounts.google.com'].includes(id.iss) || id.aud !== env.GOOGLE_CLIENT_ID || id.nonce !== st.nonce) throw new Error('unexpected ID token');
    if (!id.sub || typeof id.email !== 'string' || id.email_verified !== true) return back(st.redirect, { error: 'This Google account has no verified email' });
    const user = await userFor(env, `google:${id.sub}`, id.email, id.given_name || firstName(id.name));
    const token = await createSession(env.AUTH_SESSION_SECRET, `google:${id.sub}`, user.email, user.name);
    return back(st.redirect, { token, email: user.email, name: user.name });
  } catch (e) {
    console.error('Google sign-in failed', e);
    return back(st.redirect, { error: 'Sign-in failed; try again' });
  }
}

let appleKeys = null, appleKeysAt = 0;
async function appleKey(kid) {
  if (!appleKeys || Date.now() - appleKeysAt > 3600e3 || !appleKeys.find(k => k.kid === kid)) {
    appleKeys = (await (await fetch('https://appleid.apple.com/auth/keys')).json()).keys; appleKeysAt = Date.now();
  }
  const jwk = appleKeys.find(k => k.kid === kid); if (!jwk) throw new Error('unknown Apple key');
  return crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
}

export async function appleSignIn(req, env) {
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json' } });
  let body; try { body = await req.json(); } catch { return json({ error: 'identityToken is required' }, 400); }
  const tok = String(body.identityToken || ''); if (!tok || tok.length > 8000) return json({ error: 'identityToken is required' }, 400);
  let p;
  try {
    const [h, pl, s] = tok.split('.'), head = parseJson(h);
    if (head.alg !== 'RS256') throw new Error('alg');
    const ok = await crypto.subtle.verify('RSASSA-PKCS1-v1_5', await appleKey(head.kid), unb64u(s), enc.encode(`${h}.${pl}`));
    p = parseJson(pl);
    const auds = (env.APPLE_BUNDLE_IDS || 'com.rohanatstanford.tripbook').split(',').map(x => x.trim());
    if (!ok || p.iss !== 'https://appleid.apple.com' || !auds.includes(p.aud) || !(p.exp > Date.now() / 1000) || !p.sub) throw new Error('invalid');
  } catch { return json({ error: 'Apple sign-in could not be verified; try again' }, 401); }
  // Apple sends the name only on the very first sign-in, so the app passes it along.
  const name = firstName(body.givenName || body.fullName || '');
  const user = await userFor(env, `apple:${p.sub}`, typeof p.email === 'string' ? p.email : '', name);
  return json({ token: await createSession(env.AUTH_SESSION_SECRET, `apple:${p.sub}`, user.email, user.name), email: user.email, name: user.name });
}

/* App Review sign-in. Apple's reviewers can't use a personal Google/Apple account here (new accounts wait for approval),
   so a demo account can sign in with an email and password kept in Worker secrets: `wrangler secret put REVIEW_EMAIL` and
   `wrangler secret put REVIEW_PASSWORD`. Without both secrets this does nothing. The account is always active. */
const safeEqual = async (a, b) => {
  const h = async x => new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(String(x))));
  const [x, y] = await Promise.all([h(a), h(b)]); let d = 0; for (let i = 0; i < x.length; i++) d |= x[i] ^ y[i]; return d === 0;
};
export async function reviewSignIn(req, env) {
  const json = (o, s = 200) => new Response(JSON.stringify(o), { status: s, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
  if (!env.REVIEW_EMAIL || !env.REVIEW_PASSWORD || !env.AUTH_SESSION_SECRET) return json({ error: 'Not available' }, 404);
  // Guessing the password: 10 tries per address per 15 minutes, 100 a day in all.
  if (await limited(env, `review:${clientIp(req)}`, 10, 15 * 60e3) || await limited(env, 'review:all', 100, 864e5)) return json({ error: 'Too many tries; wait a few minutes' }, 429);
  let body; try { body = await req.json(); } catch { return json({ error: 'Enter the email and password' }, 400); }
  const okEmail = await safeEqual(String(body.email || '').trim().toLowerCase(), env.REVIEW_EMAIL.trim().toLowerCase());
  const okPass = await safeEqual(body.password || '', env.REVIEW_PASSWORD);
  if (!okEmail || !okPass) return json({ error: 'That email or password is not right' }, 401);
  const user = await userFor(env, 'review:demo', env.REVIEW_EMAIL.trim().toLowerCase(), 'App Review');
  if (user.status !== 'active') { await env.DB.prepare("UPDATE users SET status = 'active', decided = ? WHERE user_id = ?").bind(Date.now(), user.userId).run(); }
  return json({ token: await createSession(env.AUTH_SESSION_SECRET, 'review:demo', user.email, user.name), email: user.email, name: user.name });
}
