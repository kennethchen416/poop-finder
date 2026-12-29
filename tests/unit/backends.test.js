import { describe, it, expect, beforeEach } from 'vitest';
import { createDemoBackend } from '../../src/data/demoBackend.js';
import { createSupabaseBackend } from '../../src/data/supabaseBackend.js';
import { AppError } from '../../src/lib/errors.js';

const PLACE = { osmRef: 'node/77', name: 'Test Cafe', lat: 42.3732, lon: -71.1189, access: 'customers' };
const NEAR = { lat: 42.3736, lon: -71.1189, accuracy: 20 };
const FAR = { lat: 42.377, lon: -71.1189, accuracy: 20 };

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) };
}

async function rejectsWith(promise, code) {
  await expect(promise).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);
}

describe('demo backend (mirrors the database rules)', () => {
  let b;
  let clock;
  let storage;
  let n;

  beforeEach(() => {
    clock = Date.parse('2026-12-23T12:00:00Z');
    storage = memoryStorage();
    n = 0;
    b = createDemoBackend({ storage, now: () => clock, newId: () => `id${++n}`, seed: false });
  });

  async function signUpAs(name) {
    await b.signOut();
    await b.signUp({ email: `${name}@test.dev`, password: 'password123', displayName: name });
  }

  it('starts signed out and notifies on sign-in/out', async () => {
    const seen = [];
    b.onAuthChange((u) => seen.push(u?.displayName ?? null));
    expect(await b.getUser()).toBeNull();
    await signUpAs('Alice');
    expect((await b.getUser()).displayName).toBe('Alice');
    await b.signOut();
    await b.signIn({ email: 'alice@test.dev', password: 'whatever1' });
    expect(seen).toEqual([null, 'Alice', null, 'Alice']);
    await rejectsWith(b.signIn({ email: 'nobody@test.dev', password: 'password1' }), 'invalid_credentials');
  });

  it('requires sign-in to post codes or reviews', async () => {
    await rejectsWith(b.ensurePlace(PLACE), 'not_signed_in');
    await signUpAs('Alice');
    const id = await b.ensurePlace(PLACE);
    await b.signOut();
    await rejectsWith(b.submitCode({ placeId: id, code: '1', position: NEAR }), 'not_signed_in');
    await rejectsWith(b.saveReview({ placeId: id, cleanliness: 3, overall: 3 }), 'not_signed_in');
  });

  it('enforces being on site to post, verify and change codes', async () => {
    await signUpAs('Alice');
    const placeId = await b.ensurePlace(PLACE);
    expect(await b.ensurePlace(PLACE)).toBe(placeId);
    await rejectsWith(b.submitCode({ placeId, code: '1234', position: FAR }), 'too_far');
    await rejectsWith(b.submitCode({ placeId, code: '1234', position: { ...NEAR, accuracy: 300 } }), 'poor_accuracy');
    await rejectsWith(b.submitCode({ placeId, code: '1234', position: null }), 'no_location');
    const codeId = await b.submitCode({ placeId, code: ' 1234 ', note: 'left door', position: NEAR });

    await rejectsWith(b.voteCode({ codeId, works: true, position: NEAR }), 'own_code');
    await signUpAs('Bob');
    await rejectsWith(b.voteCode({ codeId, works: true, position: FAR }), 'too_far');
    await b.voteCode({ codeId, works: true, position: NEAR });
    let [code] = await b.getCodes(placeId);
    expect(code).toMatchObject({ code: '1234', note: 'left door', confirms: 1, fails: 0, my_vote: true, is_mine: false });

    await rejectsWith(b.submitCode({ placeId, code: '1234', position: NEAR }), 'duplicate_code');
    await rejectsWith(b.submitCode({ placeId, code: '1234', position: NEAR, replacesCodeId: codeId }), 'same_code');
    await rejectsWith(b.submitCode({ placeId, code: '9999', position: FAR, replacesCodeId: codeId }), 'too_far');
    const newId = await b.submitCode({ placeId, code: '9999', position: NEAR, replacesCodeId: codeId });
    const codes = await b.getCodes(placeId);
    const old = codes.find((c) => c.id === codeId);
    expect(old).toMatchObject({ replaced_by: newId, confirms: 0, fails: 1, my_vote: false });
    await rejectsWith(b.voteCode({ codeId, works: true, position: NEAR }), 'already_replaced');

    const [summary] = await b.placesInBbox({ south: 42, west: -72, north: 43, east: -71 });
    expect(summary.code_count).toBe(1);
  });

  it('keeps one review per user per place and averages them', async () => {
    await signUpAs('Alice');
    const placeId = await b.ensurePlace(PLACE);
    await b.saveReview({ placeId, cleanliness: 5, overall: 4, comment: 'Spotless' });
    clock += 1000;
    await b.saveReview({ placeId, cleanliness: 3, overall: 4, comment: '' });
    await signUpAs('Bob');
    await b.saveReview({ placeId, cleanliness: 4, overall: 2 });
    const reviews = await b.getReviews(placeId);
    expect(reviews).toHaveLength(2);
    expect(reviews.find((r) => r.display_name === 'Alice')).toMatchObject({ cleanliness: 3, comment: null });
    const [summary] = await b.placesInBbox({ south: 42, west: -72, north: 43, east: -71 });
    expect(summary).toMatchObject({ review_count: 2, avg_cleanliness: 3.5, avg_overall: 3 });
    await rejectsWith(b.saveReview({ placeId, cleanliness: 6, overall: 2 }), 'validation');
    await b.deleteReview(placeId);
    expect(await b.getReviews(placeId)).toHaveLength(1);
  });

  it('adds a place at the user position and rate-limits', async () => {
    await signUpAs('Alice');
    const id = await b.addPlace({ name: 'Library basement', access: 'public', position: NEAR });
    const [row] = await b.placesInBbox({ south: 42, west: -72, north: 43, east: -71 });
    expect(row).toMatchObject({ id, lat: NEAR.lat, lon: NEAR.lon, osm_ref: null });
    await rejectsWith(b.addPlace({ name: 'x', access: 'public', position: { ...NEAR, accuracy: 500 } }), 'poor_accuracy');
    for (let i = 0; i < 9; i++) await b.addPlace({ name: `Spot ${i}`, access: 'public', position: NEAR });
    await rejectsWith(b.addPlace({ name: 'One too many', access: 'public', position: NEAR }), 'rate_limited');
    clock += 25 * 3600 * 1000;
    await expect(b.addPlace({ name: 'Next day', access: 'public', position: NEAR })).resolves.toBeTruthy();
  });

  it('accepts reports from anyone, validated', async () => {
    await b.submitReport({ kind: 'removal_request', osmRef: 'node/77', details: 'Please remove', contactEmail: 'owner@shop.example' });
    await rejectsWith(b.submitReport({ kind: 'other', details: '' }), 'validation');
  });

  it('persists to storage and reloads', async () => {
    await signUpAs('Alice');
    const placeId = await b.ensurePlace(PLACE);
    await b.submitCode({ placeId, code: '42', position: NEAR });
    const reloaded = createDemoBackend({ storage, now: () => clock, seed: false });
    expect((await reloaded.getUser()).displayName).toBe('Alice');
    expect(await reloaded.getCodes(placeId)).toHaveLength(1);
  });

  it('ships fictional sample data, clearly labelled', async () => {
    const seeded = createDemoBackend({ storage: memoryStorage(), now: () => clock });
    const rows = await seeded.placesInBbox({ south: -90, west: -180, north: 90, east: 180 });
    expect(rows.length).toBe(3);
    expect(rows.every((r) => r.name.startsWith('Sample:'))).toBe(true);
    const books = rows.find((r) => r.id === 'sample-books');
    expect(books.code_count).toBe(1); // 1357 was replaced by 2468
  });
});

