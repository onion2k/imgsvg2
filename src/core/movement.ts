/** The tiles on their way from one picture to the next, and round them all: where each is at any moment of it. */
import type { DrawnTile, Scene } from './mosaic';
import { seeded } from './random';
import type { Rebuilt } from './rebuild';
import { stampMarkup, type Stamp } from './stamp';

export type MovementId = 'sweep' | 'swirl' | 'scatter' | 'flip';

export const MOVEMENTS: Record<MovementId, string> = {
  sweep: 'Sweep',
  swirl: 'Swirl',
  scatter: 'Scatter',
  flip: 'Flip',
};

export type WayId =
  | 'left'
  | 'right'
  | 'top'
  | 'bottom'
  | 'top-left'
  | 'top-right'
  | 'bottom-left'
  | 'bottom-right'
  | 'out'
  | 'out-clockwise'
  | 'in'
  | 'in-clockwise'
  | 'chance';

const SIDES = {
  left: 'From the left',
  right: 'From the right',
  top: 'From the top',
  bottom: 'From the bottom',
  'top-left': 'From the top left',
  'top-right': 'From the top right',
  'bottom-left': 'From the bottom left',
  'bottom-right': 'From the bottom right',
} as const;

/** The ways each movement can go, the first of which is the usual one. */
export const WAYS: Record<MovementId, Partial<Record<WayId, string>>> = {
  sweep: SIDES,
  swirl: {
    out: 'Outwards, anticlockwise',
    'out-clockwise': 'Outwards, clockwise',
    in: 'Inwards, anticlockwise',
    'in-clockwise': 'Inwards, clockwise',
  },
  scatter: { chance: 'All over' },
  flip: { ...SIDES, out: 'Outwards', in: 'Inwards', chance: 'All over' },
};

/** All there is to say about how the tiles go to a picture. */
export interface Path {
  readonly movement: MovementId;
  readonly way: WayId;
  /** How much of the crossing each tile is on its way for, in hundredths: at 100 they all go at once. */
  readonly spread: number;
  /** How far the most curved path goes to one side, in hundredths of its length. */
  readonly curve: number;
  /** How many whole turns a tile makes on its way or, where it flips, how many more times it goes round. */
  readonly spin: number;
}

/** The way through several pictures: from the first to each of the others, and home again. */
export interface Route {
  /** How the tiles come to each picture after the first. They go home from the last with the motion they came to it with. */
  readonly paths: readonly Path[];
  /** How long they take to cross, and how long each picture stands, in seconds. */
  readonly duration: number;
  readonly pause: number;
  /** Whether it goes home and round again, or ends at the last picture. */
  readonly loops: boolean;
}

export const TIMES: Omit<Route, 'paths'> = { duration: 3.6, pause: 1.2, loops: true };

export const MOTION_LIMITS = {
  duration: { min: 1, max: 10, step: 0.1 },
  pause: { min: 0, max: 5, step: 0.1 },
  spread: { min: 10, max: 100, step: 1 },
  curve: { min: 0, max: 100, step: 1 },
  spin: { min: 0, max: 3, step: 1 },
} as const;

/** What suits each movement, and would make another look like something else. */
const SUITS: Record<MovementId, Pick<Path, 'way' | 'spread' | 'curve'>> = {
  sweep: { way: 'left', spread: 32, curve: 8 },
  swirl: { way: 'out', spread: 43, curve: 45 },
  scatter: { way: 'chance', spread: 50, curve: 13 },
  flip: { way: 'left', spread: 25, curve: 0 },
};

/** A movement as it is until it is told otherwise. What does not belong to one movement is kept from the last. */
export const usual = (movement: MovementId, { spin }: Pick<Path, 'spin'> = { spin: 0 }): Path => ({
  movement,
  ...SUITS[movement],
  spin,
});

/** The whole of a path as a word, to tell it from others. */
export const pathOf = ({ movement, way, spread, curve, spin }: Path): string =>
  [movement, way, spread, curve, spin].join(' ');

