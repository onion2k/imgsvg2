/** The clips of a video read together: which are open, and that each is asked only for what comes after. */
import { describe, expect, it } from 'vitest';
import type { Pixels } from '../src/core/image';
import { readAs, reelsOf, type Frames } from '../src/draw/footage';

const flat = (level: number): Pixels => ({ width: 1, height: 1, data: Uint8ClampedArray.of(level, 0, 0, 255) });

function setUp(refuses?: number) {
  const said: string[] = [];
  const reels = reelsOf((picture, seconds) => {
    said.push(`open ${picture} at ${seconds}`);
    if (picture === refuses) return Promise.reject(new Error('refused'));
    let last = -1;
    const frames: Frames = {
      at(time) {
        expect(time).toBeGreaterThanOrEqual(last);
        last = time;
        return Promise.resolve(flat(picture * 10 + time));
      },
      close: () => said.push(`close ${picture}`),
    };
    return Promise.resolve(frames);
  });
  const at = async (...footage: [picture: number, seconds: number][]) => {
    const read = await reels.at(footage.map(([picture, seconds]) => ({ picture, seconds })));
    return read.map(({ data }) => data[0]);
  };
  return { reels, said, at };
}

describe('reels', () => {
  it('open each clip as it comes into sight, and let go of it as it leaves', async () => {
    const { said, at } = setUp();
    expect(await at([0, 1])).toEqual([1]);
    expect(await at([0, 2], [3, 0])).toEqual([2, 30]);
    expect(await at([3, 1])).toEqual([31]);
    expect(await at()).toEqual([]);
    await Promise.resolve();
    expect(said).toEqual(['open 0 at 1', 'open 3 at 0', 'close 0', 'close 3']);
  });

  it('open one again where it goes back, and not where it is held', async () => {
    const { said, at } = setUp();
    for (const seconds of [5, 5, 6, 6]) await at([0, seconds]);
    expect(said).toEqual(['open 0 at 5']);
    expect(await at([0, 2])).toEqual([2]);
    expect(said).toEqual(['open 0 at 5', 'open 0 at 2', 'close 0']);
  });

  it('are all closed at the end, whatever became of them', async () => {
    const { reels, said, at } = setUp(1);
    await expect(at([0, 0], [1, 0])).rejects.toThrow('refused');
    reels.close();
    await new Promise((resolve) => setTimeout(resolve));
    expect(said).toEqual(['open 0 at 0', 'open 1 at 0', 'close 0']);
  });
});

describe('how large a clip is read', () => {
  it('is all of it, 640 at most, by itself or among pictures like it', () => {
    expect(readAs({ width: 1920, height: 1080 })).toEqual({ width: 640, height: 360 });
    expect(readAs({ width: 1920, height: 1080 }, { width: 1024, height: 576 })).toEqual({ width: 640, height: 360 });
    expect(readAs({ width: 320, height: 180 }, { width: 1024, height: 576 })).toEqual({ width: 320, height: 180 });
  });

  it('is enough for what is left once it is cropped', () => {
    const { width, height } = readAs({ width: 1920, height: 1080 }, { width: 90, height: 160 });
    expect([width, height]).toEqual([1138, 640]);
    expect(readAs({ width: 1080, height: 1920 }, { width: 160, height: 90 })).toEqual({ width: 640, height: 1138 });
  });
});
