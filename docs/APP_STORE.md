# TripBook: App Store submission pack

Bundle ID `com.rohanatstanford.tripbook` · Team `38WJJ8J662` · Expo project `@foodscape/tripbook` · Distribution: **Unlisted**.
Sister app: FlightView (`FlightView/docs/APP_STORE.md`). They share one account, so one review demo login works in both.

TripBook is now a **fully native** iPhone app (Expo Router, React Native). It no longer shows the website in a web view,
so the guideline 4.2 ("web wrapper") risk the earlier pack worried about no longer applies to TripBook.

## 1. Checklist: what only you can do

Do these in order. Items marked ★ block submission.

**Accounts and secrets**
- [ ] ★ **Pick a support email** and replace `SUPPORT_EMAIL` (twice) in `web/support.html`. Apple needs a Support URL with a way to reach you; that page is it.
- [ ] ★ **Set the review demo login** on the TripBook server:
  `cd server && npx wrangler secret put REVIEW_EMAIL` (e.g. `appreview@foodscape.blog`), then `npx wrangler secret put REVIEW_PASSWORD` (a long random one; `openssl rand -base64 18` makes one).
- [ ] Optional: `npx wrangler secret put GOOGLE_PLACES_KEY` for better photos (see the earlier notes on Google's free allowance).

**Deploy (in this order)**
- [ ] ★ Merge this work to `main`, then: `npm run deploy:server` (adds `/api/auth/review`), `npm run deploy:web`, `npm run deploy:foodscape` (publishes the updated privacy policy and `support.html`).
- [ ] ★ Copy `web/support.html` to `foodscape.blog/public/travel/support.html` as well (the privacy page at `/travel/privacy.html` links to `support.html` next to it), commit and deploy foodscape.blog. Check that https://foodscape.blog/travel/support.html opens.

**Demo account**
- [ ] ★ Sign in once in the app with **App Review sign-in** (under the Google and Apple buttons) using the secrets above, so the account exists and is approved.
- [ ] ★ Give it a sample trip. Fastest: edit the first lines of `tools/seed-demo-trip.mjs` to point at `https://tripbook.rohandighe1.workers.dev` instead of `127.0.0.1:8787`, then run it with a file holding `REVIEW_EMAIL=…` and `REVIEW_PASSWORD=…` (it creates "Cape Town & Kruger", Dec 12–20, with places, bookings, expenses, checklists and notes). Or make a trip by hand.

**Build**
- [ ] ★ **New binary (build 8).** This round changes app-level settings (privacy manifest, permission strings, iPhone-only), which over-the-air updates can't deliver:
  `cd app && npx eas-cli@latest build --platform ios --profile production --local` then `npx eas-cli@latest submit --platform ios --path <the .ipa>`.
  (Build 7, built earlier, works too for TestFlight, but it lacks the privacy manifest and this round's fixes.)

**Screenshots** (6.9" iPhone, 1320×2868, required; the app is now iPhone-only, so no iPad screenshots)
- [x] `docs/app-store/screenshots/01-trips.png`: the trips screen (done, from the Simulator with sample data).
- [ ] ★ The rest: Overview (trip pass and route), Travel wallet, Itinerary, Map day stories, a stop with its photo, Budget. I captured all of them, but iOS's notification-permission prompt covered the middle of each, so they can't be used. Two ways to finish:
  - **On your iPhone** (6.9" models: 16/17/18 Pro Max or Plus; 6.5" screenshots are also accepted): sign in as the demo account, open each screen and take screenshots.
  - **In the Simulator** (how I made 01): start `wrangler dev` in `server/`, seed it with `tools/seed-demo-trip.mjs`, then run the app with `EXPO_PUBLIC_TRIPBOOK_SERVER`, `EXPO_PUBLIC_DEMO_TOKEN` and `EXPO_PUBLIC_DEMO_TOUR` set (see `app/src/lib/demoTour.ts`). Tap **Allow** on the notification prompt the first time, and the screens come out clean.
- [ ] FlightView's screenshots are not done (see `FlightView/docs/APP_STORE.md`).

**App Store Connect**
- [ ] ★ Create the app record if it doesn't exist; fill in the metadata below.
- [ ] ★ App Privacy questionnaire (section 5), age rating questionnaire, Review notes and the demo login (section 3).
- [ ] ★ **Request unlisted distribution** (section 2), before or together with the first submission.
- [ ] Submit for review.

## 2. Unlisted distribution request (paste into Apple's form)

> **App:** TripBook (com.rohanatstanford.tripbook), a private, invite-only trip planner.
> **Audience:** A small, closed group: the developer's family and friends who plan trips together. Access requires the developer's approval: new sign-ups land on a waitlist and see nothing until an admin approves them, and trips are visible only to people invited to that trip by link.
> **Why unlisted:** The app is not intended for the general public and has no public content, discovery or search. It will be shared with the group by direct link.
> **Distribution:** Direct App Store link sent to approved members. Free, no in-app purchases, no ads.
> **Contact:** *(your name and support email)*

If Apple declines (an informal audience is the main risk), use a **TestFlight public link** (up to 10,000 testers, builds last 90 days) or a normal listing.

## 3. App Review information

**Sign-in required: yes.** On the first screen, tap **App Review sign-in** (below "Continue with Apple") and enter:
Email `<REVIEW_EMAIL>` · Password `<REVIEW_PASSWORD>`

**Notes for the reviewer:**

> TripBook is an invite-only trip planner for a small circle of family and friends. New Google or Apple sign-ups wait for the owner's approval, so please use **App Review sign-in** at the bottom of the first screen with the demo account above; it is approved and has a sample trip ("Cape Town & Kruger").
>
> Things to try: open the trip; the Overview shows the trip pass, what's next, the route (swipe the strip of stops to move the map) and the travel wallet (tap a stack of flights or stays to open it). The Itinerary shows each day; hold a stop to reorder, swipe a stop left to remove it. The map button shows each day's stops with photos. Budget splits expenses between tripmates. The + button adds places, reservations, stays, flights, expenses, files and to-dos.
>
> **AI assistant (Google Gemini):** the Explore tab and reading booking confirmations. The first time either is used, the app asks for permission to share trip details with Google Gemini. Declining cancels the request.
>
> **Account deletion:** trips screen → tap the avatar (top right) → Delete account.
>
> **Privacy policy:** https://foodscape.blog/travel/privacy.html (linked on the sign-in screen and in each trip's More tab).
>
> There are no purchases, ads, tracking or public user content. Trips are visible only to the tripmates invited to them.

## 4. App Store Connect metadata

| Field | Value |
|---|---|
| Name | TripBook |
| Subtitle (≤30) | Plan trips together |
| Category | Travel (secondary: Productivity) |
| Promotional text | Every day, booking and expense of your trip in one private place, shared live with your tripmates. |
| Keywords (≤100) | trip,itinerary,travel,planner,group,budget,expenses,packing,reservations,map,vacation,flights |
| Support URL | https://foodscape.blog/travel/support.html |
| Marketing URL | https://foodscape.blog/travel/ |
| Privacy Policy URL | https://foodscape.blog/travel/privacy.html |
| Copyright | © 2026 Rohan Dighe |
| Price | Free |
| Export compliance | `ITSAppUsesNonExemptEncryption = false` (HTTPS only) |

**Description**

> TripBook is a private trip planner for you and the people you travel with.
>
> • A trip at a glance: your trip as a boarding pass, what's next, and the whole route on a map you scroll through by time.
> • A travel wallet: flights as tickets, stays with their dates, and every confirmation number one tap away.
> • Day by day: places, times and notes for each day, with photos, travel time between stops and the day's route on the map. Drag to reorder.
> • Budget and splitting: expenses in two currencies, who paid, who owes whom, and how to settle up.
> • Places to visit, checklists and notes, shared with everyone on the trip.
> • Shared live: invite tripmates to edit or just view; every change shows who made it.
> • Optional assistant: ask questions and get ideas from Google's Gemini, only after you agree to share trip details.
> • On the trip: works offline once opened, reminders before flights and check-ins, Face ID lock, tickets and files on your phone, light and dark.
>
> TripBook is invite-only: no ads, no tracking, no public sharing.

## 5. Age rating and privacy answers

- **Age rating:** no violence, mature content, gambling or unrestricted web access; no public user content (trips are private to invited members). Declare the AI assistant if asked. Expect 4+.
- **App Privacy ("nutrition label").** Data used to track you: **none**. Data linked to you, all for App Functionality:
  - Contact Info: Name, Email Address
  - Identifiers: User ID
  - User Content: Photos or Videos (files and screenshots you attach), Other User Content (trips, notes, expenses)
  Data is shared with Google (Gemini) only after consent, and is not used for advertising. Location is not collected.
- The app's privacy manifest (`ios.privacyManifests` in `app/app.json`) declares the same, with `NSPrivacyTracking = false` and the required-reason API entries Expo's modules use.
- Third-party SDKs: Expo modules and React Native libraries only. No analytics or ad SDKs.

## 6. Guideline checklist

| Guideline | Status |
|---|---|
| 2.1 Reviewer can reach every feature | App Review sign-in on the native sign-in screen and the website; needs the two secrets and the server deployed |
| 4.2 Minimum functionality | Fully native app now |
| 4.8 Login services | Sign in with Apple offered alongside Google |
| 5.1.1(i) Privacy policy | On the sign-in screen, in More, and in metadata; updated for photos and FlightView |
| 5.1.1(v) Account deletion | Account menu → Delete account |
| 5.1.2(i) Data to third-party AI | Consent prompt before any Gemini call (assistant and confirmation reading), app and website |
| Permission strings | Face ID, location, photo library |
| Privacy manifest | `ios.privacyManifests` in `app/app.json` |
| Devices | iPhone only (`supportsTablet: false`); runs on iPad in iPhone mode |
| 2.5.2 Code delivery | Over-the-air updates change JavaScript only; don't change the app's purpose through them |
| 5.2 Third-party content | Place photos from Wikipedia/Wikimedia Commons (credited on each photo) and, optionally, Google Places; OpenStreetMap search and routing |
