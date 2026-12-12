# Gemini AI Automation

Optional generative replies for **Baileys / whatsapp-web.js sessions** and **Meta WhatsApp Cloud API**, using a shared Gemini engine (`@google/genai`).

Disabled by default. Does not replace rule-based `automation_rules`.

## Environment variables

| Variable | Default | Purpose |
| --- | --- | --- |
| `GEMINI_AI_ENABLED` | `false` | Master switch (`true` to allow AI) |
| `GEMINI_API_KEY` | — | Google AI Studio API key (server only) |
| `GEMINI_MODEL` | `gemini-3.8-flash` | Default model id (stable Flash; alt: `gemini-3.5-flash-lite`) |
| `GEMINI_REQUEST_TIMEOUT_MS` | `20000` | Per-request timeout |
| `GEMINI_MAX_OUTPUT_TOKENS` | `1024` | Max output tokens |
| `GEMINI_MAX_REQUESTS_PER_MINUTE` | `30` | Global rate limit |
| `GEMINI_MAX_CONCURRENT` | `2` | Max in-flight Gemini calls |

Never put real keys in git. The dashboard never displays the API key.

## Dashboard

Admin → **AI Automation** (`/gemini-ai`):

- Connection picker (`cloud:default` or `session:<id>`)
- Enable per connection, model, instructions, fallback, priority vs rules
- Knowledge base, test prompt (uses dedicated `gemini-dashboard-test` conversation; records usage + turns; never sends WhatsApp), usage counters/recent events (last 24h), handover, recent turns
- Human takeover / pause stops automatic AI (and Baileys automation rules) for that customer only

## Reply priority

| Value | Behaviour |
| --- | --- |
| `rules_then_ai` | Existing automation rules first; Gemini if no rule replied |
| `ai_then_rules` | Gemini first; rules if AI did not reply |
| `rules_only` | Rules only |
| `ai_only` | Gemini only |

An in-process claim lock prevents duplicate replies for the same inbound WhatsApp message id.

## AJ ACADEMY (Render) setup

1. On **aj-academy-whatsapp-cloud** only, add `GEMINI_AI_ENABLED=true`, `GEMINI_API_KEY`, and preferably `GEMINI_MODEL=gemini-3.8-flash` (cost alternative: `gemini-3.5-flash-lite`). Do **not** use `gemini-2.0-flash` (shut down 2026-06-01).
2. Redeploy and wait until Live (migration `1796000000000-AddGeminiAiAutomation` creates AI tables).
3. Log in → **AI Automation** → select connection → enable → set/override model if needed → add knowledge → Save → Run test.
4. For Baileys: keep a READY session. For Cloud: configure `WHATSAPP_CLOUD_API_*` and Meta webhooks as in `docs/32-whatsapp-cloud-api.md`.
5. Leave `GEMINI_AI_ENABLED=false` (or unset) until ready — normal WhatsApp messaging and automation rules continue unchanged.

Do not run the same phone number on Baileys and Cloud API at once unless Meta explicitly supports that for your account.
