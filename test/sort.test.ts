import { describe, expect, it } from 'vitest';
import { seeded } from '../src/core/random';
import { sortedBy } from '../src/core/sort';

const random = seeded(9);
const many = (count: number, key: (i: number) => number) =>
  Array.from({ length: count }, (_, i) => ({ key: key(i), i }));

describe('sorting by a number', () => {
  it.each([
    ['nothing', []],
    ['one', many(1, () => 3)],
    ['all the same', many(500, () => 0.25)],
    ['every one different', many(30_000, () => random() * 1.75)],
    ['a few values, many times', many(5000, () => Math.floor(random() * 6) / 7)],
    ['crowded together, with one far off', many(5000, (i) => (i === 77 ? 1e6 : random()))],
    ['the wrong way round', many(3000, (i) => -i)],
    ['numbers a hair apart', many(2000, () => 1 + Math.floor(random() * 40) * Number.EPSILON)],
  ])('is as the built-in sort has it: %s', (_, things) => {
    const before = [...things];
    expect(sortedBy(things, ({ key }) => key)).toEqual([...things].sort((a, b) => a.key - b.key));
    expect(things).toEqual(before);
  });
});
