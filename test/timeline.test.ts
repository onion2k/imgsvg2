/** Where the strip's pieces lie, where its line is, and what time a drag comes to. */
import { describe, expect, it } from 'vitest';
import { lengthOf, MOTION_LIMITS, spansOf, TIMES, usual, type Route } from '../src/core/movement';
import { staged, UNSTAGED, type Shot } from '../src/draw/staging';
import { draggedTo, lineAt, piecesOf, SCALES, scaleFor, widthOf } from '../src/page/timeline';

const path = usual('fade');
const view = { close: 2, spot: { x: 0.5, y: 0.5 } };
const framed: Shot = { how: 'framings', framings: [view, view, view] };
const ROUTES: [string, Route][] = [];
for (const loops of [true, false])
  for (const build of [undefined, path])
    for (const many of [0, 1, 5])
      for (const shots of [undefined, Array.from({ length: many + 1 }, () => framed)]) {
        const own = [{ pause: 5, duration: 10 }, { pause: 0, duration: 1 }, { pause: 0 }, {}, { duration: 7.3 }];
        const route = { ...TIMES, paths: Array.from({ length: many }, () => path), build, loops, own };
        const words = `${many + 1}, ${loops ? 'loop' : 'once'}${build ? ', built' : ''}${shots ? ', framed' : ''}`;
        ROUTES.push([words, staged(route, { ...UNSTAGED, ...(shots && { shots }) })]);
      }

describe.each(ROUTES)('the strip of %s', (_, route) => {
  const spans = spansOf(route);

  it('has a piece for each span, end to end, none too narrow to press', () => {
    for (const scale of [SCALES.min, 31.7, SCALES.max]) {
      const pieces = piecesOf(spans, scale);
      expect(pieces.map(({ span }) => span)).toEqual(spans);
      let end = 0;
      for (const { left, width, span } of pieces) {
        expect(left).toBeCloseTo(end, 6);
        // The stop with nothing in it is only a gap, and there is nothing to press.
        if (span.whose !== undefined) expect(width).toBeGreaterThanOrEqual(44);
        end = left + width;
      }
      expect(widthOf(spans, scale)).toBeCloseTo(end, 6);
    }
  });

  it('fills the room there is, between a least and a most', () => {
    const [least, most] = [widthOf(spans, SCALES.min), widthOf(spans, SCALES.max)];
    const between = (least + most) / 2;
    expect(widthOf(spans, scaleFor(spans, between))).toBeCloseTo(between, 6);
    expect(scaleFor(spans, 0)).toBe(SCALES.min);
    expect(scaleFor(spans, least - 1)).toBe(SCALES.min);
    expect(scaleFor(spans, most + 1000)).toBe(SCALES.max);
  });

  it('has its line at the start of each piece as that begins, and evenly along it', () => {
    const pieces = piecesOf(spans, 30);
    for (const { left, width, span } of pieces) {
      // One that stands for no time is begun and over at once.
      if (!span.lasts) continue;
      expect(lineAt(span.at, pieces)).toBeCloseTo(left, 6);
      for (const part of [0.25, 0.5, 0.9])
        expect(lineAt(span.at + part * span.lasts, pieces)).toBeCloseTo(left + part * width, 6);
    }
    // Where it ends on a picture with no pause, that is begun as it ends.
    const last = pieces.at(-1)!;
    const end = last.span.lasts ? widthOf(spans, 30) : last.left;
    expect(lineAt(lengthOf(route), pieces)).toBeCloseTo(end, 6);
    // On the way home by a video that has since been told to end, which the strip no longer shows.
    expect(lineAt(lengthOf(route) + 900, pieces)).toBeCloseTo(end, 6);
  });
});

describe('a drag', () => {
  const { pause, duration } = MOTION_LIMITS;

  it('changes the time by what the pointer moved, in tenths', () => {
    expect(draggedTo(1.2, 30, 30, pause)).toBe(2.2);
    expect(draggedTo(1.2, -15, 30, pause)).toBe(0.7);
    expect(draggedTo(1.2, 1, 30, pause)).toBe(1.2);
    expect(draggedTo(1.2, 2, 30, pause)).toBe(1.3);
    for (let moved = -200; moved <= 200; moved++) {
      const to = draggedTo(3.6, moved, 37, duration);
      expect(String(to)).toMatch(/^\d+(\.\d)?$/);
    }
  });

  it('is held to the limits, and comes back from past them where the pointer does', () => {
    expect(draggedTo(1.2, -900, 30, pause)).toBe(0);
    expect(draggedTo(1.2, 900, 30, pause)).toBe(5);
    expect(draggedTo(3.6, -900, 30, duration)).toBe(1);
    expect(draggedTo(3.6, 900, 30, duration)).toBe(10);
  });

  it('keeps the edge under the pointer, to half a step', () => {
    for (const scale of [SCALES.min, 40, SCALES.max])
      for (let moved = -20; moved <= 60; moved += 7) {
        const to = draggedTo(2, moved, scale, pause);
        expect(Math.abs((to - 2) * scale - moved)).toBeLessThanOrEqual(0.05 * scale + 1e-9);
      }
  });

  it('is shared among the framings of a picture, whose pause is had at each', () => {
    expect(draggedTo(1, 90, 30, pause, 3)).toBe(2);
    expect(draggedTo(1, 45, 30, pause, 3)).toBe(1.5);
  });
});
