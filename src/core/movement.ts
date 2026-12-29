/** The tiles on their way from one picture to the next, and round them all: where each is at any moment of it. */
import type { DrawnTile, Scene } from './mosaic';
import { seeded } from './random';
import type { Rebuilt } from './rebuild';
import { stampMarkup, type Stamp } from './stamp';
import { staying } from './staying';

/** Those in which every tile stays where it is, the calm ones, and those in which tiles go somewhere or turn over. */
export type StayingId = 'fade' | 'wash' | 'speckle' | 'shrink' | 'light';
export type MovementId = StayingId | 'sweep' | 'swirl' | 'scatter' | 'flip';

export const MOVEMENTS: Record<MovementId, string> = {
  fade: 'Fade',
  wash: 'Wash',
  speckle: 'Speckle',
  shrink: 'Shrink',
  light: 'By light',
  sweep: 'Sweep',
  swirl: 'Swirl',
  scatter: 'Scatter',
  flip: 'Flip',
};

const STAYS: Record<StayingId, true> = { fade: true, wash: true, speckle: true, shrink: true, light: true };
export const stays = (movement: MovementId): movement is StayingId => movement in STAYS;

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
  | 'chance'
  | 'dark'
  | 'bright';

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
  fade: { chance: 'All together' },
  wash: { ...SIDES, out: 'Outwards', in: 'Inwards' },
  speckle: { chance: 'All over' },
  shrink: { ...SIDES, out: 'Outwards', in: 'Inwards', chance: 'All over' },
  light: { dark: 'Dark first', bright: 'Bright first' },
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

/** The way through the pictures: from the first to each of the others, and home again. */
export interface Route {
  /** How the tiles come to each picture after the first. They go home from the last with the motion they came to it with. */
  readonly paths: readonly Path[];
  /**
   * How the first picture comes from nothing, and the last goes to nothing, where they do: there is then a stop with
   * nothing in it after the last.
   */
  readonly build?: Path | undefined;
  /** How long they take to cross, and how long each picture stands, in seconds. */
  readonly duration: number;
  readonly pause: number;
  /**
   * The times a picture has of its own, in seconds: the first's, and so on. What one does not say is the time they
   * have in common. A pause of 0 is one of its own.
   */
  readonly own?: readonly { readonly duration?: number | undefined; readonly pause?: number | undefined }[] | undefined;
  /** How long each picture stands instead, in milliseconds, where it is another time: the first, and so on. */
  readonly stays?: readonly (number | undefined)[] | undefined;
  /** Whether it goes home and round again, or ends at the last picture. */
  readonly loops: boolean;
}

export const TIMES: Omit<Route, 'paths' | 'build' | 'stays' | 'own'> = { duration: 3.6, pause: 1.2, loops: true };

export const MOTION_LIMITS = {
  duration: { min: 1, max: 10, step: 0.1 },
  pause: { min: 0, max: 5, step: 0.1 },
  spread: { min: 10, max: 100, step: 1 },
  curve: { min: 0, max: 100, step: 1 },
  spin: { min: 0, max: 3, step: 1 },
} as const;

