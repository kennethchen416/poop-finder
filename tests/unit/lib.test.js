import { describe, it, expect } from 'vitest';
import { distanceMeters, checkPresence, formatDistance, snapBbox, bboxKey, bboxContains } from '../../src/lib/geo.js';
import { buildOverpassQuery, classifyAccess, parseOverpass, fetchOsmPlaces, OverpassError } from '../../src/lib/osm.js';
import { codeStatus, sortCodes, timeAgo, describeChecks } from '../../src/lib/codes.js';
import { summarizeReviews, stars } from '../../src/lib/reviews.js';
import { validateCode, validateNote, validateReview, validateReport, validateDisplayName, validateEmail, validatePlaceName, cleanText } from '../../src/lib/validate.js';
import { mergePlaces, matchesFilter, markerKind, directionsUrl } from '../../src/lib/places.js';
import { AppError, fromSupabaseError } from '../../src/lib/errors.js';
import overpassFixture from '../fixtures/overpass.json' with { type: 'json' };

const PLACE = { lat: 42.3732, lon: -71.1189 };
const DAY = 86400000;

describe('geo', () => {
  it('measures distance like the SQL function', () => {
    const d = distanceMeters(PLACE, { lat: 42.3736, lon: -71.1189 });
    expect(d).toBeGreaterThan(40);
    expect(d).toBeLessThan(50);
    expect(distanceMeters(PLACE, PLACE)).toBe(0);
  });

  it('checks presence: ok, too far, poor accuracy, no location', () => {
    expect(checkPresence({ lat: 42.3736, lon: -71.1189, accuracy: 20 }, PLACE)).toMatchObject({ ok: true });
    expect(checkPresence({ lat: 42.377, lon: -71.1189, accuracy: 20 }, PLACE)).toMatchObject({ ok: false, reason: 'too_far' });
    expect(checkPresence({ lat: 42.3736, lon: -71.1189, accuracy: 250 }, PLACE)).toMatchObject({ ok: false, reason: 'poor_accuracy', accuracy: 250 });
    expect(checkPresence(null, PLACE)).toMatchObject({ ok: false, reason: 'no_location' });
    expect(checkPresence({ lat: NaN, lon: 1, accuracy: 5 }, PLACE)).toMatchObject({ ok: false, reason: 'no_location' });
  });

  it('accepts exactly the radius but not one metre past it', () => {
    const atEdge = { lat: PLACE.lat + 150 / 111195, lon: PLACE.lon, accuracy: 5 };
    expect(checkPresence(atEdge, PLACE).ok).toBe(true);
    const past = { lat: PLACE.lat + 152 / 111195, lon: PLACE.lon, accuracy: 5 };
    expect(checkPresence(past, PLACE).ok).toBe(false);
  });

  it('formats distances', () => {
    expect(formatDistance(45.4)).toBe('45 m');
    expect(formatDistance(1234)).toBe('1.2 km');
    expect(formatDistance(23456)).toBe('23 km');
  });

  it('snaps bounding boxes outward to a grid', () => {
    const b = snapBbox({ south: 42.3712, west: -71.1234, north: 42.3789, east: -71.1101 });
    expect(b).toEqual({ south: 42.37, west: -71.13, north: 42.38, east: -71.11 });
    expect(bboxContains(b, { south: 42.3712, west: -71.1234, north: 42.3789, east: -71.1101 })).toBe(true);
    expect(bboxKey(b)).toBe('42.37,-71.13,42.38,-71.11');
  });
});

