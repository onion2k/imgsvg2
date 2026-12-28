/** The creatures laid flat, as a shape of their own. That each fits its neighbours is held in creatures.test.ts. */
import { describe, expect, it } from 'vitest';
import { CREATURES, motifOf, type CreatureName } from '../src/core/creatures';
import { layMosaic } from '../src/core/mosaic';
import { toPath } from '../src/core/outline';
import { seeded } from '../src/core/random';
import { DEFAULTS, fromLink, settle, toLink, type Settings } from '../src/core/settings';
import { SHAPES, type Space } from '../src/core/shapes';
import { contains, distanceToEdge, flatten, shifted, type P } from './path';

const SCALE = 1000;
const NAMES = Object.keys(CREATURES) as CreatureName[];
/** Those that go half one way and half the other. */
const PAIRED: CreatureName[] = NAMES.filter((name) => name !== 'fish' && name !== 'beetles');

/** The outline and then each of its marks, in tiles. */
const ringsOf = (path: string, steps = 6): P[][] =>
  path.split(/(?=M)/).map((ring) => flatten(ring, steps).map(([x, y]): P => [x / SCALE, y / SCALE]));

function lay(creature: CreatureName, some: Partial<Space> = {}) {
  const { stamps, placed } = SHAPES.creatures.layOut({
    ...DEFAULTS,
    creature,
    across: 12,
    down: 8,
    inward: 0,
    grown: 1,
    strays: false,
    flowing: false,
    pitch: SCALE,
    picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
    ...some,
  });
  const shapes = stamps.map((stamp) => {
    if (stamp.kind !== 'path') throw new Error('Not a path.');
    return ringsOf(stamp.d);
  });
  return { shapes, placed };
}

const grey = (width: number, height: number) => ({
  width,
  height,
  data: new Uint8ClampedArray(width * height * 4).fill(255),
});
const count = (some: Partial<Settings>, width = 300, height = 200) =>
  layMosaic(grey(width, height), settle(some)).tiles.length;

