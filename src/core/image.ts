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
 * Averages through a table of running totals, so a tile costs the same however many pixels are under it. Colours are
 * weighted by how opaque they are: otherwise the hidden black behind a transparent pixel darkens the edge of a cut-out.
 */
export function sampler(image: Pixels): Sampler {
  const { width, height, data } = image;
  const stride = (width + 1) * 4;
  const totals = new Float64Array(stride * (height + 1));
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

function range(centre: number, size: number, limit: number): [number, number] {
  const low = Math.min(limit - 1, Math.max(0, Math.round(centre - size / 2)));
  return [low, Math.min(limit, Math.max(low + 1, Math.round(centre + size / 2)))];
}

/** The picture shown before one is chosen: a sun over water, with flat, graded and hard-edged parts to judge by. */
export function samplePicture(width = 480, height = 320): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const u = x / width;
      const v = y / height;
      const sun = Math.hypot(u - 0.64, (v - 0.4) * (height / width)) < 0.15;
      const sea = v > 0.66 + 0.012 * Math.sin(u * 22);
      const glint = sea && Math.abs(u - 0.64) < 0.05 + 0.1 * Math.abs(Math.sin(v * 60));
      const colour = glint
        ? [255, 170, 92]
        : sea
          ? [12 + 30 * u, 52 + 60 * (1 - v), 104 + 50 * (1 - v)]
          : sun
            ? [255, 226, 120]
            : [44 + 260 * v, 34 + 120 * v, 110 + 20 * v];
      data.set([...colour, 255], (y * width + x) * 4);
    }
  }
  return { width, height, data };
}
