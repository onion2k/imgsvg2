/**
 * Every shape there is to choose, and how each fills a rectangle. Most are a tiling, repeated; a jigsaw and a page of
 * letters are not, and lay themselves out.
 */
import { wholeGrid } from './grid';
import { toPath } from './outline';
import { cutPieces, pieceOutline, type Sides, type Tabs } from './puzzle';
import { seeded } from './random';
import { cover, TILING_IDS, TILINGS, type Placed, type Tiling, type TilingId } from './tilings';
import { LETTER, letterMarkup, lettersOf, type Font } from './words';

/** Settings that belong to one shape and mean nothing to the rest. */
export interface ShapeOptions {
  /** Puzzle: which way the tabs point. */
  tabs: Tabs;
  /** Puzzle: how big a tab's head is, as a percentage of the piece. */
  tabsize: number;
  /** Words. */
  text: string;
  font: Font;
}

export interface Space extends ShapeOptions {
  /** The rectangle to fill, in tiles. */
  readonly across: number;
  readonly down: number;
  /** How far each tile is pulled in from its edges, in tiles. Below nought, it reaches over them. */
  readonly inward: number;
  /** The most any tile will be scaled by. */
  readonly grown: number;
  /** Pixels to a tile. */
  readonly pitch: number;
  readonly seed: number;
}

export interface Layout {
  /** Each different tile there is, about its own centre, in pixels. */
  readonly stamps: readonly ((attributes: string) => string)[];
  /** Where they go, in tiles. `tile` says which stamp. */
  readonly placed: readonly Placed[];
}

export interface Shape {
  readonly name: string;
  readonly description: string;
  /** Whether tiles with no gap meet along their whole edges. */
  readonly tessellates: boolean;
  readonly options: readonly (keyof ShapeOptions)[];
  readonly layOut: (space: Space) => Layout;
}

const pathStamp = (d: string) => (attributes: string) => `<path ${attributes} d="${d}"/>`;

function repeated(tiling: Tiling): Shape {
  const { name, description, tessellates, tiles } = tiling;
  return {
    name,
    description,
    tessellates,
    options: [],
    layOut: ({ across, down, inward, grown, pitch }) => ({
      stamps: tiles.map((tile) => pathStamp(toPath(tile.outline(inward), pitch))),
      placed: cover(tiling, across, down, grown),
    }),
  };
}

/** Numbers each different thing it is shown, in the order they first come. */
function stampBook<T>(keyOf: (thing: T) => string) {
  const numbers = new Map<string, number>();
  const things: T[] = [];
  return {
    things,
    number(thing: T): number {
      const key = keyOf(thing);
      const known = numbers.get(key);
      if (known !== undefined) return known;
      numbers.set(key, things.length);
      return things.push(thing) - 1;
    },
  };
}

const puzzle: Shape = {
  name: 'Puzzle',
  description: 'A complete jigsaw, with edges and corners. A wide gap leaves no room for tabs.',
  tessellates: true,
  options: ['tabs', 'tabsize'],
  layOut: ({ across, down, inward, pitch, tabs, tabsize, seed }) => {
    const grid = wholeGrid(across, down, 1, 1);
    const book = stampBook<Sides>((sides) => sides.join());
    const placed = cutPieces(grid, tabs, seeded(seed)).map((sides, i) => ({
      x: ((i % grid.columns) + 0.5) * grid.width,
      y: (Math.floor(i / grid.columns) + 0.5) * grid.height,
      tile: book.number(sides),
    }));
    const stamps = book.things.map((sides) =>
      pathStamp(toPath(pieceOutline(sides, grid, tabsize / 100, inward), pitch)),
    );
    return { stamps, placed };
  },
};

const words: Shape = {
  name: 'Words',
  description: 'Your own text, repeated across the picture.',
  tessellates: false,
  options: ['text', 'font'],
  layOut: ({ across, down, inward, pitch, text, font }) => {
    const grid = wholeGrid(across, down, LETTER.width, LETTER.height);
    const letters = lettersOf(text);
    const book = stampBook<string>((letter) => letter);
    const placed = Array.from({ length: grid.columns * grid.rows }, (_, i) => ({
      x: ((i % grid.columns) + 0.5) * grid.width,
      y: (Math.floor(i / grid.columns) + 0.5) * grid.height,
      tile: book.number(letters[i % letters.length]!),
    }));
    const width = Math.max(grid.width / 4, grid.width - 2 * inward) * pitch;
    const height = Math.max(grid.height / 4, grid.height - 2 * inward) * pitch;
    const stamps = book.things.map(
      (letter) => (attributes: string) => letterMarkup(letter, font, width, height, attributes),
    );
    return { stamps, placed };
  },
};

export type ShapeId = TilingId | 'puzzle' | 'words';

/** By the id each has in a link. An id that has been given out is kept. */
export const SHAPES: Readonly<Record<ShapeId, Shape>> = {
  ...(Object.fromEntries(TILING_IDS.map((id) => [id, repeated(TILINGS[id])])) as Record<TilingId, Shape>),
  puzzle,
  words,
};
export const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];
