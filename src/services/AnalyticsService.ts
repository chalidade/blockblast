/**
 * Structured telemetry wrapper. Ships with a console sink (dev) and an in-memory
 * ring buffer. Plug in Firebase / Amplitude / your own endpoint by registering a sink:
 *
 *   import { FirebaseAnalytics } from '@capacitor-firebase/analytics';
 *   Analytics.registerSink((name, params) =>
 *     FirebaseAnalytics.logEvent({ name, params }));
 *
 * Game code only ever calls the typed helpers below, so swapping providers never
 * touches gameplay.
 */

export type AdType = 'banner' | 'interstitial' | 'rewarded';
export type AdPlacement = 'gameplay' | 'game_over' | 'revive' | 'bomb' | 'rotate' | 'theme_unlock';

export interface EventMap {
  session_start: { games_played: number; is_vip: boolean; streak_day: number };
  game_start: { game_number: number; theme: string };
  game_over: { score: number; max_combo: number; duration_sec: number; lines: number; revived: boolean; new_best: boolean };
  ad_impression: { ad_type: AdType; placement: AdPlacement };
  ad_reward_earned: { placement: AdPlacement };
  ad_unavailable: { ad_type: AdType; placement: AdPlacement };
  iap_purchase: { product_id: string; price: number; currency: string };
  iap_restore: { restored: number };
  iap_attempt: { product: string; method: string };
  iap_success: { product: string };
  theme_changed: { theme: string };
  theme_unlocked: { theme: string; source: string };
  booster_used: { booster: 'bomb' | 'rotate' | 'revive'; source: 'ad' | 'token' | 'vip_free' | 'supporter' | 'web_free' };
  daily_streak_claimed: { day: number };
}

export type EventName = keyof EventMap;
type Sink = (name: string, params: Record<string, unknown>) => void | Promise<void>;

class AnalyticsImpl {
  private sinks: Sink[] = [];
  readonly buffer: { name: string; params: Record<string, unknown>; ts: number }[] = [];

  constructor() {
    if (import.meta.env.DEV) {
      this.registerSink((name, params) => console.info(`%c[analytics] ${name}`, 'color:#22d3ee', params));
    }
  }

  registerSink(sink: Sink): void {
    this.sinks.push(sink);
  }

  log<K extends EventName>(name: K, params: EventMap[K]): void {
    const p = params as unknown as Record<string, unknown>;
    this.buffer.push({ name, params: p, ts: Date.now() });
    if (this.buffer.length > 200) this.buffer.shift();
    for (const s of this.sinks) {
      try {
        void s(name, p);
      } catch {
        /* never let telemetry crash the game */
      }
    }
  }
}

export const Analytics = new AnalyticsImpl();
