import { defineConfig } from '@playwright/test';

/** The built site, headless, in a real browser. See smoke/. */
const PORT = 5247;

export default defineConfig({
  testDir: 'smoke',
  outputDir: 'test-results',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 800 }, screenshot: 'only-on-failure' },
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
