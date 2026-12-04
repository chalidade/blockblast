/**
 * App bootstrap & orchestration: wires the game engine to monetization,
 * retention systems, haptics, analytics and the native app lifecycle.
 */
import './style.css';
import { App } from '@capacitor/app';
import { SplashScreen } from '@capacitor/splash-screen';
import { StatusBar, Style } from '@capacitor/status-bar';

import { AD_CONFIG, IS_NATIVE, IS_WEB_PUBLIC, PLATFORM, PRIVACY_POLICY_URL, PRODUCTS, STORE_LINKS, WEB_SIMULATE, type ProductId } from './config';
import { Engine, type RunStats } from './game/Engine';
import { sfx } from './game/AudioSynth';
import { GOLD_UNLOCK_SCORE, THEMES, THEME_AD_COST, type ThemeId } from './game/Themes';
import { AdService, AdServiceImpl } from './services/AdService';
import { WebAdService } from './services/WebAdService';
import { WebLicense, WEB_SHOP, licenseErrorText } from './services/WebLicense';
import { Analytics } from './services/AnalyticsService';
import { HapticService } from './services/HapticService';
import { NotificationService } from './services/NotificationService';
import { PurchaseService, type Ownership } from './services/PurchaseService';
import { PlayerStore, localDateKey } from './store/PlayerStore';
import { advanceStreak, computeGoalProgress, day7Theme, STREAK_REWARDS } from './store/Progression';
import { $, OverlayManager, type ShopItemView, type ThemeView } from './ui/OverlayManager';

const APP_VERSION = 'v1.0.0';

// ---------------------------------------------------------------- state
let engine: Engine;
const ui = new OverlayManager();

/** Per-run state that is not part of the board. */
const run = {
  bestAtStart: 0,
  freeBombs: 0,
  finalized: true,
  gameNumber: 0,
  /** Web build only: one free bomb and one free rotate per run (no ad SDK on the web). */
  webFree: { bomb: 1, rotate: 1 },
};
let busy = false; // an ad / purchase flow is running

// ================================================================= BOOT
async function boot(): Promise<void> {
  await PlayerStore.load();
  const s = PlayerStore.state;

  sfx.setMuted(s.muted);
  HapticService.enabled = s.hapticsEnabled;
  if (WEB_SIMULATE) $('ad-placeholder').classList.remove('hidden');
  applyAdReserve();

  engine = new Engine($<HTMLCanvasElement>('game-canvas'), $('canvas-container'), {
    onPickup: () => HapticService.pickup(),
    onSnap: () => HapticService.snap(),
    onPlace: () => HapticService.place(),
    onInvalidDrop: () => undefined,
    onLinesCleared: (lines, combo) => HapticService.lineClear(lines, combo),
    onBlast: () => HapticService.blast(),
    onScore: (score) => onScore(score),
    onCombo: (combo, pips) => renderCombo(combo, pips),
    onBombMode: (active) => renderBombMode(active),
    onGameOver: (stats) => onBoardFull(stats),
  });
  applyTheme(s.activeTheme, false);
  ui.onVisibilityChange((open) => (engine.inputLocked = open || busy));

  bindUI();
  if (IS_WEB_PUBLIC) {
    $('btn-shop-restore').style.display = 'none';
    if (!WebLicense.enabled) $('shop-web-note').classList.remove('hidden');
  }
  PlayerStore.subscribe(() => renderHUD());
  renderHUD();

  startRun();
  engine.start();

  await setupNativeChrome();
  checkDailyStreak();

  Analytics.log('session_start', {
    games_played: s.gamesPlayedCount,
    is_vip: s.isVipNoAds,
    streak_day: PlayerStore.state.dailyStreak,
  });

  // Monetization & services boot in the background — gameplay is never blocked.
  PurchaseService.onOwnership(applyOwnership);
  PurchaseService.onConsumable((id) => {
    if (id === PRODUCTS.powerups10) {
      PlayerStore.addTokens(10);
      celebrate('+10 POWER-UP TOKENS!');
    }
  });
  AdService.setWebSimulator((title) => ui.simulateRewarded(title));
  if (IS_WEB_PUBLIC) {
    WebAdService.setHooks({
      pause: () => {
        engine.pause();
        sfx.suspend();
      },
      resume: () => {
        sfx.resume();
        engine.resume();
      },
    });
    WebAdService.init();
    if (WebLicense.enabled) void initWebLicense();
  }
  AdService.onBannerHeight(() => applyAdReserve());

  void PurchaseService.init();
  void NotificationService.init().then(() => NotificationService.cancelComeback());
  await AdService.init(PlayerStore.state.isVipNoAds);
  if (!PlayerStore.state.isVipNoAds) void AdService.showBanner();
}

