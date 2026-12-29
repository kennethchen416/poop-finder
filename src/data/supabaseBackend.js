// Supabase backend. All rules (sign-in, being on site, one review per person…) are enforced
// by the database — see supabase/migrations. This file just calls it and translates errors.

import { createClient } from '@supabase/supabase-js';
import { AppError, fromSupabaseError } from '../lib/errors.js';
import { validateReview, validateReport, validateDisplayName, validateEmail, validatePassword } from '../lib/validate.js';

function check({ data, error }) {
  if (error) throw fromSupabaseError(error);
  return data;
}

function invalid(result) {
  if (!result.ok) throw new AppError('validation', result.error);
  return result.value;
}

const pos = (position) => ({
  p_user_lat: position?.lat ?? null,
  p_user_lon: position?.lon ?? null,
  p_accuracy_m: position?.accuracy ?? null,
});

export function createSupabaseBackend({ url, key, client } = {}) {
  const supabase = client ?? createClient(url, key, { auth: { persistSession: true, detectSessionInUrl: true } });
  const listeners = new Set();
  const recoveryListeners = new Set();
  // Supabase can report a password-reset return while the app is still starting; keep it until someone listens.
  let recoveryPending = false;
  let user = null;
  const redirectTo = () => window.location.origin + window.location.pathname;

  async function toUser(authUser) {
    if (!authUser) return null;
    const { data } = await supabase.from('profiles').select('display_name').eq('id', authUser.id).maybeSingle();
    return { id: authUser.id, email: authUser.email, displayName: data?.display_name ?? 'You' };
  }

  const ready = supabase.auth.getSession().then(async ({ data }) => {
    user = await toUser(data.session?.user);
  });

  supabase.auth.onAuthStateChange((event, session) => {
    // Don't call Supabase from inside this callback directly (it can deadlock); defer it.
    setTimeout(async () => {
      user = await toUser(session?.user);
      listeners.forEach((cb) => cb(user));
      // The user came back from a "reset password" email: ask for a new password.
      if (event === 'PASSWORD_RECOVERY') {
        if (recoveryListeners.size) recoveryListeners.forEach((cb) => cb());
        else recoveryPending = true;
      }
    }, 0);
  });

  return {
    mode: 'supabase',

    async getUser() {
      await ready;
      return user;
    },

    /** Change the name shown on your reviews. */
    async updateDisplayName(name) {
      const me = await this.getUser();
      if (!me) throw new AppError('not_signed_in');
      const value = invalid(validateDisplayName(name));
      check(await supabase.from('profiles').update({ display_name: value }).eq('id', me.id));
      user = { ...me, displayName: value };
      listeners.forEach((cb) => cb(user));
      return user;
    },

    /** The on-site rules the database enforces, so the app's messages and pre-checks match them. */
    async getPresenceRules() {
      const [radius, maxAccuracy] = await Promise.all([
        supabase.rpc('presence_radius_m').then(check),
        supabase.rpc('max_accuracy_m').then(check),
      ]);
      return { radius: Number(radius), maxAccuracy: Number(maxAccuracy) };
    },

    onAuthChange(cb) {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },

    async signUp({ email, password, displayName }) {
      const data = check(
        await supabase.auth.signUp({
          email: invalid(validateEmail(email)),
          password: invalid(validatePassword(password)),
          options: {
            data: { display_name: invalid(validateDisplayName(displayName)) },
            emailRedirectTo: redirectTo(),
          },
        }),
      );
      return { needsEmailConfirmation: !data.session };
    },

    async signIn({ email, password }) {
      check(await supabase.auth.signInWithPassword({ email: invalid(validateEmail(email)), password }));
    },

    /** Email a password-reset link. Succeeds whether or not the account exists. */
    async requestPasswordReset(email) {
      check(await supabase.auth.resetPasswordForEmail(invalid(validateEmail(email)), { redirectTo: redirectTo() }));
    },

    /** Set a new password for the signed-in user (also used after a reset link). */
    async updatePassword(password) {
      check(await supabase.auth.updateUser({ password: invalid(validatePassword(password)) }));
    },

    async resendConfirmation(email) {
      check(await supabase.auth.resend({ type: 'signup', email: invalid(validateEmail(email)), options: { emailRedirectTo: redirectTo() } }));
    },

    onPasswordRecovery(cb) {
      recoveryListeners.add(cb);
      if (recoveryPending) {
        recoveryPending = false;
        setTimeout(cb, 0);
      }
      return () => recoveryListeners.delete(cb);
    },

    async signOut() {
      check(await supabase.auth.signOut());
    },

    async placesInBbox({ south, west, north, east }) {
      return check(await supabase.rpc('places_in_bbox', { min_lat: south, min_lon: west, max_lat: north, max_lon: east })) ?? [];
    },

    async ensurePlace(place) {
      if (place.appId) return place.appId;
      return check(
        await supabase.rpc('ensure_osm_place', {
          p_osm_ref: place.osmRef, p_name: place.name, p_lat: place.lat, p_lon: place.lon, p_access: place.access,
        }),
      );
    },

    async addPlace({ name, access, position }) {
      return check(await supabase.rpc('add_place', { p_name: name, p_access: access, ...pos(position) }));
    },

    async getCodes(placeId) {
      return check(await supabase.rpc('place_codes', { p_place_id: placeId })) ?? [];
    },

    async submitCode({ placeId, code, note, position, replacesCodeId = null }) {
      return check(
        await supabase.rpc('submit_code', {
          p_place_id: placeId, p_code: code, p_note: note ?? null, ...pos(position), p_replaces_code_id: replacesCodeId,
        }),
      );
    },

    async voteCode({ codeId, works, position }) {
      check(await supabase.rpc('vote_code', { p_code_id: codeId, p_works: works, ...pos(position) }));
    },

    async getReviews(placeId) {
      const rows = check(
        await supabase
          .from('reviews')
          .select('id, user_id, cleanliness, overall, comment, created_at, updated_at, profiles(display_name)')
          .eq('place_id', placeId)
          .order('updated_at', { ascending: false })
          .limit(50),
      );
      return (rows ?? []).map(({ profiles, ...r }) => ({ ...r, display_name: profiles?.display_name ?? 'Someone' }));
    },

    async saveReview({ placeId, cleanliness, overall, comment }) {
      const me = await this.getUser();
      if (!me) throw new AppError('not_signed_in');
      const v = invalid(validateReview({ cleanliness, overall, comment }));
      check(
        await supabase
          .from('reviews')
          .upsert({ place_id: placeId, user_id: me.id, ...v }, { onConflict: 'place_id,user_id' }),
      );
    },

    async deleteReview(placeId) {
      const me = await this.getUser();
      if (!me) throw new AppError('not_signed_in');
      check(await supabase.from('reviews').delete().eq('place_id', placeId).eq('user_id', me.id));
    },

    async submitReport({ kind, placeId = null, osmRef = null, codeId = null, reviewId = null, details, contactEmail }) {
      const v = invalid(validateReport({ kind, details, contactEmail }));
      check(
        await supabase.from('reports').insert({
          kind: v.kind, place_id: placeId, osm_ref: osmRef, code_id: codeId, review_id: reviewId,
          details: v.details, contact_email: v.contactEmail,
        }),
      );
    },
  };
}
