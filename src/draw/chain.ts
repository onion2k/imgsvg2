/**
 * Several pictures in the tiles of the first, as the engine needs them: which tile goes where in each, worked at a
 * little at a time, and what there is to draw at any moment on the way from picture to picture.
 */
import { building } from '../core/building';
import type { Sampler, Pixels } from '../core/image';
import type { DrawnTile, Scene } from '../core/mosaic';
import { joined, moving, pathOf, stepAt, usual, type Path } from '../core/movement';
import { between, laySecond, matcher, rebuilt, type Matcher, type Rebuilt } from '../core/rebuild';
import type { Settings } from '../core/settings';

/** Swaps between looks at the clock: well under a millisecond. */
const TURN = 2000;

/** One picture after the first, and what has been found for it. It is the same whichever pictures it is among. */
export interface Link {
  readonly to: Scene;
  readonly match: Matcher;
  finished: boolean;
  /** Goes up as what it looks like comes to differ. */
  version: number;
  made: { recolour: number; rebuilt: Rebuilt } | undefined;
}

export function linkOf(
  from: Scene,
  { image, sample }: { readonly image: Pixels; readonly sample: Sampler },
  settings: Settings,
): Link {
  const to = laySecond(image, settings, sample);
  return { to, match: matcher(from, to, settings.seed), finished: false, version: 0, made: undefined };
}

/** Works at a match for so long, in milliseconds, and says whether it is finished. */
export function finishLink(link: Link, ms: number): boolean {
  if (link.finished) return true;
  const until = performance.now() + ms;
  do link.finished = link.match.work(TURN);
  while (!link.finished && performance.now() < until);
  if (link.finished) {
    // Only now, or the picture would seethe while it was worked at.
    link.made = undefined;
    link.version++;
  }
  return link.finished;
}

export interface Chain {
  /** The first picture's tiles with the stamps of all, to be shown before any of `at` is drawn. */
  readonly scene: Scene;
  /** What is drawn at a moment, as a word: it differs wherever the drawing may. */
  wordAt(moment: number, paths: readonly Path[], recolour?: number, build?: Path): string;
  /**
   * The tiles at a moment, as `stepAt` has it: each picture after the first is made from the first's, recoloured so
   * far towards its own colours. Where there is a path to build by, the last goes to nothing by it, and the first comes
   * from nothing. Good until it is next asked.
   */
  at(moment: number, paths: readonly Path[], recolour?: number, build?: Path): readonly DrawnTile[];
  /** A picture as it is made just now, the first being 0. */
  still(picture: number, recolour?: number): Scene;
}

export function chainOf(from: Scene, links: readonly Link[], settings: Settings): Chain {
  const pictures = links.length + 1;
  let scene: Scene = from;
  const numbers = links.map(({ to }) => {
    const both = joined(scene, to);
    scene = { ...scene, stamps: both.stamps, finest: Math.min(scene.finest, to.finest) };
    return both.numbers;
  });
  const { stamps } = scene;
  /** The first's stamps are numbered as they were, before those that only the others have. */
  const own = from.stamps.map((_, i) => i);
  const first: Rebuilt = { scene, source: Int32Array.from(from.tiles, (_, i) => i) };

  const made = (picture: number, recolour: number): Rebuilt => {
    if (!picture) return first;
    const link = links[picture - 1]!;
    if (link.made?.recolour !== recolour)
      link.made = { recolour, rebuilt: rebuilt(from, link.to, link.match.source, recolour) };
    return link.made.rebuilt;
  };
  /** One to set off from, whose tiles are to have the numbers that the stamps have among those of all. */
  const leaving = (picture: number, recolour: number): Scene => {
    if (!picture) return scene;
    const { tiles } = made(picture, recolour).scene;
    const mine = numbers[picture - 1]!;
    // Mostly they are the same, and there can be 60,000 tiles to go through.
    if (mine.every((number, i) => number === i)) return { ...scene, tiles };
    return { ...scene, tiles: tiles.map((tile) => ({ ...tile, stamp: mine[tile.stamp]! })) };
  };

  /** Home, which has no path of its own, is gone to by that of the last. */
  const pathTo = (picture: number, paths: readonly Path[]): Path =>
    paths[(picture || links.length) - 1] ?? usual('sweep');
  const wordOf = (moment: number, paths: readonly Path[], recolour: number, build: Path | undefined): string => {
    const { from: old, to } = stepAt(moment, pictures, Boolean(build));
    // Nothing is no picture, and has no version.
    const versions = [old, to].map((picture) => links[picture - 1]?.version ?? 0);
    const path = [old, to].includes(pictures) ? (build ?? usual('sweep')) : pathTo(to, paths);
    return [old, to, ...versions, pathOf(path), recolour].join(' ');
  };
  const goesFrom = (old: number, to: number, paths: readonly Path[], recolour: number) => {
    const [one, other] = [made(old, recolour), made(to, recolour)];
    const goes = { scene: other.scene, source: old ? between(one, other) : other.source };
    const both = { stamps, numbers: to ? numbers[to - 1]! : own };
    return moving(leaving(old, recolour), goes, both, pathTo(to, paths), settings.seed);
  };

  /** The step that is on show, and no other, as they are quick to make and large to keep. */
  let step: { word: string; at: (part: number) => readonly DrawnTile[] } | undefined;
  return {
    scene,
    wordAt: (moment, paths, recolour = 0, build) => `${moment} ${wordOf(moment, paths, recolour, build)}`,
    at(moment, paths, recolour = 0, build) {
      if (!links.length && !build) return scene.tiles;
      const { from: old, to, part } = stepAt(moment, pictures, Boolean(build));
      const word = wordOf(moment, paths, recolour, build);
      if (step?.word !== word) {
        // One past the last picture is nothing, which is gone to or come from.
        const goes = to === pictures;
        const at =
          build && (goes || old === pictures)
            ? building(leaving(goes ? old : to, recolour), build, goes, settings.seed)
            : goesFrom(old, to, paths, recolour);
        step = { word, at };
      }
      return step.at(part);
    },
    still: (picture, recolour = 0) => (picture ? made(picture, recolour).scene : from),
  };
}
