/**
 * Every shape there is to choose, and how each fills a rectangle. Most are a tiling, repeated; a jigsaw and a page of
 * letters are not, and lay themselves out.
 */
import { blocksOf, SIDES, type Block, type BlockShape, type Looked } from './blocks';
import { CREATURES, motifOf, turnedBy, turning, type CreatureName, type MotifName } from './creatures';
import { cornersOf, coverEndless, type Endless } from './endless';
import { wholeGrid } from './grid';
import { hat } from './hat';
import { lineThrough, strandOutline, wayTo, type Corners, type Way } from './hilbert';
import { eightfold, penrose } from './multigrid';
import { boundsOf, inset, point, polygon, toPath, type Outline } from './outline';
import { shuffled, strokeAngle, strokeStamp, type Direction } from './paint';
import { cutPieces, pieceOutline, type Sides, type Tabs } from './puzzle';
import { seeded } from './random';
import { softened, type Soft } from './soft';
import { coverWound, dotRadius, LEAST, sideOf, wind, woundTile } from './spiral';
import type { Stamp } from './stamp';
import { cover, TILING_IDS, TILINGS, type Placed, type Tiling, type TilingId } from './tilings';
import { fallsAlong, linesThrough, ROOM, type Falls } from './truchet';
import { LETTER, letterStamp, lettersOf, type Font } from './words';

/** Settings that belong to one shape and mean nothing to the rest. */
export interface ShapeOptions {
  /** Puzzle: which way the tabs point. */
  tabs: Tabs;
  /** Puzzle: how big a tab's head is, as a percentage of the piece. */
  tabsize: number;
  /** Words. */
  text: string;
  font: Font;
  /** Blocks. */
  block: BlockShape;
  /** Hilbert and Truchet. */
  corners: Corners;
  /** Hilbert and Truchet: how thick the line is, as a percentage of the most there is room for. */
  thickness: number;
  /** Paint: which way the strokes lie. */
  direction: Direction;
  /** Paint: how long a stroke is, in tiles. */
  stroke: number;
  /** Some patterns of straight sides: how far these are bent, as a percentage. */
  soft: number;
  /** Spiral: what is wound. */
  motif: MotifName;
  /** Creatures. */
  creature: CreatureName;
  /** Spiral: where it winds into, as percentages of the picture. */
  centrex: number;
  centrey: number;
  /** Spiral: from 0 for rings, through a weave at 45, to rings again at 90, in degrees. */
  winding: number;
}

export interface Space extends ShapeOptions {
  /** The rectangle to fill, in tiles. */
  readonly across: number;
  readonly down: number;
  /** How far each tile is pulled in from its edges, in tiles. Below nought, it reaches over them. */
  readonly inward: number;
  /** The most any tile will be scaled by. */
  readonly grown: number;
  /** Whether tiles will be moved or turned from where they are put, so that more are wanted round the edge. */
  readonly strays: boolean;
  /** Whether a flow will turn the tiles, for a shape that has a direction of its own to give up. */
  readonly flowing: boolean;
  /** Pixels to a tile. */
  readonly pitch: number;
  /** For a shape that is laid to suit it. */
  readonly picture: Looked;
  readonly seed: number;
}

export interface Layout {
  /** The side of the smallest tile, next to the average one's: 1 where it is left out. */
  readonly finest?: number;
  /** Each different tile there is, about its own centre, in pixels. */
  readonly stamps: readonly Stamp[];
  /** Where they go, in tiles. `tile` says which stamp. */
  readonly placed: readonly Placed[];
  /**
   * For a shape whose tiles must keep their size to stay joined: the stamp that shows this scale some other way. It may
   * add to the stamps, so they are read once every tile has been asked about.
   */
  readonly resized?: (tile: number, scale: number) => number;
  /**
   * For a shape whose tiles cannot be turned freely, but can be chosen to suit: the stamp for the one placed at `index`
   * where a flow goes this way, in degrees, or no way at all.
   */
  readonly steered?: (index: number, angle: number | undefined) => number;
}

export interface Shape {
  readonly name: string;
  readonly description: string;
  /** Whether tiles with no gap meet along their whole edges. */
  readonly tessellates: boolean;
  /** For a shape that would come apart if its tiles were moved or turned: they are left where they are put. */
  readonly joined?: true;
  /** For a joined shape that a flow can steer all the same, by which tiles it lays: its layout has `steered`. */
  readonly steers?: true;
  /** For one whose tiles are of several sizes: its stamps are one to a size, largest first, and small go over large. */
  readonly sized?: true;
  readonly options: readonly (keyof ShapeOptions)[];
  /**
   * What its button is drawn with, where the usual options cannot be made out in one colour. `finer` is how many times
   * more tiles across, and `seed` the part of a tiling that never repeats.
   */
  readonly swatch?: Partial<ShapeOptions> & { readonly finer?: number; readonly seed?: number };
  readonly layOut: (space: Space) => Layout;
}

