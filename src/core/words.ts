/**
 * Text set as a grid of single letters. The letters stay text, in a font the viewer already has: that way any alphabet
 * works and nothing is fetched, at the price that a computer with other fonts draws them a little differently.
 */
import { tidy } from './outline';

const MONO = `Menlo, Consolas, 'DejaVu Sans Mono', monospace`;
const TYPEWRITER = `'Courier New', Courier, monospace`;

/** Only fonts whose letters are all one width: in any other, a W runs over its neighbours. */
export const FONTS = {
  'mono-bold': { name: 'Mono, bold', family: MONO, weight: 700 },
  mono: { name: 'Mono', family: MONO, weight: 400 },
  'typewriter-bold': { name: 'Typewriter, bold', family: TYPEWRITER, weight: 700 },
  typewriter: { name: 'Typewriter', family: TYPEWRITER, weight: 400 },
} as const;
export type Font = keyof typeof FONTS;

/** Used when the text has no letters in it. */
export const FALLBACK_TEXT = 'IMGSVG';

/** A letter's cell, of area 1, in the proportions of a capital in these fonts. */
export const LETTER = { width: Math.sqrt(0.8), height: 1 / Math.sqrt(0.8) };

const ADVANCE = 0.602;
const CAPITAL = 0.73;

/**
 * The letters to set, as capitals, which fill their cells evenly where small letters leave holes and hang into the next
 * row. Spaces are dropped for the same reason. A letter is what a reader would call one, accents and all.
 */
export function lettersOf(text: string): string[] {
  const split = (from: string) =>
    [...new Intl.Segmenter().segment(from.toUpperCase())]
      .map(({ segment }) => segment)
      .filter((letter) => /[\p{L}\p{N}\p{P}\p{S}]/u.test(letter) && !/[\p{Cc}\p{Cs}\p{Cn}]/u.test(letter));
  const letters = split(text);
  return letters.length ? letters : split(FALLBACK_TEXT);
}

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escaped = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

/** Letters drawn on a square, which are too wide for the cell at full size. */
const WIDE = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Extended_Pictographic}]/u;

/** A letter as SVG, centred on the origin in a cell this many pixels wide and tall. */
export function letterMarkup(letter: string, font: Font, width: number, height: number, attributes: string): string {
  const { family, weight } = FONTS[font];
  const plain = /\d/.test(letter) || !WIDE.test(letter);
  const size = Math.min(width / (plain ? ADVANCE : 1), height / CAPITAL);
  const style = `font-family="${family}" font-weight="${weight}" font-size="${tidy(size)}" text-anchor="middle"`;
  return `<text ${attributes} ${style} y="${tidy((size * CAPITAL) / 2)}">${escaped(letter)}</text>`;
}
