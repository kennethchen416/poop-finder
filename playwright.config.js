import { defineConfig, devices } from '@playwright/test';

// End-to-end tests run the built app in demo mode with OpenStreetMap requests mocked.
// First time: `npx playwright install chromium` (or set CHROME_PATH to an installed Chrome).
const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};

export default defineConfig({
  testDir: 'tests/e2e',
  timeout: 30000,
  fullyParallel: false,
  workers: 1,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:4173',
    launchOptions,
    trace: 'retain-on-failure',
    // Most tests mock the network per page; the offline test turns service workers back on.
    serviceWorkers: 'block',
  },
  webServer: [
    {
      // Demo mode: no Supabase keys.
      command: 'npm run build && npx vite preview --port 4173 --strictPort',
      url: 'http://localhost:4173',
      reuseExistingServer: true,
      timeout: 60000,
      env: { VITE_SUPABASE_URL: '', VITE_SUPABASE_PUBLISHABLE_KEY: '', VITE_SUPABASE_ANON_KEY: '', VITE_CARTO_KEY: '' },
    },
    {
      // "Live" mode against a fake Supabase address, with a test CARTO key; tests/e2e/live.spec.js mocks both.
      command: 'npx vite build --outDir dist-live --emptyOutDir && node scripts/serve-static.mjs dist-live 4174',
      url: 'http://localhost:4174',
      reuseExistingServer: true,
      timeout: 60000,
      env: { VITE_SUPABASE_URL: 'https://live-test.supabase.co', VITE_SUPABASE_PUBLISHABLE_KEY: 'sb_publishable_test', VITE_CARTO_KEY: 'test-carto-key' },
    },
  ],
  projects: [
    { name: 'phone', use: { ...devices['Pixel 7'], browserName: 'chromium' }, testIgnore: /live\.spec\.js/ },
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 }, browserName: 'chromium' }, testMatch: /layout\.spec\.js/ },
    { name: 'live', use: { ...devices['Pixel 7'], browserName: 'chromium', baseURL: 'http://localhost:4174' }, testMatch: /live\.spec\.js/ },
  ],
});
