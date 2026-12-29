/** A picture coming from nothing and going to nothing: where each tile is at any part of either. */
import { reachOf, type DrawnTile, type Scene } from './mosaic';
import {
  eased,
  inside,
  LIFTS,
  luckAt,
  orderOf,
  PATHS,
  refresh,
  restingLuck,
  stays,
  tipOf,
  type Live,
  type Path,
} from './movement';
import { seeded } from './random';
import { staying } from './staying';

/** How much further out some start than others, in widths of the picture, or they would come as one sheet. */
const STRAGGLES = 0.25;
/** How far a swirl winds for each hundredth of Curve, in degrees: some two fifths of the way round, as it is usually. */
const WINDS = 3.3;
/** How far off a scattered tile starts at most, in widths of the picture, and how much larger it is there. */
const [OFF, LOOMS] = [0.175, 1.8];
/** Past the edge by more than a tile reaches, as something else may have made it larger. */
const CLEAR = 1.5;

interface Builder {
  readonly tile: DrawnTile;
  readonly leaves: number;
  /** Puts it so far from its place, from 0, where it is in it, to 1. */
  readonly put: (away: number) => void;
  /** Rewritten at every moment, as there can be 60,000 of them to a frame. */
  readonly now: Live;
}

/**
 * The tiles of a scene as they come from nothing, at any part of that from 0 to 1 or, leaving, as they go. They leave
 * onwards, the way they came: run backwards, the wave would go against its direction. What is still lies under what
 * moves, and what has not come yet, or has gone, is left out. What it gives is good until it is next asked.
 */
export function building(
  scene: Scene,
  path: Path,
  leaving: boolean,
  seed: number,
  /** The largest that any may come to be on its way, next to its place, where the picture goes by under them. */
  grows = 0,
): (part: number) => readonly DrawnTile[] {
  const { movement, way, spread, curve, spin } = path;
  const { width, height, stamps } = scene;
  if (stays(movement)) {
    const own: Scene = { ...scene, spare: [] };
    const none: Scene = { ...own, tiles: [] };
    const same = stamps.map((_, i) => i);
    return leaving ? staying(own, none, same, path, seed) : staying(none, own, same, path, seed);
  }
  const lasts = spread / 100;
  const [order, tips] = [orderOf(way), tipOf(way)];
  const random = seeded(seed ^ PATHS);
  const reaches = stamps.map((stamp) => (stamp.kind === 'text' ? stamp.size : reachOf(stamp)) * CLEAR);
  const [middle, centre] = [width / 2, height / 2];
  const corner = Math.hypot(middle, centre);
  /** Onwards, for one that is leaving, is the other way from where one that is coming is. */
  const onwards = leaving ? 1 : -1;

  const putter = (tile: DrawnTile, now: Live): Builder['put'] => {
    const { x, y } = tile;
    const reach = reachesAt(tile);
    // Drawn for every tile, whatever becomes of it, so that one setting does not reshuffle another.
    const [far, side, sideways, downwards] = [random(), 2 * random() - 1, random() - 0.5, random() - 0.5];
    const spun = (away: number) => {
      if (spin) now.turn = (tile.turn ?? 0) + onwards * 360 * spin * away;
    };
    if (movement === 'flip') {
      const tip = tips(x - middle, y - centre);
      const at = { x: 0, y: 0 };
      now.tip = at;
      return (away) => {
        // From edge on to flat, and as many whole turns more as it is to spin, alike on both its sides.
        const open = Math.abs(Math.sin((Math.PI / 2) * (1 + 4 * spin) * (1 - away)));
        const narrowed = Math.sqrt(1 - open);
        at.x = tip.x * narrowed;
        at.y = tip.y * narrowed;
      };
    }
    if (movement === 'swirl') {
      const [out, angle] = [Math.hypot(x - middle, y - centre), Math.atan2(y - centre, x - middle)];
      // Outwards they come from the middle and go past the edge, and inwards the other way about.
      const inmost = way.startsWith('out') !== leaving;
      const end = inmost ? 0 : corner + reach;
      const winds = ((onwards * (way.endsWith('-clockwise') ? 1 : -1) * WINDS * Math.PI) / 180) * curve;
      return (away) => {
        const [from, to] = [out + (end - out) * away, angle + winds * away];
        now.x = middle + from * Math.cos(to);
        now.y = centre + from * Math.sin(to);
        now.scale = inmost ? tile.scale * (1 - away) : tile.scale;
        spun(away);
      };
    }
    const bend = (curve / 100) * side;
    if (movement === 'scatter') {
      const [dx, dy] = [sideways * 2 * OFF * width, downwards * 2 * OFF * height];
      return (away) => {
        const aside = Math.sin(Math.PI * away) * bend;
        now.x = x + dx * away - dy * aside;
        now.y = y + dy * away + dx * aside;
        now.scale = tile.scale * (leaving ? 1 - away : 1 + LOOMS * away);
        now.a = leaving ? tile.a : tile.a * (1 - away);
        spun(away);
      };
    }
    const { x: dx, y: dy } = tips(0, 0);
    // To the edge it meets first, that way, and past it.
    const to = (at: number, along: number, length: number) =>
      Math.abs(along) < 1e-6 ? Infinity : ((onwards * along > 0 ? length - at : at) + reach) / Math.abs(along);
    const straggles = far * STRAGGLES * (Math.abs(dx) * width + Math.abs(dy) * height);
    const run = onwards * (Math.min(to(x, dx, width), to(y, dy, height)) + straggles);
    return (away) => {
      const [along, aside] = [run * away, run * Math.sin(Math.PI * away) * bend];
      now.x = x + dx * along - dy * aside;
      now.y = y + dy * along + dx * aside;
      now.scale = tile.scale * (1 + LIFTS * Math.sin(Math.PI * away));
      spun(away);
    };
  };
  // Its lines may be at their thickest by the time it is in sight, as others may be at their largest.
  const thickest = grows && scene.thickens ? reaches.reduce((most, reach) => Math.max(most, reach), 0) : 0;
  const reachesAt = ({ stamp, scale, laid }: DrawnTile) =>
    thickest ? thickest * scale : reaches[stamp]! * Math.max(scale, grows * (laid?.own ?? 1));

  const builders = scene.tiles
    .filter(({ fixed }) => !fixed)
    .map((tile): Builder => {
      const now = { ...tile, luck: restingLuck(tile) };
      const luck = luckAt(tile, seed ^ PATHS);
      const leaves = (1 - lasts) * order(inside(tile.x / width), inside(tile.y / height), luck);
      return { tile, leaves, put: putter(tile, now), now };
    });
  const dot = scene.tiles.find(({ fixed }) => fixed);
  const nowDot = dot && { ...dot };

  const tiles: DrawnTile[] = [];
  return (part) => {
    if (part <= 0 || part >= 1) return part >= 1 === leaving ? [] : scene.tiles;
    tiles.length = 0;
    const partOf = ({ leaves }: Builder) => (part - leaves) / lasts;
    for (const one of builders) if (leaving ? partOf(one) <= 0 : partOf(one) >= 1) tiles.push(one.tile);
    // It goes nowhere, so it takes all the time there is.
    if (nowDot) {
      refresh(nowDot, dot);
      nowDot.a = dot.a * (leaving ? 1 - eased(part) : eased(part));
      tiles.push(nowDot);
    }
    for (const one of builders) {
      const on = partOf(one);
      if (on <= 0 || on >= 1) continue;
      refresh(one.now, one.tile);
      one.put(leaving ? eased(on) : 1 - eased(on));
      tiles.push(one.now);
    }
    return tiles;
  };
}
