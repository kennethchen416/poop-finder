import { BACKEND_MODE, SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';
import { createDemoBackend } from './demoBackend.js';

/**
 * Pick the backend: Supabase when keys are configured, otherwise the in-browser demo.
 * Both expose the same methods (see demoBackend.js for the full list).
 */
export async function createBackend() {
  if (BACKEND_MODE === 'supabase') {
    const { createSupabaseBackend } = await import('./supabaseBackend.js');
    return createSupabaseBackend({ url: SUPABASE_URL, anonKey: SUPABASE_ANON_KEY });
  }
  return createDemoBackend();
}
