/** A picture and some settings in, an SVG out. */
import { sampler, type Colour, type Pixels, type Sampler } from './image';
import { tidy } from './outline';
import { seeded, type Random } from './random';
import { DEFAULTS, type Background, type Scaling, type Settings } from './settings';
import { SHAPES } from './shapes';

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

const FILLS: Record<Background, string | null> = { black: '#000000', grey: '#808080', white: '#ffffff', none: null };

/** The largest a tile is drawn, next to its true size. Tiles over 1 overlap their neighbours. */
const GROWN: Record<Scaling, number> = { none: 1, soft: 1.75, strong: 1.75, random: 1.75 };

/**
 * How far, in pixels, tiles with no gap reach over their neighbours. Two edges in exactly the same place are each
 * smoothed against what is behind them, and the background shows through as a hairline round every tile.
 */
const OVERLAP = 0.5;

/** Tiles smaller than this are not worth a line in the file. */
const TOO_SMALL = 0.02;

/** Every tile has an area of 1, so a picture so many across holds that many squared, times its height over width. */
export function acrossWithin(across: number, aspect: number, most = MOST_TILES): number {
  return Math.max(1, Math.min(across, Math.floor(Math.sqrt(most / aspect))));
}

export function makeMosaic(image: Pixels, settings: Settings, sample: Sampler = sampler(image)): Mosaic {
  const shape = SHAPES[settings.shape];
  const aspect = image.height / image.width;
  const across = acrossWithin(settings.across, aspect);
  // Everything is worked out in tiles and becomes pixels only as it is written.
  const pitch = settings.size + settings.gap;
  const down = across * aspect;
  const perTile = image.width / across;
  const random = seeded(settings.seed);

  const inward = (settings.gap === 0 && shape.tessellates ? -OVERLAP : settings.gap / 2) / pitch;
  const layout = shape.layOut({
    ...settings,
    across,
    down,
    inward,
    grown: GROWN[settings.scaling],
    pitch,
  });
  const drawn = layout.placed.flatMap((tile) => {
    // Drawn from the seed before anything is left out, so that one setting does not reshuffle another.
    const [shade, luck] = [random(), random()];
    const colour = sample(tile.x * perTile, tile.y * perTile, perTile);
    const scale = scaleOf(settings.scaling, colour, () => luck);
    if (colour.a < 1 / 255 || scale < TOO_SMALL) return [];
    return [{ ...tile, scale, fill: fillOf(colour, (shade - 0.5) * settings.variance) }];
  });
  // The biggest go on top. As numbers: the first version sorted them as text.
  if (settings.scaling !== 'none') drawn.sort((a, b) => a.scale - b.scale);

  const uses = drawn.map(({ x, y, tile, turn, scale, fill }) => {
    const resized = settings.scaling !== 'none' && layout.resized;
    const stamp = resized ? resized(tile, scale) : tile;
    const turned = turn === undefined ? '' : ` rotate(${Math.round(turn * 10) / 10})`;
    const grow = resized || scale === 1 ? '' : ` scale(${tidy(scale)})`;
    return `<use href="#t${stamp}" transform="translate(${tidy(x * pitch)} ${tidy(y * pitch)})${turned}${grow}" ${fill}/>`;
  });
  // Read only now: resizing may have added some.
  const { stamps } = layout;
  const shapes = stamps.map((stamp, i) => stamp(`id="t${i}"`));
  const width = across * pitch;
  const height = down * pitch;
  const size = `width="${tidy(width)}" height="${tidy(height)}"`;
  const background = FILLS[settings.background];
  const svg = [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${tidy(width)} ${tidy(height)}" ${size}>`,
    `<defs>${shapes.join('')}</defs>`,
    ...(background ? [`<rect ${size} fill="${background}"/>`] : []),
    ...uses,
    '</svg>',
  ].join('\n');
  return { svg, width, height, tiles: drawn.length, across };
}

function scaleOf(scaling: Scaling, colour: Colour, random: Random): number {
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

function fillOf(colour: Colour, shift: number): string {
  const channel = (value: number) =>
    Math.min(255, Math.max(0, Math.round(value + shift)))
      .toString(16)
      .padStart(2, '0');
  const opacity = colour.a > 0.995 ? '' : ` fill-opacity="${tidy(colour.a)}"`;
  return `fill="#${channel(colour.r)}${channel(colour.g)}${channel(colour.b)}"${opacity}`;
}

/** A few tiles of one shape for its button, drawn from the same geometry as the real thing. */
export function swatch(id: Settings['shape'], across = 4, down = 3, pitch = 16): string {
  const { stamps, placed } = SHAPES[id].layOut({
    ...DEFAULTS,
    ...SHAPES[id].swatch,
    across,
    down,
    pitch,
    inward: 0.05,
    grown: 1,
  });
  const tiles = placed.map(({ x, y, tile, turn = 0 }) =>
    stamps[tile]!(`transform="translate(${tidy(x * pitch)} ${tidy(y * pitch)}) rotate(${tidy(turn)})"`),
  );
  return `<svg viewBox="0 0 ${across * pitch} ${down * pitch}" aria-hidden="true">${tiles.join('')}</svg>`;
}
