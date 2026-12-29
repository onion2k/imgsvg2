/** The picture moving under tiles that stay where they are: that the whole is the still, and that closer shows more. */
import { describe, expect, it } from 'vitest';
import { sampler, smoothSampler, type Pixels } from '../src/core/image';
import { canLook, looking, type Window } from '../src/core/looking';
import { layMosaic, type DrawnTile, type Scene } from '../src/core/mosaic';
import { croppedLike, edgeOf, middleLike } from '../src/core/rebuild';
import { settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS, SHAPES } from '../src/core/shapes';
import { bright, partClear, ring } from './pictures';

const LOOKS = SHAPE_IDS.filter(canLook);
const plain = (tiles: readonly DrawnTile[]) => tiles.map((tile) => ({ ...tile }));
const fineOf = (image: Pixels) => ({ sample: smoothSampler(image), width: image.width, height: image.height });
const at = (nearer: number, x = 0.4, y = 0.6): Window => ({ x, y, nearer });
const seen = (scene: Scene, image: Pixels, settings: Settings) => looking(scene, fineOf(image), settings);
/** All of a tile that the picture under it has no say in. */
const place = ({ x, y, turn, fixed, shade }: DrawnTile) => ({ x, y, turn, fixed, shade });

/** The part of a picture that such a window shows, where that is a whole number of pixels. */
const crop = (image: Pixels, { x, y, nearer }: Window): Pixels => {
  const [width, height] = [image.width / nearer, image.height / nearer];
  const [left, top] = [x * (image.width - width), y * (image.height - height)];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let row = 0; row < height; row++)
    for (let column = 0; column < width; column++)
      for (let c = 0; c < 4; c++)
        data[(row * width + column) * 4 + c] = image.data[((top + row) * image.width + left + column) * 4 + c]!;
  return { width, height, data };
};

describe('reading between the pixels', () => {
  it.each([
    ['solid', bright()],
    ['part clear', partClear(bright())],
  ])('is the same as reading whole ones where it falls on them: %s', (_, image) => {
    const [whole, smooth] = [sampler(image), smoothSampler(image)];
    for (const [x, y, size] of [
      [10, 10, 4],
      [60.5, 40.5, 3],
      [40, 31, 10],
      [119, 89, 2],
      [36, 40, 24],
    ] as const) {
      const [a, b] = [whole(x, y, size), smooth(x, y, size)];
      for (const key of ['r', 'g', 'b', 'a'] as const) expect(b[key]).toBeCloseTo(a[key], 6);
    }
  });

  it('goes smoothly, however slowly it is moved, off the edge as well', () => {
    const image = bright();
    const read = smoothSampler(image);
    for (const size of [1, 2.7, 9]) {
      let last = read(-3, 30.3, size);
      for (let x = -3; x < image.width + 3; x += 0.05) {
        const now = read(x, 30.3, size);
        // A pixel's edge is 160 levels at most, and a twentieth of a pixel goes by.
        for (const key of ['r', 'g', 'b'] as const) expect(Math.abs(now[key] - last[key])).toBeLessThan(160 * 0.05 + 1);
        last = now;
      }
    }
  });

  it('gives the one pixel of a picture that has no more, and nothing for what is clear', () => {
    const one = { width: 1, height: 1, data: [200, 100, 50, 255] };
    expect(smoothSampler(one)(0.2, 0.9, 5)).toEqual({ r: 200, g: 100, b: 50, a: 1 });
    expect(smoothSampler(partClear(bright(), 1))(20, 20, 4)).toEqual({ r: 0, g: 0, b: 0, a: 0 });
  });
});