/** Which way a wave goes, each way being the more of 1 the more it goes along that than the other. */
const WAVES: Partial<Record<WayId, readonly [x: number, y: number]>> = {
  left: [0.8, 0.2],
  right: [-0.8, 0.2],
  top: [0.2, 0.8],
  bottom: [0.2, -0.8],
  'top-left': [0.5, 0.5],
  'top-right': [-0.5, 0.5],
  'bottom-left': [0.5, -0.5],
  'bottom-right': [-0.5, -0.5],
};

/** When a tile sets off, from 0 for the first to 1 for the last, by where it is, from 0 to 1 each way, and its luck. */
function orderOf(way: WayId): (x: number, y: number, luck: number) => number {
  const wave = WAVES[way];
  if (wave) {
    const [across, down] = wave;
    const along = (part: number, weight: number) => Math.abs(weight) * (weight < 0 ? 1 - part : part);
    return (x, y, luck) => (0.62 * (along(x, across) + along(y, down)) + 0.06 * luck) / 0.68;
  }
  if (way === 'chance') return (_x, _y, luck) => luck;
  const inwards = way.startsWith('in');
  return (x, y, luck) => {
    const far = Math.min(1, Math.hypot(x - 0.5, y - 0.5) * Math.SQRT2);
    return (0.45 * (inwards ? 1 - far : far) + 0.12 * luck) / 0.57;
  };
}

/** Which way a tile tips over, as a length of 1: the way the wave goes, so that it seems to be what turns it. */
function tipOf(way: WayId): (x: number, y: number) => { x: number; y: number } {
  const wave = WAVES[way];
  if (wave) {
    const [x, y] = wave.map((part) => (Math.abs(part) < 0.5 ? 0 : Math.sign(part)));
    const far = Math.hypot(x!, y!);
    return () => ({ x: x! / far, y: y! / far });
  }
  if (way === 'chance') return () => ({ x: 1, y: 0 });
  return (x, y) => {
    const far = Math.hypot(x, y);
    return far < 1e-6 ? { x: 1, y: 0 } : { x: x / far, y: y / far };
  };
}

/** How much larger a tile is halfway, where it has a third of the picture or more to cross. */
const LIFTS = 0.35;

/** So that the paths are not drawn from the chances the mosaic is. */
const PATHS = 0x1b873593;

/**
 * How long the pictures stand, the tiles take to cross, and the two are together, in milliseconds: whole ones, for any
 * tenth of a second.
 */
function timesOf({ duration, pause }: Route) {
  const [stands, crosses] = [pause * 1000, duration * 1000];
  return { stands, crosses, step: stands + crosses };
}

/** All the way round, in milliseconds. */
const roundOf = (route: Route): number => (route.paths.length + 1) * timesOf(route).step;

/** How long it is, in milliseconds: all the way round or, where it is to end at the last picture, only so far. */
export const lengthOf = (route: Route): number => roundOf(route) - (route.loops ? 0 : timesOf(route).crosses);

/** When the tiles set off from a picture, counted from 0, in milliseconds. */
export function startsOf(route: Route, picture: number): number {
  const { stands, step } = timesOf(route);
  return picture * step + stands;
}

/**
 * Which moment it is, so long after the start. A whole number is a picture standing, 0 being the first, and what lies
 * between two is the way from the one to the other. After the last comes the way home.
 */
export function momentAt(elapsed: number, route: Route): number {
  const { stands, crosses, step } = timesOf(route);
  const now = elapsed % roundOf(route);
  const picture = Math.floor(now / step);
  return picture + Math.max(0, (now - picture * step - stands) / crosses);
}

/** How long after the start it is under other times, for the tiles to be where they are and going the same way. */
export function retimed(elapsed: number, was: Route, now: Route): number {
  const [old, fresh] = [timesOf(was), timesOf(now)];
  const round = elapsed % roundOf(was);
  const picture = Math.floor(round / old.step);
  const since = round - picture * old.step;
  const within =
    since < old.stands
      ? (since / old.stands) * fresh.stands
      : fresh.stands + ((since - old.stands) / old.crosses) * fresh.crosses;
  return picture * fresh.step + within;
}

