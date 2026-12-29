import './styles.css';
import { createBackend } from './data/backend.js';
import { createMapView } from './ui/mapView.js';
import { renderPlaceSheet } from './ui/placeSheet.js';
import { icon, PIN_ICON } from './ui/icons.js';
import { renderNearbySheet } from './ui/nearbySheet.js';
import { getPosition } from './ui/location.js';
import { h, toast, hideToast, openFormDialog, closeDialog, field, starPicker } from './ui/dom.js';
import { fetchOsmPlaces } from './lib/osm.js';
import { mergePlaces, matchesFilter, FILTERS, nearestPlaces } from './lib/places.js';
import { checkPresence, snapBbox, bboxKey, formatDistance } from './lib/geo.js';
import { AppError } from './lib/errors.js';
import { createOfflineCache } from './lib/offlineCache.js';
import { shareHash, shareUrl, parseShareHash } from './lib/share.js';
import { timeAgo } from './lib/codes.js';
import { REPORT_KINDS, LIMITS } from './lib/validate.js';
import { MIN_FETCH_ZOOM, OFFLINE_PREVIEW, presenceRules, setPresenceRules } from './config.js';

const $ = (id) => document.getElementById(id);

const state = {
  backend: null,
  user: null,
  places: [],
  filter: 'all',
  selected: null, // { place, codes, reviews, loading, error, fromList }
  nearbyOpen: false,
  myPosition: null, // last location fix { lat, lon, accuracy, at }
  osmCache: new Map(),
  loadSeq: 0,
  osmAbort: null,
};

let view;
const offline = createOfflineCache();
const isOffline = () => typeof navigator !== 'undefined' && navigator.onLine === false;

// ---------------------------------------------------------------------------
// Loading bathrooms for the visible area
// ---------------------------------------------------------------------------

function setStatus(text) {
  const el = $('status');
  el.textContent = text ?? '';
  el.hidden = !text;
}

async function loadOsm(bbox) {
  if (OFFLINE_PREVIEW) return [];
  const key = bboxKey(bbox);
  if (state.osmCache.has(key)) return state.osmCache.get(key);
  state.osmAbort?.abort();
  state.osmAbort = new AbortController();
  const places = await fetchOsmPlaces(bbox, { signal: state.osmAbort.signal });
  state.osmCache.set(key, places);
  if (state.osmCache.size > 30) state.osmCache.delete(state.osmCache.keys().next().value);
  return places;
}

async function refresh() {
  if (view.getZoom() < MIN_FETCH_ZOOM) {
    setStatus('Zoom in to see bathrooms');
    return;
  }
  const seq = ++state.loadSeq;
  const bbox = snapBbox(view.getBbox());
  setStatus('Loading bathrooms…');
  const [osm, app] = await Promise.allSettled([loadOsm(bbox), state.backend.placesInBbox(bbox)]);
  if (seq !== state.loadSeq) return; // a newer load started

  if (osm.status === 'rejected' && osm.reason?.name === 'AbortError') return;
  state.places = mergePlaces(osm.status === 'fulfilled' ? osm.value : [], app.status === 'fulfilled' ? app.value : []);

  // No OpenStreetMap data (offline or the server is busy): add bathrooms saved on this device.
  let savedAt = null;
  if (osm.status === 'rejected') {
    const saved = offline.offlinePlaces();
    const have = new Set(state.places.map((p) => p.key));
    const extra = saved.places.filter((p) => !have.has(p.key));
    if (extra.length) {
      state.places = [...state.places, ...extra];
      savedAt = saved.savedAt;
    }
  } else if (app.status === 'fulfilled') {
    offline.saveArea(state.places);
  }
  // Our database unreachable: restore each bathroom's link to its codes from the saved copy,
  // so opening it can show the saved codes instead of "no code listed".
  if (app.status === 'rejected') {
    const saved = new Map(offline.offlinePlaces().places.map((p) => [p.key, p]));
    state.places = state.places.map((p) => {
      const s = saved.get(p.key);
      return !p.appId && s?.appId ? { ...p, appId: s.appId, summary: s.summary } : p;
    });
  }

  // Keep the open sheet in sync with fresh summary data.
  if (state.selected) {
    const fresh = state.places.find((p) => p.key === state.selected.place.key);
    if (fresh) state.selected.place = { ...fresh, appId: fresh.appId ?? state.selected.place.appId };
  }
  renderMarkers();
  if (state.nearbyOpen && !state.selected) renderSheet();
  openPendingShare();

  const problems = [];
  if (isOffline()) {
    problems.push(savedAt ? `You're offline. Showing bathrooms saved on this phone (${timeAgo(savedAt)}).` : "You're offline.");
  } else {
    if (osm.status === 'rejected') problems.push(osm.reason?.message || 'Couldn’t load OpenStreetMap data.');
    if (app.status === 'rejected') problems.push(app.reason?.message || 'Couldn’t load codes and reviews.');
    if (savedAt) problems.push(`Showing saved bathrooms (${timeAgo(savedAt)}).`);
  }
  const shown = state.places.filter((p) => matchesFilter(p, state.filter)).length;
  setStatus(problems.length ? problems.join(' ') : shown === 0 ? 'No bathrooms here yet — tap + to add one' : null);
}

