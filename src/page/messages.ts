/**
 * What passes between the page and the worker that draws for it, said once for both. Every request that is numbered is
 * answered once, under its number.
 */
import type { Settings } from '../core/settings';
import type { Bitmap, Film, Filming, FilmingClip, Kind, Look, Written } from '../draw/engine';
import type { Size } from '../draw/footage';

/** A picture's pixels, whose buffer is handed over rather than copied. */
export interface Plain {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

/** And the same with more of them, where there are more, for when it moves under its tiles. */
export interface Picture extends Plain {
  readonly fine?: Plain;
  /** That it is a frame of a clip, whose others are read as large. */
  readonly clip?: boolean;
}

export const buffersOf = ({ data, fine }: Picture): ArrayBuffer[] => [data.buffer, ...(fine ? [fine.data.buffer] : [])];

/** A clip for the worker to decode, and how large its frames are read. */
export interface ClipFile {
  readonly file: Blob;
  readonly size: Size;
}

/** What a video of a clip is to be of. */
export type ClipToFilm = Omit<FilmingClip, 'frames'> & ClipFile;

/** What a video of pictures is to be of, with the clips there are among them, the first and so on. */
export type ToFilm = Filming & { readonly clips?: readonly (ClipFile | undefined)[] };

/** What is asked about the scene as it is, once it is the newest one. */
export type Question =
  | { type: 'svg'; picture: number; recolour?: number }
  | { type: 'size'; picture: number; recolour?: number }
  /** Works a little at which tile goes where in a picture, or in all of them, and is asked again until it is done. */
  | { type: 'finish'; picture?: number }
  | { type: 'pixels'; scale: number }
  /** For the tests: loses the context, and is answered once it is lost. */
  | { type: 'lose'; restoreAfter?: number };

export type Request = { id: number } & (
  | { type: 'show'; settings: Settings; view: Look }
  /** With the frames to show of clips among the pictures, by the number each has, the first being 0. */
  | { type: 'look'; view: Look; frames?: ReadonlyMap<number, ImageBitmap> }
  | { type: 'frame'; image: ImageBitmap | undefined; view: Look }
  | Question
);

export type ToWorker =
  | { type: 'start'; canvas: OffscreenCanvas; force: Kind | undefined }
  /** The new canvas that `spent` asked for. */
  | { type: 'canvas'; canvas: OffscreenCanvas }
  | { type: 'picture'; picture: Picture }
  /**
   * The pictures to make from the first one's tiles, in order, by number, with the pixels of those that are new, and which
   * are to be whole. The rest are cropped.
   */
  | { type: 'others'; numbers: readonly number[]; fresh: ReadonlyMap<number, Picture>; whole: readonly number[] }
  /** Asked apart from the rest, as it takes seconds, and answered with `filmed` or `unfilmed`. */
  | ({ type: 'film'; film: number } & ToFilm)
  /** The same of a clip. Where the worker cannot decode it, it asks for each frame with a `step`. */
  | ({ type: 'filmClip'; film: number } & ClipToFilm)
  /** The frame that was asked for, or why there is none. */
  | { type: 'stepped'; step: number; image: ImageBitmap | undefined; reason?: string }
  /** Calls the film off. */
  | { type: 'cut' }
  | Request;

export type Reply = { id: number } & (
  | { type: 'shown'; tiles: number }
  | { type: 'looked' }
  | ({ type: 'svg' } & Written)
  | { type: 'size'; bytes: number }
  | { type: 'finish'; done: number }
  | ({ type: 'pixels' } & Bitmap)
  | { type: 'lose'; done: boolean }
);

export type FromWorker =
  | { type: 'drawing'; renderer: Kind; lost: boolean }
  /** The canvas can draw no more, and another is wanted. */
  | { type: 'spent'; reason: string }
  | { type: 'failed'; message: string }
  /** What is said of a video is under its number, as the last of one called off can come once another is begun. */
  | { type: 'filming'; film: number; part: number }
  /** Asks for what a clip shows at so many seconds, by which picture it is, the first being 0, to be answered by its number. */
  | { type: 'step'; step: number; picture: number; time: number }
  | ({ type: 'filmed'; film: number } & Film)
  /** Why there is no film: this browser cannot, it was called off, or something went wrong. */
  | { type: 'unfilmed'; film: number; why: 'cannot' | 'cut' | 'failed'; message: string }
  | Reply;
