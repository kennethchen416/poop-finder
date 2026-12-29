// Runs the real Supabase backend code (src/data/supabaseBackend.js) against a real PostgREST
// server and database. Only Supabase Auth is faked: we sign JWTs ourselves.
// Run with `POSTGREST_BIN=… npm run test:api`. Skipped when POSTGREST_URL is unset.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { createHmac } from 'node:crypto';
import pg from 'pg';
import { PostgrestClient } from '@supabase/postgrest-js';
import { createSupabaseBackend } from '../../src/data/supabaseBackend.js';
import { AppError } from '../../src/lib/errors.js';

const { POSTGREST_URL, JWT_SECRET, DATABASE_URL } = process.env;

const PLACE = { osmRef: 'node/9001', name: 'API Cafe', lat: 42.3732, lon: -71.1189, access: 'customers', appId: null };
const NEAR = { lat: 42.3736, lon: -71.1189, accuracy: 20 };
const FAR = { lat: 42.3932, lon: -71.1189, accuracy: 20 }; // ~2.2 km away

const b64url = (v) => Buffer.from(typeof v === 'string' ? v : JSON.stringify(v)).toString('base64url');
function jwt(claims) {
  const head = b64url({ alg: 'HS256', typ: 'JWT' });
  const body = b64url({ exp: Math.floor(Date.now() / 1000) + 3600, ...claims });
  const sig = createHmac('sha256', JWT_SECRET).update(`${head}.${body}`).digest('base64url');
  return `${head}.${body}.${sig}`;
}

/** A stand-in for the supabase-js client: real PostgREST calls, fake auth. */
function client(user) {
  const token = user ? jwt({ sub: user.id, role: 'authenticated', aud: 'authenticated' }) : jwt({ role: 'anon' });
  const rest = new PostgrestClient(POSTGREST_URL, { headers: { Authorization: `Bearer ${token}` } });
  return {
    from: (table) => rest.from(table),
    rpc: (fn, args) => rest.rpc(fn, args),
    auth: {
      getSession: async () => ({ data: { session: user ? { user } : null } }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe() {} } } }),
    },
  };
}

