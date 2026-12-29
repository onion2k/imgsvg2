/** A picture as plain pixels, and the average colour of any part of it. */

/** The shape of the browser's own ImageData, so that one can be handed straight in. */
export interface Pixels {
  readonly width: number;
  readonly height: number;
  /** Red, green, blue and alpha, 0 to 255, row by row. */
  readonly data: ArrayLike<number>;
}

export interface Colour {
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** 0 to 1. */
  readonly a: number;
}

/** The average colour of the box of the picture centred on (x, y), all measured in pixels. */
export type Sampler = (x: number, y: number, size: number) => Colour;

/**
 * Room for the running totals of a picture so large. One can be handed to `sampler` again for another of the same size,
 * as the frames of a clip are, and what was read through it before is then no longer to be asked.
 */
export const totalsFor = ({ width, height }: { readonly width: number; readonly height: number }): Float64Array =>
  new Float64Array((width + 1) * 4 * (height + 1));

/**
 * Averages through a table of running totals, so a tile costs the same however many pixels are under it. Colours are
 * weighted by how opaque they are: otherwise the hidden black behind a transparent pixel darkens the edge of a cut-out.
 */
export function sampler(image: Pixels, totals = totalsFor(image)): Sampler {
  const { width, height, data } = image;
  const stride = (width + 1) * 4;
  for (let y = 0; y < height; y++) {
    const row = [0, 0, 0, 0];
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const alpha = data[from + 3]!;
      const to = (y + 1) * stride + (x + 1) * 4;
      for (let c = 0; c < 4; c++) {
        row[c]! += c === 3 ? alpha : data[from + c]! * alpha;
        totals[to + c] = totals[to - stride + c]! + row[c]!;
      }
    }
  }

  return (x, y, size) => {
    // At least one whole pixel, and always inside: a tile hanging off the edge takes the colour of the edge.
    const [x0, x1] = range(x, size, width);
    const [y0, y1] = range(y, size, height);
    const sum = (c: number) =>
      totals[y1 * stride + x1 * 4 + c]! -
      totals[y0 * stride + x1 * 4 + c]! -
      totals[y1 * stride + x0 * 4 + c]! +
      totals[y0 * stride + x0 * 4 + c]!;
    const alpha = sum(3);
    if (alpha === 0) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: sum(0) / alpha, g: sum(1) / alpha, b: sum(2) / alpha, a: alpha / 255 / ((x1 - x0) * (y1 - y0)) };
  };
}

/** A picture read between its pixels, and with more of them than the still is laid from, where there are more. */
export interface Fine {
  readonly sample: Sampler;
  readonly width: number;
  readonly height: number;
}

/**
 * The same, but read between the pixels, so that what moves by less than one changes by less than one. It is for a picture
 * that moves under its tiles, and is kept from the stills, whose every colour would come out a little other.
 */
export function smoothSampler({ width, height, data }: Pixels): Sampler {
  let solid = true;
  for (let i = 3; i < data.length && solid; i += 4) solid = data[i] === 255;
  // Most pictures have nothing clear in them, and then the totals are whole numbers that take a third of the room.
  const parts = solid ? 3 : 4;
  const stride = (width + 1) * parts;
  const totals = solid ? new Uint32Array(stride * (height + 1)) : new Float64Array(stride * (height + 1));
  const row = [0, 0, 0, 0];
  for (let y = 0; y < height; y++) {
    row.fill(0);
    for (let x = 0; x < width; x++) {
      const from = (y * width + x) * 4;
      const to = (y + 1) * stride + (x + 1) * parts;
      const alpha = solid ? 1 : data[from + 3]!;
      for (let c = 0; c < parts; c++) {
        row[c]! += c === 3 ? alpha : data[from + c]! * alpha;
        totals[to + c] = totals[to - stride + c]! + row[c]!;
      }
    }
  }

  // Asked of 50,000 tiles to a frame, and so with nothing made on the way but the answer.
  let [red, green, blue, clear] = [0, 0, 0, 0];
  /** Adds so much of what is above and to the left of a corner, which may be partway through a pixel. */
  const add = (x: number, y: number, sign: number) => {
    const column = Math.min(width - 1, Math.floor(x));
    const line = Math.min(height - 1, Math.floor(y));
    const u = x - column;
    const v = (y - line) * sign;
    const above = line * stride + column * parts;
    const under = above + stride;
    const a = (1 - u) * (sign - v);
    const b = u * (sign - v);
    const c = (1 - u) * v;
    const d = u * v;
    const next = above + parts;
    const last = under + parts;
    red += a * totals[above]! + b * totals[next]! + c * totals[under]! + d * totals[last]!;
    green += a * totals[above + 1]! + b * totals[next + 1]! + c * totals[under + 1]! + d * totals[last + 1]!;
    blue += a * totals[above + 2]! + b * totals[next + 2]! + c * totals[under + 2]! + d * totals[last + 2]!;
    if (!solid) clear += a * totals[above + 3]! + b * totals[next + 3]! + c * totals[under + 3]! + d * totals[last + 3]!; // prettier-ignore
  };
  // Clipped to the picture, as whole pixels are, and never less than one.
  const low = (centre: number, size: number, limit: number) => Math.min(limit - 1, Math.max(0, centre - size / 2));
  return (x, y, size) => {
    const wide = Math.max(1, size);
    const left = low(x, wide, width);
    const top = low(y, wide, height);
    const right = Math.min(width, Math.max(left + 1, x + wide / 2));
    const bottom = Math.min(height, Math.max(top + 1, y + wide / 2));
    red = green = blue = clear = 0;
    add(right, bottom, 1);
    add(left, bottom, -1);
    add(right, top, -1);
    add(left, top, 1);
    const area = (right - left) * (bottom - top);
    if (solid) return { r: red / area, g: green / area, b: blue / area, a: 1 };
    // Less than nothing is left of what is clear, by rounding.
    if (clear < 1e-3) return { r: 0, g: 0, b: 0, a: 0 };
    return { r: red / clear, g: green / clear, b: blue / clear, a: clear / 255 / area };
  };
}

function range(centre: number, size: number, limit: number): [number, number] {
  const low = Math.min(limit - 1, Math.max(0, Math.round(centre - size / 2)));
  return [low, Math.min(limit, Math.max(low + 1, Math.round(centre + size / 2)))];
}

/** What the settings are shown on before there is a picture: soft greys, light to dark, so that scaling shows as well. */
export function greyPicture(width = 480, height = 320): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const grey = 150 + 38 * Math.sin(5 * u + 2.3 * v) + 26 * Math.cos(4.6 * v - 2.3 * u);
      data.set([grey, grey, grey, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
