// covatom-pay: the web purchase backend for Neon Blocks (play.covatom.com).
//
//   POST /v1/license            {key}  Gumroad license key or NB- code → signed entitlement token
//   POST /v1/borderpay/create          new QRIS / VA / e-wallet payment → {reference, payUrl}
//   GET  /v1/borderpay/status?ref=     poll a payment → {status, code?, token?}
//   POST /v1/borderpay/webhook         BorderPay's notification (x-borderpay-token)
//
// Prices are the server's (PRICE_IDR); nothing the browser sends sets an amount. Keys and tokens are
// Worker secrets, never in this file. Tokens are ES256 JWS verified in the game with the public key.
import {
  BORDERPAY_API,
  REFERENCE,
  borderpayMode,
  borderpayPaid,
  gumroadOutcome,
  importPrivateKey,
  licenseCodeFor,
  looksLikeGumroadKey,
  modeOk,
  normaliseCode,
  payPageUrl,
  sha256Hex,
  signToken,
  type BorderpayStatus,
  type Entitlement,
  type GumroadVerify,
} from './core';

interface RateLimit {
  limit(o: { key: string }): Promise<{ success: boolean }>;
}

export interface Env {
  LICENSES: KVNamespace;
  LIMITER?: RateLimit;
  APP_ID: string; // "neon-blocks"
  ALLOWED_ORIGINS: string; // comma separated
  RETURN_URL: string; // where BorderPay sends the buyer back (https)
  PRICE_IDR: string; // whole rupiah, e.g. "79000"
  MAX_DEVICES: string; // activations per license, e.g. "5"
  GUMROAD_PRODUCT_ID: string;
  GUMROAD_ALLOW_TEST?: string; // "true" while testing
  // secrets
  SIGNING_KEY: string; // private JWK (ES256), from scripts/gen-keys.mjs
  BORDERPAY_API_KEY?: string;
  BORDERPAY_WEBHOOK_TOKEN?: string;
}

interface PaymentRecord {
  status: 'pending' | 'paid' | 'expired' | 'failed';
  amount: number;
  created: number;
  code?: string;
  method?: string;
}

interface LicenseRecord {
  src: 'borderpay';
  ref: string;
  uses: number;
  created: number;
  revoked?: boolean;
}

const JSON_HEADERS = { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' };

function cors(req: Request, env: Env): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  const allowed = env.ALLOWED_ORIGINS.split(',').map((s) => s.trim());
  if (!allowed.includes(origin)) return {};
  return { 'access-control-allow-origin': origin, 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': 'content-type', vary: 'origin' };
}

function json(req: Request, env: Env, body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { ...JSON_HEADERS, ...cors(req, env) } });
}

async function limited(env: Env, key: string): Promise<boolean> {
  if (!env.LIMITER) return false;
  const { success } = await env.LIMITER.limit({ key });
  return !success;
}

async function readJson<T>(req: Request, cap = 4096): Promise<T | null> {
  const text = await req.text();
  if (text.length > cap) return null;
  try {
    return JSON.parse(text) as T;
  } catch {
    return null;
  }
}

let keyCache: Promise<CryptoKey> | null = null;
function signingKey(env: Env): Promise<CryptoKey> {
  keyCache ??= importPrivateKey(JSON.parse(env.SIGNING_KEY) as JsonWebKey);
  return keyCache;
}

/** Secret material for deriving license codes: the private key's d (never leaves the Worker). */
function codeSecret(env: Env): string {
  return (JSON.parse(env.SIGNING_KEY) as { d: string }).d;
}

async function issue(env: Env, src: Entitlement['src'], licenseId: string): Promise<string> {
  const lid = (await sha256Hex(licenseId)).slice(0, 16);
  return signToken({ v: 1, app: env.APP_ID, ent: 'supporter', src, lid, iat: Math.floor(Date.now() / 1000) }, await signingKey(env));
}

// ------------------------------------------------------------------ license

