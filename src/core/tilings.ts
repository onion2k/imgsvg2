/**
 * Every pattern that repeats, as exact geometry. A pattern is a patch of tiles repeated along two steps, and nothing else about it
 * is known anywhere else: no spacing factors, no per-shape image stretching.
 *
 * Every tile has an area of 1. That is what makes the patterns interchangeable: the same count across gives the same
 * number of tiles, and so the same detail, whichever is chosen. test/tilings.test.ts holds each one to covering the
 * plane exactly once.
 */
import { centroid, inset, point, polygon, signedArea, type Outline, type Point } from './outline';

export interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

export interface Tile {
  /** Where the tile's centre sits in the patch. It is coloured, scaled and turned about this point. */
  readonly at: Point;
  /** The smallest box round the tile, about its centre: how it is known whether a tile shows at all. */
  readonly box: Box;
  /** The outline about the centre, pulled in by `gap` on every side, or pushed out a little if it is below nought. */
  readonly outline: (gap: number) => Outline;
  /** For a tile of straight sides: every place about its centre where a side of it, or of a neighbour, ends. */
  readonly corners?: readonly Point[];
}

export interface Tiling {
  readonly name: string;
  readonly description: string;
  /** False for a shape that sits in a square grid and leaves some background showing between its tiles. */
  readonly tessellates: boolean;
  readonly steps: readonly [Point, Point];
  readonly tiles: readonly Tile[];
  /** Whether its sides can be bent, as soft.ts does. Each tile must then have its corners. */
  readonly softens?: true;
}

const SQRT3 = Math.sqrt(3);

/**
 * A tile from its corners, given wherever they fall in the patch. `ends` are those and any corner of a neighbour that
 * lies along a side, in order.
 */
function polygonTile(corners: readonly Point[], ends = corners): Tile {
  const at = centroid(corners);
  const aboutCentre = (p: Point) => point(p.x - at.x, p.y - at.y);
  const about = corners.map(aboutCentre);
  return {
    at,
    box: {
      left: Math.min(...about.map((p) => p.x)),
      right: Math.max(...about.map((p) => p.x)),
      top: Math.min(...about.map((p) => p.y)),
      bottom: Math.max(...about.map((p) => p.y)),
    },
    outline: (gap) => polygon(inset(about, gap)),
    corners: ends.map(aboutCentre),
  };
}

function rectangle(width: number, height: number): Tile {
  return polygonTile([point(0, 0), point(width, 0), point(width, height), point(0, height)]);
}

const square: Tiling = {
  name: 'Square',
  description: 'A plain grid of squares.',
  tessellates: true,
  steps: [point(1, 0), point(0, 1)],
  tiles: [rectangle(1, 1)],
  softens: true,
};

function bricksTiling(): Tiling {
  const width = Math.SQRT2;
  const height = 1 / Math.SQRT2;
  return {
    name: 'Bricks',
    description: 'Two-to-one bricks, each row offset by half a brick.',
    tessellates: true,
    steps: [point(width, 0), point(width / 2, height)],
    tiles: [
      polygonTile(
        [point(0, 0), point(width, 0), point(width, height), point(0, height)],
        // The bricks above and below end half way along.
        [
          point(0, 0),
          point(width / 2, 0),
          point(width, 0),
          point(width, height),
          point(width / 2, height),
          point(0, height),
        ],
      ),
    ],
    softens: true,
  };
}

function hexTiling(): Tiling {
  const side = Math.sqrt(2 / (3 * SQRT3));
  const corners = [30, 90, 150, 210, 270, 330].map((degrees) => polar(side, degrees));
  return {
    name: 'Hexagon',
    description: 'A honeycomb.',
    tessellates: true,
    steps: [point(SQRT3 * side, 0), point((SQRT3 / 2) * side, 1.5 * side)],
    tiles: [polygonTile(corners)],
  };
}

