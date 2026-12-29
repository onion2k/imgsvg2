/**
 * Which way tiles lie: along the edges in the picture, round its middle, or as the seed has it. It is worked out once
 * for the whole picture and then asked about each tile, since where an edge runs is not to be seen from one tile alone.
 */
import type { Sampler } from './image';
import { seeded } from './random';

export const FLOWS = { none: 'None', contours: 'Contours', swirl: 'Swirl', waves: 'Waves' } as const;
export type Flow = keyof typeof FLOWS;

export interface FlowSpace {
  readonly sample: Sampler;
  /** The picture, in tiles. */
  readonly across: number;
  readonly down: number;
  /** Pixels of the picture to a tile. */
  readonly perTile: number;
  readonly seed: number;
}

/** The way along the edges: that of each cell and, for what moves over them, one that goes over from cell to cell. */
interface Contours {
  readonly field: Field;
  readonly smooth: Field;
}

/** Which way a tile at (x, y), in tiles, is turned, in degrees clockwise from level. None, where nothing gives a way. */
export type Field = (x: number, y: number) => number | undefined;

const DEGREES = 180 / Math.PI;

/** The last contours found in each picture, since most changes are to something else, and they are dear to find. */
const found = new WeakMap<Sampler, { readonly across: number; readonly down: number } & Contours>();

export function flowField(flow: Exclude<Flow, 'none'>, space: FlowSpace): Field {
  switch (flow) {
    case 'contours':
      return contoursOf(space).field;
    case 'swirl':
      return (x, y) => Math.atan2(y - space.down / 2, x - space.across / 2) * DEGREES + 90;
    case 'waves':
      return waves(space);
  }
}

/** Contours again, but between one cell and the next, so that nothing jerks as the picture goes by under it. */
export const smoothContours = (space: FlowSpace): Field => contoursOf(space).smooth;

function contoursOf(space: FlowSpace): Contours {
  const { sample, across, down } = space;
  const last = found.get(sample);
  if (last?.across === across && last.down === down) return last;
  const fresh = { across, down, ...contours(space) };
  found.set(sample, fresh);
  return fresh;
}

/** A grid of numbers, each lot of three being one cell's: how much the picture changes across, down, and both at once. */
interface Changes {
  readonly columns: number;
  readonly rows: number;
  readonly of: Float64Array;
}

/**
 * How much is made of what lies about a tile next to what is at it, for each doubling of how far off it is. Small, so
 * that an edge keeps its own direction; but never nothing, so that a part with no edges takes the nearest one's.
 */
const FARTHER = 0.4;

/** Less change than this is only rounding, and has no direction. */
const NOTHING = 1e-13;

const within = (value: number, count: number) => Math.min(count - 1, Math.max(0, value));

/**
 * Along the edges. An edge has no head or tail, so directions cannot be averaged as angles are: what is averaged is the
 * products of the changes, in which one way along an edge and the other are the same thing.
 */
function contours({ sample, across, down, perTile }: FlowSpace): Contours {
  const columns = Math.max(1, Math.ceil(across));
  const rows = Math.max(1, Math.ceil(down));
  const near = evened(changesIn(brightnessOf(columns, rows, sample, perTile), columns, rows));
  const { of } = withFarther(near);
  const along = (xx: number, yy: number, xy: number) => {
    const lean = Math.hypot(xx - yy, 2 * xy);
    // Nothing there, or as much one way as another.
    if (xx + yy < NOTHING || lean < 1e-6 * (xx + yy)) return undefined;
    const change = (Math.atan2(2 * xy, xx - yy) * DEGREES) / 2;
    // Across the change, by the turn that leaves a letter the right way up.
    return change > 0 ? change - 90 : change + 90;
  };
  const turns = Array.from({ length: columns * rows }, (_, i) => along(of[i * 3]!, of[i * 3 + 1]!, of[i * 3 + 2]!));
  return {
    field: (x, y) => turns[within(Math.floor(y), rows) * columns + within(Math.floor(x), columns)],
    smooth(x, y) {
      // From the middle of one cell to the middle of the next.
      const [left, top] = [Math.floor(x - 0.5), Math.floor(y - 0.5)];
      const [u, v] = [x - 0.5 - left, y - 0.5 - top];
      const cell = (column: number, row: number) => (within(row, rows) * columns + within(column, columns)) * 3;
      const [a, b, c, d] = [cell(left, top), cell(left + 1, top), cell(left, top + 1), cell(left + 1, top + 1)];
      const mixed = (k: number) =>
        (1 - v) * ((1 - u) * of[a + k]! + u * of[b + k]!) + v * ((1 - u) * of[c + k]! + u * of[d + k]!);
      return along(mixed(0), mixed(1), mixed(2));
    },
  };
}

/** One brightness to a tile, what is clear counting as black, so that a cut-out has an outline. */
function brightnessOf(columns: number, rows: number, sample: Sampler, perTile: number): Float64Array {
  return Float64Array.from({ length: columns * rows }, (_, i) => {
    const x = ((i % columns) + 0.5) * perTile;
    const y = (Math.floor(i / columns) + 0.5) * perTile;
    const { r, g, b, a } = sample(x, y, perTile);
    return (0.2126 * r + 0.7152 * g + 0.0722 * b) * a;
  });
}

