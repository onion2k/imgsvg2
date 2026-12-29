/** Where the camera is looking: what it shows, and that it never shows more than there is. */
import { describe, expect, it } from 'vitest';
import { CAMERAS, through, type Camera, type CameraId } from '../src/draw/camera';
import { framing, FRAMES, kept, type FrameId } from '../src/draw/framing';
import { edgesOf, type View } from '../src/draw/renderer';
import { layMosaic } from '../src/core/mosaic';
import { settle } from '../src/core/settings';
import { bright } from './pictures';

const MOVING = (Object.keys(CAMERAS) as CameraId[]).filter((how) => how !== 'still');
const SPOTS = [
  [0.5, 0.5],
  [0, 0],
  [1, 0],
  [0.29, 0.66],
  [0.9, 1],
].map(([x = 0, y = 0]) => ({ x, y }));
const SIZES = [
  { width: 900, height: 600 },
  { width: 300, height: 1300 },
  { width: 2000, height: 8 },
];
const CASES = Object.keys(FRAMES).flatMap((frame) =>
  (['fill', 'whole'] as const).map((fit) => [frame as FrameId, fit] as const),
);
/** What of the canvas the mosaic is on. */
const seen = (view: View, size: { width: number; height: number }) => ({
  left: view.x,
  top: view.y,
  right: view.x + size.width * view.scale,
  bottom: view.y + size.height * view.scale,
});

describe.each(CASES)('in the frame %s, %s', (frame, fit) => {
  it.each(MOVING)('never shows past the edge of the picture, nor moves the bars: %s', (how) => {
    for (const size of SIZES)
      for (const spot of SPOTS)
        for (const close of [1.5, 4, 8]) {
          const base = framing(size, frame, fit);
          const at = seen(base, size);
          for (let part = 0; part <= 1; part += 0.05) {
            const camera: Camera = { how, close, spot };
            const view = through(base, size, kept(size, frame, fit), camera, part);
            const now = seen(view, size);
            // It covers all that it covered, so what there was a picture on there is still.
            expect(now.left).toBeLessThanOrEqual(at.left + 1e-6);
            expect(now.top).toBeLessThanOrEqual(at.top + 1e-6);
            expect(now.right).toBeGreaterThanOrEqual(at.right - 1e-6);
            expect(now.bottom).toBeGreaterThanOrEqual(at.bottom - 1e-6);
            expect(view).toMatchObject({ width: base.width, height: base.height, moving: true });
            expect(view.within).toEqual(at);
          }
        }
  });
});

describe('what it shows', () => {
  const size = { width: 900, height: 600 };
  const base = framing(size);
  const look = (how: CameraId, part: number, spot = { x: 0.4, y: 0.6 }, close = 4) =>
    through(base, size, undefined, { how, close, spot }, part);
  const middle = (view: View) => ({
    x: (view.width / 2 - view.x) / view.scale / size.width,
    y: (view.height / 2 - view.y) / view.scale / size.height,
  });

  it('pulls back from the spot to the whole, and pushes in the other way', () => {
    const near = look('back', 0);
    expect(near.scale).toBeCloseTo(base.scale * 4);
    expect(middle(near).x).toBeCloseTo(0.4);
    expect(middle(near).y).toBeCloseTo(0.6);
    const far = look('back', 1);
    for (const key of ['scale', 'x', 'y'] as const) expect(far[key]).toBeCloseTo(base[key]);
    for (const part of [0, 0.3, 0.8, 1])
      for (const key of ['scale', 'x', 'y'] as const)
        expect(look('in', part)[key]).toBeCloseTo(look('back', 1 - part)[key]);
  });

  it('drifts at one size, from the spot, and still goes somewhere from the middle and from any corner', () => {
    for (const spot of SPOTS)
      for (const close of [1.5, 8]) {
        const [from, half, to] = [0, 0.5, 1].map((part) => look('drift', part, spot, close));
        for (const one of [from!, half!, to!]) expect(one.scale).toBeCloseTo(base.scale * close);
        const [a, b, c] = [from!, half!, to!].map(middle);
        expect(Math.hypot(c!.x - a!.x, c!.y - a!.y)).toBeGreaterThan(0.1);
        // No part of the way is spent against an edge.
        expect(b!.x).toBeCloseTo((a!.x + c!.x) / 2);
        expect(b!.y).toBeCloseTo((a!.y + c!.y) / 2);
      }
  });

  it('does nothing while it is still', () => {
    expect(look('still', 0.5)).toEqual(base);
  });

  it('shows on the page, inside the outline, what the video has, however the page looks at it', () => {
    for (const [frame, fit] of CASES)
      for (const how of MOVING)
        for (const part of [0, 0.37, 1])
          for (const spot of SPOTS) {
            const keeps = kept(size, frame, fit);
            const camera: Camera = { how, close: 5, spot };
            const film = through(framing(size, frame, fit), size, keeps, camera, part);
            // Zoomed on the page to anywhere, with the mosaic part way out of the window.
            const onPage: View = { width: 700, height: 500, scale: 1.7, x: -313, y: 41 };
            const page = through(onPage, size, keeps, camera, part);
            const place = (view: View, base: View, x: number, y: number) => {
              // From a place in the outline to the same place in the mosaic.
              const k = keeps ?? { left: 0, top: 0, width: 100, height: 100 };
              const px = base.x + ((k.left + x * k.width) / 100) * size.width * base.scale;
              const py = base.y + ((k.top + y * k.height) / 100) * size.height * base.scale;
              return [(px - view.x) / view.scale, (py - view.y) / view.scale];
            };
            for (const [x, y] of [
              [0, 0],
              [1, 1],
              [0.3, 0.8],
            ] as const) {
              // prettier-ignore
              const a = place(film, framing(size, frame, fit), x, y);
              const b = place(page, onPage, x, y);
              expect(a[0]).toBeCloseTo(b[0]!, 6);
              expect(a[1]).toBeCloseTo(b[1]!, 6);
            }
          }
  });
});

it('keeps to a rectangle within the mosaic, where a view has one', () => {
  const scene = layMosaic(bright(), settle({}));
  const view = { width: 100, height: 100, scale: 1, x: -50, y: 10 };
  const whole = edgesOf(scene, view);
  expect(edgesOf(scene, { ...view, within: { left: 5, top: -20, right: 60, bottom: 90 } })).toEqual({
    left: 5,
    top: 10,
    right: Math.min(60, whole.right),
    bottom: Math.min(90, whole.bottom),
  });
});
