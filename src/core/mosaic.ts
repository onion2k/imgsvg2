/**
 * A picture and some settings in, an SVG out. It is laid out first as a scene, which a renderer can draw as it is, and
 * the file is written from that scene, so that what is seen and what is saved cannot differ.
 */
import { DOT } from './blocks';
import { flowField } from './flow';
import { sampler, type Colour, type Pixels, type Sampler } from './image';
import { jitter } from './jitter';
import { tidy } from './outline';
import { seeded, type Random } from './random';
import { sortedBy } from './sort';
import { DEFAULTS, type Background, type Scaling, type Settings } from './settings';
import { SHAPES, type Layout } from './shapes';
import { stampMarkup, type Stamp } from './stamp';

/** The most tiles drawn. More than this and a browser is slow to show the result, and an editor slower to open it. */
export const MOST_TILES = 60_000;

export interface Mosaic {
  readonly svg: string;
  readonly width: number;
  readonly height: number;
  readonly tiles: number;
  /** Fewer than were asked for when a tall picture would have gone past MOST_TILES. */
  readonly across: number;
}

/** What a tile was laid by, for it to be laid again with another part of the picture under it. */
export interface Laid {
  /** Where its centre is, in tiles: worked back from pixels it would now and then be read from a pixel to one side. */
  readonly x: number;
  readonly y: number;
  /** What the picture is there, before any shade. */
  readonly colour: Colour;
  /** The side of what it takes its colour from, in tiles. */
  readonly size: number;
  /** What chance has its scale multiplied by, and what its place has. */
  readonly chance: number;
  readonly own: number;
  /** Which stamp it had before any was chosen to show its scale. */
  readonly stamp: number;
  /** Which way the edges in the picture turned it, where they did. */
  readonly way?: number | undefined;
}

/** One tile as it is drawn. */
export interface DrawnTile {
  /** Where its centre goes, in pixels. */
  readonly x: number;
  readonly y: number;
  /** Degrees clockwise. Undefined where the shape never turns its tiles, which the file leaves unsaid. */
  readonly turn: number | undefined;
  /** How large it is drawn next to its stamp: 1 where the stamp itself was chosen to show the size. */
  readonly scale: number;
  /** Which of the scene's stamps. */
  readonly stamp: number;
  /** Whole numbers from 0 to 255. */
  readonly r: number;
  readonly g: number;
  readonly b: number;
  /** 0 to 1. */
  readonly a: number;
  /** How many levels lighter it is than the picture there, by chance. */
  readonly shade: number;
  /** For a tile whose place has a scale of its own: how much of `scale` is the settings' doing. */
  readonly set?: number | undefined;
  /** For one that nothing moves or scales, which lies over the rest. */
  readonly fixed?: true | undefined;
  /**
   * For one that is turning over: which way, and how far. Along it the tile is as narrow as 1 less the square of its
   * length, so that nought is flat and 1 is edge on. No file that is given out has one.
   */
  readonly tip?: { readonly x: number; readonly y: number } | undefined;
  /** For one on its way: the chance of its place, from 0 to 1, as that goes over from the place it left to the next. */
  readonly luck?: number | undefined;
  readonly laid?: Laid | undefined;
}

/** A mosaic laid out, in pixels, and not yet drawn or written. */
export interface Scene {
  /** The side of the smallest tile, next to the average one's, for drawing it well. */
  readonly finest: number;
  readonly width: number;
  readonly height: number;
  readonly across: number;
  readonly background: string | null;
  readonly stamps: readonly Stamp[];
  /** In drawing order: each lies over those before it. */
  readonly tiles: readonly DrawnTile[];
  /** Whether they were put in that order by how much they are scaled, and only within a stamp where those are sizes. */
  readonly stacked?: 'scale' | 'stamp' | undefined;
  /** Whether a tile's stamp was chosen to suit its place or the picture, and so is not the tile's own. */
  readonly suited: boolean;
  /** Those left out for being clear or too small, which another part of the picture may bring in. */
  readonly spare: readonly DrawnTile[];
  /** The largest scale that light can give a tile, where it is to change. */
  readonly grows?: number;
  /** Where light has tiles drawn thicker and not larger: the stamp for each thickness, and all the stamps there can be. */
  readonly thickens?: {
    readonly stampFor: (stamp: number, scale: number) => number;
    stamps(): readonly Stamp[];
    /** The stamp so far from one of them to another, where both are the same line, and undefined where they are not. */
    readonly between: (one: number, other: number, part: number) => number | undefined;
  };
}