async function redeem(req: Request, env: Env): Promise<Response> {
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  if (await limited(env, `license:${ip}`)) return json(req, env, { error: 'too_many_requests' }, 429);
  const body = await readJson<{ key?: unknown }>(req);
  const raw = typeof body?.key === 'string' ? body.key.trim() : '';
  if (!raw || raw.length > 80) return json(req, env, { error: 'invalid' }, 400);
  const max = Number(env.MAX_DEVICES) || 5;

  const code = normaliseCode(raw);
  if (code) {
    const rec = await env.LICENSES.get<LicenseRecord>(`lic:${code}`, 'json');
    if (!rec || rec.revoked) return json(req, env, { error: 'invalid' }, 404);
    if (rec.uses >= max) return json(req, env, { error: 'too_many_devices' }, 403);
    await env.LICENSES.put(`lic:${code}`, JSON.stringify({ ...rec, uses: rec.uses + 1 }));
    return json(req, env, { token: await issue(env, 'borderpay', code), code });
  }

  if (looksLikeGumroadKey(raw)) {
    const form = new URLSearchParams({ product_id: env.GUMROAD_PRODUCT_ID, license_key: raw, increment_uses_count: 'true' });
    const res = await fetch('https://api.gumroad.com/v2/licenses/verify', { method: 'POST', body: form, signal: AbortSignal.timeout(10_000) });
    if (res.status >= 500) return json(req, env, { error: 'try_again' }, 502);
    const r = (await res.json().catch(() => ({}))) as GumroadVerify;
    const outcome = gumroadOutcome(r, env.GUMROAD_PRODUCT_ID, max, env.GUMROAD_ALLOW_TEST === 'true');
    if (outcome !== 'ok') return json(req, env, { error: outcome }, outcome === 'invalid' ? 404 : 403);
    return json(req, env, { token: await issue(env, 'gumroad', raw.toUpperCase()) });
  }

  return json(req, env, { error: 'invalid' }, 400);
}

// ---------------------------------------------------------------- BorderPay

async function bp<T>(env: Env, path: string, init?: RequestInit): Promise<{ status: number; data: T | null }> {
  const res = await fetch(`${BORDERPAY_API}${path}`, {
    ...init,
    headers: { authorization: `Bearer ${env.BORDERPAY_API_KEY ?? ''}`, accept: 'application/json', 'content-type': 'application/json' },
    redirect: 'manual', // Workers support only follow|manual; a 3xx is treated as an error below
    signal: AbortSignal.timeout(15_000),
  });
  const data = (await res.json().catch(() => null)) as T | null;
  return { status: res.status, data };
}

async function createPayment(req: Request, env: Env): Promise<Response> {
  if (!borderpayMode(env.BORDERPAY_API_KEY)) return json(req, env, { error: 'not_configured' }, 503);
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  if (await limited(env, `create:${ip}`)) return json(req, env, { error: 'too_many_requests' }, 429);
  const amount = Number(env.PRICE_IDR);
  if (!Number.isSafeInteger(amount) || amount <= 0) return json(req, env, { error: 'not_configured' }, 503);

  const reference = crypto.randomUUID();
  const returnUrl = new URL(env.RETURN_URL);
  returnUrl.searchParams.set('bp', reference);
  const rec: PaymentRecord = { status: 'pending', amount, created: Date.now() };
  // Kept 30 days: long enough for a virtual account to be paid and the buyer to come back.
  await env.LICENSES.put(`bp:${reference}`, JSON.stringify(rec), { expirationTtl: 30 * 86400 });

  const r = await bp<{ pay_url?: string }>(env, '/payments', {
    method: 'POST',
    body: JSON.stringify({ amount, reference_id: reference, return_url: returnUrl.toString() }),
  });
  if (r.status < 200 || r.status >= 300) {
    console.error('borderpay create', r.status, JSON.stringify(r.data).slice(0, 300));
    return json(req, env, { error: 'gateway_error' }, 502);
  }
  return json(req, env, { reference, payUrl: payPageUrl(r.data, reference), amount });
}