async function setupNativeChrome(): Promise<void> {
  if (!IS_NATIVE) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    if (PLATFORM === 'android') await StatusBar.setOverlaysWebView({ overlay: true });
  } catch {
    /* optional */
  }
  // Hide splash after the first frame has painted.
  requestAnimationFrame(() => setTimeout(() => void SplashScreen.hide({ fadeOutDuration: 250 }), 60));

  App.addListener('appStateChange', ({ isActive }) => (isActive ? onForeground() : onBackground()));
  App.addListener('backButton', () => {
    if (ui.handleBack()) return;
    if (engine.state === 'bomb') return engine.cancelBomb();
    void App.minimizeApp();
  });
}

function onBackground(): void {
  engine.pause();
  sfx.suspend();
  if (engine.state === 'gameover') finalizeRun(engine.getRunStats());
  void PlayerStore.flush();
  void NotificationService.scheduleComeback(PlayerStore.state.highScore);
}

function onForeground(): void {
  sfx.resume();
  engine.resume();
  void NotificationService.cancelComeback();
  void AdService.retryConsentIfNeeded(PlayerStore.state.isVipNoAds);
  checkDailyStreak();
}

// ========================================================== RUN FLOW
function startRun(): void {
  const s = PlayerStore.state;
  run.bestAtStart = s.highScore;
  run.freeBombs = s.isVipNoAds ? 1 : 0;
  run.finalized = false;
  run.gameNumber = s.gamesPlayedCount + 1;
  run.webFree = { bomb: 1, rotate: 1 };
  engine.startNewGame();
  ui.close('modal-gameover');
  renderBoosters();
  Analytics.log('game_start', { game_number: run.gameNumber, theme: s.activeTheme });
}

function onScore(score: number): void {
  $('hud-score').textContent = score.toLocaleString();
  if (PlayerStore.submitScore(score)) {
    $('hud-best').textContent = score.toLocaleString();
  }
  maybeUnlockGold();
}

function onBoardFull(stats: RunStats): void {
  HapticService.error();
  setTimeout(() => {
    if (engine.state !== 'gameover') return;
    const best = PlayerStore.state.highScore;
    ui.showGameOver({
      score: stats.score,
      best,
      maxCombo: stats.maxCombo,
      canRevive: !engine.reviveUsed,
      reviveLabel: IS_WEB_PUBLIC && !WebAdService.enabled ? 'FREE' : 'AD',
      goal: computeGoalProgress(stats.score, run.bestAtStart),
    });
  }, 520);
}

/** Records the finished run exactly once (Play Again or app backgrounded on the game-over screen). */
function finalizeRun(stats: RunStats): void {
  if (run.finalized) return;
  run.finalized = true;
  PlayerStore.update((s) => ({ gamesPlayedCount: s.gamesPlayedCount + 1 }));
  Analytics.log('game_over', {
    score: stats.score,
    max_combo: stats.maxCombo,
    duration_sec: stats.durationSec,
    lines: stats.linesCleared,
    revived: stats.reviveUsed,
    new_best: stats.score > run.bestAtStart,
  });
}

async function playAgain(): Promise<void> {
  if (busy) return;
  sfx.init();
  sfx.click();
  finalizeRun(engine.getRunStats());
  const s = PlayerStore.state;

  busy = true;
  try {
    if (IS_WEB_PUBLIC) {
      if (WebAdService.enabled && AdServiceImpl.shouldShowInterstitial(s.isVipNoAds, s.gamesPlayedCount, Infinity)) {
        await WebAdService.interstitial('game_over');
      }
    } else {
      await AdService.maybeShowInterstitial(s.isVipNoAds, s.gamesPlayedCount);
    }
  } finally {
    busy = false;
  }

  // Ask for notification permission once, after the 2nd finished game (higher opt-in than on launch).
  if (!s.notificationsAsked && s.gamesPlayedCount >= 2 && IS_NATIVE) {
    PlayerStore.update({ notificationsAsked: true });
    void NotificationService.requestPermission();
  }
  startRun();
}

