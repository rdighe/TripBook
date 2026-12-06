// Connecting an AI agent (MCP client) to TripBook and FlightView: the OAuth pages.
//
// The OAuth machinery itself (client registration, PKCE, tokens, refresh, revocation, discovery metadata) is
// @cloudflare/workers-oauth-provider, set up in worker.js. This file is the part that is ours:
//
//   GET  /authorize        the consent page: which app is asking, where access goes, read only, add, and change and delete.
//   POST /authorize        Allow or Deny. Allow saves the approved request (beginUpstream) and goes on to sign-in.
//   GET  /oauth/signin     signs the person in: an existing TripBook session on this site, else TripBook's Google
//                          sign-in (which comes back here with #token=…, a fragment only this page can read).
//   POST /oauth/callback   checks that session, then issues the agent its grant (completeAuthorization).
//
// The consent comes first and the sign-in second, as the library's upstream-sign-in flow requires: the approved
// request is bound to this browser by a cookie, works once, and expires in ten minutes.
import { AuthorizationError, CimdFetchError } from '@cloudflare/workers-oauth-provider';
import { authenticate } from '../auth.js';

/** What an agent can be allowed to do. trips:read is always granted; trips:write is the "Add" checkbox and trips:edit
 *  "Change and delete". */
export const SCOPES = {
  'trips:read': 'See your trips (itineraries, bookings, places, budget, notes, tripmates) and your FlightView flights',
  'trips:write': 'Add bookings, plans, places, expenses, to-dos and flights',
  'trips:edit': 'Change and delete bookings, itinerary entries, budget lines, places and to-dos, when you ask it to',
};

const esc = v => String(v ?? '').replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const CSS = `:root{color-scheme:light dark;--ink:#1b1a17;--ink2:#4a463f;--line:#e6dfd2;--ground:#f6f1e7;--paper:#fff;--coral:#e8590c;--warn:#b25e09}
@media (prefers-color-scheme:dark){:root{--ink:#f1ece2;--ink2:#bdb5a6;--line:#3a362f;--ground:#16150f;--paper:#22201a}}
*{box-sizing:border-box}body{margin:0;background:var(--ground);color:var(--ink);font:400 16px/1.5 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif}
main{max-width:460px;margin:0 auto;padding:40px 16px}.card{background:var(--paper);border-radius:20px;padding:22px;box-shadow:0 2px 14px rgba(0,0,0,.06)}
h1{font-size:22px;line-height:1.25;margin:0 0 10px}p{margin:0 0 12px;color:var(--ink2)}.brand{font-weight:800;letter-spacing:-.01em;margin:0 0 18px;color:var(--coral)}
label{display:flex;gap:12px;align-items:flex-start;padding:12px 0;border-top:1px solid var(--line)}label input{margin-top:4px;width:18px;height:18px;flex:none}
.warn{background:rgba(178,94,9,.12);color:var(--warn);border-radius:12px;padding:10px 12px;font-weight:600}
.row{display:flex;gap:10px;margin-top:18px}button{flex:1;min-height:48px;border-radius:24px;border:0;font:700 16px/1 inherit;cursor:pointer}
.yes{background:var(--ink);color:var(--ground)}.no{background:transparent;color:var(--ink);box-shadow:inset 0 0 0 1.5px var(--line)}small{color:var(--ink2)}`;

function page(title, body, headers = new Headers(), status = 200) {
  headers.set('Content-Type', 'text/html; charset=utf-8');
  headers.set('Cache-Control', 'no-store');
  headers.set('X-Robots-Tag', 'noindex');
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', "frame-ancestors 'none'");
  return new Response(`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="referrer" content="no-referrer"><title>${esc(title)}</title><style>${CSS}</style></head><body><main><p class="brand">TripBook · FlightView</p>${body}</main></body></html>`, { status, headers });
}
const problem = (msg, status = 400) => page('Can’t connect', `<div class="card"><h1>This connection can’t continue</h1><p>${esc(msg)}</p><p>Go back to your AI app and start connecting again.</p></div>`, new Headers(), status);

function consentPage(d, handle) {
  // Everything about the client is chosen by whoever registered it: escaped, and its name marked unverified.
  const who = d.clientDomain ? `<p>Published by <strong>${esc(d.clientDomain)}</strong>.</p>` : '<p><small>This app named itself; its name isn’t verified.</small></p>';
  const local = d.redirectIsLoopback ? '<p class="warn">Access goes to a program on your own computer. Continue only if you just started connecting from it.</p>' : '';
  return `<div class="card"><h1>Connect ${esc(d.clientName)} to TripBook and FlightView?</h1>${who}
  <p>Access will be sent to <strong>${esc(d.redirectHost)}</strong>.</p>${local}
  <form method="post" action="/authorize"><input type="hidden" name="handle" value="${esc(handle)}">
    <label><input type="checkbox" checked disabled><span><b>Read</b><br><small>${esc(SCOPES['trips:read'])}.</small></span></label>
    <label><input type="checkbox" name="write" value="1" checked><span><b>Add</b><br><small>${esc(SCOPES['trips:write'])}. Everything it adds shows as added by your agent, and you can delete it.</small></span></label>
    <label><input type="checkbox" name="edit" value="1" checked><span><b>Change and delete</b><br><small>${esc(SCOPES['trips:edit'])}. Changes show in the trip’s activity as made by your agent.</small></span></label>
    <p><small>You’ll sign in next. You can disconnect it any time under Connect your AI assistant in TripBook’s account menu.</small></p>
    <div class="row"><button class="no" name="decision" value="deny">Don’t allow</button><button class="yes" name="decision" value="approve">Continue</button></div>
  </form></div>`;
}

