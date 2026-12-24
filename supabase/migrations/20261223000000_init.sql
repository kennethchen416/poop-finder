-- Bathroom Map: initial schema
--
-- Data model
--   profiles     public display name for each account
--   places       bathrooms we hold data about (an OpenStreetMap element or a user-added spot)
--   codes        door codes posted for a place; a "code change" is a new code that replaces an old one
--   code_votes   on-site confirmations ("works" / "didn't work") — this is how codes get verified
--   reviews      cleanliness + overall quality ratings, one per user per place
--   reports      wrong info, abuse, and business removal requests (read by moderators only)
--
-- Security model
--   * Everyone (signed in or not) can read places, current codes, reviews and display names.
--   * Codes and votes can only be written through the functions below, which require
--     a signed-in user AND a location fix within presence_radius_m() of the place.
--   * Only the distance from the place is stored, never the user's coordinates.
--   * Reviews are written directly (row-level security: your own rows only).

create schema if not exists private;

-- ---------------------------------------------------------------------------
-- Presence rules (mirrored in src/config.js; a test checks they match)
-- ---------------------------------------------------------------------------
create or replace function public.presence_radius_m() returns integer
language sql immutable set search_path = '' as $$ select 150 $$;

create or replace function public.max_accuracy_m() returns integer
language sql immutable set search_path = '' as $$ select 100 $$;

-- Great-circle distance in metres (haversine).
create or replace function public.distance_m(
  lat1 double precision, lon1 double precision,
  lat2 double precision, lon2 double precision
) returns double precision
language sql immutable set search_path = '' as $$
  select 2 * 6371000 * asin(sqrt(
    power(sin(radians(lat2 - lat1) / 2), 2) +
    cos(radians(lat1)) * cos(radians(lat2)) * power(sin(radians(lon2 - lon1) / 2), 2)
  ))
$$;

-- ---------------------------------------------------------------------------
-- Tables
-- ---------------------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 40),
  created_at timestamptz not null default now()
);

