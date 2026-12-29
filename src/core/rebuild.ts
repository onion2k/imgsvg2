/**
 * One picture made from the tiles of another: which tile goes to each place, and the still picture they make there. A
 * tile takes its colour with it, and its size where that was the settings' doing. All else is the place's own. It can
 * be recoloured as well, some or all of the way to the second picture, for two whose colours have little in common.
 */
import { sampler, type Colour, type Fine, type Pixels, type Sampler } from './image';
import { toLab, toRgb } from './lab';
import { channel, layMosaic, stackedBy, type DrawnTile, type Scene } from './mosaic';
import { seeded } from './random';
import type { Settings } from './settings';
import { sortedBy } from './sort';

/** The longest side the second picture is taken to, or a small first picture would leave it a blur. */
const FINE = 800;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** How a picture is brought to the proportions of the first: its middle alone, or all of it with space round it. */
export type Proportions = 'crop' | 'whole';

/**
 * Where a frame in these proportions begins on a picture, and how many of the picture's pixels go to one of them. It is the
 * largest that keeps within the picture, or the smallest that takes in all of it, and so begins outside it.
 */
export function frameOn(image: Size, width: number, height: number, proportions: Proportions) {
  const pixel = Math[proportions === 'whole' ? 'max' : 'min'](image.width / width, image.height / height);
  return { left: (image.width - width * pixel) / 2, top: (image.height - height * pixel) / 2, pixel };
}

/** The average colour of the outermost pixels of a picture, which is what goes round it. */
export function edgeOf({ width, height, data }: Pixels): Colour {
  let [r, g, b, alpha, many] = [0, 0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    const inside = y > 0 && y < height - 1;
    for (let x = 0; x < width; x += inside ? Math.max(1, width - 1) : 1) {
      const at = (y * width + x) * 4;
      const a = data[at + 3]!;
      r += data[at]! * a;
      g += data[at + 1]! * a;
      b += data[at + 2]! * a;
      alpha += a;
      many++;
    }
  }
  if (!alpha) return { r: 0, g: 0, b: 0, a: 0 };
  return { r: r / alpha, g: g / alpha, b: b / alpha, a: alpha / 255 / many };
}

/** How much of a box is on the picture, from 0 to 1, along one side of it. What hangs off the frame does not count. */
function covered(centre: number, size: number, length: number, from: number): number {
  const [least, end] = [Math.min(1, size), length - from];
  const low = Math.min(end - least, Math.max(from, centre - size / 2));
  const high = Math.max(low + least, Math.min(end, centre + size / 2));
  return Math.max(0, Math.min(high, length) - Math.max(low, 0)) / (high - low);
}

/** A picture read past its edges too, where there is the colour round it, as far as the frame that begins here goes. */
function withRound(sample: Sampler, { width, height }: Size, left: number, top: number, round: Colour): Sampler {
  return (x, y, size) => {
    const part = covered(x, size, width, left) * covered(y, size, height, top);
    if (part <= 0) return round;
    // Where it is magnified, the one pixel there.
    const on = sample(x, y, Math.max(1, size));
    if (part >= 1) return on;
    // By how solid each is, or what is clear would darken the other.
    const [one, other] = [on.a * part, round.a * (1 - part)];
    const a = one + other;
    if (!a) return { r: 0, g: 0, b: 0, a: 0 };
    const mixed = (key: 'r' | 'g' | 'b') => (on[key] * one + round[key] * other) / a;
    return { r: mixed('r'), g: mixed('g'), b: mixed('b'), a };
  };
}

/**
 * The same of a picture that has more pixels, read as it is, with nothing copied: its middle or, where there is a colour to
 * go round it, all of it.
 */
export function middleLike({ sample, ...image }: Fine, like: Size, round?: Colour): Fine {
  const { left, top, pixel } = frameOn(image, like.width, like.height, round ? 'whole' : 'crop');
  const read = round ? withRound(sample, image, left, top, round) : sample;
  return {
    sample: (x, y, size) => read(left + x, top + y, size),
    width: like.width * pixel,
    height: like.height * pixel,
  };
}

/**
 * The middle of a picture, or all of it, in the proportions of another. Its sides are whole times the other's, so that a
 * mosaic of it comes out with exactly the same places.
 */
export function croppedLike(image: Pixels, like: Size, proportions: Proportions = 'crop'): Pixels {
  const times = Math.max(1, Math.round(FINE / Math.max(like.width, like.height)));
  const [width, height] = [like.width * times, like.height * times];
  const { left, top, pixel } = frameOn(image, width, height, proportions);
  const whole = proportions === 'whole';
  // Where it is magnified, the one pixel there.
  const seen = whole ? pixel : Math.max(1, pixel);
  const sample = whole ? withRound(sampler(image), image, left, top, edgeOf(image)) : sampler(image);
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const { r, g, b, a } = sample(left + (x + 0.5) * pixel, top + (y + 0.5) * pixel, seen);
      const at = (y * width + x) * 4;
      data[at] = r;
      data[at + 1] = g;
      data[at + 2] = b;
      data[at + 3] = a * 255;
    }
  }
  return { width, height, data };
}

