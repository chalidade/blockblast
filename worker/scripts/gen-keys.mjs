// Makes the ES256 key pair for entitlement tokens. Run once:
//   node scripts/gen-keys.mjs
// It writes the private key to signing-key.private.json (gitignored) and prints the two public values.
// Then: npx wrangler secret put SIGNING_KEY < signing-key.private.json
// and put the public x / y into the game's .env.web as VITE_LICENSE_PUBKEY=x.y
import { writeFileSync, existsSync } from 'node:fs';

const out = new URL('../signing-key.private.json', import.meta.url);
if (existsSync(out)) {
  console.error('signing-key.private.json already exists; delete it first if you really want a new key (old tokens stop working).');
  process.exit(1);
}
const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
const priv = await crypto.subtle.exportKey('jwk', privateKey);
const pub = await crypto.subtle.exportKey('jwk', publicKey);
writeFileSync(out, JSON.stringify({ kty: priv.kty, crv: priv.crv, x: priv.x, y: priv.y, d: priv.d }), { mode: 0o600 });
console.log('Private key written to worker/signing-key.private.json (keep it secret, do not commit).');
console.log('\nAdd this line to .env.web in the game:\n');
console.log(`VITE_LICENSE_PUBKEY=${pub.x}.${pub.y}`);