const pathStamp = (outline: Outline, pitch: number): Stamp => ({
  kind: 'path',
  d: toPath(outline, pitch),
  box: boundsOf(outline, pitch),
});

/** One stamp of several outlines that do not overlap. */
function pathsStamp(outlines: readonly Outline[], pitch: number): Stamp {
  const boxes = outlines.map((outline) => boundsOf(outline, pitch));
  const x = Math.min(...boxes.map((box) => box.x));
  const y = Math.min(...boxes.map((box) => box.y));
  const right = Math.max(...boxes.map((box) => box.x + box.width));
  const bottom = Math.max(...boxes.map((box) => box.y + box.height));
  return {
    kind: 'path',
    d: outlines.map((outline) => toPath(outline, pitch)).join(''),
    box: { x, y, width: right - x, height: bottom - y },
  };
}

/** Worked out when it is first wanted, and kept, as most who come by never want it. */
function once<T>(make: () => T): () => T {
  let made: T | undefined;
  return () => (made ??= make());
}

const softStamps = (soft: Soft, percent: number, inward: number, pitch: number): Stamp[] =>
  soft.outlines(percent / 100, inward).map((outline) => pathStamp(outline, pitch));

function repeated(tiling: Tiling): Shape {
  const { name, description, tessellates, tiles, softens } = tiling;
  const bent = once(() => softened(tiles.map(({ corners }) => corners!)));
  return {
    name,
    description,
    tessellates,
    options: softens ? ['soft'] : [],
    layOut: ({ across, down, inward, grown, strays, pitch, soft }) => {
      // With straight sides, what is written is what always was.
      const bends = softens && soft > 0;
      return {
        stamps: bends
          ? softStamps(bent(), soft, inward, pitch)
          : tiles.map((tile) => pathStamp(tile.outline(inward), pitch)),
        placed: cover(tiling, across, down, grown, strays, bends ? bent().boxes : undefined),
      };
    },
  };
}

function endless(tiling: Endless, swatch: Shape['swatch']): Shape {
  const { name, description, kinds, tiles, softens } = tiling;
  const bent = once(() => softened(cornersOf(tiling)));
  const level = once(() => softened(kinds));
  return {
    name,
    description,
    tessellates: true,
    options: softens ? ['soft'] : [],
    swatch,
    layOut: ({ across, down, inward, grown, strays, flowing, pitch, seed, soft }) => {
      const bends = softens && soft > 0;
      const boxes = bends ? bent().boxes : undefined;
      const placed = coverEndless(tiling, { across, down, seed, grown, strays, boxes });
      return {
        // In a flow each lies level, to be turned by the flow alone: the way it lay in the tiling would hide it.
        stamps: bends
          ? softStamps((flowing ? level : bent)(), soft, inward, pitch)
          : (flowing ? kinds : cornersOf(tiling)).map((corners) => pathStamp(polygon(inset(corners, inward)), pitch)),
        placed: flowing ? placed.map(({ x, y, tile }) => ({ x, y, tile: tiles[tile]!.kind })) : placed,
      };
    },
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
    const stamps = book.things.map((sides) => pathStamp(pieceOutline(sides, grid, tabsize / 100, inward), pitch));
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
    const stamps = book.things.map((letter) => letterStamp(letter, font, width, height));
    return { stamps, placed };
  },
};

/** Thicknesses are taken to the nearest one of these, so that a line of every thickness is still a small file. */
const THICKNESSES = 24;

const hilbert: Shape = {
  name: 'Hilbert',
  description: 'One unbroken line that visits every part of the picture.',
  tessellates: false,
  joined: true,
  options: ['corners', 'thickness'],
  layOut: ({ across, down, inward, pitch, corners, thickness }) => {
    const grid = wholeGrid(across, down, 1, 1, 2);
    const { width, height } = grid;
    const most = Math.min(width, height);
    const usual = Math.max(most / 10, most - 2 * inward) * (thickness / 100);
    const steps = (scale: number) => Math.max(1, Math.round((usual * scale * THICKNESSES) / most));
    const outline = (ways: readonly Way[], thick: number) =>
      pathStamp(strandOutline(ways, { width, height, corners, thickness: thick, past: 0.5 / pitch }), pitch);

    const book = stampBook<{ ways: Way[]; step?: number }>(({ ways, step }) => `${ways.join()} ${step}`);
    const cells = lineThrough(grid.columns, grid.rows);
    const placed = cells.map((cell, i) => {
      const beside = [cells[i - 1], cells[i + 1]].filter((other) => other !== undefined);
      const ways = beside.map((other) => wayTo(cell, other)).sort();
      return { x: (cell.column + 0.5) * width, y: (cell.row + 0.5) * height, tile: book.number({ ways }) };
    });
    return {
      placed,
      // A line scaled piece by piece would come apart, so it is drawn thicker and thinner instead.
      resized: (tile, scale) => book.number({ ways: book.things[tile]!.ways, step: steps(scale) }),
      get stamps() {
        return book.things.map(({ ways, step }) =>
          outline(ways, step === undefined ? usual : Math.min(0.95, step / THICKNESSES) * most),
        );
      },
    };
  },
};

