import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const fixture = readFileSync(join(import.meta.dirname, '..', 'fixtures', 'overpass.json'), 'utf8');
// Small light-grey PNG used for every map tile.
const TILE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAEUlEQVR4nGN48ewhVsQwtCQAHXWrwWQqKkUAAAAASUVORK5CYII=', 'base64');

// Near the fixture café "Example Coffee" (node/3003) and the sample places.
export const AT_CAFE = { latitude: 42.3741, longitude: -71.1201, accuracy: 15 };
export const FAR_AWAY = { latitude: 42.39, longitude: -71.1201, accuracy: 15 };

/** Mock OpenStreetMap (tiles + Overpass) so tests never hit the network. */
export async function mockOsm(page) {
  await page.route('https://tile.openstreetmap.org/**', (route) => route.fulfill({ body: TILE, contentType: 'image/png' }));
  await page.route('https://basemaps.cartocdn.com/**', (route) => route.fulfill({ body: TILE, contentType: 'image/png' }));
  await page.route('https://overpass-api.de/**', (route) => route.fulfill({ body: fixture, contentType: 'application/json' }));
}

export async function openApp(page, { pretend = true } = {}) {
  await mockOsm(page);
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.locator('.pin').first().waitFor();
  if (!pretend) await page.getByLabel("Pretend I'm on site").uncheck();
}

export const pin = (page, name) => page.locator(`.leaflet-marker-icon[title="${name}"]`);

export async function signUp(page, name = 'Kenneth') {
  const dialog = page.locator('dialog[open]');
  await dialog.getByRole('button', { name: 'New here? Create an account' }).click();
  await dialog.getByLabel('Display name').fill(name);
  await dialog.getByLabel('Email').fill(`${name.toLowerCase()}@test.dev`);
  await dialog.getByLabel('Password').fill('correct-horse');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await dialog.waitFor({ state: 'hidden' });
}
