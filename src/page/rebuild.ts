/**
 * The Rebuild group: the second picture, which of the two is on show, and the tiles going from the one to the other
 * and into a video. None of it is in the settings, since a link cannot hold a picture.
 */
import { LASTS, momentAt, MOVEMENTS, STARTS, type MovementId } from '../core/movement';
import type { Film } from '../draw/engine';
import { numberControl } from './controls';
import { loadPicture, UnreadablePicture } from './load';
import { NoFilm, type Preview } from './preview';

export interface Rebuild {
  /** Whether what is on show is the second picture, made from the tiles of the first. */
  readonly rebuilt: boolean;
  /** There is a first picture, whose tiles there are to use. */
  ready(): void;
  /**
   * Something is drawn otherwise now, on a background that is clear or is not: what moves is stopped, and what is being worked out
   * is let go.
   */
  changed(clear: boolean): void;
  /** Works out which tile goes where, unless something changes first. */
  matched(): Promise<boolean>;
  /** Puts it at a moment, for a test. */
  hold(moment: number): void;
  film(): Promise<Film>;
}

/** How far the tiles go towards the second picture's colours, in hundredths. All the way, both ends look like what was chosen. */
const RECOLOUR = { min: 0, max: 100, usual: 100 } as const;

/** The longest a frame may be taken to have lasted: a page that was hidden goes on from where it was. */
const LONGEST_FRAME = 100;

