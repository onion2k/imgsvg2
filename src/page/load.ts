/** Turns a file the user handed over into pixels, or says in plain words why it could not. */
import type { Picture as Pixels } from './messages';

/** Finer than any tile needs: at the most tiles across, each still has five pixels a side to average. */
const LONGEST_SIDE = 1024;

export class UnreadablePicture extends Error {}

export interface Picture {
  readonly pixels: Pixels;
  /** The size of the file's own picture, which may be larger. */
  readonly width: number;
  readonly height: number;
}

export async function loadPicture(file: File): Promise<Picture> {
  const url = URL.createObjectURL(file);
  try {
    // An <img> rather than createImageBitmap, which cannot read an SVG. It also turns a phone photo the right way up.
    const image = new Image();
    image.src = url;
    await image.decode().catch(() => {
      throw new UnreadablePicture(`${file.name} is not a picture this browser can read.`);
    });
    if (!image.naturalWidth || !image.naturalHeight) throw new UnreadablePicture(`${file.name} does not say its size.`);
    const scale = Math.min(1, LONGEST_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context)
      throw new UnreadablePicture('This browser would not give the page a canvas to read the picture with.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
    const pixels = { width: canvas.width, height: canvas.height, data };
    return { pixels, width: image.naturalWidth, height: image.naturalHeight };
  } finally {
    URL.revokeObjectURL(url);
  }
}
