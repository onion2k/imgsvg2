/**
 * A clip going by under tiles that stay where they are. The scene is laid from one frame of it, and for each other frame
 * the tiles are rewritten to be what they would be had it been laid from that one: the colour, and where the settings
 * have the picture say so the size, the thickness and the turn. Only their order stays, with what the picture laid out:
 * the squares of Blocks, and which way a Truchet's lines go. The scene may be made from the tiles of another picture, and
 * then each tile stays where it was found to go, and follows the clip from there.
 */
import { flowField } from './flow';
import type { Sampler } from './image';
import { channel, isLight, MOST_GROWN, scaleOf, TOO_SMALL, type DrawnTile, type Scene } from './mosaic';
import { refresh, type Live } from './movement';
import { lightened } from './rebuild';
import type { Settings } from './settings';
import { SHAPES } from './shapes';

export interface Passing {
  /** To be shown before any frame is: it has every stamp that one can ask for. Its tiles are rewritten by `see`. */
  readonly scene: Scene;
  /**
   * Has the tiles be those of a frame, read by this, or those of the scene again where there is none. A frame is as many
   * pixels across as the one the scene was laid from.
   */
  readonly see: (sample: Sampler | undefined) => readonly DrawnTile[];
}

/** For a clip among pictures. */
export interface Among {
  /** For a scene made from the tiles of another picture: how far they are recoloured to it, and so how much of the clip they show. */
  readonly recolour?: number;
  /** Which of other stamps each of the scene's own is. */
  readonly numbers?: readonly number[] | undefined;
  /**
   * Has a tile that lies along an edge turn no further than it must from one frame to the next. An edge that is nearly
   * upright is now one way up and now the other, which is the same, but not to a tile that is halfway to lying otherwise.
   */
  readonly steady?: boolean;
}

/** `width` is that of the picture the scene was laid from, in its own pixels. */
export function passing(scene: Scene, settings: Settings, width: number, among: Among = {}): Passing {
  const { across, thickens } = scene;
  const { scaling, seed } = settings;
  const { recolour = 1, numbers, steady = false } = among;
  const perTile = width / across;
  const down = scene.height / (scene.width / across);
  const light = isLight(scaling);
  const lighter = lightened(recolour);
  const numbered = (stamp: number) => (numbers ? numbers[stamp]! : stamp);
  const still = [...scene.tiles, ...scene.spare];
  const tiles = still.map((tile): Live => ({ ...tile, stamp: numbered(tile.stamp) }));
  /** Lines that are joined are not turned by a flow, though it may have chosen which way they were laid. */
  const turned = settings.flow === 'contours' && !SHAPES[settings.shape].joined;
  const grown = still.reduce((most, { laid }) => Math.max(most, laid?.own ?? 1), 1);
  // What another's tile goes to is a colour of the still, in whole numbers, before it has the tile's own shade.
  const level = among.recolour !== undefined ? channel : (value: number) => value;

  return {
    scene: {
      ...scene,
      stamps: thickens?.stamps() ?? scene.stamps,
      tiles,
      spare: [],
      ...(light && !thickens && { grows: grown * MOST_GROWN }),
    },
    see(sample) {
      if (!sample) {
        for (let i = 0; i < tiles.length; i++) {
          const [now, own] = [tiles[i]!, still[i]!];
          refresh(now, own);
          now.stamp = numbered(own.stamp);
          now.set = own.set;
          if (i >= scene.tiles.length) now.scale = 0;
        }
        return tiles;
      }
      const field = turned ? flowField('contours', { sample, across, down, perTile, seed }) : undefined;
      for (let i = 0; i < tiles.length; i++) {
        const [now, own] = [tiles[i]!, still[i]!];
        const { x, y, size, chance, own: scaled, stamp, way, colour: was } = own.laid!;
        const colour = sample(x * perTile, y * perTile, perTile * size);
        if (recolour >= 1) {
          now.r = channel(level(colour.r) + own.shade);
          now.g = channel(level(colour.g) + own.shade);
          now.b = channel(level(colour.b) + own.shade);
          now.a = colour.a;
        } else {
          now.r = channel(own.r + (colour.r - was.r) * recolour);
          now.g = channel(own.g + (colour.g - was.g) * recolour);
          now.b = channel(own.b + (colour.b - was.b) * recolour);
          now.a = Math.min(1, Math.max(0, own.a + (colour.a - was.a) * recolour));
        }
        if (field) {
          const turn = own.turn! - (way ?? 0) + (field(x, y) ?? 0);
          now.turn = steady ? turn + 180 * Math.round((now.turn! - turn) / 180) : turn;
        }
        if (!light || own.fixed) continue;
        let set = scaleOf(scaling, colour, () => 0) * chance;
        // A line's thickness is its place's own, however far its colour has come.
        if (lighter < 1 && !thickens)
          set = (own.set ?? own.scale / scaled) + (set - scaleOf(scaling, was, () => 0) * chance) * lighter;
        // What is too small for the file is not drawn either.
        const shown = set < TOO_SMALL ? 0 : set;
        if (thickens) {
          now.stamp = numbered(thickens.stampFor(stamp, set * scaled));
          now.scale = shown ? 1 : 0;
        } else {
          now.scale = shown * scaled;
          now.set = own.set === undefined ? undefined : shown;
        }
      }
      return tiles;
    },
  };
}
