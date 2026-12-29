/**
 * The sums of the strip: how wide each stretch of the video is drawn, where its line is, and what time a drag comes to.
 * A piece is a fixed width and its time besides, or a picture with no pause could be neither seen nor pressed.
 */
import type { Span } from '../core/movement';

/** One stretch as it lies in the strip, in pixels from its start. */
export interface Piece {
  readonly span: Span;
  readonly left: number;
  readonly width: number;
}

/** What a piece is before any time is added: enough of a picture to know it by, and to press. */
const PICTURE = 44;
const CROSSING = 20;

/** How many pixels a second is. At the least, the shortest crossing there can be is still wide enough to press. */
export const SCALES = { min: 24, max: 48 };

/** The stop with nothing in it is only a gap. */
const fixed = ({ kind, whose }: Span): number => (kind === 'crossing' ? CROSSING : whose === undefined ? 0 : PICTURE);

export function piecesOf(spans: readonly Span[], scale: number): Piece[] {
  let left = 0;
  return spans.map((span) => {
    const piece = { span, left, width: fixed(span) + (span.lasts / 1000) * scale };
    left += piece.width;
    return piece;
  });
}

const endOf = (pieces: readonly Piece[]): number => {
  const last = pieces.at(-1);
  return last ? last.left + last.width : 0;
};

export const widthOf = (spans: readonly Span[], scale: number): number => endOf(piecesOf(spans, scale));

/** The scale at which it all fills so much room, as far as that can be. Past the least, it is for scrolling. */
export function scaleFor(spans: readonly Span[], room: number): number {
  const lasts = spans.reduce((sum, span) => sum + span.lasts, 0) / 1000;
  return Math.min(SCALES.max, Math.max(SCALES.min, (room - widthOf(spans, 0)) / lasts));
}

/** Where the line is so long after the start. It goes evenly along each piece, so faster over the fixed part of a short one. */
export function lineAt(elapsed: number, pieces: readonly Piece[]): number {
  const piece = pieces.findLast(({ span }) => span.at <= elapsed);
  if (!piece) return 0;
  const { span, left, width } = piece;
  // Past the end there is a way home that the strip does not show, where a video is told to end while it is on it.
  return span.lasts ? left + width * Math.min(1, (elapsed - span.at) / span.lasts) : left;
}

/**
 * What a time in seconds comes to as an edge is dragged so many pixels, held to its limits. The pause of a picture with
 * framings is had at each of them, so the drag is shared among so many.
 */
export function draggedTo(
  from: number,
  moved: number,
  scale: number,
  { min, max, step }: { readonly min: number; readonly max: number; readonly step: number },
  shares = 1,
): number {
  const to = Math.min(max, Math.max(min, from + moved / scale / shares));
  // Tenths as they are written: a third of a tenth more would show.
  return Number((Math.round(to / step) * step).toFixed(1));
}
