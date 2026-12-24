import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { createSupabaseBackend } from '../../src/data/supabaseBackend.js';
import { createDemoBackend } from '../../src/data/demoBackend.js';
import { AppError, fromSupabaseError } from '../../src/lib/errors.js';

const rejectsWith = (p, code) => expect(p).rejects.toSatisfy((e) => e instanceof AppError && e.code === code);

describe('account recovery (Supabase)', () => {
  let calls;
  let authCallback;
  let client;

  beforeEach(() => {
    globalThis.window = { location: { origin: 'https://kennethchen416.github.io', pathname: '/poop-finder/' } };
    calls = [];
    client = {
      from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: { display_name: 'Ken' }, error: null }) }) }) }),
      rpc: async () => ({ data: null, error: null }),
      auth: {
        getSession: async () => ({ data: { session: null } }),
        onAuthStateChange: (cb) => { authCallback = cb; },
        resetPasswordForEmail: async (email, opts) => { calls.push(['reset', email, opts]); return { data: {}, error: null }; },
        updateUser: async (attrs) => { calls.push(['update', attrs]); return { data: {}, error: null }; },
        resend: async (args) => { calls.push(['resend', args]); return { data: {}, error: null }; },
      },
    };
  });
  afterEach(() => delete globalThis.window);

  it('sends reset and confirmation emails back to this page', async () => {
    const b = createSupabaseBackend({ client });
    await b.requestPasswordReset(' Ken@Example.com ');
    await b.resendConfirmation('ken@example.com');
    expect(calls).toEqual([
      ['reset', 'ken@example.com', { redirectTo: 'https://kennethchen416.github.io/poop-finder/' }],
      ['resend', { type: 'signup', email: 'ken@example.com', options: { emailRedirectTo: 'https://kennethchen416.github.io/poop-finder/' } }],
    ]);
    await rejectsWith(b.requestPasswordReset('not-an-email'), 'validation');
  });

  it('validates and sets a new password', async () => {
    const b = createSupabaseBackend({ client });
    await rejectsWith(b.updatePassword('short'), 'validation');
    await b.updatePassword('a-long-password');
    expect(calls).toEqual([['update', { password: 'a-long-password' }]]);
  });

  it('asks for a new password when the user returns from a reset link', async () => {
    const b = createSupabaseBackend({ client });
    let asked = 0;
    b.onPasswordRecovery(() => asked++);
    authCallback('SIGNED_IN', { user: { id: 'u', email: 'k@x.co' } });
    authCallback('PASSWORD_RECOVERY', { user: { id: 'u', email: 'k@x.co' } });
    await new Promise((r) => setTimeout(r, 10));
    expect(asked).toBe(1);
  });

  it('still asks if the reset link was handled before the app started listening', async () => {
    const b = createSupabaseBackend({ client });
    authCallback('PASSWORD_RECOVERY', { user: { id: 'u', email: 'k@x.co' } });
    await new Promise((r) => setTimeout(r, 10));
    let asked = 0;
    b.onPasswordRecovery(() => asked++);
    await new Promise((r) => setTimeout(r, 10));
    expect(asked).toBe(1);
    // Only once.
    b.onPasswordRecovery(() => asked++);
    await new Promise((r) => setTimeout(r, 10));
    expect(asked).toBe(1);
  });

  it('explains email rate limits', () => {
    expect(fromSupabaseError({ message: 'email rate limit exceeded' }).code).toBe('email_rate_limited');
    expect(fromSupabaseError({ message: 'For security purposes, you can only request this after 42 seconds.' }).message).toMatch(/Wait a minute/);
  });
});

describe('account recovery (demo)', () => {
  const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: (k) => m.delete(k) }; };

  it('validates input and needs sign-in to change a password', async () => {
    const b = createDemoBackend({ storage: memory(), seed: false });
    await b.requestPasswordReset('a@b.co');
    await b.resendConfirmation('a@b.co');
    await rejectsWith(b.requestPasswordReset('nope'), 'validation');
    await rejectsWith(b.updatePassword('long-enough'), 'not_signed_in');
    await b.signUp({ email: 'a@b.co', password: 'password1', displayName: 'A' });
    await rejectsWith(b.updatePassword('short'), 'validation');
    await expect(b.updatePassword('long-enough')).resolves.toBeUndefined();
    expect(typeof b.onPasswordRecovery(() => {})).toBe('function');
  });
});