// ============================================================ BOOSTERS
type BoosterKind = 'bomb' | 'rotate';

async function useBooster(kind: BoosterKind, btn: HTMLButtonElement): Promise<void> {
  sfx.init();
  if (busy) return;
  if (kind === 'bomb' && engine.state === 'bomb') return engine.cancelBomb();
  if (!engine.canUseBoosters()) return;

  const action = () => (kind === 'bomb' ? engine.armBomb() : engine.rotateDock());

  if (kind === 'bomb' && run.freeBombs > 0) {
    run.freeBombs--;
    Analytics.log('booster_used', { booster: kind, source: 'vip_free' });
    action();
    renderBoosters();
    return;
  }
  if (IS_WEB_PUBLIC && PlayerStore.state.isVipNoAds) {
    Analytics.log('booster_used', { booster: kind, source: 'supporter' });
    action();
    renderBoosters();
    return;
  }
  if (IS_WEB_PUBLIC && !WebAdService.enabled && run.webFree[kind] > 0) {
    webFreeUse(kind);
    action();
    return;
  }
  if (PlayerStore.spendToken()) {
    Analytics.log('booster_used', { booster: kind, source: 'token' });
    action();
    renderBoosters();
    return;
  }

  const result = await runRewarded(btn, kind, kind === 'bomb' ? 'ARMING 3×3 PLASMA BOMB...' : 'ROTATING DOCK PIECES...');
  if (result === 'rewarded' && engine.canUseBoosters()) {
    Analytics.log('booster_used', { booster: kind, source: 'ad' });
    sfx.reward();
    action();
  }
}

async function revive(): Promise<void> {
  if (busy || engine.reviveUsed || engine.state !== 'gameover') return;
  sfx.init();
  const result = await runRewarded($<HTMLButtonElement>('btn-ad-revive'), 'revive', 'CLEARING CENTER 4×4...');
  if (result === 'rewarded') {
    ui.close('modal-gameover');
    Analytics.log('booster_used', { booster: 'revive', source: 'ad' });
    engine.revive();
  }
}

/** Shared rewarded-ad runner with spinner, input lock and graceful offline / no-fill fallback. */
async function runRewarded(btn: HTMLButtonElement, placement: 'bomb' | 'rotate' | 'revive' | 'theme_unlock', title: string) {
  if (IS_WEB_PUBLIC) return PlayerStore.state.isVipNoAds ? 'rewarded' : webRewarded(btn, placement);
  busy = true;
  engine.inputLocked = true;
  ui.setLoading(btn, true);
  try {
    const result = await AdService.showRewarded(placement, title);
    if (result === 'unavailable') {
      HapticService.error();
      ui.toast(
        'No video available right now. Check your connection.',
        placement === 'revive' || placement === 'theme_unlock' ? undefined : { label: 'GET TOKENS', onClick: openShop },
      );
    } else if (result === 'skipped') {
      ui.toast('Watch the full video to get the reward.');
    }
    return result;
  } finally {
    ui.setLoading(btn, false);
    busy = false;
    engine.inputLocked = ui.anyOpen;
    renderBoosters();
  }
}

/** Web build: AdSense rewarded ad when available, otherwise the limited free use. */
async function webRewarded(btn: HTMLButtonElement, placement: 'bomb' | 'rotate' | 'revive' | 'theme_unlock') {
  if (!WebAdService.enabled) return webFreeUse(placement);
  busy = true;
  engine.inputLocked = true;
  ui.setLoading(btn, true);
  try {
    const r = await WebAdService.rewarded(placement);
    if (r === 'rewarded') return 'rewarded';
    if (r === 'skipped') {
      ui.toast('Watch the full video to get the reward.');
      return 'skipped';
    }
    return webFreeUse(placement);
  } finally {
    ui.setLoading(btn, false);
    busy = false;
    engine.inputLocked = ui.anyOpen;
    renderBoosters();
  }
}

