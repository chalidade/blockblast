/**
 * Web-only "Supporter Pack" licenses (play.covatom.com). Card/PayPal goes through Gumroad (license key
 * by email), QRIS / VA / e-wallet through BorderPay (license code shown after paying). The covatom-pay
 * Worker (worker/) checks either and answers with an ES256-signed token that is verified here with the
 * embedded public key. Never used in the store apps: Apple and Google require their own billing there.
 */
import { IS_WEB_PUBLIC } from '../config';
import { importPublicKey, verifyToken, type Entitlement } from '../../worker/src/core';

const env = import.meta.env;
const API = String(env.VITE_PAY_API ?? '').replace(/\/+$/, '');
const PUBKEY = String(env.VITE_LICENSE_PUBKEY ?? '');
const APP_ID = 'neon-blocks';
const REF_KEY = 'nbb_bp_ref';

export const WEB_SHOP = {
  gumroadUrl: String(env.VITE_GUMROAD_URL ?? ''),
  priceUsd: String(env.VITE_WEB_PRICE_USD || '$4.99'),
  priceIdr: String(env.VITE_WEB_PRICE_IDR || 'Rp79.000'),
};

export type RedeemResult = { ok: true; token: string; code?: string } | { ok: false; error: string };

let keyPromise: Promise<CryptoKey> | null = null;
function publicKey(): Promise<CryptoKey> {
  const [x, y] = PUBKEY.split('.');
  keyPromise ??= importPublicKey(x, y);
  return keyPromise;
}

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; data: T | null }> {
  try {
    const res = await fetch(`${API}${path}`, { ...init, headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(20_000) });
    return { status: res.status, data: (await res.json().catch(() => null)) as T | null };
  } catch {
    return { status: 0, data: null };
  }
}

export const WebLicense = {
  /** Purchases on the web need the Worker URL and the public key; without them the shop says "get the app". */
  enabled: IS_WEB_PUBLIC && /^https?:\/\//.test(API) && /^[\w-]{43}\.[\w-]{43}$/.test(PUBKEY),
  hasCard: /^https:\/\//.test(WEB_SHOP.gumroadUrl),

  async verify(token: string): Promise<Entitlement | null> {
    if (!this.enabled || !token) return null;
    try {
      return await verifyToken(token, await publicKey(), APP_ID);
    } catch {
      return null;
    }
  },

  /** A Gumroad key or an NB- code → token. */
  async redeem(key: string): Promise<RedeemResult> {
    const r = await call<{ token?: string; code?: string; error?: string }>('/v1/license', { method: 'POST', body: JSON.stringify({ key: key.trim() }) });
    if (r.data?.token && (await this.verify(r.data.token))) return { ok: true, token: r.data.token, code: r.data.code };
    return { ok: false, error: r.status === 0 ? 'offline' : (r.data?.error ?? 'invalid') };
  },

  openCardCheckout(): void {
    const u = new URL(WEB_SHOP.gumroadUrl);
    u.searchParams.set('wanted', 'true');
    window.open(u.toString(), '_blank', 'noopener');
  },

  /** Creates a BorderPay payment and leaves for its page; false when it could not start. */
  async startQris(): Promise<boolean> {
    const r = await call<{ reference?: string; payUrl?: string }>('/v1/borderpay/create', { method: 'POST', body: '{}' });
    if (!r.data?.reference || !r.data.payUrl || !/^https:\/\/([\w-]+\.)*borderpay\.id\//.test(r.data.payUrl)) return false;
    try {
      localStorage.setItem(REF_KEY, r.data.reference);
    } catch {
      /* private mode: the ?bp= return still works */
    }
    window.location.assign(r.data.payUrl);
    return true;
  },

  /** The reference we came back with (?bp=) or left with earlier, and removes ?bp= from the address bar. */
  pendingReference(): string | null {
    const url = new URL(window.location.href);
    const fromUrl = url.searchParams.get('bp');
    if (fromUrl) {
      url.searchParams.delete('bp');
      history.replaceState(null, '', url.toString());
    }
    let stored: string | null = null;
    try {
      stored = localStorage.getItem(REF_KEY);
    } catch {
      /* ignore */
    }
    const ref = fromUrl || stored;
    return ref && /^[0-9a-f-]{36}$/.test(ref) ? ref : null;
  },

  forgetReference(): void {
    try {
      localStorage.removeItem(REF_KEY);
    } catch {
      /* ignore */
    }
  },

  /** Polls the payment for up to `ms`: paid (with code and token), still pending, or closed. */
  async waitForPayment(ref: string, ms = 90_000): Promise<{ status: 'paid'; token: string; code: string } | { status: 'pending' | 'closed' | 'error' }> {
    const until = Date.now() + ms;
    for (let delay = 1500; ; delay = Math.min(delay * 1.5, 8000)) {
      const r = await call<{ status?: string; token?: string; code?: string }>(`/v1/borderpay/status?ref=${encodeURIComponent(ref)}`);
      if (r.data?.status === 'paid' && r.data.token && r.data.code && (await this.verify(r.data.token))) return { status: 'paid', token: r.data.token, code: r.data.code };
      if (r.data?.status === 'expired' || r.data?.status === 'failed' || r.status === 404) return { status: 'closed' };
      if (Date.now() + delay > until) return { status: r.status === 0 ? 'error' : 'pending' };
      await new Promise((res) => setTimeout(res, delay));
    }
  },
};

export function licenseErrorText(error: string): string {
  switch (error) {
    case 'offline':
      return 'No connection. Check your internet and try again.';
    case 'refunded':
      return 'This purchase was refunded.';
    case 'too_many_devices':
      return 'This license is already used on 5 devices.';
    case 'too_many_requests':
      return 'Too many tries. Wait a minute and try again.';
    default:
      return 'That key was not recognised. Check it and try again.';
  }
}
