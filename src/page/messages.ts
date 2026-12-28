/**
 * What passes between the page and the worker that draws for it, said once for both. Every request that is numbered is
 * answered once, under its number.
 */
import type { Settings } from '../core/settings';
import type { Bitmap, Kind, Written } from '../draw/engine';
import type { View } from '../draw/renderer';

/** A picture's pixels, whose buffer is handed over rather than copied. */
export interface Picture {
  readonly width: number;
  readonly height: number;
  readonly data: Uint8ClampedArray<ArrayBuffer>;
}

/** What is asked about the scene as it is, once it is the newest one. */
export type Question =
  | { type: 'svg' }
  | { type: 'size' }
  | { type: 'pixels'; scale: number }
  /** For the tests: loses the context, and is answered once it is lost. */
  | { type: 'lose'; restoreAfter?: number };

export type Request = { id: number } & (
  { type: 'show'; settings: Settings; view: View } | { type: 'look'; view: View } | Question
);

export type ToWorker =
  | { type: 'start'; canvas: OffscreenCanvas; force: Kind | undefined }
  /** The new canvas that `spent` asked for. */
  | { type: 'canvas'; canvas: OffscreenCanvas }
  | { type: 'picture'; picture: Picture }
  | Request;

export type Reply = { id: number } & (
  | { type: 'shown'; tiles: number }
  | { type: 'looked' }
  | ({ type: 'svg' } & Written)
  | { type: 'size'; bytes: number }
  | ({ type: 'pixels' } & Bitmap)
  | { type: 'lose'; done: boolean }
);

export type FromWorker =
  | { type: 'drawing'; renderer: Kind; lost: boolean }
  /** The canvas can draw no more, and another is wanted. */
  | { type: 'spent'; reason: string }
  | { type: 'failed'; message: string }
  | Reply;
