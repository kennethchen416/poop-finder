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

// The selected pin must not end up hidden under the details panel.
test('selected pin stays visible beside the panel', async ({ page }) => {
  await openApp(page);
  // The panel grows after codes and reviews load, and how tall it is while loading depends on
  // fonts (CI's are smaller). Shrink the text so the loading panel is short, like on CI.
  await page.addStyleTag({ content: '#sheet { font-size: 11px; line-height: 1.1; }' });
  for (const name of ['Sample: Corner Café', 'Cambridge Common restroom', 'Public restroom']) {
    // Select without a real tap: after a pan the next pin may sit under the toolbar, which is the point of the test.
    await pin(page, name).dispatchEvent('click');
    await page.waitForTimeout(700); // pan animation
    const marker = await pin(page, name).boundingBox();
    const sheet = await page.locator('#sheet').boundingBox();
    const vp = page.viewportSize();
    if (vp.width < 720) expect(marker.y + marker.height, name).toBeLessThanOrEqual(sheet.y);
    else expect(marker.x + marker.width, name).toBeLessThanOrEqual(sheet.x);
    await page.getByRole('button', { name: 'Close details' }).click();
  }
});

// Elements toggled with the hidden attribute must really disappear, even when their
// class sets a display value. (The demo bar showed on the live site because of this.)
test('hidden attribute always hides', async ({ page }) => {
  await openApp(page);
  for (const id of ['demo-bar', 'status', 'sheet', 'toast']) {
    await page.evaluate((i) => { document.getElementById(i).hidden = true; }, id);
    await expect(page.locator(`#${id}`), id).toBeHidden();
  }
});
