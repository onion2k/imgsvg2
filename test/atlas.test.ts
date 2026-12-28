import { describe, expect, it } from 'vitest';
import { PADDING, pack, planAtlas, type Packing, type Size } from '../src/draw/atlas';
import { seeded } from '../src/core/random';

/** Every cell the size asked for, inside the whole, and none over another. */
function expectSound({ cells, width, height }: Packing, sizes: readonly Size[], limit: number): void {
  expect(cells).toHaveLength(sizes.length);
  expect(Math.max(width, height)).toBeLessThanOrEqual(limit);
  cells.forEach((cell, i) => {
    expect([cell.width, cell.height]).toEqual([sizes[i]!.width, sizes[i]!.height]);
    expect(cell.x).toBeGreaterThanOrEqual(0);
    expect(cell.y).toBeGreaterThanOrEqual(0);
    expect(cell.x + cell.width).toBeLessThanOrEqual(width);
    expect(cell.y + cell.height).toBeLessThanOrEqual(height);
    for (const other of cells.slice(i + 1)) {
      const apart =
        cell.x + cell.width <= other.x ||
        other.x + other.width <= cell.x ||
        cell.y + cell.height <= other.y ||
        other.y + other.height <= cell.y;
      expect(apart, `${JSON.stringify(cell)} over ${JSON.stringify(other)}`).toBe(true);
    }
  });
}

const some = (count: number, most: number): Size[] => {
  const random = seeded(7);
  const side = () => 1 + Math.floor(random() * most);
  return Array.from({ length: count }, () => ({ width: side(), height: side() }));
};

describe('packing the atlas', () => {
  it('takes one stamp, in a space its own size', () => {
    const sizes = [{ width: 40, height: 20 }];
    const packed = pack(sizes, 4096)!;
    expectSound(packed, sizes, 4096);
    expect([packed.width, packed.height]).toEqual([40, 20]);
  });

  it('takes hundreds, none over another', () => {
    const sizes = some(600, 120);
    expectSound(pack(sizes, 4096)!, sizes, 4096);
  });

  it('uses the longest row there is when a square one would be too tall', () => {
    const sizes = Array.from({ length: 16 }, () => ({ width: 60, height: 60 }));
    expectSound(pack(sizes, 256)!, sizes, 256);
  });

  it('says so when a stamp is larger than the limit, or when there are too many', () => {
    expect(pack([{ width: 5000, height: 10 }], 4096)).toBeUndefined();
    expect(pack([{ width: 10, height: 5000 }], 4096)).toBeUndefined();
    expect(pack(some(600, 120), 512)).toBeUndefined();
    // Small enough in area, but no two fit side by side or one over the other.
    expect(pack(Array.from({ length: 3 }, () => ({ width: 60, height: 60 })), 100)).toBeUndefined(); // prettier-ignore
  });
});

describe('planning the atlas', () => {
  const box = { width: 10, height: 10 };
  const never = () => {
    throw new Error('Nothing needed to be looked for.');
  };

  it('holds every stamp at the resolution wanted when they fit', () => {
    const plan = planAtlas([box, box], 4, 4096, never);
    expect(plan).toMatchObject({ resolution: 4, whole: true, members: [0, 1] });
    expect(plan.cells[0]).toMatchObject({ width: 40 + 2 * PADDING, height: 40 + 2 * PADDING });
  });

  it('holds only those in sight when all of them will not fit', () => {
    const boxes = Array.from({ length: 100 }, () => box);
    const plan = planAtlas(boxes, 8, 256, () => [3, 70]);
    expect(plan).toMatchObject({ resolution: 8, whole: false, members: [3, 70] });
    expectSound(plan, [{ width: 88, height: 88 }, { width: 88, height: 88 }], 256); // prettier-ignore
  });

  it('halves the resolution when those in sight will not fit either', () => {
    const plan = planAtlas([{ width: 2000, height: 400 }], 16, 4096, () => [0]);
    expect(plan).toMatchObject({ resolution: 2, whole: true });
    expect(Math.max(plan.width, plan.height)).toBeLessThanOrEqual(4096);
    const boxes = Array.from({ length: 100 }, () => box);
    const many = planAtlas(boxes, 32, 256, () => boxes.map((_, i) => i).slice(0, 4));
    expect(many).toMatchObject({ resolution: 8, whole: false, members: [0, 1, 2, 3] });
  });
});
