/** The music under the whole video: one file, where in it to begin and how loud it is. It is forgotten with the page. */
import { numberControl } from './controls';
import { MOST, type Sound } from './sound';

export interface Tune {
  readonly file: File;
  /** In seconds. */
  readonly lasts: number;
  readonly start: number;
  /** In hundredths. */
  readonly volume: number;
}

export interface MusicRows {
  /** What there is, once it can be heard. */
  readonly tune: Tune | undefined;
  /** That, and one that is still being read: what is to be held on to. */
  readonly files: readonly File[];
  /** It could not be read after all. */
  failed(): void;
}

/** What is left of it at its latest Start, in seconds. */
const LEAST = 0.5;
const STEP = 0.1;
const VOLUME = { min: 0, max: 100, step: 1 } as const;
/** Farther than any goes: sent there, a player finds the end of a file that does not say how long it is. */
const FAR = 1e9;
/** How long a player is waited for, in milliseconds. */
const PATIENCE = 20_000;

/** The latest it can begin. */
export const latestStart = (lasts: number): number =>
  Number((Math.floor(Math.max(0, lasts - LEAST) / STEP + 1e-6) * STEP).toFixed(1));

/** How long a file plays for, in seconds, or nothing where this browser cannot play it. */
async function lengthIn(file: File): Promise<number | undefined> {
  const url = URL.createObjectURL(file);
  const player = new Audio();
  const heard = (event: string) =>
    new Promise<void>((resolve, reject) => {
      const long = setTimeout(reject, PATIENCE);
      player.addEventListener(event, () => (clearTimeout(long), resolve()), { once: true });
      player.addEventListener('error', () => (clearTimeout(long), reject(new Error('It cannot be played.'))), {
        once: true,
      });
    });
  try {
    const known = heard('loadedmetadata');
    player.preload = 'metadata';
    player.src = url;
    await known;
    if (!Number.isFinite(player.duration)) {
      const there = heard('seeked');
      player.currentTime = FAR;
      await there;
    }
    return player.duration;
  } catch {
    return undefined;
  } finally {
    player.removeAttribute('src');
    player.load();
    URL.revokeObjectURL(url);
  }
}

export function createMusic(
  place: HTMLElement,
  {
    sound,
    changed,
  }: {
    readonly sound: Sound;
    /** There is another, or none, or it is heard otherwise. */
    readonly changed: (what: 'file' | 'how') => void;
  },
): MusicRows {
  const find = <T extends HTMLElement>(id: string) => place.querySelector<T>(`#${id}`)!;
  const input = find<HTMLInputElement>('music-file');
  const remove = find<HTMLButtonElement>('music-remove');
  const word = find('music-word');
  let tune: Tune | undefined;
  /** Goes up with each file that is handed over, and as it is taken away, so that one still being read can tell. */
  let turn = 0;
  let reading: File | undefined;

  const say = (words: string) => {
    word.textContent = words;
    word.hidden = !words;
  };
  const show = () => {
    find('music-add').textContent = tune ? 'Change music' : 'Add music';
    remove.hidden = !tune;
    find('music-rows').hidden = !tune;
    find('music-title').hidden = !tune;
    find('music-title').textContent = tune?.file.name ?? '';
    if (!tune) return;
    showStart(tune.start, { min: 0, max: latestStart(tune.lasts), step: STEP });
    showVolume(tune.volume, VOLUME);
  };
  const row = (key: 'start' | 'volume', most: (tune: Tune) => number) =>
    numberControl(find(`music-${key}-place`), `music-${key}`, (value) => {
      if (!tune) return;
      const to = Math.min(most(tune), Math.max(0, Number(value) || 0));
      tune = { ...tune, [key]: Number(to.toFixed(key === 'start' ? 1 : 0)) };
      show();
      changed('how');
    });
  const showStart = row('start', ({ lasts }) => latestStart(lasts));
  const showVolume = row('volume', () => VOLUME.max);

  /** Why a file cannot be the music, or how long it is. */
  const read = async (file: File): Promise<string | number> => {
    const not = `${file.name} is not music this browser can play.`;
    const most = `Music can be ${MOST.bytes / 1e6} MB and ${MOST.seconds / 60} minutes at most.`;
    if (file.size > MOST.bytes) return most;
    const lasts = await lengthIn(file);
    if (lasts === undefined || !(lasts > 0)) return not;
    if (lasts > MOST.seconds) return most;
    const hears = await sound.open(file, lasts, true);
    return hears === 'some' ? lasts : hears === 'none' ? `${file.name} has no sound.` : not;
  };
  const take = async (file: File) => {
    const mine = ++turn;
    reading = file;
    say(`Reading ${file.name}…`);
    const found = await read(file);
    if (mine !== turn) return;
    reading = undefined;
    if (typeof found === 'string') {
      // What there was before goes on.
      say(found);
      return;
    }
    say('');
    tune = { file, lasts: found, start: 0, volume: VOLUME.max };
    show();
    changed('file');
  };
  input.addEventListener('change', () => {
    const file = input.files?.[0];
    // Or the same one could not be chosen again.
    input.value = '';
    if (file) void take(file);
  });
  const away = () => {
    turn++;
    reading = undefined;
    tune = undefined;
    show();
  };
  remove.addEventListener('click', () => {
    away();
    say('');
    changed('file');
    // The button that was pressed is gone.
    input.focus();
  });
  show();

  return {
    get tune() {
      return tune;
    },
    get files() {
      return [tune?.file, reading].filter((file) => file !== undefined);
    },
    failed() {
      if (!tune) return;
      say(`No sound can be read from ${tune.file.name}, so it is not used.`);
      away();
      changed('file');
    },
  };
}