const FILLS: Record<Background, string | null> = { black: '#000000', grey: '#808080', white: '#ffffff', none: null };

/** The largest a tile is drawn, next to its true size. Tiles over 1 overlap their neighbours. */
const GROWN: Record<Scaling, number> = { none: 1, soft: 1.75, strong: 1.75, random: 1.75 };
export const MOST_GROWN = GROWN.strong;

/**
 * How far, in pixels, tiles with no gap reach over their neighbours. Two edges in exactly the same place are each
 * smoothed against what is behind them, and the background shows through as a hairline round every tile.
 */
const OVERLAP = 0.5;

/** More than the settings scale any tile by. */
const HIGHEST = 2;

/** Tiles smaller than this are not worth a line in the file. */
export const TOO_SMALL = 0.02;

/** The average tile has an area of 1, so a picture so many across holds that many squared, times its height over width. */
export function acrossWithin(across: number, aspect: number, most = MOST_TILES): number {
  return Math.max(1, Math.min(across, Math.floor(Math.sqrt(most / aspect))));
}

/** How big the mosaic will be, without reading a pixel, so that room can be made for it at once. */
export function measureMosaic(
  image: { readonly width: number; readonly height: number },
  settings: Settings,
): { width: number; height: number; across: number } {
  const aspect = image.height / image.width;
  const across = acrossWithin(settings.across, aspect);
  const pitch = settings.size + settings.gap;
  return { width: across * pitch, height: across * aspect * pitch, across };
}

