/** The marker on the picture for what the camera goes close to: dragged, put where the picture is clicked, or by the keyboard. */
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

export interface Marker {
  readonly spot: Spot;
  show(shown: boolean): void;
  /** Puts it back in the middle, as for another picture. */
  centre(): void;
}

export function createMarker(mosaic: HTMLElement, moved: () => void): Marker {
  // In hundredths, which is what is said of it.
  let [across, down] = [50, 50];
  const marker = document.createElement('div');
  marker.id = 'spot';
  marker.tabIndex = 0;
  marker.hidden = true;
  // It goes two ways, which no role is for: what it is at is said in words.
  marker.role = 'slider';
  marker.ariaLabel = 'Close-up spot';
  marker.ariaValueMin = '0';
  marker.ariaValueMax = '100';
  mosaic.append(marker);

  const place = (x: number, y: number) => {
    const held = (value: number) => Math.min(100, Math.max(0, Math.round(value)));
    [across, down] = [held(x), held(y)];
    marker.style.left = `${across}%`;
    marker.style.top = `${down}%`;
    marker.ariaValueNow = String(across);
    marker.ariaValueText = `${across}% across, ${down}% down`;
  };
  place(across, down);
  const go = (x: number, y: number) => {
    const before = marker.ariaValueText;
    place(x, y);
    if (marker.ariaValueText !== before) moved();
  };
  const goTo = (x: number, y: number) => {
    const { left, top, width, height } = mosaic.getBoundingClientRect();
    go(((x - left) / width) * 100, ((y - top) / height) * 100);
  };

  marker.addEventListener('keydown', (event) => {
    const way = KEYS[event.key];
    if (!way || event.ctrlKey || event.metaKey || event.altKey) return;
    // Or the canvas would be scrolled.
    event.preventDefault();
    const by = event.shiftKey ? LEAP : STEP;
    go(across + way[0] * by, down + way[1] * by);
  });

  /** From the pointer to its middle, so that it does not jump as it is taken hold of. */
  let hold: { x: number; y: number } | undefined;
  marker.addEventListener('pointerdown', (event) => {
    if (event.button !== 0) return;
    // The canvas is not to be dragged with it.
    event.stopPropagation();
    const { left, top, width, height } = marker.getBoundingClientRect();
    hold = { x: left + width / 2 - event.clientX, y: top + height / 2 - event.clientY };
    marker.setPointerCapture(event.pointerId);
  });
  marker.addEventListener('pointermove', (event) => {
    if (hold) goTo(event.clientX + hold.x, event.clientY + hold.y);
  });
  for (const end of ['pointerup', 'pointercancel']) marker.addEventListener(end, () => (hold = undefined));
  // It has been seen to, and is not a click on the picture under it.
  marker.addEventListener('click', (event) => event.stopPropagation());

  // Heard by what it scrolls in, which takes hold of the pointer to drag the picture about.
  const frame = mosaic.parentElement!;
  let pressed = { x: 0, y: 0 };
  frame.addEventListener('pointerdown', ({ clientX: x, clientY: y }) => {
    pressed = { x, y };
  });
  frame.addEventListener('click', ({ clientX: x, clientY: y }) => {
    if (marker.hidden || Math.hypot(x - pressed.x, y - pressed.y) > DRAGGED) return;
    const { left, top, right, bottom } = mosaic.getBoundingClientRect();
    if (x >= left && x <= right && y >= top && y <= bottom) goTo(x, y);
  });

  return {
    get spot() {
      return { x: across / 100, y: down / 100 };
    },
    show(shown) {
      marker.hidden = !shown;
      // What is within a picture is not heard of, and this has to be.
      mosaic.role = shown ? 'group' : 'img';
    },
    centre: () => place(50, 50),
  };
}
