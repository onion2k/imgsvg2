import { defineConfig } from 'vitest/config';

export default defineConfig({
  // Relative, so that the built site works from any folder it is served from.
  base: './',
  test: { include: ['test/**/*.test.ts'] },
});
