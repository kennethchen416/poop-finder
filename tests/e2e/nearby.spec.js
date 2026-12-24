import { test, expect } from '@playwright/test';
import { openApp, pin, AT_CAFE } from './helpers.js';

test.use({ geolocation: AT_CAFE, permissions: ['geolocation'] });

test.beforeEach(async ({ page }) => {
  // Tuesday noon, so opening hours are deterministic.
  await page.clock.setFixedTime(new Date(2026, 11, 22, 12, 0));
});

test('nearby list sorts bathrooms by distance from you', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Nearby bathrooms list' }).click();
  const sheet = page.locator('#sheet');
  await expect(sheet.getByRole('heading', { name: 'Nearby bathrooms' })).toBeVisible();
  await expect(sheet).toContainText('Closest to you');
  const names = sheet.locator('.nearby-name');
  await expect(names.first()).toHaveText('Example Coffee');
  const texts = await names.allTextContents();
  expect(texts).toContain('Sample: Corner Café');
  expect(texts).not.toContain('Staff only');
  // Distances never go down the list.
  const metres = (await sheet.locator('.nearby-meta > span:first-child').allTextContents())
    .map((t) => (t.includes('km') ? parseFloat(t) * 1000 : parseFloat(t)));
  expect(metres).toEqual([...metres].sort((a, b) => a - b));
  await expect(sheet.locator('.nearby-row', { hasText: 'Cambridge Common restroom' })).toContainText('Open until 22:00');
  await page.screenshot({ path: 'artifacts/06-nearby.png' });

  // Open one, then go back to the list.
  await sheet.locator('.nearby-row', { hasText: 'Sample: Corner Café' }).click();
  await expect(sheet.getByRole('heading', { name: 'Sample: Corner Café' })).toBeVisible();
  await sheet.getByRole('button', { name: '‹ Nearby list' }).click();
  await expect(sheet.getByRole('heading', { name: 'Nearby bathrooms' })).toBeVisible();

  // Filters apply to the list too.
  await page.getByRole('button', { name: 'Has code' }).click();
  await expect(sheet.locator('.nearby-row')).toHaveCount(2);
  await expect(sheet).toContainText('Has code');

  await sheet.getByRole('button', { name: 'Close list' }).click();
  await expect(sheet).toBeHidden();
});

test('place details show whether it is open now', async ({ page }) => {
  await openApp(page);
  await pin(page, 'Cambridge Common restroom').click();
  await expect(page.locator('#sheet .chip--open')).toHaveText('Open until 22:00');
  await expect(page.locator('#sheet')).not.toContainText('‹ Nearby list');
});

test('without location the list uses the map centre', async ({ page, context }) => {
  await context.clearPermissions();
  await openApp(page);
  await page.getByRole('button', { name: 'Nearby bathrooms list' }).click();
  await expect(page.locator('#sheet')).toContainText('Closest to the middle of the map');
  await expect(page.locator('#sheet .nearby-row').first()).toBeVisible();
});
