/**
 * A picture itself, to be laid over the mosaic made of it: what of it there is and where, with whatever goes round it and
 * under it. Both renderers draw from the one sheet, so that they and the tiles agree on where it lies.
 */
import type { Colour, Pixels } from '../core/image';
import { edgeOf, frameOn, type Proportions } from '../core/rebuild';

interface Size {
  readonly width: number;
  readonly height: number;
}

/** What is cut from a picture, in its own pixels, to cover the whole mosaic. It may begin outside the picture. */
export interface Sheet extends Size {
  readonly image: Pixels;
  readonly left: number;
  readonly top: number;
  /** What goes round the picture, where it does not fill the sheet. */
  readonly round?: Colour | undefined;
  /** What shows through where the picture is clear. */
  readonly background?: string | undefined;
}

/** Finer than any video, and no larger than any card can hold. */
const LONGEST = 2048;
/** Unless it is all of a picture and no more, it is at least this large, or where a tiny one is cut or ends would be out. */
const LEAST = 1024;

/** The sheet of a picture brought to the proportions of the first, from its finer copy where it has one. */
export function sheetFor(
  picture: Pixels & { readonly fine?: Pixels },
  like: Size,
  proportions: Proportions,
  background: string | undefined,
): Sheet {
  const image = picture.fine ?? picture;
  const { left, top, pixel } = frameOn(image, like.width, like.height, proportions);
  // The colour round it is as its tiles have it, which is not read from the finer copy.
  const round = proportions === 'whole' ? edgeOf(picture) : undefined;
  return { image, left, top, width: like.width * pixel, height: like.height * pixel, round, background };
}

/** Draws a sheet, no larger than it has pixels for. */
export function drawSheet({ image, left, top, width, height, round, background }: Sheet): OffscreenCanvas {
  const longest = Math.max(width, height);
  const exact = width === image.width && height === image.height;
  const by = longest > LONGEST ? LONGEST / longest : !exact && longest < LEAST ? LEAST / longest : 1;
  const canvas = new OffscreenCanvas(Math.max(1, Math.round(width * by)), Math.max(1, Math.round(height * by)));
  const plain = new OffscreenCanvas(image.width, image.height);
  const [context, own] = [canvas.getContext('2d'), plain.getContext('2d')];
  if (!context || !own) throw new Error('There is no canvas to put a picture on.');
  own.putImageData(new ImageData(new Uint8ClampedArray(image.data), image.width, image.height), 0, 0);
  if (background) {
    context.fillStyle = background;
    context.fillRect(0, 0, canvas.width, canvas.height);
  }
  const [across, down] = [canvas.width / width, canvas.height / height];
  let [x, y, wide, tall] = [-left * across, -top * down, image.width * across, image.height * down];
  if (round) {
    // On whole pixels, or a line of what is under both would show where the two meet.
    [x, y] = [Math.round(x), Math.round(y)];
    [wide, tall] = [Math.max(1, canvas.width - 2 * x), Math.max(1, canvas.height - 2 * y)];
    context.fillStyle = `rgb(${round.r} ${round.g} ${round.b} / ${round.a})`;
    context.fillRect(0, 0, x, canvas.height);
    context.fillRect(x + wide, 0, canvas.width, canvas.height);
    context.fillRect(x, 0, wide, y);
    context.fillRect(x, y + tall, wide, canvas.height);
  }
  context.imageSmoothingQuality = 'medium';
  context.drawImage(plain, x, y, wide, tall);
  return canvas;
}

export interface Keeping<T> {
  /** Makes what is wanted and is not there yet, and lets go of what is no longer wanted. */
  keep(sheets: readonly Sheet[]): void;
  get(sheet: Sheet): T;
}

/** What a renderer has made of each sheet, as that is slow and there is one for many frames. */
export function keeping<T>(make: (sheet: Sheet) => T, drop: (made: T) => void = () => {}): Keeping<T> {
  const held = new Map<Sheet, T>();
  const get = (sheet: Sheet): T => {
    const known = held.get(sheet);
    if (known !== undefined) return known;
    const made = make(sheet);
    held.set(sheet, made);
    return made;
  };
  return {
    keep(sheets) {
      for (const [sheet, made] of held) {
        if (sheets.includes(sheet)) continue;
        drop(made);
        held.delete(sheet);
      }
      sheets.forEach(get);
    },
    get,
  };
}
