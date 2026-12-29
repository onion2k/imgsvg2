/**
 * What there is to see so long after the start: which moment it is, what the tiles do as they stand, and how far the
 * camera has come. The page plays by it and the video is made by it, so that the two cannot differ.
 */
import { timesRound, type IdleId, type Spot } from '../core/idle';
import { lengthOf, momentAt, type Route } from '../core/movement';
import { CLOSE, type Camera, type CameraId } from './camera';

/** What is chosen, for all of the video. */
export interface Staging {
  readonly idle: IdleId;
  /** From 0 to 1. */
  readonly strength: number;
  readonly camera: CameraId;
  readonly close: number;
  /** What the camera is nearest to, and rings go out from. */
  readonly spot: Spot;
}

export const UNSTAGED: Staging = {
  idle: 'none',
  strength: 0.4,
  camera: 'still',
  close: CLOSE.usual,
  spot: { x: 0.5, y: 0.5 },
};

/** What there is of it at one time. */
export interface Stage {
  readonly moment: number;
  readonly idle?: { readonly how: IdleId; readonly much: number; readonly phase: number; readonly spot: Spot };
  readonly camera?: Camera & { readonly part: number };
}

/** How long what the tiles do takes to come in, and to go again where there is an end, in milliseconds. */
const FADES = 500;

/** `since` is how long it has been played for, where it was begun in the middle. */
export function stageAt(
  elapsed: number,
  route: Route,
  { idle, strength, camera, close, spot }: Staging,
  since = Infinity,
): Stage {
  const length = lengthOf(route);
  const part = elapsed / length;
  // What loops is as strong all the way, or it would not close.
  const left = route.loops ? Infinity : length - elapsed;
  const much = strength * Math.max(0, Math.min(1, since / FADES, left / FADES));
  return {
    moment: momentAt(elapsed, route),
    ...(idle !== 'none' && much > 0
      ? { idle: { how: idle, much, phase: part * timesRound(idle, length / 1000), spot } }
      : {}),
    // There and back in a loop, and one way where it ends, easing at both ends.
    ...(camera === 'still'
      ? {}
      : { camera: { how: camera, close, spot, part: (1 - Math.cos((route.loops ? 2 : 1) * Math.PI * part)) / 2 } }),
  };
}
