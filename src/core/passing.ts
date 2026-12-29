/**
 * A clip going by under tiles that stay where they are. The scene is laid from one frame of it, and for each other frame
 * the tiles are rewritten to be what they would be had it been laid from that one: the colour, and where the settings
 * have the picture say so the size, the thickness and the turn. Only their order stays, with what the picture laid out:
 * the squares of Blocks, and which way a Truchet's lines go.
 */
import { flowField } from './flow';
import type { Sampler } from './image';
import { channel, isLight, MOST_GROWN, scaleOf, TOO_SMALL, type DrawnTile, type Scene } from './mosaic';
import type { Live } from './movement';
import type { Settings } from './settings';
import { SHAPES } from './shapes';

export interface Passing {
  /** To be shown before any frame is: it has every stamp that one can ask for. Its tiles are rewritten by `see`. */
  readonly scene: Scene;
  /** Has the tiles be those of a frame, read by this. It is as many pixels across as the one the scene was laid from. */
  readonly see: (sample: Sampler) => readonly DrawnTile[];
}

/** `width` is that of the picture the scene was laid from, in its own pixels. */
export function passing(scene: Scene, settings: Settings, width: number): Passing {
  const { across, thickens } = scene;
  const { scaling, seed } = settings;
  const perTile = width / across;
  const down = scene.height / (scene.width / across);
  const light = isLight(scaling);
  const still = [...scene.tiles, ...scene.spare];
  const tiles = still.map((tile): Live => ({ ...tile }));
  /** Lines that are joined are not turned by a flow, though it may have chosen which way they were laid. */
  const turned = settings.flow === 'contours' && !SHAPES[settings.shape].joined;
  const grown = still.reduce((most, { laid }) => Math.max(most, laid?.own ?? 1), 1);

  return {
    scene: {
      ...scene,
      stamps: thickens?.stamps() ?? scene.stamps,
      tiles,
      spare: [],
      ...(light && !thickens && { grows: grown * MOST_GROWN }),
    },
    see(sample) {
      const field = turned ? flowField('contours', { sample, across, down, perTile, seed }) : undefined;
      for (let i = 0; i < tiles.length; i++) {
        const [now, own] = [tiles[i]!, still[i]!];
        const { x, y, size, chance, own: scaled, stamp, way } = own.laid!;
        const colour = sample(x * perTile, y * perTile, perTile * size);
        now.r = channel(colour.r + own.shade);
        now.g = channel(colour.g + own.shade);
        now.b = channel(colour.b + own.shade);
        now.a = colour.a;
        if (field) now.turn = own.turn! - (way ?? 0) + (field(x, y) ?? 0);
        if (!light || own.fixed) continue;
        const set = scaleOf(scaling, colour, () => 0) * chance;
        // What is too small for the file is not drawn either.
        const shown = set < TOO_SMALL ? 0 : set;
        if (thickens) {
          now.stamp = thickens.stampFor(stamp, set * scaled);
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
