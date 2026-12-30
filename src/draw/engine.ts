/**
 * The preview without its page or its messages: it holds the picture, the scene laid from it and the renderer that
 * draws it, and writes the file from that same scene. Kept apart from the worker so that what it chooses and remembers
 * can be tested with neither.
 *
 * It also sees to it that something right is drawn whatever becomes of WebGL. A context that is lost is waited for a
 * little. One that has failed, or has not come back, leaves its canvas spent, since a canvas that has been WebGL can
 * never be 2D: another is asked for, and on that the 2D canvas draws what was wanted, from then on.
 */
import { sampler, smoothSampler, totalsFor, type Fine, type Pixels, type Sampler } from '../core/image';
import { canLook, WHOLE } from '../core/looking';
import { layMosaic, writeSvg, type DrawnTile, type Scene } from '../core/mosaic';
import { idleFor, idling } from '../core/idle';
import type { Path, Route } from '../core/movement';
import { passing, type Passing } from '../core/passing';
import { croppedLike, edgeOf, middleLike, type Proportions } from '../core/rebuild';
import type { Settings } from '../core/settings';
import { through, windowOf } from './camera';
import { canvasRenderer } from './canvas';
import { chainOf, finishLink, linkOf, type Chain, type Frame, type Link, type LookingChain, type Seen } from './chain';
import { clipTimeOf, elapsedOf, FilmStopped, framesOf, makeFilm, pause } from './film';
import type { SoundTrack } from '../core/mp4';
import type { Frames, Reels } from './footage';
import { framing, kept, type FitId, type FrameId } from './framing';
import { LostContext, type Renderer, type Surface, type View } from './renderer';
import { sheetFor, type Sheet } from './sheet';
import { stageAt, UNSTAGED, type Stage, type Staging } from './staging';
import { webglRenderer } from './webgl';

export type Kind = 'webgl' | 'canvas';

/** Where the mosaic is looked at from, and when. */
export interface Look extends View {
  /** A whole number for a picture, counted from 0, which it is where this is left out, or on the way to the next. */
  readonly moment?: number;
  /** How the tiles come to each picture after the first. */
  readonly paths?: readonly Path[];
  /** How the first comes from nothing and the last goes to nothing, where they do. */
  readonly build?: Path | undefined;
  /** What the tiles do as they stand, and where the camera is, which keeps within what this frame keeps. */
  readonly stage?: Omit<Stage, 'moment'> | undefined;
  readonly frame?: FrameId;
  readonly fit?: FitId;
  /** How far the tiles go towards the colours of the picture they make, from 0, where they keep their own, to 1. */
  readonly recolour?: number;
}

/** A picture as it is opened. */
export interface Opened extends Pixels {
  /** The same with more pixels, where it has them: to be read as it moves under its tiles, and for nothing else. */
  readonly fine?: Pixels;
  /** How it is brought to the first's, where it is not that itself. It is cropped where this is left out. */
  readonly proportions?: Proportions;
  /** That it is a frame of a clip, whose others are as large, and which its tiles are to follow. */
  readonly clip?: boolean;
}

/** What there is of a look besides where it is from. */
export type Timed = Omit<Look, keyof View | 'recolour'>;

/** The file of a scene, and the shape it was made with, which names the download. */
export interface Written {
  readonly svg: string;
  readonly shape: Settings['shape'];
}

/** What a video is to be of. */
export interface Filming {
  readonly route: Route;
  readonly staging?: Staging;
  readonly recolour?: number;
  readonly frame?: FrameId;
  readonly fit?: FitId;
  /** What is heard with it. */
  readonly sound?: SoundTrack | undefined;
}

/** What a video of a clip is to be of. */
export interface FilmingClip {
  readonly frames: Frames;
  /** Where in the clip it begins, in seconds, and how many frames there are to be. */
  readonly start: number;
  readonly count: number;
  readonly frame?: FrameId;
  readonly fit?: FitId;
  readonly sound?: SoundTrack | undefined;
}

