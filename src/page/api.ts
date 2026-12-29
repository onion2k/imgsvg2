/**
 * What a test can ask of the page, as window.imgsvg. The preview is drawn where the page cannot read it, so the tests
 * ask the worker for what they would otherwise have read from it.
 */
import type { Bitmap, Kind } from '../draw/engine';

export interface TestApi {
  /** Resolves once everything asked for so far has been drawn. */
  drawn(): Promise<void>;
  /** The file of what is on show. */
  svg(): Promise<string>;
  /** The scene drawn apart, by the same kind of renderer, at this many pixels to each of its own. */
  pixels(scale: number): Promise<Bitmap>;
  /** Holds the tiles at a moment, a whole number being a picture, counted from 0, and what follows the last the way home: or, where it is built, 1 past the last is nothing. */
  rebuild(moment: number): Promise<void>;
  /** Holds all there is to see at so many seconds into the video, the camera and what tiles do as they stand included. */
  hold(seconds: number): Promise<void>;
  /** The video, without saving it. */
  film(): Promise<Uint8Array>;
  /** Which kind is drawing, once one is. */
  renderer(): Kind | undefined;
  /** Whether that one's context is lost just now, so that nothing is being drawn. */
  lost(): boolean;
  /**
   * Loses the present context, and gives it back after this many milliseconds if told to. Resolves once it is lost,
   * with false where there was none to lose.
   */
  loseContext(restoreAfter?: number): Promise<boolean>;
}

declare global {
  interface Window {
    imgsvg: TestApi;
  }
}
