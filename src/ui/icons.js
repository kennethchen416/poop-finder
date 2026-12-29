// Icons from Lucide (https://lucide.dev, ISC licence). Only the icons imported here
// end up in the app bundle.
import {
  createElement, KeyRound, Toilet, Store, CircleHelp, Accessibility, Baby, List, LocateFixed, Plus, Share2, Navigation,
} from 'lucide';

const ICONS = {
  key: KeyRound,
  toilet: Toilet,
  store: Store,
  unknown: CircleHelp,
  accessible: Accessibility,
  baby: Baby,
  list: List,
  locate: LocateFixed,
  plus: Plus,
  share: Share2,
  directions: Navigation,
};

/** Map pin icon for each kind of bathroom: shape and colour both differ (colour-blind friendly). */
export const PIN_ICON = { code: 'key', public: 'toilet', customers: 'store', unknown: 'unknown' };

/** A decorative SVG icon (hidden from screen readers; the surrounding text or label names it). */
export function icon(name, { size = 18, strokeWidth = 2 } = {}) {
  const el = createElement(ICONS[name]);
  el.setAttribute('width', String(size));
  el.setAttribute('height', String(size));
  el.setAttribute('stroke-width', String(strokeWidth));
  el.setAttribute('aria-hidden', 'true');
  el.setAttribute('focusable', 'false');
  el.classList.add('icon');
  return el;
}

export const iconHtml = (name, options) => icon(name, options).outerHTML;

// Teardrop marker: the tip (32 x 42 box, tip at 16,41) sits on the bathroom's exact spot.
const PIN_PATH = 'M16 1.5C8 1.5 1.5 7.8 1.5 15.6c0 10.4 12.6 23.3 13.5 24.2a1.4 1.4 0 0 0 2 0c.9-.9 13.5-13.8 13.5-24.2C30.5 7.8 24 1.5 16 1.5z';

/** Markup for a map pin of the given kind (static: no user text goes in here). */
export function pinHtml(kind, { selected = false } = {}) {
  return `<span class="pin pin--${kind}${selected ? ' is-selected' : ''}"><svg class="pin-shape" viewBox="0 0 32 42" aria-hidden="true" focusable="false"><path d="${PIN_PATH}"/></svg><span class="pin-icon">${iconHtml(PIN_ICON[kind], { size: 16, strokeWidth: 2.25 })}</span></span>`;
}