/** Open the bathroom from a shared link once it's on the map. */
function openPendingShare() {
  const target = state.pendingShare;
  if (!target) return;
  state.pendingShare = null;
  const place = state.places.find((p) => p.key === target.key);
  if (place) selectPlace(place);
  else toast("Couldn't find that bathroom here. It may have been removed.", { tone: 'error' });
}

function followShareLink() {
  const target = parseShareHash(location.hash);
  if (!target || state.selected?.place.key === target.key) return;
  state.pendingShare = target;
  view.map.setView([target.lat, target.lon], 17);
  refresh();
}

async function sharePlace(place) {
  const url = shareUrl(place);
  try {
    if (navigator.share) {
      await navigator.share({ title: place.name, text: `${place.name} on Poop Finder`, url });
      return;
    }
    await navigator.clipboard.writeText(url);
    toast('Link copied.', { tone: 'good' });
  } catch (err) {
    if (err?.name === 'AbortError') return; // closed the share sheet
    const input = h('input', { type: 'text', readonly: true, value: url });
    openFormDialog({ title: 'Share this bathroom', body: [field('Link', input, 'Copy this link and send it.')] });
    input.select();
  }
}

function renderMarkers() {
  const visible = state.places.filter((p) => matchesFilter(p, state.filter) || p.key === state.selected?.place.key);
  view.setPlaces(visible, state.selected?.place.key);
}

function renderFilters() {
  $('filters').replaceChildren(
    ...Object.entries(FILTERS).map(([key, label]) =>
      h('button', {
        type: 'button',
        class: `filter${state.filter === key ? ' is-active' : ''}`,
        'aria-pressed': String(state.filter === key),
        onClick: () => {
          state.filter = key;
          renderFilters();
          renderMarkers();
          if (state.nearbyOpen && !state.selected) renderSheet();
          const shown = state.places.filter((p) => matchesFilter(p, key)).length;
          setStatus(shown ? null : `No bathrooms match “${label}” here`);
        },
      }, label),
    ),
  );
}

// ---------------------------------------------------------------------------
// Place details sheet
// ---------------------------------------------------------------------------

function setHash(hash) {
  try {
    history.replaceState(null, '', hash || location.pathname + location.search);
  } catch {
    /* not allowed in some embedded views */
  }
}

async function selectPlace(place, { fromList = false } = {}) {
  state.selected = { place, codes: null, reviews: null, loading: Boolean(place.appId), error: null, fromList };
  setHash(shareHash(place));
  renderSheet();
  renderMarkers();
  view.panIntoView(place, coveredByPanel());
  await reloadSelected();
}

