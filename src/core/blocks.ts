/**
 * Squares of four sizes, small where there is detail in the picture and large where there is none. A square is split in
 * four where it differs enough from its own average, so that the tiles there are go where they show the most.
 */
import type { Sampler } from './image';

export const BLOCKS = { square: 'Square', round: 'Round' } as const;
export type BlockShape = keyof typeof BLOCKS;

/** The side of each size, in tiles, largest first. */
export const SIDES = [4, 2, 1, 0.5] as const;
const [LARGEST] = SIDES;
const SMALLEST = SIDES.length - 1;

/** The picture, as it is to a shape that looks at it. */
export interface Looked {
  readonly sample: Sampler;
  /** Pixels of the picture to a tile. */
  readonly perTile: number;
}

export interface Block {
  /** Where its middle is, in tiles. */
  readonly x: number;
  readonly y: number;
  readonly size: number;
  /** Which of the sides it has. */
  readonly level: number;
}

/**
 * How much a square must differ from its average, in all, to be worth splitting. It is what a largest one comes to when
 * its two halves are a shade apart, so that noise nobody can see does not scatter small squares over a plain sky.
 */
const WORTH = 48;

/** Every square of one size. */
interface Grid {
  readonly columns: number;
  readonly rows: number;
  /** How many of the smallest squares that show are in each. */
  readonly count: Float64Array;
}

/** What is in them, as sums, so that four of them make up one of the next size. */
interface Squares extends Grid {
  /** The sum of each colour, and of how opaque they are, as a fourth. */
  readonly sums: Float64Array;
  /** The sum of all of them squared. */
  readonly squared: Float64Array;
}

const emptySquares = (columns: number, rows: number): Squares => ({
  columns,
  rows,
  count: new Float64Array(columns * rows),
  sums: new Float64Array(columns * rows * 4),
  squared: new Float64Array(columns * rows),
});

/** The last blocks found in each picture, since most changes are to something else, and they are dear to find. */
const found = new WeakMap<Sampler, { readonly across: number; readonly down: number; readonly blocks: Block[] }>();

/** The blocks that show, largest first, and no more of them than there are whole tiles in the picture. */
export function blocksOf(picture: Looked, across: number, down: number): readonly Block[] {
  const last = found.get(picture.sample);
  if (last?.across === across && last.down === down) return last.blocks;
  const blocks = findBlocks(picture, across, down);
  found.set(picture.sample, { across, down, blocks });
  return blocks;
}

function findBlocks(picture: Looked, across: number, down: number): Block[] {
  const sizes = squaresOf(picture, across, down);
  const errors = (sizes.slice(0, SMALLEST) as Squares[]).map(errorsOf);
  // Each split takes one away and gives four.
  const splits = Math.max(0, Math.floor((across * down - sizes[0].count.length) / 3));
  const isSplit = mostDiffering(errors, splits);

  const blocks: Block[] = [];
  let whole = isSplit[0]!.map(() => 1);
  for (const [level, size] of SIDES.entries()) {
    const { columns, rows, count } = sizes[level]!;
    const inside = sizes[level + 1] && new Uint8Array(sizes[level + 1]!.count.length);
    for (let row = 0, i = 0; row < rows; row++) {
      for (let column = 0; column < columns; column++, i++) {
        if (!whole[i] || count[i] === 0) continue;
        if (!inside || !isSplit[level]![i]) {
          blocks.push({ x: (column + 0.5) * size, y: (row + 0.5) * size, size, level });
          continue;
        }
        const first = (row * columns * 2 + column) * 2;
        for (const at of [first, first + 1, first + columns * 2, first + columns * 2 + 1]) inside[at] = 1;
      }
    }
    if (inside) whole = inside;
  }
  return blocks;
}

/**
 * The squares of every size, largest first. The picture is read once, at the smallest, and the rest are added up. The
 * smallest are never split, so what is in them goes straight into the next size, which saves the largest table of all.
 */