export function layMosaic(image: Pixels, settings: Settings, sample: Sampler = sampler(image)): Scene {
  const shape = SHAPES[settings.shape];
  const { width, height, across } = measureMosaic(image, settings);
  // Everything is worked out in tiles, and becomes pixels only as each tile is set down.
  const pitch = settings.size + settings.gap;
  const down = across * (image.height / image.width);
  const perTile = image.width / across;
  const random = seeded(settings.seed);

  const inward = (settings.gap === 0 && shape.tessellates ? -OVERLAP : settings.gap / 2) / pitch;
  const { shrink } = settings;
  const [scatter, twist] = shape.joined ? [0, 0] : [settings.scatter, settings.twist];
  const flow = shape.joined && !shape.steers ? 'none' : settings.flow;
  const strays = !shape.joined && (scatter > 0 || twist > 0 || flow !== 'none');
  const stray = scatter > 0 || twist > 0 || shrink > 0 ? jitter({ scatter, twist, shrink }, settings.seed) : undefined;
  const layout = shape.layOut({
    ...settings,
    across,
    down,
    inward,
    grown: GROWN[settings.scaling],
    strays,
    flowing: flow !== 'none',
    pitch,
    picture: { sample, perTile },
  });
  const field = flow === 'none' ? undefined : flowField(flow, { sample, across, down, perTile, seed: settings.seed });
  const reaches = strays ? layout.stamps.map(reachOf) : [];
  let tiles: { -readonly [K in keyof DrawnTile]: DrawnTile[K] }[] = [];
  const spare: DrawnTile[] = [];
  const sorts = settings.scaling !== 'none' || shrink > 0;
  for (const [i, { x: ownX, y: ownY, tile: ownTile, turn, size = 1, scale: own, fixed }] of layout.placed.entries()) {
    // Drawn from the seed before anything is left out, so that one setting does not reshuffle another.
    const shade = random();
    const luck = random();
    const chance = stray?.();
    const by = fixed ? undefined : chance;
    const x = ownX + (by?.x ?? 0) * size;
    const y = ownY + (by?.y ?? 0) * size;
    const way = field?.(x, y);
    const tile = field && layout.steered ? layout.steered(i, way) : ownTile;
    const colour = sample(x * perTile, y * perTile, perTile * size);
    const set = fixed ? 1 : scaleOf(settings.scaling, colour, () => luck) * (by?.scale ?? 1);
    const scale = own === undefined ? set : set * own;
    const shown = (at: number) => !strays || inSight(x * pitch, y * pitch, reaches[tile]! * at, width, height);
    const out = colour.a < 1 / 255 || set < TOO_SMALL || !shown(scale);
    if (out && !shown(GROWN[settings.scaling] * (own ?? 1))) continue;
    const shift = (shade - 0.5) * settings.variance;
    const drawn = {
      x: x * pitch,
      y: y * pitch,
      turn: strays && (field || twist > 0) ? (turn ?? 0) + (by?.turn ?? 0) + (way ?? 0) : turn,
      scale,
      stamp: tile,
      r: channel(colour.r + shift),
      g: channel(colour.g + shift),
      b: channel(colour.b + shift),
      a: colour.a,
      shade: shift,
      set: own === undefined ? undefined : set,
      fixed,
      laid: {
        x,
        y,
        colour,
        size,
        chance: by?.scale ?? 1,
        own: own ?? 1,
        stamp: tile,
        way: settings.flow === 'contours' && !layout.steered ? way : undefined,
      },
    };
    // Lines that are joined keep their size, or would come apart where they were brought in.
    if (out) spare.push(sorts && layout.resized ? { ...drawn, scale: 1 } : drawn);
    else tiles.push(drawn);
  }
  const stacked = !sorts || layout.resized ? undefined : shape.sized ? 'stamp' : 'scale';
  // The most scaled go on top. As numbers: the first version sorted them as text.
  if (sorts) {
    tiles = sortedBy(tiles, stackedBy(stacked));
    // Only once sorted: new stamps are numbered in the order they are asked for.
    if (layout.resized) {
      for (const tile of tiles) {
        tile.stamp = layout.resized(tile.stamp, tile.scale);
        tile.scale = 1;
      }
    }
  }
  // Read only now: resizing may have added some.
  const { stamps, finest = 1, resized } = layout;
  const thickens = resized && isLight(settings.scaling) ? thickening(layout, resized) : undefined;
  const chosen = shape.sized || finest < 1 || (sorts && layout.resized) || (field && layout.steered);
  const background = FILLS[settings.background];
  return {
    finest,
    width,
    height,
    across,
    background,
    stamps,
    tiles,
    stacked,
    suited: Boolean(chosen),
    spare,
    thickens,
  };
}

/** Every stamp that a scale by light can ask for, those already there keeping their numbers. Made once it is wanted. */
function thickening(layout: Layout, stampFor: NonNullable<Layout['resized']>): NonNullable<Scene['thickens']> {
  let all: readonly Stamp[] | undefined;
  /** The line that each is a thickness of, from the thinnest of it to the thickest, and which of those it is. */
  const lines = new Map<number, { readonly line: readonly number[]; readonly at: number }>();
  return {
    stampFor,
    stamps() {
      if (all) return all;
      const used = new Set(layout.placed.map(({ tile }) => tile));
      for (const stamp of used) {
        // Finer than any two thicknesses are apart.
        const line = [...new Set(Array.from({ length: 176 }, (_, i) => stampFor(stamp, i / 100)))];
        line.forEach((one, at) => lines.set(one, { line, at }));
      }
      return (all = layout.stamps);
    },
    between(one, other, part) {
      const [from, to] = [lines.get(one), lines.get(other)];
      if (!from || from.line !== to?.line) return undefined;
      return from.line[Math.round(from.at + (to.at - from.at) * part)];
    },
  };
}

/** What a tile is stacked by, the least lowest. */
export function stackedBy(stacked: Scene['stacked']): (tile: DrawnTile) => number {
  // Only among those of a size, where there are several, or the detail would be buried.
  if (stacked === 'stamp') return ({ stamp, scale }) => stamp * HIGHEST + scale;
  return ({ fixed, set, scale }) => (fixed ? HIGHEST : (set ?? scale));
}