/** Web build: replaces rewarded videos with a limited free use per run. */
function webFreeUse(placement: 'bomb' | 'rotate' | 'revive' | 'theme_unlock'): 'rewarded' | 'unavailable' {
  if (placement === 'bomb' || placement === 'rotate') {
    if (run.webFree[placement] <= 0) {
      HapticService.error();
      ui.toast('Free boost used for this run. Claim daily tokens or get the app for more!', appCta());
      return 'unavailable';
    }
    run.webFree[placement]--;
    renderBoosters();
  }
  return 'rewarded';
}

function appCta(): { label: string; onClick: () => void } | undefined {
  const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent);
  const url = (isIOS ? STORE_LINKS.ios : STORE_LINKS.android) || STORE_LINKS.android || STORE_LINKS.ios;
  return url ? { label: 'GET APP', onClick: () => window.open(url, '_blank') } : undefined;
}

// ======================================================= MONETIZATION
function applyOwnership(o: Ownership, source: 'launch' | 'purchase' | 'restore' | 'update'): void {
  const s = PlayerStore.state;
  if (o.removeAds && !s.isVipNoAds) {
    PlayerStore.update({ isVipNoAds: true });
    PlayerStore.unlockTheme('gold');
    void AdService.removeBanner();
    if (engine.state !== 'gameover') run.freeBombs = Math.max(run.freeBombs, 1);
    if (source !== 'launch') celebrate('VIP NO-ADS ACTIVATED!');
  } else if (!o.removeAds && s.isVipNoAds && IS_NATIVE && (source === 'launch' || source === 'restore')) {
    // Refunded / revoked on the store side.
    PlayerStore.update({ isVipNoAds: false });
    void AdService.showBanner();
  }

  if (o.starterPack) {
    const firstTime = !s.starterPackOwned;
    PlayerStore.update({ starterPackOwned: true, unlockedThemes: ['cyber', 'wood', 'candy', 'gold'] });
    if (firstTime && source === 'purchase') {
      PlayerStore.addTokens(10);
      celebrate('ALL THEMES + 10 TOKENS!');
    }
  }
  applyAdReserve();
  renderBoosters();
  if (ui.isOpen('modal-shop')) renderShop();
  if (ui.isOpen('modal-themes')) renderThemes();
}

async function buy(id: ProductId, btn: HTMLButtonElement): Promise<void> {
  if (busy) return;
  if (IS_WEB_PUBLIC) {
    ui.toast('Purchases are available in the Android & iOS app.', appCta());
    return;
  }
  busy = true;
  btn.disabled = true;
  const prev = btn.innerHTML;
  btn.innerHTML = '<span class="spinner"></span>';
  try {
    const r = await PurchaseService.purchase(id);
    if (r === 'success') HapticService.success();
    else if (r === 'error') ui.toast('Purchase failed. Please try again.');
    else if (r === 'unavailable') ui.toast('Store not available right now.');
  } finally {
    busy = false;
    btn.innerHTML = prev;
    btn.disabled = false;
    renderShop();
  }
}

async function restorePurchases(): Promise<void> {
  if (busy) return;
  busy = true;
  ui.toast('Restoring purchases…');
  try {
    const { ok, restored } = await PurchaseService.restore();
    if (!ok) ui.toast('Could not reach the store. Try again later.');
    else ui.toast(restored > 0 ? `Restored ${restored} purchase${restored > 1 ? 's' : ''} ✓` : 'No previous purchases found.');
  } finally {
    busy = false;
  }
}

// ------------------------------------------------- web Supporter Pack
function activateWebLicense(token: string, code: string, source: 'launch' | 'purchase'): void {
  const first = !PlayerStore.state.isVipNoAds;
  PlayerStore.update({ webLicenseToken: token, webLicenseCode: code });
  applyOwnership({ removeAds: true, starterPack: false }, source === 'launch' ? 'launch' : 'update');
  if (first && source === 'purchase') {
    PlayerStore.addTokens(10);
    HapticService.success();
    celebrate('SUPPORTER PACK ACTIVATED!');
    Analytics.log('iap_success', { product: 'web_supporter' });
  }
  if (ui.isOpen('modal-shop')) renderShop();
}

