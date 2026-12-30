/** The sound of a video as it is mixed: what is heard when, how loud, and that nothing jumps. */
import { describe, expect, it } from 'vitest';
import { asStereo, mixing, MOMENTS, momentsOf, resampled, type Heard, type Music, type Sound } from '../src/core/mixing'; // prettier-ignore

const soundOf = (seconds: number, at: (moment: number) => number, from = 0, ends = momentsOf(seconds)): Sound => {
  const left = Float32Array.from({ length: momentsOf(seconds) - from }, (_, i) => at(i + from));
  return { left, right: left.map((value) => -value), from, ends };
};
const steady = (seconds: number, level = 0.4) => soundOf(seconds, () => level);
const NOT_CUT = { before: false, after: false };
const all = (heard: Partial<Heard>): Heard => ({
  picture: 0,
  at: 0,
  lasts: 2,
  source: 0,
  how: 'whole',
  cut: NOT_CUT,
  ...heard,
});
function mixed(
  seconds: number,
  heard: readonly Heard[],
  sounds: readonly Sound[],
  more: { volumes?: number[]; music?: Music } = {},
) {
  // prettier-ignore
  const work = mixing({
    length: momentsOf(seconds),
    heard,
    sounds: new Map(sounds.entries()),
    volumes: new Map((more.volumes ?? []).entries()),
    music: more.music,
  });
  for (;;) {
    const { done, value } = work.next();
    if (done) return value;
  }
}
const steps = (side: Float32Array) => side.reduce((most, value, i) => (i ? Math.max(most, Math.abs(value - side[i - 1]!)) : 0), 0); // prettier-ignore

describe('the mix', () => {
  it('has each moment of a clip where it is seen, on both sides', () => {
    const count = soundOf(5, (moment) => (moment % 1000) / 2000);
    const { left, right } = mixed(3, [all({ at: 0.5, lasts: 2, source: 1.25 })], [count]);
    for (const at of [0.6, 1, 2.4]) {
      const wanted = (momentsOf(1.25 + at - 0.5) % 1000) / 2000;
      expect(left[momentsOf(at)]).toBeCloseTo(wanted, 6);
      expect(right[momentsOf(at)]).toBeCloseTo(-wanted, 6);
    }
    expect(left[momentsOf(0.4)]).toBe(0);
    expect(left[momentsOf(2.6)]).toBe(0);
  });

  it('takes no more than there is of a file, which may be only part of it', () => {
    const part = soundOf(3, () => 0.4, momentsOf(1), momentsOf(9));
    const { left } = mixed(5, [all({ lasts: 5 })], [part]);
    expect(left[momentsOf(0.9)]).toBe(0);
    expect(left[momentsOf(2)]).toBeCloseTo(0.4, 6);
    expect(left[momentsOf(3.1)]).toBe(0);
  });

  it('crosses from one to the next with no loss of loudness, and without a step', () => {
    const heard = [
      all({ picture: 0, at: 0, lasts: 1, source: 2 }),
      all({ picture: 0, at: 1, lasts: 1, source: 3, how: 'out' }),
      all({ picture: 1, at: 1, lasts: 1, source: 1, how: 'in' }),
      all({ picture: 1, at: 2, lasts: 1, source: 2 }),
    ];
    const quiet = soundOf(9, () => 0);
    const one = mixed(3, heard, [steady(9), quiet]).left;
    const other = mixed(3, heard, [quiet, steady(9)]).left;
    for (let at = 1; at < 2; at += 0.05) {
      const i = momentsOf(at);
      expect(one[i]! ** 2 + other[i]! ** 2).toBeCloseTo(0.4 ** 2, 5);
    }
    for (const side of [one, other]) expect(steps(side)).toBeLessThan(1e-4);
  });

  it('eases every cut: where a file begins or ends, and the ends of what does not go round', () => {
    for (const heard of [
      all({ source: -0.5 }),
      all({ source: 0.5 }),
      all({ at: 0.5, lasts: 1, source: 0.2, cut: { before: true, after: true } }),
    ])
      expect(steps(mixed(2.5, [heard], [steady(1.5)]).left), JSON.stringify(heard)).toBeLessThan(0.002);
  });

  it('goes on from its end to its beginning where it goes round', () => {
    const wave = soundOf(9, (moment) => 0.4 * Math.sin(moment / 90));
    const heard = [all({ at: 0, lasts: 2, source: 3 }), all({ at: 2, lasts: 1, source: 2, how: 'in' })];
    const { left } = mixed(3, heard, [wave]);
    expect(Math.abs(left[0]! - left.at(-1)!)).toBeLessThan(0.005);
  });

  it('is as loud as is asked, and is turned down as one where it is all too loud', () => {
    const heard = [all({ picture: 0 }), all({ picture: 1 })];
    expect(mixed(2, heard, [steady(4), steady(4)], { volumes: [0.5, 0] }).left[50000]).toBeCloseTo(0.2, 6);
    const [loud, half] = [steady(4, 1), steady(4, 0.5)];
    const music = { sound: steady(9, 1), start: 0, volume: 1 };
    const { left, right } = mixed(4, [all({ picture: 0, lasts: 1 }), all({ picture: 1, at: 2, lasts: 1 })], [loud, half], { music }); // prettier-ignore
    for (const side of [left, right]) expect(side.reduce((most, value) => Math.max(most, Math.abs(value)), 0)).toBeLessThan(0.951); // prettier-ignore
    expect(left[momentsOf(0.5)]! / left[momentsOf(1.5)]!).toBeCloseTo(2, 4);
    expect(left[momentsOf(2.5)]! / left[momentsOf(1.5)]!).toBeCloseTo(1.5, 4);
  });

  it('has the music begin at its Start, again and again, and go at the end', () => {
    const count = soundOf(2, (moment) => 0.2 + (moment % 4800) / 24000);
    const { left } = mixed(5, [], [], { music: { sound: count, start: 0.55, volume: 0.5 } });
    for (const at of [0.2, 1.4, 1.45 + 0.2, 2.9 + 0.3])
      expect(left[momentsOf(at)]).toBeCloseTo(count.left[momentsOf(0.55 + (at % 1.45))]! / 2, 5);
    expect(steps(mixed(5, [], [], { music: { sound: steady(2), start: 0.55, volume: 1 } }).left)).toBeLessThan(0.002);
    expect(Math.abs(left.at(-1)!)).toBeLessThan(0.001);
    // However short what is left of it is.
    expect(mixed(1, [], [], { music: { sound: steady(0.01), start: 5, volume: 1 } }).left.every(Number.isFinite)).toBe(
      true,
    );
  });
});

