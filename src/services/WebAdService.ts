/**
 * Web ads via Google AdSense H5 Games Ads (Ad Placement API).
 *
 * Only used on the public web build. Off until VITE_ADSENSE_CLIENT is set
 * (e.g. ca-pub-1234567890123456) and the AdSense account is approved for
 * H5 Games Ads. While VITE_ADSENSE_TEST=true, Google serves test ads.
 *
 * The API decides when an ad can show ("inversion of control"): a rewarded
 * placement only calls beforeReward() when an ad is ready, so callers must
 * handle 'unavailable' gracefully.
 */
import type { AdPlacement } from './AnalyticsService';
import { Analytics } from './AnalyticsService';

type PlacementInfo = { breakType?: string; breakName?: string; breakFormat?: string; breakStatus?: string };
type AdBreakConfig = {
  type: 'reward' | 'start' | 'pause' | 'next' | 'browse';
  name: string;
  beforeAd?: () => void;
  afterAd?: () => void;
  beforeReward?: (showAdFn: () => void) => void;
  adDismissed?: () => void;
  adViewed?: () => void;
  adBreakDone?: (info: PlacementInfo) => void;
};
type AdConfigOptions = { preloadAdBreaks?: 'on' | 'auto'; sound?: 'on' | 'off'; onReady?: () => void };

declare global {
  interface Window {
    adsbygoogle?: unknown[];
    adBreak?: (o: AdBreakConfig) => void;
    adConfig?: (o: AdConfigOptions) => void;
  }
}

export type WebRewardResult = 'rewarded' | 'skipped' | 'unavailable';

const CLIENT = (import.meta.env.VITE_ADSENSE_CLIENT ?? '').trim();
const TEST = import.meta.env.VITE_ADSENSE_TEST === 'true';
const VALID_CLIENT = /^ca-pub-\d{10,20}$/;

interface Hooks {
  pause(): void;
  resume(): void;
}

class WebAdServiceImpl {
  private ready = false;
  private loading = false;
  private hooks: Hooks = { pause: () => undefined, resume: () => undefined };

  /** True when an AdSense client ID is configured for this build. */
  get enabled(): boolean {
    return VALID_CLIENT.test(CLIENT);
  }

  /** Pause/resume the game and audio while an ad is on screen. */
  setHooks(h: Hooks): void {
    this.hooks = h;
  }

  init(): void {
    if (!this.enabled || this.loading) return;
    this.loading = true;

    window.adsbygoogle = window.adsbygoogle || [];
    const push = (o: object) => (window.adsbygoogle as unknown[]).push(o);
    window.adBreak = push as unknown as Window['adBreak'];
    window.adConfig = push as unknown as Window['adConfig'];

    const s = document.createElement('script');
    s.async = true;
    s.crossOrigin = 'anonymous';
    s.src = `https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${encodeURIComponent(CLIENT)}`;
    s.dataset.adFrequencyHint = '45s';
    if (TEST) s.dataset.adbreakTest = 'on';
    s.onerror = () => {
      // Ad blocker or offline: the game keeps working with free fallbacks.
      this.ready = false;
    };
    document.head.appendChild(s);

    window.adConfig?.({
      preloadAdBreaks: 'on',
      sound: 'on',
      onReady: () => {
        this.ready = true;
      },
    });
  }

  /** Shows a rewarded ad if one is ready. Resolves within `timeoutMs` when none is available. */
  rewarded(placement: AdPlacement, timeoutMs = 2500): Promise<WebRewardResult> {
    if (!this.enabled || !this.ready || !window.adBreak) return Promise.resolve('unavailable');
    return new Promise((resolve) => {
      let settled = false;
      let offered = false;
      let viewed = false;
      const finish = (r: WebRewardResult) => {
        if (settled) return;
        settled = true;
        resolve(r);
      };
      const timer = setTimeout(() => {
        if (!offered) finish('unavailable');
      }, timeoutMs);

      window.adBreak!({
        type: 'reward',
        name: `reward_${placement}`,
        beforeAd: () => this.hooks.pause(),
        afterAd: () => this.hooks.resume(),
        // Our own button is the reward prompt, so show the ad right away.
        beforeReward: (showAdFn) => {
          offered = true;
          clearTimeout(timer);
          showAdFn();
        },
        adViewed: () => {
          viewed = true;
        },
        adDismissed: () => {
          viewed = false;
        },
        adBreakDone: (info) => {
          clearTimeout(timer);
          if (viewed) {
            Analytics.log('ad_impression', { ad_type: 'rewarded', placement });
            Analytics.log('ad_reward_earned', { placement });
            finish('rewarded');
          } else if (offered && info.breakStatus === 'dismissed') {
            finish('skipped');
          } else {
            finish('unavailable');
          }
        },
      });
    });
  }

  /** Interstitial between games. Google decides whether one actually shows. */
  interstitial(name = 'game_over'): Promise<boolean> {
    if (!this.enabled || !this.ready || !window.adBreak) return Promise.resolve(false);
    return new Promise((resolve) => {
      let shown = false;
      const timer = setTimeout(() => resolve(shown), 30_000);
      window.adBreak!({
        type: 'next',
        name,
        beforeAd: () => {
          shown = true;
          this.hooks.pause();
        },
        afterAd: () => this.hooks.resume(),
        adBreakDone: (info) => {
          clearTimeout(timer);
          if (info.breakStatus === 'viewed' || shown) Analytics.log('ad_impression', { ad_type: 'interstitial', placement: 'game_over' });
          resolve(shown);
        },
      });
    });
  }
}

export const WebAdService = new WebAdServiceImpl();
