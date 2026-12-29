/**
 * Several pictures in the tiles of the first, as the engine needs them: which tile goes where in each, worked at a
 * little at a time, and what there is to draw at any moment on the way from picture to picture.
 */
import { building } from '../core/building';
import type { Fine, Sampler, Pixels } from '../core/image';
import { looking, type Looking, type Window } from '../core/looking';
import { isLight, MOST_GROWN, type DrawnTile, type Scene } from '../core/mosaic';
import { flipping, joined, moving, pathOf, stays, stepAt, usual, WAYS, type Path } from '../core/movement';
import { between, laySecond, matcher, rebuilt, type Matcher, type Rebuilt } from '../core/rebuild';
import { passing } from '../core/passing';
import type { Settings } from '../core/settings';
import { staying } from '../core/staying';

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

/** The frame of a clip that is on show, read as the picture was that its tiles are laid from. */
export interface Frame {
  /** Another for each frame. There is none where the clip is as it was laid. */
  readonly sample: Sampler | undefined;
  /** Goes up with each frame. */
  readonly count: number;
  /** How wide that picture is, in its own pixels. */
  readonly width: number;
}

/** How a picture that moves under its tiles is seen just now and, where they are turning over, what is on their backs. */
export interface Seen {
  readonly picture: number;
  readonly window: Window;
  /** For a clip, which is always seen whole. */
  readonly frame?: Frame;
  readonly next?: {
    readonly window: Window;
    readonly part: number;
    readonly turn: number;
    readonly path?: Path | undefined;
  };
}

/** A chain whose pictures move under their tiles. What is laid of them is not laid again. */
export interface LookingChain {
  /** To be shown before any of `at` is drawn. It is the chain's own scene unless light changes the tiles. */
  readonly scene: Scene;
  wordAt(moment: number, seen: readonly Seen[], paths: readonly Path[], recolour?: number, build?: Path): string;
  at(
    moment: number,
    seen: readonly Seen[],
    paths: readonly Path[],
    recolour?: number,
    build?: Path,
  ): readonly DrawnTile[];
}

/** How much of a turn to another framing each tile is on its way for, in hundredths. */
const TURNING = 35;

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
  /** The same pictures as they move, each read from these. */
  looking(fineOf: (picture: number) => Fine): LookingChain;
}

/** The scene of all, by the stamps of each, and which of those each one's own are. */
function stampsOf(from: Scene, others: readonly Scene[]): { scene: Scene; numbers: readonly (readonly number[])[] } {
  let scene = from;
  const numbers = others.map((to) => {
    const both = joined(scene, to);
    scene = { ...scene, stamps: both.stamps, finest: Math.min(scene.finest, to.finest) };
    return both.numbers;
  });
  return { scene, numbers };
}