function triangleTiling(): Tiling {
  const side = 2 / Math.sqrt(SQRT3);
  const height = (SQRT3 / 2) * side;
  return {
    name: 'Triangle',
    description: 'Equilateral triangles, alternately pointing up and down.',
    tessellates: true,
    steps: [point(side, 0), point(side / 2, height)],
    tiles: [
      polygonTile([point(0, 0), point(side, 0), point(side / 2, height)]),
      polygonTile([point(side, 0), point(side * 1.5, height), point(side / 2, height)]),
    ],
    softens: true,
  };
}

/** Five small squares in a plus. Each step is a knight's move, which is what locks the arms together. */
function crossTiling(): Tiling {
  const arm = 1 / Math.sqrt(5);
  const corners = [
    [1, 0],
    [2, 0],
    [2, 1],
    [3, 1],
    [3, 2],
    [2, 2],
    [2, 3],
    [1, 3],
    [1, 2],
    [0, 2],
    [0, 1],
    [1, 1],
  ].map(([x, y]) => point(x! * arm, y! * arm));
  return {
    name: 'Cross',
    description: 'Interlocking plus signs.',
    tessellates: true,
    steps: [point(2 * arm, arm), point(-arm, 2 * arm)],
    tiles: [polygonTile(corners)],
  };
}

/**
 * A hexagon whose sides are each a zigzag of three edges. A zigzag that is the same upside down fits its neighbour, so
 * the notch is worked out from the petal: it is the petal's outer corner turned half round about the middle of the side.
 */
function flowerTiling(): Tiling {
  const step = Math.sqrt(2 / SQRT3);
  const radius = step / SQRT3;
  const corners: Point[] = [];
  for (let side = 0; side < 6; side++) {
    const from = polar(radius, side * 60);
    const petal = polar(radius, side * 60 + 20);
    const to = polar(radius, side * 60 + 60);
    corners.push(from, petal, point(from.x + to.x - petal.x, from.y + to.y - petal.y));
  }
  return {
    name: 'Flower',
    description: 'Six-petalled flowers that lock like hexagons.',
    tessellates: true,
    steps: [polar(step, 30), polar(step, 90)],
    tiles: [polygonTile(corners)],
  };
}

/**
 * The Cairo tiling: pentagons with four equal sides and one short one, back to back in pairs. Each pair is a long
 * hexagon, and upright pairs alternate with ones lying down.
 */
function pentagonTiling(): Tiling {
  const side = Math.sqrt(2 / 3);
  const half = ((SQRT3 - 1) / 2) * side;
  const wide = (SQRT3 / 2) * side;
  const tall = (SQRT3 / 2 + 0.5) * side;
  const pentagon = [point(-half, 0), point(half, 0), point(wide, wide), point(0, tall), point(-wide, wide)];
  const across = SQRT3 * side;
  const turned = (quarters: number, x: number) =>
    pentagon.map((p) => {
      let { x: px, y: py } = p;
      for (let i = 0; i < quarters; i++) [px, py] = [-py, px];
      return point(px + x, py);
    });
  return {
    name: 'Pentagon',
    description: 'The Cairo tiling: pentagons in interlocking fours.',
    tessellates: true,
    steps: [point(across, across), point(-across, across)],
    tiles: [turned(0, 0), turned(2, 0), turned(1, across), turned(3, across)].map((corners) => polygonTile(corners)),
    softens: true,
  };
}