describe('osm', () => {
  it('builds an Overpass query for toilets and venues with toilets', () => {
    const q = buildOverpassQuery({ south: 1, west: 2, north: 3, east: 4 });
    expect(q).toContain('nwr["amenity"="toilets"](1,2,3,4)');
    expect(q).toContain('nwr["toilets"="yes"](1,2,3,4)');
    expect(q).toContain('out center tags');
  });

  it('classifies access', () => {
    expect(classifyAccess({ access: 'yes' }, 'toilets')).toBe('public');
    expect(classifyAccess({ access: 'customers' }, 'toilets')).toBe('customers');
    expect(classifyAccess({ access: 'private' }, 'toilets')).toBe('private');
    expect(classifyAccess({}, 'toilets')).toBe('unknown');
    expect(classifyAccess({}, 'venue')).toBe('customers');
    expect(classifyAccess({ 'toilets:access': 'yes', access: 'customers' }, 'venue')).toBe('public');
    expect(classifyAccess({ access: 'permissive;customers' }, 'toilets')).toBe('public');
  });

  it('parses Overpass JSON: nodes, way centres, details; drops private and duplicates', () => {
    const places = parseOverpass(overpassFixture);
    const refs = places.map((p) => p.osmRef);
    expect(refs).toEqual(['node/1001', 'way/2002', 'node/3003', 'node/5005']);
    const [park, station, cafe, bare] = places;
    expect(park).toMatchObject({ name: 'Cambridge Common restroom', access: 'public', kind: 'toilets' });
    expect(park.details).toMatchObject({ wheelchair: true, changingTable: true, fee: false, unisex: true, openingHours: '06:00-22:00' });
    expect(station).toMatchObject({ lat: 42.3735, lon: -71.119, name: 'Restroom (MBTA)' });
    expect(cafe).toMatchObject({ kind: 'venue', name: 'Example Coffee', access: 'customers' });
    expect(cafe.details.wheelchair).toBe(false);
    expect(bare.name).toBe('Public restroom');
  });

  it('handles empty or malformed responses', () => {
    expect(parseOverpass(null)).toEqual([]);
    expect(parseOverpass({ elements: [{ type: 'node', id: 1 }] })).toEqual([]);
  });

  it('fetches with POST and raises a friendly error when Overpass is busy', async () => {
    let body;
    const fetchImpl = async (_url, init) => {
      body = init.body;
      return { ok: true, json: async () => overpassFixture };
    };
    const places = await fetchOsmPlaces({ south: 1, west: 2, north: 3, east: 4 }, { fetchImpl });
    expect(places).toHaveLength(4);
    expect(decodeURIComponent(body)).toContain('(1,2,3,4)');

    const busy = async () => ({ ok: false, status: 429 });
    await expect(fetchOsmPlaces({ south: 1, west: 2, north: 3, east: 4 }, { fetchImpl: busy })).rejects.toBeInstanceOf(OverpassError);
    await expect(fetchOsmPlaces({ south: 1, west: 2, north: 3, east: 4 }, { fetchImpl: busy })).rejects.toThrow(/busy/);
  });
});

describe('codes', () => {
  const now = Date.parse('2026-12-23T12:00:00Z');
  const ago = (days) => new Date(now - days * DAY).toISOString();
  const base = { confirms: 0, fails: 0, last_confirmed_at: null, last_failed_at: null, created_at: ago(1), replaced_by: null };

  it('derives status from on-site checks', () => {
    expect(codeStatus(base, now)).toBe('unverified');
    expect(codeStatus({ ...base, created_at: ago(90) }, now)).toBe('stale');
    expect(codeStatus({ ...base, confirms: 2, last_confirmed_at: ago(3) }, now)).toBe('verified');
    expect(codeStatus({ ...base, confirms: 2, last_confirmed_at: ago(61) }, now)).toBe('stale');
    expect(codeStatus({ ...base, fails: 1, last_failed_at: ago(1) }, now)).toBe('disputed');
    expect(codeStatus({ ...base, replaced_by: 'x', confirms: 5, last_confirmed_at: ago(1) }, now)).toBe('changed');
  });

  it('lets the most recent check win', () => {
    const c = { ...base, confirms: 3, fails: 1, last_confirmed_at: ago(5), last_failed_at: ago(1) };
    expect(codeStatus(c, now)).toBe('disputed');
    expect(codeStatus({ ...c, last_confirmed_at: ago(0.5) }, now)).toBe('verified');
  });

  it('sorts current codes before history', () => {
    const sorted = sortCodes(
      [
        { ...base, id: 'old', replaced_by: 'new', created_at: ago(10) },
        { ...base, id: 'bad', fails: 1, last_failed_at: ago(1) },
        { ...base, id: 'new', created_at: ago(1) },
        { ...base, id: 'good', confirms: 1, last_confirmed_at: ago(1), created_at: ago(20) },
      ],
      now,
    );
    expect(sorted.map((c) => c.id)).toEqual(['good', 'new', 'bad', 'old']);
    expect(sorted[0].status).toBe('verified');
  });

  it('describes time and checks in plain words', () => {
    expect(timeAgo(ago(0), now)).toBe('just now');
    expect(timeAgo(new Date(now - 5 * 60000), now)).toBe('5 min ago');
    expect(timeAgo(ago(1), now)).toBe('yesterday');
    expect(timeAgo(ago(3), now)).toBe('3 days ago');
    expect(timeAgo(ago(65), now)).toBe('2 months ago');
    expect(describeChecks({ ...base, confirms: 2, last_confirmed_at: ago(3) }, now)).toBe('2 confirmed · last 3 days ago');
    expect(describeChecks(base, now)).toBe('Posted yesterday');
  });
});

