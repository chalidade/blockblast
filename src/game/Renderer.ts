/**
 * Canvas renderer: themed blocks, predictive highlights, particles,
 * floating text, cell flashes and screen shake. Ported from the prototype
 * pixel-for-pixel for the Cyber Neon theme.
 */
import { BOARD_SIZE, type Grid } from './Board';
import type { ColorIndex, DockPiece, Shape } from './Pieces';
import { THEMES, type JewelColor, type Theme, type ThemeId } from './Themes';

export interface BoardRect {
  x: number;
  y: number;
  size: number;
  cellSize: number;
}

export interface DockRect {
  x: number;
  y: number;
  w: number;
  h: number;
  slotW: number;
}

export interface DragState {
  index: number;
  piece: DockPiece;
  touchLift: number;
  dragX: number;
  dragY: number;
  snapRow: number;
  snapCol: number;
  valid: boolean;
  previewRows: number[];
  previewCols: number[];
}

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  rot: number;
  rotSpd: number;
  color: string;
  life: number;
  maxLife: number;
}

interface FloatingText {
  x: number;
  y: number;
  text: string;
  color: string;
  size: number;
  life: number;
}

interface Flash {
  r: number;
  c: number;
  color: string;
  alpha: number;
}

export interface RenderState {
  width: number;
  height: number;
  board: BoardRect;
  dock: DockRect;
  grid: Grid;
  dockPieces: (DockPiece | null)[];
  dragging: DragState | null;
  bombMode: boolean;
  bombTarget: { r: number; c: number } | null;
}

const MAX_PARTICLES = 420;

export class Renderer {
  theme: Theme = THEMES.cyber;
  private particles: Particle[] = [];
  private floatingTexts: FloatingText[] = [];
  private flashes: Flash[] = [];
  private shakeTime = 0;
  private shakeMag = 0;
  private pulsePhase = 0;

  constructor(private readonly ctx: CanvasRenderingContext2D) {}

  setTheme(id: ThemeId): void {
    this.theme = THEMES[id] ?? THEMES.cyber;
  }

  color(idx: ColorIndex): JewelColor {
    return this.theme.palette[idx % this.theme.palette.length];
  }

  clearFx(): void {
    this.particles = [];
    this.floatingTexts = [];
    this.flashes = [];
    this.shakeTime = 0;
  }

  // ---------------- FX spawners ----------------
  spawnShatter(x: number, y: number, colorIdx: ColorIndex): void {
    const col = this.color(colorIdx);
    for (let i = 0; i < 8; i++) {
      if (this.particles.length >= MAX_PARTICLES) this.particles.shift();
      const ang = Math.random() * Math.PI * 2;
      const spd = 65 + Math.random() * 190;
      this.particles.push({
        x,
        y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 30,
        size: 3 + Math.random() * 4,
        rot: Math.random() * Math.PI,
        rotSpd: (Math.random() - 0.5) * 12,
        color: i % 2 === 0 ? col.base : col.light,
        life: 0.35 + Math.random() * 0.25,
        maxLife: 0.6,
      });
    }
  }

  addFlash(r: number, c: number, color: string): void {
    this.flashes.push({ r, c, color, alpha: 0.95 });
  }

  addFloatingText(x: number, y: number, text: string, color: string, size = 16): void {
    if (this.floatingTexts.length > 24) this.floatingTexts.shift();
    this.floatingTexts.push({ x, y, text, color, size, life: 0.9 });
  }

  shake(mag: number, duration: number): void {
    this.shakeMag = Math.max(this.shakeMag, mag);
    this.shakeTime = Math.max(this.shakeTime, duration);
  }

  // ---------------- Simulation ----------------
  update(dt: number): void {
    this.pulsePhase += dt * 6.5;
    if (this.shakeTime > 0) {
      this.shakeTime -= dt;
      if (this.shakeTime <= 0) this.shakeMag = 0;
    }

    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vy += 320 * dt;
      pt.rot += pt.rotSpd * dt;
    }

    for (let i = this.flashes.length - 1; i >= 0; i--) {
      const fl = this.flashes[i];
      fl.alpha -= dt * 3.2;
      if (fl.alpha <= 0) this.flashes.splice(i, 1);
    }

