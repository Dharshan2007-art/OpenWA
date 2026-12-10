# WhatsApp Cloud API (Meta Official)

OpenWA supports the **official Meta WhatsApp Cloud API** alongside the existing **Baileys** and **whatsapp-web.js** engines. The Cloud API integration is optional, disabled by default, and does not replace or migrate unofficial sessions.

## Architecture

| Surface | Path | Auth |
| --- | --- | --- |
| Meta webhook verification | `GET /api/whatsapp-cloud/webhook` | Public — `hub.verify_token` |
| Meta webhook events | `POST /api/whatsapp-cloud/webhook` | Public — `X-Hub-Signature-256` (App Secret) |
| Status (secrets redacted) | `GET /api/whatsapp-cloud/status` | Admin + unscoped API key / dashboard session |
| Connection test | `POST /api/whatsapp-cloud/test-connection` | Admin + unscoped |
| Send text / template / media | `POST /api/whatsapp-cloud/messages/*` | Operator+ + unscoped |

This is **not** the same as:

- OpenWA outbound webhooks (`/api/sessions/:sessionId/webhooks`) — OpenWA → your URL
- Integration Fabric ingress (`/api/ingress/...`) — third-party plugin webhooks

Inbound Cloud API events are acknowledged quickly; heavier work runs asynchronously. Dedup uses `whatsapp_cloud_webhook_events` (message id / status id+status+timestamp). Message bodies are not stored or logged.

```
Meta Graph / Webhooks  →  /api/whatsapp-cloud/webhook  →  signature verify → dedup → audit
OpenWA admin / dashboard →  /api/whatsapp-cloud/*       →  Graph API send / status
Baileys / wwebjs         →  unchanged session engines
```

## Environment variables

Configure on the **host** (Render Environment, Docker Compose, or process env). Do **not** commit real values. The dashboard does not store these secrets.

| Variable | Required when enabled | Purpose |
| --- | --- | --- |
| `WHATSAPP_CLOUD_API_ENABLED` | — | `true` to enable (default off) |
| `WHATSAPP_CLOUD_API_VERSION` | no | Graph version, e.g. `v22.0` |
| `WHATSAPP_CLOUD_API_ACCESS_TOKEN` | yes | System User / permanent token |
| `WHATSAPP_CLOUD_API_PHONE_NUMBER_ID` | yes | From Meta WhatsApp → API Setup |
| `WHATSAPP_CLOUD_API_BUSINESS_ACCOUNT_ID` | no | WABA id (shown masked in UI) |
| `WHATSAPP_CLOUD_API_APP_SECRET` | yes | App Secret for signature verify |
| `WHATSAPP_CLOUD_API_VERIFY_TOKEN` | yes | Arbitrary string you choose for GET verify |

When `WHATSAPP_CLOUD_API_ENABLED=true`, boot fails if required secrets are missing.

### Render

1. Open the OpenWA **backend** service on Render.
2. **Environment** → add the variables above (start with `WHATSAPP_CLOUD_API_ENABLED=false` until Meta setup is ready).
3. Redeploy / restart so Nest reloads env.
4. Set `BASE_URL` to the public HTTPS origin (used for the Callback URL hint).

### Vercel (dashboard)

No Cloud API secrets belong on Vercel. The dashboard only calls `/api/whatsapp-cloud/status` (and related management routes) through the existing API proxy to Render.

## Meta Developer Dashboard setup

These steps happen in Meta’s UI, not in OpenWA code:

1. Create or open a [Meta Developer App](https://developers.facebook.com/).
2. Add the **WhatsApp** product.
3. Complete Business verification if Meta requires it for your use case.
4. In **WhatsApp → API Setup**, copy **Phone number ID** (and WABA id if shown).
5. Create a **System User** token with `whatsapp_business_messaging` and `whatsapp_business_management` (or use a long-lived token Meta documents for your app type).
6. Copy the **App Secret** from App Settings → Basic.
7. Choose a Verify Token string and set it as `WHATSAPP_CLOUD_API_VERIFY_TOKEN`.
8. Webhook Callback URL: `https://<your-openwa-host>/api/whatsapp-cloud/webhook`
9. Subscribe to the **`messages`** field (covers inbound messages and status updates: sent / delivered / read / failed).

## Testing the integration

1. With Cloud API disabled, OpenWA starts normally; status shows disabled.
2. After env is set and enabled, open Dashboard → **Cloud API** (admin).
3. Confirm Callback URL, masked IDs, and “configured” pills.
4. In Meta, click **Verify and save** on the webhook — OpenWA returns `hub.challenge` as plain text.
5. Use **Test connection** in the dashboard (calls Graph for the phone number metadata). Do not send live messages to real recipients without operator approval.
6. Invalid `X-Hub-Signature-256` on POST must return **401**.

## Coexistence / Embedded Signup / existing numbers

Meta’s **WhatsApp Coexistence** and **Embedded Signup** flows can allow an eligible Business App number to use Cloud API without fully abandoning the mobile app — **only when Meta eligibility and partner enablement apply**.

OpenWA:

- Does **not** automatically unregister or migrate an existing Business App number.
- Does **not** claim Coexistence works until you complete Meta’s onboarding for an eligible number.
- Warns operators **not** to run the same number simultaneously on Baileys / whatsapp-web.js and Cloud API.

Remaining Meta-side requirements typically include: Business verification, correct app permissions, Embedded Signup configuration, and (where required) Solution Partner / Tech Provider enablement. See Meta’s current WhatsApp Cloud API and Coexistence documentation.

## API examples

```bash
# Status (secrets redacted)
curl -s -H "X-API-Key: $OPENWA_KEY" "$BASE/api/whatsapp-cloud/status"

# Send text (OPERATOR+)
curl -s -X POST -H "X-API-Key: $OPENWA_KEY" -H "Content-Type: application/json" \
  -d '{"to":"15551234567","body":"Hello from Cloud API"}' \
  "$BASE/api/whatsapp-cloud/messages/text"

# Send template
curl -s -X POST -H "X-API-Key: $OPENWA_KEY" -H "Content-Type: application/json" \
  -d '{"to":"15551234567","name":"hello_world","language":{"code":"en_US"}}' \
  "$BASE/api/whatsapp-cloud/messages/template"
```

## Troubleshooting

| Symptom | Likely cause |
| --- | --- |
| Boot error requiring `WHATSAPP_CLOUD_*` | Enabled without secrets |
| GET verify returns 403 | Verify token mismatch or wrong `hub.mode` |
| POST returns 401 | App Secret wrong, or proxy altered the raw body |
| Send returns 401/WHATSAPP_CLOUD_TOKEN_INVALID | Expired or insufficient access token |
| Send returns 429 | Meta rate limit — client retries transiently, then fails |
| Dashboard shows disabled | `WHATSAPP_CLOUD_API_ENABLED` not `true` on Render |

## Security notes

- Signature verification uses HMAC-SHA256 over the **exact raw body** and constant-time compare.
- Status and dashboard responses never include access tokens, app secrets, or verify tokens.
- Logs and audit rows avoid message bodies and full phone numbers (suffix / type only).
- Public endpoints are only the Meta callback pair; management routes require unscoped keys.