async function initWebLicense(): Promise<void> {
  const s = PlayerStore.state;
  if (s.webLicenseToken) {
    if (await WebLicense.verify(s.webLicenseToken)) activateWebLicense(s.webLicenseToken, s.webLicenseCode, 'launch');
    else PlayerStore.update({ webLicenseToken: '', webLicenseCode: '', isVipNoAds: false });
  } else if (s.isVipNoAds) {
    PlayerStore.update({ isVipNoAds: false });
  }
  const ref = WebLicense.pendingReference();
  if (!ref) return;
  if (PlayerStore.state.isVipNoAds && PlayerStore.state.webLicenseCode) {
    WebLicense.forgetReference();
    return;
  }
  ui.toast('Checking your payment…');
  const r = await WebLicense.waitForPayment(ref);
  if (r.status === 'paid') {
    WebLicense.forgetReference();
    activateWebLicense(r.token, r.code, 'purchase');
    openShop();
  } else if (r.status === 'closed') {
    WebLicense.forgetReference();
    ui.toast('Payment was not completed.');
  } else {
    ui.toast('Payment not confirmed yet. It unlocks automatically once it arrives.');
  }
}

async function startQris(btn: HTMLButtonElement): Promise<void> {
  if (busy) return;
  busy = true;
  ui.setLoading(btn, true);
  Analytics.log('iap_attempt', { product: 'web_supporter', method: 'borderpay' });
  try {
    const ok = await WebLicense.startQris();
    if (!ok) ui.toast('Payment is not available right now. Try again later.');
  } finally {
    busy = false;
    ui.setLoading(btn, false);
  }
}

async function redeemLicense(key: string, btn: HTMLButtonElement, err: HTMLElement): Promise<void> {
  if (busy) return;
  busy = true;
  ui.setLoading(btn, true);
  err.classList.add('hidden');
  try {
    const r = await WebLicense.redeem(key);
    if (r.ok) activateWebLicense(r.token, r.code ?? '', 'purchase');
    else {
      err.textContent = licenseErrorText(r.error);
      err.classList.remove('hidden');
      HapticService.error();
    }
  } finally {
    busy = false;
    if (btn.isConnected) ui.setLoading(btn, false);
  }
}

function openShop(): void {
  sfx.init();
  sfx.click();
  renderShop();
  ui.open('modal-shop');
}

function shopPrice(id: ProductId): string {
  return PurchaseService.priceLabel(id);
}

function renderShop(): void {
  const s = PlayerStore.state;
  if (WebLicense.enabled) {
    ui.renderWebShop(
      { owned: s.isVipNoAds, code: s.webLicenseCode, priceUsd: WEB_SHOP.priceUsd, priceIdr: WEB_SHOP.priceIdr, hasCard: WebLicense.hasCard, tokens: s.powerupTokens },
      {
        onCard: () => {
          Analytics.log('iap_attempt', { product: 'web_supporter', method: 'gumroad' });
          WebLicense.openCardCheckout();
          ui.toast('After paying, paste the license key from your email here.');
        },
        onQris: (btn) => void startQris(btn),
        onRedeem: (key, btn, err) => void redeemLicense(key, btn, err),
      },
    );
    return;
  }
  const items: ShopItemView[] = [
    {
      id: PRODUCTS.removeAds,
      icon: 'crown',
      title: 'Remove Ads',
      desc: s.isVipNoAds ? 'Ads are off on this device' : 'One payment, yours forever',
      perks: ['No banner or full-screen ads', 'A free 3×3 bomb every run', 'Unlocks the Obsidian Gold theme'],
      price: shopPrice(PRODUCTS.removeAds),
      owned: s.isVipNoAds,
      featured: true,
    },
    {
      id: PRODUCTS.starterPack,
      icon: 'gift',
      title: 'Starter Pack',
      desc: 'All 4 themes + 10 tokens',
      note: 'One-time offer',
      price: shopPrice(PRODUCTS.starterPack),
      owned: s.starterPackOwned,
      hidden: s.starterPackOwned,
    },
    {
      id: PRODUCTS.powerups10,
      icon: 'coins',
      title: '10 Tokens',
      desc: 'Use a bomb or rotate without a video',
      price: shopPrice(PRODUCTS.powerups10),
      owned: false,
    },
  ];
  ui.renderShop(items, s.powerupTokens, (id, btn) => void buy(id as ProductId, btn));
}

