/**
 * Writes an MP4 of one H.264 track, and one of AAC where there is sound, and nothing else: frames of one length, in the
 * order they are shown. It is the least that players ask for, so that no library is needed for it.
 */

export interface Sample {
  readonly data: Uint8Array;
  /** Whether it stands alone, so that a player can start from it. */
  readonly key: boolean;
}

/** Sound as an encoder gives it: pieces of 1024 moments each. */
export interface SoundTrack {
  readonly samples: readonly Uint8Array[];
  /** What the decoder is set up with: the encoder's own record. */
  readonly description: Uint8Array;
  /** Moments to a second. */
  readonly rate: number;
  readonly channels: number;
  /** How many moments the encoder put before the sound begins, which are not to be heard. */
  readonly delay: number;
  /** How many there are to be heard after those. */
  readonly length: number;
}
/** How many moments are in a piece. */
export const PIECE = 1024;

/** Counted in thousandths of a frame, so that a frame is a whole number whatever the rate. */
const PARTS = 1000;

const text = (letters: string): number[] => [...letters].map((letter) => letter.charCodeAt(0));
const two = (n: number): number[] => [(n >>> 8) & 255, n & 255];
const four = (n: number): number[] => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const none = (count: number): number[] => new Array<number>(count).fill(0);
/** The picture as it is: neither turned nor scaled. */
const UPRIGHT = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(four);

type Part = ArrayLike<number>;

function box(type: string, ...parts: Part[]): Uint8Array {
  const made = new Uint8Array(parts.reduce((sum, { length }) => sum + length, 8));
  made.set([...four(made.length), ...text(type)]);
  let at = 8;
  for (const part of parts) {
    made.set(part, at);
    at += part.length;
  }
  return made;
}

/** A box with a version, which is nought in all of these, and flags. */
const marked = (type: string, flags: number, ...parts: Part[]) => box(type, four(flags), ...parts);

/** Which of so many go together in the file, by how many have come by the end of each second. */
function runsOf(count: number, seconds: number, by: (second: number) => number): number[] {
  const runs: number[] = [];
  let done = 0;
  for (let second = 1; second <= seconds; second++) {
    const to = second === seconds ? count : Math.min(count, by(second));
    runs.push(to - done);
    done = to;
  }
  return runs;
}
/** The rows that say how many are in each run, where that is not as in the one before. */
function runRows(runs: readonly number[]): number[][] {
  return runs.flatMap((many, i) => (many === runs[i - 1] ? [] : [[...four(i + 1), ...four(many), ...four(1)]]));
}

/** A part of a record, whose length is said in four bytes, seven bits in each, as every player takes it. */
const said = (tag: number, ...parts: Part[]): number[] => {
  const inside = parts.flatMap((part) => Array.from(part));
  const { length } = inside;
  return [tag, 0x80 | (length >>> 21), 0x80 | ((length >>> 14) & 127), 0x80 | ((length >>> 7) & 127), length & 127, ...inside]; // prettier-ignore
};

