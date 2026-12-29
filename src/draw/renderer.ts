/**
 * What a renderer is: something that is shown a scene and then looks at it from wherever it is told. Both renderers are
 * held to this, so that whoever drives them need not know which one it has, and falling back is only a matter of making
 * the other. What they must agree on beyond the types, such as what of the scene is in sight, is here too.
 */
import type { Window } from '../core/looking';
import type { Scene } from '../core/mosaic';
import type { Sheet } from './sheet';

export interface View {
  /** The size of the canvas, in device pixels. */
  readonly width: number;
  readonly height: number;
  /** Canvas pixels are mosaic pixels times this, plus (x, y). */
  readonly scale: number;
  readonly x: number;
  readonly y: number;
  /** Canvas pixels to stay within, where that is less than all the mosaic is on. */
  readonly within?: Edges;
  /** Whether it is a moving camera's, under which a letter must not step from one whole pixel to the next. */
  readonly moving?: boolean;
  /** Pictures that are to be laid over it at some time, which are made ready. The rest are let go of. */
  readonly sheets?: readonly Sheet[] | undefined;
  /** One laid over all of the mosaic, so far from nothing to all there is to see, and as it is seen through a window. */
  readonly over?: { readonly sheet: Sheet; readonly part: number; readonly window: Window } | undefined;
}

export interface Renderer {
  show(scene: Scene): void;
  /** Puts other tiles in place of the scene's own, of the same stamps. It is quick, for tiles that are moving. */
  move(tiles: Scene['tiles']): void;
  /** Draws the scene as it is seen from here. */
  look(view: View): void;
  dispose(): void;
  /**
   * Where it draws with something that can be lost, loses it, for a test, and says how to give it back. Nothing where
   * it has nothing to lose.
   */
  lose?(): (() => void) | undefined;
}

/** Thrown in making a renderer on a context that is lost, which may yet be given back and so is no reason to give up. */
export class LostContext extends Error {
  constructor() {
    super('The graphics context is lost.');
  }
}

export type Surface = HTMLCanvasElement | OffscreenCanvas;

export interface Edges {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/** The mosaic's own rectangle in canvas pixels. The SVG shows nothing outside it, so neither may a renderer. */
export function edgesOf(scene: Pick<Scene, 'width' | 'height'>, { scale, x, y, within }: View): Edges {
  const whole = { left: x, top: y, right: x + scene.width * scale, bottom: y + scene.height * scale };
  if (!within) return whole;
  return {
    left: Math.max(whole.left, within.left),
    top: Math.max(whole.top, within.top),
    right: Math.min(whole.right, within.right),
    bottom: Math.min(whole.bottom, within.bottom),
  };
}

/** Where all of a sheet goes, in canvas pixels, for what is seen of it through the window to be on the mosaic. */
export function placeOver(
  { width, height }: Pick<Scene, 'width' | 'height'>,
  { scale, x, y }: View,
  window: Window,
): { readonly x: number; readonly y: number; readonly width: number; readonly height: number } {
  const [across, down] = [width * scale, height * scale];
  const { nearer } = window;
  return {
    x: x - across * window.x * (nearer - 1),
    y: y - down * window.y * (nearer - 1),
    width: across * nearer,
    height: down * nearer,
  };
}

/**
 * Whether anything of a tile can show. `reach` is how far its stamp goes from the tile's centre at a scale of 1, in any
 * direction, so that a turned tile need not be worked out.
 */
export function inSight(
  tile: { readonly x: number; readonly y: number; readonly scale: number },
  reach: number,
  view: View,
  edges: Edges,
): boolean {
  const x = tile.x * view.scale + view.x;
  const y = tile.y * view.scale + view.y;
  const r = reach * tile.scale * view.scale;
  return (
    x + r > Math.max(0, edges.left) &&
    y + r > Math.max(0, edges.top) &&
    x - r < Math.min(view.width, edges.right) &&
    y - r < Math.min(view.height, edges.bottom)
  );
}

/** An alpha this near to whole is written as whole in the file, so it is drawn as whole. */
export const solidAlpha = (a: number): number => (a > 0.995 ? 1 : a);

/** Setting a canvas's size empties it and costs memory anew, so it is done only when the size has changed. */
export function fitSurface(surface: Surface, { width, height }: View): void {
  if (surface.width !== width) surface.width = width;
  if (surface.height !== height) surface.height = height;
}
