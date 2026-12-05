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

export type ShopIcon = 'crown' | 'gift' | 'coins';

export interface ShopItemView {
  id: string;
  title: string;
  desc: string;
  icon: ShopIcon;
  price: string;
  owned: boolean;
  hidden?: boolean;
  /** Shown as the large card with a full-width button. */
  featured?: boolean;
  perks?: string[];
  /** Small muted note under the title, e.g. "One-time offer". */
  note?: string;
}

const SHOP_ICONS: Record<ShopIcon, string> = {
  crown: '<path d="M3 18h18M4 15l-1-8 5 4 4-6 4 6 5-4-1 8z"/>',
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12M12 8c-1.5-3-5-3-5-1s3 1 5 1zm0 0c1.5-3 5-3 5-1s-3 1-5 1z"/>',
  coins: '<circle cx="9" cy="9" r="6"/><path d="M15.5 9.2A6 6 0 1 1 9.2 15.5"/>',
};

const svgIcon = (name: ShopIcon, cls: string) =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${SHOP_ICONS[name]}</svg>`;

const CHECK = '<svg class="w-4 h-4 shrink-0 text-amber-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';

const esc = (t: string) => t.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export interface ThemeView {
  id: ThemeId;
  unlocked: boolean;
  active: boolean;
  adProgress: number;
  goldEligible: boolean;
  /** Web build: themes unlock with a tap (no ad SDK). */
  freeUnlock?: boolean;
}

export interface GameOverView {
  score: number;
  best: number;
  maxCombo: number;
  canRevive: boolean;
  reviveLabel: string;
  goal: GoalProgress;
}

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
    $('go-title').textContent = v.goal.isNewBest ? 'New best score' : 'Game over';
    $('go-goal').textContent = v.goal.headline;
    $('go-goal').className = `text-sm font-semibold ${v.goal.isNewBest ? 'text-emerald-300' : 'text-white'}`;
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
  renderShop(items: ShopItemView[], tokens: number, onBuy: (id: string, btn: HTMLButtonElement) => void): void {
    $('shop-tokens').textContent = `${tokens} token${tokens === 1 ? '' : 's'}`;
    const list = $('shop-list');
    list.innerHTML = '';
    for (const it of items) {
      if (it.hidden) continue;
      const card = document.createElement('div');
      const btn = document.createElement('button');
      btn.disabled = it.owned;
      btn.addEventListener('click', () => onBuy(it.id, btn));

      if (it.featured && !it.owned) {
        card.className = 'rounded-2xl bg-[#111a2e] border border-amber-400/30 p-4';
        card.innerHTML = `
          <div class="flex items-center gap-3">
            <div class="shop-icon bg-amber-400/15 text-amber-400">${svgIcon(it.icon, 'w-6 h-6')}</div>
            <div class="min-w-0">
              <div class="text-base font-semibold text-white">${esc(it.title)}</div>
              <div class="text-sm text-slate-400">${esc(it.desc)}</div>
            </div>
          </div>
          <ul class="mt-3 flex flex-col gap-2">${(it.perks ?? [])
            .map((p) => `<li class="flex items-center gap-2 text-sm text-slate-300">${CHECK}<span>${esc(p)}</span></li>`)
            .join('')}</ul>`;
        btn.className = 'primary-btn mt-4';
        btn.textContent = it.price;
        card.appendChild(btn);
      } else {
        card.className = 'shop-row';
        card.innerHTML = `
          <div class="shop-icon text-slate-300">${svgIcon(it.icon, 'w-6 h-6')}</div>
          <div class="flex-1 min-w-0">
            <div class="text-[15px] font-semibold text-white">${esc(it.title)}</div>
            <div class="text-[13px] leading-snug text-slate-400">${esc(it.desc)}</div>
            ${it.note ? `<div class="mt-0.5 text-xs font-medium text-amber-300/90">${esc(it.note)}</div>` : ''}
          </div>`;
        btn.className = it.owned ? 'price-btn bg-transparent text-slate-400' : 'price-btn';
        btn.textContent = it.owned ? 'Owned' : it.price;
        card.appendChild(btn);
      }
      list.appendChild(card);
    }
  }

  /** The web shop: one Supporter Pack (Card/PayPal via Gumroad, QRIS via BorderPay) and a key box. */
  renderWebShop(
    v: { owned: boolean; code: string; priceUsd: string; priceIdr: string; hasCard: boolean; hasQris: boolean; perks: string[]; tokens: number },
    h: { onCard: () => void; onQris: (btn: HTMLButtonElement) => void; onRedeem: (key: string, btn: HTMLButtonElement, err: HTMLElement) => void },
  ): void {
    $('shop-tokens').textContent = `${v.tokens} token${v.tokens === 1 ? '' : 's'}`;
    const list = $('shop-list');
    list.innerHTML = '';
    const card = document.createElement('div');
    card.className = v.owned ? 'rounded-2xl bg-[#111a2e] p-4' : 'rounded-2xl bg-[#111a2e] border border-amber-400/30 p-4';
    const perks = v.perks;
    card.innerHTML = `
      <div class="flex items-center gap-3">
        <div class="shop-icon bg-amber-400/15 text-amber-400">${svgIcon('crown', 'w-6 h-6')}</div>
        <div class="min-w-0">
          <div class="text-base font-semibold text-white">${v.owned ? 'Supporter active' : 'Supporter Pack'}</div>
          <div class="text-sm text-slate-400">${v.owned ? 'Thanks for supporting Covatom' : 'One payment, yours forever'}</div>
        </div>
      </div>
      <ul class="mt-3 flex flex-col gap-2">${perks.map((p) => `<li class="flex items-center gap-2 text-sm text-slate-300">${CHECK}<span>${esc(p)}</span></li>`).join('')}</ul>`;
    if (v.owned) {
      if (v.code) {
        const box = document.createElement('div');
        box.className = 'mt-4 rounded-xl bg-slate-900 px-3.5 py-3';
        box.innerHTML = `<div class="text-xs text-slate-400">Your license code (use it on another device)</div>
          <div class="mt-1 flex items-center justify-between gap-2"><span class="font-mono text-[15px] font-semibold tracking-wide text-white select-all">${esc(v.code)}</span></div>`;
        const copy = document.createElement('button');
        copy.className = 'price-btn h-9 min-w-0 px-3 text-xs';
        copy.textContent = 'Copy';
        copy.addEventListener('click', () => {
          void navigator.clipboard?.writeText(v.code).then(() => (copy.textContent = 'Copied'));
        });
        box.lastElementChild!.appendChild(copy);
        card.appendChild(box);
      }
      list.appendChild(card);
      return;
    }
    const btns = document.createElement('div');
    btns.className = 'mt-4 flex flex-col gap-2.5';
    if (v.hasCard) {
      const b = document.createElement('button');
      b.className = 'primary-btn';
      b.textContent = `Card or PayPal · ${v.priceUsd}`;
      b.addEventListener('click', () => h.onCard());
      btns.appendChild(b);
    }
    if (v.hasQris) {
      const q = document.createElement('button');
      q.className = v.hasCard ? 'secondary-btn' : 'primary-btn';
      q.textContent = `QRIS / e-wallet · ${v.priceIdr}`;
      q.addEventListener('click', () => h.onQris(q));
      btns.appendChild(q);
    }
    card.appendChild(btns);
    const fine = document.createElement('p');
    fine.className = 'mt-3 text-xs leading-snug text-slate-500';
    fine.textContent =
      v.hasCard && v.hasQris
        ? 'Card or PayPal sends your license key by email. QRIS, bank transfer and e-wallets (Indonesia) unlock right after paying.'
        : v.hasCard
          ? 'Your license key arrives by email after paying.'
          : 'QRIS, bank transfer and e-wallets. Unlocks right after paying.';
    card.appendChild(fine);
    list.appendChild(card);

    const redeem = document.createElement('div');
    redeem.className = 'rounded-2xl bg-[#111a2e] p-4';
    redeem.innerHTML = `<label for="license-key" class="text-[15px] font-semibold text-white">Have a license key?</label>
      <div class="mt-2.5 flex gap-2"><input id="license-key" class="key-input" autocomplete="off" autocapitalize="characters" spellcheck="false" placeholder="Paste key or CV- code" maxlength="80"/></div>
      <p class="mt-2 hidden text-[13px] text-rose-300" role="alert"></p>`;
    const input = redeem.querySelector('input')!;
    const err = redeem.querySelector('p')!;
    const act = document.createElement('button');
    act.className = 'price-btn';
    act.textContent = 'Activate';
    act.addEventListener('click', () => {
      if (input.value.trim()) h.onRedeem(input.value, act, err);
    });
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') act.click();
    });
    redeem.firstElementChild!.nextElementSibling!.appendChild(act);
    list.appendChild(redeem);
  }

  // ----------------------------------------------------------- themes
  renderThemes(views: ThemeView[], onSelect: (id: ThemeId, btn: HTMLButtonElement) => void): void {
    const list = $('theme-list');
    list.innerHTML = '';
    for (const id of THEME_ORDER) {
      const v = views.find((x) => x.id === id)!;
      const t = THEMES[id];
      const cells = [0, 1, null, 2, null, 3, 4, 5, null]
        .map((i) => {
          if (i === null) return `<span class="aspect-square rounded-[4px]" style="background:${t.slotA}"></span>`;
          const c = t.palette[i];
          return `<span class="aspect-square rounded-[4px]" style="background:linear-gradient(160deg,${c.light},${c.base} 45%,${c.dark})"></span>`;
        })
        .join('');
      let status: string;
      let statusCls = 'text-slate-400';
      if (v.active) {
        status = 'In use';
        statusCls = 'text-amber-300';
      } else if (v.unlocked) status = 'Tap to use';
      else if (id === 'gold') status = v.goldEligible
          ? 'Tap to unlock'
          : v.freeUnlock
            ? `Score ${GOLD_UNLOCK_SCORE.toLocaleString()} to unlock`
            : `Score ${GOLD_UNLOCK_SCORE.toLocaleString()} or go ad-free`;
      else if (v.freeUnlock) status = 'Tap to unlock';
      else status = `Watch ${THEME_AD_COST} videos · ${v.adProgress}/${THEME_AD_COST}`;

      const lock = v.unlocked
        ? ''
        : '<svg class="mt-px w-3.5 h-3.5 shrink-0 text-slate-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
      const btn = document.createElement('button');
      btn.className = `rounded-2xl border-2 p-2.5 text-left transition-transform active:scale-[0.97] ${v.active ? 'border-amber-400' : 'border-transparent'} bg-[#111a2e]`;
      btn.setAttribute('aria-pressed', String(v.active));
      btn.innerHTML = `
        <span class="grid grid-cols-3 gap-[3px] rounded-xl p-2" style="background:${t.frameFill}">${cells}</span>
        <span class="mt-2.5 flex items-start gap-1.5 px-0.5 text-sm font-semibold leading-tight text-white">${lock}<span>${t.name}</span></span>
        <span id="tag-theme-${id}" class="mt-0.5 block px-0.5 text-xs leading-snug ${statusCls}">${status}</span>`;
      btn.addEventListener('click', () => onSelect(id, btn));
      list.appendChild(btn);
    }
  }

  // ----------------------------------------------------------- streak
  renderStreak(day: number, claimed: boolean, reward: StreakReward, rewardText: string): void {
    $('streak-title').textContent = `Day ${day} of 7`;
    const coin = '<span class="h-3.5 w-3.5 rounded-full border-2 border-amber-300 bg-amber-500"></span>';
    const gift =
      '<svg class="h-4 w-4 text-amber-300" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/></svg>';
    const check =
      '<svg class="h-4 w-4 text-slate-950" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10"/></svg>';
    const days = $('streak-days');
    days.innerHTML = '';
    for (let d = 1; d <= 7; d++) {
      const r = STREAK_REWARDS[d];
      const done = d < day || (d === day && claimed);
      const today = d === day;
      const icon = done ? check : r.kind === 'tokens' ? coin : r.kind === 'theme' ? gift : '<span class="h-1.5 w-1.5 rounded-full bg-slate-600"></span>';
      const label = r.kind === 'tokens' ? `+${r.amount}` : r.kind === 'theme' ? 'Theme' : '';
      const cell = document.createElement('div');
      cell.className = `flex flex-col items-center gap-1 rounded-xl py-2 ${
        done ? 'bg-amber-400' : today ? 'bg-[#111a2e] ring-2 ring-amber-400' : 'bg-[#111a2e]'
      }`;
      cell.innerHTML = `<span class="text-[10px] font-semibold ${done ? 'text-slate-900' : 'text-slate-400'}">D${d}</span>
        <span class="flex h-4 items-center">${icon}</span>
        <span class="h-3 text-[10px] font-semibold ${done ? 'text-slate-900' : 'text-slate-300'}">${label}</span>`;
      days.appendChild(cell);
    }
    $('streak-msg').textContent = rewardText;
    $<HTMLButtonElement>('btn-streak-claim').textContent = claimed || reward.kind === 'none' ? 'Play' : 'Claim reward';
  }

  // --------------------------------------------------------- settings
  renderSettings(s: { muted: boolean; haptics: boolean; streak: number; consentVisible: boolean; restoreVisible: boolean; version: string }): void {
    $('set-sound').setAttribute('aria-checked', String(!s.muted));
    $('set-haptics').setAttribute('aria-checked', String(s.haptics));
    $('set-streak-val').textContent = `Day ${Math.max(1, s.streak)}`;
    $('set-consent').style.display = s.consentVisible ? 'flex' : 'none';
    $('set-restore').style.display = s.restoreVisible ? 'flex' : 'none';
    $('btn-shop-restore').style.display = s.restoreVisible ? 'block' : 'none';
    $('set-version').textContent = s.version;
  }
}

export { $ };