// ============================================================== THEMES
function applyTheme(id: ThemeId, log = true): void {
  engine.setTheme(id);
  document.documentElement.style.setProperty('--theme-bg', THEMES[id].background);
  if (log) Analytics.log('theme_changed', { theme: id });
}

function maybeUnlockGold(): void {
  if (PlayerStore.state.highScore >= GOLD_UNLOCK_SCORE && PlayerStore.unlockTheme('gold')) {
    Analytics.log('theme_unlocked', { theme: 'gold', source: 'score' });
    engine.floatText('OBSIDIAN GOLD UNLOCKED!', '#f5d67a', 17);
  }
}

function openThemes(): void {
  sfx.init();
  sfx.click();
  renderThemes();
  ui.open('modal-themes');
}

function renderThemes(): void {
  const s = PlayerStore.state;
  const views: ThemeView[] = (['cyber', 'wood', 'candy', 'gold'] as ThemeId[]).map((id) => ({
    id,
    unlocked: s.unlockedThemes.includes(id),
    active: s.activeTheme === id,
    adProgress: s.themeAdProgress[id] ?? 0,
    goldEligible: s.isVipNoAds || s.highScore >= GOLD_UNLOCK_SCORE,
    freeUnlock: IS_WEB_PUBLIC,
  }));
  ui.renderThemes(views, (id, btn) => void selectTheme(id, btn));
}

async function selectTheme(id: ThemeId, btn: HTMLButtonElement): Promise<void> {
  const s = PlayerStore.state;
  if (s.unlockedThemes.includes(id)) {
    if (s.activeTheme !== id) {
      PlayerStore.update({ activeTheme: id });
      applyTheme(id);
      HapticService.tap();
      sfx.click();
    }
    renderThemes();
    return;
  }
  if (id === 'gold') {
    if (s.isVipNoAds || s.highScore >= GOLD_UNLOCK_SCORE) {
      PlayerStore.unlockTheme('gold');
      renderThemes();
    } else {
      ui.toast(`Score ${GOLD_UNLOCK_SCORE.toLocaleString()} or go VIP to unlock.`, { label: 'SHOP', onClick: () => { ui.close('modal-themes'); openShop(); } });
    }
    return;
  }
  if (IS_WEB_PUBLIC) {
    PlayerStore.unlockTheme(id);
    PlayerStore.update({ activeTheme: id });
    applyTheme(id);
    Analytics.log('theme_unlocked', { theme: id, source: 'web_free' });
    celebrate(`${THEMES[id].name.toUpperCase()} UNLOCKED!`);
    return renderThemes();
  }
  // Watch 3 rewarded ads to unlock a premium theme.
  const result = await runRewarded(btn, 'theme_unlock', `UNLOCKING ${THEMES[id].name.toUpperCase()}...`);
  if (result !== 'rewarded') return renderThemes();
  const progress = (PlayerStore.state.themeAdProgress[id] ?? 0) + 1;
  PlayerStore.update((st) => ({ themeAdProgress: { ...st.themeAdProgress, [id]: progress } }));
  if (progress >= THEME_AD_COST) {
    PlayerStore.unlockTheme(id);
    PlayerStore.update({ activeTheme: id });
    applyTheme(id);
    Analytics.log('theme_unlocked', { theme: id, source: 'rewarded_ads' });
    celebrate(`${THEMES[id].name.toUpperCase()} UNLOCKED!`);
  } else {
    ui.toast(`${progress}/${THEME_AD_COST} — ${THEME_AD_COST - progress} more to unlock ${THEMES[id].name}!`);
  }
  renderThemes();
}

// ======================================================== DAILY STREAK
function checkDailyStreak(): void {
  const s = PlayerStore.state;
  const today = localDateKey();
  const up = advanceStreak(s.lastLoginDate, s.dailyStreak, today);
  if (up.isNewDay) PlayerStore.update({ lastLoginDate: today, dailyStreak: up.streak });
  const claimed = PlayerStore.state.lastStreakClaimDate === today;
  if (up.isNewDay && !claimed) {
    showStreak();
  }
}

