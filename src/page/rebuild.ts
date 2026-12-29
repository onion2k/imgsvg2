/**
 * The Video group: the pictures made from the tiles of the first, which of them is on show, and the tiles going from
 * nothing and from one to the next, and into a video. None of it is in the settings, since a link cannot hold a picture.
 */
import {
  arrivesAt,
  lengthOf,
  MOTION_LIMITS,
  MOVEMENTS,
  onwards,
  spansOf,
  retimed,
  startsOf,
  stays,
  TIMES,
  usual,
  WAYS,
  type MovementId,
  type Path,
  type Route,
  type WayId,
} from '../core/movement';
import type { Proportions } from '../core/rebuild';
import type { ShapeId } from '../core/shapes';
import type { Film } from '../draw/engine';
import { RATE } from '../draw/film';
import { pixelReader } from '../draw/footage';
import { FRAMES, framing, kept, type FitId, type FrameId } from '../draw/framing';
import { staged, stageAt, standsFor, type Stage, type Staging } from '../draw/staging';
import type { Clip } from './clip';
import { numberControl } from './controls';
import { createFootage } from './footage';
import type { Plain } from './messages';
import { createKept } from './kept';
import { createPictures, PLAIN, type Added, type Times } from './pictures';
import { NoFilm, type Preview } from './preview';
import { createShelf, type Choices } from './shelf';
import { createStaging } from './staging';
import { createStrip } from './strip';

interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Rebuild {
  /** Which picture is on show, the first being 0 and the others made from its tiles. */
  readonly shown: number;
  /** There is a first picture, read from this file, whose tiles there are to use, or the first frame of a clip. */
  ready(file: File, small: Blob | undefined, clip?: Clip): void;
  /** Shows the pictures that were kept, as they are in the store now. */
  shelve(): void;
  /**
   * Something is drawn otherwise now, so large, in this shape and on a background that is clear or is not: what moves is
   * stopped, and what is being worked out is let go.
   */
  changed(clear: boolean, size: Size, shape: ShapeId): void;
  /** Works out which tile goes where in a picture, or in all of them, unless something changes first. */
  matched(picture?: number): Promise<boolean>;
  /** Puts it at a moment, for a test. */
  hold(moment: number): void;
  /** The same, but at so many seconds into the video, with all there is to see. */
  holdAt(seconds: number): Promise<void>;
  /** Resolves once the frame at Start is what is on show. */
  settled(): Promise<void>;
  film(): Promise<Film>;
}

/** How far the tiles go towards another picture's colours, in hundredths. All the way, each looks like what was chosen. */
const RECOLOUR = { min: 0, max: 100, usual: 100 } as const;

