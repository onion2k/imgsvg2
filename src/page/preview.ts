/**
 * The preview as the page has it: a canvas the size of the frame, sitting still behind what scrolls, and a worker that
 * draws on it. The page's own element for the mosaic is empty; wherever it is put, the worker is told to draw there,
 * so that scrolling, zooming and fitting are the page's and the drawing is not. Where the worker finds that its canvas
 * can draw no more, a new one takes its place.
 */
import type { Settings } from '../core/settings';
import type { Bitmap, Film, Kind, Look, Timed, Written } from '../draw/engine';
import { buffersOf, type ClipToFilm, type FromWorker, type Picture, type ToFilm, type ToWorker } from './messages';
import { createQueue } from './queue';

interface Size {
  readonly width: number;
  readonly height: number;
}

export class NoFilm extends Error {
  constructor(
    readonly why: 'cannot' | 'cut' | 'failed',
    message: string,
  ) {
    super(message);
  }
}

/** What a clip shows at so many seconds, by which picture it is, the first being 0. */
export type Step = (picture: number, seconds: number) => Promise<ImageBitmap>;

export interface Preview {
  /** The picture to draw from, which is handed over and is the worker's from then on. */
  picture(picture: Picture): void;
  /** Draws these settings, whose mosaic is this large, where the element for it is by then. */
  show(settings: Settings, size: Size, told: (shown: { tiles: number }) => void): void;
  /** The element for the mosaic may have moved. */
  look(): void;
  /**
   * The pictures to make from the first one's tiles, in order, by numbers of the page's own. Those that are new are
   * handed over like the first, and those left out are let go. Some are to be whole, and the rest cropped.
   */
  others(numbers: readonly number[], fresh: ReadonlyMap<number, Picture>, whole: readonly number[]): void;
  /** Which moment is looked at from now on, how the tiles come to each picture, and what else there is to see at it. */
  at(time: Timed): void;
  /** How far the tiles go towards the colours of the picture they make from now on, from 0 to 1: drawn, in the file and filmed. */
  recolour(part: number): void;
  /** Works a little at which tile goes where in a picture, or in all, and says how much of that is done, from 0 to 1. */
  finish(picture?: number): Promise<number>;
  /** The file of a picture, the first being 0. */
  svg(picture: number): Promise<Written>;
  /** How large that file is, in bytes. */
  bytes(picture: number): Promise<number>;
  /**
   * A video of the tiles going from picture to picture. It is turned away with a NoFilm, which says why. `step` gives what a
   * clip among them shows at so many seconds, for one that the worker cannot decode.
   */
  film(how: Omit<ToFilm, 'recolour'>, step: Step, progress: (part: number) => void): Promise<Film>;
  /** A frame of a clip to draw in place of the picture, until there is none. */
  frame(image: ImageBitmap | undefined): void;
  /** A frame of a clip that is among the pictures, by its number, the first being 0. */
  footage(number: number, image: ImageBitmap): void;
  /** The same of a clip by itself. */
  filmClip(how: ClipToFilm, step: Step, progress: (part: number) => void): Promise<Film>;
  /** Calls the film off. */
  cut(): void;
  pixels(scale: number): Promise<Bitmap>;
  drawn(): Promise<void>;
  renderer(): Kind | undefined;
  /** Whether the context is lost just now. */
  lost(): boolean;
  /** Loses the context, for a test, and resolves once it is lost: false where there is none to lose. */
  loseContext(restoreAfter?: number): Promise<boolean>;
}

/** Whether this browser has what drawing away from the page takes. */
export const canPreview = (): boolean =>
  typeof Worker === 'function' &&
  typeof OffscreenCanvas === 'function' &&
  'transferControlToOffscreen' in HTMLCanvasElement.prototype;

