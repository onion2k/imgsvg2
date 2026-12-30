/** The worker that reads the sound of clips, mixes that of a video and encodes it, so that nothing else waits for it. */
import { mixing, momentsOf, type Heard, type Sound, type Stereo } from '../core/mixing';
import type { SoundTrack } from '../core/mp4';
import type { SoundReel } from '../core/mp4read';
import { pause } from '../draw/film';
import { canEncode, decodedSound, reelOf, soundTrack } from '../draw/sound';

/** What a video is to sound like. A file is known by a number, once it has been opened under it. */
export interface Score {
  /** In seconds. */
  readonly length: number;
  readonly heard: readonly Heard[];
  /** What each picture that is a clip is heard by, and how loud, from 0 to 1. */
  readonly clips: ReadonlyMap<number, { readonly key: number; readonly volume: number }>;
  readonly music?: { readonly key: number; readonly start: number; readonly volume: number } | undefined;
}
/** Whether a file has sound: some, none at all, or none that can be told of here, for the page to try. */
export type Hears = 'some' | 'none' | 'unsure';

export type ToSound =
  | { type: 'open'; id: number; key: number; file: Blob }
  /** Part of what the page decoded itself, to be put where it goes in the whole. */
  | { type: 'whole'; key: number; length: number; at: number; left: Float32Array<ArrayBuffer>; right: Float32Array<ArrayBuffer> } // prettier-ignore
  | { type: 'close'; key: number }
  /** Only the newest of each is gone on with. */
  | { type: 'mix' | 'track'; id: number; score: Score }
  | { type: 'cut' };

export type FromSound =
  | { type: 'opened'; id: number; hears: Hears; encodes: boolean }
  /** With nothing where there is nothing to hear, and what could not be read after all. */
  | { type: 'mixed'; id: number; mix: Stereo | undefined; failed: readonly number[] }
  | { type: 'tracked'; id: number; track: SoundTrack | undefined; failed: readonly number[] }
  /** It was called off, or another took its place, or something went wrong. */
  | { type: 'unmade'; id: number; reason?: string };

// The types here are the page's, which know nothing of a worker's own scope.
const scope = self as unknown as {
  onmessage: (event: MessageEvent<ToSound>) => void;
  postMessage(message: FromSound, transfer?: Transferable[]): void;
};

interface Known {
  readonly file: Blob;
  readonly reel: SoundReel | undefined;
  /** What of it has been decoded, and up to where that will do. */
  sound?: { readonly from: number; readonly to: number; readonly of: Sound } | undefined;
}
const files = new Map<number, Known>();
/** The newest of each that was asked for. */
const newest = { mix: 0, track: 0 };

/** How much more than is wanted is decoded at each end, in seconds, for Start and Length to move by. */
const SPARE = 1;

async function soundFor(known: Known, from: number, to: number): Promise<Sound | undefined> {
  const { sound, reel, file } = known;
  if (sound && sound.from <= from && sound.to >= to) return sound.of;
  if (!reel) return undefined;
  const [first, last] = [Math.max(0, from - SPARE), to + SPARE];
  known.sound = { from: first, to: last, of: await decodedSound(file, reel, first, last) };
  return known.sound.of;
}

/** The whole of it mixed, or nothing where there is nothing to hear. It leaves off, giving `cut`, once it is not wanted. */
async function mixed({ length, heard, clips, music }: Score, wanted: () => boolean) {
  const failed: number[] = [];
  const sounds = new Map<number, Sound>();
  const volumes = new Map<number, number>();
  for (const [picture, { key, volume }] of clips) {
    const known = files.get(key);
    const its = heard.filter((one) => one.picture === picture);
    if (!known || !volume || !its.length) continue;
    const from = Math.max(0, Math.min(...its.map(({ source }) => source)));
    const to = Math.max(...its.map(({ source, lasts }) => source + lasts));
    try {
      const sound = await soundFor(known, from, to);
      if (sound) sounds.set(picture, sound);
      volumes.set(picture, volume);
    } catch {
      failed.push(key);
    }
    if (!wanted()) return 'cut';
  }
  const tune = music?.volume ? files.get(music.key)?.sound?.of : undefined;
  if (!sounds.size && !tune) return { mix: undefined, failed };
  const work = mixing({
    length: momentsOf(length),
    heard,
    sounds,
    volumes,
    music: tune && { sound: tune, start: music!.start, volume: music!.volume },
  });
  for (;;) {
    const { done, value } = work.next();
    if (done) return { mix: value, failed };
    await pause();
    if (!wanted()) return 'cut';
  }
}

async function handle(message: ToSound): Promise<void> {
  switch (message.type) {
    case 'open': {
      const { id, key, file } = message;
      const reel = await reelOf(file).catch(() => undefined);
      files.set(key, { file, reel: reel === 'none' ? undefined : reel });
      const hears = reel === 'none' ? 'none' : reel ? 'some' : 'unsure';
      scope.postMessage({ type: 'opened', id, hears, encodes: await canEncode() });
      return;
    }
    case 'whole': {
      const { key, length, at, left, right } = message;
      const known = files.get(key);
      if (!known) return;
      known.sound ??= {
        from: 0,
        to: Infinity,
        of: { left: new Float32Array(length), right: new Float32Array(length), from: 0, ends: length },
      };
      known.sound.of.left.set(left, at);
      known.sound.of.right.set(right, at);
      return;
    }
    case 'close':
      files.delete(message.key);
      return;
    case 'cut':
      newest.track = 0;
      return;
    case 'mix':
    case 'track': {
      const { type, id, score } = message;
      newest[type] = id;
      const wanted = () => newest[type] === id;
      const made = await mixed(score, wanted);
      if (made === 'cut') {
        scope.postMessage({ type: 'unmade', id });
        return;
      }
      const { mix, failed } = made;
      if (type === 'mix') {
        scope.postMessage({ type: 'mixed', id, mix, failed }, mix ? [mix.left.buffer, mix.right.buffer] : []);
        return;
      }
      const track = mix && (await canEncode()) ? await soundTrack(mix, () => !wanted()) : undefined;
      if (wanted()) scope.postMessage({ type: 'tracked', id, track, failed });
      else scope.postMessage({ type: 'unmade', id });
    }
  }
}

scope.onmessage = ({ data }) => {
  handle(data).catch((error: unknown) => {
    if ('id' in data) scope.postMessage({ type: 'unmade', id: data.id, reason: String(error) });
  });
};
