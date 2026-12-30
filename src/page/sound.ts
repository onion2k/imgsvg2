/** The sound of the video, on the page: which files there are to hear, and what a worker makes of them. */
import { MOMENTS, type Stereo } from '../core/mixing';
import type { SoundTrack } from '../core/mp4';
import type { FromSound, Score, ToSound } from './sound.worker';

/** Whether there is anything to hear in a file: some, none, some that cannot be read, or a file too large to try. */
export type Audible = 'some' | 'none' | 'unread' | 'large';

/** The most that the page decodes itself, all at once and into memory: in bytes, and in seconds. */
export const MOST = { bytes: 50e6, seconds: 600 } as const;
/** How much is handed to the worker at once, in moments, so that the page does not stall. */
const PART = 480_000;

/** Something went wrong with the sound, or it was called off, which is no `reason`. */
export class NoSound extends Error {
  constructor(readonly reason: string | undefined) {
    super(reason ?? 'It was called off.');
  }
}

export interface Sound {
  /**
   * Finds out if there is anything to hear in a file that lasts so many seconds. It is known from then on. One that is
   * wanted whole is decoded at once, and is `some` only then.
   */
  open(file: File, lasts: number, whole?: boolean): Promise<Audible>;
  /** Lets go of every file but these. */
  keep(files: ReadonlySet<File>): void;
  /** What the worker knows a file by, once it is open. */
  key(file: File): number | undefined;
  /** Whether this browser can put sound in a file, which is not known until one is open. */
  readonly encodes: boolean | undefined;
  /** The sound as it is heard in the page, or nothing where there is none to hear. Another calls off the last. */
  mix(score: Score): Promise<Stereo | undefined>;
  /** The sound as it goes in a video: nothing where there is none to hear, or no way to write it. */
  track(score: Score): Promise<SoundTrack | undefined>;
  /** Calls that off. */
  cut(): void;
}

/** `failed` is told of a file whose sound could not be read after all. */
export function createSound(failed: (file: File) => void): Sound {
  let worker: Worker | undefined;
  let encodes: boolean | undefined;
  let ids = 0;
  const asked = new Map<number, { done: (message: FromSound) => void; refused: (error: NoSound) => void }>();
  const keys = new Map<File, number>();

  /** Begun with the first file, as most who come here have no sound at all. */
  const working = () => {
    if (worker) return worker;
    worker = new Worker(new URL('./sound.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data }: MessageEvent<FromSound>) => {
      const one = asked.get(data.id);
      asked.delete(data.id);
      if (data.type === 'unmade') one?.refused(new NoSound(data.reason));
      else one?.done(data);
    };
    worker.onerror = () => {
      for (const { refused } of asked.values()) refused(new NoSound('The sound could not be worked at.'));
      asked.clear();
    };
    return worker;
  };
  const post = (message: ToSound, transfer: Transferable[] = []) => working().postMessage(message, transfer);
  const ask = <T extends FromSound['type']>(type: T, message: (id: number) => ToSound) =>
    new Promise<Extract<FromSound, { type: T }>>((done, refused) => {
      const id = ++ids;
      asked.set(id, {
        done: (answer) => (answer.type === type ? done(answer as never) : refused(new NoSound('Another answer came.'))),
        refused,
      });
      post(message(id));
    });
  const tell = (numbers: readonly number[]) => {
    for (const [file, key] of keys) if (numbers.includes(key)) failed(file);
  };

  /** By the browser's own means, which take any file it plays but have to have the whole of it at once. */
  const decode = async (file: File, key: number): Promise<Audible> => {
    const bytes = await file.arrayBuffer();
    const all = await new OfflineAudioContext(2, 1, MOMENTS).decodeAudioData(bytes).catch(() => undefined);
    if (!all?.length) return 'unread';
    const { length } = all;
    for (let at = 0; at < length; at += PART) {
      // Taken away meanwhile.
      if (keys.get(file) !== key) return 'some';
      const [left, right] = [0, Math.min(1, all.numberOfChannels - 1)].map((channel) => {
        const side = new Float32Array(Math.min(PART, length - at));
        all.copyFromChannel(side, channel, at);
        return side;
      }) as [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>];
      post({ type: 'whole', key, length, at, left, right }, [left.buffer, right.buffer]);
      await new Promise((resolve) => setTimeout(resolve));
    }
    return 'some';
  };

  return {
    async open(file, lasts, whole = false) {
      const key = ++ids;
      keys.set(file, key);
      try {
        const opened = await ask('opened', (id) => ({ type: 'open', id, key, file }));
        encodes = opened.encodes;
        if (opened.hears === 'none' || (opened.hears === 'some' && !whole)) return opened.hears;
        if (file.size > MOST.bytes || !(lasts <= MOST.seconds)) return 'large';
        return await decode(file, key);
      } catch {
        return 'unread';
      }
    },
    keep(files) {
      for (const [file, key] of keys) {
        if (files.has(file)) continue;
        keys.delete(file);
        post({ type: 'close', key });
      }
    },
    key: (file) => keys.get(file),
    get encodes() {
      return encodes;
    },
    async mix(score) {
      if (!score.clips.size && !score.music) return undefined;
      const { mix, failed } = await ask('mixed', (id) => ({ type: 'mix', id, score }));
      tell(failed);
      return mix;
    },
    async track(score) {
      if (!score.clips.size && !score.music) return undefined;
      const { track, failed } = await ask('tracked', (id) => ({ type: 'track', id, score }));
      tell(failed);
      return track;
    },
    cut() {
      if (worker) post({ type: 'cut' });
    },
  };
}
