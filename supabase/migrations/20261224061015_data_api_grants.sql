-- Explicit Data API grants.
--
-- Supabase no longer exposes new tables and functions in `public` to the Data API
-- (supabase-js / PostgREST) automatically: the default for new projects since
-- 30 May 2026 and for all projects since 30 Oct 2026. Without these grants the app
-- gets "permission denied". Row-level security still decides which rows each user
-- can see or change; these grants only decide which tables and functions are reachable.

grant usage on schema public to anon, authenticated;

-- Reading: everyone (signed in or not)
grant select on public.profiles, public.places, public.codes, public.reviews to anon, authenticated;
grant execute on function
  public.presence_radius_m(),
  public.max_accuracy_m(),
  public.distance_m(double precision, double precision, double precision, double precision),
  public.places_in_bbox(double precision, double precision, double precision, double precision, integer),
  public.place_codes(uuid)
to anon, authenticated;

-- Signed-in users: their own votes (RLS limits rows), their display name, their reviews
grant select on public.code_votes to authenticated;
grant update (display_name) on public.profiles to authenticated;
grant insert, update, delete on public.reviews to authenticated;

-- Reports: anyone can file one; nobody but admins can read them
grant insert on public.reports to anon, authenticated;

-- Codes, votes and places are written only through these functions (checked on-site rules).
-- Already granted in the first migration; repeated here so all grants live in one place.
grant execute on function
  public.ensure_osm_place(text, text, double precision, double precision, text),
  public.add_place(text, text, double precision, double precision, double precision),
  public.submit_code(uuid, text, text, double precision, double precision, double precision, uuid),
  public.vote_code(uuid, boolean, double precision, double precision, double precision)
to authenticated;
