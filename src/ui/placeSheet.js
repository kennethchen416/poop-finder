import { h } from './dom.js';
import { icon } from './icons.js';
import { sortCodes, describeChecks, timeAgo, CODE_STATUS } from '../lib/codes.js';
import { summarizeReviews, stars } from '../lib/reviews.js';
import { ACCESS_LABELS, directionsUrl } from '../lib/places.js';
import { osmUrl } from '../lib/osm.js';
import { presenceRules } from '../config.js';
import { formatDistance } from '../lib/geo.js';
import { openLabel } from '../lib/hours.js';

function detailChips(place) {
  const d = place.details ?? {};
  const chips = [h('span', { class: `chip chip--${place.access}` }, ACCESS_LABELS[place.access] ?? 'Access unknown')];
  const hours = openLabel(d.openingHours);
  if (hours) chips.push(h('span', { class: `chip ${hours.open ? 'chip--open' : 'chip--closed'}` }, hours.text));
  if (d.fee === true) chips.push(h('span', { class: 'chip' }, 'Fee'));
  if (d.fee === false && place.access === 'public') chips.push(h('span', { class: 'chip' }, 'Free'));
  if (d.wheelchair === true) chips.push(h('span', { class: 'chip' }, icon('accessible', { size: 14 }), 'Accessible'));
  if (d.wheelchair === 'limited') chips.push(h('span', { class: 'chip' }, icon('accessible', { size: 14 }), 'Partly accessible'));
  if (d.wheelchair === false) chips.push(h('span', { class: 'chip chip--muted' }, 'Not wheelchair accessible'));
  if (d.changingTable === true) chips.push(h('span', { class: 'chip' }, icon('baby', { size: 14 }), 'Changing table'));
  if (d.unisex) chips.push(h('span', { class: 'chip' }, 'All-gender'));
  if (d.level != null && d.level !== '') chips.push(h('span', { class: 'chip' }, `Level ${d.level}`));
  if (place.kind === 'user') chips.push(h('span', { class: 'chip chip--muted' }, 'Added by a user'));
  return chips;
}

function codeCard(code, { user, onVote, onChangeCode, onReportCode }) {
  const status = CODE_STATUS[code.status];
  const current = code.status !== 'changed';
  const actions = [];
  if (current) {
    if (code.is_mine) {
      actions.push(h('span', { class: 'muted small' }, 'You posted this — someone else needs to verify it.'));
      actions.push(h('button', { type: 'button', class: 'btn btn-small btn-ghost', onClick: () => onChangeCode(code) }, 'Code changed'));
    } else {
      actions.push(
        h('button', { type: 'button', class: `btn btn-small btn-good${code.my_vote === true ? ' is-active' : ''}`, 'aria-pressed': String(code.my_vote === true), onClick: () => onVote(code, true) }, '✓ Works'),
        h('button', { type: 'button', class: `btn btn-small btn-bad${code.my_vote === false ? ' is-active' : ''}`, 'aria-pressed': String(code.my_vote === false), onClick: () => onVote(code, false) }, '✗ Didn’t work'),
        h('button', { type: 'button', class: 'btn btn-small btn-ghost', onClick: () => onChangeCode(code) }, 'Code changed'),
      );
    }
  }
  return h(
    'li',
    { class: `code-card code-card--${code.status}` },
    h(
      'div',
      { class: 'code-top' },
      h('span', { class: 'code-value', 'aria-label': `Code ${code.code.split('').join(' ')}` }, code.code),
      h('span', { class: `pill pill--${status.tone}` }, status.label),
    ),
    code.note ? h('p', { class: 'code-note' }, code.note) : null,
    h('p', { class: 'code-meta' }, describeChecks(code), !user && current ? ' · sign in to verify' : ''),
    actions.length ? h('div', { class: 'code-actions' }, actions) : null,
    current ? h('button', { type: 'button', class: 'link-btn small', onClick: () => onReportCode(code) }, 'Report this code') : null,
  );
}

function reviewItem(review, user) {
  return h(
    'li',
    { class: 'review' },
    h(
      'div',
      { class: 'review-top' },
      h('strong', null, review.display_name, user && review.user_id === user.id ? ' (you)' : ''),
      h('span', { class: 'muted small' }, timeAgo(review.updated_at ?? review.created_at)),
    ),
    h(
      'div',
      { class: 'review-ratings small' },
      h('span', { 'aria-label': `Cleanliness ${review.cleanliness} of 5` }, 'Clean ', h('span', { class: 'stars', 'aria-hidden': 'true' }, stars(review.cleanliness))),
      h('span', { 'aria-label': `Overall ${review.overall} of 5` }, 'Overall ', h('span', { class: 'stars', 'aria-hidden': 'true' }, stars(review.overall))),
    ),
    review.comment ? h('p', { class: 'review-comment' }, review.comment) : null,
  );
}

/**
 * Render the details sheet for one bathroom.
 * @param {HTMLElement} container
 * @param {{place:object, codes:Array|null, reviews:Array|null, loading:boolean, error:string|null, user:object|null,
 *          handlers:object}} state
 */