describe('creatures laid flat', () => {
  it('are the seven the spiral has, fish first', () => {
    expect(NAMES).toEqual(['fish', 'birds', 'turtles', 'mantas', 'lizards', 'beetles', 'cats']);
    expect(DEFAULTS.creature).toBe('fish');
  });

  it.each(NAMES)('cover the picture exactly once, to every edge and corner: %s', (name) => {
    const random = seeded(5);
    // The second is no whole number of tiles either way, and the last is all edge.
    for (const [across, down] of [
      [12, 8],
      [7.3, 11.9],
      [2, 1.4],
    ] as const) {
      const { shapes, placed } = lay(name, { across, down });
      const tiles = placed.map(({ x, y, tile }) => shifted(shapes[tile]![0]!, x, y));
      // Anywhere, and then along each edge.
      const spots = Array.from({ length: 500 }, (_, i): P => {
        const [x, y] = [random() * across, random() * down];
        const near = random() * 0.05;
        const edges: P[] = [
          [x, near],
          [x, down - near],
          [near, y],
          [across - near, y],
        ];
        return i % 2 ? [x, y] : edges[(i / 2) % 4]!;
      });
      spots.push([0.01, 0.01], [across - 0.01, 0.01], [0.01, down - 0.01], [across - 0.01, down - 0.01]);
      let once = 0;
      for (const spot of spots) {
        if (tiles.filter((tile) => contains(tile, spot)).length === 1) once++;
        else expect(Math.min(...tiles.map((tile) => distanceToEdge(tile, spot))), spot.join()).toBeLessThan(2e-3);
      }
      expect(once).toBeGreaterThan(490);
    }
  });

  it.each(NAMES)('are the outlines the spiral winds, fish level and the rest upright: %s', (name) => {
    for (const inward of [-0.04, 0, 0.04, 0.15]) {
      const { shapes } = lay(name, { inward });
      const motif = motifOf(name);
      expect(shapes).toHaveLength(motif.at.length);
      shapes.forEach((rings, kind) => {
        const flat = ringsOf(toPath(motif.outline(kind, inward), SCALE));
        expect(rings).toHaveLength(flat.length);
        rings.forEach((ring, i) =>
          ring.forEach(([x, y], k) => {
            const [wasX, wasY] = flat[i]![k]!;
            const [wantX, wantY] = name === 'fish' ? [wasX, wasY] : [wasY, -wasX];
            expect(Math.hypot(x - wantX, y - wantY)).toBeLessThan(2e-3);
          }),
        );
      });
      // The first mark is an eye, which is at the head: to the right for a fish, and up for the rest.
      const eyeOf = (kind: number) => shapes[kind]![1]![0]!;
      if (name === 'fish') expect(eyeOf(0)[0]).toBeGreaterThan(0.1);
      else expect(eyeOf(0)[1]).toBeLessThan(-0.1);
      if (PAIRED.includes(name)) expect(eyeOf(1)[1]).toBeGreaterThan(0.1);
    }
  });

  it.each(NAMES)('come to about as many tiles as Square: %s', (creature) => {
    const over = (across: number) =>
      count({ shape: 'creatures', creature, across }) / count({ shape: 'square', across }) - 1;
    expect(over(24)).toBeLessThan(0.17);
    expect(over(48)).toBeLessThan(0.09);
    expect(over(48)).toBeGreaterThan(0);
  });

  it.each(NAMES)('have as many of each way up: %s', (creature) => {
    const { placed } = lay(creature, { across: 48, down: 32 });
    const other = placed.filter(({ tile }) => tile === 1).length / placed.length;
    if (PAIRED.includes(creature)) expect(Math.abs(other - 0.5)).toBeLessThan(0.02);
    else expect(other).toBe(0);
  });

  it.each(NAMES)('lie level in a flow, for the flow alone to turn: %s', (creature) => {
    for (const inward of [0, 0.04]) {
      const { shapes } = lay(creature, { flowing: true, inward });
      // Head to the right, and as its own outline is.
      expect(shapes[0]![1]![0]![0]).toBeGreaterThan(0.1);
      const drawn = ringsOf(toPath(motifOf(creature).outline(0, inward), SCALE));
      expect(shapes[0]![0]).toHaveLength(drawn[0]!.length);
      shapes[0]![0]!.forEach(([x, y], i) => {
        expect(x).toBeCloseTo(drawn[0]![i]![0], 6);
        expect(y).toBeCloseTo(drawn[0]![i]![1], 6);
      });
    }
    // They are where they would be without one.
    expect(lay(creature, { flowing: true }).placed).toEqual(lay(creature).placed);
  });

  it.each(NAMES)('have enough outside the edges to stray in, after those that show: %s', (creature) => {
    const plain = lay(creature).placed;
    const loose = lay(creature, { strays: true }).placed;
    expect(loose.slice(0, plain.length)).toEqual(plain);
    // All there are within a tile of the picture: as many as there is room for.
    const near = loose.filter(({ x, y }) => x > -1 && x < 13 && y > -1 && y < 9).length;
    expect(Math.abs(near / (14 * 10) - 1)).toBeLessThan(0.06);
  });

  it.each(NAMES)('show every one that reaches in once it is scaled up: %s', (creature) => {
    const [across, down, grown] = [6, 4, 1.8];
    const { shapes, placed } = lay(creature, { across, down, grown });
    const key = (x: number, y: number) => `${Math.round(x * 1e4) + 0} ${Math.round(y * 1e4) + 0}`;
    const laid = new Set(placed.map(({ x, y }) => key(x, y)));
    // Every one there is for a long way round, by going on from one that is there.
    const { steps } = motifOf(creature);
    const turn = ({ x, y }: { x: number; y: number }): P => (creature === 'fish' ? [x, y] : [y, -x]);
    const [a, b] = [turn(steps[0]), turn(steps[1])];
    let reaching = 0;
    shapes.forEach((rings, kind) => {
      const from = placed.find(({ tile }) => tile === kind)!;
      for (let i = -14; i <= 14; i++) {
        for (let j = -14; j <= 14; j++) {
          const [x, y] = [from.x + i * a[0] + j * b[0], from.y + i * a[1] + j * b[1]];
          const seen = rings[0]!.some(([px, py]) => {
            const [atX, atY] = [x + px * grown, y + py * grown];
            return atX > 0.01 && atX < across - 0.01 && atY > 0.01 && atY < down - 0.01;
          });
          if (!seen) continue;
          reaching++;
          expect(laid.has(key(x, y)), key(x, y)).toBe(true);
        }
      }
    });
    expect(reaching).toBeGreaterThan(30);
  });

  it('manage a picture of one pixel, and long ones either way up', () => {
    for (const creature of NAMES) {
      const some = { shape: 'creatures', creature, across: 2 } as const;
      expect(count(some, 1, 1)).toBeGreaterThan(3);
      expect(count(some, 10, 2000)).toBeGreaterThan(700);
      expect(count({ ...some, across: 200 }, 2000, 10)).toBeGreaterThan(200);
    }
  });

  it('are kept in a link, and left out of the links of other shapes', () => {
    const cats = settle({ shape: 'creatures', creature: 'cats' });
    expect(toLink(cats)).toContain('shape=creatures');
    expect(toLink(cats)).toContain('creature=cats');
    expect(fromLink(toLink(cats))).toEqual(cats);
    expect(fromLink('shape=creatures&creature=dogs').creature).toBe('fish');
    // The square is the spiral's alone.
    expect(fromLink('shape=creatures&creature=square').creature).toBe('fish');
    for (const shape of ['hex', 'spiral'] as const) expect(toLink(settle({ shape }))).not.toContain('creature');
    // Chosen, it is kept while another shape is shown, as any setting is.
    expect(fromLink(toLink({ ...cats, shape: 'spiral' }))).toEqual({ ...cats, shape: 'spiral' });
  });
});
