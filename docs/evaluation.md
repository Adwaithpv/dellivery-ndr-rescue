# Evaluation record · 21 December 2026

## Pilot replay

The supplied sample contains 300 conversations, 499 customer turns and 130 distinct turn sequences including silence. The simulator starts on Monday 21 December at 10:00 IST to avoid accidental Sunday conflicts in the baseline. The local classifier and actual agent process each turn. A simulated TMS captures writes. The scorer checks outcome, count, language, absence of premature writes, expected slot or address fields, PIN corrections, opt-out silence and reminder behavior. These results are in-sample.

| Language | Passed / total |
|---|---:|
| English | 94 / 94 |
| Hinglish | 88 / 88 |
| Hindi | 69 / 69 |
| Tamil | 49 / 49 |
| **All** | **300 / 300** |

| Result | Correct |
|---|---:|
| Reattempt | 97 |
| Address update | 55 |
| Prepaid link | 31 |
| RTO | 26 |
| No reply | 21 |
| Close politely | 20 |
| Redirect | 18 |
| No promise | 17 |
| Opt out | 15 |

## Fault and behavior tests

The automated suite covers Unicode phrases, consent, 429 cooldown, permanent validation failure, a successful write with a lost response, restart recovery, overlapping pagination, opt-out, negative replies, stale proposals, date expiry, IST midnight, Sunday exclusions, operator handoff and cost/metric denominators. Run `npm test` for the current count. Simulated loss is deliberately reproducible. Do not induce load failures on the hosted TMS.

## Real API results

