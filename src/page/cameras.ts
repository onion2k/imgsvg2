/**
 * The cameras that are chosen: one for each picture, which moves it under its tiles, and one for the tiles, which goes
 * closer on them for the whole of a video. It holds them, and knows nothing of the page.
 */
import type { Spot } from '../core/idle';
import { CLOSE, type Camera, type CameraId } from '../draw/camera';
import type { Framing, Shot } from '../draw/staging';

export type ShotId = CameraId | 'framings';

/** The most framings to a picture, and the most in all beyond the first of each, or a video could be too large to hold. */
export const MOST_FRAMINGS = 5;
export const MOST_MORE = 12;

const MIDDLE: Spot = { x: 0.5, y: 0.5 };

/** One of them, as it was left. What it would be as another is kept, for when it is that again. */
interface Held {
  how: ShotId;
  close: number;
  spot: Spot;
  /** None until it has been asked for them. */
  framings: Framing[];
  chosen: number;
}

const usual = (): Held => ({ how: 'still', close: CLOSE.usual, spot: MIDDLE, framings: [], chosen: 0 });

export interface Cameras {
  /** The one that the controls are for. */
  readonly now: Readonly<Held>;
  /** What the slider and the marker are for: that camera, or the framing of it that is chosen. */
  readonly aimed: Framing;
  /** Whether another framing can be had. */
  readonly room: boolean;
  /** The one camera of all the video, which is still where the pictures have their own. */
  readonly whole: Camera;
  /** What each picture does, in their order, or nothing where none of them moves. */
  readonly shots: readonly Shot[] | undefined;
  /** The pictures there are, by their own numbers, and which is on show. */
  list(pictures: readonly number[], shown: number): void;
  /** Whether it is the tiles that the camera goes closer on. */
  over(tiles: boolean): void;
  choose(how: ShotId): void;
  aim(to: Partial<Framing>): void;
  /** Another framing is what the controls are for. */
  pick(framing: number): void;
  add(): void;
  remove(): void;
  /** There is another first picture, whose middle is as good a place as any. */
  centre(): void;
}

export function createCameras(): Cameras {
  const tiles = usual();
  const own = new Map<number, Held>([[0, usual()]]);
  let pictures: readonly number[] = [0];
  let shown = 0;
  let overTiles = false;
  /** The camera of the tiles has been changed since it was taken from a picture. */
  let touched = false;

  const ofShown = () => own.get(pictures[shown]!)!;
  const now = () => (overTiles ? tiles : ofShown());
  const more = () =>
    pictures.reduce((sum, number) => {
      const { how, framings } = own.get(number)!;
      return sum + (how === 'framings' ? framings.length - 1 : 0);
    }, 0);
  const shotOf = ({ how, close, spot, framings }: Held): Shot =>
    how === 'framings' ? { how, framings: [...framings] } : { how, close, spot };
  /** Turns one to framings: the whole and what it was close to, or those it had, as far as there is room. */
  const frame = (one: Held) => {
    const room = MOST_MORE - more();
    one.how = 'framings';
    if (!one.framings.length) {
      one.framings = [{ close: 1, spot: MIDDLE }, { close: one.close, spot: one.spot }]; // prettier-ignore
      one.chosen = 1;
    }
    one.framings.length = Math.min(one.framings.length, 1 + room);
    one.chosen = Math.min(one.chosen, one.framings.length - 1);
  };

  return {
    get now() {
      return now();
    },
    get aimed() {
      const { how, framings, chosen, close, spot } = now();
      return how === 'framings' ? framings[chosen]! : { close, spot };
    },
    get room() {
      return now().framings.length < MOST_FRAMINGS && more() < MOST_MORE;
    },
    get whole() {
      const { how, close, spot } = overTiles ? tiles : own.get(0)!;
      return { how: overTiles && how !== 'framings' ? how : 'still', close, spot };
    },
    get shots() {
      if (overTiles) return undefined;
      const all = pictures.map((number) => shotOf(own.get(number)!));
      return all.some(({ how }) => how !== 'still') ? all : undefined;
    },
    list(next, on) {
      for (const [i, number] of next.entries()) {
        if (own.has(number)) continue;
        const { how, close } = own.get(next[i - 1] ?? 0)!;
        const fresh = { ...usual(), close };
        own.set(number, fresh);
        // Those before it count, and it does not yet.
        pictures = next.slice(0, i);
        if (how === 'framings') frame(fresh);
        else fresh.how = how;
      }
      pictures = next;
      shown = on;
    },
    over(to) {
      if (to === overTiles) return;
      const one = ofShown();
      if (to) {
        const { close, spot } = one.how === 'framings' ? one.framings[one.chosen]! : one;
        // The tiles cannot turn to what is on them already.
        Object.assign(tiles, { how: one.how === 'framings' ? 'in' : one.how, close: Math.max(CLOSE.min, close), spot });
      } else if (touched && one.how !== 'framings') {
        Object.assign(one, { how: tiles.how, close: tiles.close, spot: tiles.spot });
      }
      [overTiles, touched] = [to, false];
    },
    choose(how) {
      touched = true;
      if (how === 'framings') frame(now());
      else now().how = how;
    },
    aim(to) {
      touched = true;
      const one = now();
      if (one.how === 'framings') one.framings[one.chosen] = { ...one.framings[one.chosen]!, ...to };
      else Object.assign(one, to);
    },
    pick(framing) {
      now().chosen = framing;
    },
    add() {
      const one = now();
      const { close } = one.framings[one.chosen]!;
      one.framings.push({ close: Math.max(CLOSE.min, close), spot: MIDDLE });
      one.chosen = one.framings.length - 1;
    },
    remove() {
      const one = now();
      one.framings.splice(one.chosen, 1);
      one.chosen = Math.min(one.chosen, one.framings.length - 1);
    },
    centre() {
      const first = own.get(0)!;
      first.framings = first.framings.map(({ close }) => ({ close, spot: MIDDLE }));
      first.spot = tiles.spot = MIDDLE;
    },
  };
}
