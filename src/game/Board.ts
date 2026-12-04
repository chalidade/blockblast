/**
 * Pure 8x8 board logic: placement, predictive line-clear detection,
 * combo/streak timer and area clears. No rendering, no DOM — fully unit-testable.
 */
import type { ColorIndex, Shape } from './Pieces';

export const BOARD_SIZE = 8;
export type Cell = ColorIndex | null;
export type Grid = Cell[][];

export interface LineResult {
  fullRows: number[];
  fullCols: number[];
}

export interface ClearedCell {
  r: number;
  c: number;
  color: ColorIndex;
}

/** Score bonus per number of simultaneous lines (before combo multiplier). */
export const MULTI_LINE_BONUS = [0, 100, 300, 600, 1000, 1500, 2200];

export function emptyGrid(): Grid {
  return Array.from({ length: BOARD_SIZE }, () => Array<Cell>(BOARD_SIZE).fill(null));
}

export class Board {
  grid: Grid = emptyGrid();

  reset(): void {
    this.grid = emptyGrid();
  }

  canPlaceAt(shape: Shape, row: number, col: number): boolean {
    const rows = shape.length;
    const cols = shape[0].length;
    if (row < 0 || col < 0 || row + rows > BOARD_SIZE || col + cols > BOARD_SIZE) return false;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (shape[r][c] && this.grid[row + r][col + c] !== null) return false;
      }
    }
    return true;
  }

  canFitAnywhere(shape: Shape): boolean {
    for (let r = 0; r <= BOARD_SIZE - shape.length; r++) {
      for (let c = 0; c <= BOARD_SIZE - shape[0].length; c++) {
        if (this.canPlaceAt(shape, r, c)) return true;
      }
    }
    return false;
  }

  /** Writes the piece into the grid. Returns the number of blocks placed. */
  place(shape: Shape, row: number, col: number, color: ColorIndex): number {
    let placed = 0;
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[0].length; c++) {
        if (shape[r][c]) {
          this.grid[row + r][col + c] = color;
          placed++;
        }
      }
    }
    return placed;
  }

  static findCompletedLines(grid: Grid): LineResult {
    const fullRows: number[] = [];
    const fullCols: number[] = [];
    for (let r = 0; r < BOARD_SIZE; r++) {
      if (grid[r].every((cell) => cell !== null)) fullRows.push(r);
    }
    for (let c = 0; c < BOARD_SIZE; c++) {
      let full = true;
      for (let r = 0; r < BOARD_SIZE; r++) {
        if (grid[r][c] === null) {
          full = false;
          break;
        }
      }
      if (full) fullCols.push(c);
    }
    return { fullRows, fullCols };
  }

  /** Simulates a placement on a virtual copy to predict which lines would clear. */
  predictClears(shape: Shape, row: number, col: number, color: ColorIndex): LineResult {
    const temp = this.grid.map((r) => [...r]);
    for (let r = 0; r < shape.length; r++) {
      for (let c = 0; c < shape[0].length; c++) {
        if (shape[r][c]) temp[row + r][col + c] = color;
      }
    }
    return Board.findCompletedLines(temp);
  }

  /** Removes full rows/columns and returns every cleared cell (deduplicated). */
  clearLines(lines: LineResult, fallbackColor: ColorIndex): ClearedCell[] {
    const map = new Map<string, ClearedCell>();
    for (const r of lines.fullRows) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        map.set(`${r},${c}`, { r, c, color: this.grid[r][c] ?? fallbackColor });
      }
    }
    for (const c of lines.fullCols) {
      for (let r = 0; r < BOARD_SIZE; r++) {
        map.set(`${r},${c}`, { r, c, color: this.grid[r][c] ?? fallbackColor });
      }
    }
    const cells = [...map.values()];
    for (const { r, c } of cells) this.grid[r][c] = null;
    return cells;
  }

  /** Clears an inclusive rectangle, returning the filled cells that were destroyed. */
  clearArea(r0: number, c0: number, r1: number, c1: number): ClearedCell[] {
    const out: ClearedCell[] = [];
    for (let r = Math.max(0, r0); r <= Math.min(BOARD_SIZE - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(BOARD_SIZE - 1, c1); c++) {
        const v = this.grid[r][c];
        if (v !== null) {
          out.push({ r, c, color: v });
          this.grid[r][c] = null;
        }
      }
    }
    return out;
  }

  /** Centre cell of the 3x3 window containing the most filled blocks (ties → closest to centre). */
  findDensest3x3(): { r: number; c: number; count: number } {
    let best = { r: 3, c: 3, count: -1, dist: Infinity };
    for (let r = 1; r < BOARD_SIZE - 1; r++) {
      for (let c = 1; c < BOARD_SIZE - 1; c++) {
        let count = 0;
        for (let dr = -1; dr <= 1; dr++) {
          for (let dc = -1; dc <= 1; dc++) {
            if (this.grid[r + dr][c + dc] !== null) count++;
          }
        }
        const dist = Math.abs(r - 3.5) + Math.abs(c - 3.5);
        if (count > best.count || (count === best.count && dist < best.dist)) {
          best = { r, c, count, dist };
        }
      }
    }
    return { r: best.r, c: best.c, count: best.count };
  }

  filledCount(): number {
    let n = 0;
    for (const row of this.grid) for (const v of row) if (v !== null) n++;
    return n;
  }
}

/**
 * Combo streak with a 3-move "pip" timer:
 *  - any clear bumps the combo and refills the pips to 3
 *  - each placement without a clear drains one pip; at 0 the combo resets to ×1
 */
export class ComboTracker {
  combo = 1;
  maxCombo = 1;
  pips = 0;

  reset(): void {
    this.combo = 1;
    this.maxCombo = 1;
    this.pips = 0;
  }

  registerClear(): number {
    if (this.pips > 0 || this.combo > 1) this.combo++;
    else this.combo = 2;
    this.pips = 3;
    if (this.combo > this.maxCombo) this.maxCombo = this.combo;
    return this.combo;
  }

  registerMiss(): void {
    if (this.combo > 1) {
      this.pips--;
      if (this.pips <= 0) {
        this.combo = 1;
        this.pips = 0;
      }
    }
  }
}

export function lineClearScore(totalLines: number, combo: number): number {
  return MULTI_LINE_BONUS[Math.min(6, totalLines)] * combo;
}
