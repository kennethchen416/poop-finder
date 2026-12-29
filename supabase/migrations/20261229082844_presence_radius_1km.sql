-- Temporarily widen the on-site radius to 1 km for testing (was 150 m).
-- The app reads this value from the database at start-up, so changing it back is just
-- another migration redefining presence_radius_m(); no app redeploy needed.
-- Declared stable (not immutable) because migrations can change it.
create or replace function public.presence_radius_m() returns integer
language sql stable set search_path = '' as $$ select 1000 $$;
