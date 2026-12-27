import { expect, it } from 'vitest';
import { fitScale, mostZoom, nextZoom } from '../src/page/view';

it('fits a picture by whichever side is the tighter', () => {
  expect(fitScale({ width: 200, height: 100 }, { width: 400, height: 400 })).toBe(2);
  expect(fitScale({ width: 100, height: 200 }, { width: 400, height: 400 })).toBe(2);
  expect(fitScale({ width: 800, height: 100 }, { width: 400, height: 400 })).toBe(0.5);
});

it('steps from a scale between two to the next one either way', () => {
  expect(nextZoom(1.23, true, 8)).toBe(1.5);
  expect(nextZoom(1.23, false, 8)).toBe(1);
  expect(nextZoom(1, true, 8)).toBe(1.5);
  expect(nextZoom(1, false, 8)).toBe(0.75);
});

it('stays where it is at either end, and past it', () => {
  expect(nextZoom(8, true, 8)).toBe(8);
  expect(nextZoom(12, true, 8)).toBe(12);
  expect(nextZoom(0.05, false, 8)).toBe(0.05);
  expect(nextZoom(0.02, false, 8)).toBe(0.02);
});

it('zooms a huge mosaic less, but always to its own size', () => {
  expect(mostZoom({ width: 600, height: 400 })).toBe(8);
  expect(mostZoom({ width: 8000, height: 400 })).toBe(2);
  expect(mostZoom({ width: 400, height: 40_000 })).toBe(1);
});
