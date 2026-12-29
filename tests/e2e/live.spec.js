// The app built with Supabase keys, against a mocked Supabase API. Catches problems that
// only show in live mode (the demo bar once showed on the live site) and checks offline reading.
import { test, expect } from '@playwright/test';
import { mockOsm, pin, AT_CAFE } from './helpers.js';

test.use({ geolocation: AT_CAFE, permissions: ['geolocation'] });

const PLACE_ROW = {
  id: 'p1', osm_ref: 'node/3003', name: 'Example Coffee', lat: 42.3741, lon: -71.1201, access: 'customers',
  code_count: 1, review_count: 1, avg_cleanliness: '4.0', avg_overall: '5.0',
};
const CODE_ROW = {
  id: 'c1', code: '2580#', note: 'Side door', created_at: new Date(Date.now() - 3600e3).toISOString(),
  replaces_code_id: null, replaced_by: null, confirms: 1, fails: 0,
  last_confirmed_at: new Date(Date.now() - 1800e3).toISOString(), last_failed_at: null, is_mine: false, my_vote: null,
};
const REVIEW_ROW = {
  id: 'r1', user_id: 'u2', cleanliness: 4, overall: 5, comment: 'Clean', created_at: CODE_ROW.created_at,
  updated_at: CODE_ROW.created_at, profiles: { display_name: 'Mia' },
};

/** Mock the parts of the Supabase API the app uses without signing in. */
async function mockSupabase(page, { radius = 150 } = {}) {
  await page.route('https://live-test.supabase.co/**', async (route) => {
    const url = new URL(route.request().url());
    const json = (body) => route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
    if (url.pathname === '/rest/v1/rpc/presence_radius_m') return json(radius);
    if (url.pathname === '/rest/v1/rpc/max_accuracy_m') return json(100);
    if (url.pathname === '/rest/v1/rpc/places_in_bbox') return json([PLACE_ROW]);
    if (url.pathname === '/rest/v1/rpc/place_codes') return json([CODE_ROW]);
    if (url.pathname === '/rest/v1/reviews') return json([REVIEW_ROW]);
    return route.fulfill({ status: 404, contentType: 'application/json', body: '{"message":"not mocked"}' });
  });
}

async function openLive(page, options) {
  await mockOsm(page);
  await mockSupabase(page, options);
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await pin(page, 'Example Coffee').waitFor();
}

test('live mode: no demo bar, and the on-site radius comes from the database', async ({ page }) => {
  await openLive(page, { radius: 1000 });
  await expect(page.locator('#demo-bar')).toBeHidden();
  await page.getByRole('button', { name: 'About and rules' }).click();
  await expect(page.locator('dialog[open]')).toContainText('within 1 km');
});

test('codes and reviews stay readable with no signal', async ({ page, context }) => {
  await openLive(page);
  await pin(page, 'Example Coffee').click();
  const sheet = page.locator('#sheet');
  await expect(sheet.locator('.code-value')).toHaveText('2580#');
  await expect(sheet.locator('.review')).toContainText('Mia');
  await page.getByRole('button', { name: 'Close details' }).click();

  // Lose signal (e.g. walking into a basement), then open the bathroom again.
  // Mocked responses would still answer while "offline", so make Supabase unreachable too.
  await page.unroute('https://live-test.supabase.co/**');
  await page.route('https://live-test.supabase.co/**', (r) => r.abort('internetdisconnected'));
  await context.setOffline(true);
  await page.evaluate(() => window.dispatchEvent(new Event('offline')));
  await expect(page.locator('#status')).toContainText("You're offline");
  await pin(page, 'Example Coffee').click();
  await expect(sheet.locator('.code-value')).toHaveText('2580#');
  await expect(sheet.locator('.offline-note')).toContainText('No connection. Showing what was saved on this phone');
  await expect(sheet.locator('.review')).toContainText('Mia');
  await page.screenshot({ path: 'artifacts/08-offline-live.png' });

  // A bathroom never opened before says so instead of failing silently.
  await page.keyboard.press('Escape');
  await pin(page, 'Cambridge Common restroom').dispatchEvent('click');
  await expect(sheet.getByRole('heading', { name: 'Cambridge Common restroom' })).toBeVisible();
  await expect(sheet).toContainText('No code listed');

  // Back online: fresh data replaces the saved copy.
  await page.unroute('https://live-test.supabase.co/**');
  await mockSupabase(page);
  await context.setOffline(false);
  await page.evaluate(() => window.dispatchEvent(new Event('online')));
  await expect(page.locator('#status')).not.toContainText("You're offline");
  await page.keyboard.press('Escape');
  await pin(page, 'Example Coffee').dispatchEvent('click');
  await expect(sheet.locator('.code-value')).toHaveText('2580#');
  await expect(sheet.locator('.offline-note')).toHaveCount(0);
});

test('with a CARTO key the map uses Positron from CARTO\'s current address, and credits CARTO', async ({ page }) => {
  const carto = [];
  await mockSupabase(page);
  await mockOsm(page);
  await page.route('https://basemaps.cartocdn.com/**', (r) => {
    carto.push(r.request().url());
    return r.fulfill({ body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN4+P//fwAJ1gPEtQq1VgAAAABJRU5ErkJggg==', 'base64'), contentType: 'image/png' });
  });
  await page.goto('/');
  await expect.poll(() => carto.length, { timeout: 10000 }).toBeGreaterThan(0);
  expect(carto[0]).toMatch(/^https:\/\/basemaps\.cartocdn\.com\/rastertiles\/light_all\/\d+\/\d+\/\d+(@2x)?\.png\?key=test-carto-key$/);
  await expect(page.locator('.leaflet-control-attribution')).toContainText('CARTO');
});

test('if CARTO refuses the key, the map switches to OpenStreetMap tiles', async ({ page }) => {
  const osm = [];
  await mockSupabase(page);
  await page.route('https://overpass-api.de/**', (r) => r.fulfill({ body: '{"elements":[]}', contentType: 'application/json' }));
  await page.route('https://basemaps.cartocdn.com/**', (r) => r.fulfill({ status: 403, body: 'refused' }));
  await page.route('https://tile.openstreetmap.org/**', (r) => {
    osm.push(r.request().url());
    return r.fulfill({ body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN4+P//fwAJ1gPEtQq1VgAAAABJRU5ErkJggg==', 'base64'), contentType: 'image/png' });
  });
  await page.goto('/');
  await expect.poll(() => osm.length, { timeout: 10000 }).toBeGreaterThan(0);
  const credit = page.locator('.leaflet-control-attribution');
  await expect(credit).toContainText('OpenStreetMap');
  await expect(credit).not.toContainText('CARTO');
});