describe('reviews', () => {
  it('averages ratings', () => {
    expect(summarizeReviews([])).toEqual({ count: 0, cleanliness: null, overall: null });
    expect(summarizeReviews([{ cleanliness: 5, overall: 4 }, { cleanliness: 2, overall: 3 }, { cleanliness: 4, overall: 4 }])).toEqual({
      count: 3, cleanliness: 3.7, overall: 3.7,
    });
  });

  it('draws stars', () => {
    expect(stars(3.6)).toBe('★★★★☆');
    expect(stars(0)).toBe('☆☆☆☆☆');
    expect(stars(9)).toBe('★★★★★');
  });
});

describe('validate', () => {
  it('cleans control characters and whitespace', () => {
    expect(cleanText('  12\u000034\n ')).toBe('1234');
  });

  it('validates codes and notes', () => {
    expect(validateCode(' 1234# ')).toEqual({ ok: true, value: '1234#' });
    expect(validateCode('   ').ok).toBe(false);
    expect(validateCode('x'.repeat(33)).ok).toBe(false);
    expect(validateNote('')).toEqual({ ok: true, value: null });
    expect(validateNote('x'.repeat(121)).ok).toBe(false);
  });

  it('validates reviews', () => {
    expect(validateReview({ cleanliness: '4', overall: 5, comment: ' nice ' })).toEqual({ ok: true, value: { cleanliness: 4, overall: 5, comment: 'nice' } });
    expect(validateReview({ cleanliness: 0, overall: 5 }).ok).toBe(false);
    expect(validateReview({ cleanliness: 3, overall: 2.5 }).ok).toBe(false);
    expect(validateReview({ cleanliness: 3, overall: 3, comment: 'x'.repeat(501) }).ok).toBe(false);
  });

  it('validates reports, names and emails', () => {
    expect(validateReport({ kind: 'removal_request', details: 'please', contactEmail: '' })).toEqual({
      ok: true, value: { kind: 'removal_request', details: 'please', contactEmail: null },
    });
    expect(validateReport({ kind: 'nope', details: 'x' }).ok).toBe(false);
    expect(validateReport({ kind: 'other', details: 'x', contactEmail: 'bad' }).ok).toBe(false);
    expect(validateDisplayName('me@x.com').ok).toBe(false);
    expect(validateDisplayName('Kenneth').ok).toBe(true);
    expect(validateEmail(' A@B.co ')).toEqual({ ok: true, value: 'a@b.co' });
    expect(validatePlaceName(' ').ok).toBe(false);
  });
});

