/**
 * The scene a mosaic is laid out as, and the SVG written from it. A renderer draws from the scene alone, so anything it
 * gets wrong that the file gets right would only be seen on screen.
 */
import { describe, expect, it } from 'vitest';
import { greyPicture, type Pixels } from '../src/core/image';
import { layMosaic, makeMosaic, measureMosaic, writeSvg, type Scene } from '../src/core/mosaic';
import { boundsOf, point, toPath, type Box, type Outline } from '../src/core/outline';
import { DEFAULTS, settle, type Settings } from '../src/core/settings';
import { SHAPE_IDS, SHAPES, type Space } from '../src/core/shapes';
import { stampMarkup, type Stamp } from '../src/core/stamp';
import { flatten, type P } from './path';

const PITCH = 100;
const space = (some: Partial<Space>): Space => ({
  ...DEFAULTS,
  across: 8,
  down: 6,
  inward: 0,
  grown: 1.75,
  strays: false,
  flowing: false,
  pitch: PITCH,
  picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
  ...some,
});

const settings = (some: Partial<Settings>): Settings => settle({ ...DEFAULTS, variance: 0, ...some });

/** The brush stroke is written in relative curves, which path.ts does not read, so it is sampled here. */
function flattenRelative(d: string): P[] {
  const points: P[] = [];
  let at: P = [0, 0];
  for (const [, command, rest] of d.matchAll(/([McCz])([^McCz]*)/g)) {
    const n = (rest!.match(/-?(?:\d+\.\d+|\.\d+|\d+)/g) ?? []).map(Number);
    if (command === 'M') points.push((at = [n[0]!, n[1]!]));
    if (command !== 'c' && command !== 'C') continue;
    for (let k = 0; k < n.length; k += 6) {
      const from = at;
      const to = (i: number): P =>
        command === 'c' ? [from[0] + n[k + i]!, from[1] + n[k + i + 1]!] : [n[k + i]!, n[k + i + 1]!];
      const [c1, c2, end] = [to(0), to(2), to(4)];
      for (let step = 1; step <= 100; step++) {
        const t = step / 100;
        const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3] as const;
        const mix = (i: 0 | 1) => w[0] * from[i] + w[1] * c1[i] + w[2] * c2[i] + w[3] * end[i];
        points.push([mix(0), mix(1)]);
      }
      at = end;
    }
  }
  return points;
}

/** How far the box lies outside the points on each side: nought is tight, below nought leaves a point out. */
function slack(box: Box, points: readonly P[]): number[] {
  const xs = points.map(([x]) => x);
  const ys = points.map(([, y]) => y);
  return [
    Math.min(...xs) - box.x,
    box.x + box.width - Math.max(...xs),
    Math.min(...ys) - box.y,
    box.y + box.height - Math.max(...ys),
  ];
}

