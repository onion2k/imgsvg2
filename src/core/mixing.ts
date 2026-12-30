/**
 * The sound of a video, made as one piece: the page plays it and the file holds it, so that the two cannot differ. All of
 * it is counted in moments, of which there are 48,000 to a second, and has a left and a right.
 */

export const MOMENTS = 48000;
export const momentsOf = (seconds: number): number => Math.round(seconds * MOMENTS);

export interface Stereo {
  readonly left: Float32Array<ArrayBuffer>;
  readonly right: Float32Array<ArrayBuffer>;
}

/** Part of the sound of a file. */
export interface Sound extends Stereo {
  /** Which moment of the file it begins at. */
  readonly from: number;
  /** Where the sound of the file ends, which may be past what there is of it here. */
  readonly ends: number;
}

/** One stretch of the video in which a clip is heard, in seconds. */
export interface Heard {
  /** Which picture it is, the first being 0. */
  readonly picture: number;
  readonly at: number;
  readonly lasts: number;
  /** How far into its file it is as the stretch begins. That can be before the file does. */
  readonly source: number;
  /** Whether it comes in, over all of the stretch, goes out, or is as loud as it is. */
  readonly how: 'in' | 'whole' | 'out';
  /** Whether nothing is heard of it just before, or just after. */
  readonly cut: { readonly before: boolean; readonly after: boolean };
}

export interface Music {
  readonly sound: Sound;
  /** Where in it to begin, and to begin again. In seconds. */
  readonly start: number;
  readonly volume: number;
}

/** How long a cut takes, in moments: a hundredth of a second, or it would be heard as a click. */
const RAMP = MOMENTS / 100;
/** How long the music takes to go at the end. */
const FADE = MOMENTS;
/** As loud as it may be. The encoder can go a little over what it is given. */
const LOUDEST = 0.95;
/** How much is mixed at a time. */
const SLICE = MOMENTS;

const within = (value: number) => (value < 0 ? 0 : value > 1 ? 1 : value);
/** The one coming in and the one going out are together as loud as either is alone. */
const rises = (part: number) => Math.sin((Math.PI / 2) * within(part));

function addClip(
  out: Stereo,
  { at, lasts, source, how, cut }: Heard,
  { left, right, from, ends }: Sound,
  volume: number,
  begin: number,
  end: number,
): void {
  const starts = momentsOf(at);
  const stops = momentsOf(at + lasts);
  const long = stops - starts;
  /** From a moment of the video to one of the file. */
  const shift = momentsOf(source) - starts;
  const first = Math.max(begin, starts, from - shift, -shift);
  const last = Math.min(end, stops, from + left.length - shift, ends - shift);
  for (let i = first; i < last; i++) {
    const on = i - starts;
    const its = i + shift;
    let gain = how === 'whole' ? 1 : rises(how === 'in' ? on / long : 1 - on / long);
    // Where the file begins or ends, it need not be quiet.
    if (its < RAMP) gain *= its / RAMP;
    if (ends - its < RAMP) gain *= (ends - its) / RAMP;
    if (cut.before && on < RAMP) gain *= on / RAMP;
    if (cut.after && long - on < RAMP) gain *= (long - on) / RAMP;
    out.left[i]! += left[its - from]! * gain * volume;
    out.right[i]! += right[its - from]! * gain * volume;
  }
}

function addMusic(out: Stereo, { sound, start, volume }: Music, begin: number, end: number): void {
  const { left, right } = sound;
  const from = Math.min(momentsOf(start), left.length - 1);
  const long = left.length - from;
  if (long < 1) return;
  const ramp = Math.min(RAMP, long / 2);
  const all = out.left.length;
  const fade = Math.min(FADE, all / 2);
  for (let i = begin; i < end; i++) {
    const on = i % long;
    const gain = volume * Math.min(1, on / ramp, (long - on) / ramp) * rises((all - i) / fade);
    out.left[i]! += left[from + on]! * gain;
    out.right[i]! += right[from + on]! * gain;
  }
}

