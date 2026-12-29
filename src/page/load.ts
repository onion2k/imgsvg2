/** Turns a file the user handed over into pixels, or says in plain words why it could not. */
import type { Size } from '../draw/footage';
import type { Picture as Pixels, Plain } from './messages';

/** Finer than any tile needs: at the most tiles across, each still has five pixels a side to average. */
const LONGEST_SIDE = 1024;
/** What is kept besides, for a picture that moves under its tiles: close in, each has as many pixels left as it needs. */
const FINEST_SIDE = 2048;

export class UnreadablePicture extends Error {}

export interface Picture {
  readonly pixels: Pixels;
  /** The size of the file's own picture, which may be larger. */
  readonly width: number;
  readonly height: number;
  /** A small copy for the strip, or nothing where there is none to be had. */
  readonly small: Blob | undefined;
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
    const longest = Math.max(image.naturalWidth, image.naturalHeight);
    const scale = Math.min(1, LONGEST_SIDE / longest);
    // One that is drawn has as many as it is asked for, whatever size it says it is.
    const drawn = file.type === 'image/svg+xml';
    const finer = drawn ? FINEST_SIDE / longest : Math.min(1, FINEST_SIDE / longest);
    const pixels = { ...read(image, scale), ...(finer > scale ? { fine: read(image, finer) } : {}) };
    return {
      pixels,
      width: image.naturalWidth,
      height: image.naturalHeight,
      small: await smallOf(image, sizeOf(image), STRIP),
    };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function read(image: HTMLImageElement, scale: number): Plain {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
  canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) throw new UnreadablePicture('This browser would not give the page a canvas to read the picture with.');
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const { data } = context.getImageData(0, 0, canvas.width, canvas.height);
  return { width: canvas.width, height: canvas.height, data };
}

/** The longer side of a small picture to know one by: enough for the finest screens. */
const THUMB = 132;
/** The same for the strip, where a picture that stands for long is drawn far wider. */
export const STRIP = 480;

const sizeOf = ({ naturalWidth: width, naturalHeight: height }: HTMLImageElement): Size => ({ width, height });

/** It is drawn before this gives anything back, so what it is drawn from can be let go of at once. */
export function smallOf(image: CanvasImageSource, { width, height }: Size, longest: number): Promise<Blob | undefined> {
  const scale = Math.min(1, longest / Math.max(width, height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width * scale));
  canvas.height = Math.max(1, Math.round(height * scale));
  canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
  return new Promise((resolve) => canvas.toBlob((blob) => resolve(blob ?? undefined)));
}

/** A small copy of a picture, or nothing where there is none to be had. */
export async function thumbOf(file: File): Promise<Blob | undefined> {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    return await smallOf(image, sizeOf(image), THUMB);
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}