/** One round the edge of the picture on every side, of the largest, to stray in from outside. */
function ringOf(across: number, down: number): Block[] {
  const [size] = SIDES;
  const [columns, rows] = [Math.ceil(across / size), Math.ceil(down / size)];
  const ring: Block[] = [];
  for (let row = -1; row <= rows; row++) {
    for (let column = -1; column <= columns; column++) {
      if (row >= 0 && row < rows && column >= 0 && column < columns) continue;
      ring.push({ x: (column + 0.5) * size, y: (row + 0.5) * size, size, level: 0 });
    }
  }
  return ring;
}

function blockOutline(block: BlockShape, half: number): Outline {
  if (block === 'square') {
    return polygon([point(-half, -half), point(half, -half), point(half, half), point(-half, half)]);
  }
  return {
    start: point(-half, 0),
    segments: [
      { kind: 'arc', to: point(half, 0), radius: half, clockwise: true },
      { kind: 'arc', to: point(-half, 0), radius: half, clockwise: true },
    ],
  };
}

const blocks: Shape = {
  name: 'Blocks',
  description: 'Squares or circles that are small where the picture has detail, and large where it has none.',
  tessellates: true,
  sized: true,
  options: ['block'],
  swatch: { finer: 2 },
  layOut: ({ across, down, inward, strays, pitch, block, picture }) => {
    const inside = blocksOf(picture, across, down);
    return {
      stamps: SIDES.map((side) => pathStamp(blockOutline(block, side / 2 - inward), pitch)),
      placed: (strays ? [...ringOf(across, down), ...inside] : inside).map(({ x, y, size, level }) => ({
        x,
        y,
        size,
        tile: level,
      })),
    };
  },
};

/** So that how squares are turned is not drawn from the same chances as their shades. */
const TURNS = 0x7f4a7c15;

const truchet: Shape = {
  name: 'Truchet',
  description: 'Squares with two lines through each, which join up into a maze. A flow steers the lines.',
  tessellates: false,
  joined: true,
  steers: true,
  options: ['corners', 'thickness'],
  // Thick enough to see, and with a whole loop in it.
  swatch: { thickness: 90, seed: 28 },
  layOut: ({ across, down, inward, pitch, corners, thickness, seed }) => {
    const room = ROOM[corners];
    const usual = Math.max(room / 10, room - 2 * inward) * (thickness / 100);
    const random = seeded(seed ^ TURNS);
    const book = stampBook<{ falls: Falls; step?: number }>(({ falls, step }) => `${falls} ${step}`);
    const placed = cover(TILINGS.square, across, down).map(({ x, y }) => ({
      x,
      y,
      tile: book.number({ falls: random() < 0.5 }),
    }));
    return {
      placed,
      steered: (index, angle) => {
        const { x, y, tile } = placed[index]!;
        if (angle === undefined) return tile;
        return book.number({ falls: fallsAlong(angle, Math.floor(x), Math.floor(y)) });
      },
      // Thicker and thinner, as Hilbert is, and never so thick that the two lines touch.
      resized: (tile, scale) => {
        const step = Math.round((usual * scale * THICKNESSES) / room);
        return book.number({ falls: book.things[tile]!.falls, step: Math.min(THICKNESSES - 1, Math.max(1, step)) });
      },
      get stamps() {
        return book.things.map(({ falls, step }) => {
          const thick = step === undefined ? usual : (step / THICKNESSES) * room;
          return pathsStamp(linesThrough(falls, corners, thick, 0.5 / pitch), pitch);
        });
      },
    };
  },
};

const paint: Shape = {
  name: 'Paint',
  description: 'Overlapping brush strokes.',
  tessellates: false,
  options: ['direction', 'stroke'],
  swatch: { direction: 'slant', stroke: 2 },
  layOut: ({ across, down, inward, pitch, direction, stroke, flowing, seed }) => {
    const grid = wholeGrid(across, down, 1, 1);
    const random = seeded(seed);
    const middle = { x: across / 2, y: down / 2 };
    const strokes: Placed[] = [];
    // How much of its cell a stroke may be put down in. Where a flow bends, strokes fan out, and ones as loosely placed
    // as the rest would leave slits of bare canvas between them.
    const stray = flowing ? 0.4 : 0.8;
    // One row more on every side, so that the canvas is covered up to its edges.
    for (let row = -1; row <= grid.rows; row++) {
      for (let column = -1; column <= grid.columns; column++) {
        const x = (column + 0.5 + stray * (random() - 0.5)) * grid.width;
        const y = (row + 0.5 + stray * (random() - 0.5)) * grid.height;
        strokes.push({ x, y, tile: 0, turn: strokeAngle(flowing ? 'flow' : direction, x, y, middle, random) });
      }
    }
    const length = stroke * pitch * (1 - 2 * inward);
    return { stamps: [strokeStamp(length)], placed: shuffled(strokes, random) };
  },
};