describe('the bounds of an outline', () => {
  const arc = (to: [number, number], radius: number, clockwise: boolean): Outline => ({
    start: point(-1, 0),
    segments: [{ kind: 'arc', to: point(...to), radius, clockwise }],
  });

  it('takes in how far an arc bulges, to the side it bulges', () => {
    // Half a circle, over the top or under the bottom: the two ends alone have no height at all.
    expect(boundsOf(arc([1, 0], 1, true), 10)).toEqual({ x: -10, y: -10, width: 20, height: 10 });
    expect(boundsOf(arc([1, 0], 1, false), 10)).toEqual({ x: -10, y: 0, width: 20, height: 10 });
  });

  it('does not take in the rest of the circle', () => {
    const box = boundsOf(arc([0, -1], 1, true), 1);
    expect(box.x).toBeCloseTo(-1);
    expect(box.y).toBeCloseTo(-1);
    expect(box.width).toBeCloseTo(1);
    expect(box.height).toBeCloseTo(1);
  });

  it('takes a curve by its handles', () => {
    const curve: Outline = {
      start: point(0, 0),
      segments: [{ kind: 'curve', to: point(1, 0), c1: point(0, 2), c2: point(3, -1) }],
    };
    expect(boundsOf(curve, 2)).toEqual({ x: 0, y: -2, width: 6, height: 6 });
    expect(toPath(curve, 2)).toBe('M0 0C0 4 6 -2 2 0Z');
  });

  const options: Partial<Space>[] = [
    {},
    { inward: 0.05 },
    { inward: -0.005 },
    { inward: 0.2, tabs: 'regular', tabsize: 14, corners: 'square', thickness: 20 },
    { tabsize: 8, down: 4.4, direction: 'slant', stroke: 4 },
  ];
  it.each(SHAPE_IDS.filter((id) => id !== 'words'))('holds every point of every stamp, and no more: %s', (id) => {
    for (const some of options) {
      const layout = SHAPES[id].layOut(space(some));
      if (layout.resized) layout.placed.forEach(({ tile }, i) => layout.resized!(tile, 0.2 + (i % 8) / 4));
      for (const stamp of layout.stamps) {
        if (stamp.kind !== 'path') throw new Error('Only words are text.');
        const { d, place, box } = stamp;
        const points = place
          ? flattenRelative(d).map(([x, y]): P => [x * place.scale + place.x, y * place.scale + place.y])
          : flatten(d, 720);
        expect(points.length).toBeGreaterThanOrEqual(3);
        const found = slack(box, points);
        // A written number is rounded to a thousandth of a pixel.
        expect(Math.min(...found), `${id} ${d.slice(0, 80)}`).toBeGreaterThan(-0.05);
        // Curves are taken by their handles, which lie outside them. The stroke's box was measured, to a tenth.
        const loose = place ? box.width * 0.01 : d.includes('C') ? Infinity : 0.05;
        expect(Math.max(...found), `${id} ${d.slice(0, 80)}`).toBeLessThan(loose);
      }
    }
  });
});

describe('a stamp', () => {
  it('is written as a path', () => {
    const stamp: Stamp = { kind: 'path', d: 'M0 0L1 0L1 1Z', box: { x: 0, y: 0, width: 1, height: 1 } };
    expect(stampMarkup(stamp, 'id="t0"')).toBe('<path id="t0" d="M0 0L1 0L1 1Z"/>');
  });

  it('is written placed and part clear, its numbers rounded only now', () => {
    const stamp: Stamp = {
      kind: 'path',
      d: 'M0 0Z',
      box: { x: 0, y: 0, width: 1, height: 1 },
      place: { x: -1.23456, y: 2, scale: 0.1234567 },
      opacity: 0.8,
    };
    expect(stampMarkup(stamp, 'id="t0"')).toBe(
      '<g id="t0"><path opacity="0.8" transform="translate(-1.235 2) scale(0.12346)" d="M0 0Z"/></g>',
    );
  });

  it('is written as a letter, which cannot be markup', () => {
    const stamp: Stamp = { kind: 'text', letter: '<', family: 'Menlo', weight: 700, size: 10.00049, y: 3.65018 };
    expect(stampMarkup(stamp, 'id="t2"')).toBe(
      '<text id="t2" font-family="Menlo" font-weight="700" font-size="10" text-anchor="middle" y="3.65">&lt;</text>',
    );
  });

  it('has its numbers unrounded in the data', () => {
    const [stroke] = SHAPES.paint.layOut(space({ pitch: 7, stroke: 3 })).stamps;
    expect(stroke).toMatchObject({ kind: 'path', opacity: 0.8, place: { scale: 21 / 282 } });
    const [letter] = SHAPES.words.layOut(space({ pitch: 7 })).stamps;
    expect(letter).toMatchObject({ kind: 'text', weight: 700, letter: 'I' });
    if (letter?.kind !== 'text') throw new Error('A letter is text.');
    expect(letter.y).toBe((letter.size * 0.73) / 2);
    expect(letter).not.toHaveProperty('box');
  });
});