/** How much of the map the details panel hides: the bottom on phones, the right side on wide screens. */
function coveredByPanel() {
  const sheet = $('sheet').getBoundingClientRect();
  const map = $('map').getBoundingClientRect();
  if (!sheet.height) return {};
  if (window.innerWidth >= 720) return { right: Math.max(0, map.right - sheet.left) };
  // The panel grows when codes and reviews finish loading, so use the tallest it can get.
  // Mirrors `.sheet { max-height: min(62vh, calc(100% - 24px)) }` in styles.css
  // (getComputedStyle returns that formula unresolved, so it can't be read back as a number).
  const tallest = Math.max(sheet.height, Math.min(window.innerHeight * 0.62, map.height - 24));
  return { bottom: Math.min(map.height, tallest) };
}

async function reloadSelected() {
  const sel = state.selected;
  if (!sel) return;
  if (!sel.place.appId) {
    const saved = isOffline() ? offline.getDetails(sel.place.key) : null;
    if (saved) Object.assign(sel, { codes: saved.codes, reviews: saved.reviews, loading: false, savedAt: saved.savedAt });
    else Object.assign(sel, { codes: [], reviews: [], loading: false });
    renderSheet();
    return;
  }
  try {
    const [codes, reviews] = await Promise.all([state.backend.getCodes(sel.place.appId), state.backend.getReviews(sel.place.appId)]);
    if (state.selected !== sel) return;
    Object.assign(sel, { codes, reviews, loading: false, error: null, savedAt: null });
    offline.saveDetails(sel.place, codes, reviews);
  } catch (err) {
    if (state.selected !== sel) return;
    // No connection? Show the copy saved the last time this bathroom was opened.
    const saved = offline.getDetails(sel.place.key);
    if (saved) Object.assign(sel, { codes: saved.codes, reviews: saved.reviews, loading: false, error: null, savedAt: saved.savedAt });
    else Object.assign(sel, { loading: false, error: isOffline() ? "You're offline, and this bathroom hasn't been saved on this phone yet." : err.message });
  }
  renderSheet();
}

function closeSheet() {
  if (state.selected) setHash('');
  state.selected = null;
  state.nearbyOpen = false;
  $('sheet').hidden = true;
  renderMarkers();
}

function backToList() {
  state.selected = null;
  renderSheet();
  renderMarkers();
}

function rememberPosition(pos) {
  state.myPosition = { ...pos, at: Date.now() };
  view.showMe(pos);
}

/** Show the closest bathrooms, from your location if we have a recent fix, else the map centre. */
async function openNearby() {
  state.selected = null;
  state.nearbyOpen = true;
  renderSheet();
  renderMarkers();
  if (!state.myPosition || Date.now() - state.myPosition.at > 5 * 60 * 1000) {
    try {
      const pos = await getPosition({ timeout: 10000, maximumAge: 60000 });
      rememberPosition(pos);
      view.flyTo(pos.lat, pos.lon, 16);
    } catch {
      /* no location: the list uses the map centre */
    }
  }
  if (view.getZoom() < MIN_FETCH_ZOOM) view.flyTo(view.getCenter().lat, view.getCenter().lng, 15);
  if (state.nearbyOpen && !state.selected) renderSheet();
}

function renderSheet() {
  const sel = state.selected;
  const sheet = $('sheet');
  if (!sel) {
    if (state.nearbyOpen) {
      sheet.hidden = false;
      const recent = state.myPosition && Date.now() - state.myPosition.at < 5 * 60 * 1000;
      const c = view.getCenter();
      const origin = recent ? state.myPosition : { lat: c.lat, lon: c.lng };
      renderNearbySheet(sheet, {
        rows: nearestPlaces(state.places, origin, { filter: state.filter }),
        fromMe: Boolean(recent),
        filter: state.filter,
        loading: !$('status').hidden && $('status').textContent.startsWith('Loading'),
        onSelect: (place) => {
          selectPlace(place, { fromList: true });
          view.flyTo(place.lat, place.lon);
        },
        onClose: closeSheet,
      });
      return;
    }
    sheet.hidden = true;
    return;
  }
  sheet.hidden = false;
  renderPlaceSheet(sheet, {
    ...sel,
    user: state.user,
    handlers: {
      onClose: closeSheet,
      onShare: () => sharePlace(sel.place),
      onBack: sel.fromList ? backToList : null,
      onAddCode: () => requireSignIn(() => openCodeDialog(sel.place)),
      onChangeCode: (code) => requireSignIn(() => openCodeDialog(sel.place, code)),
      onVote: (code, works) => requireSignIn(() => vote(sel.place, code, works)),
      onReview: (existing) => requireSignIn(() => openReviewDialog(sel.place, existing)),
      onReportCode: (code) => openReportDialog(sel.place, { codeId: code.id }),
      onReportPlace: () => openReportDialog(sel.place, {}),
    },
  });
}

