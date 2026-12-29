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

- [ ] Testing: on-site radius temporarily 1 km (2026-12-29). Set back to 150 m after on-site testing.
- [ ] GitHub still lists Claude as a contributor on the repo page (2026-12-29). The git history is clean: every commit on main is authored by kennethchen416, with no co-author lines, and GitHub's contributors API returns only kennethchen416. Likely a stale GitHub cache: recheck after the next merge; if it persists, ask GitHub Support to refresh the contributors cache.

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
