/**
 * The sound of a clip by the browser's own decoder, only as much of it as is wanted, and that of a video by its encoder.
 * Where the file or what it is written in will not do, whoever asked has it read by other means or does without.
 */
import { asStereo, MOMENTS, resampled, type Sound, type Stereo } from '../core/mixing';
import { PIECE, type SoundTrack } from '../core/mp4';
import { readSound, type Sample, type SoundReel } from '../core/mp4read';

/** How far apart two pieces may lie in the file to be read as one, in bytes: a frame or two of a small picture. */
const NEAR = 1 << 16;
/** How many pieces before what is wanted are decoded for it to begin rightly. */
const BEFORE = 2;
const CODEC = 'mp4a.40.2';
/** In bits to a second. */
const BITRATE = 192_000;
/** How many moments are encoded at once. */
const AT_ONCE = 1 << 14;

const readOf = (file: Blob) => async (from: number, to: number) =>
  new Uint8Array(await file.slice(from, to).arrayBuffer());

/** Where the sound of a file is, `none` where it surely has none, and nothing where it cannot be read here. */
export async function reelOf(file: Blob): Promise<SoundReel | 'none' | undefined> {
  const reel = await readSound(readOf(file), file.size);
  if (!reel || reel === 'none') return reel;
  if (!reel.samples.length) return 'none';
  if (typeof AudioDecoder === 'undefined') return undefined;
  const { codec, description, rate: sampleRate, channels: numberOfChannels } = reel;
  const config = { codec, description, sampleRate, numberOfChannels };
  const { supported } = await AudioDecoder.isConfigSupported(config).catch(() => ({ supported: false }));
  return supported ? reel : undefined;
}

/** The pieces, those that lie near each other in the file read together, as each picture between them is far larger. */
async function piecesOf(file: Blob, samples: readonly Sample[]): Promise<Uint8Array<ArrayBuffer>[]> {
  const read = readOf(file);
  const pieces: Uint8Array<ArrayBuffer>[] = [];
  for (let i = 0; i < samples.length;) {
    const { at } = samples[i]!;
    let [end, next] = [at + samples[i]!.size, i + 1];
    for (; next < samples.length; next++) {
      const one = samples[next]!;
      if (one.at < at || one.at - end > NEAR) break;
      end = Math.max(end, one.at + one.size);
    }
    const bytes = await read(at, end);
    for (; i < next; i++) pieces.push(bytes.subarray(samples[i]!.at - at, samples[i]!.at - at + samples[i]!.size));
  }
  return pieces;
}

/** The sound of a clip between two times in it, in seconds. Before the file begins and after it ends there is none. */
export async function decodedSound(file: Blob, reel: SoundReel, from: number, to: number): Promise<Sound> {
  const { codec, description, rate, channels, samples } = reel;
  const first = Math.max(0, samples.findLastIndex(({ time }) => time <= from * 1e6) - BEFORE);
  const last = samples.findIndex(({ time }) => time >= to * 1e6);
  // One more than is wanted, or what is worked out at the end would be cut short.
  const wanted = samples.slice(first, last < 0 ? undefined : last + 1);
  const pieces = await piecesOf(file, wanted);

  const got: { time: number; rate: number; sides: Float32Array<ArrayBuffer>[] }[] = [];
  const wrong: { error?: Error } = {};
  const decoder = new AudioDecoder({
    output(data) {
      const { numberOfFrames, numberOfChannels, sampleRate, timestamp } = data;
      const sides = Array.from({ length: numberOfChannels }, (_, planeIndex) => {
        const side = new Float32Array(numberOfFrames);
        data.copyTo(side, { planeIndex, format: 'f32-planar' });
        return side;
      });
      got.push({ time: timestamp, rate: sampleRate, sides });
      data.close();
    },
    error: (error) => (wrong.error = error),
  });
  try {
    decoder.configure({ codec, description, sampleRate: rate, numberOfChannels: channels });
    wanted.forEach(({ time }, i) =>
      decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: time, data: pieces[i]! })),
    );
    await decoder.flush();
  } catch (error) {
    // What the decoder says of it is nearer to the cause.
    throw wrong.error ?? error;
  } finally {
    if (decoder.state !== 'closed') decoder.close();
  }
  const [begins, end] = [got[0], got.at(-1)];
  if (!begins || !end) throw new Error('The clip has no sound to decode.');

  // What comes out can have twice the moments to a second that the file says.
  const its = begins.rate;
  const start = Math.round((begins.time / 1e6) * its);
  const placeOf = ({ time }: { time: number }) => Math.round((time / 1e6) * its) - start;
  const long = placeOf(end) + end.sides[0]!.length;
  const sides = begins.sides.map((_, i) => {
    const whole = new Float32Array(long);
    for (const one of got) whole.set(one.sides[i] ?? one.sides[0]!, Math.max(0, placeOf(one)));
    return whole;
  });
  const { left, right } = asStereo(sides);
  // What the file has before its beginning is only there to begin from.
  const opens = Math.max(0, Math.ceil((start * MOMENTS) / its));
  const closes = Math.max(opens, Math.floor(((start + long) * MOMENTS) / its));
  const ready = (side: Float32Array<ArrayBuffer>) => resampled(side, its, start, opens, closes - opens);
  const both = ready(left);
  return {
    left: both,
    right: right === left ? both : ready(right),
    from: opens,
    // Where there is more of it in the file, it does not end here.
    ends: last < 0 || last + 1 >= samples.length ? closes : Infinity,
  };
}