/** The second picture's own mosaic, whose places the tiles go to. Its shades are left out, as nobody sees them. */
export const laySecond = (image: Pixels, settings: Settings, sample = sampler(image)): Scene =>
  layMosaic(image, { ...settings, variance: 0 }, sample);

/** Fewer than this with the same outline and a tile has too little to choose from, so they go in with the rest. */
const FEW = 100;

/** How many swaps are tried for each place. */
export const TRIES = 500;

/** What is worth what, in putting a tile somewhere: that it is as bright as it should be, its colour, and being near. */
const BRIGHTNESS = 1.5;
const COLOUR = 0.6;
const NEARNESS = 20;

/** So that the swaps are not drawn from the chances the mosaic is. */
const SWAPS = 0x3c6ef372;

export interface Matcher {
  /** For each place of the second mosaic, which tile of the first goes there. It changes as this works. */
  readonly source: Int32Array;
  /** How much of the work is done, from 0 to 1. */
  readonly done: number;
  /** Tries this many more swaps, and says whether all of them have been tried. */
  work(swaps: number): boolean;
}

/** What is asked of a scene's tiles over and over, laid out to be quick to read. */
function measured({ tiles, width }: Scene) {
  const colours = tiles.map(({ r, g, b }) => toLab(r, g, b));
  const rank = new Float64Array(tiles.length);
  sortedBy(
    colours.map((_, i) => i),
    (i) => colours[i]![0],
  ).forEach((i, place) => (rank[i] = (100 * place) / Math.max(1, tiles.length - 1)));
  return {
    rank,
    a: Float64Array.from(colours, ([, a]) => a),
    b: Float64Array.from(colours, ([, , b]) => b),
    x: Float64Array.from(tiles, ({ x }) => x / width),
    y: Float64Array.from(tiles, ({ y }) => y / width),
  };
}

/** The tiles that may change places with each other, as pairs of lists: those of the first, and places of the second. */
function groupsOf(from: Scene, to: Scene): { tiles: number[]; places: number[] }[] {
  const alike = new Map<number | 'fixed' | 'any', { tiles: number[]; places: number[] }>();
  const groupOf = (kind: number | 'fixed' | 'any') => {
    const known = alike.get(kind);
    if (known) return known;
    const fresh = { tiles: [], places: [] };
    alike.set(kind, fresh);
    return fresh;
  };
  // Where a stamp suits its place, being like another says nothing of the tile.
  const kindOf = ({ fixed, stamp }: DrawnTile) => (fixed ? 'fixed' : from.suited || to.suited ? 'any' : stamp);
  from.tiles.forEach((tile, i) => groupOf(kindOf(tile)).tiles.push(i));
  to.tiles.forEach((tile, i) => groupOf(kindOf(tile)).places.push(i));

  const apart: { tiles: number[]; places: number[] }[] = [];
  const rest: { tiles: number[]; places: number[] } = { tiles: [], places: [] };
  const uneven = from.tiles.length !== to.tiles.length;
  for (const [kind, group] of alike) {
    const { tiles, places } = group;
    const enough = kind === 'fixed' ? tiles.length && places.length : Math.min(tiles.length, places.length) >= FEW;
    // Every tile is used once where that can be, so a kind of which there are more in one than the other goes in with
    // the rest, unless there are more tiles in all.
    if (enough && (uneven || tiles.length === places.length)) apart.push(group);
    else {
      for (const tile of tiles) rest.tiles.push(tile);
      for (const place of places) rest.places.push(place);
    }
  }
  // Places with no tile left for them take from all there are.
  if (!rest.tiles.length) rest.tiles = from.tiles.map((_, i) => i);
  if (rest.places.length) apart.push(rest);
  return from.tiles.length ? apart : [];
}

/**
 * Finds a tile for each place. It starts with the darkest tile in the darkest place and so on up, and then tries
 * changing two at a time by chance, keeping what looks more like the second picture. It can be left at any point, and
 * comes to the same in the end however it is cut up.
 */
