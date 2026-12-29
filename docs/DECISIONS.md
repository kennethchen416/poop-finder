# Decisions

Short records of choices made while building v1, and why. Change any of them — just update this file.

## Product

**Web app first, phone-first layout.** No app-store review, one codebase, installable from the browser. The map fills the screen; details open in a bottom sheet (side panel on desktop).

**OpenStreetMap for locations, our own database for codes and reviews.** OSM already maps many bathrooms and anyone can improve it. Door codes change often and need verification, which doesn't fit OSM, so they live in our database. Users can also add a bathroom that isn't on OSM (placed at their current position).

**"Verification" = on-site confirmation by someone else.** A code posted by one person is "Not verified yet" until a *different* signed-in user confirms it within 150 m. Authors can't verify their own codes. Each user has one vote per code (they can change it; re-confirming refreshes the date).

**The most recent on-site check wins.** If the last check was "didn't work", the code shows "Reported not working" even if older checks said it worked. Codes change, so recency matters more than totals.

**The radius lives in the database.** `presence_radius_m()` and `max_accuracy_m()` are the single source of truth; the app reads them at start-up for its messages and pre-checks (demo mode uses the defaults in `src/config.js`). To change the radius, add a migration that redefines `presence_radius_m()` and apply it. No app redeploy is needed. It was widened to 1 km for on-site testing on 2026-12-29 and set back to 150 m the same day (`20261229085239_presence_radius_150m.sql`).

**Location rules (your request: "you must be at the location").** Posting a code, confirming/denying, reporting a change and adding a new bathroom require a location fix with accuracy ±100 m or better, within 150 m of the bathroom. 150 m allows for GPS drift indoors and big buildings; tighten it in `presence_radius_m()` (SQL) and `PRESENCE_RADIUS_M` (`src/config.js`) — a test fails if they disagree.

**Reviews don't need location.** People often review after leaving. Ratings: cleanliness and overall quality, 1–5, optional comment (≤500 chars). One review per person per place; editing replaces it.

**Viewing is open; writing needs an account with a confirmed email.** Supabase blocks sign-in until the email is confirmed, so every write comes from a confirmed address.

**Scope rule for codes.** Only customer/public restrooms. The form requires ticking "not a home, office, dorm or staff-only room". Businesses can request removal without an account; moderators set `codes_hidden`.

## Privacy

- We never store users' coordinates. The server computes the distance and keeps only that number.
- Emails are never shown. Default display names are `user-xxxxxx`, never derived from the email; display names can't contain `@`.
- Individual votes are private (only counts are public).
- Reports (which may include a business email) are readable only by admins.

## Security

- All rules are enforced in PostgreSQL (row-level security + `security definer` functions with an empty `search_path`). The app's own checks are only there to give faster, friendlier messages.
- Tables `places`, `codes`, `code_votes` can't be written directly — only through `ensure_osm_place`, `add_place`, `submit_code`, `vote_code`.
- Rate limits: 20 codes and 10 new places per user per day.
- User text is always rendered as text (never HTML). An end-to-end test posts `<b>1984</b>` as a code to check this.

## Supabase

- **Explicit grants.** Supabase stopped exposing new `public` tables and functions to the Data API automatically (new projects from 30 May 2026, all projects from 30 Oct 2026). `20261224061015_data_api_grants.sql` grants exactly what the app uses; the database tests run with no automatic grants, so a missing grant fails them.
- **Publishable key** (`sb_publishable_…`) instead of the legacy anon key. It's public by design, so it's committed in `.env.example` and the workflows.
- **Changes reach the hosted project through GitHub Actions**, not a local CLI: the workflow previews on every push and only applies when started by hand with "apply" ticked. Secrets live only in GitHub repository secrets.
- **The access token is scoped** to this one project with the minimum permissions, not full account access.
- **Login settings in `supabase/config.jsonc`:** email confirmation on, minimum password length 8, redirects for GitHub Pages and localhost. Settings the file doesn't declare stay as they are on the hosted project.

## Added overnight (2026-12-24)

- **Nearby list** sorts the bathrooms already loaded for the visible map area by straight-line distance from your last location fix (within 5 minutes), otherwise from the map centre. Walking time assumes ~80 m/min. It follows the active filter.
- **Open now** uses a small built-in parser for common OpenStreetMap `opening_hours` forms instead of the full `opening_hours` library (LGPL, large). Anything it doesn't understand shows the raw hours with no open/closed badge, so it never guesses. Public-holiday rules are skipped; times use the phone's clock (the user is assumed to be near the bathroom).
- **Account recovery** uses Supabase's reset-password email; the link returns to the app, which asks for a new password. Reset requests never reveal whether an account exists. Users can also change their password and resend the confirmation email.
- **Login settings** couldn't be pushed by the workflow: `supabase config push` needs Add-ons (read) and Project settings (read-write) on the token. Rather than widen the token unattended, the step now warns and the settings are documented for the dashboard.

## Offline

- **What's saved on the phone:** the bathrooms in the last area loaded, plus the codes and reviews of the 40 most recently opened bathrooms (all public data; nothing about the user). Shown only when loading fails, with a "saved X ago" note.
- **Service worker:** pages are network-first (a new release shows immediately); hashed build files are cache-first. Map tiles, OpenStreetMap and Supabase are never handled by it. Saved files are matched ignoring `Vary`, because script requests carry an Origin header that would otherwise make every saved copy miss.

## Look

- Palette: mint-white `#F2FBF7` canvas, botanical green `#0E7C5B` for structure (top bar, active filter, verified), coral `#FF5E5B` for the main action on each screen. Coral buttons use dark text: white on coral is only 3:1. A unit test checks every text/background pair is at least 4.5:1 in light and dark mode. The "you are here" dot stays blue, as on most maps.
- Base map: CARTO Positron when a free CARTO key is built in (repo variable `CARTO_KEY`), OpenStreetMap's own tiles otherwise. CARTO has served blank "API key required" tiles to keyless requests since September 2026; those tiles load successfully, so the app can't detect them and must not ask CARTO without a key. If CARTO refuses a key outright (403, e.g. a key restricted to other websites), the app switches to OpenStreetMap after four failed tiles with none loaded.
- Lighthouse (phone profile, 2026-12-29): accessibility 100, SEO 100, performance 94–98, best practices 96 (the deduction is map-tile errors from the test machine's blocked network).

## Known limits (v1)

- **GPS spoofing.** A determined user can fake their location. Ideas for later: require two independent confirmations, weight votes by account age/reputation, flag accounts that "teleport".
- **OSM coordinates are trusted from the client** the first time a place is saved (`ensure_osm_place`). A malicious client could save an OSM id with wrong coordinates. Fix later with a server-side check against Overpass (e.g. an Edge Function).
- **Codes are public to anyone.** That's the point of the app, but it means businesses may object — hence the removal flow.
- **Map tiles and Overpass** use free public servers with fair-use limits (see README).

## Tech

- Plain JavaScript (ES modules) + Vite, no framework: easy to read and change; the UI is small.
- Leaflet for the map (light, mature, works well on phones).
- Supabase: Postgres + auth + auto-generated REST API with a generous free tier.
- Demo backend mirrors the database rules in JavaScript so the app works with zero setup; unit tests run the same scenarios against both.
