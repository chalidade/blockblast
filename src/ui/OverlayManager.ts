/**
 * DOM overlays: modal stack (with Android back-button support), toasts,
 * Shop / Themes / Daily Streak / Settings / Game Over rendering, and the
 * browser-only simulated rewarded ad.
 */
import { THEMES, THEME_ORDER, THEME_AD_COST, GOLD_UNLOCK_SCORE, type ThemeId } from '../game/Themes';
import type { GoalProgress, StreakReward } from '../store/Progression';
import { STREAK_REWARDS } from '../store/Progression';

export type ModalId = 'modal-gameover' | 'modal-shop' | 'modal-themes' | 'modal-streak' | 'modal-settings' | 'modal-ad-sim';

const $ = <T extends HTMLElement = HTMLElement>(id: string): T => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`#${id} missing`);
  return el as T;
};

/** Modals that must not close on backdrop tap / back button. */
const STICKY: ModalId[] = ['modal-gameover', 'modal-ad-sim'];

export interface ShopItemView {
  id: string;
  title: string;
  desc: string;
  icon: string;
  price: string;
  owned: boolean;
  hidden?: boolean;
  accent: 'amber' | 'fuchsia' | 'cyan';
  badge?: string;
}

export interface ThemeView {
  id: ThemeId;
  unlocked: boolean;
  active: boolean;
  adProgress: number;
  goldEligible: boolean;
}

export interface GameOverView {
  score: number;
  best: number;
  maxCombo: number;
  canRevive: boolean;
  reviveLabel: string;
  goal: GoalProgress;
}

const ACCENTS = {
  amber: { card: 'bg-amber-500/10 border-amber-400/50', btn: 'bg-gradient-to-r from-amber-500 to-yellow-400 text-slate-950' },
  fuchsia: { card: 'bg-fuchsia-500/10 border-fuchsia-400/50', btn: 'bg-gradient-to-r from-fuchsia-500 to-pink-500 text-white' },
  cyan: { card: 'bg-cyan-500/10 border-cyan-400/40', btn: 'bg-gradient-to-r from-cyan-500 to-blue-500 text-white' },
};

export class OverlayManager {
  private stack: ModalId[] = [];
  private toastTimer: ReturnType<typeof setTimeout> | null = null;
  private onChange: (anyOpen: boolean) => void = () => undefined;

