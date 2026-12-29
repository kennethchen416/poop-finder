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
