import { presenceRules } from '../config.js';
import { formatDistance } from './geo.js';

/** An error with a machine code (matching the SQL `raise exception` names) and a friendly message. */
export class AppError extends Error {
  constructor(code, detail = null) {
    super(friendlyMessage(code, detail));
    this.name = 'AppError';
    this.code = code;
    this.detail = detail;
  }
}

export function friendlyMessage(code, detail) {
  switch (code) {
    case 'not_signed_in':
      return 'Sign in first.';
    case 'no_location':
      return "We couldn't get your location. Allow location access and try again.";
    case 'location_denied':
      return 'Location access is blocked. Allow it in your browser settings to post or verify codes.';
    case 'poor_accuracy':
      return `Your location is too rough${detail ? ` (±${detail} m)` : ''}. Step outside or wait a moment, then try again — we need ±${presenceRules.maxAccuracy} m or better.`;
    case 'too_far':
      return `You need to be at the bathroom to do this (within ${formatDistance(presenceRules.radius)})${detail ? ` — you're about ${formatDistance(Number(detail))} away` : ''}.`;
    case 'place_unavailable':
      return 'Codes for this place have been removed at the owner’s request.';
    case 'invalid_code':
      return 'That code looks empty or too long.';
    case 'invalid_name':
      return 'Give the place a name.';
    case 'duplicate_code':
      return 'That code is already listed here — confirm it instead.';
    case 'same_code':
      return "That's the same as the current code.";
    case 'already_replaced':
      return 'Someone already reported a new code. Refresh to see it.';
    case 'code_not_found':
      return "That code doesn't exist anymore. Refresh and try again.";
    case 'own_code':
      return "You can't verify a code you posted — someone else has to.";
    case 'rate_limited':
      return "You've hit today's limit. Try again tomorrow.";
    case 'invalid_vote':
      return 'Something went wrong with that vote.';
    case 'email_not_confirmed':
      return 'Confirm your email first — check your inbox for the link.';
    case 'invalid_credentials':
      return 'Wrong email or password.';
    case 'email_rate_limited':
      return 'Too many emails were sent just now. Wait a minute and try again.';
    case 'network':
      return "Couldn't reach the server. Check your connection.";
    default:
      return typeof detail === 'string' && detail ? detail : 'Something went wrong. Please try again.';
  }
}

const KNOWN = new Set([
  'not_signed_in', 'no_location', 'poor_accuracy', 'too_far', 'place_unavailable', 'invalid_code',
  'invalid_name', 'duplicate_code', 'same_code', 'already_replaced', 'code_not_found', 'own_code',
  'rate_limited', 'invalid_vote',
]);

/** Convert a Supabase/PostgREST error into an AppError. */
export function fromSupabaseError(error) {
  if (!error) return null;
  const msg = String(error.message || '');
  if (KNOWN.has(msg)) return new AppError(msg, error.details || null);
  if (/email not confirmed/i.test(msg)) return new AppError('email_not_confirmed');
  if (/rate limit|only request this after/i.test(msg)) return new AppError('email_rate_limited');
  if (/invalid login credentials/i.test(msg)) return new AppError('invalid_credentials');
  if (/failed to fetch|network/i.test(msg)) return new AppError('network');
  if (/permission denied|row-level security|JWT/i.test(msg)) return new AppError('not_signed_in');
  return new AppError('unknown', msg);
}
