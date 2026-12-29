# Relay architecture

One deployment contains a static React client and a TypeScript Worker. The Worker routes API calls to a SQLite-backed Durable Object. A single writer per credential keeps idempotency, the shared rate limiter and reminder scheduling in the same place. This is a synthetic logistics pilot.

```mermaid
flowchart LR
  chat[Customer chat] --> api[Worker routes]
  ops[Ops inbox] --> api
  eval[Evaluation hooks] --> api
  api -->|demo| demo[Demo desk]
  api -->|key digest| isolated[Isolated evaluation desk]
  demo --> agent[Agent and policy]
  isolated --> agent
  agent -->|structured action| db[(Encrypted case and intent)]
  db --> tms[TMS client]
  tms -->|read or write with key| host[Dellivery sandbox]
  host -->|receipt or reconciliation| db
  db -->|masked view| ops
  demo -->|alarm| intake[Open NDR pages]
  intake --> host
```

The desk and storage in the diagram are instantiated separately in each workspace. Only the synthetic demo workspace is readable in the inbox. Evaluation cases are accessible through the opaque conversation handle and the required hooks only.

## A single confirmed change

1. `src/worker.ts` chooses a workspace. The evaluator's bearer key is supplied on the first call. Read the NDR by AWB and check the shipment's active and opt-out state. Never trust the courier's free-text remark over the structured code. `clue` in `src/clarify.ts` reduces a remark to one of four known meanings that agree with the code. It only changes the question asked, and the remark itself is not stored.
2. `begin` in `src/agent.ts` renders a reason-specific opening. Without a language preference, offer all four choices. Each meaningful turn can update the language.
3. `src/model.ts` implements local nearest-neighbour classification over sets of character trigrams. Each candidate score is the cosine of two binary feature vectors. The nearest example needs 0.44 similarity to vote. This is similarity, not calibrated probability. Locale cues and explicit policies handle opt-out, abuse and concessions before semantic routing. The agent cannot execute arbitrary model output.
4. `src/fields.ts` retains partial fields across turns. Dates are calendar days in IST and exclude Sundays. Same-day slots close at the hours in `lastBooking`, checked when offering a slot and again when the customer says yes. An address needs a numbered line, landmark, city and six-digit serviceable PIN. The TMS checks validity and serviceability separately. It does not supply a city. Reuse the current city unless a recognized new one is supplied. Escalate ambiguous cases.
5. A proposal has a version, one UUID and fixed fields. Only an affirmative reply to the current proposal can commit. Corrections invalidate stale consent. STOP takes precedence over ownership and consent.
6. `Agent.apply` checkpoints the encrypted action **before** network I/O. The actor serializes same-conversation requests across awaits. A duplicate confirmation sees the terminal or pending state. A restart reloads the checkpoint. The alarm reconciles stale attempts.
7. Before a new change, read the shipment again. An external opt-out suppresses the reply. A closed shipment or pre-existing matching change goes to review to avoid claiming another actor’s work. STOP goes directly to the opt-out endpoint. The sandbox has no conditional version check, so another writer could still change state between the read and the POST. `src/tms.ts` sends the same body and Idempotency-Key on replay. After a lost response, read the shipment first. Verify the slot and date, changed address, payment state, RTO state or suppression flag. A match completes the intent without a second POST. On incompatible terminal state, stop and let the desk investigate.
8. Record masked evidence, then return the new replies. A 422 can trigger correction. Exhausted network retries are explicitly pending and eligible for reconciliation. There is no false success message. An already-dispatched request cannot be recalled by a later STOP.

## Missing address and delivery preferences

An address failure stays open when a customer asks for a different time. The agent saves a tentative window, collects the complete address, checks the PIN and asks for confirmation. Only a verified address update can unlock a new booking. The second prompt requires the localized “Book slot” command so a repeated address confirmation cannot schedule a courier. Exact arrival times are outside the sandbox contract.