/** A video, and the shape it was made with. */
export interface Film {
  readonly bytes: Uint8Array<ArrayBuffer>;
  readonly shape: Settings['shape'];
}

export interface Bitmap {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and alpha, row by row. */
  readonly data: Uint8ClampedArray;
}

/** How long a lost context is waited for before the 2D canvas takes over, in milliseconds. */
export const LOST_WAIT = 2000;

/** How long is worked at which tile goes where before anything else is heard, in milliseconds. */
export const SLICE = 25;

export type Make = (kind: Kind, surface: Surface, choosing: boolean) => Renderer;

export interface Hooks {
  /** Which kind draws, and whether its context is lost just now: said at the start and at each change. */
  drawing(kind: Kind, lost: boolean): void;
  /** The canvas can draw no more, for this reason: `canvas()` is to be given another. */
  spent(reason: string): void;
  /** Runs a task after a wait, and says how to call it off. */
  later(task: () => void, ms: number): () => void;
  make: Make;
}

export interface Engine {
  /** Which kind draws, or drew until its canvas was spent. */
  readonly kind: Kind;
  /** The canvas asked for by `spent`. Throws where nothing can draw on this one either. */
  canvas(surface: Surface): void;
  /**
   * Loses the context for a test, and gives it back after a wait if one is named. Says whether there was one to lose,
   * once it is lost.
   */
  loseContext(restoreAfter: number | undefined, done: (lost: boolean) => void): void;
  picture(pixels: Opened): void;
  /**
   * The pictures to make from the first one's tiles, in order. They are seen once there is a scene laid after them.
   * What was worked out for one that was there before is kept, wherever it now comes. One in other proportions is another.
   */
  others(pictures: readonly Opened[]): void;
  show(settings: Settings, view: Look): { tiles: number };
  /**
   * Has it seen from elsewhere, or at another time. With it come any frames there are of clips among the pictures, by which
   * picture each is of, which are on show until the next or until no footage is asked for.
   */
  look(view: Look, frames?: ReadonlyMap<number, Pixels>): void;
  /**
   * Has the tiles be those of a frame of a clip, whose picture is another of its frames and as large, or of that picture
   * again where there is none. They are that again too once anything is shown anew.
   */
  frame(frame: Pixels | undefined, view: Look): void;
  /**
   * Works at which tile goes where in a picture, or in all of them, for so many milliseconds, and says how much of that
   * is done, from 0 to 1. It begins from a quick guess, and what is on show is brought up to date only once it is done.
   */
  finish(ms: number, picture?: number): number;
  /** The file of a picture, counted from 0. */
  svg(picture?: number, recolour?: number): Written;
  /**
   * A video of the tiles going from picture to picture, of the pictures and settings as they are now, whatever they become
   * while it is made. It throws a CannotFilm where this browser cannot, and a FilmStopped once `stopped` says so. The reels
   * are for the clips among them.
   */
  film(how: Filming, progress: (part: number) => void, stopped: () => boolean, reels?: Reels): Promise<Film>;
  /** The same of a clip, whose tiles stay where they are while it goes by. */
  filmClip(how: FilmingClip, progress: (part: number) => void, stopped: () => boolean): Promise<Film>;
  /** The present scene drawn apart, by the same kind of renderer, at this many pixels to each of its own. */
  pixels(scale: number): Bitmap;
}

/** A renderer of each kind. Left to choose, WebGL done in software is refused, the 2D canvas being the faster then. */
function make(kind: Kind, surface: Surface, choosing: boolean): Renderer {
  return kind === 'canvas' ? canvasRenderer(surface) : webglRenderer(surface, { failIfMajorPerformanceCaveat: choosing }); // prettier-ignore
}

