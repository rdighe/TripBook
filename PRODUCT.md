# Product

<!-- impeccable:product-schema 1 -->

## Platform

ios

The iOS app (Expo Router, `app/src/`) is the primary surface. It is being rebuilt as native screens: sign-in, the waitlist, trips, members, invites, a trip's Overview and Itinerary, the map (Apple Maps) and place search are native; Explore, Budget, More and the edit sheets still show the web screens inside the app (`app/src/components/TripWeb.tsx`, the page's `?embed=1` mode) until they are rebuilt. Trip logic shared with the website (edits, merging between devices, day stops) is in `app/src/core/trip.js` and must match `web/app.js`. The website (`web/`) runs at tripbook.rohandighe1.workers.dev and foodscape.blog/travel/tripbook.

## Users

Rohan, his partner and their friends and family: small groups (2–8 people) planning a shared trip, then using the plan on the trip itself. Before the trip they plan at home on a phone, sometimes on a laptop. During the trip they use it one-handed while walking, at airport gates, in taxis and at hotel desks, often with poor connectivity.

## Product Purpose

A private, invite-only trip planner in the Wanderlog mould: everything for a trip in one place (day-by-day itinerary on a map, reservations with tickets and booking emails, budget and expense splitting, places to visit, checklists and notes), shared live with tripmates. Success is that nobody digs through email or chat for a confirmation number, a time or an address during the trip.

## Positioning

Wanderlog and Wanderlog Pro's functionality for a private circle, with no ads, no paywall and no public sharing. It is invite-only by link, with owner, editor and viewer roles. Every change records who made it. It works offline once opened.

## Operating Context

- Sign in with Google (web and app) or Apple (app). Invite links (`/join/<code>`) add tripmates as editors or viewers.
- Live sync: each device uploads its changes; everyone merges everyone's, with an activity log of who changed what.
- On the phone: Face ID lock, local reminders before flights, transfers and check-ins, native PDF viewer and share sheet. Maps, Gmail, phone and WhatsApp links open the native apps.
- Map tiles come from OpenStreetMap: the site sends its origin as the referrer and bulk tile downloads are not allowed. Place search uses OpenStreetMap Nominatim.

## Capabilities and Constraints

Wanderlog and Wanderlog Pro parity, all free to the user:
- Trips: create, rename, change dates, delete, leave; upcoming and past lists; tripmates with roles; invite by link.
- Itinerary: days with stops (times, notes, attachments), reorder, add places by search, travel time and distance between stops, route optimization for a day, day route in Google Maps, map with per-day colours, place details.
- Places to visit (wish list) and adding them to a day; recommendations, labelled as suggestions.
- Reservations: flights, lodging, car rental, transfers and activities, with confirmation numbers, times, addresses, contacts, cancellation policy, booking-email links and encrypted ticket PDFs.
- Budget: multi-currency with an exchange rate, categories, paid vs owed, points redemptions, expense splitting and settle-up between tripmates.
- Checklists and to-dos, shared notes, activity log.
- Offline: the app bundle and viewed data and maps stay available; calendar (.ics) export; print.
- AI trip assistant (confirmed): answers questions and suggests places using Gemini through the server. It is clearly labelled and optional.
- Real travel times (confirmed): road routing from a free OpenStreetMap-based service; straight-line estimates only as a fallback.
- Not included (decided): forwarding booking emails into a TripBook address (needs a custom domain) and live flight status (paid API).

## Brand Commitments

- Name: **TripBook**. Confirmed to keep.
- Icon: to be redesigned (the earlier sun-over-dunes icon is retired).
- The UI should not read as AI-generated. Wanderlog is the explicit functional and experiential reference.
- Binding (from the owner's Wanderlog screenshots, after rejecting a plain iOS-list design as "too basic and AI-designed"): a cover photo with an overlapping white title card (dates, tripmate avatars, black "Share" pill); top text tabs with a coral underline; a "Reservations and attachments" icon row with count badges; big bold collapsible section headings; on Itinerary, day chips, very large day headings with an editable subheading, an "Optimize route" line with total time and distance, check-in/check-out pills, white place cards with a numbered day-colour marker, photo thumbnails and category tags, and travel connectors with dashed lines; floating round buttons for the assistant (red-to-pink gradient), the map and "+" (black); a full-screen map with round white controls. A bold, rounded sans (Nunito Sans).

## Evidence on Hand

- One real trip: "South Africa · December 2026" (15 days, 14 reservations, 3 ticket PDFs, budget, to-dos), stored in the owner's account. Use it as real content; do not invent other trips, users, reviews or stats.
- Photos come from Wikipedia and Wikimedia Commons (free, credited, no key), matched to places by name and checked against coordinates. There is no paid places API, so there are no opening hours or ratings for the trip's existing places.

## Product Principles

1. The trip comes first: what's next, where and when is never more than a tap away.
2. Shared by default: every edit is visible to tripmates and attributed to its author.
3. Works where travel happens: one hand, bad signal, glanceable.
4. Private circle, not a social network: no public pages, no discovery feed of strangers.
5. Suggestions are always labelled as suggestions and never mixed up with bookings.

## Accessibility & Inclusion

Use iOS-standard sizes (44pt tap targets), respect Dynamic Type where possible, and keep strong contrast for outdoor, in-sunlight use. Status must never rely on colour alone.
