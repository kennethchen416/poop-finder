// Demo backend: same interface and rules as the Supabase backend, but everything lives in
// this browser (localStorage). Used when no Supabase keys are configured, and in tests.
// The real rules are enforced by the database; this copy exists so the app is usable without one.

import { checkPresence } from '../lib/geo.js';
import { AppError } from '../lib/errors.js';
import { DEFAULT_CENTER, presenceRules, PRESENCE_RADIUS_M, MAX_ACCURACY_M } from '../config.js';
import {
  validateCode, validateNote, validateReview, validateReport, validatePlaceName,
  validateDisplayName, validateEmail, validatePassword,
} from '../lib/validate.js';

const STORAGE_KEY = 'poop-finder-demo-v1';
const DAY = 24 * 60 * 60 * 1000;

function memoryStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k) };
}

function browserStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem('__probe', '1');
    s.removeItem('__probe');
    return s;
  } catch {
    return memoryStorage();
  }
}

let counter = 0;
const defaultId = () =>
  globalThis.crypto?.randomUUID?.() ?? `id-${Date.now().toString(36)}-${(counter++).toString(36)}`;

function invalid(result) {
  if (!result.ok) throw new AppError('validation', result.error);
  return result.value;
}

/** Fictional sample data around the default map centre so the demo isn't empty. */
export function sampleState(now) {
  const [lat, lon] = DEFAULT_CENTER;
  const iso = (msAgo) => new Date(now - msAgo).toISOString();
  const users = [
    { id: 'sample-ana', email: 'ana@sample.invalid', displayName: 'Ana (sample)' },
    { id: 'sample-ben', email: 'ben@sample.invalid', displayName: 'Ben (sample)' },
  ];
  const places = [
    { id: 'sample-cafe', osm_ref: null, name: 'Sample: Corner Café', lat: lat - 0.0012, lon: lon - 0.0021, access: 'customers', codes_hidden: false, created_by: 'sample-ana', created_at: iso(30 * DAY) },
    { id: 'sample-books', osm_ref: null, name: 'Sample: Bookshop', lat: lat - 0.0016, lon: lon + 0.0009, access: 'customers', codes_hidden: false, created_by: 'sample-ben', created_at: iso(40 * DAY) },
    { id: 'sample-park', osm_ref: null, name: 'Sample: Park restroom', lat: lat + 0.0011, lon: lon + 0.0018, access: 'public', codes_hidden: false, created_by: 'sample-ana', created_at: iso(50 * DAY) },
  ];
  const codes = [
    { id: 'sample-code-1', place_id: 'sample-cafe', code: '4321#', note: 'Keypad on the left door', replaces_code_id: null, created_by: 'sample-ana', created_at: iso(10 * DAY) },
    { id: 'sample-code-2', place_id: 'sample-books', code: '1357', note: null, replaces_code_id: null, created_by: 'sample-ana', created_at: iso(35 * DAY) },
    { id: 'sample-code-3', place_id: 'sample-books', code: '2468', note: 'Ask at the till if it fails', replaces_code_id: 'sample-code-2', created_by: 'sample-ben', created_at: iso(1 * DAY) },
  ];
  const votes = [
    { code_id: 'sample-code-1', user_id: 'sample-ben', works: true, voted_at: iso(2 * DAY) },
    { code_id: 'sample-code-2', user_id: 'sample-ben', works: false, voted_at: iso(1 * DAY) },
  ];
  const reviews = [
    { id: 'sample-review-1', place_id: 'sample-cafe', user_id: 'sample-ben', cleanliness: 4, overall: 4, comment: 'Clean and quiet. One stall.', created_at: iso(2 * DAY), updated_at: iso(2 * DAY) },
    { id: 'sample-review-2', place_id: 'sample-park', user_id: 'sample-ana', cleanliness: 2, overall: 3, comment: 'Open late, but no soap when I went.', created_at: iso(6 * DAY), updated_at: iso(6 * DAY) },
    { id: 'sample-review-3', place_id: 'sample-park', user_id: 'sample-ben', cleanliness: 3, overall: 3, comment: null, created_at: iso(3 * DAY), updated_at: iso(3 * DAY) },
  ];
  return { version: 1, session: null, users, places, codes, votes, reviews, reports: [] };
}

/**
 * @param {{storage?: Storage, now?: () => number, newId?: () => string, seed?: boolean}} options
 */
