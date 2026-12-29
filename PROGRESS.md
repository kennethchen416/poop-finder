# Progress

_Last updated: 2026-12-24_

## Status: v1 working in demo mode; ready for a Supabase project and a GitHub repo

### Done
- [x] Database schema with security rules (`supabase/migrations/20261223000000_init.sql`)
  - places, codes, code_votes, reviews, reports, profiles
  - On-site checks (150 m, ±100 m accuracy) for posting, verifying and changing codes and adding places
  - Code changes keep history; authors can't verify their own codes; business removal (`codes_hidden`)
- [x] Map of OpenStreetMap bathrooms (Overpass) merged with our data, filters, pin legend
- [x] Bathroom sheet: codes with verification status, Works / Didn't work / Code changed, history
- [x] Reviews: cleanliness + overall (1–5) + comment; edit/delete your own
- [x] Accounts (email + password, email confirmation in Supabase mode)
- [x] Report a problem / business removal request (no account needed)
- [x] Add a bathroom at your current location
- [x] Demo mode with in-browser data and "Pretend I'm on site"
- [x] Tests: 35 unit, 33 database, 9 API (PostgREST), 12 browser — all passing
- [x] CI workflow and manual GitHub Pages deploy workflow

### Needs you
- [x] GitHub repo created and `main` pushed
- [x] Supabase project created (`emkhzusppbpreptdbmyu`); repo wired to it (publishable key, grants migration, login config, Supabase workflow)
- [x] Repo secrets added; both migrations applied to the hosted database (2026-12-24); live read-only check passes
- [ ] Login settings (site URL, redirect URLs, min password length 8): token lacks permission for `config push` — set them in the dashboard or widen the token
- [x] Published on GitHub Pages: https://kennethchen416.github.io/poop-finder/ (redeploys on every merge to main)
- [ ] Custom SMTP sender (e.g. Resend) before other people sign up
- [ ] Decide the licence for user-contributed data (codes/reviews). Suggestion: ODbL, to match OpenStreetMap
- [x] Name: Poop Finder (repo: github.com/kennethchen416/poop-finder)

- [x] On-site test passed (2026-12-29): posted a code and confirmed it from a second account at a 1 km radius; radius set back to 150 m afterwards.

### Next ideas (in rough priority order)
1. Test on a real phone over https (GitHub Pages) with real Supabase
2. Pin clustering for dense areas
3. Stronger anti-spoofing: two confirmations to verify, reputation weighting
4. Server-side check of OSM coordinates in `ensure_osm_place`
5. Moderator view inside the app (instead of the Supabase dashboard)
6. Offline support (service worker) and "last viewed" codes cached for spotty signal
7. Search by place name / address

## How to resume
- `npm install && npm run dev` — runs in demo mode
- `npm test`, `npm run test:db`, `POSTGREST_BIN=… npm run test:api`, `npm run test:e2e`
- Decisions and their reasons: `docs/DECISIONS.md`

## Overnight log (2026-12-24, branch `overnight-improvements`)

Rules for this session: work on a branch (main untouched), nothing applied to Supabase,
nothing published, every change tested. Needs-approval items are listed in the PR.

- [x] Nearby list (closest bathrooms by distance, walking time, back to list) — unit + 3 e2e tests
- [x] Open-now status from opening hours (common OSM formats; unknown formats show raw hours) — 8 unit tests
- [x] Forgot password, set new password from reset link, change password, resend confirmation email — 5 unit + 1 e2e test
- [x] Selected pin stays visible beside the details panel (bug found by a new layout test on CI)
- [x] Password-reset return can't be missed during start-up (bug found in review; unit test added)
- [x] Verified: 51 unit, 33 database, 9 API (PostgREST), 18 browser tests locally; CI green on the branch
- [x] Preview updated (demo mode); pull request opened with the morning report

### State at the end of the night
- Supabase: both migrations applied to the live project; read-only connection check passed.
  Login settings (site URL, redirect URLs, min password 8) set by hand on 2026-12-24 and confirmed by the workflow's config diff.
- `main` history rewritten so every commit is authored by kennethchen416; the original is on
  `backup/main-before-rewrite` (identical files).
- Branch `overnight-improvements` holds tonight's work, waiting for review/merge.
- PR #1 merged; GitHub Pages published on 2026-12-24.

## Overnight log (2026-12-29, branch `overnight-2`)

- [x] On-site radius back to 150 m: migration `20261229085239_presence_radius_150m.sql`, applied to the live project (live check: 150)
- [x] Offline support: last area + 40 most recently opened bathrooms saved on the device; service worker so the app opens with no signal; live-mode browser tests against a mocked Supabase
- [x] Share link to a bathroom (Share button; address bar follows the open bathroom; links open straight to it)
- [x] Change display name (account dialog; checked against the real database layer)
- [x] New colour palette: mint-white #F2FBF7 canvas, botanical green #0E7C5B top bar/structure, coral #FF5E5B main buttons (dark text on coral for contrast); contrast test for every colour pair in light and dark mode
- [x] Lighthouse audit: fixed low-contrast top-bar buttons; accessibility 100 and SEO 100 in light and dark mode; performance 94–98
- [x] Lucide icons: key / toilet / shop / question-mark pins (shape + colour), chips and floating buttons
- [x] Teardrop markers (tip on the exact spot) and clustering when zoomed out (numbered, coral ring if any has a code)
- [x] CARTO Positron base map, falling back to OpenStreetMap tiles if CARTO can't load; needs a free CARTO key (repo variable CARTO_KEY)
- [x] Fix (2026-12-29): without a key the app now uses OpenStreetMap tiles outright (CARTO serves blank "API key required" tiles to keyless requests since Sept 2026, which the fallback couldn't detect); tile address moved to CARTO's current `rastertiles/light_all`; the CARTO credit no longer lingers after switching to OpenStreetMap
- [x] Verified (62 unit, 33 database, 11 API, 30 browser, CI green); preview updated; PR #4 opened with the morning report

### Needs the owner (2026-12-29)
- Free CARTO key → repository variable `CARTO_KEY` (done 2026-12-29; takes effect when PR #4 merges and the site redeploys)
- Merge PR #4 (site republishes automatically)
- Contributor sidebar still lists "claude": try renaming `main` and back, else GitHub Support
- Email sender (Gmail app password, or domain + Resend) before friends sign up
