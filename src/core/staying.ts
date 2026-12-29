/**
 * One picture becoming the next in tiles that stay where they are: only their colours change and, where the pictures
 * have them of other sizes, their sizes. It is what there is to choose for a calm crossing.
 */
import type { DrawnTile, Scene } from './mosaic';
import { between, eased, inside, luckAt, numbered, orderOf, PATHS, sizeOf, type Live, type Path } from './movement';
import { sorting } from './sort';

/** As good as clear, as it is to one who lays a mosaic. */
const CLEAR = 1 / 255;
/** How much of its time a new outline takes to come over an old one. The old goes only then, so that nothing is bared. */
const OVER = 0.7;

/** One of the two pictures in one place. */
interface Side {
  readonly tile: DrawnTile;
  /** Left out by its picture, for being clear or too small. */
  readonly spare: boolean;
  /** Where it is in the drawing order of its picture, from 0 to 1. */
  readonly rank: number;
}

/** One place, and what each picture has there. */
interface Place {
  readonly from: Side | undefined;
  readonly to: Side | undefined;
  readonly fixed: boolean;
  /** Where in the picture it is, from 0 to 1 each way, and its chance. */
  readonly x: number;
  readonly y: number;
  readonly luck: number;
  /** How far it turns, the short way round, and which way it lay at each end when that was seen. */
  readonly turns: number;
  readonly turned: readonly [from: number, to: number];
  /**
   * For what has nothing of the other picture in its own place, as where squares are split another way: what the other
   * has that lies over it or under it.
   */
  readonly others: Place[];
  /** When it begins to change and, for an old one that has to wait to be covered, when it begins to go. */
  leaves: number;
  goes: number;
  /** How far on it is just now. */
  part: number;
  /** Rewritten at every moment, as there can be 60,000 of them to a frame. The second is for a new outline over it. */
  readonly now: Live;
  readonly over: Live;
}

const lightOf = ({ r, g, b }: DrawnTile): number => 0.2126 * r + 0.7152 * g + 0.0722 * b;
const isClear = (side: Side | undefined): boolean => !side || side.tile.a < CLEAR;
/** Too small to be there, though it has a colour. Its size is nought, which is what the still makes of it. */
const isGone = ({ tile, spare }: Side): boolean => spare || tile.scale <= 0;
const isSeen = (side: Side | undefined): side is Side => !isClear(side) && !isGone(side!);

function sidesOf({ tiles, spare }: Scene, ends: readonly DrawnTile[] = tiles): Side[] {
  const many = ends.length + spare.length;
  return [
    ...ends.map((tile, i) => ({ tile, spare: false, rank: i / many })),
    ...spare.map((tile, i) => ({ tile, spare: true, rank: (ends.length + i) / many })),
  ];
}

/** A place as a number, to a sixteenth of a pixel. What nothing moves is told from what lies under it. */
const keyOf = ({ x, y, fixed }: DrawnTile): number =>
  (Math.round(x * 16) + 2 ** 20) * 2 ** 26 + (Math.round(y * 16) + 2 ** 20) * 2 + (fixed ? 1 : 0);

/** Finds, for each that is by itself, those of the other picture that lie over the same part of it. */
function overlaps(places: readonly Place[], sizes: readonly number[], pitch: number): void {
  const [olds, news] = [places.filter(({ to }) => !to), places.filter(({ from }) => !from)];
  if (!olds.length || !news.length) return;
  const eachCell = ({ now }: Place, visit: (cell: number) => void) => {
    // A hair less than all of it, or each would be over all its neighbours.
    const half = (sizes[now.stamp]! * now.scale) / 2 - pitch / 100;
    const [left, right, top, bottom] = [now.x - half, now.x + half, now.y - half, now.y + half].map((at) =>
      Math.floor(at / pitch),
    ) as [number, number, number, number];
    for (let row = top; row <= bottom; row++)
      for (let column = left; column <= right; column++) visit((row + 2 ** 15) * 2 ** 16 + column + 2 ** 15);
  };
  const cells = new Map<number, Place[]>();
  for (const old of olds)
    eachCell(old, (cell) => {
      const there = cells.get(cell);
      if (there) there.push(old);
      else cells.set(cell, [old]);
    });
  for (const fresh of news) {
    const under = new Set<Place>();
    eachCell(fresh, (cell) => cells.get(cell)?.forEach((old) => under.add(old)));
    for (const old of under) {
      fresh.others.push(old);
      old.others.push(fresh);
    }
  }
}