function changesIn(light: Float64Array, columns: number, rows: number): Changes {
  const of = new Float64Array(columns * rows * 3);
  // The cells at the rim take the change of the ones inside them: with nothing beyond, theirs would lean to the rim.
  const inner = (value: number, count: number) => (count < 3 ? value : Math.min(count - 2, Math.max(1, value)));
  for (let row = 0; row < rows; row++) {
    const middle = inner(row, rows) * columns;
    const above = within(inner(row, rows) - 1, rows) * columns;
    const below = within(inner(row, rows) + 1, rows) * columns;
    for (let column = 0; column < columns; column++) {
      const at = inner(column, columns);
      const left = within(at - 1, columns);
      const right = within(at + 1, columns);
      const [a, b, c] = [light[above + left]!, light[above + at]!, light[above + right]!];
      const [d, e] = [light[middle + left]!, light[middle + right]!];
      const [f, g, h] = [light[below + left]!, light[below + at]!, light[below + right]!];
      // Scharr's weights, which lean less towards level and upright than the plainer 1, 2, 1.
      const x = 3 * (c + h - a - f) + 10 * (e - d);
      const y = 3 * (f + h - a - c) + 10 * (g - b);
      const to = (row * columns + column) * 3;
      of[to] = x * x;
      of[to + 1] = y * y;
      of[to + 2] = x * y;
    }
  }
  return { columns, rows, of };
}

/** Each cell averaged with those round it, twice over, so that one speck does not turn a tile by itself. */
function evened({ columns, rows, of }: Changes): Changes {
  let from = of;
  for (const [stepX, stepY] of [
    [1, 0],
    [0, 1],
    [1, 0],
    [0, 1],
  ] as const) {
    const to = new Float64Array(from.length);
    for (let row = 0; row < rows; row++) {
      const [before, after] = [within(row - stepY, rows) * columns, within(row + stepY, rows) * columns];
      for (let column = 0; column < columns; column++) {
        const at = (row * columns + column) * 3;
        const one = (before + within(column - stepX, columns)) * 3;
        const other = (after + within(column + stepX, columns)) * 3;
        for (let k = 0; k < 3; k++) to[at + k] = (from[one + k]! + from[at + k]! + from[other + k]!) / 3;
      }
    }
    from = to;
  }
  return { columns, rows, of: from };
}

/**
 * Adds to each cell a little of what is about it, and less of what is about that, until the whole picture is counted.
 * Each step is a grid half as fine as the last, so that all of them together cost little more than the first.
 */
function withFarther(fine: Changes): Changes {
  const { columns, rows } = fine;
  if (columns === 1 && rows === 1) return fine;
  const half = { columns: Math.ceil(columns / 2), rows: Math.ceil(rows / 2) };
  const sums = new Float64Array(half.columns * half.rows * 3);
  const counts = new Float64Array(half.columns * half.rows);
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const to = (row >> 1) * half.columns + (column >> 1);
      const from = (row * columns + column) * 3;
      counts[to]!++;
      for (let k = 0; k < 3; k++) sums[to * 3 + k]! += fine.of[from + k]!;
    }
  }
  const coarse = withFarther({ ...half, of: sums.map((sum, i) => sum / counts[Math.floor(i / 3)]!) });

  const of = new Float64Array(fine.of);
  for (let row = 0; row < rows; row++) {
    // Between the four coarse cells nearest, or their edges would show as jumps.
    const y = row / 2 - 0.25;
    const top = Math.floor(y);
    const v = y - top;
    const upper = within(top, half.rows) * half.columns;
    const lower = within(top + 1, half.rows) * half.columns;
    for (let column = 0; column < columns; column++) {
      const x = column / 2 - 0.25;
      const first = Math.floor(x);
      const u = x - first;
      const left = within(first, half.columns);
      const right = within(first + 1, half.columns);
      const at = (row * columns + column) * 3;
      for (let k = 0; k < 3; k++) {
        const above = coarse.of[(upper + left) * 3 + k]! * (1 - u) + coarse.of[(upper + right) * 3 + k]! * u;
        const below = coarse.of[(lower + left) * 3 + k]! * (1 - u) + coarse.of[(lower + right) * 3 + k]! * u;
        of[at + k]! += FARTHER * (above * (1 - v) + below * v);
      }
    }
  }
  return { columns, rows, of };
}

/** How many swells there are along the longer side, and the most a tile turns at the top of one. */
const SWELLS = 5;
const STEEPEST = 120;

/** Sets this stream of chance apart from every other grown from the same seed. */
const APART = 0x51ed270b;

/** Heights drawn at the corners of a coarse grid, and smooth between them. */
function waves({ across, down, seed }: FlowSpace): Field {
  const random = seeded(seed ^ APART);
  // A row more than there are swells on each side, for tiles that stray off the edge.
  const side = SWELLS + 3;
  const heights = Array.from({ length: side * side }, () => (random() * 2 - 1) * STEEPEST);
  const swell = Math.max(across, down) / SWELLS;
  const eased = (t: number) => t * t * (3 - 2 * t);
  const height = (column: number, row: number) => heights[within(row, side) * side + within(column, side)]!;
  return (x, y) => {
    const [left, top] = [Math.floor(x / swell), Math.floor(y / swell)];
    const [u, v] = [eased(x / swell - left), eased(y / swell - top)];
    const [column, row] = [left + 1, top + 1];
    const above = height(column, row) * (1 - u) + height(column + 1, row) * u;
    const below = height(column, row + 1) * (1 - u) + height(column + 1, row + 1) * u;
    return above * (1 - v) + below * v;
  };
}
