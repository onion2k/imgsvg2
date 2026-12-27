/**
 * Reads a written SVG path back into points. The tests measure what is in the file, not what the code meant to write,
 * so this shares nothing with src/core/outline.ts.
 */
export type P = [number, number];

export function flatten(path: string, steps = 48): P[] {
  const points: P[] = [];
  for (const [, command, rest] of path.matchAll(/([MLACZ])([^MLACZ]*)/g)) {
    const n = (rest!.match(/-?\d*\.?\d+(?:e-?\d+)?/g) ?? []).map(Number);
    const from = points.at(-1)!;
    if (command === 'M' || command === 'L') points.push([n[0]!, n[1]!]);
    if (command === 'C') {
      for (let i = 1; i <= steps; i++) {
        const t = i / steps;
        const w = [(1 - t) ** 3, 3 * t * (1 - t) ** 2, 3 * t * t * (1 - t), t ** 3] as const;
        const at = (k: 0 | 1) => w[0] * from[k] + w[1] * n[k]! + w[2] * n[2 + k]! + w[3] * n[4 + k]!;
        points.push([at(0), at(1)]);
      }
    }
    if (command === 'A') {
      const [r, , , , sweep, x, y] = n as [number, number, number, number, number, number, number];
      const chord = Math.hypot(x - from[0], y - from[1]);
      const rise = Math.sqrt(Math.max(0, r * r - (chord / 2) ** 2)) * (sweep ? 1 : -1);
      const cx = (from[0] + x) / 2 - ((y - from[1]) / chord) * rise;
      const cy = (from[1] + y) / 2 + ((x - from[0]) / chord) * rise;
      const begin = Math.atan2(from[1] - cy, from[0] - cx);
      let turn = Math.atan2(y - cy, x - cx) - begin;
      if (sweep && turn < 0) turn += 2 * Math.PI;
      if (!sweep && turn > 0) turn -= 2 * Math.PI;
      for (let i = 1; i <= steps; i++) {
        const angle = begin + (turn * i) / steps;
        points.push([cx + r * Math.cos(angle), cy + r * Math.sin(angle)]);
      }
    }
  }
  return points;
}

export function area(points: P[]): number {
  return Math.abs(points.reduce((sum, [x, y], i) => sum + crossOf([x, y], points[(i + 1) % points.length]!), 0)) / 2;
}

const crossOf = (a: P, b: P) => a[0] * b[1] - b[0] * a[1];

export function contains(points: P[], [x, y]: P): boolean {
  let inside = false;
  points.forEach(([ax, ay], i) => {
    const [bx, by] = points[(i + 1) % points.length]!;
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) inside = !inside;
  });
  return inside;
}

export function distanceToEdge(points: P[], [x, y]: P): number {
  return Math.min(
    ...points.map(([ax, ay], i) => {
      const [bx, by] = points[(i + 1) % points.length]!;
      const length2 = (bx - ax) ** 2 + (by - ay) ** 2;
      const t = length2 && Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / length2));
      return Math.hypot(x - ax - t * (bx - ax), y - ay - t * (by - ay));
    }),
  );
}

export const shifted = (points: P[], dx: number, dy: number): P[] => points.map(([x, y]) => [x + dx, y + dy]);
