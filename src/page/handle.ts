/**
 * What the worker does with each message: passes it to the engine and sends back the answer. Apart from the worker's
 * own file so that it can be tested with no worker, and so that each request can be seen to be answered once.
 */
import { createEngine, SLICE, type Engine, type Filming, type Hooks, type Opened } from '../draw/engine';
import { CannotFilm, FilmStopped } from '../draw/film';
import type { FromWorker, ToWorker } from './messages';

export function createHandler(
  post: (message: FromWorker, transfer?: Transferable[]) => void,
  hooks: Partial<Pick<Hooks, 'later' | 'make'>> = {},
): (message: ToWorker) => void {
  let engine: Engine | undefined;
  /** Goes up with each film, and as one is called off: only the newest goes on. */
  let films = 0;
  /** The pictures after the first, by number. */
  let others = new Map<number, Opened>();

  const film = async (from: Engine, how: Filming) => {
    const mine = ++films;
    try {
      const told = (part: number) => post({ type: 'filming', part });
      const made = await from.film(how, told, () => mine !== films);
      post({ type: 'filmed', ...made }, [made.bytes.buffer]);
    } catch (error) {
      const why = error instanceof CannotFilm ? 'cannot' : error instanceof FilmStopped ? 'cut' : 'failed';
      post({ type: 'unfilmed', why, message: String(error) });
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
        void film(engine, message);
        return;
      case 'cut':
        films++;
        return;
      case 'show':
        post({ type: 'shown', id: message.id, ...engine.show(message.settings, message.view) });
        return;
      case 'look':
        engine.look(message.view);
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