// ---------------------------------------------------------------------------
// Location
// ---------------------------------------------------------------------------

const demoPretend = () => state.backend.mode === 'demo' && $('demo-pretend').checked;

/** Get a position that the server will accept for this place, or throw a friendly error. */
async function positionAt(place) {
  if (demoPretend()) return { lat: place.lat, lon: place.lon, accuracy: 10 };
  toast('Checking your location…', { sticky: true });
  try {
    const pos = await getPosition();
    rememberPosition(pos);
    const check = checkPresence(pos, place);
    if (!check.ok) throw new AppError(check.reason, check.distance ?? check.accuracy ?? null);
    return pos;
  } finally {
    hideToast();
  }
}

async function ensurePlaceId(place) {
  if (!place.appId) {
    place.appId = await state.backend.ensurePlace(place);
    if (state.selected?.place.key === place.key) state.selected.place.appId = place.appId;
  }
  return place.appId;
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function requireSignIn(fn) {
  if (!state.user) {
    openAuthDialog('signin', 'Sign in to post codes and reviews. Browsing stays open to everyone.');
    return;
  }
  fn();
}

async function vote(place, code, works) {
  try {
    const position = await positionAt(place);
    await state.backend.voteCode({ codeId: code.id, works, position });
    toast(works ? 'Thanks — marked as working.' : 'Thanks — marked as not working.', { tone: 'good' });
    await reloadSelected();
    refresh();
  } catch (err) {
    toast(err.message, { tone: 'error' });
  }
}

function openCodeDialog(place, replacing = null) {
  const codeInput = h('input', {
    name: 'code', type: 'text', required: true, maxlength: LIMITS.code, autocomplete: 'off', autocapitalize: 'off',
    spellcheck: 'false', class: 'input-code', placeholder: 'e.g. 1234#',
  });
  const noteInput = h('input', { name: 'note', type: 'text', maxlength: LIMITS.note, placeholder: 'Optional — e.g. "women’s room", "ask for receipt"' });
  const confirm = h('input', { type: 'checkbox', name: 'customer_restroom', required: true });

  openFormDialog({
    title: replacing ? 'Report a new code' : 'Add a door code',
    intro: replacing
      ? `The old code (${replacing.code}) will be marked as changed. The new one shows as unverified until someone else confirms it on site.`
      : 'Other people will see this code. It shows as unverified until someone else confirms it on site.',
    body: [
      field(replacing ? 'New code' : 'Code', codeInput),
      field('Note', noteInput),
      h('label', { class: 'check' }, confirm, h('span', null, 'This is a restroom for customers or the public — not a home, office, dorm or staff-only room.')),
      h('p', { class: 'hint' }, demoPretend()
        ? 'Demo: pretending you’re at this bathroom.'
        : `We’ll check you’re within ${formatDistance(presenceRules.radius)} of this bathroom. Only the distance is saved.`),
    ],
    submitLabel: replacing ? 'Check location & update' : 'Check location & post',
    busyLabel: 'Checking…',
    onSubmit: async (data) => {
      if (!confirm.checked) throw new AppError('validation', 'Please confirm this is a customer or public restroom.');
      const position = await positionAt(place);
      const placeId = await ensurePlaceId(place);
      await state.backend.submitCode({
        placeId, code: data.get('code'), note: data.get('note'), position, replacesCodeId: replacing?.id ?? null,
      });
      toast(replacing ? 'New code posted. Thanks!' : 'Code posted. Thanks!', { tone: 'good' });
      await reloadSelected();
      refresh();
    },
  });
}

function openReviewDialog(place, existing) {
  const comment = h('textarea', { name: 'comment', rows: 3, maxlength: LIMITS.comment, placeholder: 'Optional — soap? hooks? line? anything useful' });
  comment.value = existing?.comment ?? '';
  const remove = existing
    ? h('button', {
        type: 'button', class: 'btn btn-ghost btn-danger',
        onClick: async () => {
          try {
            await state.backend.deleteReview(place.appId);
            closeDialog();
            toast('Review deleted.');
            await reloadSelected();
            refresh();
          } catch (err) {
            toast(err.message, { tone: 'error' });
          }
        },
      }, 'Delete')
    : null;

  openFormDialog({
    title: existing ? 'Edit your review' : `Review ${place.name}`,
    body: [
      starPicker('cleanliness', 'Cleanliness', existing?.cleanliness ?? 0),
      starPicker('overall', 'Overall quality', existing?.overall ?? 0),
      field('Comment', comment),
    ],
    secondary: remove,
    submitLabel: existing ? 'Save' : 'Post review',
    onSubmit: async (data) => {
      const placeId = await ensurePlaceId(place);
      await state.backend.saveReview({
        placeId, cleanliness: data.get('cleanliness'), overall: data.get('overall'), comment: data.get('comment'),
      });
      toast('Review saved. Thanks!', { tone: 'good' });
      await reloadSelected();
      refresh();
    },
  });
}

function openReportDialog(place, { codeId = null } = {}) {
  const kind = h('select', { name: 'kind', required: true },
    Object.entries(REPORT_KINDS).map(([value, label]) => h('option', { value }, label)));
  if (codeId) kind.value = 'wrong_info';
  const details = h('textarea', { name: 'details', rows: 4, required: true, maxlength: LIMITS.reportDetails });
  const email = h('input', { name: 'email', type: 'email', autocomplete: 'email', placeholder: 'Optional' });
  openFormDialog({
    title: codeId ? 'Report this code' : 'Report a problem',
    intro: 'Reports go to the moderators. Business owners can ask for their codes to be removed here.',
    body: [field('What’s wrong?', kind), field('Details', details), field('Your email', email, 'Only moderators see this. Useful if you’re the business.')],
    submitLabel: 'Send report',
    onSubmit: async (data) => {
      await state.backend.submitReport({
        kind: data.get('kind'), placeId: place.appId ?? null, osmRef: place.osmRef ?? null, codeId,
        details: data.get('details'), contactEmail: data.get('email'),
      });
      toast('Report sent. Thank you.', { tone: 'good' });
    },
  });
}

function openAddPlaceDialog() {
  const name = h('input', { name: 'name', type: 'text', required: true, maxlength: LIMITS.placeName, placeholder: 'e.g. Science Center, 1st floor' });
  const access = h('select', { name: 'access' },
    h('option', { value: 'customers' }, 'Customers only'),
    h('option', { value: 'public' }, 'Public — anyone can use it'),
    h('option', { value: 'unknown' }, 'Not sure'));
  openFormDialog({
    title: 'Add a bathroom here',
    intro: 'Stand at (or very near) the bathroom — it’s placed at your current location. Bathrooms already on the map? Tap the pin instead.',
    body: [field('Name', name), field('Who can use it?', access)],
    submitLabel: 'Use my location & add',
    busyLabel: 'Checking…',
    onSubmit: async (data) => {
      let position;
      if (demoPretend()) {
        const c = view.getCenter();
        position = { lat: c.lat, lon: c.lng, accuracy: 10 };
      } else {
        position = await getPosition();
        rememberPosition(position);
      }
      const id = await state.backend.addPlace({ name: data.get('name'), access: data.get('access'), position });
      toast('Bathroom added. Add a code or review next.', { tone: 'good' });
      await refresh();
      const added = state.places.find((p) => p.appId === id);
      if (added) selectPlace(added);
    },
  });
}

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

function openAuthDialog(mode = 'signin', reason = null) {
  const signingUp = mode === 'signup';
  const email = h('input', { name: 'email', type: 'email', required: true, autocomplete: 'email' });
  const password = h('input', { name: 'password', type: 'password', required: true, minlength: LIMITS.passwordMin, autocomplete: signingUp ? 'new-password' : 'current-password' });
  const display = signingUp ? h('input', { name: 'display_name', type: 'text', required: true, maxlength: LIMITS.displayName, autocomplete: 'nickname' }) : null;
  const other = h('button', { type: 'button', class: 'link-btn', onClick: () => openAuthDialog(signingUp ? 'signin' : 'signup', reason) },
    signingUp ? 'Have an account? Sign in' : 'New here? Create an account');
  const resend = h('button', { type: 'button', class: 'link-btn small', onClick: () => openResendDialog(email.value) }, 'Didn’t get the confirmation email?');
  const forgot = signingUp ? null : h('button', { type: 'button', class: 'link-btn small', onClick: () => openForgotDialog(email.value) }, 'Forgot password?');

  const { showError, showNotice } = openFormDialog({
    title: signingUp ? 'Create an account' : 'Sign in',
    intro: [reason, state.backend.mode === 'demo' ? 'Demo mode: accounts live only in this browser and no email is sent.' : null].filter(Boolean).join(' ') || null,
    body: [
      signingUp ? field('Display name', display, 'Shown on your reviews. Don’t use your real name if you’d rather not.') : null,
      field('Email', email, signingUp ? 'Never shown publicly. You’ll get a link to confirm it.' : null),
      field('Password', password, signingUp ? `At least ${LIMITS.passwordMin} characters.` : null),
      h('div', { class: 'link-row' }, forgot, resend),
    ],
    secondary: other,
    submitLabel: signingUp ? 'Create account' : 'Sign in',
    onSubmit: async (data) => {
      if (signingUp) {
        const { needsEmailConfirmation } = await state.backend.signUp({
          email: data.get('email'), password: data.get('password'), displayName: data.get('display_name'),
        });
        if (needsEmailConfirmation) {
          showNotice('Almost done — check your email (and spam) and tap the link to confirm your account.');
          return true;
        }
        toast('Account created. Welcome!', { tone: 'good' });
      } else {
        try {
          await state.backend.signIn({ email: data.get('email'), password: data.get('password') });
        } catch (err) {
          if (err.code === 'email_not_confirmed') {
            showError(`${err.message} Use “Didn’t get the confirmation email?” to send it again.`);
            return true;
          }
          throw err;
        }
        toast('Signed in.', { tone: 'good' });
      }
    },
  });
}

function openForgotDialog(prefill = '') {
  const email = h('input', { name: 'email', type: 'email', required: true, autocomplete: 'email', value: prefill });
  const back = h('button', { type: 'button', class: 'link-btn', onClick: () => openAuthDialog('signin') }, 'Back to sign in');
  const { showNotice } = openFormDialog({
    title: 'Reset your password',
    intro: 'We’ll email you a link. Open it on this device to choose a new password.',
    body: [field('Email', email)],
    secondary: back,
    submitLabel: 'Send reset link',
    onSubmit: async (data) => {
      await state.backend.requestPasswordReset(data.get('email'));
      showNotice(state.backend.mode === 'demo'
        ? 'Demo mode: no email is sent. Sign in with any password, then change it from your account.'
        : 'If there’s an account for that email, a reset link is on its way. Check spam too.');
      return true;
    },
  });
}

function openResendDialog(prefill = '') {
  const email = h('input', { name: 'email', type: 'email', required: true, autocomplete: 'email', value: prefill });
  const back = h('button', { type: 'button', class: 'link-btn', onClick: () => openAuthDialog('signin') }, 'Back to sign in');
  const { showNotice } = openFormDialog({
    title: 'Resend confirmation email',
    body: [field('Email', email)],
    secondary: back,
    submitLabel: 'Resend email',
    onSubmit: async (data) => {
      await state.backend.resendConfirmation(data.get('email'));
      showNotice(state.backend.mode === 'demo'
        ? 'Demo mode: no email is sent and accounts don’t need confirming.'
        : 'Sent. Check your inbox and spam folder for the confirmation link.');
      return true;
    },
  });
}

/** Choose a new password: from the account menu, or after opening a reset link. */
function openNewPasswordDialog({ recovery = false } = {}) {
  const password = h('input', { name: 'password', type: 'password', required: true, minlength: LIMITS.passwordMin, autocomplete: 'new-password' });
  const confirm = h('input', { name: 'confirm', type: 'password', required: true, minlength: LIMITS.passwordMin, autocomplete: 'new-password' });
  openFormDialog({
    title: recovery ? 'Choose a new password' : 'Change password',
    intro: recovery ? 'You opened a password reset link. Pick a new password to finish.' : null,
    body: [field('New password', password, `At least ${LIMITS.passwordMin} characters.`), field('Repeat it', confirm)],
    submitLabel: 'Save password',
    onSubmit: async (data) => {
      if (data.get('password') !== data.get('confirm')) throw new AppError('validation', 'The two passwords don’t match.');
      await state.backend.updatePassword(data.get('password'));
      toast('Password updated.', { tone: 'good' });
    },
  });
}

function openAccountDialog() {
  const signOut = h('button', {
    type: 'button', class: 'btn btn-ghost',
    onClick: async () => {
      await state.backend.signOut();
      closeDialog();
      toast('Signed out.');
    },
  }, 'Sign out');
  const reset = state.backend.mode === 'demo'
    ? h('button', {
        type: 'button', class: 'btn btn-ghost btn-danger',
        onClick: async () => {
          await state.backend.reset();
          closeDialog();
          closeSheet();
          toast('Demo data reset.');
          refresh();
        },
      }, 'Reset demo data')
    : null;
  const name = h('input', { name: 'display_name', type: 'text', required: true, maxlength: LIMITS.displayName, autocomplete: 'nickname', value: state.user.displayName });
  openFormDialog({
    title: 'Your account',
    body: [
      h('p', { class: 'muted small' }, 'Signed in as ', state.user.email),
      field('Display name', name, 'Shown on your reviews.'),
    ],
    secondary: [reset, h('button', { type: 'button', class: 'btn btn-ghost', onClick: () => openNewPasswordDialog() }, 'Change password'), signOut],
    submitLabel: 'Save name',
    onSubmit: async (data) => {
      await state.backend.updateDisplayName(data.get('display_name'));
      toast('Name saved.', { tone: 'good' });
      reloadSelected();
    },
  });
}

function openAboutDialog() {
  openFormDialog({
    title: 'About Poop Finder',
    body: [
      h('p', null, 'An open-source map of bathrooms you can use — public ones, and customer restrooms with a door code.'),
      h('h3', null, 'Map pins'),
      h('ul', { class: 'legend' },
        h('li', null, h('span', { class: 'pin pin--code', 'aria-hidden': 'true' }, icon(PIN_ICON.code, { size: 14 })), 'Has a door code'),
        h('li', null, h('span', { class: 'pin pin--public', 'aria-hidden': 'true' }, icon(PIN_ICON.public, { size: 14 })), 'Public'),
        h('li', null, h('span', { class: 'pin pin--customers', 'aria-hidden': 'true' }, icon(PIN_ICON.customers, { size: 14 })), 'Customers only'),
        h('li', null, h('span', { class: 'pin pin--unknown', 'aria-hidden': 'true' }, icon(PIN_ICON.unknown, { size: 14 })), 'Access unknown')),
      h('h3', null, 'How codes stay accurate'),
      h('ul', null,
        h('li', null, 'Only signed-in users can post or check codes.'),
        h('li', null, `You must be at the bathroom (within ${formatDistance(presenceRules.radius)}) to post a code, confirm or deny one, or report that it changed.`),
        h('li', null, 'A new code is “not verified” until someone else confirms it on site. The latest check wins.'),
        h('li', null, 'We store how far you were from the bathroom, never your location.')),
      h('h3', null, 'What belongs here'),
      h('p', null, 'Codes for customer and public restrooms at businesses and public places. No homes, offices, dorms or staff-only rooms. Businesses can ask for their codes to be removed with “Report a problem”.'),
      h('h3', null, 'Data'),
      h('p', null, 'Bathroom locations come from ', h('a', { href: 'https://www.openstreetmap.org/copyright', target: '_blank', rel: 'noopener' }, 'OpenStreetMap'),
        ' (© OpenStreetMap contributors, ODbL). Missing a bathroom? Add it here, or better, add it to OpenStreetMap so every map gets it.'),
    ],
  });
}

function renderAccountButton() {
  const btn = $('account-btn');
  btn.textContent = state.user ? state.user.displayName : 'Sign in';
  btn.setAttribute('aria-label', state.user ? `Account: ${state.user.displayName}` : 'Sign in');
}

// ---------------------------------------------------------------------------
// Start-up
// ---------------------------------------------------------------------------

async function locateMe({ quiet = false } = {}) {
  try {
    if (!quiet) toast('Finding you…', { sticky: true });
    const pos = await getPosition({ timeout: 10000, maximumAge: 30000 });
    rememberPosition(pos);
    view.flyTo(pos.lat, pos.lon, 17);
    if (!quiet) hideToast();
  } catch (err) {
    if (!quiet) toast(err.message, { tone: 'error' });
  }
}

async function start() {
  state.backend = await createBackend();
  const [user, rules] = await Promise.all([
    state.backend.getUser(),
    // If this fails we keep the defaults; the database still enforces its own rule.
    state.backend.getPresenceRules().catch(() => null),
  ]);
  state.user = user;
  if (rules) setPresenceRules(rules);
  state.backend.onPasswordRecovery(() => openNewPasswordDialog({ recovery: true }));
  state.backend.onAuthChange((user) => {
    state.user = user;
    renderAccountButton();
    renderSheet();
    if (user) reloadSelected();
  });

  view = createMapView($('map'), { onSelect: selectPlace, onMove: refresh });
  $('nearby-btn').replaceChildren(icon('list', { size: 22 }));
  $('locate-btn').replaceChildren(icon('locate', { size: 22 }));
  $('add-btn').replaceChildren(icon('plus', { size: 26, strokeWidth: 2.5 }));
  $('demo-bar').hidden = state.backend.mode !== 'demo';
  if (OFFLINE_PREVIEW) $('demo-bar').querySelector('span').append(' · preview: no map or OpenStreetMap data');
  $('account-btn').addEventListener('click', () => (state.user ? openAccountDialog() : openAuthDialog('signin')));
  $('about-btn').addEventListener('click', openAboutDialog);
  $('locate-btn').addEventListener('click', () => locateMe());
  $('add-btn').addEventListener('click', () => requireSignIn(openAddPlaceDialog));
  $('nearby-btn').addEventListener('click', openNearby);
  window.addEventListener('hashchange', followShareLink);
  window.addEventListener('offline', () => refresh());
  window.addEventListener('online', () => {
    refresh();
    reloadSelected();
  });

  // Lets the app open with no signal. Only in the published build (not dev, tests or previews).
  if (import.meta.env.PROD && !OFFLINE_PREVIEW && 'serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && state.selected && !$('dialog').open) closeSheet();
  });

  renderAccountButton();
  renderFilters();

  // Opened from a shared link: start at that bathroom instead of the user's location.
  const shared = parseShareHash(location.hash);
  if (shared) {
    state.pendingShare = shared;
    view.map.setView([shared.lat, shared.lon], 17);
  }
  refresh();
  if (shared) return;

  // Only ask for location on load if permission was already granted (no surprise prompt).
  try {
    const perm = await navigator.permissions?.query({ name: 'geolocation' });
    if (perm?.state === 'granted') locateMe({ quiet: true });
  } catch {
    /* permissions API not available */
  }
}

start().catch((err) => {
  console.error(err);
  setStatus('Something went wrong starting the app. Try reloading.');
});
