-- Minimal stand-in for the parts of Supabase the migration relies on:
-- the anon/authenticated roles, auth.users, auth.uid(), and its current (explicit-grant) defaults.
create role anon nologin;
create role authenticated nologin;
create role service_role nologin bypassrls;

create schema auth;
create table auth.users (
  id uuid primary key default gen_random_uuid(),
  email text,
  raw_user_meta_data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
-- Same definition Supabase uses: works with PostgREST's request.jwt.claims and the older per-claim setting.
create function auth.uid() returns uuid
language sql stable as $$
  select coalesce(
    nullif(current_setting('request.jwt.claim.sub', true), ''),
    (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub')
  )::uuid
$$;

-- PostgREST logs in as "authenticator" and switches to anon/authenticated per request.
create role authenticator login noinherit;
grant anon, authenticated to authenticator;

grant usage on schema auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated, service_role;
grant usage on schema public to anon, authenticated, service_role;

-- Current Supabase behaviour (all projects since 30 Oct 2026): new tables and functions in
-- public are NOT granted to the API roles automatically, so the migrations must grant
-- exactly what the app needs. Postgres also lets everyone run new functions by default;
-- switch that off too so a missing grant fails the tests instead of passing silently.
alter default privileges in schema public revoke execute on functions from public;
