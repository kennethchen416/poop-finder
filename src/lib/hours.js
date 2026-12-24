// "Open now?" from OpenStreetMap opening_hours values.
//
// Supports the common forms: "24/7", "Mo-Fr 08:00-18:00; Sa 09:00-14:00; Su off",
// several ranges ("08:00-12:00,13:00-17:00"), day lists ("Mo,We,Fr"), wrap-around
// day ranges ("Fr-Mo"), ranges past midnight ("18:00-02:00") and additional rules
// after a comma. Public/school-holiday rules (PH, SH) are skipped. Anything else
// (months, weeks, sunrise, comments…) returns null so the app shows the raw text only.

const DAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
const DAY_RE = '(?:Mo|Tu|We|Th|Fr|Sa|Su)';
const TIME_RE = /^(\d{1,2}):(\d{2})-(\d{1,2}):(\d{2})$/;

function parseDays(spec) {
  const days = new Set();
  for (const part of spec.split(',')) {
    const m = part.trim().match(new RegExp(`^(${DAY_RE})(?:-(${DAY_RE}))?$`));
    if (!m) return null;
    const a = DAYS.indexOf(m[1]);
    const b = m[2] ? DAYS.indexOf(m[2]) : a;
    for (let d = a; ; d = (d + 1) % 7) {
      days.add(d);
      if (d === b) break;
    }
  }
  return days;
}

function parseRanges(spec) {
  const ranges = [];
  for (const part of spec.split(',')) {
    const m = part.trim().match(TIME_RE);
    if (!m) return null;
    const start = Number(m[1]) * 60 + Number(m[2]);
    let end = Number(m[3]) * 60 + Number(m[4]);
    if (start > 1440 || end > 1440 || Number(m[2]) > 59 || Number(m[4]) > 59) return null;
    if (end <= start) end += 1440; // runs past midnight
    ranges.push([start, end]);
  }
  return ranges;
}

/**
 * @param {string|null|undefined} text an opening_hours value
 * @returns {{allDay: boolean, week: Array<Array<[number, number]>>}|null} minutes per weekday (Mo=0), or null if unsupported
 */
export function parseOpeningHours(text) {
  const value = String(text ?? '').trim();
  if (!value) return null;
  if (value === '24/7') return { allDay: true, week: DAYS.map(() => [[0, 1440]]) };

  const week = DAYS.map(() => []);
  let sawRule = false;
  for (const ruleText of value.split(';')) {
    // A comma right after a time and before a weekday starts an *additional* rule.
    const pieces = ruleText.split(new RegExp(`(?<=\\d)\\s*,\\s*(?=${DAY_RE}\\b)`));
    for (let i = 0; i < pieces.length; i++) {
      const rule = pieces[i].trim();
      if (!rule) continue;
      if (/^(PH|SH)\b/.test(rule)) continue; // holiday rules: can't know holidays, skip
      const additional = i > 0;
      const m = rule.match(new RegExp(`^(${DAY_RE}(?:\\s*[-,]\\s*${DAY_RE})*)?\\s*(.*)$`));
      const daySpec = m[1]?.replace(/\s+/g, '');
      const rest = m[2].trim();
      const days = daySpec ? parseDays(daySpec) : new Set([0, 1, 2, 3, 4, 5, 6]);
      if (!days) return null;
      let ranges;
      if (/^(off|closed)$/i.test(rest)) ranges = [];
      else if (rest === '24/7' || rest === '00:00-24:00') ranges = [[0, 1440]];
      else {
        ranges = parseRanges(rest);
        if (!ranges) return null;
      }
      for (const d of days) week[d] = additional ? [...week[d], ...ranges] : [...ranges];
      sawRule = true;
    }
  }
  if (!sawRule) return null;
  return { allDay: week.every((r) => r.some(([s, e]) => s === 0 && e >= 1440)), week };
}

const fmt = (minutes) => {
  const m = ((minutes % 1440) + 1440) % 1440;
  return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
};

/**
 * @param {ReturnType<typeof parseOpeningHours>} schedule
 * @param {Date} date local time at the bathroom (we assume the user is nearby)
 * @returns {{open: boolean, closesAt: string|null, opensAt: string|null}|null}
 */
export function openStatus(schedule, date = new Date()) {
  if (!schedule) return null;
  if (schedule.allDay) return { open: true, closesAt: null, opensAt: null };
  const day = (date.getDay() + 6) % 7;
  const prev = (day + 6) % 7;
  const t = date.getHours() * 60 + date.getMinutes();

  // Spill-over from yesterday's late ranges (e.g. 18:00-02:00).
  for (const [s, e] of schedule.week[prev]) {
    if (e > 1440 && t < e - 1440) return { open: true, closesAt: fmt(e), opensAt: null };
  }
  for (const [s, e] of schedule.week[day]) {
    if (t >= s && t < e) return { open: true, closesAt: e >= 1440 && e - 1440 === 0 ? '24:00' : fmt(e), opensAt: null };
  }
  const later = schedule.week[day].map(([s]) => s).filter((s) => s > t).sort((a, b) => a - b)[0];
  return { open: false, closesAt: null, opensAt: later != null ? fmt(later) : null };
}

/** Short label for the UI, or null when the hours are missing or not understood. */
export function openLabel(openingHours, date = new Date()) {
  const status = openStatus(parseOpeningHours(openingHours), date);
  if (!status) return null;
  if (status.open) {
    if (!status.closesAt) return { open: true, text: 'Open 24 hours' };
    return { open: true, text: status.closesAt === '24:00' ? 'Open until midnight' : `Open until ${status.closesAt}` };
  }
  return { open: false, text: status.opensAt ? `Closed · opens ${status.opensAt}` : 'Closed now' };
}