/** What suits each movement, and would make another look like something else. */
const SUITS: Record<MovementId, Pick<Path, 'way' | 'spread' | 'curve'>> = {
  fade: { way: 'chance', spread: 100, curve: 0 },
  wash: { way: 'left', spread: 45, curve: 0 },
  speckle: { way: 'chance', spread: 22, curve: 0 },
  shrink: { way: 'left', spread: 30, curve: 0 },
  light: { way: 'dark', spread: 40, curve: 0 },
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

/**
 * When a tile sets off, from 0 for the first to 1 for the last, by where it is, from 0 to 1 each way, and its luck.
 * By light it is not where it is that says so, and `staying` sees to that.
 */
export function orderOf(way: WayId): (x: number, y: number, luck: number) => number {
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
export function tipOf(way: WayId): (x: number, y: number) => { x: number; y: number } {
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
export const LIFTS = 0.35;

/** So that the paths are not drawn from the chances the mosaic is. */
export const PATHS = 0x1b873593;

/** How long there is nothing to see between going and coming, in milliseconds: a breath, however long the pictures stand. */
const EMPTY = 250;

/** Whole milliseconds, for any tenth of a second, whatever it is as a binary fraction. */
const inMs = (seconds: number): number => Math.round(seconds * 1000);

/** How long a picture stands at a time, by its own pause or the common one, in milliseconds. */
export const pauseOf = ({ own, pause }: Route, picture: number): number => inMs(own?.[picture]?.pause ?? pause);

/** How long the crossing that comes to a picture takes, in milliseconds. */
const durationOf = ({ own, duration }: Route, picture: number): number => inMs(own?.[picture]?.duration ?? duration);

/** A stop on the way round and the crossing from it, in milliseconds. */
interface Lap {
  /** Which picture it is or, one past the last of them, that it is the stop with nothing in it. */
  readonly stop: number;
  readonly at: number;
  readonly stands: number;
  readonly crosses: number;
  /** The stop that the crossing goes to, and the picture whose time it takes. */
  readonly to: number;
  readonly whose: number;
}

/** All the stops, in the order they are come to. */
function lapsOf(route: Route): Lap[] {
  const { paths, build, stays, loops } = route;
  const none = paths.length + 1;
  // One by itself has nowhere to go, and stands for all the time there is.
  if (!build && !paths.length) {
    const stands = stays?.[0] ?? pauseOf(route, 0) + durationOf(route, 0);
    return [{ stop: 0, at: 0, stands, crosses: 0, to: 0, whose: 0 }];
  }
  const pictures = Array.from({ length: none }, (_, stop) => stop);
  // Round and round starts on a picture, for a video to be known by. One that ends there starts from nothing.
  const stops = !build ? pictures : loops ? [...pictures, none] : [none, ...pictures];
  let at = 0;
  return stops.map((stop, i) => {
    const to = stops[(i + 1) % stops.length]!;
    // A crossing's time is that of the picture it comes to, as its motion is: the way home has the last's. Where they
    // are built, the way to nothing and the way from it both have the first's.
    const whose = to === none ? 0 : to || (build ? 0 : paths.length);
    const stands = stop === none ? EMPTY : (stays?.[stop] ?? pauseOf(route, stop));
    const lap = { stop, at, stands, crosses: durationOf(route, whose), to, whose };
    at += lap.stands + lap.crosses;
    return lap;
  });
}

const endOf = ({ at, stands, crosses }: Lap): number => at + stands + crosses;

/** All the way round, in milliseconds. */
const roundOf = (route: Route): number => endOf(lapsOf(route).at(-1)!);

/** Which lap it is, so long after the start, and how far into it. */
function lapAt(elapsed: number, laps: readonly Lap[]): { readonly lap: Lap; readonly since: number } {
  const now = elapsed % endOf(laps.at(-1)!);
  const lap = laps.findLast(({ at }) => at <= now)!;
  return { lap, since: now - lap.at };
}

/** How long it is, in milliseconds: all the way round or, where it is to end at the last picture, only so far. */
export const lengthOf = (route: Route): number => roundOf(route) - (route.loops ? 0 : lapsOf(route).at(-1)!.crosses);

/** When the tiles set off from a picture, or from nothing, counted from 0, in milliseconds. */
export function startsOf(route: Route, stop: number): number {
  const { at, stands } = lapsOf(route).find((lap) => lap.stop === stop)!;
  return at + stands;
}

/** The same, but when it begins to stand. */
export const arrivesAt = (route: Route, stop: number): number => lapsOf(route).find((lap) => lap.stop === stop)!.at;

/** One stretch of the way round: a picture standing, or the crossing from one stop to the next. */
export interface Span {
  readonly kind: 'stop' | 'crossing';
  /** When it begins, and how long it lasts, in milliseconds. */
  readonly at: number;
  readonly lasts: number;
  /** The stop that stands, or that is being gone to. One past the last picture is the stop with nothing in it. */
  readonly stop: number;
  /** The picture whose time it is: nobody's, for the stop with nothing in it. */
  readonly whose: number | undefined;
}

/**
 * The stops and crossings in the order they are seen, each beginning as the one before ends, and together as long as
 * `lengthOf` says. It is made from the laps the video goes by, so that what is drawn from it cannot differ from it.
 */
export function spansOf(route: Route): readonly Span[] {
  const laps = lapsOf(route);
  return laps.flatMap(({ stop, at, stands, crosses, to, whose }, i): Span[] => {
    const still: Span = { kind: 'stop', at, lasts: stands, stop, whose: stop > route.paths.length ? undefined : stop };
    // One by itself has nowhere to go, and one that ends does not take its last crossing.
    if (laps.length === 1 || (!route.loops && i === laps.length - 1)) return [still];
    return [still, { kind: 'crossing', at: at + stands, lasts: crosses, stop: to, whose }];
  });
}

/** A picture that is in sight, and how long after it began to stand it is. */
export interface InSight {
  readonly picture: number;
  /** Less than nothing while its tiles are on their way to it, and more than it stands for as they leave. */
  readonly since: number;
  readonly stands: number;
  /** How long its tiles take to come, and to go: nothing, where they do not. */
  readonly comes: number;
  readonly goes: number;
}

/** What is in sight so long after the start: the picture that stands or, on the way from one to another, both. */
export function inSightAt(elapsed: number, route: Route): readonly InSight[] {
  const laps = lapsOf(route);
  // One that ends does so where it is, and not back at the start.
  const last = laps.at(-1)!;
  const over = !route.loops && elapsed >= lengthOf(route);
  const { lap, since } = over ? { lap: last, since: last.stands } : lapAt(elapsed, laps);
  const at = laps.indexOf(lap);
  const moves = laps.length > 1;
  const seen = (which: number, after: number): InSight => {
    const { stop, stands, crosses } = laps[which]!;
    // What brought it is the crossing from the stop before, which in a loop may be the last of all.
    const before = laps[(which + laps.length - 1) % laps.length]!;
    return {
      picture: stop,
      since: after,
      stands,
      comes: moves && (route.loops || which > 0) ? before.crosses : 0,
      goes: moves && (route.loops || which < laps.length - 1) ? crosses : 0,
    };
  };
  const now = [seen(at, since)];
  if (since > lap.stands) now.push(seen((at + 1) % laps.length, since - lap.stands - lap.crosses));
  return now.filter(({ picture }) => picture <= route.paths.length);
}

/**
 * Which moment it is, so long after the start. A whole number is a picture standing, 0 being the first, and what lies
 * between two is the way from the one to the other. After the last comes the way home, by way of nothing where they are
 * built: that is then a whole number too, one past the last.
 */
export function momentAt(elapsed: number, route: Route): number {
  const { lap, since } = lapAt(elapsed, lapsOf(route));
  return lap.stop + Math.max(0, (since - lap.stands) / lap.crosses);
}

/** How long after the start it is by another route, for the tiles to be where they are and going the same way. */
export function retimed(elapsed: number, was: Route, now: Route): number {
  const { lap: old, since } = lapAt(elapsed, lapsOf(was));
  const fresh = lapsOf(now).find(({ stop }) => stop === old.stop);
  // Nothing is no longer come to, and the first picture is what came of it.
  if (!fresh) return 0;
  const within =
    since < old.stands
      ? (since / old.stands) * fresh.stands
      : fresh.stands + ((since - old.stands) / old.crosses) * fresh.crosses;
  return fresh.at + within;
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

/**
 * Between which two of so many pictures a moment is, and how far from the one to the other, from 0 to 1. Where they are
 * built, one past the last is the stop with nothing in it.
 */
export function stepAt(
  moment: number,
  pictures: number,
  builds = false,
): { readonly from: number; readonly to: number; readonly part: number } {
  const last = pictures - 1 + (builds ? 1 : 0);
  if (moment <= 0 || moment >= last + 1) return { from: 0, to: 1, part: 0 };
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
export const sizeOf = (stamp: Stamp): number =>
  (stamp.kind === 'text' ? stamp.size : Math.max(stamp.box.width, stamp.box.height)) || 1;

export const eased = (part: number): number => (part < 0.5 ? 4 * part ** 3 : 1 - (2 - 2 * part) ** 3 / 2);
/** One that starts outside the picture would otherwise set off too late to be there by the end. */
export const inside = (part: number): number => Math.min(1, Math.max(0, part));
export const between = (from: number, to: number, part: number): number => from + (to - from) * part;

/** A colour that changes does so as evenly as the tile moves. */
function tint(now: Live, from: DrawnTile, to: DrawnTile, part: number): void {
  now.r = Math.round(between(from.r, to.r, part));
  now.g = Math.round(between(from.g, to.g, part));
  now.b = Math.round(between(from.b, to.b, part));
  now.a = between(from.a, to.a, part);
}

export type Live = { -readonly [K in keyof DrawnTile]: DrawnTile[K] };

/** A tile as it has become, all but where it is: the picture may be going by under it. */
export function refresh(now: Live, tile: DrawnTile): void {
  now.r = tile.r;
  now.g = tile.g;
  now.b = tile.b;
  now.a = tile.a;
  now.scale = tile.scale;
  now.stamp = tile.stamp;
  now.turn = tile.turn;
}

/** Tiles by the numbers their stamps have among others, and the tiles themselves where those are their own. */
export const numbered = (tiles: readonly DrawnTile[], numbers: readonly number[]): readonly DrawnTile[] =>
  numbers.every((number, i) => number === i) ? tiles : tiles.map((tile) => ({ ...tile, stamp: numbers[tile.stamp]! }));

interface Mover {
  /** For one that comes from nowhere, what it will be, of no size. */
  readonly from: DrawnTile;
  /** The same, to be brought up to what is passing under where it is going. */
  readonly grown: Live | undefined;
  /** Nowhere, for one that is left over and shrinks away. */
  readonly to: DrawnTile | undefined;
  readonly leaves: number;
  readonly bends: number;
  readonly lifts: number;
  /** How far it turns: the short way round, and then as often as it is to spin. */
  readonly turns: number;
  /** Which way it lay at each end as it set off. It may turn there meanwhile, as the picture goes by under it. */
  readonly turned: readonly [from: number, to: number];
  readonly lucks: readonly [from: number, to: number];
  /** Rewritten at every moment, as there can be 60,000 of them to a frame. */
  readonly now: Live;
}

/** Chance for a place, the same in both pictures however many tiles each has. */
export function luckAt({ x, y }: DrawnTile, seed: number): number {
  let mixed = Math.imul(Math.round(x * 16) ^ seed, 0x9e3779b1) ^ Math.imul(Math.round(y * 16), 0x85ebca6b);
  mixed = Math.imul(mixed ^ (mixed >>> 15), 0x2c1b3c6d);
  return ((mixed ^ (mixed >>> 13)) >>> 0) / 2 ** 32;
}

/** So that what tiles do as they stand is drawn from no other chance. */
const RESTS = 0x52dce729;
/** The chance of a tile that is in its place, from 0 to 1, by which it is out of step with those beside it. */
export const restingLuck = (tile: DrawnTile): number => luckAt(tile, RESTS);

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
export function flipping(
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
  const ends = numbered(scene.tiles, numbers);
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
    refresh(now, tile);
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
  if (stays(motion.movement)) return staying(from, scene, numbers, motion, seed);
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
  const ends = numbered(scene.tiles, numbers);

  /** What a tile that comes of nothing comes from. */
  const nothing = (now: Live, to: DrawnTile): Live => {
    refresh(now, to);
    if (to.fixed) now.a = 0;
    else now.scale = 0;
    return now;
  };
  const mover = (i: number, to: DrawnTile | undefined): Mover => {
    // What never changes its size grows solid instead.
    const grown = from.tiles[i] ? undefined : nothing({ ...to! }, to!);
    const tile = from.tiles[i] ?? grown!;
    const luck = lucks[i] ?? luckAt(tile, seed ^ PATHS);
    const far = to ? Math.hypot(to.x - tile.x, to.y - tile.y) / width : 0;
    return {
      from: tile,
      grown,
      to,
      // The same for all that one tile parts into, so that they set off together.
      leaves: (1 - lasts) * order(inside(tile.x / width), inside(tile.y / height), luck),
      bends: bends(luck),
      lifts: LIFTS * Math.min(1, far * 3),
      turned: [tile.turn ?? 0, to?.turn ?? tile.turn ?? 0],
      turns: 360 * spin + (to ? ((((to.turn ?? 0) - (tile.turn ?? 0)) % 360) + 540) % 360 - 180 : 0), // prettier-ignore
      lucks: [restingLuck(tile), restingLuck(to ?? tile)],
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

  const put = (one: Mover, part: number): Live => {
    const { from: old, to, bends: bend, lifts, turns, lucks: [luck, next], now } = one; // prettier-ignore
    const e = eased(part);
    if (one.grown) nothing(one.grown, to!);
    now.luck = between(luck, next, e);
    if (spin || old.turn !== undefined || to?.turn !== undefined) {
      const [was, will] = one.turned;
      const at = old.turn ?? 0;
      now.turn = at + (turns + ((to?.turn ?? will) - will) - (at - was)) * e;
    }
    if (!to) {
      tint(now, old, old, 0);
      now.stamp = old.stamp;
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
    for (const { from: old, to, now, grown } of movers) {
      if (!to!.fixed) continue;
      if (grown) nothing(grown, to!);
      // It goes nowhere, so its colour takes all the time there is.
      if (old.fixed) tint(now, old, to!, eased(moment));
      tiles.push(old.fixed ? now : to!);
    }
    for (const { from: old, to, now } of left) {
      if (!old.fixed || to) continue;
      refresh(now, old);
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
