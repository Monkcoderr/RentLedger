# Deploy FlatLedger to Cloudflare Workers + D1

FlatLedger can run on the Cloudflare free plan. Review Cloudflare's current free-tier limits before production use.

## Prerequisites

- Node.js 22 or newer
- A Cloudflare account
- This repository checked out locally

## First deployment

```powershell
npm ci
npx wrangler login
npx wrangler d1 create flatledger-db
```

Copy the `database_id` printed by Wrangler into the `d1_databases[0].database_id` field in `wrangler.jsonc`. Keep the binding and database name unchanged:

```json
{
  "binding": "DB",
  "database_name": "flatledger-db",
  "database_id": "PASTE-CLOUDFLARE-DATABASE-ID-HERE"
}
```

Apply every migration to the remote database:

```powershell
npx wrangler d1 migrations apply flatledger-db --remote
```

Create a random session secret of at least 32 bytes and store it as a Worker secret. Do not put the value in source control:

```powershell
npx wrangler secret put SESSION_SECRET
```

Generate a P-256 VAPID key pair with Node.js from PowerShell. The generated keys remain only in the current shell session:

```powershell
$vapid = node -e "const {generateKeyPairSync}=require('node:crypto'); const {publicKey,privateKey}=generateKeyPairSync('ec',{namedCurve:'prime256v1'}); const pub=publicKey.export({format:'jwk'}), priv=privateKey.export({format:'jwk'}); console.log(JSON.stringify({publicKey:Buffer.concat([Buffer.from([4]),Buffer.from(pub.x,'base64url'),Buffer.from(pub.y,'base64url')]).toString('base64url'),privateKey:priv.d}))" | ConvertFrom-Json; $VAPID_PUBLIC_KEY = $vapid.publicKey; $VAPID_PRIVATE_KEY = $vapid.privateKey
```

Then set the three Worker secrets with these exact commands:

```powershell
$VAPID_PUBLIC_KEY | npx wrangler secret put VAPID_PUBLIC_KEY
$VAPID_PRIVATE_KEY | npx wrangler secret put VAPID_PRIVATE_KEY
'mailto:admin@flatledger.local' | npx wrangler secret put VAPID_SUBJECT
```

Use an email address you monitor for `VAPID_SUBJECT` in production. For local development, copy `.dev.vars.example` to `.dev.vars` and place the same URL-safe keys there.

Build and deploy:

```powershell
npm run deploy
```

Open the `workers.dev` URL printed by Wrangler. On the first visit, create the owner PIN.

## Updating production

Back up the ledger from **Settings → Download JSON Backup**, then run:

```powershell
npm ci
npx wrangler d1 migrations apply flatledger-db --remote
npm run deploy
```

Never run local migrations against production by mistake. Confirm that Wrangler says `Resource location: remote` before approving a production migration.

## Install on Android

1. Open the deployed HTTPS URL in Android Chrome.
2. Open Chrome's menu.
3. Choose **Install app** or **Add to Home screen**.
4. Launch FlatLedger from the installed icon.

The app uses local `192x192` and `512x512` maskable PNG icons and works as a standalone PWA.

## Production checklist

- `SESSION_SECRET` exists only in Cloudflare secrets.
- `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` exist only in Cloudflare secrets.
- The D1 `database_id` is the production database ID.
- All remote migrations report applied.
- Login, CSV export, JSON backup, restore preview, and PIN change have been tested.
- A recent JSON backup is stored outside Cloudflare, such as Google Drive.
- The Worker URL uses HTTPS and no custom proxy strips `Origin`, `Sec-Fetch-Site`, or security headers.
