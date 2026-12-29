import { h } from './dom.js';
import { icon } from './icons.js';
import { formatDistance } from '../lib/geo.js';
import { walkingTime, ACCESS_LABELS, FILTERS } from '../lib/places.js';
import { openLabel } from '../lib/hours.js';

/**
 * List of the closest bathrooms, nearest first.
 * @param {HTMLElement} container
 * @param {{rows: Array<{place: object, distance: number}>, fromMe: boolean, filter: string,
 *          loading: boolean, onSelect: (place) => void, onClose: () => void}} state
 */
export function renderNearbySheet(container, { rows, fromMe, filter, loading, onSelect, onClose }) {
  const now = new Date();
  const list = rows.map(({ place, distance }) => {
    const hours = openLabel(place.details?.openingHours, now);
    const s = place.summary ?? {};
    const meta = [
      h('span', null, `${formatDistance(distance)} · ${walkingTime(distance)}`),
      h('span', { class: `chip chip--${place.access}` }, ACCESS_LABELS[place.access] ?? 'Access unknown'),
      s.codeCount ? h('span', { class: 'chip chip--code' }, icon('key', { size: 14 }), 'Code') : null,
      s.avgOverall ? h('span', { class: 'chip' }, `★ ${Number(s.avgOverall).toFixed(1)}`) : null,
      hours ? h('span', { class: `chip ${hours.open ? 'chip--open' : 'chip--closed'}` }, hours.text) : null,
    ];
    return h(
      'li',
      null,
      h('button', { type: 'button', class: 'nearby-row', onClick: () => onSelect(place) },
        h('span', { class: 'nearby-name' }, place.name),
        h('span', { class: 'nearby-meta' }, meta)),
    );
  });

  const parts = [
    h('div', { class: 'sheet-grip', 'aria-hidden': 'true' }),
    h(
      'header',
      { class: 'sheet-head' },
      h('div', null,
        h('h2', { id: 'sheet-title' }, 'Nearby bathrooms'),
        h('p', { class: 'muted small nearby-sub' },
          fromMe ? 'Closest to you' : 'Closest to the middle of the map',
          filter !== 'all' ? ` · ${FILTERS[filter]}` : '')),
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Close list', onClick: onClose }, '✕'),
    ),
    loading && !rows.length ? h('p', { class: 'muted' }, 'Finding bathrooms…') : null,
    !loading && !rows.length ? h('p', { class: 'muted' }, 'No bathrooms found in this area. Move the map, change the filter, or add one with +.') : null,
    rows.length ? h('ul', { class: 'nearby-list' }, list) : null,
    rows.length ? h('p', { class: 'hint' }, 'Distances are straight-line. Only bathrooms in the area shown on the map are listed.') : null,
  ];
  container.replaceChildren(...parts.filter(Boolean));
  container.setAttribute('aria-labelledby', 'sheet-title');
}