The local Worker and the [public deployment](https://dellivery-ndr-rescue.solotunes2020.workers.dev/) both passed the six scenarios below. The smoke test sent JSON POSTs to `/api/eval/conversations` and `/api/eval/conversations/{id}/messages` without a browser login. It read each resulting shipment timeline independently from the dashboard sandbox. No credentials or raw profiles are included below.

| Flow | Verified effect after the initial failure |
|---|---|
| Hinglish booking, duplicate confirmation | One REATTEMPT_SCHEDULED, matching date |
| Tamil correction after malformed and unsupported PIN | One ADDRESS_UPDATED, final PIN and landmark matched |
| Hindi payment switch | One PAYMENT_LINK_SENT |
| English confirmed refusal | One RTO_CONFIRMED |
| STOP and another turn | One CUSTOMER_OPTED_OUT, suppression flag true and no subsequent reply |
| Request for a discount | Zero mutations |

The browser test verified taking ownership, sending a desk reply, releasing the conversation and checking all four performance targets. The sandbox can keep an NDR open after address, payment or opt-out changes. A shipment update is not proof of delivery. No four-week business improvement or hidden-test score is claimed.

### Public release checks

Tested on 21 December 2026 with application commit `b7e06d8` and Cloudflare Worker version `c9acd2bd-30c8-4d0a-b9e6-0ec8f4959ff9`. All 59 automated tests passed before deployment.

- Anonymous HTTPS returned 200 for the root page, JavaScript, CSS, icon, health, inbox and NDR feed. Invalid start requests returned 400 and an unknown conversation returned 404.
- Two browser windows showed the same Hindi conversation. An operator took over, replied and released the chat. The customer confirmed the next morning. An independent shipment read verified the date, slot and a single reattempt event.
- A separate test repeated the start request, obtained the same conversation ID, then sent two simultaneous confirmations. One reply contained a receipt, the other was empty, and exactly one reattempt appeared on the TMS timeline.
- The evaluator used a different tenant from the demo. Its test AWB stayed outside the public inbox. Starting that AWB with the demo credential and opening the evaluation ID through the public case endpoint both returned 404.

### Round 2 audit follow-up

On 21 December 2026, application commit `44e78ab` was deployed as Worker version `26d471fe-654a-4510-8343-d03b53daceac`. All 71 automated tests passed. The local replay passed 300 of 300 supplied cases using the simulator and a Monday IST reference date. This measures the published examples only.

All six live evaluator scenarios passed against the sandbox. Duplicate confirmation, Tamil PIN correction, Hindi prepaid conversion, return and opt-out each produced one expected TMS event. Declining a discount produced none. Invalid requests returned 400 and an unknown conversation returned 404.

Live regression checks verified that declining prepaid while requesting tomorrow evening proposed a reattempt, and changing afternoon to evening updated the proposal before confirmation. The second NDR page returned different records. Four observed silent cases older than 30 minutes had a greeting and one reminder each. This sample does not establish capacity under a burst or eventual delivery outcomes.

### Pre-submission verification · 21 December 2026

Application commit `08cf508` is deployed as Cloudflare version `6f89593b-49c0-40af-9f42-c479291f2ec0`. [CI passed](https://github.com/Adwaithpv/dellivery-ndr-rescue/actions/runs/50775316590). Local verification passed type checking, production build, 92 tests and the same 300 in-sample pilot replays.

- All six evaluator scenarios above passed again. Independent shipment reads confirmed one event for each intended change and zero for a discount request.
- A repeated start and two simultaneous confirmations produced one conversation, one receipt and one matching shipment event. A different tenant could not retrieve the test shipment. Public assets, health, pagination and invalid-input responses passed.
- Two independent desk sessions attempted to reply and release. The second received 409 for both. The owner could send and release. STOP during takeover blocked subsequent operator sends. Twelve simultaneous customer turns after STOP left the transcript unchanged.
- A separate synthetic shipment was opted out directly in the sandbox between proposal and confirmation. Confirmation produced no outbound reply and no reattempt event.
- Contradictory dates, an exact time outside the supported slot format and next-week requests produced no proposal. An explicit Indian day/month/year date produced the requested in-window proposal.
- A local burst of 100 calls admitted 28, rejected the excess, admitted zero on an immediate repeat and admitted 28 after the rolling window reset. This exercises the limiter only. High-volume end-to-end delivery throughput remains unmeasured.

### Cross-scenario audit · 21 December 2026

Application commit `7350bdc` ran on Cloudflare version `e54567dc-bb0a-4509-8b65-fb638c8fe369`. [CI passed](https://github.com/Adwaithpv/dellivery-ndr-rescue/actions/runs/50813627614). Type checking, the production build, 135 automated tests and 300 of 300 in-sample replays passed. All six live evaluator smoke scenarios passed.

Chrome customer-view tests used synthetic shipments and independent sandbox timeline reads.

| Reason | Intermediate check | Final observation |
|---|---|---|
| Unreachable | Address update left the case collecting | One address update followed by one confirmed retry |
| Future delivery | Switched to prepaid, then requested a new slot | One link event, payment pending and conversation open after reload |
| Address issue | Tomorrow, evening after six, then yes produced zero changes | One address update, then one separate booking. Duplicate yes did not book. |
| Cash unavailable | Generic yes after changing the slot produced no event | Cash readiness booked one evening retry. A separate repeated link request produced one link and no booking. |
| Customer refused | A payment request and generic yes produced no event | Explicit acceptance booked one retry. A separate link cancellation produced zero events before a confirmed return. |

Two concurrent confirmations produced one booking. Separate operator sessions respected ownership. STOP during takeover suppressed twelve concurrent customer turns. Explicit release restored replies. The public page, assets, inbox, feed, tenant isolation and error responses passed. Three pending-link cases appeared open on the desk. The sandbox stayed in PREPAID_PENDING. The subsequent transition to PREPAID was tested with a simulated shipment only.

### Beyond the pilot pack · 21 December 2026

Application commit `e743152` deployed as Worker `54425203-40cc-48a3-8c9e-277f16dc2e09`. [Deployment code CI](https://github.com/Adwaithpv/dellivery-ndr-rescue/actions/runs/50824613143) and [expanded regression CI](https://github.com/Adwaithpv/dellivery-ndr-rescue/actions/runs/50825799588) passed.

I wrote 32 synthetic conversations with 83 customer turns. Comparing the complete sequences with the pilot file found zero exact duplicates. These are targeted regression cases, not a blind estimate of production accuracy. Before fixes, 5 of the first 24 cases passed. After the initial fixes, 7 of 8 additional cases passed. The eighth exposed an unwanted opt-out when cancelling payment links.

- All [32 challenges](../scripts/challenges.ts) passed through both live evaluator endpoints against a disposable sandbox. The [runner](../scripts/challenge-live.ts) checked replies and independently read the resulting shipment timelines. Eighteen conversations produced no mutations. Fourteen produced exactly the expected 15 events, comprising 8 reattempts, 2 opt-outs, 2 payment links, 2 address updates and 1 return.
- A separate disposable tenant passed all six original live smoke scenarios. Two simultaneous confirmations produced a single booking. Wrong-tenant access was rejected.
- Mobile Chrome checks covered all five failure reasons. A synthetic OTP was hidden from the chat and produced no address update. After an address correction, reload and duplicate confirmation, only the explicit Send link action created a payment event. External opt-out blocked a confirmation. Operator takeover, release, competing sessions and twelve simultaneous post-STOP messages also passed.
- All 168 local tests passed, including one test crossing five proposal types, seven interruptions and four follow-up confirmations for 140 combinations. The simulated pilot replay remained 300/300. These offline combinations do not represent 140 additional live shipments.
- The sandbox verifies link issuance and pending payment. No real payment was made. Delivery completion and private judging cases remain unobserved.

### Desk redesign and phrase coverage · 29 December 2026

Local checks only. Type checking, the production build and all 196 automated tests passed. The new tests cover named dates, night deliveries, open-ended dates, status questions, requests for a call, wallet names, mistaken refusals, the inbox waiting rules, brand colour contrast and the mock TMS. Browser checks ran against the mock TMS on this machine. The pilot replay passed 300 of 300 supplied conversations with the simulated TMS and the Monday IST reference date. These results are in-sample. The live evaluator scenarios and the 32 live challenges were not run again for this change. Run them before deploying.

### Pilot controls · 29 December 2026

Local checks only. All 233 automated tests passed, 37 of them new. They cover same-day slot cut-offs, courier remarks, quiet hours, desk sign-in, alerts, final scans, the comparison group, the call order and the messaging contract. Seven run the real Worker in the local Cloudflare runtime against the mock TMS and a simulated gateway. The pilot replay passed 300 of 300, and again with each kind of courier remark added to the address and refusal cases. No supplied conversation books for the same day, so the cut-offs rest on the new tests alone. No messaging provider, scan source or alert room was connected. The live evaluator scenarios and the 32 live challenges were not run.