/** What moves the tiles as they stand, made again only where it is another scene, another way or another spot. */
function idler() {
  let made: { scene: Scene; how: string; at: ReturnType<typeof idling> } | undefined;
  return (scene: Scene, shape: Settings['shape'], tiles: readonly DrawnTile[], { idle }: Omit<Stage, 'moment'>) => {
    if (!idle) return tiles;
    const how = idleFor(idle.how, shape);
    if (made?.scene !== scene || made.how !== how) made = { scene, how, at: idling(scene, how, idle.spot) };
    // It may go over from one picture's to the next's.
    return made.at(tiles, idle.phase, idle.much, idle.spot);
  };
}

/** The frames of clips that are on show, by which picture each is of. */
function footageOf() {
  const all = new Map<number, Pick<Frame, 'sample' | 'count'> & { of: Pixels | undefined; totals: Float64Array }>();
  let counted = 0;
  const none = { sample: undefined, count: 0 };
  return {
    get: (picture: number): Pick<Frame, 'sample' | 'count'> => {
      const { sample, count } = all.get(picture) ?? none;
      return { sample, count };
    },
    put(picture: number, frame: Pixels, read: (totals: Float64Array) => Sampler) {
      const last = all.get(picture);
      // One can be on show for several of a video's.
      if (last?.of === frame) return;
      const long = (frame.width + 1) * 4 * (frame.height + 1);
      // Kept, as there are thirty to a second and each is some megabytes.
      const totals = last?.totals.length === long ? last.totals : totalsFor(frame);
      all.set(picture, { of: frame, totals, sample: read(totals), count: ++counted });
    },
    clear: () => all.clear(),
  };
}
type Footage = ReturnType<typeof footageOf>;

const noReels: Reels = { at: () => Promise.reject(new Error('There is nothing to read the clips with.')), close() {} };

/**
 * A frame of a clip read as the first picture is, by that one's own pixels, whatever its size. What goes round it is of
 * the frame that its tiles were laid from, or it would flicker.
 */
function likeFirst(frame: Pixels, still: Opened, first: Pixels, totals = totalsFor(frame)): Sampler {
  const { width, height } = frame;
  const round = still.proportions === 'whole' ? edgeOf(still) : undefined;
  const like = middleLike({ sample: sampler(frame, totals), width, height }, first, round);
  const pixel = like.width / first.width;
  return (x, y, size) => like.sample(x * pixel, y * pixel, size * pixel);
}

function hooksWith({
  drawing = () => {},
  spent = () => {},
  later = (task, ms) => {
    const timer = setTimeout(task, ms);
    return () => clearTimeout(timer);
  },
  make: makes = make,
}: Partial<Hooks>): Hooks {
  return { drawing, spent, later, make: makes };
}