export function renderPlaceSheet(container, { place, codes, reviews, loading, error, savedAt, user, handlers }) {
  const sorted = sortCodes(codes ?? []);
  const currentCodes = sorted.filter((c) => c.status !== 'changed');
  const oldCodes = sorted.filter((c) => c.status === 'changed');
  const summary = summarizeReviews(reviews ?? []);
  const myReview = user ? (reviews ?? []).find((r) => r.user_id === user.id) : null;
  const d = place.details ?? {};

  const codesSection = h(
    'section',
    { class: 'sheet-section', 'aria-labelledby': 'codes-heading' },
    h('div', { class: 'section-head' }, h('h3', { id: 'codes-heading' }, 'Door code'),
      h('button', { type: 'button', class: 'btn btn-small', onClick: handlers.onAddCode }, '+ Add code')),
    loading
      ? h('p', { class: 'muted' }, 'Loading…')
      : currentCodes.length
        ? h('ul', { class: 'code-list' }, currentCodes.map((c) => codeCard(c, { user, ...handlers })))
        : h('p', { class: 'muted' }, place.access === 'public' ? 'No code listed — this one is marked public.' : 'No code listed yet. If there’s a keypad, add the code when you’re there.'),
    oldCodes.length
      ? h('details', { class: 'history' }, h('summary', null, `Previous codes (${oldCodes.length})`),
          h('ul', { class: 'code-list' }, oldCodes.map((c) => codeCard(c, { user, ...handlers }))))
      : null,
    h('p', { class: 'hint' }, `Posting or checking a code needs you within ${formatDistance(presenceRules.radius)} of this bathroom. Only the distance is saved, not your location.`),
  );

  const reviewsSection = h(
    'section',
    { class: 'sheet-section', 'aria-labelledby': 'reviews-heading' },
    h('div', { class: 'section-head' }, h('h3', { id: 'reviews-heading' }, 'Reviews'),
      h('button', { type: 'button', class: 'btn btn-small', onClick: () => handlers.onReview(myReview) }, myReview ? 'Edit your review' : '+ Review')),
    summary.count
      ? h(
          'div',
          { class: 'rating-summary' },
          h('div', null, h('span', { class: 'rating-num' }, summary.cleanliness.toFixed(1)), h('span', { class: 'stars', 'aria-hidden': 'true' }, stars(summary.cleanliness)), h('span', { class: 'muted small' }, 'Cleanliness')),
          h('div', null, h('span', { class: 'rating-num' }, summary.overall.toFixed(1)), h('span', { class: 'stars', 'aria-hidden': 'true' }, stars(summary.overall)), h('span', { class: 'muted small' }, 'Overall')),
          h('span', { class: 'muted small' }, `${summary.count} review${summary.count === 1 ? '' : 's'}`),
        )
      : loading ? null : h('p', { class: 'muted' }, 'No reviews yet.'),
    summary.count ? h('ul', { class: 'review-list' }, (reviews ?? []).map((r) => reviewItem(r, user))) : null,
  );

  const parts = [
    h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }),
    handlers.onBack ? h('button', { type: 'button', class: 'link-btn small back-btn', onClick: handlers.onBack }, '‹ Nearby list') : null,
    h(
      'header',
      { class: 'sheet-head' },
      h('div', null, h('h2', { id: 'sheet-title' }, place.name), h('div', { class: 'chips' }, detailChips(place))),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close details', onClick: handlers.onClose }, '✕'),
    ),
    d.openingHours ? h('p', { class: 'small' }, h('strong', null, 'Hours: '), d.openingHours) : null,
    d.description ? h('p', { class: 'small' }, d.description) : null,
    h(
      'div',
      { class: 'sheet-links' },
      h('a', { class: 'btn btn-small', href: directionsUrl(place), target: '_blank', rel: 'noopener' }, icon('directions', { size: 16 }), 'Directions'),
      h('button', { type: 'button', class: 'btn btn-small', onClick: handlers.onShare }, icon('share', { size: 16 }), 'Share'),
      place.osmRef ? h('a', { class: 'btn btn-small btn-ghost', href: osmUrl(place.osmRef), target: '_blank', rel: 'noopener' }, 'Edit on OpenStreetMap') : null,
    ),
    error ? h('p', { class: 'form-error' }, error) : null,
    savedAt ? h('p', { class: 'offline-note', role: 'status' }, `No connection. Showing what was saved on this phone ${timeAgo(savedAt)}.`) : null,
    codesSection,
    reviewsSection,
    h('footer', { class: 'sheet-foot' }, h('button', { type: 'button', class: 'link-btn small', onClick: () => handlers.onReportPlace() }, 'Report a problem with this place')),
  ];
  // replaceChildren() would print null as text, so drop empty parts.
  container.replaceChildren(...parts.filter(Boolean));
  container.setAttribute('aria-labelledby', 'sheet-title');
}
