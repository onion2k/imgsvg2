/**
 * What the worker does with each message: passes it to the engine and sends back the answer. Apart from the worker's
 * own file so that it can be tested with no worker, and so that each request can be seen to be answered once.
 */
import { decoded } from '../draw/decode';
import { createEngine, SLICE, type Engine, type Film, type Hooks, type Opened } from '../draw/engine';
import { CannotFilm, FilmStopped } from '../draw/film';
import { pixelReader, reelsOf, type Frames } from '../draw/footage';
import type { ClipFile, ClipToFilm, FromWorker, Plain, ToFilm, ToWorker } from './messages';

export function createHandler(
  post: (message: FromWorker, transfer?: Transferable[]) => void,
  hooks: Partial<Pick<Hooks, 'later' | 'make'>> = {},
): (message: ToWorker) => void {
  let engine: Engine | undefined;
  /** Goes up with each film, and as one is called off: only the newest goes on. */
  let films = 0;
  /** The pictures after the first, by number. */
  let others = new Map<number, Opened>();

  const read = pixelReader();
  /** The frames that are asked of the page, one of each clip in sight, and are waited for. */
  let steps = 0;
  const awaited = new Map<number, { done: (image: ImageBitmap) => void; refused: (error: Error) => void }>();
  const steppedOf = (picture: number): Frames => ({
    at: async (time) => {
      const step = ++steps;
      const image = await new Promise<ImageBitmap>((done, refused) => {
        awaited.set(step, { done, refused });
        post({ type: 'step', step, picture, time });
      });
      return read(image);
    },
    close() {},
  });
  const cut = () => {
    films++;
    for (const { refused } of awaited.values()) refused(new FilmStopped());
    awaited.clear();
  };
  /** The frames of a clip from so many seconds on: decoded here or, where it cannot be, had of the page. */
  const framesOf = async ({ file, size }: ClipFile, picture: number, seconds: number): Promise<Frames> => {
    const own = await decoded(file, size);
    if (!own) return steppedOf(picture);
    // A file can be other than it says, which is seen at its first frame.
    if (await own.at(seconds).then(() => true, () => false)) return own; // prettier-ignore
    own.close();
    return steppedOf(picture);
  };

  /** Each frame by where its clip is among the pictures now. One that has been taken away is not wanted. */
  const inOrder = (frames: ReadonlyMap<number, ImageBitmap>) => {
    const numbers = [0, ...others.keys()];
    const found = new Map<number, Plain>();
    for (const [number, image] of frames) {
      const picture = numbers.indexOf(number);
      if (picture < 0) image.close();
      else found.set(picture, read(image));
    }
    return found;
  };

  const filmClip = async (
    from: Engine,
    { file, size, ...how }: ClipToFilm,
    ...rest: [(part: number) => void, () => boolean]
  ) => {
    const frames = await framesOf({ file, size }, 0, how.start);
    try {
      if (rest[1]()) throw new FilmStopped();
      return await from.filmClip({ ...how, frames }, ...rest);
    } finally {
      frames.close();
    }
  };
  const filmAll = async (
    from: Engine,
    { clips = [], ...how }: ToFilm,
    ...rest: [(part: number) => void, () => boolean]
  ) => {
    const reels = reelsOf((picture, seconds) => {
      const clip = clips[picture];
      return clip ? framesOf(clip, picture, seconds) : Promise.reject(new Error('That picture is not a clip.'));
    });
    try {
      return await from.film(how, ...rest, reels);
    } finally {
      reels.close();
    }
  };

  const film = async (
    number: number,
    make: (told: (part: number) => void, stopped: () => boolean) => Promise<Film>,
  ) => {
    cut();
    const mine = ++films;
    try {
      const made = await make(
        (part) => post({ type: 'filming', film: number, part }),
        () => mine !== films,
      );
      post({ type: 'filmed', film: number, ...made }, [made.bytes.buffer]);
    } catch (error) {
      const why = error instanceof CannotFilm ? 'cannot' : error instanceof FilmStopped ? 'cut' : 'failed';
      post({ type: 'unfilmed', film: number, why, message: String(error) });
    }
  };

  const handle = (message: ToWorker): void => {
    if (message.type === 'start') {
      engine = createEngine(message.canvas, message.force, {
        ...hooks,
        drawing: (renderer, lost) => post({ type: 'drawing', renderer, lost }),
        spent: (reason) => post({ type: 'spent', reason }),
      });
      return;
    }
    // Without one, what stopped it being made has already been said.
    if (!engine) return;
    const from = engine;
    switch (message.type) {
      case 'canvas':
        engine.canvas(message.canvas);
        return;
      case 'picture':
        engine.picture(message.picture);
        return;
      case 'others': {
        const { numbers, fresh, whole } = message;
        const as = (number: number): Opened => {
          const picture: Opened = (fresh.get(number) ?? others.get(number))!;
          const proportions = whole.includes(number) ? 'whole' : 'crop';
          // The same one as long as nothing about it is other, since what was worked out goes by that.
          return (picture.proportions ?? 'crop') === proportions ? picture : { ...picture, proportions };
        };
        others = new Map(numbers.map((number) => [number, as(number)]));
        engine.others([...others.values()]);
        return;
      }
      case 'film':
        void film(message.film, (told, stopped) => filmAll(from, message, told, stopped));
        return;
      case 'filmClip':
        void film(message.film, (told, stopped) => filmClip(from, message, told, stopped));
        return;
      case 'stepped': {
        const { step, image, reason } = message;
        const one = awaited.get(step);
        awaited.delete(step);
        if (!one) image?.close();
        else if (image) one.done(image);
        else one.refused(new Error(reason));
        return;
      }
      case 'cut':
        cut();
        return;
      case 'show':
        post({ type: 'shown', id: message.id, ...engine.show(message.settings, message.view) });
        return;
      case 'look':
        engine.look(message.view, message.frames && inOrder(message.frames));
        post({ type: 'looked', id: message.id });
        return;
      case 'frame':
        engine.frame(message.image && read(message.image), message.view);
        post({ type: 'looked', id: message.id });
        return;
      case 'svg':
        post({ type: 'svg', id: message.id, ...engine.svg(message.picture, message.recolour) });
        return;
      case 'size':
        post({
          type: 'size',
          id: message.id,
          bytes: new Blob([engine.svg(message.picture, message.recolour).svg]).size,
        });
        return;
      case 'finish':
        post({ type: 'finish', id: message.id, done: engine.finish(SLICE, message.picture) });
        return;
      case 'pixels': {
        const bitmap = engine.pixels(message.scale);
        post({ type: 'pixels', id: message.id, ...bitmap }, [bitmap.data.buffer]);
        return;
      }
      case 'lose':
        engine.loseContext(message.restoreAfter, (done) => post({ type: 'lose', id: message.id, done }));
    }
  };

  return (message) => {
    try {
      handle(message);
    } catch (error) {
      post({ type: 'failed', message: error instanceof Error ? error.message : String(error) });
    }
  };
}
