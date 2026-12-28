/** The tiles on their way from one picture to the other: where each is at any moment of it. */
import type { DrawnTile, Scene } from './mosaic';
import { seeded } from './random';
import type { Rebuilt } from './rebuild';
import { stampMarkup, type Stamp } from './stamp';

export type MovementId = 'sweep' | 'swirl' | 'scatter';

export const MOVEMENTS: Record<MovementId, string> = { sweep: 'Sweep', swirl: 'Swirl', scatter: 'Scatter' };

interface Movement {
  /** How long each tile is on its way, as part of the whole. */
  readonly lasts: number;
  /** When it sets off, by where it is, from 0 to 1 each way, and its own luck. No later than what `lasts` leaves. */
  readonly leaves: (x: number, y: number, luck: number) => number;
  /** How far its path bends to one side, as part of its length. */
  readonly bends: (luck: number) => number;
}

const HOW: Record<MovementId, Movement> = {
  sweep: {
    lasts: 0.32,
    leaves: (x, y, luck) => 0.62 * (0.8 * x + 0.2 * y) + 0.06 * luck,
    bends: (luck) => 0.15 * (luck - 0.5),
  },
  swirl: {
    lasts: 0.43,
    leaves: (x, y, luck) => 0.45 * Math.min(1, Math.hypot(x - 0.5, y - 0.5) * Math.SQRT2) + 0.12 * luck,
    bends: () => 0.45,
  },
  scatter: { lasts: 0.5, leaves: (_x, _y, luck) => 0.5 * luck, bends: (luck) => 0.25 * (luck - 0.5) },
};

/** How much larger a tile is halfway, where it has a third of the picture or more to cross. */
const LIFTS = 0.35;

/** So that the paths are not drawn from the chances the mosaic is. */
const PATHS = 0x1b873593;

/** How long the pictures stand and the tiles take to cross, in milliseconds. */
const STANDS = 1200;
const CROSSES = 3600;
/** There and back. */
export const LASTS = 2 * (STANDS + CROSSES);
/** When the tiles set off from each picture. */
export const STARTS = { first: STANDS, rebuilt: 2 * STANDS + CROSSES } as const;

/** Which moment it is, from 0 for the first picture to 1 for the rebuilt one, so long after the start. */
export function momentAt(elapsed: number): number {
  const now = elapsed % LASTS;
  const crossed = (from: number) => Math.min(1, Math.max(0, (now - from) / CROSSES));
  return crossed(STARTS.first) - crossed(STARTS.rebuilt);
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
  readonly from: DrawnTile;
  /** Nowhere, for one that is left over and shrinks away. */
  readonly to: DrawnTile | undefined;
  readonly leaves: number;
  readonly bends: number;
  readonly lifts: number;
  /** How far it turns, the short way round. */
  readonly turns: number;
  /** Rewritten at every moment, as there can be 60,000 of them to a frame. */
  readonly now: Live;
}

/**
 * The tiles at any moment, from 0 to 1, in drawing order: those on their way lie over those that are still. What it
 * gives is good until it is next asked. The stamps are the joined ones.
 */
export function moving(
  from: Scene,
  { scene, source }: Rebuilt,
  { stamps, numbers }: Joined,
  kind: MovementId,
  seed: number,
): (moment: number) => readonly DrawnTile[] {
  const { lasts, leaves, bends } = HOW[kind];
  const { width, height } = from;
  const random = seeded(seed ^ PATHS);
  const lucks = from.tiles.map(() => random());
  const sizes = stamps.map(sizeOf);
  const ends = scene.tiles.map((tile): DrawnTile => ({ ...tile, stamp: numbers[tile.stamp]! }));

  const mover = (i: number, to: DrawnTile | undefined): Mover => {
    const tile = from.tiles[i]!;
    const luck = lucks[i]!;
    const far = to ? Math.hypot(to.x - tile.x, to.y - tile.y) / width : 0;
    return {
      from: tile,
      to,
      // The same for all that one tile parts into, so that they set off together.
      leaves: leaves(inside(tile.x / width), inside(tile.y / height), luck),
      bends: bends(luck),
      lifts: LIFTS * Math.min(1, far * 3),
      turns: to ? ((((to.turn ?? 0) - (tile.turn ?? 0)) % 360) + 540) % 360 - 180 : 0, // prettier-ignore
      now: { ...tile },
    };
  };
  const movers = ends.map((to, i) => mover(source[i]!, to));
  /** The first to be made of each of the first picture's tiles stands for it until it sets off. */
  const standing: (Mover | undefined)[] = from.tiles.map(() => undefined);
  movers.forEach((one, i) => (standing[source[i]!] ??= one));
  const left = standing.map((one, i) => one ?? mover(i, undefined));
  const all = [...movers, ...left.filter(({ to }) => !to)];

  const put = ({ from: old, to, bends: bend, lifts, turns, now }: Mover, part: number): Live => {
    const e = eased(part);
    if (!to) {
      now.scale = old.scale * (1 - e);
      return now;
    }
    tint(now, old, to, e);
    const [dx, dy] = [to.x - old.x, to.y - old.y];
    const aside = Math.sin(Math.PI * e) * bend;
    now.x = old.x + dx * e - dy * aside;
    now.y = old.y + dy * e + dx * aside;
    if (old.turn !== undefined || to.turn !== undefined) now.turn = (old.turn ?? 0) + turns * e;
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
    for (const one of all) {
      const part = partOf(one);
      if (part > 0 && part < 1 && !one.from.fixed) tiles.push(put(one, part));
    }
    return tiles;
  };
}
