# Relay · Dellivery NDR Rescue

**[Open the live Relay desk](https://dellivery-ndr-rescue.solotunes2020.workers.dev/)** · [Health check](https://dellivery-ndr-rescue.solotunes2020.workers.dev/api/health) · Cloudflare Workers Free

A multilingual delivery recovery agent and operations desk for the India AI Open FDE Build pilot. Relay starts a browser chat from a non-delivery report (NDR), verifies the customer's choice, records it in the sandbox transport management system (TMS), and keeps a timeline for operators.

[Checks](https://github.com/Adwaithpv/dellivery-ndr-rescue/actions) · [Architecture](ARCHITECTURE.md) · [Discovery](docs/discovery.md) · [Test evidence](docs/evaluation.md) · [Walkthrough](docs/walkthrough.md)

## Review by requirement

| Requirement | Where to verify |
|---|---|
| M1 · Discovery | [Two-page discovery note](docs/discovery.md) |
| M2 · Integration | [Rate limit and recovery](src/tms.ts), [fault tests](tests/tms.test.ts), NDR feed page controls |
| M3 · Agent | [Turn handling](src/agent.ts), [language and intent](src/model.ts), [localized replies](src/messages.ts) |
| M4 · Write-back | Shipment details → Activity timeline and [independent TMS checks](scripts/smoke.ts) |
| M5 · Operations | Inbox → Filters, Customer view, Take over chat and Performance |
| M6 · Safety | [Opt-outs, masking, consent and operator tests](tests/agent.test.ts) |
| G1 and G2 | [Replay](scripts/replay.ts), Performance → Cost per rescue, [brand policies](src/agent.ts) |
| Bonus | Try steps 2 and 3 below on the live link |

## Try a rescue

The desk is for synthetic cases only. No sign-in or real phone number is needed. The shared sandbox is intentionally accessible to reviewers. Do not enter personal details. The inbox lists customers who expect an answer first, longest wait on top. **To call** follows, with silent customers ordered by failed attempts and then order value. In a case, **Play the customer** opens a sandbox composer for the customer’s side. **Customer view** opens the customer’s own page. Both use the same conversation engine.

1. Choose **New case** or open an existing shipment in **NDR feed**. Pick *Unreachable* and *Hinglish*. Try “kal subah” and then “Haan sahi hai”. If tomorrow is Sunday choose a permitted date. Verify the scheduled event under **Activity timeline**.
2. **Bonus · PIN serviceability.** Choose *Address issue* and *Tamil*. Enter “முகவரி தவறு. Flat 9, Orbit Lane, Metro அருகில், பின்கோடு 40002”. Try 999999, then 400021, then “ஆம், சரி”. Verify format rejection, serviceability rejection and one address update. The desk masks the street and PIN.
3. **Bonus · native scripts.** Choose Hindi, send “कल शाम को भेजिए” on a valid day, then “हाँ, सही है”. Both Hindi and Tamil have localized confirmation, error and success replies.
4. Open **Customer view** in a second tab. Take over from the desk. Send a desk message, reply from the customer tab and return to the assistant. Allow up to eight seconds for polling. STOP during takeover opts the shipment out. Refresh never sends a new greeting. To check operator coordination, open the same case in an independent browser session. After takeover, only the claiming session can send operator replies or release the chat for five minutes after its last operator message. Customer STOP overrides ownership immediately on processing.
5. Inspect **Performance** for the contact window, median time, rescue proxy, cost, returns, pending payment links and unresolved final-delivery data.

### Test a change of topic

Start any of the five reasons with synthetic details. Check **Activity timeline** after each confirmation.

| Failure reason | Try this detour | What Relay should do |
|---|---|---|
| Unreachable | Correct the address first | Keep the chat open for a delivery date and window. |
| Later delivery | Ask for a payment link | Keep payment pending. **Check payment** reads the shipment and never repeats the link write. |
| Address issue | Ask for tomorrow evening | Save the preference and verify the corrected address before offering **Book slot**. |
| Cash unavailable | Choose tomorrow evening and reply yes | Require **Cash ready** to book a cash delivery. A payment link alone leaves the case open. |
| Refused delivery | Request another attempt | Require **Accept delivery** for the proposed window. A confirmed return is a separate outcome. |

The sandbox API has no documented settlement control. If a test link stays pending, use the operator handoff to inspect the open case. Avoid paying anything.

## Local setup

Use Node.js 22.13+ and npm. Install dependencies with `npm ci`. Copy `.env.example` to `.dev.vars`. Configure two separate server secrets.

| Name | Value |
|---|---|
| TMS_KEY | Create a disposable tenant with `POST /v1/sandbox/tenants` on the [dashboard sandbox](https://d2fx6o52qv8n2b.cloudfront.net/) using a JSON object with a name. Keep the returned api_key private. |
| VAULT_SECRET | Random server-only string, e.g. a 32-byte hex secret generated locally. Keep it stable across deployments. |

Run `npm run dev` and open [the local desk](http://127.0.0.1:8787). Wrangler creates the SQLite tables on first use and persists them under the ignored .wrangler folder. No additional migrations, external language API or separate database process are required. Rebuild after web edits. The first feed page arrives asynchronously.

To work offline, run `npm run mock` in a second terminal. It serves made-up shipments from memory on port 8790 and resets when stopped. Add `TMS_BASE_URL=http://127.0.0.1:8790` to `.dev.vars` and use any text as TMS_KEY.

On Windows, a checkout in a deeply nested folder can make every API call return 503 because the local SQLite path is too long. Move the checkout or run `npx wrangler dev --persist-to C:/relay-state`.

| Command | Purpose |
|---|---|
| `npm run check` | Type check all source, tests and scripts |
| `npm test` | Run offline tests, including failure injection, time simulation and the Worker itself in the local Cloudflare runtime |
| `npm run replay -- path/to/sample_conversations.jsonl` | Run the official 300 conversations with a fixed clock and a simulated TMS |
| `npx tsx scripts/smoke.ts http://127.0.0.1:8787` | With TEST_TMS_KEY in the process environment, create six synthetic failures through the TMS and verify their actual timelines through both evaluator hooks |
| `npx tsx scripts/challenge-live.ts https://YOUR-WORKER` | Run [32 synthetic conversations](scripts/challenges.ts) outside the pilot pack. Use only your own trusted deployment and a disposable TEST_TMS_KEY. The runner creates records and verifies the shipment timelines. |
| `npm run mock` | Serve an in-memory TMS on port 8790 for offline work |
| `npm run build` | Produce deployable web assets |
| `npx wrangler deploy --dry-run` | Verify the Worker package after building |

The live challenges send your test key to the specified evaluator, so verify the URL first. They assume tomorrow is a service day in India and will stop before starting on Saturdays. To repeat selected cases, append their one-based numbers to the command. The runner paces requests to share the sandbox quota with the Worker. The offline suite uses a fixed Monday and makes no network calls.

Keep the [official archive](https://d2ufls9ug2ki79.cloudfront.net/uploaded/1797832543967-dellivery_pack_v1.zip) outside Git. The README in the archive included an older hostname. Use the configured dashboard URL. The replay runner sees reference labels only after executing the turns. Hidden tests are not available.

## Deployment

The public pilot uses a separate TMS tenant from the local evaluator tests. For an existing deployment, preserve its current Cloudflare secrets. Replacing the vault secret makes existing conversations unreadable. The first-deployment instructions below are for a new installation.

Deploy to a free Cloudflare Workers account using the SQLite Durable Object migration in `wrangler.jsonc`. Authenticate Wrangler, run `npm run build` and deploy the first time with `npx wrangler deploy --secrets-file .dev.vars`. Verify `/api/health` reports ok, demo and evaluation as true, then open the inbox once to start polling. Use `npm run deploy` for subsequent releases with the same stored secrets. Never commit .dev.vars or pack data. Maintain the public URL through 31 January 2027.

The configurable defaults are 30 minutes to a single reminder, 60 minutes to desk handoff, and zero incremental monthly hosting and message fees for the free synthetic pilot. Set MONTHLY_INR and MESSAGE_INR to measured costs for an operating estimate. No commercial inference API is used.

## Run it with real customers

The public demo leaves every setting below empty, so it behaves as an open sandbox. Set the first four as secrets with `npx wrangler secret put NAME`. The others are plain values in `wrangler.jsonc`.

| Name | What it turns on |
|---|---|
| DESK_OPERATORS | Desk sign-in. Write `Name=passphrase` pairs split by `;`, each passphrase at least 12 characters. Sign-in lasts 12 hours. The timeline names who acted. A customer link still opens its own chat, without the timeline. |
| ALERT_WEBHOOK | An https address that receives `{"text":"..."}` when contact runs late, the TMS is down for three minutes, a change is not saved, a message cannot be delivered or a setting is unusable. It sends counts only, once per problem. |
| SCAN_TOKEN | `POST /api/scans`, where the courier system reports how parcels ended. |
| CHANNEL_TOKEN | Shared token for the messaging gateway. |
| CHANNEL_URL | https address of the messaging gateway. Messaging stays off until desk sign-in is on too. |
| QUIET_HOURS | `21-9` holds first messages and reminders from 21:00 to 09:00 IST. The 30-minute target then starts at 09:00. Replies to a customer who writes at night still go out. |
| HOLDOUT_PERCENT | Share of new failures, up to 50, that stay on the old process. Keep it fixed during a pilot. |

Same-day slots close at 11:00, 15:00 and 18:00 IST. These hours are assumptions. Confirm them with the TMS team and change `lastBooking` in `src/fields.ts`.

**Final scans.** Send up to 1,000 at a time. The newest scan for a shipment wins, so repeats are safe.

```http
POST /api/scans
Authorization: Bearer <SCAN_TOKEN>
Content-Type: application/json

{"scans":[{"awb":"<awb>","result":"DELIVERED","at":"2026-12-29T10:30:00Z"}]}
```

`result` is `DELIVERED` or `RETURNED`. The answer counts accepted and ignored rows.

**Messaging gateway.** Relay posts each message to CHANNEL_URL with `id`, `awb`, `lang`, `kind`, `text` and, for messages that start a conversation, a `template` name such as `opening.fixpin`. The gateway finds the phone number for the shipment, because Relay does not store it. Any 2xx answer counts as accepted. Relay retries timeouts, 429 and 5xx with the same `Idempotency-Key`. The gateway reports back to `POST /api/channel` with the CHANNEL_TOKEN:

```json
{"type":"message","id":"<provider id>","awb":"<awb>","text":"Tomorrow morning"}
{"type":"receipt","id":"<Relay message id>","status":"delivered"}
```

STOP on one shipment silences every open shipment with the same phone number. Relay compares a keyed fingerprint of the number, not the number. No provider is connected yet, and this contract has only been tested against a simulated gateway.

### Evaluator interface

With EVAL_ENABLED set to true, requests are JSON POSTs without UI cookies. Only send disposable credentials to your own trusted deployment.

```http
POST /api/eval/conversations
Content-Type: application/json

{"awb":"<awb>","tms_api_key":"<sandbox key>"}
```

Returns `{"conversation_id":"<opaque id>","messages":[{"text":"..."}]}`.

```http
POST /api/eval/conversations/{id}/messages
Content-Type: application/json

{"text":"Tomorrow morning please"}
```

Returns `{"messages":[{"text":"..."}]}`. The handler awaits the TMS action on a confirmed change. A suppressed conversation returns an empty array. Missing shipments return 404. Evaluator sessions are separate from the public desk.

## Feature status

| Area | Implemented | Limits |
|---|---|---|
| Intake and write-back | Pagination, quota tracking, jitter, reconciliation, all five actions and persistent workflow timeline | Polling only. Older imports are available for manual contact. |
| Conversation | Four languages, partial fields, consent, one reminder, handoff, refusal, abuse, opt-out, controlled templates | Local model with bounded coverage. Web chat unless a messaging gateway is connected. |
| Desk | Waiting-first inbox, search, filters, takeover, customer tab, metrics and cost | The public demo is shared and has no sign-in. One access level. No outbound voice. |
| Pilot controls | Desk sign-in, quiet hours, alerts, final scans, comparison group and a messaging gateway contract | All off in the public demo. No provider, scan source or alert room is connected yet. |
| Evaluation | Automated replay, fault tests, exact hooks, live smoke script | Published examples cannot predict the private score. |
| Brand policies | Per-brand tone, enabled locales and action allowlist in src/agent.ts | All ten pilot brands initially support all actions and locales. |

## AI usage log

OpenAI Codex assisted with reviewing the client material, analyzing examples, planning, writing the application and documentation, running tests, debugging and packaging. Claude Code assisted with the later desk redesign, the phrase coverage in `tests/desk.test.ts`, the mock TMS and the pilot controls, using design drafts from Superdesign. The runtime uses a local character-trigram nearest-neighbour classifier, deterministic policy checks and reviewed response templates. It does not send the transcript to an external LLM. See [walkthrough preparation](docs/walkthrough.md) for code paths to review and limitations. No claim of independent human verification is made here.
