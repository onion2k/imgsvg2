/**
 * The list of pictures in the Video group: the one that is open, and those made from its tiles, in the order they
 * are gone through. It says which is on show, and hears of new ones, of their order and of those taken away.
 */
import type { Path } from '../core/movement';
import { iconButton } from './buttons';
import { isClip } from './clip';
import { loadPicture, UnreadablePicture } from './load';
import type { Picture } from './messages';
import type { Choices } from './shelf';

/** With the first. More would make a video too large to hold. */
export const MOST = 6;

/** What anyone chooses for a picture until they say otherwise. */
export const PLAIN: Choices = { proportions: 'crop', sharp: false };

type Writable<T> = { -readonly [K in keyof T]: T[K] };

/** A picture after the first. Its proportions are how it is brought to those of the first. */
export interface Added extends Writable<Choices> {
  /** Its own for as long as the page is open. */
  readonly number: number;
  readonly name: string;
  readonly file: File;
  /** How the tiles come to it. */
  path: Path;
}

export interface Pictures {
  readonly added: readonly Added[];
  /** Which is on show, the first being 0. */
  readonly shown: number;
  show(picture: number): void;
  /** There is a first picture, read from this file, for which there is this chosen at any time. */
  first(file: File, choices: () => Choices): void;
  /** Reads another, to go last, with this chosen for it. */
  add(file: File, choices: Choices): void;
}

interface Row {
  readonly picture: Added;
  readonly element: HTMLElement;
  readonly radio: HTMLInputElement;
  readonly up: HTMLButtonElement;
  readonly remove: HTMLButtonElement;
}

export function createPictures(
  {
    list,
    file,
    full,
  }: {
    readonly list: HTMLElement;
    readonly file: HTMLInputElement;
    /** Says that there can be no more. */
    readonly full: HTMLElement;
  },
  {
    changed,
    chosen,
    say,
    path,
    keeper,
    room,
  }: {
    /** There are others than there were, or in another order. The pixels are those of the new ones. */
    readonly changed: (fresh: ReadonlyMap<number, Picture>) => void;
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
  /** A row's radio, with the number and the name of its picture. */
  const answer = () => {
    const label = document.createElement('label');
    const radio = Object.assign(document.createElement('input'), { type: 'radio', name: 'show' });
    const words = document.createElement('span');
    label.append(radio, words);
    return { label, radio, words };
  };

  const opened = answer();
  const top = document.createElement('div');
  top.className = 'picture';
  top.append(opened.label);
  list.append(top);
  opened.radio.checked = true;

  const rows: Row[] = [];
  let shown = 0;
  let numbers = 0;
  let ready = false;

  const show = (picture: number) => {
    shown = Math.min(picture, rows.length);
    (shown ? rows[shown - 1]!.radio : opened.radio).checked = true;
  };
  /** What hangs on how many there are and in what order. */
  const settle = () => {
    rows.forEach(({ element, up, picture }, i) => {
      list.append(element);
      element.querySelector('span')!.textContent = `${i + 2} ${picture.name}`;
      up.disabled = i === 0;
    });
    list.hidden = !ready;
    const over = rows.length >= MOST - 1;
    full.hidden = !over;
    file.disabled = !ready || over;
    room(!file.disabled);
  };

  const add = (from: File, { proportions, sharp }: Choices): Added => {
    const { name } = from;
    const picture: Added = {
      number: ++numbers,
      name,
      file: from,
      path: rows.at(-1)?.picture.path ?? path(),
      proportions,
      sharp,
    };
    const { label, radio } = answer();
    const element = document.createElement('div');
    element.className = 'picture';
    const [up, remove] = [iconButton('up', `Move ${name} up`), iconButton('remove', `Remove ${name}`)];
    element.append(
      label,
      keeper(from, () => picture),
      up,
      remove,
    );
    const row: Row = { picture, element, radio, up, remove };
    rows.push(row);
    radio.addEventListener('input', () => {
      shown = rows.indexOf(row) + 1;
      chosen();
    });
    up.addEventListener('click', () => {
      const at = rows.indexOf(row);
      const seen = rows[shown - 1];
      rows.splice(at, 1);
      rows.splice(at - 1, 0, row);
      settle();
      show(seen ? rows.indexOf(seen) + 1 : 0);
      // Moved, it lost the keyboard, which goes on with it as far as it goes.
      (up.disabled ? radio : up).focus();
      changed(new Map());
    });
    remove.addEventListener('click', () => {
      const at = rows.indexOf(row);
      const seen = rows[shown - 1];
      rows.splice(at, 1);
      element.remove();
      settle();
      // The one that takes its place, or the one before.
      show(!seen ? 0 : seen === row ? Math.min(at + 1, rows.length) : rows.indexOf(seen) + 1);
      (rows[Math.min(at, rows.length - 1)]?.remove ?? file).focus();
      say('');
      changed(new Map());
    });
    return picture;
  };
  opened.radio.addEventListener('input', () => {
    shown = 0;
    chosen();
  });

  const readAll = async (files: readonly File[], choices: Choices) => {
    const [read, wrong] = [[] as { from: File; pixels: Picture }[], [] as string[]];
    let left = 0;
    say(files.length > 1 ? `Reading ${files.length} pictures…` : `Reading ${files[0]!.name}…`);
    for (const one of files) {
      if (rows.length + read.length >= MOST - 1) {
        left++;
        continue;
      }
      if (isClip(one)) {
        wrong.push(`${one.name} is a video, which cannot go among pictures. Open it by itself.`);
        continue;
      }
      try {
        read.push({ from: one, pixels: (await loadPicture(one)).pixels });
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
    const fresh = new Map(read.map(({ from, pixels }) => [add(from, choices).number, pixels]));
    settle();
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
  settle();

  return {
    get added() {
      return rows.map(({ picture }) => picture);
    },
    get shown() {
      return shown;
    },
    show,
    first(from, choices) {
      opened.words.textContent = `1 ${from.name}`;
      top.replaceChildren(opened.label, keeper(from, choices));
      ready = true;
      settle();
    },
    add: (from, choices) => readNext([from], choices),
  };
}
