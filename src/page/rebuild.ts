/**
 * The Rebuild group: the pictures made from the tiles of the first, which of them is on show, and the tiles going from
 * one to the next and into a video. None of it is in the settings, since a link cannot hold a picture.
 */
import {
  lengthOf,
  momentAt,
  MOTION_LIMITS,
  MOVEMENTS,
  onwards,
  retimed,
  startsOf,
  TIMES,
  usual,
  WAYS,
  type MovementId,
  type Path,
  type Route,
  type WayId,
} from '../core/movement';
import type { Film } from '../draw/engine';
import { FRAMES, framing, kept, type FitId, type FrameId } from '../draw/framing';
import { numberControl } from './controls';
import { createPictures } from './pictures';
import { NoFilm, type Preview } from './preview';

interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rebuild {
  /** Which picture is on show, the first being 0 and the others made from its tiles. */
  readonly shown: number;
  /** There is a first picture, of this name, whose tiles there are to use. */
  ready(name: string): void;
  /**
   * Something is drawn otherwise now, so large and on a background that is clear or is not: what moves is stopped, and
   * what is being worked out is let go.
   */
  changed(clear: boolean, size: Size): void;
  /** Works out which tile goes where in a picture, or in all of them, unless something changes first. */
  matched(picture?: number): Promise<boolean>;
  /** Puts it at a moment, for a test. */
  hold(moment: number): void;
  film(): Promise<Film>;
}

/** How far the tiles go towards another picture's colours, in hundredths. All the way, each looks like what was chosen. */
const RECOLOUR = { min: 0, max: 100, usual: 100 } as const;

/** The longest a frame may be taken to have lasted: a page that was hidden goes on from where it was. */
const LONGEST_FRAME = 100;
/** How long the tiles may be worked at before it is said how far that has got, in milliseconds. */
const SOON = 300;

/** Calls something with each tenth that is reached, and no more often, or whoever hears the page would hear nothing else. */
function tenths(told: (hundredths: number) => void): (part: number) => void {
  let said = -1;
  return (part) => {
    const tenth = Math.floor(part * 10);
    if (tenth === said) return;
    said = tenth;
    told(tenth * 10);
  };
}