Older address failures marked resolved solely by a reattempt appear as open in the desk. Their existing booking is preserved. The repair path permits an address POST only if a fresh read matches the previously booked date and slot. A conflicting state requires desk review.

## Changes of mind and mixed requests

The turn handler checks explicit opt-outs and desk ownership before routing. It normalizes native digits, screens for sensitive codes and evaluates conditions, conflicting choices and negations with `src/clarify.ts`. A conditional answer withdraws the current proposal. A customer who reports an earlier payment without a matching link is referred to the desk for verification. An explicit opt-out at the end of an otherwise affirmative response takes priority.

When a correction names a different house, the previous landmark and PIN must be supplied again. If one message requests both an address update and a payment link, the address goes first. After a verified update, the assistant requests separate localized consent for the link. A repeated yes cannot issue it. No model score can grant consent.

These rules cover tested patterns in English, Hindi, Tamil and common transliterations. Novel code-switching, indirect speech and unusual address formats can still require a human decision.

## Deciding when a case can close

A verified address update completes an address failure with no outstanding delivery request. In the other four scenarios the agent returns to the original question or proposes the saved window. Once a customer starts correcting an address, an incomplete correction blocks scheduling across all five reasons.

The agent ties specific booking consent to the current intent key. A changed proposal gets a new key. The customer must acknowledge cash readiness for COD retries and parcel acceptance for retries after refusal. A previously refused parcel also requires explicit acceptance before proposing a payment link. The shipment check blocks an unsettled payment before posting a booking. Confirmed returns, customer opt-outs and policy-driven closures remain distinct outcomes.

A payment link records a pending payment and leaves the composer usable. The agent checks the TMS on a status request and rechecks payment mode before a subsequent prepaid booking. A customer claim of payment cannot settle it. Older link-only cases and unrelated address-only completions reopen on read. Historical cash or refusal bookings without recorded specific consent go to the desk for review. Reading old cases never replays TMS writes.

## Storage within each Durable Object

| Table | Key and contents |
|---|---|
| settings | Rolling request timestamps, cooldown, poll cursor, sync state. Evaluator credential sealed separately, expiry renewed on a successful start. |
| feed | NDR ID, AWB, attempt timestamp and a minimal projection of reason, brand, city and language. No names, phone numbers or original addresses. |
| outreach | One row per NDR awaiting outreach, with attempt and retry times and a minimal projection that excludes phone, customer name and street. |
| cases | Opaque ID, unique NDR ID, AWB, update and next due times, limited summary and encrypted JSON. The sealed snapshot contains messages, timeline, address fields, ownership phase, reminder state and pending action. |
| cohort | AWB, group (Relay or comparison) and failure time, written when a new failure is first seen. |
| scans | AWB, final result and time from the courier. |
| outbox | One row per outgoing message with status and retry time. The sealed text is erased once the gateway accepts it. |
| inbound, contacts, suppressed | Digests of provider event IDs, keyed fingerprints of phone numbers per case, and fingerprints that said STOP. Filled only while messaging is on. |

AES-256-GCM uses a random IV per write and a key derived from a deployment secret. A credential digest routes evaluator traffic, and a random UUID distinguishes individual conversations. Do not rotate the vault secret without migrating or discarding existing test state. The evaluator workspace is cleared after 24 hours of inactivity since its most recent valid start. The demo is persistent. Opt-out is per shipment in the sandbox because generated shipments reuse the same synthetic phone number. With messaging on it covers every shipment with that number.

## Pilot controls

`src/policy.ts` holds the client's rules as pure functions: quiet hours, contact deadline, group assignment, return rate and alerts. Settings never apply to evaluator sessions. An unreadable QUIET_HOURS holds messages and raises an alert, because sending at the wrong hour is the worse mistake.

`src/access.ts` signs a 12-hour cookie tied to the operator's current passphrase, so removing a person ends their session. Ten wrong tries from one address block it for 15 minutes. Without a session the API serves only a single chat by its random ID, with the timeline, order value and claim details removed. With messaging on, the desk cannot answer in the customer's name.

