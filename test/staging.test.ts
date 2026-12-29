/** What there is to see at any time in a video: that it begins and ends as it says. */
import { describe, expect, it } from 'vitest';
import { lengthOf, momentAt, TIMES, usual, type Route } from '../src/core/movement';
import { framesOf, RATE, elapsedOf } from '../src/draw/film';
import { stageAt, UNSTAGED, type Staging } from '../src/draw/staging';

const build = usual('sweep');
const route = (loops: boolean, some: Partial<Route> = {}): Route => ({ ...TIMES, paths: [], build, loops, ...some });
const staging: Staging = { idle: 'ripple', strength: 0.4, camera: 'back', close: 4, spot: { x: 0.5, y: 0.5 } };

describe('a loop', () => {
  it.each(['ripple', 'breathe', 'shimmer'] as const)('has the first frame again after the last: %s', (idle) => {
    for (const paths of [[], [build, build]])
      for (const camera of ['back', 'in', 'drift'] as const) {
        const round = route(true, { paths });
        const at = (elapsed: number) => stageAt(elapsed, round, { ...staging, idle, camera });
        const [start, end] = [at(0), at(lengthOf(round))];
        expect(end.moment).toBe(start.moment);
        expect(end.camera!.part).toBeCloseTo(start.camera!.part, 9);
        const turns = end.idle!.phase - start.idle!.phase;
        expect(turns - Math.round(turns)).toBeCloseTo(0, 9);
        expect(end.idle!.much).toBe(0.4);
        // It goes all the way and comes back.
        expect(start.camera!.part).toBe(0);
        expect(at(lengthOf(round) / 2).camera!.part).toBeCloseTo(1);
      }
  });
});

describe('once', () => {
  it('ends on exactly the finished picture, in the last frame there is', () => {
    const once = route(false);
    const last = stageAt(elapsedOf(framesOf(once) - 1, once), once, staging);
    expect(last).toMatchObject({ moment: 0, camera: { part: 1 } });
    // With nothing left of what they do as they stand.
    expect(last.idle).toBeUndefined();
    expect(stageAt(lengthOf(once) / 2, once, staging).idle!.much).toBe(0.4);
  });

  it('makes one trip, easing at both ends', () => {
    const once = route(false);
    const parts = Array.from(
      { length: 101 },
      (_, i) => stageAt((lengthOf(once) * i) / 100, once, staging).camera!.part,
    );
    expect(parts[0]).toBe(0);
    expect(parts).toEqual([...parts].sort((a, b) => a - b));
    expect(parts[1]).toBeLessThan(0.001);
    expect(1 - parts[99]!).toBeLessThan(0.001);
  });
});

it('is brought in over half a second as it is played', () => {
  const round = route(true);
  const much = (since: number) => stageAt(4000, round, staging, since).idle?.much ?? 0;
  expect(much(0)).toBe(0);
  expect(much(250)).toBeCloseTo(0.2);
  expect(much(500)).toBe(0.4);
  expect(much(9000)).toBe(0.4);
});

it('says nothing but the moment where nothing is staged', () => {
  const round = route(true, { build: undefined, paths: [build] });
  for (let frame = 0; frame < framesOf(round); frame += 7) {
    const elapsed = elapsedOf(frame, round);
    expect(elapsed).toBe((frame * 1000) / RATE);
    expect(stageAt(elapsed, round, UNSTAGED)).toEqual({ moment: momentAt(elapsed, round) });
  }
});
