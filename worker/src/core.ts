// Pure helpers for the web purchase worker: signed entitlement tokens (ES256 JWS), license codes,
// BorderPay body/status checks and Gumroad verify checks. WebCrypto only, no env reads, no network,
// so the same file runs in the Worker, in the browser and in vitest.

export interface Entitlement {
  v: 1;
  app: string;
  ent: 'supporter';
  src: 'gumroad' | 'borderpay';
  /** Short hash of the license key/code: lets support find a token without storing the key in it. */
  lid: string;
  iat: number;
}

const enc = new TextEncoder();
const dec = new TextDecoder();

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function unb64url(s: string): Uint8Array<ArrayBuffer> {
  if (!/^[A-Za-z0-9_-]*$/.test(s)) throw new Error('bad base64url');
  const pad = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(pad);
  const out = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

const ALG = { name: 'ECDSA', namedCurve: 'P-256' } as const;
const SIGN = { name: 'ECDSA', hash: 'SHA-256' } as const;

export function importPrivateKey(jwk: JsonWebKey): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', jwk, ALG, false, ['sign']);
}

/** The public half from its x and y coordinates (what the game embeds). */
export function importPublicKey(x: string, y: string): Promise<CryptoKey> {
  return crypto.subtle.importKey('jwk', { kty: 'EC', crv: 'P-256', x, y, ext: true }, ALG, false, ['verify']);
}

export async function signToken(payload: Entitlement, key: CryptoKey): Promise<string> {
  const head = b64url(enc.encode(JSON.stringify({ alg: 'ES256', typ: 'JWT' })));
  const body = b64url(enc.encode(JSON.stringify(payload)));
  const sig = new Uint8Array(await crypto.subtle.sign(SIGN, key, enc.encode(`${head}.${body}`)));
  return `${head}.${body}.${b64url(sig)}`;
}

/** The entitlement when the token is well formed, signed by our key and for this app; else null. */
export async function verifyToken(token: string, key: CryptoKey, app: string): Promise<Entitlement | null> {
  try {
    if (typeof token !== 'string' || token.length > 2048) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [head, body, sig] = parts;
    const h = JSON.parse(dec.decode(unb64url(head))) as { alg?: string };
    if (h.alg !== 'ES256') return null;
    const ok = await crypto.subtle.verify(SIGN, key, unb64url(sig), enc.encode(`${head}.${body}`));
    if (!ok) return null;
    const p = JSON.parse(dec.decode(unb64url(body))) as Entitlement;
    if (p.v !== 1 || p.app !== app || p.ent !== 'supporter') return null;
    return p;
  } catch {
    return null;
  }
}

export async function sha256Hex(s: string): Promise<string> {
  const d = new Uint8Array(await crypto.subtle.digest('SHA-256', enc.encode(s)));
  return [...d].map((b) => b.toString(16).padStart(2, '0')).join('');
}

/** Crockford base32 without I, L, O, U: easy to read out and type. */
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/**
 * The license code for a paid BorderPay payment: derived from the payment reference with a secret,
 * so the webhook and a status poll racing each other always produce the same code. NB-XXXX-XXXX-XXXX.
 */
export async function licenseCodeFor(reference: string, secret: string): Promise<string> {
  const key = await crypto.subtle.importKey('raw', enc.encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const mac = new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(`license:${reference}`)));
  let chars = '';
  for (let i = 0; i < 12; i++) chars += ALPHABET[mac[i] % 32];
  return `NB-${chars.slice(0, 4)}-${chars.slice(4, 8)}-${chars.slice(8, 12)}`;
}

/** Normalises what a player typed: upper case, no spaces, ambiguous letters mapped (O→0, I/L→1). */
export function normaliseCode(input: string): string | null {
  const s = input.trim().toUpperCase().replace(/\s+/g, '');
  if (!/^NB-?[0-9A-Z]{4}-?[0-9A-Z]{4}-?[0-9A-Z]{4}$/.test(s)) return null;
  const body = s.replace(/^NB-?/, '').replace(/-/g, '').replace(/O/g, '0').replace(/[IL]/g, '1');
  if (![...body].every((c) => ALPHABET.includes(c))) return null;
  return `NB-${body.slice(0, 4)}-${body.slice(4, 8)}-${body.slice(8, 12)}`;
}

/** A Gumroad license key looks like 8 hex groups of 8 separated by dashes (XXXXXXXX-XXXXXXXX-…). */
export function looksLikeGumroadKey(input: string): boolean {
  return /^[0-9A-F]{8}(-[0-9A-F]{8}){3}$/i.test(input.trim());
}

// ------------------------------------------------------------------ BorderPay

export const BORDERPAY_API = 'https://borderpay.id/api/v1';

export function borderpayMode(key: string | undefined): 'test' | 'live' | null {
  if (!key) return null;
  if (/^bp_test_\S+$/.test(key)) return 'test';
  if (/^bp_live_\S+$/.test(key)) return 'live';
  return null;
}

export const REFERENCE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** BorderPay's hosted page: the pay_url it answered with when it is its own https page, else by reference. */
export function payPageUrl(created: { pay_url?: unknown } | null | undefined, reference: string): string {
  const given = typeof created?.pay_url === 'string' ? created.pay_url : '';
  try {
    const u = new URL(given);
    if (u.protocol === 'https:' && (u.hostname === 'borderpay.id' || u.hostname.endsWith('.borderpay.id'))) return u.toString();
  } catch {
    // fall through
  }
  return `https://borderpay.id/pay/${encodeURIComponent(reference)}`;
}

export interface BorderpayStatus {
  reference_id?: string;
  order_amount?: number;
  status?: string;
  method?: string;
}

/** Paid only when BorderPay's own record is this reference, paid, for exactly our amount (fees excluded). */
export function borderpayPaid(s: BorderpayStatus, reference: string, amount: number): boolean {
  return s.status === 'paid' && s.reference_id === reference && Number.isSafeInteger(s.order_amount) && s.order_amount === amount;
}

/** Webhook mode (header and/or body) must equal our key's mode; at least one must be present. */
export function modeOk(header: string | null | undefined, body: unknown, mode: 'test' | 'live' | null): boolean {
  if (!mode) return false;
  const given = [header, body].filter((m) => m !== undefined && m !== null && m !== '');
  return given.length > 0 && given.every((m) => m === mode);
}

// -------------------------------------------------------------------- Gumroad

export interface GumroadVerify {
  success?: boolean;
  uses?: number;
  purchase?: {
    product_id?: string;
    refunded?: boolean;
    chargebacked?: boolean;
    disputed?: boolean;
    test?: boolean;
  };
}

/** 'ok', or why the key is not good for this product. Test purchases count only when allowed. */
export function gumroadOutcome(r: GumroadVerify, productId: string, maxUses: number, allowTest: boolean): 'ok' | 'invalid' | 'refunded' | 'too_many_devices' {
  if (!r.success || !r.purchase) return 'invalid';
  if (r.purchase.product_id && r.purchase.product_id !== productId) return 'invalid';
  if (r.purchase.test && !allowTest) return 'invalid';
  if (r.purchase.refunded || r.purchase.chargebacked || r.purchase.disputed) return 'refunded';
  if (typeof r.uses === 'number' && r.uses > maxUses) return 'too_many_devices';
  return 'ok';
}
