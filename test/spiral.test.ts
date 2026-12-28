import { describe, expect, it } from 'vitest';
import { layMosaic, writeSvg } from '../src/core/mosaic';
import { seeded } from '../src/core/random';
import { DEFAULTS, fromLink, settle, toLink, type Settings } from '../src/core/settings';
import { SHAPES, type Space } from '../src/core/shapes';
import { MOTIFS, motifOf, type MotifName } from '../src/core/creatures';
import { toPath } from '../src/core/outline';
import { wind, woundTile } from '../src/core/spiral';
import { contains, distanceToEdge, flatten, type P } from './path';

const SCALE = 1000;
const WINDINGS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90];
const NAMES = Object.keys(MOTIFS) as MotifName[];
const CREATURES = NAMES.filter((name) => name !== 'square');
const kindsOf = (motif: MotifName) => motifOf(motif).at.length;
const CENTRES = [
  [50, 50],
  [38, 33],
  [0, 50],
  [100, 100],
  [0, 0],
] as const;

const space = (some: Partial<Space> = {}): Space => ({
  ...DEFAULTS,
  across: 24,
  down: 16,
  inward: 0,
  grown: 1,
  strays: false,
  flowing: false,
  pitch: SCALE,
  picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
  ...some,
});

interface Seen {
  readonly at: P;
  readonly size: number;
  readonly points: P[];
}

/** Every tile where it lies, in tiles, and the dot, which is the one of them that keeps its place whatever is set. */
function lay(some: Partial<Space> = {}, steps = 8): { tiles: Seen[]; dot: Seen & { radius: number } } {
  const { stamps, placed } = SHAPES.spiral.layOut(space(some));
  const shapes = stamps.map((stamp) => {
    if (stamp.kind !== 'path') throw new Error('Not a path.');
    // The outline alone, without the marks cut out of it.
    return flatten(stamp.d.split(/(?=M)/)[0]!, steps);
  });
  const all = placed.map(({ x, y, tile, turn = 0, scale = 1, size = 1, fixed }) => {
    const [c, s] = [Math.cos((turn * Math.PI) / 180) * scale, Math.sin((turn * Math.PI) / 180) * scale];
    const points = shapes[tile]!.map(([px, py]): P => [x + (px * c - py * s) / SCALE, y + (px * s + py * c) / SCALE]);
    return { at: [x, y] as P, size, points, fixed };
  });
  const dots = all.filter(({ fixed }) => fixed);
  expect(dots).toHaveLength(1);
  const dot = dots[0]!;
  const radius = Math.hypot(dot.points[0]![0] - dot.at[0], dot.points[0]![1] - dot.at[1]);
  return { tiles: all.filter(({ fixed }) => !fixed), dot: { ...dot, radius } };
}

const between = (a: P, b: P) => Math.hypot(a[0] - b[0], a[1] - b[1]);

/** Spots all over a rectangle, a third of them along its edges and a third about its centre. */
function spotsIn(across: number, down: number, [cx, cy]: P, count: number): P[] {
  const random = seeded(5);
  return Array.from({ length: count }, (_, i): P => {
    const [x, y, in_] = [random() * across, random() * down, random() * 0.1];
    if (i % 3 === 0) return [x, y];
    if (i % 3 === 1) return [[x, in_] as P, [x, down - in_] as P, [in_, y] as P, [across - in_, y] as P][(i >> 2) % 4]!;
    const [far, angle] = [random() * 3, random() * 2 * Math.PI];
    const near = [cx + far * Math.cos(angle), cy + far * Math.sin(angle)] as const;
    return [Math.min(across, Math.max(0, near[0])), Math.min(down, Math.max(0, near[1]))];
  });
}

