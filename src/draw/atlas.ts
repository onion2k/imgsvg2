/**
 * The atlas WebGL stamps tiles from: each stamp drawn once, white, at a little over the size it is seen at. Where each
 * goes is worked out apart from the drawing, so that it can be tested with no canvas. Too many stamps, or one too large,
 * cannot be allowed to overrun the largest texture there is, or nothing at all would be drawn.
 */
import type { ReadyStamp } from './stamp2d';

/** Clear texels round each stamp, so that the smaller copies of the texture do not take in a neighbour. */
export const PADDING = 4;

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Cell extends Size {
  readonly x: number;
  readonly y: number;
}

export interface Packing extends Size {
  /** In the order the sizes were given. */
  readonly cells: Cell[];
}

/** Sets the sizes in rows, tallest first. Undefined where they will not go in a square this large. */
export function pack(sizes: readonly Size[], limit: number): Packing | undefined {
  // A row about as long as the whole would be across if square, and never shorter than the widest.
  const area = sizes.reduce((sum, { width, height }) => sum + width * height, 0);
  const widest = sizes.reduce((most, { width }) => Math.max(most, width), 1);
  if (widest > limit || area > limit * limit) return undefined;
  const cells = new Array<Cell>(sizes.length);
  const order = sizes.map((_, i) => i).sort((a, b) => sizes[b]!.height - sizes[a]!.height);
  for (let row = Math.min(limit, Math.max(widest, Math.ceil(Math.sqrt(area) * 1.1))); ; row = limit) {
    let [x, y, tallest, width] = [0, 0, 0, 1];
    for (const i of order) {
      const size = sizes[i]!;
      if (x + size.width > row) {
        x = 0;
        y += tallest;
        tallest = 0;
      }
      cells[i] = { x, y, width: size.width, height: size.height };
      x += size.width;
      tallest = Math.max(tallest, size.height);
      width = Math.max(width, x);
    }
    const height = Math.max(1, y + tallest);
    if (height <= limit) return { cells, width, height };
    // The longest row there can be has been tried.
    if (row === limit) return undefined;
  }
}

export interface Plan extends Packing {
  /** Texels to a pixel of the mosaic. */
  readonly resolution: number;
  /** Which stamps are in it, one to each cell. */
  readonly members: number[];
  /** Whether every stamp is in it. */
  readonly whole: boolean;
}

/**
 * What goes in the atlas and how large. Every stamp at the resolution wanted, if they fit; failing that only those in
 * sight; and failing that the same again at half the resolution, which is soft but is at least a picture.
 */
export function planAtlas(boxes: readonly Size[], wanted: number, limit: number, seen: () => number[]): Plan {
  const sized = (members: number[], resolution: number) =>
    members.map((i) => ({
      width: Math.ceil(boxes[i]!.width * resolution) + 2 * PADDING,
      height: Math.ceil(boxes[i]!.height * resolution) + 2 * PADDING,
    }));
  const all = boxes.map((_, i) => i);
  let some: number[] | undefined;
  for (let resolution = wanted; resolution > 2 ** -20; resolution /= 2) {
    const full = pack(sized(all, resolution), limit);
    if (full) return { ...full, resolution, members: all, whole: true };
    some ??= seen();
    const part = pack(sized(some, resolution), limit);
    if (part) return { ...part, resolution, members: some, whole: false };
  }
  throw new Error('The tiles will not fit in any atlas.');
}

export interface Atlas extends Plan {
  readonly canvas: OffscreenCanvas;
  /** For each member, how far in texels it was moved down, to put a letter's baseline on a whole one. */
  readonly shifts: number[];
  /** For each member, whether it has colours of its own, as an emoji does, and so must not be tinted. */
  readonly coloured: boolean[];
}

const powerOfTwo = (n: number): number => 2 ** Math.ceil(Math.log2(n));

/** Below this, a channel of a stamp drawn in white was not left white. */
const WHITE = 240;

export function drawAtlas(plan: Plan, stamps: readonly ReadyStamp[]): Atlas {
  // Each side a power of two, so that every smaller copy of the texture is exactly half the last and nothing drifts.
  const width = powerOfTwo(plan.width);
  const height = powerOfTwo(plan.height);
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('No canvas to draw the atlas on.');
  const { resolution } = plan;
  const shifts = plan.members.map((member, i) => {
    const stamp = stamps[member]!;
    const cell = plan.cells[i]!;
    const top = cell.y + PADDING - stamp.box.y * resolution;
    // The canvas puts a baseline on a whole pixel whatever it is told, so it is moved there, and by how much is kept.
    const standing = top + (stamp.baseline ?? 0) * resolution;
    const shift = stamp.baseline === undefined ? 0 : Math.round(standing) - standing;
    context.setTransform(resolution, 0, 0, resolution, cell.x + PADDING - stamp.box.x * resolution, top + shift);
    context.fillStyle = '#ffffff';
    stamp.draw(context, 1, resolution);
    return shift;
  });
  const coloured = plan.members.map(() => false);
  // Looked at only for letters, which are the only stamps that can bring colours of their own.
  plan.members.forEach((member, i) => {
    if (stamps[member]!.baseline === undefined) return;
    const cell = plan.cells[i]!;
    const { data } = context.getImageData(cell.x, cell.y, cell.width, cell.height);
    for (let at = 0; at < data.length; at += 4) {
      if (data[at + 3]! > 128 && Math.min(data[at]!, data[at + 1]!, data[at + 2]!) < WHITE) {
        coloured[i] = true;
        return;
      }
    }
  });
  return { ...plan, width, height, canvas, coloured, shifts };
}