describe('a scene', () => {
  const picture: Pixels = greyPicture(60, 40);

  it('is measured without reading the picture', () => {
    for (const some of [{ across: 20, size: 10, gap: 2 }, { across: 200 }]) {
      const chosen = settings(some);
      const made = makeMosaic(picture, chosen);
      expect(measureMosaic({ width: 60, height: 40 }, chosen)).toEqual({
        width: made.width,
        height: made.height,
        across: made.across,
      });
    }
    expect(measureMosaic({ width: 2, height: 2000 }, settings({ across: 200 })).across).toBe(7);
  });

  it('says where each tile goes, in pixels, and what colour it is, as whole numbers in range', () => {
    const white = { width: 20, height: 20, data: new Uint8ClampedArray(1600).fill(255) };
    const scene = layMosaic(white, settings({ shape: 'square', across: 4, size: 10, gap: 2, variance: 128 }));
    expect(scene).toMatchObject({ width: 48, height: 48, across: 4, background: '#000000' });
    expect(scene.tiles).toHaveLength(16);
    expect(scene.tiles[5]).toMatchObject({ x: 18, y: 18, turn: undefined, scale: 1, stamp: 0, a: 1 });
    for (const { r, g, b } of scene.tiles) {
      expect([r, g, b].every((c) => Number.isInteger(c) && c >= 0 && c <= 255)).toBe(true);
    }
    expect(new Set(scene.tiles.map((t) => t.r)).size).toBeGreaterThan(3);
  });

  it('keeps how clear a tile is', () => {
    const faint = { width: 1, height: 1, data: [200, 100, 50, 51] };
    const [tile] = layMosaic(faint, settings({ background: 'none' })).tiles;
    expect(tile).toMatchObject({ r: 200, g: 100, b: 50, a: 0.2 });
  });

  it('turns the strokes of paint', () => {
    const { tiles } = layMosaic(picture, settings({ shape: 'paint', direction: 'slant' }));
    expect(tiles.length).toBeGreaterThan(500);
    expect(tiles.every((t) => t.turn! >= -55 && t.turn! <= -25)).toBe(true);
  });

  it('is in drawing order, the biggest last', () => {
    const scales = layMosaic(picture, settings({ scaling: 'random' })).tiles.map((t) => t.scale);
    expect(scales).toEqual([...scales].sort((a, b) => a - b));
    expect(scales.at(-1)).toBeGreaterThan(1.5);
  });

  it('has no scale left over where the line was made thicker instead, and every stamp it names', () => {
    const scene = layMosaic(picture, settings({ shape: 'hilbert', scaling: 'soft', across: 20 }));
    expect(scene.tiles.every((t) => t.scale === 1)).toBe(true);
    expect(new Set(scene.tiles.map((t) => t.stamp)).size).toBeGreaterThan(20);
    expect(Math.max(...scene.tiles.map((t) => t.stamp))).toBeLessThan(scene.stamps.length);
  });

  it('is written as the file, from what it holds and nothing else', () => {
    const tile = { x: 1.23456, y: 2, turn: undefined, scale: 1, stamp: 0, r: 0, g: 10, b: 255, a: 1, shade: 0 };
    const scene: Scene = {
      finest: 1,
      width: 10.00001,
      height: 5,
      across: 1,
      background: null,
      suited: false,
      spare: [],
      stamps: [{ kind: 'path', d: 'M0 0Z', box: { x: 0, y: 0, width: 0, height: 0 } }],
      tiles: [tile, { ...tile, turn: 0, scale: 0.5, a: 0.25 }, { ...tile, turn: 12.34, a: 0.996 }],
    };
    expect(writeSvg(scene)).toBe(
      [
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 5" width="10" height="5">',
        '<defs><path id="t0" d="M0 0Z"/></defs>',
        '<use href="#t0" transform="translate(1.235 2)" fill="#000aff"/>',
        '<use href="#t0" transform="translate(1.235 2) rotate(0) scale(0.5)" fill="#000aff" fill-opacity="0.25"/>',
        '<use href="#t0" transform="translate(1.235 2) rotate(12.3)" fill="#000aff"/>',
        '</svg>',
      ].join('\n'),
    );
    expect(writeSvg({ ...scene, background: '#ffffff', tiles: [] })).toContain(
      '<rect width="10" height="5" fill="#ffffff"/>',
    );
  });
});
