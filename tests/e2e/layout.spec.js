import { test, expect } from '@playwright/test';
import { openApp, pin } from './helpers.js';

// Runs on both phone and desktop projects: no horizontal overflow, sheet fits, about dialog opens.
test('layout fits the screen', async ({ page }, info) => {
  await openApp(page);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  await pin(page, 'Sample: Bookshop').click();
  const sheet = page.locator('#sheet');
  await expect(sheet).toBeVisible();
  const box = await sheet.boundingBox();
  const vp = page.viewportSize();
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(vp.width + 1);
  // The panel never covers the toolbars (demo bar, filters).
  const filters = await page.locator('#filters').boundingBox();
  expect(box.y).toBeGreaterThanOrEqual(filters.y + filters.height);
  await page.screenshot({ path: `artifacts/layout-${info.project.name}-sheet.png` });

  await page.getByRole('button', { name: 'About and rules' }).click();
  await expect(page.locator('dialog[open]')).toContainText('within 150 m');
  await page.screenshot({ path: `artifacts/layout-${info.project.name}-about.png` });
});
