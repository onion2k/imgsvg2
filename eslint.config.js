// Lint for mistakes, not style: Prettier has the look of the code. The type-aware
// rules are the point, since they catch what the compiler lets through.
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist', 'node_modules', 'test-results'] },
  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: { parserOptions: { project: './tsconfig.json', tsconfigRootDir: import.meta.dirname } },
    rules: { eqeqeq: ['error', 'always'], '@typescript-eslint/switch-exhaustiveness-check': 'error' },
  },
  {
    // The core is the thing without its picture: it must run headless, so it never reaches for the page.
    files: ['src/core/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['**/page/**', '**/draw/**'] }],
      'no-restricted-globals': ['error', 'document', 'window', 'location'],
      'no-restricted-properties': ['error', { object: 'Math', property: 'random', message: 'Use core/random.ts.' }],
    },
  },
  {
    // The renderers run in a worker, where there is no page to reach for.
    files: ['src/draw/**'],
    rules: {
      'no-restricted-imports': ['error', { patterns: ['**/page/**'] }],
      'no-restricted-globals': ['error', 'document', 'window', 'location'],
    },
  },
  { files: ['**/*.js'], ...tseslint.configs.disableTypeChecked },
);
