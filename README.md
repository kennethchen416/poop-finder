# Poop Finder

An open-source map of bathrooms you can actually use: public restrooms, and customer restrooms
with a door code. Codes are crowdsourced and kept honest by **on-site verification** — you have to
be at the bathroom to post, confirm or change a code. People can also rate each bathroom for
**cleanliness** and **overall quality**.

- Bathroom locations come from [OpenStreetMap](https://www.openstreetmap.org) (amenity=toilets, plus cafés/shops tagged toilets=yes).
- Codes, verifications, reviews and user-added bathrooms live in a [Supabase](https://supabase.com) (PostgreSQL) database.
- Phone-first web app (installable to the home screen). Plain JavaScript + [Leaflet](https://leafletjs.com) + [Vite](https://vitejs.dev).

What you can do: browse the map or a **Nearby** list sorted by walking distance, see whether a place is **open now**
(from OpenStreetMap opening hours), filter by free/public, has-code, accessible or well-rated, read and post codes,
confirm or report changed codes on site, review bathrooms, add missing ones, and report problems. Accounts use
email + password with confirmation, password reset and change password.

**Also:** a Nearby list sorted by walking distance, "open now" from OpenStreetMap hours, share links that open straight to a bathroom, password reset, and offline use: recently viewed bathrooms and their codes are kept on the phone, and the app opens with no signal (handy in basements).

## How codes work

| Action | Who | Where |
| --- | --- | --- |
| See codes and reviews | Anyone | Anywhere |
| Post a code | Signed-in users | Within 150 m of the bathroom |
| Confirm "works" / "didn't work" | Signed-in users (not the code's author) | Within 150 m |
| Report that a code changed | Signed-in users | Within 150 m |
| Write a review | Signed-in users | Anywhere |
| Report a problem / business removal request | Anyone | Anywhere |

- A new code shows **Not verified yet** until *someone else* confirms it on site. The most recent on-site check wins: if the last person said it didn't work, it shows **Reported not working**. No confirmation for 60 days → **May be outdated**.
- Reporting a change posts the new code, marks the old one **Changed** (kept as history), and counts as a "didn't work" for the old one.
- The location fix must be accurate to ±100 m. **Only the distance from the bathroom is stored — never the user's coordinates.**
- All of this is enforced by the database (`supabase/migrations`), not just the app.
- Only customer/public restrooms belong here — no homes, offices, dorms or staff-only rooms. Posting a code requires ticking a box confirming that.

Phone GPS can be spoofed, so on-site checks stop casual remote voting; they don't prove presence. See [docs/DECISIONS.md](docs/DECISIONS.md).

## Run it (demo mode, no setup)

```bash
npm install
npm run dev
```

Open http://localhost:5173. With no Supabase keys the app runs in **demo mode**: accounts and data stay in your browser, a few clearly labelled sample places appear near Harvard Yard, and a "Pretend I'm on site" switch lets you try the on-site features from anywhere.

## Connect the real database (Supabase)

This repo is set up for the Supabase project `emkhzusppbpreptdbmyu`. Everything about the database lives in `supabase/`:

- `supabase/migrations/`: the schema, security rules, functions and grants, applied in order
- `supabase/config.jsonc`: login settings pushed to the project (email confirmation on, minimum password length 8, allowed redirect URLs)

**Run the app against it locally:**

```bash
cp .env.example .env   # project URL and publishable key, both public by design
npm run dev
```

The demo bar disappears and sign-up sends real confirmation emails. The publishable key is meant to be public; the database's row-level security does the protecting. **Never** put the secret key (`sb_secret_…`) or the database password in this app or commit them.

**Apply database and settings changes** with the **Supabase** GitHub Actions workflow (`.github/workflows/supabase.yml`), so you don't need the CLI on your own computer:

1. One-time: add two repository secrets under *Settings → Secrets and variables → Actions*: `SUPABASE_DB_PASSWORD` and `SUPABASE_ACCESS_TOKEN`, a [personal access token](https://supabase.com/dashboard/account/tokens) scoped to this project only. Read-only: Project settings, API keys, API key secrets, Database, Database config, SSL enforcement, Network restrictions, Data API config, Realtime config, Storage config. Read and write: Auth config. To also let the workflow push login settings, add Add-ons (read-only) and Project settings (read and write); without those, set login settings in the dashboard (below) and the workflow's settings step just warns.
2. Add a migration with `npx supabase migration new <name>`, write the SQL, and run `npm run test:db`.
3. Push. The workflow runs a **preview** (which migrations would run, which settings would change) and changes nothing.
4. To apply: *Actions → Supabase → Run workflow*, tick **apply**. It pushes migrations (and settings, if the token allows), shows any remaining settings differences, then runs `scripts/check-supabase.mjs` to confirm the app can read the database. Every manual run ends with that read-only check.

**Login settings by hand** (*Authentication → URL Configuration* and *Authentication → Sign In / Providers → Email*): Site URL `https://kennethchen416.github.io/poop-finder/`; Redirect URLs `http://localhost:5173`, `http://127.0.0.1:5173`, `https://kennethchen416.github.io/poop-finder/`; minimum password length 8; Confirm email on. These match `supabase/config.jsonc`, so the workflow's preview will then show no differences.

Supabase no longer exposes new tables to the app automatically, so every new table or function needs an explicit `grant` in its migration (see `20261224061015_data_api_grants.sql`). The database tests run without automatic grants, so a missing grant fails them.

**Changing the on-site radius:** it's set in the database (`presence_radius_m()`), and the app reads it at start-up. Add a migration that redefines the function (see `20261229082844_presence_radius_1km.sql`), push, then apply with the Supabase workflow. It's 150 m (it was briefly 1 km for testing; see `20261229085239_presence_radius_150m.sql` for the pattern).

**Email:** until you set up a custom SMTP sender (*Authentication → Emails → SMTP Settings* in Supabase, e.g. Resend's free tier), Supabase only sends sign-up emails to members of your Supabase team, at a very low rate. Fine for testing yourself; needed before friends can sign up.

## Try it on your phone

Browsers only allow location on `https://` pages (or `localhost`), so for real on-site testing, deploy it:

- **GitHub Pages:** *Settings → Pages → Source: GitHub Actions*, then run the **Deploy to GitHub Pages** workflow from the Actions tab. The site is https://kennethchen416.github.io/poop-finder/ (already an allowed login redirect).
- **Netlify / Vercel:** import the repo; build command `npm run build`, output folder `dist`, and set `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from `.env.example`. Add the site's URL to `additional_redirect_urls` in `supabase/config.jsonc`.

## Moderation

Reports are only readable by project admins. In the Supabase dashboard:

- **Table Editor → reports** lists new reports (`status = open`).
- To honour a business removal request, find the place in **places** and set `codes_hidden = true`. Its codes disappear everywhere and no new ones can be posted; reviews stay.
- Delete an abusive code or review directly from **codes** / **reviews**.

## Tests

| Command | What it checks | Needs |
| --- | --- | --- |
| `npm test` | Unit tests: OSM parsing, code status, validation, both backends | — |
| `npm run test:db` | The SQL migration on a real PostgreSQL: security rules, on-site checks, verification, reviews | PostgreSQL 15+ installed (`PG_BIN=…` if not on PATH) |
| `npm run test:api` | The app's Supabase code against a real PostgREST server (the REST layer Supabase uses) | `POSTGREST_BIN=/path/to/postgrest` ([download](https://github.com/PostgREST/postgrest/releases)) |
| `npm run test:e2e` | The built app in a phone-sized browser: every main flow | `npx playwright install chromium` once |

GitHub Actions runs all four on every push (`.github/workflows/ci.yml`). `node scripts/check-supabase.mjs` checks the live project (read-only).

## Project layout

```
index.html                 page shell
src/main.js                app wiring: loading, sheet, dialogs, actions
src/config.js              settings (presence radius, map defaults, env vars)
src/lib/                   pure logic, unit-tested (osm, geo, codes, reviews, validate, places, errors)
src/data/                  backends: supabaseBackend.js (real) and demoBackend.js (in-browser)
src/ui/                    map, place sheet, DOM helpers, geolocation
supabase/migrations/       database schema, security rules, functions and grants
supabase/config.jsonc      login settings pushed to the hosted project
tests/                     unit/, db/, api/, e2e/
docs/DECISIONS.md          why things are the way they are
PROGRESS.md                status and next steps
```

## Data and licences

- Code: MIT (see `LICENSE`).
- Icons: [Lucide](https://lucide.dev) (ISC licence).
- Base map: [CARTO Positron](https://carto.com/basemaps/) (© CARTO, © OpenStreetMap contributors). Needs a free key: request one at carto.com/basemaps/apikey and add it as the repository variable `CARTO_KEY`; the key is built into the site on the next deploy. Without a key the app uses OpenStreetMap's own tiles (CARTO now serves blank "API key required" tiles to keyless requests). If CARTO refuses the key (for example, it's restricted to other websites), the app switches to OpenStreetMap's tiles. If you restrict the key to websites in CARTO's dashboard, list `kennethchen416.github.io` exactly; local development (`localhost`) needs its own key or none.
- Clustering: [Leaflet.markercluster](https://github.com/Leaflet/Leaflet.markercluster) (MIT).
- Map data: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). The attribution on the map must stay.
- Bathroom locations are read live from the public Overpass API, which also asks for moderate use. For heavy traffic, run your own instance or cache results.