describe('supabase backend (calls the right functions)', () => {
  function fakeClient(responses = {}) {
    const calls = [];
    const authListeners = [];
    const builder = (table) => {
      const q = {
        table, ops: [],
        select(...a) { this.ops.push(['select', ...a]); return this; },
        eq(...a) { this.ops.push(['eq', ...a]); return this; },
        order(...a) { this.ops.push(['order', ...a]); return this; },
        limit(...a) { this.ops.push(['limit', ...a]); return this; },
        maybeSingle() { this.ops.push(['maybeSingle']); return this; },
        upsert(...a) { this.ops.push(['upsert', ...a]); return this; },
        insert(...a) { this.ops.push(['insert', ...a]); return this; },
        delete() { this.ops.push(['delete']); return this; },
        then(resolve) {
          calls.push({ table, ops: this.ops });
          resolve(responses[table] ?? { data: null, error: null });
        },
      };
      return q;
    };
    return {
      calls,
      from: builder,
      rpc: async (name, args) => {
        calls.push({ rpc: name, args });
        return responses[name] ?? { data: null, error: null };
      },
      auth: {
        getSession: async () => ({ data: { session: { user: { id: 'u1', email: 'a@b.co' } } } }),
        onAuthStateChange: (cb) => authListeners.push(cb),
        signUp: async (args) => { calls.push({ auth: 'signUp', args }); return { data: { session: null }, error: null }; },
        signInWithPassword: async () => ({ data: {}, error: { message: 'Invalid login credentials' } }),
        signOut: async () => ({ error: null }),
      },
    };
  }

  it('reads the on-site rules from the database', async () => {
    const client = fakeClient({ presence_radius_m: { data: 1000, error: null }, max_accuracy_m: { data: 100, error: null } });
    const b = createSupabaseBackend({ client });
    expect(await b.getPresenceRules()).toEqual({ radius: 1000, maxAccuracy: 100 });
  });

  it('maps presence errors from the database', async () => {
    const client = fakeClient({ submit_code: { data: null, error: { message: 'too_far', details: '420', code: 'P0001' } } });
    const b = createSupabaseBackend({ client });
    await rejectsWith(b.submitCode({ placeId: 'p', code: '1', position: FAR }), 'too_far');
    expect(client.calls.find((c) => c.rpc === 'submit_code')).toEqual({
      rpc: 'submit_code',
      args: { p_place_id: 'p', p_code: '1', p_note: null, p_user_lat: FAR.lat, p_user_lon: FAR.lon, p_accuracy_m: FAR.accuracy, p_replaces_code_id: null },
    });
  });

  it('sends votes, places and code changes with the right arguments', async () => {
    const client = fakeClient({ ensure_osm_place: { data: 'place-1', error: null }, places_in_bbox: { data: [{ id: 'x' }], error: null } });
    const b = createSupabaseBackend({ client });
    expect(await b.ensurePlace({ ...PLACE, appId: null })).toBe('place-1');
    expect(await b.ensurePlace({ ...PLACE, appId: 'known' })).toBe('known');
    await b.voteCode({ codeId: 'c', works: false, position: NEAR });
    await b.submitCode({ placeId: 'p', code: '2', note: 'n', position: NEAR, replacesCodeId: 'c' });
    expect(await b.placesInBbox({ south: 1, west: 2, north: 3, east: 4 })).toEqual([{ id: 'x' }]);
    const rpcs = client.calls.filter((c) => c.rpc).map((c) => [c.rpc, c.args]);
    expect(rpcs).toEqual([
      ['ensure_osm_place', { p_osm_ref: 'node/77', p_name: 'Test Cafe', p_lat: PLACE.lat, p_lon: PLACE.lon, p_access: 'customers' }],
      ['vote_code', { p_code_id: 'c', p_works: false, p_user_lat: NEAR.lat, p_user_lon: NEAR.lon, p_accuracy_m: NEAR.accuracy }],
      ['submit_code', { p_place_id: 'p', p_code: '2', p_note: 'n', p_user_lat: NEAR.lat, p_user_lon: NEAR.lon, p_accuracy_m: NEAR.accuracy, p_replaces_code_id: 'c' }],
      ['places_in_bbox', { min_lat: 1, min_lon: 2, max_lat: 3, max_lon: 4 }],
    ]);
  });

  it('upserts reviews as the signed-in user and flattens display names', async () => {
    const client = fakeClient({
      profiles: { data: { display_name: 'Alice' }, error: null },
      reviews: { data: [{ id: 'r', cleanliness: 4, overall: 5, profiles: { display_name: 'Bob' } }], error: null },
    });
    const b = createSupabaseBackend({ client });
    expect(await b.getUser()).toEqual({ id: 'u1', email: 'a@b.co', displayName: 'Alice' });
    await b.saveReview({ placeId: 'p', cleanliness: 4, overall: 5, comment: ' ok ' });
    const upsert = client.calls.find((c) => c.table === 'reviews' && c.ops[0][0] === 'upsert');
    expect(upsert.ops[0]).toEqual(['upsert', { place_id: 'p', user_id: 'u1', cleanliness: 4, overall: 5, comment: 'ok' }, { onConflict: 'place_id,user_id' }]);
    expect(await b.getReviews('p')).toEqual([{ id: 'r', cleanliness: 4, overall: 5, display_name: 'Bob' }]);
  });

  it('reports sign-up needing email confirmation and bad passwords', async () => {
    globalThis.window = { location: { origin: 'https://example.org', pathname: '/map/' } };
    const client = fakeClient();
    const b = createSupabaseBackend({ client });
    expect(await b.signUp({ email: 'new@x.co', password: 'password123', displayName: 'New' })).toEqual({ needsEmailConfirmation: true });
    expect(client.calls.find((c) => c.auth === 'signUp').args.options).toEqual({
      data: { display_name: 'New' }, emailRedirectTo: 'https://example.org/map/',
    });
    await rejectsWith(b.signIn({ email: 'new@x.co', password: 'nope' }), 'invalid_credentials');
    delete globalThis.window;
  });
});