/**
 * How long after the start it is a little later, and whether that comes to the end, where it has one. One that is told
 * to end while it is on its way home goes on round, and ends the next time.
 */
export function onwards(
  elapsed: number,
  by: number,
  route: Route,
): { readonly elapsed: number; readonly over: boolean } {
  const end = lengthOf(route);
  const later = elapsed + by;
  return { elapsed: later % roundOf(route), over: !route.loops && elapsed < end && later >= end };
}

/** Between which two of so many pictures a moment is, and how far from the one to the other, from 0 to 1. */
export function stepAt(
  moment: number,
  pictures: number,
): { readonly from: number; readonly to: number; readonly part: number } {
  if (moment <= 0 || moment >= pictures) return { from: 0, to: 1, part: 0 };
  const last = pictures - 1;
  // Home is a crossing like any other. Were it the way there run backwards, its wave would go against its direction.
  if (moment > last) return { from: last, to: 0, part: moment - last };
  const to = Math.ceil(moment);
  return { from: to - 1, to, part: moment - (to - 1) };
}

/** The stamps of two scenes together, so that both can be drawn without making them again. */
export interface Joined {
  /** The first's, as they were numbered, and then those that only the second has. */
  readonly stamps: readonly Stamp[];
  /** Which of these each of the second's is. */
  readonly numbers: readonly number[];
}

export function joined(from: Scene, to: Scene): Joined {
  const known = new Map<string, number>();
  const stamps = [...from.stamps];
  const look = (stamp: Stamp) => stampMarkup(stamp, '');
  from.stamps.forEach((stamp, i) => known.set(look(stamp), known.get(look(stamp)) ?? i));
  // In the same place where it is the same, since a shape may have two stamps alike.
  const numbers = to.stamps.map((stamp, i) => {
    const seen = look(stamp);
    if (from.stamps[i] && look(from.stamps[i]) === seen) return i;
    const number = known.get(seen) ?? stamps.push(stamp) - 1;
    known.set(seen, number);
    return number;
  });
  return { stamps, numbers };
}

/** By the longer side: by its area, a thin piece of a line would swell to pass for a thick one. */
const sizeOf = (stamp: Stamp): number =>
  (stamp.kind === 'text' ? stamp.size : Math.max(stamp.box.width, stamp.box.height)) || 1;

const eased = (part: number): number => (part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2);
/** One that starts outside the picture would otherwise set off too late to be there by the end. */
const inside = (part: number): number => Math.min(1, Math.max(0, part));
const between = (from: number, to: number, part: number): number => from + (to - from) * part;

/** A colour that changes does so as evenly as the tile moves. */
function tint(now: Live, from: DrawnTile, to: DrawnTile, part: number): void {
  now.r = Math.round(between(from.r, to.r, part));
  now.g = Math.round(between(from.g, to.g, part));
  now.b = Math.round(between(from.b, to.b, part));
  now.a = between(from.a, to.a, part);
}

type Live = { -readonly [K in keyof DrawnTile]: DrawnTile[K] };

interface Mover {
  /** For one that comes from nowhere, what it will be, of no size. */
  readonly from: DrawnTile;
  /** Nowhere, for one that is left over and shrinks away. */
  readonly to: DrawnTile | undefined;
  readonly leaves: number;
  readonly bends: number;
  readonly lifts: number;
  /** How far it turns: the short way round, and then as often as it is to spin. */
  readonly turns: number;
  /** Rewritten at every moment, as there can be 60,000 of them to a frame. */
  readonly now: Live;
}

