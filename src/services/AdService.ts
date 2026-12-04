/**
 * AdMob wrapper (@capacitor-community/admob) with privacy compliance:
 *   1. Google UMP consent (GDPR / US state privacy) — before any ad request
 *   2. iOS App Tracking Transparency (iOS 14.5+)
 *   3. Adaptive anchored banner, smart interstitial, rewarded video
 *
 * In the browser (`npm run dev`) everything is simulated so the full flow can be
 * tested without a device. Simulation is never active in native builds.
 */
import {
  AdMob,
  AdmobConsentStatus,
  BannerAdPluginEvents,
  BannerAdPosition,
  BannerAdSize,
  InterstitialAdPluginEvents,
  RewardAdPluginEvents,
} from '@capacitor-community/admob';
import { AD_CONFIG, IS_NATIVE, PLATFORM, WEB_SIMULATE } from '../config';
import { Analytics, type AdPlacement } from './AnalyticsService';

export type RewardResult = 'rewarded' | 'skipped' | 'unavailable';

type SimRewarded = (title: string) => Promise<boolean>;

class AdServiceImpl {
  private initialized = false;
  canRequestAds = false;
  privacyOptionsRequired = false;

  rewardedReady = false;
  private rewardedLoading = false;
  private interstitialReady = false;
  private interstitialLoading = false;
  private lastInterstitialClosedAt = 0;
  private showingFullscreen = false;
  private currentPlacement: AdPlacement = 'gameplay';

  private bannerVisible = false;
  private bannerWanted = false;
  bannerHeight = 0;

  private readyListeners = new Set<(ready: boolean) => void>();
  private bannerListeners = new Set<(height: number) => void>();
  private simRewarded: SimRewarded | null = null;

  /** Web-only: UI provides the simulated rewarded-ad overlay. */
  setWebSimulator(fn: SimRewarded): void {
    this.simRewarded = fn;
  }

  onRewardedReadyChange(fn: (ready: boolean) => void): void {
    this.readyListeners.add(fn);
    fn(this.rewardedReady);
  }

  onBannerHeight(fn: (h: number) => void): void {
    this.bannerListeners.add(fn);
  }

  private setRewardedReady(v: boolean): void {
    this.rewardedReady = v;
    for (const fn of this.readyListeners) fn(v);
  }

  private setBannerHeight(h: number): void {
    this.bannerHeight = h;
    for (const fn of this.bannerListeners) fn(h);
  }

  // ------------------------------------------------------------------ init
  async init(isVip: boolean): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    if (!IS_NATIVE) {
      this.canRequestAds = WEB_SIMULATE;
      this.setRewardedReady(WEB_SIMULATE);
      return;
    }

    try {
      await AdMob.initialize({
        testingDevices: AD_CONFIG.testDevices,
        initializeForTesting: AD_CONFIG.testing,
      });
    } catch (e) {
      console.warn('[Ads] initialize failed', e);
    }

    await this.gatherConsent();
    await this.requestTrackingIfNeeded();
    this.registerListeners();

