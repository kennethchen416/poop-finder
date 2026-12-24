// Input checks shared by the forms and the demo backend. The database enforces the same limits.

// eslint-disable-next-line no-control-regex
const CONTROL = /[\u0000-\u001f\u007f]/g;

export const LIMITS = {
  code: 32,
  note: 120,
  comment: 500,
  placeName: 120,
  displayName: 40,
  reportDetails: 1000,
  passwordMin: 8,
};

export function cleanText(value) {
  return String(value ?? '').replace(CONTROL, '').trim();
}

const ok = (value) => ({ ok: true, value });
const fail = (error) => ({ ok: false, error });

export function validateCode(raw) {
  const value = cleanText(raw);
  if (!value) return fail('Enter the code.');
  if (value.length > LIMITS.code) return fail(`Codes can be at most ${LIMITS.code} characters.`);
  return ok(value);
}

export function validateNote(raw) {
  const value = cleanText(raw);
  if (value.length > LIMITS.note) return fail(`Notes can be at most ${LIMITS.note} characters.`);
  return ok(value || null);
}

export function validateRating(raw, label) {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > 5) return fail(`Choose a ${label} rating from 1 to 5.`);
  return ok(n);
}

export function validateReview({ cleanliness, overall, comment }) {
  const c = validateRating(cleanliness, 'cleanliness');
  if (!c.ok) return c;
  const o = validateRating(overall, 'overall');
  if (!o.ok) return o;
  const text = cleanText(comment);
  if (text.length > LIMITS.comment) return fail(`Comments can be at most ${LIMITS.comment} characters.`);
  return ok({ cleanliness: c.value, overall: o.value, comment: text || null });
}

export function validatePlaceName(raw) {
  const value = cleanText(raw);
  if (!value) return fail('Give the place a name, e.g. "Science Center, 1st floor".');
  if (value.length > LIMITS.placeName) return fail(`Names can be at most ${LIMITS.placeName} characters.`);
  return ok(value);
}

export function validateDisplayName(raw) {
  const value = cleanText(raw);
  if (!value) return fail('Choose a display name.');
  if (value.length > LIMITS.displayName) return fail(`Display names can be at most ${LIMITS.displayName} characters.`);
  if (value.includes('@')) return fail("Display names can't contain @ (so emails don't end up public).");
  return ok(value);
}

export function validateEmail(raw) {
  const value = cleanText(raw).toLowerCase();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value)) return fail('Enter a valid email address.');
  return ok(value);
}

export function validatePassword(raw) {
  const value = String(raw ?? '');
  if (value.length < LIMITS.passwordMin) return fail(`Passwords need at least ${LIMITS.passwordMin} characters.`);
  return ok(value);
}

export const REPORT_KINDS = {
  wrong_info: 'Wrong or outdated information',
  inappropriate: 'Inappropriate content',
  removal_request: "I'm the business — please remove our codes",
  other: 'Something else',
};

export function validateReport({ kind, details, contactEmail }) {
  if (!Object.hasOwn(REPORT_KINDS, kind)) return fail('Choose what kind of problem this is.');
  const text = cleanText(details);
  if (!text) return fail('Tell us what is wrong.');
  if (text.length > LIMITS.reportDetails) return fail(`Please keep it under ${LIMITS.reportDetails} characters.`);
  let email = null;
  if (cleanText(contactEmail)) {
    const e = validateEmail(contactEmail);
    if (!e.ok) return e;
    email = e.value;
  }
  return ok({ kind, details: text, contactEmail: email });
}
