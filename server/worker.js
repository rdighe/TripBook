// TripBook server: one Cloudflare Worker that
//   - serves the TripBook website (files in the SITE KV namespace, uploaded by tools/deploy-web.mjs),
//   - signs people in with Google or Apple (auth.js),
//   - stores trips, tripmates, invites and each device's changes (api.js, D1),
//   - keeps the original password-trip sync working (legacy.js) until that page is retired,
//   - lets people connect their AI agents (MCP clients) to TripBook and FlightView: an OAuth 2.1 authorization server
//     (@cloudflare/workers-oauth-provider, pages in mcp/oauth.js) and the MCP endpoint at /mcp (mcp/server.js).
import { OAuthProvider } from '@cloudflare/workers-oauth-provider';
import { legacySync, cors } from './legacy.js';
import { oauthRoutes, SCOPES } from './mcp/oauth.js';
import { mcpHandler } from './mcp/server.js';
import { googleStart, googleCallback, appleSignIn, reviewSignIn } from './auth.js';
import { handleApi } from './api.js';

const TYPES = { html: 'text/html; charset=utf-8', js: 'text/javascript; charset=utf-8', json: 'application/json', webmanifest: 'application/manifest+json',
  svg: 'image/svg+xml', png: 'image/png', ico: 'image/x-icon', enc: 'application/octet-stream', txt: 'text/plain; charset=utf-8' };
async function serveStatic(req, env, url) {
  if (req.method !== 'GET' && req.method !== 'HEAD') return new Response('Method not allowed', { status: 405 });
  let key = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (!key || key.endsWith('/')) key += 'index.html';
  if (key.includes('..') || key.startsWith('doc:') || key.startsWith('file:')) return new Response('Not found', { status: 404 }); // trip documents and files only via the authenticated API
  let body = await env.SITE.get(key, 'arrayBuffer');
  if (body === null && !key.includes('.')) { key = 'index.html'; body = await env.SITE.get(key, 'arrayBuffer'); }
  if (body === null) return new Response('Not found', { status: 404, headers: { 'X-Robots-Tag': 'noindex' } });
  const ext = key.split('.').pop().toLowerCase();
  const fresh = ext === 'html' || key === 'sw.js' || ext === 'webmanifest';
  return new Response(req.method === 'HEAD' ? null : body, { headers: {
    'Content-Type': TYPES[ext] || 'application/octet-stream',
    'Cache-Control': fresh ? 'no-cache' : 'public, max-age=300',
    'X-Robots-Tag': 'noindex, nofollow', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'X-Content-Type-Options': 'nosniff',
    // Pages: no plugins, no <base> rewriting, and no framing by other sites (clickjacking).
    ...(ext === 'html' ? { 'Content-Security-Policy': "object-src 'none'; base-uri 'self'; frame-ancestors 'none'", 'X-Frame-Options': 'DENY' } : {}),
    'Access-Control-Allow-Origin': '*'
  } });
}

/* The web app is also hosted on other sites (ALLOWED_ORIGINS, e.g. https://foodscape.blog/travel/) and calls this API from there. */
const allowedOrigin = (req, env) => { const o = req.headers.get('Origin'); return o && (env.ALLOWED_ORIGINS || '').split(',').map(s => s.trim()).includes(o) ? o : null; };
const apiCors = origin => ({ 'Access-Control-Allow-Origin': origin, 'Access-Control-Allow-Methods': 'GET, POST, PUT, PATCH, DELETE, OPTIONS',
  'Access-Control-Allow-Headers': 'Authorization, Content-Type', 'Access-Control-Max-Age': '86400', 'Vary': 'Origin' });
function withCors(res, origin) {
  if (!origin) return res;
  const r = new Response(res.body, res); for (const [k, v] of Object.entries(apiCors(origin))) r.headers.set(k, v); return r;
}