const SIGNIN_JS = `(function () {
  var q = new URLSearchParams(location.search), state = q.get('state') || '', h = new URLSearchParams(location.hash.slice(1)), msg = document.getElementById('msg');
  var fail = function (t) { msg.textContent = t; };
  if (h.get('error')) return fail(h.get('error'));
  var token = h.get('token');
  if (token) {
    history.replaceState(null, '', location.pathname + location.search);
    try { localStorage.setItem('tb:session', JSON.stringify({ token: token, email: h.get('email') || '', name: h.get('name') || '' })); } catch (e) {}
  } else { try { token = (JSON.parse(localStorage.getItem('tb:session') || 'null') || {}).token; } catch (e) {} }
  var google = function () { location.replace('/api/auth/google/start?redirect=' + encodeURIComponent(location.origin + '/oauth/signin?state=' + encodeURIComponent(state))); };
  if (!token) return google();
  fetch('/oauth/callback?state=' + encodeURIComponent(state), { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ token: token }) })
    .then(function (r) { return r.json(); })
    .then(function (j) { if (j.redirectTo) location.replace(j.redirectTo); else if (j.signin) google(); else fail(j.error || 'Something went wrong'); })
    .catch(function () { fail('Couldn’t reach TripBook. Check your connection and try again.'); });
})();`;
const signinPage = () => page('Signing in…', `<div class="card"><h1>Signing in…</h1><p id="msg">One moment.</p></div><script>${SIGNIN_JS}</script>`);

let signinHash = '';
async function signinPageWithCsp() {
  if (!signinHash) signinHash = btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(SIGNIN_JS)))));
  const res = signinPage(); res.headers.set('Content-Security-Policy', `frame-ancestors 'none'; default-src 'self'; style-src 'unsafe-inline'; script-src 'sha256-${signinHash}'`);
  return res;
}

const json = (o, status = 200, headers = new Headers()) => { headers.set('Content-Type', 'application/json'); headers.set('Cache-Control', 'no-store'); return new Response(JSON.stringify(o), { status, headers }); };

/** The OAuth pages; null for any other path. */
export async function oauthRoutes(req, env, url) {
  const oauth = env.OAUTH_PROVIDER;
  try {
    if (url.pathname === '/authorize' && req.method === 'GET') {
      const request = await oauth.parseAuthRequest(req);
      const details = await oauth.describeConsent(request); // before beginConsent: a failed lookup leaves nothing behind
      const consent = await oauth.beginConsent(request);
      return page(`Connect ${details.clientName}`, consentPage(details, consent.handle), consent.headers);
    }
    if (url.pathname === '/authorize' && req.method === 'POST') {
      const form = await req.formData(), handle = String(form.get('handle') || '');
      if (form.get('decision') !== 'approve') {
        const denied = await oauth.denyConsent(req, handle);
        if (!denied.headers.has('Location')) denied.headers.set('Location', denied.redirectTo);
        return new Response(null, { status: 302, headers: denied.headers });
      }
      const scope = ['trips:read', ...(form.get('write') ? ['trips:write'] : []), ...(form.get('edit') ? ['trips:edit'] : [])];
      const approved = await oauth.approveConsent(req, handle, { scope });
      const up = await oauth.beginUpstream(approved.request, { headers: approved.headers });
      up.headers.set('Location', `/oauth/signin?state=${encodeURIComponent(up.state)}`);
      return new Response(null, { status: 302, headers: up.headers });
    }
    if (url.pathname === '/oauth/signin' && req.method === 'GET') return signinPageWithCsp();
    if (url.pathname === '/oauth/callback' && req.method === 'POST') {
      const body = await req.json().catch(() => ({}));
      const token = String(body.token || '').slice(0, 4096);
      // Check the session before using up the single-use state: an expired session on this browser just means
      // signing in with Google, then coming back here with the same state.
      const me = token ? await authenticate(new Request(req.url, { headers: { Authorization: 'Bearer ' + token } }), env) : null;
      if (!me) return json({ signin: true });
      if (me.status !== 'active') return json({ error: me.status === 'denied' ? 'This account doesn’t have access to TripBook.' : 'Your TripBook account is still on the waitlist, so it can’t connect an agent yet.' }, 403);
      const { request, headers } = await oauth.finishUpstream(req);
      const client = await oauth.lookupClient(request.clientId).catch(() => null);
      const { redirectTo } = await oauth.completeAuthorization({
        request, userId: String(me.userId), scope: request.scope,
        metadata: { clientName: String(client?.clientName || request.clientId).slice(0, 120) },
        props: { userId: me.userId },
      });
      return json({ redirectTo }, 200, headers);
    }
  } catch (e) {
    if (e instanceof AuthorizationError && e.redirectTo) return Response.redirect(e.redirectTo, 302);
    if (e instanceof AuthorizationError) return url.pathname === '/oauth/callback' ? json({ error: `${e.description || 'This sign-in expired'}. Start connecting again from your AI app.` }, 400) : problem(e.description || 'This request isn’t valid.');
    if (e instanceof CimdFetchError) return problem('This app couldn’t be verified.');
    throw e;
  }
  return null;
}
