import { CODE_STALE_DAYS } from '../config.js';

const DAY_MS = 24 * 60 * 60 * 1000;

export const CODE_STATUS = {
  verified: { label: 'Verified on site', tone: 'good' },
  unverified: { label: 'Not verified yet', tone: 'neutral' },
  disputed: { label: 'Reported not working', tone: 'bad' },
  stale: { label: 'May be outdated', tone: 'warn' },
  changed: { label: 'Changed', tone: 'muted' },
};

const toTime = (v) => (v == null ? null : new Date(v).getTime());

/**
 * Status of a door code from its on-site checks (see place_codes() in the SQL).
 * The most recent on-site check wins: if the last check said "didn't work", it's disputed.
 * @param {{confirms:number, fails:number, last_confirmed_at?:string|Date|null, last_failed_at?:string|Date|null,
 *          created_at:string|Date, replaced_by?:string|null}} code
 * @returns {'verified'|'unverified'|'disputed'|'stale'|'changed'}
 */
export function codeStatus(code, now = Date.now(), staleDays = CODE_STALE_DAYS) {
  if (code.replaced_by) return 'changed';
  const lastOk = toTime(code.last_confirmed_at);
  const lastFail = toTime(code.last_failed_at);
  const created = toTime(code.created_at);
  const staleBefore = now - staleDays * DAY_MS;

  if (lastFail != null && (lastOk == null || lastFail > lastOk)) return 'disputed';
  if (lastOk == null) return created != null && created < staleBefore ? 'stale' : 'unverified';
  return lastOk < staleBefore ? 'stale' : 'verified';
}

const RANK = { verified: 0, unverified: 1, stale: 2, disputed: 3, changed: 4 };

/** Current codes first (best status, newest), replaced codes last as history. */
export function sortCodes(codes, now = Date.now()) {
  return codes
    .map((c) => ({ ...c, status: codeStatus(c, now) }))
    .sort((a, b) => RANK[a.status] - RANK[b.status] || toTime(b.created_at) - toTime(a.created_at));
}

/** "just now", "5 min ago", "3 days ago", "2 months ago". */
export function timeAgo(value, now = Date.now()) {
  const t = toTime(value);
  if (t == null) return '';
  const s = Math.max(0, Math.round((now - t) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} hr ago`;
  const d = Math.round(h / 24);
  if (d < 30) return d === 1 ? 'yesterday' : `${d} days ago`;
  const mo = Math.round(d / 30);
  if (mo < 12) return mo === 1 ? '1 month ago' : `${mo} months ago`;
  const y = Math.round(d / 365);
  return y === 1 ? '1 year ago' : `${y} years ago`;
}

/** One-line description of a code's on-site checks. */
export function describeChecks(code, now = Date.now()) {
  const parts = [];
  if (code.confirms > 0) {
    parts.push(`${code.confirms} confirmed`);
    if (code.last_confirmed_at) parts.push(`last ${timeAgo(code.last_confirmed_at, now)}`);
  }
  if (code.fails > 0) parts.push(`${code.fails} said it didn't work`);
  if (parts.length === 0) parts.push(`Posted ${timeAgo(code.created_at, now)}`);
  return parts.join(' · ');
}
