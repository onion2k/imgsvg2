/**
 * The strip under the canvas: the video from its start to its end, each picture and each crossing as wide as it is long.
 * The pieces of the pictures are made in `pictures.ts`, and put in their places here among the crossings. It is drawn
 * from the spans of the route alone, so that it cannot differ from the video.
 */
import type { Span } from '../core/movement';
import { draggedTo, lineAt, piecesOf, scaleFor, type Piece } from './timeline';

/** A picture as the strip has to know it. */
export interface Placed {
  /** Its own, whatever its place. */
  readonly number: number;
  readonly name: string;
  /** What the tiles do on their way to it. */
  readonly movement: string;
  readonly piece: HTMLElement;
}

/** A time that has been taken hold of by its edge. */
export interface Grasp {
  /** What it was, in seconds. */
  readonly from: number;
  readonly limits: { readonly min: number; readonly max: number; readonly step: number };
  /** How many times over the piece has it. */
  readonly shares: number;
  set(to: number): void;
  /** Has it be as it was, whether or not that was a time of the picture's own. */
  back(): void;
}

export interface Strip {
  /** Lays it out anew. The crossings that have the motion of `chosen`, a picture's number, are shown as chosen. */
  lay(spans: readonly Span[], pictures: readonly Placed[], chosen: string): void;
  /** Puts the line so long after the start, in milliseconds, or takes it away. */
  line(elapsed: number | undefined): void;
}

/** How much of what is before it is left in sight as the strip goes on to the line. */
const BEFORE = 24;

/** How far a picture is moved before it is taken for a drag, and not for an unsteady press. */
const MEANT = 5;

const seconds = (lasts: number) => `${Number((lasts / 1000).toFixed(2))} s`;

