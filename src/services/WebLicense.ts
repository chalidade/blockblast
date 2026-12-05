/**
 * Web-only Supporter Pack, through the shared Covatom Pay SDK (covatom-play/pay). The SDK is loaded
 * from the pay server, so prices, payment methods and the signing key are configured there for every
 * game at once (games.json). Never used in the store apps: Apple and Google require their own billing.
 */
import { IS_WEB_PUBLIC } from '../config';

const GAME = 'neon-blocks';
const API = String(import.meta.env.VITE_PAY_API ?? '').replace(/\/+$/, '');

export interface PayConfig {
  product: string;
  perks: string[];
  priceUsd: string;
  priceIdr: string;
  card: boolean;
  qris: boolean;
}

/** The part of the SDK's Pay object this game uses. */
export interface Pay {
  supporter: boolean;
  code: string;
  config: PayConfig | null;
  canBuy: boolean;
  onChange(fn: (p: Pay, reason: 'purchase' | 'payment_closed' | 'payment_pending') => void): () => void;
  buyCard(): boolean;
  buyQris(): Promise<boolean>;
  redeem(key: string): Promise<{ ok: true } | { ok: false; error: string; message: string }>;
}

export const WebLicense = {
  enabled: IS_WEB_PUBLIC && /^(https:\/\/|http:\/\/localhost[:/])/.test(API),

  /** Loads the SDK and the game's config; null when switched off or the server can't be reached. */
  async load(onPaymentWaiting: () => void): Promise<Pay | null> {
    if (!this.enabled) return null;
    try {
      const mod = (await import(/* @vite-ignore */ `${API}/sdk.js`)) as { CovatomPay: { init(o: { game: string; onPaymentWaiting?: () => void }): Promise<Pay> } };
      return await mod.CovatomPay.init({ game: GAME, onPaymentWaiting });
    } catch (e) {
      console.warn('[pay] SDK not available', e);
      return null;
    }
  },
};