/**
 * Mixes a video of so many moments a second at a time, giving nothing until the last, so that whoever asks can leave off
 * or see to something else between. Where all of it together is too loud, all of it is turned down.
 */
export function* mixing({
  length,
  heard,
  sounds,
  volumes,
  music,
}: {
  readonly length: number;
  readonly heard: readonly Heard[];
  /** By which picture each is of. One that is not there is not heard. */
  readonly sounds: ReadonlyMap<number, Sound>;
  /** From 0 to 1, by the same. */
  readonly volumes: ReadonlyMap<number, number>;
  readonly music?: Music | undefined;
}): Generator<undefined, Stereo> {
  const out: Stereo = { left: new Float32Array(length), right: new Float32Array(length) };
  let peak = 0;
  for (let begin = 0; begin < length; begin += SLICE) {
    const end = Math.min(length, begin + SLICE);
    for (const one of heard) {
      const sound = sounds.get(one.picture);
      if (sound) addClip(out, one, sound, volumes.get(one.picture) ?? 1, begin, end);
    }
    if (music) addMusic(out, music, begin, end);
    for (let i = begin; i < end; i++) peak = Math.max(peak, Math.abs(out.left[i]!), Math.abs(out.right[i]!));
    yield;
  }
  if (peak > LOUDEST) {
    const down = LOUDEST / peak;
    for (const side of [out.left, out.right]) for (let i = 0; i < length; i++) side[i]! *= down;
  }
  return out;
}

/** As left and right, from however many there are: one, two, or the six of a film, whose fourth is only for a low rumble. */
export function asStereo(channels: readonly Float32Array<ArrayBuffer>[]): Stereo {
  const [left, right = left, middle, , leftBehind, rightBehind] = channels;
  if (!left) return { left: new Float32Array(0), right: new Float32Array(0) };
  if (channels.length < 6) return { left, right: right! };
  const with_ = (side: Float32Array, behind: Float32Array) =>
    side.map((value, i) => value + Math.SQRT1_2 * (middle![i]! + behind[i]!));
  return { left: with_(left, leftBehind!), right: with_(right!, rightBehind!) };
}

/** How many of the moments on each side one is worked out from. */
const REACH = 16;

const gcd = (a: number, b: number): number => (b ? gcd(b, a % b) : a);

/**
 * Sound of another rate at 48,000 to a second: what the file has from its moment `begins`, at its own rate, as what there
 * is from the moment `from`. By a smooth sum of those about each, as drawing lines between them would dull it.
 */
export function resampled(side: Float32Array<ArrayBuffer>, rate: number, begins: number, from: number, length: number) {
  if (rate === MOMENTS && begins === from && side.length === length) return side;
  const out = new Float32Array(length);
  const by = gcd(rate, MOMENTS);
  const [up, down] = [MOMENTS / by, rate / by];
  // What is too high to be held at the lower of the two rates is left out, or it would come back as something else.
  const band = Math.min(1, MOMENTS / rate);
  const reach = Math.ceil(REACH / band);
  const wide = reach * 2;
  const table = new Float32Array(up * wide);
  for (let phase = 0; phase < up; phase++) {
    let sum = 0;
    for (let k = 0; k < wide; k++) {
      const off = k - reach + 1 - phase / up;
      const x = Math.PI * off * band;
      const window = 0.42 + 0.5 * Math.cos((Math.PI * off) / reach) + 0.08 * Math.cos((2 * Math.PI * off) / reach);
      sum += table[phase * wide + k] = (x ? Math.sin(x) / x : 1) * (Math.abs(off) < reach ? window : 0);
    }
    for (let k = 0; k < wide; k++) table[phase * wide + k]! /= sum;
  }
  for (let i = 0; i < length; i++) {
    const at = (from + i) * down;
    const whole = Math.floor(at / up);
    const row = (at - whole * up) * wide;
    const first = whole - begins - reach + 1;
    let sum = 0;
    for (let k = Math.max(0, -first); k < wide && first + k < side.length; k++)
      sum += side[first + k]! * table[row + k]!;
    out[i] = sum;
  }
  return out;
}
