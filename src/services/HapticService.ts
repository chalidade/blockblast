/**
 * Tactile feedback wrapper around @capacitor/haptics.
 *  - Light:   pick up / snap a piece
 *  - Medium:  single line clear
 *  - Heavy + Success: multi-line clear or combo ×3+
 */
import { Haptics, ImpactStyle, NotificationType } from '@capacitor/haptics';
import { IS_NATIVE } from '../config';

class HapticServiceImpl {
  enabled = true;
  private lastLight = 0;

  private safe(fn: () => Promise<void>): void {
    if (!this.enabled) return;
    fn().catch(() => undefined);
  }

  pickup(): void {
    this.safe(() => Haptics.impact({ style: ImpactStyle.Light }));
  }

  /** Throttled so dragging across many cells doesn't buzz continuously. */
  snap(): void {
    const now = performance.now();
    if (now - this.lastLight < 70) return;
    this.lastLight = now;
    this.safe(() => Haptics.impact({ style: ImpactStyle.Light }));
  }

  place(): void {
    this.safe(() => Haptics.impact({ style: ImpactStyle.Light }));
  }

  lineClear(lines: number, combo: number): void {
    if (lines >= 2 || combo >= 3) {
      this.safe(async () => {
        await Haptics.impact({ style: ImpactStyle.Heavy });
        if (IS_NATIVE) await Haptics.notification({ type: NotificationType.Success });
      });
    } else {
      this.safe(() => Haptics.impact({ style: ImpactStyle.Medium }));
    }
  }

  blast(): void {
    this.safe(() => Haptics.impact({ style: ImpactStyle.Heavy }));
  }

  error(): void {
    this.safe(() => Haptics.notification({ type: NotificationType.Warning }));
  }

  success(): void {
    this.safe(() => Haptics.notification({ type: NotificationType.Success }));
  }

  tap(): void {
    this.safe(() => Haptics.selectionChanged());
  }
}

export const HapticService = new HapticServiceImpl();