    for (let i = this.floatingTexts.length - 1; i >= 0; i--) {
      const ft = this.floatingTexts[i];
      ft.y -= 34 * dt;
      ft.life -= dt;
      if (ft.life <= 0) this.floatingTexts.splice(i, 1);
    }
  }

  // ---------------- Rendering ----------------
  render(s: RenderState): void {
    const ctx = this.ctx;
    const t = this.theme;
    ctx.save();

    // Clear the full canvas first so shake never leaves smears at the edges.
    ctx.fillStyle = t.background;
    ctx.fillRect(-20, -20, s.width + 40, s.height + 40);

    if (this.shakeTime > 0) {
      ctx.translate((Math.random() - 0.5) * this.shakeMag * 2, (Math.random() - 0.5) * this.shakeMag * 2);
    }

    // Board frame (skipped when the board runs edge-to-edge)
    const { x: bx, y: by, size: bSize, cellSize } = s.board;
    if (bx >= 8) {
      ctx.fillStyle = t.frameFill;
      ctx.beginPath();
      ctx.roundRect(bx - 6, by - 6, bSize + 12, bSize + 12, 16);
      ctx.fill();
      ctx.strokeStyle = t.frameStroke;
      ctx.lineWidth = 2;
      ctx.stroke();
    }

    const pad = Math.max(2, Math.floor(cellSize * 0.055));
    const inner = cellSize - pad * 2;
    const cornerR = Math.max(4, Math.floor(cellSize * 0.16));

    // Slots + placed blocks
    for (let r = 0; r < BOARD_SIZE; r++) {
      for (let c = 0; c < BOARD_SIZE; c++) {
        const cx = bx + c * cellSize + pad;
        const cy = by + r * cellSize + pad;
        ctx.fillStyle = (r + c) % 2 === 0 ? t.slotA : t.slotB;
        ctx.beginPath();
        ctx.roundRect(cx, cy, inner, inner, cornerR);
        ctx.fill();
        const v = s.grid[r][c];
        if (v !== null) this.drawBlock(cx, cy, inner, cornerR, this.color(v), 1, r * 8 + c);
      }
    }

    if (s.bombMode) {
      ctx.save();
      ctx.strokeStyle = '#f43f5e';
      ctx.lineWidth = 2.5;
      ctx.globalAlpha = 0.7 + 0.3 * Math.sin(this.pulsePhase);
      ctx.beginPath();
      ctx.roundRect(bx + 1, by + 1, bSize - 2, bSize - 2, 8);
      ctx.stroke();
      ctx.restore();
    }

    // Predictive clear highlight + ghost
    const d = s.dragging;
    if (d && d.valid) {
      const pieceColor = this.color(d.piece.color);
      if (d.previewRows.length || d.previewCols.length) {
        const pulseAlpha = 0.25 + 0.18 * Math.sin(this.pulsePhase);
        ctx.save();
        ctx.fillStyle = pieceColor.light;
        ctx.globalAlpha = pulseAlpha;
        for (const r of d.previewRows) {
          ctx.beginPath();
          ctx.roundRect(bx + 2, by + r * cellSize + 2, bSize - 4, cellSize - 4, 8);
          ctx.fill();
        }
        for (const c of d.previewCols) {
          ctx.beginPath();
          ctx.roundRect(bx + c * cellSize + 2, by + 2, cellSize - 4, bSize - 4, 8);
          ctx.fill();
        }
        ctx.globalAlpha = 0.85;
        ctx.strokeStyle = t.previewOutline;
        ctx.lineWidth = 2;
        for (const r of d.previewRows) {
          ctx.beginPath();
          ctx.roundRect(bx + 2, by + r * cellSize + 2, bSize - 4, cellSize - 4, 8);
          ctx.stroke();
        }
        for (const c of d.previewCols) {
          ctx.beginPath();
          ctx.roundRect(bx + c * cellSize + 2, by + 2, cellSize - 4, bSize - 4, 8);
          ctx.stroke();
        }
        ctx.restore();
      }
      const shape = d.piece.shape;
      for (let r = 0; r < shape.length; r++) {
        for (let c = 0; c < shape[0].length; c++) {
          if (shape[r][c]) {
            const gx = bx + (d.snapCol + c) * cellSize + pad;
            const gy = by + (d.snapRow + r) * cellSize + pad;
            this.drawBlock(gx, gy, inner, cornerR, pieceColor, 0.36, r * 5 + c);
          }
        }
      }
    }

    // Bomb crosshair
    if (s.bombMode && s.bombTarget) {
      const { r: hr, c: hc } = s.bombTarget;
      const minR = Math.max(0, hr - 1);
      const maxR = Math.min(7, hr + 1);
      const minC = Math.max(0, hc - 1);
      const maxC = Math.min(7, hc + 1);
      ctx.save();
      ctx.globalAlpha = 0.75 + 0.25 * Math.sin(this.pulsePhase * 1.4);
      ctx.fillStyle = 'rgba(244, 63, 94, 0.32)';
      ctx.strokeStyle = '#fb7185';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.roundRect(
        bx + minC * cellSize + 2,
        by + minR * cellSize + 2,
        (maxC - minC + 1) * cellSize - 4,
        (maxR - minR + 1) * cellSize - 4,
        10,
      );
      ctx.fill();
      ctx.stroke();
      ctx.restore();
    }

    // Flashes
    for (const fl of this.flashes) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, fl.alpha);
      ctx.fillStyle = fl.color;
      ctx.beginPath();
      ctx.roundRect(bx + fl.c * cellSize + pad, by + fl.r * cellSize + pad, inner, inner, cornerR);
      ctx.fill();
      ctx.restore();
    }

    // Dock tray
    const { x: dx, y: dy, w: dw, h: dh, slotW } = s.dock;
    if (t.dockFill !== 'transparent') {
      ctx.fillStyle = t.dockFill;
      ctx.beginPath();
      ctx.roundRect(dx + 6, dy, dw - 12, dh, 20);
      ctx.fill();
      ctx.strokeStyle = t.dockStroke;
      ctx.lineWidth = 1.5;
      ctx.stroke();
      ctx.strokeStyle = t.divider;
      ctx.beginPath();
      ctx.moveTo(dx + slotW, dy + 14);
      ctx.lineTo(dx + slotW, dy + dh - 14);
      ctx.moveTo(dx + slotW * 2, dy + 14);
      ctx.lineTo(dx + slotW * 2, dy + dh - 14);
      ctx.stroke();
    }

    for (let i = 0; i < 3; i++) {
      const p = s.dockPieces[i];
      if (!p) continue;
      if (d && d.index === i) continue;
      this.drawPolyomino(p.shape, p.x, p.y, cellSize * p.scale, this.color(p.color), 1);
    }

    if (d) {
      this.drawPolyomino(d.piece.shape, d.dragX, d.dragY, cellSize * 0.96, this.color(d.piece.color), 0.95);
    }

    // Particles
    for (const pt of this.particles) {
      ctx.save();
      ctx.globalAlpha = Math.max(0, pt.life / pt.maxLife);
      ctx.translate(pt.x, pt.y);
      ctx.rotate(pt.rot);
      ctx.fillStyle = pt.color;
      ctx.fillRect(-pt.size / 2, -pt.size / 2, pt.size, pt.size);
      ctx.restore();
    }

    // Floating text
    for (const ft of this.floatingTexts) {
      ctx.save();
      ctx.globalAlpha = Math.min(1, ft.life * 1.4);
      ctx.font = `700 ${ft.size}px "Fredoka", sans-serif`;
      ctx.textAlign = 'center';
      ctx.lineWidth = 4;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = t.textStroke;
      ctx.strokeText(ft.text, ft.x, ft.y);
      ctx.fillStyle = ft.color;
      ctx.fillText(ft.text, ft.x, ft.y);
      ctx.restore();
    }

    ctx.restore();
  }

  drawPolyomino(shape: Shape, centerX: number, centerY: number, unit: number, col: JewelColor, alpha: number): void {
    const rows = shape.length;
    const cols = shape[0].length;
    const startX = centerX - (cols * unit) / 2;
    const startY = centerY - (rows * unit) / 2;
    const pad = Math.max(1.5, unit * 0.055);
    const inner = unit - pad * 2;
    const rad = Math.max(3, unit * 0.16);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        if (shape[r][c]) this.drawBlock(startX + c * unit + pad, startY + r * unit + pad, inner, rad, col, alpha, r * 5 + c);
      }
    }
  }

  private drawBlock(x: number, y: number, size: number, radius: number, col: JewelColor, alpha: number, seed: number): void {
    switch (this.theme.blockStyle) {
      case 'wood':
        return this.drawWood(x, y, size, radius, col, alpha, seed);
      case 'candy':
        return this.drawCandy(x, y, size, radius, col, alpha);
      case 'gold':
        return this.drawGold(x, y, size, radius, col, alpha);
      default:
        return this.drawJewel(x, y, size, radius, col, alpha);
    }
  }

  /** Original prototype jewel block — unchanged. */
  private drawJewel(x: number, y: number, size: number, radius: number, col: JewelColor, alpha: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = col.base;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, radius);
    ctx.fill();

    const bevel = Math.max(2, Math.floor(size * 0.12));
    ctx.fillStyle = col.dark;
    ctx.beginPath();
    ctx.roundRect(x + bevel * 0.5, y + size - bevel, size - bevel, bevel, radius * 0.6);
    ctx.fill();

    ctx.fillStyle = col.light;
    ctx.globalAlpha = alpha * 0.55;
    ctx.beginPath();
    ctx.roundRect(x + bevel * 0.7, y + bevel * 0.6, size - bevel * 1.4, bevel * 0.85, radius * 0.5);
    ctx.fill();

    ctx.globalAlpha = alpha * 0.35;
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, size - 2, size - 2, radius);
    ctx.stroke();
    ctx.restore();
  }

  private drawWood(x: number, y: number, size: number, radius: number, col: JewelColor, alpha: number, seed: number): void {
    const ctx = this.ctx;
    const r = Math.max(2, radius * 0.6);
    ctx.save();
    ctx.globalAlpha = alpha;
    // Body with a soft vertical gradient
    const g = ctx.createLinearGradient(x, y, x, y + size);
    g.addColorStop(0, col.light);
    g.addColorStop(0.18, col.base);
    g.addColorStop(1, col.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, r);
    ctx.fill();

    // Wood grain — deterministic per cell so it doesn't flicker
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, r);
    ctx.clip();
    ctx.strokeStyle = col.dark;
    ctx.lineWidth = Math.max(0.8, size * 0.025);
    const lines = 4;
    for (let i = 0; i < lines; i++) {
      const phase = ((seed * 37 + i * 13) % 17) / 17;
      const yy = y + size * (0.15 + (i / lines) * 0.8);
      ctx.globalAlpha = alpha * (0.18 + phase * 0.12);
      ctx.beginPath();
      ctx.moveTo(x - 2, yy);
      ctx.bezierCurveTo(
        x + size * 0.3,
        yy - size * 0.08 * (phase - 0.5),
        x + size * 0.7,
        yy + size * 0.1 * (phase - 0.3),
        x + size + 2,
        yy + size * 0.04,
      );
      ctx.stroke();
    }
    ctx.restore();

    // Bottom edge shadow and top bevel highlight
    ctx.globalAlpha = alpha * 0.5;
    ctx.fillStyle = 'rgba(0,0,0,0.35)';
    ctx.fillRect(x + 1, y + size - Math.max(2, size * 0.08), size - 2, Math.max(2, size * 0.08));
    ctx.globalAlpha = alpha * 0.45;
    ctx.fillStyle = '#fff6e5';
    ctx.fillRect(x + 2, y + 1.5, size - 4, Math.max(1, size * 0.05));
    ctx.restore();
  }

  private drawCandy(x: number, y: number, size: number, radius: number, col: JewelColor, alpha: number): void {
    const ctx = this.ctx;
    const r = Math.max(radius, size * 0.26);
    ctx.save();
    ctx.globalAlpha = alpha;
    const g = ctx.createRadialGradient(x + size * 0.35, y + size * 0.3, size * 0.1, x + size * 0.5, y + size * 0.55, size * 0.75);
    g.addColorStop(0, col.light);
    g.addColorStop(0.55, col.base);
    g.addColorStop(1, col.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, r);
    ctx.fill();
    // Glossy highlight
    ctx.globalAlpha = alpha * 0.75;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.ellipse(x + size * 0.36, y + size * 0.27, size * 0.22, size * 0.11, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalAlpha = alpha * 0.5;
    ctx.beginPath();
    ctx.arc(x + size * 0.68, y + size * 0.2, size * 0.05, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  private drawGold(x: number, y: number, size: number, radius: number, col: JewelColor, alpha: number): void {
    const ctx = this.ctx;
    ctx.save();
    ctx.globalAlpha = alpha;
    const g = ctx.createLinearGradient(x, y, x + size, y + size);
    g.addColorStop(0, col.light);
    g.addColorStop(0.35, col.base);
    g.addColorStop(0.7, col.dark);
    g.addColorStop(1, col.base);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.roundRect(x, y, size, size, radius * 0.7);
    ctx.fill();
    // Gold foil rim
    const rim = ctx.createLinearGradient(x, y, x + size, y + size);
    rim.addColorStop(0, '#fff4c2');
    rim.addColorStop(0.5, '#d4af37');
    rim.addColorStop(1, '#7a5c12');
    ctx.strokeStyle = rim;
    ctx.lineWidth = Math.max(1.5, size * 0.07);
    ctx.beginPath();
    ctx.roundRect(x + 1, y + 1, size - 2, size - 2, radius * 0.6);
    ctx.stroke();
    // Diagonal sheen
    ctx.globalAlpha = alpha * 0.28;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(x + size * 0.15, y + size * 0.08);
    ctx.lineTo(x + size * 0.45, y + size * 0.08);
    ctx.lineTo(x + size * 0.12, y + size * 0.55);
    ctx.lineTo(x + size * 0.08, y + size * 0.3);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }
}
