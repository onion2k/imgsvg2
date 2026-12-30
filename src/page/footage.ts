/** The rows of the Video group for a clip: which part of it is used, and how loud it is. */
import { RATE } from '../draw/film';
import type { Size } from '../draw/footage';
import type { Clip } from './clip';
import { numberControl } from './controls';
import type { Audible } from './sound';

/** A video any longer than this could outgrow the browser's memory, in seconds. */
const LONGEST = 60;
const SHORTEST = 0.5;
const STEP = 0.1;

const down = (value: number) => Math.floor(value / STEP + 1e-6) * STEP;
/** Tenths as they are written: a third of a tenth more would show in the box. */
const tidy = (value: number) => Number(value.toFixed(1));

/** A clip in the video, and the part of it that is used, in seconds. */
export interface Take {
  readonly clip: Clip;
  /** What was asked for, once it has been. A length is had again where Start is moved back. */
  start?: number | undefined;
  length?: number | undefined;
  /** How loud it is, in hundredths, once that was asked for. */
  volume?: number | undefined;
  /** How much is left at each end for the tiles to come and go by, where nothing was asked for. */
  back: number;
  /** Whether there is anything to hear in it, once that is known. */
  hears?: Audible | undefined;
  /** What its tiles are laid from, once that is known. */
  read?: { readonly start: number; readonly size: Size } | undefined;
}

interface Limits {
  readonly min: number;
  readonly max: number;
  readonly step: number;
}

const held = (value: number, { min, max }: Limits) => tidy(Math.min(max, Math.max(min, value || 0)));

const startLimits = ({ clip }: Take): Limits => ({
  min: 0,
  max: tidy(Math.max(0, down(clip.lasts - SHORTEST))),
  step: STEP,
});
/** Where in the clip it begins. */
export const startOf = (take: Take): number => held(take.start ?? take.back, startLimits(take));

export const lengthLimits = (take: Take): Limits => {
  const max = tidy(Math.min(LONGEST, Math.max(STEP, down(take.clip.lasts - startOf(take)))));
  return { min: Math.min(SHORTEST, max), max, step: STEP };
};
/** How much of it is used. */
export const lengthOf = (take: Take): number =>
  held(take.length ?? take.clip.lasts - startOf(take) - take.back, lengthLimits(take));

/** How much of a clip to leave at each end where its tiles take so long to come. A short one keeps half to be seen whole. */
export const backFor = ({ lasts }: Clip, crossing: number): number => tidy(down(Math.min(crossing, lasts / 4)));

/** How many frames a video of it by itself has. */
export const framesOf = (take: Take): number => Math.max(1, Math.round(lengthOf(take) * RATE));

const VOLUME: Limits = { min: 0, max: 100, step: 1 };
export const volumeOf = ({ volume = VOLUME.max }: Take): number => volume;

export interface Footage {
  /** The rows are for this clip, or there is none for them. */
  show(take: Take | undefined): void;
}

/** `change` is given what is to be done, as the way round may be longer for it. */
export function createFootage(
  place: HTMLElement,
  changed: (what: 'start' | 'length' | 'volume', change: () => void) => void,
): Footage {
  const find = (id: string) => place.querySelector<HTMLElement>(`#${id}`)!;
  let take: Take | undefined;

  const show = () => {
    place.hidden = !take;
    if (!take) return;
    find('no-sound').hidden = take.hears !== 'none';
    find('volume-place').hidden = take.hears !== 'some';
    showVolume(volumeOf(take), VOLUME);
    showStart(startOf(take), startLimits(take));
    showLength(lengthOf(take), lengthLimits(take));
  };
  const row = (what: 'start' | 'length' | 'volume', limits: (take: Take) => Limits) =>
    numberControl(find(`${what}-place`), what, (value) => {
      const one = take;
      if (!one) return;
      changed(what, () => (one[what] = held(Number(value), limits(one))));
      show();
    });
  const showStart = row('start', startLimits);
  const showLength = row('length', lengthLimits);
  const showVolume = row('volume', () => VOLUME);

  return {
    show(next) {
      take = next;
      show();
    },
  };
}