export function createEngine(first: Surface, force?: Kind, given: Partial<Hooks> = {}): Engine {
  const hooks = hooksWith(given);
  let surface = first;
  let kind: Kind = force ?? 'webgl';
  let renderer: Renderer | undefined;
  /** Whether the renderer draws, or waits for its context, or waits for another canvas. */
  let state: 'drawing' | 'lost' | 'spent' = 'drawing';
  /** What was wrong with WebGL, to be said if 2D will not do either. */
  let cause: Error | undefined;
  let held: { image: Opened; sample: Sampler } | undefined;
  let others: readonly Opened[] = [];
  /** Each picture read finely, made only once it is to move, as it is large. It goes by its pixels: it is the same however it is cropped. */
  let fines = new Map<Pixels['data'], Fine>();
  /** Each of them in the first's proportions, which is slow, and so is kept until either changes. */
  let cropped = new Map<Pixels, { like: Pixels; image: Pixels; sample: Sampler }>();
  let scene: { laid: Scene; settings: Settings; image: Opened } | undefined;
  /** What has been found for each under the present settings, which is slower still. */
  let links = new Map<Pixels, Link>();
  /** All the pictures together, once anything but the first has been wanted. */
  let chain: Chain | undefined;
  /** And together as they move under their tiles, once they have. */
  let moves: { of: Chain; by: LookingChain } | undefined;
  /** The frame of a clip that is on show, where one is, and how many there have been. */
  let going: { sample: Sampler; count: number } | undefined;
  let counted = 0;
  /** What its running totals are kept in, as there are thirty of them to a second. */
  let totals: { width: number; height: number; table: Float64Array } | undefined;
  let passes: { of: Scene; by: Passing } | undefined;
  /** The frames on show of the clips that are among the pictures. */
  let showing = footageOf();
  /** The newest view asked for, whether or not it could be drawn. */
  let view: Look | undefined;
  /** What the renderer has been shown: which scene, and which of its moments. */
  let shown: { scene: Scene; at: string } | undefined;
  let written: { first?: Written; other?: { of: Pixels; recolour: number; file: Written } } = {};
  let apart: { kind: Kind; surface: OffscreenCanvas; renderer: Renderer } | undefined;
  /** A loss asked for by a test, until it is heard of. */
  let asked: { restore: () => void; after: number | undefined; done: (lost: boolean) => void } | undefined;
  let waited: (() => void) | undefined;
  let returning: (() => void) | undefined;

  const present = () => {
    if (!scene) throw new Error('There is nothing drawn yet.');
    return scene;
  };

  /** A renderer that is finished with, which may well fail at being put away. */
  const discard = (old: Renderer | undefined) => {
    try {
      old?.dispose();
    } catch {
      // Whatever was wrong with it is said already, and there is nothing more to be done with it.
    }
  };
  const drop = () => {
    discard(renderer);
    renderer = undefined;
    shown = undefined;
    discard(apart?.renderer);
    apart = undefined;
  };

  const linkTo = (picture: Opened): Link => {
    const known = links.get(picture);
    if (known) return known;
    const { laid, settings, image } = present();
    let suited = cropped.get(picture);
    if (suited?.like !== image) {
      if (picture.clip) suited = { like: image, image, sample: likeFirst(picture, picture, image) };
      else {
        const fitted = croppedLike(picture, image, picture.proportions);
        suited = { like: image, image: fitted, sample: sampler(fitted) };
      }
      cropped.set(picture, suited);
    }
    const link = linkOf(laid, suited, settings);
    links.set(picture, link);
    return link;
  };
  const makeChain = (): Chain => {
    const { laid, settings } = present();
    return chainOf(laid, others.map(linkTo), settings);
  };
  const chainNow = (): Chain => (chain ??= makeChain());
  const idle = idler();

  /** A picture's own pixels between which it is read, of those there are now, the first being 0. */
  const fineOf = (picture: number): Fine => {
    const { image } = present();
    const opened = picture ? others[picture - 1]! : image;
    let fine = fines.get(opened.data);
    if (!fine) {
      const from = opened.fine ?? opened;
      fine = { sample: smoothSampler(from), width: from.width, height: from.height };
      fines.set(opened.data, fine);
    }
    if (!picture) return fine;
    return middleLike(fine, image, opened.proportions === 'whole' ? edgeOf(opened) : undefined);
  };
  /** Those that are gone are let go of, as they are large. */
  const letGo = () => {
    const there = new Set([held?.image, ...others].map((picture) => picture?.data));
    fines = new Map([...fines].filter(([data]) => there.has(data)));
    sheets = new Map([...sheets].filter(([picture]) => picture === held?.image || others.includes(picture)));
  };
  /** Each picture by itself, to be laid over its tiles, for the first picture and the background it was made for. */
  let sheets = new Map<Opened, { like: Opened; sheet: Sheet }>();
  const sheetOf = (picture: number): Sheet => {
    const { image, laid } = present();
    const opened = picture ? others[picture - 1]! : image;
    const background = laid.background ?? undefined;
    const known = sheets.get(opened);
    if (known?.like === image && known.sheet.background === background) return known.sheet;
    const sheet = sheetFor(opened, image, opened.proportions ?? 'crop', background);
    sheets.set(opened, { like: image, sheet });
    return sheet;
  };
  /** What is laid over the tiles just now, and what will be, where any picture is to be sharp. */
  const overlay = (
    { sharp, over }: Omit<Stage, 'moment'>,
    seen: readonly Seen[] = [],
  ): Pick<View, 'sheets' | 'over'> => {
    if (!sharp) return {};
    const there = (picture: number) => picture <= others.length;
    return {
      sheets: sharp.filter(there).map(sheetOf),
      ...(over &&
        there(over.picture) && {
          over: {
            sheet: sheetOf(over.picture),
            part: over.part,
            window: seen.find(({ picture }) => picture === over.picture)?.window ?? WHOLE,
          },
        }),
    };
  };
  /** How each picture in sight is seen, within what the frame keeps. */
  const seenBy = (
    { sights = [] }: Omit<Stage, 'moment'>,
    laid: Scene,
    frame: FrameId,
    fit: FitId,
    footage: Footage,
  ): readonly Seen[] => {
    const keeps = kept(laid, frame, fit);
    const { image } = present();
    return sights.map(({ picture, aim, next }) => ({
      picture,
      window: windowOf(aim, keeps),
      ...(pictureAt(picture)?.clip && { frame: { width: image.width, ...footage.get(picture) } }),
      ...(next && { next: { ...next, window: windowOf(next.aim, keeps) } }),
    }));
  };
  const pictureAt = (picture: number): Opened | undefined => (picture ? others[picture - 1] : present().image);
  /** The tiles of a picture that is moving, a clip among them, can be had only by looking at each as it is. */
  const looksAt = ({ sights, footage }: Omit<Stage, 'moment'>, { shape }: Settings) =>
    Boolean(footage || (sights && canLook(shape)));
  const take = (footage: Footage, picture: number, frame: Pixels) => {
    const opened = pictureAt(picture);
    // One that is not as large is of a clip that has gone.
    if (opened?.clip && opened.width === frame.width && opened.height === frame.height)
      footage.put(picture, frame, (totals) => picture ? likeFirst(frame, opened, present().image, totals) : sampler(frame, totals)); // prettier-ignore
  };

  /** Draws the scene at this moment, sending only what the renderer has not got, and says what it then has. */
  const drawOn = (to: Renderer, had: typeof shown, look: Look): typeof shown => {
    const { laid, settings, image } = present();
    if (going) {
      if (passes?.of !== laid) passes = { of: laid, by: passing(laid, settings, image.width) };
      const { scene: all, see } = passes.by;
      const at = `frame ${going.count}`;
      if (had?.scene !== all) to.show(all);
      if (had?.scene !== all || had.at !== at) to.move(see(going.sample));
      to.look(look);
      return { scene: all, at };
    }
    const { paths = [], recolour = 0, build, stage = {}, frame = 'picture', fit = 'fill' } = look;
    const moment = others.length || build ? (look.moment ?? 0) : 0;
    const { idle: stirs, camera } = stage;
    if (looksAt(stage, settings)) {
      const of = chainNow();
      if (moves?.of !== of) moves = { of, by: of.looking(fineOf) };
      const { by } = moves;
      const seen = seenBy(stage, laid, frame, fit, showing);
      const word = `${by.wordAt(moment, seen, paths, recolour, build)} ${JSON.stringify(stirs)}`;
      if (had?.scene !== by.scene) to.show(by.scene);
      if (had?.scene !== by.scene || had.at !== word)
        to.move(idle(by.scene, settings.shape, by.at(moment, seen, paths, recolour, build), stage));
      to.look({ ...look, ...overlay(stage, seen) });
      return { scene: by.scene, at: word };
    }
    // One that has the stamps of all keeps them for the first picture too, as it comes round again and again.
    const all = moment > 0 || (chain && had?.scene === chain.scene) ? chainNow() : undefined;
    const now = all?.scene ?? laid;
    const still = all ? all.wordAt(moment, paths, recolour, build) : '';
    const at = stirs ? `${still} ${stirs.how} ${stirs.much} ${stirs.phase} ${stirs.spot.x} ${stirs.spot.y}` : still; // prettier-ignore
    const fresh = had?.scene !== now;
    if (fresh) to.show(now);
    // Shown just now, the tiles of the first picture are there already.
    if (fresh ? all || stirs : had.at !== at)
      to.move(idle(now, settings.shape, all ? all.at(moment, paths, recolour, build) : laid.tiles, stage));
    const seen = camera ? through(look, laid, kept(laid, frame, fit), camera, camera.part) : look;
    to.look({ ...seen, ...overlay(stage) });
    return { scene: now, at };
  };

  const redraw = () => {
    if (!view?.stage?.footage) showing.clear();
    if (renderer && scene && view) shown = drawOn(renderer, shown, view);
    else if (renderer && view) renderer.look(view);
  };

  const onLost = (event: Event) => {
    // Or the context is never given back.
    event.preventDefault();
    lose();
    if (!asked) return;
    const { restore, after, done } = asked;
    asked = undefined;
    if (after !== undefined) returning = hooks.later(restore, after);
    done(true);
  };
  const onRestored = () => {
    if (state !== 'lost') return;
    waited?.();
    state = 'drawing';
    // Everything that was on the card has gone, so all of it is made again.
    attempt(() => {
      renderer = hooks.make('webgl', surface, !force);
      shown = undefined;
      redraw();
    });
    if (state === 'drawing') hooks.drawing(kind, false);
  };
  const listen = () => {
    surface.addEventListener('webglcontextlost', onLost);
    surface.addEventListener('webglcontextrestored', onRestored);
  };
  const unlisten = () => {
    surface.removeEventListener('webglcontextlost', onLost);
    surface.removeEventListener('webglcontextrestored', onRestored);
  };

  function lose(): void {
    if (state !== 'drawing') return;
    state = 'lost';
    drop();
    waited = hooks.later(() => spend(new Error('The graphics context was lost and did not come back.')), LOST_WAIT);
    hooks.drawing(kind, true);
  }

  /** Gives up the canvas, and WebGL with it. */
  function spend(error: unknown): void {
    unlisten();
    returning?.();
    drop();
    state = 'spent';
    cause = error instanceof Error ? error : new Error(String(error));
    hooks.spent(cause.message);
  }

  /** Draws, taking what goes wrong with WebGL on itself. What goes wrong in 2D is for whoever called. */
  function attempt(draw: () => void): void {
    try {
      draw();
    } catch (error) {
      if (kind !== 'webgl') throw error;
      if (error instanceof LostContext) lose();
      else spend(error);
    }
  }

  /** A video drawn by a renderer of its own, which is told what to draw for each frame. */
  const filmOf = async (
    shows: Scene,
    frame: FrameId,
    fit: FitId,
    {
      frames,
      draw,
      progress,
      stopped,
      sound,
    }: {
      frames: number;
      draw: (by: Renderer, view: View, frame: number) => void | Promise<void>;
      progress: (part: number) => void;
      stopped: () => boolean;
      sound: SoundTrack | undefined;
    },
  ): Promise<Film> => {
    const { shape } = present().settings;
    const surface = new OffscreenCanvas(1, 1);
    // Heard of here, or the rest of the film would be black.
    let lost = false;
    surface.addEventListener('webglcontextlost', () => (lost = true));
    const by = hooks.make(state === 'drawing' ? kind : 'canvas', surface, false);
    try {
      const view = framing(shows, frame, fit);
      by.show(shows);
      const drawn = async (i: number) => {
        if (lost) throw new LostContext();
        await draw(by, view, i);
        return surface;
      };
      // A frame of its own has bars where the mosaic does not reach.
      const around = frame !== 'picture' ? (shows.background ?? undefined) : undefined;
      return { bytes: await makeFilm({ view, frames, around, draw: drawn, progress, stopped, sound }), shape };
    } finally {
      discard(by);
      // Given back at once: a browser allows only so many, and takes away the oldest, which is the preview's.
      by.lose?.();
    }
  };

  const start = () => {
    if (kind === 'canvas') {
      renderer = hooks.make('canvas', surface, false);
      return;
    }
    listen();
    try {
      renderer = hooks.make('webgl', surface, !force);
    } catch (refused) {
      if (refused instanceof LostContext) {
        lose();
        return;
      }
      // A canvas whose WebGL context was refused can still be 2D. One that was given a context cannot.
      try {
        renderer = hooks.make('canvas', surface, false);
      } catch {
        spend(refused);
        return;
      }
      unlisten();
      kind = 'canvas';
    }
  };
  start();
  if (state === 'drawing') hooks.drawing(kind, false);

  return {
    get kind() {
      return kind;
    },
    canvas(next) {
      if (state !== 'spent') return;
      surface = next;
      kind = 'canvas';
      try {
        renderer = hooks.make('canvas', surface, false);
        shown = undefined;
        redraw();
      } catch {
        throw cause!;
      }
      state = 'drawing';
      hooks.drawing(kind, false);
    },
    loseContext(after, done) {
      const restore = state === 'drawing' ? renderer?.lose?.() : undefined;
      if (restore) asked = { restore, after, done };
      else done(false);
    },
    picture(image) {
      held = { image, sample: sampler(image) };
      showing = footageOf();
      going = undefined;
      passes = undefined;
      letGo();
    },
    others(pictures) {
      others = pictures;
      showing = footageOf();
      cropped = new Map([...cropped].filter(([picture]) => pictures.includes(picture)));
      links = new Map([...links].filter(([picture]) => pictures.includes(picture)));
      letGo();
      chain = undefined;
    },
    show(settings, next) {
      if (!held) throw new Error('There is no picture to draw from.');
      // Outside the attempt, since a fault here is not WebGL's and another canvas would not mend it.
      const { image } = held;
      going = undefined;
      // With the same settings it would be laid the same, and what goes where would have to be found again.
      const same = scene?.image === image && JSON.stringify(scene.settings) === JSON.stringify(settings);
      if (!same) {
        scene = { laid: layMosaic(image, settings, held.sample), settings, image };
        links = new Map();
        chain = undefined;
        written = {};
      }
      view = next;
      const { moment = 0, recolour } = next;
      const still = moment <= others.length && Number.isInteger(moment) ? moment : 0;
      const shows = still ? chainNow().still(still, recolour) : present().laid;
      attempt(redraw);
      return { tiles: shows.tiles.length };
    },
    look(next, frames) {
      view = next;
      if (scene) for (const [picture, frame] of frames ?? []) take(showing, picture, frame);
      attempt(redraw);
    },
    frame(frame, next) {
      view = next;
      // One that is not as large is of a clip that has gone.
      const fits = frame && scene?.image.width === frame.width && scene.image.height === frame.height;
      if (fits) {
        const { width, height } = frame;
        if (totals?.width !== width || totals.height !== height) totals = { width, height, table: totalsFor(frame) };
        going = { sample: sampler(frame, totals.table), count: ++counted };
      } else going = undefined;
      attempt(redraw);
    },
    finish(ms, picture) {
      if (!scene) return 1;
      const wanted = picture === undefined ? others : others.slice(picture - 1, picture);
      if (!wanted.length) return 1;
      const all = chainNow();
      const until = performance.now() + ms;
      for (const [i, one] of wanted.entries()) {
        const link = linkTo(one);
        if (!finishLink(link, until - performance.now())) return (i + link.match.done) / wanted.length;
      }
      // Only where it is older: the match may have been finished for a file.
      if (shown?.scene === all.scene) attempt(redraw);
      return 1;
    },
    svg(picture = 0, recolour = 0) {
      const { laid, settings } = present();
      const { shape } = settings;
      const of = picture ? others[picture - 1] : undefined;
      if (!of) return (written.first ??= { svg: writeSvg(laid), shape });
      if (written.other?.of === of && written.other.recolour === recolour) return written.other.file;
      finishLink(linkTo(of), Infinity);
      const file = { svg: writeSvg(chainNow().still(picture, recolour)), shape };
      written.other = { of, recolour, file };
      return file;
    },
    async film(
      { route, staging = UNSTAGED, recolour, frame = 'picture', fit = 'fill', sound },
      progress,
      stopped,
      reels,
    ) {
      const { settings, laid } = present();
      // One of its own, or it and the preview, each at another step, would make both steps again at every frame.
      const all = makeChain();
      for (const link of others.map(linkTo))
        while (!finishLink(link, SLICE)) {
          await pause();
          if (stopped()) throw new FilmStopped();
        }
      const keeps = kept(laid, frame, fit);
      const idle = idler();
      const clips = staging.clips?.some(Boolean) ?? false;
      const looks = clips || (staging.shots && canLook(settings.shape)) ? all.looking(fineOf) : undefined;
      const showing = footageOf();
      const shows = looks?.scene ?? all.scene;
      return filmOf(shows, frame, fit, {
        frames: framesOf(route),
        async draw(by, view, i) {
          const { moment, ...stage } = stageAt(elapsedOf(i, route), route, staging);
          if (stage.footage) {
            const read = await (reels ?? noReels).at(stage.footage);
            // Another list may have taken the place of this one meanwhile, and then this is of no more use.
            if (stopped()) throw new FilmStopped();
            read.forEach((pixels, n) => take(showing, stage.footage![n]!.picture, pixels));
          }
          const seen = looks && seenBy(stage, laid, frame, fit, showing);
          const tiles = looks
            ? looks.at(moment, seen!, route.paths, recolour, route.build)
            : all.at(moment, route.paths, recolour, route.build);
          by.move(idle(shows, settings.shape, tiles, stage));
          const { camera } = stage;
          by.look({ ...(camera ? through(view, laid, keeps, camera, camera.part) : view), ...overlay(stage, seen) });
        },
        progress,
        stopped,
        sound,
      });
    },
    filmClip({ frames, start, count, frame = 'picture', fit = 'fill', sound }, progress, stopped) {
      const { settings, laid, image } = present();
      const { scene: shows, see } = passing(laid, settings, image.width);
      const table = totalsFor(image);
      return filmOf(shows, frame, fit, {
        frames: count,
        async draw(by, view, i) {
          by.move(see(sampler(await frames.at(clipTimeOf(i, start)), table)));
          by.look(view);
        },
        progress,
        stopped,
        sound,
      });
    },
    pixels(scale) {
      const { laid } = present();
      // One canvas kept for this, since a browser allows only so many WebGL contexts. With the context lost or the
      // canvas spent, the 2D canvas answers.
      const by = state === 'drawing' ? kind : 'canvas';
      if (apart?.kind !== by) {
        discard(apart?.renderer);
        const spare = new OffscreenCanvas(1, 1);
        apart = { kind: by, surface: spare, renderer: hooks.make(by, spare, false) };
      }
      const width = Math.max(1, Math.round(laid.width * scale));
      const height = Math.max(1, Math.round(laid.height * scale));
      drawOn(apart.renderer, undefined, { ...view, width, height, scale, x: 0, y: 0 });
      // Copied in this same turn: a WebGL canvas is emptied once it has been shown.
      const copy = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      copy.drawImage(apart.surface, 0, 0);
      return { width, height, data: copy.getImageData(0, 0, width, height).data };
    },
  };
}
