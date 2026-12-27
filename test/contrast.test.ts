import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync('src/page/style.css', 'utf8');
const tokens = (block: string) =>
  Object.fromEntries([...block.matchAll(/--([\w-]+): (#[0-9a-f]{6});/g)].map(([, name, value]) => [name!, value!]));
const light = tokens(/:root \{[^}]*\}/.exec(css)![0]);
const dark = tokens(/prefers-color-scheme: dark\) \{\s*:root \{[^}]*\}/.exec(css)![0]);

function luminance(colour: string): number {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const part = parseInt(colour.slice(i, i + 2), 16) / 255;
    return part <= 0.04045 ? part / 12.92 : ((part + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
}

function contrast(a: string, b: string): number {
  const [low, high] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (high! + 0.05) / (low! + 0.05);
}

const TEXT = [
  ['ink', 'panel'],
  ['ink', 'field'],
  ['ink', 'line'],
  ['soft', 'panel'],
  ['soft', 'field'],
  ['on-ink', 'ink'],
];
/** Edges of controls, icons, and the focus ring on whatever it is drawn over. */
const SHAPES = [
  ['edge', 'panel'],
  ['edge', 'field'],
  ['glyph', 'panel'],
  ['glyph', 'line'],
  ['ink', 'canvas'],
];

describe.each([
  ['light', light],
  ['dark', dark],
])('%s theme', (_, theme) => {
  it.each(TEXT)('%s on %s can be read (7 to 1)', (a, b) => {
    expect(contrast(theme[a]!, theme[b]!)).toBeGreaterThanOrEqual(7);
  });
  it.each(SHAPES)('%s on %s can be seen (3 to 1)', (a, b) => {
    expect(contrast(theme[a]!, theme[b]!)).toBeGreaterThanOrEqual(3);
  });
});

it('gives every colour in both themes', () => {
  expect(Object.keys(dark).sort()).toEqual(Object.keys(light).sort());
});