function squaresOf({ sample, perTile }: Looked, across: number, down: number): [...Squares[], Grid] {
  const most = 2 ** SMALLEST;
  const side = SIDES[SMALLEST]!;
  const [columns, rows] = [Math.ceil(across / LARGEST) * most, Math.ceil(down / LARGEST) * most];
  const smallest: Grid = { columns, rows, count: new Float64Array(columns * rows) };
  let squares = emptySquares(columns / 2, rows / 2);
  // One that only touches the edge does not show; the sliver keeps rounding from letting it in.
  const shown = (length: number, limit: number) => Math.min(limit, Math.ceil(length / side - 1e-9));
  const [lastColumn, lastRow] = [shown(across, columns), shown(down, rows)];
  const size = side * perTile;
  for (let row = 0; row < lastRow; row++) {
    for (let column = 0; column < lastColumn; column++) {
      const { r, g, b, a } = sample((column + 0.5) * size, (row + 0.5) * size, size);
      // As they are over black, so that no colour hidden in what is clear counts.
      const [red, green, blue, cover] = [r * a, g * a, b * a, a * 255];
      const to = (row >> 1) * squares.columns + (column >> 1);
      smallest.count[row * columns + column] = 1;
      squares.count[to]!++;
      squares.sums[to * 4]! += red;
      squares.sums[to * 4 + 1]! += green;
      squares.sums[to * 4 + 2]! += blue;
      squares.sums[to * 4 + 3]! += cover;
      squares.squared[to]! += red * red + green * green + blue * blue + cover * cover;
    }
  }
  const all = [squares];
  while (all.length < SMALLEST) {
    squares = joined(squares);
    all.unshift(squares);
  }
  return [...all, smallest];
}

/** Each four squares as one. */
function joined(small: Squares): Squares {
  const large = emptySquares(small.columns / 2, small.rows / 2);
  for (let row = 0, i = 0; row < small.rows; row++) {
    for (let column = 0; column < small.columns; column++, i++) {
      const to = (row >> 1) * large.columns + (column >> 1);
      large.count[to]! += small.count[i]!;
      large.squared[to]! += small.squared[i]!;
      // Written out, being most of what there is to do.
      large.sums[to * 4]! += small.sums[i * 4]!;
      large.sums[to * 4 + 1]! += small.sums[i * 4 + 1]!;
      large.sums[to * 4 + 2]! += small.sums[i * 4 + 2]!;
      large.sums[to * 4 + 3]! += small.sums[i * 4 + 3]!;
    }
  }
  return large;
}

/** How far all that is in each square is from its average: the sum of the squares of the differences. */
const errorsOf = ({ count, sums, squared }: Squares): Float64Array =>
  count.map((many, i) => {
    if (many === 0) return 0;
    let even = 0;
    for (let k = 0; k < 4; k++) even += sums[i * 4 + k]! ** 2;
    return squared[i]! - even / many;
  });

/**
 * Which squares to split, being so many of those that differ the most. A square never differs less in all than one inside
 * it does, so none is chosen before the one it is in, and there is no need to look for the best a step at a time.
 */
function mostDiffering(errors: readonly Float64Array[], splits: number): Uint8Array[] {
  const worth = new Float64Array(errors.reduce((sum, some) => sum + some.length, 0));
  let count = 0;
  for (const some of errors) for (const error of some) if (error > WORTH) worth[count++] = error;
  // The least that is split. Of those that differ by just as much, only as many as there is still room for.
  const least = splits > count ? 0 : splits > 0 ? nthOf(worth.subarray(0, count), count - splits) : Infinity;
  let equal = splits;
  for (let i = 0; i < count; i++) if (worth[i]! > least) equal--;
  return errors.map((some) =>
    Uint8Array.from(some, (error) => (error > WORTH && (error > least || (error === least && equal-- > 0)) ? 1 : 0)),
  );
}

/** What would be at this place if the numbers were sorted, which they are left partly. Much quicker than sorting them. */
export function nthOf(numbers: Float64Array, place: number): number {
  let [low, high] = [0, numbers.length - 1];
  while (low < high) {
    const middle = numbers[(low + high) >> 1]!;
    let [i, j] = [low, high];
    while (i <= j) {
      while (numbers[i]! < middle) i++;
      while (numbers[j]! > middle) j--;
      if (i > j) break;
      const held = numbers[i]!;
      numbers[i++] = numbers[j]!;
      numbers[j--] = held;
    }
    if (place <= j) high = j;
    else if (place >= i) low = i;
    else break;
  }
  return numbers[place]!;
}

/** What the button is drawn from, having no picture: one dot, so that a block of each size is wanted. */
export const DOT: Looked = {
  sample: (x, y) => {
    const shade = Math.hypot(x - 4.7, y - 0.7) < 0.5 ? 0 : 255;
    return { r: shade, g: shade, b: shade, a: 1 };
  },
  perTile: 1,
};
