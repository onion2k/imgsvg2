/** How the picture and the sound of a video are kept together in the page. */
import { describe, expect, it } from 'vitest';
import { stepFor } from '../src/page/speaker';

describe('keeping the picture in step with the sound', () => {
  it('does nothing where they are together', () => {
    expect(stepFor(2, 2, 10, true)).toBe(0);
  });

  it('makes up a little at a time, either way', () => {
    expect(stepFor(2, 2.05, 10, true)).toBeCloseTo(0.005, 9);
    expect(stepFor(2, 1.95, 10, true)).toBeCloseTo(-0.005, 9);
  });

  it('comes together, and stays so, from as far as it eases', () => {
    for (const off of [-0.09, 0.09]) {
      let [picture, sound] = [1, 1 + off];
      for (let i = 0; i < 60; i++) {
        sound += 1 / 60;
        picture += 1 / 60 + (stepFor(picture + 1 / 60, sound, 10, true) as number);
      }
      expect(Math.abs(picture - sound)).toBeLessThan(0.001);
    }
  });

  it('leaps on after a sound that has gone ahead, as where the page was held up', () => {
    expect(stepFor(2, 2.4, 10, false)).toBeCloseTo(0.4, 9);
  });

  it('sends for the sound where that is behind, or far away', () => {
    expect(stepFor(2, 1.8, 10, false)).toBe('send');
    expect(stepFor(2, 5, 10, false)).toBe('send');
    // Once, told of on the way home: the picture begins again and the sound has long ended.
    expect(stepFor(0, 12, 10, false)).toBe('send');
  });

  it('knows them for neighbours round the end of one that goes round, and only there', () => {
    expect(stepFor(9.98, 10.02, 10, true)).toBeCloseTo(0.004, 9);
    expect(stepFor(0.02, 39.98, 10, true)).toBeCloseTo(-0.004, 9);
    expect(stepFor(0.02, 9.98, 10, false)).toBe('send');
  });
});
