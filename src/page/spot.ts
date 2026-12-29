/**
 * The markers on the picture for what the camera goes close to: dragged, put where the picture is clicked, or moved by
 * the keyboard. There is one to a camera and, where there are framings, one to each, of which one is chosen.
 */
import type { Spot } from '../core/idle';

/** How far an arrow key takes it, and with Shift, in hundredths. */
const STEP = 1;
const LEAP = 10;
/** A pointer that has gone further than this has dragged, in pixels, and has not clicked. */
const DRAGGED = 4;

const KEYS: Record<string, readonly [x: number, y: number]> = {
  ArrowLeft: [-1, 0],
  ArrowRight: [1, 0],
  ArrowUp: [0, -1],
  ArrowDown: [0, 1],
};

/** Part of the mosaic, in hundredths of it. */
export interface Part {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface Markers {
  /** Shows one at each of these, or none, and what of the picture the chosen one takes in. */
  show(spots: readonly Spot[], chosen: number, takes?: Part): void;
}

interface Marker {
  readonly element: HTMLElement;
  readonly place: (spot: Spot) => void;
}

export function createMarkers(
  mosaic: HTMLElement,
  {
    moved,
    chosen,
  }: {
    readonly moved: (which: number, spot: Spot) => void;
    /** One has been taken hold of, or come to by the keyboard. */
    readonly chosen: (which: number) => void;
  },
): Markers {
  const taken = document.createElement('div');
  taken.id = 'taken';
  taken.hidden = true;
  mosaic.append(taken);
  const markers: Marker[] = [];
  /** How many are on show, and which is chosen. */
  let many = 0;
  let which = 0;

  const make = (mine: number): Marker => {
    // In hundredths, which is what is said of it.
    let [across, down] = [50, 50];
    const element = document.createElement('div');
    element.className = 'spot';
    element.tabIndex = 0;
    element.hidden = true;
    // It goes two ways, which no role is for: what it is at is said in words.
    element.role = 'slider';
    element.ariaValueMin = '0';
    element.ariaValueMax = '100';
    mosaic.append(element);

    const place = (x: number, y: number) => {
      const held = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
      [across, down] = [held(x), held(y)];
      element.style.left = `${across}%`;
      element.style.top = `${down}%`;
      element.ariaValueNow = String(across);
      element.ariaValueText = `${across}% across, ${down}% down`;
    };
    const go = (x: number, y: number) => {
      const before = element.ariaValueText;
      place(x, y);
      if (element.ariaValueText !== before) moved(mine, { x: across / 100, y: down / 100 });
    };

    element.addEventListener('focus', () => {
      if (which !== mine) chosen(mine);
    });
    element.addEventListener('keydown', (event) => {
      const way = KEYS[event.key];
      if (!way || event.ctrlKey || event.metaKey || event.altKey) return;
      // Or the canvas would be scrolled.
      event.preventDefault();
      const by = event.shiftKey ? LEAP : STEP;
      go(across + way[0] * by, down + way[1] * by);
    });

    /** From the pointer to its middle, so that it does not jump as it is taken hold of. */
    let hold: { x: number; y: number } | undefined;
    element.addEventListener('pointerdown', (event) => {
      if (event.button !== 0) return;
      // The canvas is not to be dragged with it.
      event.stopPropagation();
      if (which !== mine) chosen(mine);
      const { left, top, width, height } = element.getBoundingClientRect();
      hold = { x: left + width / 2 - event.clientX, y: top + height / 2 - event.clientY };
      element.setPointerCapture(event.pointerId);
    });
    element.addEventListener('pointermove', (event) => {
      if (hold) go(...placeOf(event.clientX + hold.x, event.clientY + hold.y));
    });
    for (const end of ['pointerup', 'pointercancel']) element.addEventListener(end, () => (hold = undefined));
    // It has been seen to, and is not a click on the picture under it.
    element.addEventListener('click', (event) => event.stopPropagation());

    return { element, place: ({ x, y }) => place(x * 100, y * 100) };
  };

  /** Where a place on the page is in the mosaic, in hundredths. */
  const placeOf = (x: number, y: number): [number, number] => {
    const { left, top, width, height } = mosaic.getBoundingClientRect();
    return [((x - left) / width) * 100, ((y - top) / height) * 100];
  };

  // Heard by what it scrolls in, which takes hold of the pointer to drag the picture about.
  const frame = mosaic.parentElement!;
  let pressed = { x: 0, y: 0 };
  frame.addEventListener('pointerdown', ({ clientX: x, clientY: y }) => {
    pressed = { x, y };
  });
  frame.addEventListener('click', ({ clientX: x, clientY: y }) => {
    if (!many || Math.hypot(x - pressed.x, y - pressed.y) > DRAGGED) return;
    const [across, down] = placeOf(x, y);
    if (Math.min(across, down) < 0 || Math.max(across, down) > 100) return;
    moved(which, { x: Math.round(across) / 100, y: Math.round(down) / 100 });
  });

  return {
    show(spots, now, takes) {
      many = spots.length;
      which = now;
      while (markers.length < many) markers.push(make(markers.length));
      markers.forEach(({ element, place }, i) => {
        const spot = spots[i];
        element.hidden = !spot;
        if (!spot) return;
        place(spot);
        element.ariaLabel = many > 1 || takes ? `Framing ${i + 1} of ${many}` : 'Close-up spot';
        // What is chosen is over the rest, as they can lie in one place.
        element.classList.toggle('chosen', i === now);
        if (takes) element.dataset.number = String(i + 1);
        else delete element.dataset.number;
      });
      taken.hidden = !takes;
      if (takes) for (const side of ['left', 'top', 'width', 'height'] as const) taken.style[side] = `${takes[side]}%`;
      // What is within a picture is not heard of, and this has to be.
      mosaic.role = many ? 'group' : 'img';
    },
  };
}
