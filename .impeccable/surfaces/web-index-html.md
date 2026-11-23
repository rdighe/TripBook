---
version: 1
slug: "web-index-html"
primary_target: "web/index.html"
related_targets: ["web/app.js","web/styles.css","web/shell.js"]
---

# TripBook app (iPhone-first; web adapts)

Mode: Operate. Platform: ios (WebView shell; the same file is the website).
Audience and job: a couple and their friends and family planning, then living, a shared trip.
Constraints: photos only from Wikipedia/Commons (credited); OpenStreetMap tiles; offline after first open; owner/editor/viewer roles.

## Direction contract

seed: none (owner-pinned: their Wanderlog screenshots are binding; the earlier iOS-list direction was rejected as "too basic and AI-designed")

THESIS: A trip you can see. Real photos lead (the trip's cover, every place card), in Wanderlog's arrangement. It refuses the grey settings-list look of the rejected pass.

OWN-WORLD: White cards with soft shadows on a pale grey ground; Nunito Sans at heavy weights (800–900 for headings); coral #F2543D for the active tab underline and brand moments; blue #3B5BDB for actions and links; black pills and round black floating buttons; the assistant button in a red-to-pink gradient (pinned); day colours on markers and route lines.

STORY: Open a trip, see its cover and who's going, jump to a day with the chips, scan the day's places as photo cards with travel times, and add or ask from the floating buttons.

FIRST VIEWPORT: Cover photo (~220px) with home, cover-picker and export controls; the overlapping title card; tabs; on Overview the reservations icon row and the first section; floating buttons bottom right.

SIGNATURE: Each day reads as a photo-led route: a huge day heading, an "Optimize route" summary, check-out and check-in pills, then numbered photo cards joined by dashed travel legs.

RISK: Wikipedia matches can be wrong. Accept only matches near the place, and fall back to a day-coloured marker tile.
