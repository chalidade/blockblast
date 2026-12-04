/**
 * In-app purchases via RevenueCat (@revenuecat/purchases-capacitor).
 *
 * Products (create the same IDs in Play Console, App Store Connect and RevenueCat):
 *   remove_ads_forever  $2.99  non-consumable → no banner/interstitial + free bomb each run
 *   starter_pack_neon   $1.99  non-consumable → all 4 themes + 10 tokens (one-time offer)
 *   powerup_bundle_10   $0.99  consumable     → +10 power-up tokens
 *
 * Ownership is re-derived from RevenueCat CustomerInfo on every launch, so a
 * reinstall / new phone restores VIP + themes automatically (and via "Restore").
 */
import {
  Purchases,
  LOG_LEVEL,
  PRODUCT_CATEGORY,
  PURCHASES_ERROR_CODE,
  type CustomerInfo,
  type PurchasesStoreProduct,
} from '@revenuecat/purchases-capacitor';
import { FALLBACK_PRICES, IS_NATIVE, PRODUCTS, REVENUECAT_KEY, VIP_ENTITLEMENT, WEB_SIMULATE, type ProductId } from '../config';
import { Analytics } from './AnalyticsService';

export type PurchaseResult = 'success' | 'cancelled' | 'error' | 'unavailable';

export interface Ownership {
  removeAds: boolean;
  starterPack: boolean;
}

type OwnershipListener = (o: Ownership, source: 'launch' | 'purchase' | 'restore' | 'update') => void;

class PurchaseServiceImpl {
  private ready = false;
  private products = new Map<string, PurchasesStoreProduct>();
  private ownershipListeners = new Set<OwnershipListener>();
  private consumableListeners = new Set<(productId: ProductId) => void>();

  onOwnership(fn: OwnershipListener): void {
    this.ownershipListeners.add(fn);
  }

  /** Fired once per successful consumable purchase (grant tokens here). */
  onConsumable(fn: (productId: ProductId) => void): void {
    this.consumableListeners.add(fn);
  }

  get isAvailable(): boolean {
    return IS_NATIVE ? this.ready : WEB_SIMULATE;
  }

  async init(): Promise<void> {
    if (!IS_NATIVE) return;
    if (!REVENUECAT_KEY || REVENUECAT_KEY.includes('xxxx')) {
      console.warn('[IAP] RevenueCat key missing — set VITE_REVENUECAT_*_KEY in .env');
      return;
    }
    try {
      await Purchases.setLogLevel({ level: import.meta.env.DEV ? LOG_LEVEL.DEBUG : LOG_LEVEL.WARN });
      await Purchases.configure({ apiKey: REVENUECAT_KEY });
      this.ready = true;

      const { customerInfo } = await Purchases.getCustomerInfo();
      this.emitOwnership(customerInfo, 'launch');
      await Purchases.addCustomerInfoUpdateListener((info) => this.emitOwnership(info, 'update'));
      await this.loadProducts();
    } catch (e) {
      console.warn('[IAP] init failed', e);
    }
  }

  private async loadProducts(): Promise<void> {
    try {
      const { products } = await Purchases.getProducts({
        productIdentifiers: Object.values(PRODUCTS),
        type: PRODUCT_CATEGORY.NON_SUBSCRIPTION,
      });
      for (const p of products) this.products.set(p.identifier, p);
    } catch (e) {
      console.warn('[IAP] getProducts failed', e);
    }
  }

  /** Localized price string from the store, or the fallback label. */
  priceLabel(id: ProductId): string {
    return this.products.get(id)?.priceString ?? FALLBACK_PRICES[id].price;
  }

  static ownershipFrom(info: Pick<CustomerInfo, 'entitlements' | 'allPurchasedProductIdentifiers'>): Ownership {
    const owned = new Set(info.allPurchasedProductIdentifiers ?? []);
    return {
      removeAds: Boolean(info.entitlements?.active?.[VIP_ENTITLEMENT]) || owned.has(PRODUCTS.removeAds),
      starterPack: owned.has(PRODUCTS.starterPack),
    };
  }

  private emitOwnership(info: CustomerInfo, source: 'launch' | 'purchase' | 'restore' | 'update'): void {
    const o = PurchaseServiceImpl.ownershipFrom(info);
    for (const fn of this.ownershipListeners) fn(o, source);
  }

  async purchase(id: ProductId): Promise<PurchaseResult> {
    // ---- browser simulation for development ----
    if (!IS_NATIVE) {
      if (!WEB_SIMULATE) return 'unavailable';
      const ok = window.confirm(`[DEV SIMULATION]\nBuy ${id} for ${FALLBACK_PRICES[id].price}?`);
      if (!ok) return 'cancelled';
      this.afterSuccess(id, {
        removeAds: id === PRODUCTS.removeAds,
        starterPack: id === PRODUCTS.starterPack,
      });
      return 'success';
    }

    if (!this.ready) return 'unavailable';
    let product = this.products.get(id);
    if (!product) {
      await this.loadProducts();
      product = this.products.get(id);
      if (!product) return 'unavailable';
    }

    try {
      const { customerInfo } = await Purchases.purchaseStoreProduct({ product });
      const o = PurchaseServiceImpl.ownershipFrom(customerInfo);
      Analytics.log('iap_purchase', { product_id: id, price: product.price, currency: product.currencyCode });
      this.afterSuccess(id, o, customerInfo);
      return 'success';
    } catch (err) {
      const e = err as { code?: string; userCancelled?: boolean | null };
      if (e?.code === PURCHASES_ERROR_CODE.PURCHASE_CANCELLED_ERROR || e?.userCancelled) return 'cancelled';
      console.warn('[IAP] purchase failed', err);
      return 'error';
    }
  }

  private afterSuccess(id: ProductId, o: Ownership, info?: CustomerInfo): void {
    if (id === PRODUCTS.powerups10) {
      for (const fn of this.consumableListeners) fn(id);
    }
    if (!IS_NATIVE) {
      Analytics.log('iap_purchase', { product_id: id, price: FALLBACK_PRICES[id].value, currency: 'USD' });
    }
    if (info) this.emitOwnership(info, 'purchase');
    else for (const fn of this.ownershipListeners) fn(o, 'purchase');
  }

  /** "Restore Purchases" — mandatory for App Store review. Returns the number of restored non-consumables. */
  async restore(): Promise<{ ok: boolean; restored: number }> {
    if (!IS_NATIVE) return { ok: WEB_SIMULATE, restored: 0 };
    if (!this.ready) return { ok: false, restored: 0 };
    try {
      const { customerInfo } = await Purchases.restorePurchases();
      const o = PurchaseServiceImpl.ownershipFrom(customerInfo);
      const restored = Number(o.removeAds) + Number(o.starterPack);
      Analytics.log('iap_restore', { restored });
      this.emitOwnership(customerInfo, 'restore');
      return { ok: true, restored };
    } catch (e) {
      console.warn('[IAP] restore failed', e);
      return { ok: false, restored: 0 };
    }
  }
}

export const PurchaseService = new PurchaseServiceImpl();
export { PurchaseServiceImpl };
