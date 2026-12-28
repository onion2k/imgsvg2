/**
 * What passes between the page and the worker that draws for it, said once for both. Every request that is numbered is
 * answered once, under its number.
 */
import type { MovementId } from '../core/movement';
import type { Settings } from '../core/settings';
import type { Bitmap, Film, Kind, Look, Written } from '../draw/engine';

/** A picture's pixels, whose buffer is handed over rather than copied. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

/** What is asked about the scene as it is, once it is the newest one. */
export type Question =
  | { type: 'svg'; rebuilt: boolean; recolour?: number }
  | { type: 'size'; rebuilt: boolean; recolour?: number }
  /** Works a little at which tile goes where in the second picture, and is asked again until it is done. */
  | { type: 'finish' }
  | { type: 'pixels'; scale: number }
  /** For the tests: loses the context, and is answered once it is lost. */
  | { type: 'lose'; restoreAfter?: number };

export type Request = { id: number } & (
  { type: 'show'; settings: Settings; view: Look } | { type: 'look'; view: Look } | Question
);

export type ToWorker =
  | { type: 'start'; canvas: OffscreenCanvas; force: Kind | undefined }
  /** The new canvas that `spent` asked for. */
  | { type: 'canvas'; canvas: OffscreenCanvas }
  | { type: 'picture'; picture: Picture }
  /** The picture to make from the first one's tiles, or none. */
  | { type: 'second'; picture: Picture | undefined }
  /** Asked apart from the rest, as it takes seconds, and answered with `filmed` or `unfilmed`. */
  | { type: 'film'; movement: MovementId; recolour: number }
  /** Calls the film off. */
  | { type: 'cut' }
  | Request;

export type Reply = { id: number } & (
  | { type: 'shown'; tiles: number }
  | { type: 'looked' }
  | ({ type: 'svg' } & Written)
  | { type: 'size'; bytes: number }
  | { type: 'finish'; done: boolean }
  | ({ type: 'pixels' } & Bitmap)
  | { type: 'lose'; done: boolean }
);

export type FromWorker =
  | { type: 'drawing'; renderer: Kind; lost: boolean }
  /** The canvas can draw no more, and another is wanted. */
  | { type: 'spent'; reason: string }
  | { type: 'failed'; message: string }
  | { type: 'filming'; part: number }
  | ({ type: 'filmed' } & Film)
  /** Why there is no film: this browser cannot, it was called off, or something went wrong. */
  | { type: 'unfilmed'; why: 'cannot' | 'cut' | 'failed'; message: string }
  | Reply;
