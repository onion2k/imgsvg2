/**
 * The frames of a clip as pixels, however they are come by: decoded in the worker, or stepped to in the page. All are
 * made as small by the same means, or a video would be of other colours than the preview.
 */
import type { Pixels } from '../core/image';

export interface Size {
  readonly width: number;
  readonly height: number;
}

/** The longer side of a frame as it is read: at the most tiles across, some three pixels a side to each. */
const LONGEST_SIDE = 640;

/** How large a clip's frames are read. */
export function readAs({ width, height }: Size): Size {
  const scale = Math.min(1, LONGEST_SIDE / Math.max(width, height));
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