export function createDemoBackend({ storage = browserStorage(), now = () => Date.now(), newId = defaultId, seed = true } = {}) {
  let state;
  try {
    state = JSON.parse(storage.getItem(STORAGE_KEY));
  } catch {
    state = null;
  }
  if (!state || state.version !== 1) {
    state = seed ? sampleState(now()) : { version: 1, session: null, users: [], places: [], codes: [], votes: [], reviews: [], reports: [] };
  }
  const listeners = new Set();

  const save = () => storage.setItem(STORAGE_KEY, JSON.stringify(state));
  const iso = () => new Date(now()).toISOString();
  const currentUser = () => state.users.find((u) => u.id === state.session) ?? null;
  const publicUser = (u) => (u ? { id: u.id, email: u.email, displayName: u.displayName } : null);
  const emit = () => listeners.forEach((cb) => cb(publicUser(currentUser())));

  function requireUser() {
    const u = currentUser();
    if (!u) throw new AppError('not_signed_in');
    return u;
  }

  const isReplaced = (codeId) => state.codes.some((c) => c.replaces_code_id === codeId);

  function requirePresence(place, position) {
    if (!place || place.codes_hidden) throw new AppError('place_unavailable');
    const check = checkPresence(position, place);
    if (!check.ok) throw new AppError(check.reason, check.distance ?? check.accuracy ?? null);
    return check.distance;
  }

  function upsertVote(codeId, userId, works, distance) {
    const existing = state.votes.find((v) => v.code_id === codeId && v.user_id === userId);
    if (existing) Object.assign(existing, { works, distance_m: distance, voted_at: iso() });
    else state.votes.push({ code_id: codeId, user_id: userId, works, distance_m: distance, voted_at: iso() });
  }

  function placeSummary(place) {
    const reviews = state.reviews.filter((r) => r.place_id === place.id);
    const avg = (k) => (reviews.length ? Math.round((reviews.reduce((s, r) => s + r[k], 0) / reviews.length) * 10) / 10 : null);
    return {
      id: place.id,
      osm_ref: place.osm_ref,
      name: place.name,
      lat: place.lat,
      lon: place.lon,
      access: place.access,
      code_count: place.codes_hidden ? 0 : state.codes.filter((c) => c.place_id === place.id && !isReplaced(c.id)).length,
      review_count: reviews.length,
      avg_cleanliness: avg('cleanliness'),
      avg_overall: avg('overall'),
    };
  }

  return {
    mode: 'demo',

    async getUser() {
      return publicUser(currentUser());
    },

    async updateDisplayName(name) {
      const user = requireUser();
      user.displayName = invalid(validateDisplayName(name));
      save();
      emit();
      return publicUser(user);
    },

    /** Demo mode uses the app's default rules. */
    async getPresenceRules() {
      return { radius: PRESENCE_RADIUS_M, maxAccuracy: MAX_ACCURACY_M };
    },

    onAuthChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },

    async signUp({ email, password, displayName }) {
      const e = invalid(validateEmail(email));
      invalid(validatePassword(password));
      const name = invalid(validateDisplayName(displayName));
      if (state.users.some((u) => u.email === e)) throw new AppError('validation', 'An account with that email already exists. Sign in instead.');
      // Demo only: no password is stored and email confirmation is skipped.
      const user = { id: newId(), email: e, displayName: name };
      state.users.push(user);
      state.session = user.id;
      save();
      emit();
      return { needsEmailConfirmation: false };
    },

    async signIn({ email, password }) {
      const e = invalid(validateEmail(email));
      invalid(validatePassword(password));
      const user = state.users.find((u) => u.email === e && !u.id.startsWith('sample-'));
      if (!user) throw new AppError('invalid_credentials');
      state.session = user.id;
      save();
      emit();
    },

    // Demo: no emails are sent and passwords aren't stored, so these only validate input.
    async requestPasswordReset(email) {
      invalid(validateEmail(email));
    },

    async updatePassword(password) {
      requireUser();
      invalid(validatePassword(password));
    },

    async resendConfirmation(email) {
      invalid(validateEmail(email));
    },

    onPasswordRecovery() {
      return () => {};
    },

    async signOut() {
      state.session = null;
      save();
      emit();
    },

    async placesInBbox({ south, west, north, east }) {
      return state.places
        .filter((p) => p.lat >= south && p.lat <= north && p.lon >= west && p.lon <= east)
        .slice(0, 500)
        .map(placeSummary);
    },

    async ensurePlace(place) {
      requireUser();
      if (place.appId) return place.appId;
      const existing = state.places.find((p) => p.osm_ref === place.osmRef);
      if (existing) return existing.id;
      const row = {
        id: newId(), osm_ref: place.osmRef, name: (place.name || '').slice(0, 120), lat: place.lat, lon: place.lon,
        access: ['public', 'customers'].includes(place.access) ? place.access : 'unknown',
        codes_hidden: false, created_by: currentUser().id, created_at: iso(),
      };
      state.places.push(row);
      save();
      return row.id;
    },

    async addPlace({ name, access, position }) {
      const user = requireUser();
      const n = invalid(validatePlaceName(name));
      if (!position || !Number.isFinite(position.lat) || !Number.isFinite(position.lon)) throw new AppError('no_location');
      if (position.accuracy > presenceRules.maxAccuracy) throw new AppError('poor_accuracy', Math.round(position.accuracy));
      const recent = state.places.filter((p) => p.created_by === user.id && !p.osm_ref && now() - Date.parse(p.created_at) < DAY);
      if (recent.length >= 10) throw new AppError('rate_limited');
      const row = {
        id: newId(), osm_ref: null, name: n, lat: position.lat, lon: position.lon,
        access: ['public', 'customers'].includes(access) ? access : 'unknown',
        codes_hidden: false, created_by: user.id, created_at: iso(),
      };
      state.places.push(row);
      save();
      return row.id;
    },

    async getCodes(placeId) {
      const place = state.places.find((p) => p.id === placeId);
      if (!place || place.codes_hidden) return [];
      const me = state.session;
      return state.codes
        .filter((c) => c.place_id === placeId)
        .map((c) => {
          const votes = state.votes.filter((v) => v.code_id === c.id && v.user_id !== c.created_by);
          const ok = votes.filter((v) => v.works);
          const bad = votes.filter((v) => !v.works);
          const latest = (list) => (list.length ? list.map((v) => v.voted_at).sort().at(-1) : null);
          const mine = state.votes.find((v) => v.code_id === c.id && v.user_id === me);
          return {
            id: c.id, code: c.code, note: c.note, created_at: c.created_at, replaces_code_id: c.replaces_code_id,
            replaced_by: state.codes.filter((n) => n.replaces_code_id === c.id).sort((a, b) => a.created_at.localeCompare(b.created_at))[0]?.id ?? null,
            confirms: ok.length, fails: bad.length, last_confirmed_at: latest(ok), last_failed_at: latest(bad),
            is_mine: me != null && c.created_by === me, my_vote: mine ? mine.works : null,
          };
        })
        .sort((a, b) => b.created_at.localeCompare(a.created_at));
    },

    async submitCode({ placeId, code, note, position, replacesCodeId = null }) {
      const user = requireUser();
      const place = state.places.find((p) => p.id === placeId);
      const distance = requirePresence(place, position);
      const value = invalid(validateCode(code));
      const noteValue = invalid(validateNote(note));
      const today = state.codes.filter((c) => c.created_by === user.id && now() - Date.parse(c.created_at) < DAY);
      if (today.length >= 20) throw new AppError('rate_limited');

      let old = null;
      if (replacesCodeId) {
        old = state.codes.find((c) => c.id === replacesCodeId);
        if (!old || old.place_id !== placeId) throw new AppError('code_not_found');
        if (isReplaced(old.id)) throw new AppError('already_replaced');
        if (old.code === value) throw new AppError('same_code');
      }
      if (state.codes.some((c) => c.place_id === placeId && c.code === value && !isReplaced(c.id))) {
        throw new AppError('duplicate_code');
      }
      const row = {
        id: newId(), place_id: placeId, code: value, note: noteValue, replaces_code_id: replacesCodeId,
        created_by: user.id, created_distance_m: distance, created_at: iso(),
      };
      state.codes.push(row);
      if (old && old.created_by !== user.id) upsertVote(old.id, user.id, false, distance);
      save();
      return row.id;
    },

    async voteCode({ codeId, works, position }) {
      const user = requireUser();
      if (typeof works !== 'boolean') throw new AppError('invalid_vote');
      const code = state.codes.find((c) => c.id === codeId);
      if (!code) throw new AppError('code_not_found');
      if (code.created_by === user.id) throw new AppError('own_code');
      if (isReplaced(code.id)) throw new AppError('already_replaced');
      const place = state.places.find((p) => p.id === code.place_id);
      const distance = requirePresence(place, position);
      upsertVote(codeId, user.id, works, distance);
      save();
    },

    async getReviews(placeId) {
      return state.reviews
        .filter((r) => r.place_id === placeId)
        .sort((a, b) => b.updated_at.localeCompare(a.updated_at))
        .map((r) => ({ ...r, display_name: state.users.find((u) => u.id === r.user_id)?.displayName ?? 'Someone' }));
    },

    async saveReview({ placeId, cleanliness, overall, comment }) {
      const user = requireUser();
      const v = invalid(validateReview({ cleanliness, overall, comment }));
      if (!state.places.some((p) => p.id === placeId)) throw new AppError('place_unavailable');
      const existing = state.reviews.find((r) => r.place_id === placeId && r.user_id === user.id);
      if (existing) Object.assign(existing, v, { updated_at: iso() });
      else state.reviews.push({ id: newId(), place_id: placeId, user_id: user.id, ...v, created_at: iso(), updated_at: iso() });
      save();
    },

    async deleteReview(placeId) {
      const user = requireUser();
      state.reviews = state.reviews.filter((r) => !(r.place_id === placeId && r.user_id === user.id));
      save();
    },

    async submitReport({ kind, placeId = null, osmRef = null, codeId = null, reviewId = null, details, contactEmail }) {
      const v = invalid(validateReport({ kind, details, contactEmail }));
      state.reports.push({
        id: newId(), kind: v.kind, place_id: placeId, osm_ref: osmRef, code_id: codeId, review_id: reviewId,
        details: v.details, contact_email: v.contactEmail, reporter_id: state.session, status: 'open', created_at: iso(),
      });
      save();
    },

    /** Demo only: wipe local data and restore the samples. */
    async reset() {
      state = sampleState(now());
      save();
      emit();
    },
  };
}
