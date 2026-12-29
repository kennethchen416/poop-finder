// Connection check: talks to the real Supabase project exactly like the app does
// (publishable key, no sign-in) and confirms it can read through the Data API.
// Read-only: it changes nothing.
//
//   VITE_SUPABASE_URL=… VITE_SUPABASE_PUBLISHABLE_KEY=… node scripts/check-supabase.mjs
import { createClient } from '@supabase/supabase-js';

const url = process.env.VITE_SUPABASE_URL;
const key = process.env.VITE_SUPABASE_PUBLISHABLE_KEY;
if (!url || !key) {
  console.error('Set VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY.');
  process.exit(1);
}

const supabase = createClient(url, key, { auth: { persistSession: false } });
let failed = false;

async function check(label, run) {
  const { data, error } = await run();
  if (error) {
    failed = true;
    console.log(`✗ ${label}: ${error.message}${error.code ? ` (${error.code})` : ''}`);
  } else {
    console.log(`✓ ${label}: ${Array.isArray(data) ? `${data.length} row(s)` : JSON.stringify(data)}`);
  }
}

// Harvard Square area
await check('places_in_bbox()', () => supabase.rpc('places_in_bbox', { min_lat: 42.36, min_lon: -71.13, max_lat: 42.39, max_lon: -71.1 }));
await check('places table', () => supabase.from('places').select('id, name').limit(3));
await check('reviews with display names', () => supabase.from('reviews').select('id, profiles(display_name)').limit(3));
await check('place_codes()', () => supabase.rpc('place_codes', { p_place_id: '00000000-0000-0000-0000-000000000000' }));
await check('on-site radius (m)', () => supabase.rpc('presence_radius_m'));
await check('required location accuracy (m)', () => supabase.rpc('max_accuracy_m'));

// Things a visitor must NOT be able to do
const { error: writeError } = await supabase.from('codes').insert({ place_id: '00000000-0000-0000-0000-000000000000', code: 'x' });
if (writeError) console.log(`✓ direct code insert is blocked (${writeError.message})`);
else {
  failed = true;
  console.log('✗ direct code insert was allowed — security rules are not in place');
}
const { error: reportsError } = await supabase.from('reports').select('id').limit(1);
if (reportsError) console.log(`✓ reports are private (${reportsError.message})`);
else {
  failed = true;
  console.log('✗ reports are readable by visitors');
}

process.exit(failed ? 1 : 0);