/** A half circle on top, with two bites out of the bottom where the fans of the next row sit. */
function fansTiling(): Tiling {
  const radius = Math.SQRT1_2;
  // The centre of the area, which is above the centre of the circle.
  const centre = ((1 - Math.PI / 2) / 2) * radius;
  return {
    name: 'Fans',
    description: 'Overlapping scallops, like fish scales.',
    tessellates: true,
    steps: [point(2 * radius, 0), point(radius, radius)],
    tiles: [
      {
        at: point(radius, radius + centre),
        box: { left: -radius, right: radius, top: -radius - centre, bottom: radius - centre },
        outline: (gap) => {
          const outer = radius - gap;
          const bite = radius + gap;
          // Where the outer edge meets a bite: two circles whose centres are one tile step, of length 1, apart.
          const along = (outer * outer - bite * bite + 1) / 2;
          const off = Math.sqrt(outer * outer - along * along);
          const x = (along + off) * Math.SQRT1_2;
          const y = (along - off) * Math.SQRT1_2 - centre;
          // Pushed outward rather than in, the bites no longer meet, and the point between them has a flat end.
          const flat = Math.max(0, radius - bite);
          const foot = radius - Math.sqrt(Math.max(0, bite * bite - radius * radius)) - centre;
          return {
            start: point(-x, y),
            segments: [
              // Two arcs, because with a gap the edge can come to a little more than half the circle.
              { kind: 'arc', to: point(0, -outer - centre), radius: outer, clockwise: true },
              { kind: 'arc', to: point(x, y), radius: outer, clockwise: true },
              { kind: 'arc', to: point(flat, foot), radius: bite, clockwise: false },
              ...(flat ? [{ kind: 'line', to: point(-flat, foot) } as const] : []),
              { kind: 'arc', to: point(-x, y), radius: bite, clockwise: false },
            ],
          };
        },
      },
    ],
  };
}

function gridOf(name: string, description: string, tall: number, outline: (gap: number) => Outline): Tiling {
  return {
    name,
    description,
    tessellates: false,
    steps: square.steps,
    tiles: [{ at: point(0.5, 0.5), box: { left: -0.5, right: 0.5, top: -tall / 2, bottom: tall / 2 }, outline }],
  };
}

const circle = gridOf('Circle', 'A grid of dots.', 1, (gap) => {
  const radius = 0.5 - gap;
  return {
    start: point(-radius, 0),
    segments: [
      { kind: 'arc', to: point(radius, 0), radius, clockwise: true },
      { kind: 'arc', to: point(-radius, 0), radius, clockwise: true },
    ],
  };
});

/** The first version's heart, brought to the middle of its cell; it used to hang from its top left corner. */
const heart = gridOf('Heart', 'A grid of hearts.', 423 / 457, (gap) => {
  const scale = (1 - 2 * gap) / 457;
  const p = (x: number, y: number) => point((x - 248.5) * scale, (y - 231.5) * scale);
  const curve = (c1: Point, c2: Point, to: Point) => ({ kind: 'curve', c1, c2, to }) as const;
  return {
    start: p(140, 20),
    segments: [
      curve(p(73, 20), p(20, 74), p(20, 140)),
      curve(p(20, 275), p(156, 310), p(248, 443)),
      curve(p(336, 311), p(477, 270), p(477, 140)),
      curve(p(477, 74), p(423, 20), p(357, 20)),
      curve(p(309, 20), p(267, 48), p(248, 89)),
      curve(p(229, 48), p(188, 20), p(140, 20)),
    ],
  };
});

/**
 * Long stitches on the slant, each row a quarter of a stitch along from the last. The first version's stitch was a little
 * too big for its rows and lay over its neighbours; this one is as long and as wide as it can be and only touch them.
 */
function tapestryTiling(): Tiling {
  const row = 1 / Math.sqrt(1.6);
  const steps = [point(1.6 * row, 0), point(0.4 * row, row)] as const;
  // How far off a neighbour is along the slant, and across it: the one above to the right, and the one below.
  const long = ((1.6 - 0.4 + 1) / Math.SQRT2) * row;
  const short = ((0.4 + 1) / Math.SQRT2) * row;
  const roundLong = 0.44 * long;
  const roundShort = 0.3 * short;
  /** From along and across the stitch to across and down the page. */
  const slant = (along: number, across: number) =>
    point((along + across) * Math.SQRT1_2, (across - along) * Math.SQRT1_2);
  // The furthest a slanted stitch with oval corners reaches: to where a corner's edge runs level.
  const reach = (long / 2 - roundLong + short / 2 - roundShort + Math.hypot(roundLong, roundShort)) * Math.SQRT1_2;
  return {
    name: 'Tapestry',
    description: 'Slanted stitches with rounded ends.',
    tessellates: false,
    steps,
    tiles: [
      {
        at: point(steps[0].x / 2, row / 2),
        box: { left: -reach, right: reach, top: -reach, bottom: reach },
        outline: (gap) => {
          const l = long / 2 - gap;
          const s = short / 2 - gap;
          const rl = (roundLong * l * 2) / long;
          const rs = (roundShort * s * 2) / short;
          // How far a curve's handles reach for a quarter of an oval.
          const handle = 1 - 0.5523;
          const line = (along: number, across: number) => ({ kind: 'line', to: slant(along, across) }) as const;
          const curve = (c1: Point, c2: Point, to: Point) => ({ kind: 'curve', c1, c2, to }) as const;
          return {
            start: slant(-l + rl, -s),
            segments: [
              line(l - rl, -s),
              curve(slant(l - rl * handle, -s), slant(l, -s + rs * handle), slant(l, -s + rs)),
              line(l, s - rs),
              curve(slant(l, s - rs * handle), slant(l - rl * handle, s), slant(l - rl, s)),
              line(-l + rl, s),
              curve(slant(-l + rl * handle, s), slant(-l, s - rs * handle), slant(-l, s - rs)),
              line(-l, -s + rs),
              curve(slant(-l, -s + rs * handle), slant(-l + rl * handle, -s), slant(-l + rl, -s)),
            ],
          };
        },
      },
    ],
  };
}