describe.each(LOOKS)('%s', (shape) => {
  const image = bright();

  it.each(['none', 'soft', 'strong', 'random'] as const)(
    'is exactly the still where it is all seen, scaled: %s',
    (scaling) => {
      const settings = settle({ shape, across: 14, scaling, shrink: 20, scatter: 10, flow: 'contours' });
      const scene = layMosaic(image, settings);
      const { tiles, see, stamps } = seen(scene, image, settings);
      see(at(3));
      see(at(1));
      expect(stamps.slice(0, scene.stamps.length)).toEqual(scene.stamps);
      expect(plain(tiles.slice(0, scene.tiles.length))).toEqual(plain(scene.tiles));
      // What the still leaves out is there and not to be seen.
      for (const { scale } of tiles.slice(scene.tiles.length)) expect(scale).toBe(0);
      // The scene itself is left as it was.
      expect(scene.tiles).toEqual(layMosaic(image, settings).tiles);
    },
  );

  it('moves nothing from its place, and has only stamps there are', () => {
    const settings = settle({ shape, across: 14, scaling: 'strong' });
    const scene = layMosaic(image, settings);
    const { tiles, see, stamps } = seen(scene, image, settings);
    const were = tiles.map(place);
    for (const nearer of [1.02, 2, 8]) {
      see(at(nearer));
      expect(tiles.map(place)).toEqual(were);
      for (const tile of tiles) {
        expect(stamps[tile.stamp]).toBeDefined();
        expect(tile.scale).toBeGreaterThanOrEqual(0);
        if (tile.fixed) expect(tile.scale).toBe(scene.tiles.find(({ fixed }) => fixed)!.scale);
        for (const key of ['r', 'g', 'b'] as const)
          expect(Number.isInteger(tile[key]) && tile[key] >= 0 && tile[key] <= 255).toBe(true);
      }
    }
  });

  it.each(['none', 'strong'] as const)('shows, close in, what a mosaic of that part would, scaled: %s', (scaling) => {
    const fine = bright(960, 720);
    const window = at(8, 0.5, 0.5);
    const settings = settle({ shape, across: 12, scaling, variance: 0 });
    const scene = layMosaic(image, settings);
    const { tiles, see } = seen(scene, fine, settings);
    see(window);
    const wanted = layMosaic(crop(fine, window), settings);
    const key = ({ x, y }: DrawnTile) => `${x.toFixed(4)} ${y.toFixed(4)}`;
    const there = new Map(wanted.tiles.map((tile) => [key(tile), tile]));
    const inside = tiles.filter(({ x, y }) => x > 0 && y > 0 && x < scene.width && y < scene.height && there.has(`${x.toFixed(4)} ${y.toFixed(4)}`)); // prettier-ignore
    expect(inside.length).toBeGreaterThan(60);
    let off = 0;
    for (const tile of inside) {
      const own = there.get(key(tile))!;
      off += Math.abs(tile.r - own.r) + Math.abs(tile.g - own.g) + Math.abs(tile.b - own.b);
      expect(Math.abs(tile.scale - own.scale)).toBeLessThan(0.2);
    }
    expect(off / inside.length / 3).toBeLessThan(3);
  });
});

it('shows more, close in, than the still knows', () => {
  // A chequer too fine for the still, whose tiles are all of one grey.
  const [width, height] = [2048, 1536];
  const data = new Uint8ClampedArray(width * height * 4);
  for (let i = 0; i < width * height; i++) {
    const light = (((i % width) >> 4) + (Math.floor(i / width) >> 4)) % 2 ? 230 : 20;
    data.set([light, light, light, 255], i * 4);
  }
  const image = { width, height, data };
  const settings = settle({ shape: 'square', across: 16, variance: 0 });
  const { tiles, see } = seen(layMosaic(image, settings), image, settings);
  const range = () => Math.max(...tiles.map(({ r }) => r)) - Math.min(...tiles.map(({ r }) => r));
  see(at(1));
  expect(range()).toBeLessThan(3);
  see(at(8, 0, 0));
  expect(range()).toBeGreaterThan(200);
});

it.each(['none', 'soft', 'strong'] as const)('goes smoothly from the whole to a close-up, scaled: %s', (scaling) => {
  const image = ring(800, 600);
  const settings = settle({ shape: 'circle', across: 20, scaling, flow: 'none' });
  const { tiles, see } = seen(layMosaic(image, settings), image, settings);
  see(at(1));
  let last = plain(tiles);
  for (let i = 1; i <= 900; i++) {
    see(at(8 ** (i / 900)));
    tiles.forEach((tile, k) => {
      expect(Math.abs(tile.r - last[k]!.r)).toBeLessThan(24);
      expect(Math.abs(tile.scale - last[k]!.scale)).toBeLessThan(0.2);
    });
    last = plain(tiles);
  }
});

it('brings in what the still leaves out, as it comes by', () => {
  const image = partClear(bright(), 0.5);
  const settings = settle({ shape: 'square', across: 20 });
  const scene = layMosaic(image, settings);
  const { tiles, see } = seen(scene, image, settings);
  see(at(1));
  const showing = () => tiles.filter(({ a, scale }) => a > 0.01 && scale > 0.02).length;
  expect(showing()).toBe(scene.tiles.length);
  see(at(4, 1, 0.5));
  expect(showing()).toBe(20 * 15);
  see(at(4, 0, 0.5));
  expect(showing()).toBe(0);
});

it.each(['circle', 'hilbert'] as const)('brings them in as large as chance has them: %s', (shape) => {
  const settings = settle({ shape, across: 20, scaling: 'random' });
  const image = partClear(bright(), 0.5);
  const all = new Map(layMosaic(bright(), settings).tiles.map((tile) => [`${tile.x} ${tile.y}`, tile.scale]));
  const { tiles, see } = seen(layMosaic(image, settings), image, settings);
  see(at(4, 1, 0.5));
  for (const { x, y, scale } of tiles) expect(scale).toBeCloseTo(all.get(`${x} ${y}`)!, 9);
});

it('leaves chance alone, and has light alone change a size', () => {
  const image = bright();
  for (const scaling of ['none', 'random'] as const) {
    const settings = settle({ shape: 'circle', across: 20, scaling, shrink: 40 });
    const scene = layMosaic(image, settings);
    const { tiles, see } = seen(scene, image, settings);
    see(at(5));
    expect(tiles.slice(0, scene.tiles.length).map(({ scale }) => scale)).toEqual(scene.tiles.map(({ scale }) => scale));
  }
});

