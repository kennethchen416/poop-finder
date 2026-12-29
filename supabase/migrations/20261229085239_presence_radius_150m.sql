-- Back to the intended on-site radius of 150 m after on-site testing at 1 km.
-- The app reads this from the database at start-up, so no app change is needed.
create or replace function public.presence_radius_m() returns integer
language sql stable set search_path = '' as $$ select 150 $$;
