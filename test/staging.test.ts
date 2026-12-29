/** What there is to see at any time in a video: that it begins and ends as it says. */
import { describe, expect, it } from 'vitest';
import { lengthOf, momentAt, TIMES, usual, type Route } from '../src/core/movement';
import { framesOf, RATE, elapsedOf } from '../src/draw/film';
import { CHANGES, staged, stageAt, TURNS, UNSTAGED, type Shot, type Staging } from '../src/draw/staging';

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

describe('pictures that move under their tiles', () => {
  const spots = [{ x: 0.2, y: 0.3 }, { x: 0.8, y: 0.6 }, { x: 0.5, y: 0.9 }]; // prettier-ignore
  const shot = (how: 'back' | 'in' | 'drift', i = 0): Shot => ({ how, close: 3 + i, spot: spots[i]! });
  const framed = (many: number, i = 0): Shot => ({
    how: 'framings',
    framings: Array.from({ length: many }, (_, k) => ({ close: k + 1, spot: spots[(i + k) % 3]! })),
  });
  const ways: [string, Partial<Route>][] = [
    ['one, built', {}],
    ['one by itself', { build: undefined }],
    ['three', { build: undefined, paths: [build, build] }],
    ['three, built', { paths: [build, build] }],
  ];
  const stagingOf = (shots: readonly Shot[]): Staging => ({ ...staging, shots });

  describe.each(ways)('%s', (_, some) => {
    const many = (some.paths?.length ?? 0) + 1;
    for (const kind of ['back', 'in', 'drift', 'framings'] as const) {
      const shots = spots.slice(0, many).map((_, i) => (kind === 'framings' ? framed(3, i) : shot(kind, i)));

      it(`closes, and nothing in sight jumps: ${kind}`, () => {
        for (const loops of [true, false]) {
          const round = staged(route(loops, some), stagingOf(shots));
          const at = (elapsed: number) => stageAt(elapsed, round, stagingOf(shots));
          expect(at(0).camera).toBeUndefined();
          if (loops) {
            const [start, end] = [at(0), at(lengthOf(round))];
            expect(end.sights).toEqual(start.sights);
          }
          let last = at(0);
          for (let elapsed = 5; elapsed <= lengthOf(round); elapsed += 5) {
            const now = at(elapsed);
            for (const sight of now.sights!) {
              const was = last.sights!.find(({ picture }) => picture === sight.picture);
              if (!was) continue;
              if (kind !== 'framings') expect(Math.abs(sight.aim.part - was.aim.part)).toBeLessThan(0.012);
              // What it turns to is what it then is.
              else if (sight.aim.close !== was.aim.close) expect(was.next!.aim.close).toBe(sight.aim.close);
            }
            const [a, b] = [now.idle?.spot, last.idle?.spot];
            // With nothing in sight it may be anywhere.
            if (a && b && now.sights!.length && last.sights!.length)
              expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.01);
            last = now;
          }
          if (!loops) {
            // It does not begin as if its tiles had been on their way to it, unless they were.
            const [first] = at(0).sights!;
            if (kind !== 'framings' && first && !some.build && 'build' in some) expect(first.aim.part).toBe(0);
            const { sights } = at(lengthOf(round));
            expect(sights).toHaveLength(1);
            expect(sights![0]!.picture).toBe(many - 1);
            if (kind === 'framings') expect(sights![0]!.aim.close).toBe(3);
            else expect(sights![0]!.aim.part).toBeCloseTo(1, 9);
          }
        }
      });
    }
  });

  it('sees each by its own shot, both of them on the way from one to the other', () => {
    const shots = [shot('in', 0), shot('back', 1), framed(2, 2)];
    const round = staged(route(true, { build: undefined, paths: [build, build] }), stagingOf(shots));
    const seen = (elapsed: number) => stageAt(elapsed, round, stagingOf(shots)).sights!.map(({ picture, aim }) => [picture, aim.close]); // prettier-ignore
    expect(seen(100)).toEqual([[0, 3]]);
    expect(seen(1200 + 1800)).toEqual([[0, 3], [1, 4]]); // prettier-ignore
    expect(seen(4800 + 100)).toEqual([[1, 4]]);
    // It comes on its first framing.
    expect(seen(4800 + 1300)).toEqual([[1, 4], [2, 1]]); // prettier-ignore
    expect(seen(lengthOf(round) - 100)).toEqual([[2, 2], [0, 3]]); // prettier-ignore
  });

  it('moves from when half its tiles have come until half have gone', () => {
    const round = route(true, { build: undefined, paths: [build] });
    const part = (elapsed: number) =>
      stageAt(elapsed, round, stagingOf([shot('in'), shot('in', 1)])).sights!.find(({ picture }) => picture === 1)!.aim.part; // prettier-ignore
    expect(part(1200 + 1700)).toBe(0);
    expect(part(4800 + 600)).toBeCloseTo(0.5, 9);
    expect(part(4800 + 1200 + 1900)).toBe(1);
  });

  it('stands on each framing for the pause, in their order, and turns for as long between', () => {
    const shots = [framed(3)];
    const some = { build: undefined, pause: 2 };
    for (const loops of [true, false]) {
      const round = staged(route(loops, some), stagingOf(shots));
      // By itself it has to turn back to its first, or it could not go round.
      expect(lengthOf(round)).toBe(3 * 2000 + (loops ? 3 : 2) * TURNS);
      const at = (elapsed: number) => stageAt(elapsed, round, stagingOf(shots)).sights![0]!;
      for (const framing of [0, 1, 2]) {
        const start = framing * (2000 + TURNS);
        expect(at(start + 1999)).toEqual({
          picture: 0,
          aim: expect.objectContaining({ close: framing + 1 }) as unknown,
        });
        if (framing === 2 && !loops) continue;
        const { next } = at(start + 2000 + TURNS / 2);
        expect(next).toMatchObject({ part: 0.5, turn: framing, aim: { close: ((framing + 1) % 3) + 1 } });
      }
    }
    const built = staged(route(true, { pause: 2 }), stagingOf(shots));
    expect(lengthOf(built)).toBe(3 * 2000 + 2 * TURNS + 3600 + 250 + 3600);
    // With no pause they turn one after another.
    const none = staged(route(true, { build: undefined, pause: 0 }), stagingOf(shots));
    expect(lengthOf(none)).toBe(3 * TURNS);
  });

  it('changes to the next framing by how its tiles come to it, slower where they stay in place', () => {
    const [calm, busy] = [usual('wash'), usual('swirl')];
    for (const [path, takes] of [
      [calm, CHANGES],
      [busy, TURNS],
    ] as const) {
      // prettier-ignore
      const shots = [{ ...framed(3), path } as Shot];
      const round = staged(route(false, { build: undefined, pause: 2 }), stagingOf(shots));
      expect(lengthOf(round)).toBe(3 * 2000 + 2 * takes);
      const at = (elapsed: number) => stageAt(elapsed, round, stagingOf(shots)).sights![0]!;
      expect(at(2000 + takes + 2000 + takes / 4).next).toMatchObject({ part: 0.25, turn: 1, path });
      expect(at(2000 + takes + 1000).next).toBeUndefined();
    }
    // Each picture has its own.
    const shots = [{ ...framed(2), path: calm }, { ...framed(2), path: busy }] as Shot[]; // prettier-ignore
    const both = staged(route(true, { build: undefined, paths: [build] }), stagingOf(shots));
    expect(lengthOf(both)).toBe(4 * 1200 + CHANGES + TURNS + 2 * 3600);
  });
});
