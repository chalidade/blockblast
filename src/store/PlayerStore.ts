/**
 * Persistent player save, backed by @capacitor/preferences (native key-value
 * storage: SharedPreferences on Android, UserDefaults on iOS, localStorage on web).
 * Fully offline; writes are debounced and flushed on app background.
 */
import { Preferences } from '@capacitor/preferences';
import type { ThemeId } from '../game/Themes';

const SAVE_KEY = 'nbb_save_v1';

export interface PlayerSave {
  highScore: number;
  isVipNoAds: boolean;
  starterPackOwned: boolean;
  powerupTokens: number;
  unlockedThemes: ThemeId[];
  activeTheme: ThemeId;
  themeAdProgress: Partial<Record<ThemeId, number>>;
  dailyStreak: number;
  lastLoginDate: string; // YYYY-MM-DD (local)
  lastStreakClaimDate: string;
  gamesPlayedCount: number;
  muted: boolean;
  hapticsEnabled: boolean;
  notificationsAsked: boolean;
  firstOpenDate: string;
  /** Web only: signed Supporter Pack token from the covatom-pay Worker. */
  webLicenseToken: string;
  /** Web only: the NB- code (BorderPay) to activate other devices; '' for Gumroad keys. */
  webLicenseCode: string;
}

export const DEFAULT_SAVE: PlayerSave = {
  highScore: 0,
  isVipNoAds: false,
  starterPackOwned: false,
  powerupTokens: 0,
  unlockedThemes: ['cyber'],
  activeTheme: 'cyber',
  themeAdProgress: {},
  dailyStreak: 0,
  lastLoginDate: '',
  lastStreakClaimDate: '',
  gamesPlayedCount: 0,
  muted: false,
  hapticsEnabled: true,
  notificationsAsked: false,
  firstOpenDate: '',
  webLicenseToken: '',
  webLicenseCode: '',
};

type Listener = (s: PlayerSave) => void;

export function localDateKey(d = new Date()): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function daysBetween(a: string, b: string): number {
  if (!a || !b) return Infinity;
  const [ay, am, ad] = a.split('-').map(Number);
  const [by, bm, bd] = b.split('-').map(Number);
  const ms = Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad);
  return Math.round(ms / 86_400_000);
}

class Store {
  private data: PlayerSave = { ...DEFAULT_SAVE };
  private listeners = new Set<Listener>();
  private saveTimer: ReturnType<typeof setTimeout> | null = null;

  get state(): Readonly<PlayerSave> {
    return this.data;
  }

  async load(): Promise<PlayerSave> {
    try {
      const { value } = await Preferences.get({ key: SAVE_KEY });
      if (value) {
        const parsed = JSON.parse(value) as Partial<PlayerSave>;
        this.data = { ...DEFAULT_SAVE, ...parsed };
      } else {
        // Migrate best score from the HTML prototype if it exists.
        const legacy = Number(globalThis.localStorage?.getItem('neon_block_blast_best') ?? 0);
        this.data = { ...DEFAULT_SAVE, highScore: Number.isFinite(legacy) ? legacy : 0 };
      }
    } catch {
      this.data = { ...DEFAULT_SAVE };
    }
    if (!this.data.unlockedThemes.includes('cyber')) this.data.unlockedThemes.unshift('cyber');
    if (!this.data.unlockedThemes.includes(this.data.activeTheme)) this.data.activeTheme = 'cyber';
    if (!this.data.firstOpenDate) this.data.firstOpenDate = localDateKey();
    this.emit();
    return this.data;
  }

  update(patch: Partial<PlayerSave> | ((s: PlayerSave) => Partial<PlayerSave>)): void {
    const p = typeof patch === 'function' ? patch(this.data) : patch;
    this.data = { ...this.data, ...p };
    this.emit();
    this.scheduleSave();
  }

  subscribe(fn: Listener): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    for (const fn of this.listeners) fn(this.data);
  }

  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.flush(), 400);
  }

  async flush(): Promise<void> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    try {
      await Preferences.set({ key: SAVE_KEY, value: JSON.stringify(this.data) });
    } catch (e) {
      console.warn('[PlayerStore] save failed', e);
    }
  }

  // ---- convenience mutators ----
  addTokens(n: number): void {
    this.update((s) => ({ powerupTokens: Math.max(0, s.powerupTokens + n) }));
  }

  spendToken(): boolean {
    if (this.data.powerupTokens <= 0) return false;
    this.addTokens(-1);
    return true;
  }

  unlockTheme(id: ThemeId): boolean {
    if (this.data.unlockedThemes.includes(id)) return false;
    this.update((s) => ({ unlockedThemes: [...s.unlockedThemes, id] }));
    return true;
  }

  submitScore(score: number): boolean {
    if (score > this.data.highScore) {
      this.update({ highScore: score });
      return true;
    }
    return false;
  }
}

export const PlayerStore = new Store();
