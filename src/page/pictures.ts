/**
 * The pictures of the video, clips among them: the one that is open, and those made from its tiles, in the order they are gone through.
 * Each has a piece in the strip under the canvas, which `strip.ts` puts in its place, and a button that keeps it, in the
 * panel. It says which is on show, and hears of new ones, of their order and of those taken away.
 */
import type { Path } from '../core/movement';
import { isClip } from './clip';
import type { Take } from './footage';
import { loadPicture, UnreadablePicture } from './load';
import type { Picture } from './messages';
import type { Choices } from './shelf';

/** With the first. More would make a video too large to hold. */
export const MOST = 6;

/** What anyone chooses for a picture until they say otherwise. */
export const PLAIN: Choices = { proportions: 'crop', sharp: false };

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** The times of a picture, in seconds, where they are not those it has in common with the rest. */
export interface Times {
  /** How long the tiles take to come to it. */
  duration?: number | undefined;
  /** How long it stands. */
  pause?: number | undefined;
}

/** A picture after the first. Its proportions are how it is brought to those of the first. */
export interface Added extends Writable<Choices>, Times {
  /** Its own for as long as the page is open. */
  readonly number: number;
  readonly name: string;
  readonly file: File;
  /** How the tiles come to it. */
  path: Path;
  /** What of it is used, where it is a clip. That is how long it stands, whatever pause there is. */
  readonly take?: Take | undefined;
}

export interface Pictures {
  readonly added: readonly Added[];
  /** Which is on show, the first being 0. */
  readonly shown: number;
  /** The piece of each in the strip, the first and so on. */
  readonly pieces: readonly HTMLElement[];
  show(picture: number): void;
  /** Has the one of this number be in another place, the first being 0, which it cannot be. */
  move(number: number, to: number): void;
  /**
   * There is a first picture, read from this file, small enough to show, for which there is this chosen at any time. A
   * clip has nothing chosen, as it cannot be kept.
   */
  first(file: File, small: Blob | undefined, choices: (() => Choices) | undefined): void;
  /** The small copy of this one is another, the first being 0. */
  draw(number: number, small: Blob | undefined): void;
  /** Reads another, to go last, with this chosen for it. */
  add(file: File, choices: Choices): void;
}

/** A picture as the strip and the panel have it. */
interface Shown {
  readonly piece: HTMLElement;
  readonly radio: HTMLInputElement;
  /** Its number and its name, which are not both to be seen. */
  name(at: number, name: string): void;
  draw(small: Blob | undefined): void;
  /** The button that keeps it, which takes the place of the one there was. A clip has none, and is marked as one. */
  keep(button: HTMLButtonElement | undefined): void;
  readonly keeper: HTMLButtonElement | undefined;
  gone(): void;
}

interface Row extends Shown {
  readonly picture: Added;
}

let pieces = 0;

