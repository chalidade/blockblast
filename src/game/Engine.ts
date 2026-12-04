/**
 * Game engine: fixed-timestep loop, DPR-aware canvas, layout, pointer input and
 * the game state machine. Talks to the outside world only through `EngineHooks`
 * so ads, haptics, analytics and UI stay decoupled from gameplay.
 */
import { Board, BOARD_SIZE, ComboTracker, lineClearScore } from './Board';
import { PieceBag, cellCount, rotateCW, type DockPiece } from './Pieces';
import { Renderer, type BoardRect, type DockRect, type DragState } from './Renderer';
import { sfx } from './AudioSynth';
import type { ThemeId } from './Themes';

export type GameState = 'playing' | 'bomb' | 'gameover';

export interface RunStats {
  score: number;
  maxCombo: number;
  durationSec: number;
  linesCleared: number;
  reviveUsed: boolean;
}

export interface EngineHooks {
  onPickup?(): void;
  onSnap?(): void;
  onPlace?(blocks: number): void;
  onInvalidDrop?(): void;
  onLinesCleared?(lines: number, combo: number, earned: number): void;
  onBlast?(kind: 'bomb' | 'revive'): void;
  onScore?(score: number): void;
  onCombo?(combo: number, pips: number): void;
  onBombMode?(active: boolean): void;
  onGameOver?(stats: RunStats): void;
}

const FIXED_STEP = 1 / 60;
const MAX_STEPS_PER_FRAME = 5;

export class Engine {
  readonly canvas: HTMLCanvasElement;
  private readonly ctx: CanvasRenderingContext2D;
  private readonly container: HTMLElement;
  readonly renderer: Renderer;
  readonly board = new Board();
  readonly combo = new ComboTracker();
  private readonly bag = new PieceBag();

  width = 400;
  height = 640;
  private dpr = 1;
  boardRect: BoardRect = { x: 0, y: 0, size: 320, cellSize: 40 };
  dockRect: DockRect = { x: 0, y: 0, w: 320, h: 140, slotW: 106 };

  dockPieces: (DockPiece | null)[] = [null, null, null];
  private dragging: DragState | null = null;
  private bombTarget: { r: number; c: number } | null = null;

  state: GameState = 'playing';
  score = 0;
  reviveUsed = false;
  private linesCleared = 0;
  private runStartedAt = 0;
  private paused = false;
  /** Blocks input while an ad / modal is in front of the game. */
  inputLocked = false;

  private lastTs = 0;
  private acc = 0;
  private rafId = 0;
  private resizeObs: ResizeObserver | null = null;

  constructor(canvas: HTMLCanvasElement, container: HTMLElement, private readonly hooks: EngineHooks = {}) {
    this.canvas = canvas;
    this.container = container;
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error('Canvas 2D not supported');
    this.ctx = ctx;
    this.renderer = new Renderer(ctx);
    this.bindInput();
    this.resize();
    this.resizeObs = new ResizeObserver(() => this.resize());
    this.resizeObs.observe(container);
  }

  // ------------------------------------------------------------------ loop
  start(): void {
    cancelAnimationFrame(this.rafId);
    this.lastTs = 0;
    this.rafId = requestAnimationFrame((t) => this.frame(t));
  }

  pause(): void {
    this.paused = true;
    this.cancelDrag();
  }

  resume(): void {
    this.paused = false;
    this.lastTs = 0;
    this.acc = 0;
  }

  get isPaused(): boolean {
    return this.paused;
  }

  private frame(ts: number): void {
    if (!this.lastTs) this.lastTs = ts;
    const elapsed = Math.min(0.25, (ts - this.lastTs) / 1000);
    this.lastTs = ts;

    if (!this.paused) {
      this.acc += elapsed;
      let steps = 0;
      while (this.acc >= FIXED_STEP && steps < MAX_STEPS_PER_FRAME) {
        this.update(FIXED_STEP);
        this.acc -= FIXED_STEP;
        steps++;
      }
      if (steps === MAX_STEPS_PER_FRAME) this.acc = 0; // drop backlog after a hitch
      this.renderer.render({
        width: this.width,
        height: this.height,
        board: this.boardRect,
        dock: this.dockRect,
        grid: this.board.grid,
        dockPieces: this.dockPieces,
        dragging: this.dragging,
        bombMode: this.state === 'bomb',
        bombTarget: this.bombTarget,
      });
    }
    this.rafId = requestAnimationFrame((t) => this.frame(t));
  }

