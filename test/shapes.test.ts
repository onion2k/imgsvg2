import { describe, expect, it } from 'vitest';
import { lineThrough } from '../src/core/hilbert';
import { makeMosaic } from '../src/core/mosaic';
import { seeded } from '../src/core/random';
import { DEFAULTS, fromLink, LIMITS, LONGEST_TEXT, settle, toLink } from '../src/core/settings';
import { SHAPES, type Space } from '../src/core/shapes';
import { stampMarkup } from '../src/core/stamp';
import { lettersOf } from '../src/core/words';
import { area, contains, distanceToEdge, flatten, shifted, type P } from './path';

const PITCH = 1000;
const space = (some: Partial<Space>): Space => ({
  ...DEFAULTS,
  across: 6,
  down: 5,
  inward: 0,
  grown: 1,
  strays: false,
  flowing: false,
  pitch: PITCH,
  picture: { sample: () => ({ r: 128, g: 128, b: 128, a: 1 }), perTile: 1 },
  ...some,
});

function pieces(some: Partial<Space> = {}): { shape: P[]; x: number; y: number }[] {
  const { stamps, placed } = SHAPES.puzzle.layOut(space(some));
  const outlines = stamps.map((stamp) => flatten(/ d="([^"]+)"/.exec(stampMarkup(stamp, ''))![1]!));
  return placed.map(({ x, y, tile }) => ({ shape: shifted(outlines[tile]!, x * PITCH, y * PITCH), x, y }));
}

function spots(count: number, across: number, down: number): P[] {
  const random = seeded(11);
  return Array.from({ length: count }, () => [random() * across * PITCH, random() * down * PITCH]);
}

/** A spot can only be in a piece this near it. */
const near = (all: ReturnType<typeof pieces>, [x, y]: P) =>
  all.filter((piece) => Math.hypot(piece.x * PITCH - x, piece.y * PITCH - y) < 1.4 * PITCH);

const sizes = [LIMITS.tabsize.min, DEFAULTS.tabsize, LIMITS.tabsize.max];

describe('the puzzle', () => {
  it.each(
    sizes.flatMap((tabsize) => [
      { tabsize, down: 5 },
      { tabsize, down: 4.6 },
      { tabsize, down: 0.6 },
    ]),
  )('covers every spot once, with tabs of $tabsize% and $down down', ({ tabsize, down }) => {
    const all = pieces({ tabsize, down });
    for (const spot of spots(1500, 6, down)) {
      const close = near(all, spot);
      if (close.some(({ shape }) => distanceToEdge(shape, spot) < 1)) continue;
      expect(close.filter(({ shape }) => contains(shape, spot)).length, `at ${spot.join()}`).toBe(1);
    }
  });

  it.each(sizes)('leaves the same gap round the tabs as along the straight, with tabs of %d%%', (tabsize) => {
    // The second is wider than a tab's crook is round, and is drawn another way.
    for (const gap of [0.03, (0.84 * tabsize) / 100]) {
      const whole = pieces({ tabsize });
      const pulled = pieces({ tabsize, inward: gap / 2 });
      expect(Math.max(...pulled.map(({ shape }) => shape.length))).toBeGreaterThan(100); // It still has its tabs.
      let checked = 0;
      for (const spot of spots(1500, 6, 5)) {
        const edge = Math.min(...near(whole, spot).map(({ shape }) => distanceToEdge(shape, spot))) / PITCH;
        if (Math.abs(edge - gap / 2) < 0.002) continue;
        const over = near(pulled, spot).filter(({ shape }) => contains(shape, spot)).length;
        if (edge < gap / 2) expect(over, `gap ${gap} at ${spot.join()}`).toBe(0);
        else if (edge > gap) expect(over, `gap ${gap} at ${spot.join()}`).toBe(1);
        checked++;
      }
      expect(checked).toBeGreaterThan(1000);
    }
  });

  it('still has tabs at the default size and gap, with even the smallest', () => {
    const inward = DEFAULTS.gap / 2 / (DEFAULTS.size + DEFAULTS.gap);
    for (const tabsize of sizes) expect(pieces({ tabsize, inward })[7]!.shape.length).toBeGreaterThan(100);
  });

  it('is whole: every piece inside the frame, however the picture divides', () => {
    for (const down of [5, 4.4, 0.3]) {
      const all = pieces({ down });
      expect(all).toHaveLength(6 * Math.max(1, Math.round(down)));
      const points = all.flatMap(({ shape }) => shape);
      expect(Math.min(...points.map(([x]) => x))).toBeCloseTo(0, 1);
      expect(Math.max(...points.map(([x]) => x))).toBeCloseTo(6 * PITCH, 1);
      expect(Math.min(...points.map(([, y]) => y))).toBeCloseTo(0, 1);
      expect(Math.max(...points.map(([, y]) => y))).toBeCloseTo(down * PITCH, 1);
    }
  });

  it('is cut straight, and still apart, once the gap leaves no room for tabs', () => {
    for (const { shape } of pieces({ inward: 1 / 6 })) {
      expect(shape).toHaveLength(5);
      expect(area(shape) / PITCH ** 2).toBeCloseTo(4 / 9, 2);
    }
  });

  it('cuts its tabs from the seed, or alternately when they are regular', () => {
    const cut = (some: Partial<Space>) => JSON.stringify(pieces(some));
    expect(cut({ seed: 1 })).toBe(cut({ seed: 1 }));
    expect(cut({ seed: 1 })).not.toBe(cut({ seed: 2 }));
    expect(cut({ seed: 1, tabs: 'regular' })).toBe(cut({ seed: 2, tabs: 'regular' }));
    // Inside the frame, a regular cut has two pieces, over and over; round it, no more than two a side and one a corner.
    expect(SHAPES.puzzle.layOut(space({ across: 20, down: 20, tabs: 'regular' })).stamps.length).toBe(14);
  });
});

