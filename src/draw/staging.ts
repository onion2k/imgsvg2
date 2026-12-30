/**
 * What there is to see so long after the start: which moment it is, what the tiles do as they stand, how far the camera
 * has come, and how each picture in sight has moved under its tiles. The page plays by it and the video is made by it,
 * so that the two cannot differ.
 */
import { timesRound, type IdleId, type Spot } from '../core/idle';
import type { Heard } from '../core/mixing';
import {
  arrivesAt,
  inSightAt,
  lengthOf,
  momentAt,
  pauseOf,
  spansOf,
  startsOf,
  stays,
  type InSight,
  type Path,
  type Route,
} from '../core/movement';
import { CLOSE, type Aim, type Camera, type CameraId } from './camera';
import { clipTimeOf } from './film';

/** One of the views that a picture is seen in, turn by turn: so many times nearer than the whole, about a spot. */
export interface Framing {
  readonly close: number;
  readonly spot: Spot;
}

/** The views of one picture in their order, and how its tiles come to it, which is how they go from one to the next. */
interface Framed {
  readonly how: 'framings';
  readonly framings: readonly Framing[];
  readonly path?: Path | undefined;
}

/** How one picture moves under tiles that stay where they are: as a camera does or, given framings, by turns. */
export type Shot = Camera | Framed;

/** What there is of a clip among the pictures, in seconds: where what is seen of it whole begins, and how long it all is. */
export interface Reel {
  readonly start: number;
  readonly lasts: number;
}

/** What is chosen, for all of the video. */
export interface Staging {
  readonly idle: IdleId;
  /** From 0 to 1. */
  readonly strength: number;
  readonly camera: CameraId;
  readonly close: number;
  /** What the camera is nearest to, and rings go out from. */
  readonly spot: Spot;
  /** In place of the camera, which goes closer on the tiles: how each picture moves, the first and so on. */
  readonly shots?: readonly Shot[] | undefined;
  /** Which pictures are shown as they are, and not in tiles, while they stand: the first is 0. */
  readonly sharp?: readonly number[] | undefined;
  /** Which are clips, the first and so on. Those are seen whole, and neither turn nor are sharp. */
  readonly clips?: readonly (Reel | undefined)[] | undefined;
}

export const UNSTAGED: Staging = {
  idle: 'none',
  strength: 0.4,
  camera: 'still',
  close: CLOSE.usual,
  spot: { x: 0.5, y: 0.5 },
};

/** How a picture is seen at one time and, where that is changing, how it is to be seen next and how far on it is. */
export interface Sight {
  readonly picture: number;
  readonly aim: Aim;
  readonly next?: {
    readonly aim: Aim;
    readonly part: number;
    /** Which turn it is. */
    readonly turn: number;
    readonly path?: Path | undefined;
  };
}

/** What there is of it at one time. */
export interface Stage {
  readonly moment: number;
  readonly idle?: { readonly how: IdleId; readonly much: number; readonly phase: number; readonly spot: Spot };
  readonly camera?: Camera & { readonly part: number };
  readonly sights?: readonly Sight[];
  /** The pictures that are to be sharp at some time, so that they can be made ready for it. */
  readonly sharp?: readonly number[];
  /** The one that is just now, so far from its tiles, at 0, to the picture itself, at 1. */
  readonly over?: { readonly picture: number; readonly part: number };
  /** The clips that are in sight, and how far into its file each is just now, in seconds. */
  readonly footage?: readonly { readonly picture: number; readonly seconds: number }[];
}

/** How a picture is seen that does not move. */
const STILL: Shot = { how: 'still', close: CLOSE.usual, spot: UNSTAGED.spot };

/** How long what the tiles do takes to come in, and to go again where there is an end, in milliseconds. */
const FADES = 500;

/** How long tiles take to turn over to another framing, from the first to the last of them, in milliseconds. */
export const TURNS = 1300;
/** And how long to change to it where they are, which is to be seen as slow. */
export const CHANGES = 2000;

