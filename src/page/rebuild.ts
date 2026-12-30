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
import type { Stereo } from '../core/mixing';
import type { Proportions } from '../core/rebuild';
import type { ShapeId } from '../core/shapes';
import type { Film } from '../draw/engine';
import { RATE } from '../draw/film';
import { readAs } from '../draw/footage';
import { FRAMES, framing, kept, type FitId, type FrameId } from '../draw/framing';
import { soundsOf, staged, stageAt, standsFor, UNSTAGED, type Shot, type Stage, type Staging } from '../draw/staging';
import { openClip, readStill, type Clip, type Follower } from './clip';
import { numberControl } from './controls';
import {
  backFor,
  createFootage,
  framesOf,
  lengthLimits,
  lengthOf as takenOf,
  startOf,
  volumeOf,
  type Take,
} from './footage';
import type { Picture } from './messages';
import { createKept } from './kept';
import { createMusic } from './music';
import { createPictures, PLAIN, type Added, type Times } from './pictures';
import { NoFilm, type Preview } from './preview';
import { createSound, MOST, NoSound } from './sound';
import type { Score } from './sound.worker';
import { createSpeaker } from './speaker';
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
  /** There is a first picture, read from this file as so many pixels, whose tiles there are to use, or the first frame of a clip. */
  ready(file: File, small: Blob | undefined, read: Size, clip?: Clip): void;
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
  /** Resolves once each clip is laid from the frame at its Start. */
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
/** A video with a clip in it that is any longer than this could outgrow the browser's memory, in milliseconds. */
const LONGEST = 120_000;
/** How long a video waits to be heard from its first moment before it begins without that, in milliseconds. */
const HEARD = 1000;
/** How long what is heard is to rest before it is mixed again, in milliseconds. */
const MIXED = 100;
/** How long before its tiles set off the player of a clip is sent to where it will begin, in milliseconds. */
const CUED = 1500;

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