export function createPictures(
  {
    place,
    file,
    full,
    keepers,
  }: {
    /** The strip, with its buttons for the picture on show. */
    readonly place: HTMLElement;
    readonly file: HTMLInputElement;
    /** Says that there can be no more. */
    readonly full: HTMLElement;
    /** Where the buttons that keep them go, of which that of the one on show is seen. */
    readonly keepers: HTMLElement;
  },
  {
    changed,
    clip,
    chosen,
    say,
    path,
    keeper,
    room,
  }: {
    /** There are others than there were, or in another order. The pixels are those of the new ones. */
    readonly changed: (fresh: ReadonlyMap<number, Picture>) => void;
    /** Opens a clip that is to go among them. */
    readonly clip: (file: File) => Promise<{ take: Take; pixels: Picture; small: Blob | undefined }>;
    /** Another is to be on show. */
    readonly chosen: () => void;
    readonly say: (words: string) => void;
    /** How the tiles are to come to a new one. */
    readonly path: () => Path;
    /** The button that keeps a picture for another time, with what is then chosen for it. */
    readonly keeper: (file: File, choices: () => Choices) => HTMLButtonElement;
    /** Hears whether another can be added. */
    readonly room: (is: boolean) => void;
  },
): Pictures {
  const run = place.querySelector('.strip-run')!;
  const tool = (does: string) => place.querySelector<HTMLButtonElement>(`[data-does="${does}"]`)!;
  const [earlier, later, remove] = [tool('earlier'), tool('later'), tool('remove')];

  const shownAs = (): Shown => {
    const piece = Object.assign(document.createElement('label'), { className: 'picture' });
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'show' });
    const image = Object.assign(document.createElement('img'), { alt: '', draggable: false });
    const words = Object.assign(document.createElement('span'), { className: 'words', id: `piece-${++pieces}` });
    const [number, time] = [document.createElement('b'), document.createElement('span')];
    time.className = 'time';
    words.append(number, ' ', time);
    radio.setAttribute('aria-describedby', words.id);
    piece.append(radio, image, words);
    // Here at once, for one radio of them all to be chosen.
    run.append(piece);
    let address = '';
    let button: HTMLButtonElement | undefined;
    return {
      piece,
      radio,
      name(at, name) {
        number.textContent = String(at);
        radio.ariaLabel = piece.title = `${at} ${name}`;
      },
      draw(small) {
        URL.revokeObjectURL(address);
        address = small ? URL.createObjectURL(small) : '';
        if (address) image.src = address;
        else image.removeAttribute('src');
      },
      keep(made) {
        button?.remove();
        if (made) keepers.append(made);
        button = made;
        piece.classList.toggle('clip', !made);
      },
      get keeper() {
        return button;
      },
      gone() {
        URL.revokeObjectURL(address);
        piece.remove();
        button?.remove();
      },
    };
  };

  const opened = shownAs();
  opened.radio.checked = true;
  let openedName = '';

  const rows: Row[] = [];
  let shown = 0;
  let numbers = 0;
  let ready = false;

  const all = (): readonly Shown[] => [opened, ...rows];
  /** What hangs on which is on show: its button to keep it, and what can be done with it. */
  const settle = () => {
    all().forEach(({ keeper, radio }, i) => {
      if (keeper) keeper.hidden = i !== shown;
      radio.checked = i === shown;
    });
    const name = rows[shown - 1]?.picture.name ?? openedName;
    // The others are made from the tiles of the first, so it stays where it is.
    for (const [button, words, can] of [
      [earlier, `Move ${name} earlier`, shown > 1],
      [later, `Move ${name} later`, shown > 0 && shown < rows.length],
      [remove, `Remove ${name}`, shown > 0],
    ] as const) {
      button.ariaLabel = button.title = words;
      button.disabled = !can;
    }
  };
  const show = (picture: number) => {
    shown = Math.min(picture, rows.length);
    settle();
  };
  /** What hangs on how many there are and in what order. */
  const count = () => {
    rows.forEach((row, i) => row.name(i + 2, row.picture.name));
    const over = rows.length >= MOST - 1;
    full.hidden = !over;
    file.disabled = !ready || over;
    room(!file.disabled);
  };
  const choose = (one: Shown) => {
    one.radio.addEventListener('input', () => {
      show(all().indexOf(one));
      chosen();
    });
  };
  choose(opened);

  const put = (row: Row, to: number) => {
    const seen = all()[shown]!;
    rows.splice(rows.indexOf(row), 1);
    rows.splice(to - 1, 0, row);
    count();
    show(all().indexOf(seen));
    changed(new Map());
  };
  const move = (by: number) => {
    const row = rows[shown - 1]!;
    put(row, shown + by);
    // A button that has gone as far as it goes cannot hold the keyboard, and what was moved can, once it is in its place.
    if ((by < 0 ? earlier : later).disabled) row.radio.focus();
  };
  earlier.addEventListener('click', () => move(-1));
  later.addEventListener('click', () => move(1));
  remove.addEventListener('click', () => {
    const row = rows.splice(shown - 1, 1)[0]!;
    row.gone();
    count();
    // The one that takes its place, or the one before.
    show(shown);
    // With one picture left the strip goes, and takes the keyboard with it.
    if (!rows.length) file.focus();
    say('');
    changed(new Map());
    // Only now, as it may have been playing.
    row.picture.take?.clip.close();
  });

  const add = (
    from: File,
    small: Blob | undefined,
    { proportions, sharp, pause }: Choices,
    take: Take | undefined,
  ): Added => {
    const { name } = from;
    const picture: Added = {
      number: ++numbers,
      name,
      file: from,
      path: rows.at(-1)?.picture.path ?? path(),
      proportions,
      sharp,
      pause,
      take,
    };
    const row: Row = Object.assign(shownAs(), { picture });
    rows.push(row);
    row.draw(small);
    row.keep(take ? undefined : keeper(from, () => picture));
    choose(row);
    return picture;
  };

  const readAll = async (files: readonly File[], choices: Choices) => {
    const [read, wrong] = [
      [] as { from: File; pixels: Picture; small: Blob | undefined; take?: Take }[],
      [] as string[],
    ];
    let left = 0;
    say(files.length > 1 ? `Reading ${files.length} files…` : `Reading ${files[0]!.name}…`);
    for (const one of files) {
      if (rows.length + read.length >= MOST - 1) {
        left++;
        continue;
      }
      try {
        if (isClip(one)) read.push({ from: one, ...(await clip(one)) });
        else {
          const { pixels, small } = await loadPicture(one);
          read.push({ from: one, pixels, small });
        }
      } catch (error) {
        const known = error instanceof UnreadablePicture;
        wrong.push(known ? error.message : `Something went wrong reading ${one.name}.`);
        if (!known) console.error(error);
      }
    }
    if (left) wrong.push(`${left} more would be past the ${MOST} there can be, so ${left > 1 ? 'they were' : 'it was'} left out.`); // prettier-ignore
    // Before the rest hears of them, which may have something more pressing to say.
    say(wrong.join(' '));
    if (!read.length) return;
    // All at once, with their pixels: the list can be changed while they are read, and must never hold one without.
    const first = rows.length + 1;
    const fresh = new Map(
      read.map(({ from, pixels, small, take }) => [add(from, small, choices, take).number, pixels]),
    );
    count();
    show(first);
    changed(fresh);
  };

  /** One lot after another, or two at once could be more than there can be. */
  let reading = Promise.resolve();
  const readNext = (files: readonly File[], choices = PLAIN) => {
    reading = reading.then(() => readAll(files, choices));
  };
  file.addEventListener('change', () => {
    const files = [...(file.files ?? [])];
    // So that choosing the same file again, once it has been edited, is still a change.
    file.value = '';
    if (files.length) readNext(files);
  });
  count();
  settle();

  return {
    get added() {
      return rows.map(({ picture }) => picture);
    },
    get shown() {
      return shown;
    },
    get pieces() {
      return all().map(({ piece }) => piece);
    },
    show,
    move(number, to) {
      const row = rows.find(({ picture }) => picture.number === number);
      if (!row) return;
      put(row, to);
      // Moved, it lost the keyboard if it had it.
      row.radio.focus({ preventScroll: true });
    },
    first(from, small, choices) {
      openedName = from.name;
      opened.name(1, from.name);
      opened.draw(small);
      opened.keep(choices && keeper(from, choices));
      ready = true;
      count();
      settle();
    },
    draw(number, small) {
      (number ? rows.find(({ picture }) => picture.number === number) : opened)?.draw(small);
    },
    add: (from, choices) => readNext([from], choices),
  };
}