const turnsFor = ({ path }: Framed): number => (path && stays(path.movement) ? CHANGES : TURNS);

/** How long a picture takes to come out of its tiles, and to go back into them, in milliseconds. */
const SHARPENS = 300;

/** Easing at both ends. */
const softly = (part: number) => (1 - Math.cos(Math.PI * Math.min(1, Math.max(0, part)))) / 2;

/** One by itself that is not built never leaves, and so has to come back to where it began. */
const isAlone = ({ paths, build, loops }: Route) => loops && !build && !paths.length;

/** The way round, with each picture standing for as long as its framings take. */
export function staged(route: Route, { shots, clips }: Staging): Route {
  if (!shots?.some(({ how }) => how === 'framings')) return route;
  const stays = shots.map((shot, picture) => {
    if (shot.how !== 'framings' || clips?.[picture]) return undefined;
    const many = shot.framings.length;
    // One framing is nothing to go round. By itself, the picture stands for as long as with none.
    if (many < 2) return undefined;
    const turns = isAlone(route) ? many : many - 1;
    return pauseOf(route, picture) * many + turns * turnsFor(shot);
  });
  return { ...route, stays };
}

function sightOf(shot: Shot, { picture, since, stands, comes, goes }: InSight, route: Route): Sight {
  if (shot.how !== 'framings') {
    // From when half of its tiles have come until half have gone, as it is not to be seen by itself but between those.
    const part = (since + comes / 2) / (stands + (comes + goes) / 2);
    return { picture, aim: { ...shot, part: isAlone(route) ? softly(1 - Math.abs(1 - 2 * part)) : softly(part) } };
  }
  const { framings, path } = shot;
  const turns = turnsFor(shot);
  const many = framings.length;
  const aimed = (at: number): Aim => ({ how: 'in', ...framings[at % many]!, part: 1 });
  const each = pauseOf(route, picture) + turns;
  const on = Math.max(0, since);
  const at = Math.floor(on / each);
  const part = (on - at * each - (each - turns)) / turns;
  if (since >= stands || many < 2) return { picture, aim: aimed(many - 1) };
  return part > 0 ? { picture, aim: aimed(at), next: { aim: aimed(at + 1), part, turn: at, ...(path && { path }) } } : { picture, aim: aimed(at) }; // prettier-ignore
}

/** Whether it goes from one framing to another, and so does not stand still for all the time it stands. */
const turnsRound = (shot: Shot | undefined): shot is Framed => shot?.how === 'framings' && shot.framings.length > 1;

/** How long a picture stands still at a time, in milliseconds, by a route that is as `staged` has it. */
export function standsFor(picture: number, route: Route, { shots }: Staging): number {
  if (turnsRound(shots?.[picture])) return pauseOf(route, picture);
  return startsOf(route, picture) - arrivesAt(route, picture);
}

/**
 * How far a picture is from its tiles, at 0, to itself, at 1. It is itself only while its tiles stand, or they would be
 * seen to go from under it, and so between one framing and the next it is tiles again.
 */
function sharpnessOf({ picture, since, stands }: InSight, route: Route, staging: Staging): number {
  if (since < 0 || since > stands) return 0;
  const lasts = standsFor(picture, route, staging);
  if (!lasts) return 0;
  const shot = staging.shots?.[picture];
  const each = turnsRound(shot) ? lasts + turnsFor(shot) : Infinity;
  const at = since === stands && each < Infinity ? since - (stands - lasts) : since % each;
  const fade = Math.min(SHARPENS, lasts / 3);
  // One that ends there has nothing to go back for.
  const ends = !route.loops && picture === route.paths.length && stands - since <= lasts - at;
  return Math.max(0, Math.min(1, at / fade, ends ? 1 : (lasts - at) / fade));
}

/** What a picture is looked at about: rings go out from there. */
const spotOf = (shot: Shot | undefined): Spot =>
  (shot?.how === 'framings' ? shot.framings.at(-1)?.spot : shot?.spot) ?? UNSTAGED.spot;

