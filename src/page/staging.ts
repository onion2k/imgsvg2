/** The rows of the Video group for what there is to see: whether it is built, what tiles do as they stand, and the camera. */
import { idleFor, IDLES, type IdleId } from '../core/idle';
import { canLook } from '../core/looking';
import type { ShapeId } from '../core/shapes';
import { CAMERAS, CLOSE, windowOf } from '../draw/camera';
import { UNSTAGED, type Framing, type Staging } from '../draw/staging';
import { createCameras, type ShotId } from './cameras';
import { numberControl } from './controls';
import { createMarkers, type Part } from './spot';

const STRENGTH = { min: 1, max: 100, usual: UNSTAGED.strength * 100 } as const;
/** A framing can take in the whole, as the first of them mostly does. */
const FRAMED = { ...CLOSE, min: 1 };

export interface Listed {
  readonly number: number;
  readonly name: string;
  /** Something that has no camera of its own, being a clip, if it is there. */
  readonly take?: unknown;
}

export interface StagingRows {
  /** As it is for the shape there is. */
  readonly staging: Staging;
  /** Whether anything moves as a picture stands. */
  readonly stirs: boolean;
  /** Whether the first picture comes from nothing, and the last goes to it. */
  readonly builds: boolean;
  /** There is this shape, and there are several pictures or one, which is built unless it is told not to be. */
  suit(shape: ShapeId, several: boolean): void;
  /** There are these pictures, in this order, and this one of them is on show. */
  list(pictures: readonly Listed[], shown: number): void;
  /** How far the pictures after the first show their own colours, from 0 to 1. */
  recoloured(by: number): void;
  /** What of the mosaic a video keeps, where that is not all of it. */
  frame(keeps: Part | undefined): void;
  /** Whether the markers can be on show, which they are where there is a camera for them. */
  mark(can: boolean): void;
  /** There is another first picture. */
  fresh(): void;
}

/** What of the mosaic a framing takes in, in hundredths. */
function takenBy({ close, spot }: Framing, keeps: Part | undefined): Part {
  const { x, y, nearer } = windowOf({ how: 'in', close, spot, part: 1 }, keeps);
  const { left, top, width, height } = keeps ?? { left: 0, top: 0, width: 100, height: 100 };
  const from = (at: number, stays: number) => stays * 100 + (at - stays * 100) / nearer;
  return { left: from(left, x), top: from(top, y), width: width / nearer, height: height / nearer };
}