export type ShapeId =
  | TilingId
  | 'blocks'
  | 'spiral'
  | 'creatures'
  | 'truchet'
  | 'penrose'
  | 'octagon'
  | 'hat'
  | 'puzzle'
  | 'words'
  | 'hilbert'
  | 'paint';

/** The largest part of a small tile's side that it may reach over its neighbour by. */
const MOST_OVER = 0.25;

const spiral: Shape = {
  name: 'Spiral',
  description: 'Squares or creatures that wind into a centre and shrink as they go.',
  tessellates: true,
  options: ['motif', 'centrex', 'centrey', 'winding'],
  swatch: { finer: 3 },
  layOut: ({ across, down, inward, grown, strays, flowing, pitch, motif, centrex, centrey, winding }) => {
    const centre = point((across * centrex) / 100, (down * centrey) / 100);
    const pattern = motifOf(motif);
    const wound = wind(across, down, centre, winding, pattern);
    const { shown, round, stamps } = coverWound(wound, { across, down, grown, strays, level: flowing });
    const sides = Array.from({ length: stamps }, (_, i) => sideOf(i));
    const radius = dotRadius(wound);
    const dot: Placed = { ...centre, tile: sides.length * pattern.at.length, size: 2 * radius, fixed: true };
    return {
      finest: LEAST,
      stamps: [
        ...sides.flatMap((side) => {
          // A gap grows with the tile. Tiles with none reach over each other by as many pixels whatever their size.
          const cut = inward > 0 ? inward : Math.max(inward / side, -MOST_OVER);
          return pattern.at.map((_, kind) => pathStamp(woundTile(wound, kind, cut), pitch * side));
        }),
        pathStamp(blockOutline('round', radius), pitch),
      ],
      placed: [...shown, dot, ...round],
    };
  },
};

/** One of the creatures as a pattern to repeat. They are drawn heading right, as a fish does; the rest stand up. */
function standing(name: CreatureName): Tiling {
  const motif = motifOf(name);
  const angle = name === 'fish' ? 0 : -90;
  const put = turning(angle);
  return {
    name: CREATURES[name],
    description: '',
    tessellates: true,
    steps: [put(motif.steps[0]), put(motif.steps[1])],
    tiles: motif.at.map((place, kind) => {
      const { x, y, width, height } = boundsOf(turnedBy(motif.outline(kind, 0), angle), 1);
      return {
        at: put(place),
        box: { left: x, right: x + width, top: y, bottom: y + height },
        outline: (inward) => turnedBy(motif.outline(kind, inward), angle),
      };
    }),
  };
}

const stood = Object.fromEntries(
  Object.keys(CREATURES).map((name) => [name, once(() => standing(name as CreatureName))]),
) as Record<CreatureName, () => Tiling>;

const creatures: Shape = {
  name: 'Creatures',
  description: 'Fish, birds and five more that fit together exactly.',
  tessellates: true,
  options: ['creature'],
  swatch: { finer: 1.5 },
  layOut: ({ across, down, inward, grown, strays, flowing, pitch, creature }) => {
    const tiling = stood[creature]();
    return {
      // In a flow each lies level, to be turned by the flow alone.
      stamps: tiling.tiles.map((tile, kind) =>
        pathStamp(flowing ? motifOf(creature).outline(kind, inward) : tile.outline(inward), pitch),
      ),
      placed: cover(tiling, across, down, grown, strays),
    };
  },
};

/** By the id each has in a link. An id that has been given out is kept. */
export const SHAPES: Readonly<Record<ShapeId, Shape>> = {
  ...(Object.fromEntries(TILING_IDS.map((id) => [id, repeated(TILINGS[id])])) as Record<TilingId, Shape>),
  puzzle,
  words,
  hilbert,
  paint,
  // Each button shows a part with a star in the middle, since that is what they are known by.
  penrose: endless(penrose, { finer: 1.5, seed: 745 }),
  octagon: endless(eightfold, { finer: 1.5, seed: 399 }),
  hat: endless(hat, { seed: 1 }),
  truchet,
  blocks,
  spiral,
  creatures,
};
export const SHAPE_IDS = Object.keys(SHAPES) as ShapeId[];
