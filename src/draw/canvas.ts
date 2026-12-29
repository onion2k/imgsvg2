/**
 * Draws a scene with the 2D canvas, the way the browser itself draws the SVG: every tile is filled from its outline
 * afresh at each view, so it is sharp at any zoom. It is what is used where WebGL2 is not to be had.
 */
import { narrowing, type Scene } from '../core/mosaic';
import { tidy } from '../core/outline';
import {
  edgesOf,
  fitSurface,
  inSight,
  placeOver,
  solidAlpha,
  type Edges,
  type Renderer,
  type Surface,
  type View,
} from './renderer';
import { drawSheet, keeping } from './sheet';
import { readyStamp, type ReadyStamp } from './stamp2d';

/** What a tile that lies flat is put through, which is nothing. */
const FLAT = [1, 0, 0, 1] as const;

/**
 * How far a letter is turned under a camera that moves, in radians, which is not to be seen. One that is quite upright
 * the browser stands on whole pixels, from each of which it would step to the next.
 */
const ASKEW = 1e-3;

export function canvasRenderer(surface: Surface): Renderer {
  // Either kind of canvas gives the same context, which the types of the two together do not say.
  const context = (surface as OffscreenCanvas).getContext('2d');
  if (!context) throw new Error('This canvas cannot be drawn on in 2D.');
  let scene: Scene | undefined;
  let stamps: ReadyStamp[] = [];
  let fills: string[] = [];
  /** Where each tile goes, rounded as the file rounds it: a letter's baseline lands on one pixel or the next by it. */
  let places = new Float64Array(0);
  const sheets = keeping(drawSheet);

  const put = (tiles: Scene['tiles']) => {
    fills = tiles.map(({ r, g, b }) => `rgb(${r} ${g} ${b})`);
    if (places.length < tiles.length * 2) places = new Float64Array(tiles.length * 2);
    tiles.forEach(({ x, y }, i) => {
      places[i * 2] = Number(tidy(x));
      places[i * 2 + 1] = Number(tidy(y));
    });
  };

  const drawTiles = ({ tiles, background }: Scene, view: View, edges: Edges) => {
    if (background) {
      context.fillStyle = background;
      context.fillRect(edges.left, edges.top, edges.right - edges.left, edges.bottom - edges.top);
    }
    for (let i = 0; i < tiles.length; i++) {
      const tile = tiles[i]!;
      const stamp = stamps[tile.stamp]!;
      if (!inSight(tile, stamp.reach, view, edges)) continue;
      const askew = view.moving && stamp.baseline !== undefined ? ASKEW : 0;
      const turn = ((Math.round((tile.turn ?? 0) * 10) / 10) * Math.PI) / 180 + askew;
      const size = Number(tidy(tile.scale)) * view.scale;
      const [cos, sin] = [Math.cos(turn) * size, Math.sin(turn) * size];
      // Turned first, and then narrowed the way it is turning over.
      const [a, b, c, d] = tile.tip ? narrowing(tile.tip) : FLAT;
      context.setTransform(
        a * cos + c * sin,
        b * cos + d * sin,
        c * cos - a * sin,
        d * cos - b * sin,
        places[i * 2]! * view.scale + view.x,
        places[i * 2 + 1]! * view.scale + view.y,
      );
      context.fillStyle = fills[i]!;
      stamp.draw(context, solidAlpha(tile.a), size);
    }
  };

  return {
    show(next) {
      scene = next;
      stamps = next.stamps.map((stamp) => readyStamp(context, stamp));
      put(next.tiles);
    },
    move(tiles) {
      if (!scene) return;
      scene = { ...scene, tiles };
      put(tiles);
    },
    look(view: View) {
      fitSurface(surface, view);
      context.setTransform(1, 0, 0, 1, 0, 0);
      context.clearRect(0, 0, view.width, view.height);
      sheets.keep(view.sheets ?? []);
      if (!scene) return;
      const { over } = view;
      const edges = edgesOf(scene, view);
      const clip = () => {
        context.save();
        context.beginPath();
        context.rect(edges.left, edges.top, edges.right - edges.left, edges.bottom - edges.top);
        context.clip();
      };
      // Covered all over, its tiles are not to be seen.
      if (!over || over.part < 1) {
        clip();
        drawTiles(scene, view, edges);
        context.restore();
      }
      if (!over) return;
      // So much of the tiles is taken away, clear or not, and as much of the picture put in its place.
      context.globalCompositeOperation = 'destination-out';
      context.globalAlpha = over.part;
      context.fillStyle = '#000';
      context.fillRect(0, 0, view.width, view.height);
      clip();
      context.globalCompositeOperation = 'lighter';
      context.globalAlpha = over.part;
      context.imageSmoothingQuality = 'medium';
      const { x, y, width, height } = placeOver(scene, view, over.window);
      context.drawImage(sheets.get(over.sheet), x, y, width, height);
      context.restore();
      context.globalCompositeOperation = 'source-over';
      context.globalAlpha = 1;
    },
    dispose() {
      sheets.keep([]);
      scene = undefined;
      stamps = [];
      fills = [];
      places = new Float64Array(0);
    },
  };
}
