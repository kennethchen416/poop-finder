import { test, expect } from '@playwright/test';
import { openApp, pin, signUp, AT_CAFE, FAR_AWAY } from './helpers.js';

test.use({ geolocation: AT_CAFE, permissions: ['geolocation'] });

test('shows OpenStreetMap bathrooms and sample places, without private ones', async ({ page }) => {
  await openApp(page);
  await expect(pin(page, 'Cambridge Common restroom')).toBeVisible();
  await expect(pin(page, 'Example Coffee')).toBeVisible();
  await expect(pin(page, 'Sample: Corner Café')).toBeVisible();
  await expect(pin(page, 'Staff only')).toHaveCount(0);
  await expect(page.locator('#demo-bar')).toBeVisible();
  await page.screenshot({ path: 'artifacts/01-map.png' });
});

test('place sheet shows a verified code and reviews', async ({ page }) => {
  await openApp(page);
  await pin(page, 'Sample: Corner Café').click();
  const sheet = page.locator('#sheet');
  await expect(sheet.getByRole('heading', { name: 'Sample: Corner Café' })).toBeVisible();
  await expect(sheet.locator('.code-value')).toHaveText('4321#');
  await expect(sheet.locator('.pill')).toHaveText('Verified on site');
  await expect(sheet.locator('.rating-summary')).toContainText('1 review');
  await expect(sheet).not.toContainText(/\bnull\b|undefined|NaN/);
  await page.screenshot({ path: 'artifacts/02-sheet.png' });
});