create table public.places (
  id uuid primary key default gen_random_uuid(),
  osm_ref text unique check (osm_ref ~ '^(node|way|relation)/[0-9]+$'),
  name text check (char_length(name) <= 120),
  lat double precision not null check (lat between -90 and 90),
  lon double precision not null check (lon between -180 and 180),
  access text not null default 'unknown' check (access in ('public', 'customers', 'unknown')),
  -- Set by a moderator after a business removal request: hides codes, keeps the place.
  codes_hidden boolean not null default false,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index places_lat_lon_idx on public.places (lat, lon);

create table public.codes (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  code text not null check (char_length(code) between 1 and 32),
  note text check (char_length(note) <= 120),
  replaces_code_id uuid references public.codes (id) on delete set null,
  created_by uuid references auth.users (id) on delete set null,
  created_distance_m integer check (created_distance_m >= 0),
  created_at timestamptz not null default now()
);
create index codes_place_idx on public.codes (place_id);
create index codes_replaces_idx on public.codes (replaces_code_id);

create table public.code_votes (
  code_id uuid not null references public.codes (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  works boolean not null,
  distance_m integer not null check (distance_m >= 0),
  voted_at timestamptz not null default now(),
  primary key (code_id, user_id)
);

create table public.reviews (
  id uuid primary key default gen_random_uuid(),
  place_id uuid not null references public.places (id) on delete cascade,
  user_id uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  cleanliness smallint not null check (cleanliness between 1 and 5),
  overall smallint not null check (overall between 1 and 5),
  comment text check (char_length(comment) <= 500),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (place_id, user_id)
);
create index reviews_place_idx on public.reviews (place_id);

create table public.reports (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('wrong_info', 'inappropriate', 'removal_request', 'other')),
  place_id uuid references public.places (id) on delete cascade,
  osm_ref text check (osm_ref ~ '^(node|way|relation)/[0-9]+$'),
  code_id uuid references public.codes (id) on delete cascade,
  review_id uuid references public.reviews (id) on delete cascade,
  details text not null check (char_length(details) between 1 and 1000),
  contact_email text check (contact_email is null or contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  reporter_id uuid default auth.uid() references auth.users (id) on delete set null,
  status text not null default 'open' check (status in ('open', 'resolved', 'rejected')),
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Triggers
-- ---------------------------------------------------------------------------

-- Create a profile for every new account. Never derive the name from the email.
create or replace function private.handle_new_user() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    left(coalesce(nullif(btrim(new.raw_user_meta_data ->> 'display_name'), ''),
                  'user-' || left(new.id::text, 6)), 40)
  );
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function private.handle_new_user();

create or replace function private.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger reviews_touch_updated_at
  before update on public.reviews
  for each row execute function private.touch_updated_at();

-- ---------------------------------------------------------------------------
-- Row-level security
-- ---------------------------------------------------------------------------
alter table public.profiles enable row level security;
alter table public.places enable row level security;
alter table public.codes enable row level security;
alter table public.code_votes enable row level security;
alter table public.reviews enable row level security;
alter table public.reports enable row level security;

create policy "profiles are public" on public.profiles
  for select using (true);
create policy "update own profile" on public.profiles
  for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "places are public" on public.places
  for select using (true);

create policy "codes are public unless hidden" on public.codes
  for select using (
    exists (select 1 from public.places p where p.id = place_id and not p.codes_hidden)
  );

-- Individual votes are private; counts come from place_codes().
create policy "see own votes" on public.code_votes
  for select to authenticated using (user_id = auth.uid());

create policy "reviews are public" on public.reviews
  for select using (true);
create policy "write own review" on public.reviews
  for insert to authenticated with check (user_id = auth.uid());
create policy "edit own review" on public.reviews
  for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "delete own review" on public.reviews
  for delete to authenticated using (user_id = auth.uid());

-- Anyone can file a report (businesses may not have accounts); nobody but moderators reads them.
create policy "anyone can report" on public.reports
  for insert to anon, authenticated
  with check (status = 'open' and reporter_id is not distinct from auth.uid());

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Raises unless the user is signed in and close enough to the place. Returns distance (m).
create or replace function private.assert_present(
  p_place_id uuid, p_user_lat double precision, p_user_lon double precision, p_accuracy_m double precision
) returns integer
language plpgsql stable security definer set search_path = '' as $$
declare
  v_place public.places;
  v_distance double precision;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if p_user_lat is null or p_user_lon is null or p_accuracy_m is null
     or p_user_lat not between -90 and 90 or p_user_lon not between -180 and 180 or p_accuracy_m < 0 then
    raise exception 'no_location';
  end if;
  if p_accuracy_m > public.max_accuracy_m() then
    raise exception 'poor_accuracy';
  end if;
  select * into v_place from public.places where id = p_place_id;
  if not found or v_place.codes_hidden then
    raise exception 'place_unavailable';
  end if;
  v_distance := public.distance_m(p_user_lat, p_user_lon, v_place.lat, v_place.lon);
  if v_distance > public.presence_radius_m() then
    raise exception 'too_far' using detail = round(v_distance)::text;
  end if;
  return round(v_distance)::integer;
end;
$$;

create or replace function private.clean_text(p text) returns text
language sql immutable set search_path = '' as $$
  select nullif(btrim(regexp_replace(coalesce(p, ''), '[[:cntrl:]]', '', 'g')), '')
$$;

-- ---------------------------------------------------------------------------
-- Read API
-- ---------------------------------------------------------------------------

-- Places in a bounding box with code/review summaries (used to decorate map markers).
create or replace function public.places_in_bbox(
  min_lat double precision, min_lon double precision,
  max_lat double precision, max_lon double precision,
  max_rows integer default 500
) returns table (
  id uuid, osm_ref text, name text, lat double precision, lon double precision, access text,
  code_count integer, review_count integer, avg_cleanliness numeric, avg_overall numeric
)
language sql stable set search_path = '' as $$
  select p.id, p.osm_ref, p.name, p.lat, p.lon, p.access,
    (select count(*)::integer from public.codes c
      where c.place_id = p.id and not p.codes_hidden
        and not exists (select 1 from public.codes n where n.replaces_code_id = c.id)),
    (select count(*)::integer from public.reviews r where r.place_id = p.id),
    (select round(avg(r.cleanliness), 1) from public.reviews r where r.place_id = p.id),
    (select round(avg(r.overall), 1) from public.reviews r where r.place_id = p.id)
  from public.places p
  where p.lat between min_lat and max_lat and p.lon between min_lon and max_lon
  limit least(greatest(max_rows, 1), 2000)
$$;

-- Codes for one place with verification counts. Votes by the code's author never count.
create or replace function public.place_codes(p_place_id uuid)
returns table (
  id uuid, code text, note text, created_at timestamptz, replaces_code_id uuid,
  replaced_by uuid, confirms integer, fails integer,
  last_confirmed_at timestamptz, last_failed_at timestamptz,
  is_mine boolean, my_vote boolean
)
language sql stable security definer set search_path = '' as $$
  select c.id, c.code, c.note, c.created_at, c.replaces_code_id,
    (select n.id from public.codes n where n.replaces_code_id = c.id order by n.created_at limit 1),
    (select count(*)::integer from public.code_votes v where v.code_id = c.id and v.works and v.user_id is distinct from c.created_by),
    (select count(*)::integer from public.code_votes v where v.code_id = c.id and not v.works and v.user_id is distinct from c.created_by),
    (select max(v.voted_at) from public.code_votes v where v.code_id = c.id and v.works and v.user_id is distinct from c.created_by),
    (select max(v.voted_at) from public.code_votes v where v.code_id = c.id and not v.works and v.user_id is distinct from c.created_by),
    coalesce(c.created_by = auth.uid(), false),
    (select v.works from public.code_votes v where v.code_id = c.id and v.user_id = auth.uid())
  from public.codes c
  join public.places p on p.id = c.place_id
  where c.place_id = p_place_id and not p.codes_hidden
  order by c.created_at desc
  limit 50
$$;

-- ---------------------------------------------------------------------------
-- Write API (signed-in users only)
-- ---------------------------------------------------------------------------

-- Make sure an OpenStreetMap bathroom has a row so codes/reviews can attach to it.
create or replace function public.ensure_osm_place(
  p_osm_ref text, p_name text, p_lat double precision, p_lon double precision, p_access text
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  select id into v_id from public.places where osm_ref = p_osm_ref;
  if found then
    return v_id;
  end if;
  insert into public.places (osm_ref, name, lat, lon, access, created_by)
  values (p_osm_ref, left(private.clean_text(p_name), 120), p_lat, p_lon,
          case when p_access in ('public', 'customers') then p_access else 'unknown' end, auth.uid())
  on conflict (osm_ref) do nothing
  returning id into v_id;
  if v_id is null then
    select id into v_id from public.places where osm_ref = p_osm_ref;
  end if;
  return v_id;
end;
$$;

-- Add a bathroom that isn't on OpenStreetMap, at the user's current position.
create or replace function public.add_place(
  p_name text, p_access text,
  p_user_lat double precision, p_user_lon double precision, p_accuracy_m double precision
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_id uuid;
  v_name text := left(private.clean_text(p_name), 120);
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if v_name is null then
    raise exception 'invalid_name';
  end if;
  if p_user_lat is null or p_user_lon is null or p_accuracy_m is null
     or p_user_lat not between -90 and 90 or p_user_lon not between -180 and 180 then
    raise exception 'no_location';
  end if;
  if p_accuracy_m > public.max_accuracy_m() then
    raise exception 'poor_accuracy';
  end if;
  if (select count(*) from public.places
      where created_by = auth.uid() and osm_ref is null and created_at > now() - interval '1 day') >= 10 then
    raise exception 'rate_limited';
  end if;
  insert into public.places (name, lat, lon, access, created_by)
  values (v_name, p_user_lat, p_user_lon,
          case when p_access in ('public', 'customers') then p_access else 'unknown' end, auth.uid())
  returning id into v_id;
  return v_id;
end;
$$;

-- Post a code (or, with p_replaces_code_id, report that the code changed). Must be on site.
create or replace function public.submit_code(
  p_place_id uuid, p_code text, p_note text,
  p_user_lat double precision, p_user_lon double precision, p_accuracy_m double precision,
  p_replaces_code_id uuid default null
) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_distance integer;
  v_code text := private.clean_text(p_code);
  v_note text := left(private.clean_text(p_note), 120);
  v_old public.codes;
  v_id uuid;
begin
  v_distance := private.assert_present(p_place_id, p_user_lat, p_user_lon, p_accuracy_m);

  if v_code is null or char_length(v_code) > 32 then
    raise exception 'invalid_code';
  end if;

  if (select count(*) from public.codes
      where created_by = auth.uid() and created_at > now() - interval '1 day') >= 20 then
    raise exception 'rate_limited';
  end if;

  if p_replaces_code_id is not null then
    select * into v_old from public.codes where id = p_replaces_code_id for update;
    if not found or v_old.place_id <> p_place_id then
      raise exception 'code_not_found';
    end if;
    if exists (select 1 from public.codes where replaces_code_id = v_old.id) then
      raise exception 'already_replaced';
    end if;
    if v_old.code = v_code then
      raise exception 'same_code';
    end if;
  end if;

  -- Same code already current here? Ask the user to confirm it instead of duplicating.
  if exists (
    select 1 from public.codes c
    where c.place_id = p_place_id and c.code = v_code
      and not exists (select 1 from public.codes n where n.replaces_code_id = c.id)
  ) then
    raise exception 'duplicate_code';
  end if;

  insert into public.codes (place_id, code, note, replaces_code_id, created_by, created_distance_m)
  values (p_place_id, v_code, v_note, p_replaces_code_id, auth.uid(), v_distance)
  returning id into v_id;

  -- Reporting a change counts as an on-site "didn't work" for the old code.
  if p_replaces_code_id is not null and v_old.created_by is distinct from auth.uid() then
    insert into public.code_votes (code_id, user_id, works, distance_m)
    values (v_old.id, auth.uid(), false, v_distance)
    on conflict (code_id, user_id) do update
      set works = false, distance_m = excluded.distance_m, voted_at = now();
  end if;

  return v_id;
end;
$$;

-- Confirm ("works") or deny ("didn't work") a code. Must be on site; not your own code.
create or replace function public.vote_code(
  p_code_id uuid, p_works boolean,
  p_user_lat double precision, p_user_lon double precision, p_accuracy_m double precision
) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_code public.codes;
  v_distance integer;
begin
  if auth.uid() is null then
    raise exception 'not_signed_in';
  end if;
  if p_works is null then
    raise exception 'invalid_vote';
  end if;
  select * into v_code from public.codes where id = p_code_id;
  if not found then
    raise exception 'code_not_found';
  end if;
  if v_code.created_by = auth.uid() then
    raise exception 'own_code';
  end if;
  if exists (select 1 from public.codes where replaces_code_id = v_code.id) then
    raise exception 'already_replaced';
  end if;
  v_distance := private.assert_present(v_code.place_id, p_user_lat, p_user_lon, p_accuracy_m);

  insert into public.code_votes (code_id, user_id, works, distance_m)
  values (p_code_id, auth.uid(), p_works, v_distance)
  on conflict (code_id, user_id) do update
    set works = excluded.works, distance_m = excluded.distance_m, voted_at = now();
end;
$$;

-- ---------------------------------------------------------------------------
-- Privileges: write functions are for signed-in users only
-- ---------------------------------------------------------------------------
revoke all on schema private from public, anon, authenticated;

revoke execute on function public.ensure_osm_place(text, text, double precision, double precision, text) from public, anon;
revoke execute on function public.add_place(text, text, double precision, double precision, double precision) from public, anon;
revoke execute on function public.submit_code(uuid, text, text, double precision, double precision, double precision, uuid) from public, anon;
revoke execute on function public.vote_code(uuid, boolean, double precision, double precision, double precision) from public, anon;

grant execute on function public.ensure_osm_place(text, text, double precision, double precision, text) to authenticated;
grant execute on function public.add_place(text, text, double precision, double precision, double precision) to authenticated;
grant execute on function public.submit_code(uuid, text, text, double precision, double precision, double precision, uuid) to authenticated;
grant execute on function public.vote_code(uuid, boolean, double precision, double precision, double precision) to authenticated;

-- Tables are only written through the functions above (or RLS-guarded review/report inserts).
revoke insert, update, delete on public.places, public.codes, public.code_votes from anon, authenticated;
revoke insert, update, delete on public.profiles from anon, authenticated;
grant update (display_name) on public.profiles to authenticated;
revoke update, delete on public.reports from anon, authenticated;
revoke select on public.reports from anon, authenticated;