export function chainOf(from: Scene, links: readonly Link[], settings: Settings): Chain {
  const pictures = links.length + 1;
  // With every thickness a line can come to have, as it goes through those between where it stays in its place.
  const wide = (one: Scene): Scene => (one.thickens ? { ...one, stamps: one.thickens.stamps() } : one);
  const { scene, numbers } = stampsOf(
    wide(from),
    links.map(({ to }) => wide(to)),
  );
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
    const { tiles, spare } = made(picture, recolour).scene;
    const mine = numbers[picture - 1]!;
    // Mostly they are the same, and there can be 60,000 tiles to go through.
    if (mine.every((number, i) => number === i)) return { ...scene, tiles, spare };
    return { ...scene, spare, tiles: tiles.map((tile) => ({ ...tile, stamp: mine[tile.stamp]! })) };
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

  const lookingBy = (fineOf: (picture: number) => Fine): LookingChain => {
    const { scaling } = settings;
    const grows = isLight(scaling) ? MOST_GROWN : 0;
    const shown: Scene = grows && !from.thickens ? { ...scene, grows: Math.max(...from.tiles.map(({ laid }) => laid?.own ?? 1), 1) * grows } : scene; // prettier-ignore
    const same = shown.stamps.map((_, i) => i);

    /** Two of each picture, one for each side of its tiles. */
    const lookers = new Map<string, { of: Scene; recolour: number; by: Looking }>();
    /** The frames of each clip that is seen, for its tiles to be brought up to. */
    const frames = new Map<number, Frame>();
    /** A clip under its tiles, which has the frame that it is given and no window. */
    const playing = (of: Scene, picture: number, recolour: number, width: number): Looking => {
      const by = passing(of, settings, width, {
        steady: true,
        ...(picture && { recolour, numbers: numbers[picture - 1] }),
      });
      let last: Sampler | undefined;
      by.see(last);
      return {
        tiles: by.scene.tiles,
        stamps: by.scene.stamps,
        see() {
          const { sample } = frames.get(picture)!;
          if (sample !== last) by.see((last = sample));
        },
      };
    };
    const lookerOf = (picture: number, recolour: number, side: 'front' | 'back'): Looking => {
      const of = made(picture, recolour).scene;
      const key = `${picture} ${side}`;
      const known = lookers.get(key);
      // The first is never recoloured, being where the tiles are from.
      const by = picture ? recolour : 1;
      if (known?.of === of && known.recolour === by) return known.by;
      const frame = frames.get(picture);
      const fresh = frame
        ? playing(of, picture, by, frame.width)
        : looking(of, fineOf(picture), settings, by, picture ? numbers[picture - 1] : undefined);
      lookers.set(key, { of, recolour: by, by: fresh });
      return fresh;
    };
    // Those the still leaves out are among its tiles.
    const sceneOf = ({ tiles }: Looking): Scene => ({ ...shown, tiles, spare: [] });
    /** Which tile of the first each is, those that the still leaves out being none of them. */
    const rebuiltOf = (picture: number, recolour: number, by: Looking): Rebuilt => {
      const { source } = made(picture, recolour);
      const longer = new Int32Array(by.tiles.length).fill(-1);
      longer.set(source);
      return { scene: sceneOf(by), source: longer };
    };
    /** Over to the next framing: as its tiles come to a picture where they stay in place, and otherwise by turning over. */
    const turning = (path: Path = usual('flip')): Path => {
      if (stays(path.movement)) return path;
      const { way } = path;
      const usually = usual('flip');
      return { ...usually, way: way in WAYS.flip ? way : usually.way, spread: TURNING };
    };

    let step: { word: string; at: (part: number) => readonly DrawnTile[] } | undefined;
    const wordFor = (moment: number, seen: readonly Seen[], paths: readonly Path[], recolour: number, build?: Path) => {
      const turn = seen.length === 1 ? seen[0]!.next : undefined;
      if (!turn) return wordOf(moment, paths, recolour, build);
      const { picture, window } = seen[0]!;
      const path = pathOf(turning(turn.path));
      return JSON.stringify([picture, links[picture - 1]?.version, turn.turn, window, turn.window, recolour, path]);
    };
    return {
      scene: shown,
      wordAt: (moment, seen, paths, recolour = 0, build) =>
        `${moment} ${wordFor(moment, seen, paths, recolour, build)} ${JSON.stringify(seen)}`,
      at(moment, seen, paths, recolour = 0, build) {
        const [one] = seen;
        if (!one) return [];
        for (const { picture, frame } of seen) if (frame) frames.set(picture, frame);
        const by = new Map(seen.map((sight) => [sight.picture, lookerOf(sight.picture, recolour, 'front')]));
        for (const { picture, window } of seen) by.get(picture)!.see(window);
        const word = wordFor(moment, seen, paths, recolour, build);
        if (one.next && seen.length === 1) {
          const { picture, next } = one;
          const front = by.get(picture)!;
          const back = lookerOf(picture, recolour, 'back');
          back.see(next.window);
          if (step?.word !== word) {
            const path = turning(next.path);
            const over = stays(path.movement) ? staying : flipping;
            step = { word, at: over(sceneOf(front), sceneOf(back), same, path, settings.seed) };
          }
          return step.at(next.part);
        }
        if (Number.isInteger(moment)) return by.get(one.picture)!.tiles;
        const { from: old, to, part } = stepAt(moment, pictures, Boolean(build));
        if (step?.word !== word) {
          const goes = to === pictures;
          if (build && (goes || old === pictures))
            step = { word, at: building(sceneOf(by.get(goes ? old : to)!), build, goes, settings.seed, grows) };
          else {
            const [leaves, comes] = [old, to].map((picture) => rebuiltOf(picture, recolour, by.get(picture)!)) as [Rebuilt, Rebuilt]; // prettier-ignore
            const goesTo = { scene: comes.scene, source: between(leaves, comes) };
            step = { word, at: moving(leaves.scene, goesTo, { stamps: shown.stamps, numbers: same }, pathTo(to, paths), settings.seed) }; // prettier-ignore
          }
        }
        return step.at(part);
      },
    };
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
    looking: lookingBy,
  };
}