/** In what order to draw them all the way through, where the two pictures have theirs in one order, or nothing. */
function mergedOrder(places: readonly Place[], news: readonly Place[]): Place[] | undefined {
  // Each new one goes in before the next that both pictures have, and so over all the old ones that lie before that.
  const before = new Map<Place, Place[]>();
  const both = places.filter(({ from, to }) => from && to);
  for (let i = 1; i < both.length; i++) if (both[i]!.to!.rank < both[i - 1]!.to!.rank) return undefined;
  let next = 0;
  const last: Place[] = [];
  for (const fresh of news) {
    while (next < both.length && both[next]!.to!.rank < fresh.to!.rank) next++;
    const anchor = both[next];
    if (!anchor) last.push(fresh);
    else before.set(anchor, [...(before.get(anchor) ?? []), fresh]);
  }
  return [...places.flatMap((place) => [...(before.get(place) ?? []), place]), ...last];
}

/**
 * The tiles at any moment, from 0 to 1, as `moving` has it. A tile of each picture in one place is one tile that
 * changes. Either picture may have none at all, and then the other comes from nothing or goes to it.
 */
export function staying(
  from: Scene,
  scene: Scene,
  numbers: readonly number[],
  { movement, way, spread }: Path,
  seed: number,
): (moment: number) => readonly DrawnTile[] {
  const { width, height } = from;
  const ends = numbered(scene.tiles, numbers);
  const sizes = (from.stamps.length > scene.stamps.length ? from : scene).stamps.map(sizeOf);
  const lasts = movement === 'fade' ? 1 : spread / 100;
  const shrinks = movement === 'shrink';
  const byLight = movement === 'light';
  const order = orderOf(way);
  const [olds, news] = [sidesOf(from), sidesOf(scene, ends)];
  /** With nothing on the other side there is only half of it to do, for which it has all its time. */
  const alone = !olds.length || !news.length;

  const placeOf = (old: Side | undefined, fresh: Side | undefined): Place => {
    // Not a spare's stamp, which has another number in the other picture.
    const { tile } = [old, fresh].find((side) => side && !side.spare) ?? (old ?? fresh)!;
    const [x, y] = [inside(tile.x / width), inside(tile.y / height)];
    const luck = luckAt(tile, seed ^ PATHS);
    const turned = [old?.tile.turn ?? fresh?.tile.turn ?? 0, fresh?.tile.turn ?? old?.tile.turn ?? 0] as const;
    return {
      from: old,
      to: fresh,
      fixed: Boolean(tile.fixed),
      x,
      y,
      luck,
      turned,
      turns: ((((turned[1] - turned[0]) % 360) + 540) % 360) - 180,
      others: [],
      leaves: (1 - lasts) * order(x, y, luck),
      goes: 0,
      part: 0,
      now: { ...tile },
      over: { ...tile },
    };
  };
  const waiting = new Map<number, Side[]>();
  // Backwards, for the first in a place to be the last in its list, and so the first to be taken.
  for (let i = news.length - 1; i >= 0; i--) {
    const key = keyOf(news[i]!.tile);
    const there = waiting.get(key);
    if (there) there.push(news[i]!);
    else waiting.set(key, [news[i]!]);
  }
  const taken = new Set<Side>();
  const begun = olds.map((old) => {
    const fresh = waiting.get(keyOf(old.tile))?.pop();
    if (fresh) taken.add(fresh);
    return placeOf(old, fresh);
  });
  const fresh = news.filter((side) => !taken.has(side)).map((side) => placeOf(undefined, side));
  const merged = mergedOrder(begun, fresh);
  const places = merged ?? [...begun, ...fresh];
  // Where the pictures have them stacked in other orders, by size, each goes over from its place in the one to the other.
  const sort = merged ? undefined : sorting(places.length);
  const ranks = new Float64Array(merged ? 0 : places.length);
  const single = places.filter(({ from: old, to, fixed }) => !(old && to) && !fixed);
  const pitch = width / from.across;
  if (!shrinks) overlaps(single.filter(({ from: old, to }) => !(old ?? to)!.spare), sizes, pitch); // prettier-ignore

  /** By the light of the picture that is left, from the darkest of it to the brightest, as it is just now. */
  const orderByLight = () => {
    let [least, most] = [Infinity, -Infinity];
    for (const { from: old, to } of places) {
      const side = olds.length ? old : to;
      if (!isSeen(side)) continue;
      const light = lightOf(side.tile);
      least = Math.min(least, light);
      most = Math.max(most, light);
    }
    const range = most - least;
    const leavesAt = (light: number) => {
      const along = range > 0 ? inside((light - least) / range) : 0;
      return (1 - lasts) * (way === 'bright' && range > 0 ? 1 - along : along);
    };
    for (const place of places) {
      const { from: old, to, others } = place;
      if (!old && others.length) {
        const sum = others.reduce((all, other) => all + lightOf(other.from!.tile), 0);
        place.leaves = leavesAt(sum / others.length);
      } else place.leaves = leavesAt(lightOf((isSeen(old) ? old : (to ?? old))!.tile));
    }
  };
  const wait = () => {
    for (const place of single) {
      if (place.to || !place.others.length) continue;
      place.goes = OVER * lasts + place.others.reduce((latest, { leaves }) => Math.max(latest, leaves), 0);
    }
  };
  wait();

  const tiles: DrawnTile[] = [];
  const show = (now: Live, { r, g, b, a, scale, stamp, turn }: DrawnTile, solid: number, sized: number) => {
    now.r = r;
    now.g = g;
    now.b = b;
    now.a = a * solid;
    now.scale = scale * sized;
    now.stamp = stamp;
    now.turn = turn;
    if (now.a > 0 && now.scale > 0) tiles.push(now);
  };
  /** One that the other picture has nothing for, anywhere under it or over it. It is less there by `less`. */
  const lone = (now: Live, tile: DrawnTile, less: number) =>
    shrinks && !tile.fixed ? show(now, tile, 1, 1 - less) : show(now, tile, 1 - less, 1);

  const put = (place: Place) => {
    const { from: old, to, now, over, part, fixed } = place;
    if (shrinks && !fixed && !alone) {
      // Away by halfway, and back as the other.
      const side = part < 0.5 ? old : to;
      if (isSeen(side)) show(now, side.tile, 1, part < 0.5 ? 1 - eased(2 * part) : eased(2 * part - 1));
      return;
    }
    const e = eased(part);
    const [oldClear, newClear] = [isClear(old), isClear(to)];
    if (oldClear && newClear) return;
    if (newClear) {
      if (isSeen(old)) lone(now, old.tile, e);
      return;
    }
    if (oldClear) {
      if (isSeen(to)) lone(now, to.tile, 1 - e);
      return;
    }
    const [one, other] = [old!, to!];
    const [oldGone, newGone] = [isGone(one), isGone(other)];
    if (oldGone && newGone) return;
    const [a, b] = [one.tile, other.tile];
    now.r = Math.round(between(a.r, b.r, e));
    now.g = Math.round(between(a.g, b.g, e));
    now.b = Math.round(between(a.b, b.b, e));
    now.a = between(a.a, b.a, e);
    const [oldTurn, newTurn] = [a.turn ?? b.turn, b.turn ?? a.turn];
    const alike = oldGone || newGone || a.stamp === b.stamp;
    // A line that is thicker in one than in the other goes through all there is between.
    const stamp = alike ? (oldGone ? b.stamp : a.stamp) : from.thickens?.between(a.stamp, b.stamp, e);
    if (stamp !== undefined) {
      now.stamp = stamp;
      now.scale = between(oldGone ? 0 : a.scale, newGone ? 0 : b.scale, e);
      if (oldTurn === undefined) now.turn = undefined;
      else {
        const [was, will] = place.turned;
        now.turn = oldTurn + (place.turns + (newTurn! - will) - (oldTurn - was)) * e;
      }
      if (now.scale > 0) tiles.push(now);
      return;
    }
    // Another outline comes over the first, which goes once it is covered. Both are of the one colour all the while.
    const solid = now.a;
    over.r = now.r;
    over.g = now.g;
    over.b = now.b;
    over.a = solid * eased(Math.min(1, part / OVER));
    over.stamp = b.stamp;
    over.scale = b.scale;
    over.turn = b.turn;
    now.a = solid * (1 - eased(Math.max(0, part - OVER) / (1 - OVER)));
    now.stamp = a.stamp;
    now.scale = a.scale;
    now.turn = a.turn;
    // What cannot be seen of either would still have to be drawn.
    if (now.a >= CLEAR) tiles.push(now);
    if (over.a >= CLEAR) tiles.push(over);
  };

  return (moment) => {
    if (moment <= 0) return from.tiles;
    if (moment >= 1) return ends;
    if (byLight) {
      orderByLight();
      wait();
    }
    for (let i = 0; i < places.length; i++) {
      const place = places[i]!;
      const { from: old, to, others } = place;
      // What nothing moves takes all the time there is.
      if (place.fixed) place.part = moment;
      else if (!others.length) place.part = (moment - place.leaves) / lasts;
      else if (old) place.part = (moment - place.goes) / ((1 - OVER) * lasts);
      else place.part = (moment - place.leaves) / (OVER * lasts);
      if (sort) {
        const done = place.part <= 0 ? 0 : place.part >= 1 ? 1 : eased(place.part);
        ranks[i] = old && to ? between(old.rank, to.rank, done) : (old ?? to)!.rank;
      }
    }
    const sorted = sort?.(ranks);
    tiles.length = 0;
    for (let i = 0; i < places.length; i++) {
      const place = places[sorted ? sorted[i]! : i]!;
      const { from: old, to, part } = place;
      if (part <= 0 || part >= 1) {
        const side = part <= 0 ? old : to;
        if (isSeen(side)) tiles.push(side.tile);
      } else put(place);
    }
    return tiles;
  };
}