describe('the words', () => {
  const picture = { width: 40, height: 30, data: new Uint8ClampedArray(40 * 30 * 4).fill(255) };
  const svgOf = (text: string) => makeMosaic(picture, settle({ shape: 'words', text, across: 10 })).svg;
  const read = (svg: string) => {
    const letters = [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]!);
    return [...svg.matchAll(/<use href="#t(\d+)" transform="translate\((\S+) (\S+)\)/g)].map((m) => ({
      letter: letters[Number(m[1])]!,
      x: Number(m[2]),
      y: Number(m[3]),
    }));
  };

  it('read left to right, and carry on from one row to the next', () => {
    const set = read(svgOf('hello world'));
    expect(set).toHaveLength(11 * 7);
    expect(set.map((t) => t.letter).join('')).toBe('HELLOWORLD'.repeat(8).slice(0, 77));
    const rows = [...new Set(set.map((t) => t.y))];
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    expect(set.slice(0, 11).every((t, i, row) => t.y === row[0]!.y && (i === 0 || t.x > row[i - 1]!.x))).toBe(true);
  });

  it('are whole letters, with none past the edge', () => {
    const made = makeMosaic(picture, settle({ shape: 'words', across: 10, gap: 0 }));
    const xs = read(made.svg).map((t) => t.x);
    expect(Math.min(...xs)).toBeCloseTo(made.width - Math.max(...xs), 1);
    expect(Math.min(...xs)).toBeCloseTo(made.width / 22, 1);
  });

  it('cannot put markup in the file', () => {
    const svg = svgOf(`<a b="c">&'`);
    expect(svg).not.toMatch(/<a|<b/i);
    for (const safe of ['&lt;', '&gt;', '&amp;', '&quot;', '&#39;']) expect(svg).toContain(`>${safe}</text>`);
  });

  it('keep accents and joined characters whole, and drop what cannot be seen or written', () => {
    expect(lettersOf('é e\u0301 ñ 日 👩‍🚀 ß')).toEqual(['É', 'E\u0301', 'Ñ', '日', '👩‍🚀', 'S', 'S']);
    expect(lettersOf('a\u0000\ud800\u200d\ufffe\t b')).toEqual(['A', 'B']);
    for (const nothing of ['', '   ', '\u200d']) expect(lettersOf(nothing).join('')).toBe('IMGSVG');
  });
});

