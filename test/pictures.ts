/** Two pictures to make one from the other's tiles: worked out in whole numbers, so that they are the same anywhere. */
import type { Pixels } from '../src/core/image';

function drawn(width: number, height: number, at: (x: number, y: number) => number[]): Pixels {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) data.set(at(x, y), (y * width + x) * 4);
  return { width, height, data };
}

/** Many colours, in bands and checks, with every brightness there is. */
export const bright = (width = 120, height = 90): Pixels =>
  drawn(width, height, (x, y) => [
    Math.floor((x * 255) / width),
    Math.floor((y * 255) / height),
    ((Math.floor(x / 11) + Math.floor(y / 9)) % 2) * 160 + 40,
    255,
  ]);

/** A pale ring on dark, in few colours, with a slow shade to it. */
export const ring = (width = 100, height = 100): Pixels =>
  drawn(width, height, (x, y) => {
    const far = Math.floor(((2 * x - width) ** 2 * 100) / width ** 2 + ((2 * y - height) ** 2 * 100) / height ** 2);
    const shade = Math.floor((x * 40) / width) + (far > 20 && far < 55 ? 190 : 15);
    return [shade, Math.floor((shade * 9) / 10), Math.floor((shade * 7) / 10), 255];
  });

/** The same with its left part clear. */
export const partClear = (image: Pixels, part = 0.3): Pixels => ({
  ...image,
  data: Uint8ClampedArray.from(image.data, (value, i) =>
    i % 4 === 3 && Math.floor(i / 4) % image.width < image.width * part ? 0 : value,
  ),
});
