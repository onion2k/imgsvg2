/** The frame a video has, and where in it the mosaic goes. Apart from the video, as the page shows it too. */
import type { View } from './renderer';

export type FrameId = 'picture' | 'square' | 'tall' | 'wide';
export type FitId = 'fill' | 'whole';

/** The frames there are to choose, the first of which has the picture's own proportions. */
export const FRAMES: Record<FrameId, { readonly name: string; readonly width?: number; readonly height?: number }> = {
  picture: { name: 'As the picture' },
  square: { name: 'Square', width: 1080, height: 1080 },
  tall: { name: 'Tall', width: 1080, height: 1920 },
  wide: { name: 'Wide', width: 1920, height: 1080 },
};

const LONGEST = 1080;
/** An encoder takes nothing smaller. */
const SHORTEST = 16;

interface Size {
  readonly width: number;
  readonly height: number;
}

/** How large the video is, in the even numbers it has to be in, and how the mosaic is looked at in it. */
export function framing(scene: Size, frame: FrameId = 'picture', fit: FitId = 'fill'): View {
  const { width, height } = FRAMES[frame];
  if (width && height) {
    const [across, down] = [width / scene.width, height / scene.height];
    return placed({ width, height }, scene, fit === 'fill' ? Math.max(across, down) : Math.min(across, down));
  }
  const scale = LONGEST / Math.max(scene.width, scene.height);
  const even = (length: number) => Math.max(SHORTEST, 2 * Math.round((length * scale) / 2));
  const own = { width: even(scene.width), height: even(scene.height) };
  // Made up to a pixel larger where that is what it takes to leave no line bare. A sliver has the rest left black.
  const across = own.width / scene.width;
  const down = own.height / scene.height;
  const [least, most] = [Math.min(across, down), Math.max(across, down)];
  const fills = most * Math.min(scene.width, scene.height) <= SHORTEST && most > least ? least : most;
  return placed(own, scene, fills);
}

/** In the middle, at this scale. */
const placed = ({ width, height }: Size, scene: Size, scale: number): View => ({
  width,
  height,
  scale,
  x: Math.round((width - scene.width * scale) / 2),
  y: Math.round((height - scene.height * scale) / 2),
});

/** What of the mosaic such a frame keeps, in hundredths of its width and height, or nothing where that is all of it. */
export function kept(scene: Size, frame: FrameId, fit: FitId): (Size & { left: number; top: number }) | undefined {
  if (frame === 'picture' || fit === 'whole') return undefined;
  const { width, height, scale, x, y } = framing(scene, frame, fit);
  const [across, down] = [scene.width * scale, scene.height * scale];
  // A pixel of the video either way is no cut.
  if (across - width < 1 && down - height < 1) return undefined;
  const part = (length: number, of: number) => Math.min(100, (100 * length) / of);
  return {
    left: part(Math.abs(x), across),
    top: part(Math.abs(y), down),
    width: part(width, across),
    height: part(height, down),
  };
}
