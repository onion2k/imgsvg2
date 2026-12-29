/**
 * The picture seen through a window that moves, as in a film by Ken Burns, under tiles that stay where they are. A tile
 * takes the colour of what comes by and, where light says so, its size or its thickness: closer in, as many tiles show
 * less of the picture, and so more of what is in it.
 */
import { smoothContours } from './flow';
import type { Colour, Fine } from './image';
import { channel, isLight, scaleOf, type DrawnTile, type Scene } from './mosaic';
import { refresh, type Live } from './movement';
import { lightened } from './rebuild';
import type { Settings } from './settings';
import { SHAPES, type ShapeId } from './shapes';
import type { Stamp } from './stamp';

/** What of the picture is seen: so many times nearer than all of it, about the place that stays put as it goes nearer. */
export interface Window {
  /** From 0 to 1 along the picture. */
  readonly x: number;
  readonly y: number;
  readonly nearer: number;
}

export const WHOLE: Window = { x: 0.5, y: 0.5, nearer: 1 };

export interface Looking {
  /** Those of the scene in their order, and after them those the still leaves out. They are rewritten by `see`. */
  readonly tiles: readonly DrawnTile[];
  /** The scene's own, and after them any more that are wanted. */
  readonly stamps: readonly Stamp[];
  readonly see: (window: Window) => void;
}

/** One whose tiles the picture lays out would show the old view under the new one. */
export const canLook = (shape: ShapeId): boolean => !SHAPES[shape].sized;

/**
 * How much nearer it is by the time nothing is left of how the still has it. The still is read by whole pixels of a smaller
 * picture, so it is a little other, and must be come to without a jump.
 */
const PARTS = 0.5;

const HALF = Math.PI / 90;

/**
 * `recolour` is how far the tiles are recoloured to this picture, where they are another's, and so how much of what
 * passes under them they show. `numbers` is which of other stamps each of the scene's own is.
 */
export function looking(
  scene: Scene,
  { sample, width, height }: Fine,
  settings: Settings,
  recolour = 1,
  numbers?: readonly number[],
): Looking {
  const { across, thickens } = scene;
  const stamps = thickens?.stamps() ?? scene.stamps;
  const pitch = scene.width / across;
  const down = scene.height / pitch;
  const [perTile, lower] = [width / across, height / down];
  const { scaling } = settings;
  const light = isLight(scaling);
  const lighter = lightened(recolour);
  const numbered = (stamp: number) => (numbers ? numbers[stamp]! : stamp);
  const sizes = [...scene.tiles, ...scene.spare].map(({ scale }) => scale);
  const still = [...scene.tiles, ...scene.spare.map((tile) => ({ ...tile, scale: 0 }))];
  const tiles = still.map((tile): Live => ({ ...tile, stamp: numbered(tile.stamp) }));
  /** How far what is read finely is from what the still has, for each. */
  let offs: readonly Colour[] | undefined;
  const contours =
    settings.flow === 'contours' && still.some(({ laid }) => laid?.way !== undefined)
      ? smoothContours({ sample, across, down, perTile, seed: settings.seed })
      : undefined;
  const off = ({ x, y, laid }: DrawnTile): Colour => {
    const { r, g, b, a } = sample((x / pitch) * perTile, (y / pitch) * lower, perTile * laid!.size);
    const { colour } = laid!;
    return { r: colour.r - r, g: colour.g - g, b: colour.b - b, a: colour.a - a };
  };

  let last = WHOLE;
  return {
    tiles,
    stamps,
    see(window) {
      const { x, y, nearer } = window;
      const { nearer: before } = last;
      // As it is while the tiles turn over, and as they stand.
      if (nearer === before && ((x === last.x && y === last.y) || nearer <= 1)) return;
      last = window;
      if (nearer <= 1) {
        for (let i = 0; i < tiles.length; i++) {
          const now = tiles[i]!;
          const tile = still[i]!;
          refresh(now, tile);
          now.stamp = numbered(tile.stamp);
          now.set = tile.set;
        }
        return;
      }
      offs ??= still.map(off);
      const left = Math.max(0, 1 - (nearer - 1) / PARTS);
      const [middle, centre] = [x * across, y * down];
      for (let i = 0; i < tiles.length; i++) {
        const [now, own, by] = [tiles[i]!, still[i]!, offs[i]!];
        const { colour, size, chance, own: scaled, stamp, way } = own.laid!;
        const atX = middle + (own.x / pitch - middle) / nearer;
        const atY = centre + (own.y / pitch - centre) / nearer;
        const { r, g, b, a } = sample(atX * perTile, atY * lower, (perTile * size) / nearer);
        const red = r + by.r * left;
        const green = g + by.g * left;
        const blue = b + by.b * left;
        if (recolour >= 1) {
          now.r = channel(red + own.shade);
          now.g = channel(green + own.shade);
          now.b = channel(blue + own.shade);
        } else {
          now.r = channel(own.r + (red - colour.r) * recolour);
          now.g = channel(own.g + (green - colour.g) * recolour);
          now.b = channel(own.b + (blue - colour.b) * recolour);
        }
        now.a = Math.min(1, Math.max(0, own.a + (a + by.a * left - colour.a) * recolour));
        if (contours && way !== undefined) {
          const to = contours(atX, atY) ?? way;
          // Which way along an edge is the same as the other, so it is by twice the angle that they are put together.
          const cos = Math.cos((to - way) * HALF);
          const sin = Math.sin((to - way) * HALF);
          now.turn = own.turn! + Math.atan2(sin * (1 - left), left + cos * (1 - left)) / HALF;
        }
        now.scale = sizes[i]!;
        if (light && !own.fixed) {
          const seen = scaleOf(scaling, { r: red, g: green, b: blue, a: 1 }, () => 0);
          if (thickens) now.stamp = numbered(thickens.stampFor(stamp, Math.max(0, seen * chance)));
          else {
            const were = own.set ?? sizes[i]! / scaled;
            const set = Math.max(0, were + (seen - scaleOf(scaling, colour, () => 0)) * chance * lighter);
            now.scale = set * scaled;
            now.set = own.set === undefined ? undefined : set;
          }
        }
      }
    },
  };
}