function streakText(day: number, claimed: boolean): string {
  const r = STREAK_REWARDS[day];
  if (claimed) return 'Reward claimed! Come back tomorrow to keep your streak alive.';
  if (r.kind === 'tokens') return `Today's reward: ${r.amount} free token${r.amount > 1 ? 's' : ''}`;
  if (r.kind === 'theme') {
    const t = day7Theme(PlayerStore.state.unlockedThemes);
    return t ? `Day 7 bonus: the ${THEMES[t].name} theme, free` : 'Day 7 bonus: 5 free tokens';
  }
  const next = STREAK_REWARDS[day + 1];
  return next && next.kind !== 'none' ? 'Keep going — tomorrow has a reward waiting!' : 'Nice streak! Keep playing daily.';
}

function showStreak(): void {
  const s = PlayerStore.state;
  const today = localDateKey();
  const day = Math.max(1, s.dailyStreak);
  const claimed = s.lastStreakClaimDate === today;
  ui.renderStreak(day, claimed, STREAK_REWARDS[day], streakText(day, claimed));
  ui.open('modal-streak');
}

function claimStreak(): void {
  const s = PlayerStore.state;
  const today = localDateKey();
  const day = Math.max(1, s.dailyStreak);
  if (s.lastStreakClaimDate !== today) {
    const r = STREAK_REWARDS[day];
    if (r.kind === 'tokens') {
      PlayerStore.addTokens(r.amount);
      celebrate(`+${r.amount} TOKEN${r.amount > 1 ? 'S' : ''}!`);
    } else if (r.kind === 'theme') {
      const t = day7Theme(s.unlockedThemes);
      if (t) {
        PlayerStore.unlockTheme(t);
        Analytics.log('theme_unlocked', { theme: t, source: 'daily_streak' });
        celebrate(`${THEMES[t].name.toUpperCase()} UNLOCKED!`);
      } else {
        PlayerStore.addTokens(5);
        celebrate('+5 TOKENS!');
      }
    }
    PlayerStore.update({ lastStreakClaimDate: today });
    Analytics.log('daily_streak_claimed', { day });
  }
  ui.close('modal-streak');
}

// ================================================================= HUD
function renderHUD(): void {
  const s = PlayerStore.state;
  $('hud-best').textContent = Math.max(s.highScore, engine?.score ?? 0).toLocaleString();
  $('hud-tokens').textContent = String(s.powerupTokens);
  $('set-shop-val').textContent = s.isVipNoAds ? 'Ad-free' : 'Remove ads';
  $('go-shop-sub').textContent = s.isVipNoAds ? 'Tokens & packs' : 'Remove ads';
  renderBoosters();
}

function renderBoosters(): void {
  if (!engine) return;
  const tokens = PlayerStore.state.powerupTokens;
  const tag = (base: 'bomb' | 'rotate'): [string, boolean] => {
    if (base === 'bomb' && run.freeBombs > 0) return ['FREE', false];
    if (IS_WEB_PUBLIC && PlayerStore.state.isVipNoAds) return ['FREE', false];
    if (IS_WEB_PUBLIC && !WebAdService.enabled && run.webFree[base] > 0) return ['FREE', false];
    if (tokens > 0) return ['1', true];
    return [IS_WEB_PUBLIC && !WebAdService.enabled ? '0' : 'AD', false];
  };
  const setTag = (id: string, [text, isToken]: [string, boolean]) => {
    const el = $(id);
    el.classList.toggle('is-token', isToken);
    if (el.dataset.prev !== undefined) el.dataset.prev = text;
    else el.textContent = text;
  };
  setTag('tag-bomb', tag('bomb'));
  setTag('tag-rotate', tag('rotate'));
}

function renderCombo(combo: number, pips: number): void {
  $('hud-combo').textContent = combo > 1 ? `COMBO ×${combo}` : '';
  $('combo-bar').style.width = combo > 1 ? `${Math.round((pips / 3) * 100)}%` : '0%';
}

function renderBombMode(active: boolean): void {
  $('bomb-banner').classList.toggle('hidden', !active);
  $('btn-booster-bomb').classList.toggle('is-active', active);
}

