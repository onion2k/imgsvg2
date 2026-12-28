/**
 * One tile's picture, as data: a renderer draws it from this, and the SVG is written from it. Were it only markup, a
 * renderer would have to read the file back, and the two could come to differ.
 */
import { tidy, type Box } from './outline';

export type Stamp =
  | {
      readonly kind: 'path';
      /** The outline, as an SVG path. */
      readonly d: string;
      /** Its bounds in its own pixels about the tile's centre, with `place` applied, so that it can be drawn apart. */
      readonly box: Box;
      /** Where a path drawn in units of its own goes: moved by (x, y) after being scaled. */
      readonly place?: { readonly x: number; readonly y: number; readonly scale: number };
      /** How much of what is under it it hides, over and above the tile's own colour. */
      readonly opacity?: number;
    }
  | {
      /** A letter, centred on the origin. It has no box: how big it comes out depends on the fonts where it is drawn. */
      readonly kind: 'text';
      readonly letter: string;
      readonly family: string;
      readonly weight: number;
      readonly size: number;
      /** The baseline, below the centre. */
      readonly y: number;
    };

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escaped = (text: string) => text.replace(/[&<>"']/g, (c) => ESCAPES[c]!);

/** The stamp as SVG, with these attributes on it. Numbers are rounded here and nowhere before. */
export function stampMarkup(stamp: Stamp, attributes: string): string {
  if (stamp.kind === 'text') {
    const { letter, family, weight, size, y } = stamp;
    const style = `font-family="${family}" font-weight="${weight}" font-size="${tidy(size)}" text-anchor="middle"`;
    return `<text ${attributes} ${style} y="${tidy(y)}">${escaped(letter)}</text>`;
  }
  const { d, place, opacity } = stamp;
  if (!place) return `<path ${attributes} d="${d}"/>`;
  const transform = `translate(${tidy(place.x)} ${tidy(place.y)}) scale(${Math.round(place.scale * 1e5) / 1e5})`;
  // A group, so that the transform of each use goes outside the stamp's own.
  return `<g ${attributes}><path opacity="${opacity ?? 1}" transform="${transform}" d="${d}"/></g>`;
}
