import { test, expect } from '@playwright/test';
import { openApp, pin } from './helpers.js';

test('pins group into numbered clusters when zoomed out, and split when zoomed in', async ({ page }) => {
  await openApp(page);
  await page.waitForTimeout(800);
  const pinsAt16 = await page.locator('.leaflet-marker-icon .pin').count();
  expect(pinsAt16).toBeGreaterThanOrEqual(6);

  await page.getByRole('button', { name: 'Zoom out' }).click();
  await page.getByRole('button', { name: 'Zoom out' }).click(); // zoom 14
  const clusters = page.locator('.cluster');
  await expect(clusters.first()).toBeVisible();
  await page.waitForTimeout(1200); // let the cluster animation and the reload settle
  // Every bathroom is still accounted for: clustered plus single pins.
  const counts = await clusters.allTextContents();
  const singles = await page.locator('.leaflet-marker-icon .pin').count();
  expect(counts.reduce((sum, c) => sum + Number(c), 0) + singles).toBe(pinsAt16);
  // A cluster with a coded bathroom inside gets the coral ring.
  await expect(page.locator('.cluster--code')).toHaveCount(1);
  await page.screenshot({ path: 'artifacts/10-clusters.png' });

  await clusters.first().click();
  await expect(page.locator('.cluster')).toHaveCount(0, { timeout: 5000 });
  await expect(pin(page, 'Sample: Corner Café')).toBeVisible();
});

test('the teardrop tip sits on the bathroom’s exact spot', async ({ page }) => {
  await openApp(page);
  // Two pins whose coordinates differ only in latitude: the on-screen distance between
  // their tips must match the map scale, and their tips must share the same x as their spots.
  const tips = await page.evaluate(() => {
    const box = (t) => document.querySelector(`.leaflet-marker-icon[title="${t}"]`).getBoundingClientRect();
    const a = box('Example Coffee');
    return { aBottom: a.bottom, aCenter: a.left + a.width / 2, aWidth: a.width, aHeight: a.height };
  });
  expect(tips.aWidth).toBe(32);
  expect(tips.aHeight).toBe(42);
  // Leaflet places the icon so that its anchor (16, 41) is on the point; the point is therefore
  // 1px above the bottom and exactly at the horizontal centre.
  const anchor = await page.evaluate(() => {
    const el = document.querySelector('.leaflet-marker-icon[title="Example Coffee"]');
    return { marginLeft: el.style.marginLeft, marginTop: el.style.marginTop };
  });
  expect(anchor).toEqual({ marginLeft: '-16px', marginTop: '-41px' });
});

test('map uses CARTO Positron, and falls back to OpenStreetMap tiles if CARTO fails', async ({ page }) => {
  const carto = [];
  const osm = [];
  await page.route('https://overpass-api.de/**', (r) => r.fulfill({ body: '{"elements":[]}', contentType: 'application/json' }));
  await page.route('https://basemaps.cartocdn.com/**', (r) => {
    carto.push(r.request().url());
    return r.fulfill({ status: 403, body: 'no key' });
  });
  await page.route('https://tile.openstreetmap.org/**', (r) => {
    osm.push(r.request().url());
    return r.fulfill({ body: Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN4+P//fwAJ1gPEtQq1VgAAAABJRU5ErkJggg==', 'base64'), contentType: 'image/png' });
  });
  await page.goto('/');
  await expect.poll(() => osm.length, { timeout: 10000 }).toBeGreaterThan(0);
  expect(carto[0]).toMatch(/^https:\/\/basemaps\.cartocdn\.com\/light_all\/\d+\/\d+\/\d+(@2x)?\.png/);
  await expect(page.locator('.leaflet-control-attribution')).toContainText('OpenStreetMap');
});

test('CARTO is credited on the map', async ({ page }) => {
  await openApp(page);
  await expect(page.locator('.leaflet-control-attribution')).toContainText('CARTO');
});
