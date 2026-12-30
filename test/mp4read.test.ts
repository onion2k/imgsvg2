/** The frames found in files made by ffmpeg, by this project's own writer, and in damaged ones. */
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { writeMp4 } from '../src/core/mp4';
import { readMp4, readSound } from '../src/core/mp4read';

const from = (file: Uint8Array) => readMp4((start, end) => Promise.resolve(file.subarray(start, end)), file.length);
const clip = (name: string) => new Uint8Array(readFileSync(`smoke/clips/${name}`));

/** A frame is written as pieces, each with its length before it, that come to the size of the whole. */
function whole(file: Uint8Array, { at, size }: { at: number; size: number }): boolean {
  const view = new DataView(file.buffer, file.byteOffset + at, size);
  let to = 0;
  while (to + 4 <= size) to += 4 + view.getUint32(to);
  return to === size;
}

describe('the frames of a clip', () => {
  it.each([
    ['thirty.mp4', 30, 90, [0, 45]],
    ['twenty-four.mp4', 24, 48, [0]],
    ['sixty.mov', 60, 120, [0]],
    ['hevc.mov', 30, 30, [0]],
  ])('are all found, with when each is shown: %s', async (name, rate, count, keys) => {
    const file = clip(name);
    const { samples } = (await from(file))!;
    expect(samples).toHaveLength(count);
    // Shown in another order than they are stored in, and begun partway in by the file's own account.
    const times = samples.map(({ time }) => time);
    expect(times).not.toEqual([...times].sort((a, b) => a - b));
    [...times].sort((a, b) => a - b).forEach((time, i) => expect(Math.abs(time - (i * 1e6) / rate)).toBeLessThan(60));
    expect(samples.flatMap(({ key, time }) => (key ? [Math.round((time * rate) / 1e6)] : []))).toEqual(keys);
    for (const sample of samples) expect(whole(file, sample)).toBe(true);
  });

  it('come with what the decoder is to be told', async () => {
    const h264 = (await from(clip('thirty.mp4')))!;
    expect(h264.codec).toMatch(/^avc1\.6400[0-9A-F]{2}$/);
    expect(h264.description[0]).toBe(1);
    expect((await from(clip('hevc.mov')))!.codec).toMatch(/^hvc1\.1\.6\.L\d+\.[0-9A-F]+$/);
  });

  it('are turned as the phone was held', async () => {
    expect((await from(clip('twenty-four.mp4')))!.turn).toBe(0);
    expect((await from(clip('turned.mov')))!.turn).toBe(270);
  });

  it('are those that this project writes', async () => {
    const samples = Array.from({ length: 7 }, (_, i) => ({
      data: new Uint8Array(9 + i).fill(i + 1),
      key: i % 3 === 0,
    }));
    const description = Uint8Array.from([1, 100, 0, 40, 255, 225]);
    const file = writeMp4({ width: 64, height: 48, rate: 30, samples, description });
    const reel = (await from(file))!;
    expect(reel.codec).toBe('avc1.640028');
    expect(reel.samples.map(({ at, size }) => file.slice(at, at + size))).toEqual(samples.map(({ data }) => data));
    expect(reel.samples.map(({ time }) => time)).toEqual(samples.map((_, i) => Math.round((i * 1e6) / 30)));
    expect(reel.samples.map(({ key }) => key)).toEqual(samples.map(({ key }) => key));
  });
});

describe('a file that is not sure to be read rightly', () => {
  it.each(['fragments.mp4', 'vp9.webm', 'sound.mp4'])('is left alone: %s', async (name) => {
    expect(await from(clip(name))).toBeUndefined();
  });

  it('is left alone wherever it is cut short', async () => {
    const file = clip('thirty.mp4');
    for (let end = 0; end < file.length; end += 97) expect(await from(file.slice(0, end))).toBeUndefined();
  });

  it('never has a frame outside the file, nor throws, whatever is written over it', async () => {
    const good = clip('twenty-four.mp4');
    const index = String.fromCharCode(...good).lastIndexOf('moov');
    let refused = 0;
    for (let at = index; at < good.length; at += 3) {
      const file = good.slice();
      file.fill(255, at, at + 4);
      const reel = await from(file);
      if (!reel) refused++;
      for (const { at: start, size } of reel?.samples ?? []) expect(start + size).toBeLessThanOrEqual(file.length);
    }
    expect(refused).toBeGreaterThan(20);
  });
});

