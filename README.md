# TripBook

A Wanderlog-style trip planner for friends and family: sign in with Google or Apple, plan trips (itinerary with map, reservations with tickets and booking emails, budget, places to visit, to-dos), and invite tripmates by link as editors or viewers. Changes sync live between everyone on a trip. It runs as an iPhone app (TestFlight) and as a website.

- Website and API: https://tripbook.rohandighe1.workers.dev
- Expo project: `@foodscape/tripbook`. iOS bundle ID: `com.rohanatstanford.tripbook`.

## How it fits together

| Folder | What it is |
|---|---|
| `web/` | The app UI: a single `index.html` (sign-in, My trips, the trip planner), plus a service worker, manifest and icons. |
| `server/` | One Cloudflare Worker: Google/Apple sign-in (`auth.js`, same flow as WineTracker), the trips API (`api.js`), the website (from Workers KV), and the legacy sync (`legacy.js`). Data lives in D1 (`schema.sql`). |
| `app/` | The Expo iOS app, fully native (Expo Router, `app/src/`): every screen of the trip planner, with Google/Apple sign-in, Face ID, Apple Maps, reminders, file uploads and the share sheet. Trip logic shared with the website is in `app/src/core/trip.js`. |
| `tools/build.mjs` | Inlines Leaflet into `index.html` and writes `dist/` (the website). |
| `tools/deploy-web.mjs` | Uploads `dist/` to the website. |
| `tools/import-trip.mjs` | Imports a trip from `trips/<name>/trip.json` into someone's account (with its PDFs). |
| `tools/trip.mjs` | Encrypts and decrypts the trip files kept in `trips/`. Plaintext `trip.json` and `docs-src/` are git-ignored. |

**Accounts and trips:** each trip has an owner, editors and viewers (`tb_members`). Invite links (`/join/<code>`, valid for 30 days) add people as editors or viewers. Each device uploads its changes (added stops, expenses, to-dos, notes, order) to `tb_states`, and every device merges everyone's. Each change records who made it.

**Server settings:**
- `AUTH_SESSION_SECRET` (secret): signs sessions. Already set.
- `GOOGLE_CLIENT_ID` (var in `server/wrangler.toml`) and `GOOGLE_CLIENT_SECRET` (secret) come from a Google Cloud OAuth "Web application" client, with redirect URI `https://tripbook.rohandighe1.workers.dev/api/auth/google/callback`.
- `APPLE_BUNDLE_IDS` (var): the app's bundle ID, for Sign in with Apple.

**Apple Maps.** Settings (FlightView) or Menu > Map (TripBook) chooses Apple Maps, the default, or the app's own map. Apple Maps
is MapKit JS, authorised by a token from this app's Worker (`GET /api/mapkit-token`, signed-in users only; `server/mapkit.js`,
the same file in both apps). Until the Worker has a MapKit key, or if Apple rejects it, the app quietly uses its own map and the
setting says why. To turn it on, in the Apple Developer account create a Maps ID and a key with MapKit JS enabled, then on each
Worker (`cd server`):
```sh
wrangler secret put MAPKIT_TEAM_ID       # 10-character Team ID
wrangler secret put MAPKIT_KEY_ID        # the key's ID
wrangler secret put MAPKIT_PRIVATE_KEY   # paste the whole .p8 file
```
(or `MAPKIT_TOKEN` with a token made under Maps tokens in the developer account). No redeploy is needed after adding secrets.