/** Reserve 60px (or the real adaptive height if taller) under the booster bar unless VIP. */
function applyAdReserve(): void {
  const vip = PlayerStore.state.isVipNoAds;
  const h = vip || IS_WEB_PUBLIC ? 0 : Math.max(AD_CONFIG.bannerReservePx, AdService.bannerHeight || 0);
  document.documentElement.style.setProperty('--ad-reserve', `${h}px`);
  $('ad-placeholder').classList.toggle('hidden', vip || !WEB_SIMULATE);
}

function celebrate(text: string): void {
  sfx.reward();
  HapticService.success();
  ui.toast(text);
}

// ============================================================ UI BIND
function bindUI(): void {
  const on = (id: string, fn: (el: HTMLButtonElement) => void) => {
    const el = $<HTMLButtonElement>(id);
    el.addEventListener('click', () => fn(el));
  };

  on('btn-booster-rotate', (b) => void useBooster('rotate', b));
  on('btn-booster-bomb', (b) => void useBooster('bomb', b));
  on('btn-cancel-bomb', () => engine.cancelBomb());
  on('btn-bomb-auto', () => engine.detonateDensest());
  on('btn-ad-revive', () => void revive());
  on('btn-play-again', () => void playAgain());
  on('btn-go-themes', openThemes);
  on('btn-go-shop', openShop);
  on('set-shop', () => {
    ui.close('modal-settings');
    openShop();
  });
  on('btn-shop', openShop);
  on('btn-tokens', openShop);
  on('btn-shop-restore', () => void restorePurchases());
  on('btn-streak-claim', claimStreak);

  on('btn-settings', () => {
    sfx.init();
    sfx.click();
    renderSettings();
    ui.open('modal-settings');
  });
  on('set-sound', () => {
    sfx.init();
    const muted = sfx.toggleMute();
    PlayerStore.update({ muted });
    if (!muted) sfx.click();
    renderSettings();
  });
  on('set-haptics', () => {
    HapticService.enabled = !HapticService.enabled;
    PlayerStore.update({ hapticsEnabled: HapticService.enabled });
    HapticService.tap();
    renderSettings();
  });
  on('set-themes', () => {
    ui.close('modal-settings');
    openThemes();
  });
  on('set-streak', () => {
    ui.close('modal-settings');
    showStreak();
  });
  on('set-restore', () => void restorePurchases());
  on('set-consent', async () => {
    const ok = await AdService.showPrivacyOptions();
    if (!ok) ui.toast(IS_NATIVE ? 'Consent options unavailable right now.' : 'Consent form only appears on device.');
  });
  on('set-privacy', () => {
    if (PRIVACY_POLICY_URL) window.open(PRIVACY_POLICY_URL, '_blank');
  });
  on('set-newgame', () => {
    ui.close('modal-settings');
    if (engine.state === 'gameover') void playAgain();
    else {
      finalizeRun(engine.getRunStats());
      startRun();
    }
  });

  document.addEventListener('visibilitychange', () => {
    // Web fallback for lifecycle (native uses App.appStateChange).
    if (IS_NATIVE) return;
    if (document.hidden) {
      engine.pause();
      sfx.suspend();
      void PlayerStore.flush();
    } else {
      sfx.resume();
      engine.resume();
    }
  });
}

function renderSettings(): void {
  const s = PlayerStore.state;
  ui.renderSettings({
    muted: s.muted,
    haptics: s.hapticsEnabled,
    streak: s.dailyStreak,
    consentVisible: IS_NATIVE ? AdService.privacyOptionsRequired : WEB_SIMULATE,
    restoreVisible: !IS_WEB_PUBLIC,
    version: `${APP_VERSION} · ${IS_WEB_PUBLIC ? 'web' : PLATFORM}${AD_CONFIG.testing && !IS_WEB_PUBLIC ? ' · test ads' : ''}`,
  });
}

// Offline support for the public web build only (native apps already bundle every file).
if (IS_WEB_PUBLIC && 'serviceWorker' in navigator && import.meta.env.PROD) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('./sw.js').catch(() => undefined));
}

void boot().then(() => {
  // Browser dev hook for QA/automation. Never present in native builds.
  if (!IS_NATIVE && WEB_SIMULATE) (window as unknown as Record<string, unknown>).__nbb = { engine, PlayerStore };
});