test('verifying needs sign-in, then being on site', async ({ page, context }) => {
  await openApp(page, { pretend: false });
  await pin(page, 'Sample: Corner Café').click();
  await page.getByRole('button', { name: '✓ Works' }).click();
  await expect(page.locator('dialog[open]')).toContainText('Sign in to post codes and reviews');
  await signUp(page);
  await expect(page.locator('#account-btn')).toHaveText('Kenneth');

  // Too far away: refused with a clear message.
  await context.setGeolocation(FAR_AWAY);
  await page.getByRole('button', { name: '✓ Works' }).click();
  await expect(page.locator('#toast')).toContainText('within 150 m');
  await page.screenshot({ path: 'artifacts/03-too-far.png' });

  // Inaccurate fix: refused.
  await context.setGeolocation({ ...AT_CAFE, accuracy: 400 });
  await page.getByRole('button', { name: '✓ Works' }).click();
  await expect(page.locator('#toast')).toContainText('too rough');

  // At the café: accepted.
  await context.setGeolocation({ latitude: 42.3732, longitude: -71.119, accuracy: 15 });
  await page.getByRole('button', { name: '✓ Works' }).click();
  await expect(page.locator('#toast')).toContainText('marked as working');
  await expect(page.getByRole('button', { name: '✓ Works' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('.code-meta').first()).toContainText('2 confirmed');
});

test('reporting a changed code keeps history and starts unverified', async ({ page }) => {
  await openApp(page);
  await pin(page, 'Sample: Corner Café').click();
  await page.getByRole('button', { name: 'Code changed' }).click();
  await signUp(page, 'Mia');
  await page.getByRole('button', { name: 'Code changed' }).click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toContainText('old code (4321#) will be marked as changed');
  await dialog.getByLabel('New code').fill('8642#');

  // The customer-restroom confirmation is required.
  await dialog.getByRole('button', { name: 'Check location & update' }).click();
  await expect(dialog.locator('.form-error')).toContainText('confirm this is a customer or public restroom');
  await dialog.getByText('This is a restroom for customers').click();
  await dialog.getByRole('button', { name: 'Check location & update' }).click();
  await expect(dialog).toBeHidden();

  const sheet = page.locator('#sheet');
  await expect(sheet.locator('.code-list').first().locator('.code-value')).toHaveText('8642#');
  await expect(sheet.locator('.code-list').first().locator('.pill')).toHaveText('Not verified yet');
  await expect(sheet.locator('.history summary')).toHaveText('Previous codes (1)');
  await sheet.locator('.history summary').click();
  await expect(sheet.locator('.history .pill')).toHaveText('Changed');
  // You can't verify your own code.
  await expect(sheet.locator('.code-list').first()).toContainText('someone else needs to verify it');
  await page.screenshot({ path: 'artifacts/04-changed.png' });
});

test('add a code and a review to an OpenStreetMap café', async ({ page }) => {
  await openApp(page);
  await page.locator('#account-btn').click();
  await signUp(page, 'Ada');
  await pin(page, 'Example Coffee').click();
  const sheet = page.locator('#sheet');
  await expect(sheet).toContainText('No code listed yet');
  await expect(sheet).toContainText('Customers only');
  await expect(sheet).toContainText('Not wheelchair accessible');

  await sheet.getByRole('button', { name: '+ Add code' }).click();
  let dialog = page.locator('dialog[open]');
  await dialog.getByLabel('Code', { exact: true }).fill('<b>1984</b>');
  await dialog.getByLabel('Note').fill("Women's room");
  await dialog.getByText('This is a restroom for customers').click();
  await dialog.getByRole('button', { name: 'Check location & post' }).click();
  await expect(dialog).toBeHidden();
  // User text is shown literally, never as HTML.
  await expect(sheet.locator('.code-value')).toHaveText('<b>1984</b>');
  await expect(sheet.locator('.code-card b')).toHaveCount(0);
  await expect(pin(page, 'Example Coffee').locator('.pin--code')).toBeVisible();

  await sheet.getByRole('button', { name: '+ Review' }).click();
  dialog = page.locator('dialog[open]');
  await dialog.locator('label[for="cleanliness-4"]').click();
  await dialog.locator('label[for="overall-5"]').click();
  await dialog.getByLabel('Comment').fill('Clean, has hooks');
  await dialog.getByRole('button', { name: 'Post review' }).click();
  await expect(dialog).toBeHidden();
  await expect(sheet.locator('.rating-summary')).toContainText('4.0');
  await expect(sheet.locator('.rating-summary')).toContainText('5.0');
  await expect(sheet.locator('.review')).toContainText('Ada (you)');

  // Editing replaces the review rather than adding a second one.
  await sheet.getByRole('button', { name: 'Edit your review' }).click();
  dialog = page.locator('dialog[open]');
  await dialog.locator('label[for="overall-3"]').click();
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(sheet.locator('.review')).toHaveCount(1);
  await expect(sheet.locator('.rating-summary')).toContainText('3.0');
  await page.screenshot({ path: 'artifacts/05-review.png' });

  // Data survives a reload, and the open bathroom (kept in the address bar) reopens by itself.
  await page.reload();
  await expect(page.locator('#sheet h2')).toHaveText('Example Coffee');
  await expect(page.locator('#sheet .code-value')).toHaveText('<b>1984</b>');
});

test('review needs both ratings', async ({ page }) => {
  await openApp(page);
  await page.locator('#account-btn').click();
  await signUp(page, 'Ben');
  await pin(page, 'Cambridge Common restroom').click();
  await page.getByRole('button', { name: '+ Review' }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.locator('label[for="cleanliness-2"]').click();
  await dialog.getByRole('button', { name: 'Post review' }).click();
  await expect(dialog.locator('.form-error')).toContainText('overall rating');
});

test('report a problem without an account', async ({ page }) => {
  await openApp(page);
  await pin(page, 'Example Coffee').click();
  await page.getByRole('button', { name: 'Report a problem with this place' }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByLabel('What’s wrong?').selectOption('removal_request');
  await dialog.getByLabel('Details').fill('We are the owners; please remove our code.');
  await dialog.getByLabel('Your email').fill('owner@example.com');
  await dialog.getByRole('button', { name: 'Send report' }).click();
  await expect(page.locator('#toast')).toContainText('Report sent');
});

test('add a bathroom where you are', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Add a bathroom where you are' }).click();
  await signUp(page, 'Zoe');
  await page.getByRole('button', { name: 'Add a bathroom where you are' }).click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByLabel('Name').fill('Science Center, 1st floor');
  await dialog.getByLabel('Who can use it?').selectOption('public');
  await dialog.getByRole('button', { name: 'Use my location & add' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.locator('#sheet h2')).toHaveText('Science Center, 1st floor');
  await expect(page.locator('#sheet')).toContainText('Added by a user');
});

test('filters narrow the pins', async ({ page }) => {
  await openApp(page);
  await page.getByRole('button', { name: 'Has code' }).click();
  await expect(pin(page, 'Sample: Corner Café')).toBeVisible();
  await expect(pin(page, 'Cambridge Common restroom')).toHaveCount(0);
  await page.getByRole('button', { name: 'Accessible' }).click();
  await expect(pin(page, 'Cambridge Common restroom')).toBeVisible();
  await expect(pin(page, 'Sample: Corner Café')).toHaveCount(0);
  await page.getByRole('button', { name: 'All' }).click();
  await expect(pin(page, 'Example Coffee')).toBeVisible();
});

test('shows a friendly message when OpenStreetMap is busy', async ({ page }) => {
  await page.route('https://tile.openstreetmap.org/**', (r) => r.fulfill({ status: 200, body: '' }));
  await page.route('https://overpass-api.de/**', (r) => r.fulfill({ status: 429, body: 'busy' }));
  await page.goto('/');
  await expect(page.locator('#status')).toContainText('OpenStreetMap is busy');
  // Our own places still show.
  await expect(pin(page, 'Sample: Corner Café')).toBeVisible();
});

test('forgot password, resend email and change password (demo)', async ({ page }) => {
  await openApp(page);
  await page.locator('#account-btn').click();
  let dialog = page.locator('dialog[open]');
  await dialog.getByLabel('Email').fill('ken@test.dev');
  await dialog.getByRole('button', { name: 'Forgot password?' }).click();
  await expect(dialog.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
  await expect(dialog.getByLabel('Email')).toHaveValue('ken@test.dev');
  await dialog.getByRole('button', { name: 'Send reset link' }).click();
  await expect(dialog.locator('.form-notice')).toContainText('no email is sent');

  await dialog.getByRole('button', { name: 'Back to sign in' }).click();
  await dialog.getByRole('button', { name: 'Didn’t get the confirmation email?' }).click();
  await dialog.getByLabel('Email').fill('ken@test.dev');
  await dialog.getByRole('button', { name: 'Resend email' }).click();
  await expect(dialog.locator('.form-notice')).toBeVisible();

  await dialog.getByRole('button', { name: 'Back to sign in' }).click();
  await signUp(page, 'Ken');
  await page.locator('#account-btn').click();
  dialog = page.locator('dialog[open]');
  await dialog.getByRole('button', { name: 'Change password' }).click();
  await dialog.getByLabel('New password').fill('new-password-1');
  await dialog.getByLabel('Repeat it').fill('different-one');
  await dialog.getByRole('button', { name: 'Save password' }).click();
  await expect(dialog.locator('.form-error')).toContainText('don’t match');
  await dialog.getByLabel('Repeat it').fill('new-password-1');
  await dialog.getByRole('button', { name: 'Save password' }).click();
  await expect(page.locator('#toast')).toContainText('Password updated');
});

test('share a bathroom and open the shared link', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write']);
  await openApp(page);
  await pin(page, 'Example Coffee').click();
  await page.locator('#sheet').getByRole('button', { name: 'Share' }).click();
  await expect(page.locator('#toast')).toContainText('Link copied');
  const link = await page.evaluate(() => navigator.clipboard.readText());
  expect(link).toMatch(/#b=node%2F3003@42\.37410,-71\.12010$/);
  // The address bar follows the open bathroom, and closing it clears the link.
  expect(page.url()).toBe(link);
  await page.getByRole('button', { name: 'Close details' }).click();
  expect(page.url()).not.toContain('#b=');

  // Someone opening the link lands on that bathroom.
  await page.goto('about:blank');
  await page.goto(link);
  await expect(page.locator('#sheet h2')).toHaveText('Example Coffee');
});

test('a link to a bathroom that no longer exists says so', async ({ page }) => {
  await openApp(page);
  await page.goto('/#b=node%2F999999@42.37410,-71.12010');
  await page.reload();
  await expect(page.locator('#toast')).toContainText("Couldn't find that bathroom");
});

test('change your display name', async ({ page }) => {
  await openApp(page);
  await page.locator('#account-btn').click();
  await signUp(page, 'Kenny');
  await page.locator('#account-btn').click();
  const dialog = page.locator('dialog[open]');
  await dialog.getByLabel('Display name').fill('Kenneth C');
  await dialog.getByRole('button', { name: 'Save name' }).click();
  await expect(page.locator('#account-btn')).toHaveText('Kenneth C');
  await page.locator('#account-btn').click();
  await page.locator('dialog[open]').getByLabel('Display name').fill('me@mail.com');
  await page.locator('dialog[open]').getByRole('button', { name: 'Save name' }).click();
  await expect(page.locator('dialog[open] .form-error')).toContainText("can't contain @");
});
