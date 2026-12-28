import { describe, expect, it } from 'vitest';
import { chooseTimes, MOST_PIXELS, MOST_TIMES } from '../src/draw/supersample';

describe('how many times larger small tiles are drawn', () => {
  it('leaves large tiles alone', () => {
    expect(chooseTimes(12, 600, 400, 16384)).toBe(1);
    expect(chooseTimes(100, 600, 400, 16384)).toBe(1);
  });

  it('draws small tiles as large as is allowed', () => {
    expect(chooseTimes(11.9, 600, 400, 16384)).toBe(MOST_TIMES);
    expect(chooseTimes(1, 343, 229, 16384)).toBe(MOST_TIMES);
    expect(chooseTimes(1, 600, 400, 16384, 2)).toBe(2);
  });

  it('keeps within the budget of pixels', () => {
    for (const [width, height] of [
      [1200, 800],
      [2000, 1400],
      [2400, 1600],
      [5120, 2880],
      [9000, 6000],
    ] as const) {
      const times = chooseTimes(5, width, height, 16384);
      expect(times).toBeGreaterThanOrEqual(1);
      if (times > 1) expect(width * height * times * times).toBeLessThanOrEqual(MOST_PIXELS);
    }
    expect(chooseTimes(5, 2000, 1400, 16384)).toBe(2);
    expect(chooseTimes(5, 5120, 2880, 16384)).toBe(1);
  });

  it('keeps each side within the largest texture', () => {
    expect(chooseTimes(5, 1500, 100, 4096)).toBe(2);
    expect(chooseTimes(5, 100, 5000, 4096)).toBe(1);
  });

  it('draws nothing large where nothing of the mosaic is on the canvas', () => {
    expect(chooseTimes(5, 0, 400, 16384)).toBe(1);
  });
});