**Security notes.** Attachments are written by tripmates, so the server only lets PDFs, common images and plain text
open in place; everything else (HTML, SVG...) is served as a download, sandboxed (`safeType` in `server/api.js`, and the
same list in `web/app.js`). Google sign-in only hands a session to this site, the apps' schemes, and the pages in
`ALLOWED_RETURN_PREFIXES` (just foodscape.blog's `/travel/`, whose other pages load third-party scripts). "Sign out
everywhere" sets `users.sessions_after`. The App Review sign-in, the assistant, reading confirmations and uploads are
rate-limited (`server/ratelimit.js`, table `tb_rate`); trips hold up to 1 GB of files. Deleting an account first deletes
the person's FlightView data through the `FLIGHTVIEW` binding, and stops if that fails.

**Applying the November 2026 security changes** (once, before or with `npm run deploy:server`):
```sh
cd server
wrangler d1 execute trip-sync --remote --command "ALTER TABLE users ADD COLUMN sessions_after INTEGER"
wrangler d1 execute trip-sync --remote --file schema.sql   # creates tb_rate; everything else is IF NOT EXISTS
```
Deploy FlightView's server first (so it accepts account deletion from waitlisted people), then this one. Until the
column exists, sign-in keeps working but "Sign out everywhere" fails; until `tb_rate` exists, nothing is rate-limited.

## Connecting AI agents (MCP)

People can connect an AI app (Claude, ChatGPT, or anything that speaks MCP) to TripBook and FlightView with one address,
`https://mcp.foodscape.blog/mcp`, shown under **Connected AI agents** in the account menu (website and iPhone app). It is
a Cloudflare Custom Domain of this same Worker (`routes` in `wrangler.toml`); on it only the agent paths answer (MCP,
OAuth, discovery, Google sign-in, which returns through foodscape.blog/travel/auth/), and the website and API stay on
`tripbook.rohandighe1.workers.dev`, where the agent paths point to the new address. Local testing: run `wrangler dev`
from a copy of `wrangler.toml` without the `routes` line (with it, wrangler dev rewrites every request to that host). The app reads trips and flights and, if allowed, adds to them: bookings from confirmation emails, plans,
places, expenses, to-dos, flights.

- **Sign-in** (`server/mcp/oauth.js`): OAuth 2.1 via `@cloudflare/workers-oauth-provider` (pinned 1.2.4), wrapped around the
  Worker in `server/worker.js`. Apps register themselves (dynamic registration, or a Client ID Metadata Document) and
  get a consent page (which app, where access goes, **Read** always, **Add** ticked by default), then the person signs
  in with their TripBook session or Google. Scopes `trips:read` and `trips:write`. Access tokens last an hour; a
  connection lasts 90 days from its last use. Waitlisted and declined accounts can't connect.
- **Tools** (`server/mcp/tools.js`, endpoint `server/mcp/server.js`, MCP Streamable HTTP, JSON responses, stateless):
  `list_trips`, `get_trip`, `list_flights`; with Add: `create_trip`, `add_reservation`, `add_stop`, `add_place`,
  `add_expense`, `add_todo`, `add_flight`, `import_flights_from_text`. Agents only add: nothing they can call changes or
  deletes. An agent writes to a trip as its own device (`tb_states` row `mcp-…`, using `app/src/core/trip.js` like the
  apps), signed "<name>'s agent (<app>)", so it shows as added by the agent in the itinerary, wallet and activity, and can
  be deleted like any tripmate's addition. Duplicates (same confirmation, or same name on the same day) are reported,
  not added. Editors and owners only; 300 additions an hour per connection. FlightView is reached through the
  `FLIGHTVIEW` binding with a five-minute session.
- **Managing**: `GET /api/me/agents`, `DELETE /api/me/agents/:id`; "Sign out everywhere" and account deletion disconnect
  every agent.

Connections are stored in the `OAUTH_KV` KV namespace (created December 2026; id in `wrangler.toml`). The Worker also has the
`global_fetch_strictly_public` compatibility flag (outbound fetches reach only the public internet). Local testing:
`MCP_ORIGIN="http://127.0.0.1:8787"` in `server/.dev.vars`.

## Common tasks

Plaintext `trip.json` and `docs-src/` are git-ignored. **Never commit them.**

**Import a prepared trip into someone's account** (they must have signed in once)
```sh
TRIP_PASSWORD='…' npm run trip -- decrypt south-africa
node tools/import-trip.mjs south-africa you@gmail.com partner@gmail.com:editor
```

**Publish website changes** (needs `wrangler` and a Cloudflare API token)
```sh
npm run deploy:web       # build + upload the site
npm run deploy:server    # when anything in server/ changes (and apply schema.sql with wrangler d1 execute)
npm run deploy:foodscape # build + put the site on foodscape.blog/travel/tripbook/ (commits to the foodscape.blog repo
                         # at ~/Documents/GitHub/foodscape.blog, or FOODSCAPE_DIR, and deploys its Firebase Hosting)
```

**Publish to the iPhone app**
```sh
cd app && npx eas-cli update --channel production -m "what changed"   # over-the-air, no new build needed
npx eas-cli build -p ios --auto-submit                                # new binary to TestFlight
```

## First iOS build (once, in your own terminal)

```sh
git clone https://github.com/rdighe/TripBook && cd TripBook/app
npm install
npx eas-cli@latest build -p ios --auto-submit
```
When prompted: sign in to Expo (`foodscape`) and your Apple ID, **reuse** the existing distribution certificate, let EAS create the provisioning profile and the App Store Connect app, and **reuse** the existing "[Expo] EAS Submit" API key. The build lands in TestFlight in about 20 minutes.

## Trip data reference (`trip.json`)

- `title`, `start`, `end`, `tz` (e.g. `+02:00`), `users` (sign-in names), `travelers` (`{initials, name, color}`), `defaultRate` (local currency per USD)
- `places`: map pins `{ id: {name, lat, lng, world?} }`
- `days[].stops[]`: `type` (flight/lodging/car/transfer/safari/activity/garden/food/idea/info), `time`, `title`, `note`, `place`, `res`, `next`, `flag`, `status` (`pending`/`idea`), `tz` (override)
- `recommendations[]`: Claude's ✨ ideas (`date`, `after`, `title`, `time`, `place`, `note`)
- `reservations[]`: booking cards (`emails: [{label, date, url}]`), `docs[]`: `{id, title, res}`, where `id` is the PDF's file name in `docs-src/`
- `budget[]`, `unbudgeted`, `todos`, `tips`, `route`, `diet`, `emailOwner`