export function createRebuild(
  group: HTMLElement,
  {
    preview,
    redraw,
    recoloured,
    save,
  }: {
    readonly preview: Preview;
    /** Something else is to be on show. */
    readonly redraw: () => void;
    /** What is on show has other colours, and is drawn already: its file is another. */
    readonly recoloured: () => void;
    readonly save: (parts: BlobPart, type: string, name: string) => void;
  },
): Rebuild {
  const find = <T extends HTMLElement>(id: string) => group.querySelector<T>(`#${id}`)!;
  const file = find<HTMLInputElement>('second-file');
  const choose = find('second-choose');
  const name = find('second-name');
  const remove = find<HTMLButtonElement>('second-remove');
  const options = find('rebuild-options');
  const movement = find<HTMLSelectElement>('movement');
  const play = find<HTMLButtonElement>('play');
  const film = find<HTMLButtonElement>('film');
  const word = find('rebuild-word');
  const shows = group.querySelectorAll<HTMLInputElement>('[name="show"]');

  movement.append(...Object.entries(MOVEMENTS).map(([id, label]) => new Option(label, id)));
  const kind = () => movement.value as MovementId;

  let held = false;
  let rebuilt = false;
  /** Goes up with each change, so that what was begun before it can tell. */
  let turn = 0;
  let frame = 0;
  let playing = false;
  let filming = false;
  let canFilm = typeof VideoEncoder === 'function';

  const say = (words: string) => {
    word.textContent = words;
    word.hidden = !words;
  };
  const label = (button: HTMLButtonElement, words: string) => {
    button.querySelector('span')!.textContent = words;
  };
  const show = (to: boolean) => {
    rebuilt = to;
    for (const input of shows) input.checked = (input.value === 'rebuilt') === to;
  };
  const stand = () => preview.at(rebuilt ? 1 : 0, kind());
  const cannotFilm = () => {
    canFilm = false;
    film.disabled = true;
    say('This browser cannot make a video.');
  };

  const stop = () => {
    cancelAnimationFrame(frame);
    if (!playing) return;
    playing = false;
    label(play, 'Play');
    stand();
    preview.look();
  };
  const cut = () => {
    if (!filming) return;
    filming = false;
    label(film, 'Save video');
    say('');
    preview.cut();
  };

  const matched = async (): Promise<boolean> => {
    const mine = turn;
    while (held && mine === turn) if (await preview.finish()) return mine === turn;
    return false;
  };

  const start = async () => {
    playing = true;
    label(play, 'Stop');
    // Refused only where the drawing has failed, which is said already.
    if (!(await matched().catch(() => false)) || !playing) return;
    let elapsed: number = rebuilt ? STARTS.rebuilt : STARTS.first;
    let last = performance.now();
    let moment = rebuilt ? 1 : 0;
    const step = (now: number) => {
      elapsed = (elapsed + Math.min(LONGEST_FRAME, Math.max(0, now - last))) % LASTS;
      last = now;
      const next = momentAt(elapsed);
      if (next !== moment) {
        moment = next;
        preview.at(moment, kind());
        preview.look();
      }
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };

  /** Said only now and then, or whoever hears the page would hear nothing else. */
  const makeFilm = () => {
    let said = -1;
    return preview.film(kind(), (part) => {
      const tenth = Math.floor(part * 10);
      if (!filming || tenth === said) return;
      said = tenth;
      say(`Making the video: ${tenth * 10}%`);
    });
  };

  const recolourPlace = find('recolour-place');
  const recolour = (to: number) => {
    preview.recolour(to / RECOLOUR.max);
    showRecolour(to, RECOLOUR);
  };
  const showRecolour = numberControl(recolourPlace, 'recolour', (value) => {
    recolour(Math.round(Math.min(RECOLOUR.max, Math.max(RECOLOUR.min, Number(value) || 0))));
    // What moves goes on, in the new colours. Which tile goes where is as it was, so nothing is laid again.
    cut();
    preview.look();
    recoloured();
  });
  recolour(RECOLOUR.usual);

  const change = (picture: Parameters<Preview['second']>[0], called = '') => {
    held = picture !== undefined;
    preview.second(picture);
    show(held);
    name.textContent = called;
    label(choose as HTMLButtonElement, held ? 'Change' : 'Choose second picture');
    for (const part of [name, remove, options]) part.hidden = !held;
    find('rebuild-about').hidden = held;
    say('');
    if (held && !canFilm) cannotFilm();
    redraw();
  };

  let chosenLast = 0;
  const use = async (chosen: File | undefined) => {
    if (!chosen) return;
    const ask = ++chosenLast;
    say(`Reading ${chosen.name}…`);
    try {
      const { pixels } = await loadPicture(chosen);
      if (ask === chosenLast) change(pixels, chosen.name);
    } catch (error) {
      if (ask !== chosenLast) return;
      say(error instanceof UnreadablePicture ? error.message : 'Something went wrong reading that picture.');
      if (!(error instanceof UnreadablePicture)) console.error(error);
    }
  };

  file.addEventListener('change', () => {
    void use(file.files?.[0]);
    // So that choosing the same file again, once it has been edited, is still a change.
    file.value = '';
  });
  remove.addEventListener('click', () => {
    chosenLast++;
    change(undefined);
    // The button is gone from under the keyboard.
    file.focus();
  });
  // These are not settings, which is what the form takes every other control for.
  group.addEventListener('input', (event) => {
    event.stopPropagation();
    if (event.target === file || recolourPlace.contains(event.target as Node)) return;
    show([...shows].find(({ checked }) => checked)?.value === 'rebuilt');
    // Another movement goes on from where this one has got to; what is being filmed is no longer what is asked for.
    if (event.target === movement) cut();
    else redraw();
  });
  play.addEventListener('click', () => {
    if (playing) stop();
    else void start();
  });
  film.addEventListener('click', () => {
    if (filming) {
      cut();
      return;
    }
    filming = true;
    label(film, 'Cancel');
    say('Making the video: 0%');
    makeFilm().then(
      ({ bytes, shape }) => {
        if (!filming) return;
        filming = false;
        label(film, 'Save video');
        say('The video is saved.');
        save(bytes, 'video/mp4', `imgsvg-${shape}.mp4`);
      },
      (error: unknown) => {
        const why = error instanceof NoFilm ? error.why : 'failed';
        // One that was called off has been seen to, and another may have been begun since.
        if (why === 'cut') return;
        filming = false;
        label(film, 'Save video');
        if (why === 'cannot') cannotFilm();
        else {
          say('The video could not be made. Try again.');
          console.error(error);
        }
      },
    );
  });

  file.disabled = true;
  say('Open a first picture to begin.');
  show(false);

  return {
    get rebuilt() {
      return rebuilt;
    },
    ready() {
      if (!file.disabled) return;
      file.disabled = false;
      say('');
    },
    changed(clear) {
      find('clear-hint').hidden = !clear || !canFilm;
      turn++;
      stop();
      cut();
      stand();
    },
    matched,
    hold(moment) {
      preview.at(moment, kind());
      preview.look();
    },
    film: makeFilm,
  };
}