export function matcher(from: Scene, to: Scene, seed: number): Matcher {
  const [has, wants] = [measured(from), measured(to)];
  const source = new Int32Array(from.tiles.length ? to.tiles.length : 0);
  /** Every place, group by group, and where the group of each starts and ends. */
  const order = new Int32Array(source.length);
  const starts = new Int32Array(source.length);
  const ends = new Int32Array(source.length);
  let filled = 0;
  for (const { tiles, places } of groupsOf(from, to)) {
    const ranked = sortedBy(tiles, (i) => has.rank[i]!);
    const [start, end] = [filled, filled + places.length];
    const each = (ranked.length - 1) / Math.max(1, places.length - 1);
    sortedBy(places, (i) => wants.rank[i]!).forEach((place, i) => {
      source[place] = ranked[Math.round(i * each)]!;
      order[filled] = place;
      starts[filled] = start;
      ends[filled] = end;
      filled++;
    });
  }

  const cost = (tile: number, place: number): number => {
    const rank = has.rank[tile]! - wants.rank[place]!;
    const a = has.a[tile]! - wants.a[place]!;
    const b = has.b[tile]! - wants.b[place]!;
    const x = has.x[tile]! - wants.x[place]!;
    const y = has.y[tile]! - wants.y[place]!;
    return BRIGHTNESS * rank * rank + COLOUR * (a * a + b * b) + NEARNESS * (x * x + y * y);
  };
  const random = seeded(seed ^ SWAPS);
  const all = source.length * TRIES;
  let left = all;
  return {
    source,
    get done() {
      return all ? 1 - left / all : 1;
    },
    work(swaps) {
      const now = Math.min(left, swaps);
      for (let i = 0; i < now; i++) {
        const at = Math.floor(random() * order.length);
        const start = starts[at]!;
        const [one, other] = [order[at]!, order[start + Math.floor(random() * (ends[at]! - start))]!];
        const [tile, second] = [source[one]!, source[other]!];
        if (cost(tile, one) + cost(second, other) <= cost(second, one) + cost(tile, other)) continue;
        source[one] = second;
        source[other] = tile;
      }
      left -= now;
      return left === 0;
    },
  };
}

export interface Rebuilt {
  readonly scene: Scene;
  /** Which tile of the first mosaic each of the scene's is. */
  readonly source: Int32Array;
}

/** How light a tile is matters more than its colour, so by halfway it is as light or dark as the second picture. */
export const lightened = (recolour: number): number => Math.min(1, 2 * recolour);

/** A tile's colour, this far on its way to what it would be in the second picture. It keeps its own shade. */
function recoloured(tile: DrawnTile, there: DrawnTile, recolour: number): Pick<DrawnTile, 'r' | 'g' | 'b'> {
  const { r, g, b, shade } = tile;
  if (recolour <= 0) return { r, g, b };
  const wanted = { r: channel(there.r + shade), g: channel(there.g + shade), b: channel(there.b + shade) };
  if (recolour >= 1) return wanted;
  const [has, wants] = [toLab(r, g, b), toLab(wanted.r, wanted.g, wanted.b)];
  const mixed = has.map((part, i) => part + (wants[i]! - part) * (i === 0 ? lightened(recolour) : recolour));
  const [red, green, blue] = toRgb(mixed[0]!, mixed[1]!, mixed[2]!);
  return { r: red, g: green, b: blue };
}

/**
 * The second mosaic's places, each with the tile found for it, recoloured from 0, its own colour, to 1, that of the
 * second picture. A size that says how light a tile is goes with how light it has become.
 */
export function rebuilt(from: Scene, to: Scene, source: Int32Array, recolour = 0): Rebuilt {
  const sized = (own: number, wanted: number) => (recolour <= 0 ? own : own + (wanted - own) * lightened(recolour));
  const tiles = Array.from(source, (tile, place): DrawnTile => {
    const own = from.tiles[tile]!;
    const there = to.tiles[place]!;
    const moved = {
      ...there,
      ...recoloured(own, there, recolour),
      a: own.a + (there.a - own.a) * recolour,
      shade: own.shade,
    };
    if (there.fixed) return moved;
    if (there.set === undefined) return { ...moved, scale: sized(own.scale, there.scale) };
    const set = sized(own.set ?? 1, there.set);
    return { ...moved, scale: (there.scale / there.set) * set, set };
  });
  const places = tiles.map((_, i) => i);
  const by = stackedBy(to.stacked);
  const order = to.stacked ? sortedBy(places, (i) => by(tiles[i]!)) : places;
  return { scene: { ...to, tiles: order.map((i) => tiles[i]!) }, source: Int32Array.from(order, (i) => source[i]!) };
}

/**
 * For each place of one picture made from the first one's tiles, where its tile is in another made from the same: the
 * nearest place, where it is in several, and less than 0 where it is in none.
 */
export function between(one: Rebuilt, other: Rebuilt): Int32Array {
  // The places of each tile as a chain: the last there is, and from each the one before it. A list to each tile would be
  // tens of thousands of lists, made as the tiles are about to move.
  const most = one.source.reduce((least, tile) => Math.max(least, tile), -1);
  const lasts = new Int32Array(most + 1).fill(-1);
  const before = new Int32Array(one.source.length);
  one.source.forEach((tile, place) => {
    before[place] = lasts[tile]!;
    lasts[tile] = place;
  });
  return other.source.map((tile, i) => {
    let nearest = lasts[tile] ?? -1;
    if (nearest < 0 || before[nearest]! < 0) return nearest;
    const { x, y } = other.scene.tiles[i]!;
    const farOf = (place: number) => Math.hypot(one.scene.tiles[place]!.x - x, one.scene.tiles[place]!.y - y);
    for (let place = before[nearest]!; place >= 0; place = before[place]!)
      if (farOf(place) <= farOf(nearest)) nearest = place;
    return nearest;
  });
}
