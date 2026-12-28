/** The canvas: the mosaic at the size it fits, or nearer or further, moved about by scrolling or by dragging. */

const STEPS = [0.05, 0.1, 0.25, 0.5, 0.75, 1, 1.5, 2, 3, 4, 6, 8];

/** The widest or tallest a mosaic is ever shown, in pixels. Past this browsers slow down, or stop drawing it. */
const LONGEST = 16_000;

interface Size {
  readonly width: number;
  readonly height: number;
}

export const fitScale = (picture: Size, room: Size): number =>
  Math.max(0.01, Math.min(room.width / picture.width, room.height / picture.height));

export const mostZoom = (picture: Size): number =>
  Math.min(STEPS.at(-1)!, Math.max(1, LONGEST / Math.max(picture.width, picture.height)));

/** The next step in or out from a scale that may lie between two, as a fitted one mostly does. */
export function nextZoom(scale: number, inward: boolean, most: number): number {
  const near = 1.001;
  const next = inward ? STEPS.find((s) => s > scale * near) : STEPS.findLast((s) => s < scale / near);
  // A small picture can be fitted at more than the most, and zooming in must not then take it out.
  return Math.min(Math.max(most, scale), next ?? scale);
}

export interface View {
  /** Shows a mosaic of this size, at the zoom there was. */
  resize(size: Size): void;
  fit(): void;
  zoom(inward: boolean): void;
}

export function createView(
  frame: HTMLElement,
  image: HTMLElement,
  onChange: (scale: number, fitted: boolean) => void,
): View {
  let size: Size = { width: 1, height: 1 };
  let fitted = true;
  let scale = 1;

  const place = () => {
    if (fitted) {
      const { paddingLeft, paddingTop } = getComputedStyle(frame);
      const [x, y] = [parseFloat(paddingLeft) * 2, parseFloat(paddingTop) * 2];
      scale = fitScale(size, { width: frame.offsetWidth - x, height: frame.offsetHeight - y });
    }
    frame.toggleAttribute('data-fit', fitted);
    image.style.width = `${size.width * scale}px`;
    image.style.height = `${size.height * scale}px`;
    onChange(scale, fitted);
  };

  /** What part of the picture is at a point of the window, 0 to 1 each way. */
  const partAt = (x: number, y: number) => {
    const box = image.getBoundingClientRect();
    return { u: (x - box.left) / box.width, v: (y - box.top) / box.height };
  };

  /** Zooms, and scrolls so that a part of the picture is at a point of the window, as near as the edges allow. */
  const hold = ({ u, v }: { u: number; v: number }, x: number, y: number, wanted: number) => {
    fitted = false;
    scale = wanted;
    place();
    const box = image.getBoundingClientRect();
    frame.scrollLeft += box.left + u * box.width - x;
    frame.scrollTop += box.top + v * box.height - y;
  };

  /** Zooms about a point of the window, so that what is under it stays there. */
  const zoomTo = (wanted: number, x?: number, y?: number) => {
    const box = frame.getBoundingClientRect();
    const [px, py] = [x ?? box.left + box.width / 2, y ?? box.top + box.height / 2];
    hold(partAt(px, py), px, py, wanted);
  };
  const within = (wanted: number) => Math.min(mostZoom(size), Math.max(STEPS[0]!, wanted));

  const step = (inward: boolean) => zoomTo(nextZoom(scale, inward, mostZoom(size)));
  const fit = () => {
    fitted = true;
    place();
  };

  new ResizeObserver(() => {
    if (fitted) place();
  }).observe(frame);

  // A trackpad's pinch arrives as a wheel with ctrl held.
  frame.addEventListener(
    'wheel',
    (event) => {
      if (!event.ctrlKey && !event.metaKey) return;
      event.preventDefault();
      const by = Math.exp(-Math.max(-50, Math.min(50, event.deltaY)) / 100);
      zoomTo(within(scale * by), event.clientX, event.clientY);
    },
    { passive: false },
  );
  frame.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === '+' || event.key === '=') step(true);
    else if (event.key === '-') step(false);
    else if (event.key === '0') fit();
    else return;
    event.preventDefault();
  });

  // One finger scrolls by itself. Two hold on to the picture where they were put down, and so does the one left when
  // the other is lifted. It is worked from where they began, not from move to move, or rounding would let it slip.
  const spread = (touches: TouchList) => {
    const [a, b = a] = [...touches];
    return {
      x: (a!.clientX + b!.clientX) / 2,
      y: (a!.clientY + b!.clientY) / 2,
      // Fingers all but touching would make any move a great one.
      apart: b === a ? 1 : Math.max(10, Math.hypot(a!.clientX - b!.clientX, a!.clientY - b!.clientY)),
    };
  };
  let pinch: { part: { u: number; v: number }; apart: number; scale: number } | undefined;
  const takeHold = (event: TouchEvent) => {
    if (event.touches.length === 0) pinch = undefined;
    if (event.touches.length < (pinch ? 1 : 2)) return;
    if (event.cancelable) event.preventDefault();
    const { x, y, apart } = spread(event.touches);
    pinch = { part: partAt(x, y), apart, scale };
  };
  for (const name of ['touchstart', 'touchend', 'touchcancel'] as const) {
    frame.addEventListener(name, takeHold, { passive: false });
  }
  frame.addEventListener(
    'touchmove',
    (event) => {
      if (!pinch) return;
      if (event.cancelable) event.preventDefault();
      const { x, y, apart } = spread(event.touches);
      hold(pinch.part, x, y, within((pinch.scale * apart) / pinch.apart));
    },
    { passive: false },
  );

  // A finger already scrolls; this is for a mouse.
  frame.addEventListener('pointerdown', (event) => {
    if (fitted || event.pointerType !== 'mouse' || event.button !== 0) return;
    // On a scrollbar, which is the frame's own and lies outside its content.
    if (event.offsetX > frame.clientWidth + frame.scrollLeft && event.target === frame) return;
    frame.setPointerCapture(event.pointerId);
    frame.classList.add('dragging');
  });
  frame.addEventListener('pointermove', (event) => {
    if (!frame.classList.contains('dragging')) return;
    frame.scrollLeft -= event.movementX;
    frame.scrollTop -= event.movementY;
  });
  for (const end of ['pointerup', 'pointercancel']) {
    frame.addEventListener(end, () => frame.classList.remove('dragging'));
  }

  return {
    resize: (next) => {
      size = next;
      if (!fitted) scale = Math.min(scale, mostZoom(size));
      place();
    },
    fit,
    zoom: step,
  };
}