describe('places', () => {
  const osm = parseOverpass(overpassFixture);

  it('merges our summaries onto OSM places and adds our own spots', () => {
    const merged = mergePlaces(osm, [
      { id: 'a1', osm_ref: 'node/3003', name: 'Example Coffee', lat: 1, lon: 1, access: 'customers', code_count: 1, review_count: 2, avg_cleanliness: '4.5', avg_overall: '4.0' },
      { id: 'a2', osm_ref: null, name: 'Library basement', lat: 42.37, lon: -71.11, access: 'public', code_count: 0, review_count: 0, avg_cleanliness: null, avg_overall: null },
    ]);
    expect(merged).toHaveLength(5);
    const cafe = merged.find((p) => p.key === 'node/3003');
    expect(cafe).toMatchObject({ appId: 'a1', lat: 42.3741, summary: { codeCount: 1, reviewCount: 2, avgCleanliness: 4.5, avgOverall: 4 } });
    const own = merged.find((p) => p.key === 'app/a2');
    expect(own).toMatchObject({ osmRef: null, appId: 'a2', kind: 'user', access: 'public' });
    // Inputs aren't mutated.
    expect(osm.find((p) => p.key === 'node/3003').appId).toBeNull();
  });

  it('filters and picks marker styles', () => {
    const merged = mergePlaces(osm, [{ id: 'a1', osm_ref: 'node/3003', code_count: 1, review_count: 1, avg_overall: 4.5 }]);
    const keys = (f) => merged.filter((p) => matchesFilter(p, f)).map((p) => p.key);
    expect(keys('all')).toHaveLength(4);
    expect(keys('public')).toEqual(['node/1001']);
    expect(keys('codes')).toEqual(['node/3003']);
    expect(keys('accessible')).toEqual(['node/1001']);
    expect(keys('rated')).toEqual(['node/3003']);
    expect(markerKind(merged.find((p) => p.key === 'node/3003'))).toBe('code');
    expect(markerKind(merged.find((p) => p.key === 'node/1001'))).toBe('public');
    expect(directionsUrl({ lat: 1.5, lon: 2.5 })).toContain('destination=1.5,2.5');
  });
});

describe('errors', () => {
  it('turns database error names into friendly messages', () => {
    const e = fromSupabaseError({ message: 'too_far', details: '420' });
    expect(e).toBeInstanceOf(AppError);
    expect(e.code).toBe('too_far');
    expect(e.message).toMatch(/within 150 m.*420 m away/);
    expect(fromSupabaseError({ message: 'Invalid login credentials' }).code).toBe('invalid_credentials');
    expect(fromSupabaseError({ message: 'Email not confirmed' }).code).toBe('email_not_confirmed');
    expect(fromSupabaseError({ message: 'weird' }).message).toBe('weird');
    expect(new AppError('validation', 'Enter the code.').message).toBe('Enter the code.');
  });
});

describe('nearby', async () => {
  const { nearestPlaces, walkingTime, mergePlaces: merge } = await import('../../src/lib/places.js');
  const { parseOverpass: parse } = await import('../../src/lib/osm.js');
  const places = merge(parse(overpassFixture), [{ id: 'a1', osm_ref: 'node/3003', code_count: 1, review_count: 0 }]);

  it('sorts by distance and respects filter and limit', () => {
    const origin = { lat: 42.3741, lon: -71.1201 }; // at Example Coffee
    const all = nearestPlaces(places, origin);
    expect(all.map((r) => r.place.key)).toEqual(['node/3003', 'way/2002', 'node/1001', 'node/5005']);
    expect(all[0].distance).toBeLessThan(1);
    expect(all.every((r, i) => i === 0 || r.distance >= all[i - 1].distance)).toBe(true);
    expect(nearestPlaces(places, origin, { filter: 'public' }).map((r) => r.place.key)).toEqual(['node/1001']);
    expect(nearestPlaces(places, origin, { limit: 2 })).toHaveLength(2);
  });

  it('estimates walking time', () => {
    expect(walkingTime(10)).toBe('1 min walk');
    expect(walkingTime(800)).toBe('10 min walk');
  });
});

describe('presence rules from the database', async () => {
  const { presenceRules, setPresenceRules, PRESENCE_RADIUS_M, MAX_ACCURACY_M } = await import('../../src/config.js');
  const { friendlyMessage } = await import('../../src/lib/errors.js');

  it('uses the live radius in checks and messages, and ignores bad values', () => {
    const near1km = { lat: PLACE.lat + 900 / 111195, lon: PLACE.lon, accuracy: 20 };
    try {
      expect(checkPresence(near1km, PLACE).ok).toBe(false);
      setPresenceRules({ radius: 1000, maxAccuracy: 100 });
      expect(checkPresence(near1km, PLACE).ok).toBe(true);
      expect(friendlyMessage('too_far', 1200)).toMatch(/within 1 km.*1\.2 km away/);
      setPresenceRules({ radius: NaN, maxAccuracy: -5 });
      expect(presenceRules).toEqual({ radius: 1000, maxAccuracy: 100 });
    } finally {
      setPresenceRules({ radius: PRESENCE_RADIUS_M, maxAccuracy: MAX_ACCURACY_M });
    }
  });
});