  constructor() {
    document.querySelectorAll<HTMLElement>('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => this.close(btn.dataset.close as ModalId));
    });
    document.querySelectorAll<HTMLElement>('.modal').forEach((m) => {
      m.addEventListener('pointerdown', (e) => {
        if (e.target === m && !STICKY.includes(m.id as ModalId) && m.id !== 'modal-streak') this.close(m.id as ModalId);
      });
    });
  }

  onVisibilityChange(fn: (anyOpen: boolean) => void): void {
    this.onChange = fn;
  }

  // ------------------------------------------------------------ stack
  open(id: ModalId): void {
    $(id).classList.remove('hidden');
    this.stack = this.stack.filter((m) => m !== id);
    this.stack.push(id);
    this.onChange(true);
  }

  close(id: ModalId): void {
    $(id).classList.add('hidden');
    this.stack = this.stack.filter((m) => m !== id);
    this.onChange(this.stack.length > 0);
  }

  isOpen(id: ModalId): boolean {
    return this.stack.includes(id);
  }

  get anyOpen(): boolean {
    return this.stack.length > 0;
  }

  /** Android back button: closes the top dismissible modal. Returns true if handled. */
  handleBack(): boolean {
    const top = this.stack[this.stack.length - 1];
    if (!top) return false;
    if (STICKY.includes(top)) return true; // swallow, don't exit
    this.close(top);
    return true;
  }

  // ------------------------------------------------------------ toast
  toast(text: string, action?: { label: string; onClick: () => void }, ms = 2600): void {
    const el = $('toast');
    $('toast-text').textContent = text;
    const btn = $<HTMLButtonElement>('toast-action');
    if (action) {
      btn.textContent = action.label;
      btn.classList.remove('hidden');
      btn.onclick = () => {
        el.classList.add('hidden');
        action.onClick();
      };
    } else {
      btn.classList.add('hidden');
      btn.onclick = null;
    }
    el.classList.remove('hidden');
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.toastTimer = setTimeout(() => el.classList.add('hidden'), action ? ms + 1400 : ms);
  }

  // --------------------------------------------------- button loading
  setLoading(btn: HTMLButtonElement, loading: boolean): void {
    btn.disabled = loading;
    const tag = btn.querySelector<HTMLElement>('[id^="tag-"]');
    if (!tag) return;
    if (loading) {
      tag.dataset.prev = tag.innerHTML;
      tag.innerHTML = '<span class="spinner"></span>';
    } else if (tag.dataset.prev !== undefined) {
      tag.innerHTML = tag.dataset.prev;
      delete tag.dataset.prev;
    }
  }

  // ------------------------------------------------- simulated ad (web)
  simulateRewarded(title: string): Promise<boolean> {
    return new Promise((resolve) => {
      const bar = $('ad-sim-bar');
      const pct = $('ad-sim-percent');
      $('ad-sim-title').textContent = title;
      bar.style.width = '0%';
      pct.textContent = '0%';
      this.open('modal-ad-sim');
      let progress = 0;
      let done = false;
      const finish = (ok: boolean) => {
        if (done) return;
        done = true;
        clearInterval(iv);
        setTimeout(() => {
          this.close('modal-ad-sim');
          resolve(ok);
        }, 120);
      };
      const iv = setInterval(() => {
        progress += 5;
        bar.style.width = `${progress}%`;
        pct.textContent = `${progress}%`;
        if (progress >= 100) finish(true);
      }, 95);
      $('ad-sim-skip').onclick = () => finish(false);
    });
  }

  // ------------------------------------------------------- game over
  showGameOver(v: GameOverView): void {
    $('go-score').textContent = v.score.toLocaleString();
    $('go-best').textContent = v.best.toLocaleString();
    $('go-combo').textContent = `×${v.maxCombo}`;
    $('go-title').textContent = v.goal.isNewBest ? 'NEW BEST! 🏆' : 'BOARD FULL!';
    $('go-goal').textContent = v.goal.headline;
    $('go-goal').className = `font-display text-sm font-bold mb-1.5 ${v.goal.isNewBest ? 'text-emerald-300' : 'text-amber-300'}`;
    $('go-goal-sub').textContent = v.goal.sub;
    const bar = $('go-goal-bar');
    bar.style.width = '0%';
    requestAnimationFrame(() => requestAnimationFrame(() => (bar.style.width = `${Math.round(v.goal.pct * 100)}%`)));
    const revive = $('btn-ad-revive');
    revive.style.display = v.canRevive ? 'flex' : 'none';
    $('tag-revive').textContent = v.reviveLabel;
    this.open('modal-gameover');
  }

  // ------------------------------------------------------------- shop
  renderShop(items: ShopItemView[], onBuy: (id: string, btn: HTMLButtonElement) => void): void {
    const list = $('shop-list');
    list.innerHTML = '';
    for (const it of items) {
      if (it.hidden) continue;
      const a = ACCENTS[it.accent];
      const card = document.createElement('div');
      card.className = `shop-card ${a.card}`;
      card.innerHTML = `
        <div class="text-3xl shrink-0">${it.icon}</div>
        <div class="flex-1 min-w-0">
          <div class="flex items-center gap-1.5">
            <div class="font-display text-base font-bold text-white">${it.title}</div>
            ${it.badge ? `<span class="px-1.5 py-0.5 rounded bg-rose-500 text-white text-[9px] font-bold">${it.badge}</span>` : ''}
          </div>
          <div class="text-[11px] leading-snug text-slate-300">${it.desc}</div>
        </div>`;
      const btn = document.createElement('button');
      btn.className = `buy-btn btn-juice ${it.owned ? 'bg-emerald-600/30 text-emerald-300 border border-emerald-500/50' : a.btn}`;
      btn.innerHTML = it.owned ? 'OWNED ✓' : `<span id="tag-buy-${it.id}">${it.price}</span>`;
      btn.disabled = it.owned;
      btn.addEventListener('click', () => onBuy(it.id, btn));
      card.appendChild(btn);
      list.appendChild(card);
    }
  }

  // ----------------------------------------------------------- themes
  renderThemes(views: ThemeView[], onSelect: (id: ThemeId, btn: HTMLButtonElement) => void): void {
    const list = $('theme-list');
    list.innerHTML = '';
    for (const id of THEME_ORDER) {
      const v = views.find((x) => x.id === id)!;
      const t = THEMES[id];
      const swatches = t.palette
        .slice(0, 6)
        .map((c) => `<span class="w-4 h-4 rounded-[5px]" style="background:linear-gradient(135deg,${c.light},${c.base} 55%,${c.dark})"></span>`)
        .join('');
      let cta: string;
      if (v.active) cta = '<span class="text-emerald-300">✓ ACTIVE</span>';
      else if (v.unlocked) cta = '<span class="text-cyan-300">APPLY</span>';
      else if (id === 'gold') cta = v.goldEligible ? '<span class="text-amber-300">UNLOCK</span>' : `<span class="text-amber-300">🏆 ${GOLD_UNLOCK_SCORE.toLocaleString()} or VIP</span>`;
      else cta = `<span id="tag-theme-${id}" class="text-amber-300">▶ AD ${v.adProgress}/${THEME_AD_COST}</span>`;

      const btn = document.createElement('button');
      btn.className = `btn-juice rounded-2xl border p-3 text-left flex flex-col gap-2 ${v.active ? 'border-emerald-400/70' : 'border-slate-700'}`;
      btn.style.background = t.frameFill;
      btn.innerHTML = `
        <div class="flex gap-1 p-1.5 rounded-lg" style="background:${t.slotA}">${swatches}</div>
        <div>
          <div class="font-display text-sm font-bold text-white leading-tight">${v.unlocked ? '' : '🔒 '}${t.name}</div>
          <div class="text-[10px] text-slate-400 leading-snug">${t.tagline}</div>
        </div>
        <div class="font-display text-[11px] font-bold">${cta}</div>`;
      btn.addEventListener('click', () => onSelect(id, btn));
      list.appendChild(btn);
    }
  }

  // ----------------------------------------------------------- streak
  renderStreak(day: number, claimed: boolean, reward: StreakReward, rewardText: string): void {
    $('streak-title').textContent = `Day ${day} of 7 🔥`;
    const days = $('streak-days');
    days.innerHTML = '';
    for (let d = 1; d <= 7; d++) {
      const r = STREAK_REWARDS[d];
      const icon = r.kind === 'tokens' ? '🪙' : r.kind === 'theme' ? '🎨' : '⭐';
      const label = r.kind === 'tokens' ? `+${r.amount}` : r.kind === 'theme' ? 'Theme' : '';
      const done = d < day || (d === day && claimed);
      const today = d === day;
      const cell = document.createElement('div');
      cell.className = `rounded-xl py-2 flex flex-col items-center border text-[10px] font-display font-bold ${
        today ? 'border-cyan-300 bg-cyan-500/20 text-white' : done ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-slate-700 bg-slate-900 text-slate-400'
      }`;
      cell.innerHTML = `<span class="text-[9px] opacity-70">D${d}</span><span class="text-base leading-tight">${done && !today ? '✓' : icon}</span><span>${label}</span>`;
      days.appendChild(cell);
    }
    $('streak-msg').textContent = rewardText;
    const btn = $<HTMLButtonElement>('btn-streak-claim');
    btn.textContent = claimed || reward.kind === 'none' ? "LET'S PLAY" : 'CLAIM REWARD';
  }

  // --------------------------------------------------------- settings
  renderSettings(s: { muted: boolean; haptics: boolean; streak: number; consentVisible: boolean; restoreVisible: boolean; version: string }): void {
    $('set-sound-val').textContent = s.muted ? 'OFF' : 'ON';
    $('set-haptics-val').textContent = s.haptics ? 'ON' : 'OFF';
    $('set-streak-val').textContent = `Day ${Math.max(1, s.streak)}`;
    $('set-consent').style.display = s.consentVisible ? 'flex' : 'none';
    $('set-restore').style.display = s.restoreVisible ? 'flex' : 'none';
    $('btn-shop-restore').style.display = s.restoreVisible ? 'block' : 'none';
    $('set-version').textContent = s.version;
  }
}

export { $ };
