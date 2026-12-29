/** Which part of a clip is used: what suits it until something is asked for, and what is asked for held to what there is. */
import { describe, expect, it } from 'vitest';
import type { Clip } from '../src/page/clip';
import { backFor, framesOf, lengthLimits, lengthOf, startOf, type Take } from '../src/page/footage';

const taken = (lasts: number, crossing?: number, asked: Partial<Take> = {}): Take => {
  const clip = { lasts } as Clip;
  return { clip, back: crossing === undefined ? 0 : backFor(clip, crossing), ...asked };
};
const part = (take: Take) => [startOf(take), lengthOf(take)];

describe('what is used of a clip', () => {
  it('is all of it by itself, up to a minute', () => {
    expect(part(taken(10))).toEqual([0, 10]);
    expect(part(taken(3.27))).toEqual([0, 3.2]);
    expect(part(taken(4000))).toEqual([0, 60]);
  });

  it('leaves as much as a crossing at each end among others, or a quarter of it', () => {
    expect(part(taken(30, 3.6))).toEqual([3.6, 22.8]);
    expect(part(taken(10, 3.6))).toEqual([2.5, 5]);
    expect(part(taken(1, 3.6))).toEqual([0.2, 0.6]);
    expect(part(taken(4000, 3.6))).toEqual([3.6, 60]);
  });

  it('is never less than there is, however short', () => {
    for (const lasts of [0.04, 0.3, 0.5, 0.6])
      for (const crossing of [undefined, 1]) {
        const take = taken(lasts, crossing);
        const [start, length] = part(take);
        expect(start).toBeGreaterThanOrEqual(0);
        expect(length).toBeGreaterThan(0);
        expect(start! + length!).toBeLessThanOrEqual(Math.max(lasts, 0.1) + 1e-9);
        expect(framesOf(take)).toBeGreaterThan(0);
      }
  });

  it('is what was asked for, and a length that no longer fits is had again', () => {
    const take = taken(10, 1, { length: 6 });
    expect(part(take)).toEqual([1, 6]);
    take.start = 8;
    expect(part(take)).toEqual([8, 2]);
    expect(lengthLimits(take)).toEqual({ min: 0.5, max: 2, step: 0.1 });
    take.start = 2;
    expect(part(take)).toEqual([2, 6]);
    take.back = 0;
    expect(part(take)).toEqual([2, 6]);
    take.start = 40;
    expect(part(take)).toEqual([9.5, 0.5]);
  });
});