`src/channel.ts` defines the gateway contract. A message enters the outbox in the same write as the case that produced it, so a restart cannot lose or repeat it. Order is kept within a chat. STOP deletes queued messages, sends one confirmation, then stops the person's other open shipments and records each opt-out in the TMS. A message already accepted by the gateway cannot be recalled.

The comparison uses groups assigned before contact, so parcels that were already closed or never answered still count. Assignment hashes the shipment number, and a second failure stays in its group.

## Polling, capacity and failure budget

The demo starts its alarm on first access. It fetches one 50-row page about every 12 seconds and follows next_page until null. It waits a minute between sweeps. The unique NDR index absorbs overlap. New records enter a persistent outreach queue. Each alarm processes up to three due jobs, oldest first, independently of the current poll page. Failed checks retry after a minute. Older imports remain available on the paginated feed. The Performance screen displays the SLA cohort start and excludes historical imports from its contact window. The denominator includes newly detected cases still in the queue. With 40 pages the nominal sweep is around nine minutes. Under a large burst, quota pressure or an outage, contact within 30 minutes is a target, not a guarantee.

Per workspace the rolling window admits 28 requests/minute against a limit of 30. Retries use jitter and exponential delay. Retry-After pauses the credential. Reads and writes use up to three tries per operation. Uncertain mutations retry on the alarm with a bounded number of application rounds, then require review. A desk retry keeps the original key. Keep evaluator keys separate from the demo tenant to avoid shared upstream quota.

`attention` in `src/metrics.ts` decides whether a case is waiting on a person and since when: a handoff, a silent customer, a fresh takeover, an unanswered customer reply, or a write that used up its retries. The inbox sorts that group by wait. `answerOrder` and `callOrder` sort the two groups. `stage` maps a case to the five stops on the route line. The client lives in `web/`: `app.tsx` holds the shell and inbox, `case.tsx` the conversation, `views.tsx` the feed, Performance and New case, `brand.tsx` the customer page colours and truck, and `lib.ts` the wording and API calls. `web/public/_headers` sets the content security policy for the static pages.

The browser generates a random session identifier and sends it in `X-Desk-Session`. The encrypted case stores a digest and five-minute expiry after takeover or a desk reply. A concurrent operator receives HTTP 409 while the claim is active. An expired claim leaves automation paused until a desk release. This prevents accidental cross-talk on the shared demo. It provides no identity verification. With desk sign-in on, the claim belongs to the named operator instead.

Before operator sends and reminders, check that the shipment is still open and unsuppressed. Defer the reminder if the read fails. Silence triggers one reminder at 30 minutes and a handoff at 60 minutes. A late customer message resumes the assistant after a shipment check if nobody claimed or answered that timeout. A deliberate takeover or request for a person stays paused. In the simulator the customer can explicitly return to the assistant after the operator claim expires. This checks shipment status and requires a new message, without replaying earlier consent. A customer reply cancels the initial silence timer. Operator takeover prevents new automated replies and invalidates outstanding proposals. A release needs fresh confirmation. Each case's visible ledger contains workflow decisions and verified mutation names. It never copies raw TMS timeline details, which can contain addresses or payment links.

## Trade-offs and limits

- The first plan used PostgreSQL and a separate server. Durable Objects provide one durable writer and timers per sandbox credential without a continuously running server. The cost is platform dependence. A large fleet would need partitioned queues, reporting tables and metrics exports.
- A local classifier avoids sending addresses to third-party models. It has less coverage of novel idioms, sarcasm and complex multi-intent messages. Ask follow-ups and use human review. The agent never initiates a phone call.
- The dashboard is a shared synthetic demo with no real customer login. Do not put live customer data into it. Before a real launch turn on the pilot controls and add tenant-level authorization, access levels, retention controls and independent access logs. A customer link is a random ID, so anyone it is forwarded to can open that chat.
- Public web chat delivery is a recorded message available to the browser. Real delivery receipts need a messaging gateway. Estimates and attempted actions must remain separate from realized delivery outcomes.