export function createStrip(
  place: HTMLElement,
  {
    choose,
    order,
    grasp,
  }: {
    /** Hears the number of the picture whose motion a crossing has, as that is pressed. */
    readonly choose: (number: number) => void;
    /** The picture of this number is to go to another place, the first being 0. */
    readonly order: (number: number, to: number) => void;
    /** A time of the picture of this number has been taken hold of. */
    readonly grasp: (number: number, key: 'duration' | 'pause') => Grasp;
  },
): Strip {
  const view = place.querySelector<HTMLElement>('.strip-view')!;
  const run = place.querySelector<HTMLElement>('.strip-run')!;
  const mark = Object.assign(document.createElement('div'), { className: 'strip-line', hidden: true });

  /** Where the picture that is being dragged would go. */
  const gap = Object.assign(document.createElement('div'), { className: 'strip-gap', hidden: true });
  /** The edges that can be dragged, by whose time and which. They are only for a pointer: the panel has all they do. */
  const edges = new Map<string, HTMLElement>();
  const layer = Object.assign(document.createElement('div'), { className: 'strip-over', ariaHidden: 'true' });
  layer.append(gap, mark);
  /** What is being dragged, and how to leave off. */
  let drag: { readonly key: string; readonly end: (keep: boolean) => void } | undefined;
  /** The press that ends a drag is not one that chooses. */
  let dragged = false;
  /** Held while an edge is dragged, or it would run from under the pointer. */
  let held: number | undefined;

  /** The crossings by where they go, so that one that stays keeps the keyboard. */
  const crossings = new Map<string, HTMLButtonElement>();
  const nothing = Object.assign(document.createElement('div'), { className: 'nothing' });
  let spans: readonly Span[] = [];
  let placed: readonly Placed[] = [];
  let scale = 0;
  let laid: readonly HTMLElement[] = [];
  let pieces: readonly Piece[] = [];
  let room = 0;
  let seen: HTMLElement | undefined;
  let seenAt = -1;
  /** Whether the strip goes on with the line, which it does until it is scrolled away by hand, and how far it was then. */
  let follows = true;
  let scrolled: number | undefined;

  /** Follows a mouse or a pen until it lets go, is taken away, or Escape is pressed. By finger, the strip scrolls. */
  const follow = (
    event: PointerEvent,
    on: HTMLElement,
    key: string,
    { moved, over }: { readonly moved: (by: number, at: number) => void; readonly over: (keep: boolean) => void },
  ) => {
    const from = event.clientX + view.scrollLeft;
    const start = run.getBoundingClientRect().left;
    const scrolledTo = view.scrollLeft;
    const stop = new AbortController();
    const { signal } = stop;
    const end = (keep: boolean) => {
      stop.abort();
      drag = undefined;
      over(keep);
    };
    drag = { key, end };
    on.setPointerCapture(event.pointerId);
    const move = ({ clientX }: PointerEvent) => {
      const at = clientX + view.scrollLeft;
      moved(at - from, at - start - scrolledTo);
    };
    // Heard by the window, as a piece that is put in another place meanwhile no longer has the pointer to itself.
    const hear = (type: 'pointermove' | 'pointerup' | 'pointercancel', heard: (event: PointerEvent) => void) =>
      window.addEventListener(type, (one) => one.pointerId === event.pointerId && heard(one), { signal });
    hear('pointermove', (one) => {
      // Let go of where nobody could hear it.
      if (one.buttons) move(one);
      else end(false);
    });
    hear('pointerup', () => end(true));
    hear('pointercancel', () => end(false));
    window.addEventListener(
      'keydown',
      (pressed) => {
        if (pressed.key !== 'Escape') return;
        pressed.preventDefault();
        end(false);
      },
      { signal, capture: true },
    );
  };
  const byHand = ({ button, pointerType }: PointerEvent) => button === 0 && pointerType !== 'touch';
  place.addEventListener('pointerdown', () => (dragged = false), { capture: true });
  place.addEventListener(
    'click',
    (event) => {
      // One by the keyboard has no part in it.
      if (!dragged || !event.detail) return;
      dragged = false;
      event.preventDefault();
      event.stopPropagation();
    },
    { capture: true },
  );

  const edgeOf = (key: string, number: number, what: 'duration' | 'pause'): HTMLElement => {
    const known = edges.get(key);
    if (known) return known;
    const edge = Object.assign(document.createElement('div'), { className: 'edge' });
    edge.dataset.edge = key;
    edge.addEventListener('pointerdown', (event) => {
      if (!byHand(event)) return;
      // Nothing under it is to be chosen, or words to be marked.
      event.preventDefault();
      // One at a time, whatever else is pressed meanwhile.
      drag?.end(false);
      const time = grasp(number, what);
      const { from, limits, shares } = time;
      let last = from;
      let changed = false;
      held = scale;
      edge.classList.add('held');
      follow(event, edge, key, {
        moved(by) {
          const to = draggedTo(from, by, scale, limits, shares);
          if (to === last) return;
          changed = true;
          time.set((last = to));
        },
        over(keep) {
          held = undefined;
          edge.classList.remove('held');
          if (!keep && changed) time.back();
          else measure();
        },
      });
    });
    edges.set(key, edge);
    layer.append(edge);
    return edge;
  };
  /** One for each time: where a crossing has that of one before it, it follows that. */
  const showEdges = () => {
    const used = new Set<string>();
    pieces.forEach(({ span, left, width }) => {
      const number = span.whose === undefined ? undefined : placed[span.whose]?.number;
      if (number === undefined) return;
      const what = span.kind === 'stop' ? 'pause' : 'duration';
      const key = `${what}-${number}`;
      if (used.has(key)) return;
      used.add(key);
      edgeOf(key, number, what).style.transform = `translateX(${left + width}px)`;
    });
    for (const [key, edge] of edges)
      if (!used.has(key)) {
        // Its picture has been taken away from under the pointer.
        if (drag?.key === key) drag.end(true);
        edge.remove();
        edges.delete(key);
      }
  };

  run.addEventListener('pointerdown', (event) => {
    const piece = (event.target as Element).closest<HTMLElement>('.picture');
    const one = placed.find((picture) => picture.piece === piece);
    // The first stays where it is.
    if (!piece || !one?.number || !byHand(event)) return;
    drag?.end(false);
    // Found each time, as the strip can be laid again meanwhile.
    const place = () => placed.findIndex(({ number }) => number === one.number);
    let to: number | undefined;
    follow(event, piece, `picture-${one.number}`, {
      moved(by, at) {
        if (!dragged && Math.abs(by) < MEANT) return;
        dragged = true;
        piece.classList.add('held');
        piece.style.transform = `translateX(${by}px)`;
        const lies = (index: number) => pieces[laid.indexOf(placed[index]!.piece)]!;
        const was = place();
        // Past the middle of another it is to be on the far side of that. Nothing goes before the first.
        const before = placed.filter((_, i) => i && i !== was && lies(i).left + lies(i).width / 2 < at).length;
        to = before + 1;
        gap.hidden = to === was;
        const beside = lies(to);
        gap.style.transform = `translateX(${to > was ? beside.left + beside.width : beside.left}px)`;
      },
      over(keep) {
        piece.classList.remove('held');
        piece.style.transform = '';
        gap.hidden = true;
        // It may have been taken away while it was dragged.
        const was = place();
        if (keep && to !== undefined && was > 0 && to !== was && to < placed.length) order(one.number, to);
      },
    });
  });

  const measure = () => {
    if (!spans.length || !room) return;
    scale = held ?? scaleFor(spans, room);
    pieces = piecesOf(spans, scale);
    laid.forEach((element, i) => (element.style.width = `${pieces[i]!.width}px`));
    showEdges();
  };
  /** Scrolled by hand, as the browser's own way would move the page as well. */
  const reveal = (element: HTMLElement) => {
    const at = pieces[laid.indexOf(element)];
    if (!at || !room) return;
    const { left, width } = at;
    if (left < view.scrollLeft) view.scrollLeft = left - BEFORE;
    else if (left + width > view.scrollLeft + room) view.scrollLeft = Math.min(left - BEFORE, left + width - room);
  };
  new ResizeObserver(() => {
    const { paddingLeft, paddingRight } = getComputedStyle(view);
    room = Math.max(0, view.clientWidth - parseFloat(paddingLeft) - parseFloat(paddingRight));
    measure();
    if (seen) reveal(seen);
  }).observe(view);

  const crossing = (key: string): HTMLButtonElement => {
    const known = crossings.get(key);
    if (known) return known;
    const made = Object.assign(document.createElement('button'), { type: 'button', className: 'crossing' });
    const [does, time] = [document.createElement('span'), document.createElement('span')];
    does.className = 'does';
    time.className = 'words';
    time.id = `crossing-${key}`;
    made.setAttribute('aria-describedby', time.id);
    made.append(does, time);
    made.addEventListener('click', () => choose(Number(made.dataset.whose)));
    crossings.set(key, made);
    return made;
  };

  return {
    lay(now, pictures, chosen) {
      spans = now;
      const placeOf = () => placed.findIndex(({ number }) => drag?.key === `picture-${number}`);
      const was = placeOf();
      placed = pictures;
      // What is dragged has been moved or taken away by other means, so there is nothing to let go of.
      if (placeOf() !== was) drag?.end(false);
      const used = new Set<string>();
      const built = pictures.length < spans.filter(({ kind }) => kind === 'stop').length;
      laid = spans.map(({ kind, stop, lasts, whose }) => {
        const to = pictures[stop];
        if (kind === 'stop') {
          if (to) to.piece.querySelector('.time')!.textContent = seconds(lasts);
          return to?.piece ?? nothing;
        }
        const { number, movement } = pictures[whose!]!;
        const key = to ? String(to.number) : 'nothing';
        const words = !to ? `${movement} to nothing` : `${movement}${stop ? '' : built ? ' from nothing' : ' home'} to ${stop + 1} ${to.name}`; // prettier-ignore
        used.add(key);
        const button = crossing(key);
        button.dataset.whose = String(number);
        button.ariaPressed = String(chosen === String(number));
        button.ariaLabel = button.title = words;
        button.children[0]!.textContent = movement;
        button.children[1]!.textContent = seconds(lasts);
        return button;
      });
      for (const [key, element] of crossings)
        if (!used.has(key)) {
          element.remove();
          crossings.delete(key);
        }
      if (!laid.includes(nothing)) nothing.remove();
      // Only what is out of its place is moved, as what is moved loses the keyboard.
      laid.forEach((element, i) => {
        if (run.children[i] !== element) run.insertBefore(element, run.children[i] ?? null);
      });
      // Moved, it would let go of an edge that is being dragged.
      if (run.lastElementChild !== layer) run.append(layer);
      measure();
      const on = laid.find((element) => element.querySelector<HTMLInputElement>('input')?.checked);
      const at = on ? laid.indexOf(on) : -1;
      if (on && (on !== seen || at !== seenAt)) reveal(on);
      [seen, seenAt] = [on, at];
    },
    line(elapsed) {
      mark.hidden = elapsed === undefined;
      if (elapsed === undefined) {
        follows = true;
        scrolled = undefined;
        return;
      }
      const at = lineAt(elapsed, pieces);
      mark.style.transform = `translateX(${at}px)`;
      const from = view.scrollLeft;
      if (at >= from && at <= from + room) follows = true;
      else if (scrolled !== undefined && from !== scrolled) follows = false;
      // Not as something is dragged, which would be taken from under the pointer.
      else if (follows && !drag) view.scrollLeft = at - BEFORE;
      scrolled = view.scrollLeft;
    },
  };
}