    if (this.canRequestAds) {
      void this.preloadRewarded();
      if (!isVip) void this.preloadInterstitial();
    }
  }

  /** Google UMP: obtains GDPR/US consent when required. Ads are only requested when canRequestAds is true. */
  private async gatherConsent(): Promise<void> {
    try {
      let info = await AdMob.requestConsentInfo({
        testDeviceIdentifiers: AD_CONFIG.testing ? AD_CONFIG.testDevices : undefined,
      });
      if (info.status === AdmobConsentStatus.REQUIRED && info.isConsentFormAvailable) {
        info = await AdMob.showConsentForm();
      }
      this.canRequestAds = info.canRequestAds;
      this.privacyOptionsRequired = String(info.privacyOptionsRequirementStatus) === 'REQUIRED';
    } catch (e) {
      // UMP failed (usually offline). Stay compliant: no ad requests until consent
      // info is available. retryConsentIfNeeded() runs again on app resume.
      console.warn('[Ads] consent flow failed', e);
      this.canRequestAds = false;
    }
  }

  /** Called on app resume: recovers from an offline first launch. */
  async retryConsentIfNeeded(isVip: boolean): Promise<void> {
    if (!IS_NATIVE || !this.initialized || this.canRequestAds) return;
    await this.gatherConsent();
    if (this.canRequestAds) {
      void this.preloadRewarded();
      if (!isVip) void this.preloadInterstitial();
      if (this.bannerWanted && !isVip) void this.showBanner();
    }
  }

  /** iOS ATT prompt — shown after UMP, only when not yet decided. */
  private async requestTrackingIfNeeded(): Promise<void> {
    if (PLATFORM !== 'ios') return;
    try {
      const { status } = await AdMob.trackingAuthorizationStatus();
      if (status === 'notDetermined') await AdMob.requestTrackingAuthorization();
    } catch (e) {
      console.warn('[Ads] ATT failed', e);
    }
  }

  /** "Manage Consent" button in Settings (required for GDPR users). */
  async showPrivacyOptions(): Promise<boolean> {
    if (!IS_NATIVE) return false;
    try {
      await AdMob.showPrivacyOptionsForm();
      const info = await AdMob.requestConsentInfo();
      this.canRequestAds = info.canRequestAds;
      return true;
    } catch (e) {
      console.warn('[Ads] privacy options failed', e);
      return false;
    }
  }

  private registerListeners(): void {
    void AdMob.addListener(BannerAdPluginEvents.SizeChanged, (size) => {
      this.setBannerHeight(this.bannerVisible ? size.height : 0);
    });
    void AdMob.addListener(BannerAdPluginEvents.AdImpression, () => {
      Analytics.log('ad_impression', { ad_type: 'banner', placement: 'gameplay' });
    });

    void AdMob.addListener(InterstitialAdPluginEvents.Loaded, () => {
      this.interstitialReady = true;
      this.interstitialLoading = false;
    });
    void AdMob.addListener(InterstitialAdPluginEvents.FailedToLoad, () => {
      this.interstitialReady = false;
      this.interstitialLoading = false;
      setTimeout(() => void this.preloadInterstitial(), 30_000);
    });
    void AdMob.addListener(InterstitialAdPluginEvents.AdImpression, () => {
      Analytics.log('ad_impression', { ad_type: 'interstitial', placement: 'game_over' });
    });

    void AdMob.addListener(RewardAdPluginEvents.Loaded, () => {
      this.rewardedLoading = false;
      this.setRewardedReady(true);
    });
    void AdMob.addListener(RewardAdPluginEvents.FailedToLoad, () => {
      this.rewardedLoading = false;
      this.setRewardedReady(false);
      setTimeout(() => void this.preloadRewarded(), 20_000);
    });
    void AdMob.addListener(RewardAdPluginEvents.AdImpression, () => {
      Analytics.log('ad_impression', { ad_type: 'rewarded', placement: this.currentPlacement });
    });
  }

  // --------------------------------------------------------------- banner
  async showBanner(): Promise<void> {
    this.bannerWanted = true;
    if (!IS_NATIVE || !this.canRequestAds || this.bannerVisible) return;
    try {
      await AdMob.showBanner({
        adId: AD_CONFIG.bannerId,
        adSize: BannerAdSize.ADAPTIVE_BANNER,
        position: BannerAdPosition.BOTTOM_CENTER,
        margin: 0,
        isTesting: AD_CONFIG.testing,
      });
      this.bannerVisible = true;
    } catch (e) {
      console.warn('[Ads] banner failed', e);
    }
  }

  /** Permanently removes the banner (VIP purchase). */
  async removeBanner(): Promise<void> {
    this.bannerWanted = false;
    if (!IS_NATIVE) return;
    try {
      await AdMob.hideBanner();
      await AdMob.removeBanner();
    } catch {
      /* banner may not exist */
    }
    this.bannerVisible = false;
    this.setBannerHeight(0);
  }

  /** Temporarily hides the banner while a full-screen ad shows. */
  private async pauseBanner(): Promise<void> {
    if (IS_NATIVE && this.bannerVisible) await AdMob.hideBanner().catch(() => undefined);
  }

  private async restoreBanner(): Promise<void> {
    if (IS_NATIVE && this.bannerVisible && this.bannerWanted) await AdMob.resumeBanner().catch(() => undefined);
  }

  // --------------------------------------------------------- interstitial
  private async preloadInterstitial(): Promise<void> {
    if (!IS_NATIVE || !this.canRequestAds || this.interstitialReady || this.interstitialLoading) return;
    this.interstitialLoading = true;
    try {
      await AdMob.prepareInterstitial({ adId: AD_CONFIG.interstitialId, isTesting: AD_CONFIG.testing });
      this.interstitialReady = true;
    } catch {
      this.interstitialReady = false;
    } finally {
      this.interstitialLoading = false;
    }
  }

  /** Pure rule check — exported for unit tests. */
  static shouldShowInterstitial(isVip: boolean, gamesPlayed: number, msSinceLast: number): boolean {
    return (
      !isVip &&
      gamesPlayed >= AD_CONFIG.interstitialMinGames &&
      gamesPlayed % AD_CONFIG.interstitialEveryNGames === 0 &&
      msSinceLast >= AD_CONFIG.interstitialCooldownMs
    );
  }

  /** Anti-churn interstitial gate. Never on the 1st game, every 2nd game over, ≥90s apart. */
  async maybeShowInterstitial(isVip: boolean, gamesPlayed: number): Promise<boolean> {
    const since = Date.now() - this.lastInterstitialClosedAt;
    if (!AdServiceImpl.shouldShowInterstitial(isVip, gamesPlayed, since)) return false;
    if (!IS_NATIVE || !this.canRequestAds || this.showingFullscreen) return false;
    if (!this.interstitialReady) {
      void this.preloadInterstitial();
      return false;
    }

    this.showingFullscreen = true;
    this.interstitialReady = false;
    await this.pauseBanner();
    try {
      const closed = this.waitFor(InterstitialAdPluginEvents.Dismissed, InterstitialAdPluginEvents.FailedToShow);
      await AdMob.showInterstitial();
      await closed;
      return true;
    } catch {
      return false;
    } finally {
      this.lastInterstitialClosedAt = Date.now();
      this.showingFullscreen = false;
      await this.restoreBanner();
      if (!isVip) void this.preloadInterstitial();
    }
  }

  // ------------------------------------------------------------- rewarded
  async preloadRewarded(): Promise<void> {
    if (!IS_NATIVE || !this.canRequestAds || this.rewardedReady || this.rewardedLoading) return;
    this.rewardedLoading = true;
    try {
      await AdMob.prepareRewardVideoAd({ adId: AD_CONFIG.rewardedId, isTesting: AD_CONFIG.testing });
      this.setRewardedReady(true);
    } catch {
      this.setRewardedReady(false);
    } finally {
      this.rewardedLoading = false;
    }
  }

  /**
   * Shows a rewarded video. If none is loaded yet, tries loading for up to `waitMs`
   * (button shows a spinner meanwhile). Resolves 'unavailable' when offline / no-fill.
   */
  async showRewarded(placement: AdPlacement, simTitle: string, waitMs = 6000): Promise<RewardResult> {
    this.currentPlacement = placement;

    if (!IS_NATIVE) {
      if (!WEB_SIMULATE || !this.simRewarded) return 'unavailable';
      const ok = await this.simRewarded(simTitle);
      if (ok) {
        Analytics.log('ad_impression', { ad_type: 'rewarded', placement });
        Analytics.log('ad_reward_earned', { placement });
      }
      return ok ? 'rewarded' : 'skipped';
    }

    if (!this.canRequestAds || this.showingFullscreen) return 'unavailable';
    if (!this.rewardedReady) {
      void this.preloadRewarded();
      const ok = await this.waitUntil(() => this.rewardedReady, waitMs);
      if (!ok) {
        Analytics.log('ad_unavailable', { ad_type: 'rewarded', placement });
        return 'unavailable';
      }
    }

    this.showingFullscreen = true;
    this.setRewardedReady(false);
    await this.pauseBanner();
    let rewarded = false;
    const rewardSub = await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
      rewarded = true;
    });
    try {
      const closed = this.waitFor(RewardAdPluginEvents.Dismissed, RewardAdPluginEvents.FailedToShow);
      const item = await AdMob.showRewardVideoAd();
      if (item && item.amount > 0) rewarded = true;
      await closed;
    } catch {
      /* treated as not rewarded */
    } finally {
      await rewardSub.remove();
      this.showingFullscreen = false;
      await this.restoreBanner();
      void this.preloadRewarded();
    }
    if (rewarded) Analytics.log('ad_reward_earned', { placement });
    return rewarded ? 'rewarded' : 'skipped';
  }

  // ------------------------------------------------------------- helpers
  private waitFor(...events: string[]): Promise<void> {
    return new Promise((resolve) => {
      const handles: { remove: () => Promise<void> }[] = [];
      let done = false;
      const finish = () => {
        if (done) return;
        done = true;
        handles.forEach((h) => void h.remove());
        resolve();
      };
      for (const ev of events) {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        void (AdMob.addListener as any)(ev, finish).then((h: { remove: () => Promise<void> }) => {
          if (done) void h.remove();
          else handles.push(h);
        });
      }
      setTimeout(finish, 120_000); // safety net
    });
  }

  private waitUntil(pred: () => boolean, timeoutMs: number): Promise<boolean> {
    return new Promise((resolve) => {
      const start = Date.now();
      const tick = () => {
        if (pred()) return resolve(true);
        if (Date.now() - start >= timeoutMs) return resolve(false);
        setTimeout(tick, 150);
      };
      tick();
    });
  }
}

export const AdService = new AdServiceImpl();
export { AdServiceImpl };
