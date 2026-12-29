/** The rows of the Video group for all of a video: whether it is built, what tiles do as they stand, and the camera. */
import { idleFor, IDLES, type IdleId } from '../core/idle';
import type { ShapeId } from '../core/shapes';
import { CAMERAS, CLOSE, type CameraId } from '../draw/camera';
import { UNSTAGED, type Staging } from '../draw/staging';
import { numberControl } from './controls';
import { createMarker } from './spot';

const STRENGTH = { min: 1, max: 100, usual: UNSTAGED.strength * 100 } as const;

export interface StagingRows {
  /** As it is for the shape there is. */
  readonly staging: Staging;
  /** Whether the first picture comes from nothing, and the last goes to it. */
  readonly builds: boolean;
  /** There is this shape, and there are several pictures or one, which is built unless it is told not to be. */
  suit(shape: ShapeId, several: boolean): void;
  /** Whether the marker can be on show, which it is where there is a camera for it. */
  mark(can: boolean): void;
  /** There is another picture. */
  fresh(): void;
}

export function createStaging(
  group: HTMLElement,
  mosaic: HTMLElement,
  {
    changed,
    built,
  }: {
    readonly changed: () => void;
    /** Whether it is built has changed, and is as it was until `change` is called. */
    readonly built: (change: () => void) => void;
  },
): StagingRows {
  const find = <T extends HTMLElement>(id: string) => group.querySelector<T>(`#${id}`)!;
  const [idles, cameras] = [find<HTMLSelectElement>('idle'), find<HTMLSelectElement>('camera')];
  const builders = group.querySelectorAll<HTMLInputElement>('[name="build"]');
  idles.append(...Object.entries(IDLES).map(([id, name]) => new Option(name, id)));
  cameras.append(...Object.entries(CAMERAS).map(([id, name]) => new Option(name, id)));

  let { idle, strength, camera, close } = UNSTAGED;
  let shape: ShapeId = 'square';
  let several = false;
  /** What was asked for, once it has been. */
  let builds: boolean | undefined;
  let markable = false;
  const isBuilt = () => builds ?? !several;
  const marker = createMarker(mosaic, () => changed());

  const held = (value: string, { min, max }: { min: number; max: number }) =>
    Math.min(max, Math.max(min, Number(value) || 0));
  const showStrength = numberControl(find('strength-place'), 'strength', (value) => {
    strength = Math.round(held(value, STRENGTH)) / 100;
    show();
    changed();
  });
  const showClose = numberControl(find('close-place'), 'close', (value) => {
    // Tenths as they are written, as the times are.
    close = Number(held(value, CLOSE).toFixed(1));
    show();
    changed();
  });
  const show = () => {
    const now = idleFor(idle, shape);
    for (const option of idles.options) option.disabled = idleFor(option.value as IdleId, shape) !== option.value;
    idles.value = now;
    find('lines-hint').hidden = idleFor('ripple', shape) === 'ripple';
    cameras.value = camera;
    for (const input of builders) input.checked = (input.value === 'both') === isBuilt();
    showStrength(Math.round(strength * 100), STRENGTH);
    showClose(close, CLOSE);
    const still = camera === 'still';
    for (const input of find('strength-place').querySelectorAll('input')) input.disabled = now === 'none';
    for (const input of find('close-place').querySelectorAll('input')) input.disabled = still;
    find('spot-hint').hidden = still;
    marker.show(markable && !still);
  };

  idles.addEventListener('input', () => {
    idle = idles.value as IdleId;
    show();
    changed();
  });
  cameras.addEventListener('input', () => {
    camera = cameras.value as CameraId;
    show();
    changed();
  });
  for (const input of builders)
    input.addEventListener('input', () => {
      built(() => (builds = input.value === 'both'));
      show();
    });
  show();

  return {
    get staging() {
      return { idle: idleFor(idle, shape), strength, camera, close, spot: marker.spot };
    },
    get builds() {
      return isBuilt();
    },
    suit(next, many) {
      [shape, several] = [next, many];
      show();
    },
    mark(can) {
      markable = can;
      show();
    },
    fresh: () => marker.centre(),
  };
}