describe('the Hilbert line', () => {
  const strands = (some: Partial<Space>) => {
    const { stamps, placed } = SHAPES.hilbert.layOut(space(some));
    const outlines = stamps.map((stamp) => flatten(/ d="([^"]+)"/.exec(stampMarkup(stamp, ''))![1]!));
    return placed.map(({ x, y, tile }) => ({ shape: shifted(outlines[tile]!, x * PITCH, y * PITCH), x, y }));
  };

  it('visits every cell once, a step at a time, in any even grid', () => {
    for (let columns = 2; columns <= 40; columns += 2) {
      for (let rows = 2; rows <= 40; rows += 2) {
        const cells = lineThrough(columns, rows);
        const size = `${columns} by ${rows}`;
        expect(new Set(cells.map(({ column, row }) => row * columns + column)).size, size).toBe(columns * rows);
        expect(cells, size).toHaveLength(columns * rows);
        expect(cells.every((c) => c.column >= 0 && c.column < columns && c.row >= 0 && c.row < rows)).toBe(true);
        const steps = cells.slice(1).map((c, i) => Math.hypot(c.column - cells[i]!.column, c.row - cells[i]!.row));
        expect(new Set(steps), size).toEqual(new Set([1]));
      }
    }
  });

  it.each([
    { corners: 'round', thickness: 90, down: 5 },
    { corners: 'square', thickness: 90, down: 5 },
    { corners: 'round', thickness: 20, down: 4.4 },
    { corners: 'square', thickness: 20, down: 7.5 },
  ] as const)('is joined all the way, and nowhere else: $corners, $thickness%, $down down', (options) => {
    const all = strands(options);
    const inked = (spot: P) => all.some(({ shape }) => contains(shape, spot));
    all.forEach((a, i) =>
      all.slice(i + 1).forEach((b, j) => {
        const beside =
          Math.hypot(a.x - b.x, a.y - b.y) < 1.4 && (Math.abs(a.x - b.x) < 0.01 || Math.abs(a.y - b.y) < 0.01);
        if (beside) expect(inked([((a.x + b.x) / 2) * PITCH, ((a.y + b.y) / 2) * PITCH])).toBe(j === 0);
      }),
    );
  });

  it('is as thick as it is told, less the gap', () => {
    const inkOf = (some: Partial<Space>) =>
      strands({ corners: 'square', ...some }).reduce((sum, s) => sum + area(s.shape), 0);
    const cells = 6 * 6;
    const down = 6;
    // A line as long as it has cells, one square end to the other.
    expect(inkOf({ down, thickness: 50 }) / PITCH ** 2 / (cells * 0.5)).toBeCloseTo(1, 1);
    expect(inkOf({ down, thickness: 50, inward: 0.1 }) / PITCH ** 2 / (cells * 0.4)).toBeCloseTo(1, 1);
  });

  it('gets thicker and thinner with the picture, and is never scaled apart', () => {
    const grey = {
      width: 40,
      height: 40,
      data: new Uint8ClampedArray(6400).map((_, i) => (i % 4 === 3 ? 255 : (i >> 4) % 255)),
    };
    const { svg } = makeMosaic(grey, settle({ shape: 'hilbert', scaling: 'soft', across: 20 }));
    expect(svg).not.toMatch(/ scale\(/);
    const stamps = [...svg.matchAll(/id="t(\d+)"/g)].map((m) => m[1]);
    const used = new Set([...svg.matchAll(/href="#t(\d+)"/g)].map((m) => m[1]));
    expect(used.size).toBeGreaterThan(20);
    for (const id of used) expect(stamps).toContain(id);
  });
});

describe('the paint', () => {
  const strokes = (some: Partial<Space> = {}) => SHAPES.paint.layOut(space(some)).placed;
  const between = (turn: number) => ((turn % 180) + 180) % 180;

  it('has a stroke in every cell, and a row more all round', () => {
    const cells = new Set(strokes().map(({ x, y }) => `${Math.floor(x)},${Math.floor(y)}`));
    expect(cells.size).toBe(8 * 7);
    expect(cells).toContain('-1,-1');
    expect(cells).toContain('6,5');
  });

  it('lies round the middle, on a slant, or every way', () => {
    for (const { x, y, turn } of strokes({ across: 20, down: 20 })) {
      const [dx, dy] = [x - 10, y - 10];
      const along = Math.cos((turn! * Math.PI) / 180) * dx + Math.sin((turn! * Math.PI) / 180) * dy;
      // Square to the line from the middle, give or take ten degrees.
      expect(Math.abs(along)).toBeLessThanOrEqual(Math.hypot(dx, dy) * Math.sin((10.1 * Math.PI) / 180));
    }
    for (const { turn } of strokes({ direction: 'slant' })) {
      expect(turn).toBeGreaterThanOrEqual(-55);
      expect(turn).toBeLessThanOrEqual(-25);
    }
    const everyWay = strokes({ direction: 'random', across: 20, down: 20 }).map(({ turn }) => between(turn!));
    for (let from = 0; from < 180; from += 30) {
      expect(everyWay.filter((turn) => turn >= from && turn < from + 30).length).toBeGreaterThan(40);
    }
  });

  it('is laid in a mixed order, the same for the same seed', () => {
    expect(strokes({ seed: 5 })).toEqual(strokes({ seed: 5 }));
    expect(strokes({ seed: 5 })).not.toEqual(strokes({ seed: 6 }));
    const rows = strokes({ across: 20, down: 20 }).map(({ y }) => y);
    // Row after row, each stroke would be less than a tile from the last; mixed, it is a third of the picture on average.
    const jumps = rows.slice(1).map((y, i) => Math.abs(y - rows[i]!));
    expect(jumps.reduce((sum, jump) => sum + jump, 0) / jumps.length).toBeGreaterThan(5);
  });
});

describe('a shape’s own options in a link', () => {
  it('come back as they went, whatever is in the text', () => {
    const chosen = settle({
      shape: 'words',
      text: 'a&b=c #1 +2% é日',
      font: 'typewriter',
      tabs: 'regular',
      tabsize: 9,
    });
    expect(fromLink(`#${toLink(chosen)}`)).toEqual(chosen);
    expect(fromLink(`#${toLink({ ...chosen, text: '' })}`).text).toBe('');
  });

  it('are only written where they matter', () => {
    expect(toLink(DEFAULTS)).not.toMatch(/tabs|text|font|corners|thickness|direction|stroke/);
    expect(toLink({ ...DEFAULTS, shape: 'puzzle' })).toMatch(/tabs=random&tabsize=12/);
    expect(toLink({ ...DEFAULTS, tabsize: 9 })).toMatch(/tabsize=9/);
  });

  it('are held to their limits', () => {
    const wild = settle({ text: '日'.repeat(999), tabs: 'none', tabsize: 99, font: 'toString' });
    expect([...wild.text]).toHaveLength(LONGEST_TEXT);
    expect(wild).toMatchObject({ tabs: 'random', tabsize: 14, font: 'mono-bold' });
    expect(settle({ text: 7 }).text).toBe('IMGSVG');
  });
});
