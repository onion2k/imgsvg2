/**
 * The files written before tiles could stray, by their hashes, which were taken from the code of e3e519a. A link given
 * out then must still give the same file to the byte, so these are never written again to suit a change. A shape that has
 * come since has the hashes it was first given out with.
 */
import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { makeMosaic } from '../src/core/mosaic';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS } from '../src/core/shapes';

/** Whole numbers only, with a clear corner, so that the picture is the same wherever it is made. */
const data = Array.from({ length: 60 * 40 }, (_, i) => {
  const [x, y] = [i % 60, Math.floor(i / 60)];
  return [x * 4, y * 6, (x * y) % 256, x + y < 12 ? 0 : 255];
}).flat();
const image = { width: 60, height: 40, data };

const CASES: Partial<Settings>[] = [
  {},
  { gap: 0, scaling: 'random', seed: 7 },
  { gap: 3, scaling: 'soft', variance: 0, background: 'none' },
];

it.each(SHAPE_IDS)('writes the file it always has: %s', (shape) => {
  const hashes = CASES.map((some) =>
    createHash('sha256')
      .update(makeMosaic(image, settle({ across: 24, ...some, shape })).svg)
      .digest('hex')
      .slice(0, 16),
  );
  expect(hashes).toMatchSnapshot();
});