/** Asks BorderPay about a payment and records it as paid (with its license) when it truly is. */
async function refresh(env: Env, reference: string): Promise<PaymentRecord | null> {
  const rec = await env.LICENSES.get<PaymentRecord>(`bp:${reference}`, 'json');
  if (!rec) return null;
  if (rec.status === 'paid' && rec.code) return rec;
  const r = await bp<BorderpayStatus>(env, `/payments/${encodeURIComponent(reference)}`);
  if (r.status === 404 || !r.data) return rec;
  if (borderpayPaid(r.data, reference, rec.amount)) {
    const code = await licenseCodeFor(reference, codeSecret(env));
    const lic = await env.LICENSES.get<LicenseRecord>(`lic:${code}`, 'json');
    if (!lic) await env.LICENSES.put(`lic:${code}`, JSON.stringify({ src: 'borderpay', ref: reference, uses: 0, created: Date.now() } satisfies LicenseRecord));
    const paid: PaymentRecord = { ...rec, status: 'paid', code, method: typeof r.data.method === 'string' ? r.data.method.slice(0, 30) : undefined };
    await env.LICENSES.put(`bp:${reference}`, JSON.stringify(paid));
    return paid;
  }
  if (r.data.status === 'expired' || r.data.status === 'failed') {
    const done: PaymentRecord = { ...rec, status: r.data.status };
    await env.LICENSES.put(`bp:${reference}`, JSON.stringify(done), { expirationTtl: 7 * 86400 });
    return done;
  }
  return rec;
}

async function paymentStatus(req: Request, env: Env): Promise<Response> {
  const ref = new URL(req.url).searchParams.get('ref') ?? '';
  if (!REFERENCE.test(ref)) return json(req, env, { error: 'invalid' }, 400);
  const ip = req.headers.get('cf-connecting-ip') ?? 'unknown';
  if (await limited(env, `status:${ip}`)) return json(req, env, { error: 'too_many_requests' }, 429);
  const rec = await refresh(env, ref);
  if (!rec) return json(req, env, { error: 'not_found' }, 404);
  if (rec.status !== 'paid' || !rec.code) return json(req, env, { status: rec.status });
  // The reference is a random UUID only the buyer's browser knows: it can fetch its code and a token.
  return json(req, env, { status: 'paid', code: rec.code, token: await issue(env, 'borderpay', rec.code) });
}

async function tokenOk(got: string | null, want: string | undefined): Promise<boolean> {
  if (!want || !got) return false;
  const [a, b] = await Promise.all([sha256Hex(got), sha256Hex(want)]);
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

async function webhook(req: Request, env: Env): Promise<Response> {
  if (!(await tokenOk(req.headers.get('x-borderpay-token'), env.BORDERPAY_WEBHOOK_TOKEN))) return new Response('unauthorized', { status: 401 });
  const body = await readJson<{ event?: unknown; mode?: unknown; data?: { reference_id?: unknown } }>(req, 100_000);
  if (!body) return new Response('bad body', { status: 400 });
  if (!modeOk(req.headers.get('x-borderpay-mode'), body.mode, borderpayMode(env.BORDERPAY_API_KEY))) return new Response('wrong mode', { status: 403 });
  const ref = typeof body.data?.reference_id === 'string' ? body.data.reference_id : '';
  if (!REFERENCE.test(ref)) return Response.json({ ok: true, ignored: true });
  try {
    // The body is only a hint: refresh() asks BorderPay itself and checks the amount.
    const rec = await refresh(env, ref);
    return Response.json({ ok: true, status: rec?.status ?? 'unknown' });
  } catch (e) {
    console.error('borderpay webhook', e);
    return Response.json({ error: 'retry' }, { status: 500 });
  }
}

// ------------------------------------------------------------------- router

export default {
  async fetch(req: Request, env: Env): Promise<Response> {
    const url = new URL(req.url);
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors(req, env) });
    try {
      if (req.method === 'POST' && url.pathname === '/v1/license') return await redeem(req, env);
      if (req.method === 'POST' && url.pathname === '/v1/borderpay/create') return await createPayment(req, env);
      if (req.method === 'GET' && url.pathname === '/v1/borderpay/status') return await paymentStatus(req, env);
      if (req.method === 'POST' && url.pathname === '/v1/borderpay/webhook') return await webhook(req, env);
      if (req.method === 'GET' && url.pathname === '/health') return Response.json({ ok: true, borderpay: borderpayMode(env.BORDERPAY_API_KEY) ?? 'off' });
      return json(req, env, { error: 'not_found' }, 404);
    } catch (e) {
      console.error(url.pathname, e);
      return json(req, env, { error: 'server_error' }, 500);
    }
  },
} satisfies ExportedHandler<Env>;
