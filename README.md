# TripBook

A private, Wanderlog-style trip planner for friends and family: itinerary with map, reservations with tickets and booking emails, budget, places to visit, to-dos, and live sync between everyone on a trip. It runs as an iPhone app (TestFlight) and as a website.

**Everything is end-to-end encrypted.** Each trip is encrypted with its own password (AES-256-GCM, key from PBKDF2-SHA256 with 600k iterations). The website, the app and the sync server only ever see encrypted data.

- Website: https://tripbook.rohandighe1.workers.dev
- Expo project: `@foodscape/tripbook`. iOS bundle ID: `com.rohanatstanford.tripbook`.

## How it fits together

| Folder | What it is |
|---|---|
| `web/` | The app UI: a single `index.html` (plus a service worker, manifest and icons). |
| `trips/<name>/` | One folder per trip: `trip.enc.json` (encrypted trip) and `docs/*.enc` (encrypted PDFs). |
| `tools/trip.mjs` | Creates, decrypts and encrypts trips. |
| `tools/build.mjs` | Inlines Leaflet and every encrypted trip into `index.html`, writes `dist/` (website) and `app/web/bundle.js` (iOS app). |
| `tools/deploy-web.mjs` | Uploads `dist/` to the website. |
| `server/` | The Cloudflare Worker that serves the website (from Workers KV) and runs live sync (D1 database). |
| `app/` | The Expo iOS app: a native shell around the bundled web app that adds Face ID, reminders and PDF viewing. |

Signing in: you enter your **name** and the trip **password**. The app tries the password against every trip and opens the one it unlocks. Each device remembers unlocked trips; **🧳 Trips** switches between them, adds another trip, or locks one.

Every change (stops, places, expenses, to-dos, notes) records who made it and when. Changes sync live through the server, encrypted with a per-trip `syncKey` that lives inside the encrypted trip.

## Common tasks

Plaintext `trip.json` and `docs-src/` are git-ignored. **Never commit them.**

**Add a trip**
```sh
TRIP_PASSWORD='choose-one' npm run trip -- new paris-2027 "Paris · May 2027" "Rohan,Chandani"
# edit trips/paris-2027/trip.json (and drop PDFs into trips/paris-2027/docs-src/), then:
TRIP_PASSWORD='choose-one' npm run trip -- encrypt paris-2027
```

**Edit a trip**
```sh
TRIP_PASSWORD='…' npm run trip -- decrypt south-africa   # trips/south-africa/trip.json + docs-src/
# edit
TRIP_PASSWORD='…' npm run trip -- encrypt south-africa
```

**Publish website changes** (needs `wrangler` and a Cloudflare API token)
```sh
npm run deploy:web       # build + upload the site
npm run deploy:server    # only when server/worker.js changes
```

**Publish to the iPhone app**
```sh
npm run build                 # refresh app/web/bundle.js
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
- `budget[]`, `unbudgeted`, `todos`, `tips`, `route`, `diet`, `emailOwner`, `syncUrl`, `syncKey`