/** The longest a frame may be taken to have lasted: a page that was hidden goes on from where it was. */
const LONGEST_FRAME = 100;
/** How long the tiles may be worked at before it is said how far that has got, in milliseconds. */
const SOON = 300;
/** How long one picture by itself stands until it is told otherwise, in seconds. */
const ALONE = 3;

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
  /** Where the pictures are, in their order and for as long as they last. */
  place: HTMLElement,
  {
    preview,
    mosaic,
    redraw,
    flush,
    recoloured,
    still,
    save,
    open,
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
    /** Another frame of the clip is to be laid, as large as the last. */
    readonly still: (pixels: Plain) => void;
    readonly save: (parts: BlobPart, type: string, name: string) => void;
    /** This is to be the first picture. */
    readonly open: (file: File) => void;
  },
): Rebuild {
  const find = <T extends HTMLElement>(id: string) => group.querySelector<T>(`#${id}`)!;
  const options = find('rebuild-options');
  const movement = find<HTMLSelectElement>('movement');
  const play = find<HTMLButtonElement>('play');
  const film = find<HTMLButtonElement>('film');
  const word = find('rebuild-word');

  for (const [label, still] of [
    ['Tiles stay', true],
    ['Tiles move', false],
  ] as const) {
    // prettier-ignore
    const these = Object.assign(document.createElement('optgroup'), { label });
    const all = Object.entries(MOVEMENTS) as [MovementId, string][];
    these.append(...all.filter(([id]) => stays(id) === still).map(([id, name]) => new Option(name, id)));
    movement.append(these);
  }
  const way = find<HTMLSelectElement>('way');
  /** Which picture the controls are for, by its number, or all of them. */
  const whose = find<HTMLSelectElement>('whose');
  const frames = find<HTMLSelectElement>('frame-shape');
  frames.append(...Object.entries(FRAMES).map(([id, { name }]) => new Option(name, id)));
  const fits = group.querySelectorAll<HTMLInputElement>('[name="fit"]');
  const proportions = group.querySelectorAll<HTMLInputElement>('[name="proportions"]');
  const sharps = group.querySelectorAll<HTMLInputElement>('[name="sharp"]');
  const cutting = document.createElement('div');
  cutting.id = 'cut';
  cutting.hidden = true;
  mosaic.append(cutting);

  let times = TIMES;
  /** How long a picture stands, once that has been asked for. */
  let pause: number | undefined;
  let shape: ShapeId = 'square';
  let frame: FrameId = 'picture';
  let fit: FitId = 'fill';
  let size: Size = { width: 1, height: 1 };
  /** The first picture, and how it comes from nothing and the last goes to it. One that is added begins with the same. */
  const first: Omit<Added, 'file' | 'name'> & { name: string } = { number: 0, name: '', path: usual('fade'), ...PLAIN };
  /** What was chosen for one that is on its way from the shelf to be the first. */
  let opening: { readonly file: File; readonly choices: Choices } | undefined;
  let firstFile: File | undefined;
  /** Goes up with each change, so that what was begun before it can tell. */
  let turn = 0;
  let ticking = 0;
  let playing = false;
  /** While it plays: what there was to see last, how long after the start, and since it was begun, in milliseconds. */
  let seen: Stage = { moment: 0 };
  let elapsed = 0;
  let since = 0;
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
  const shelf = createKept(
    { place: find('kept'), list: find('kept-list'), word: find('kept-word') },
    {
      shelf: createShelf(),
      add: (file, choices) => pictures.add(file, choices),
      first: (file, choices) => {
        opening = { file, choices };
        open(file);
      },
    },
  );
  const strip = createStrip(place, {
    choose(number) {
      // Chosen again, the controls are for all of them once more.
      whose.value = whose.value === String(number) ? 'all' : String(number);
      showMotion();
      find('motion').scrollIntoView();
    },
    order: (number, to) => pictures.move(number, to),
    grasp(number, key) {
      const one = everyOne().find((picture) => picture.number === number)!;
      const had = one[key];
      const set = (to: number | undefined) => reroute(() => (one[key] = to));
      const shot = rows.staging.shots?.[everyOne().indexOf(one)];
      return {
        from: had ?? times[key],
        limits: MOTION_LIMITS[key],
        shares: key === 'pause' && shot?.how === 'framings' ? shot.framings.length : 1,
        set,
        back: () => set(had),
      };
    },
  });
  const pictures = createPictures(
    { place, file: find<HTMLInputElement>('more'), full: find('full-hint'), keepers: find('keepers') },
    {
      changed: (fresh) => listed(fresh),
      chosen: () => chosen(),
      say,
      path: () => first.path,
      keeper: (file, as) => shelf.keeper(file, as),
      room: (is) => shelf.room(is),
    },
  );
  const everyOne = () => [first, ...pictures.added];
  /** Copied, as a route is held to what it was before a time was changed. */
  const own = () => everyOne().map(({ duration, pause }) => ({ duration, pause }));
  const paths = (): readonly Path[] => pictures.added.map(({ path }) => path);
  const rows = createStaging(group, mosaic, {
    changed: (change) => reroute(change),
    looked: () => preview.look(),
  });
  /** What is chosen for the picture on show: the rows for its camera, how it is brought to the first's proportions, and if it is sharp. */
  const showPicture = () => {
    const { added, shown } = pictures;
    rows.list([first, ...added], shown);
    const one = added[shown - 1];
    find('this-picture-name').textContent = one ? `This picture: ${shown + 1} ${one.name}` : added.length ? `This picture: 1 ${first.name}` : 'This picture'; // prettier-ignore
    // The first is what the others are brought to.
    find('proportions-row').hidden = !one;
    for (const input of proportions) input.checked = input.value === one?.proportions;
    find('whole-hint').hidden = one?.proportions !== 'whole';
    for (const input of sharps) input.checked = (input.value === 'on') === onShow().sharp;
    showSharp();
  };
  const onShow = () => pictures.added[pictures.shown - 1] ?? first;
  /** Why what is chosen may not be seen. */
  const showSharp = () => {
    const hint = find('sharp-hint');
    hint.hidden = !onShow().sharp;
    // Said only once it is so, as it is heard with the control.
    hint.textContent = hint.hidden ? '' : standsFor(pictures.shown, route(), staging()) ? 'It fades from its tiles to the picture itself while it stands. The still preview and the SVG stay in tiles.' : 'There is no pause for it to be sharp in, so it stays in tiles.'; // prettier-ignore
  };
  const footage = createFootage(group, (what) => {
    stop();
    cut();
    showFilm();
    if (what === 'start') void settle();
  });
  /** Which picture is on show, a clip being the only one. */
  const shownNow = () => (footage.clip ? 0 : pictures.shown);
  const pixels = pixelReader();
  let settling: Promise<void> | undefined;
  let unsettled = false;
  /** Shows the frame at Start. While one is being found only the newest that is wanted waits, or a slider would drag them all. */
  const settle = (): Promise<void> => {
    unsettled = true;
    settling ??= (async () => {
      while (unsettled && footage.clip) {
        unsettled = false;
        const { clip, start } = footage;
        const image = await clip.still(start);
        if (clip !== footage.clip || unsettled) image.close();
        else still(pixels(image));
      }
    })()
      .catch(() => say('That part of the video could not be read.'))
      .finally(() => (settling = undefined));
    return settling;
  };
  let stopClip = () => {};
  const chosen = () => {
    showPicture();
    redraw();
  };
  const several = () => pictures.added.length > 0;
  const build = () => (rows.builds ? first.path : undefined);
  /** What there is to see, with each picture going from one framing to the next as its tiles come to it. */
  const staging = (): Staging => {
    const { shots, ...rest } = rows.staging;
    const all = [first, ...pictures.added];
    return {
      ...rest,
      shots: shots?.map((shot, i) => (shot.how === 'framings' ? { ...shot, path: all[i]?.path } : shot)),
      sharp: all.flatMap(({ sharp }, i) => (sharp ? [i] : [])),
    };
  };
  const route = (): Route => staged({ paths: paths(), build: build(), ...times, own: own() }, staging());
  const see = ({ moment, ...stage }: Stage) => {
    if (footage.clip) {
      preview.at({});
      return;
    }
    preview.at({ moment, paths: paths(), build: build(), stage, frame, fit });
  };
  const stand = () => see({ moment: shownNow() });
  const cannotFilm = () => {
    canFilm = false;
    film.disabled = true;
    say('This browser cannot make a video.');
  };

  const stop = () => {
    cancelAnimationFrame(ticking);
    if (!playing) return;
    playing = false;
    strip.line(undefined);
    label(play, 'Play');
    stopClip();
    rows.mark(opened && !footage.clip);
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
    if (footage.clip || !several()) return true;
    while (several() && mine === turn) {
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

  const playClip = (clip: Clip) => {
    const { start, length } = footage;
    const end = clip.play(start, start + length, (image) => preview.frame(image));
    stopClip = () => {
      end();
      preview.frame(undefined);
      stopClip = () => {};
    };
  };
  const start = async () => {
    playing = true;
    if (footage.clip) {
      label(play, 'Stop');
      playClip(footage.clip);
      return;
    }
    // Said before the match is waited for, as the motion may be changed meanwhile.
    const { shown, added } = pictures;
    // One that has come to its end begins again.
    const from = !times.loops && shown === added.length ? 0 : shown;
    // All there is to see before the tiles set off is seen too, of the first picture and of any that moves.
    const stirs = from === 0 ? rows.stirs || (rows.builds && !times.loops) : rows.staging.shots !== undefined;
    const whole = stirs || [first, ...added][from]!.sharp;
    elapsed = whole ? arrivesAt(route(), from) : startsOf(route(), from);
    since = 0;
    seen = { moment: shown };
    rows.mark(false);
    const mine = ++plays;
    label(play, 'Stop');
    // Refused only where the drawing has failed, which is said already.
    const done = await matchedAll(() => playing && mine === plays && !filming).catch(() => false);
    if (!done || !playing || mine !== plays) return;
    let before = performance.now();
    const step = (now: number) => {
      const by = Math.min(LONGEST_FRAME, Math.max(0, now - before));
      const next = onwards(elapsed, by, route());
      before = now;
      since += by;
      elapsed = next.elapsed;
      strip.line(elapsed);
      if (next.over) {
        pictures.show(pictures.added.length);
        showPicture();
        stop();
        // All that is said of what is on show is of another picture now.
        redraw();
        return;
      }
      const { moment, over } = seen;
      seen = stageAt(elapsed, route(), staging(), since);
      if (seen.moment !== moment || rows.stirs || seen.over?.part !== over?.part) {
        see(seen);
        preview.look();
      }
      ticking = requestAnimationFrame(step);
    };
    ticking = requestAnimationFrame(step);
  };

  const filmClip = async (clip: Clip, told: (part: number) => void) => {
    const mine = films;
    // The scene is to be that of the frame at Start, under the newest settings.
    await settling;
    await preview.drawn();
    if (mine !== films) throw new NoFilm('cut', 'It was called off.');
    const { start, frames: count } = footage;
    const { file, size: read } = clip;
    return preview.filmClip({ file, size: read, start, count, frame, fit }, (at) => clip.step(at), told);
  };
  const makeFilm = async () => {
    const mine = films;
    const tell = tenths((hundredths) => {
      if (filming) say(`Making the video: ${hundredths}%`);
    });
    if (footage.clip) return filmClip(footage.clip, tell);
    // Refused where something has changed, which has called it off already, or the drawing has failed.
    const done = await matchedAll(() => filming && mine === films);
    if (!done || mine !== films) throw new NoFilm('cut', 'It was called off.');
    return preview.film({ route: route(), staging: staging(), frame, fit }, tell);
  };

  /** The first has a movement only where it comes from nothing, or goes from one framing to another. */
  const firstGoes = () => rows.builds || rows.staging.shots?.[0]?.how === 'framings';
  /** The pictures that have a movement of their own to choose. */
  const comeTo = () => (firstGoes() ? everyOne() : pictures.added);
  /** What the controls are for: one of the pictures, or all that have a movement. */
  const meant = () => {
    const one = everyOne().find(({ number }) => String(number) === whose.value);
    return one ? [one] : comeTo();
  };

  /** The sliders, each shown what the motion says. */
  const showers = (['duration', 'pause', 'spread', 'curve', 'spin'] as const).map((key) => {
    const limits = MOTION_LIMITS[key];
    const show = numberControl(find(`${key}-place`), key, (value) => {
      const { min, max, step } = limits;
      const held = Math.min(max, Math.max(min, Number(value) || 0));
      // Tenths as they are written: a third of a tenth more would show in the box.
      const to = Number((Math.round(held / step) * step).toFixed(1));
      if (key === 'duration' || key === 'pause') retime(key, to);
      else go((path) => ({ ...path, [key]: to }));
    });
    return (path: Path, own: Times) =>
      show(key === 'duration' || key === 'pause' ? (own[key] ?? times[key]) : path[key], limits);
  });
  const showMotion = () => {
    // Where they are for all, what is shown is the first of them, which may be unlike the rest.
    const one = meant()[0] ?? first;
    const { path } = one;
    // Of all of them, what they have in common is said.
    const own = whose.value === 'all' && several() ? {} : one;
    showers.forEach((show) => show(path, own));
    movement.value = path.movement;
    const ways = Object.entries(WAYS[path.movement]);
    way.replaceChildren(...ways.map(([id, label]) => new Option(label, id)));
    way.value = path.way;
    // One picture that is not built goes nowhere, and neither does the first of several come from anywhere.
    const none = one === first && !firstGoes();
    const [name, flips, still] = [MOVEMENTS[path.movement], path.movement === 'flip', stays(path.movement)];
    const together = path.movement === 'fade';
    const oneWay = ways.length < 2;
    movement.disabled = none;
    way.disabled = none || oneWay;
    for (const [key, idle] of [
      ['spread', together],
      ['curve', flips || still],
      ['spin', still],
    ] as const)
      // prettier-ignore
      for (const input of find(`${key}-place`).querySelectorAll('input')) input.disabled = none || idle;
    // By itself it stands for its Duration too, but among others nothing comes to it.
    for (const input of find('duration-place').querySelectorAll('input')) input.disabled = whose.value === String(first.number) && several() && !rows.builds; // prettier-ignore
    const hint = (id: string, words: string | false) => {
      find(id).textContent = words || '';
      find(id).hidden = none || !words;
    };
    hint('way-hint', oneWay && (together ? `${name} is all at once, so it has no direction.` : `${name} goes all over, so it has no direction.`)); // prettier-ignore
    hint('place-hint', flips ? 'Tiles that flip stay where they are, so their paths have no curve.' : together ? 'Tiles stay where they are and change together, so there is no spread, curve or spin.' : still && 'Tiles stay where they are, so there is no curve or spin.'); // prettier-ignore
    find('still-hint').hidden = comeTo().length > 0 || rows.stirs || first.sharp;
    showSharp();
    showFilm();
  };
  /** The strip as the video now is. With one picture, or a clip, there is no order to show. */
  const showStrip = () => {
    const all = everyOne();
    place.hidden = !!footage.clip || !several();
    strip.lay(
      spansOf(route()),
      all.map(({ number, name, path }, i) => ({ number, name, movement: MOVEMENTS[path.movement], piece: pictures.pieces[i]! })), // prettier-ignore
      whose.value,
    );
    // At once, or it would be seen for a moment where the pieces were.
    if (playing) strip.line(elapsed);
  };
  /** How long and how large the video is, and what it keeps of the mosaic. */
  const showFilm = () => {
    showStrip();
    const { width, height } = framing(size, frame, fit);
    const lasts = footage.clip ? Number((footage.frames / RATE).toFixed(2)) : lengthOf(route()) / 1000;
    find('film-length').textContent =
      `The video is ${lasts} ${lasts === 1 ? 'second' : 'seconds'} long, ${width} × ${height}.`;
    for (const input of fits) input.disabled = frame === 'picture';
    const keeps = opened ? kept(size, frame, fit) : undefined;
    rows.frame(keeps);
    cutting.hidden = !keeps;
    if (keeps) for (const side of ['left', 'top', 'width', 'height'] as const) cutting.style[side] = `${keeps[side]}%`;
  };
  /** The tiles go another way, or in another time, from now on. What plays goes on from the moment it is at. */
  const go = (change: (path: Path) => Path) => {
    // Told of all, the first follows though it is not built, or it would come another way once it was.
    const these = whose.value === 'all' ? new Set([first, ...meant()]) : meant();
    // It takes longer to change to another framing in place than to turn over to it.
    reroute(() => {
      for (const one of these) one.path = change(one.path);
    });
  };
  /**
   * The pauses that are to be remembered, once they rest: one that is dragged is another at every step, and each time the
   * shelf writes the whole file again.
   */
  const unsaid = new Map<File, number | undefined>();
  let resting = 0;
  const remember = (file: File, pause: number | undefined) => {
    unsaid.set(file, pause);
    clearTimeout(resting);
    resting = window.setTimeout(() => {
      for (const [one, its] of unsaid) shelf.chosen(one, { pause: its });
      unsaid.clear();
    }, 250);
  };
  /** The way round is another, and what plays is to be at the same moment of it. */
  const reroute = (change: () => void) => {
    const was = route();
    const pauses = new Map(everyOne().map((one) => [one, one.pause]));
    change();
    for (const [one, had] of pauses) {
      const file = 'file' in one ? one.file : firstFile;
      if (file && one.pause !== had) remember(file, one.pause);
    }
    if (playing) elapsed = retimed(elapsed, was, route());
    showWhose();
    moved();
  };
  /** One picture has a time of its own from now on or, told of all, none has. */
  const retime = (key: keyof Times, to: number) => {
    // By itself, the first is all there are, and one that came from the shelf with a time of its own goes on having one.
    const alone = !several() && first[key] !== undefined ? first : undefined;
    const one = whose.value === 'all' ? alone : meant()[0];
    reroute(() => {
      if (one) {
        one[key] = to;
        return;
      }
      if (key === 'pause') pause = to;
      times = { ...times, [key]: to };
      for (const each of everyOne()) each[key] = undefined;
    });
  };
  const move = (to: typeof times) => reroute(() => (times = to));
  const moved = () => {
    showMotion();
    // What is being filmed is no longer what is asked for.
    cut();
    if (!playing) {
      stand();
      return;
    }
    seen = stageAt(elapsed, route(), staging(), since);
    see(seen);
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

  for (const input of proportions)
    input.addEventListener('input', () => {
      const one = pictures.added[pictures.shown - 1];
      if (!one) return;
      one.proportions = input.value as Proportions;
      shelf.chosen(one.file, { proportions: one.proportions });
      listed(new Map());
    });
  for (const input of sharps)
    input.addEventListener('input', () => {
      const file = pictures.added[pictures.shown - 1]?.file ?? firstFile;
      onShow().sharp = input.value === 'on';
      if (file) shelf.chosen(file, { sharp: onShow().sharp });
      // No tile goes another way for it, so what plays goes on.
      moved();
    });

  const recolourPlace = find('recolour-place');
  const recolour = (to: number) => {
    preview.recolour(to / RECOLOUR.max);
    rows.recoloured(to / RECOLOUR.max);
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

  /** There are other pictures now, or in another order, or one of them is in other proportions. */
  const listed = (fresh: Parameters<Preview['others']>[1]) => {
    const { added } = pictures;
    preview.others(
      added.map(({ number }) => number),
      fresh,
      added.filter((one) => one.proportions === 'whole').map(({ number }) => number),
    );
    showPicture();
    suit();
    showWhose();
    find('recolour-place').hidden = !added.length;
    find('rebuild-about').hidden = added.length > 0;
    if (added.length && !canFilm) cannotFilm();
    showMotion();
    redraw();
  };
  /** What nobody has chosen is as suits the pictures there are: one by itself is looked at for longer. */
  const suit = () => {
    rows.suit(shape, several());
    times = { ...times, pause: pause ?? (several() ? TIMES.pause : ALONE) };
  };
  const showWhose = () => {
    const was = whose.value;
    whose.replaceChildren(
      new Option('All pictures', 'all'),
      ...everyOne().map(({ number, name }, i) => new Option(`${i + 1} ${name}`, String(number))),
    );
    whose.value = was;
    // By itself, it is all there are.
    if (whose.selectedIndex < 0 || !several()) whose.value = 'all';
    find('whose-row').hidden = !several();
  };

  // These are not settings, which is what the form takes every other control for.
  for (const one of [group, place])
    one.addEventListener('input', (event) => {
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

  suit();
  showWhose();
  showMotion();
  say('Open a first picture to begin.');

  return {
    get shown() {
      return shownNow();
    },
    ready(file, small, clip) {
      if (!opened || clip || footage.clip) say('');
      opened = true;
      stop();
      cut();
      footage.open(clip);
      // What was there of pictures waits for the next one.
      if (!clip) {
        firstFile = file;
        first.name = file.name;
        const chosenFor = opening?.file === file ? opening.choices : PLAIN;
        first.sharp = chosenFor.sharp;
        first.pause = chosenFor.pause;
        first.duration = undefined;
        pictures.first(file, small, () => first);
      }
      opening = undefined;
      showPicture();
      showWhose();
      options.hidden = false;
      play.disabled = false;
      film.disabled = !canFilm;
      if (!canFilm) cannotFilm();
      rows.fresh();
      rows.mark(!playing && !clip);
    },
    shelve: () => shelf.read(),
    changed(clear, measured, now) {
      size = measured;
      shape = now;
      suit();
      showMotion();
      find('clear-hint').hidden = !clear || !canFilm;
      find('squares-hint').hidden = now !== 'blocks';
      turn++;
      stop();
      cut();
      stand();
    },
    matched: (picture) => matched(picture),
    hold(moment) {
      see({ moment });
      preview.look();
    },
    async holdAt(seconds) {
      if (footage.clip) {
        preview.frame(await footage.clip.still(footage.start + seconds));
        return;
      }
      see(stageAt(seconds * 1000, route(), staging()));
      preview.look();
    },
    settled: async () => settling,
    film: makeFilm,
  };
}
