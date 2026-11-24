# TripBook: App Store submission pack

Bundle ID `com.rohanatstanford.tripbook` · Team `38WJJ8J662` · Expo project `@foodscape/tripbook` · Distribution: **Unlisted**.
Sister app: FlightView (`FlightView/docs/APP_STORE.md`). They share one account, so submit both with the same review demo login.

## 1. Before you submit (things only you can do)

- [ ] **Set the review demo login** on the TripBook Worker (`cd server`):
  `wrangler secret put REVIEW_EMAIL` (e.g. `appreview@foodscape.blog`) and `wrangler secret put REVIEW_PASSWORD` (a long random one). Then `npm run deploy:server`.
  Without these, App Review lands on the waitlist screen and will reject under 2.1 (they can't reach any feature).
- [ ] **Seed the demo account** (optional but strongly recommended): sign in once as the demo user, create one trip with a couple of days, a reservation, an expense and a to-do, so the reviewer sees a populated app. (`tools/import-trip.mjs` can import a prepared trip.)
- [ ] **Deploy** the Worker (new `/api/auth/review` route) and the website (`npm run deploy:web`), and publish the updated privacy policy (`web/privacy.html`; the copy at `foodscape.blog/travel/privacy.html` is already updated: deploy foodscape.blog).
- [ ] **Confirm the contact details** the privacy policy points to (it links to foodscape.blog). Apple needs a working **Support URL** with a way to reach you. If foodscape.blog has no contact page or email, add one.
- [ ] **New binary**: `npm run build && cd app && npx eas-cli build -p ios --auto-submit`. App-level changes (permission strings, privacy manifest, `requireFullScreen`) need a new build; OTA updates can't deliver them.
- [ ] **Screenshots**: 6.9" iPhone (required) and 13" iPad (required because `supportsTablet` is true; or set `supportsTablet:false` and skip). Capture them from a real device or Simulator with the demo data; do not use browser mock-ups.
- [ ] **Request unlisted distribution** (text below) *before* or together with the first submission.

## 2. Unlisted distribution request (paste into Apple's form)

> **App:** TripBook (com.rohanatstanford.tripbook), a private, invite-only trip planner.
> **Audience:** A small, closed group: the developer's family and friends who plan trips together. Access requires the developer's approval: new sign-ups land on a waitlist and see nothing until an admin approves them, and trips are visible only to people invited to that trip by link.
> **Why unlisted:** The app is not intended for the general public and has no public content, discovery or search. It will be shared with the group by direct link.
> **Distribution:** Direct App Store link sent to approved members. Free, no in-app purchases, no ads.
> **Contact:** *(your name / email)*

If Apple declines (the audience is informal, which is the main risk), fall back to **TestFlight public link** (up to 10,000 testers, 90-day builds) or a regular listing.

## 3. App Review information

**Sign-in required: yes.** Demo account (fill in the secrets you set):

- Tap **App Review sign-in** at the bottom of the first screen (below "Continue with Apple"), then enter:
- Email: `<REVIEW_EMAIL>`   Password: `<REVIEW_PASSWORD>`

**Notes for the reviewer** (paste into App Review Notes):

> TripBook is an invite-only trip planner for a small circle of family and friends. Because new Google/Apple sign-ups wait for the owner's approval, please use the **App Review sign-in** link at the bottom of the sign-in screen with the demo account above; it is already approved and has a sample trip.
>
> Native iOS features beyond the web content (guideline 4.2): Sign in with Apple, optional Face ID lock (iOS prompts on relaunch after a trip is opened), local trip reminders (notification permission is requested on first use), native PDF/image viewer for tickets, share sheet for invite links, Apple Maps (MapKit JS), offline use from an on-device copy, and deep links (`tripbook://join/…`).
>
> **AI assistant (Google Gemini):** the sparkle button in a trip. The first time it is used (assistant, "Suggest things to do", or importing a confirmation), the app asks for explicit permission to share trip details with Google Gemini. Declining cancels the request.
>
> **Account deletion:** Trips screen → account (initials) menu → Delete account (type DELETE to confirm). Also available to accounts still on the waitlist.
>
> **Privacy policy:** https://foodscape.blog/travel/privacy.html (also linked on the sign-in screen and in the trip menu).
>
> There are no purchases, ads, tracking or user-generated public content. Trips are visible only to invited tripmates (owner/editor/viewer roles).

## 4. App Store Connect metadata

| Field | Value |
|---|---|
| Name | TripBook |
| Subtitle (≤30) | Plan trips together |
| Category | Travel (secondary: Productivity) |
| Promotional text | Every day, booking and expense of your trip in one private place, shared live with your tripmates. |
| Keywords (≤100) | trip,itinerary,travel,planner,group,budget,expenses,packing,reservations,map,vacation |
| Support URL | https://foodscape.blog/travel/ *(must show a way to contact you)* |
| Marketing URL | https://foodscape.blog/travel/ |
| Privacy Policy URL | https://foodscape.blog/travel/privacy.html |
| Copyright | © 2026 Rohan Dighe |
| Price | Free |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` is set (HTTPS only) |
| Sign-in info | Demo account above |

**Description**

> TripBook is a private trip planner for you and the people you travel with.
>
> • **Itinerary on a map** – plan each day with places, times and notes; see travel time between stops and a colour-coded route per day.
> • **Reservations in one place** – flights, stays, cars, transfers and activities with confirmation numbers, addresses and tickets.
> • **Budget and splitting** – multi-currency expenses, who paid, who owes, settle up.
> • **Places and to-dos** – a wish list you can drop into any day, plus shared checklists and notes.
> • **Shared live** – invite tripmates by link as editors or viewers; every change shows who made it.
> • **Optional assistant** – ask questions and get suggestions from Google's Gemini, only after you agree to share trip details.
> • **On the trip** – works offline once opened, trip reminders, Face ID lock, tickets and PDFs on your phone.
>
> TripBook is invite-only: no ads, no tracking, no public sharing.

## 5. Age rating and privacy answers

- **Age rating:** answer the questionnaire truthfully: no violence, mature or gambling content, no web browsing, no unmoderated public UGC (trips are private to invited members). Mention the generative-AI assistant if asked. Expect 4+.
- **App Privacy ("nutrition label")**: *Data used to track you: none.* *Data linked to you* (purpose: App Functionality): Contact Info → Name, Email Address; Identifiers → User ID; User Content → Other User Content (trip content and attachments). Data is shared with Google (Gemini) only after consent, and is not used for advertising.
- The in-app privacy manifest (`ios.privacyManifests` in `app/app.json`) declares the same, with `NSPrivacyTracking = false` and the required-reason API entries Expo's modules use.
- Third-party SDKs: Expo modules only, plus react-native-webview. No analytics or ad SDKs.

## 6. Guideline checklist (state after this pass)

| Guideline | Status |
|---|---|
| 2.1 Reviewer can reach every feature | **Fixed in code** (`/api/auth/review`, "App Review sign-in") — needs the two secrets set and the Worker deployed |
| 4.2 Minimum functionality (WebView shell) | Mitigated by native features (above); explained in review notes. Residual risk: moderate |
| 4.8 Login services | Sign in with Apple offered alongside Google ✔ |
| 5.1.1(i) Privacy policy | In-app + metadata link ✔ (updated to cover FlightView) |
| 5.1.1(v) Account deletion | In-app, works from the waitlist too ✔ |
| 5.1.2(i) Sharing data with third-party AI | **Fixed**: explicit consent prompt before any Gemini call |
| Permission strings | **Fixed**: added location, camera, photo library strings (file picker / "Show my location" previously had none) |
| Privacy manifest | **Fixed**: `ios.privacyManifests` added |
| iPad multitasking (ITMS-90474) | **Fixed**: `requireFullScreen: true` (app is portrait-only) |
| 2.5.2 Code delivery | OTA updates via expo-updates change web content only; don't change the app's purpose via OTA |
| 5.2 Third-party content | Place photos (Wikipedia) and OSM tiles/Nominatim are attributed and used within their terms; keep tile caching light |
