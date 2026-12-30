/**
 * Finds the frames in an MP4 or a MOV: where each is in the file, when it is shown, and what a decoder must be told.
 * Without it a clip has to be stepped through by the browser's player, which decodes all from the last key frame again
 * for every frame. It reads what cameras, phones and editors write, and says nothing of any file it is not sure of, so
 * that one is stepped through and is right, if slow.
 */

export interface Sample {
  /** Where it is in the file, in bytes. */
  readonly at: number;
  readonly size: number;
  /** When it is shown, in millionths of a second from the start of the clip. */
  readonly time: number;
  /** Whether it stands alone, so that decoding can start from it. */
  readonly key: boolean;
}

export interface Reel {
  /** As a decoder is told it, such as avc1.640028. */
  readonly codec: string;
  readonly description: Uint8Array;
  /** How far the frames are to be turned clockwise to stand upright. */
  readonly turn: 0 | 90 | 180 | 270;
  /** In the order they are decoded. */
  readonly samples: readonly Sample[];
}

/** The sound of a film. */
export interface SoundReel {
  /** As a decoder is told it, such as mp4a.40.2. */
  readonly codec: string;
  readonly description: Uint8Array;
  /** To a second. What is decoded can have twice as many, as the file need not say. */
  readonly rate: number;
  readonly channels: number;
  /** In order. The first can be before the start of the clip, being only there to begin the next from. */
  readonly samples: readonly Sample[];
}

/** Bytes of the file, from the first of these up to the second. */
export type Read = (from: number, to: number) => Promise<Uint8Array>;

/** The index of a film some hours long is a few megabytes. One that says it is more than this is not believed. */
const LARGEST_INDEX = 1 << 28;

/** Thrown at anything that is not as it should be, and caught here. */
class Unsure extends Error {}

const sure = <T>(value: T | undefined): T => {
  if (value === undefined) throw new Unsure();
  return value;
};

/** Part of the index, read by the place in it. What is past the end of it is refused by the view itself. */
class Box {
  private readonly view: DataView;
  constructor(readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  }
  one = (at: number) => this.view.getUint8(at);
  two = (at: number) => this.view.getUint16(at);
  four = (at: number) => this.view.getUint32(at);
  signed = (at: number) => this.view.getInt32(at);
  eight = (at: number) => this.four(at) * 2 ** 32 + this.four(at + 4);
  text = (at: number) => String.fromCharCode(...this.bytes.subarray(at, at + 4));

  /** The boxes in it, from a place on. */
  inside(from = 0): { type: string; box: Box }[] {
    const found: { type: string; box: Box }[] = [];
    let at = from;
    while (at + 8 <= this.bytes.length) {
      let [size, head] = [this.four(at), 8];
      if (size === 1) [size, head] = [this.eight(at + 8), 16];
      // A MOV may end a list with four empty bytes, and nought is also said of what goes on to the end.
      if (size === 0) break;
      if (size < head || at + size > this.bytes.length) throw new Unsure();
      found.push({ type: this.text(at + 4), box: new Box(this.bytes.subarray(at + head, at + size)) });
      at += size;
    }
    return found;
  }
  all = (type: string): Box[] => this.inside().flatMap((one) => (one.type === type ? [one.box] : []));
  /** The one box down this path. */
  at(...path: string[]): Box {
    return path.reduce<Box>((box, type) => sure(box.all(type)[0]), this);
  }
  /** The rows of a table, each of so many bytes, whose number is said before it. */
  table(bytes: number, from = 4): { count: number; row: (i: number) => number } {
    const count = this.four(from);
    if (from + 4 + count * bytes > this.bytes.length) throw new Unsure();
    return { count, row: (i) => from + 4 + i * bytes };
  }
}

async function indexOf(read: Read, size: number): Promise<Box> {
  let at = 0;
  while (at + 8 <= size) {
    const head = new Box(await read(at, Math.min(size, at + 16)));
    let [length, from] = [head.four(0), 8];
    if (length === 1) [length, from] = [head.eight(8), 16];
    if (length === 0) length = size - at;
    if (length < from || at + length > size) break;
    if (head.text(4) === 'moov') {
      if (length > LARGEST_INDEX) break;
      return new Box(await read(at + from, at + length));
    }
    at += length;
  }
  throw new Unsure();
}

const hex = (value: number) => value.toString(16).padStart(2, '0').toUpperCase();

