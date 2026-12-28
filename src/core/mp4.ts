/**
 * Writes an MP4 of one H.264 track and nothing else: frames of one length, in the order they are shown. It is the
 * least that players ask for, so that no library is needed for it.
 */

export interface Sample {
  readonly data: Uint8Array;
  /** Whether it stands alone, so that a player can start from it. */
  readonly key: boolean;
}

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

export function writeMp4({
  width,
  height,
  rate,
  samples,
  description,
}: {
  readonly width: number;
  readonly height: number;
  /** Frames to a second. */
  readonly rate: number;
  readonly samples: readonly Sample[];
  /** What the decoder is set up with: the encoder's own avcC record. */
  readonly description: Uint8Array;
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
  const index = (at: number) =>
    box(
      'moov',
      marked('mvhd', 0, none(8), length, four(0x10000), two(0x100), none(10), UPRIGHT, none(24), four(2)),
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
              // All in one run, from here on.
              marked('stsc', 0, four(1), four(1), four(samples.length), four(1)),
              marked('stsz', 0, four(0), four(samples.length), samples.flatMap(({ data }) => four(data.length))), // prettier-ignore
              marked('stco', 0, four(1), four(at)),
            ),
          ),
        ),
      ),
    );
  const kind = box('ftyp', text('isom'), four(0x200), text('isomiso2avc1mp41'));
  // The index is as long wherever it says the frames are.
  const before = kind.length + index(0).length;
  const size = samples.reduce((sum, { data }) => sum + data.length, 8);
  const file = new Uint8Array(before + size);
  file.set(kind);
  file.set(index(before + 8), kind.length);
  file.set([...four(size), ...text('mdat')], before);
  let at = before + 8;
  for (const { data } of samples) {
    file.set(data, at);
    at += data.length;
  }
  return file;
}