const STILL: Shot = { how: 'still', close: UNSTAGED.close, spot: UNSTAGED.spot };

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
    /** The first is a clip, and another frame of it is to be laid, as large as the last. */
    readonly still: (pixels: Picture) => void;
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
  const mute = find<HTMLButtonElement>('mute');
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
  const first: Omit<Added, 'file' | 'name' | 'take'> & { name: string; take?: Take | undefined } = {
    number: 0,
    name: '',
    path: usual('fade'),
    ...PLAIN,
  };
  /** How large the first is read, whose proportions the others are brought to. */
  let like: Size = { width: 1, height: 1 };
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
      const { take } = one;
      if (take && key === 'pause') {
        const had = take.length;
        const set = (to: number | undefined) => reroute(() => (take.length = to));
        return { from: takenOf(take), limits: lengthLimits(take), shares: 1, set, back: () => set(had) };
      }
      const had = one[key];
      const set = (to: number | undefined) => reroute(() => (one[key] = to));
      const shot = staging().shots?.[everyOne().indexOf(one)];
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
      clip: async (file) => {
        const clip = await openClip(file);
        try {
          const take: Take = { clip, back: backFor(clip, times.duration) };
          const [start, size] = [startOf(take), readAs(clip, like)];
          const still = await readStill(clip, start, size);
          take.read = { start, size };
          return { take, ...still };
        } catch (error) {
          clip.close();
          throw error;
        }
      },
      chosen: () => chosen(),
      say,
      path: () => first.path,
      keeper: (file, as) => shelf.keeper(file, as),
      room: (is) => shelf.room(is),
    },
  );
  const everyOne = () => [first, ...pictures.added];
  const sound = createSound((file) => {
    const take = everyOne().find((one) => one.take?.clip.file === file)?.take;
    if (take) take.hears = 'unread';
    if (music.tune?.file === file) music.failed();
    showSound();
  });
  const music = createMusic(find('music'), {
    sound,
    changed(what) {
      if (what === 'file') {
        listen();
        showSound();
        // A clip by itself that was not heard goes by its player's own clock, which no sound can be kept to.
        if (playing && !going && alone()) stop();
        if (playing) speaker.wake();
      }
      cut();
      hearAgain();
    },
  });
  const speaker = createSpeaker();
  /** What is being found out of clips that have just come, which a video waits for. */
  let listening: Promise<unknown> = Promise.resolve();
  const listened = new WeakSet<Take>();
  /** Finds out if there is anything to hear in each clip that is new, and lets go of the sound of those that are gone. */
  const listen = () => {
    const takes = everyOne().flatMap(({ take }) => take ?? []);
    sound.keep(new Set([...takes.map(({ clip }) => clip.file), ...music.files]));
    for (const take of takes) {
      if (listened.has(take)) continue;
      listened.add(take);
      const heard = sound.open(take.clip.file, take.clip.lasts).then((hears) => {
        take.hears = hears;
        showSound();
        hearAgain();
      });
      listening = Promise.all([listening, heard]);
    }
  };
  /** Says why something will not be heard. */
  const showSound = () => {
    footage.show(onShow().take);
    const silent = everyOne().filter(({ take }) => take?.hears === 'unread' || take?.hears === 'large');
    const large = silent.some(({ take }) => take?.hears === 'large');
    const some = music.tune !== undefined || everyOne().some(({ take }) => take?.hears === 'some');
    mute.hidden = !some;
    const words = [
      silent.length && `No sound can be read from ${silent.map(({ name }) => name).join(', ')}, so it is silent.`,
      large &&
        `A file of that kind can be ${MOST.bytes / 1e6} MB and ${MOST.seconds / 60} minutes at most to be heard.`,
      some && sound.encodes === false && 'This browser cannot save sound, so the video is saved without it.',
    ];
    const hint = find('unheard-hint');
    hint.textContent = words.filter(Boolean).join(' ');
    hint.hidden = !hint.textContent;
  };
  /** What there is to hear, and when, in the video as it now is. */
  const score = (): Score => {
    const only = alone();
    const clips = new Map<number, { key: number; volume: number }>();
    everyOne().forEach(({ take }, picture) => {
      const key = take?.hears === 'some' ? sound.key(take.clip.file) : undefined;
      if (key !== undefined) clips.set(picture, { key, volume: volumeOf(take!) / 100 });
    });
    const { tune } = music;
    const key = tune && sound.key(tune.file);
    const under = key === undefined ? undefined : { key, start: tune!.start, volume: tune!.volume / 100 };
    if (!only) return { length: lengthOf(route()) / 1000, heard: soundsOf(route(), staging()), clips, music: under };
    const length = framesOf(only) / RATE;
    const cut = { before: true, after: true };
    return {
      length,
      heard: [{ picture: 0, at: 0, lasts: length, source: startOf(only), how: 'whole', cut }],
      clips,
      music: under,
    };
  };
  /** Whether there is anything to hear, or may be, once a clip that has just come is listened to. */
  const audible = () =>
    music.tune !== undefined ||
    everyOne().some(({ take }) => take && (take.hears === undefined || take.hears === 'some'));
  /** Goes up with each time the video is mixed to be heard here, so that only the newest is. */
  let hearings = 0;
  let mixes = 0;
  /** While the picture is moving, and not only waited for. */
  let going = false;
  /** What there is to hear, once it is mixed, until the picture goes on with it. */
  let mix: Stereo | undefined;
  const sounded = () => {
    speaker.play(mix, elapsed / 1000, alone() !== undefined || times.loops);
    mix = undefined;
  };
  /** Has the video heard as it now is. What was heard before goes on until this is mixed. */
  const hear = async () => {
    const mine = ++hearings;
    mix = undefined;
    const made = await sound.mix(score()).catch((error: unknown) => {
      if (!(error instanceof NoSound) || error.reason !== undefined) console.error(error);
      return undefined;
    });
    if (!playing || mine !== hearings) return;
    mix = made;
    if (going) sounded();
  };
  /** The same, once changes rest. */
  const hearAgain = () => {
    if (!playing) return;
    hearings++;
    mix = undefined;
    speaker.doubt();
    clearTimeout(mixes);
    mixes = window.setTimeout(() => void hear(), MIXED);
  };
  /** Has what there is to hear ready for the first moment, where that does not take long. */
  const ready = async () => {
    const long = new Promise((resolve) => setTimeout(resolve, HEARD));
    await Promise.race([listening.then(hear), long]);
  };
  /** The sound of the video, or none where it cannot be made: what is seen is not lost for it. */
  const track = async () => {
    await listening;
    return sound.track(score()).catch((error: unknown) => {
      if (error instanceof NoSound && error.reason === undefined) throw new NoFilm('cut', 'It was called off.');
      console.error(error);
      find('unheard-hint').textContent = 'The sound could not be made, so the video is silent.';
      find('unheard-hint').hidden = false;
      return undefined;
    });
  };
  /** The clip, where that is all there is. It is played and saved as itself, and not as one stop on a way round. */
  const alone = () => (pictures.added.length ? undefined : first.take);
  const clips = () => everyOne().some(({ take }) => take);
  /** Copied, as a route is held to what it was before a time was changed. */
  const own = () => everyOne().map(({ duration, pause, take }) => ({ duration, pause: take ? takenOf(take) : pause }));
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
    const { take, name } = onShow();
    const kind = take ? 'This clip' : 'This picture';
    find('this-picture-name').textContent = added.length ? `${kind}: ${shown + 1} ${name}` : kind;
    footage.show(take);
    find('sharp-row').hidden = take !== undefined;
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
    hint.hidden = !onShow().sharp || onShow().take !== undefined;
    // Said only once it is so, as it is heard with the control.
    hint.textContent = hint.hidden ? '' : standsFor(pictures.shown, route(), staging()) ? 'It fades from its tiles to the picture itself while it stands. The still preview and the SVG stay in tiles.' : 'There is no pause for it to be sharp in, so it stays in tiles.'; // prettier-ignore
  };
  const footage = createFootage(find('footage'), (what, change) => {
    if (what === 'volume') {
      change();
      cut();
      hearAgain();
      return;
    }
    if (alone()) {
      stop();
      change();
      cut();
      showFilm();
    } else reroute(change);
    if (what === 'start') void settle();
  });
  /** How large the frames of a clip are read: the first is all there, and others by what of them is left. */
  const sizeOf = (take: Take): Size => (take === first.take ? take.clip.size : readAs(take.clip, like));
  const isRead = (take: Take) => {
    const { read } = take;
    const size = sizeOf(take);
    return read?.start === startOf(take) && read.size.width === size.width && read.size.height === size.height;
  };
  let settling: Promise<void> | undefined;
  /**
   * Has each clip laid from the frame at its Start, as large as it is wanted. While one is being found only the newest
   * that is wanted waits, or a slider would drag them all.
   */
  const settle = (): Promise<void> => {
    settling ??= (async () => {
      for (;;) {
        const one = everyOne().find(({ take }) => take && !isRead(take));
        const take = one?.take;
        if (!take) return;
        const { number } = one;
        const [start, size] = [startOf(take), sizeOf(take)];
        const here = () => everyOne().some((other) => other.take === take);
        const found = await readStill(take.clip, start, size).catch((error: unknown) => {
          // One that has been taken away can no longer be read.
          if (here()) throw error;
        });
        if (!found || !here()) continue;
        take.read = { start, size };
        if (!isRead(take)) continue;
        pictures.draw(number, found.small);
        if (number) listed(new Map([[number, found.pixels]]));
        else still(found.pixels);
      }
    })()
      .catch(() => say('That part of the video could not be read.'))
      .finally(() => (settling = undefined));
    return settling;
  };
  /** Stops what the players of clips are at. */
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
      // Whatever was chosen for what was in its place, a clip has no camera.
      shots: shots?.map((shot, i) => all[i]?.take ? STILL : shot.how === 'framings' ? { ...shot, path: all[i]?.path } : shot), // prettier-ignore
      sharp: all.flatMap(({ sharp, take }, i) => (sharp && !take ? [i] : [])),
      ...(clips() && { clips: all.map(({ take }) => take && { start: startOf(take), lasts: take.clip.lasts }) }),
    };
  };
  const route = (): Route => staged({ paths: paths(), build: build(), ...times, own: own() }, staging());
  const see = ({ moment, ...stage }: Stage) => {
    if (alone()) {
      preview.at({});
      return;
    }
    preview.at({ moment, paths: paths(), build: build(), stage, frame, fit });
  };
  const stand = () => see({ moment: pictures.shown });
  const cannotFilm = () => {
    canFilm = false;
    film.disabled = true;
    say('This browser cannot make a video.');
  };

  const stop = () => {
    cancelAnimationFrame(ticking);
    if (!playing) return;
    playing = false;
    going = false;
    mix = undefined;
    clearTimeout(mixes);
    speaker.stop();
    strip.line(undefined);
    label(play, 'Play');
    stopClip();
    rows.mark(opened && !alone());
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
    sound.cut();
    preview.cut();
  };

  const matched = async (picture?: number, told?: (part: number) => void): Promise<boolean> => {
    const mine = turn;
    if (!several()) return true;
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

  const playClip = (take: Take) => {
    const from = startOf(take);
    const end = take.clip.play(from, from + takenOf(take), (image) => preview.frame(image));
    stopClip = () => {
      end();
      preview.frame(undefined);
      stopClip = () => {};
    };
  };
  /**
   * The clips among the pictures as they play: each that is in sight goes by the time in the video, and the next is sent
   * to where it will begin before its tiles set off.
   */
  const playClips = () => {
    const followers = new Map<Take, Follower>();
    const followerOf = (take: Take) => {
      const known = followers.get(take);
      if (known) return known;
      const made = take.clip.follow(sizeOf(take), (image) => {
        const one = everyOne().find((other) => other.take === take);
        if (one) preview.footage(one.number, image);
        else image.close();
      });
      followers.set(take, made);
      return made;
    };
    stopClip = () => {
      for (const follower of followers.values()) follower.end();
      stopClip = () => {};
    };
    return () => {
      const [all, way, stages] = [everyOne(), route(), staging()];
      const used = new Set<Take>();
      const send = (at: number, goes: boolean) => {
        for (const { picture, seconds } of stageAt(at, way, stages).footage ?? []) {
          const { take } = all[picture]!;
          if (!take || used.has(take)) continue;
          used.add(take);
          followerOf(take).at(seconds, goes && seconds > 0 && seconds < take.clip.lasts);
        }
      };
      send(elapsed, true);
      const crossings = spansOf(way).filter(({ kind }) => kind === 'crossing');
      const next = crossings.find(({ at }) => at > elapsed);
      if (next && next.at - elapsed < CUED) send(next.at + 1, false);
      // One that is out of sight is let go of, or it would play on by itself.
      for (const [take, follower] of followers)
        if (!used.has(take)) {
          follower.end();
          followers.delete(take);
        }
    };
  };
  /**
   * Goes on from where it has got to, frame by frame, until it is stopped. It goes by its own clock, eased to that of the
   * sound where there is any, as an ear knows a gap that no eye does. `step` is told how long after the last each is.
   */
  const goOn = (step: (by: number) => void) => {
    going = true;
    if (mix) sounded();
    let before = performance.now();
    const next = (now: number) => {
      const by = Math.min(LONGEST_FRAME, Math.max(0, now - before));
      before = now;
      ticking = requestAnimationFrame(next);
      // Nobody sees or hears it while the page is hidden, and it would go on without them.
      if (!document.hidden) step(Math.max(0, by + speaker.step((elapsed + by) / 1000) * 1000));
    };
    ticking = requestAnimationFrame(next);
  };
  /** A clip by itself that is heard goes by the clock of its sound, and not by its player's own. */
  const playHeard = (take: Take) => {
    const follower = take.clip.follow(take.clip.size, (image) => preview.frame(image));
    stopClip = () => {
      follower.end();
      preview.frame(undefined);
      stopClip = () => {};
    };
    const lasts = (framesOf(take) / RATE) * 1000;
    goOn((by) => {
      elapsed = (elapsed + by) % lasts;
      follower.at(startOf(take) + elapsed / 1000, true);
    });
  };
  const start = async () => {
    playing = true;
    const mine = ++plays;
    const only = alone();
    if (only) {
      label(play, 'Stop');
      elapsed = 0;
      if (audible()) await ready();
      if (!playing || mine !== plays) return;
      if (audible()) playHeard(only);
      else playClip(only);
      return;
    }
    // Said before the match is waited for, as the motion may be changed meanwhile.
    const { shown, added } = pictures;
    // One that has come to its end begins again.
    const from = !times.loops && shown === added.length ? 0 : shown;
    // All there is to see before the tiles set off is seen too, of the first picture and of any that moves.
    const stirs = from === 0 ? rows.stirs || (rows.builds && !times.loops) : rows.staging.shots !== undefined;
    const begins = everyOne()[from]!;
    const whole = stirs || begins.sharp || begins.take;
    elapsed = whole ? arrivesAt(route(), from) : startsOf(route(), from);
    since = 0;
    seen = { moment: shown };
    rows.mark(false);
    label(play, 'Stop');
    // Refused only where the drawing has failed, which is said already.
    const done = await matchedAll(() => playing && mine === plays && !filming).catch(() => false);
    if (!done || !playing || mine !== plays) return;
    if (audible()) await ready();
    if (!playing || mine !== plays) return;
    const follow = clips() ? playClips() : undefined;
    goOn((by) => {
      const next = onwards(elapsed, by, route());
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
      const { moment, over, footage: had } = seen;
      seen = stageAt(elapsed, route(), staging(), since);
      if (seen.moment !== moment || rows.stirs || seen.over?.part !== over?.part || !had !== !seen.footage) {
        see(seen);
        preview.look();
      }
      follow?.();
    });
  };

  const filmClip = async (take: Take, told: (part: number) => void) => {
    const mine = films;
    // The scene is to be that of the frame at Start, under the newest settings.
    await settling;
    await preview.drawn();
    if (mine !== films) throw new NoFilm('cut', 'It was called off.');
    const { clip } = take;
    const heard = await track();
    if (mine !== films) throw new NoFilm('cut', 'It was called off.');
    const how = { file: clip.file, size: clip.size, start: startOf(take), count: framesOf(take), frame, fit, sound: heard }; // prettier-ignore
    return preview.filmClip(how, (_, at) => clip.step(at), told);
  };
  const makeFilm = async () => {
    const mine = films;
    const tell = tenths((hundredths) => {
      if (filming) say(`Making the video: ${hundredths}%`);
    });
    const only = alone();
    if (only) return filmClip(only, tell);
    await settling;
    // Refused where something has changed, which has called it off already, or the drawing has failed.
    const done = await matchedAll(() => filming && mine === films);
    if (!done || mine !== films) throw new NoFilm('cut', 'It was called off.');
    const heard = await track();
    if (mine !== films) throw new NoFilm('cut', 'It was called off.');
    const takes = everyOne().map(({ take }) => take && { clip: take.clip, size: sizeOf(take) });
    return preview.film(
      { route: route(), staging: staging(), frame, fit, sound: heard, clips: takes.map((take) => take && { file: take.clip.file, size: take.size }) }, // prettier-ignore
      (picture, at) => {
        const take = takes[picture];
        return take ? take.clip.step(at, take.size) : Promise.reject(new Error('That picture is not a clip.'));
      },
      tell,
    );
  };

  /** The first has a movement only where it comes from nothing, or goes from one framing to another. */
  const firstGoes = () => rows.builds || staging().shots?.[0]?.how === 'framings';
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
    // A clip stands for as long as its Length says.
    find('pause-place').hidden = (whose.value === 'all' ? everyOne() : meant()).every(({ take }) => take);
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
  /** The strip as the video now is. With one picture there is no order to show. */
  const showStrip = () => {
    const all = everyOne();
    place.hidden = !several();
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
    const only = alone();
    const lasts = only ? Number((framesOf(only) / RATE).toFixed(2)) : Number((lengthOf(route()) / 1000).toFixed(2));
    const long = clips() && lasts * 1000 > LONGEST;
    find('long-hint').hidden = !long || !canFilm;
    film.disabled = !opened || !canFilm || long;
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
    // Its Length can be another by the strip too.
    footage.show(onShow().take);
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
    hearAgain();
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
    // Before a clip that has been taken away is let go of.
    stop();
    cut();
    const { added } = pictures;
    preview.others(
      added.map(({ number }) => number),
      fresh,
      added.filter((one) => one.proportions === 'whole').map(({ number }) => number),
    );
    settleIn();
    showPicture();
    suit();
    showWhose();
    find('recolour-place').hidden = !added.length;
    find('rebuild-about').hidden = added.length > 0;
    if (added.length && !canFilm) cannotFilm();
    showMotion();
    listen();
    showSound();
    redraw();
    void settle();
  };
  /** What hangs on whether there are clips, and whether one is by itself. */
  const settleIn = () => {
    const only = alone();
    group.classList.toggle('plays-clip', only !== undefined);
    group.classList.toggle('has-clip', clips());
    // By itself, all of it is used unless something else is asked for. Among others it leaves some for the crossings.
    if (first.take) first.take.back = only ? 0 : first.take.back || backFor(first.take.clip, times.duration);
    const rowsAfter = find(only ? 'squares-hint' : 'whole-hint');
    if (rowsAfter.nextElementSibling !== find('footage')) rowsAfter.after(find('footage'));
  };
  /** What nobody has chosen is as suits the pictures there are: one by itself is looked at for longer. */
  const suit = () => {
    rows.suit(shape, several());
    times = { ...times, pause: pause ?? (several() ? TIMES.pause : ALONE) };
  };
  const showWhose = () => {
    const was = whose.value;
    whose.replaceChildren(
      new Option(clips() ? 'All pictures and clips' : 'All pictures', 'all'),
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
  /** Pressed as a clip is still being laid, a button is pressed again once it is, as that would stop what was begun. */
  let pressed: HTMLButtonElement | undefined;
  const waits = (button: HTMLButtonElement) => {
    if (!settling || playing || filming) return false;
    if (!pressed)
      void settling.then(() => {
        const one = pressed;
        pressed = undefined;
        one?.click();
      });
    pressed = button;
    return true;
  };
  play.addEventListener('click', () => {
    // In the press itself, as what is waited for comes too long after it.
    if (!playing && audible()) speaker.wake();
    if (waits(play)) return;
    // What it said when it was pressed, as the drawing stops what plays.
    const said = playing;
    flush();
    if (said) stop();
    else void start();
  });
  mute.addEventListener('click', () => {
    const is = mute.ariaPressed !== 'true';
    mute.ariaPressed = String(is);
    speaker.mute(is);
  });
  film.addEventListener('click', () => {
    if (waits(film)) return;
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
      return pictures.shown;
    },
    ready(file, small, read, clip) {
      if (!opened || clip || first.take) say('');
      opened = true;
      stop();
      cut();
      const last = first.take;
      first.take = clip && { clip, back: 0, read: { start: 0, size: clip.size } };
      last?.clip.close();
      like = read;
      firstFile = clip ? undefined : file;
      first.name = file.name;
      const chosenFor = opening?.file === file ? opening.choices : PLAIN;
      first.sharp = chosenFor.sharp;
      first.pause = chosenFor.pause;
      first.duration = undefined;
      pictures.first(file, small, clip ? undefined : () => first);
      opening = undefined;
      settleIn();
      suit();
      showPicture();
      showWhose();
      options.hidden = false;
      play.disabled = false;
      showMotion();
      if (!canFilm) cannotFilm();
      rows.fresh();
      rows.mark(!playing && !alone());
      listen();
      showSound();
      void settle();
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
      const only = alone();
      if (only) {
        preview.frame(await only.clip.still(startOf(only) + seconds));
        return;
      }
      const stage = stageAt(seconds * 1000, route(), staging());
      see(stage);
      const all = everyOne();
      for (const { picture, seconds: at } of stage.footage ?? []) {
        const { take, number } = all[picture]!;
        if (take) preview.footage(number, await take.clip.still(at, sizeOf(take)));
      }
      preview.look();
    },
    settled: async () => settling,
    film: makeFilm,
  };
}
