/**
 * The movement as a video: each frame is drawn on a canvas of its own by the renderer the preview has, and encoded by
 * the browser. It gives way after every frame, so that the preview is still drawn and it can be called off.
 */
import { lengthOf, momentAt, type Route } from '../core/movement';
import { writeMp4, type Sample, type SoundTrack } from '../core/mp4';
import type { Surface, View } from './renderer';

/** Said where the browser has nothing to make a video with. */
export class CannotFilm extends Error {}
/** Said where it was called off. */
export class FilmStopped extends Error {}

export const RATE = 30;
export const framesOf = (route: Route): number => Math.round((lengthOf(route) / 1000) * RATE);

/**
 * How long after the start a frame is of, in milliseconds. One that does not loop ends on the last picture itself, though
 * there be no pause at it.
 */
export function elapsedOf(frame: number, route: Route): number {
  const ends = !route.loops && frame === framesOf(route) - 1;
  return ends ? lengthOf(route) : (frame * 1000) / RATE;
}
export const momentOf = (frame: number, route: Route): number => momentAt(elapsedOf(frame, route), route);

/**
 * How far into a clip a frame of its video is of, in seconds. Halfway through the frame's own time, so that a clip of as
 * many to a second has each once; and a little more, or one of twice as many would change just as it is looked at.
 */
export const clipTimeOf = (frame: number, start: number): number => start + (frame + 0.5) / RATE + 0.001;

/**
 * In bits to a second, for a square of 1080 pixels or less, and more for more. Thousands of small tiles all moving are
 * hard on it: at half of this they smear.
 */
const BITS = 12e6;
const bitsFor = ({ width, height }: { width: number; height: number }) =>
  Math.round(BITS * Math.max(1, (width * height) / 1080 ** 2));
/** How many frames apart a player can start from. */
const STARTS = 60;
/** How many frames may wait for the encoder, each of which is some megabytes. */
const WAITING = 4;

/** H.264 at its best first, and then as it is had on less. */
const CODECS = ['avc1.640028', 'avc1.4d0028', 'avc1.42e028'];

/** Lets whatever else is waiting be done first. A timer would do, but a browser holds those back. */
export const pause = () =>
  new Promise<void>((resolve) => {
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => {
      port1.close();
      resolve();
    };
    port2.postMessage(undefined);
  });

async function chooseCodec(size: { width: number; height: number }): Promise<VideoEncoderConfig> {
  if (typeof VideoEncoder === 'undefined') throw new CannotFilm();
  for (const codec of CODECS) {
    const config = { codec, ...size, bitrate: bitsFor(size), framerate: RATE, avc: { format: 'avc' as const } };
    const { supported } = await VideoEncoder.isConfigSupported(config).catch(() => ({ supported: false }));
    if (supported) return config;
  }
  throw new CannotFilm();
}

export async function makeFilm({
  view,
  frames,
  around = '#000000',
  draw,
  progress,
  stopped,
  sound,
}: {
  readonly view: View;
  /** How many frames there are. */
  readonly frames: number;
  /** The colour of what the mosaic leaves bare. */
  readonly around?: string | undefined;
  /** Draws a frame, counted from 0, and gives what it is drawn on. */
  readonly draw: (frame: number) => Surface | Promise<Surface>;
  /** How much of it is made, from 0 to 1. */
  readonly progress: (part: number) => void;
  readonly stopped: () => boolean;
  /** What is heard with it, encoded already. */
  readonly sound?: SoundTrack | undefined;
}): Promise<Uint8Array<ArrayBuffer>> {
  const { width, height } = view;
  const config = await chooseCodec({ width, height });
  // A video has nothing clear in it, so whatever is clear is laid on a colour.
  const canvas = new OffscreenCanvas(width, height);
  const context = canvas.getContext('2d', { alpha: false });
  if (!context) throw new Error('There is no canvas to make the video on.');

  const samples: Sample[] = [];
  let description: Uint8Array | undefined;
  let last = -1;
  let failed: Error | undefined;
  const encoder = new VideoEncoder({
    output(chunk, extra) {
      // The file says nothing of frames that are shown in another order than they are stored in.
      if (chunk.timestamp <= last) failed ??= new Error('The frames of the video came out of order.');
      last = chunk.timestamp;
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key' });
      const given = extra?.decoderConfig?.description;
      if (given) description = new Uint8Array(ArrayBuffer.isView(given) ? given.buffer.slice(given.byteOffset, given.byteOffset + given.byteLength) : given.slice(0)); // prettier-ignore
    },
    error: (error) => (failed ??= error),
  });
  const check = () => {
    if (stopped()) throw new FilmStopped();
    if (failed) throw failed;
  };
  try {
    encoder.configure(config);
    for (let i = 0; i < frames; i++) {
      const drawn = await draw(i);
      check();
      context.fillStyle = around;
      context.fillRect(0, 0, width, height);
      context.drawImage(drawn, 0, 0);
      const timing = { timestamp: Math.round((i * 1e6) / RATE), duration: Math.round(1e6 / RATE) };
      const frame = new VideoFrame(canvas, timing);
      encoder.encode(frame, { keyFrame: i % STARTS === 0 });
      frame.close();
      progress((i + 1) / frames);
      do {
        await pause();
        check();
      } while (encoder.encodeQueueSize > WAITING);
    }
    await encoder.flush();
    check();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (!description || samples.length !== frames) throw new Error('The encoder left some of the video out.');
  return writeMp4({ width, height, rate: RATE, samples, description, sound });
}