export function createStaging(
  group: HTMLElement,
  mosaic: HTMLElement,
  {
    changed,
    looked,
  }: {
    /** Something is to be otherwise, and is as it was until `change` is called: the way round may be longer for it. */
    readonly changed: (change: () => void) => void;
    /** Only what the controls are for is another. */
    readonly looked: () => void;
  },
): StagingRows {
  const find = <T extends HTMLElement>(id: string) => group.querySelector<T>(`#${id}`)!;
  const [idles, menu] = [find<HTMLSelectElement>('idle'), find<HTMLSelectElement>('camera')];
  const builders = group.querySelectorAll<HTMLInputElement>('[name="build"]');
  const movers = group.querySelectorAll<HTMLInputElement>('[name="moves"]');
  const framings = find('framings');
  const [adder, remover] = [find<HTMLButtonElement>('framing-add'), find<HTMLButtonElement>('framing-remove')];
  idles.append(...Object.entries(IDLES).map(([id, name]) => new Option(name, id)));
  menu.append(...Object.entries(CAMERAS).map(([id, name]) => new Option(name, id)));
  menu.append(new Option('Framings', 'framings'));

  let { idle, strength } = UNSTAGED;
  let shape: ShapeId = 'square';
  let several = false;
  /** What was asked for, once it has been. */
  let builds: boolean | undefined;
  let markable = false;
  const cameras = createCameras();
  /** What was asked for. One shape can do only the other. */
  let overTiles = false;
  let listed: readonly Listed[] = [];
  let shown = 0;
  let recolour = 1;
  let keeps: Part | undefined;
  const isBuilt = () => builds ?? !several;
  const byTiles = () => overTiles || !canLook(shape);

  const change = (by: () => void) => {
    changed(by);
    show();
  };
  const pick = (framing: number) => {
    cameras.pick(framing);
    show();
    looked();
  };
  const markers = createMarkers(mosaic, {
    moved: (which, spot) => {
      change(() => {
        cameras.pick(which);
        cameras.aim({ spot });
      });
    },
    chosen: pick,
  });

  const held = (value: string, { min, max }: { min: number; max: number }) =>
    Math.min(max, Math.max(min, Number(value) || 0));
  const limits = () => (cameras.now.how === 'framings' ? FRAMED : CLOSE);
  const showStrength = numberControl(find('strength-place'), 'strength', (value) => {
    change(() => (strength = Math.round(held(value, STRENGTH)) / 100));
  });
  const showClose = numberControl(find('close-place'), 'close', (value) => {
    // Tenths as they are written, as the times are.
    change(() => cameras.aim({ close: Number(held(value, limits()).toFixed(1)) }));
  });

  /** A number to choose for each framing. Those there are stay, or the one that has the keyboard would lose it. */
  const showFramings = (many: number, chosen: number) => {
    while (framings.children.length > many) framings.lastElementChild!.remove();
    while (framings.children.length < many) {
      const i = framings.children.length;
      const label = document.createElement('label');
      const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'framing' });
      radio.addEventListener('input', () => pick(i));
      label.append(radio, String(i + 1));
      framings.append(label);
    }
    const radio = framings.querySelectorAll('input')[chosen];
    if (radio) radio.checked = true;
  };
  const showCamera = () => {
    const { how, framings: all, chosen } = cameras.now;
    const { close, spot } = cameras.aimed;
    const tiles = byTiles();
    // The camera of a clip is still, whatever was chosen for what was in its place.
    const clip = !tiles && listed[shown]?.take !== undefined;
    const framed = how === 'framings' && !clip;
    const still = how === 'still' || clip;
    const whose = !tiles && listed.length > 1 ? listed[shown] : undefined;
    find('filming-name').textContent = whose ? `Camera for ${shown + 1} ${whose.name}` : 'Camera';
    menu.value = clip ? 'still' : how;
    menu.disabled = clip;
    find('clip-hint').hidden = !clip;
    menu.querySelector<HTMLOptionElement>('[value="framings"]')!.disabled = tiles;
    for (const input of movers) {
      input.checked = (input.value === 'tiles') === tiles;
      input.disabled = !canLook(shape);
    }
    find('blocks-hint').hidden = canLook(shape);
    find('colours-hint').hidden = !whose || shown === 0 || still || recolour > 0;
    find('framing-row').hidden = !framed;
    find('framing-buttons').hidden = !framed;
    if (framed) showFramings(all.length, chosen);
    adder.disabled = !cameras.room;
    remover.disabled = all.length < 2;
    find('framings-hint').hidden = !framed || cameras.room;
    showClose(close, limits());
    for (const input of find('close-place').querySelectorAll('input')) input.disabled = still;
    find('spot-hint').hidden = still;
    const spots = !markable || still ? [] : framed ? all.map((one) => one.spot) : [spot];
    markers.show(spots, framed ? chosen : 0, spots.length && framed ? takenBy({ close, spot }, keeps) : undefined);
  };
  const show = () => {
    const now = idleFor(idle, shape);
    for (const option of idles.options) option.disabled = idleFor(option.value as IdleId, shape) !== option.value;
    idles.value = now;
    find('lines-hint').hidden = idleFor('ripple', shape) === 'ripple';
    for (const input of builders) input.checked = (input.value === 'both') === isBuilt();
    showStrength(Math.round(strength * 100), STRENGTH);
    for (const input of find('strength-place').querySelectorAll('input')) input.disabled = now === 'none';
    showCamera();
  };

  idles.addEventListener('input', () => change(() => (idle = idles.value as IdleId)));
  menu.addEventListener('input', () => change(() => cameras.choose(menu.value as ShotId)));
  for (const input of builders) input.addEventListener('input', () => change(() => (builds = input.value === 'both')));
  for (const input of movers)
    input.addEventListener('input', () => {
      change(() => {
        overTiles = input.value === 'tiles';
        cameras.over(byTiles());
      });
    });
  /** The keyboard goes on with the number that is chosen, where the button it was on can no longer be pressed. */
  const pressed = (button: HTMLButtonElement, by: () => void) => {
    button.addEventListener('click', () => {
      change(by);
      if (button.disabled) framings.querySelector<HTMLInputElement>(':checked')?.focus();
    });
  };
  pressed(adder, () => cameras.add());
  pressed(remover, () => cameras.remove());
  show();

  return {
    get staging() {
      const { whole, shots } = cameras;
      const { how: camera, close, spot } = whole;
      return { idle: idleFor(idle, shape), strength, camera, close, spot, shots };
    },
    get stirs() {
      const { idle: does, camera: goes, shots } = this.staging;
      return does !== 'none' || goes !== 'still' || shots !== undefined;
    },
    get builds() {
      return isBuilt();
    },
    suit(next, many) {
      [shape, several] = [next, many];
      cameras.over(byTiles());
      show();
    },
    list(pictures, on) {
      [listed, shown] = [pictures, on];
      cameras.list(
        pictures.map(({ number }) => number),
        on,
      );
      show();
    },
    recoloured(by) {
      recolour = by;
      show();
    },
    frame(next) {
      keeps = next;
      show();
    },
    mark(can) {
      markable = can;
      show();
    },
    fresh: () => {
      cameras.centre();
      show();
    },
  };
}