/** Chance for a place, the same in both pictures however many tiles each has. */
function luckAt({ x, y }: DrawnTile, seed: number): number {
  let mixed = Math.imul(Math.round(x * 16) ^ seed, 0x9e3779b1) ^ Math.imul(Math.round(y * 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 2 ** 32;
}

interface Flipper {
  readonly tile: DrawnTile;
  readonly leaves: number;
  readonly way: { readonly x: number; readonly y: number };
  /** Rewritten at every moment, with the tile narrowed. */
  readonly now: Live & { tip: { x: number; y: number } };
}

/**
 * Every tile turning over where it is, with the second picture on its back. Nothing goes from one place to another, so
 * each picture's tiles are seen to by themselves: they show while their own side is up. Two in one place turn as one, as
 * where it is says when.
 */
function flipping(
  from: Scene,
  scene: Scene,
  numbers: readonly number[],
  { way, spread, spin }: Path,
  seed: number,
): (moment: number) => readonly DrawnTile[] {
  const lasts = spread / 100;
  const [order, tips] = [orderOf(way), tipOf(way)];
  const { width, height } = from;
  const flipper = (tile: DrawnTile): Flipper => {
    const [x, y] = [inside(tile.x / width), inside(tile.y / height)];
    return {
      tile,
      leaves: (1 - lasts) * order(x, y, luckAt(tile, seed ^ PATHS)),
      way: tips(tile.x - width / 2, tile.y - height / 2),
      now: { ...tile, tip: { x: 0, y: 0 } },
    };
  };
  const ends = scene.tiles.map((tile): DrawnTile => ({ ...tile, stamp: numbers[tile.stamp]! }));
  const [fronts, backs] = [from.tiles, ends].map((tiles) => tiles.filter(({ fixed }) => !fixed).map(flipper));
  const [oldDot, newDot] = [from.tiles, ends].map((tiles) => tiles.find(({ fixed }) => fixed));
  // Where only one of the pictures has one, it comes out of nothing or goes into it.
  const [dotFrom, dotTo] = [oldDot ?? (newDot && { ...newDot, a: 0 }), newDot ?? (oldDot && { ...oldDot, a: 0 })];
  const dot = dotTo && { ...dotTo };
  // Once over, and as many whole turns more as it is to spin.
  const halves = 1 + 2 * spin;

  const tiles: DrawnTile[] = [];
  const add = ({ tile, leaves, way: { x, y }, now }: Flipper, moment: number, back: boolean) => {
    const part = (moment - leaves) / lasts;
    if (part <= 0 || part >= 1) {
      if (part >= 1 === back) tiles.push(tile);
      return;
    }
    // Slow to start and to stop, and no quicker between than it need be, or the edge would go by unseen.
    const turned = (halves * (1 - Math.cos(Math.PI * part))) / 2;
    if (Math.floor(turned + 0.5) % 2 === (back ? 0 : 1)) return;
    const narrowed = Math.sqrt(1 - Math.abs(Math.cos(Math.PI * turned)));
    now.tip.x = x * narrowed;
    now.tip.y = y * narrowed;
    tiles.push(now);
  };
  return (moment) => {
    if (moment <= 0) return from.tiles;
    if (moment >= 1) return ends;
    tiles.length = 0;
    for (const one of fronts!) add(one, moment, false);
    for (const one of backs!) add(one, moment, true);
    // It lies over the smallest tiles, which must not show, so it only changes colour.
    if (dot) {
      tint(dot, dotFrom!, dotTo, eased(moment));
      tiles.push(dot);
    }
    return tiles;
  };
}

/**
 * The tiles at any moment, from 0 to 1, in drawing order: those on their way lie over those that are still. What it
 * gives is good until it is next asked. The stamps are the joined ones. Where a tile comes from may be nowhere, said as
 * less than 0: it grows where it is to be, as those with nowhere to go shrink.
 */
export function moving(
  from: Scene,
  { scene, source }: Rebuilt,
  { stamps, numbers }: Joined,
  motion: Path,
  seed: number,
): (moment: number) => readonly DrawnTile[] {
  if (motion.movement === 'flip') return flipping(from, scene, numbers, motion, seed);
  const { way, spin } = motion;
  const lasts = motion.spread / 100;
  const order = orderOf(way);
  // In a swirl they all bend one way, and otherwise each to its own side.
  const swirls = motion.movement === 'swirl' ? (way.endsWith('-clockwise') ? -1 : 1) : undefined;
  const bends = (luck: number) => (motion.curve / 100) * (swirls ?? 2 * luck - 1);
  const { width, height } = from;
  const random = seeded(seed ^ PATHS);
  const lucks = from.tiles.map(() => random());
  const sizes = stamps.map(sizeOf);
  const ends = scene.tiles.map((tile): DrawnTile => ({ ...tile, stamp: numbers[tile.stamp]! }));

  const mover = (i: number, to: DrawnTile | undefined): Mover => {
    // What never changes its size grows solid instead.
    const tile = from.tiles[i] ?? { ...to!, ...(to!.fixed ? { a: 0 } : { scale: 0 }) };
    const luck = lucks[i] ?? luckAt(tile, seed ^ PATHS);
    const far = to ? Math.hypot(to.x - tile.x, to.y - tile.y) / width : 0;
    return {
      from: tile,
      to,
      // The same for all that one tile parts into, so that they set off together.
      leaves: (1 - lasts) * order(inside(tile.x / width), inside(tile.y / height), luck),
      bends: bends(luck),
      lifts: LIFTS * Math.min(1, far * 3),
      turns: 360 * spin + (to ? ((((to.turn ?? 0) - (tile.turn ?? 0)) % 360) + 540) % 360 - 180 : 0), // prettier-ignore
      now: { ...tile },
    };
  };
  const movers = ends.map((to, i) => mover(source[i]!, to));
  /** The first to be made of each of the first picture's tiles stands for it until it sets off. */
  const standing: (Mover | undefined)[] = from.tiles.map(() => undefined);
  movers.forEach((one, i) => {
    if (source[i]! >= 0) standing[source[i]!] ??= one;
  });
  const left = standing.map((one, i) => one ?? mover(i, undefined));
  const all = [...movers, ...left.filter(({ to }) => !to)];

  const put = ({ from: old, to, bends: bend, lifts, turns, now }: Mover, part: number): Live => {
    const e = eased(part);
    if (spin || old.turn !== undefined || to?.turn !== undefined) now.turn = (old.turn ?? 0) + turns * e;
    if (!to) {
      now.scale = old.scale * (1 - e);
      return now;
    }
    tint(now, old, to, e);
    const [dx, dy] = [to.x - old.x, to.y - old.y];
    const aside = Math.sin(Math.PI * e) * bend;
    now.x = old.x + dx * e - dy * aside;
    now.y = old.y + dy * e + dx * aside;
    now.stamp = part < 0.5 ? old.stamp : to.stamp;
    // By how large it looks, or one that changes its outline on the way would jump in size.
    const size = between(old.scale * sizes[old.stamp]!, to.scale * sizes[to.stamp]!, e);
    now.scale = (size / sizes[now.stamp]!) * (1 + lifts * Math.sin(Math.PI * part));
    return now;
  };

  const tiles: DrawnTile[] = [];
  return (moment) => {
    if (moment <= 0) return from.tiles;
    if (moment >= 1) return ends;
    tiles.length = 0;
    const partOf = (one: Mover) => (moment - one.leaves) / lasts;
    for (const one of left) if (!one.from.fixed && partOf(one) <= 0) tiles.push(one.from);
    for (const one of movers) if (!one.to!.fixed && partOf(one) >= 1) tiles.push(one.to!);
    for (const { from: old, to, now } of movers) {
      if (!to!.fixed) continue;
      // It goes nowhere, so its colour takes all the time there is.
      if (old.fixed) tint(now, old, to!, eased(moment));
      tiles.push(old.fixed ? now : to!);
    }
    for (const { from: old, to, now } of left) {
      if (!old.fixed || to) continue;
      now.a = old.a * (1 - eased(moment));
      tiles.push(now);
    }
    for (const one of all) {
      const part = partOf(one);
      if (part > 0 && part < 1 && !one.from.fixed) tiles.push(put(one, part));
    }
    return tiles;
  };
}
