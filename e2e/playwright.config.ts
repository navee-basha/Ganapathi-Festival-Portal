import { defineConfig } from '@playwright/test';
// The tour starts by itself whenever the site is opened. Only its own test wants that.
export const toured = { cookies: [], origins: [{ origin: 'http://localhost:5174', localStorage: [{ name: 'tour:off', value: '1' }] }] };
export default defineConfig({
  testDir: '.', timeout: 90_000, expect: { timeout: 8_000 }, workers: 3, fullyParallel: true, forbidOnly: !!process.env.CI, outputDir: '../test-results',
  use: { storageState: toured, actionTimeout: 10_000, navigationTimeout: 15_000, baseURL: 'http://localhost:5174', channel: process.env.PW_CHANNEL ?? 'chrome', trace: 'retain-on-failure', screenshot: 'only-on-failure', viewport: { width: 1360, height: 850 }, geolocation: { latitude: 13.9299, longitude: 75.5681 }, permissions: ['geolocation'] },
  // @after tests add applications, so they wait for the tests that count the totals.
  projects: [{ name: 'main', grepInvert: /@after/ }, { name: 'after', grep: /@after/, dependencies: ['main'] }],
  webServer: { command: 'node server.mjs', url: 'http://localhost:5174/api/health', timeout: 90_000, reuseExistingServer: false },
});