const soundFrom = (file: Uint8Array) => readSound((start, end) => Promise.resolve(file.subarray(start, end)), file.length); // prettier-ignore

describe('the sound of a clip', () => {
  it.each([
    ['heard.mp4', 48000, 2, 3],
    ['heard.mov', 44100, 1, 2],
  ])('is found, with when each piece is heard: %s', async (name, rate, channels, lasts) => {
    const reel = await soundFrom(clip(name));
    if (!reel || reel === 'none') throw new Error('There is none.');
    expect(reel).toMatchObject({ codec: 'mp4a.40.2', rate, channels });
    // The first is there only to begin the next from, and the file says so.
    expect(reel.samples[0]!.time).toBe(Math.round((-1024 / rate) * 1e6));
    reel.samples.forEach(({ time, key }, i) => {
      expect(key).toBe(true);
      expect(Math.abs(time - ((i - 1) * 1024 * 1e6) / rate)).toBeLessThan(1.01);
    });
    expect(reel.samples.at(-1)!.time / 1e6 + 1024 / rate).toBeGreaterThanOrEqual(lasts);
    // The frames are found beside it.
    expect((await from(clip(name)))!.samples.length).toBeGreaterThan(80);
  });

  it('is none where there is none, which is not the same as one that is not sure', async () => {
    expect(await soundFrom(clip('sixty.mov'))).toBe('none');
    for (const name of ['fragments.mp4', 'heard.webm']) expect(await soundFrom(clip(name))).toBeUndefined();
    expect(await soundFrom(clip('sound.mp4'))).toMatchObject({ rate: 44100, channels: 1 });
  });

  it('is what this project writes, less what the encoder put before it', async () => {
    const pieces = Array.from({ length: 120 }, (_, i) => new Uint8Array(5 + (i % 7)).fill(i + 1));
    const samples = Array.from({ length: 67 }, (_, i) => ({
      data: new Uint8Array(9 + i).fill(200),
      key: i % 60 === 0,
    }));
    const sound = { samples: pieces, description: Uint8Array.of(0x11, 0x90), rate: 48000, channels: 2, delay: 2112, length: 107200 }; // prettier-ignore
    const file = writeMp4({
      width: 64,
      height: 48,
      rate: 30,
      samples,
      description: Uint8Array.of(1, 100, 0, 40),
      sound,
    });
    const reel = await soundFrom(file);
    if (!reel || reel === 'none') throw new Error('There is none.');
    expect(reel).toMatchObject({ codec: 'mp4a.40.2', rate: 48000, channels: 2, description: sound.description });
    expect(reel.samples.map(({ at, size }) => file.slice(at, at + size))).toEqual(pieces);
    expect(reel.samples.map(({ time }) => time)).toEqual(pieces.map((_, i) => Math.round(((i * 1024 - 2112) / 48000) * 1e6))); // prettier-ignore
    const film = (await from(file))!;
    expect(film.samples.map(({ at, size }) => file.slice(at, at + size))).toEqual(samples.map(({ data }) => data));
    // What is heard with a frame lies near it.
    const frame = film.samples[30]!;
    const heard = reel.samples.find(({ time }) => time >= 1e6)!;
    expect(Math.abs(heard.at - frame.at)).toBeLessThan(2000);
  });

  it('is left alone, and never outside the file, whatever is written over it', async () => {
    const good = clip('heard.mov');
    const index = String.fromCharCode(...good).lastIndexOf('moov');
    let refused = 0;
    for (let at = index; at < good.length; at += 3) {
      const file = good.slice();
      file.fill(255, at, at + 4);
      const reel = await soundFrom(file);
      if (!reel) refused++;
      else if (reel !== 'none') for (const { at: start, size } of reel.samples) expect(start + size).toBeLessThanOrEqual(file.length); // prettier-ignore
    }
    expect(refused).toBeGreaterThan(20);
  });
});
