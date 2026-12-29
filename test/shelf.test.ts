/** What is read back from the shelf, which may have been written by any version of the page, or by anyone. */
import { describe, expect, it } from 'vitest';
import { idOf, LARGEST, MOST_KEPT, readKept, readShelf, refusal, type Kept } from '../src/page/shelf';

const picture = (words = 'a picture') => new Blob([words], { type: 'image/svg+xml' });
const id = (digit: string) => digit.repeat(64);
const entry = (some: Partial<Record<keyof Kept, unknown>> = {}) => ({
  id: id('a'),
  name: 'title.svg',
  file: picture(),
  thumb: picture('small'),
  proportions: 'whole',
  sharp: true,
  kept: 1000,
  ...some,
});

/** Every shape an entry has ever been written in. One that has been given out is never taken away from here. */
const WRITTEN: Record<string, Record<string, unknown>> = {
  'version 1': entry(),
  'version 1, with a pause of its own': entry({ pause: 3 }),
};

describe('an entry', () => {
  it.each(Object.entries(WRITTEN))('is read as it was written: %s', (_, written) => {
    expect(readKept(written)).toEqual(written);
  });

  it.each([
    ['nothing', undefined],
    ['null', null],
    ['a word', 'title.svg'],
    ['a list', [entry()]],
    ['no id', entry({ id: undefined })],
    ['an id that is no hash', entry({ id: '../a' })],
    ['a file that is not one', entry({ file: 'data:,' })],
    ['an empty file', entry({ file: new Blob([]) })],
    ['a file past the limit', entry({ file: new Blob([new Uint8Array(LARGEST + 1)]) })],
  ])('is dropped where there is no picture to be had from it: %s', (_, value) => {
    expect(readKept(value)).toBeUndefined();
  });

  it('is kept where only what is said of it is wrong, which is put right', () => {
    const wrong = entry({ name: 7, thumb: null, proportions: 'stretch', sharp: 'yes', kept: NaN });
    expect(readKept(wrong)).toEqual({
      id: id('a'),
      name: 'Picture',
      file: wrong.file,
      thumb: undefined,
      proportions: 'crop',
      sharp: false,
      kept: 0,
    });
  });

  it.each([
    [0, 0],
    [2.5, 2.5],
    [-1, 0],
    [60, 5],
    ['3', undefined],
    [NaN, undefined],
    [Infinity, undefined],
    [null, undefined],
  ])('has a pause within the limits, or none: %s', (pause, read) => {
    expect(readKept(entry({ pause }))?.pause).toBe(read);
  });

  it('has nothing in it that is not known', () => {
    expect(readKept({ ...entry(), extra: 1 })).toEqual(entry());
  });
});

describe('the shelf', () => {
  it('is in the order it was filled, without what cannot be read', () => {
    const [late, early] = [entry({ id: id('b'), kept: 2000 }), entry({ kept: 1000 })];
    expect(readShelf([late, 'nonsense', early]).map((one) => one.id)).toEqual([id('a'), id('b')]);
  });

  it('is empty where there is no list', () => {
    expect(readShelf(undefined)).toEqual([]);
  });
});

describe('what is refused', () => {
  it('is a file past the limit, and one more than there is room for', () => {
    expect(refusal({ name: 'big.png', size: LARGEST + 1 }, 0)).toBe('big.png is over 20 MB, so it was not kept.');
    expect(refusal({ name: 'more.png', size: 10 }, MOST_KEPT)).toMatch(/24/);
  });

  it('is nothing at either limit itself', () => {
    expect(refusal({ name: 'big.png', size: LARGEST }, MOST_KEPT - 1)).toBeUndefined();
  });
});

describe('an id', () => {
  it('is of what is in the file, whatever it is called', async () => {
    const [one, same, other] = [picture(), new File(['a picture'], 'another name.svg'), picture('another')];
    // Worked out apart, by shasum.
    expect(await idOf(one)).toBe('92b2fa58028958317e408bd84ecfa70f5ee35b121991dbc232c49d166353708b');
    expect(await idOf(same)).toBe(await idOf(one));
    expect(await idOf(other)).not.toBe(await idOf(one));
  });
});