export function createRebuild(
  group: HTMLElement,
  {
    preview,
    mosaic,
    redraw,
    flush,
    recoloured,
    save,
  }: {
    readonly preview: Preview;
    /** Where the mosaic is, to show in it what a video keeps. */
    readonly mosaic: HTMLElement;
    /** Something else is to be on show. */
    readonly redraw: () => void;
    /** Draws now what is waiting to be, or it would stop what is begun before it. */
    readonly flush: () => void;
    /** What is on show has other colours, and is drawn already: its file is another. */
    readonly recoloured: () => void;
    readonly save: (parts: BlobPart, type: string, name: string) => void;
  },
): Rebuild {
  const find = <T extends HTMLElement>(id: string) => group.querySelector<T>(`#${id}`)!;
  const options = find('rebuild-options');
  const movement = find<HTMLSelectElement>('movement');
  const play = find<HTMLButtonElement>('play');
  const film = find<HTMLButtonElement>('film');
  const word = find('rebuild-word');

  movement.append(...Object.entries(MOVEMENTS).map(([id, label]) => new Option(label, id)));
  const way = find<HTMLSelectElement>('way');
  /** Which picture the controls are for, by its number, or all of them. */
  const whose = find<HTMLSelectElement>('whose');
  const frames = find<HTMLSelectElement>('frame-shape');
  frames.append(...Object.entries(FRAMES).map(([id, { name }]) => new Option(name, id)));
  const fits = group.querySelectorAll<HTMLInputElement>('[name="fit"]');
  const cutting = document.createElement('div');
  cutting.id = 'cut';
  cutting.hidden = true;
  mosaic.append(cutting);

  let times = TIMES;
  let frame: FrameId = 'picture';
  let fit: FitId = 'fill';
  let size: Size = { width: 1, height: 1 };
  /** How the tiles came to the last picture there was, for the next to begin with. */
  let last: Path = usual('sweep');
  /** Goes up with each change, so that what was begun before it can tell. */
  let turn = 0;
  let ticking = 0;
  let playing = false;
  /** While it plays: which moment it is, and how long after the start, in milliseconds. */
  let moment = 0;
  let elapsed = 0;
  /** Goes up with each time it is played, as one may be stopped and begun again while the first is still waiting. */
  let plays = 0;
  let filming = false;
  /** Goes up as a video is called off. */
  let films = 0;
  let opened = false;
  let canFilm = typeof VideoEncoder === 'function';

  const say = (words: string) => {
    word.textContent = words;
    word.hidden = !words;
  };
  const label = (button: HTMLButtonElement, words: string) => {
    button.querySelector('span')!.textContent = words;
  };
  const pictures = createPictures(
    { list: find('pictures'), file: find<HTMLInputElement>('more'), full: find('full-hint') },
    { changed: (fresh) => listed(fresh), chosen: () => redraw(), say, path: () => last },
  );
  const paths = (): readonly Path[] => pictures.added.map(({ path }) => path);
  const route = (): Route => ({ paths: paths(), ...times });
  const stand = () => preview.at(pictures.shown, paths());
  const cannotFilm = () => {
    canFilm = false;
    film.disabled = true;
    say('This browser cannot make a video.');
  };

  const stop = () => {
    cancelAnimationFrame(ticking);
    if (!playing) return;
    playing = false;
    label(play, 'Play');
    if (!filming) say('');
    stand();
    preview.look();
  };
  const cut = () => {
    if (!filming) return;
    filming = false;
    films++;
    label(film, 'Save video');
    say('');
    preview.cut();
  };

  const matched = async (picture?: number, told?: (part: number) => void): Promise<boolean> => {
    const mine = turn;
    while (pictures.added.length && mine === turn) {
      const part = await preview.finish(picture);
      if (part >= 1) return mine === turn;
      told?.(part);
    }
    return false;
  };
  /** The same for all, saying how far it has got where it takes long, until that is no longer wanted. */
  const matchedAll = async (wanted: () => boolean): Promise<boolean> => {
    const began = performance.now();
    let said = false;
    const tell = tenths((hundredths) => {
      say(`Working out where the tiles go: ${hundredths}%`);
      said = true;
    });
    const done = await matched(undefined, (part) => {
      if (wanted() && performance.now() - began > SOON) tell(part);
    });
    if (said && wanted()) say('');
    return done;
  };

  const start = async () => {
    playing = true;
    // Said before the match is waited for, as the motion may be changed meanwhile.
    const { shown, added } = pictures;
    // One that has come to its end begins again.
    moment = !times.loops && shown === added.length ? 0 : shown;
    elapsed = startsOf(route(), moment);
    const mine = ++plays;
    label(play, 'Stop');
    // Refused only where the drawing has failed, which is said already.
    const done = await matchedAll(() => playing && mine === plays && !filming).catch(() => false);
    if (!done || !playing || mine !== plays) return;
    let before = performance.now();
    const step = (now: number) => {
      const next = onwards(elapsed, Math.min(LONGEST_FRAME, Math.max(0, now - before)), route());
      before = now;
      elapsed = next.elapsed;
      if (next.over) {
        pictures.show(pictures.added.length);
        stop();
        // All that is said of what is on show is of another picture now.
        redraw();
        return;
      }
      const at = momentAt(elapsed, route());
      if (at !== moment) {
        moment = at;
        preview.at(moment, paths());
        preview.look();
      }
      ticking = requestAnimationFrame(step);
    };
    ticking = requestAnimationFrame(step);
  };

  const makeFilm = async () => {
    const mine = films;
    // Refused where something has changed, which has called it off already, or the drawing has failed.
    const done = await matchedAll(() => filming && mine === films);
    if (!done || mine !== films) throw new NoFilm('cut', 'It was called off.');
    const tell = tenths((hundredths) => {
      if (filming) say(`Making the video: ${hundredths}%`);
    });
    return preview.film({ route: route(), frame, fit }, tell);
  };

  /** What the controls are for: one picture after the first, or all of them. */
  const meant = () => {
    const one = pictures.added.find(({ number }) => String(number) === whose.value);
    return one ? [one] : pictures.added;
  };

  /** The sliders, each shown what the motion says. */
  const showers = (['duration', 'pause', 'spread', 'curve', 'spin'] as const).map((key) => {
    const limits = MOTION_LIMITS[key];
    const show = numberControl(find(`${key}-place`), key, (value) => {
      const { min, max, step } = limits;
      const held = Math.min(max, Math.max(min, Number(value) || 0));
      // Tenths as they are written: a third of a tenth more would show in the box.
      const to = Number((Math.round(held / step) * step).toFixed(1));
      if (key === 'duration' || key === 'pause') move({ ...times, [key]: to });
      else go((path) => ({ ...path, [key]: to }));
    });
    return (path: Path) => show({ ...times, ...path }[key], limits);
  });
  const showMotion = () => {
    // Where they are for all, what is shown is the first of them, which may be unlike the rest.
    const path = meant()[0]?.path ?? last;
    showers.forEach((show) => show(path));
    movement.value = path.movement;
    const ways = Object.entries(WAYS[path.movement]);
    way.replaceChildren(...ways.map(([id, label]) => new Option(label, id)));
    way.value = path.way;
    way.disabled = ways.length < 2;
    const flips = path.movement === 'flip';
    for (const input of find('curve-place').querySelectorAll('input')) input.disabled = flips;
    find('flip-hint').hidden = !flips;
    find('scatter-hint').hidden = !way.disabled;
    showFilm();
  };
  /** How long and how large the video is, and what it keeps of the mosaic. */
  const showFilm = () => {
    const { width, height } = framing(size, frame, fit);
    find('film-length').textContent = `The video is ${lengthOf(route()) / 1000} seconds long, ${width} × ${height}.`;
    for (const input of fits) input.disabled = frame === 'picture';
    const keeps = pictures.added.length ? kept(size, frame, fit) : undefined;
    cutting.hidden = !keeps;
    if (keeps) for (const side of ['left', 'top', 'width', 'height'] as const) cutting.style[side] = `${keeps[side]}%`;
  };
  /** The tiles go another way, or in another time, from now on. What plays goes on from the moment it is at. */
  const go = (change: (path: Path) => Path) => {
    for (const one of meant()) one.path = change(one.path);
    moved();
  };
  const move = (to: typeof times) => {
    if (playing && (to.duration !== times.duration || to.pause !== times.pause))
      elapsed = retimed(elapsed, route(), { ...route(), ...to });
    times = to;
    moved();
  };
  const moved = () => {
    showMotion();
    // What is being filmed is no longer what is asked for.
    cut();
    if (!playing) {
      stand();
      return;
    }
    preview.at(moment, paths());
    preview.look();
  };
  movement.addEventListener('input', () => {
    const to = movement.value as MovementId;
    go((path) => usual(to, path));
  });
  way.addEventListener('input', () => {
    const to = way.value as WayId;
    // Not every movement can go every way.
    go((path) => (to in WAYS[path.movement] ? { ...path, way: to } : path));
  });
  whose.addEventListener('input', showMotion);
  for (const input of group.querySelectorAll<HTMLInputElement>('[name="ending"]'))
    input.addEventListener('input', () => move({ ...times, loops: input.value === 'loop' }));
  frames.addEventListener('input', () => {
    frame = frames.value as FrameId;
    showFilm();
    cut();
  });
  for (const input of fits)
    input.addEventListener('input', () => {
      fit = input.value as FitId;
      showFilm();
      cut();
    });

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

  /** There are other pictures now, or in another order. */
  const listed = (fresh: Parameters<Preview['others']>[1]) => {
    const { added } = pictures;
    preview.others(
      added.map(({ number }) => number),
      fresh,
    );
    last = added.at(-1)?.path ?? last;
    const was = whose.value;
    whose.replaceChildren(
      new Option('All pictures', 'all'),
      ...added.map(({ number, name }, i) => new Option(`${i + 2} ${name}`, String(number))),
    );
    whose.value = was;
    if (whose.selectedIndex < 0 || added.length < 2) whose.value = 'all';
    find('whose-row').hidden = added.length < 2;
    options.hidden = !added.length;
    find('rebuild-about').hidden = added.length > 0;
    if (added.length && !canFilm) cannotFilm();
    showMotion();
    redraw();
  };

  // These are not settings, which is what the form takes every other control for.
  group.addEventListener('input', (event) => {
    event.stopPropagation();
  });
  play.addEventListener('click', () => {
    // What it said when it was pressed, as the drawing stops what plays.
    const said = playing;
    flush();
    if (said) stop();
    else void start();
  });
  film.addEventListener('click', () => {
    if (filming) {
      cut();
      return;
    }
    flush();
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

  showMotion();
  say('Open a first picture to begin.');

  return {
    get shown() {
      return pictures.shown;
    },
    ready(name) {
      if (!opened) say('');
      opened = true;
      pictures.first(name);
    },
    changed(clear, measured) {
      size = measured;
      showFilm();
      find('clear-hint').hidden = !clear || !canFilm;
      turn++;
      stop();
      cut();
      stand();
    },
    matched: (picture) => matched(picture),
    hold(at) {
      preview.at(at, paths());
      preview.look();
    },
    film: makeFilm,
  };
}