export function createPreview({
  canvas: first,
  mosaic,
  force,
  failed,
}: {
  canvas: HTMLCanvasElement;
  /** The element that stands where the mosaic is, as large as it is shown. */
  mosaic: HTMLElement;
  /** A renderer asked for by name, for the tests. */
  force: Kind | undefined;
  /** Nothing more will be drawn. */
  failed: (message: string) => void;
}): Preview {
  const worker = new Worker(new URL('./draw.worker.ts', import.meta.url), { type: 'module' });
  const post = (message: ToWorker, transfer: Transferable[] = []) => worker.postMessage(message, transfer);

  let canvas = first;
  let size: Size = { width: 1, height: 1 };
  let kind: Kind | undefined;
  let lost = false;
  let stopped = false;
  /** The canvas in the screen's own pixels. */
  let screen: Size = { width: 1, height: 1 };

  let time: Timed = {};
  let recolour = 0;
  let filming: { number: number; step: Step; progress: (part: number) => void; done: (film: Film) => void; refused: (why: NoFilm) => void } | undefined; // prettier-ignore

  let films = 0;
  const begin = (one: Omit<NonNullable<typeof filming>, 'number'>): number => {
    filming?.refused(new NoFilm('cut', 'Another was begun.'));
    filming = { number: ++films, ...one };
    return films;
  };
  /** The video that is being made, where what was heard is of that one. */
  const madeNow = ({ film }: { film: number }) => (filming?.number === film ? filming : undefined);

  const view = (): Look => {
    const at = mosaic.getBoundingClientRect();
    const frame = canvas.getBoundingClientRect();
    const ratio = devicePixelRatio;
    // Taken to whole pixels, as the browser takes a picture: half a pixel out, every edge would be drawn soft.
    const x = Math.round((at.left - frame.left) * ratio);
    const y = Math.round((at.top - frame.top) * ratio);
    // There is one scale, taken from the longer side: a pixel's rounding of the shorter side of a sliver would put
    // the far end of the longer one a long way out.
    const [from, to, length] =
      size.width >= size.height ? [x, (at.right - frame.left) * ratio, size.width] : [y, (at.bottom - frame.top) * ratio, size.height]; // prettier-ignore
    return { ...screen, ...time, recolour, scale: (Math.round(to) - from) / length, x, y };
  };

  const queue = createQueue({
    send: (request) => {
      const images = request.type === 'look' ? [...(request.frames?.values() ?? [])] : request.type === 'frame' && request.image ? [request.image] : []; // prettier-ignore
      post(request, images);
    },
    view,
  });

  const fail = (message: string) => {
    stopped = true;
    queue.fail(message);
    filming?.refused(new NoFilm('failed', message));
    worker.terminate();
    failed(message);
  };
  worker.onmessage = ({ data }: MessageEvent<FromWorker>) => {
    if (data.type === 'drawing') [kind, lost] = [data.renderer, data.lost];
    else if (data.type === 'spent') {
      // Said for whoever wonders why the drawing has become slower.
      console.warn(`The preview is now drawn in 2D: ${data.reason}`);
      swap();
    } else if (data.type === 'failed') fail(data.message);
    else if (data.type === 'filming') madeNow(data)?.progress(data.part);
    else if (data.type === 'step') {
      const { step, picture, time } = data;
      const asked = filming?.step(picture, time) ?? Promise.reject(new Error('There is no clip.'));
      asked.then(
        (image) => post({ type: 'stepped', step, image }, [image]),
        (error: unknown) => post({ type: 'stepped', step, image: undefined, reason: String(error) }),
      );
    } else if (data.type === 'filmed') madeNow(data)?.done(data);
    else if (data.type === 'unfilmed') madeNow(data)?.refused(new NoFilm(data.why, data.message));
    else queue.reply(data);
  };
  worker.onerror = (event) => fail(event.message || 'The worker stopped.');
  worker.onmessageerror = () => fail('A message from the worker could not be read.');

  const hand = (make: (offscreen: OffscreenCanvas) => ToWorker) => {
    const offscreen = canvas.transferControlToOffscreen();
    post(make(offscreen), [offscreen]);
  };
  hand((offscreen) => ({ type: 'start', canvas: offscreen, force }));

  const measure = (entry?: ResizeObserverEntry) => {
    // One last word may be had of a canvas that has been taken away.
    if (entry && entry.target !== canvas) entry = undefined;
    const { width, height } = canvas.getBoundingClientRect();
    const rounded = { width: Math.round(width * devicePixelRatio), height: Math.round(height * devicePixelRatio) };
    // Exact where the browser says it, but not believed where it is far from what was worked out, as it is where a
    // screen is only emulated.
    const exact = entry?.devicePixelContentBoxSize?.[0];
    const near =
      exact && Math.abs(exact.inlineSize - rounded.width) <= 1 && Math.abs(exact.blockSize - rounded.height) <= 1;
    screen = near ? { width: exact.inlineSize, height: exact.blockSize } : rounded;
    queue.look();
  };
  const resized = new ResizeObserver(([entry]) => measure(entry));
  const observe = () => {
    try {
      resized.observe(canvas, { box: 'device-pixel-content-box' });
    } catch {
      // Not every browser knows that box.
      resized.observe(canvas);
    }
  };
  observe();
  // A window moved to another screen, or zoomed, changes the pixels to one without changing any size in CSS.
  const watchRatio = () => {
    matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener(
      'change',
      () => {
        measure();
        watchRatio();
      },
      { once: true },
    );
  };
  watchRatio();
  // At once, so that the first scene has a canvas to be drawn on.
  measure();

  /** A canvas like the old one, in its place, for the worker to draw on instead. */
  function swap(): void {
    if (stopped) return;
    const fresh = canvas.cloneNode(false) as HTMLCanvasElement;
    // The old one's size, which is the worker's to set.
    fresh.removeAttribute('width');
    fresh.removeAttribute('height');
    resized.unobserve(canvas);
    canvas.replaceWith(fresh);
    canvas = fresh;
    hand((offscreen) => ({ type: 'canvas', canvas: offscreen }));
    observe();
    measure();
  }

  return {
    picture: (picture) => post({ type: 'picture', picture }, buffersOf(picture)),
    others: (numbers, fresh, whole) =>
      post({ type: 'others', numbers, fresh, whole }, [...fresh.values()].flatMap(buffersOf)),
    at: (next) => {
      time = next;
    },
    recolour: (part) => {
      recolour = part;
    },
    film: (how, step, progress) =>
      new Promise((done, refused) => {
        const film = begin({ step, progress, done, refused });
        post({ type: 'film', film, ...how, recolour });
      }),
    frame: (image) => queue.frame(image),
    footage: (number, image) => queue.footage(number, image),
    filmClip: (how, step, progress) =>
      new Promise((done, refused) => {
        const film = begin({ step, progress, done, refused });
        post({ type: 'filmClip', film, ...how });
      }),
    cut() {
      filming?.refused(new NoFilm('cut', 'It was called off.'));
      filming = undefined;
      post({ type: 'cut' });
    },
    show(settings, next, told) {
      // With the scene waiting, the view is read only as the two are sent, so this cannot be read with the old scene.
      size = next;
      queue.show(settings, told);
    },
    look: () => queue.look(),
    svg: (picture) => queue.ask({ type: 'svg', picture, recolour }),
    bytes: async (picture) => (await queue.ask({ type: 'size', picture, recolour })).bytes,
    finish: async (picture) =>
      (await queue.ask(picture === undefined ? { type: 'finish' } : { type: 'finish', picture })).done,
    pixels: (scale) => queue.ask({ type: 'pixels', scale }),
    drawn: () => queue.idle(),
    renderer: () => kind,
    lost: () => lost,
    loseContext: async (restoreAfter) => (await queue.ask({ type: 'lose', restoreAfter })).done,
  };
}
