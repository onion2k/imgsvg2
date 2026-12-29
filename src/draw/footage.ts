/**
 * The frames of a clip as pixels, however they are come by: decoded in the worker, or stepped to in the page. All are
 * made as small by the same means, or a video would be of other colours than the preview.
 */
import type { Pixels } from '../core/image';
import { frameOn } from '../core/rebuild';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The longer side of a frame as it is read: at the most tiles across, some three pixels a side to each. */
const LONGEST_SIDE = 640;

/**
 * How large a clip's frames are read: all of each, and among pictures as finely as is wanted of the part that is left once
 * it is cropped to the proportions of the first.
 */
export function readAs({ width, height }: Size, like: Size = { width, height }): Size {
  const { pixel } = frameOn({ width, height }, like.width, like.height, 'crop');
  const scale = Math.min(1, LONGEST_SIDE / (Math.max(like.width, like.height) * pixel));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

export const shrunk = (source: ImageBitmapSource, { width, height }: Size): Promise<ImageBitmap> =>
  createImageBitmap(source, { resizeWidth: width, resizeHeight: height, resizeQuality: 'medium' });

/** Reads pictures as pixels, on one canvas kept for it. Each picture is let go of once it is read. */
export function pixelReader(): (
  image: ImageBitmap,
  turn?: number,
) => Pixels & { data: Uint8ClampedArray<ArrayBuffer> } {
  let context: OffscreenCanvasRenderingContext2D | undefined;
  return (image, turn = 0) => {
    const aside = turn % 180 !== 0;
    const [width, height] = aside ? [image.height, image.width] : [image.width, image.height];
    if (context?.canvas.width !== width || context.canvas.height !== height)
      context = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
    context.clearRect(0, 0, width, height);
    context.save();
    context.translate(width / 2, height / 2);
    context.rotate((turn * Math.PI) / 180);
    context.drawImage(image, -image.width / 2, -image.height / 2);
    context.restore();
    image.close();
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  };
}

/** The frames of a clip, asked for in the order they are shown. */
export interface Frames {
  /** What is on show at so many seconds into the clip. */
  at(seconds: number): Promise<Pixels>;
  close(): void;
}

/** The clips among the pictures of a video, read together. */
export interface Reels {
  /** What each of these shows, in their order. A clip that is not among them is out of sight, and is let go of. */
  at(footage: readonly { readonly picture: number; readonly seconds: number }[]): Promise<readonly Pixels[]>;
  close(): void;
}

/**
 * Reads each clip from where it comes into sight, and again from there where that is before what was read last, as it is
 * where a loop comes round: its frames are to be had only in order.
 */
export function reelsOf(open: (picture: number, seconds: number) => Promise<Frames>): Reels {
  const all = new Map<number, { frames: Promise<Frames>; last: number }>();
  const drop = (picture: number) => {
    const one = all.get(picture);
    all.delete(picture);
    // One that would not open has nothing to close.
    one?.frames.then(
      (frames) => frames.close(),
      () => {},
    );
  };
  return {
    at(footage) {
      for (const picture of all.keys()) if (!footage.some((one) => one.picture === picture)) drop(picture);
      return Promise.all(
        footage.map(async ({ picture, seconds }) => {
          if (seconds < (all.get(picture)?.last ?? 0)) drop(picture);
          const one = all.get(picture) ?? { frames: open(picture, seconds), last: seconds };
          all.set(picture, one);
          one.last = seconds;
          return (await one.frames).at(seconds);
        }),
      );
    },
    close() {
      for (const picture of all.keys()) drop(picture);
    },
  };
}