export function writeMp4({
  width,
  height,
  rate,
  samples,
  description,
  sound,
}: {
  readonly width: number;
  readonly height: number;
  /** Frames to a second. */
  readonly rate: number;
  readonly samples: readonly Sample[];
  /** What the decoder is set up with: the encoder's own avcC record. */
  readonly description: Uint8Array;
  readonly sound?: SoundTrack | undefined;
}): Uint8Array<ArrayBuffer> {
  const length = [...four(rate * PARTS), ...four(samples.length * PARTS)];
  const starts = samples.flatMap(({ key }, i) => (key ? [i + 1] : []));
  const picture = box(
    'avc1',
    [...none(6), ...two(1), ...none(16), ...two(width), ...two(height)],
    // 72 dots to the inch, one frame to a sample, no name, 24 bits a pixel and no table of colours.
    [...four(0x480000), ...four(0x480000), ...four(0), ...two(1), ...none(32), ...two(24), ...two(0xffff)],
    box('avcC', description),
  );
  // With sound, a second of the one and then of the other, or a player would have to go back and forth in the file.
  const seconds = sound ? Math.max(1, Math.ceil(samples.length / rate)) : 1;
  const frameRuns = runsOf(samples.length, seconds, (second) => second * rate);
  const soundRuns = sound
    ? runsOf(sound.samples.length, seconds, (second) => Math.ceil((second * sound.rate + sound.delay) / PIECE))
    : [];
  /** All there is in the order it is stored, and how far in each run of each begins. */
  const stored: Uint8Array[] = [];
  const [frameStarts, soundStarts]: [number[], number[]] = [[], []];
  let [frame, piece, bytes] = [0, 0, 0];
  const store = (data: Uint8Array) => {
    stored.push(data);
    bytes += data.length;
  };
  for (let second = 0; second < seconds; second++) {
    frameStarts.push(bytes);
    for (let i = 0; i < frameRuns[second]!; i++) store(samples[frame++]!.data);
    if (!sound) continue;
    soundStarts.push(bytes);
    for (let i = 0; i < soundRuns[second]!; i++) store(sound.samples[piece++]!);
  }

  const soundTrack = (
    { samples: pieces, description, rate: moments, channels, delay, length }: SoundTrack,
    at: number,
  ) => {
    const lasts = Math.round((length / moments) * rate * PARTS);
    const all = pieces.reduce((sum, { length }) => sum + length, 0);
    const bits = Math.round((all * 8 * moments) / (pieces.length * PIECE));
    const record = said(3, two(2), [0], said(4, [0x40, 0x15], none(3), four(bits), four(bits), said(5, description)), said(6, [2])); // prettier-ignore
    const entry = box(
      'mp4a',
      [...none(6), ...two(1), ...none(8), ...two(channels), ...two(16), ...none(4), ...four(moments * 0x10000)],
      marked('esds', 0, record),
    );
    return box(
      'trak',
      // As loud as it is.
      marked('tkhd', 3, none(8), four(2), none(4), four(lasts), none(12), two(0x100), none(2), UPRIGHT, none(8)),
      box('edts', marked('elst', 0, four(1), four(lasts), four(delay), four(0x10000))),
      box(
        'mdia',
        marked('mdhd', 0, none(8), four(moments), four(pieces.length * PIECE), two(0x55c4), none(2)),
        marked('hdlr', 0, none(4), text('soun'), none(13)),
        box(
          'minf',
          marked('smhd', 0, none(4)),
          box('dinf', marked('dref', 0, four(1), marked('url ', 1))),
          box(
            'stbl',
            marked('stsd', 0, four(1), entry),
            marked('stts', 0, four(1), four(pieces.length), four(PIECE)),
            marked('stsc', 0, four(runRows(soundRuns).length), runRows(soundRuns).flat()),
            marked(
              'stsz',
              0,
              four(0),
              four(pieces.length),
              pieces.flatMap(({ length }) => four(length)),
            ),
            marked(
              'stco',
              0,
              four(soundStarts.length),
              soundStarts.flatMap((start) => four(at + start)),
            ),
          ),
        ),
      ),
    );
  };
  const index = (at: number) =>
    box(
      'moov',
      marked('mvhd', 0, none(8), length, four(0x10000), two(0x100), none(10), UPRIGHT, none(24), four(sound ? 3 : 2)),
      box(
        'trak',
        // Turned on, and part of the film.
        marked('tkhd', 3, none(8), four(1), none(4), four(samples.length * PARTS), none(16), UPRIGHT, four(width * 0x10000), four(height * 0x10000)), // prettier-ignore
        box(
          'mdia',
          // In no language.
          marked('mdhd', 0, none(8), length, two(0x55c4), none(2)),
          marked('hdlr', 0, none(4), text('vide'), none(13)),
          box(
            'minf',
            marked('vmhd', 1, none(8)),
            box('dinf', marked('dref', 0, four(1), marked('url ', 1))),
            box(
              'stbl',
              marked('stsd', 0, four(1), picture),
              marked('stts', 0, four(1), four(samples.length), four(PARTS)),
              marked('stss', 0, four(starts.length), starts.flatMap(four)),
              marked('stsc', 0, four(runRows(frameRuns).length), runRows(frameRuns).flat()),
              marked('stsz', 0, four(0), four(samples.length), samples.flatMap(({ data }) => four(data.length))), // prettier-ignore
              marked(
                'stco',
                0,
                four(frameStarts.length),
                frameStarts.flatMap((start) => four(at + start)),
              ),
            ),
          ),
        ),
      ),
      ...(sound ? [soundTrack(sound, at)] : []),
    );
  const kind = box('ftyp', text('isom'), four(0x200), text('isomiso2avc1mp41'));
  // The index is as long wherever it says the frames are.
  const before = kind.length + index(0).length;
  const size = 8 + bytes;
  const file = new Uint8Array(before + size);
  file.set(kind);
  file.set(index(before + 8), kind.length);
  file.set([...four(size), ...text('mdat')], before);
  let at = before + 8;
  for (const data of stored) {
    file.set(data, at);
    at += data.length;
  }
  return file;
}