describe('the spiral', () => {
  it.each(NAMES.flatMap((motif) => CENTRES.map((centre) => [motif, ...centre] as const)))(
    'covers the picture exactly once: %s, wound into %d%%, %d%%',
    (motif, centrex, centrey) => {
      for (const winding of WINDINGS) {
        const { tiles, dot } = lay({ motif, centrex, centrey, winding });
        expect(dot.at[0]).toBeCloseTo((24 * centrex) / 100, 9);
        expect(dot.at[1]).toBeCloseTo((16 * centrey) / 100, 9);
        let looked = 0;
        for (const spot of spotsIn(24, 16, dot.at, 240)) {
          const near = tiles.filter(({ at, size }) => between(at, spot) < size * (motif === 'square' ? 1.2 : 1.7));
          if (near.some(({ points }) => distanceToEdge(points, spot) < 2e-3)) continue;
          looked++;
          const over = near.filter(({ points }) => contains(points, spot)).length;
          const [least, most] = between(spot, dot.at) < dot.radius * 0.999 ? [0, 1] : [1, 1];
          expect(over, `${winding}°, at ${spot.join()}`).toBeGreaterThanOrEqual(least);
          expect(over, `${winding}°, at ${spot.join()}`).toBeLessThanOrEqual(most);
        }
        expect(looked).toBeGreaterThan(180);
      }
    },
    20_000,
  );

  it.each(NAMES)('has each tile share its sides to a twentieth of a pixel, at the largest size: %s', (motif) => {
    for (const some of [{}, { winding: 0 }, { winding: 45 }, { across: 4, down: 3 }, { across: 100, down: 67 }]) {
      const { tiles, dot } = lay({ ...some, motif }, motif === 'square' ? 12 : 3);
      const [across, down] = [some.across ?? 24, some.down ?? 16];
      const inner = tiles.filter(
        ({ at: [x, y], size }) => size > 0.3 && x > size && y > size && x < across - size && y < down - size,
      );
      for (const one of inner.slice(0, motif === 'square' ? 40 : 10)) {
        const near = tiles.filter(
          (other) => other !== one && between(other.at, one.at) < (other.size + one.size) * 1.4,
        );
        for (const point of one.points) {
          // The dot is in place of whatever would be further in.
          if (between(point, dot.at) < dot.radius) continue;
          const off = Math.min(...near.map(({ points }) => distanceToEdge(points, point)));
          expect(off * 60).toBeLessThan(0.05);
        }
      }
    }
  });

  it('has sides that follow the true curve, even where only a few go round', () => {
    const rounds = [];
    for (const [across, down] of [
      [2, 2],
      [3, 2],
      [6, 4],
      [12, 8],
      [24, 16],
    ] as const) {
      const wound = wind(across, down, { x: across / 2, y: down / 2 }, 30);
      const { a, b, round } = wound;
      rounds.push(round);
      const drawn = flatten(toPath(woundTile(wound, 0, 0), 100), 40);
      // As it is written in a book: exp(2 pi i z / v), with the slope at the middle brought to 1.
      const [vx, vy, square] = [a, b, a * a + b * b];
      for (let i = 0; i <= 20; i++) {
        const [x, y] = [i / 20 - 0.5, -0.5];
        // Laid so that going round is along (a, b), and going out is square to it, the way that y falls.
        const [about, out] = [(2 * Math.PI * (x * vx + y * vy)) / square, (2 * Math.PI * (x * vy - y * vx)) / square];
        const far = Math.exp(out);
        const [ux, uy] = [far * Math.cos(about) - 1, far * Math.sin(about)];
        const turn = -Math.atan2(vx, vy);
        const grow = (round / (2 * Math.PI)) * 100;
        const spot: P = [
          (ux * Math.cos(turn) - uy * Math.sin(turn)) * grow,
          (ux * Math.sin(turn) + uy * Math.cos(turn)) * grow,
        ];
        expect(distanceToEdge(drawn, spot), `${round} round`).toBeLessThan(0.08);
      }
    }
    expect(Math.min(...rounds)).toBeLessThan(4);
  });

  it.each(NAMES)('adds those that could stray into sight after the rest, all round the picture: %s', (motif) => {
    // The number of the dot's stamp, which is the last, is all that may move.
    const laid = (some: Partial<Space>, strays: boolean) =>
      SHAPES.spiral
        .layOut(space({ ...some, strays, motif }))
        .placed.map((one) => (one.fixed ? { ...one, tile: 0 } : one));
    for (const some of [
      { across: 2, down: 2 },
      { across: 48, down: 4 },
      { centrex: 0, winding: 60 },
    ]) {
      const still = laid(some, false);
      expect(laid(some, true).slice(0, still.length)).toEqual(still);
    }
    const [still, loose] = [laid({}, false), laid({}, true)];
    const added = loose.slice(still.length);
    expect(added.length).toBeGreaterThan(40);
    const sides = [
      added.filter(({ x }) => x < 0),
      added.filter(({ x }) => x > 24),
      added.filter(({ y }) => y < 0),
      added.filter(({ y }) => y > 16),
    ];
    for (const side of sides) expect(side.length).toBeGreaterThan(6);
  });

  it.each(NAMES)('has about as many tiles as squares would be, however and wherever it is wound: %s', (motif) => {
    // Creatures are long, so more of them lie across the edge of a small wide picture.
    const most = motif === 'square' || motif === 'fish' ? 0.05 : motif === 'birds' ? 0.06 : 0.07;
    for (const [across, down] of [
      [48, 48],
      [48, 32],
      [48, 24],
      [100, 67],
      [48, 96],
      [200, 134],
    ] as const) {
      for (const winding of [0, 30, 45]) {
        const { placed } = SHAPES.spiral.layOut(space({ across, down, winding, motif }));
        expect(Math.abs(placed.length / (across * down) - 1), `${across} by ${down}, ${winding}°`).toBeLessThan(most);
      }
    }
    for (const [centrex, centrey] of CENTRES) {
      const { placed } = SHAPES.spiral.layOut(space({ across: 48, down: 32, centrex, centrey, motif }));
      expect(Math.abs(placed.length / (48 * 32) - 1), `${centrex}, ${centrey}`).toBeLessThan(0.12);
    }
  });

  it('has tiles from a tenth of the average up, larger the further out, about a dot that is small', () => {
    for (const [across, down] of [
      [24, 16],
      [100, 67],
      [48, 48],
    ] as const) {
      const { tiles, dot } = lay({ across, down }, 1);
      const sizes = tiles.map(({ size }) => size);
      expect(Math.min(...sizes)).toBeGreaterThanOrEqual(0.1 - 1e-9);
      expect(Math.min(...sizes)).toBeLessThan(0.115);
      expect(Math.max(...sizes)).toBeLessThan(5);
      const rate = tiles[0]!.size / between(tiles[0]!.at, dot.at);
      for (const { at, size } of tiles) expect(size / between(at, dot.at) / rate).toBeCloseTo(1, 6);
      expect((2 * dot.radius) / Math.min(across, down)).toBeLessThan(0.08);
      // The dot stands for the part of the picture it covers.
      expect(dot.size / (2 * dot.radius)).toBeCloseTo(1, 1);
    }
  });

  it.each(CREATURES)('sends creatures round at 0, and into the centre at 90: %s', (motif) => {
    for (const [winding, wanted] of [
      [0, 90],
      [30, 120],
      [90, 180],
    ] as const) {
      for (const across of [24, 48, 200]) {
        const { stamps, placed } = SHAPES.spiral.layOut(space({ across, down: (across * 2) / 3, winding, motif }));
        const kinds = kindsOf(motif);
        expect((stamps.length - 1) % kinds).toBe(0);
        const dot = placed.find(({ fixed }) => fixed)!;
        for (const { x, y, turn, fixed } of placed) {
          if (fixed) continue;
          const outwards = (Math.atan2(y - dot.y, x - dot.x) * 180) / Math.PI;
          const off = ((((turn! - outwards - wanted + 180) % 360) + 360) % 360) - 180;
          expect(Math.abs(off), `${winding}° at ${across}`).toBeLessThan(10);
        }
      }
    }
  });

  it.each(CREATURES.filter((motif) => kindsOf(motif) === 2))('has half of them go the other way: %s', (motif) => {
    const { placed } = SHAPES.spiral.layOut(space({ across: 48, down: 32, motif }));
    const other = placed.filter(({ tile, fixed }) => !fixed && tile % 2 === 1).length;
    expect(other / placed.length).toBeGreaterThan(0.45);
    expect(other / placed.length).toBeLessThan(0.55);
  });

  it('winds from rings through a weave and back, the other way round', () => {
    const turns = (winding: number) => {
      const { stamps, placed } = SHAPES.spiral.layOut(space({ winding }));
      expect(stamps.length).toBeLessThan(26);
      return placed.length;
    };
    expect(Math.abs(turns(0) - turns(90))).toBeLessThan(12);
    // In rings, many tiles are just as far out as each other. In a spiral hardly any are.
    const alike = (winding: number) => {
      const { tiles, dot } = lay({ winding }, 1);
      return new Set(tiles.map(({ at }) => between(at, dot.at).toFixed(4))).size / tiles.length;
    };
    expect(alike(0)).toBeLessThan(0.15);
    expect(alike(90)).toBeLessThan(0.15);
    expect(alike(30)).toBeGreaterThan(0.3);
  });

  it.each(NAMES)('is laid for a picture of any proportions, without going on for ever: %s', (motif) => {
    for (const [across, down] of [
      [2, 2],
      [2, 0.01],
      [1, 1],
      [2, 400],
      [200, 1],
      [12, 300],
      [200, 300],
    ] as const) {
      for (const [grown, strays] of [
        [1, false],
        [1.75, true],
      ] as const) {
        const { placed } = SHAPES.spiral.layOut(space({ across, down, grown, strays, centrex: 30, motif }));
        expect(placed.length, `${across} by ${down}`).toBeGreaterThan(1);
        expect(placed.length, `${across} by ${down}`).toBeLessThan(across * down * 2 + 400);
        for (const { x, y, scale = 1 } of placed) expect(Number.isFinite(x + y + scale)).toBe(true);
      }
    }
  });

  it('leaves a gap that grows with the tile, and is what is set on the average one', () => {
    const inward = 0.5 / 13;
    const [whole, cut] = [lay({}, 1), lay({ inward }, 1)];
    expect(cut.tiles).toHaveLength(whole.tiles.length);
    whole.tiles.forEach(({ points, size }, i) => {
      const [a, b] = [between(points[0]!, points[1]!), between(cut.tiles[i]!.points[0]!, cut.tiles[i]!.points[1]!)];
      // One side of a tile is longer than the side across from it, as it is further out.
      expect((a - b) / size / (2 * inward)).toBeGreaterThan(0.7);
      expect((a - b) / size / (2 * inward)).toBeLessThan(1.3);
    });
  });

  it('reaches over its neighbours by half a pixel with no gap, or less where a tile has no room for it', () => {
    const inward = -0.5 / 12;
    const [whole, over] = [lay({}, 1), lay({ inward }, 1)];
    whole.tiles.forEach(({ points, size }, i) => {
      const reach = -distanceToEdge(points, over.tiles[i]!.points[0]!);
      const wanted = Math.min(-inward, size / 4) * Math.SQRT2;
      expect(-reach / wanted).toBeGreaterThan(0.75);
      expect(-reach / wanted).toBeLessThan(1.35);
    });
  });
});

