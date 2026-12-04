/**
 * Polyomino library, weighted bag generator and rotation helpers.
 * Shapes are ported 1:1 from the original prototype; each shape now carries a
 * spawn weight so the dock feels fair (fewer 5-bars / 3x3 squares, more mid pieces).
 */

export type Shape = number[][];

/** Index into the active theme's 6-colour palette (0..5). */
export type ColorIndex = number;

export interface DockPiece {
  shape: Shape;
  color: ColorIndex;
  homeX: number;
  homeY: number;
  x: number;
  y: number;
  scale: number;
  targetScale: number;
}

interface WeightedShape {
  shape: Shape;
  weight: number;
}

export const PALETTE_SIZE = 6;

// Weight guide: 1 = rare, 3 = common. Tuned for an 8x8 board.
export const POLYOMINO_LIBRARY: WeightedShape[] = [
  // 1x1 Single
  { shape: [[1]], weight: 1.4 },
  // Bars (1x2, 1x3, 1x4, 1x5)
  { shape: [[1, 1]], weight: 2.2 },
  { shape: [[1], [1]], weight: 2.2 },
  { shape: [[1, 1, 1]], weight: 2.4 },
  { shape: [[1], [1], [1]], weight: 2.4 },
  { shape: [[1, 1, 1, 1]], weight: 1.8 },
  { shape: [[1], [1], [1], [1]], weight: 1.8 },
  { shape: [[1, 1, 1, 1, 1]], weight: 0.9 },
  { shape: [[1], [1], [1], [1], [1]], weight: 0.9 },
  // Squares
  { shape: [[1, 1], [1, 1]], weight: 2.6 },
  { shape: [[1, 1, 1], [1, 1, 1], [1, 1, 1]], weight: 0.8 },
  // Small corners
  { shape: [[1, 0], [1, 1]], weight: 1.6 },
  { shape: [[0, 1], [1, 1]], weight: 1.6 },
  { shape: [[1, 1], [1, 0]], weight: 1.6 },
  { shape: [[1, 1], [0, 1]], weight: 1.6 },
  // Big corners
  { shape: [[1, 0, 0], [1, 0, 0], [1, 1, 1]], weight: 0.9 },
  { shape: [[0, 0, 1], [0, 0, 1], [1, 1, 1]], weight: 0.9 },
  { shape: [[1, 1, 1], [1, 0, 0], [1, 0, 0]], weight: 0.9 },
  { shape: [[1, 1, 1], [0, 0, 1], [0, 0, 1]], weight: 0.9 },
  // L & J
  { shape: [[1, 0], [1, 0], [1, 1]], weight: 1.3 },
  { shape: [[0, 1], [0, 1], [1, 1]], weight: 1.3 },
  { shape: [[1, 1, 1], [1, 0, 0]], weight: 1.3 },
  { shape: [[1, 1, 1], [0, 0, 1]], weight: 1.3 },
  // T
  { shape: [[1, 1, 1], [0, 1, 0]], weight: 1.2 },
  { shape: [[0, 1, 0], [1, 1, 1]], weight: 1.2 },
  { shape: [[1, 0], [1, 1], [1, 0]], weight: 1.2 },
  { shape: [[0, 1], [1, 1], [0, 1]], weight: 1.2 },
  // S & Z
  { shape: [[0, 1, 1], [1, 1, 0]], weight: 1.0 },
  { shape: [[1, 1, 0], [0, 1, 1]], weight: 1.0 },
  { shape: [[1, 0], [1, 1], [0, 1]], weight: 1.0 },
  { shape: [[0, 1], [1, 1], [1, 0]], weight: 1.0 },
  // Signature diagonals
  { shape: [[1, 0], [0, 1]], weight: 0.9 },
  { shape: [[0, 1], [1, 0]], weight: 0.9 },
  { shape: [[1, 0, 0], [0, 1, 0], [0, 0, 1]], weight: 0.6 },
  { shape: [[0, 0, 1], [0, 1, 0], [1, 0, 0]], weight: 0.6 },
];

export function cloneShape(shape: Shape): Shape {
  return shape.map((row) => [...row]);
}

export function cellCount(shape: Shape): number {
  let n = 0;
  for (const row of shape) for (const v of row) if (v) n++;
  return n;
}

/** Rotates a matrix 90° clockwise. */
export function rotateCW(matrix: Shape): Shape {
  const rows = matrix.length;
  const cols = matrix[0].length;
  const out: Shape = Array.from({ length: cols }, () => Array(rows).fill(0));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      out[c][rows - 1 - r] = matrix[r][c];
    }
  }
  return out;
}

/**
 * Weighted "bag" generator. Draws without replacement from a bag that holds
 * each shape proportionally to its weight, refilling when empty. This removes
 * long droughts of a shape and streaks of the same piece that pure random
 * sampling produces.
 */
export class PieceBag {
  private bag: number[] = [];
  private readonly rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  private refill(): void {
    this.bag = [];
    POLYOMINO_LIBRARY.forEach((entry, idx) => {
      const copies = Math.max(1, Math.round(entry.weight * 2));
      for (let i = 0; i < copies; i++) this.bag.push(idx);
    });
    // Fisher–Yates
    for (let i = this.bag.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      [this.bag[i], this.bag[j]] = [this.bag[j], this.bag[i]];
    }
  }

  nextShape(): Shape {
    if (this.bag.length === 0) this.refill();
    const idx = this.bag.pop()!;
    return cloneShape(POLYOMINO_LIBRARY[idx].shape);
  }

  /** Pull the next shape that satisfies `accept` (rejects are discarded). */
  nextShapeWhere(accept: (s: Shape) => boolean, maxTries = 40): Shape | null {
    for (let i = 0; i < maxTries; i++) {
      const s = this.nextShape();
      if (accept(s)) return s;
    }
    // Fallback: scan the full library in random order.
    const all = POLYOMINO_LIBRARY.map((e) => e.shape).sort(() => this.rng() - 0.5);
    const hit = all.find(accept);
    return hit ? cloneShape(hit) : null;
  }

  randomColor(): ColorIndex {
    return Math.floor(this.rng() * PALETTE_SIZE);
  }
}