async function rejectsWith(promise, code) {
  await expect(promise).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

describe.skipIf(!POSTGREST_URL)('Supabase backend against PostgREST', () => {
  let db;
  const users = {};
  const backends = {};

  beforeAll(async () => {
    db = new pg.Client({ connectionString: DATABASE_URL });
    await db.connect();
    for (const name of ['Alice', 'Bob']) {
      const { rows } = await db.query(
        'insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id, email',
        [`${name.toLowerCase()}@example.com`, { display_name: name }],
      );
      users[name] = rows[0];
      backends[name] = createSupabaseBackend({ client: client(rows[0]) });
    }
    backends.anon = createSupabaseBackend({ client: client(null) });
  });

  afterAll(async () => {
    await db?.end();
  });

  it('reads the on-site rules the database enforces', async () => {
    const { rows } = await db.query('select public.presence_radius_m() as r, public.max_accuracy_m() as a');
    expect(await backends.anon.getPresenceRules()).toEqual({ radius: rows[0].r, maxAccuracy: rows[0].a });
  });

  it('loads the signed-in user with their display name', async () => {
    expect(await backends.Alice.getUser()).toEqual({ id: users.Alice.id, email: 'alice@example.com', displayName: 'Alice' });
    expect(await backends.anon.getUser()).toBeNull();
  });

  let placeId;
  let codeId;

  it('creates a place and posts a code from on site', async () => {
    placeId = await backends.Alice.ensurePlace(PLACE);
    expect(placeId).toMatch(/^[0-9a-f-]{36}$/);
    expect(await backends.Bob.ensurePlace(PLACE)).toBe(placeId);
    codeId = await backends.Alice.submitCode({ placeId, code: '2580#', note: 'side door', position: NEAR });
    expect(codeId).toMatch(/^[0-9a-f-]{36}$/);
  });

  it('turns database refusals into friendly errors', async () => {
    const err = await backends.Bob.submitCode({ placeId, code: '1111', position: FAR }).catch((e) => e);
    expect(err).toBeInstanceOf(AppError);
    expect(err.code).toBe('too_far');
    expect(err.message).toMatch(/about 2\.2 km away/);
    await rejectsWith(backends.Alice.voteCode({ codeId, works: true, position: NEAR }), 'own_code');
    await rejectsWith(backends.Bob.submitCode({ placeId, code: '2580#', position: NEAR }), 'duplicate_code');
    await rejectsWith(backends.anon.ensurePlace({ ...PLACE, osmRef: 'node/9002' }), 'not_signed_in');
  });

  it('records on-site votes and reads them back per user', async () => {
    await backends.Bob.voteCode({ codeId, works: true, position: NEAR });
    const [asBob] = await backends.Bob.getCodes(placeId);
    expect(asBob).toMatchObject({ code: '2580#', note: 'side door', confirms: 1, fails: 0, my_vote: true, is_mine: false });
    const [asAnon] = await backends.anon.getCodes(placeId);
    expect(asAnon).toMatchObject({ confirms: 1, my_vote: null, is_mine: false });
    const [asAlice] = await backends.Alice.getCodes(placeId);
    expect(asAlice.is_mine).toBe(true);
  });

  it('reports a code change', async () => {
    const newId = await backends.Bob.submitCode({ placeId, code: '3690#', note: null, position: NEAR, replacesCodeId: codeId });
    const codes = await backends.anon.getCodes(placeId);
    expect(codes.find((c) => c.id === codeId)).toMatchObject({ replaced_by: newId, fails: 1 });
    expect(codes.find((c) => c.id === newId)).toMatchObject({ replaces_code_id: codeId, confirms: 0 });
  });

  it('saves, edits and lists reviews with display names', async () => {
    await backends.Alice.saveReview({ placeId, cleanliness: 5, overall: 4, comment: 'Spotless' });
    await backends.Alice.saveReview({ placeId, cleanliness: 4, overall: 4, comment: 'Still good' });
    await backends.Bob.saveReview({ placeId, cleanliness: 2, overall: 3, comment: '' });
    const reviews = await backends.anon.getReviews(placeId);
    expect(reviews).toHaveLength(2);
    expect(reviews.find((r) => r.display_name === 'Alice')).toMatchObject({ cleanliness: 4, comment: 'Still good' });
    expect(reviews.find((r) => r.display_name === 'Bob')).toMatchObject({ comment: null });
    await rejectsWith(backends.anon.saveReview({ placeId, cleanliness: 3, overall: 3 }), 'not_signed_in');
  });

  it('summarises places in a bounding box', async () => {
    const rows = await backends.anon.placesInBbox({ south: 42.3, west: -71.2, north: 42.4, east: -71.0 });
    const row = rows.find((r) => r.id === placeId);
    expect(row).toMatchObject({ osm_ref: 'node/9001', code_count: 1, review_count: 2 });
    expect(Number(row.avg_cleanliness)).toBe(3);
    expect(Number(row.avg_overall)).toBe(3.5);
  });

  it('renames a user, and reviews show the new name', async () => {
    const me = await backends.Alice.updateDisplayName('Alice B');
    expect(me.displayName).toBe('Alice B');
    const reviews = await backends.anon.getReviews(placeId);
    expect(reviews.map((r) => r.display_name)).toContain('Alice B');
    await rejectsWith(backends.Alice.updateDisplayName('alice@example.com'), 'validation');
    await backends.Alice.updateDisplayName('Alice');
  });

  it('deletes only your own review', async () => {
    await backends.Bob.deleteReview(placeId);
    const reviews = await backends.anon.getReviews(placeId);
    expect(reviews.map((r) => r.display_name)).toEqual(['Alice']);
  });

  it('adds a user place and accepts anonymous reports', async () => {
    const id = await backends.Bob.addPlace({ name: 'Basement restroom', access: 'public', position: NEAR });
    expect(id).toMatch(/^[0-9a-f-]{36}$/);
    await backends.anon.submitReport({ kind: 'removal_request', osmRef: 'node/9001', details: 'Owner here', contactEmail: 'owner@example.com' });
    const { rows } = await db.query('select kind, contact_email, reporter_id from public.reports');
    expect(rows).toEqual([{ kind: 'removal_request', contact_email: 'owner@example.com', reporter_id: null }]);
  });
});
