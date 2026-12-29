// Database tests: apply the real migration to a fresh PostgreSQL database and check
// the security rules from the point of view of anonymous and signed-in users.
// Run with `npm run test:db` (starts a throwaway server). Skipped when DATABASE_URL is unset.
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import pg from 'pg';

const ROOT = join(import.meta.dirname, '..', '..');
const DATABASE_URL = process.env.DATABASE_URL;

// Harvard Square-ish test coordinates.
const PLACE = { lat: 42.3732, lon: -71.1189 };
const NEAR = { lat: 42.3736, lon: -71.1189, acc: 20 }; // ~45 m away
// Set in beforeAll to just outside whatever radius the migrations define.
let FAR;
let RADIUS;

describe.skipIf(!DATABASE_URL)('database schema and security', () => {
  let admin; // superuser connection used to create the test database
  let db; // connection to the test database
  const dbName = `poop_finder_test_${Date.now()}`;
  const users = {};

  /** Run fn inside a transaction as the given role/user; always rolls back unless keep=true. */
  async function as(who, fn, { keep = true } = {}) {
    const client = await db.connect();
    try {
      await client.query('begin');
      if (who === 'anon') {
        await client.query('set local role anon');
      } else {
        await client.query('set local role authenticated');
        await client.query("select set_config('request.jwt.claim.sub', $1, true)", [users[who]]);
      }
      const result = await fn(client);
      await client.query(keep ? 'commit' : 'rollback');
      return result;
    } catch (err) {
      await client.query('rollback').catch(() => {});
      throw err;
    } finally {
      client.release();
    }
  }

  const q1 = async (client, sql, params) => (await client.query(sql, params)).rows[0];

  async function expectError(promise, pattern) {
    await expect(promise).rejects.toThrow(pattern);
  }

  async function newPlace(name = 'Test Cafe', osm = null) {
    const ref = osm ?? `node/${Math.floor(Math.random() * 1e9)}`;
    return as('alice', async (c) =>
      (await q1(c, 'select public.ensure_osm_place($1,$2,$3,$4,$5) as id', [ref, name, PLACE.lat, PLACE.lon, 'customers'])).id,
    );
  }

  async function postCode(who, placeId, code, pos = NEAR, replaces = null) {
    return as(who, async (c) =>
      (await q1(c, 'select public.submit_code($1,$2,$3,$4,$5,$6,$7) as id', [placeId, code, null, pos.lat, pos.lon, pos.acc, replaces])).id,
    );
  }

  async function vote(who, codeId, works, pos = NEAR) {
    return as(who, (c) => c.query('select public.vote_code($1,$2,$3,$4,$5)', [codeId, works, pos.lat, pos.lon, pos.acc]));
  }

  async function codesFor(who, placeId) {
    return as(who, async (c) => (await c.query('select * from public.place_codes($1)', [placeId])).rows);
  }

  beforeAll(async () => {
    admin = new pg.Client({ connectionString: DATABASE_URL });
    await admin.connect();
    await admin.query(`create database ${dbName}`);
    const url = new URL(DATABASE_URL);
    url.pathname = `/${dbName}`;
    db = new pg.Pool({ connectionString: url.toString(), max: 4 });

    await db.query(readFileSync(join(ROOT, 'tests/db/supabase-stub.sql'), 'utf8'));
    const dir = join(ROOT, 'supabase/migrations');
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.sql')).sort()) {
      await db.query(readFileSync(join(dir, file), 'utf8'));
    }

    RADIUS = (await q1(db, 'select public.presence_radius_m() as r')).r;
    FAR = { lat: PLACE.lat + (RADIUS + 300) / 111195, lon: PLACE.lon, acc: 20 };

    for (const [name, meta] of [
      ['alice', { display_name: 'Alice' }],
      ['bob', { display_name: 'Bob' }],
      ['carol', {}],
    ]) {
      const { rows } = await db.query(
        'insert into auth.users (email, raw_user_meta_data) values ($1, $2) returning id',
        [`${name}@example.com`, meta],
      );
      users[name] = rows[0].id;
    }
  });

  afterAll(async () => {
    await db?.end();
    await admin?.query(`drop database if exists ${dbName}`);
    await admin?.end();
  });

  it('lets anyone read the presence rules (the app reads them at start-up)', async () => {
    const row = await as('anon', (c) => q1(c, 'select public.presence_radius_m() as r, public.max_accuracy_m() as a'));
    expect(row.r).toBe(RADIUS);
    expect(row.r).toBeGreaterThan(0);
    expect(row.a).toBeGreaterThan(0);
  });

  it('computes distances correctly', async () => {
    const row = await q1(db, 'select public.distance_m($1,$2,$3,$4) as d', [PLACE.lat, PLACE.lon, NEAR.lat, NEAR.lon]);
    expect(row.d).toBeGreaterThan(40);
    expect(row.d).toBeLessThan(50);
  });

  describe('profiles', () => {
    it('creates a profile per account without exposing the email', async () => {
      const rows = (await db.query('select id, display_name from public.profiles')).rows;
      const byId = Object.fromEntries(rows.map((r) => [r.id, r.display_name]));
      expect(byId[users.alice]).toBe('Alice');
      expect(byId[users.carol]).toMatch(/^user-[0-9a-f]{6}$/);
      expect(byId[users.carol]).not.toContain('carol');
    });

    it('lets users rename themselves but nobody else', async () => {
      await as('alice', (c) => c.query("update public.profiles set display_name = 'Al' where id = $1", [users.alice]));
      const res = await as('alice', (c) => c.query("update public.profiles set display_name = 'Hacked' where id = $1", [users.bob]));
      expect(res.rowCount).toBe(0);
      const bob = await q1(db, 'select display_name from public.profiles where id = $1', [users.bob]);
      expect(bob.display_name).toBe('Bob');
    });
  });

  describe('places', () => {
    it('ensure_osm_place is idempotent and needs sign-in', async () => {
      const a = await newPlace('Cafe A', 'node/42');
      const b = await newPlace('Cafe A again', 'node/42');
      expect(a).toBe(b);
      await expectError(
        as('anon', (c) => c.query("select public.ensure_osm_place('node/43','x',1,1,'public')")),
        /permission denied/,
      );
    });

    it('blocks direct writes to places', async () => {
      await expectError(
        as('alice', (c) => c.query("insert into public.places (name, lat, lon) values ('x', 1, 1)")),
        /permission denied/,
      );
    });

    it('add_place creates a spot at the user position and requires a good fix', async () => {
      const id = await as('bob', async (c) =>
        (await q1(c, "select public.add_place('Library basement', 'public', $1, $2, 15) as id", [NEAR.lat, NEAR.lon])).id,
      );
      const row = await q1(db, 'select lat, lon, osm_ref, access from public.places where id = $1', [id]);
      expect(row).toMatchObject({ lat: NEAR.lat, lon: NEAR.lon, osm_ref: null, access: 'public' });
      await expectError(
        as('bob', (c) => c.query("select public.add_place('Somewhere', 'public', $1, $2, 500)", [NEAR.lat, NEAR.lon])),
        /poor_accuracy/,
      );
      await expectError(
        as('bob', (c) => c.query("select public.add_place('   ', 'public', $1, $2, 10)", [NEAR.lat, NEAR.lon])),
        /invalid_name/,
      );
    });
  });

  describe('posting codes (must be on site)', () => {
    let placeId;
    beforeAll(async () => {
      placeId = await newPlace('Code Cafe');
    });

    it('accepts a code from someone nearby and records only the distance', async () => {
      const id = await postCode('alice', placeId, ' 1234# ');
      const row = await q1(db, 'select * from public.codes where id = $1', [id]);
      expect(row.code).toBe('1234#');
      expect(row.created_distance_m).toBeGreaterThan(40);
      expect(row.created_distance_m).toBeLessThan(50);
      expect(Object.keys(row)).not.toContain('lat');
    });

    it('rejects users who are too far away', async () => {
      await expectError(postCode('bob', placeId, '9999', FAR), /too_far/);
    });

    it('rejects a poor or missing location fix', async () => {
      await expectError(postCode('bob', placeId, '9999', { ...NEAR, acc: 250 }), /poor_accuracy/);
      await expectError(postCode('bob', placeId, '9999', { lat: null, lon: null, acc: null }), /no_location/);
    });

    it('rejects anonymous users and direct inserts', async () => {
      await expectError(
        as('anon', (c) => c.query('select public.submit_code($1,$2,null,$3,$4,10,null)', [placeId, '1', NEAR.lat, NEAR.lon])),
        /permission denied/,
      );
      await expectError(
        as('alice', (c) => c.query('insert into public.codes (place_id, code) values ($1, $2)', [placeId, '1'])),
        /permission denied/,
      );
    });

    it('rejects empty, overlong and duplicate codes', async () => {
      await expectError(postCode('bob', placeId, '   '), /invalid_code/);
      await expectError(postCode('bob', placeId, 'x'.repeat(33)), /invalid_code/);
      await expectError(postCode('bob', placeId, '1234#'), /duplicate_code/);
    });
  });

  describe('verifying codes', () => {
    let placeId;
    let codeId;
    beforeAll(async () => {
      placeId = await newPlace('Vote Cafe');
      codeId = await postCode('alice', placeId, '5555');
    });

    it('starts with no confirmations', async () => {
      const [code] = await codesFor('anon', placeId);
      expect(code).toMatchObject({ code: '5555', confirms: 0, fails: 0, replaced_by: null, is_mine: false });
    });

    it("doesn't let the author verify their own code", async () => {
      await expectError(vote('alice', codeId, true), /own_code/);
    });

    it('requires being on site to vote', async () => {
      await expectError(vote('bob', codeId, true, FAR), /too_far/);
    });

    it('counts on-site confirmations and lets users change their vote', async () => {
      await vote('bob', codeId, true);
      let [code] = await codesFor('bob', placeId);
      expect(code).toMatchObject({ confirms: 1, fails: 0, my_vote: true });
      expect(code.last_confirmed_at).toBeInstanceOf(Date);

      await vote('bob', codeId, false);
      [code] = await codesFor('bob', placeId);
      expect(code).toMatchObject({ confirms: 0, fails: 1, my_vote: false });

      await vote('bob', codeId, true);
      await vote('carol', codeId, true);
      [code] = await codesFor('alice', placeId);
      expect(code).toMatchObject({ confirms: 2, fails: 0, is_mine: true, my_vote: null });
    });

    it('keeps individual votes private', async () => {
      await expectError(as('anon', (c) => c.query('select * from public.code_votes')), /permission denied/);
      const own = await as('bob', async (c) => (await c.query('select * from public.code_votes')).rows);
      expect(own.every((r) => r.user_id === users.bob)).toBe(true);
    });

    it('blocks direct writes to votes', async () => {
      await expectError(
        as('bob', (c) => c.query('insert into public.code_votes (code_id, user_id, works, distance_m) values ($1,$2,true,0)', [codeId, users.bob])),
        /permission denied/,
      );
    });
  });

  describe('reporting a code change (must be on site)', () => {
    let placeId;
    let oldId;
    let newId;
    beforeAll(async () => {
      placeId = await newPlace('Change Cafe');
      oldId = await postCode('alice', placeId, '1111');
    });

    it('requires being on site', async () => {
      await expectError(postCode('bob', placeId, '2222', FAR, oldId), /too_far/);
    });

    it('rejects a "change" to the same code', async () => {
      await expectError(postCode('bob', placeId, '1111', NEAR, oldId), /same_code/);
    });

    it('creates the new code, links it, and records a failed check on the old one', async () => {
      newId = await postCode('bob', placeId, '2222', NEAR, oldId);
      const codes = await codesFor('anon', placeId);
      const oldCode = codes.find((c) => c.id === oldId);
      const newCode = codes.find((c) => c.id === newId);
      expect(oldCode).toMatchObject({ replaced_by: newId, fails: 1 });
      expect(newCode).toMatchObject({ replaces_code_id: oldId, confirms: 0 });
    });

    it('stops further votes or changes on the replaced code', async () => {
      await expectError(vote('carol', oldId, true), /already_replaced/);
      await expectError(postCode('carol', placeId, '3333', NEAR, oldId), /already_replaced/);
    });

    it('lets the original author report a change to their own code without self-voting', async () => {
      const p = await newPlace('Own Change Cafe');
      const a = await postCode('alice', p, '7777');
      const b = await postCode('alice', p, '8888', NEAR, a);
      const codes = await codesFor('anon', p);
      expect(codes.find((c) => c.id === a)).toMatchObject({ replaced_by: b, fails: 0 });
    });

    it('rejects replacing a code from a different place', async () => {
      const other = await newPlace('Other Cafe');
      await expectError(postCode('bob', other, '4444', NEAR, newId), /code_not_found/);
    });
  });

  describe('reviews', () => {
    let placeId;
    beforeAll(async () => {
      placeId = await newPlace('Review Cafe');
    });

    it('lets a signed-in user review without being on site', async () => {
      await as('bob', (c) =>
        c.query('insert into public.reviews (place_id, cleanliness, overall, comment) values ($1, 4, 5, $2)', [placeId, 'Clean, has hooks']),
      );
      const row = await q1(db, 'select user_id, cleanliness, overall from public.reviews where place_id = $1', [placeId]);
      expect(row).toMatchObject({ user_id: users.bob, cleanliness: 4, overall: 5 });
    });

    it('allows one review per user per place (edits update it)', async () => {
      await expectError(
        as('bob', (c) => c.query('insert into public.reviews (place_id, cleanliness, overall) values ($1, 1, 1)', [placeId])),
        /duplicate key/,
      );
      await as('bob', (c) =>
        c.query(
          `insert into public.reviews (place_id, cleanliness, overall) values ($1, 2, 3)
           on conflict (place_id, user_id) do update set cleanliness = excluded.cleanliness, overall = excluded.overall`,
          [placeId],
        ),
      );
      const row = await q1(db, 'select cleanliness, overall, updated_at > created_at as edited from public.reviews where place_id = $1', [placeId]);
      expect(row).toMatchObject({ cleanliness: 2, overall: 3, edited: true });
    });

    it('rejects ratings outside 1–5, impersonation, and anonymous reviews', async () => {
      await expectError(
        as('carol', (c) => c.query('insert into public.reviews (place_id, cleanliness, overall) values ($1, 6, 3)', [placeId])),
        /check constraint/,
      );
      await expectError(
        as('carol', (c) => c.query('insert into public.reviews (place_id, user_id, cleanliness, overall) values ($1, $2, 3, 3)', [placeId, users.alice])),
        /row-level security/,
      );
      await expectError(
        as('anon', (c) => c.query('insert into public.reviews (place_id, cleanliness, overall) values ($1, 3, 3)', [placeId])),
        /row-level security|permission denied/,
      );
    });

    it("can't edit or delete someone else's review", async () => {
      const upd = await as('carol', (c) => c.query('update public.reviews set overall = 1 where place_id = $1', [placeId]));
      const del = await as('carol', (c) => c.query('delete from public.reviews where place_id = $1', [placeId]));
      expect(upd.rowCount).toBe(0);
      expect(del.rowCount).toBe(0);
    });
  });

  describe('map summaries', () => {
    it('places_in_bbox returns current-code counts and rating averages', async () => {
      const placeId = await newPlace('Summary Cafe');
      const a = await postCode('alice', placeId, '1000');
      await postCode('bob', placeId, '2000', NEAR, a); // replaces 1000
      await postCode('carol', placeId, '3000'); // second current code (e.g. other room)
      await as('alice', (c) => c.query('insert into public.reviews (place_id, cleanliness, overall) values ($1, 5, 4)', [placeId]));
      await as('bob', (c) => c.query('insert into public.reviews (place_id, cleanliness, overall) values ($1, 2, 3)', [placeId]));

      const rows = await as('anon', async (c) =>
        (await c.query('select * from public.places_in_bbox($1,$2,$3,$4)', [PLACE.lat - 0.01, PLACE.lon - 0.01, PLACE.lat + 0.01, PLACE.lon + 0.01])).rows,
      );
      const row = rows.find((r) => r.id === placeId);
      expect(row).toMatchObject({ code_count: 2, review_count: 2, avg_cleanliness: '3.5', avg_overall: '3.5' });
    });
  });

  describe('business removal (codes hidden)', () => {
    it('hides codes everywhere and blocks new ones', async () => {
      const placeId = await newPlace('Private Shop');
      await postCode('alice', placeId, '4242');
      await db.query('update public.places set codes_hidden = true where id = $1', [placeId]);

      expect(await codesFor('anon', placeId)).toHaveLength(0);
      const direct = await as('anon', async (c) => (await c.query('select * from public.codes where place_id = $1', [placeId])).rows);
      expect(direct).toHaveLength(0);
      await expectError(postCode('bob', placeId, '1212'), /place_unavailable/);
    });
  });

  describe('reports', () => {
    it('anyone can file one; nobody but moderators can read them', async () => {
      await as('anon', (c) =>
        c.query("insert into public.reports (kind, osm_ref, details, contact_email) values ('removal_request', 'node/1', 'Please remove our code', 'owner@shop.example')"),
      );
      await expectError(as('anon', (c) => c.query('select * from public.reports')), /permission denied/);
      await expectError(as('bob', (c) => c.query('select * from public.reports')), /permission denied/);
      const count = await q1(db, 'select count(*)::int as n from public.reports');
      expect(count.n).toBe(1);
    });

    it('rejects spoofed reporters and bad emails', async () => {
      await expectError(
        as('bob', (c) => c.query("insert into public.reports (kind, details, reporter_id) values ('other', 'x', $1)", [users.alice])),
        /row-level security/,
      );
      await expectError(
        as('anon', (c) => c.query("insert into public.reports (kind, details, contact_email) values ('other', 'x', 'not-an-email')")),
        /check constraint/,
      );
    });
  });

  describe('rate limits', () => {
    it('caps user-added places at 10 per day', async () => {
      await expectError(
        as(
          'carol',
          async (c) => {
            for (let i = 0; i < 11; i++) {
              await c.query("select public.add_place('Spot ' || $1, 'public', $2, $3, 10)", [i, NEAR.lat, NEAR.lon]);
            }
          },
          { keep: false },
        ),
        /rate_limited/,
      );
    });
  });
});