describe('sound made ready', () => {
  it('is left and right, whatever it was', () => {
    const [a, b, c, d, e, f] = [0.1, 0.2, 0.3, 0.9, 0.4, 0.5].map((value) => Float32Array.of(value));
    expect(asStereo([a!])).toEqual({ left: a, right: a });
    expect(asStereo([a!, b!])).toEqual({ left: a, right: b });
    const { left, right } = asStereo([a!, b!, c!, d!, e!, f!]);
    expect(left[0]).toBeCloseTo(0.1 + 0.7 * Math.SQRT1_2, 6);
    expect(right[0]).toBeCloseTo(0.2 + 0.8 * Math.SQRT1_2, 6);
  });

  it.each([44100, 96000, 22050, 32000, 48000, 11025])(
    'is the same tone at the same time, from %i to a second',
    (rate) => {
      const tone = (second: number) => Math.sin(2 * Math.PI * 1000 * second);
      const begins = Math.floor(0.31 * rate);
      const side = Float32Array.from({ length: rate }, (_, i) => tone((begins + i) / rate));
      const from = momentsOf(0.4);
      const out = resampled(side, rate, begins, from, momentsOf(0.5));
      let worst = 0;
      for (let i = 0; i < out.length; i++) worst = Math.max(worst, Math.abs(out[i]! - tone((from + i) / MOMENTS)));
      expect(worst).toBeLessThan(0.002);
    },
  );

  it('leaves out what is too high to be held', () => {
    const side = Float32Array.from({ length: 96000 }, (_, i) => Math.sin((2 * Math.PI * 33000 * i) / 96000));
    const out = resampled(side, 96000, 0, 4800, 24000);
    expect(out.reduce((most, value) => Math.max(most, Math.abs(value)), 0)).toBeLessThan(0.01);
  });
});
