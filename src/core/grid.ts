/**
 * A grid of whole cells that fills a rectangle exactly. For shapes that must not be cut off at the edge: a jigsaw needs
 * its frame, and half a letter cannot be read. The cells give a little in width and height so that a whole number fit.
 */
export interface Grid {
  readonly columns: number;
  readonly rows: number;
  readonly width: number;
  readonly height: number;
}

/** `by` is what the counts must be a multiple of: 2, for a grid that needs both to be even. */
export function wholeGrid(across: number, down: number, width: number, height: number, by = 1): Grid {
  const columns = Math.max(1, Math.round(across / width / by)) * by;
  const rows = Math.max(1, Math.round(down / height / by)) * by;
  return { columns, rows, width: across / columns, height: down / rows };
}