/** How far a stamp goes from its centre, in pixels. A letter's reach is not known without its font, so it has no end. */
export function reachOf(stamp: Stamp): number {
  if (stamp.kind === 'text') return Infinity;
  const { x, y, width, height } = stamp.box;
  return Math.hypot(Math.max(-x, x + width), Math.max(-y, y + height));
}

const inSight = (x: number, y: number, reach: number, width: number, height: number): boolean =>
  x + reach > 0 && y + reach > 0 && x - reach < width && y - reach < height;

/** What a tile that is turning over is put through once it is turned and scaled: a, b, c and d of a matrix. */
export const narrowing = ({ x, y }: { readonly x: number; readonly y: number }): [number, number, number, number] => [
  1 - x * x,
  -x * y,
  -x * y,
  1 - y * y,
];

export function writeSvg({ width, height, background, stamps, tiles }: Scene): string {
  const uses = tiles.map(({ x, y, turn, scale, stamp, r, g, b, a, tip }) => {
    const across = tip && ` matrix(${narrowing(tip).map(tidy).join(' ')} 0 0)`;
    const turned = turn === undefined ? '' : ` rotate(${Math.round(turn * 10) / 10})`;
    const grow = scale === 1 ? '' : ` scale(${tidy(scale)})`;
    const fill = `fill="#${hex(r)}${hex(g)}${hex(b)}"${a > 0.995 ? '' : ` fill-opacity="${tidy(a)}"`}`;
    return `<use href="#t${stamp}" transform="translate(${tidy(x)} ${tidy(y)})${across ?? ''}${turned}${grow}" ${fill}/>`;
  });
  const shapes = stamps.map((stamp, i) => stampMarkup(stamp, `id="t${i}"`));
  const size = `width="${tidy(width)}" height="${tidy(height)}"`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tidy(width)} ${tidy(height)}" ${size}>`,
    `<defs>${shapes.join('')}</defs>`,
    ...(background ? [`<rect ${size} fill="${background}"/>`] : []),
    ...uses,
    '</svg>',
  ].join('\n');
}

export function makeMosaic(image: Pixels, settings: Settings, sample: Sampler = sampler(image)): Mosaic {
  const scene = layMosaic(image, settings, sample);
  const { width, height, across, tiles } = scene;
  return { svg: writeSvg(scene), width, height, tiles: tiles.length, across };
}

/** Whether it is by how light the picture is there. */
export const isLight = (scaling: Scaling): boolean => scaling === 'soft' || scaling === 'strong';

export function scaleOf(scaling: Scaling, colour: Colour, random: Random): number {
  const brightness = (0.2126 * colour.r + 0.7152 * colour.g + 0.0722 * colour.b) / 255;
  switch (scaling) {
    case 'none':
      return 1;
    case 'soft':
      return 0.25 + 1.5 * brightness;
    case 'strong':
      return 1.75 * brightness;
    case 'random':
      return 0.25 + 1.5 * random();
  }
}

export const channel = (value: number): number => Math.min(255, Math.max(0, Math.round(value)));

const hex = (value: number): string => value.toString(16).padStart(2, '0');

/** A few tiles of one shape for its button, drawn from the same geometry as the real thing. */
export function swatch(id: Settings['shape'], across = 4, down = 3, pitch = 16): string {
  const { finer = 1, ...own } = SHAPES[id].swatch ?? {};
  const each = pitch / finer;
  const { stamps, placed } = SHAPES[id].layOut({
    ...DEFAULTS,
    ...own,
    across: across * finer,
    down: down * finer,
    pitch: each,
    picture: DOT,
    // The gap is as wide on every button.
    inward: 0.05 * finer,
    grown: 1,
    strays: false,
    flowing: false,
  });
  const tiles = placed.map(({ x, y, tile, turn = 0, scale }) => {
    const grow = scale === undefined ? '' : ` scale(${tidy(scale)})`;
    const place = `translate(${tidy(x * each)} ${tidy(y * each)}) rotate(${tidy(turn)})${grow}`;
    return stampMarkup(stamps[tile]!, `transform="${place}"`);
  });
  return `<svg viewBox="0 0 ${across * pitch} ${down * pitch}" aria-hidden="true">${tiles.join('')}</svg>`;
}
