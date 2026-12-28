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
import type { Settings } from '../core/settings';
import { canvasRenderer } from './canvas';
import { LostContext, type Renderer, type Surface, type View } from './renderer';
import { webglRenderer } from './webgl';

export type Kind = 'webgl' | 'canvas';

/** The file of a scene, and the shape it was made with, which names the download. */
export interface Written {
  readonly svg: string;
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
  show(settings: Settings, view: View): { tiles: number };
  look(view: View): void;
  svg(): Written;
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
  let scene: { laid: Scene; shape: Settings['shape'] } | undefined;
  /** The newest view asked for, whether or not it could be drawn. */
  let view: View | undefined;
  let written: Written | undefined;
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
    discard(apart?.renderer);
    apart = undefined;
  };

  const redraw = () => {
    if (!renderer) return;
    if (scene) renderer.show(scene.laid);
    if (view) renderer.look(view);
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
    show(settings, next) {
      if (!held) throw new Error('There is no picture to draw from.');
      // Outside the attempt, since a fault here is not WebGL's and another canvas would not mend it.
      const laid = layMosaic(held.image, settings, held.sample);
      scene = { laid, shape: settings.shape };
      written = undefined;
      view = next;
      attempt(() => {
        renderer?.show(laid);
        renderer?.look(next);
      });
      return { tiles: laid.tiles.length };
    },
    look(next) {
      view = next;
      attempt(() => renderer?.look(next));
    },
    svg() {
      const { laid, shape } = present();
      return (written ??= { svg: writeSvg(laid), shape });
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
      apart.renderer.show(laid);
      apart.renderer.look({ width, height, scale, x: 0, y: 0 });
      // Copied in this same turn: a WebGL canvas is emptied once it has been shown.
      const copy = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      copy.drawImage(apart.surface, 0, 0);
      return { width, height, data: copy.getImageData(0, 0, width, height).data };
    },
  };
}
