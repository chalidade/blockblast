# covatom-pay

Cloudflare Worker for web purchases on play.covatom.com. It handles two payment routes:

- Gumroad (card and PayPal). It verifies the license key the buyer gets by email.
- BorderPay (QRIS, virtual accounts and e-wallets). It creates the payment, confirms it with BorderPay, and issues an `NB-` code.

In both cases the Worker answers with an ES256-signed token. The game checks that token against the public key in `.env.web`. The free Workers plan is enough.

| Endpoint | What it does |
| --- | --- |
| `POST /v1/license` `{key}` | Takes a Gumroad key or an NB- code and returns a token. Each key works on up to 5 devices (`MAX_DEVICES`). |
| `POST /v1/borderpay/create` | Creates a payment. The price comes from `PRICE_IDR` on the server, never from the browser. |
| `GET /v1/borderpay/status?ref=` | Asks BorderPay for the payment status. When it is paid for exactly `PRICE_IDR`, the answer includes the code and a token. |
| `POST /v1/borderpay/webhook` | Receives BorderPay notifications. The `x-borderpay-token` header and the mode must match, and the payment is fetched again from BorderPay before anything is unlocked. |
| `GET /health` | Shows whether BorderPay is configured. |

## Setup (once)

Run everything from `worker/` with `npm install` done.

1. Gumroad.
   - Create a product named "Neon Blocks Supporter Pack" priced at $4.99.
   - In Content, turn on "Generate a unique license key per sale".
   - Copy the product ID: product page → ⋯ → License key section. Put it in `GUMROAD_PRODUCT_ID` in `wrangler.toml`.
2. Cloudflare.
   - `npx wrangler login`
   - `npx wrangler kv namespace create LICENSES`, then paste the id into `wrangler.toml`.
3. Signing key.
   - `npm run keys` writes `signing-key.private.json` (gitignored) and prints `VITE_LICENSE_PUBKEY=…`.
   - `npx wrangler secret put SIGNING_KEY < signing-key.private.json`
   - Keep that file somewhere safe, such as a password manager, then delete it. A new key invalidates every token already issued.
4. BorderPay. In your project (Test mode first):
   - Create an API key, then run `npx wrangler secret put BORDERPAY_API_KEY` (`bp_test_…`, later `bp_live_…`).
   - Webhook URL: `https://covatom-pay.<you>.workers.dev/v1/borderpay/webhook`
   - Run `npx wrangler secret put BORDERPAY_WEBHOOK_TOKEN` and enter the verification token shown there.
5. Deploy and check.
   - `npm run deploy`
   - `curl https://covatom-pay.<you>.workers.dev/health` should show `"borderpay":"test"`.
6. Game.
   - In `../.env.web`, set `VITE_PAY_API` to the Worker URL, add the printed `VITE_LICENSE_PUBKEY`, and set `VITE_GUMROAD_URL` to the product URL.
   - Push. Pages and the portal rebuild by themselves.

To test with Gumroad test purchases, set `GUMROAD_ALLOW_TEST = "true"`. Set it back to `"false"` before going live.

## Support

- Revoke an NB- code: `npx wrangler kv key get --binding LICENSES --remote "lic:NB-…"`. Put the value back with `"revoked":true`.
- Gumroad refunds stop working on their own the next time the key is activated.
- Raise a buyer's device count: edit `uses` in the same record.