const data = Array.from({ length: 90 * 60 }, (_, i) => [
  ((i % 90) * 255) / 89,
  (Math.floor(i / 90) * 255) / 59,
  90,
  255,
]);
const image = { width: 90, height: 60, data: data.flat() };
const mosaic = (some: Partial<Settings> = {}) =>
  layMosaic(image, settle({ shape: 'spiral', across: 30, variance: 0, ...some }));

describe('a spiral mosaic', () => {
  const dotOf = (scene: ReturnType<typeof mosaic>) =>
    scene.tiles.filter(({ stamp }) => stamp === scene.stamps.length - 1);

  it('takes the colour of where each tile lies', () => {
    const { tiles, width, height } = mosaic();
    expect(tiles.length).toBeGreaterThan(500);
    for (const { x, y, r, g } of tiles) {
      if (x < 40 || y < 40 || x > width - 40 || y > height - 40) continue;
      expect(Math.abs(r - (x / width) * 255)).toBeLessThan(6);
      expect(Math.abs(g - (y / height) * 255)).toBeLessThan(8);
    }
  });

  it('keeps the dot where it is, as large as it is, and over the rest, whatever is done to the tiles', () => {
    const [plain] = dotOf(mosaic());
    for (const some of [
      { scaling: 'strong' },
      { scaling: 'random', shrink: 50 },
      { scatter: 100, twist: 180 },
      { flow: 'swirl', scaling: 'soft' },
    ] as Partial<Settings>[]) {
      const scene = mosaic(some);
      const dots = dotOf(scene);
      expect(dots).toHaveLength(1);
      expect(dots[0]).toMatchObject({ x: plain!.x, y: plain!.y, scale: plain!.scale });
      const near = scene.tiles.filter(({ x, y }) => Math.hypot(x - plain!.x, y - plain!.y) < 30);
      expect(near.at(-1)).toBe(dots[0]);
    }
  });

  it('puts the most scaled on top, and not the largest', () => {
    const plain = mosaic();
    const { tiles, width, height } = mosaic({ scaling: 'soft' });
    const bright = ({ r, g, b }: { r: number; g: number; b: number }) => 0.2126 * r + 0.7152 * g + 0.0722 * b;
    const inside = tiles
      .slice(0, -1)
      .filter(({ x, y }) => x > 40 && y > 40 && x < width - 40 && y < height - 40)
      .map(bright);
    for (let i = 1; i < inside.length; i++) expect(inside[i]!).toBeGreaterThan(inside[i - 1]! - 2);
    expect(plain.tiles.length).toBeGreaterThan(0);
  });

  it('strays by the size of each tile, and lies along a flow', () => {
    const [plain, loose] = [mosaic(), mosaic({ scatter: 50 })];
    const small = (scene: typeof plain) => {
      const { x: cx, y: cy } = dotOf(plain)[0]!;
      return scene.tiles.filter(({ x, y }) => Math.hypot(x - cx, y - cy) < 25).length;
    };
    // Those about the centre are still about the centre.
    expect(small(loose) / small(plain)).toBeGreaterThan(0.85);
    expect(small(loose) / small(plain)).toBeLessThan(1.15);
    const flowing = mosaic({ flow: 'swirl' });
    const { x: cx, y: cy } = dotOf(flowing)[0]!;
    for (const { x, y, turn, stamp } of flowing.tiles) {
      if (stamp === flowing.stamps.length - 1) continue;
      // A swirl goes round the middle, which is where this is wound to, so a level tile has two sides along it.
      const round = (Math.atan2(y - cy, x - cx) * 180) / Math.PI;
      const off = (((turn! - round) % 90) + 90) % 90;
      expect(Math.min(off, 90 - off)).toBeLessThan(0.01);
    }
  });

  it.each(CREATURES)('is of creatures with holes for marks, that swim along a flow: %s', (motif) => {
    const { stamps, tiles } = mosaic({ motif, flow: 'swirl' });
    const kinds = kindsOf(motif);
    for (const stamp of stamps.slice(0, -1)) {
      expect(stamp.kind === 'path' && stamp.d.match(/M/g)!.length).toBeGreaterThan(5);
    }
    // In a flow a tile is turned by it alone, and the head of what is on the stamp is to the right, or left for others.
    const { x: cx, y: cy } = tiles.find(({ stamp }) => stamp === stamps.length - 1)!;
    for (const { x, y, turn, stamp } of tiles) {
      if (stamp === stamps.length - 1) continue;
      // A swirl goes round the middle, clockwise.
      const off = (((turn! - (Math.atan2(y - cy, x - cx) * 180) / Math.PI - 90 + 180) % 360) + 360) % 360;
      expect(Math.abs(off - 180)).toBeLessThan(0.01);
    }
    const heads = stamps.slice(0, kinds).map((stamp) => {
      const eye = flatten(stamp.kind === 'path' ? stamp.d.split(/(?=M)/)[1]! : '');
      return Math.sign(eye[0]![0]);
    });
    expect(heads).toEqual([1, -1].slice(0, kinds));
  });

  it('is written small, with its scale on each tile', () => {
    // What the preview needs to know to draw the smallest well.
    expect(mosaic().finest).toBe(0.1);
    const svg = writeSvg(mosaic());
    expect(svg).toMatch(/rotate\([-\d.]+\) scale\(1\.\d+\)/);
    expect(svg.match(/<path/g)!.length).toBeLessThan(26);
    expect(svg).not.toMatch(/NaN|Infinity|e-\d/);
  });

  it('leaves its settings out of the links of other shapes, and reads what it is given', () => {
    expect(toLink(DEFAULTS)).not.toMatch(/centre|winding|motif/);
    // Links to a spiral were given out before there was a choice.
    expect(toLink({ ...DEFAULTS, shape: 'spiral' })).not.toContain('motif');
    expect(fromLink('shape=spiral').motif).toBe('square');
    expect(fromLink('shape=spiral&motif=dogs').motif).toBe('square');
    const moved = { ...DEFAULTS, shape: 'spiral', centrex: 38, centrey: 0, winding: 77, motif: 'birds' } as const;
    expect(fromLink(toLink(moved))).toEqual(moved);
    expect(fromLink('shape=spiral&centrex=left&centrey=-4&winding=400')).toMatchObject({
      centrex: 50,
      centrey: 0,
      winding: 90,
    });
  });
});
