/**
 * A video file that the user handed over, as the browser's own player reads it. One player is for what is looked at, and
 * another is made to step through it for a video, so that neither has to wait for the other to come back to its place.
 */
import { readAs, shrunk, type Size } from '../draw/footage';
import { UnreadablePicture } from './load';

export interface Clip extends Size {
  readonly file: File;
  /** How long it is, in seconds. */
  readonly lasts: number;
  /** How large its frames are read. */
  readonly size: Size;
  /** What it shows at so many seconds, to be looked at. */
  still(seconds: number): Promise<ImageBitmap>;
  /** The same, for a video, which goes through them in order. */
  step(seconds: number): Promise<ImageBitmap>;
  /** Plays a part of it over and over until it is told to stop, giving each frame as it comes. */
  play(from: number, to: number, shown: (image: ImageBitmap) => void): () => void;
  /** Lets go of the file. */
  close(): void;
}

/** A few files are given no type, going by which system they are on. */
export const isClip = ({ type, name }: File): boolean =>
  type.startsWith('video/') || (!type && /\.(mp4|m4v|mov|webm|mkv|ogv)$/i.test(name));

/** How long the player is waited for before it is taken that nothing will come of it, in milliseconds. */
const PATIENCE = 20_000;
/** Farther than any clip goes. Sent there, a player finds the end of one that does not say how long it is. */
const FAR = 1e9;

function heard(player: HTMLVideoElement, event: string, wrong: () => Error): Promise<void> {
  return new Promise((resolve, reject) => {
    const over = new AbortController();
    const end = (by: () => void) => () => {
      clearTimeout(timer);
      over.abort();
      by();
    };
    const timer = setTimeout(
      end(() => reject(wrong())),
      PATIENCE,
    );
    player.addEventListener(event, end(resolve), { signal: over.signal });
    // The second is of one that has been let go of, which will never come to anything.
    for (const type of ['error', 'emptied'])
      player.addEventListener(
        type,
        end(() => reject(wrong())),
        { signal: over.signal },
      );
  });
}

export async function openClip(file: File): Promise<Clip> {
  const url = URL.createObjectURL(file);
  let closed = false;
  const wrong = () => new UnreadablePicture(`${file.name} is not a video this browser can play.`);
  const open = async () => {
    const player = document.createElement('video');
    player.muted = true;
    // Or a phone would play it over the whole screen.
    player.playsInline = true;
    player.preload = 'auto';
    const ready = heard(player, 'loadeddata', wrong);
    player.src = url;
    await ready;
    return player;
  };
  const leave = (player: HTMLVideoElement) => {
    player.pause();
    player.removeAttribute('src');
    player.load();
  };
  const goTo = async (player: HTMLVideoElement, seconds: number) => {
    if (closed) throw wrong();
    const there = heard(player, 'seeked', wrong);
    player.currentTime = seconds;
    await there;
  };

  let player: HTMLVideoElement;
  try {
    player = await open();
    // A file of sound alone plays too.
    if (!player.videoWidth || !player.videoHeight) throw wrong();
    if (!Number.isFinite(player.duration)) {
      await goTo(player, FAR);
      if (!Number.isFinite(player.duration)) throw wrong();
    }
  } catch (error) {
    URL.revokeObjectURL(url);
    throw error;
  }
  const { videoWidth: width, videoHeight: height, duration: lasts } = player;
  const size = readAs({ width, height });

  /** One after another: a player sent on before it has come to a place says only once that it is there. */
  let looking: Promise<unknown> = Promise.resolve();
  let stepper: Promise<HTMLVideoElement> | undefined;
  let stepping: Promise<unknown> = Promise.resolve();
  let stop = () => {};
  const clip: Clip = {
    file,
    width,
    height,
    lasts,
    size,
    still(seconds) {
      const next = looking.then(async () => {
        await goTo(player, seconds);
        return shrunk(player, size);
      });
      looking = next.catch(() => {});
      return next;
    },
    step(seconds) {
      // In turn as well: the last of a video that was called off may still be on its way.
      const next = stepping.then(async () => {
        const by = await (stepper ??= open());
        await goTo(by, seconds);
        return shrunk(by, size);
      });
      stepping = next.catch(() => {});
      return next;
    },
    play(from, to, shown) {
      stop();
      let on = true;
      let asked = 0;
      let reading = false;
      const again = () => {
        player.currentTime = from;
        // Refused where it is stopped before it has begun.
        player.play().catch(() => {});
      };
      const next = (_: number, { mediaTime }: { mediaTime: number }) => {
        if (!on) return;
        asked = player.requestVideoFrameCallback(next);
        if (mediaTime >= to) again();
        // One that comes while the last is still being read is left out, and the clip goes on in its own time.
        if (mediaTime >= to || reading) return;
        reading = true;
        shrunk(player, size)
          .then(
            (image) => (on ? shown(image) : image.close()),
            // A frame that cannot be read is as one left out.
            () => {},
          )
          .finally(() => (reading = false));
      };
      // Nobody sees it while the page is hidden, and it would go on without them.
      const seen = () => {
        if (document.hidden) player.pause();
        else player.play().catch(() => {});
      };
      stop = () => {
        on = false;
        player.pause();
        player.cancelVideoFrameCallback(asked);
        player.removeEventListener('ended', again);
        document.removeEventListener('visibilitychange', seen);
        stop = () => {};
      };
      player.addEventListener('ended', again);
      document.addEventListener('visibilitychange', seen);
      asked = player.requestVideoFrameCallback(next);
      void looking.then(() => {
        if (on) again();
      });
      return stop;
    },
    close() {
      if (closed) return;
      closed = true;
      stop();
      leave(player);
      stepper?.then(leave, () => {});
      URL.revokeObjectURL(url);
    },
  };
  return clip;
}