/**
 * Two crossed threads with round ends, drawn as the one outline they make together, so that a part-transparent stitch is
 * not darker where they cross. It shrinks whole to leave a gap: threads pulled in from their sides would soon be gone.
 */
const crossstitch = gridOf('Cross stitch', 'A grid of crossed threads.', 1, (gap) => {
  const scale = 1 - 2 * gap;
  const thick = 0.125 * scale;
  const end = 0.5 * scale - thick;
  const side = thick * Math.SQRT1_2;
  const segments = [0, 1, 2, 3].flatMap((quarter) => {
    const turned = (x: number, y: number) => {
      for (let i = 0; i < quarter; i++) [x, y] = [-y, x];
      return point(x, y);
    };
    // The arm up to the right, from the notch above the middle to the notch at its right.
    return [
      { kind: 'line', to: turned(end - side, -end - side) },
      { kind: 'arc', to: turned(end + side, -end - side), radius: thick, clockwise: true },
      { kind: 'arc', to: turned(end + side, -end + side), radius: thick, clockwise: true },
      { kind: 'line', to: turned(thick * Math.SQRT2, 0) },
    ] as const;
  });
  return { start: point(0, -thick * Math.SQRT2), segments };
});

function polar(radius: number, degrees: number): Point {
  const angle = (degrees * Math.PI) / 180;
  return point(radius * Math.cos(angle), radius * Math.sin(angle));
}

/** Every pattern by the id it has in a link. An id that has been given out is kept. */
export const TILINGS = {
  hex: hexTiling(),
  triangle: triangleTiling(),
  cross: crossTiling(),
  flower: flowerTiling(),
  pentagon: pentagonTiling(),
  bricks: bricksTiling(),
  fans: fansTiling(),
  square,
  circle,
  heart,
  tapestry: tapestryTiling(),
  crossstitch,
} satisfies Record<string, Tiling>;

export type TilingId = keyof typeof TILINGS;
export const TILING_IDS = Object.keys(TILINGS) as TilingId[];

/** The area of the patch: what one step by the other encloses. */
export const patchArea = (tiling: Tiling): number =>
  Math.abs(signedArea([point(0, 0), tiling.steps[0], add(tiling.steps[0], tiling.steps[1]), tiling.steps[1]]));

const add = (a: Point, b: Point): Point => point(a.x + b.x, a.y + b.y);

export interface Placed extends Point {
  /** Which of the tiling's tiles this is. */
  readonly tile: number;
  /** Degrees clockwise, where a tile is turned from how it was drawn. */
  readonly turn?: number;
  /** The side of the square of the picture it stands for, in tiles: 1 where it is left out. */
  readonly size?: number;
  /** How much larger it is drawn than its stamp, where one stamp does for several sizes. */
  readonly scale?: number;
  /** For one that keeps its place and its size, over the rest, whatever is done to them. */
  readonly fixed?: true;
}

