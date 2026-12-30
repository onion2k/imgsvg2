/** The rows of the Video group for a clip: which part of it is used. */
import { RATE } from '../draw/film';
import type { Clip } from './clip';
import { numberControl } from './controls';

/** A video any longer than this could outgrow the browser's memory, in seconds. */
const LONGEST = 60;
const SHORTEST = 0.5;
const STEP = 0.1;

const down = (value: number) => Math.floor(value / STEP + 1e-6) * STEP;
/** Tenths as they are written: a third of a tenth more would show in the box. */
const tidy = (value: number) => Number(value.toFixed(1));

export interface Footage {
  /** The clip that is open, if one is. */
  readonly clip: Clip | undefined;
  /** Where in it to begin, and how much to use, in seconds. */
  readonly start: number;
  readonly length: number;
  /** How many frames its video has. */
  readonly frames: number;
  /** Another clip is open, or none. The last is let go of. */
  open(clip: Clip | undefined): void;
}

export function createFootage(group: HTMLElement, changed: (what: 'start' | 'length') => void): Footage {
  const find = (id: string) => group.querySelector<HTMLElement>(`#${id}`)!;
  let clip: Clip | undefined;
  let start = 0;
  /** How much was asked for, which is had again where Start is moved back. */
  let asked = LONGEST;

  const room = () => (clip?.lasts ?? SHORTEST) - start;
  const starts = () => ({ min: 0, max: tidy(Math.max(0, down((clip?.lasts ?? 0) - SHORTEST))), step: STEP });
  const lengths = () => {
    const max = tidy(Math.min(LONGEST, Math.max(STEP, down(room()))));
    return { min: Math.min(SHORTEST, max), max, step: STEP };
  };
  const held = (value: number, { min, max }: { min: number; max: number }) =>
    tidy(Math.min(max, Math.max(min, value || 0)));
  const length = () => held(asked, lengths());

  const show = () => {
    showStart(start, starts());
    showLength(length(), lengths());
  };
  const showStart = numberControl(find('start-place'), 'start', (value) => {
    start = held(Number(value), starts());
    show();
    changed('start');
  });
  const showLength = numberControl(find('length-place'), 'length', (value) => {
    asked = held(Number(value), lengths());
    show();
    changed('length');
  });

  return {
    get clip() {
      return clip;
    },
    get start() {
      return start;
    },
    get length() {
      return length();
    },
    get frames() {
      return Math.max(1, Math.round(length() * RATE));
    },
    open(next) {
      clip?.close();
      clip = next;
      [start, asked] = [0, LONGEST];
      group.classList.toggle('plays-clip', next !== undefined);
      if (next) show();
    },
  };
}
