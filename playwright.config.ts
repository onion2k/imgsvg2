import { defineConfig } from '@playwright/test';
import type { Kind } from './src/draw/engine';

/** The built site, headless, in a real browser. See smoke/. Another worktree at the same work needs another port. */
const PORT = Number(process.env.SMOKE_PORT ?? 5247);

/** The browser here has no graphics card, so WebGL is done in software. */
const launchOptions = { args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] };

const PAGE = ['page.spec.ts', 'rebuild.spec.ts', 'shelf.spec.ts', 'clip.spec.ts', 'sequence.spec.ts', 'sound.spec.ts'];

export default defineConfig<{ draw: Kind }>({
  testDir: 'smoke',
  outputDir: 'test-results',
  fullyParallel: true,
  reporter: [['list']],
  use: { baseURL: `http://localhost:${PORT}`, viewport: { width: 1280, height: 800 }, screenshot: 'only-on-failure' },
  // The page is worked through once with each renderer.
  projects: [
    { name: 'webgl', testMatch: PAGE, use: { draw: 'webgl', launchOptions } },
    // Without those flags, which would have the 2D canvas done through software GL as well, and very slowly.
    { name: 'canvas', testMatch: PAGE, use: { draw: 'canvas' } },
    { name: 'draw', testMatch: 'draw.spec.ts' },
  ],
  webServer: {
    command: `npx vite preview --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
  },
});
