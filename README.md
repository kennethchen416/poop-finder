# Bathroom Map

An open-source map of bathrooms you can actually use: public restrooms, and customer restrooms
with a door code. Codes are crowdsourced and kept honest by **on-site verification** — you have to
be at the bathroom to post, confirm or change a code. People can also rate each bathroom for
**cleanliness** and **overall quality**.

- Bathroom locations come from [OpenStreetMap](https://www.openstreetmap.org) (amenity=toilets, plus cafés/shops tagged toilets=yes).
- Codes, verifications, reviews and user-added bathrooms live in a [Supabase](https://supabase.com) (PostgreSQL) database.
- Phone-first web app (installable to the home screen). Plain JavaScript + [Leaflet](https://leafletjs.com) + [Vite](https://vitejs.dev).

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

## Connect a real database (Supabase)

1. Create a free project at [supabase.com](https://supabase.com).
2. **SQL Editor → New query**: paste the contents of `supabase/migrations/20261223000000_init.sql` and run it.
   (Or with the [Supabase CLI](https://supabase.com/docs/guides/cli): `supabase link` then `supabase db push`.)
3. **Authentication → Providers → Email**: make sure Email is enabled and **Confirm email** is on.
4. **Authentication → URL Configuration**: set **Site URL** to where the app is hosted (and add `http://localhost:5173` to **Redirect URLs** for development).
5. **Project Settings → API**: copy the Project URL and the `anon` public key into a `.env` file:
   ```bash
   cp .env.example .env
   # then fill in VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY
   ```
6. Restart `npm run dev`. The demo bar disappears and sign-up sends a real confirmation email.

The `anon` key is meant to be public — the database's row-level security does the protecting. **Never** put the `service_role` key in this app or commit it.

## Try it on your phone

Browsers only allow location on `https://` pages (or `localhost`), so for real on-site testing, deploy it:

- **GitHub Pages:** push to GitHub, then *Settings → Pages → Source: GitHub Actions*. Add repository **variables** (*Settings → Secrets and variables → Actions → Variables*) `SUPABASE_URL` and `SUPABASE_ANON_KEY`, and run the **Deploy to GitHub Pages** workflow from the Actions tab. Add the Pages URL to Supabase's Site URL / Redirect URLs.
- **Netlify / Vercel:** import the repo; build command `npm run build`, output folder `dist`, and set the two `VITE_` variables.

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

GitHub Actions runs all four on every push (`.github/workflows/ci.yml`).

## Project layout

```
index.html                 page shell
src/main.js                app wiring: loading, sheet, dialogs, actions
src/config.js              settings (presence radius, map defaults, env vars)
src/lib/                   pure logic, unit-tested (osm, geo, codes, reviews, validate, places, errors)
src/data/                  backends: supabaseBackend.js (real) and demoBackend.js (in-browser)
src/ui/                    map, place sheet, DOM helpers, geolocation
supabase/migrations/       database schema, security rules and functions
tests/                     unit/, db/, api/, e2e/
docs/DECISIONS.md          why things are the way they are
PROGRESS.md                status and next steps
```

## Data and licences

- Code: MIT (see `LICENSE`).
- Map data: © OpenStreetMap contributors, [ODbL](https://www.openstreetmap.org/copyright). The attribution on the map must stay.
- The default map tiles are OpenStreetMap's own servers, which allow light use only ([tile policy](https://operations.osmfoundation.org/policies/tiles/)). Before real traffic, switch `VITE_TILE_URL` to a tile provider meant for apps.
- Bathroom locations are read live from the public Overpass API, which also asks for moderate use. For heavy traffic, run your own instance or cache results.
