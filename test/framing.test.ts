/** The frame of a video: how large it is, what goes where in it, and which moment each of its frames is of. */
import { describe, expect, it } from 'vitest';
import { TIMES, usual, type Route } from '../src/core/movement';
import { framesOf, momentOf } from '../src/draw/film';
import { FRAMES, framing, kept, type FrameId } from '../src/draw/framing';

const SCENES = [
  { width: 260, height: 260 },
  { width: 390, height: 260.4 },
  { width: 613.7, height: 1200 },
  { width: 13, height: 16_000 },
  { width: 16_000, height: 7 },
];
const SHAPED = (Object.keys(FRAMES) as FrameId[]).filter((frame) => frame !== 'picture');

describe('a frame', () => {
  it('has the size it says, and the picture’s own where it is as the picture', () => {
    const size = (frame: FrameId) => {
      const { width, height } = framing(SCENES[1]!, frame);
      return [width, height];
    };
    expect(size('square')).toEqual([1080, 1080]);
    expect(size('tall')).toEqual([1080, 1920]);
    expect(size('wide')).toEqual([1920, 1080]);
    expect(size('picture')).toEqual([1080, 722]);
    expect(framing(SCENES[1]!, 'picture', 'whole')).toEqual(framing(SCENES[1]!));
  });

  it.each(SHAPED)('is filled with no edge bare, evenly from both sides: %s', (frame) => {
    for (const scene of SCENES) {
      const { width, height, scale, x, y } = framing(scene, frame, 'fill');
      for (const [start, length, of] of [
        [x, scene.width * scale, width],
        [y, scene.height * scale, height],
      ] as const) {
        expect(start).toBeLessThanOrEqual(0);
        expect(start + length).toBeGreaterThanOrEqual(of - 1e-6);
        expect(Math.abs(-start - (start + length - of))).toBeLessThanOrEqual(1.0001);
      }
      expect(Math.min(scene.width * scale - width, scene.height * scale - height)).toBeCloseTo(0, 6);
    }
  });

  it.each(SHAPED)('has the whole of it in the middle: %s', (frame) => {
    for (const scene of SCENES) {
      const { width, height, scale, x, y } = framing(scene, frame, 'whole');
      expect(x).toBeGreaterThanOrEqual(0);
      expect(y).toBeGreaterThanOrEqual(0);
      expect(x + scene.width * scale).toBeLessThanOrEqual(width + 0.5001);
      expect(y + scene.height * scale).toBeLessThanOrEqual(height + 0.5001);
      expect(Math.min(width - scene.width * scale, height - scene.height * scale)).toBeCloseTo(0, 6);
    }
  });

  it('says what of the mosaic it keeps, and nothing where that is all', () => {
    expect(kept(SCENES[0]!, 'square', 'fill')).toBeUndefined();
    for (const frame of SHAPED) expect(kept(SCENES[1]!, frame, 'whole')).toBeUndefined();
    expect(kept(SCENES[1]!, 'picture', 'fill')).toBeUndefined();
    const tall = kept({ width: 400, height: 300 }, 'tall', 'fill')!;
    // 9 by 16 out of 4 by 3, the middle 42 hundredths of it.
    expect(tall.width).toBeCloseTo((100 * 9 * 3) / (16 * 4), 3);
    expect(tall.left).toBeCloseTo(50 - tall.width / 2, 1);
    expect([tall.top, tall.height]).toEqual([0, 100]);
    const wide = kept({ width: 300, height: 400 }, 'wide', 'fill')!;
    expect([wide.left, wide.width]).toEqual([0, 100]);
    expect(wide.top).toBeCloseTo(50 - wide.height / 2, 1);
  });
});

describe('the frames of a video', () => {
  const by = (more: number, some: Partial<Route> = {}): Route => ({
    paths: Array.from({ length: more }, () => usual('sweep')),
    ...TIMES,
    ...some,
  });

  it('are 30 to a second, from the first picture round to just before it', () => {
    expect(framesOf(by(1))).toBe(288);
    expect(framesOf(by(5, { duration: 10, pause: 5 }))).toBe(2700);
    for (const route of [by(1), by(3), by(2, { pause: 0 })]) {
      const moments = Array.from({ length: framesOf(route) }, (_, i) => momentOf(i, route));
      expect(moments[0]).toBe(0);
      moments.slice(1).forEach((moment, i) => expect(moment).toBeGreaterThanOrEqual(moments[i]!));
      expect(moments.at(-1)).toBeGreaterThan(route.paths.length);
      expect(moments.at(-1)).toBeLessThan(route.paths.length + 1);
    }
  });

  it('end on the last picture itself where it goes once, with no pause too', () => {
    for (const more of [1, 4])
      for (const pause of [0, 0.7]) {
        const route = by(more, { pause, loops: false, duration: 1.3 });
        expect(momentOf(framesOf(route) - 1, route)).toBe(more);
        expect(momentOf(framesOf(route) - 2, route)).toBeLessThanOrEqual(more);
      }
  });
});
