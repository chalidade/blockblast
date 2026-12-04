/**
 * Procedural Web Audio SFX — ported 1:1 from the prototype, plus:
 *  - persisted mute state
 *  - suspend/resume when the app goes to background (no audio leaking)
 *  - a master gain so every tone shares one output node
 */

type Wave = OscillatorType;

export class AudioSynth {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  muted = false;
  private backgrounded = false;

  /** Must be called from a user gesture (iOS/Android autoplay policy). */
  init(): void {
    if (!this.ctx) {
      const Ctor: typeof AudioContext | undefined =
        window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (Ctor) {
        this.ctx = new Ctor();
        this.master = this.ctx.createGain();
        this.master.gain.value = 1;
        this.master.connect(this.ctx.destination);
      }
    }
    if (this.ctx && this.ctx.state === 'suspended' && !this.backgrounded) {
      void this.ctx.resume();
    }
  }

  setMuted(m: boolean): void {
    this.muted = m;
  }

  toggleMute(): boolean {
    this.muted = !this.muted;
    return this.muted;
  }

  /** Background / foreground handling (called from App lifecycle). */
  suspend(): void {
    this.backgrounded = true;
    if (this.ctx && this.ctx.state === 'running') void this.ctx.suspend();
  }

  resume(): void {
    this.backgrounded = false;
    if (this.ctx && this.ctx.state === 'suspended') void this.ctx.resume();
  }

  private tone(freq: number, type: Wave, duration: number, vol = 0.12, endFreq: number | null = null, delay = 0): void {
    if (this.muted || !this.ctx || !this.master || this.backgrounded) return;
    try {
      const now = this.ctx.currentTime + delay;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now);
      if (endFreq) osc.frequency.exponentialRampToValueAtTime(Math.max(20, endFreq), now + duration);
      gain.gain.setValueAtTime(vol, now);
      gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
      osc.connect(gain);
      gain.connect(this.master);
      osc.start(now);
      osc.stop(now + duration);
    } catch {
      /* ignore audio glitches */
    }
  }

  pickup(): void {
    this.tone(380, 'sine', 0.065, 0.11, 560);
  }

  dropBack(): void {
    this.tone(260, 'sine', 0.07, 0.08, 170);
  }

  place(): void {
    this.tone(195, 'triangle', 0.09, 0.16, 95);
    this.tone(390, 'sine', 0.045, 0.07, 240);
  }

  lineClear(lines: number, combo: number): void {
    const scale = [523.25, 659.25, 783.99, 1046.5, 1318.51, 1567.98];
    const pitchBoost = Math.pow(1.06, Math.min(10, combo - 1));
    const count = Math.min(6, 2 + lines);
    for (let i = 0; i < count; i++) {
      const f = scale[i] * pitchBoost;
      this.tone(f, 'triangle', 0.24, 0.14, f * 1.03, i * 0.055);
      this.tone(f * 0.5, 'sine', 0.26, 0.09, null, i * 0.055);
    }
  }

  bomb(): void {
    this.tone(130, 'sawtooth', 0.34, 0.2, 28);
    this.tone(220, 'square', 0.22, 0.12, 42);
  }

  rotate(): void {
    this.tone(440, 'sine', 0.08, 0.1, 660);
  }

  reward(): void {
    [659.25, 783.99, 1046.5, 1318.51].forEach((f, i) => this.tone(f, 'triangle', 0.16, 0.12, f * 1.02, i * 0.07));
  }

  click(): void {
    this.tone(520, 'sine', 0.04, 0.06, 620);
  }

  gameOver(): void {
    [392.0, 349.23, 311.13, 261.63].forEach((f, i) => this.tone(f, 'sawtooth', 0.28, 0.1, f * 0.92, i * 0.14));
  }
}

export const sfx = new AudioSynth();