  private update(dt: number): void {
    for (let i = 0; i < 3; i++) {
      const p = this.dockPieces[i];
      if (!p || (this.dragging && this.dragging.index === i)) continue;
      const k = Math.min(1, dt * 18);
      p.x += (p.homeX - p.x) * k;
      p.y += (p.homeY - p.y) * k;
      p.scale += (p.targetScale - p.scale) * Math.min(1, dt * 15);
    }
    this.renderer.update(dt);
  }

  // ---------------------------------------------------------------- layout
  resize(): void {
    const rect = this.container.getBoundingClientRect();
    this.width = Math.max(280, rect.width);
    this.height = Math.max(380, rect.height);
    this.dpr = Math.min(window.devicePixelRatio || 1, 3);

    this.canvas.width = Math.floor(this.width * this.dpr);
    this.canvas.height = Math.floor(this.height * this.dpr);
    this.canvas.style.width = `${this.width}px`;
    this.canvas.style.height = `${this.height}px`;
    this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);

    // Edge-to-edge board (3px gutter). The board and dock form one group that is
    // centred vertically, so tall phones get balanced space instead of a gap at the bottom.
    const gutter = 3;
    const minDock = 132;
    const gap = 10;
    const cellSize = Math.floor(Math.min((this.width - gutter * 2) / 8, (this.height - minDock - gap - 8) / 8));
    const boardSize = cellSize * 8;
    const dockH = Math.min(this.height - boardSize - gap - 8, Math.max(minDock, Math.round(cellSize * 3.4)));
    const groupH = boardSize + gap + dockH;
    const boardX = Math.floor((this.width - boardSize) / 2);
    const boardY = Math.max(4, Math.floor((this.height - groupH) * 0.42));
    this.boardRect = { x: boardX, y: boardY, size: boardSize, cellSize };

    const dockY = boardY + boardSize + gap;
    this.dockRect = { x: boardX, y: dockY, w: boardSize, h: dockH, slotW: boardSize / 3 };

