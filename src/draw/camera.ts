/** The camera: closer in on a place in the picture than whatever looks at it, on the page and in the video alike. */
import type { Spot } from '../core/idle';
import { WHOLE, type Window } from '../core/looking';
import { edgesOf, type View } from './renderer';

export type CameraId = 'still' | 'back' | 'in' | 'drift';

export const CAMERAS: Record<CameraId, string> = {
  still: 'Still',
  back: 'Pull back',
  in: 'Push in',
  drift: 'Drift',
};

export const CLOSE = { min: 1.5, max: 8, step: 0.1, usual: 4 } as const;

export interface Camera {
  readonly how: CameraId;
  /** How many times nearer its close-up is than the whole. */
  readonly close: number;
  readonly spot: Spot;
}

interface Size {
  readonly width: number;
  readonly height: number;
}

/** How far a drift goes, in widths and heights of what the frame keeps, where there is so much room. */
const DRIFTS = { x: 0.4, y: 0.22 };

/** What a frame keeps of the mosaic, in hundredths, or all of it. */
type Keeps = (Size & { readonly left: number; readonly top: number }) | undefined;

/** Where a camera is at one time: at this part of its way, from 0 to 1. */
export type Aim = Camera & { readonly part: number };

/**
 * What a camera sees of the whole: how many times nearer it is, and the place that stays where it is as it goes nearer,
 * from 0 to 1 along the mosaic. Of all places, that is the one that brings the spot to the middle of the close-up, or as
 * near as the edge of what the frame keeps allows, so that the edge is never met on the way.
 */
export function windowOf({ how, close, spot, part }: Aim, keeps: Keeps): Window {
  if (how === 'still' || close <= 1) return WHOLE;
  const { left, top, width, height } = keeps ?? { left: 0, top: 0, width: 100, height: 100 };
  const about = (at: number, drifts: number, from: number, length: number) => {
    const half = 0.5 / close;
    const within = (place: number) => Math.min(1 - half, Math.max(half, place));
    const start = within((at - from) / length);
    // Towards the side with more room, or from a corner it would go nowhere.
    const end = within(start + (start > 0.5 ? -drifts : drifts));
    const middle = how === 'drift' ? start + (end - start) * part : start;
    return from + (length * (middle - half)) / (1 - 1 / close);
  };
  return {
    x: about(spot.x, DRIFTS.x, left / 100, width / 100),
    y: about(spot.y, DRIFTS.y, top / 100, height / 100),
    nearer: close ** (how === 'back' ? 1 - part : how === 'in' ? part : 1),
  };
}

/**
 * The view as the camera has it, where it goes closer on the tiles themselves. It draws nothing where the mosaic was not
 * already, so that the bars beside it stay bars.
 */
export function through(view: View, size: Size, keeps: Keeps, camera: Camera, part: number): View {
  if (camera.how === 'still') return view;
  const { x, y, nearer } = windowOf({ ...camera, part }, keeps);
  return {
    ...view,
    scale: view.scale * nearer,
    x: view.x - x * size.width * view.scale * (nearer - 1),
    y: view.y - y * size.height * view.scale * (nearer - 1),
    within: edgesOf(size, view),
    moving: true,
  };
}
