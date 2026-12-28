/**
 * One stamp made ready for a 2D context. The canvas renderer draws the tiles with it, and the atlas that WebGL stamps
 * from is drawn with it too, so that the two cannot come to have different ideas of what a tile looks like.
 */
import { tidy, type Box } from '../core/outline';
import type { Stamp } from '../core/stamp';

export type Context2d = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export interface ReadyStamp {
  /** What its ink can cover, in its own pixels about the tile's centre. */
  readonly box: Box;
  /** How far the box goes from the centre, whichever way the tile is turned. */
  readonly reach: number;
  /** For a letter, which may be one with colours of its own, where it stands below the centre. */
  readonly baseline: number | undefined;
  /**
   * Lays the stamp about the origin in the context's fill colour, at this alpha times the stamp's own. `magnified` is
   * the canvas pixels to one of the stamp's, the size a letter is laid out at. A letter leaves the context scaled, so it
   * is for the caller to set the transform before each.
   */
  draw(context: Context2d, alpha: number, magnified: number): void;
}

/** A letter's ink may lie a little outside what it is measured at, by this part of its size. */
const LEEWAY = 0.08;

function lettering(context: Context2d, stamp: Stamp & { kind: 'text' }, magnified = 1): void {
  context.font = `${stamp.weight} ${Number(tidy(stamp.size)) * magnified}px ${stamp.family}`;
  context.textAlign = 'center';
  context.textBaseline = 'alphabetic';
}

const reachOf = ({ x, y, width, height }: Box): number =>
  Math.hypot(Math.max(Math.abs(x), Math.abs(x + width)), Math.max(Math.abs(y), Math.abs(y + height)));

/** A distance in canvas pixels, taken up to the next sixty-fourth of one, as Chrome takes a baseline. */
export const sixtyFourths = (pixels: number): number => Math.ceil(pixels * 64) / 64;

/** The context is only measured with, for a letter, which has no box until it is known what fonts there are. */
export function readyStamp(context: Context2d, stamp: Stamp): ReadyStamp {
  if (stamp.kind === 'text') {
    lettering(context, stamp);
    const ink = context.measureText(stamp.letter);
    const spare = stamp.size * LEEWAY + 1;
    const box = {
      x: -ink.actualBoundingBoxLeft - spare,
      y: stamp.y - ink.actualBoundingBoxAscent - spare,
      width: ink.actualBoundingBoxLeft + ink.actualBoundingBoxRight + 2 * spare,
      height: ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent + 2 * spare,
    };
    return {
      box,
      reach: reachOf(box),
      baseline: Number(tidy(stamp.y)),
      draw(to, alpha, magnified) {
        // Chrome lays the file's text out at the size it is seen, not at its own and then magnified, and an emoji's
        // shape and place are not the same the two ways. It also takes the baseline up to a sixty-fourth of a pixel,
        // without which one row of letters in several lands a pixel higher here than in the file.
        lettering(to, stamp, magnified);
        to.globalAlpha = alpha;
        to.scale(1 / magnified, 1 / magnified);
        to.fillText(stamp.letter, 0, sixtyFourths(Number(tidy(stamp.y)) * magnified));
      },
    };
  }
  const { d, box, place, opacity = 1 } = stamp;
  let path = new Path2D(d);
  if (place) {
    const placed = new Path2D();
    placed.addPath(path, { a: place.scale, d: place.scale, e: place.x, f: place.y });
    path = placed;
  }
  return {
    box,
    reach: reachOf(box),
    baseline: undefined,
    draw(to, alpha) {
      to.globalAlpha = alpha * opacity;
      to.fill(path);
    },
  };
}
