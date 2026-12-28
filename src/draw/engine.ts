/**
 * The preview without its page or its messages: it holds the picture, the scene laid from it and the renderer that
 * draws it, and writes the file from that same scene. Kept apart from the worker so that what it chooses and remembers
 * can be tested with neither.
 *
 * It also sees to it that something right is drawn whatever becomes of WebGL. A context that is lost is waited for a
 * little. One that has failed, or has not come back, leaves its canvas spent, since a canvas that has been WebGL can
 * never be 2D: another is asked for, and on that the 2D canvas draws what was wanted, from then on.
 */
import { sampler, type Pixels, type Sampler } from '../core/image';
import { layMosaic, writeSvg, type Scene } from '../core/mosaic';
import { pathOf, usual, type Motion } from '../core/movement';
import { croppedLike } from '../core/rebuild';
import type { Settings } from '../core/settings';
import { canvasRenderer } from './canvas';
import { framing, makeFilm } from './film';
import { pairOf, type Pair } from './pair';
import { LostContext, type Renderer, type Surface, type View } from './renderer';
import { webglRenderer } from './webgl';

export type Kind = 'webgl' | 'canvas';

/** Where the mosaic is looked at from, and when. */
export interface Look extends View {
  /** From 0, the first picture, which it is where this is left out, to 1, the second made from its tiles. */
  readonly moment?: number;
  /** How the tiles get from the one to the other. */
  readonly motion?: Motion;
  /** How far the tiles go towards the second picture's colours, from 0, where they keep their own, to 1. */
  readonly recolour?: number;
}

/** The file of a scene, and the shape it was made with, which names the download. */
export interface Written {
  readonly svg: string;
  readonly shape: Settings['shape'];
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
  picture(pixels: Pixels): void;
  /** The picture to make from the first one's tiles, or none. It is seen once there is a scene laid after it. */
  second(pixels: Pixels | undefined): void;
  show(settings: Settings, view: Look): { tiles: number };
  look(view: Look): void;
  /**
   * Works at which tile goes where in the second picture, for so many milliseconds, and says whether that is done. It
   * begins from a quick guess, and what is on show is brought up to date only once it is done.
   */
  finish(ms: number): boolean;
  /** The file of the first picture or, where there is a second, of that made from its tiles. */
  svg(rebuilt?: boolean, recolour?: number): Written;
  /**
   * A video of the tiles going there and back, of the pictures and settings as they are now, whatever they become
   * while it is made. It throws a CannotFilm where this browser cannot, and a FilmStopped once `stopped` says so.
   */
  film(how: Pick<Look, 'motion' | 'recolour'>, progress: (part: number) => void, stopped: () => boolean): Promise<Film>;
  /** The present scene drawn apart, by the same kind of renderer, at this many pixels to each of its own. */
  pixels(scale: number): Bitmap;
}

/** A renderer of each kind. Left to choose, WebGL done in software is refused, the 2D canvas being the faster then. */
function make(kind: Kind, surface: Surface, choosing: boolean): Renderer {
  return kind === 'canvas' ? canvasRenderer(surface) : webglRenderer(surface, { failIfMajorPerformanceCaveat: choosing }); // prettier-ignore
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
  let held: { image: Pixels; sample: Sampler } | undefined;
  let other: Pixels | undefined;
  /** The second picture cropped to suit the first, which is slow, and so is kept until either changes. */
  let cropped: { like: Pixels; image: Pixels; sample: Sampler } | undefined;
  let scene: { laid: Scene; settings: Settings; image: Pixels } | undefined;
  /** The two pictures under the present settings, once anything but the first has been wanted. */
  let pair: Pair | undefined;
  /** The newest view asked for, whether or not it could be drawn. */
  let view: Look | undefined;
  /** What the renderer has been shown: which scene, and which of its moments. */
  let shown: { scene: Scene; at: string } | undefined;
  let written: { first?: Written; rebuilt?: { recolour: number; file: Written } } = {};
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

  const pairNow = (): Pair => {
    const { laid, settings, image } = present();
    if (cropped?.like !== image) {
      const fitted = croppedLike(other!, image);
      cropped = { like: image, image: fitted, sample: sampler(fitted) };
    }
    return (pair ??= pairOf(laid, cropped, settings));
  };

  /** Draws the scene at this moment, sending only what the renderer has not got, and says what it then has. */
  const drawOn = (to: Renderer, had: typeof shown, look: Look): typeof shown => {
    const { laid } = present();
    const { motion = usual('sweep'), recolour = 0 } = look;
    const moment = other ? (look.moment ?? 0) : 0;
    // One that has the stamps of both keeps them for the first picture too, as it comes round again and again.
    const both = moment > 0 || (pair && had?.scene === pair.scene) ? pairNow() : undefined;
    const now = both?.scene ?? laid;
    const at = both ? `${moment} ${pathOf(motion)} ${recolour} ${both.version}` : '';
    const fresh = had?.scene !== now;
    if (fresh) to.show(now);
    if (both && (fresh || had.at !== at)) to.move(both.at(moment, motion, recolour));
    to.look(look);
    return { scene: now, at };
  };

  const redraw = () => {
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
    },
    second(image) {
      other = image;
      cropped = undefined;
    },
    show(settings, next) {
      if (!held) throw new Error('There is no picture to draw from.');
      // Outside the attempt, since a fault here is not WebGL's and another canvas would not mend it.
      const laid = layMosaic(held.image, settings, held.sample);
      scene = { laid, settings, image: held.image };
      pair = undefined;
      written = {};
      view = next;
      const rebuilt = other && next.moment === 1 ? pairNow().still(next.recolour) : undefined;
      attempt(redraw);
      return { tiles: (rebuilt ?? laid).tiles.length };
    },
    look(next) {
      view = next;
      attempt(redraw);
    },
    finish(ms) {
      if (!other || !scene) return true;
      const both = pairNow();
      if (!both.finish(ms)) return false;
      // Only where it is older: the match may have been finished for a file.
      if (shown?.scene === both.scene) attempt(redraw);
      return true;
    },
    svg(rebuilt = false, recolour = 0) {
      const { laid, settings } = present();
      const { shape } = settings;
      if (!rebuilt || !other) return (written.first ??= { svg: writeSvg(laid), shape });
      if (written.rebuilt?.recolour === recolour) return written.rebuilt.file;
      const both = pairNow();
      both.finish(Infinity);
      const file = { svg: writeSvg(both.still(recolour)), shape };
      written.rebuilt = { recolour, file };
      return file;
    },
    async film({ motion = usual('sweep'), recolour }, progress, stopped) {
      const { settings } = present();
      if (!other) throw new Error('There is no second picture to film.');
      const both = pairNow();
      const surface = new OffscreenCanvas(1, 1);
      // Heard of here, or the rest of the film would be black.
      let lost = false;
      surface.addEventListener('webglcontextlost', () => (lost = true));
      const by = hooks.make(state === 'drawing' ? kind : 'canvas', surface, false);
      try {
        const seen = framing(both.scene);
        // The whole of the match is not much beside the film.
        both.finish(Infinity);
        by.show(both.scene);
        const draw = (moment: number) => {
          if (lost) throw new LostContext();
          by.move(both.at(moment, motion, recolour));
          by.look(seen);
          return surface;
        };
        return { bytes: await makeFilm({ view: seen, motion, draw, progress, stopped }), shape: settings.shape };
      } finally {
        discard(by);
        // Given back at once: a browser allows only so many, and takes away the oldest, which is the preview's.
        by.lose?.();
      }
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
