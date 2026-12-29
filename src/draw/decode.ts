/**
 * The frames of an MP4 or a MOV by the browser's own decoder, one after another and each decoded once. Where the file or
 * what it is written in will not do, there are none, and whoever asked steps through the clip instead.
 */
import { readMp4, type Sample } from '../core/mp4read';
import { pixelReader, shrunk, type Frames, type Size } from './footage';

/** How much of the file is read at once, in bytes. */
const AT_ONCE = 1 << 22;
/** How many frames may wait to be decoded, and how many decoded, which a decoder has only so many of to give. */
const QUEUED = 8;
const DECODED = 3;

/** The file, read in large pieces as it is gone through. */
function reading(file: Blob) {
  const read = async (from: number, to: number) => new Uint8Array(await file.slice(from, to).arrayBuffer());
  let [start, piece] = [0, new Uint8Array(0)];
  const sample = async ({ at, size }: Sample) => {
    if (at < start || at + size > start + piece.length)
      [start, piece] = [at, await read(at, at + Math.max(size, AT_ONCE))];
    return piece.subarray(at - start, at - start + size);
  };
  return { read, sample };
}

/** `size` is how large each is to be, once it is upright. */
export async function decoded(file: Blob, size: Size): Promise<Frames | undefined> {
  if (typeof VideoDecoder === 'undefined') return undefined;
  const { read, sample } = reading(file);
  const reel = await readMp4(read, file.size);
  if (!reel) return undefined;
  const { codec, description, turn, samples } = reel;
  const config = { codec, description };
  const { supported } = await VideoDecoder.isConfigSupported(config).catch(() => ({ supported: false }));
  if (!supported) return undefined;

  const waiting: VideoFrame[] = [];
  const wrong: { error?: Error } = {};
  let ended = false;
  let wake = () => {};
  const decoder = new VideoDecoder({
    output(frame) {
      waiting.push(frame);
      wake();
    },
    error(error) {
      wrong.error = error;
      wake();
    },
  });
  decoder.ondequeue = () => wake();

  const pixels = pixelReader();
  const lying = turn % 180 ? { width: size.height, height: size.width } : size;
  let next = -1;
  let held: VideoFrame | undefined;
  let last: { of: VideoFrame; pixels: ReturnType<typeof pixels> } | undefined;

  /** Goes on until the frame after this time is decoded, or there are no more, and keeps the one before it. */
  const reach = async (time: number) => {
    if (next < 0) {
      // From the last that stands alone and is shown by then.
      next = samples.findLastIndex((one) => one.key && one.time <= time);
      next = Math.max(0, next);
      decoder.configure(config);
    }
    for (;;) {
      if (wrong.error) throw wrong.error;
      const first = waiting[0];
      if (first && first.timestamp <= time) {
        held?.close();
        held = waiting.shift();
      } else if (first || ended) return;
      else if (next < samples.length && decoder.decodeQueueSize < QUEUED && waiting.length < DECODED) {
        const one = samples[next++]!;
        const data = await sample(one);
        decoder.decode(new EncodedVideoChunk({ type: one.key ? 'key' : 'delta', timestamp: one.time, data }));
        if (next < samples.length) continue;
        decoder.flush().then(
          () => {
            ended = true;
            wake();
          },
          // Said to `error` already, or closed.
          () => {},
        );
      } else await new Promise<void>((resolve) => (wake = resolve));
    }
  };

  const frames: Frames = {
    async at(seconds) {
      await reach(seconds * 1e6);
      const frame = held ?? waiting[0];
      if (!frame) throw new Error('The clip has no frames.');
      // One may be on show for several of the video's.
      if (last?.of !== frame) last = { of: frame, pixels: pixels(await shrunk(frame, lying), turn) };
      return last.pixels;
    },
    close() {
      held?.close();
      for (const frame of waiting.splice(0)) frame.close();
      if (decoder.state !== 'closed') decoder.close();
    },
  };
  return frames;
}