const setting: AudioEncoderConfig = { codec: CODEC, sampleRate: MOMENTS, numberOfChannels: 2, bitrate: BITRATE };

/** Whether this browser can write the sound of a video at all. */
export async function canEncode(): Promise<boolean> {
  if (typeof AudioEncoder === 'undefined') return false;
  const { supported } = await AudioEncoder.isConfigSupported(setting).catch(() => ({ supported: false }));
  return supported ?? false;
}

/** All of it encoded, with as much silence after it as is asked for. */
async function encoded({ left, right }: Stereo, after: number, stopped: () => boolean) {
  const pieces: Uint8Array[] = [];
  let description: Uint8Array | undefined;
  const wrong: { error?: Error } = {};
  const encoder = new AudioEncoder({
    output(chunk, extra) {
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      pieces.push(data);
      const given = extra?.decoderConfig?.description;
      if (given) description = ArrayBuffer.isView(given) ? new Uint8Array(given.buffer, given.byteOffset, given.byteLength).slice() : new Uint8Array(given).slice(); // prettier-ignore
    },
    error: (error) => (wrong.error = error),
  });
  try {
    encoder.configure(setting);
    const length = left.length + after;
    for (let at = 0; at < length; at += AT_ONCE) {
      const many = Math.min(AT_ONCE, length - at);
      const data = new Float32Array(many * 2);
      data.set(left.subarray(at, at + many));
      data.set(right.subarray(at, at + many), many);
      const part = new AudioData({
        format: 'f32-planar',
        sampleRate: MOMENTS,
        numberOfChannels: 2,
        numberOfFrames: many,
        timestamp: Math.round((at / MOMENTS) * 1e6),
        data,
      });
      encoder.encode(part);
      part.close();
      while (encoder.encodeQueueSize > 16) {
        await new Promise<void>((resolve) => encoder.addEventListener('dequeue', () => resolve(), { once: true }));
        if (wrong.error) throw wrong.error;
      }
      if (stopped()) return undefined;
    }
    await encoder.flush();
  } catch (error) {
    throw wrong.error ?? error;
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (!description || !pieces.length) throw new Error('The encoder gave no sound.');
  return { pieces, description };
}

/** The most an encoder is looked for to be behind, in moments. */
const LATEST = 6000;

/**
 * How many moments this browser's encoder puts before what it is given, which it does not say. A short tone is encoded and
 * decoded, and found where it fits best.
 */
async function measureDelay(): Promise<number> {
  const [at, long] = [MOMENTS / 4, MOMENTS / 20];
  const tone = new Float32Array(MOMENTS / 2);
  for (let i = 0; i < long; i++) tone[at + i] = 0.8 * Math.sin((2 * Math.PI * 1000 * i) / MOMENTS);
  const { pieces, description } = (await encoded({ left: tone, right: tone }, LATEST, () => false))!;
  const back = new Float32Array(tone.length + LATEST * 2);
  let filled = 0;
  const decoder = new AudioDecoder({
    output(data) {
      const side = new Float32Array(data.numberOfFrames);
      data.copyTo(side, { planeIndex: 0, format: 'f32-planar' });
      back.set(side.subarray(0, Math.max(0, back.length - filled)), Math.min(filled, back.length));
      filled += side.length;
      data.close();
    },
    error() {},
  });
  try {
    decoder.configure({ codec: CODEC, description, sampleRate: MOMENTS, numberOfChannels: 2 });
    pieces.forEach((data, i) =>
      decoder.decode(new EncodedAudioChunk({ type: 'key', timestamp: Math.round((i * PIECE * 1e6) / MOMENTS), data })),
    );
    await decoder.flush();
  } finally {
    if (decoder.state !== 'closed') decoder.close();
  }
  let [best, delay] = [0, 0];
  for (let late = 0; late < LATEST; late++) {
    let sum = 0;
    for (let i = 0; i < long; i++) sum += back[at + late + i]! * tone[at + i]!;
    if (sum > best) [best, delay] = [sum, late];
  }
  return delay;
}
/** What nearly every AAC encoder puts before the sound, for where that cannot be measured. */
const USUAL = 2112;
let measured: Promise<number> | undefined;
const delayOf = () => (measured ??= measureDelay().catch(() => USUAL));

/** The sound of a video as its file holds it, or nothing once it is called off. */
export async function soundTrack(mix: Stereo, stopped: () => boolean): Promise<SoundTrack | undefined> {
  const delay = await delayOf();
  const { length } = mix.left;
  const made = await encoded(mix, delay + PIECE, stopped);
  if (!made) return undefined;
  const wanted = made.pieces.slice(0, Math.ceil((delay + length) / PIECE));
  // All in one, so that it is handed over as one.
  const all = new Uint8Array(wanted.reduce((sum, piece) => sum + piece.length, 0));
  let at = 0;
  const samples = wanted.map((piece) => {
    all.set(piece, at);
    return all.subarray(at, (at += piece.length));
  });
  return { samples, description: made.description, rate: MOMENTS, channels: 2, delay, length };
}