/** The furthest a tile may be moved from its place, across and down, in tiles. */
export const FURTHEST = 1;

/**
 * Every tile that could show in a width by height rectangle whose corner is at the origin, `grown` times its size.
 * Nothing here depends on the shape: for each step down, it works out how far along the row can matter.
 *
 * Where tiles stray from their places, those that could stray into sight are added after the rest. The first are the
 * same tiles in the same order either way, since each takes its shade from the seed in turn. So it is with tiles whose
 * sides are bent, which reach further: `boxes` are the boxes round those.
 */
export function cover(
  tiling: Tiling,
  width: number,
  height: number,
  grown = 1,
  strays = false,
  boxes?: readonly Box[],
): Placed[] {
  const [a, b] = tiling.steps;
  const placed: Placed[] = [];
  const put = ({ at }: Tile, tile: number, row: number, from: number, to: number) => {
    for (let i = Math.ceil(from); i <= to; i++) {
      placed.push({ x: at.x + i * a.x + row * b.x, y: at.y + i * a.y + row * b.y, tile });
    }
  };
  const shown = tiling.tiles.map(({ at, box }) => rowsIn(tiling, at, scaled(box, grown), width, height));
  tiling.tiles.forEach((it, tile) => {
    const { first, last, along } = shown[tile]!;
    for (let row = first; row <= last; row++) put(it, tile, row, ...along(row));
  });
  if (!strays && !boxes) return placed;
  tiling.tiles.forEach((it, tile) => {
    const { at } = it;
    const box = boxes?.[tile] ?? it.box;
    // As far as it goes whichever way it is turned.
    const reach = grown * Math.hypot(Math.max(-box.left, box.right), Math.max(-box.top, box.bottom)) + FURTHEST;
    const about = strays ? { left: -reach, right: reach, top: -reach, bottom: reach } : scaled(box, grown);
    const wide = rowsIn(tiling, at, about, width, height);
    const inner = shown[tile]!;
    for (let row = wide.first; row <= wide.last; row++) {
      const [from, to] = wide.along(row);
      const [low, high] = row < inner.first || row > inner.last ? [Infinity, -Infinity] : inner.along(row);
      if (Math.ceil(low) > high) {
        put(it, tile, row, from, to);
        continue;
      }
      put(it, tile, row, from, Math.ceil(low) - 1);
      put(it, tile, row, Math.floor(high) + 1, to);
    }
  });
  return placed;
}

const scaled = ({ left, right, top, bottom }: Box, by: number): Box => ({
  left: left * by,
  right: right * by,
  top: top * by,
  bottom: bottom * by,
});

/** Which rows of a tile, and how far along each, put this box about its centre in the rectangle. */
function rowsIn({ steps: [a, b] }: Tiling, at: Point, box: Box, width: number, height: number) {
  const determinant = a.x * b.y - a.y * b.x;
  // A tile that only touches the edge does not show; the sliver keeps rounding from letting it in.
  const sliver = 1e-9;
  const left = sliver - box.right - at.x;
  const right = width - sliver - box.left - at.x;
  const top = sliver - box.bottom - at.y;
  const bottom = height - sliver - box.top - at.y;
  const rows = [point(left, top), point(right, top), point(left, bottom), point(right, bottom)].map(
    (p) => (a.x * p.y - a.y * p.x) / determinant,
  );
  return {
    first: Math.ceil(Math.min(...rows)),
    last: Math.max(...rows),
    along: (row: number): [number, number] => {
      const [x0, x1] = span(a.x, row * b.x, left, right);
      const [y0, y1] = span(a.y, row * b.y, top, bottom);
      return [Math.max(x0, y0), Math.min(x1, y1)];
    },
  };
}

/** The range of i for which i * step + offset lies between low and high. */
function span(step: number, offset: number, low: number, high: number): [number, number] {
  if (Math.abs(step) < 1e-12) return offset >= low && offset <= high ? [-Infinity, Infinity] : [Infinity, -Infinity];
  const ends = [(low - offset) / step, (high - offset) / step] as const;
  return [Math.min(...ends), Math.max(...ends)];
}