/** Goes over from the spot of one picture to that of the next as its tiles do. */
function spotAt(shots: readonly Shot[], seen: readonly InSight[]): Spot {
  const [one, next] = seen;
  if (!one) return next ? spotOf(shots[next.picture]) : UNSTAGED.spot;
  const from = spotOf(shots[one.picture]);
  if (!next) return from;
  const to = spotOf(shots[next.picture]);
  const part = softly((one.since - one.stands) / one.goes);
  return { x: from.x + (to.x - from.x) * part, y: from.y + (to.y - from.y) * part };
}

/**
 * What a clip shows so long after its tiles have come, in milliseconds, or before that. It goes on as they come and go,
 * by what there is of it on either side of what is chosen, and past that it is held.
 */
const showsAt = ({ start, lasts }: Reel, since: number): number =>
  Math.min(lasts, Math.max(0, clipTimeOf(0, start + since / 1000)));

/** `since` is how long it has been played for, where it was begun in the middle. The route is as `staged` has it. */
export function stageAt(elapsed: number, route: Route, staging: Staging, since = Infinity): Stage {
  const { idle, strength, camera, close, spot, shots, sharp = [], clips = [] } = staging;
  const plays = clips.some(Boolean);
  const length = lengthOf(route);
  const part = elapsed / length;
  // What loops is as strong all the way, or it would not close.
  const left = route.loops ? Infinity : length - elapsed;
  const much = strength * Math.max(0, Math.min(1, since / FADES, left / FADES));
  const seen = shots || plays || sharp.length ? inSightAt(elapsed, route) : [];
  const over = seen
    .filter(({ picture }) => sharp.includes(picture))
    .map((one) => ({ picture: one.picture, part: sharpnessOf(one, route, staging) }))
    .find(({ part }) => part > 0);
  const shows = ({ picture, since }: InSight) => {
    const clip = clips[picture];
    return clip ? [{ picture, seconds: showsAt(clip, since) }] : [];
  };
  return {
    moment: momentAt(elapsed, route),
    ...(idle !== 'none' && much > 0
      ? {
          idle: {
            how: idle,
            much,
            phase: part * timesRound(idle, length / 1000),
            spot: shots ? spotAt(shots, seen) : spot,
          },
        }
      : {}),
    // There and back in a loop, and one way where it ends, easing at both ends.
    ...(camera === 'still' || shots
      ? {}
      : { camera: { how: camera, close, spot, part: (1 - Math.cos((route.loops ? 2 : 1) * Math.PI * part)) / 2 } }),
    ...(shots || plays ? { sights: seen.map((one) => sightOf((!clips[one.picture] && shots?.[one.picture]) || STILL, one, route)) } : {}), // prettier-ignore
    ...(plays ? { footage: seen.flatMap(shows) } : {}),
    ...(sharp.length ? { sharp } : {}),
    ...(over ? { over } : {}),
  };
}

/**
 * When each clip is heard. It goes by the same time in its file as what is seen of it, comes in as its tiles come, and
 * goes as they go. The route is as `staged` has it.
 */
export function soundsOf(route: Route, { clips = [] }: Staging): readonly Heard[] {
  const spans = spansOf(route);
  const goesRound = route.loops && spans.length > 1;
  return spans.flatMap(({ kind, at, lasts, stop }, i): Heard[] => {
    const cut = { before: !goesRound && i === 0, after: !goesRound && i === spans.length - 1 };
    const heard = (picture: number, how: Heard['how'], later: number): Heard[] => {
      const clip = clips[picture];
      if (!clip || !lasts) return [];
      return [{ picture, at: at / 1000, lasts: lasts / 1000, source: clip.start + later / 1000, how, cut }];
    };
    if (kind === 'stop') return heard(stop, 'whole', 0);
    const left = spans[i - 1]!;
    return [...heard(left.stop, 'out', left.lasts), ...heard(stop, 'in', -lasts)];
  });
}
