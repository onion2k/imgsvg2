import { readFileSync } from 'node:fs';
import { defineConfig } from 'vitest/config';

/** The headers Netlify sends with every page, so that the built site is previewed and tested under them. */
function liveHeaders(): Record<string, string> {
  const section = readFileSync('netlify.toml', 'utf8')
    .split('[[headers]]')
    .find((part) => part.includes('for = "/*"'));
  return Object.fromEntries(
    [...(section ?? '').matchAll(/^ +([A-Z][\w-]+) = "(.*)"$/gm)].map(([, name, value]) => [name!, value!]),
  );
}

export default defineConfig({
  // Relative, so that the built site works from any folder it is served from.
  base: './',
  build: { rollupOptions: { input: ['index.html', '404.html'] } },
  preview: { headers: liveHeaders() },
  test: { include: ['test/**/*.test.ts'] },
});
