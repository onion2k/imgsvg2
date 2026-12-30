/** What there is to see at any time in a video: that it begins and ends as it says. */
import { describe, expect, it } from 'vitest';
import { arrivesAt, inSightAt, lengthOf, momentAt, startsOf, TIMES, usual, type Route } from '../src/core/movement';
import { framesOf, RATE, elapsedOf } from '../src/draw/film';
import {
  CHANGES,
  staged,
  soundsOf,
  stageAt,
  standsFor,
  TURNS,
  UNSTAGED,
  type Shot,
  type Staging,
} from '../src/draw/staging';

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
    ['three, with times of their own', { build: undefined, paths: [build, build], own: [{ pause: 2, duration: 7 }, { pause: 0, duration: 1 }, { duration: 4.5 }] }],
    ['three, built, with times of their own', { paths: [build, build], own: [{ duration: 1 }, { pause: 3, duration: 8 }, { pause: 0, duration: 2 }] }],
  ]; // prettier-ignore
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

  it('stands on each framing for the pause of its own picture', () => {
    const own = [{ pause: 2 }, { pause: 0.5 }, {}];
    const pauses = [2000, 500, 1200];
    const shots = [framed(3), framed(3), framed(3)];
    for (const loops of [true, false]) {
      const round = staged(route(loops, { build: undefined, paths: [build, build], own }), stagingOf(shots));
      pauses.forEach((pause, picture) => {
        expect(startsOf(round, picture) - arrivesAt(round, picture)).toBe(3 * pause + 2 * TURNS);
        expect(standsFor(picture, round, stagingOf(shots))).toBe(pause);
        const at = (since: number) =>
          stageAt(arrivesAt(round, picture) + since, round, stagingOf(shots)).sights!.find((one) => one.picture === picture)!; // prettier-ignore
        for (const framing of [0, 1, 2]) {
          const start = framing * (pause + TURNS);
          expect(at(start + pause - 1)).toMatchObject({ aim: { close: framing + 1 } });
          expect(at(start + pause - 1).next).toBeUndefined();
          if (framing < 2) expect(at(start + pause + TURNS / 2).next).toMatchObject({ part: 0.5, turn: framing });
        }
      });
    }
  });

  it.each(['in', 'drift'] as const)('eases over its own crossings in and out: %s', (kind) => {
    const own = [{ duration: 9 }, { duration: 1, pause: 2 }, { duration: 6 }];
    const shots = [shot(kind, 0), shot(kind, 1), shot(kind, 2)];
    const round = route(true, { build: undefined, paths: [build, build], own });
    const part = (elapsed: number) =>
      stageAt(elapsed, round, stagingOf(shots)).sights!.find(({ picture }) => picture === 1)!.aim.part;
    // It comes by a crossing of 1 second, and goes by one of 6, that of the picture it goes to.
    const [from, until] = [arrivesAt(round, 1) - 500, startsOf(round, 1) + 3000];
    expect(part(from)).toBe(0);
    expect(part(from + 50)).toBeGreaterThan(0);
    expect(part((from + until) / 2)).toBeCloseTo(0.5, 9);
    expect(part(until - 50)).toBeLessThan(1);
    expect(part(until)).toBe(1);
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

describe('one picture by itself with a single framing', () => {
  const views = [{ close: 3, spot: { x: 0.2, y: 0.3 } }];
  const framed: Staging = { ...UNSTAGED, shots: [{ how: 'framings', framings: views }] };
  const plain: Staging = { ...UNSTAGED, shots: [{ how: 'still', ...views[0]! }] };

  it('has nowhere to turn to, and lasts as long as one with none', () => {
    for (const loops of [true, false])
      for (const pause of [0, 0.5, 3])
        for (const own of [undefined, [{ pause: 0 }], [{ duration: 2 }]]) {
          const of = (staging_: Staging) => staged(route(loops, { build: undefined, pause, own }), staging_);
          expect(lengthOf(of(framed))).toBe(lengthOf(of(plain)));
          expect(framesOf(of(framed))).toBeGreaterThanOrEqual(30);
          for (let elapsed = 0; elapsed <= lengthOf(of(framed)); elapsed += 50) {
            const { moment, sights } = stageAt(elapsed, of(framed), framed);
            expect(moment).toBe(0);
            expect(sights).toEqual([{ picture: 0, aim: { how: 'in', ...views[0], part: 1 } }]);
          }
        }
  });

  it('can be sharp for all of that', () => {
    const round = staged(route(true, { build: undefined, pause: 0 }), framed);
    expect(standsFor(0, round, framed)).toBe(3600);
    expect(stageAt(1800, round, { ...framed, sharp: [0] }).over).toEqual({ picture: 0, part: 1 });
  });
});

describe('a picture that is shown sharp', () => {
  const ways: [string, Partial<Route>][] = [
    ['one, built', {}],
    ['one by itself', { build: undefined }],
    ['three', { build: undefined, paths: [build, build] }],
    ['three, built', { paths: [build, build] }],
  ];
  const views = [{ close: 1, spot: { x: 0.5, y: 0.5 } }, { close: 3, spot: { x: 0.2, y: 0.3 } }]; // prettier-ignore
  const all = (some: Partial<Route>) => Array.from({ length: (some.paths?.length ?? 0) + 1 }, (_, i) => i);

  describe.each(ways)('%s', (_, some) => {
    for (const kind of ['still', 'drift', 'framings'] as const)
      for (const pause of [0.1, 0.9, 1.2, 3])
        for (const loops of [true, false])
          it(`comes and goes smoothly, and only while its tiles stand: ${kind}, ${pause}, ${loops ? 'loop' : 'once'}`, () => {
            const shot: Shot = kind === 'framings' ? { how: kind, framings: views } : { how: kind, close: 3, spot: views[1]!.spot }; // prettier-ignore
            const staged_: Staging = { ...UNSTAGED, sharp: all(some), ...(kind !== 'still' && { shots: all(some).map(() => shot) }) }; // prettier-ignore
            const round = staged(route(loops, { ...some, pause }), staged_);
            const at = (elapsed: number) => stageAt(elapsed, round, staged_);
            const steepest = 1 / Math.min(300, (pause * 1000) / 3);
            const fully = new Set<number>();
            let last = at(0);
            expect(last.over).toBeUndefined();
            for (let elapsed = 2; elapsed <= lengthOf(round); elapsed += 2) {
              const now = at(elapsed);
              const part = now.over?.part ?? 0;
              expect(Math.abs(part - (last.over?.part ?? 0))).toBeLessThanOrEqual(2 * steepest + 1e-9);
              if (now.over) {
                expect(now.moment).toBe(now.over.picture);
                expect(part).toBeGreaterThan(0);
                expect(part).toBeLessThanOrEqual(1);
                expect(now.sights?.[0]?.next).toBeUndefined();
                if (part === 1) fully.add(now.over.picture);
              }
              last = now;
            }
            expect([...fully].sort()).toEqual(all(some));
            const end = at(lengthOf(round)).over;
            if (loops) expect(end).toBeUndefined();
            else expect(end).toEqual({ picture: all(some).at(-1), part: 1 });
          });
  });

  it('takes 0.3 of a second to come and to go, or a third of a shorter pause', () => {
    const part = (pause: number, elapsed: number) =>
      stageAt(elapsed, route(true, { build: undefined, paths: [build], pause }), { ...UNSTAGED, sharp: [0] }).over?.part ?? 0; // prettier-ignore
    expect(part(1.2, 150)).toBeCloseTo(0.5);
    expect([300, 600, 900].map((when) => part(1.2, when))).toEqual([1, 1, 1]);
    expect(part(1.2, 1050)).toBeCloseTo(0.5);
    expect(part(0.6, 100)).toBeCloseTo(0.5);
    expect(part(0.6, 300)).toBe(1);
    expect(part(0.6, 500)).toBeCloseTo(0.5);
  });

  it('comes and goes by the pause of its own picture', () => {
    const round = route(true, { build: undefined, paths: [build], own: [{ pause: 0.6 }, { pause: 3 }] });
    const part = (picture: number, since: number) =>
      stageAt(arrivesAt(round, picture) + since, round, { ...UNSTAGED, sharp: [0, 1] }).over?.part ?? 0;
    expect([100, 300, 500].map((when) => part(0, when))).toEqual([expect.closeTo(0.5), 1, expect.closeTo(0.5)]);
    expect([150, 300, 2700, 2850].map((when) => part(1, when))).toEqual([expect.closeTo(0.5), 1, 1, expect.closeTo(0.5)]); // prettier-ignore
  });

  it('goes by its own pause, whatever the common one is, as to whether it stands at all', () => {
    const still = { ...UNSTAGED, sharp: [1] };
    for (const [common, own, stands] of [
      [1.2, 0, 0],
      [0, 1, 1000],
    ] as const) {
      for (const shots of [
        undefined,
        [
          { how: 'still', close: 1, spot: views[0]!.spot },
          { how: 'framings', framings: views },
        ] as const,
      ]) {
        // prettier-ignore
        const staging_: Staging = { ...still, ...(shots && { shots }) };
        const some = { build: undefined, paths: [build], pause: common, own: [{}, { pause: own }] };
        const round = staged(route(true, some), staging_);
        expect(standsFor(1, round, staging_)).toBe(stands);
        let sharpest = 0;
        for (let elapsed = 0; elapsed <= lengthOf(round); elapsed += 10)
          sharpest = Math.max(sharpest, stageAt(elapsed, round, staging_).over?.part ?? 0);
        expect(sharpest).toBe(stands ? 1 : 0);
      }
    }
  });

  it('is only the ones that are asked for, and says which there will be', () => {
    const round = route(true, { build: undefined, paths: [build, build] });
    const seen = new Set<number>();
    for (let elapsed = 0; elapsed < lengthOf(round); elapsed += 10) {
      const now = stageAt(elapsed, round, { ...UNSTAGED, sharp: [1] });
      expect(now.sharp).toEqual([1]);
      if (now.over) seen.add(now.over.picture);
    }
    expect([...seen]).toEqual([1]);
    expect(stageAt(600, round, { ...UNSTAGED, sharp: [] })).toEqual({ moment: 0 });
  });

  it('is never sharp where it does not stand, and it can be told whether it does', () => {
    const still = { ...UNSTAGED, sharp: [0, 1] };
    const two = route(true, { build: undefined, paths: [build], pause: 0 });
    for (const loops of [true, false])
      for (let elapsed = 0; elapsed <= lengthOf({ ...two, loops }); elapsed += 10)
        expect(stageAt(elapsed, { ...two, loops }, still).over).toBeUndefined();
    expect(standsFor(1, two, still)).toBe(0);
    expect(standsFor(1, { ...two, pause: 0.7 }, still)).toBe(700);
    // One by itself has nowhere to go, and stands for all of it.
    const alone = route(true, { build: undefined, pause: 0 });
    expect(standsFor(0, alone, still)).toBe(lengthOf(alone));
    const framed: Staging = { ...still, shots: [{ how: 'framings', framings: views }] };
    expect(standsFor(0, staged({ ...alone, pause: 0.5 }, framed), framed)).toBe(500);
  });
});

it('is all as it was where no picture has a time of its own', () => {
  const view = { close: 3, spot: { x: 0.2, y: 0.3 } };
  const shots: Shot[] = [{ how: 'framings', framings: [view, { ...view, close: 1 }] }, { how: 'drift', ...view }, { how: 'in', ...view }]; // prettier-ignore
  for (const loops of [true, false])
    for (const built of [undefined, build])
      for (const paths of [[], [build, build]])
        for (const framed of [false, true]) {
          const all: Staging = { ...staging, sharp: [0, 1, 2], ...(framed && { shots }) };
          const plain = staged(route(loops, { build: built, paths }), all);
          for (const own of [[], [{}], [{}, {}, {}], [{ duration: undefined, pause: undefined }]]) {
            const round = staged(route(loops, { build: built, paths, own }), all);
            expect(lengthOf(round)).toBe(lengthOf(plain));
            for (let elapsed = 0; elapsed <= lengthOf(plain); elapsed += 137) {
              expect(momentAt(elapsed, round)).toBe(momentAt(elapsed, plain));
              expect(inSightAt(elapsed, round)).toEqual(inSightAt(elapsed, plain));
              expect(stageAt(elapsed, round, all)).toEqual(stageAt(elapsed, plain, all));
            }
          }
        }
});

describe('clips', () => {
  const lasts = 20;
  const clip = (start: number, whole = lasts) => ({ start, lasts: whole });
  const some = { paths: [build, build], pause: 1, duration: 2, own: [{ pause: 4 }, {}, { pause: 6 }] };
  const clips = [clip(5), undefined, clip(1)];
  const by: Staging = { ...UNSTAGED, clips };
  const shownAt = (elapsed: number, round: Route, staging = by) =>
    new Map(stageAt(elapsed, round, staging).footage!.map(({ picture, seconds }) => [picture, seconds]));
  /** Halfway through the frame of the video that begins then, as each frame of it is looked at. */
  const HALF = 0.5 / RATE + 0.001;

  it.each([
    ['round', { build: undefined }, true],
    ['once', { build: undefined }, false],
    ['built, round', {}, true],
    ['built, once', {}, false],
  ] as const)('show what is at the time since they arrived, on the way there and back too: %s', (_, how, loops) => {
    const round = route(loops, { ...some, ...how });
    for (const picture of [0, 2]) {
      const { start } = clips[picture]!;
      const [from, until] = [arrivesAt(round, picture), startsOf(round, picture)];
      for (const elapsed of [from, (from + until) / 2, until - 1])
        expect(shownAt(elapsed, round).get(picture)).toBeCloseTo(start + (elapsed - from) / 1000 + HALF, 9);
    }
    // Between the two it comes in from before its start, held to its first frame.
    const comes = arrivesAt(round, 2);
    expect(shownAt(comes - 500, round).get(2)).toBeCloseTo(0.5 + HALF, 9);
    expect(shownAt(comes - 1900, round).get(2)).toBe(0);
    expect(shownAt(startsOf(round, 0) + 1000, round).get(0)).toBeCloseTo(5 + 4 + 1 + HALF, 9);
  });

  it('are held to their last frame', () => {
    const round = route(true, { ...some, build: undefined });
    const short: Staging = { ...by, clips: [clip(5, 9.5), undefined, clip(1)] };
    expect(shownAt(startsOf(round, 0) + 1000, round, short).get(0)).toBe(9.5);
  });

  it('never jump, and a loop comes home to the start of the first', () => {
    for (const how of [{ build: undefined }, {}])
      for (const loops of [true, false]) {
        const round = route(loops, { ...some, ...how });
        const end = lengthOf(round);
        let last = shownAt(0, round);
        for (let elapsed = 5; elapsed < end; elapsed += 5) {
          const now = shownAt(elapsed, round);
          for (const [picture, seconds] of now) {
            expect(clips[picture]).toBeDefined();
            if (last.has(picture)) expect(seconds - last.get(picture)!).toBeCloseTo(seconds === 0 ? 0 : 0.005, 2);
          }
          last = now;
        }
        if (loops) expect(last.get(0)).toBeCloseTo(shownAt(0, round).get(0)!, 1);
        else expect(shownAt(end, round).get(2)).toBeCloseTo(1 + 6 + HALF, 9);
      }
  });

  it('are seen whole, beside pictures that move', () => {
    const round = route(true, { ...some, build: undefined });
    const shot: Shot = { how: 'in', close: 3, spot: { x: 0.2, y: 0.2 } };
    const seen = (elapsed: number, shots?: readonly Shot[]) =>
      stageAt(elapsed, round, { ...by, shots }).sights!.map(({ picture, aim }) => [picture, aim.how]);
    expect(seen(startsOf(round, 0) + 100, [shot, shot, shot])).toEqual([[0, 'still'], [1, 'in']]); // prettier-ignore
    expect(seen(startsOf(round, 0) + 100)).toEqual([[0, 'still'], [1, 'still']]); // prettier-ignore
  });

  it('stand for as long as is chosen, though they had framings', () => {
    const views = [1, 2, 3].map((close) => ({ close, spot: { x: 0.5, y: 0.5 } }));
    const shots: Shot[] = [0, 1, 2].map(() => ({ how: 'framings', framings: views }));
    const round = staged(route(true, { ...some, build: undefined }), { ...by, shots });
    expect(startsOf(round, 0)).toBe(4000);
    expect(startsOf(round, 1) - arrivesAt(round, 1)).toBeGreaterThan(3000);
  });

  it('are not there to be told of where there are none', () => {
    const none = stageAt(0, route(true, some), { ...UNSTAGED, clips: [undefined, undefined, undefined] });
    expect(none).toEqual({ moment: 0 });
  });

  it.each([
    ['round', { build: undefined }, true],
    ['once', { build: undefined }, false],
    ['built, round', {}, true],
    ['built, once', {}, false],
  ] as const)('are heard at the time in them that is seen, for as long as they are in sight: %s', (_, how, loops) => {
    const round = route(loops, { ...some, ...how });
    const end = lengthOf(round);
    const heard = soundsOf(round, by);
    for (let elapsed = 3; elapsed < end; elapsed += 10) {
      const now = heard.filter(({ at, lasts }) => at * 1000 <= elapsed && elapsed < (at + lasts) * 1000);
      const seen = inSightAt(elapsed, round).filter(({ picture }) => clips[picture]);
      expect(now.map(({ picture }) => picture).sort()).toEqual(seen.map(({ picture }) => picture).sort());
      for (const { picture, since, stands } of seen) {
        const one = now.find((other) => other.picture === picture)!;
        expect(one.source + elapsed / 1000 - one.at).toBeCloseTo(clips[picture]!.start + since / 1000, 9);
        expect(one.how).toBe(since < 0 ? 'in' : since > stands ? 'out' : 'whole');
      }
    }
    // Only what does not go round is cut off.
    expect(heard.some(({ cut }) => cut.after)).toBe(!loops);
  });

  it('are cut at both ends where one is all there is', () => {
    const alone = route(true, { paths: [], build: undefined, own: [{ pause: 4, duration: 0 }] });
    expect(soundsOf(alone, { ...by, clips: [clip(5)] })).toEqual([
      expect.objectContaining({ at: 0, source: 5, how: 'whole', cut: { before: true, after: true } }),
    ]);
  });
});