    for (let i = 0; i < 3; i++) {
      const p = this.dockPieces[i];
      if (!p) continue;
      p.homeX = this.dockRect.x + this.dockRect.slotW * (i + 0.5);
      p.homeY = this.dockRect.y + this.dockRect.h * 0.5;
      p.targetScale = this.dockScaleFor(p.shape);
      if (!this.dragging || this.dragging.index !== i) {
        p.x = p.homeX;
        p.y = p.homeY;
      }
    }
  }

  /** Dock pieces shrink so even a 5-long bar fits inside its slot. */
  private dockScaleFor(shape: number[][]): number {
    const longest = Math.max(shape.length, shape[0].length);
    const maxByWidth = (this.dockRect.slotW * 0.9) / (longest * this.boardRect.cellSize);
    const maxByHeight = (this.dockRect.h * 0.84) / (longest * this.boardRect.cellSize);
    return Math.min(0.72, maxByWidth, maxByHeight);
  }

  // -------------------------------------------------------------- lifecycle
  setTheme(id: ThemeId): void {
    this.renderer.setTheme(id);
  }

  startNewGame(): void {
    this.board.reset();
    this.combo.reset();
    this.score = 0;
    this.linesCleared = 0;
    this.reviveUsed = false;
    this.dragging = null;
    this.bombTarget = null;
    this.state = 'playing';
    this.runStartedAt = performance.now();
    this.renderer.clearFx();
    this.refillDock();
    this.hooks.onBombMode?.(false);
    this.hooks.onScore?.(this.score);
    this.hooks.onCombo?.(this.combo.combo, this.combo.pips);
  }

  /** Spawns 3 new pieces; guarantees at least one of them fits so a fresh dock is never an instant loss. */
  private refillDock(): void {
    const fits = (s: number[][]) => this.board.canFitAnywhere(s);
    const guaranteed = Math.floor(Math.random() * 3);
    for (let i = 0; i < 3; i++) {
      let shape = this.bag.nextShape();
      if (i === guaranteed && !fits(shape)) {
        shape = this.bag.nextShapeWhere(fits) ?? [[1]];
      }
      this.dockPieces[i] = this.makeDockPiece(shape, i);
    }
  }

  private makeDockPiece(shape: number[][], i: number): DockPiece {
    const homeX = this.dockRect.x + this.dockRect.slotW * (i + 0.5);
    const homeY = this.dockRect.y + this.dockRect.h * 0.5;
    return {
      shape,
      color: this.bag.randomColor(),
      homeX,
      homeY,
      x: homeX,
      y: homeY + 45,
      scale: 0.15,
      targetScale: this.dockScaleFor(shape),
    };
  }

  getRunStats(): RunStats {
    return {
      score: this.score,
      maxCombo: this.combo.maxCombo,
      durationSec: Math.round((performance.now() - this.runStartedAt) / 1000),
      linesCleared: this.linesCleared,
      reviveUsed: this.reviveUsed,
    };
  }

  private addScore(pts: number): void {
    this.score += pts;
    this.hooks.onScore?.(this.score);
  }

  private checkGameOver(): boolean {
    const active = this.dockPieces.filter((p): p is DockPiece => p !== null);
    if (active.length === 0) return false;
    if (active.some((p) => this.board.canFitAnywhere(p.shape))) return false;
    this.state = 'gameover';
    this.cancelDrag();
    sfx.gameOver();
    this.hooks.onGameOver?.(this.getRunStats());
    return true;
  }

  // ---------------------------------------------------------------- placing
  private computeSnap(piece: DockPiece, cx: number, cy: number) {
    const { x: bx, y: by, cellSize } = this.boardRect;
    const rows = piece.shape.length;
    const cols = piece.shape[0].length;
    const snapCol = Math.round((cx - (cols * cellSize) / 2 - bx) / cellSize);
    const snapRow = Math.round((cy - (rows * cellSize) / 2 - by) / cellSize);
    const valid = this.board.canPlaceAt(piece.shape, snapRow, snapCol);
    let previewRows: number[] = [];
    let previewCols: number[] = [];
    if (valid) {
      const res = this.board.predictClears(piece.shape, snapRow, snapCol, piece.color);
      previewRows = res.fullRows;
      previewCols = res.fullCols;
    }
    return { snapRow, snapCol, valid, previewRows, previewCols };
  }

  private dropPiece(): void {
    const d = this.dragging;
    if (!d) return;
    this.dragging = null;
    if (!d.valid) {
      sfx.dropBack();
      this.hooks.onInvalidDrop?.();
      return;
    }

    const { piece, index, snapRow, snapCol } = d;
    const placed = this.board.place(piece.shape, snapRow, snapCol, piece.color);
    this.dockPieces[index] = null;
    sfx.place();
    this.hooks.onPlace?.(placed);
    this.addScore(placed * 10);

    const lines = Board.findCompletedLines(this.board.grid);
    const total = lines.fullRows.length + lines.fullCols.length;
    if (total > 0) {
      this.executeLineClear(lines, piece.color, total);
    } else {
      this.combo.registerMiss();
    }
    this.hooks.onCombo?.(this.combo.combo, this.combo.pips);

    if (this.dockPieces.every((p) => p === null)) this.refillDock();
    this.checkGameOver();
  }

  private executeLineClear(lines: { fullRows: number[]; fullCols: number[] }, fallback: number, total: number): void {
    const cleared = this.board.clearLines(lines, fallback);
    const { x: bx, y: by, cellSize, size } = this.boardRect;
    let sumX = 0;
    let sumY = 0;
    for (const { r, c, color } of cleared) {
      const cx = bx + (c + 0.5) * cellSize;
      const cy = by + (r + 0.5) * cellSize;
      sumX += cx;
      sumY += cy;
      this.renderer.addFlash(r, c, this.renderer.color(color).light);
      this.renderer.spawnShatter(cx, cy, color);
    }

    const combo = this.combo.registerClear();
    this.linesCleared += total;
    const earned = lineClearScore(total, combo);
    this.addScore(earned);

    sfx.lineClear(total, combo);
    this.renderer.shake(Math.min(12, 4 + total * 2.2), 0.24);

    const avgX = Math.max(bx + 60, Math.min(bx + size - 60, sumX / cleared.length));
    const avgY = Math.max(by + 30, Math.min(by + size - 20, sumY / cleared.length));
    const labels = ['', 'CLEAR!', 'DOUBLE CLEAR!', 'TRIPLE CLEAR!', 'QUAD CLEAR!', 'MEGA CLEAR!', 'ULTRA CLEAR!'];
    this.renderer.addFloatingText(avgX, avgY - 12, `+${earned}`, '#fde047', 22);
    if (total >= 2) this.renderer.addFloatingText(avgX, avgY + 14, labels[Math.min(6, total)], '#67e8f9', 15);
    if (combo >= 2) this.renderer.addFloatingText(avgX, avgY - 36, `COMBO ×${combo}!`, '#f472b6', 16);

    this.hooks.onLinesCleared?.(total, combo, earned);
  }

  // --------------------------------------------------------------- boosters
  canUseBoosters(): boolean {
    return this.state === 'playing' && !this.dragging;
  }

  rotateDock(): void {
    if (this.state !== 'playing') return;
    sfx.rotate();
    for (const p of this.dockPieces) {
      if (!p) continue;
      p.shape = rotateCW(p.shape);
      p.scale = 0.25;
      p.targetScale = this.dockScaleFor(p.shape);
    }
    this.renderer.addFloatingText(this.width / 2, this.dockRect.y + 12, 'PIECES ROTATED 90°!', '#67e8f9', 15);
    this.checkGameOver();
  }

  armBomb(): void {
    if (this.state !== 'playing') return;
    this.state = 'bomb';
    const dense = this.board.findDensest3x3();
    this.bombTarget = { r: dense.r, c: dense.c };
    this.hooks.onBombMode?.(true);
  }

  cancelBomb(): void {
    if (this.state !== 'bomb') return;
    this.state = 'playing';
    this.bombTarget = null;
    this.hooks.onBombMode?.(false);
  }

  /** Auto-target: blasts the densest 3x3 area on the board. */
  detonateDensest(): void {
    const dense = this.board.findDensest3x3();
    this.detonateAt(dense.r, dense.c);
  }

  detonateAt(r: number, c: number): void {
    if (this.state !== 'bomb') return;
    this.state = 'playing';
    this.bombTarget = null;
    this.hooks.onBombMode?.(false);

    sfx.bomb();
    this.renderer.shake(11, 0.32);
    const destroyed = this.board.clearArea(r - 1, c - 1, r + 1, c + 1);
    this.burst(destroyed, r - 1, c - 1, r + 1, c + 1, '#fda4af');

    const bonus = Math.max(50, destroyed.length * 25);
    this.addScore(bonus);
    const { x: bx, y: by, cellSize } = this.boardRect;
    this.renderer.addFloatingText(bx + (c + 0.5) * cellSize, by + (r + 0.5) * cellSize, `3×3 BLAST! +${bonus}`, '#fb7185', 18);
    this.hooks.onBlast?.('bomb');
    this.checkGameOver();
  }

  /** Clears the centre 4x4 and swaps any dock piece that still can't fit. */
  revive(): void {
    if (this.reviveUsed || this.state !== 'gameover') return;
    this.reviveUsed = true;
    this.state = 'playing';
    sfx.bomb();
    this.renderer.shake(12, 0.35);

    const destroyed = this.board.clearArea(2, 2, 5, 5);
    this.burst(destroyed, 2, 2, 5, 5, '#fde047');

    for (let i = 0; i < 3; i++) {
      const p = this.dockPieces[i];
      if (p && !this.board.canFitAnywhere(p.shape)) {
        const s = this.bag.nextShapeWhere((sh) => this.board.canFitAnywhere(sh) && cellCount(sh) <= 4) ?? [[1, 1]];
        this.dockPieces[i] = this.makeDockPiece(s, i);
      }
    }
    this.renderer.addFloatingText(this.width / 2, this.boardRect.y + this.boardRect.size * 0.5, 'CENTER 4×4 CLEARED!', '#fde047', 19);
    this.hooks.onBlast?.('revive');
    this.checkGameOver();
  }

  private burst(destroyed: { r: number; c: number; color: number }[], r0: number, c0: number, r1: number, c1: number, flash: string): void {
    const { x: bx, y: by, cellSize } = this.boardRect;
    for (const { r, c, color } of destroyed) {
      this.renderer.spawnShatter(bx + (c + 0.5) * cellSize, by + (r + 0.5) * cellSize, color);
    }
    for (let r = Math.max(0, r0); r <= Math.min(BOARD_SIZE - 1, r1); r++) {
      for (let c = Math.max(0, c0); c <= Math.min(BOARD_SIZE - 1, c1); c++) {
        this.renderer.addFlash(r, c, flash);
      }
    }
  }

  floatText(text: string, color = '#fde047', size = 16): void {
    this.renderer.addFloatingText(this.width / 2, this.boardRect.y + 40, text, color, size);
  }

  // ------------------------------------------------------------------ input
  private toCanvas(e: PointerEvent): { x: number; y: number } {
    const rect = this.canvas.getBoundingClientRect();
    return { x: e.clientX - rect.left, y: e.clientY - rect.top };
  }

  private cellAt(x: number, y: number): { r: number; c: number } | null {
    const { x: bx, y: by, size, cellSize } = this.boardRect;
    if (x < bx || x >= bx + size || y < by || y >= by + size) return null;
    return { r: Math.floor((y - by) / cellSize), c: Math.floor((x - bx) / cellSize) };
  }

  private cancelDrag(): void {
    this.dragging = null;
  }

  private bindInput(): void {
    this.canvas.addEventListener('pointerdown', (e) => {
      if (this.paused || this.inputLocked || this.state === 'gameover') return;
      sfx.init();
      const pos = this.toCanvas(e);

      if (this.state === 'bomb') {
        const cell = this.cellAt(pos.x, pos.y);
        if (cell) this.detonateAt(cell.r, cell.c);
        return;
      }

      const { x: dx, y: dy, w: dw, h: dh, slotW } = this.dockRect;
      if (pos.x < dx - 10 || pos.x > dx + dw + 10 || pos.y < dy - 12 || pos.y > dy + dh + 16) return;
      const slot = Math.max(0, Math.min(2, Math.floor((pos.x - dx) / slotW)));
      const piece = this.dockPieces[slot];
      if (!piece) return;

      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {
        /* not critical */
      }
      sfx.pickup();
      this.hooks.onPickup?.();
      const isTouch = e.pointerType !== 'mouse';
      const touchLift = isTouch ? Math.max(68, this.boardRect.cellSize * 1.65) : 14;
      const dragX = pos.x;
      const dragY = pos.y - touchLift;
      this.dragging = { index: slot, piece, touchLift, dragX, dragY, ...this.computeSnap(piece, dragX, dragY) };
    });

    const onMove = (e: PointerEvent) => {
      if (this.paused || this.state === 'gameover') return;
      const pos = this.toCanvas(e);
      if (this.state === 'bomb') {
        const cell = this.cellAt(pos.x, pos.y);
        if (cell) this.bombTarget = cell;
        return;
      }
      const d = this.dragging;
      if (!d) return;
      d.dragX = pos.x;
      d.dragY = pos.y - d.touchLift;
      const prev = { r: d.snapRow, c: d.snapCol, v: d.valid };
      Object.assign(d, this.computeSnap(d.piece, d.dragX, d.dragY));
      if (d.valid && (!prev.v || prev.r !== d.snapRow || prev.c !== d.snapCol)) this.hooks.onSnap?.();
    };

    this.canvas.addEventListener('pointermove', onMove);
    window.addEventListener('pointermove', (e) => {
      if (e.target !== this.canvas) onMove(e);
    });
    window.addEventListener('pointerup', () => {
      if (this.dragging) this.dropPiece();
    });
    window.addEventListener('pointercancel', () => this.cancelDrag());
  }

  destroy(): void {
    cancelAnimationFrame(this.rafId);
    this.resizeObs?.disconnect();
  }
}