it('turns tiles along the edges as they pass, without a jerk, and nothing by any other flow', () => {
  const image = ring(800, 600);
  for (const flow of ['contours', 'swirl', 'waves'] as const) {
    const settings = settle({ shape: 'square', across: 24, flow });
    const { tiles, see } = seen(layMosaic(image, settings), image, settings);
    see(at(1));
    const were = plain(tiles);
    let last = were;
    const jerks: number[] = [];
    for (let i = 1; i <= 400; i++) {
      see(at(3 ** (i / 400)));
      tiles.forEach(({ turn }, k) => {
        // A square that is a quarter turned is the same again, but half a turn is what an edge comes to.
        const by = Math.abs((((turn! - last[k]!.turn!) % 180) + 270) % 180 - 90); // prettier-ignore
        jerks.push(by);
      });
      last = plain(tiles);
    }
    jerks.sort((a, b) => a - b);
    if (flow === 'contours') {
      expect(jerks[Math.floor(jerks.length * 0.99)]).toBeLessThan(6);
      expect(tiles.some(({ turn }, i) => Math.abs(turn! - were[i]!.turn!) > 10)).toBe(true);
    } else expect(jerks.at(-1)).toBe(0);
  }
});

it('is for every shape but one that the picture lays out', () => {
  expect(SHAPE_IDS.filter((shape) => !canLook(shape))).toEqual(['blocks']);
  expect(SHAPES.blocks.sized).toBe(true);
});

describe('the ends of it', () => {
  const settings = settle({ shape: 'square', across: 20, variance: 0, flow: 'contours' });
  const image = bright();
  const grey = (level: number): Pixels => ({
    width: 60,
    height: 45,
    data: new Uint8ClampedArray(60 * 45 * 4).fill(255).map((_, i) => (i % 4 === 3 ? 255 : level)),
  });

  it('sets off from the still, though what is read finely is another', () => {
    const still = layMosaic(grey(90), settings);
    const looks = looking(still, fineOf(grey(100)), settings);
    looks.see(at(1.001));
    for (const { r } of looks.tiles) expect(r).toBe(90);
    looks.see(at(1.25));
    for (const { r } of looks.tiles) expect(r).toBe(95);
    looks.see(at(2));
    for (const { r } of looks.tiles) expect(r).toBe(100);
  });

  it('has tiles turn no more at first than the picture has moved', () => {
    const scene = layMosaic(image, settings);
    const looks = seen(scene, bright(480, 360), settings);
    looks.see(at(1.001));
    looks.tiles.slice(0, scene.tiles.length).forEach(({ turn }, i) => {
      expect(Math.abs(turn! - scene.tiles[i]!.turn!)).toBeLessThan(1);
    });
  });

  it('is seen afresh as it goes only up or down', () => {
    const looks = seen(layMosaic(image, settings), image, settings);
    looks.see(at(3, 0.5, 0.1));
    const before = plain(looks.tiles);
    looks.see(at(3, 0.5, 0.9));
    expect(looks.tiles).not.toEqual(before);
  });

  it('shows as much of what goes by as the tiles are recoloured', () => {
    const still = layMosaic(image, settings);
    const by = (recolour: number) => {
      const looks = looking(still, fineOf(image), settings, recolour);
      looks.see(at(4));
      return looks.tiles;
    };
    const [none, half, all] = [by(0), by(0.5), by(1)];
    still.tiles.forEach(({ r, g, b }, i) => {
      expect(none[i]).toMatchObject({ r, g, b });
      expect(Math.abs(half[i]!.r - (r + all[i]!.r) / 2)).toBeLessThanOrEqual(1);
    });
    expect(all.some(({ r }, i) => Math.abs(r - none[i]!.r) > 40)).toBe(true);
  });
});

describe.each(['crop', 'whole'] as const)('a second picture that is to be %s', (proportions) => {
  it.each([
    [100, 40],
    [40, 100],
  ])('is read where the still has it: %i by %i', (width, height) => {
    const [image, like] = [bright(width, height), { width: 60, height: 60 }];
    const placed = middleLike(fineOf(image), like, proportions === 'whole' ? edgeOf(image) : undefined);
    const cut = croppedLike(image, like, proportions);
    const still = sampler(cut);
    expect(placed.width / placed.height).toBeCloseTo(1, 9);
    // Across where the picture ends too and, where there is nothing past the frame, off that, as tiles hang over it.
    const off = proportions === 'whole' ? [0, 1] : [];
    for (const x of [0.2, 0.3, 0.5, 0.7, 0.9, ...off])
      for (const y of [0.2, 0.28, 0.4, 0.5, 0.8, ...off]) {
        const a = placed.sample(x * placed.width, y * placed.height, placed.width / 6);
        const b = still(x * cut.width, y * cut.height, cut.width / 6);
        for (const key of ['r', 'g', 'b'] as const) expect(Math.abs(a[key] - b[key])).toBeLessThan(12);
        expect(a.a).toBeCloseTo(1, 6);
      }
  });
});
