// The published app opens with no signal (service worker) and still shows bathrooms
// loaded earlier, including OpenStreetMap ones, from the copy saved on the device.
import { test, expect } from '@playwright/test';
import { pin } from './helpers.js';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

test.use({ serviceWorkers: 'allow' });

const fixture = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'overpass.json'), 'utf8');
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN4+P//fwAJ1gPEtQq1VgAAAABJRU5ErkJggg==', 'base64');

test('opens offline and shows saved bathrooms', async ({ page, context }) => {
  // context.route also covers requests that pass through the service worker.
  await context.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ body: TILE, contentType: 'image/png' }));
  await context.route('https://basemaps.cartocdn.com/**', (r) => r.fulfill({ body: TILE, contentType: 'image/png' }));
  await context.route('https://overpass-api.de/**', (r) => r.fulfill({ body: fixture, contentType: 'application/json' }));

  await page.goto('/');
  await pin(page, 'Example Coffee').waitFor();
  // Wait until the service worker has saved the app.
  await page.evaluate(() => navigator.serviceWorker.ready);
  await expect
    .poll(async () => page.evaluate(async () => (await caches.keys()).length), { timeout: 15000 })
    .toBeGreaterThanOrEqual(2);
  await page.waitForTimeout(1500);

  await context.setOffline(true);
  await page.reload();
  await expect(page.locator('.brand')).toContainText('Poop Finder');
  // OpenStreetMap can't be reached, but the bathrooms from last time are still there.
  await expect(pin(page, 'Example Coffee')).toBeVisible();
  await expect(page.locator('#status')).toContainText("You're offline");
  await page.screenshot({ path: 'artifacts/09-offline-shell.png' });
  await context.setOffline(false);
});