/** What the frames are written in, and the record that sets a decoder up for it. */
function codecOf(table: Box): Pick<Reel, 'codec' | 'description'> {
  if (table.four(4) !== 1) throw new Unsure();
  const [entry] = table.inside(8);
  const { type, box } = sure(entry);
  const parts = box.inside(78);
  const record = (name: string) => sure(parts.find((part) => part.type === name)).box;
  if (type === 'avc1' || type === 'avc3') {
    const setup = record('avcC');
    const codec = `${type}.${[1, 2, 3].map((at) => hex(setup.one(at))).join('')}`;
    return { codec, description: setup.bytes };
  }
  if (type === 'hvc1' || type === 'hev1') {
    const setup = record('hvcC');
    const first = setup.one(1);
    // The flags are said backwards, bit by bit, and what is empty at the end of the rest is left off.
    let flags = 0;
    for (let bit = 0; bit < 32; bit++) if ((setup.four(2) >>> bit) & 1) flags += 2 ** (31 - bit);
    const rest = [6, 7, 8, 9, 10, 11].map((at) => setup.one(at));
    while (rest.at(-1) === 0) rest.pop();
    const parts = [
      type,
      `${['', 'A', 'B', 'C'][first >> 6]}${first & 31}`,
      flags.toString(16).toUpperCase(),
      `${first & 32 ? 'H' : 'L'}${setup.one(12)}`,
      ...rest.map((value) => value.toString(16).toUpperCase()),
    ];
    return { codec: parts.join('.'), description: setup.bytes };
  }
  throw new Unsure();
}

const RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** How sound is written, out of the record that sets a decoder up for it, which is all that the file is sure to have right. */
function soundOf(table: Box): Omit<SoundReel, 'samples'> {
  if (table.four(4) !== 1) throw new Unsure();
  const { type, box } = sure(table.inside(8)[0]);
  if (type !== 'mp4a') throw new Unsure();
  // A MOV says more before the record, by how old it is, and can have that inside another box.
  const older = [28, 44, 64][box.two(8)];
  const parts = box.inside(sure(older));
  const wave = parts.find((part) => part.type === 'wave');
  const { box: record } = sure((wave ? wave.box.inside() : parts).find((part) => part.type === 'esds'));
  let at = 4;
  /** Goes into a part of the record, whose length is said seven bits at a time, and says where it ends. */
  const enter = (tag: number): number => {
    if (record.one(at++) !== tag) throw new Unsure();
    let length = 0;
    for (let i = 0; i < 4; i++) {
      const byte = record.one(at++);
      length = length * 128 + (byte & 127);
      if (byte < 128) return at + length;
    }
    throw new Unsure();
  };
  enter(3);
  // One that hangs on another stream, or has an address, is none that a camera writes.
  if (record.one(at + 2) & 0xe0) throw new Unsure();
  at += 3;
  enter(4);
  if (record.one(at) !== 0x40) throw new Unsure();
  at += 13;
  const end = enter(5);
  const description = record.bytes.subarray(at, end);
  if (description.length < 2 || end > record.bytes.length) throw new Unsure();
  const said = record.two(at);
  const [kind, rate, channels] = [said >> 11, RATES[(said >> 7) & 15], (said >> 3) & 15];
  // Kinds past 30, and layouts of its own, are said in another way.
  if (!kind || kind === 31 || !channels) throw new Unsure();
  return { codec: `mp4a.40.${kind}`, description, rate: sure(rate), channels: channels === 7 ? 8 : channels };
}

const ONE = 0x10000;
/** Which way up it is shown, by the first four of the numbers of its matrix that say so. */
function turnOf(header: Box): Reel['turn'] {
  const from = header.one(0) === 1 ? 52 : 40;
  const [a, b, c, d] = [0, 4, 12, 16].map((at) => header.signed(from + at) / ONE);
  const is = (...wanted: number[]) => [a, b, c, d].every((value, i) => value === wanted[i]);
  if (is(1, 0, 0, 1)) return 0;
  if (is(0, 1, -1, 0)) return 90;
  if (is(-1, 0, 0, -1)) return 180;
  if (is(0, -1, 1, 0)) return 270;
  throw new Unsure();
}

/** How much later than its own time a frame is shown, in seconds: a clip may begin partway in, or after a wait. */
function shiftOf(track: Box, scale: number, filmScale: number): number {
  const list = track.all('edts')[0]?.all('elst')[0];
  if (!list) return 0;
  const long = list.one(0) === 1;
  const { count, row } = list.table(long ? 20 : 12);
  let wait = 0;
  let from: number | undefined;
  for (let i = 0; i < count; i++) {
    const at = row(i);
    const lasts = long ? list.eight(at) : list.four(at);
    const empty = list.signed(long ? at + 8 : at + 4) === -1;
    // Two pieces of it, or one that is slowed, are a film that has been cut, which is left to the player.
    if (from !== undefined || list.signed(at + (long ? 16 : 8)) !== ONE) throw new Unsure();
    if (empty) wait += lasts;
    else from = long ? list.eight(at + 8) : list.four(at + 4);
  }
  return wait / filmScale - (from ?? 0) / scale;
}

