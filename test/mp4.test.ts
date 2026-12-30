/** The video file, read back here by code that shares nothing with what writes it. */
import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { writeMp4 } from '../src/core/mp4';

type Box = { type: string; at: number; end: number };
const INSIDE = new Set(['moov', 'trak', 'mdia', 'minf', 'dinf', 'stbl']);

/** Every box by its path, with where its contents start and end. */
function boxes(file: Uint8Array): Map<string, Box> {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  const found = new Map<string, Box>();
  const read = (from: number, to: number, path: string) => {
    let at = from;
    while (at < to) {
      const size = view.getUint32(at);
      const type = String.fromCharCode(...file.subarray(at + 4, at + 8));
      expect(size).toBeGreaterThanOrEqual(8);
      expect(at + size).toBeLessThanOrEqual(to);
      const name = path ? `${path}/${type}` : type;
      expect(found.has(name)).toBe(false);
      found.set(name, { type, at: at + 8, end: at + size });
      if (INSIDE.has(type)) read(at + 8, at + size, name);
      at += size;
    }
    expect(at).toBe(to);
  };
  read(0, file.length, '');
  return found;
}

const samples = Array.from({ length: 7 }, (_, i) => ({
  data: new Uint8Array(10 + i * 3).fill(i + 1),
  key: i % 3 === 0,
}));
const description = Uint8Array.from([1, 100, 0, 40, 255, 225]);
const file = writeMp4({ width: 1080, height: 722, rate: 30, samples, description });
const found = boxes(file);
const view = new DataView(file.buffer);
const numbers = (path: string) => {
  const { at, end } = found.get(path)!;
  return Array.from({ length: (end - at) >> 2 }, (_, i) => view.getUint32(at + i * 4));
};
const TABLE = 'moov/trak/mdia/minf/stbl';

/** The bytes of a file with no sound, as they have always been written. */
const summed = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

describe('an MP4', () => {
  it('with no sound is the same to the byte as before there could be any', () => {
    expect(summed(file)).toBe('51136fb3555090cc46b95783bda83283fb51283977ad5e8212a2fde17a844fc6');
  });

  it('has what a player looks for, with the index before the pictures', () => {
    expect([...found.keys()].filter((path) => !path.includes('/'))).toEqual(['ftyp', 'moov', 'mdat']);
    for (const name of ['mvhd', 'trak/tkhd', 'trak/mdia/mdhd', 'trak/mdia/hdlr', 'trak/mdia/minf/vmhd'])
      expect(found.has(`moov/${name}`)).toBe(true);
    for (const name of ['stsd', 'stts', 'stss', 'stsc', 'stsz', 'stco'])
      expect(found.has(`${TABLE}/${name}`)).toBe(true);
  });

  it('says how long it is, and how large', () => {
    const [, , , , scale, length] = [0, ...numbers('moov/mvhd')];
    expect(length! / scale!).toBeCloseTo(7 / 30, 6);
    const media = numbers('moov/trak/mdia/mdhd');
    expect(media[4]! / media[3]!).toBeCloseTo(7 / 30, 6);
    expect(numbers('moov/trak/tkhd').slice(-2)).toEqual([1080 * 65536, 722 * 65536]);
    // One run of frames, each as long.
    const [, runs, count, each] = numbers(`${TABLE}/stts`);
    expect([runs, count]).toEqual([1, 7]);
    expect(each! / media[3]!).toBeCloseTo(1 / 30, 6);
  });

  it('says where each frame is, and which can be started from', () => {
    const [, same, count, ...sizes] = numbers(`${TABLE}/stsz`);
    expect([same, count]).toEqual([0, 7]);
    expect(sizes).toEqual(samples.map(({ data }) => data.length));
    expect(numbers(`${TABLE}/stss`).slice(1)).toEqual([3, 1, 4, 7]);
    expect(numbers(`${TABLE}/stsc`).slice(1)).toEqual([1, 1, 7, 1]);
    let [, , at] = numbers(`${TABLE}/stco`) as [number, number, number];
    expect(at).toBe(found.get('mdat')!.at);
    for (const { data } of samples) {
      expect(file.slice(at, at + data.length)).toEqual(data);
      at += data.length;
    }
    expect(at).toBe(file.length);
  });

  it('carries what the decoder needs, word for word', () => {
    const { at, end } = found.get(`${TABLE}/stsd`)!;
    const entry = file.slice(at, end);
    const text = String.fromCharCode(...entry);
    expect(text.slice(12, 16)).toBe('avc1');
    expect([view.getUint16(at + 40), view.getUint16(at + 42)]).toEqual([1080, 722]);
    const inner = text.indexOf('avcC');
    expect(entry.slice(inner + 4)).toEqual(description);
    expect(view.getUint32(at + inner - 4)).toBe(description.length + 8);
  });
});