const site = {
  async fetch(req, env) {
    const url = new URL(req.url);
    if (url.pathname.startsWith('/api/')) {
      const origin = allowedOrigin(req, env);
      if (req.method === 'OPTIONS') return new Response(null, { status: origin ? 204 : 403, headers: origin ? apiCors(origin) : {} });
      return withCors(await route(req, env, url), origin);
    }
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req.headers.get('Origin')) });
    return route(req, env, url);
  }
};
async function route(req, env, url) {
  {
    try {
      if (url.pathname === '/health') return new Response('{"ok":true}', { headers: { 'Content-Type': 'application/json' } });
      if (url.pathname.startsWith('/v1/')) return legacySync(req, env, url);
      if (url.pathname === '/api/auth/google/start') return googleStart(req, env, url);
      if (url.pathname === '/api/auth/google/callback') return googleCallback(req, env, url);
      if (url.pathname === '/api/auth/apple' && req.method === 'POST') return appleSignIn(req, env);
      if (url.pathname === '/api/auth/review' && req.method === 'POST') return reviewSignIn(req, env);
      if (url.pathname === '/authorize' || url.pathname.startsWith('/oauth/')) { const r = await oauthRoutes(req, env, url); if (r) return r; }
      if (url.pathname.startsWith('/api/')) return handleApi(req, env, url);
      return serveStatic(req, env, url);
    } catch (e) {
      console.error(e);
      return new Response(JSON.stringify({ error: 'Something went wrong' }), { status: 500, headers: { 'Content-Type': 'application/json' } });
    }
  }
}

/* The Worker: the OAuth provider in front of the site. It answers the OAuth endpoints itself (discovery metadata under
   /.well-known/, client registration, token and revocation under /oauth/), checks the access token on /mcp before
   mcpHandler sees the request (ctx.props.userId, ctx.auth.scope), and hands everything else, /authorize included, to
   the site above. Built on first use because the MCP resource's address comes from MCP_ORIGIN (the deployed site, or
   http://127.0.0.1:8787 under wrangler dev). Grants last 90 days from their last use (refresh tokens slide). */
let provider = null;
/* What agents use: the MCP endpoint, the OAuth pages and endpoints, their discovery metadata, and Google sign-in. */
const agentPath = p => p === '/mcp' || p.startsWith('/mcp/') || p === '/authorize' || p.startsWith('/oauth/') || p.startsWith('/.well-known/oauth-') || p.startsWith('/api/auth/google/');
export default {
  fetch(req, env, ctx) {
    if (!env.OAUTH_KV || !env.MCP_ORIGIN) return site.fetch(req, env, ctx); // not set up: just the site
    // Agents connect at MCP_ORIGIN (https://mcp.foodscape.blog), its own host. There, only the agent paths answer and
    // anything else goes to the travel apps; elsewhere (this Worker's workers.dev address, where the apps' website and
    // API live) the agent paths say where they moved, and everything else is the site as before.
    const url = new URL(req.url), onMcpHost = url.origin === env.MCP_ORIGIN;
    if (onMcpHost && !agentPath(url.pathname) && url.pathname !== '/health') return Response.redirect('https://www.foodscape.blog/travel/', 302);
    if (!onMcpHost && agentPath(url.pathname) && !url.pathname.startsWith('/api/auth/google/'))
      return new Response(JSON.stringify({ error: `Connect AI agents at ${env.MCP_ORIGIN}/mcp` }), { status: 404, headers: { 'Content-Type': 'application/json' } });
    provider ||= new OAuthProvider({
      apiRoute: '/mcp',
      apiHandler: mcpHandler,
      defaultHandler: site,
      authorizeEndpoint: '/authorize',
      tokenEndpoint: '/oauth/token',
      clientRegistrationEndpoint: '/oauth/register',
      clientIdMetadataDocumentEnabled: true,
      scopesSupported: [...Object.keys(SCOPES), 'offline_access'],
      requiredScopes: ['trips:read'],
      resourceMetadata: { resource: `${env.MCP_ORIGIN}/mcp`, authorization_servers: [env.MCP_ORIGIN], resource_name: 'TripBook and FlightView' },
      accessTokenTTL: 3600,
      refreshTokenIdleTTL: 90 * 86400,
    });
    return provider.fetch(req, env, ctx);
  }
};