function samplesOf(table: Box, scale: number, shift: number, size: number): Sample[] {
  const sizes = table.at('stsz');
  const same = sizes.four(4);
  const count = sizes.four(8);
  if (!count) throw new Unsure();
  // A count that the file could not hold would take all the memory there is.
  const { row: sizeAt } = same ? { row: () => 0 } : sizes.table(4, 8);
  if (count > size) throw new Unsure();

  const starts = table.all('stss')[0];
  const keys = new Set<number>();
  if (starts) {
    const { count: many, row } = starts.table(4);
    for (let i = 0; i < many; i++) keys.add(starts.four(row(i)) - 1);
  }

  const narrow = table.all('stco')[0];
  const chunks = narrow ?? table.at('co64');
  const { count: chunkCount, row: chunkAt } = chunks.table(narrow ? 4 : 8);
  const runs = table.at('stsc');
  const { count: runCount, row: runAt } = runs.table(12);

  const lengths = table.at('stts');
  const { count: lengthCount, row: lengthAt } = lengths.table(8);
  const delays = table.all('ctts')[0];
  const { count: delayCount, row: delayAt } = delays?.table(8) ?? { count: 0, row: () => 0 };

  const samples: Sample[] = [];
  let [length, lengthLeft, clock] = [-1, 0, 0];
  let [delay, delayLeft] = [-1, 0];
  let run = 0;
  for (let chunk = 0; chunk < chunkCount && samples.length < count; chunk++) {
    while (run + 1 < runCount && runs.four(runAt(run + 1)) <= chunk + 1) run++;
    let at = narrow ? chunks.four(chunkAt(chunk)) : chunks.eight(chunkAt(chunk));
    for (let left = runs.four(runAt(run) + 4); left > 0 && samples.length < count; left--) {
      const i = samples.length;
      while (!lengthLeft) {
        if (++length >= lengthCount) throw new Unsure();
        lengthLeft = lengths.four(lengthAt(length));
      }
      while (delays && !delayLeft) {
        if (++delay >= delayCount) throw new Unsure();
        delayLeft = delays.four(delayAt(delay));
      }
      const later = delays ? delays.signed(delayAt(delay) + 4) : 0;
      const bytes = same || sizes.four(sizeAt(i));
      if (at + bytes > size) throw new Unsure();
      const time = Math.round(((clock + later) / scale + shift) * 1e6);
      samples.push({ at, size: bytes, time, key: !starts || keys.has(i) });
      at += bytes;
      clock += lengths.four(lengthAt(length) + 4);
      lengthLeft--;
      delayLeft--;
    }
  }
  if (samples.length !== count || !samples[0]!.key) throw new Unsure();
  return samples;
}

/** The tracks of the file that are of a kind, each with its table and a way to have its samples. */
async function tracksOf(read: Read, size: number, kind: 'vide' | 'soun') {
  const index = await indexOf(read, size);
  // Its frames are listed all through the file, and not here.
  if (index.all('mvex').length) throw new Unsure();
  const scaleOf = (header: Box) => sure(header.four(header.one(0) === 1 ? 20 : 12) || undefined);
  const filmScale = scaleOf(index.at('mvhd'));
  return index
    .all('trak')
    .filter((one) => one.at('mdia', 'hdlr').text(8) === kind)
    .map((track) => {
      const table = track.at('mdia', 'minf', 'stbl');
      const samples = () => {
        const scale = scaleOf(track.at('mdia', 'mdhd'));
        return samplesOf(table, scale, shiftOf(track, scale, filmScale), size);
      };
      return { track, table, samples };
    });
}

/** Does without, where the file is not as it should be. */
async function unlessUnsure<T>(work: () => T | Promise<T>): Promise<T | undefined> {
  try {
    return await work();
  } catch (error) {
    // The second is what a view throws for a place past its end, where a file says it is longer than it is.
    if (error instanceof Unsure || error instanceof RangeError) return undefined;
    throw error;
  }
}

/** The frames of the first picture track, or nothing where the file is not one that is sure to be read rightly. */
export const readMp4 = (read: Read, size: number): Promise<Reel | undefined> =>
  unlessUnsure(async () => {
    const { track, table, samples } = sure((await tracksOf(read, size, 'vide'))[0]);
    return { ...codecOf(table.at('stsd')), turn: turnOf(track.at('tkhd')), samples: samples() };
  });

/**
 * The first sound track there is a decoder for, by the same terms: a phone may put another before it or after it that only
 * it can play. It is `none` where the file is sure to have no sound at all.
 */
export const readSound = (read: Read, size: number): Promise<SoundReel | 'none' | undefined> =>
  unlessUnsure(async () => {
    const tracks = await tracksOf(read, size, 'soun');
    for (const { table, samples } of tracks) {
      const reel = await unlessUnsure(() => ({ ...soundOf(table.at('stsd')), samples: samples() }));
      if (reel) return reel;
    }
    return tracks.length ? undefined : 'none';
  });
